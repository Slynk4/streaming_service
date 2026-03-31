// @ts-nocheck
// @ts-nocheck
import { useState, useEffect, useRef, useCallback } from "react";
import "./index.css";

import Header from '../pages/application/header';
import FilmCard from "./application/films_cards";
import FormModal from "./application/Form_modal";
import ViewModal from "./application/modal";
import UploadModal from "./application/Upload_modal";


const DB_API     = "http://localhost/film.php";
const UPLOAD_API = "http://localhost/upload.php";
const IMDB_API   = (q) => `https://www.omdbapi.com/?apikey=764e828e&t=${encodeURIComponent(q)}`;
const getToken   = () => localStorage.getItem("token") || "";
const authHdr    = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` });
const pathToQuery = (phath) => phath.replace(/\.[^/.]+$/, "").replace(/[_\-/\\]+/g, " ").trim();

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
    } catch (e) { 
      showToast(e.message, false);
     }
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
      if (!res.ok) 
        throw new Error(data.errors?.join(", ") || data.message);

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
    if (!search) 
      return true;

    const title = imdbMap[f.filmId]?.["#TITLE"] || pathToQuery(f.phath);
    return title.toLowerCase().includes(search.toLowerCase());
  });

  return (
    <div style={{ minHeight:"100vh", background:"#0b0f0e", color:"#e6f0ed", fontFamily:"'Inter',sans-serif" }}>
      {/* Header */}
      
      <Header 
        setModal  = {setModal}
        setSearch = {setSearch}
        search    = {search}
        films     = {films}
      ></Header>

      {/* Main */}
      <main style={{ padding:24, maxWidth:1400, margin:"0 auto" }}>
        {
          error && <div style={{ 
            background:"rgba(248,113,113,.1)", 
            border:"1px solid rgba(248,113,113,.25)", 
            color:"#fca5a5", 
            borderRadius:12, 
            padding:"12px 18px", 
            marginBottom:20, 
            fontSize:14 
          }}>⚠ {error}</div>
        }

        {loading ? (
          <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(175px,1fr))", gap:18 }}>
            {[...Array(12)].map((_,i) => (
              <div 
              key={i} 
              style={{ borderRadius:14, overflow:"hidden" }}>

                <div 
                  className="skeleton" 
                  style={{ aspectRatio:"2/3", width:"100%" }} />

                <div 
                  style={{ background:"#111715", padding:12, display:"flex", flexDirection:"column", gap:8 }}>

                  <div 
                    className="skeleton" 
                    style={{ height:12, width:"70%" }} />

                  <div 
                    className="skeleton" 
                    
                    style={{ height:10, width:"35%" }} />
                </div>
              </div>
            ))}

          </div>
        ) : visible.length === 0 ? (
          <div 
            style={{ textAlign:"center", padding:"80px 0", color:"rgba(255,255,255,.2)" }}>

            <div 
              style={{ fontSize:48, marginBottom:14 }}>🎬</div>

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
                onDelete={()  => deleteFilm(film.filmId)} 
                pathToQuery={() => pathToQuery(film.phath)}
                />
            ))}
          </div>
        )}
      </main>

      {/* Modals */}
      {modal && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setModal(null)}>
          {modal.type === "view"   && <ViewModal   film={modal.film} imdb={modal.imdb} onClose={() => setModal(null)} onEdit={() => setModal({ type:"form", film:{...modal.film} })} onUpload={() => setModal({ type:"upload", film:modal.film })} pathToQuery={(() => pathToQuery)}/>}
          {modal.type === "form"   && <FormModal   film={modal.film} onClose={() => setModal(null)} onSave={saveFilm} pathToQuery={(() => pathToQuery)} IMDB_API={IMDB_API} />}
          {modal.type === "upload" && <UploadModal film={modal.film} onClose={() => setModal(null)} onDone={() => { showToast("File caricato con successo!"); setModal(null); }} UPLOAD_API={UPLOAD_API} getToken={() => getToken} />}
        </div>
      )}

      {toast && <div className={`toast ${toast.ok ? "toast-ok" : "toast-err"}`}>{toast.msg}</div>}
    </div>
  );
}