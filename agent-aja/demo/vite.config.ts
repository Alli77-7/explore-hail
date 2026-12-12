import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The demo loads Aja straight from ../screen, as a platform would after copying it.
export default defineConfig({
  plugins: [react()],
  server: { fs: { allow: [".."] } },
  // ../screen has no node_modules of its own: React comes from here.
  resolve: { dedupe: ["react", "react-dom"] },
});
