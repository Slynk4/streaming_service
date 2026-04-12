import { useState, type FormEvent } from 'react';
import "./index.css";

type ApiEnvelope<T = unknown> = {
  success: boolean;
  message: string | null;
  data: T | null;
  errors: string[] | null;
  meta: Record<string, unknown> | null;
};

interface LoginProps {
  onSwitch?: () => void;
  onSuccess: () => void;
}

const Login = (
  { onSwitch, onSuccess }: LoginProps
) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setLoading(true);

    try {
      const response = await fetch('https://streamingapi.slynk.org/login.php/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email, pass: password }),
      });

      const payload = (await response.json()) as ApiEnvelope<{ token?: string }>;
      if (!response.ok || !payload.success) {
        throw new Error(payload.errors?.[0] || payload.message || 'Something went wrong');
      }

      const token = payload.data?.token;
      if (!token) throw new Error('Token non ricevuto dal server');
      localStorage.setItem('token', token);

      setMessage({ text: 'Accesso effettuato con successo!', type: 'success' });
      setTimeout(() => onSuccess(), 900);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Errore durante il login';
      setMessage({ text: msg, type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div
        className="font-body"
        style={{ display: 'flex', minHeight: '100vh', background: '#0f1a1a' }}
      >

        {/* ── LEFT — Branding panel ─────────────────────────────────────────── */}
        <div style={{
          flex: '0 0 48%',
          position: 'relative',
          overflow: 'hidden',
          background: 'linear-gradient(160deg, #0d1f1f 0%, #1a2e2a 50%, #0f1a1a 100%)',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          padding: '4rem 5rem',
        }}>
          <div className="blob" style={{ width: 420, height: 420, background: 'rgba(197,123,87,0.13)', top: -80, left: -120 }} />
          <div className="blob" style={{ width: 300, height: 300, background: 'rgba(191,221,187,0.07)', bottom: 60, right: -60 }} />

          <div style={{
            position: 'absolute', left: 0, top: 0, bottom: 0, width: 3,
            background: 'linear-gradient(180deg, transparent, var(--border-color) 40%, transparent)',
          }} />

          <div style={{ position: 'relative', zIndex: 1, maxWidth: 420 }}>
            <p className="font-display fade-up-1" style={{
              fontSize: '0.75rem', letterSpacing: '0.22em',
              color: 'var(--color)', textTransform: 'uppercase', marginBottom: '1.5rem',
            }}>
              Benvenuto
            </p>

            <h1 className="font-display text-shimmer fade-up-2" style={{
              fontSize: 'clamp(2.6rem, 4vw, 3.8rem)', lineHeight: 1.1, marginBottom: '1.75rem',
            }}>
              Accedi
            </h1>

            <p className="fade-up-3" style={{
              color: 'rgba(222,255,242,0.5)', fontSize: '1.05rem',
              lineHeight: 1.75, marginBottom: '2.5rem',
            }}>
              Accedi al tuo account e riprendi da dove avevi lasciato. I tuoi dati sono al sicuro con noi.
            </p>

            {[
              'Accesso sicuro con password cifrata',
              'Sessione protetta con token dedicato',
              'Dati personali mai condivisi',
            ].map((item, i) => (
              <div key={i} className={`fade-up-${i + 3}`} style={{
                display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.9rem',
              }}>
                <span style={{
                  width: 6, height: 6, borderRadius: '50%',
                  background: 'var(--border-color)', flexShrink: 0,
                }} />
                <span style={{ color: 'rgba(222,255,242,0.45)', fontSize: '0.9rem' }}>{item}</span>
              </div>
            ))}
          </div>

          <p style={{
            position: 'absolute', bottom: '2rem', left: '5rem',
            fontSize: '0.75rem', color: 'rgba(222,255,242,0.15)', letterSpacing: '0.1em',
          }}>
            © 2026 — Tutti i diritti riservati
          </p>
        </div>

        {/* ── RIGHT — Form panel ────────────────────────────────────────────── */}
        <div style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '3rem 2rem',
          background: 'linear-gradient(170deg, #111e1e 0%, #0f1a1a 100%)',
        }}>
          <div style={{ width: '100%', maxWidth: 400 }}>

            <div className="fade-up-1" style={{ marginBottom: '2.5rem' }}>
              <h2 className="font-display" style={{
                fontSize: '2rem', color: 'var(--color-white)', marginBottom: '0.4rem',
              }}>
                Accedi
              </h2>
              <p style={{ color: 'rgba(222,255,242,0.35)', fontSize: '0.9rem' }}>
                Non hai un account?{' '}
                <a
                  onClick={onSwitch}
                  style={{ color: 'var(--color)', textDecoration: 'none', fontWeight: 500, cursor: 'pointer' }}
                >
                  Registrati
                </a>
              </p>
            </div>

            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>

              <div className="fade-up-2" style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                <label style={{
                  fontSize: '0.78rem', color: 'rgba(222,255,242,0.4)',
                  letterSpacing: '0.08em', textTransform: 'uppercase',
                }}>
                  Email
                </label>
                <input
                  type="email"
                  placeholder="nome@esempio.it"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="input-field"
                  style={{ padding: '0.85rem 1rem', borderRadius: '0.5rem', fontSize: '0.95rem', width: '100%' }}
                />
              </div>

              <div className="fade-up-3" style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                <label style={{
                  fontSize: '0.78rem', color: 'rgba(222,255,242,0.4)',
                  letterSpacing: '0.08em', textTransform: 'uppercase',
                }}>
                  Password
                </label>
                <input
                  type="password"
                  placeholder="Minimo 6 caratteri"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="input-field"
                  style={{ padding: '0.85rem 1rem', borderRadius: '0.5rem', fontSize: '0.95rem', width: '100%' }}
                />
                <a href="#" style={{
                  alignSelf: 'flex-end', fontSize: '0.78rem',
                  color: 'var(--color)', textDecoration: 'none', marginTop: '0.15rem',
                }}>
                  Password dimenticata?
                </a>
              </div>

              {message && (
                <div className="fade-up-1" style={{
                  padding: '0.75rem 1rem',
                  borderRadius: '0.45rem',
                  fontSize: '0.88rem',
                  background: message.type === 'success'
                    ? 'rgba(191,221,187,0.12)'
                    : 'rgba(248,113,113,0.1)',
                  border: `1px solid ${message.type === 'success'
                    ? 'rgba(191,221,187,0.35)'
                    : 'rgba(248,113,113,0.3)'}`,
                  color: message.type === 'success' ? 'var(--background-white)' : '#fca5a5',
                }}>
                  {message.text}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="btn-primary fade-up-4"
                style={{
                  padding: '0.9rem',
                  borderRadius: '0.5rem',
                  border: 'none',
                  fontSize: '0.95rem',
                  fontWeight: 500,
                  color: 'var(--color-white)',
                  cursor: loading ? 'not-allowed' : 'pointer',
                  opacity: loading ? 0.65 : 1,
                  marginTop: '0.25rem',
                  letterSpacing: '0.03em',
                  fontFamily: 'DM Sans, sans-serif',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.5rem',
                }}
              >
                {loading ? (
                  <>
                    <svg
                      width="16" height="16" viewBox="0 0 24 24"
                      fill="none" stroke="currentColor" strokeWidth="2.5"
                      style={{ animation: 'spin 0.8s linear infinite' }}
                    >
                      <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
                    </svg>
                    Accesso in corso…
                  </>
                ) : 'Accedi'}
              </button>

            </form>
          </div>
        </div>
      </div>
    </>
  );
};

export default Login;