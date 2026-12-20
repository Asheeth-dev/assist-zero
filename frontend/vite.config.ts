/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import basicSsl from '@vitejs/plugin-basic-ssl'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// `npm run dev:phone` (mode "phone") serves over HTTPS on the local network so an Android phone on the same Wi-Fi
// can open it: Chrome only grants the microphone to secure origins, and the auth cookies are Secure.
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), ...(mode === 'phone' ? [basicSsl({ name: 'assist-zero-dev' })] : [])],
  server: { allowedHosts: ['.loca.lt'],
    port: mode === 'phone' ? 5174 : 5173,
    strictPort: true,
    host: mode === 'phone' ? true : undefined,
    proxy: { '/api': { target: process.env.API_TARGET ?? 'http://127.0.0.1:8000', changeOrigin: false } },
  },
  test: { environment: 'jsdom', setupFiles: ['./src/test-setup.ts'], include: ['src/**/*.test.{ts,tsx}'] },
}))
