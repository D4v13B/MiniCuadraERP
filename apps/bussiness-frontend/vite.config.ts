import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const API_URL = process.env.VITE_API_PROXY ?? 'http://localhost:4000';
const AI_URL = process.env.VITE_AI_PROXY ?? 'http://localhost:4100';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Lee las VITE_* del .env de la raíz del monorepo (Vite solo expone al navegador las variables con prefijo VITE_)
  envDir: fileURLToPath(new URL('../..', import.meta.url)),
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom', 'react-router', '@tanstack/react-query'],
          charts: ['recharts'],
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api/v1': { target: API_URL, changeOrigin: true },
      '/api/ai': {
        target: AI_URL,
        changeOrigin: true,
        // SSE: no bufferizar ni comprimir la respuesta del stream.
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq) => {
            proxyReq.setHeader('Accept-Encoding', 'identity');
          });
          proxy.on('proxyRes', (proxyRes, _req, res) => {
            if (String(proxyRes.headers['content-type'] ?? '').includes('text/event-stream')) {
              proxyRes.headers['cache-control'] = 'no-cache, no-transform';
              proxyRes.headers['x-accel-buffering'] = 'no';
              res.flushHeaders?.();
            }
          });
        },
      },
    },
  },
});
