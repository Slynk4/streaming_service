//! POST /upload.php : chunked/single upload, port of server/upload.php.
//! Each multipart file part is streamed to a temp file in <UPLOAD_ROOT>/tmp (never buffered in memory),
//! then validated and atomically moved into place. Because browsers send the `film` part before the
//! text fields, everything is validated after the body has been parsed.

use crate::envelope::{fail, fail_with, ok};
use crate::mime::{sniff_video_mime, ALLOWED_EXT, ALLOWED_MIME};
use crate::sanitize::*;
use crate::transcode::Job;
use crate::AppState;
use axum::extract::{FromRequest, Multipart, Request, State};
use axum::http::Method;
use axum::response::Response;
use serde_json::json;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio::io::{AsyncWriteExt, BufReader};

pub const MAX_TOTAL: u64 = 10 * 1024 * 1024 * 1024;
const MAX_TEXT_FIELD: usize = 64 * 1024;

/// Per-file reassembly locks + recently-completed markers (to tell a race loser from a duplicate upload).
#[derive(Default)]
pub struct ChunkLocks {
    locks: Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>,
    done: Mutex<HashMap<String, Instant>>,
}

impl ChunkLocks {
    fn lock_for(&self, key: &str) -> Arc<tokio::sync::Mutex<()>> {
        self.locks.lock().unwrap().entry(key.to_string()).or_default().clone()
    }
    fn release(&self, key: &str, l: Arc<tokio::sync::Mutex<()>>) {
        let mut m = self.locks.lock().unwrap();
        if Arc::strong_count(&l) <= 2 {
            m.remove(key);
        }
    }
    fn mark_done(&self, key: &str) {
        let mut d = self.done.lock().unwrap();
        d.retain(|_, t| t.elapsed() < Duration::from_secs(10));
        d.insert(key.to_string(), Instant::now());
    }
    fn recently_done(&self, key: &str) -> bool {
        self.done.lock().unwrap().get(key).is_some_and(|t| t.elapsed() < Duration::from_secs(10))
    }
}

struct TempFile(Option<PathBuf>);
impl TempFile {
    fn path(&self) -> &Path {
        self.0.as_deref().unwrap()
    }
    fn disarm(&mut self) {
        self.0 = None;
    }
}
impl Drop for TempFile {
    fn drop(&mut self) {
        if let Some(p) = self.0.take() {
            let _ = std::fs::remove_file(p);
        }
    }
}

struct Incoming {
    tmp: TempFile,
    size: u64,
    head: Vec<u8>,
    original_name: String,
}

static SEQ: AtomicU64 = AtomicU64::new(0);

fn uniqid() -> String {
    let d = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default();
    format!("{:08x}{:05x}", d.as_secs(), d.subsec_micros())
}

pub async fn handle(State(st): State<AppState>, req: Request) -> Response {
    if req.method() != Method::POST {
        return fail(405, "Metodo non consentito.");
    }
    if let Err(r) = st.auth.require(req.headers()).await {
        return r;
    }
    let mp = match Multipart::from_request(req, &()).await {
        Ok(m) => m,
        Err(_) => return fail(400, "Nessun file ricevuto. Usa il campo \"film\"."),
    };
    match process(&st, mp).await {
        Ok(r) | Err(r) => r,
    }
}

async fn parse(st: &AppState, mut mp: Multipart) -> Result<(HashMap<String, String>, Option<Incoming>), Response> {
    let tmp_dir = st.root.join("tmp");
    let mut texts = HashMap::new();
    let mut file: Option<Incoming> = None;
    let partial = || fail(500, "Upload incompleto.");
    loop {
        let mut field = match mp.next_field().await {
            Ok(Some(f)) => f,
            Ok(None) => break,
            Err(_) => return Err(partial()),
        };
        let name = field.name().unwrap_or("").to_string();
        if name == "film" {
            let fname = field.file_name().map(str::to_string);
            tokio::fs::create_dir_all(&tmp_dir)
                .await
                .map_err(|_| fail(500, &format!("Impossibile creare la cartella: {}", tmp_dir.display())))?;
            let p = tmp_dir.join(format!(
                ".incoming_{}_{}",
                SEQ.fetch_add(1, Ordering::Relaxed),
                SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos()
            ));
            let mut guard = TempFile(Some(p.clone()));
            let mut out = tokio::fs::File::create(&p).await.map_err(|_| fail(500, "Impossibile scrivere su disco."))?;
            let (mut size, mut head) = (0u64, Vec::with_capacity(4096));
            loop {
                match field.chunk().await {
                    Ok(Some(b)) => {
                        size += b.len() as u64;
                        if size > MAX_TOTAL {
                            return Err(fail(413, "File troppo grande. Massimo 10 GB."));
                        }
                        if head.len() < 4096 {
                            let n = (4096 - head.len()).min(b.len());
                            head.extend_from_slice(&b[..n]);
                        }
                        if out.write_all(&b).await.is_err() {
                            return Err(fail(500, "Impossibile scrivere su disco."));
                        }
                    }
                    Ok(None) => break,
                    Err(_) => return Err(partial()),
                }
            }
            if out.flush().await.is_err() {
                return Err(fail(500, "Impossibile scrivere su disco."));
            }
            drop(out);
            // empty filename + no bytes == PHP UPLOAD_ERR_NO_FILE
            if size == 0 && fname.as_deref().unwrap_or("").is_empty() {
                continue;
            }
            guard.0 = Some(p);
            file = Some(Incoming { tmp: guard, size, head, original_name: php_basename(fname.as_deref().unwrap_or("")).to_string() });
        } else {
            let mut buf = Vec::new();
            loop {
                match field.chunk().await {
                    Ok(Some(b)) => {
                        buf.extend_from_slice(&b);
                        if buf.len() > MAX_TEXT_FIELD {
                            return Err(fail(413, "Campo troppo grande."));
                        }
                    }
                    Ok(None) => break,
                    Err(_) => return Err(partial()),
                }
            }
            if !name.is_empty() {
                // invalid UTF-8 would make PHP's /u regex fail -> treated as invalid later
                texts.insert(name, String::from_utf8_lossy(&buf).into_owned());
            }
        }
    }
    Ok((texts, file))
}

async fn process(st: &AppState, mp: Multipart) -> Result<Response, Response> {
    let (texts, file) = parse(st, mp).await?;

    // chunk metadata
    let chunk_index = texts.get("chunk_index").map(|s| php_intval(s));
    let total_chunks = texts.get("total_chunks").map(|s| php_intval(s));
    let chunked = chunk_index.is_some() && total_chunks.is_some();
    let (ci, tc) = (chunk_index.unwrap_or(0), total_chunks.unwrap_or(0));
    if chunked && (ci < 0 || tc < 1 || ci >= tc) {
        return Err(fail(422, "Metadati chunk non validi."));
    }
    let Some(mut file) = file else {
        return Err(fail(400, "Nessun file ricevuto. Usa il campo \"film\"."));
    };

    // filename
    let original_name = file.original_name.clone();
    let requested = php_trim(texts.get("filename").map(String::as_str).unwrap_or("")).to_string();
    let ext = php_ext(if requested.is_empty() { &original_name } else { &requested }).to_lowercase();
    if !ALLOWED_EXT.contains(&ext.as_str()) {
        return Err(fail(415, &format!("Tipo file non supportato (.{}). Consentiti: {}", ext, ALLOWED_EXT.join(", "))));
    }
    let unique = if !requested.is_empty() {
        requested_target_name(&requested, &ext).map_err(|_| fail(422, "Nome file non valido."))?
    } else {
        generated_target_name(&original_name, &ext, &uniqid())
    };

    let raw_serie = php_trim(texts.get("serie_name").map(String::as_str).unwrap_or("")).to_string();
    let is_serie = !raw_serie.is_empty();

    // MIME (chunk 0 or single file only)
    let mime = if !chunked || ci == 0 {
        let m = sniff_video_mime(&file.head);
        if !ALLOWED_MIME.contains(&m) {
            return Err(fail(415, &format!("MIME type non valido: {m}")));
        }
        m.to_string()
    } else {
        let sub = match ext.as_str() {
            "mkv" => "x-matroska",
            "avi" => "x-msvideo",
            other => other,
        };
        format!("video/{sub}")
    };

    // directories
    let films = st.root.join("films");
    let tmp_root = st.root.join("tmp");
    for d in [&films, &tmp_root] {
        tokio::fs::create_dir_all(d)
            .await
            .map_err(|_| fail(500, &format!("Impossibile creare la cartella: {}", d.display())))?;
    }
    let film_dir_name_s = if is_serie { sanitize_name(&raw_serie) } else { film_dir_name(&unique) };
    let film_dir = films.join(&film_dir_name_s);
    tokio::fs::create_dir_all(&film_dir)
        .await
        .map_err(|_| fail(500, "Impossibile creare la cartella del film/serie."))?;
    let public_film_dir = format!("uploads/films/{}/", rawurlencode(&film_dir_name_s));
    let (episode_dir, public_episode_dir) = if is_serie {
        let ep = film_dir_name(&unique);
        let p = film_dir.join(&ep);
        tokio::fs::create_dir_all(&p).await.map_err(|_| fail(500, "Impossibile creare la cartella dell'episodio."))?;
        (p, format!("{public_film_dir}{}/", rawurlencode(&ep)))
    } else {
        (film_dir.clone(), public_film_dir.clone())
    };
    let dest = episode_dir.join(&unique);
    let hls_name = hls_filename(&unique);

    let mut data = json!({
        "filename": unique,
        "original_name": original_name,
        "film_dir": film_dir_name_s,
        "is_serie": is_serie,
        "serie_name": if is_serie { json!(film_dir_name_s) } else { json!(null) },
        "path": format!("{public_episode_dir}{}", rawurlencode(&unique)),
        "hls_filename": hls_name,
        "hls_path": format!("{public_episode_dir}{}", rawurlencode(&hls_name)),
        "hls_uploaded": false,
        "hls_status": "processing",
        "size_bytes": file.size,
        "mime_type": mime,
    });
    let dup = |u: &str, msg: &str| fail_with(409, msg, vec![format!("File già esistente: {u}")]);

    // Series: the episode folder is the episode's identity (ep_15.mp4 -> ep_15/). If it already holds
    // a video under another name this is the same episode again: refuse before taking more data.
    if is_serie {
        if let Ok(mut rd) = tokio::fs::read_dir(&episode_dir).await {
            while let Ok(Some(ent)) = rd.next_entry().await {
                let n = ent.file_name().to_string_lossy().into_owned();
                let ext = n.rsplit('.').next().unwrap_or("").to_lowercase();
                if n != unique && n.contains('.') && ALLOWED_EXT.contains(&ext.as_str()) {
                    return Err(dup(&n, "Episodio già presente con un altro nome."));
                }
            }
        }
    }

    // ---- single-file upload ----
    if !chunked {
        if file.size > MAX_TOTAL {
            return Err(fail(413, "File troppo grande. Massimo 10 GB."));
        }
        match std::fs::hard_link(file.tmp.path(), &dest) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                return Err(dup(&unique, "File già presente per questo film."));
            }
            Err(_) => {
                if dest.exists() {
                    return Err(dup(&unique, "File già presente per questo film."));
                }
                tokio::fs::rename(file.tmp.path(), &dest)
                    .await
                    .map_err(|_| fail(500, "Errore durante il salvataggio del file."))?;
                file.tmp.disarm();
            }
        }
        // temp (hard link source) removed by TempFile drop
        return Ok(start_hls(st, &dest, "File MP4 caricato. Conversione HLS avviata in background.", data));
    }

    // ---- chunked upload ----
    // The chunk count is part of the folder name: chunks cut with a different chunk size
    // (e.g. leftovers of an old 50MB upload) must never be mixed into a new upload.
    let key = format!("{film_dir_name_s}_{}_t{tc}", film_dir_name(&unique));
    let mut chunk_dir = tmp_root.join(format!("{key}/"));
    if !is_serie && !chunk_dir.is_dir() {
        let legacy = tmp_root.join(&film_dir_name_s);
        if has_chunks(&legacy).await {
            chunk_dir = legacy;
        }
    }
    tokio::fs::create_dir_all(&chunk_dir).await.map_err(|_| fail(500, "Impossibile creare la cartella temporanea."))?;
    let chunk_dest = chunk_dir.join(format!("chunk_{ci}"));

    if chunk_dest.exists() && (ci < tc - 1 || dest.exists()) {
        return Ok(ok(200, &format!("Chunk {ci} già ricevuto (idempotente)."), None));
    }
    tokio::fs::rename(file.tmp.path(), &chunk_dest)
        .await
        .map_err(|_| fail(500, &format!("Impossibile salvare il chunk {ci}.")))?;
    file.tmp.disarm();

    let received = |extra: &str| ok(200, &format!("Chunk {ci} ricevuto ({ci}/{tc}){extra}."), None);

    if ci < tc - 1 && !all_chunks_present(&chunk_dir, tc as u64).await {
        return Ok(received(""));
    }

    // Possibly the completing chunk: serialise per file, reassemble exactly once.
    let lock_key = chunk_dir.to_string_lossy().into_owned();
    let lock = st.locks.lock_for(&lock_key);
    let guard = lock.lock().await;
    let res = finish_chunked(st, &chunk_dir, &dest, &unique, ci, tc, &lock_key, received(" - in attesa degli altri chunk")).await;
    drop(guard);
    st.locks.release(&lock_key, lock);
    let total_size = match res {
        Finish::Resp(r) => return Ok(r),
        Finish::Done(sz) => sz,
    };
    data["size_bytes"] = json!(total_size);
    data["chunks"] = json!(tc);
    Ok(start_hls(st, &dest, "File MP4 caricato (chunked). Conversione HLS avviata in background.", data))
}

enum Finish {
    Resp(Response),
    Done(u64),
}

#[allow(clippy::too_many_arguments)]
async fn finish_chunked(
    st: &AppState,
    chunk_dir: &Path,
    dest: &Path,
    unique: &str,
    ci: i64,
    tc: i64,
    key: &str,
    pending: Response,
) -> Finish {
    let dup = || {
        fail_with(
            409,
            "File già presente per questo film. Upload consentito una sola volta.",
            vec![format!("File già esistente: {unique}")],
        )
    };
    if !all_chunks_present(chunk_dir, tc as u64).await {
        // Another request already reassembled (race loser) or the set is still incomplete.
        if ci == tc - 1 && dest.exists() && !st.locks.recently_done(key) {
            remove_chunks(chunk_dir).await;
            return Finish::Resp(dup());
        }
        return Finish::Resp(pending);
    }
    if dest.exists() {
        remove_chunks(chunk_dir).await;
        return Finish::Resp(dup());
    }
    // size guard before spending I/O
    let mut sum = 0u64;
    for i in 0..tc {
        sum += tokio::fs::metadata(chunk_dir.join(format!("chunk_{i}"))).await.map(|m| m.len()).unwrap_or(0);
    }
    if sum > MAX_TOTAL {
        remove_chunks(chunk_dir).await;
        let _ = tokio::fs::remove_dir(chunk_dir).await;
        return Finish::Resp(fail(413, "File assemblato troppo grande. Massimo 10 GB."));
    }
    if let Err(msg) = reassemble(chunk_dir, tc as u64, dest).await {
        return Finish::Resp(fail(500, &msg));
    }
    st.locks.mark_done(key);
    remove_chunks(chunk_dir).await;
    let _ = tokio::fs::remove_dir(chunk_dir).await;
    Finish::Done(tokio::fs::metadata(dest).await.map(|m| m.len()).unwrap_or(sum))
}

fn start_hls(st: &AppState, dest: &Path, message: &str, data: serde_json::Value) -> Response {
    match st.transcoder.enqueue(Job::for_source(dest)) {
        Ok(()) => ok(202, message, Some(data)),
        Err(e) => fail_with(503, "File caricato, ma la conversione HLS non è stata avviata.", vec![e]),
    }
}

async fn has_chunks(dir: &Path) -> bool {
    let Ok(mut rd) = tokio::fs::read_dir(dir).await else { return false };
    while let Ok(Some(e)) = rd.next_entry().await {
        if e.file_name().to_string_lossy().starts_with("chunk_") {
            return true;
        }
    }
    false
}

async fn all_chunks_present(dir: &Path, total: u64) -> bool {
    let Ok(mut rd) = tokio::fs::read_dir(dir).await else { return false };
    let mut n = 0u64;
    while let Ok(Some(e)) = rd.next_entry().await {
        let name = e.file_name();
        if let Some(i) = name.to_string_lossy().strip_prefix("chunk_").and_then(|s| s.parse::<u64>().ok()) {
            if i < total {
                n += 1;
            }
        }
    }
    n == total
}

async fn remove_chunks(dir: &Path) {
    if let Ok(mut rd) = tokio::fs::read_dir(dir).await {
        while let Ok(Some(e)) = rd.next_entry().await {
            if e.file_name().to_string_lossy().starts_with("chunk_") {
                let _ = tokio::fs::remove_file(e.path()).await;
            }
        }
    }
    let _ = tokio::fs::remove_dir(dir).await;
}

/// Streaming concatenation (bounded memory: 1 MiB buffer) into `<dest>.part`, atomically renamed to `dest`.
/// Each chunk is deleted right after being copied, like the PHP version, to bound extra disk usage.
pub async fn reassemble(dir: &Path, total: u64, dest: &Path) -> Result<(), String> {
    let mut part = dest.as_os_str().to_owned();
    part.push(".part");
    let part = PathBuf::from(part);
    let r = async {
        let mut out = tokio::fs::File::create(&part).await.map_err(|_| "Impossibile creare il file finale.".to_string())?;
        for i in 0..total {
            let cf = dir.join(format!("chunk_{i}"));
            let f = tokio::fs::File::open(&cf).await.map_err(|_| {
                if cf.exists() { format!("Impossibile leggere il chunk {i}.") } else { format!("Chunk mancante: {i} di {total}.") }
            })?;
            tokio::io::copy_buf(&mut BufReader::with_capacity(1 << 20, f), &mut out)
                .await
                .map_err(|_| format!("Impossibile leggere il chunk {i}."))?;
            let _ = tokio::fs::remove_file(&cf).await;
        }
        out.flush().await.map_err(|_| "Impossibile creare il file finale.".to_string())?;
        Ok::<(), String>(())
    }
    .await;
    match r {
        Ok(()) => tokio::fs::rename(&part, dest).await.map_err(|_| "Impossibile creare il file finale.".to_string()),
        Err(e) => {
            let _ = tokio::fs::remove_file(&part).await;
            Err(e)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn reassemble_concats_in_order() {
        let d = tempfile::tempdir().unwrap();
        for (i, s) in ["aa", "bbb", "c"].iter().enumerate() {
            std::fs::write(d.path().join(format!("chunk_{i}")), s).unwrap();
        }
        let dest = d.path().join("out.mp4");
        assert!(all_chunks_present(d.path(), 3).await);
        reassemble(d.path(), 3, &dest).await.unwrap();
        assert_eq!(std::fs::read(&dest).unwrap(), b"aabbbc");
        assert!(!d.path().join("chunk_0").exists());
        assert!(!all_chunks_present(d.path(), 3).await);
    }

    #[tokio::test]
    async fn missing_chunk_errors() {
        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join("chunk_0"), "a").unwrap();
        let dest = d.path().join("out.mp4");
        let e = reassemble(d.path(), 2, &dest).await.unwrap_err();
        assert_eq!(e, "Chunk mancante: 1 di 2.");
        assert!(!dest.exists());
    }
}
