import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [
    react({
      babel: {
        plugins: [['babel-plugin-react-compiler']],
      },
    }),
  ],


  server: {
    host: true,
    port: 5200,
    allowedHosts: ['stream.slynk.org'], // explicitly allow this host
    // The live-reload socket makes the browser do a full page reload every time its connection drops
    // and comes back (sleep, Wi-Fi switch, proxy timeout, dev-server restart). Set DISABLE_HMR=1 where
    // the dev server is used as the real site.
    ws: process.env.DISABLE_HMR ? false : undefined,
  },
})
