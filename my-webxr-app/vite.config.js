import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import basicSsl from "@vitejs/plugin-basic-ssl";

export default defineConfig({
  plugins: [react(), basicSsl()],
  resolve: {
    dedupe: ["react", "react-dom", "three"],
  },
  server: {
    host: true,
    // The page is served over HTTPS (required for WebXR), so the browser would block a
    // plain ws:// connection to http://localhost:3001. Proxying Socket.IO through Vite
    // keeps everything on the same HTTPS origin, and it works from a headset too.
    proxy: {
      "/socket.io": {
        target: "http://localhost:3001",
        ws: true,
        changeOrigin: true,
      },
    },
  },
});
