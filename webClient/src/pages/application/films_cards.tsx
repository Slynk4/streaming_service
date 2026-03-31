function FilmCard({ 
        film, 
        imdb, 
        delay, 
        onView, 
        onEdit, 
        onUpload, 
        onDelete,
        pathToQuery
    } : {
        film : any, 
        imdb : any, 
        delay : any, 
        onView : any, 
        onEdit : any, 
        onUpload : any, 
        onDelete : any,
        pathToQuery : Function
    }) {

    const title  = imdb?.["#Title"]      ?? pathToQuery(film.phath);
    const year   = imdb?.["#Year"]       ?? null;
    const poster = imdb?.["#Poster"] ?? null;
    const loaded = imdb !== undefined;
  
    // error here

    return (
      <div className="card" style={{ animation:`fadeUp .4s ease both ${delay}ms` }} onClick={onView}>
        <div style={{ position:"relative", aspectRatio:"2/3", background:"rgba(255,255,255,.03)", overflow:"hidden" }}>
          {!loaded ? <div className="skeleton" style={{ width:"100%", height:"100%" }} />
            : poster ? <img src={poster} alt={title} style={{ width:"100%", height:"100%", objectFit:"cover", transition:"transform .5s" }} loading="lazy" />
            : <div style={{ width:"100%", height:"100%", display:"flex", alignItems:"center", justifyContent:"center", fontSize:40, opacity:.15 }}>🎬</div>
          }
          {film.durataFilm && <div className="chip chip-gold" style={{ position:"absolute", bottom:7, right:7 }}>{film.durataFilm}m</div>}
          <div className="card-actions" onClick={e => e.stopPropagation()}>
            <button className="btn btn-ghost btn-sm"  onClick={onEdit}>✏</button>
            <button className="btn btn-upload btn-sm" onClick={onUpload}>⬆ File</button>
            <button className="btn btn-danger btn-sm" onClick={onDelete}>🗑</button>
          </div>
        </div>
        <div style={{ padding:"10px 12px" }}>
          <p style={{ fontSize:13, fontWeight:600, lineHeight:1.35, display:"-webkit-box", WebkitLineClamp:2, WebkitBoxOrient:"vertical", overflow:"hidden", marginBottom:3 }}>{title || "—"}</p>
          <p style={{ fontSize:11, color:"rgba(255,255,255,.3)" }}>{year ?? "—"}</p>
        </div>
      </div>
    );
  }
  export default FilmCard;