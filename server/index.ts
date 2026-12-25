import { createServer } from "http";
import { createRequestHandler } from "@react-router/express";
import express from "express";
import { env } from "./../app/lib/env.server";
import { initSocketServer } from "./../app/lib/socket.server";

process.on("uncaughtException", (err) => {
  console.error("UNCAUGHT EXCEPTION:", err);
  process.exit(1);
});

process.on("unhandledRejection", (reason) => {
  console.error("UNHANDLED REJECTION:", reason);
  process.exit(1);
});

const app = express();

if (env.NODE_ENV === "production") {
  // Production: Express serve bản build React Router (SSR).
  app.use(express.static("build/client"));
  app.all(
    "/{*splat}",
    createRequestHandler({
      build: () => import("../build/server/index.js"),
    }),
  );
}
// Development: SSR + /api routes do Vite dev server (:5173) đảm nhận,
// Express (:3000) chỉ chạy Socket.IO bên dưới.

const httpServer = createServer(app);

try {
  initSocketServer(httpServer);
} catch (err) {
  console.error("initSocketServer failed:", err);
  process.exit(1);
}

const hostname = env.NODE_ENV === "production" ? "0.0.0.0" : "localhost";
const PORT = Number(env.PORT) || 3000;
httpServer.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});