import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The API runs beside the dev server; in production the Node server serves
// the built files itself, so there is one origin either way.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': 'http://localhost:3001' } }
})
