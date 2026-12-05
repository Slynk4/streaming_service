// @ts-nocheck
import { useCallback, useRef } from "react";
import { useDropzone } from "react-dropzone";
import { episodeLabels } from "../episodeNumber";

const VIDEO_EXTS = ["mp4", "mkv", "avi", "mov", "webm"];
const isVideoFile = (f: File) => {
  const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
  return VIDEO_EXTS.includes(ext);
};

// ─── Film dropzone (single file) ──────────────────────────────────────────────
function FilmDropZone({
  done,
  dragOver,
  uploading,
  fileObj,
  fileSize,
  onDrop,
  onDragOver,
  onDragLeave,
  onClick,
  onRemoveFile,
}: {
  done: boolean;
  dragOver: boolean;
  uploading: boolean;
  fileObj: File | null;
  fileSize: string;
  onDrop: React.DragEventHandler;
  onDragOver: React.DragEventHandler;
  onDragLeave: React.DragEventHandler;
  onClick: () => void;
  onRemoveFile: (e: React.MouseEvent) => void;
}) {
  const hasFile = !!fileObj;
  return (
    <div
      className={`drop-zone${dragOver ? " over" : ""}${hasFile ? " has-file" : ""}`}
      onClick={onClick}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      style={{ cursor: uploading || done ? "default" : "pointer", opacity: uploading ? 0.75 : 1 }}
    >
      {done ? (
        <div>
          <div style={{ fontSize: 40, marginBottom: 8 }}>✅</div>
          <p style={{ fontSize: 14, fontWeight: 600, color: "#4ade80" }}>File caricato con successo!</p>
        </div>
      ) : hasFile ? (
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span style={{ fontSize: 28, flexShrink: 0 }}>🎬</span>
          <div style={{ textAlign: "left", flex: 1, minWidth: 0 }}>
            <p style={{ fontSize: 13, fontWeight: 600, color: "#e6f0ed", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {fileObj!.name}
            </p>
            <p style={{ fontSize: 11, color: "rgba(255,255,255,.3)", marginTop: 2 }}>{fileSize}</p>
          </div>
          {!uploading && (
            <button
              onClick={onRemoveFile}
              style={{ background: "rgba(248,113,113,.15)", border: "1px solid rgba(248,113,113,.25)", color: "#fca5a5", borderRadius: 6, padding: "4px 10px", fontSize: 11, cursor: "pointer", flexShrink: 0 }}
            >
              ✕
            </button>
          )}
        </div>
      ) : (
        <div>
          <div style={{ fontSize: 36, marginBottom: 10 }}>📁</div>
          <p style={{ fontSize: 13, fontWeight: 600, color: "rgba(255,255,255,.6)", marginBottom: 4 }}>Trascina il file video qui</p>
          <p style={{ fontSize: 11, color: "rgba(255,255,255,.3)" }}>
            oppure <span style={{ color: "#e8734a", fontWeight: 600 }}>clicca per sfogliare</span>
          </p>
          <p style={{ fontSize: 10, color: "rgba(255,255,255,.18)", marginTop: 10 }}>MP4 · MKV · AVI · MOV · WEBM</p>
        </div>
      )}
    </div>
  );
}

// ─── Series dropzone (folder) ─────────────────────────────────────────────────
function SerieDropZone({
  done,
  uploading,
  files,
  onFilesSelected,
  onRemoveFile,
}: {
  done: boolean;
  uploading: boolean;
  files: File[];
  onFilesSelected: (files: File[]) => void;
  onRemoveFile: (index: number) => void;
}) {
  const folderInputRef = useRef<HTMLInputElement>(null);

  const onDrop = useCallback(
    (acceptedFiles: File[]) => {
      const videos = acceptedFiles.filter(isVideoFile);
      if (videos.length > 0) onFilesSelected(videos);
    },
    [onFilesSelected]
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    noClick: true,          // we handle click ourselves to use webkitdirectory
    multiple: true,
    accept: {
      "video/mp4": [".mp4"],
      "video/x-matroska": [".mkv"],
      "video/x-msvideo": [".avi"],
      "video/quicktime": [".mov"],
      "video/webm": [".webm"],
    },
  });

  const handleFolderInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []).filter(isVideoFile);
    if (picked.length > 0) onFilesSelected(picked);
    // Reset so same folder can be re-selected
    e.target.value = "";
  };

  const labels = episodeLabels(files.map((f) => f.name));

  return (
    <div>
      {/* hidden folder input */}
      <input
        ref={folderInputRef}
        type="file"
        // @ts-ignore — webkitdirectory is non-standard but widely supported
        webkitdirectory=""
        multiple
        style={{ display: "none" }}
        onChange={handleFolderInputChange}
        disabled={uploading || done}
      />

      {/* Drop area */}
      <div
        {...getRootProps()}
        className={`drop-zone${isDragActive ? " over" : ""}${files.length > 0 ? " has-file" : ""}`}
        style={{ cursor: uploading || done ? "default" : "pointer", opacity: uploading ? 0.75 : 1, marginBottom: 12 }}
      >
        <input {...getInputProps()} />
        {done ? (
          <div>
            <div style={{ fontSize: 40, marginBottom: 8 }}>✅</div>
            <p style={{ fontSize: 14, fontWeight: 600, color: "#4ade80" }}>Episodi caricati con successo!</p>
          </div>
        ) : files.length > 0 ? (
          <div>
            <div style={{ fontSize: 28, marginBottom: 6 }}>📺</div>
            <p style={{ fontSize: 13, fontWeight: 600, color: "#e6f0ed" }}>
              {files.length} episod{files.length === 1 ? "io" : "i"} pronti
            </p>
            <p style={{ fontSize: 11, color: "rgba(255,255,255,.3)", marginTop: 2 }}>Trascina altri episodi o clicca per cambiare cartella</p>
          </div>
        ) : (
          <div>
            <div style={{ fontSize: 36, marginBottom: 10 }}>📂</div>
            <p style={{ fontSize: 13, fontWeight: 600, color: "rgba(255,255,255,.6)", marginBottom: 4 }}>Trascina la cartella della serie qui</p>
            <p style={{ fontSize: 11, color: "rgba(255,255,255,.3)" }}>
              oppure{" "}
              <span
                style={{ color: "#e8734a", fontWeight: 600, cursor: "pointer" }}
                onClick={(e) => { e.stopPropagation(); folderInputRef.current?.click(); }}
              >
                clicca per selezionare cartella
              </span>
            </p>
            <p style={{ fontSize: 10, color: "rgba(255,255,255,.18)", marginTop: 10 }}>MP4 · MKV · AVI · MOV · WEBM</p>
          </div>
        )}
      </div>

      {/* Episode list */}
      {files.length > 0 && !done && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 200, overflowY: "auto" }}>
          {files.map((f, i) => (
            <div
              key={f.name + i}
              style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 10px", borderRadius: 8, background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.07)" }}
            >
              <span style={{ fontSize: 16, flexShrink: 0 }}>🎬</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{ fontSize: 12, fontWeight: 600, color: "#e6f0ed", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  Ep {labels[i]} — {f.name}
                </p>
                <p style={{ fontSize: 10, color: "rgba(255,255,255,.3)", marginTop: 1 }}>
                  {(f.size / 1024 / 1024).toFixed(1)} MB
                </p>
              </div>
              {!uploading && (
                <button
                  onClick={() => onRemoveFile(i)}
                  style={{ background: "rgba(248,113,113,.15)", border: "1px solid rgba(248,113,113,.25)", color: "#fca5a5", borderRadius: 5, padding: "3px 8px", fontSize: 11, cursor: "pointer", flexShrink: 0 }}
                >
                  ✕
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Main export ──────────────────────────────────────────────────────────────
function UploadDropZone({
  mode = "film",
  done,
  hasFile,
  dragOver,
  uploading,
  fileObj,
  fileSize,
  onDrop,
  onDragOver,
  onDragLeave,
  onClick,
  onRemoveFile,
  // Serie props
  serieFiles,
  onSerieFilesSelected,
  onSerieRemoveFile,
}: {
  mode?: "film" | "serie";
  done: boolean;
  hasFile: boolean;
  dragOver: boolean;
  uploading: boolean;
  fileObj: File | null;
  fileSize: string;
  onDrop: React.DragEventHandler;
  onDragOver: React.DragEventHandler;
  onDragLeave: React.DragEventHandler;
  onClick: () => void;
  onRemoveFile: (e: React.MouseEvent) => void;
  serieFiles?: File[];
  onSerieFilesSelected?: (files: File[]) => void;
  onSerieRemoveFile?: (index: number) => void;
}) {
  if (mode === "serie") {
    return (
      <SerieDropZone
        done={done}
        uploading={uploading}
        files={serieFiles ?? []}
        onFilesSelected={onSerieFilesSelected ?? (() => {})}
        onRemoveFile={onSerieRemoveFile ?? (() => {})}
      />
    );
  }

  return (
    <FilmDropZone
      done={done}
      dragOver={dragOver}
      uploading={uploading}
      fileObj={fileObj}
      fileSize={fileSize}
      onDrop={onDrop}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onClick={onClick}
      onRemoveFile={onRemoveFile}
    />
  );
}

export default UploadDropZone;