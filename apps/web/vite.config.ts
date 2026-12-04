import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:3080',
      '/p': 'http://127.0.0.1:3080',
      '/r': 'http://127.0.0.1:3080',
      '/s': 'http://127.0.0.1:3080',
      '/previews': 'http://127.0.0.1:3080',
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
