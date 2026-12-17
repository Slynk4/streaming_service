// @ts-nocheck
/**
 * Upload_modal.tsx
 *
 * Handles both film (single file) and serie (multi-episode folder) uploads.
 * - Film mode: identical chunked upload as before.
 * - Serie mode: uploads each episode sequentially via chunk upload,
 *   passing `serie_name` so the server stores them in the series folder.
 *   Only NEW episodes (not yet on the server) are uploaded.
 */

import { useState, useRef, useCallback } from "react";
import UploadDropZone from "./Upload_modal_dropzone";
import { extractEpNum } from "../episodeNumber";

// Small chunks: every request must finish well inside Cloudflare's 100 s limit even on a slow or
// stalling uplink (a stalled 50 MB chunk used to end in a 524 and restart the whole episode).
const CHUNK_SIZE = 8 * 1024 * 1024;
const CHUNK_TIMEOUT_MS = 90_000;
const CHUNK_RETRIES = 5;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const VIDEO_EXTS = ["mp4", "mkv", "avi", "mov", "webm"];

const isSeriePath = (phath: string) => {
  const ext = phath.split(".").pop()?.toLowerCase() ?? "";
  return ext === "" || !VIDEO_EXTS.includes(ext);
};

/** Episode identity on the server: ep_15.mp4 is stored in the folder ep_15/ (same rule as the backend). */
const epKey = (name: string) =>
  (name.replace(/\.[^.\/\\]+$/, "").replace(/[^a-zA-Z0-9\-_]/g, "_") || "film").toLowerCase();
/** Folder name of an episode from its sourcePath: uploads/films/<serie>/<episode>/<file> */
const epDirOf = (ep: any): string | null => {
  const parts = String(ep?.sourcePath ?? "").split("/");
  return parts.length >= 5 ? decodeURIComponent(parts[3]).toLowerCase() : null;
};

const sortEpisodes = (files: File[]) =>
  [...files].sort((a, b) => extractEpNum(a.name) - extractEpNum(b.name));

// ─── tiny style helpers ────────────────────────────────────────────────────────
const card: React.CSSProperties = {
  background: "#111715",
  borderRadius: 16,
  padding: 28,
  width: "min(520px, 94vw)",
  color: "#e6f0ed",
  fontFamily: "'Inter', sans-serif",
  display: "flex",
  flexDirection: "column",
  gap: 20,
};

const btn = (accent = false): React.CSSProperties => ({
  padding: "10px 20px",
  borderRadius: 10,
  border: "none",
  cursor: "pointer",
  fontWeight: 600,
  fontSize: 14,
  background: accent ? "#22c55e" : "rgba(255,255,255,.08)",
  color: accent ? "#000" : "#e6f0ed",
  transition: "opacity .15s",
});

const progressBar = (pct: number, color = "#22c55e"): React.CSSProperties => ({
  height: 8,
  borderRadius: 99,
  background: `linear-gradient(90deg, ${color} ${pct}%, rgba(255,255,255,.08) ${pct}%)`,
  transition: "background .3s",
});

// ─── component ────────────────────────────────────────────────────────────────
export default function UploadModal({
  film,
  onClose,
  onDone,
  UPLOAD_API,
  getToken,
}: {
  film: { filmId: number | string; phath: string; episodes?: any[];[k: string]: unknown };
  onClose: () => void;
  onDone: (uploadedCount?: number, skippedCount?: number) => void;
  UPLOAD_API: string;
  getToken: () => string;
}) {
  // ── Mode toggle: Film / Serie (default auto-detected from phath, user can override) ──
  const [uploadMode, setUploadMode] = useState<"film" | "serie">(
    () => isSeriePath(film.phath) ? "serie" : "film"
  );
  const isSerie = uploadMode === "serie";

  // ── Film state ──────────────────────────────────────────────────────────────
  const [file, setFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);

  // ── Serie state ─────────────────────────────────────────────────────────────
  const [serieFiles, setSerieFiles] = useState<File[]>([]);
  const [skippedNames, setSkippedNames] = useState<string[]>([]);   // dropped at selection: already on the server

  // ── Shared state ────────────────────────────────────────────────────────────
  const [progress, setProgress] = useState(0);
  const [epProgress, setEpProgress] = useState(0);
  const [currentEpIndex, setCurrentEpIndex] = useState(0);
  const [status, setStatus] = useState<"idle" | "uploading" | "done" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const [currentChunk, setCurrentChunk] = useState(0);
  const [totalChunks, setTotalChunks] = useState(0);
  // Each upload gets its own run id; cancel() bumps the counter so a stale loop stops by itself
  // even if a new upload has started meanwhile (a shared boolean would be reset by the new run).
  const runRef = useRef(0);
  const ctrlRef = useRef<AbortController | null>(null);

  const switchMode = (mode: "film" | "serie") => {
    if (status === "uploading") return;
    setUploadMode(mode);
    setFile(null); setSerieFiles([]); setSkippedNames([]);
    setStatus("idle"); setErrorMsg(""); setProgress(0);
  };

  // ── Helpers ──────────────────────────────────────────────────────────────────
  const serieName = isSerie
    ? film.phath.replace(/[^a-zA-Z0-9\-_]/g, "_").replace(/^_+|_+$/g, "")
    : "";

  /** Build the set of episode filenames already on the server (from film.episodes). */
  const existingEpNames = new Set<string>(
    Array.isArray(film.episodes)
      ? film.episodes.map((ep: any) => String(ep.filename ?? "").toLowerCase())
      : []
  );

  /** Episode folders already on the server: the same episode under another file name counts as a duplicate. */
  const existingEpDirs = new Set<string>(
    Array.isArray(film.episodes) ? film.episodes.map(epDirOf).filter(Boolean) as string[] : []
  );
  const isKnownEpisode = (f: File, names: Set<string> = existingEpNames, dirs: Set<string> = existingEpDirs) =>
    names.has(f.name.toLowerCase()) || dirs.has(epKey(f.name));

  /** Derive the target filename exactly like Upload_modal_chunked did. */
  const targetFilename = isSerie
    ? ""
    : film.phath
      ? String(film.phath).split(/[/\\]/).pop() ?? ""
      : "";

  const fileSize = file
    ? file.size > 1024 * 1024 * 1024
      ? `${(file.size / 1024 / 1024 / 1024).toFixed(2)} GB`
      : `${(file.size / 1024 / 1024).toFixed(1)} MB`
    : "";

  // ── Chunked upload for one file ──────────────────────────────────────────────
  const uploadFileChunked = useCallback(
    async (
      targetFile: File,
      filenameOverride: string,
      extraFields: Record<string, string>,
      onChunkProgress: (sent: number, total: number) => void,
      run: number
    ) => {
      const cancelled = () => runRef.current !== run;
      const total = Math.ceil(targetFile.size / CHUNK_SIZE);
      setTotalChunks(total);

      for (let i = 0; i < total; i++) {
        if (cancelled()) throw new Error("Upload annullato.");
        setCurrentChunk(i + 1);

        const start = i * CHUNK_SIZE;
        const end = Math.min(start + CHUNK_SIZE, targetFile.size);
        const blob = targetFile.slice(start, end);

        const fd = new FormData();
        fd.append("filename", filenameOverride || targetFile.name);
        fd.append("chunk_index", String(i));
        fd.append("total_chunks", String(total));
        fd.append("chunk_size", String(CHUNK_SIZE));
        for (const [k, v] of Object.entries(extraFields)) fd.append(k, v);
        fd.append("film", blob, targetFile.name);

        // Retry each chunk on its own (network error, timeout, 5xx/524). The server already keeps the
        // chunks it has, so a retry only re-sends this one.
        for (let attempt = 0; ; attempt++) {
          if (cancelled()) throw new Error("Upload annullato.");
          const ctrl = new AbortController();
          ctrlRef.current = ctrl;
          const timer = setTimeout(() => ctrl.abort(), CHUNK_TIMEOUT_MS);
          try {
            const res = await fetch(UPLOAD_API, {
              method: "POST",
              headers: { Authorization: `Bearer ${getToken()}` },
              body: fd,
              signal: ctrl.signal,
            });
            const payload = await res.json().catch(() => ({}));
            // 409 on a retry: the first attempt did land (its response got lost) -> treat as done
            if (res.status === 409 && attempt > 0) break;
            if (res.status === 409 && i === 0) {
              throw Object.assign(new Error(payload?.errors?.[0] ?? payload?.message ?? "File già presente"), { fatal: true, duplicate: true });
            }
            if (!res.ok || payload?.success === false) {
              const msg = payload?.errors?.[0] ?? payload?.message ?? `Errore chunk ${i} (HTTP ${res.status})`;
              if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
                throw Object.assign(new Error(msg), { fatal: true });
              }
              throw new Error(msg);
            }
            break;
          } catch (e: any) {
            if (cancelled()) throw new Error("Upload annullato.");
            if (e?.duplicate) throw e;
            if (e?.fatal || attempt >= CHUNK_RETRIES) {
              throw new Error(e?.name === "AbortError" ? `Timeout sul chunk ${i + 1}/${total}` : (e?.message || "Errore di rete"));
            }
            await sleep(Math.min(1000 * 2 ** attempt, 15000));
          } finally {
            clearTimeout(timer);
          }
        }

        if (cancelled()) throw new Error("Upload annullato.");
        onChunkProgress(i + 1, total);
      }
    },
    [UPLOAD_API, getToken]
  );

  // ── Film upload ──────────────────────────────────────────────────────────────
  const uploadFilm = useCallback(async () => {
    if (!file) return;
    const run = ++runRef.current;
    setStatus("uploading");
    setErrorMsg("");
    setProgress(0);

    try {
      await uploadFileChunked(file, targetFilename || file.name, {}, (sent, total) => {
        setProgress(Math.round((sent / total) * 100));
        if (sent === total) {
          setStatus("done");
          setTimeout(() => onDone(1), 600);
        }
      }, run);
    } catch (e: any) {
      if (runRef.current === run) {
        setStatus("error");
        setErrorMsg(e?.duplicate ? "Questo file è già sul server: caricamento saltato." : (e instanceof Error ? e.message : "Errore sconosciuto"));
      }
    }
  }, [file, targetFilename, uploadFileChunked, onDone]);

  // ── Serie upload ─────────────────────────────────────────────────────────────
  const uploadSerie = useCallback(async () => {
    if (serieFiles.length === 0) return;
    const run = ++runRef.current;
    setStatus("uploading");
    setErrorMsg("");

    // Ask the server what it has right now (the list loaded with the page can be stale),
    // then drop every file that is already there: duplicates are never sent.
    const serverNames = new Set<string>(existingEpNames);
    const serverDirs = new Set<string>(existingEpDirs);
    try {
      const res = await fetch(`${UPLOAD_API.replace(/upload\.php$/, "film.php")}/${film.filmId}`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      const payload = await res.json().catch(() => null);
      if (res.ok && Array.isArray(payload?.data?.episodes)) {
        payload.data.episodes.forEach((ep: any) => {
          serverNames.add(String(ep.filename ?? "").toLowerCase());
          const d = epDirOf(ep);
          if (d) serverDirs.add(d);
        });
      }
    } catch { /* offline check failed: fall back to the list we already have */ }

    if (runRef.current !== run) return;
    const sorted = sortEpisodes(serieFiles);
    const toUpload = sorted.filter((f) => !isKnownEpisode(f, serverNames, serverDirs));
    const preSkipped = sorted.length - toUpload.length;   // already on the server before we started
    let dupSkipped = 0;                                    // turned out to be duplicates mid-upload

    if (toUpload.length === 0) {
      setStatus("done");
      setTimeout(() => onDone(0, preSkipped), 600);
      return;
    }

    try {
      for (let ei = 0; ei < toUpload.length; ei++) {
        if (cancelled()) throw new Error("Upload annullato.");
        const epFile = toUpload[ei];
        setCurrentEpIndex(ei);
        setEpProgress(0);

        try {
          await uploadFileChunked(
            epFile,
            epFile.name,
            { serie_name: serieName },
            (sent, total) => {
              const epPct = Math.round((sent / total) * 100);
              setEpProgress(epPct);
              // Global progress = episodes done + current ep fraction
              const globalPct = Math.round(((ei + sent / total) / toUpload.length) * 100);
              setProgress(globalPct);
            },
            run
          );
        } catch (e: any) {
          if (!e?.duplicate) throw e;
          dupSkipped++;                    // already on the server: skip it, go on with the next one
          setProgress(Math.round(((ei + 1) / toUpload.length) * 100));
        }
      }
      setStatus("done");
      setTimeout(() => onDone(toUpload.length - dupSkipped, preSkipped + dupSkipped), 600);
    } catch (e: unknown) {
      if (runRef.current === run) {
        setStatus("error");
        setErrorMsg(e instanceof Error ? e.message : "Errore sconosciuto");
      }
    }
  }, [serieFiles, serieName, existingEpNames, existingEpDirs, uploadFileChunked, onDone, UPLOAD_API, getToken, film.filmId]);

  const cancel = () => {
    runRef.current++;
    ctrlRef.current?.abort();
    setStatus("idle");
    setProgress(0);
    setEpProgress(0);
  };

  // ── File drop handlers (film only) ────────────────────────────────────────
  const handleFileDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (status === "uploading" || status === "done") return;
    const dropped = e.dataTransfer.files[0];
    if (dropped) { setFile(dropped); setStatus("idle"); setErrorMsg(""); }
  };

  const handleClick = () => {
    if (status === "uploading" || status === "done") return;
    const inp = document.createElement("input");
    inp.type = "file";
    inp.accept = "video/mp4,video/x-matroska,video/x-msvideo,video/quicktime,video/webm";
    inp.onchange = (ev: any) => {
      const f = ev.target.files?.[0];
      if (f) { setFile(f); setStatus("idle"); setErrorMsg(""); }
    };
    inp.click();
  };

  // ── Render ───────────────────────────────────────────────────────────────────
  const sortedToUpload = isSerie
    ? sortEpisodes(serieFiles).filter((f) => !isKnownEpisode(f))
    : [];

  return (
    <div style={card}>
      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>
          {isSerie ? "📺 Carica Episodi" : "📤 Carica Video"}
        </h2>
        <button
          onClick={onClose}
          style={{ background: "none", border: "none", color: "#aaa", fontSize: 20, cursor: "pointer" }}
        >
          ✕
        </button>
      </div>

      {/* Mode toggle pills */}
      <div style={{ display: "flex", gap: 8 }}>
        {(["film", "serie"] as const).map((mode) => (
          <button
            key={mode}
            onClick={() => switchMode(mode)}
            disabled={status === "uploading"}
            style={{
              padding: "6px 18px",
              borderRadius: 999,
              fontSize: 13,
              fontWeight: 600,
              border: uploadMode === mode ? "1px solid #818cf8" : "1px solid rgba(255,255,255,.12)",
              background: uploadMode === mode ? "rgba(99,102,241,.28)" : "rgba(255,255,255,.05)",
              color: uploadMode === mode ? "#a5b4fc" : "rgba(255,255,255,.5)",
              cursor: status === "uploading" ? "not-allowed" : "pointer",
              transition: "all .15s",
            }}
          >
            {mode === "film" ? "🎬 Film" : "📺 Serie"}
          </button>
        ))}
      </div>

      {/* Info strip */}
      {isSerie ? (
        <div style={{ background: "rgba(99,102,241,.1)", border: "1px solid rgba(99,102,241,.25)", borderRadius: 10, padding: "10px 14px", fontSize: 12, color: "rgba(180,182,255,.85)", lineHeight: 1.6 }}>
          📂 Serie: <code style={{ color: "#a5b4fc" }}>{serieName}</code>
          {existingEpNames.size > 0 && (
            <span style={{ marginLeft: 8, color: "rgba(180,182,255,.6)" }}>
              · {existingEpNames.size} episod{existingEpNames.size === 1 ? "io" : "i"} già presenti (non verranno ricaricati)
            </span>
          )}
        </div>
      ) : (
        targetFilename && (
          <p style={{ margin: 0, fontSize: 13, color: "rgba(255,255,255,.45)" }}>
            File atteso: <code style={{ color: "#86efac" }}>{targetFilename}</code>
          </p>
        )
      )}

      {/* Drop zone */}
      <UploadDropZone
        mode={isSerie ? "serie" : "film"}
        done={status === "done"}
        hasFile={!!file}
        dragOver={dragOver}
        uploading={status === "uploading"}
        fileObj={file}
        fileSize={fileSize}
        onDrop={handleFileDrop}
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onClick={handleClick}
        onRemoveFile={(e) => { e.stopPropagation(); setFile(null); setStatus("idle"); }}
        serieFiles={serieFiles}
        onSerieFilesSelected={(newFiles) => {
          // Episodes already on the server are dropped right here: no queue entry, no upload.
          const fresh = newFiles.filter((f) => !isKnownEpisode(f));
          const dropped = newFiles.filter((f) => isKnownEpisode(f)).map((f) => f.name);
          setSkippedNames(dropped);
          setSerieFiles((prev) => {
            const existing = new Map(prev.map((f) => [epKey(f.name), f]));   // same episode under two names -> keep one
            fresh.forEach((f) => existing.set(epKey(f.name), f));
            return sortEpisodes(Array.from(existing.values()));
          });
          setStatus("idle");
          setErrorMsg("");
        }}
        onSerieRemoveFile={(i) => {
          setSerieFiles((prev) => {
            const copy = [...prev];
            copy.splice(i, 1);
            return copy;
          });
        }}
      />

      {/* Skipped at selection */}
      {isSerie && skippedNames.length > 0 && (
        <div style={{ fontSize: 12, color: "rgba(250,204,21,.85)", lineHeight: 1.6 }}>
          ⏭ {skippedNames.length} episod{skippedNames.length === 1 ? "io già presente saltato" : "i già presenti saltati"} (non verranno caricati):
          {skippedNames.map((n) => (
            <span key={n} style={{ display: "block", marginLeft: 14, color: "rgba(255,255,255,.35)" }}>• {n}</span>
          ))}
        </div>
      )}

      {/* New-episodes notice for serie */}
      {isSerie && sortedToUpload.length > 0 && status !== "done" && (
        <div style={{ fontSize: 12, color: "rgba(255,255,255,.45)", lineHeight: 1.7 }}>
          ✨ Verranno caricati <strong style={{ color: "#86efac" }}>{sortedToUpload.length}</strong> nuov{sortedToUpload.length === 1 ? "o episodio" : "i episodi"}:
          {sortedToUpload.map((f) => (
            <span key={f.name} style={{ display: "block", marginLeft: 14, color: "rgba(255,255,255,.3)" }}>
              • {f.name}
            </span>
          ))}
        </div>
      )}

      {/* Progress — uploading */}
      {status === "uploading" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {isSerie && (
            <>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "rgba(255,255,255,.5)" }}>
                <span>Episodio {currentEpIndex + 1} / {sortedToUpload.length}</span>
                <span>{epProgress}%</span>
              </div>
              <div style={progressBar(epProgress, "#818cf8")} />
            </>
          )}
          <div style={progressBar(progress)} />
          <p style={{ margin: 0, fontSize: 13, color: "rgba(255,255,255,.55)", textAlign: "center" }}>
            {isSerie
              ? `Progresso totale — ${progress}%`
              : `Chunk ${currentChunk} / ${totalChunks} — ${progress}%`}
          </p>
        </div>
      )}

      {/* Done */}
      {status === "done" && (
        <div style={{ padding: "10px 16px", background: "rgba(34,197,94,.12)", border: "1px solid rgba(34,197,94,.3)", borderRadius: 10, color: "#86efac", fontSize: 14, textAlign: "center" }}>
          ✅ {isSerie ? "Episodi caricati!" : "Upload completato!"} Conversione HLS in corso…
        </div>
      )}

      {/* Error */}
      {status === "error" && (
        <div style={{ padding: "10px 16px", background: "rgba(248,113,113,.1)", border: "1px solid rgba(248,113,113,.25)", borderRadius: 10, color: "#fca5a5", fontSize: 14 }}>
          ⚠ {errorMsg}
        </div>
      )}

      {/* Actions */}
      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
        {status === "uploading" ? (
          <button style={btn(false)} onClick={cancel}>Annulla</button>
        ) : (
          <>
            <button style={btn(false)} onClick={onClose}>Chiudi</button>
            <button
              style={{
                ...btn(true),
                opacity: (isSerie ? sortedToUpload.length === 0 : !file) || status === "done" ? 0.4 : 1,
              }}
              disabled={(isSerie ? sortedToUpload.length === 0 : !file) || status === "done"}
              onClick={isSerie ? uploadSerie : uploadFilm}
            >
              {status === "error" ? "Riprova" : isSerie ? `Carica ${sortedToUpload.length} episod${sortedToUpload.length === 1 ? "io" : "i"}` : "Carica"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}