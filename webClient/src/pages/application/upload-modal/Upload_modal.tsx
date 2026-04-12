import { useRef, useState } from "react";
import UploadModalHeader from "./Upload_modal_header.tsx";
import UploadDropZone from "./Upload_modal_dropzone.tsx";
import UploadProgress from "./Upload_modal_progress.tsx";
import UploadError from "./Upload_modal_error.tsx";
import UploadDestination from "./Upload_modal_destination.tsx";
import UploadModalActions from "./Upload_modal_actions.tsx";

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
        <UploadModalHeader film={film} onClose={onClose} uploading={uploading} />
  
        <div style={{ padding:22, display:"flex", flexDirection:"column", gap:18 }}>
          <UploadDropZone
            done={done}
            hasFile={hasFile}
            dragOver={dragOver}
            uploading={uploading}
            fileObj={fileObj}
            fileSize={fileSize}
            onDrop={handleDrop}
            onDragOver={(e : any) => { e.preventDefault(); if (!uploading && !done) setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onClick={() => !uploading && !done && fileInputRef.current?.click()}
            onRemoveFile={(e : any) => {
              e.stopPropagation();
              setFileObj(null);
              setErr(null);
              setPct(0);
            }}
          />
  
          <input ref={fileInputRef} type="file" accept="video/*,.mkv,.avi,.mov,.webm,.mp4"
            onChange={(e : any)=> handleFile(e.target.files[0])} style={{ display:"none" }} />
  
          <UploadProgress uploading={uploading} pct={pct} />
  
          <UploadError err={err} />
  
          <UploadDestination film={film} />
        </div>
  
        <UploadModalActions
          hasFile={hasFile}
          uploading={uploading}
          done={done}
          pct={pct}
          onUpload={handleUpload}
          onClose={onClose}
        />
      </div>
    );
  }

  export default UploadModal;