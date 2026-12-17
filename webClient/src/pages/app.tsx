import { useEffect, useRef, useState } from 'react';
import Login from './login.tsx';
import Register from './register.tsx';

import Applicazione from './filmApp.tsx';
import "./index.css";

type Page = 'login' | 'register' | 'app';

const DURATION = 100;

const App = () => {
  const [page, setPage]           = useState<Page>('login');
  const [animClass, setAnimClass] = useState('');
  const [checkingSession, setCheckingSession] = useState(true);
  const busy = useRef(false);

  const switchPage = (next: Page) => {
    if (busy.current || next === page) return;
    busy.current = true;

    const outClass = next === 'register' ? 'slide-out-left' : 'slide-out-right';
    setAnimClass(outClass);

    setTimeout(() => {
      setPage(next);
      const inClass = next === 'register' ? 'slide-in-right' : 'slide-in-left';
      setAnimClass(inClass);
      setTimeout(() => {
        setAnimClass('');
        busy.current = false;
      }, DURATION);
    }, DURATION);
  };

  const goToApp = () => {
    setPage('app');
    setAnimClass('');
  };

  const logout = async () => {
    const token = localStorage.getItem('token') || '';
    try {
      await fetch('https://streamingapi.slynk.org/login.php/logout', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'include',
      });
    } catch {
      // Ignore network errors; local logout still proceeds.
    } finally {
      localStorage.removeItem('token');
      setPage('login');
      setAnimClass('');
    }
  };

  useEffect(() => {
    const restoreSession = async () => {
      try {
        const response = await fetch('https://streamingapi.slynk.org/login.php/session', {
          method: 'GET',
          credentials: 'include',
        });
        const payload = await response.json();
        const token = payload?.data?.token;
        if (response.ok && payload?.success && token) {
          localStorage.setItem('token', token);
          setPage('app');
        }
      } catch {
        // Keep user on login/register when session restore fails.
      } finally {
        setCheckingSession(false);
      }
    };

    restoreSession();
  }, []);

  if (checkingSession) return null;

  return (
    <>
      <div
        className={animClass}
        style={{ width: '100%', height: '100%', willChange: animClass ? 'transform, opacity' : 'auto' }}
      >

        {page === 'login' && (
          <Login onSwitch={() => switchPage('register')} onSuccess={goToApp} />
        )}

        {page === 'register' && (
          <Register onSwitch={() => switchPage('login')} onSuccess={() => switchPage('login')} />
        )}

        {page === 'app' && (
          <Applicazione onLogout={logout} />
        )}

      </div>
    </>
  );
};

export default App;