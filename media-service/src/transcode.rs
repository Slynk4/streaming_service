//! HLS transcode queue. ffmpeg arguments/outputs identical to upload.php, except the playlist is
//! written to `<name>.m3u8.part` and atomically renamed on success: server/film/streaming.php decides
//! `hlsUploaded` with file_exists(<name>.m3u8), so a partial playlist must never carry the final name.

use crate::mime::ALLOWED_EXT;
use crate::sanitize::{hls_filename, php_filename};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use tokio::process::Command;
use tokio::sync::Semaphore;

#[derive(Clone, Debug)]
pub struct Job {
    pub input: PathBuf,
    pub playlist: PathBuf,
    pub segment_pattern: PathBuf,
}

impl Job {
    /// Derive playlist / segment names from the source path the same way upload.php does.
    pub fn for_source(input: &Path) -> Job {
        let name = input.file_name().and_then(|n| n.to_str()).unwrap_or("");
        let hls = hls_filename(name);
        let dir = input.parent().unwrap_or_else(|| Path::new("."));
        let seg = format!("{}_%03d.ts", php_filename(&hls));
        Job { input: input.to_path_buf(), playlist: dir.join(&hls), segment_pattern: dir.join(seg) }
    }

    fn tmp_playlist(&self) -> PathBuf {
        let mut s = self.playlist.clone().into_os_string();
        s.push(".part");
        PathBuf::from(s)
    }
}

pub struct Transcoder {
    sem: Arc<Semaphore>,
    ffmpeg: Option<PathBuf>,
    inflight: Mutex<HashSet<PathBuf>>,
}

pub fn find_in_path(name: &str) -> Option<PathBuf> {
    let p = Path::new(name);
    if p.components().count() > 1 {
        return p.is_file().then(|| p.to_path_buf());
    }
    std::env::var_os("PATH").and_then(|paths| {
        std::env::split_paths(&paths).map(|d| d.join(name)).find(|c| c.is_file())
    })
}

impl Transcoder {
    pub fn new(concurrency: usize, ffmpeg_bin: Option<&str>) -> Arc<Transcoder> {
        Arc::new(Transcoder {
            sem: Arc::new(Semaphore::new(concurrency.max(1))),
            ffmpeg: find_in_path(ffmpeg_bin.unwrap_or("ffmpeg")),
            inflight: Mutex::new(HashSet::new()),
        })
    }

    pub fn ffmpeg_available(&self) -> bool {
        self.ffmpeg.is_some()
    }

    /// Queue a job; returns Err(message) if ffmpeg is missing (-> HTTP 503).
    pub fn enqueue(self: &Arc<Self>, job: Job) -> Result<(), String> {
        let Some(bin) = self.ffmpeg.clone() else {
            return Err("ffmpeg non trovato nel container/server.".into());
        };
        if !self.inflight.lock().unwrap().insert(job.playlist.clone()) {
            return Ok(()); // already queued / running
        }
        let me = self.clone();
        tokio::spawn(async move {
            let permit = me.sem.clone().acquire_owned().await;
            if permit.is_ok() {
                run_job(&bin, &job).await;
            }
            me.inflight.lock().unwrap().remove(&job.playlist);
        });
        Ok(())
    }

    /// Startup recovery: queue every source video without a finished playlist.
    pub async fn requeue_incomplete(self: &Arc<Self>, upload_root: &Path) -> usize {
        let films = upload_root.join("films");
        let jobs = tokio::task::spawn_blocking(move || scan_incomplete(&films)).await.unwrap_or_default();
        let mut n = 0;
        for j in jobs {
            tracing::info!("re-queueing incomplete transcode: {}", j.input.display());
            if self.enqueue(j).is_ok() {
                n += 1;
            }
        }
        n
    }
}

fn is_video(name: &str) -> bool {
    let ext = Path::new(name).extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    ALLOWED_EXT.contains(&ext.as_str())
}

/// Walk films/ (film dir, serie/episode dir, legacy flat serie) up to depth 3; also delete stale *.part files.
pub fn scan_incomplete(films: &Path) -> Vec<Job> {
    let mut jobs = Vec::new();
    walk(films, 0, &mut jobs);
    jobs.sort_by(|a, b| a.input.cmp(&b.input));
    jobs
}

fn walk(dir: &Path, depth: usize, jobs: &mut Vec<Job>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let path = e.path();
        let Some(name) = path.file_name().and_then(|n| n.to_str()).map(str::to_owned) else { continue };
        let Ok(ft) = e.file_type() else { continue };
        if ft.is_dir() {
            if depth < 3 {
                walk(&path, depth + 1, jobs);
            }
        } else if name.ends_with(".part") {
            let _ = std::fs::remove_file(&path); // stale leftovers from a crashed run
        } else if ft.is_file() && is_video(&name) && depth > 0 {
            let job = Job::for_source(&path);
            if !job.playlist.exists() {
                jobs.push(job);
            }
        }
    }
}

async fn run_job(bin: &Path, job: &Job) {
    if !job.input.exists() || job.playlist.exists() {
        return;
    }
    let tmp = job.tmp_playlist();
    let dir = job.playlist.parent().unwrap_or_else(|| Path::new("."));
    let log = std::fs::File::create(dir.join("hls_transcode.log"));
    let (out, err) = match log.and_then(|f| f.try_clone().map(|c| (f, c))) {
        Ok((a, b)) => (Stdio::from(a), Stdio::from(b)),
        Err(_) => (Stdio::null(), Stdio::null()),
    };
    tracing::info!("transcode start: {}", job.input.display());
    let status = Command::new(bin)
        .args(["-y", "-i"])
        .arg(&job.input)
        .args([
            "-c:v", "libx264", "-preset", "superfast", "-crf", "23", "-g", "48", "-keyint_min", "48",
            "-sc_threshold", "0", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", "-f", "hls",
            "-hls_time", "4", "-hls_list_size", "0", "-hls_playlist_type", "vod", "-hls_segment_filename",
        ])
        .arg(&job.segment_pattern)
        .arg(&tmp)
        .stdin(Stdio::null())
        .stdout(out)
        .stderr(err)
        .kill_on_drop(true)
        .status()
        .await;
    match status {
        Ok(s) if s.success() => match tokio::fs::rename(&tmp, &job.playlist).await {
            Ok(()) => tracing::info!("transcode done: {}", job.playlist.display()),
            Err(e) => tracing::error!("rename playlist failed: {e}"),
        },
        other => {
            tracing::error!("transcode failed for {}: {:?}", job.input.display(), other);
            let _ = tokio::fs::remove_file(&tmp).await;
            cleanup_segments(&job.segment_pattern).await;
        }
    }
}

/// Remove `<stem>_NNN.ts` leftovers of a failed run.
async fn cleanup_segments(pattern: &Path) {
    let (Some(dir), Some(pat)) = (pattern.parent(), pattern.file_name().and_then(|n| n.to_str())) else { return };
    let Some(prefix) = pat.strip_suffix("%03d.ts") else { return };
    if let Ok(mut rd) = tokio::fs::read_dir(dir).await {
        while let Ok(Some(e)) = rd.next_entry().await {
            let n = e.file_name().to_string_lossy().into_owned();
            if let Some(mid) = n.strip_prefix(prefix).and_then(|r| r.strip_suffix(".ts")) {
                if mid.len() >= 3 && mid.bytes().all(|b| b.is_ascii_digit()) {
                    let _ = tokio::fs::remove_file(e.path()).await;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn job_names() {
        let j = Job::for_source(Path::new("/u/films/foo/foo.mp4"));
        assert_eq!(j.playlist, Path::new("/u/films/foo/foo.m3u8"));
        assert_eq!(j.segment_pattern, Path::new("/u/films/foo/foo_%03d.ts"));
        assert_eq!(j.tmp_playlist(), Path::new("/u/films/foo/foo.m3u8.part"));
    }

    #[test]
    fn scan_finds_incomplete_only() {
        let d = tempfile::tempdir().unwrap();
        let films = d.path().join("films");
        std::fs::create_dir_all(films.join("a")).unwrap();
        std::fs::create_dir_all(films.join("s/ep1")).unwrap();
        std::fs::write(films.join("a/a.mp4"), b"x").unwrap();
        std::fs::write(films.join("s/ep1/ep1.mkv"), b"x").unwrap();
        std::fs::create_dir_all(films.join("done")).unwrap();
        std::fs::write(films.join("done/done.mp4"), b"x").unwrap();
        std::fs::write(films.join("done/done.m3u8"), b"x").unwrap();
        std::fs::write(films.join("a/a.m3u8.part"), b"x").unwrap();
        let jobs = scan_incomplete(&films);
        assert_eq!(jobs.len(), 2);
        assert!(!films.join("a/a.m3u8.part").exists());
    }
}
