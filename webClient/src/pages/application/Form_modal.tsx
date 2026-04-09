import { useEffect, useRef, useState } from "react";


function FormModal({ 
      film, 
      onClose, 
      onSave,
      pathToQuery,
      IMDB_API
    } : {
      film : any,
      onClose : any,
      onSave : any,
      pathToQuery : any,
      IMDB_API : any
    }) {
  const isEdit = !!film.filmId;
  const [form,        setForm]        = useState({
    durataFilm: film.durataFilm ?? "",
    phath: film.phath ?? "",
    watchlist: !!film.watchlist
  });
  const [imdbResults, setImdbResults] = useState([]);
  const [imdbLoading, setImdbLoading] = useState(false);
  const debounce : any = useRef(null);
  const set = (k: string, v: string) => setForm(f => ({ ...f, [k]: v }));

  useEffect(() => {
    clearTimeout(debounce.current);
    const q = pathToQuery(form.phath);
    if (!q) { setImdbResults([]); return; }
    debounce.current = setTimeout(async () => {
      setImdbLoading(true);
      try {
        const res  = await fetch(IMDB_API(q));
        const data = await res.json();
        setImdbResults(Array.isArray(data?.description) ? data.description.slice(0, 6) : []);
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

  const valid = form.phath.trim() && form.durataFilm !== "";

  return (
    <div className="modal" style={{ maxWidth:460 }}>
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