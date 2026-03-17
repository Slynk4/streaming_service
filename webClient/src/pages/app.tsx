import { useState, useRef } from 'react';
import Login from './login.tsx';
import Register from './register.tsx';

import Applicazione from './filmApp.tsx';
import "./index.css";

type Page = 'login' | 'register' | 'app';

const DURATION = 100;

const App = () => {
  const [page, setPage]           = useState<Page>('login');
  const [animClass, setAnimClass] = useState('');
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

  return (
    <>
      <div
        className={animClass}
        style={{ width: '100%', height: '100%', willChange: 'transform, opacity' }}
      >

        {page === 'login' && (
          <Login onSwitch={() => switchPage('register')} onSuccess={goToApp} />
        )}

        {page === 'register' && (
          <Register onSwitch={() => switchPage('login')} />
        )}

        {page === 'app' && (
          <Applicazione />
        )}

      </div>
    </>
  );
};

export default App;