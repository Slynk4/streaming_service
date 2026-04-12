function UploadDropZone({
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
  onRemoveFile
} : {
  done: boolean,
  hasFile: boolean,
  dragOver: boolean,
  uploading: boolean,
  fileObj: any,
  fileSize: any,
  onDrop: any,
  onDragOver: any,
  onDragLeave: any,
  onClick: any,
  onRemoveFile: any
}) {
  return (
    <div
      className={`drop-zone${dragOver ? " over" : ""}${hasFile ? " has-file" : ""}`}
      onClick={onClick}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      style={{ cursor: uploading || done ? "default" : "pointer", opacity: uploading ? .75 : 1 }}
    >
      {done ? (
        <div>
          <div style={{ fontSize:40, marginBottom:8 }}>✅</div>
          <p style={{ fontSize:14, fontWeight:600, color:"#4ade80" }}>File caricato con successo!</p>
        </div>
      ) : hasFile ? (
        <div style={{ display:"flex", alignItems:"center", gap:12 }}>
          <span style={{ fontSize:28, flexShrink:0 }}>🎬</span>
          <div style={{ textAlign:"left", flex:1, minWidth:0 }}>
            <p style={{ fontSize:13, fontWeight:600, color:"#e6f0ed", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{fileObj.name}</p>
            <p style={{ fontSize:11, color:"rgba(255,255,255,.3)", marginTop:2 }}>{fileSize}</p>
          </div>
          {!uploading && (
            <button
              onClick={onRemoveFile}
              style={{ background:"rgba(248,113,113,.15)", border:"1px solid rgba(248,113,113,.25)", color:"#fca5a5", borderRadius:6, padding:"4px 10px", fontSize:11, cursor:"pointer", flexShrink:0 }}
            >
              ✕
            </button>
          )}
        </div>
      ) : (
        <div>
          <div style={{ fontSize:36, marginBottom:10 }}>📁</div>
          <p style={{ fontSize:13, fontWeight:600, color:"rgba(255,255,255,.6)", marginBottom:4 }}>Trascina il file video qui</p>
          <p style={{ fontSize:11, color:"rgba(255,255,255,.3)" }}>oppure <span style={{ color:"#e8734a", fontWeight:600 }}>clicca per sfogliare</span></p>
          <p style={{ fontSize:10, color:"rgba(255,255,255,.18)", marginTop:10 }}>MP4 · MKV · AVI · MOV · WEBM</p>
        </div>
      )}
    </div>
  );
}

export default UploadDropZone;
