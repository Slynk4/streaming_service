import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import Hls from "hls.js";
import { socialApi, roomLinkUrl, socialBase } from "./social";
import { episodeLabels } from "./episodeNumber";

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
  room,
  onLeaveRoom,
  onCreateRoom,
  onDeleteEpisode,
  onDeleteSerie,
}: {
  film: any,
  imdb: any,
  pathToQuery: any,
  onRefreshFilmStatus: (filmId: number) => Promise<any>,
  onBack: any,
  onWatchProgress: (encodedSeconds: number) => void,
  onWatchEnded: (encodedSeconds: number) => void,
  onUpload: () => void,
  room?: any,
  onLeaveRoom?: () => void,
  onCreateRoom?: (snap: { episode: number, position: number, playing: boolean }) => void,
  onDeleteEpisode?: (filename: string) => Promise<boolean> | void,
  onDeleteSerie?: () => void,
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

  // ── Mobile detection ──────────────────────────────────────────────────────
  const [isMobile, setIsMobile] = useState(() => typeof window !== "undefined" && window.innerWidth < 600);
  useEffect(() => {
    const handler = () => setIsMobile(window.innerWidth < 600);
    window.addEventListener("resize", handler);
    return () => window.removeEventListener("resize", handler);
  }, []);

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
  // after a delete the list gets shorter: keep the selected index valid
  useEffect(() => {
    if (isSerie && episodes.length > 0 && currentEpIdx > episodes.length - 1) setCurrentEpIdx(episodes.length - 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [episodes.length]);
  // number shown for each episode = the number in its file name (ep_17.mp4 -> 17)
  const epLabels = useMemo(() => episodeLabels(episodes.map((e: any) => String(e.filename ?? ""))), [episodes]);
  const epLabel = (i: number) => epLabels[i] ?? i + 1;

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
  // Resume position is captured when the film/episode changes. It must NOT be an effect dependency:
  // durataVista is updated every few seconds while watching and would rebuild the player each time.
  const resumeRef = useRef(resumeSeconds);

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
    resumeRef.current = resumeSeconds;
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
      if (cancelled || room || hasSeekedRef.current || resumeRef.current <= 0) return;
      const dur = Number(video.duration || 0);
      if (dur > 0) {
        video.currentTime = Math.max(0, Math.min(resumeRef.current, Math.max(0, dur - 2)));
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
  }, [mp4Url, streamUrl, useMp4Fallback]);

  // ── Watch party sync ──────────────────────────────────────────────────────
  // Every member's play/pause/seek/episode input is POSTed to the room; everyone
  // polls the room and applies changes made by others.
  const roomCode: string | null = room?.code ?? null;
  const [roomInfo, setRoomInfo] = useState<any>(room ?? null);
  const lastSeqRef = useRef<number>(-1);
  const suppressUntilRef = useRef(0);
  const epIdxRef = useRef(currentEpIdx);
  epIdxRef.current = currentEpIdx;

  const wsRef = useRef<WebSocket | null>(null);

  const pushState = useCallback((playing: boolean, position: number, episode: number, force = false) => {
    if (!roomCode || (!force && Date.now() < suppressUntilRef.current)) return;
    // Realtime path: WebSocket (Node API). Falls back to REST when it isn't connected.
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "state", playing, position, episode }));
      return;
    }
    socialApi(`rooms.php/${roomCode}/state`, "POST", { playing, position, episode })
      .then((r) => { lastSeqRef.current = Math.max(lastSeqRef.current, r.state.seq); setRoomInfo(r); })
      .catch(() => { });
  }, [roomCode]);

  const pushFromVideo = useCallback(() => {
    const v = videoRef.current;
    if (v) pushState(!v.paused && !v.ended, v.currentTime || 0, epIdxRef.current);
  }, [pushState]);

  useEffect(() => {
    if (!roomCode) return;
    lastSeqRef.current = -1;
    suppressUntilRef.current = Date.now() + 2000; // don't clobber the room with our own autoplay
    let stopped = false;
    let lastPoll = 0;

    // Apply a room payload (from WS push or REST poll) to the local player.
    const apply = (r: any) => {
      setRoomInfo(r);
      const st = r.state;
      if (!st || st.seq <= lastSeqRef.current) return; // already applied / stale
      const video = videoRef.current;
      if (st.episode !== epIdxRef.current && st.episode < episodes.length) {
        suppressUntilRef.current = Date.now() + 2500;
        setCurrentEpIdx(st.episode);
        return; // apply position once the new episode has loaded
      }
      if (!video || video.readyState < 1) return;
      suppressUntilRef.current = Date.now() + 1200;
      const expected = st.position + (st.playing ? Math.max(0, r.serverNow - st.updatedAt) / 1000 : 0);
      if (Math.abs((video.currentTime || 0) - expected) > 1.5) video.currentTime = expected;
      if (st.playing && video.paused) video.play().catch(() => setInfoMsg("Tocca play per sincronizzarti con la stanza."));
      if (!st.playing && !video.paused) video.pause();
      lastSeqRef.current = st.seq;
    };

    const leaveIfGone = (e: any) => {
      if (!stopped && /non trovata|chiusa|non sei in questa/i.test(String(e?.message))) { stopped = true; onLeaveRoom?.(); }
    };

    const tick = async () => {
      // With a live WebSocket the poll is only a slow safety net.
      const wsOpen = wsRef.current?.readyState === WebSocket.OPEN;
      if (wsOpen && Date.now() - lastPoll < 10000) return;
      lastPoll = Date.now();
      try { const r = await socialApi(`rooms.php/${roomCode}`); if (!stopped) apply(r); } catch (e) { leaveIfGone(e); }
    };

    // WebSocket (served by the Node API; the PHP backend has none, so this just fails and polling takes over)
    let ws: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    const connect = () => {
      if (stopped) return;
      try {
        const base = socialBase().replace(/^http/, "ws");
        ws = new WebSocket(`${base}/rooms.php/${roomCode}/ws?token=${encodeURIComponent(localStorage.getItem("token") || "")}`);
      } catch { return; }
      wsRef.current = ws;
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg?.type === "error") { leaveIfGone(new Error(msg.message)); return; }
          if (msg?.type === "state" || msg?.type === "presence") apply(msg);
        } catch { /* ignore malformed frames */ }
      };
      ws.onclose = () => { wsRef.current = null; if (!stopped) retry = setTimeout(connect, 3000); };
      ws.onerror = () => { try { ws?.close(); } catch { /* noop */ } };
    };
    connect();

    tick();
    const t = setInterval(tick, 1200);
    return () => {
      stopped = true; clearInterval(t);
      if (retry) clearTimeout(retry);
      wsRef.current = null;
      try { ws?.close(); } catch { /* noop */ }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomCode, episodes.length]);

  // ── Episode navigation ────────────────────────────────────────────────────
  const goToEpisode = useCallback((idx: number) => {
    if (idx < 0 || idx >= episodes.length) return;
    setCurrentEpIdx(idx);
    if (roomCode) {
      epIdxRef.current = idx;
      pushState(true, 0, idx, true);
      suppressUntilRef.current = Date.now() + 2500; // ignore pause/play noise from the source swap
    }
  }, [episodes.length, roomCode, pushState]);

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div style={{ maxWidth: 1000, margin: "0 auto", padding: "24px" }}>

      {/* ── Info header ── */}
      <div style={{
        display: "flex",
        gap: 16,
        marginBottom: 16,
        padding: 16,
        borderRadius: 14,
        border: "1px solid rgba(255,255,255,.08)",
        background: poster
          ? `linear-gradient(90deg, rgba(8,10,14,.9) 0%, rgba(8,10,14,.72) 45%, rgba(8,10,14,.9) 100%), url("${poster}") center/cover no-repeat`
          : "linear-gradient(180deg, rgba(255,255,255,.05), rgba(255,255,255,.02))",
      }}>
        {/* Poster — smaller on mobile */}
        {poster ? (
          <img src={poster} alt={title} style={{ width: isMobile ? 70 : 100, height: isMobile ? 98 : 140, objectFit: "cover", borderRadius: 8, flexShrink: 0 }} />
        ) : (
          <div style={{ width: isMobile ? 70 : 100, height: isMobile ? 98 : 140, borderRadius: 8, background: "rgba(255,255,255,.06)", flexShrink: 0 }} />
        )}

        {/* Info + buttons column */}
        <div style={{ minWidth: 0, flex: 1, display: "flex", flexDirection: "column", gap: isMobile ? 4 : 6 }}>
          {/* Action buttons — top, fixed max-width */}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap-reverse", alignSelf: "end", alignItems: "end" }}>
            <button className="btn btn-ghost" style={{ padding: "9px auto", fontSize: 14, maxWidth: 400, alignSelf: "end" }} onClick={onBack}> ← Libreria </button>
          </div>

          {/* Title + meta */}
          <h2 style={{ fontSize: isMobile ? 16 : 20, margin: 0, lineHeight: 1.2 }}>{title}</h2>
          <p style={{ margin: 0, fontSize: 11, color: "rgba(255,255,255,.62)" }}>
            {year} · {isSerie ? "Serie" : "Film"}{rank ? ` · IMDb #${rank}` : ""}
          </p>
          {!isMobile && isSerie && currentEp && (
            <p style={{ margin: 0, fontSize: 11, color: "#a5b4fc", fontWeight: 600 }}>
              Ep {epLabel(currentEpIdx)} — {currentEp.filename}
            </p>
          )}
          {!isMobile && aka && (
            <p style={{ margin: 0, fontSize: 11, color: "rgba(255,255,255,.45)" }}>AKA: {aka}</p>
          )}
          {!isMobile && actors && (
            <p style={{ margin: 0, fontSize: 11, color: "rgba(255,255,255,.55)" }}>Cast: {actors}</p>
          )}
          {/* Badges */}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 2 }}>
            { !isMobile && !isSerie && (
              <span style={{ fontSize: 10, padding: "2px 7px", borderRadius: 999, background: "rgba(232,115,74,.16)", color: "#f5a623" }}>
                {durationMinutes > 0 ? `${durationMinutes} min` : "—"}
              </span>
            )}
            {!isMobile && isSerie && (
              <span style={{ fontSize: 10, padding: "2px 7px", borderRadius: 999, background: "rgba(99,102,241,.18)", color: "#a5b4fc" }}>
                {episodes.length} ep
              </span>
            )}
            {!isMobile && (<span style={{ fontSize: 10, padding: "2px 7px", borderRadius: 999, background: "rgba(74,222,128,.14)", color: "#86efac" }}>
              Visto: {watchProgress}%
            </span>)}
            {!isMobile && genre && (
              <span style={{ fontSize: 10, padding: "2px 7px", borderRadius: 999, background: "rgba(245,166,35,.16)", color: "#f5c36b" }}>
                Genere: {genre}
              </span>
            )}
            {!isMobile && imdbId && (
              <span style={{ fontSize: 10, padding: "2px 7px", borderRadius: 999, background: "rgba(255,255,255,.08)", color: "rgba(255,255,255,.75)" }}>
                IMDb: {imdbId}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* ── Watch party bar ── */}
      {roomCode ? (
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginBottom: 12, padding: "10px 14px", borderRadius: 12, background: "rgba(99,102,241,.14)", border: "1px solid rgba(99,102,241,.3)", fontSize: 13 }}>
          <strong>🎬 Stanza</strong>
          <span style={{ display: "flex", gap: 10, flexWrap: "wrap", flex: 1, minWidth: 0 }}>
            {(roomInfo?.members ?? []).map((m: any) => (
              <span key={m.utenteId} style={{ opacity: m.online ? 1 : .4 }}>
                <span style={{ color: m.online ? "#4ade80" : "#888" }}>●</span> {m.name}
              </span>
            ))}
          </span>
          <button className="btn btn-ghost" onClick={() => { navigator.clipboard?.writeText(roomLinkUrl(roomCode)); setInfoMsg("Link stanza copiato"); setTimeout(() => setInfoMsg(null), 2500); }}>🔗 Copia link</button>
          <button className="btn btn-ghost" onClick={onLeaveRoom}>Esci</button>
        </div>
      ) : onCreateRoom && (
        <div style={{ marginBottom: 12 }}>
          <button className="btn btn-ghost" onClick={() => { const v = videoRef.current; onCreateRoom({ episode: currentEpIdx, position: v?.currentTime || 0, playing: !!v && !v.paused && !v.ended }); }}>👥 Guarda insieme (crea stanza)</button>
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
          onPlay={pushFromVideo}
          onPause={pushFromVideo}
          onSeeked={pushFromVideo}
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

      {/* ── Episode navigation (series only) ── */}
      {isSerie && episodes.length > 0 && (
        <div style={{ marginBottom: 14, marginTop: 20, }}>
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
              Episodio {epLabel(currentEpIdx)} ({currentEpIdx + 1} / {episodes.length})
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

          {/* Episode pill list — responsive grid */}
          <div
            style={{
              marginTop: 6,
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(54px, 1fr))",
              gap: 6,
              paddingBottom: 6,
            }}
          >
            {episodes.map((ep: any, i: number) => (
              <button
                key={ep.filename}
                onClick={() => goToEpisode(i)}
                title={ep.filename}
                style={{
                  marginBottom: "6px",
                  padding: "5px 14px",
                  borderRadius: 8,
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
                ep{epLabel(i)}
              </button>
            ))}
            {onUpload && (
              <button
                onClick={onUpload}
                title="Aggiungi episodi a questa serie"
                style={{
                  gridColumn: "span 2", marginBottom: "6px", padding: "5px 14px", borderRadius: 8, fontSize: 12, fontWeight: 600,
                  border: "1px dashed rgba(255,255,255,.18)", background: "transparent",
                  color: "rgba(255,255,255,.35)", cursor: "pointer", whiteSpace: "nowrap",
                }}
              >
                + episodi
              </button>
            )}
          </div>
        </div>
      )}

      {isSerie && episodes.length === 0 && onUpload && (
        <button
          onClick={onUpload}
          style={{ marginTop: 10, padding: "6px 14px", borderRadius: 8, fontSize: 12, fontWeight: 600, border: "1px dashed rgba(255,255,255,.18)", background: "transparent", color: "rgba(255,255,255,.45)", cursor: "pointer" }}
        >
          + Aggiungi episodi
        </button>
      )}

      {/* Destructive actions: kept out of the way, collapsed, at the very bottom */}
      {isSerie && (onDeleteEpisode || onDeleteSerie) && (
        <details className="danger-zone">
          <summary>Gestisci serie</summary>
          <div className="danger-zone-actions">
            {currentEp && onDeleteEpisode && (
              <button
                className="danger-link"
                title="Sposta questo episodio nel cestino (ripristinabile per 24 ore)"
                onClick={() => onDeleteEpisode(currentEp.filename)}
              >
                🗑 Elimina episodio {epLabel(currentEpIdx)}
              </button>
            )}
            {onDeleteSerie && (
              <button
                className="danger-link"
                title="Sposta tutta la serie nel cestino (ripristinabile per 24 ore)"
                onClick={onDeleteSerie}
              >
                🗑 Elimina serie
              </button>
            )}
          </div>
        </details>
      )}

    </div>
  );
}

export default StreamingPage;
