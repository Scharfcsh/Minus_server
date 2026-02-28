import { Hono } from "hono";
import { roomStore, type Room } from "../store/rooms";

export const routes = new Hono();

routes.get("/health", (c) => c.json({ status: "healthy" }));

// POST /room/create
routes.post("/room/create", async (c) => {
  const body = await c.req.json();
  const { playerName, maxPlayers } = body;

  if (!playerName || typeof playerName !== "string") {
    return c.json({ success: false, error: "playerName is required" }, 400);
  }

  if (!maxPlayers || maxPlayers < 2 || maxPlayers > 6) {
    return c.json({ success: false, error: "maxPlayers must be between 2 and 6" }, 400);
  }

  const roomId = Math.random().toString(36).substring(2, 8).toUpperCase();
  const playerId = crypto.randomUUID();

  const room: Room = {
    roomId,
    hostId: playerId,
    maxPlayers,
    players: [{ playerId, name: playerName, hand: [], score: 0, hasPlayed: false, hasDrawn: false }],
    status: "waiting",
    currentTurn: null,
    deck: [],
    discardPile: [],
    direction: "clockwise",
  };

  roomStore.set(roomId, room);

  return c.json(
    {
      success: true,
      data: {
        roomId,
        playerId,
        status: "waiting",
      },
    },
    201
  );
});

// POST /room/join
routes.post("/room/join", async (c) => {
  const body = await c.req.json();
  const { roomId, playerName } = body;

  const room = roomStore.get(roomId);

  if (!room) {
    return c.json({ success: false, error: "Room not found" }, 404);
  }

  if (room.status === "in_progress") {
    return c.json({ success: false, error: "Game already in progress" }, 400);
  }

  if (room.players.length >= room.maxPlayers) {
    return c.json({ success: false, error: "Room is full" }, 400);
  }

  const playerId = crypto.randomUUID();
  room.players.push({ playerId, name: playerName, hand: [], score: 0, hasPlayed: false, hasDrawn: false });

  return c.json({
    success: true,
    data: {
      playerId,
      roomId,
      players: room.players.map((p) => ({ playerId: p.playerId, name: p.name })),
      status: room.status,
    },
  });
});

// GET /room/:roomId
routes.get("/room/:roomId", (c) => {
  const roomId = c.req.param("roomId");
  const room = roomStore.get(roomId);

  if (!room) {
    return c.json({ success: false, error: "Room not found" }, 404);
  }

  const discardTop = room.discardPile.length > 0
    ? room.discardPile[room.discardPile.length - 1]
    : null;

  return c.json({
    success: true,
    data: {
      roomId: room.roomId,
      status: room.status,
      players: room.players.map((p) => ({
        playerId: p.playerId,
        name: p.name,
        cardCount: p.hand.length,
        score: p.score,
      })),
      currentTurn: room.currentTurn,
      discardTop,
      direction: room.direction,
    },
  });
});
