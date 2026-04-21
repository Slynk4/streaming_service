function UploadModalHeader({
  film,
  onClose,
  uploading
} : {
  film: any,
  onClose: any,
  uploading: boolean
}) {
  return (
    <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"16px 22px", borderBottom:"1px solid rgba(255,255,255,.06)" }}>
      <div>
        <h3 style={{ fontWeight:700, fontSize:15 }}>⬆ Carica File Video</h3>
        <p style={{ fontSize:11, color:"rgba(255,255,255,.3)", marginTop:2 }}>
          Film #{film.filmId} · <span style={{ color:"#f5a623" }}>{film.phath}</span>
        </p>
      </div>
      <button
        onClick={onClose}
        disabled={uploading}
        style={{ background:"none", border:"none", color:"rgba(255,255,255,.3)", fontSize:22, cursor: uploading ? "not-allowed" : "pointer", lineHeight:1 }}
      >
        ×
      </button>
    </div>
  );
}

export default UploadModalHeader;
