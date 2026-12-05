/// <reference types="vitest/config" />
import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, './src') },
  },
  server: { port: 5173, strictPort: true },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    env: {
      VITE_COGNITO_AUTHORITY: 'https://cognito.test/pool',
      VITE_COGNITO_CLIENT_ID: 'test-client',
      VITE_COGNITO_DOMAIN: 'https://auth.test',
      VITE_API_URL: 'https://api.test/v1',
      VITE_WS_URL: 'wss://ws.test/Prod',
    },
  },
})
