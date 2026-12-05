import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // طلبات /api تروح للباك إند وقت التطوير
  server: {
    // API_URL lets a second copy (e.g. the test preview) talk to another backend.
    // changeOrigin stays off so the backend sees the site's own address (Host), which its
    // cross-site request check compares with the browser's Origin header.
    proxy: {
      '/api': { target: process.env.API_URL || 'http://localhost:3000', changeOrigin: false },
      '/uploads': { target: process.env.API_URL || 'http://localhost:3000', changeOrigin: false },
    },
  },
});
