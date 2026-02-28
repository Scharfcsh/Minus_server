import type { ServerWebSocket } from "bun";
import type { WSData } from "../types";
import { roomStore } from "../store/rooms";
import type { Room } from "../store/rooms";
import { createDeck, shuffle } from "../game/deck";
import type { Card } from "../game/deck";

export function handleWebSocket(rooms: Map<string, Set<ServerWebSocket<WSData>>>) {
  return {
    open(ws: ServerWebSocket<WSData>) {
      const { roomId, playerId } = ws.data;
      console.log(`WebSocket opened for player ${playerId} in room ${roomId}`);

      if (!roomId || !playerId) {
        ws.close(1008, "Missing roomId or playerId");
        return;
      }

      const room = roomStore.get(roomId);
      if (!room) {
        ws.close(1008, "Room not found");
        return;
      }

      const player = room.players.find((p) => p.playerId === playerId);
      if (!player) {
        ws.close(1008, "Player not found in room");
        return;
      }

      if (!rooms.has(roomId)) {
        rooms.set(roomId, new Set());
      }
      rooms.get(roomId)!.add(ws);

      broadcast(rooms, roomId, {
        type: "PLAYER_JOINED",
        payload: {
          playerId,
          name: player.name,
          playerCount: room.players.length,
        },
      }, ws);
    },

    message(ws: ServerWebSocket<WSData>, raw: string | Buffer) {
      const { roomId, playerId } = ws.data;
      if (!roomId || !playerId) return;

      let data: { type: string; payload: Record<string, unknown> };
      try {
        data = JSON.parse(raw.toString());
      } catch {
        sendError(ws, "INVALID_MESSAGE", "Invalid JSON");
        return;
      }

      const room = roomStore.get(roomId);
      if (!room) {
        sendError(ws, "ROOM_NOT_FOUND", "Room not found");
        return;
      }

      switch (data.type) {
        case "START_GAME":
          handleStartGame(ws, room, roomId, playerId, rooms);
          break;
        case "PLAY_CARD":
          handlePlayCard(ws, room, roomId, playerId, rooms, data.payload);
          break;
        case "DRAW_CARD":
          handleDrawCard(ws, room, roomId, playerId, rooms, data.payload);
          break;
        case "END_TURN":
          handleEndTurn(ws, room, roomId, playerId, rooms);
          break;
        case "CALL_SHOW":
          handleCallShow(ws, room, roomId, playerId, rooms);
          break;
        default:
          sendError(ws, "UNKNOWN_ACTION", `Unknown action: ${data.type}`);
      }
    },

    close(ws: ServerWebSocket<WSData>) {
      const { roomId, playerId } = ws.data;
      console.log(`WebSocket closed for player ${playerId} in room ${roomId}`);

      if (!roomId || !playerId) return;

      const roomSockets = rooms.get(roomId);
      if (roomSockets) {
        roomSockets.delete(ws);
        if (roomSockets.size === 0) {
          rooms.delete(roomId);
        }
      }

      const room = roomStore.get(roomId);
      const player = room?.players.find((p) => p.playerId === playerId);
      if (player) {
        broadcast(rooms, roomId, {
          type: "PLAYER_LEFT",
          payload: {
            playerId,
            name: player.name,
          },
        });
      }
    },
  };
}

// ─── Game event handlers ───────────────────────────────────────────────────────

function handleStartGame(
  ws: ServerWebSocket<WSData>,
  room: Room,
  roomId: string,
  playerId: string,
  rooms: Map<string, Set<ServerWebSocket<WSData>>>
) {
  if (playerId !== room.hostId) {
    sendError(ws, "NOT_HOST", "Only the host can start the game");
    return;
  }
  if (room.status !== "waiting") {
    sendError(ws, "GAME_ALREADY_STARTED", "Game has already started");
    return;
  }
  if (room.players.length < 2) {
    sendError(ws, "NOT_ENOUGH_PLAYERS", "At least 2 players are required");
    return;
  }

  const deck = shuffle(createDeck());

  for (const player of room.players) {
    player.hand = deck.splice(0, 7);
    player.hasPlayed = false;
    player.hasDrawn = false;
  }

  room.deck = deck;
  room.discardPile = [];
  room.status = "in_progress";
  room.currentTurn = room.players[0]!.playerId;

  const playerSummaries = room.players.map((p) => ({
    playerId: p.playerId,
    name: p.name,
    cardCount: p.hand.length,
  }));

  // Send each player their private hand
  for (const player of room.players) {
    sendToPlayer(rooms, roomId, player.playerId, {
      type: "GAME_STARTED",
      payload: {
        hand: player.hand,
        discardTop: null,
        deckCount: room.deck.length,
        currentTurn: room.currentTurn,
        players: playerSummaries,
      },
    });
  }
}

function handlePlayCard(
  ws: ServerWebSocket<WSData>,
  room: Room,
  roomId: string,
  playerId: string,
  rooms: Map<string, Set<ServerWebSocket<WSData>>>,
  payload: Record<string, unknown>
) {
  if (room.status !== "in_progress") {
    sendError(ws, "GAME_NOT_STARTED", "Game is not in progress");
    return;
  }
  if (room.currentTurn !== playerId) {
    sendError(ws, "NOT_YOUR_TURN", "It is not your turn to play");
    return;
  }

  const player = room.players.find((p) => p.playerId === playerId)!;

  if (player.hasDrawn) {
    sendError(ws, "ALREADY_DRAWN", "You cannot play a card after drawing");
    return;
  }

  const cardIds = payload.cardIds;
  if (!Array.isArray(cardIds) || cardIds.length === 0) {
    sendError(ws, "INVALID_CARD", "cardIds must be a non-empty array");
    return;
  }

  const cards: Card[] = [];
  for (const id of cardIds as string[]) {
    const card = player.hand.find((c) => c.id === id);
    if (!card) {
      sendError(ws, "INVALID_CARD", `Card ${id} is not in your hand`);
      return;
    }
    cards.push(card);
  }

  if (cards.length > 1) {
    const first = cards[0]!;
    const allSame = cards.every(
      (c) => c.type === first.type && c.color === first.color && c.value === first.value
    );
    if (!allSame) {
      sendError(ws, "INVALID_STACK", "Stacked cards must be identical (same type, color, and value)");
      return;
    }
  }

  // Remove played cards from hand
  for (const id of cardIds as string[]) {
    const idx = player.hand.findIndex((c) => c.id === id);
    player.hand.splice(idx, 1);
  }

  room.discardPile.push(...cards);
  const discardTop = room.discardPile[room.discardPile.length - 1]!;
  player.hasPlayed = true;

  broadcast(rooms, roomId, {
    type: "CARD_PLAYED",
    payload: {
      playerId,
      cards,
      discardTop,
    },
  });
}

function handleDrawCard(
  ws: ServerWebSocket<WSData>,
  room: Room,
  roomId: string,
  playerId: string,
  rooms: Map<string, Set<ServerWebSocket<WSData>>>,
  payload: Record<string, unknown>
) {
  if (room.status !== "in_progress") {
    sendError(ws, "GAME_NOT_STARTED", "Game is not in progress");
    return;
  }
  if (room.currentTurn !== playerId) {
    sendError(ws, "NOT_YOUR_TURN", "It is not your turn to play");
    return;
  }

  const player = room.players.find((p) => p.playerId === playerId)!;

  if (!player.hasPlayed) {
    sendError(ws, "MUST_PLAY_FIRST", "You must play a card before drawing");
    return;
  }
  if (player.hasDrawn) {
    sendError(ws, "ALREADY_DRAWN", "You have already drawn a card this turn");
    return;
  }

  const source = payload.source as string;
  if (source !== "deck" && source !== "discard") {
    sendError(ws, "INVALID_SOURCE", "source must be 'deck' or 'discard'");
    return;
  }

  let drawnCard: Card;

  if (source === "discard") {
    if (room.discardPile.length === 0) {
      sendError(ws, "INVALID_CARD", "The discard pile is empty");
      return;
    }
    drawnCard = room.discardPile.pop()!;
  } else {
    // Reshuffle discard into deck if deck is empty
    if (room.deck.length === 0) {
      if (room.discardPile.length === 0) {
        sendError(ws, "INVALID_CARD", "No cards left to draw");
        return;
      }
      room.deck = shuffle(room.discardPile);
      room.discardPile = [];
    }
    drawnCard = room.deck.pop()!;
  }

  player.hand.push(drawnCard);
  player.hasDrawn = true;

  const newDiscardTop = room.discardPile.length > 0
    ? room.discardPile[room.discardPile.length - 1]
    : null;

  // Private: send drawn card only to the drawing player
  sendToPlayer(rooms, roomId, playerId, {
    type: "CARD_DRAWN",
    payload: {
      card: drawnCard,
      source,
    },
  });

  // Public: notify all other players
  broadcast(rooms, roomId, {
    type: "CARD_DRAWN_BROADCAST",
    payload: {
      playerId,
      source,
      cardCount: player.hand.length,
      discardTop: source === "discard" ? newDiscardTop : null,
    },
  }, ws);
}

function handleEndTurn(
  ws: ServerWebSocket<WSData>,
  room: Room,
  roomId: string,
  playerId: string,
  rooms: Map<string, Set<ServerWebSocket<WSData>>>
) {
  if (room.status !== "in_progress") {
    sendError(ws, "GAME_NOT_STARTED", "Game is not in progress");
    return;
  }
  if (room.currentTurn !== playerId) {
    sendError(ws, "NOT_YOUR_TURN", "It is not your turn");
    return;
  }

  const player = room.players.find((p) => p.playerId === playerId)!;

  if (!player.hasPlayed) {
    sendError(ws, "MUST_PLAY_FIRST", "You must play a card before ending your turn");
    return;
  }
  if (!player.hasDrawn) {
    sendError(ws, "MUST_DRAW_FIRST", "You must draw a card before ending your turn");
    return;
  }

  const currentIdx = room.players.findIndex((p) => p.playerId === playerId);
  const nextIdx = (currentIdx + 1) % room.players.length;
  const nextPlayer = room.players[nextIdx]!;

  nextPlayer.hasPlayed = false;
  nextPlayer.hasDrawn = false;
  room.currentTurn = nextPlayer.playerId;

  broadcast(rooms, roomId, {
    type: "TURN_CHANGED",
    payload: {
      currentTurn: nextPlayer.playerId,
    },
  });
}

function handleCallShow(
  ws: ServerWebSocket<WSData>,
  room: Room,
  roomId: string,
  playerId: string,
  rooms: Map<string, Set<ServerWebSocket<WSData>>>
) {
  if (room.status !== "in_progress") {
    sendError(ws, "GAME_NOT_STARTED", "Game is not in progress");
    return;
  }
  if (room.currentTurn !== playerId) {
    sendError(ws, "NOT_YOUR_TURN", "You can only call SHOW on your turn");
    return;
  }

  // Calculate each player's hand value
  const playerResults = room.players.map((p) => ({
    player: p,
    handValue: p.hand.reduce((sum, card) => sum + card.value, 0),
  }));

  const callerEntry = playerResults.find((e) => e.player.playerId === playerId)!;
  const callerHandValue = callerEntry.handValue;
  const otherHandValues = playerResults
    .filter((e) => e.player.playerId !== playerId)
    .map((e) => e.handValue);

  // Caller wins only if strictly lower than all others
  const callerWon = otherHandValues.every((v) => callerHandValue < v);

  // Add hand values to running scores
  for (const { player, handValue } of playerResults) {
    player.score += handValue;
  }

  // +25 penalty if caller did not have the lowest hand
  if (!callerWon) {
    callerEntry.player.score += 25;
  }

  const hands = playerResults.map(({ player, handValue }) => {
    const penalized = !callerWon && player.playerId === playerId;
    return {
      playerId: player.playerId,
      name: player.name,
      hand: player.hand,
      handValue,
      penalty: penalized ? 25 : 0,
      scoreAdded: handValue + (penalized ? 25 : 0),
    };
  });

  const scores = room.players.map((p) => ({
    playerId: p.playerId,
    name: p.name,
    totalScore: p.score,
  }));

  // Round winner = lowest total score
  const roundWinner = [...room.players].sort((a, b) => a.score - b.score)[0]!;

  room.status = "finished";

  broadcast(rooms, roomId, {
    type: "SHOW_RESULT",
    payload: {
      callerId: playerId,
      callerWon,
      hands,
      roundWinner: { playerId: roundWinner.playerId, name: roundWinner.name },
      scores,
    },
  });

  broadcast(rooms, roomId, {
    type: "GAME_OVER",
    payload: {
      winner: { playerId: roundWinner.playerId, name: roundWinner.name },
      finalScores: scores,
    },
  });
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function sendError(ws: ServerWebSocket<WSData>, code: string, message: string) {
  ws.send(JSON.stringify({ type: "ERROR", payload: { code, message } }));
}

function sendToPlayer(
  rooms: Map<string, Set<ServerWebSocket<WSData>>>,
  roomId: string,
  playerId: string,
  message: object
) {
  const roomSockets = rooms.get(roomId);
  if (!roomSockets) return;
  const payload = JSON.stringify(message);
  for (const ws of roomSockets) {
    if (ws.data.playerId === playerId) {
      ws.send(payload);
      return;
    }
  }
}

export function broadcast(
  rooms: Map<string, Set<ServerWebSocket<WSData>>>,
  roomId: string,
  message: object,
  exclude?: ServerWebSocket<WSData>
) {
  const roomSockets = rooms.get(roomId);
  if (!roomSockets) return;

  const payload = JSON.stringify(message);
  for (const ws of roomSockets) {
    if (ws !== exclude) {
      ws.send(payload);
    }
  }
}
