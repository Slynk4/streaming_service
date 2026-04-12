function UploadDestination({ film } : { film: any }) {
  return (
    <div style={{ background:"rgba(255,255,255,.03)", borderRadius:9, padding:"10px 14px" }}>
      <p className="label" style={{ marginBottom:4 }}>Destinazione sul server</p>
      <p style={{ fontSize:12, fontFamily:"monospace", color:"#f5a623", wordBreak:"break-all" }}>
        /uploads/films/{String(film?.phath || "").replace(/\.[^/.]+$/, "")}/{film.phath}
      </p>
    </div>
  );
}

export default UploadDestination;
