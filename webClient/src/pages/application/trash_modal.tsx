// @ts-nocheck
import { useEffect, useState, useCallback } from "react";

const card = { padding: 10, borderRadius: 10, background: "rgba(255,255,255,.05)", border: "1px solid rgba(255,255,255,.08)" };

const timeLeft = (s) => {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${Math.max(m, 1)}m`;
};

/** Items deleted in the last 24 h. They can be restored until the time runs out, then they are gone for good. */
export default function TrashModal({ DB_API, authHdr, onClose, onRestore }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`${DB_API}/trash`, { headers: authHdr() });
      const payload = await res.json();
      if (!res.ok || !payload?.success) throw new Error(payload?.errors?.[0] || payload?.message || "Errore cestino");
      setItems(payload.data);
      setError("");
    } catch (e) { setError(e.message); }
  }, [DB_API]);

  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [load]);

  const restore = async (it) => {
    setBusy(it.cestinoId);
    try {
      await onRestore(it);   // shows its own toast and refreshes the library
    } finally {
      setBusy(null);
      load();
    }
  };

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 50, background: "rgba(0,0,0,.7)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 520, maxHeight: "88vh", overflowY: "auto", background: "#11171a", border: "1px solid rgba(255,255,255,.1)", borderRadius: 16, padding: 20, display: "flex", flexDirection: "column", gap: 14, color: "#e6f0ed" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h3 style={{ margin: 0 }}>🗑 Cestino</h3>
          <button className="btn btn-ghost" onClick={onClose}>✕</button>
        </div>
        <p style={{ margin: 0, fontSize: 12, opacity: .55 }}>
          Quello che elimini resta qui per 24 ore e si può ripristinare. Poi viene cancellato definitivamente.
        </p>

        {error && <div style={{ fontSize: 13, color: "#fca5a5" }}>⚠ {error}</div>}
        {items === null && !error && <div style={{ fontSize: 13, opacity: .5 }}>Caricamento…</div>}
        {items?.length === 0 && <div style={{ fontSize: 13, opacity: .5 }}>Il cestino è vuoto.</div>}

        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {(items ?? []).map((it) => (
            <div key={it.cestinoId} style={{ ...card, display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ fontSize: 18 }}>{it.type === "episodio" ? "🎞" : "🎬"}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {it.type === "episodio" ? `Episodio ${it.name}` : it.name}
                </div>
                <div style={{ fontSize: 11, opacity: .5 }}>
                  {it.type === "episodio" ? `della serie ${it.serie} · ` : ""}scade tra {timeLeft(it.secondsLeft)}
                </div>
              </div>
              <button className="btn btn-primary" disabled={busy === it.cestinoId} onClick={() => restore(it)}>
                {busy === it.cestinoId ? "…" : "Ripristina"}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
