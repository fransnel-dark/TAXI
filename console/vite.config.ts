import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  plugins: [react()],
  build: { outDir: '../web/console', emptyOutDir: true },
  server: { proxy: { '/api': 'http://localhost:3000', '/temps-reel': { target: 'ws://localhost:3000', ws: true } } },
});
