// @ts-nocheck
/**
 * Upload_modal_chunked.tsx
 *
 * Drop-in replacement for the original Upload_modal.
 * Splits the video file into CHUNK_SIZE chunks (default 90 MB, safe under
 * Cloudflare's 100 MB body limit) and POSTs them one by one to upload.php.
 * The PHP backend reassembles them and starts the HLS transcode as before.
 *
 * Props (same interface as the original component):
 *   film       – film object from DB  { filmId, phath, ... }
 *   onClose    – () => void
 *   onDone     – () => void   called on successful upload
 *   UPLOAD_API – string       "https://streamingapi.slynk.org/upload.php"
 *   getToken   – () => string returns the auth token
 */

import { useState, useRef, useCallback } from "react";

const CHUNK_SIZE = 90 * 1024 * 1024; // 90 MB — safely under CF's 100 MB limit

// ─── tiny style helpers ────────────────────────────────────────────────────────
const card: React.CSSProperties = {
  background: "#111715",
  borderRadius: 16,
  padding: 28,
  width: "min(480px, 92vw)",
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

const progressBar = (pct: number): React.CSSProperties => ({
  height: 8,
  borderRadius: 99,
  background: `linear-gradient(90deg, #22c55e ${pct}%, rgba(255,255,255,.08) ${pct}%)`,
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
  film: { filmId: number | string; phath: string; [k: string]: unknown };
  onClose: () => void;
  onDone: () => void;
  UPLOAD_API: string;
  getToken: () => string;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState(0);       // 0-100
  const [status, setStatus] = useState<"idle" | "uploading" | "done" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const [currentChunk, setCurrentChunk] = useState(0);
  const [totalChunks, setTotalChunks] = useState(0);
  const abortRef = useRef(false);

  // Derive the filename from film.phath (same logic as the original modal)
  const targetFilename: string = film?.phath
    ? String(film.phath).split(/[/\\]/).pop() ?? ""
    : "";

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0] ?? null;
    setFile(picked);
    setProgress(0);
    setStatus("idle");
    setErrorMsg("");
  };

  const uploadChunked = useCallback(async () => {
    if (!file) return;
    abortRef.current = false;
    setStatus("uploading");
    setErrorMsg("");

    const total = Math.ceil(file.size / CHUNK_SIZE);
    setTotalChunks(total);

    try {
      for (let i = 0; i < total; i++) {
        if (abortRef.current) throw new Error("Upload annullato.");

        setCurrentChunk(i + 1);

        const start = i * CHUNK_SIZE;
        const end = Math.min(start + CHUNK_SIZE, file.size);
        const blob = file.slice(start, end);

        const fd = new FormData();
        fd.append("film", blob, file.name);      // field name must stay "film"
        fd.append("filename", targetFilename || file.name);
        fd.append("chunk_index", String(i));
        fd.append("total_chunks", String(total));
        fd.append("chunk_size", String(CHUNK_SIZE));

        const res = await fetch(UPLOAD_API, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${getToken()}`,
            // ⚠ Do NOT set Content-Type here; the browser must set it with boundary
          },
          body: fd,
        });

        const payload = await res.json().catch(() => ({}));

        if (!res.ok || payload?.success === false) {
          throw new Error(
            payload?.errors?.[0] ?? payload?.message ?? `Errore chunk ${i} (HTTP ${res.status})`
          );
        }

        // Progress = chunks sent / total chunks
        setProgress(Math.round(((i + 1) / total) * 100));

        // Last chunk: server responds 202 with HLS info — same as original
        if (i === total - 1) {
          setStatus("done");
          setTimeout(onDone, 600);
        }
      }
    } catch (e: unknown) {
      if (!abortRef.current) {
        setStatus("error");
        setErrorMsg(e instanceof Error ? e.message : "Errore sconosciuto");
      }
    }
  }, [file, UPLOAD_API, getToken, targetFilename, onDone]);

  const cancel = () => {
    abortRef.current = true;
    setStatus("idle");
    setProgress(0);
  };

  // ── render ──────────────────────────────────────────────────────────────────
  return (
    <div className="modal flex flex-col gap-5 p-6 w-full" style={{ maxWidth:480, color:"#e6f0ed", fontFamily:"'Inter', sans-serif" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>📤 Carica Video</h2>
        <button
          onClick={onClose}
          style={{ background: "none", border: "none", color: "#aaa", fontSize: 20, cursor: "pointer" }}
        >
          ✕
        </button>
      </div>

      {targetFilename && (
        <p style={{ margin: 0, fontSize: 13, color: "rgba(255,255,255,.45)" }}>
          File atteso: <code style={{ color: "#86efac" }}>{targetFilename}</code>
        </p>
      )}

      {/* File picker */}
      <label style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        padding: "28px 16px",
        border: "2px dashed rgba(255,255,255,.15)",
        borderRadius: 12,
        cursor: status === "uploading" ? "not-allowed" : "pointer",
        opacity: status === "uploading" ? 0.5 : 1,
      }}>
        <span style={{ fontSize: 32 }}>🎬</span>
        <span style={{ fontSize: 14, color: "rgba(255,255,255,.5)" }}>
          {file ? file.name : "Clicca o trascina un file video"}
        </span>
        {file && (
          <span style={{ fontSize: 12, color: "rgba(255,255,255,.3)" }}>
            {(file.size / 1024 / 1024).toFixed(1)} MB
            {" · "}
            {Math.ceil(file.size / CHUNK_SIZE)} chunk
            {Math.ceil(file.size / CHUNK_SIZE) !== 1 ? "s" : ""}
          </span>
        )}
        <input
          type="file"
          accept="video/mp4,video/x-matroska,video/x-msvideo,video/quicktime,video/webm"
          style={{ display: "none" }}
          disabled={status === "uploading"}
          onChange={onFileChange}
        />
      </label>

      {/* Progress */}
      {status === "uploading" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={progressBar(progress)} />
          <p style={{ margin: 0, fontSize: 13, color: "rgba(255,255,255,.55)", textAlign: "center" }}>
            Chunk {currentChunk} / {totalChunks} — {progress}%
          </p>
        </div>
      )}

      {status === "done" && (
        <div style={{
          padding: "10px 16px",
          background: "rgba(34,197,94,.12)",
          border: "1px solid rgba(34,197,94,.3)",
          borderRadius: 10,
          color: "#86efac",
          fontSize: 14,
          textAlign: "center",
        }}>
          ✅ Upload completato! Conversione HLS in corso…
        </div>
      )}

      {status === "error" && (
        <div style={{
          padding: "10px 16px",
          background: "rgba(248,113,113,.1)",
          border: "1px solid rgba(248,113,113,.25)",
          borderRadius: 10,
          color: "#fca5a5",
          fontSize: 14,
        }}>
          ⚠ {errorMsg}
        </div>
      )}

      {/* Actions */}
      <div className="flex flex-wrap gap-2 justify-end">
        {status === "uploading" ? (
          <button style={btn(false)} onClick={cancel}>Annulla</button>
        ) : (
          <>
            <button style={btn(false)} onClick={onClose}>Chiudi</button>
            <button
              style={{ ...btn(true), opacity: !file || status === "done" ? 0.4 : 1 }}
              disabled={!file || status === "done"}
              onClick={uploadChunked}
            >
              {status === "error" ? "Riprova" : "Carica"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}