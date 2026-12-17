import { useEffect, useState } from "react";
import "../index.css";

const API = "https://streamingapi.slynk.org/login.php";
const hdr = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token") || ""}` });

type Msg = { ok: boolean; text: string } | null;

const errText = (p: { errors?: string[]; message?: string } | null, fallback: string) => p?.errors?.[0] || p?.message || fallback;

function Feedback({ m }: { m: Msg }) {
    if (!m) return null;
    return <div className={m.ok ? "account-msg-ok" : "account-msg-err"}>{m.text}</div>;
}

export default function AccountPage({ onLogout }: { onLogout: () => void }) {
    const [email, setEmail] = useState("");
    const [userName, setUserName] = useState("");
    const [loaded, setLoaded] = useState(false);
    const [profMsg, setProfMsg] = useState<Msg>(null);
    const [savingProf, setSavingProf] = useState(false);

    const [current, setCurrent] = useState("");
    const [next, setNext] = useState("");
    const [confirm, setConfirm] = useState("");
    const [pwMsg, setPwMsg] = useState<Msg>(null);
    const [savingPw, setSavingPw] = useState(false);

    useEffect(() => {
        let alive = true;
        (async () => {
            try {
                const res = await fetch(`${API}/profile`, { headers: hdr() });
                const p = await res.json().catch(() => ({}));
                if (!alive) return;
                if (res.ok && p?.success) {
                    setEmail(p.data?.email ?? "");
                    setUserName(p.data?.userName ?? "");
                    setLoaded(true);
                } else {
                    setProfMsg({ ok: false, text: errText(p, "Impossibile caricare il profilo") });
                }
            } catch {
                if (alive) setProfMsg({ ok: false, text: "Errore di rete" });
            }
        })();
        return () => { alive = false; };
    }, []);

    const nameTrim = userName.trim();
    const nameErr = nameTrim.length < 1 ? "Inserisci un username" : nameTrim.length > 20 ? "Massimo 20 caratteri" : "";

    const saveProfile = async () => {
        if (nameErr) return;
        setSavingProf(true); setProfMsg(null);
        try {
            const res = await fetch(`${API}/profile`, { method: "PUT", headers: hdr(), body: JSON.stringify({ userName: nameTrim }) });
            const p = await res.json().catch(() => ({}));
            if (res.ok && p?.success) {
                setUserName(p.data?.userName ?? nameTrim);
                setProfMsg({ ok: true, text: "Username aggiornato" });
            } else setProfMsg({ ok: false, text: errText(p, "Salvataggio non riuscito") });
        } catch {
            setProfMsg({ ok: false, text: "Errore di rete" });
        }
        setSavingProf(false);
    };

    const pwErr = !current ? "" :
        next.length > 0 && next.length < 6 ? "La nuova password deve avere almeno 6 caratteri" :
        next.length > 72 ? "La nuova password può avere al massimo 72 caratteri" :
        confirm && confirm !== next ? "Le password non coincidono" : "";
    const pwValid = !!current && next.length >= 6 && next.length <= 72 && next === confirm;

    const changePassword = async () => {
        if (!pwValid) return;
        setSavingPw(true); setPwMsg(null);
        try {
            const res = await fetch(`${API}/password`, { method: "POST", headers: hdr(), body: JSON.stringify({ current, next }) });
            const p = await res.json().catch(() => ({}));
            if (res.status === 403) setPwMsg({ ok: false, text: "Password attuale errata" });
            else if (res.ok && p?.success) {
                setPwMsg({ ok: true, text: p.message || "Password aggiornata" });
                setCurrent(""); setNext(""); setConfirm("");
            } else setPwMsg({ ok: false, text: errText(p, "Cambio password non riuscito") });
        } catch {
            setPwMsg({ ok: false, text: "Errore di rete" });
        }
        setSavingPw(false);
    };

    return (
        <div className="account-wrap">
            <h2 style={{ margin: "0 0 4px", fontSize: 20 }}>Account</h2>

            <section className="account-card">
                <h3>Profilo</h3>
                <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                    <div style={{
                        width: 56, height: 56, borderRadius: "50%", flexShrink: 0,
                        background: "linear-gradient(135deg,#e8734a,#f5a623)", color: "#111",
                        display: "flex", alignItems: "center", justifyContent: "center", fontSize: 24, fontWeight: 700,
                    }}>
                        {(userName || email || "?").charAt(0).toUpperCase()}
                    </div>
                    <label className="account-label" style={{ flex: 1 }}>
                        Email
                        <input className="account-input" value={email} readOnly disabled />
                    </label>
                </div>
                <label className="account-label">
                    Username
                    <input className="account-input" value={userName} maxLength={40} disabled={!loaded || savingProf}
                        onChange={e => { setUserName(e.target.value); setProfMsg(null); }} />
                </label>
                {loaded && nameErr && <div className="account-msg-err">{nameErr}</div>}
                <Feedback m={profMsg} />
                <button className="btn btn-primary" style={{ alignSelf: "flex-start" }}
                    disabled={!loaded || savingProf || !!nameErr} onClick={saveProfile}>
                    {savingProf ? "Salvataggio…" : "Salva"}
                </button>
            </section>

            <section className="account-card">
                <h3>Sicurezza</h3>
                <label className="account-label">Password attuale
                    <input className="account-input" type="password" autoComplete="current-password" value={current} disabled={savingPw}
                        onChange={e => { setCurrent(e.target.value); setPwMsg(null); }} />
                </label>
                <label className="account-label">Nuova password
                    <input className="account-input" type="password" autoComplete="new-password" value={next} disabled={savingPw}
                        onChange={e => { setNext(e.target.value); setPwMsg(null); }} />
                </label>
                <label className="account-label">Conferma nuova password
                    <input className="account-input" type="password" autoComplete="new-password" value={confirm} disabled={savingPw}
                        onChange={e => { setConfirm(e.target.value); setPwMsg(null); }} />
                </label>
                {pwErr && <div className="account-msg-err">{pwErr}</div>}
                <Feedback m={pwMsg} />
                <button className="btn btn-primary" style={{ alignSelf: "flex-start" }}
                    disabled={savingPw || !pwValid} onClick={changePassword}>
                    {savingPw ? "Salvataggio…" : "Cambia password"}
                </button>
            </section>

            <section className="account-card" style={{ marginTop: 12 }}>
                <h3>Sessione</h3>
                <button className="btn account-danger" style={{ alignSelf: "flex-start" }} onClick={onLogout}>Logout</button>
            </section>
        </div>
    );
}
