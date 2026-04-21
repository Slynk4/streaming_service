function UploadError({ err } : { err: any }) {
  if (!err) return null;

  return (
    <div style={{ background:"rgba(248,113,113,.1)", border:"1px solid rgba(248,113,113,.25)", color:"#fca5a5", borderRadius:8, padding:"10px 14px", fontSize:13 }}>
      ⚠ {err}
    </div>
  );
}

export default UploadError;
