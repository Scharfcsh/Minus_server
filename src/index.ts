import { Hono } from "hono";
import { handleWebSocket } from "./ws/handler";
import { routes } from "./routes";
import type { ServerWebSocket } from "bun";
import type { WSData } from "./types";
import { cors } from 'hono/cors'
export type { WSData };

const app = new Hono();

app.use('/*', cors({
  origin: ['http://localhost:3000', 'https://yourdomain.com'],
  allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization'],
  credentials: true,
}))

// HTTP routes
app.route("/", routes);

// Game rooms store - shared across WebSocket connections
const rooms = new Map<string, Set<ServerWebSocket<WSData>>>();

const server = Bun.serve<WSData>({
  port: process.env.PORT || 5000,

  // Handle HTTP via Hono
  async fetch(req, server) {
    const url = new URL(req.url);

    // Upgrade WebSocket connections
    if (url.pathname === "/ws") {
      console.log("WebSocket connection attempt:", url.searchParams.toString());
      const roomId = url.searchParams.get("roomId");
      const playerId = url.searchParams.get("playerId");

      
      const upgraded = server.upgrade(req, {
        data: { roomId, playerId }, // attach metadata to socket
      });

      if (upgraded) return;
      return new Response("WebSocket upgrade failed", { status: 400 });
    }

    // Everything else goes to Hono
    return app.fetch(req);
  },

  // WebSocket handlers
  websocket: handleWebSocket(rooms),
});

console.log(`🃏 UNO server running at http://localhost:${server.port}`);