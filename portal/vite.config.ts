import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The pages of the portal. `npm run dev:web` serves them with the API of a portal running on port 8090.
export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true },
  server: {
    port: 5180,
    proxy: { '/api': 'http://localhost:8090' },
    // the format of a registration is shared with the scoring system (../shared)
    fs: { allow: ['..', '../../shared'] }
  }
})
