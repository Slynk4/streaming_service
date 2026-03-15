import { useState, useRef } from 'react';
import Login from './login.tsx';
import Register from './register.tsx';

import Applicazione from './filmApp.tsx';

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
        console.log("hello");
      }, DURATION);
    }, DURATION);
  };

  const goToApp = () => {
    setPage('app');
    setAnimClass('');
  };

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Serif+Display:ital@0;1&family=DM+Sans:wght@300;400;500&family=Playfair+Display:ital,wght@0,500;0,700;1,500&family=Lato:wght@300;400;700&display=swap');

        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
        html, body, #root { height: 100%; overflow: hidden; }

        :root {
          --text-color:       #151b1b;
          --background-color: rgba(30, 45, 47, 0.555);
          --border-color:     #c57b57;
          --color:            #f1ab86;
          --color-white:      #defff2;
          --background-white: #bfddbb;
        }

        .font-display { font-family: 'DM Serif Display', serif; }
        .font-body    { font-family: 'DM Sans', sans-serif; }
        .reg-display  { font-family: 'Playfair Display', serif; }
        .reg-body     { font-family: 'Lato', sans-serif; }

        @keyframes slideOutLeft  { from { transform: translateX(0);   opacity: 1; } to { transform: translateX(-6%); opacity: 0; } }
        @keyframes slideOutRight { from { transform: translateX(0);   opacity: 1; } to { transform: translateX(6%);  opacity: 0; } }
        @keyframes slideInRight  { from { transform: translateX(6%);  opacity: 0; } to { transform: translateX(0);   opacity: 1; } }
        @keyframes slideInLeft   { from { transform: translateX(-6%); opacity: 0; } to { transform: translateX(0);   opacity: 1; } }

        .slide-out-left  { animation: slideOutLeft  380ms cubic-bezier(.4,0,.2,1) both; }
        .slide-out-right { animation: slideOutRight 380ms cubic-bezier(.4,0,.2,1) both; }
        .slide-in-right  { animation: slideInRight  380ms cubic-bezier(.4,0,.2,1) both; }
        .slide-in-left   { animation: slideInLeft   380ms cubic-bezier(.4,0,.2,1) both; }

        @keyframes fadeUp { from { opacity: 0; transform: translateY(18px); } to { opacity: 1; transform: translateY(0); } }
        .fade-up-1 { animation: fadeUp .55s ease both .05s; }
        .fade-up-2 { animation: fadeUp .55s ease both .15s; }
        .fade-up-3 { animation: fadeUp .55s ease both .25s; }
        .fade-up-4 { animation: fadeUp .55s ease both .35s; }
        .fade-up-5 { animation: fadeUp .55s ease both .45s; }
        .r-fu1 { animation: fadeUp .5s ease both .05s; }
        .r-fu2 { animation: fadeUp .5s ease both .14s; }
        .r-fu3 { animation: fadeUp .5s ease both .23s; }
        .r-fu4 { animation: fadeUp .5s ease both .32s; }
        .r-fu5 { animation: fadeUp .5s ease both .41s; }
        .r-fu6 { animation: fadeUp .5s ease both .50s; }

        @keyframes shimmer { 0% { background-position: -200% center; } 100% { background-position: 200% center; } }
        .text-shimmer {
          background: linear-gradient(90deg, var(--color-white) 30%, var(--color) 50%, var(--color-white) 70%);
          background-size: 200% auto;
          -webkit-background-clip: text;
          -webkit-text-fill-color: transparent;
          background-clip: text;
          animation: shimmer 1s linear infinite;
        }

        @keyframes floatBlob { 0%, 100% { transform: translateY(0) scale(1); } 50% { transform: translateY(-18px) scale(1.04); } }
        .blob-float  { animation: floatBlob 1s ease-in-out infinite; }
        .blob-float2 { animation: floatBlob 3s ease-in-out infinite reverse; }

        @keyframes spin { to { transform: rotate(360deg); } }
        .spin { animation: spin .1s linear infinite; }
      `}</style>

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