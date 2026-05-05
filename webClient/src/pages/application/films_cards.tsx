function FilmCard({ 
        film, 
        imdb, 
        delay, 
        onView, 
        onEdit, 
        onUpload,
        pathToQuery
    } : {
        film : any, 
        imdb : any, 
        delay : any, 
        onView : any, 
        onEdit : any, 
        onUpload : any, 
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
      <div 
        className="card flex flex-col w-full mx-auto" 
        style={{ animation:`fadeUp .4s ease both ${delay}ms` }} 
        onClick={onView}
      >
        <div className="relative aspect-[2/3] bg-white/5 overflow-hidden group">
          {!loaded
            ? <div className="skeleton w-full h-full" />
            : poster
              ? <img src={poster} alt={title} className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105" loading="lazy" />
              : <div className="w-full h-full flex items-center justify-center text-3xl sm:text-4xl opacity-15">🎬</div>
          }

          {film.durataFilm && (
            <div className="chip chip-gold absolute bottom-1.5 right-1.5 sm:bottom-2 sm:right-2 text-[9px] sm:text-[11px]">
              {film.durataFilm}m
            </div>
          )}
          {!locked && (
            <div
              className="chip absolute top-1.5 left-1.5 sm:top-2 sm:left-2 bg-green-400/20 border border-green-400/40 text-green-300 text-[9px] sm:text-[11px]"
            >
              modificabile
            </div>
          )}
          {film.watchlist && (
            <div
              className="chip absolute top-1.5 right-1.5 sm:top-2 sm:right-2 bg-amber-500/20 border border-amber-500/40 text-amber-400 text-[9px] sm:text-[11px]"
            >
              Watchlist
            </div>
          )}

          <div className="card-actions" onClick={e => e.stopPropagation()}>
            {!locked && <button className="btn btn-ghost btn-sm text-[10px] sm:text-[11px]"  onClick={onEdit}>✏</button>}
            {!locked && <button className="btn btn-upload btn-sm text-[10px] sm:text-[11px]" onClick={onUpload}>⬆ File</button>}
          </div>
        </div>

        <div className="p-2 sm:p-3 flex flex-col flex-grow justify-start">
          <p className="text-xs sm:text-[13px] font-semibold leading-snug line-clamp-2 mb-1">
            {title || "—"}
          </p>
          <p className="text-[10px] sm:text-[11px] text-white/30">{year ?? "—"}</p>
          <p className="text-[10px] sm:text-[11px] text-amber-300/90 mt-0.5">{genre || "Genere non impostato"}</p>
        </div>
      </div>
    );
}

export default FilmCard;