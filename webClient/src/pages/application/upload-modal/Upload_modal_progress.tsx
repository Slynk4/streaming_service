function UploadProgress({ uploading, pct } : { uploading: boolean, pct: number }) {
  if (!uploading) return null;

  return (
    <div>
      <div style={{ display:"flex", justifyContent:"space-between", marginBottom:6 }}>
        <p style={{ fontSize:12, color:"rgba(255,255,255,.5)" }}>Upload MP4 in corso...</p>
        <p style={{ fontSize:12, color:"#e8734a", fontWeight:700 }}>{pct}%</p>
      </div>
      <div style={{ height:6, background:"rgba(255,255,255,.08)", borderRadius:6, overflow:"hidden" }}>
        <div style={{ height:"100%", width:`${pct}%`, background:"linear-gradient(90deg,#e8734a,#f5a623)", borderRadius:6, transition:"width .25s" }} />
      </div>
    </div>
  );
}

export default UploadProgress;
