import { useEffect, useRef, useState } from "react";

const GENRE_API = "https://stream.slynk.org/filmms.php/genre";

const FALLBACK_GENRES = [
  "Action", "Adventure", "Animation", "Biography", "Comedy", "Crime",
  "Documentary", "Drama", "Family", "Fantasy", "History", "Horror",
  "Music", "Mystery", "Romance", "Sci-Fi", "Sport", "Thriller", "War", "Western",
];

function useGenreOptions(token?: string): string[] {
  const [genres, setGenres] = useState<string[]>(FALLBACK_GENRES);
  useEffect(() => {
    fetch(GENRE_API, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then(r => r.json())
      .then(d => { if (Array.isArray(d?.data) && d.data.length > 0) setGenres(d.data); })
      .catch(() => {});
  }, []);
  return genres;
}


function FormModal({
      film,
      onClose,
      onSave,
      pathToQuery,
      IMDB_API,
      token,
    } : {
      film : any,
      onClose : any,
      onSave : any,
      pathToQuery : any,
      IMDB_API : any,
      token?: string,
    }) {
  const GENRE_OPTIONS = useGenreOptions(token);
  const isEdit = !!film.filmId;
  const parsedExistingGenres = Array.isArray(film.generi)
    ? film.generi
    : String(film.genere || "")
        .split(",")
        .map((g: string) => g.trim())
        .filter(Boolean);

  const [form,        setForm]        = useState({
    durataFilm: film.durataFilm ?? "",
    phath: film.phath ?? "",
    generi: parsedExistingGenres,
    watchlist: !!film.watchlist
  });

  const [imdbResults, setImdbResults] = useState([]);
  const [imdbLoading, setImdbLoading] = useState(false);
  const [genreInput, setGenreInput] = useState("");
  const debounce : any = useRef(null);
  const set = (k: string, v: any) => setForm(f => ({ ...f, [k]: v }));
  const genreDatalistId = "genre-options-list";

  useEffect(() => {

    clearTimeout(debounce.current);
    const q = pathToQuery(form.phath);

    if (!q) { setImdbResults([]); return; }

    debounce.current = setTimeout(async () => {
      setImdbLoading(true);
      try {
        const res  = await fetch(IMDB_API(q));
        const data = await res.json();
        setImdbResults(Array.isArray(data?.description) ? data.description.slice(0, 4) : []);
      } catch { setImdbResults([]); }
      finally  { setImdbLoading(false); }
    }, 700);
  }, [form.phath]);

  const pickResult = (r: any) => {
    const title = r["#TITLE"] || r["#Title"] || "";
    const slug = title.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");
    set("phath", `${slug}.mp4`);
    setImdbResults([]);
  };

  const addGenre = (rawGenre: string) => {
    const cleaned = String(rawGenre || "").trim();
    if (!cleaned) return;
    if (cleaned.length > 20) return;
    const alreadySelected = form.generi.some((g: string) => g.toLowerCase() === cleaned.toLowerCase());
    if (alreadySelected) {
      setGenreInput("");
      return;
    }
    set("generi", [...form.generi, cleaned]);
    setGenreInput("");
  };

  const removeGenre = (genreToRemove: string) => {
    set("generi", form.generi.filter((g: string) => g !== genreToRemove));
  };

  const valid = form.phath.trim() && form.durataFilm !== "";

  window.scrollTo(0,0);

  return ( <div className="modal" style={{ maxWidth:460 }}>
      <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"16px 22px", borderBottom:"1px solid rgba(255,255,255,.06)" }}>
        <h3 style={{ fontWeight:700, fontSize:15 }}>{isEdit ? "✏ Modifica Film" : "➕ Aggiungi Film"}</h3>
        <button onClick={onClose} style={{ background:"none", border:"none", color:"rgba(255,255,255,.3)", fontSize:22, cursor:"pointer", lineHeight:1 }}>×</button>
      </div>

      <div style={{ padding:22, display:"flex", flexDirection:"column", gap:18 }}>
        {!isEdit && (
          <div style={{ background:"rgba(245,166,35,.08)", border:"1px solid rgba(245,166,35,.2)", borderRadius:10, padding:"10px 14px", fontSize:12, color:"rgba(245,166,35,.85)", lineHeight:1.6 }}>
            💡 Prima salva il film, poi si aprirà automaticamente il pannello per caricare il file video.
          </div>
        )}

        <div>
          <p className="label" style={{ marginBottom:6 }}>Nome file <span style={{ color:"#e8734a" }}>*</span></p>
          <input value={form.phath} onChange={e => set("phath", e.target.value)} placeholder="es. matrix.mp4"
            style={{ background:"rgba(255,255,255,.05)", border:"1px solid rgba(255,255,255,.1)", color:"#e6f0ed", borderRadius:9, padding:"10px 14px", fontFamily:"inherit", fontSize:14, width:"100%", outline:"none" }} />
          <p style={{ fontSize:11, color:"rgba(255,255,255,.2)", marginTop:5 }}>Scrivi il nome per cercare su IMDb in automatico</p>
        </div>

        {(imdbLoading || imdbResults.length > 0) && (
          <div style={{ background:"#0d1210", border:"1px solid rgba(255,255,255,.08)", borderRadius:12, overflow:"hidden" }}>
            <p className="label" style={{ padding:"8px 14px", borderBottom:"1px solid rgba(255,255,255,.05)" }}>
              {imdbLoading ? "Ricerca su IMDb…" : "Corrispondenze — clicca per selezionare"}
            </p>
            {imdbLoading
              ? <p style={{ textAlign:"center", padding:"14px", color:"rgba(255,255,255,.2)", fontSize:13 }}>Caricamento…</p>
              : imdbResults.map((r, i) => (
                <div key={i} className="imdb-row" onClick={() => pickResult(r)}>
                  {(r["#IMG_POSTER"] || r["#IMG"] || r["#Poster"]) && <img src={r["#IMG_POSTER"] || r["#IMG"] || r["#Poster"]} alt="" style={{ width:30, height:44, objectFit:"cover", borderRadius:4, flexShrink:0 }} />}
                  <div style={{ flex:1, minWidth:0 }}>
                    <p style={{ fontSize:13, fontWeight:600, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{r["#TITLE"] || r["#Title"]}</p>
                    <p style={{ fontSize:11, color:"rgba(255,255,255,.3)" }}>{r["#YEAR"] || r["Year"]}{r["#RANK"] ? ` · #${r["#RANK"]}` : ""}</p>
                  </div>
                  <span style={{ fontSize:11, color:"#e8734a", flexShrink:0 }}>Seleziona →</span>
                </div>
              ))
            }
          </div>
        )}

        <div>
          <p className="label" style={{ marginBottom:6 }}>Genere</p>
          <div style={{ display:"flex", gap:8 }}>
            <input
              value={genreInput}
              onChange={(e) => setGenreInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addGenre(genreInput);
                }
              }}
              list={genreDatalistId}
              placeholder="Scrivi o seleziona un genere"
              style={{ background:"rgba(255,255,255,.05)", border:"1px solid rgba(255,255,255,.1)", color:"#e6f0ed", borderRadius:10, padding:"12px 16px", fontFamily:"inherit", fontSize:15, width:"100%", outline:"none", minHeight:46 }}
            />
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => addGenre(genreInput)}
              style={{ padding:"10px 14px", flexShrink:0, fontSize:13 }}
            >
              Aggiungi
            </button>
          </div>
          <datalist id={genreDatalistId}>
            {GENRE_OPTIONS.map((genre) => (
              <option key={genre} value={genre} />
            ))}
          </datalist>
          <div style={{ display:"flex", flexWrap:"wrap", gap:8, marginTop:10 }}>
            {form.generi.length === 0 && (
              <span style={{ fontSize:11, color:"rgba(255,255,255,.3)" }}>Nessun genere selezionato</span>
            )}
            {form.generi.map((genre: string) => (
              <span key={genre} style={{ display:"inline-flex", alignItems:"center", gap:7, fontSize:12, padding:"6px 10px", borderRadius:999, background:"rgba(245,166,35,.16)", color:"#f5c36b" }}>
                {genre}
                <button
                  type="button"
                  onClick={() => removeGenre(genre)}
                  style={{ background:"transparent", border:"none", color:"inherit", cursor:"pointer", padding:0, lineHeight:1, fontSize:13 }}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          <p style={{ fontSize:11, color:"rgba(255,255,255,.2)", marginTop:5 }}>Input con autocomplete: premi Invio o Aggiungi (max 20 caratteri per genere)</p>
        </div>

        <div>
          <p className="label" style={{ marginBottom:6 }}>Durata (minuti) <span style={{ color:"#e8734a" }}>*</span></p>
          <input type="number" min="1" step="0.5" value={form.durataFilm} onChange={e => set("durataFilm", e.target.value)} placeholder="120"
            style={{ background:"rgba(255,255,255,.05)", border:"1px solid rgba(255,255,255,.1)", color:"#e6f0ed", borderRadius:9, padding:"10px 14px", fontFamily:"inherit", fontSize:14, width:"100%", outline:"none" }} />
        </div>

        <label style={{ display:"flex", alignItems:"center", gap:10, fontSize:13, color:"rgba(230,240,237,.85)" }}>
          <input
            type="checkbox"
            checked={!!form.watchlist}
            onChange={e => setForm(f => ({ ...f, watchlist: e.target.checked }))}
          />
          Aggiungi alla watchlist
        </label>
      </div>

      <div style={{ display:"flex", gap:10, padding:"14px 22px", borderTop:"1px solid rgba(255,255,255,.06)" }}>
        <button className="btn btn-primary" onClick={() => onSave({ ...film, ...form })} disabled={!valid} style={{ flex:1, justifyContent:"center" }}>
          {isEdit ? "💾 Salva modifiche" : "💾 Salva film"}
        </button>
        <button className="btn btn-ghost" onClick={onClose}>Annulla</button>
      </div>
    </div>
  );
}
export default FormModal;