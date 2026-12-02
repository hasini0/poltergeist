import { networkInterfaces } from "node:os";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const server = "http://localhost:3001";

/**
 * This machine's Wi-Fi/LAN IPv4 address, so a QR code generated while you browse at `localhost` points
 * to an address your phone can actually reach. Only used by the client when the page is on a loopback
 * host (never on a deployed site). Override with LAN_HOST=192.168.x.y if the wrong interface is picked.
 */
function lanHost(): string {
  if (process.env.LAN_HOST) return process.env.LAN_HOST;
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) if (a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254.")) return a.address;
  }
  return "";
}

export default defineConfig(({ command }) => ({
  plugins: [react()],
  define: {
    // Dev server only. Production builds (e.g. on Render) get "" so nothing machine-specific is baked in.
    __LAN_HOST__: JSON.stringify(command === "serve" ? lanHost() : ""),
  },
  server: {
    host: true, // reachable from a phone on the same Wi-Fi
    proxy: {
      "/api": server,
      "/socket.io": { target: server, ws: true },
    },
  },
}));
