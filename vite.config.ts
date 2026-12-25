import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [tailwindcss(), reactRouter()],
  resolve: {
    tsconfigPaths: true,
  },
  server: {
    proxy: {
      "/socket.io": {
        target: "http://localhost:3000", // Express/Socket.IO server
        ws: true, // bắt buộc cho WebSocket
        changeOrigin: true,
      },
      // Lưu ý: KHÔNG proxy "/api" — các route /api là React Router
      // resource routes, Vite dev server tự xử lý trực tiếp.
    },
  },
});
