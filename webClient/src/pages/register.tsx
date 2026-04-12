import { useState, type FormEvent } from 'react';
import '../pages/index.css';

type ApiEnvelope<T = unknown> = {
  success: boolean;
  message: string | null;
  data: T | null;
  errors: string[] | null;
  meta: Record<string, unknown> | null;
};

type Feedback = { text: string; type: 'success' | 'error' } | null;

interface RegisterProps {
  onSwitch: () => void;
  onSuccess: () => void;
}

const Register = ({ onSwitch, onSuccess }: RegisterProps) => {
  const [email, setEmail]       = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm]   = useState('');
  const [message, setMessage]   = useState<Feedback>(null);
  const [loading, setLoading]   = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setMessage(null);

    if (password !== confirm) {
      setMessage({ text: 'Le password non coincidono.', type: 'error' });
      return;
    }

    setLoading(true);

    try {
      const response = await fetch('https://streamingapi.slynk.org/login.php/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, pass: password }),
      });

      const payload = (await response.json()) as ApiEnvelope;
      if (!response.ok || !payload.success) {
        throw new Error(payload.errors?.[0] || payload.message || 'Errore durante la registrazione');
      }

      setMessage({ text: 'Account creato con successo! Puoi ora accedere.', type: 'success' });
      setEmail('');
      setPassword('');
      setConfirm('');
      setTimeout(() => onSuccess(), 900)
    } catch (err: unknown) {
      setMessage({
        text: err instanceof Error ? err.message : 'Errore sconosciuto',
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div
        className="reg-body"
        style={{ display: 'flex', minHeight: '100vh', background: '#0f1a1a' }}
      >

        {/* ── LEFT — Registration form ──────────────────────────────────────── */}
        <div style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '3rem 2rem',
          background: 'linear-gradient(170deg, #111e1e 0%, #0f1a1a 100%)',
        }}>
          <div style={{ width: '100%', maxWidth: 400 }}>

            {/* Header */}
            <div className="r-fu1" style={{ marginBottom: '2rem' }}>
              <h2 className="reg-display" style={{
                fontSize: '2rem',
                color: 'var(--color-white)',
                marginBottom: '.4rem',
              }}>
                Registrati
              </h2>
              <p style={{ color: 'rgba(222,255,242,.35)', fontSize: '.9rem' }}>
                Hai già un account?{' '}
                <a
                  onClick={onSwitch}
                  style={{ color: 'var(--color)', textDecoration: 'none', fontWeight: 700, cursor: 'pointer' }}
                >
                  Accedi
                </a>
              </p>
            </div>

            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>

              {/* Email */}
              <div className="r-fu2" style={{ display: 'flex', flexDirection: 'column', gap: '.38rem' }}>
                <label style={{ fontSize: '.72rem', color: 'rgba(222,255,242,.4)', letterSpacing: '.1em', textTransform: 'uppercase', fontWeight: 700 }}>
                  Email
                </label>
                <input
                  type="email"
                  placeholder="nome@esempio.it"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="reg-input"
                />
              </div>

              {/* Password */}
              <div className="r-fu3" style={{ display: 'flex', flexDirection: 'column', gap: '.38rem' }}>
                <label style={{ fontSize: '.72rem', color: 'rgba(222,255,242,.4)', letterSpacing: '.1em', textTransform: 'uppercase', fontWeight: 700 }}>
                  Password
                </label>
                <input
                  type="password"
                  placeholder="Minimo 6 caratteri"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="reg-input"
                />
                {/* Strength bar */}
                <div className="strength-bar">
                  <div className="strength-fill" style={{
                    width: password.length === 0 ? '0%'
                         : password.length < 6  ? '25%'
                         : password.length < 10 ? '60%'
                         : '100%',
                    background: password.length === 0 ? 'transparent'
                              : password.length < 6  ? '#c57b57'
                              : password.length < 10 ? '#f1ab86'
                              : '#bfddbb',
                  }} />
                </div>
                <span style={{ fontSize: '.7rem', color: 'rgba(222,255,242,.25)' }}>
                  {password.length === 0 ? '' : password.length < 6 ? 'Troppo corta' : password.length < 10 ? 'Discreta' : 'Ottima password ✓'}
                </span>
              </div>

              {/* Confirm password */}
              <div className="r-fu4" style={{ display: 'flex', flexDirection: 'column', gap: '.38rem' }}>
                <label style={{ fontSize: '.72rem', color: 'rgba(222,255,242,.4)', letterSpacing: '.1em', textTransform: 'uppercase', fontWeight: 700 }}>
                  Conferma Password
                </label>
                <input
                  type="password"
                  placeholder="Ripeti la password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  required
                  className="reg-input"
                  style={{
                    borderColor: confirm && confirm !== password
                      ? 'rgba(248,113,113,.6)'
                      : confirm && confirm === password
                      ? 'rgba(191,221,187,.5)'
                      : undefined,
                  }}
                />
                {confirm && confirm !== password && (
                  <span style={{ fontSize: '.72rem', color: '#fca5a5' }}>Le password non coincidono</span>
                )}
                {confirm && confirm === password && (
                  <span style={{ fontSize: '.72rem', color: 'var(--background-white)' }}>Password corrispondenti ✓</span>
                )}
              </div>

              {/* Terms checkbox */}
              <div className="r-fu4" style={{ display: 'flex', alignItems: 'flex-start', gap: '.65rem' }}>
                <input
                  type="checkbox"
                  id="terms"
                  required
                  style={{ marginTop: '.15rem', accentColor: 'var(--border-color)', cursor: 'pointer' }}
                />
                <label htmlFor="terms" style={{ fontSize: '.82rem', color: 'rgba(222,255,242,.4)', lineHeight: 1.5, cursor: 'pointer' }}>
                  Accetto i{' '}
                  <a href="#" style={{ color: 'var(--color)', textDecoration: 'none' }}>Termini di servizio</a>
                  {' '}e la{' '}
                  <a href="#" style={{ color: 'var(--color)', textDecoration: 'none' }}>Privacy Policy</a>
                </label>
              </div>

              {/* Feedback */}
              {message && (
                <div className="r-fu1" style={{
                  padding: '.75rem 1rem',
                  borderRadius: '.4rem',
                  fontSize: '.87rem',
                  background: message.type === 'success' ? 'rgba(191,221,187,.1)' : 'rgba(248,113,113,.1)',
                  border: `1px solid ${message.type === 'success' ? 'rgba(191,221,187,.35)' : 'rgba(248,113,113,.35)'}`,
                  color: message.type === 'success' ? 'var(--background-white)' : '#fca5a5',
                }}>
                  {message.text}
                </div>
              )}

              {/* Submit */}
              <button
                type="submit"
                disabled={loading || (!!confirm && confirm !== password)}
                className="reg-btn r-fu5"
              >
                {loading ? (
                  <>
                    <svg className="spin" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                      <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
                    </svg>
                    Registrazione in corso…
                  </>
                ) : 'Crea Account'}
              </button>

            </form>
          </div>
        </div>

        {/* ── RIGHT — Branding panel ────────────────────────────────────────── */}
        <div style={{
          flex: '0 0 52%',
          position: 'relative',
          overflow: 'hidden',
          background: 'linear-gradient(150deg, #0d1f1f 0%, #1a2e2a 50%, #0f1a1a 100%)',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          alignItems: 'flex-start',
          padding: '4rem 5.5rem',
        }}>
          {/* Blobs */}
          <div className="blob-reg blob-float" style={{ width: 380, height: 380, background: 'rgba(197,123,87,.14)', top: -60, right: -80 }} />
          <div className="blob-reg blob-float2" style={{ width: 260, height: 260, background: 'rgba(241,171,134,.08)', bottom: 80, left: -60 }} />
          <div className="blob-reg" style={{ width: 180, height: 180, background: 'rgba(191,221,187,.06)', top: '45%', right: 40 }} />

          {/* Left-side accent line */}
          <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, background: 'linear-gradient(180deg, transparent, var(--border-color) 40%, transparent)' }} />

          {/* Decorative grid lines */}
          <div style={{ position: 'absolute', inset: 0, backgroundImage: 'linear-gradient(rgba(197,123,87,.04) 1px, transparent 1px), linear-gradient(90deg, rgba(197,123,87,.04) 1px, transparent 1px)', backgroundSize: '48px 48px' }} />

          <div style={{ position: 'relative', zIndex: 1, maxWidth: 440 }}>
            {/* Badge */}
            <div className="r-fu1" style={{
              display: 'inline-flex', alignItems: 'center', gap: '.5rem',
              background: 'rgba(197,123,87,.12)', border: '1px solid rgba(197,123,87,.3)',
              borderRadius: '2rem', padding: '.35rem .9rem', marginBottom: '1.8rem',
            }}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#bfddbb', display: 'block' }} />
              <span style={{ fontSize: '.72rem', color: 'var(--color)', letterSpacing: '.18em', textTransform: 'uppercase', fontWeight: 700 }}>
                Nuovo Account
              </span>
            </div>

            <h1 className="reg-display r-fu2" style={{
              fontSize: 'clamp(2.8rem, 4.5vw, 4.2rem)',
              lineHeight: 1.08,
              color: 'var(--color-white)',
              marginBottom: '1rem',
            }}>
              Crea il tuo<br />
              <em style={{ color: 'var(--color)', fontStyle: 'italic' }}>spazio</em>
            </h1>

            <p className="r-fu3" style={{
              color: 'rgba(222,255,242,.5)',
              fontSize: '1rem',
              lineHeight: 1.8,
              marginBottom: '2.5rem',
              maxWidth: 360,
            }}>
              Unisciti alla piattaforma. Bastano pochi secondi per creare il tuo account e iniziare subito.
            </p>

            {/* Steps */}
            {[
              { n: '01', label: 'Inserisci la tua email' },
              { n: '02', label: 'Scegli una password sicura' },
              { n: '03', label: 'Sei dentro — subito' },
            ].map(({ n, label }, i) => (
              <div key={n} className={`r-fu${i + 3}`} style={{
                display: 'flex', alignItems: 'center', gap: '1rem',
                marginBottom: '1rem',
              }}>
                <span style={{
                  width: 32, height: 32, borderRadius: '50%', flexShrink: 0,
                  background: 'rgba(197,123,87,.15)', border: '1px solid rgba(197,123,87,.4)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: '.68rem', fontWeight: 700, color: 'var(--color)', letterSpacing: '.06em',
                }}>{n}</span>
                <span style={{ color: 'rgba(222,255,242,.55)', fontSize: '.9rem' }}>{label}</span>
              </div>
            ))}

            {/* Quote */}
            <div className="r-fu6" style={{
              marginTop: '2.5rem',
              paddingLeft: '1.2rem',
              borderLeft: '2px solid rgba(197,123,87,.4)',
            }}>
              <p style={{ color: 'rgba(222,255,242,.3)', fontSize: '.82rem', lineHeight: 1.7, fontStyle: 'italic' }}>
                "La sicurezza dei tuoi dati è la nostra priorità — sempre."
              </p>
            </div>
          </div>

          <p style={{ position: 'absolute', bottom: '2rem', right: '3rem', fontSize: '.7rem', color: 'rgba(222,255,242,.15)', letterSpacing: '.12em' }}>
            © 2026
          </p>
        </div>

      </div>
    </>
  );
};

export default Register;