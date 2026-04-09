import { useRef } from "react";

function ViewModal({ 
        film, 
        imdb, 
        onClose, 
        onEdit, 
        onUpload,
        onDelete,
        pathToQuery,
        onWatchProgress,
        onWatchEnded
    } : {
        film : any,
        imdb : any,
        onClose : any,
        onEdit : any,
        onUpload : any,
        onDelete : any,
        pathToQuery : any,
        onWatchProgress : (seconds: number) => void,
        onWatchEnded : (seconds: number) => void
    }) {
    // iamidiotareyoutoo.com uses ALL_CAPS keys: #TITLE, #YEAR, #IMG_POSTER, #ACTORS, #AKA, #RANK
    const title  = imdb?.["#TITLE"]  ?? pathToQuery(film.phath);
    const year   = imdb?.["#YEAR"]   ?? "—";
    const poster = imdb?.["#IMG_POSTER"] ?? imdb?.["#IMG"] ?? null;
    const actors = imdb?.["#ACTORS"] ?? null;
    const aka    = imdb?.["#AKA"]    ?? null;
    const rank   = imdb?.["#RANK"]   ?? null;
    const videoUrl = `http://localhost/uploads/films/${encodeURIComponent(film.phath || "")}`;
    const locked = !!film.uploaded;
    const lastSentRef = useRef(0);
  
    return (
      <div className="modal" style={{ maxWidth:600, maxHeight:"90vh", overflowY:"auto" }}>
        <div style={{ display:"flex", gap:20, padding:24 }}>
          <div style={{ flexShrink:0, width:130, aspectRatio:"2/3", borderRadius:12, overflow:"hidden", background:"rgba(255,255,255,.04)" }}>
            {poster
              ? <img src={poster} alt={title} style={{ width:"100%", height:"100%", objectFit:"cover" }} />
              : <div style={{ width:"100%", height:"100%", display:"flex", alignItems:"center", justifyContent:"center", fontSize:32, opacity:.15 }}>🎬</div>
            }
          </div>
          <div style={{ flex:1, minWidth:0 }}>
            <p className="label" style={{ color:"#e8734a", marginBottom:4 }}>Film #{film.filmId}</p>
            <h2 style={{ fontSize:20, fontWeight:700, lineHeight:1.25, marginBottom:4 }}>{title}</h2>
            {locked && (
              <p style={{ fontSize:12, color:"#86efac", marginBottom:10 }}>
                Uploaded: modifica e nuovo upload disabilitati.
              </p>
            )}
            {aka && (
              <p style={{ fontSize:12, color:"rgba(255,255,255,.35)", fontStyle:"italic", marginBottom:14 }}>{aka}</p>
            )}
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8, marginBottom:16 }}>
              {[["Anno", year], ["Durata", `${film.durataFilm} min`], ["Rank", rank ? `#${rank}` : "—"], ["Watchlist", film.watchlist ? "Si" : "No"]].map(([l, v]) => (
                <div key={l} className="meta-box">
                  <p className="label">{l}</p>
                  <p style={{ fontSize:13, fontWeight:600, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{v}</p>
                </div>
              ))}
            </div>
            {actors && (
              <div style={{ marginBottom:14 }}>
                <p className="label">Cast</p>
                <p style={{ fontSize:13, color:"rgba(230,240,237,.7)", lineHeight:1.6 }}>{actors}</p>
              </div>
            )}
            <div style={{ marginBottom:14 }}>
              <p className="label">File</p>
              <p style={{ fontSize:12, fontFamily:"monospace", color:"#f5a623", wordBreak:"break-all" }}>{film.phath}</p>
            </div>
            {film.phath && (
              <div style={{ marginBottom:8 }}>
                <p className="label" style={{ marginBottom:6 }}>Video</p>
                <video
                  controls
                  preload="metadata"
                  style={{ width:"100%", borderRadius:10, background:"rgba(0,0,0,.4)" }}
                  src={videoUrl}
                  onTimeUpdate={(e) => {
                    const current = Math.floor(e.currentTarget.currentTime || 0);
                    if (current - lastSentRef.current >= 5) {
                      lastSentRef.current = current;
                      onWatchProgress(current);
                    }
                  }}
                  onEnded={(e) => {
                    const current = Math.floor(e.currentTarget.currentTime || 0);
                    onWatchEnded(current);
                  }}
                >
                  Il browser non supporta il tag video.
                </video>
              </div>
            )}
          </div>
        </div>
        <div style={{ display:"flex", gap:10, padding:"14px 24px", borderTop:"1px solid rgba(255,255,255,.06)" }}>
          {!locked && <button className="btn btn-primary" onClick={onEdit}>✏ Modifica</button>}
          {!locked && <button className="btn btn-upload" style={{ padding:"9px 16px", fontSize:13 }} onClick={onUpload}>⬆ Carica File</button>}
          <button className="btn btn-danger" style={{ marginLeft:"auto", paddingLeft: "10px", paddingRight: "10px" }} onClick={onDelete}>🗑 Elimina</button>
          <button className="btn btn-ghost"  onClick={onClose}>Chiudi</button>
        </div>
      </div>
    );
}

export default ViewModal;