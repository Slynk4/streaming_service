function FilmCard({
        film,
        imdb,
        delay,
        onView,
        onEdit,
        onUpload,
        onStream,
        pathToQuery
    } : {
        film : any,
        imdb : any,
        delay : any,
        onView : any,
        onEdit : any,
        onUpload : any,
        onStream ?: any,
        pathToQuery : Function
    }) {

    // imdb comes from iamidiotareyoutoo.com → fields are ALL_CAPS: #TITLE, #YEAR, #IMG_POSTER
    // imdb === undefined  → still loading  (show skeleton)
    // imdb === null       → fetch failed / no result (show placeholder)
    const loaded = imdb !== undefined;

    const title  = imdb?.["#TITLE"] ?? pathToQuery(film.phath);
    const year   = imdb?.["#YEAR"]  ?? null;
    const poster = imdb?.["#IMG_POSTER"] ?? imdb?.["#IMG"] ?? null;
    const genre  = film?.genere ?? null;
    const locked = !!film.uploaded;

    return (
      <div className="card" style={{ animation:`fadeUp .4s ease both ${delay}ms` }} onClick={locked && onStream ? onStream : onView}>
        <div style={{ position:"relative", aspectRatio:"2/3", background:"rgba(255,255,255,.03)", overflow:"hidden" }}>

          {!loaded
            ? <div className="skeleton" style={{ width:"100%", height:"100%" }} />
            : poster
              ? <img src={poster} alt={title} style={{ width:"100%", height:"100%", objectFit:"cover", transition:"transform .5s" }} loading="lazy" />
              : <div style={{ width:"100%", height:"100%", display:"flex", alignItems:"center", justifyContent:"center", fontSize:40, opacity:.15 }}>🎬</div>
          }

          {film.durataFilm && (
            <div className="chip chip-gold" style={{ position:"absolute", bottom:7, right:7 }}>
              {film.durataFilm}m
            </div>
          )}
          {!locked && (
            <div
              className="chip"
              style={{
                position:"absolute",
                top:7,
                left:7,
                background:"rgba(74, 222, 128, .18)",
                border:"1px solid rgba(74, 222, 128, .4)",
                color:"#86efac",
              }}
            >
              modificabile
            </div>
          )}
          {film.watchlist && (
            <div
              className="chip"
              style={{
                position:"absolute",
                top:7,
                right:7,
                background:"rgba(245, 166, 35, .18)",
                border:"1px solid rgba(245, 166, 35, .45)",
                color:"#f5c36b",
              }}
            >
              Watchlist
            </div>
          )}

          <button
            className="btn btn-ghost btn-sm card-info-btn"
            title="Dettagli"
            onClick={e => { e.stopPropagation(); onView(); }}
          >ⓘ</button>

          <div className="card-actions">
            {!locked && <button className="btn btn-ghost btn-sm"  onClick={e => { e.stopPropagation(); onEdit(); }}>✏</button>}
            {!locked && <button className="btn btn-upload btn-sm" onClick={e => { e.stopPropagation(); onUpload(); }}>⬆ File</button>}
          </div>
        </div>

        <div style={{ padding:"10px 12px" }}>
          <p style={{ fontSize:13, fontWeight:600, lineHeight:1.35, display:"-webkit-box", WebkitLineClamp:2, WebkitBoxOrient:"vertical", overflow:"hidden", marginBottom:3 }}>
            {title || "—"}
          </p>
          <p style={{ fontSize:11, color:"rgba(255,255,255,.3)" }}>{year ?? "—"}</p>
          <p className="film-card-genre" style={{ fontSize:11, color:"rgba(245,195,107,.9)", marginTop:2 }}>{genre || "Genere non impostato"}</p>
        </div>
      </div>
    );
}

export default FilmCard;