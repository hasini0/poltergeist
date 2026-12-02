import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const server = "http://localhost:3001";

export default defineConfig({
  plugins: [react()],
  server: {
    host: true, // reachable from a phone on the same Wi-Fi
    proxy: {
      "/api": server,
      "/socket.io": { target: server, ws: true },
    },
  },
});
