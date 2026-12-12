import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// واجهة أجا (الشخصية ولوحة المحادثة) تعيش في agent-aja/screen وتنستورد من هنا باسم @aja
const ajaScreen = fileURLToPath(new URL('../agent-aja/screen', import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@aja': ajaScreen }, dedupe: ['react', 'react-dom'] },
  // طلبات /api تروح للباك إند وقت التطوير
  server: {
    fs: { allow: ['..'] },
    // API_URL lets a second copy (e.g. the test preview) talk to another backend.
    // changeOrigin stays off so the backend sees the site's own address (Host), which its
    // cross-site request check compares with the browser's Origin header.
    proxy: {
      '/api': { target: process.env.API_URL || 'http://localhost:3000', changeOrigin: false },
      // خادم أجا (المساعد). نفس الموقع ونفس الكوكي، فما نحتاج CORS ولا عنوان ثاني
      '/aja': {
        target: process.env.AJA_URL || 'http://127.0.0.1:8100',
        changeOrigin: false,
        rewrite: path => path.replace(/^\/aja/, ''),
      },
      '/uploads': { target: process.env.API_URL || 'http://localhost:3000', changeOrigin: false },
    },
  },
});
