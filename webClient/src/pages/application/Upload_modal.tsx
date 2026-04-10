import { useRef, useState } from "react";

function UploadModal({ 
        film, 
        onClose, 
        onDone,
        UPLOAD_API,
        getToken
    } : {
        film : any,
        onClose : any,
        onDone :any,
        UPLOAD_API : any,
        getToken : any
    }) {
    const [fileObj,   setFileObj] : any   = useState(null);
    const [dragOver,  setDragOver]  = useState(false);
    const [uploading, setUploading] = useState(false);
    const [pct,       setPct]       = useState(0);
    const [err,       setErr]       = useState(null);
    const [done,      setDone]      = useState(false);
    const fileInputRef : any = useRef(null);
  
    const handleFile = (file : any) => {
      if (!file || uploading || done) return;
      setFileObj(file);
      setErr(null);
    };
  
    const handleDrop = (e : any) => {
      e.preventDefault();
      setDragOver(false);
      handleFile(e.dataTransfer.files[0]);
    };
  
    const doUpload = () => new Promise((resolve, reject) => {
      const fd = new FormData();
      fd.append("film", fileObj);
      fd.append("filename", film.phath);

      const xhr = new XMLHttpRequest();
      xhr.open("POST", UPLOAD_API, true);
      // 20 minutes for large video files
      xhr.timeout = 20 * 60 * 1000;
      xhr.setRequestHeader("Authorization", `Bearer ${getToken()}`);

      xhr.upload.onprogress = (e) => {
        if (!e.lengthComputable) return;
        const value = Math.round((e.loaded / e.total) * 100);
        setPct(Math.max(1, Math.min(100, value)));
      };

      xhr.onload = () => {
        let res : any = null;
        try {
          res = JSON.parse(xhr.responseText || "{}");
        } catch {
          const raw = (xhr.responseText || "").trim();
          const preview = raw ? ` Dettaglio: ${raw.slice(0, 180)}` : " Risposta vuota.";
          reject(new Error(`Risposta non valida dal server (HTTP ${xhr.status}).${preview}`));
          return;
        }

        if (xhr.status >= 200 && xhr.status < 300 && res.success) {
          setPct(100);
          resolve(res.data?.path);
          return;
        }

        reject(new Error(res.errors?.[0] || res.message || `Errore upload (HTTP ${xhr.status})`));
      };

      xhr.ontimeout = () => {
        reject(new Error("Timeout upload: il file sta impiegando troppo tempo. Riprova con una rete piu stabile."));
      };

      xhr.onerror = () => {
        reject(new Error("Errore di rete durante l'upload"));
      };

      xhr.send(fd);
    });
  
    const handleUpload = async () => {
      if (!fileObj || uploading || done) return;
      setErr(null);
      setUploading(true);
      setPct(0);
      try {
        await doUpload();
        setDone(true);
        setTimeout(onDone, 200);
      } catch (e : any) {
        setErr(e.message);
      } finally {
        setUploading(false);
      }
    };
  
    const fileSize = fileObj ? (fileObj.size / (1024 * 1024)).toFixed(1) + " MB" : null;
    const hasFile  = !!fileObj;
  
    return (
      <div className="modal" style={{ maxWidth:460 }}>
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"16px 22px", borderBottom:"1px solid rgba(255,255,255,.06)" }}>
          <div>
            <h3 style={{ fontWeight:700, fontSize:15 }}>⬆ Carica File Video</h3>
            <p style={{ fontSize:11, color:"rgba(255,255,255,.3)", marginTop:2 }}>
              Film #{film.filmId} · <span style={{ color:"#f5a623" }}>{film.phath}</span>
            </p>
          </div>
          <button onClick={onClose} disabled={uploading}
            style={{ background:"none", border:"none", color:"rgba(255,255,255,.3)", fontSize:22, cursor: uploading ? "not-allowed" : "pointer", lineHeight:1 }}>×</button>
        </div>
  
        <div style={{ padding:22, display:"flex", flexDirection:"column", gap:18 }}>
  
          {/* Drop zone */}
          <div
            className={`drop-zone${dragOver ? " over" : ""}${hasFile ? " has-file" : ""}`}
            onClick={() => !uploading && !done && fileInputRef.current?.click()}
            onDragOver={e => { e.preventDefault(); if (!uploading && !done) setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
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
                  <button onClick={e => { e.stopPropagation(); setFileObj(null); setErr(null); setPct(0); }}
                    style={{ background:"rgba(248,113,113,.15)", border:"1px solid rgba(248,113,113,.25)", color:"#fca5a5", borderRadius:6, padding:"4px 10px", fontSize:11, cursor:"pointer", flexShrink:0 }}>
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
  
          <input ref={fileInputRef} type="file" accept="video/*,.mkv,.avi,.mov,.webm,.mp4"
            onChange={(e : any)=> handleFile(e.target.files[0])} style={{ display:"none" }} />
  
          {/* Progress bar */}
          {uploading && (
            <div>
              <div style={{ display:"flex", justifyContent:"space-between", marginBottom:6 }}>
                <p style={{ fontSize:12, color:"rgba(255,255,255,.5)" }}>Upload MP4 in corso...</p>
                <p style={{ fontSize:12, color:"#e8734a", fontWeight:700 }}>{pct}%</p>
              </div>
              <div style={{ height:6, background:"rgba(255,255,255,.08)", borderRadius:6, overflow:"hidden" }}>
                <div style={{ height:"100%", width:`${pct}%`, background:"linear-gradient(90deg,#e8734a,#f5a623)", borderRadius:6, transition:"width .25s" }} />
              </div>
            </div>
          )}
  
          {/* Error */}
          {err && (
            <div style={{ background:"rgba(248,113,113,.1)", border:"1px solid rgba(248,113,113,.25)", color:"#fca5a5", borderRadius:8, padding:"10px 14px", fontSize:13 }}>
              ⚠ {err}
            </div>
          )}
  
          {/* Destination path */}
          <div style={{ background:"rgba(255,255,255,.03)", borderRadius:9, padding:"10px 14px" }}>
            <p className="label" style={{ marginBottom:4 }}>Destinazione sul server</p>
            <p style={{ fontSize:12, fontFamily:"monospace", color:"#f5a623", wordBreak:"break-all" }}>
              /uploads/films/{String(film?.phath || "").replace(/\.[^/.]+$/, "")}/{film.phath}
            </p>
          </div>
        </div>
  
        <div style={{ display:"flex", gap:10, padding:"14px 22px", borderTop:"1px solid rgba(255,255,255,.06)" }}>
          <button className="btn btn-primary" onClick={handleUpload} disabled={!hasFile || uploading || done}
            style={{ flex:1, justifyContent:"center" }}>
            {uploading ? `⬆ ${pct}%…` : done ? "✅ Completato" : "⬆ Carica File"}
          </button>
          <button className="btn btn-ghost" onClick={onClose} disabled={uploading}>
            {done ? "Chiudi" : "Annulla"}
          </button>
        </div>
      </div>
    );
  }

  export default UploadModal;