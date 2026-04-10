// @ts-nocheck
import { useState, useEffect, useCallback } from "react";
import "./index.css";

import Header     from '../pages/application/header';
import FilmCard   from "./application/films_cards";
import FormModal  from "./application/Form_modal";
import ViewModal  from "./application/modal";
import UploadModal from "./application/Upload_modal";
import StreamingPage from "./application/streaming_page";

const DB_API     = "http://localhost/film.php";
const UPLOAD_API = "http://localhost/upload.php";
const IMDB_API   = (q) => `https://imdb.iamidiotareyoutoo.com/search?q=${encodeURIComponent(q)}`;
const getToken   = () => localStorage.getItem("token") || "";
const authHdr    = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` });
const apiErrorMessage = (payload, fallback = "Errore API") =>
  payload?.errors?.[0] || payload?.message || fallback;

// Turns a file path like "the_dark-knight.mp4" → "the dark knight"
const pathToQuery = (phath) =>
  phath.replace(/\.[^/.]+$/, "").replace(/[_\-/\\]+/g, " ").trim();

export default function FilmApp({ onLogout }) {
  const [films,   setFilms]   = useState([]);
  const [imdbMap, setImdbMap] = useState({});
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState(null);
  const [modal,   setModal]   = useState(null);
  const [streaming, setStreaming] = useState(null);
  const [toast,   setToast]   = useState(null);
  const [search,  setSearch]  = useState("");

  const isUnauthorized = (status, payload) =>
    status === 401 || /token|sessione|scadut/i.test(String(payload?.message ?? ""));

  // ── Load films from DB ────────────────────────────────────────────────
  const loadFilms = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res  = await fetch(DB_API, { headers: authHdr() });
      const payload = await res.json();
      if (isUnauthorized(res.status, payload)) {
        onLogout();
        return;
      }
      if (!res.ok || !payload?.success) throw new Error(apiErrorMessage(payload, "Errore caricamento"));
      setFilms(Array.isArray(payload?.data) ? payload.data : []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [onLogout]);

  useEffect(() => { loadFilms(); }, [loadFilms]);

  // ── Fetch IMDb metadata for each film ────────────────────────────────
  useEffect(() => {
    films.forEach((film) => {
      if (imdbMap[film.filmId] !== undefined) return;   // already fetched (or null)
      const q = pathToQuery(film.phath);
      if (!q) {
        setImdbMap(m => ({ ...m, [film.filmId]: null }));
        return;
      }
      fetch(IMDB_API(q))
        .then(r => r.json())
        .then(data => {
          // API returns { description: [ { "#TITLE": "...", "#YEAR": ..., "#IMG": "...", ... }, ... ] }
          const first = Array.isArray(data?.description) ? data.description[0] : null;
          setImdbMap(m => ({ ...m, [film.filmId]: first ?? null }));
        })
        .catch(() => setImdbMap(m => ({ ...m, [film.filmId]: null })));
    });
  }, [films]);

  // ── Toast helper ──────────────────────────────────────────────────────
  const showToast = (msg, ok = true) => {
    setToast({ msg, ok });
    setTimeout(() => setToast(null), 3500);
  };

  // ── CRUD ──────────────────────────────────────────────────────────────
  const deleteFilm = async (filmId) => {
    if (!confirm("Eliminare questo film?")) return;
    try {
      const res  = await fetch(`${DB_API}/${filmId}`, { method: "DELETE", headers: authHdr() });
      const payload = await res.json();
      if (isUnauthorized(res.status, payload)) {
        onLogout();
        return;
      }
      if (!res.ok || !payload?.success) throw new Error(apiErrorMessage(payload, "Errore eliminazione"));
      showToast("Film eliminato");
      setFilms(f => f.filter(x => x.filmId !== filmId));
    } catch (e) {
      showToast(e.message, false);
    }
  };

  const saveFilm = async ({ filmId, durataFilm, phath, watchlist }) => {
    const isEdit = !!filmId;
    try {
      const res  = await fetch(isEdit ? `${DB_API}/${filmId}` : DB_API, {
        method:  isEdit ? "PUT" : "POST",
        headers: authHdr(),
        body:    JSON.stringify({
          durataFilm: parseFloat(durataFilm),
          phath,
          watchlist: !!watchlist,
        }),
      });
      const payload = await res.json();
      if (isUnauthorized(res.status, payload)) {
        onLogout();
        return;
      }
      if (!res.ok || !payload?.success) throw new Error(apiErrorMessage(payload, "Errore salvataggio"));

      showToast(isEdit ? "Film aggiornato" : "Film salvato! Ora carica il file video.");
      setModal(null);
      await loadFilms();

      // After a new film is saved → auto-open upload modal
      if (!isEdit) {
        const newFilm = { filmId: payload?.data?.filmId, phath, durataFilm };
        setTimeout(() => setModal({ type: "upload", film: newFilm }), 300);
      }
    } catch (e) {
      showToast(e.message, false);
    }
  };

  const syncWatchingState = async (filmId, currentTime, finished = false) => {
    try {
      const watchSeconds = Math.max(0, Number(currentTime || 0));
      const res = await fetch(`${DB_API}/${filmId}`, {
        method: "PUT",
        headers: authHdr(),
        body: JSON.stringify({
          watchlist: !finished,
          durataVista: watchSeconds,
        }),
      });
      const payload = await res.json();
      if (isUnauthorized(res.status, payload)) {
        onLogout();
        return;
      }
      if (!res.ok || !payload?.success) return;

      setFilms((prev) =>
        prev.map((f) =>
          f.filmId === filmId
            ? { ...f, watchlist: !finished, durataVista: watchSeconds }
            : f
        )
      );
    } catch {
      // Ignore temporary watch progress sync errors.
    }
  };

  const refreshFilmStatus = useCallback(async (filmId) => {
    try {
      const res = await fetch(`${DB_API}/${filmId}`, { headers: authHdr() });
      const payload = await res.json();
      if (isUnauthorized(res.status, payload)) {
        onLogout();
        return null;
      }
      if (!res.ok || !payload?.success || !payload?.data) return null;

      const updatedFilm = payload.data;
      setFilms((prev) => prev.map((f) => (f.filmId === filmId ? { ...f, ...updatedFilm } : f)));
      setStreaming((prev) => {
        if (!prev || prev?.film?.filmId !== filmId) return prev;
        return { ...prev, film: { ...prev.film, ...updatedFilm } };
      });
      return updatedFilm;
    } catch {
      return null;
    }
  }, [onLogout]);

  // ── Search filter — use #TITLE (all-caps) from iamidiotareyoutoo ──────
  const visible = films.filter(f => {
    if (!search) return true;
    const title = imdbMap[f.filmId]?.["#TITLE"] ?? pathToQuery(f.phath);
    return title.toLowerCase().includes(search.toLowerCase());
  });

  // ── Render ────────────────────────────────────────────────────────────
  return (
    <div style={{ minHeight:"100vh", background:"#0b0f0e", color:"#e6f0ed", fontFamily:"'Inter',sans-serif" }}>

      <Header
        setModal={setModal}
        setSearch={setSearch}
        search={search}
        films={films}
        onLogout={onLogout}
      />

      <main style={{ padding:24, maxWidth:1400, margin:"0 auto" }}>
        {streaming && (
          <StreamingPage
            film={streaming.film}
            imdb={streaming.imdb}
            pathToQuery={pathToQuery}
            onRefreshFilmStatus={refreshFilmStatus}
            onBack={() => setStreaming(null)}
            onWatchProgress={(seconds) => syncWatchingState(streaming.film.filmId, seconds, false)}
            onWatchEnded={(seconds) => syncWatchingState(streaming.film.filmId, seconds, true)}
          />
        )}

        {!streaming && (
          <>

        {error && (
          <div style={{
            background:"rgba(248,113,113,.1)",
            border:"1px solid rgba(248,113,113,.25)",
            color:"#fca5a5",
            borderRadius:12,
            padding:"12px 18px",
            marginBottom:20,
            fontSize:14,
          }}>
            ⚠ {error}
          </div>
        )}

        {loading ? (
          // Skeleton grid
          <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(175px,1fr))", gap:18 }}>
            {[...Array(12)].map((_, i) => (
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
          // Empty state
          <div style={{ textAlign:"center", padding:"80px 0", color:"rgba(255,255,255,.2)" }}>
            <div style={{ fontSize:48, marginBottom:14 }}>🎬</div>
            <p style={{ fontSize:17, fontWeight:600, marginBottom:6 }}>
              {search ? "Nessun risultato" : "Nessun film nel database"}
            </p>
            <p style={{ fontSize:13 }}>
              {search ? "Prova un altro termine" : 'Clicca "Aggiungi" per iniziare'}
            </p>
          </div>

        ) : (
          // Film grid
          <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(175px,1fr))", gap:18 }}>
            {visible.map((film, i) => (
              <FilmCard
                key={film.filmId}
                film={film}
                imdb={imdbMap[film.filmId]}
                delay={i * 35}
                pathToQuery={() => pathToQuery(film.phath)}
                onView={()   => setModal({ type:"view",   film, imdb: imdbMap[film.filmId] })}
                onEdit={()   => setModal({ type:"form",   film: { ...film } })}
                onUpload={()  => setModal({ type:"upload", film })}
              />
            ))}
          </div>
        )}
          </>
        )}
      </main>

      {/* Modals */}
      {modal && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setModal(null)}>

          {modal.type === "view" && (
            <ViewModal
              film={modal.film}
              imdb={modal.imdb}
              onClose={() => setModal(null)}
              onEdit={() => setModal({ type:"form", film: { ...modal.film } })}
              onUpload={() => setModal({ type:"upload", film: modal.film })}
              onOpenStreaming={() => {
                setModal(null);
                setStreaming({ film: modal.film, imdb: modal.imdb });
              }}
              onDelete={() => deleteFilm(modal.film.filmId)}
              pathToQuery={() => pathToQuery(modal.film.phath)}
            />
          )}

          {modal.type === "form" && (
            <FormModal
              film={modal.film}
              onClose={() => setModal(null)}
              onSave={saveFilm}
              pathToQuery={pathToQuery}   // pass the function itself, FormModal calls it internally
              IMDB_API={IMDB_API}
            />
          )}

          {modal.type === "upload" && (
            <UploadModal
              film={modal.film}
              onClose={() => setModal(null)}
              onDone={() => { showToast("File caricato con successo!"); setModal(null); }}
              UPLOAD_API={UPLOAD_API}
              getToken={getToken}         // pass the function, UploadModal calls getToken()
            />
          )}

        </div>
      )}

      {toast && (
        <div className={`toast ${toast.ok ? "toast-ok" : "toast-err"}`}>
          {toast.msg}
        </div>
      )}
    </div>
  );
}