import { defineConfig } from 'vite';

// base './' keeps the build portable (GitHub Pages, itch.io, any static host).
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 2500 },
  server: { host: true },
});
