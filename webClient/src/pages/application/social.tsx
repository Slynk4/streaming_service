// @ts-nocheck
import { useEffect, useState, useCallback } from "react";

const BASE = "https://streamingapi.slynk.org";
export const socialBase = () => BASE;
const getToken = () => localStorage.getItem("token") || "";
const hdr = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` });

export async function socialApi(path: string, method = "GET", body?: unknown) {
  const res = await fetch(`${BASE}/${path}`, {
    method,
    headers: hdr(),
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json?.success === false) {
    throw new Error(json?.errors?.[0] || json?.message || `Errore ${res.status}`);
  }
  return json.data;
}

export const friendLinkUrl = (code) => `${location.origin}${location.pathname}?friend=${code}`;
export const roomLinkUrl = (code) => `${location.origin}${location.pathname}?room=${code}`;

const copy = async (text) => {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
};

const card = { padding: 10, borderRadius: 10, background: "rgba(255,255,255,.05)", border: "1px solid rgba(255,255,255,.08)" };

/** Friends + rooms modal. `film` (optional) enables "create room" for that film. */
export default function SocialModal({ film, snap, films, onClose, onOpenRoom, toast }) {
  const [friends, setFriends] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [link, setLink] = useState("");
  const [picked, setPicked] = useState([]);

  const load = useCallback(async () => {
    try {
      const [f, r, l] = await Promise.all([
        socialApi("friends.php"), socialApi("rooms.php"), socialApi("friends.php/link"),
      ]);
      setFriends(f); setRooms(r); setLink(friendLinkUrl(l.code));
    } catch (e) { toast?.(e.message, false); }
  }, []);

  useEffect(() => { load(); const t = setInterval(load, 8000); return () => clearInterval(t); }, [load]);

  const copyTo = async (text, msg) => toast?.((await copy(text)) ? msg : "Copia non riuscita", true);
  const filmName = (id) => films?.find((f) => f.filmId === id)?.phath?.replace(/\.[^/.]+$/, "") ?? `film #${id}`;

  const createRoom = async () => {
    try {
      const room = await socialApi("rooms.php", "POST", { filmId: film.filmId, friendIds: picked, ...(snap ?? {}) });
      onOpenRoom(room);
    } catch (e) { toast?.(e.message, false); }
  };

  const removeFriend = async (id) => {
    try { await socialApi(`friends.php/${id}`, "DELETE"); load(); } catch (e) { toast?.(e.message, false); }
  };

  const joinRoom = async (code) => {
    try { onOpenRoom(await socialApi(`rooms.php/${code}/join`, "POST")); } catch (e) { toast?.(e.message, false); }
  };

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 50, background: "rgba(0,0,0,.7)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 520, maxHeight: "88vh", overflowY: "auto", background: "#11171a", border: "1px solid rgba(255,255,255,.1)", borderRadius: 16, padding: 20, display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h3 style={{ margin: 0 }}>👥 Amici e stanze</h3>
          <button className="btn btn-ghost" onClick={onClose}>✕</button>
        </div>

        <section style={card}>
          <div style={{ fontSize: 12, opacity: .6, marginBottom: 6 }}>Il tuo link amico: chi lo apre diventa tuo amico</div>
          <div style={{ display: "flex", gap: 8 }}>
            <input readOnly value={link} onFocus={(e) => e.target.select()} style={{ flex: 1, minWidth: 0, background: "rgba(255,255,255,.05)", border: "1px solid rgba(255,255,255,.1)", color: "#e6f0ed", borderRadius: 8, padding: "8px 10px", fontSize: 12 }} />
            <button className="btn btn-primary" onClick={() => copyTo(link, "Link amico copiato")}>Copia</button>
          </div>
        </section>

        <section>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Amici ({friends.length})</div>
          {friends.length === 0 && <div style={{ fontSize: 12, opacity: .5 }}>Nessun amico: condividi il tuo link.</div>}
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {friends.map((f) => (
              <div key={f.utenteId} style={{ ...card, display: "flex", alignItems: "center", gap: 8 }}>
                {film && (
                  <input type="checkbox" checked={picked.includes(f.utenteId)}
                    onChange={(e) => setPicked((p) => e.target.checked ? [...p, f.utenteId] : p.filter((x) => x !== f.utenteId))} />
                )}
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>{f.name}</span>
                {f.roomCode && <button className="btn btn-ghost" onClick={() => joinRoom(f.roomCode)}>▶ In stanza: {filmName(f.roomFilmId)}</button>}
                <button className="btn btn-ghost" title="Rimuovi" onClick={() => removeFriend(f.utenteId)}>🗑</button>
              </div>
            ))}
          </div>
        </section>

        {film && (
          <button className="btn btn-primary" onClick={createRoom}>
            🎬 Crea stanza per «{filmName(film.filmId)}»{picked.length ? ` e invita ${picked.length}` : ""}
          </button>
        )}

        {rooms.length > 0 && (
          <section>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Stanze attive</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {rooms.map((r) => (
                <div key={r.code} style={{ ...card, display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ flex: 1, minWidth: 0 }}>{filmName(r.filmId)} · {r.mine ? "tua" : r.hostName}{r.invited ? " · invitato" : ""}</span>
                  <button className="btn btn-ghost" onClick={() => copyTo(roomLinkUrl(r.code), "Link stanza copiato")}>🔗</button>
                  <button className="btn btn-primary" onClick={() => joinRoom(r.code)}>Entra</button>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
