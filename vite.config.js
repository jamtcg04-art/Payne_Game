import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// base './' keeps the build portable (GitHub Pages, itch.io, any static host).
// `vite build --mode artifact` inlines all JS/CSS into one HTML file (the GLB stays a sibling file).
export default defineConfig(({ mode }) => {
  const artifact = mode === 'artifact';
  return {
    base: './',
    plugins: artifact ? [viteSingleFile()] : [],
    build: {
      target: 'es2022',
      chunkSizeWarningLimit: 4000,
      outDir: artifact ? 'dist-artifact' : 'dist',
    },
    server: { host: true },
  };
});
