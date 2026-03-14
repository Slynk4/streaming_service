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
<<<<<<< HEAD
    allowedHosts: 'all', // replace with your actual CF hostname
    hmr: {
      host: 'localhost',
      port: 5200,
    },
=======
    allowedHosts: ['stream.slynk.org'], // explicitly allow this host
>>>>>>> 64398cae4e60eb62d55d073668ad290eaf5dcc76
  },
})
