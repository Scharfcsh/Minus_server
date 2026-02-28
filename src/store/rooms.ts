import type { Card } from "../game/deck";

export type { Card };

export type RoomStatus = "waiting" | "in_progress" | "finished";

export type RoomPlayer = {
  playerId: string;
  name: string;
  hand: Card[];
  score: number;
  hasPlayed: boolean;
  hasDrawn: boolean;
};

export type Room = {
  roomId: string;
  hostId: string;
  maxPlayers: number;
  players: RoomPlayer[];
  status: RoomStatus;
  currentTurn: string | null;
  deck: Card[];
  discardPile: Card[];
  direction: "clockwise";
};

export const roomStore = new Map<string, Room>();
