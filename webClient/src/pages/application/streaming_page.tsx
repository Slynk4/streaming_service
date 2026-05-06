import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import Hls from "hls.js";

// ─── Episode progress encoding ────────────────────────────────────────────────
// durataVista = episodeIndex * EP_SLOT + secondsInEpisode
// EP_SLOT = 100 000 → max 27.7 h/episode, max episode index = any large int.
// Films: episodeIndex = 0, so durataVista stays as raw seconds (backward compat).
const EP_SLOT = 100_000;
const encodeProgress = (epIndex: number, seconds: number) =>
  epIndex * EP_SLOT + Math.max(0, Math.floor(seconds));
const decodeProgress = (durataVista: number) => ({
  epIndex: Math.floor(durataVista / EP_SLOT),
  seconds: durataVista % EP_SLOT,
});

function StreamingPage({
  film,
  imdb,
  pathToQuery,
  onRefreshFilmStatus,
  onBack,
  onWatchProgress,
  onWatchEnded,
  onUpload,
}: {
  film: any,
  imdb: any,
  pathToQuery: any,
  onRefreshFilmStatus: (filmId: number) => Promise<any>,
  onBack: any,
  onWatchProgress: (encodedSeconds: number) => void,
  onWatchEnded: (encodedSeconds: number) => void,
  onUpload: () => void,
}) {
  const isSerie = !!film?.isSerie;
  const episodes: any[] = Array.isArray(film?.episodes) ? film.episodes : [];

  // Decode saved position
  const savedEncoded = Number(film?.durataVista || 0);
  const { epIndex: savedEpIndex, seconds: savedSeconds } = decodeProgress(savedEncoded);

  const title = imdb?.["#TITLE"] ?? pathToQuery(film.phath);
  const year = imdb?.["#YEAR"] ?? "—";
  const poster = imdb?.["#IMG_POSTER"] ?? imdb?.["#IMG"] ?? null;
  const rank = imdb?.["#RANK"] ?? null;
  const actors = imdb?.["#ACTORS"] ?? null;
  const aka = imdb?.["#AKA"] ?? null;
  const imdbId = imdb?.["#IMDB_ID"] ?? null;
  const genre = film?.genere ?? null;

  const durationMinutes = Number(film?.durataFilm || 0);

  // ── Episode state ──────────────────────────────────────────────────────────
  const [currentEpIdx, setCurrentEpIdx] = useState(() =>
    isSerie ? Math.min(savedEpIndex, Math.max(0, episodes.length - 1)) : 0
  );

  // Reset current episode when film changes
  useEffect(() => {
    if (isSerie) {
      setCurrentEpIdx(Math.min(savedEpIndex, Math.max(0, episodes.length - 1)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [film?.filmId]);

  const currentEp = isSerie ? episodes[currentEpIdx] ?? null : null;

  // Watch progress for display (episode-aware)
  const watchedSeconds = isSerie
    ? (currentEpIdx === savedEpIndex ? savedSeconds : 0)
    : Number(film?.durataVista || 0);
  const watchedMinutes = Math.floor(watchedSeconds / 60);
  const resumeSeconds = Math.max(0, watchedSeconds);
  const watchProgress = durationMinutes > 0
    ? Math.max(0, Math.min(100, Math.round((watchedMinutes / durationMinutes) * 100)))
    : 0;

  const lastSentRef = useRef(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hasSeekedRef = useRef(false);

  const [useMp4Fallback, setUseMp4Fallback] = useState(false);
  const [buffering, setBuffering] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [resolvedHlsUrl, setResolvedHlsUrl] = useState<string | null>(null);

  // Same origin/scheme as the API. Falling back to http://localhost would be
  // blocked as mixed content when the page is served over HTTPS.
  const API_BASE = "https://streamingapi.slynk.org/";
  const joinApi = (relPath: string) =>
    API_BASE + String(relPath || "").replace(/^\/+/, "");

  // ── URL resolution ────────────────────────────────────────────────────────
  // Layout on disk:
  //   Film  : uploads/films/{film_dir}/{file.mp4}        + .m3u8
  //   Serie : uploads/films/{serie}/{episode_dir}/{file} + .m3u8
  const filmDirFromPhath = (phath: string) =>
    phath.replace(/\.[^/.]+$/, "").replace(/[^a-zA-Z0-9\-_]/g, "_");

  const mp4Url = useMemo(() => {
    if (isSerie && currentEp) {
      return currentEp.sourceUrl ?? joinApi(currentEp.sourcePath);
    }
    if (film?.sourceUrl) return String(film.sourceUrl);
    if (film?.sourcePath) return joinApi(String(film.sourcePath));
    const fileName = String(film?.phath || "");
    const dirName = filmDirFromPhath(fileName);
    return joinApi(`uploads/films/${encodeURIComponent(dirName)}/${encodeURIComponent(fileName)}`);
  }, [isSerie, currentEp, film?.phath, film?.sourcePath, film?.sourceUrl]);

  const hlsUrl = useMemo(() => {
    if (isSerie && currentEp) {
      return currentEp.hlsUrl ?? joinApi(currentEp.hlsPath);
    }
    if (film?.hlsUrl) return String(film.hlsUrl);
    if (film?.hlsPath) return joinApi(String(film.hlsPath));
    const fileName = String(film?.phath || "");
    const dirName = filmDirFromPhath(fileName);
    const replaced = fileName.replace(/\.[^/.]+$/, ".m3u8");
    const hlsName = replaced === fileName ? `${fileName}.m3u8` : replaced;
    return joinApi(`uploads/films/${encodeURIComponent(dirName)}/${encodeURIComponent(hlsName)}`);
  }, [isSerie, currentEp, film?.hlsPath, film?.hlsUrl, film?.phath]);

  const streamUrl = useMp4Fallback ? mp4Url : (resolvedHlsUrl || hlsUrl);

  // ── Reset when episode or film changes ────────────────────────────────────
  useEffect(() => {
    setUseMp4Fallback(false);
    setBuffering(true);
    setErrorMsg(null);
    setInfoMsg(null);
    setResolvedHlsUrl(null);
    hasSeekedRef.current = false;
    lastSentRef.current = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [film?.filmId, currentEpIdx]);

  // ── HLS URL resolver ──────────────────────────────────────────────────────
  // Deps: episode-specific hlsPath/hlsUrl (change when episode changes),
  // film-level phath/hlsPath/hlsUrl, and useMp4Fallback.
  // NOTE: isSerie and currentEpIdx are NOT deps — they're captured via currentEp.
  useEffect(() => {
    if (useMp4Fallback) return;

    // Decide if HLS is available at all
    const hlsUploaded = isSerie
      ? (currentEp?.hlsUploaded ?? false)
      : film?.hlsUploaded;

    if (hlsUploaded === false) {
      setUseMp4Fallback(true);
      setInfoMsg("HLS non ancora pronto, riproduzione MP4 temporanea.");
      return;
    }

    let cancelled = false;

    const buildCandidates = (): string[] => {
      if (currentEp) {
        // Serie episode
        return [
          currentEp.hlsUrl,
          currentEp.hlsPath ? `https://streamingapi.slynk.org/${currentEp.hlsPath}` : null,
        ].filter(Boolean) as string[];
      }
      // Film
      const original = String(film?.phath || "");
      const base = original.replace(/\.[^/.]+$/, "");
      const extR = original.replace(/\.[^/.]+$/, ".m3u8");
      const hlsName = extR === original ? `${original}.m3u8` : extR;
      const normalized = base.replace(/\s+/g, "-");
      const underscored = base.replace(/\s+/g, "_");
      return Array.from(new Set([
        film?.hlsUrl ? String(film.hlsUrl) : null,
        film?.hlsPath ? `https://streamingapi.slynk.org/${String(film.hlsPath)}` : null,
        `https://streamingapi.slynk.org/uploads/films/${encodeURIComponent(hlsName)}`,
        `https://streamingapi.slynk.org/uploads/films/${encodeURIComponent(normalized)}/${encodeURIComponent(normalized)}.m3u8`,
        `https://streamingapi.slynk.org/uploads/films/${encodeURIComponent(underscored)}/${encodeURIComponent(underscored)}.m3u8`,
        `https://streamingapi.slynk.org/uploads/films/${encodeURIComponent(base)}/${encodeURIComponent(hlsName)}`,
      ].filter(Boolean) as string[]));
    };

    const resolve = async () => {
      for (const url of buildCandidates()) {
        try {
          const res = await fetch(url, { method: "GET", cache: "no-store" });
          if (!cancelled && res.ok) { setResolvedHlsUrl(url); return; }
        } catch { /* try next candidate */ }
      }
      if (!cancelled) {
        setUseMp4Fallback(true);
        setErrorMsg("HLS non trovato: uso fallback MP4.");
      }
    };

    resolve();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    film?.hlsPath, film?.hlsUrl, film?.phath,
    currentEp?.hlsPath, currentEp?.hlsUrl,
    useMp4Fallback,
  ]);

  // ── Poll HLS readiness (film only) ───────────────────────────────────────
  useEffect(() => {
    if (isSerie || film?.hlsUploaded !== false) return;
    let cancelled = false;
    const tick = async () => {
      const fresh = await onRefreshFilmStatus?.(film.filmId);
      if (cancelled || !fresh) return;
      if (fresh.hlsUploaded === true) {
        setInfoMsg("HLS pronto: passaggio automatico allo streaming segmentato.");
        setUseMp4Fallback(false);
        setResolvedHlsUrl(null);
        setBuffering(true);
      }
    };
    const timer = setInterval(tick, 8000);
    tick();
    return () => { cancelled = true; clearInterval(timer); };
  }, [film?.filmId, film?.hlsUploaded, onRefreshFilmStatus, isSerie]);

  // ── Video player setup ────────────────────────────────────────────────────
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let cancelled = false;

    const tryAutoplay = () => video.play().catch(() => { });

    const onLoadedData = () => { if (!cancelled) { setBuffering(false); setErrorMsg(null); tryAutoplay(); } };
    const onLoadedMetadata = () => {
      if (cancelled || hasSeekedRef.current || resumeSeconds <= 0) return;
      const dur = Number(video.duration || 0);
      if (dur > 0) {
        video.currentTime = Math.max(0, Math.min(resumeSeconds, Math.max(0, dur - 2)));
        hasSeekedRef.current = true;
      }
    };
    const onWaiting = () => { if (!cancelled) setBuffering(true); };
    const onPlaying = () => { if (!cancelled) setBuffering(false); };
    const onNativeError = () => {
      if (cancelled) return;
      if (!useMp4Fallback) { setErrorMsg("HLS non disponibile. Puoi usare il fallback MP4 (più lento)."); return; }
      setErrorMsg("Impossibile riprodurre il video.");
    };

    video.addEventListener("loadeddata", onLoadedData);
    video.addEventListener("loadedmetadata", onLoadedMetadata);
    video.addEventListener("waiting", onWaiting);
    video.addEventListener("playing", onPlaying);
    video.addEventListener("error", onNativeError);

    if (!useMp4Fallback && video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = streamUrl;
    } else if (!useMp4Fallback && Hls.isSupported()) {
      const hls = new Hls({ startPosition: -1, maxBufferLength: 10, maxMaxBufferLength: 20, backBufferLength: 30 });
      hls.on(Hls.Events.MANIFEST_PARSED, () => { if (!cancelled) { setBuffering(false); tryAutoplay(); } });
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (cancelled || !data?.fatal) return;
        if (!useMp4Fallback) {
          setErrorMsg("Stream HLS instabile. Puoi usare il fallback MP4 (più lento).");
          hls.destroy();
          return;
        }
        setErrorMsg("Errore durante la riproduzione HLS.");
      });
      hls.loadSource(streamUrl);
      hls.attachMedia(video);
      return () => {
        cancelled = true;
        video.removeEventListener("loadeddata", onLoadedData);
        video.removeEventListener("loadedmetadata", onLoadedMetadata);
        video.removeEventListener("waiting", onWaiting);
        video.removeEventListener("playing", onPlaying);
        video.removeEventListener("error", onNativeError);
        hls.destroy();
      };
    } else {
      video.src = mp4Url;
    }

    return () => {
      cancelled = true;
      video.pause();
      video.removeAttribute("src");
      video.load();
      video.removeEventListener("loadeddata", onLoadedData);
      video.removeEventListener("loadedmetadata", onLoadedMetadata);
      video.removeEventListener("waiting", onWaiting);
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("error", onNativeError);
    };
  }, [mp4Url, resumeSeconds, streamUrl, useMp4Fallback]);

  // ── Episode navigation ────────────────────────────────────────────────────
  const goToEpisode = useCallback((idx: number) => {
    if (idx < 0 || idx >= episodes.length) return;
    setCurrentEpIdx(idx);
  }, [episodes.length]);

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div style={{ maxWidth: 1000, margin: "0 auto", padding: "24px" }}>

      {/* ── Info header ── */}
      <div style={{
        display: "flex",
        justifyContent: "space-between",
        gap: 18,
        marginBottom: 16,
        padding: 16,
        borderRadius: 14,
        border: "1px solid rgba(255,255,255,.08)",
        background: poster
          ? `linear-gradient(90deg, rgba(8,10,14,.9) 0%, rgba(8,10,14,.72) 45%, rgba(8,10,14,.9) 100%), url("${poster}") center/cover no-repeat`
          : "linear-gradient(180deg, rgba(255,255,255,.05), rgba(255,255,255,.02))",
      }}>
        <div style={{ display: "flex", gap: 16, minWidth: 0 }}>
          {poster ? (
            <img src={poster} alt={title} style={{ width: 120, height: 170, objectFit: "cover", borderRadius: 10, flexShrink: 0 }} />
          ) : (
            <div style={{ width: 120, height: 170, borderRadius: 10, background: "rgba(255,255,255,.06)", flexShrink: 0 }} />
          )}
          <div style={{ minWidth: 0 }}>
            <h2 style={{ fontSize: 26, margin: "0 0 6px 0", lineHeight: 1.2 }}>{title}</h2>
            <p style={{ margin: 0, fontSize: 13, color: "rgba(255,255,255,.62)" }}>
              {year} · {isSerie ? "Serie" : "Film"} #{film.filmId} {rank ? `· IMDb rank #${rank}` : ""}
            </p>
            {isSerie && currentEp && (
              <p style={{ margin: "6px 0 0 0", fontSize: 13, color: "#a5b4fc", fontWeight: 600 }}>
                Episodio {currentEpIdx + 1} — {currentEp.filename}
              </p>
            )}
            {aka && (
              <p style={{ margin: "8px 0 0 0", fontSize: 12, color: "rgba(255,255,255,.45)" }}>AKA: {aka}</p>
            )}
            {actors && (
              <p style={{ margin: "8px 0 0 0", fontSize: 12, color: "rgba(255,255,255,.55)" }}>Cast: {actors}</p>
            )}
            <div style={{ marginTop: 12, display: "flex", gap: 10, flexWrap: "wrap" }}>
              {!isSerie && (
                <span style={{ fontSize: 11, padding: "4px 8px", borderRadius: 999, background: "rgba(232,115,74,.16)", color: "#f5a623" }}>
                  Durata: {durationMinutes > 0 ? `${durationMinutes} min` : "—"}
                </span>
              )}
              {isSerie && (
                <span style={{ fontSize: 11, padding: "4px 8px", borderRadius: 999, background: "rgba(99,102,241,.18)", color: "#a5b4fc" }}>
                  {episodes.length} episod{episodes.length === 1 ? "io" : "i"}
                </span>
              )}
              <span style={{ fontSize: 11, padding: "4px 8px", borderRadius: 999, background: "rgba(74,222,128,.14)", color: "#86efac" }}>
                Visto: {watchProgress}%
              </span>
              {genre && (
                <span style={{ fontSize: 11, padding: "4px 8px", borderRadius: 999, background: "rgba(245,166,35,.16)", color: "#f5c36b" }}>
                  Genere: {genre}
                </span>
              )}
              {imdbId && (
                <span style={{ fontSize: 11, padding: "4px 8px", borderRadius: 999, background: "rgba(255,255,255,.08)", color: "rgba(255,255,255,.75)" }}>
                  IMDb: {imdbId}
                </span>
              )}
            </div>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
          {isSerie && (
            <button
              className="btn btn-upload"
              style={{ padding: "8px 14px", fontSize: 13, background: "rgba(99,102,241,.18)", border: "1px solid rgba(99,102,241,.3)", color: "#a5b4fc" }}
              onClick={onUpload}
            >
              ➕ Aggiungi Episodi
            </button>
          )}
          <button className="btn btn-ghost" onClick={onBack}>← Torna alla libreria</button>
        </div>
      </div>

      {/* ── Episode navigation (series only) ── */}
      {isSerie && episodes.length > 0 && (
        <div style={{ marginBottom: 14 }}>
          {/* Prev / Next buttons */}
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
            <button
              className="btn btn-ghost"
              onClick={() => goToEpisode(currentEpIdx - 1)}
              disabled={currentEpIdx === 0}
              style={{ opacity: currentEpIdx === 0 ? 0.3 : 1 }}
            >
              ← Ep precedente
            </button>
            <span style={{ flex: 1, textAlign: "center", fontSize: 13, color: "rgba(255,255,255,.5)" }}>
              Episodio {currentEpIdx + 1} / {episodes.length}
            </span>
            <button
              className="btn btn-ghost"
              onClick={() => goToEpisode(currentEpIdx + 1)}
              disabled={currentEpIdx === episodes.length - 1}
              style={{ opacity: currentEpIdx === episodes.length - 1 ? 0.3 : 1 }}
            >
              Ep successivo →
            </button>
          </div>

          {/* Episode pill list — horizontally scrollable */}
          <div
            style={{
              display: "flex",
              flexWrap: "nowrap",
              gap: 6,
              overflowX: "auto",
              overflowY: "hidden",
              paddingBottom: 6,
              scrollbarWidth: "thin",
              scrollbarColor: "rgba(129,140,248,.4) transparent",
            }}
          >
            {episodes.map((ep: any, i: number) => (
              <button
                key={ep.filename}
                onClick={() => goToEpisode(i)}
                title={ep.filename}
                style={{
                  flexShrink: 0,
                  padding: "5px 14px",
                  borderRadius: 999,
                  fontSize: 12,
                  fontWeight: 600,
                  border: i === currentEpIdx ? "1px solid #818cf8" : "1px solid rgba(255,255,255,.1)",
                  background: i === currentEpIdx ? "rgba(99,102,241,.25)" : "rgba(255,255,255,.05)",
                  color: i === currentEpIdx ? "#a5b4fc" : "rgba(255,255,255,.6)",
                  cursor: "pointer",
                  transition: "all .15s",
                  whiteSpace: "nowrap",
                }}
              >
                ep{i + 1}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ── Video player ── */}
      <div style={{ borderRadius: 14, overflow: "hidden", border: "1px solid rgba(255,255,255,.08)", background: "#000" }}>
        {infoMsg && (
          <div style={{ padding: 12, textAlign: "center", fontSize: 12, color: "#93c5fd", borderBottom: "1px solid rgba(255,255,255,.08)" }}>
            {infoMsg}
          </div>
        )}
        <video
          ref={videoRef}
          controls
          preload="metadata"
          style={{ width: "100%", maxHeight: "72vh", display: "block" }}
          onTimeUpdate={(e) => {
            const current = Math.floor(e.currentTarget.currentTime || 0);
            if (current - lastSentRef.current >= 5) {
              lastSentRef.current = current;
              onWatchProgress(encodeProgress(currentEpIdx, current));
            }
          }}
          onEnded={(e) => {
            const current = Math.floor(e.currentTarget.currentTime || 0);
            onWatchEnded(encodeProgress(currentEpIdx, current));
            // Auto-advance to next episode
            if (isSerie && currentEpIdx < episodes.length - 1) {
              setTimeout(() => goToEpisode(currentEpIdx + 1), 800);
            }
          }}
        >
          Il browser non supporta il tag video.
        </video>
        {buffering && (
          <div style={{ padding: 12, textAlign: "center", fontSize: 12, color: "rgba(255,255,255,.7)" }}>
            Caricamento stream in corso...
          </div>
        )}
        {errorMsg && (
          <div style={{ padding: 12, textAlign: "center", fontSize: 12, color: "#fca5a5" }}>
            {errorMsg}
            {!useMp4Fallback && (
              <div style={{ marginTop: 10 }}>
                <button
                  className="btn btn-ghost"
                  onClick={() => { setErrorMsg(null); setUseMp4Fallback(true); setBuffering(true); }}
                >
                  Usa fallback MP4 (download più lento)
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default StreamingPage;
