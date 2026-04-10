import { useEffect, useMemo, useRef, useState } from "react";
import Hls from "hls.js";

function StreamingPage({
  film,
  imdb,
  pathToQuery,
  onRefreshFilmStatus,
  onBack,
  onWatchProgress,
  onWatchEnded,
} : {
  film: any,
  imdb: any,
  pathToQuery: any,
  onRefreshFilmStatus: (filmId: number) => Promise<any>,
  onBack: any,
  onWatchProgress: (seconds: number) => void,
  onWatchEnded: (seconds: number) => void,
}) {
  const title = imdb?.["#TITLE"] ?? pathToQuery(film.phath);
  const year = imdb?.["#YEAR"] ?? "—";
  const poster = imdb?.["#IMG_POSTER"] ?? imdb?.["#IMG"] ?? null;
  const rank = imdb?.["#RANK"] ?? null;
  const actors = imdb?.["#ACTORS"] ?? null;
  const aka = imdb?.["#AKA"] ?? null;
  const imdbId = imdb?.["#IMDB_ID"] ?? null;
  const genre = film?.genere ?? null;
  const durationMinutes = Number(film?.durataFilm || 0);
  const watchedSeconds = Number(film?.durataVista || 0);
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
  const mp4Url = useMemo(() => {
    if (film?.sourceUrl) return String(film.sourceUrl);
    if (film?.sourcePath) return `http://localhost${String(film.sourcePath)}`;
    return `http://localhost/uploads/films/${encodeURIComponent(String(film?.phath || ""))}`;
  }, [film?.phath, film?.sourcePath, film?.sourceUrl]);
  const hlsUrl = useMemo(() => {
    if (film?.hlsUrl) return String(film.hlsUrl);
    if (film?.hlsPath) return `http://localhost${String(film.hlsPath)}`;

    const fileName = String(film?.phath || "");
    const replaced = fileName.replace(/\.[^/.]+$/, ".m3u8");
    const hlsName = replaced === fileName ? `${fileName}.m3u8` : replaced;
    return `http://localhost/uploads/films/${encodeURIComponent(hlsName)}`;
  }, [film?.hlsPath, film?.hlsUrl, film?.phath]);
  const streamUrl = useMp4Fallback ? mp4Url : (resolvedHlsUrl || hlsUrl);

  useEffect(() => {
    setUseMp4Fallback(false);
    setBuffering(true);
    setErrorMsg(null);
    setInfoMsg(null);
    setResolvedHlsUrl(null);
    hasSeekedRef.current = false;
  }, [film?.filmId]);

  useEffect(() => {
    if (useMp4Fallback) return;
    if (film?.hlsUploaded === false) {
      setUseMp4Fallback(true);
      setInfoMsg("Stiamo generando i file HLS (.m3u8/.ts) in background. Riproduzione MP4 temporanea.");
      return;
    }
    let cancelled = false;

    const buildCandidates = () => {
      const original = String(film?.phath || "");
      const base = original.replace(/\.[^/.]+$/, "");
      const extReplaced = original.replace(/\.[^/.]+$/, ".m3u8");
      const hlsName = extReplaced === original ? `${original}.m3u8` : extReplaced;
      const normalized = base.replace(/\s+/g, "-");
      const underscored = base.replace(/\s+/g, "_");

      return Array.from(new Set([
        film?.hlsUrl ? String(film.hlsUrl) : null,
        film?.hlsPath ? `http://localhost${String(film.hlsPath)}` : null,
        `http://localhost/uploads/films/${encodeURIComponent(hlsName)}`,
        `http://localhost/uploads/films/${encodeURIComponent(normalized)}/${encodeURIComponent(normalized)}.m3u8`,
        `http://localhost/uploads/films/${encodeURIComponent(underscored)}/${encodeURIComponent(underscored)}.m3u8`,
        `http://localhost/uploads/films/${encodeURIComponent(base)}/${encodeURIComponent(hlsName)}`,
      ].filter(Boolean) as string[]));
    };

    const resolvePlayableHls = async () => {
      const candidates = buildCandidates();
      for (const url of candidates) {
        try {
          const res = await fetch(url, { method: "GET", cache: "no-store" });
          if (!cancelled && res.ok) {
            setResolvedHlsUrl(url);
            return;
          }
        } catch {
          // try next candidate
        }
      }
      if (!cancelled) {
        setUseMp4Fallback(true);
        setErrorMsg("HLS non trovato (404): uso fallback MP4.");
      }
    };

    resolvePlayableHls();
    return () => {
      cancelled = true;
    };
  }, [film?.hlsPath, film?.hlsUrl, film?.phath, useMp4Fallback]);

  useEffect(() => {
    if (film?.hlsUploaded !== false) return;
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
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [film?.filmId, film?.hlsUploaded, onRefreshFilmStatus]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let cancelled = false;

    const tryAutoplay = () => {
      video.play().catch(() => {
        // Avoid unhandled promise errors when browser blocks/interupts autoplay.
      });
    };

    const onLoadedData = () => {
      if (cancelled) return;
      setBuffering(false);
      setErrorMsg(null);
      tryAutoplay();
    };
    const onLoadedMetadata = () => {
      if (cancelled || hasSeekedRef.current || resumeSeconds <= 0) return;
      const duration = Number(video.duration || 0);
      if (duration > 0) {
        // Seek near saved position but keep a small safety margin from the end.
        const target = Math.max(0, Math.min(resumeSeconds, Math.max(0, duration - 2)));
        video.currentTime = target;
        hasSeekedRef.current = true;
      }
    };
    const onWaiting = () => {
      if (cancelled) return;
      setBuffering(true);
    };
    const onPlaying = () => {
      if (cancelled) return;
      setBuffering(false);
    };
    const onNativeError = () => {
      if (cancelled) return;
      if (!useMp4Fallback) {
        setErrorMsg("HLS non disponibile. Puoi usare il fallback MP4 (piu lento).");
        return;
      }
      setErrorMsg("Impossibile riprodurre il video.");
    };

    video.addEventListener("loadeddata", onLoadedData);
    video.addEventListener("loadedmetadata", onLoadedMetadata);
    video.addEventListener("waiting", onWaiting);
    video.addEventListener("playing", onPlaying);
    video.addEventListener("error", onNativeError);

    // Safari/iOS can play HLS natively.
    if (!useMp4Fallback && video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = streamUrl;
    } else if (!useMp4Fallback && Hls.isSupported()) {
      // Most modern browsers need MediaSource via hls.js.
      const hls = new Hls({
        startPosition: -1,
        maxBufferLength: 10,
        maxMaxBufferLength: 20,
        backBufferLength: 30,
      });
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (cancelled) return;
        setBuffering(false);
        tryAutoplay();
      });
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (cancelled) return;
        if (!data?.fatal) return;
        if (!useMp4Fallback) {
          setErrorMsg("Stream HLS instabile. Puoi usare il fallback MP4 (piu lento).");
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
      // Fallback or unsupported HLS.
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

  return (
    <div style={{ maxWidth: 1200, margin: "0 auto", padding: "24px" }}>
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
              {year} · Film #{film.filmId} {rank ? `· IMDb rank #${rank}` : ""}
            </p>
            {aka && (
              <p style={{ margin: "8px 0 0 0", fontSize: 12, color: "rgba(255,255,255,.45)" }}>
                AKA: {aka}
              </p>
            )}
            {actors && (
              <p style={{ margin: "8px 0 0 0", fontSize: 12, color: "rgba(255,255,255,.55)" }}>
                Cast: {actors}
              </p>
            )}
            <div style={{ marginTop: 12, display: "flex", gap: 10, flexWrap: "wrap" }}>
              <span style={{ fontSize: 11, padding: "4px 8px", borderRadius: 999, background: "rgba(232,115,74,.16)", color: "#f5a623" }}>
                Durata: {durationMinutes > 0 ? `${durationMinutes} min` : "—"}
              </span>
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
        <div style={{ display: "flex", alignItems: "flex-start" }}>
          <button className="btn btn-ghost" onClick={onBack}>← Torna alla libreria</button>
        </div>
      </div>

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
              onWatchProgress(current);
            }
          }}
          onEnded={(e) => {
            const current = Math.floor(e.currentTarget.currentTime || 0);
            onWatchEnded(current);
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
                  onClick={() => {
                    setErrorMsg(null);
                    setUseMp4Fallback(true);
                    setBuffering(true);
                  }}
                >
                  Usa fallback MP4 (download piu lento)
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
