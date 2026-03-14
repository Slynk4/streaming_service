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
    allowedHosts: 'all', // replace with your actual CF hostname
    hmr: {
      host: 'localhost',
      port: 5200,
    },
  },
})
