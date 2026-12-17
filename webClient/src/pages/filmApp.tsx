// @ts-nocheck
import { useState, useEffect, useCallback, useMemo } from "react";
import "./index.css";

import Header from '../pages/application/header';
import Sidebar from './application/sidebar';
import AccountPage from './application/account_page';
import FilmCard from "./application/films_cards";
import FormModal from "./application/Form_modal";
import ViewModal from "./application/modal";
import UploadModal from "./application/upload-modal/Upload_modal";
import StreamingPage from "./application/streaming_page";
import SocialModal, { socialApi } from "./application/social";
import TrashModal from "./application/trash_modal";
import Carousel from "./application/carousel";

const DB_API = "https://streamingapi.slynk.org/film.php";
const UPLOAD_API = "https://streamingapi.slynk.org/upload.php";
const IMDB_API = (q) => `https://streamingapi.slynk.org/imdb.php?q=${encodeURIComponent(q)}`;
const getToken = () => localStorage.getItem("token") || "";
const authHdr = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` });
const apiErrorMessage = (payload, fallback = "Errore API") =>
  payload?.errors?.[0] || payload?.message || fallback;

// Turns a file path like "the_dark-knight.mp4" → "the dark knight"
const pathToQuery = (phath) =>
  phath.replace(/\.[^/.]+$/, "").replace(/[_\-/\\]+/g, " ").trim();

export default function FilmApp({ onLogout }) {
  const [films, setFilms] = useState([]);
  const [imdbMap, setImdbMap] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [modal, setModal] = useState(null);
  const [streaming, setStreaming] = useState(null);
  const [toast, setToast] = useState(null);
  const [search, setSearch] = useState("");
  const [room, setRoom] = useState(null);          // active watch-party room payload
  const [socialOpen, setSocialOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [roomSnap, setRoomSnap] = useState(null);   // player state when creating a room

  const isUnauthorized = (status, payload) =>
    status === 401 || /token|sessione|scadut/i.test(String(payload?.message ?? ""));

  // ── Load films from DB ────────────────────────────────────────────────
  const loadFilms = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // 1. Sync any new files/folders uploaded manually to the server
      try {
        const syncRes = await fetch(`${DB_API}/sync`, { method: "POST", headers: authHdr() });
        const syncPayload = await syncRes.json();
        if (syncPayload?.success && syncPayload?.added > 0) {
          showToast(`Sincronizzati ${syncPayload.added} nuovi elementi dalla cartella.`);
        }
      } catch (e) {
        console.warn("Auto-sync failed", e);
      }

      // 2. Load films
      const res = await fetch(DB_API, { headers: authHdr() });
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

  // ── Social: invite links (?friend=CODE, ?room=CODE) ──────────────────
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const friend = params.get("friend");
    const roomCode = params.get("room");
    if (!friend && !roomCode) return;
    history.replaceState(null, "", location.pathname);
    (async () => {
      try {
        if (friend) {
          const f = await socialApi("friends.php/accept", "POST", { code: friend });
          showToast(`${f.name} aggiunto agli amici`);
        }
        if (roomCode) setRoom(await socialApi(`rooms.php/${roomCode}/join`, "POST"));
      } catch (e) { showToast(e.message, false); }
    })();
  }, []);

  // Once the room and the film list are known, open the player on the room's film
  useEffect(() => {
    if (!room || streaming?.film?.filmId === room.filmId) return;
    const film = films.find((f) => f.filmId === room.filmId);
    if (film) setStreaming({ film, imdb: imdbMap[film.filmId] });
  }, [room, films]);

  const openRoom = (r) => { setRoom(r); setSocialOpen(false); };
  const leaveRoom = async () => {
    if (room) socialApi(`rooms.php/${room.code}/leave`, "POST").catch(() => {});
    setRoom(null);
  };

  // ── Toast helper ──────────────────────────────────────────────────────
  const showToast = (msg, ok = true, action = null) => {
    setToast({ msg, ok, action });
    setTimeout(() => setToast((t) => (t && t.msg === msg ? null : t)), action ? 10000 : 3500);
  };

  // ── Trash: deleted items stay restorable for 24 h ─────────────────────
  const restoreFromTrash = async (item) => {
    try {
      const res = await fetch(`${DB_API}/trash/${item.cestinoId}/restore`, { method: "POST", headers: authHdr() });
      const payload = await res.json();
      if (isUnauthorized(res.status, payload)) { onLogout(); return; }
      if (!res.ok || !payload?.success) throw new Error(apiErrorMessage(payload, "Errore ripristino"));
      showToast(item.type === "episodio" ? `Episodio ${item.name} ripristinato` : "Ripristinato");
      await loadFilms();
      if (item.type === "episodio") refreshFilmStatus(item.filmId);
    } catch (e) {
      showToast(e.message, false);
    }
  };

  // ── CRUD ──────────────────────────────────────────────────────────────
  const deleteFilm = async (filmId) => {
    if (!confirm("Spostare nel cestino? Potrai ripristinarlo entro 24 ore, poi verrà cancellato definitivamente.")) return;
    try {
      const res = await fetch(`${DB_API}/${filmId}`, { method: "DELETE", headers: authHdr() });
      const payload = await res.json();
      if (isUnauthorized(res.status, payload)) {
        onLogout();
        return;
      }
      if (!res.ok || !payload?.success) throw new Error(apiErrorMessage(payload, "Errore eliminazione"));
      const cestinoId = payload?.data?.cestinoId;
      showToast("Spostato nel cestino (24 ore)", true, cestinoId ? { label: "Annulla", run: () => restoreFromTrash({ cestinoId, type: "film" }) } : null);
      setFilms(f => f.filter(x => x.filmId !== filmId));
      if (streaming?.film?.filmId === filmId) setStreaming(null);
      setModal(null);
    } catch (e) {
      showToast(e.message, false);
    }
  };

  const deleteEpisode = async (filmId, filename) => {
    if (!confirm(`Spostare l'episodio ${filename} nel cestino? Potrai ripristinarlo entro 24 ore.`)) return false;
    try {
      const res = await fetch(`${DB_API}/${filmId}/episodes?filename=${encodeURIComponent(filename)}`, { method: "DELETE", headers: authHdr() });
      const payload = await res.json();
      if (isUnauthorized(res.status, payload)) { onLogout(); return false; }
      if (!res.ok || !payload?.success) throw new Error(apiErrorMessage(payload, "Errore eliminazione episodio"));
      const cestinoId = payload?.data?.cestinoId;
      showToast(`Episodio ${filename} nel cestino (24 ore)`, true, cestinoId ? { label: "Annulla", run: () => restoreFromTrash({ cestinoId, type: "episodio", name: filename, filmId }) } : null);
      await refreshFilmStatus(filmId);
      return true;
    } catch (e) {
      showToast(e.message, false);
      return false;
    }
  };

  const saveFilm = async ({ filmId, durataFilm, phath, watchlist, generi }) => {
    const isEdit = !!filmId;
    try {
      const res = await fetch(isEdit ? `${DB_API}/${filmId}` : DB_API, {
        method: isEdit ? "PUT" : "POST",
        headers: authHdr(),
        body: JSON.stringify({
          durataFilm: parseFloat(durataFilm),
          phath,
          generi: Array.isArray(generi) ? generi.map((g) => String(g).trim()).filter(Boolean) : [],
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
        const normalizedGeneri = Array.isArray(generi) ? generi.map((g) => String(g).trim()).filter(Boolean) : [];
        const newFilm = {
          filmId: payload?.data?.filmId,
          phath,
          durataFilm,
          generi: normalizedGeneri,
          genere: normalizedGeneri.join(", "),
        };
        setTimeout(() => setModal({ type: "upload", film: newFilm }), 300);
      }
    } catch (e) {
      showToast(e.message, false);
    }
  };

  const toggleWatchlist = async (film) => {
    const next = !film.watchlist;
    try {
      const res = await fetch(`${DB_API}/${film.filmId}`, {
        method: "PUT",
        headers: authHdr(),
        body: JSON.stringify({ watchlist: next }),
      });
      const payload = await res.json();
      if (isUnauthorized(res.status, payload)) { onLogout(); return; }
      if (!res.ok || !payload?.success) throw new Error(apiErrorMessage(payload, "Errore watchlist"));
      setFilms((prev) => prev.map((f) => f.filmId === film.filmId ? { ...f, watchlist: next } : f));
      showToast(next ? "Aggiunto alla watchlist" : "Rimosso dalla watchlist");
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
    const genre = String(f?.genere ?? "");
    const query = search.toLowerCase();
    return title.toLowerCase().includes(query) || genre.toLowerCase().includes(query);
  });

  const personalizedFeed = useMemo(() => {
    const parseGenres = (film) => {
      if (Array.isArray(film?.generi)) return film.generi.filter(Boolean);
      return String(film?.genere || "")
        .split(",")
        .map((g) => g.trim())
        .filter(Boolean);
    };

    const genreScore = new Map();
    films.forEach((film) => {
      const watchedSeconds = Number(film?.durataVista || 0);
      const watchedWeight = Math.min(6, watchedSeconds / 600); // +1 every 10 minutes watched
      const watchlistWeight = film?.watchlist ? 2 : 0;
      const totalWeight = watchedWeight + watchlistWeight;
      if (totalWeight <= 0) return;
      parseGenres(film).forEach((g) => {
        genreScore.set(g, (genreScore.get(g) || 0) + totalWeight);
      });
    });

    const hasTasteProfile = genreScore.size > 0;
    const ranked = [...visible].sort((a, b) => {
      const aGenres = parseGenres(a);
      const bGenres = parseGenres(b);
      const aScore = aGenres.reduce((sum, g) => sum + (genreScore.get(g) || 0), 0);
      const bScore = bGenres.reduce((sum, g) => sum + (genreScore.get(g) || 0), 0);
      const aWatched = Number(a?.durataVista || 0) > 0 ? 1 : 0;
      const bWatched = Number(b?.durataVista || 0) > 0 ? 1 : 0;

      // Prefer movies matching user taste and less watched.
      if (bScore !== aScore) return bScore - aScore;
      if (aWatched !== bWatched) return aWatched - bWatched;
      return Number(b?.filmId || 0) - Number(a?.filmId || 0);
    });

    if (!hasTasteProfile) {
      // New/empty profile: propose recent films as starter feed.
      return [...visible]
        .sort((a, b) => Number(b?.filmId || 0) - Number(a?.filmId || 0))
        .slice(0, 6);
    }

    return ranked.slice(0, 6);
  }, [films, visible]);

  const watchlistFilms = useMemo(
    () => visible.filter((film) => !!film?.watchlist),
    [visible]
  );

  // ── Render ────────────────────────────────────────────────────────────
  return (

    <div style={{ minHeight: "100vh", background: "#0b0f0e", color: "#e6f0ed", fontFamily: "'Inter',sans-serif" }}>

      <Sidebar
        active={accountOpen ? "account" : "home"}
        onHome={() => {
          if (room) leaveRoom();
          setStreaming(null);
          setAccountOpen(false);
        }}
        onSocial={() => { setRoomSnap(null); setSocialOpen(true); }}
        onTrash={() => setTrashOpen(true)}
        onAccount={() => setAccountOpen(true)}
      />

      <div className="app-shell">
      <Header setSearch={setSearch} search={search} films={films} onAdd={() => setModal({ type: "form", film: { durataFilm: "", phath: "" } })} />

      {trashOpen && (
        <TrashModal
          DB_API={DB_API}
          authHdr={authHdr}
          onClose={() => setTrashOpen(false)}
          onRestore={restoreFromTrash}
        />
      )}

      {socialOpen && (
        <SocialModal
          film={room ? null : streaming?.film}
          snap={roomSnap}
          films={films}
          onClose={() => setSocialOpen(false)}
          onOpenRoom={openRoom}
          toast={showToast}
        />
      )}

      <main className="app-main" style={{ padding: 24, maxWidth: 1400, margin: "0 auto" }}>
        {accountOpen && <AccountPage onLogout={onLogout} />}
        {!accountOpen && streaming && (
          <StreamingPage
            film={streaming.film}
            imdb={streaming.imdb}
            pathToQuery={pathToQuery}
            onRefreshFilmStatus={refreshFilmStatus}
            room={room}
            onCreateRoom={(snap) => { setRoomSnap(snap); setSocialOpen(true); }}
            onLeaveRoom={leaveRoom}
            onDeleteEpisode={(filename) => deleteEpisode(streaming.film.filmId, filename)}
            onDeleteSerie={() => deleteFilm(streaming.film.filmId)}
            onBack={() => { if (room) leaveRoom(); setStreaming(null); }}
            onWatchProgress={(seconds) => syncWatchingState(streaming.film.filmId, seconds, false)}
            onWatchEnded={(seconds) => syncWatchingState(streaming.film.filmId, seconds, true)}
            onUpload={async () => {
              // refresh first so the modal knows which episodes are already on the server
              const fresh = await refreshFilmStatus(streaming.film.filmId);
              setModal({ type: "upload", film: { ...streaming.film, ...(fresh || {}) } });
            }}
          />
        )}

        {!accountOpen && !streaming && (
          <>
            {!loading && !error && !search && personalizedFeed.length > 0 && (
              <section style={{ marginBottom: 24 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
                  <h3 style={{ fontSize: 16, margin: 0 }}>✨ Per Te</h3>
                </div>
                <Carousel label="Per Te">
                  {personalizedFeed.map((film, i) => (
                    <FilmCard
                      key={`feed-${film.filmId}`}
                      film={film}
                      imdb={imdbMap[film.filmId]}
                      delay={i * 35}
                      pathToQuery={() => pathToQuery(film.phath)}
                      onView={() => setModal({ type: "view", film, imdb: imdbMap[film.filmId] })}
                      onStream={() => setStreaming({ film, imdb: imdbMap[film.filmId] })}
                      onEdit={() => setModal({ type: "form", film: { ...film } })}
                      onUpload={() => setModal({ type: "upload", film })}
                      onToggleWatchlist={() => toggleWatchlist(film)}
                    />
                  ))}
                </Carousel>
              </section>
            )}

            {!loading && !error && !search && watchlistFilms.length > 0 && (
              <section className="mb-6">
                <div className="flex flex-wrap items-center justify-between gap-1 mb-3">
                  <h3 style={{ fontSize: 16, margin: 0 }}>📌 Watchlist</h3>
                  <p style={{ fontSize: 11, color: "rgba(255,255,255,.4)", margin: 10 }}>
                    I film che hai salvato per dopo
                  </p>
                </div>
                <Carousel label="Watchlist">
                  {watchlistFilms.map((film, i) => (
                    <FilmCard
                      key={`watchlist-${film.filmId}`}
                      film={film}
                      imdb={imdbMap[film.filmId]}
                      delay={i * 35}
                      pathToQuery={() => pathToQuery(film.phath)}
                      onView={() => setModal({ type: "view", film, imdb: imdbMap[film.filmId] })}
                      onStream={() => setStreaming({ film, imdb: imdbMap[film.filmId] })}
                      onEdit={() => setModal({ type: "form", film: { ...film } })}
                      onUpload={() => setModal({ type: "upload", film })}
                      onToggleWatchlist={() => toggleWatchlist(film)}
                    />
                  ))}
                </Carousel>
              </section>
            )}

            {error && (
              <div style={{
                background: "rgba(248,113,113,.1)",
                border: "1px solid rgba(248,113,113,.25)",
                color: "#fca5a5",
                borderRadius: 12,
                padding: "12px 18px",
                marginBottom: 20,
                fontSize: 14,
              }}>
                ⚠ {error}
              </div>
            )}

            {loading ? (
              // Skeleton grid
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 sm:gap-4">
                {[...Array(12)].map((_, i) => (
                  <div key={i} style={{ borderRadius: 14, overflow: "hidden" }}>
                    <div className="skeleton" style={{ aspectRatio: "2/3", width: "100%" }} />
                    <div style={{ background: "#111715", padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
                      <div className="skeleton" style={{ height: 12, width: "70%" }} />
                      <div className="skeleton" style={{ height: 10, width: "35%" }} />
                    </div>
                  </div>
                ))}
              </div>

            ) : visible.length === 0 ? (
              // Empty state
              <div style={{ textAlign: "center", padding: "80px 0", color: "rgba(255,255,255,.2)" }}>
                <div style={{ fontSize: 48, marginBottom: 14 }}>🎬</div>
                <p style={{ fontSize: 17, fontWeight: 600, marginBottom: 6 }}>
                  {search ? "Nessun risultato" : "Nessun film nel database"}
                </p>
                <p style={{ fontSize: 13 }}>
                  {search ? "Prova un altro termine" : 'Clicca "Aggiungi" per iniziare'}
                </p>
              </div>

            ) : (
              // Library: carousel normally, plain grid while searching so every result is visible
              search ? (
                <div className="film-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(20%,1fr))", gap: 18 }}>
                {visible.map((film, i) => (
                  <FilmCard
                    key={film.filmId}
                    film={film}
                    imdb={imdbMap[film.filmId]}
                    delay={i * 35}
                    pathToQuery={() => pathToQuery(film.phath)}
                    onView={() => setModal({ type: "view", film, imdb: imdbMap[film.filmId] })}
                    onStream={() => setStreaming({ film, imdb: imdbMap[film.filmId] })}
                    onEdit={() => setModal({ type: "form", film: { ...film } })}
                    onUpload={() => setModal({ type: "upload", film })}
                      onToggleWatchlist={() => toggleWatchlist(film)}
                  />
                ))}
              </div>
              ) : (
                <section>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
                    <h3 style={{ fontSize: 16, margin: 0 }}>🎬 Tutti i film</h3>
                    <span style={{ fontSize: 11, color: "rgba(255,255,255,.4)" }}>{visible.length}</span>
                  </div>
                  <Carousel label="Tutti i film">
                {visible.map((film, i) => (
                  <FilmCard
                    key={film.filmId}
                    film={film}
                    imdb={imdbMap[film.filmId]}
                    delay={i * 35}
                    pathToQuery={() => pathToQuery(film.phath)}
                    onView={() => setModal({ type: "view", film, imdb: imdbMap[film.filmId] })}
                    onStream={() => setStreaming({ film, imdb: imdbMap[film.filmId] })}
                    onEdit={() => setModal({ type: "form", film: { ...film } })}
                    onUpload={() => setModal({ type: "upload", film })}
                      onToggleWatchlist={() => toggleWatchlist(film)}
                  />
                ))}
                  </Carousel>
                </section>
              )
            )}
          </>
        )}
      </main>
      </div>

      {/* Modals */}
      {modal && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setModal(null)}>

          {modal.type === "view" && (
            <ViewModal
              film={modal.film}
              imdb={modal.imdb}
              onClose={() => setModal(null)}
              onEdit={() => setModal({ type: "form", film: { ...modal.film } })}
              onUpload={() => setModal({ type: "upload", film: modal.film })}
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
              token={getToken()}
            />
          )}

          {modal.type === "upload" && (
            <UploadModal
              film={modal.film}
              onClose={() => { refreshFilmStatus(modal.film.filmId); setModal(null); }}   // also picks up episodes from an interrupted upload
              onDone={(uploaded = 1, skipped = 0) => {
                const id = modal.film.filmId;
                const isSerie = modal.film.isSerie || !/\.[a-z0-9]{2,4}$/i.test(String(modal.film.phath || ""));
                const skipNote = skipped > 0 ? ` · ${skipped} già present${skipped === 1 ? "e saltato" : "i saltati"}` : "";
                showToast(isSerie
                  ? (uploaded > 0
                      ? `${uploaded} episod${uploaded === 1 ? "io caricato" : "i caricati"}!${skipNote}`
                      : `Nessun nuovo episodio${skipNote}`)
                  : "File caricato con successo!");
                setModal(null);
                // pull the new episode list now, and again while ffmpeg/HLS is still working
                refreshFilmStatus(id);
                setTimeout(() => refreshFilmStatus(id), 6000);
                setTimeout(() => refreshFilmStatus(id), 20000);
              }}
              UPLOAD_API={UPLOAD_API}
              getToken={getToken}         // pass the function, UploadModal calls getToken()
            />
          )}

        </div>
      )}

      {toast && (
        <div className={`toast ${toast.ok ? "toast-ok" : "toast-err"}`}>
          {toast.msg}
          {toast.action && (
            <button
              onClick={() => { const a = toast.action; setToast(null); a.run(); }}
              style={{ marginLeft: 14, background: "none", border: "none", color: "inherit", fontWeight: 700, textDecoration: "underline", cursor: "pointer" }}
            >
              {toast.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}