function UploadModalActions({
  hasFile,
  uploading,
  done,
  pct,
  onUpload,
  onClose
} : {
  hasFile: boolean,
  uploading: boolean,
  done: boolean,
  pct: number,
  onUpload: any,
  onClose: any
}) {
  return (
    <div style={{ display:"flex", gap:10, padding:"14px 22px", borderTop:"1px solid rgba(255,255,255,.06)" }}>
      <button className="btn btn-primary" onClick={onUpload} disabled={!hasFile || uploading || done}
        style={{ flex:1, justifyContent:"center" }}>
        {uploading ? `⬆ ${pct}%…` : done ? "✅ Completato" : "⬆ Carica File"}
      </button>
      <button className="btn btn-ghost" onClick={onClose} disabled={uploading}>
        {done ? "Chiudi" : "Annulla"}
      </button>
    </div>
  );
}

export default UploadModalActions;
