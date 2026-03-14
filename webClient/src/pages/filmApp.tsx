// @ts-nocheck
// @ts-nocheck
import { useState, useEffect, useRef, useCallback } from "react";

const DB_API     = "http://localhost/film.php";
const UPLOAD_API = "http://localhost/upload.php";
const IMDB_API   = (q) => `https://imdb.iamidiotareyoutoo.com/search?q=${encodeURIComponent(q)}`;
const getToken   = () => localStorage.getItem("token") || "";
const authHdr    = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` });
const pathToQuery = (phath) => phath.replace(/\.[^/.]+$/, "").replace(/[_\-/\\]+/g, " ").trim();

// ─── Main App ─────────────────────────────────────────────────────────────────
export default function FilmApp() {
  const [films,   setFilms]   = useState([]);
  const [imdbMap, setImdbMap] = useState({});
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState(null);
  const [modal,   setModal]   = useState(null);
  const [toast,   setToast]   = useState(null);
  const [search,  setSearch]  = useState("");

  const loadFilms = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const res  = await fetch(`${DB_API}`, { headers: authHdr() });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Errore caricamento");
      setFilms(data.data || []);
    } catch (e) { setError(e.message); }
    finally     { setLoading(false); }
  }, []);

  useEffect(() => { loadFilms(); }, [loadFilms]);

  useEffect(() => {
    films.forEach((film) => {
      if (imdbMap[film.filmId] !== undefined) return;
      const q = pathToQuery(film.phath);
      if (!q) return;
      fetch(IMDB_API(q))
        .then(r => r.json())
        .then(data => {
          const first = Array.isArray(data?.description) ? data.description[0] : null;
          setImdbMap(m => ({ ...m, [film.filmId]: first || null }));
        })
        .catch(() => setImdbMap(m => ({ ...m, [film.filmId]: null })));
    });
  }, [films]);

  const showToast = (msg, ok = true) => {
    setToast({ msg, ok });
    setTimeout(() => setToast(null), 3500);
  };

  const deleteFilm = async (filmId) => {
    if (!confirm("Eliminare questo film?")) return;
    try {
      const res  = await fetch(`${DB_API}/${filmId}`, { method: "DELETE", headers: authHdr() });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      showToast("Film eliminato");
      setFilms(f => f.filter(x => x.filmId !== filmId));
    } catch (e) { showToast(e.message, false); }
  };

  const saveFilm = async ({ filmId, durataFilm, phath }) => {
    const isEdit = !!filmId;
    try {
      const res  = await fetch(isEdit ? `${DB_API}/${filmId}` : DB_API, {
        method:  isEdit ? "PUT" : "POST",
        headers: authHdr(),
        body:    JSON.stringify({ durataFilm: parseFloat(durataFilm), phath }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.errors?.join(", ") || data.message);
      showToast(isEdit ? "Film aggiornato" : "Film salvato! Ora carica il file video.");
      setModal(null);
      await loadFilms();
      // After a new film is saved, auto-open the upload modal
      if (!isEdit) {
        const newFilm = { filmId: data.data?.filmId, phath, durataFilm };
        setTimeout(() => setModal({ type: "upload", film: newFilm }), 300);
      }
    } catch (e) { showToast(e.message, false); }
  };

  const visible = films.filter(f => {
    if (!search) return true;
    const title = imdbMap[f.filmId]?.["#TITLE"] || pathToQuery(f.phath);
    return title.toLowerCase().includes(search.toLowerCase());
  });

  return (
    <div style={{ minHeight:"100vh", background:"#0b0f0e", color:"#e6f0ed", fontFamily:"'Inter',sans-serif" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700&display=swap');
        *{box-sizing:border-box;margin:0;padding:0}
        ::-webkit-scrollbar{width:5px}::-webkit-scrollbar-track{background:#0b0f0e}::-webkit-scrollbar-thumb{background:#1a2420;border-radius:3px}
        @keyframes fadeUp{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:translateY(0)}}
        @keyframes slideIn{from{transform:translateX(110%);opacity:0}to{transform:translateX(0);opacity:1}}
        .card{background:#111715;border:1px solid rgba(255,255,255,.06);border-radius:14px;overflow:hidden;cursor:pointer;transition:transform .25s,box-shadow .25s,border-color .25s}
        .card:hover{transform:translateY(-5px);box-shadow:0 20px 50px rgba(0,0,0,.6);border-color:rgba(232,115,74,.25)}
        .card-actions{position:absolute;inset:0;background:rgba(0,0,0,.72);opacity:0;transition:opacity .2s;display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:wrap;padding:8px}
        .card:hover .card-actions{opacity:1}
        .btn{border:none;border-radius:8px;cursor:pointer;font-family:inherit;font-weight:600;display:inline-flex;align-items:center;gap:5px;transition:all .15s}
        .btn-primary{background:#e8734a;color:#fff;padding:9px 18px;font-size:14px}
        .btn-primary:hover{background:#d4633b;transform:translateY(-1px);box-shadow:0 6px 20px rgba(232,115,74,.35)}
        .btn-primary:disabled{background:rgba(255,255,255,.1);color:rgba(255,255,255,.2);cursor:not-allowed;transform:none;box-shadow:none}
        .btn-ghost{background:rgba(255,255,255,.06);color:rgba(230,240,237,.7);padding:9px 18px;font-size:14px;border:1px solid rgba(255,255,255,.08)}
        .btn-ghost:hover{background:rgba(255,255,255,.1);color:#e6f0ed}
        .btn-upload{background:rgba(245,166,35,.15);color:#f5a623;border:1px solid rgba(245,166,35,.3)}
        .btn-upload:hover{background:rgba(245,166,35,.28)}
        .btn-sm{padding:6px 11px;font-size:11px;border-radius:7px}
        .btn-danger{background:rgba(248,113,113,.15);color:#fca5a5;border:1px solid rgba(248,113,113,.25)}
        .btn-danger:hover{background:rgba(248,113,113,.28)}
        .overlay{position:fixed;inset:0;z-index:40;background:rgba(0,0,0,.78);backdrop-filter:blur(5px);display:flex;align-items:center;justify-content:center;padding:16px}
        .modal{background:#111715;border:1px solid rgba(255,255,255,.09);border-radius:18px;width:100%;animation:fadeUp .3s ease both;overflow:hidden}
        .skeleton{background:linear-gradient(90deg,rgba(255,255,255,.04) 25%,rgba(255,255,255,.08) 50%,rgba(255,255,255,.04) 75%);background-size:200% 100%;animation:shimmer 1.5s linear infinite;border-radius:6px}
        @keyframes shimmer{0%{background-position:-200% 0}100%{background-position:200% 0}}
        .toast{position:fixed;bottom:24px;right:24px;z-index:50;padding:12px 20px;border-radius:12px;font-size:14px;font-weight:500;animation:slideIn .3s ease both;box-shadow:0 8px 30px rgba(0,0,0,.5)}
        .toast-ok{background:rgba(74,222,128,.13);border:1px solid rgba(74,222,128,.28);color:#4ade80}
        .toast-err{background:rgba(248,113,113,.13);border:1px solid rgba(248,113,113,.28);color:#fca5a5}
        .imdb-row{display:flex;align-items:center;gap:10px;padding:10px 14px;cursor:pointer;transition:background .15s;border-bottom:1px solid rgba(255,255,255,.05)}
        .imdb-row:last-child{border-bottom:none}
        .imdb-row:hover{background:rgba(255,255,255,.05)}
        .chip{padding:3px 8px;border-radius:5px;font-size:11px;font-weight:700}
        .chip-orange{background:rgba(232,115,74,.85);color:#fff}
        .chip-gold{background:rgba(0,0,0,.7);color:#f5a623}
        .meta-box{background:rgba(255,255,255,.04);border-radius:9px;padding:10px 12px}
        .label{font-size:10px;color:rgba(255,255,255,.3);text-transform:uppercase;letter-spacing:.1em;margin-bottom:3px}
        .drop-zone{border:2px dashed rgba(255,255,255,.1);border-radius:12px;padding:28px 16px;text-align:center;transition:all .2s;background:rgba(255,255,255,.02)}
        .drop-zone.over{border-color:#e8734a;background:rgba(232,115,74,.06)}
        .drop-zone.has-file{border-color:rgba(232,115,74,.4);background:rgba(232,115,74,.04)}
      `}</style>

      {/* Header */}
      <header style={{ position:"sticky", top:0, zIndex:20, background:"rgba(11,15,14,.92)", backdropFilter:"blur(12px)", borderBottom:"1px solid rgba(255,255,255,.05)", padding:"14px 24px", display:"flex", alignItems:"center", gap:16 }}>
        <h1 style={{ fontFamily:"'Bebas Neue',sans-serif", fontSize:26, letterSpacing:".1em", background:"linear-gradient(135deg,#e8734a,#f5a623)", WebkitBackgroundClip:"text", WebkitTextFillColor:"transparent", marginRight:"auto" }}>
          Cineteca
          <span style={{ fontFamily:"Inter", fontSize:12, color:"rgba(255,255,255,.25)", WebkitTextFillColor:"rgba(255,255,255,.25)", marginLeft:10, letterSpacing:".15em" }}>{films.length} film</span>
        </h1>
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Cerca film…"
          style={{ width:200, background:"rgba(255,255,255,.05)", border:"1px solid rgba(255,255,255,.1)", color:"#e6f0ed", borderRadius:9, padding:"9px 14px", fontFamily:"inherit", fontSize:14, outline:"none" }} />
        <button className="btn btn-primary" onClick={() => setModal({ type:"form", film:{ durataFilm:"", phath:"" } })}>
          <span style={{ fontSize:18, lineHeight:1 }}>+</span> Aggiungi
        </button>
      </header>

      {/* Main */}
      <main style={{ padding:24, maxWidth:1400, margin:"0 auto" }}>
        {error && <div style={{ background:"rgba(248,113,113,.1)", border:"1px solid rgba(248,113,113,.25)", color:"#fca5a5", borderRadius:12, padding:"12px 18px", marginBottom:20, fontSize:14 }}>⚠ {error}</div>}

        {loading ? (
          <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(175px,1fr))", gap:18 }}>
            {[...Array(12)].map((_,i) => (
              <div key={i} style={{ borderRadius:14, overflow:"hidden" }}>
                <div className="skeleton" style={{ aspectRatio:"2/3", width:"100%" }} />
                <div style={{ background:"#111715", padding:12, display:"flex", flexDirection:"column", gap:8 }}>
                  <div className="skeleton" style={{ height:12, width:"70%" }} />
                  <div className="skeleton" style={{ height:10, width:"35%" }} />
                </div>
              </div>
            ))}
          </div>
        ) : visible.length === 0 ? (
          <div style={{ textAlign:"center", padding:"80px 0", color:"rgba(255,255,255,.2)" }}>
            <div style={{ fontSize:48, marginBottom:14 }}>🎬</div>
            <p style={{ fontSize:17, fontWeight:600, marginBottom:6 }}>{search ? "Nessun risultato" : "Nessun film nel database"}</p>
            <p style={{ fontSize:13 }}>{search ? "Prova un altro termine" : 'Clicca "Aggiungi" per iniziare'}</p>
          </div>
        ) : (
          <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(175px,1fr))", gap:18 }}>
            {visible.map((film, i) => (
              <FilmCard key={film.filmId} film={film} imdb={imdbMap[film.filmId]} delay={i * 35}
                onView={()   => setModal({ type:"view",   film, imdb:imdbMap[film.filmId] })}
                onEdit={()   => setModal({ type:"form",   film:{...film} })}
                onUpload={()  => setModal({ type:"upload", film })}
                onDelete={()  => deleteFilm(film.filmId)} />
            ))}
          </div>
        )}
      </main>

      {/* Modals */}
      {modal && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setModal(null)}>
          {modal.type === "view"   && <ViewModal   film={modal.film} imdb={modal.imdb} onClose={() => setModal(null)} onEdit={() => setModal({ type:"form", film:{...modal.film} })} onUpload={() => setModal({ type:"upload", film:modal.film })} />}
          {modal.type === "form"   && <FormModal   film={modal.film} onClose={() => setModal(null)} onSave={saveFilm} />}
          {modal.type === "upload" && <UploadModal film={modal.film} onClose={() => setModal(null)} onDone={() => { showToast("File caricato con successo!"); setModal(null); }} />}
        </div>
      )}

      {toast && <div className={`toast ${toast.ok ? "toast-ok" : "toast-err"}`}>{toast.msg}</div>}
    </div>
  );
}

// ─── Film Card ────────────────────────────────────────────────────────────────
function FilmCard({ film, imdb, delay, onView, onEdit, onUpload, onDelete }) {
  const title  = imdb?.["#TITLE"]      ?? pathToQuery(film.phath);
  const year   = imdb?.["#YEAR"]       ?? null;
  const poster = imdb?.["#IMG_POSTER"] ?? null;
  const loaded = imdb !== undefined;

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

// ─── View Modal ───────────────────────────────────────────────────────────────
function ViewModal({ film, imdb, onClose, onEdit, onUpload }) {
  const title  = imdb?.["#TITLE"]      ?? pathToQuery(film.phath);
  const year   = imdb?.["#YEAR"]       ?? "—";
  const poster = imdb?.["#IMG_POSTER"] ?? null;
  const actors = imdb?.["#ACTORS"]     ?? null;
  const aka    = imdb?.["#AKA"]        ?? null;
  const rank   = imdb?.["#RANK"]       ?? null;
  const imdbId = imdb?.["#IMDB_ID"]    ?? null;

  return (
    <div className="modal" style={{ maxWidth:600, maxHeight:"90vh", overflowY:"auto" }}>
      <div style={{ display:"flex", gap:20, padding:24 }}>
        <div style={{ flexShrink:0, width:130, aspectRatio:"2/3", borderRadius:12, overflow:"hidden", background:"rgba(255,255,255,.04)" }}>
          {poster
            ? <img src={poster} alt={title} style={{ width:"100%", height:"100%", objectFit:"cover" }} />
            : <div style={{ width:"100%", height:"100%", display:"flex", alignItems:"center", justifyContent:"center", fontSize:32, opacity:.15 }}>🎬</div>}
        </div>
        <div style={{ flex:1, minWidth:0 }}>
          <p className="label" style={{ color:"#e8734a", marginBottom:4 }}>Film #{film.filmId}</p>
          <h2 style={{ fontSize:20, fontWeight:700, lineHeight:1.25, marginBottom:4 }}>{title}</h2>
          {aka && <p style={{ fontSize:12, color:"rgba(255,255,255,.35)", fontStyle:"italic", marginBottom:14 }}>{aka}</p>}
          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8, marginBottom:16 }}>
            {[["Anno",year],["Durata",`${film.durataFilm} min`],["Rank",rank?`#${rank}`:"—"],["IMDb ID",imdbId??"—"]].map(([l,v])=>(
              <div key={l} className="meta-box"><p className="label">{l}</p><p style={{ fontSize:13, fontWeight:600, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{v}</p></div>
            ))}
          </div>
          {actors && <div style={{ marginBottom:14 }}><p className="label">Cast</p><p style={{ fontSize:13, color:"rgba(230,240,237,.7)", lineHeight:1.6 }}>{actors}</p></div>}
          <div style={{ marginBottom:14 }}>
            <p className="label">File</p>
            <p style={{ fontSize:12, fontFamily:"monospace", color:"#f5a623", wordBreak:"break-all" }}>{film.phath}</p>
          </div>
          {imdbId && <a href={`https://www.imdb.com/title/${imdbId}`} target="_blank" rel="noreferrer" style={{ fontSize:12, color:"#e8734a", textDecoration:"none" }}>Apri su IMDb ↗</a>}
        </div>
      </div>
      <div style={{ display:"flex", gap:10, padding:"14px 24px", borderTop:"1px solid rgba(255,255,255,.06)" }}>
        <button className="btn btn-primary" onClick={onEdit}>✏ Modifica</button>
        <button className="btn btn-upload" style={{ padding:"9px 16px", fontSize:13 }} onClick={onUpload}>⬆ Carica File</button>
        <button className="btn btn-ghost"  onClick={onClose}>Chiudi</button>
      </div>
    </div>
  );
}

// ─── Form Modal — saves record only, no file upload ───────────────────────────
function FormModal({ film, onClose, onSave }) {
  const isEdit = !!film.filmId;
  const [form,        setForm]        = useState({ durataFilm: film.durataFilm ?? "", phath: film.phath ?? "" });
  const [imdbResults, setImdbResults] = useState([]);
  const [imdbLoading, setImdbLoading] = useState(false);
  const debounce = useRef(null);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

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

  const pickResult = (r) => {
    const slug = (r["#TITLE"] || "").toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");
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
                  {r["#IMG_POSTER"] && <img src={r["#IMG_POSTER"]} alt="" style={{ width:30, height:44, objectFit:"cover", borderRadius:4, flexShrink:0 }} />}
                  <div style={{ flex:1, minWidth:0 }}>
                    <p style={{ fontSize:13, fontWeight:600, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{r["#TITLE"]}</p>
                    <p style={{ fontSize:11, color:"rgba(255,255,255,.3)" }}>{r["#YEAR"]}{r["#RANK"] ? ` · #${r["#RANK"]}` : ""}</p>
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

// ─── Upload Modal — separate step to upload the actual video file ─────────────
function UploadModal({ film, onClose, onDone }) {
  const [fileObj,   setFileObj]   = useState(null);
  const [dragOver,  setDragOver]  = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pct,       setPct]       = useState(0);
  const [err,       setErr]       = useState(null);
  const [done,      setDone]      = useState(false);
  const fileInputRef = useRef(null);

  const handleFile = (file) => {
    if (!file || uploading || done) return;
    setFileObj(file);
    setErr(null);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    handleFile(e.dataTransfer.files[0]);
  };

  const doUpload = () => new Promise((resolve, reject) => {
    const fd = new FormData();
    fd.append("film", fileObj);
    fd.append("filename", film.phath); // tell server what filename to use
    
    /**  to use the fetch insted */
    
    try {
      const response = fetch(UPLOAD_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: fd,
      });
    } catch (e){ reject(new Error(e)); }
   

    /*
    const xhr = new XMLHttpRequest();
    xhr.open("POST", UPLOAD_API);
    xhr.setRequestHeader("Authorization", `Bearer ${getToken()}`);

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) setPct(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      try {
        const res = JSON.parse(xhr.responseText);
        if (xhr.status >= 200 && xhr.status < 300 && res.success) resolve(res.data.path);
        else reject(new Error(res.message || "Errore upload"));
      } catch { reject(new Error("Risposta non valida dal server")); }
    };
    xhr.onerror = (e) =>{ console.log(e); reject(new Error("Errore di rete durante l'upload"));}
    xhr.send(fd);
    */
  });

  const handleUpload = async () => {
    if (!fileObj || uploading || done) return;
    setErr(null);
    setUploading(true);
    setPct(0);
    try {
      await doUpload();
      setDone(true);
      setTimeout(onDone, 1000);
    } catch (e) {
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
          onChange={e => handleFile(e.target.files[0])} style={{ display:"none" }} />

        {/* Progress bar */}
        {uploading && (
          <div>
            <div style={{ display:"flex", justifyContent:"space-between", marginBottom:6 }}>
              <p style={{ fontSize:12, color:"rgba(255,255,255,.5)" }}>Caricamento in corso…</p>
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
          <p style={{ fontSize:12, fontFamily:"monospace", color:"#f5a623", wordBreak:"break-all" }}>/uploads/films/{film.phath}</p>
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