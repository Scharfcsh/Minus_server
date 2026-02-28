# UNO Minus — API & WebSocket Endpoint Documentation

## Overview

UNO Minus uses a hybrid communication model:
- **HTTP (REST)** for setup actions (create room, join room)
- **WebSocket** for all real-time in-game events (play card, draw, show, etc.)

All HTTP responses follow the shape:
```json
{ "success": true, "data": {} }
{ "success": false, "error": "message" }
```

All WebSocket messages follow the shape:
```json
{ "type": "EVENT_NAME", "payload": {} }
```

---

## Base URL

```
HTTP:      http://localhost:3000
WebSocket: ws://localhost:3000/ws?roomId=ROOM_ID&playerId=PLAYER_ID
```

---

## HTTP Endpoints

---

### 1. Create a Room

**`POST /room/create`**

Called by the host player to create a new game room. Returns a unique `roomId` that other players use to join.

**Request Body:**
```json
{
  "playerName": "Alice",         // display name of the host
  "maxPlayers": 4                // number of players (2–6)
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "roomId": "ABC123",          // unique room code to share
    "playerId": "uuid-host",     // host's assigned player ID
    "status": "waiting"          // room is waiting for players
  }
}
```

**Notes:**
- Game does NOT start here. It starts when the second player joins.
- Store `playerId` on the client — needed for all future actions.

---

### 2. Join a Room

**`POST /room/join`**

Called by any non-host player to join an existing room using a room code.

**Request Body:**
```json
{
  "roomId": "ABC123",
  "playerName": "Bob"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "playerId": "uuid-bob",
    "roomId": "ABC123",
    "players": [
      { "playerId": "uuid-host", "name": "Alice" },
      { "playerId": "uuid-bob",  "name": "Bob" }
    ],
    "status": "waiting"          // still waiting for host to start the game
  }
}
```

**Errors:**
- `404` — Room not found
- `400` — Room is full
- `400` — Game already in progress

---

### 3. Get Room State

**`GET /room/:roomId`**

Fetch the current state of a room. Useful for reconnecting players or debugging.

**Response:**
```json
{
  "success": true,
  "data": {
    "roomId": "ABC123",
    "status": "in_progress",      // waiting | in_progress | finished
    "players": [
      { "playerId": "uuid-host", "name": "Alice", "cardCount": 5, "score": 0 },
      { "playerId": "uuid-bob",  "name": "Bob",   "cardCount": 6, "score": 12 }
    ],
    "currentTurn": "uuid-host",   // whose turn it is
    "discardTop": { "color": "red", "type": "number", "value": 7 },  // top of discard pile (visible to all)
    "direction": "clockwise"       // always clockwise, Reverse has no effect in UNO Minus
  }
}
```

---

## WebSocket Events

Connect using:
```
ws://localhost:3000/ws?roomId=ABC123&playerId=uuid-bob
```

Once connected, the server and client exchange JSON messages.

---

### Connection Events

---

#### `START_GAME` → Client (Host) → Server

Sent by the host to manually start the game once enough players have joined.

```json
{
  "type": "START_GAME",
  "payload": {}
}
```

**Validation:**
- Sender must be the host
- At least 2 players must be in the room
- Game must not have already started

---

#### `GAME_STARTED` ← Server → All Players

Fired when the host sends `START_GAME` and the server successfully starts the game.

```json
{
  "type": "GAME_STARTED",
  "payload": {
    "hand": [
      { "id": "card-1", "color": "red",   "type": "number",  "value": 5 },
      { "id": "card-2", "color": "blue",  "type": "skip",    "value": 10 },
      { "id": "card-3", "color": null,    "type": "wild",    "value": 0 }
    ],
    "discardTop":   null,                     // discard pile is empty at game start
    "deckCount":    94,                       // number of cards remaining in the fresh deck
    "currentTurn":  "uuid-host",
    "players": [
      { "playerId": "uuid-host", "name": "Alice", "cardCount": 7 },
      { "playerId": "uuid-bob",  "name": "Bob",   "cardCount": 7 }
    ]
  }
}
```

**Notes:**
- `hand` is private — each player only receives their own cards.
- `cardCount` is public — all players see how many cards each opponent holds.

---

#### `PLAYER_JOINED` ← Server → All Players

Fired when a new player connects to the WebSocket.

```json
{
  "type": "PLAYER_JOINED",
  "payload": {
    "playerId": "uuid-bob",
    "name": "Bob",
    "playerCount": 2
  }
}
```

---

#### `PLAYER_LEFT` ← Server → All Players

Fired when a player disconnects.

```json
{
  "type": "PLAYER_LEFT",
  "payload": {
    "playerId": "uuid-bob",
    "name": "Bob"
  }
}
```

**Notes:**
- Decide server-side whether to pause the game or auto-skip their turns.

---

### Turn Events

---

#### `PLAY_CARD` → Client → Server

Sent by the active player to discard one or more cards from their hand onto the discard pile. Players will typically discard their highest value cards to lower their hand total. There is **no matching rule** — any card can be played freely.

Stacking is allowed if all cards share the same type + color + value.

```json
{
  "type": "PLAY_CARD",
  "payload": {
    "cardIds": ["card-1", "card-2"]   // one or more cards; multiple only if identical
  }
}
```

**Validation (server-side):**
- It must be this player's turn
- Player must not have already drawn this turn (must play before drawing)
- All cards must exist in the player's hand
- If multiple cards, they must all share the same type + color + value (stacking rule)
- No card matching restriction — player freely chooses what to discard

---

#### `CARD_PLAYED` ← Server → All Players

Broadcast after a valid `PLAY_CARD` is processed. All players are informed of what was discarded so they can see the discard pile.

```json
{
  "type": "CARD_PLAYED",
  "payload": {
    "playerId": "uuid-host",
    "cards": [
      { "id": "card-1", "color": "red", "type": "number", "value": 5 }
    ],
    "discardTop": { "id": "card-1", "color": "red", "type": "number", "value": 5 }
  }
}
```

**Notes:**
- `discardTop` is the new top card of the discard pile, visible to all players.
- All card types (Skip, Reverse, +2, +4, Wild) are treated as **normal cards** in UNO Minus. They have no special effects — they only differ by their score value.
- Turn order never changes based on card type.

---

#### `DRAW_CARD` → Client → Server

Sent by the active player to draw one card after they have played. The player chooses whether to draw from the **fresh deck** (unknown card) or take the **top card of the discard pile** (known card, visible to all).

```json
{
  "type": "DRAW_CARD",
  "payload": {
    "source": "deck"       // "deck" | "discard"
  }
}
```

**Validation:**
- It must be this player's turn
- Player must have already played at least one card this turn
- Player can only draw once per turn
- If `source` is `"discard"`, the discard pile must not be empty

---

#### `CARD_DRAWN` ← Server → Sender Only

Server sends the drawn card privately to the player who drew. If they drew from the discard pile, all players already know what card it was — but the server still sends confirmation.

```json
{
  "type": "CARD_DRAWN",
  "payload": {
    "card":   { "id": "card-99", "color": "blue", "type": "number", "value": 4 },
    "source": "deck"       // "deck" | "discard" — where the card came from
  }
}
```

---

#### `CARD_DRAWN_BROADCAST` ← Server → All Other Players

Notifies all other players that a player drew a card.

- If drawn from the **deck**: card is hidden, only `cardCount` is updated.
- If drawn from the **discard pile**: card is already public knowledge, `discardTop` is updated to reflect the pile changed.

```json
{
  "type": "CARD_DRAWN_BROADCAST",
  "payload": {
    "playerId":   "uuid-host",
    "source":     "discard",    // "deck" | "discard"
    "cardCount":  6,            // updated hand size
    "discardTop": null          // new top of discard pile (null if drawn from deck, or the next card if drawn from discard)
  }
}
```

---

#### `END_TURN` → Client → Server

Sent by the active player to end their turn after playing and drawing.

```json
{
  "type": "END_TURN",
  "payload": {}
}
```

**Validation:**
- Player must have played at least one card
- Player must have drawn their card
- It must be this player's turn

---

#### `TURN_CHANGED` ← Server → All Players

Broadcast after a turn ends, telling everyone whose turn it is next.

```json
{
  "type": "TURN_CHANGED",
  "payload": {
    "currentTurn": "uuid-bob"
  }
}
```

---

### Show Events

---

#### `CALL_SHOW` → Client → Server

Sent by a player who believes they have the lowest hand value.

```json
{
  "type": "CALL_SHOW",
  "payload": {}
}
```

**Notes:**
- Can be called on your turn only (decide if you want to allow anytime — document your choice).
- Triggers end-of-round resolution on the server.

---

#### `SHOW_RESULT` ← Server → All Players

Broadcast after a SHOW is called, revealing all hands and the outcome.

```json
{
  "type": "SHOW_RESULT",
  "payload": {
    "callerId":  "uuid-host",
    "callerWon": true,           // true if caller had the lowest hand value
    "hands": [
      {
        "playerId":   "uuid-host",
        "name":       "Alice",
        "hand": [
          { "id": "card-1", "color": "red",  "type": "number", "value": 2 },
          { "id": "card-2", "color": "blue", "type": "wild",   "value": 0 }
        ],
        "handValue":  2,
        "penalty":    0,         // +25 if this player called SHOW incorrectly, else 0
        "scoreAdded": 2          // handValue + penalty added to their total this round
      },
      {
        "playerId":   "uuid-bob",
        "name":       "Bob",
        "hand": [
          { "id": "card-5", "color": "green", "type": "skip", "value": 10 }
        ],
        "handValue":  10,
        "penalty":    0,
        "scoreAdded": 10
      }
    ],
    "roundWinner": {
      "playerId": "uuid-host",
      "name":     "Alice"        // player with the lowest total score after this round
    },
    "scores": [
      { "playerId": "uuid-host", "name": "Alice", "totalScore": 2  },
      { "playerId": "uuid-bob",  "name": "Bob",   "totalScore": 10 }
    ]
  }
}
```

**Scoring Logic (server-side):**
1. When SHOW is called, reveal all hands
2. Add each player's `handValue` to their running total score
3. Check if the caller had the **strictly lowest** hand value among all players
   - ✅ `callerWon: true` — caller had the lowest hand; no penalty
   - ❌ `callerWon: false` — caller did NOT have the lowest hand; add an extra **+25 penalty** to their score
4. The `roundWinner` is the player with the **lowest total score** after all additions
5. Game continues to next round (or ends if a win condition is met)

**Example scenarios:**

| Caller hand | Opponent hands | Caller penalty | Result |
|---|---|---|---|
| 2 | 10, 7 | None | ✅ Caller wins round |
| 8 | 10, 7 | None | ✅ Caller wins round (still lowest) |
| 10 | 4, 7 | +25 | ❌ Caller loses, gets penalised |
| 7 | 7, 10 | +25 | ❌ Tie is not enough, must be strictly lowest |

---

### Game Over

---

#### `GAME_OVER` ← Server → All Players

Broadcast when the game ends (after SHOW resolution or a defined win condition).

```json
{
  "type": "GAME_OVER",
  "payload": {
    "winner": {
      "playerId": "uuid-host",
      "name":     "Alice"
    },
    "finalScores": [
      { "playerId": "uuid-host", "name": "Alice", "totalScore": 0  },
      { "playerId": "uuid-bob",  "name": "Bob",   "totalScore": 35 }
    ]
  }
}
```

**Notes:**
- Winner is the player with the **lowest** total score.

---

### Error Events

---

#### `ERROR` ← Server → Sender Only

Sent when a player sends an invalid or unauthorized action.

```json
{
  "type": "ERROR",
  "payload": {
    "code":    "NOT_YOUR_TURN",
    "message": "It is not your turn to play."
  }
}
```

**Common error codes:**

| Code | Description |
|---|---|
| `NOT_YOUR_TURN` | Action sent when it's not this player's turn |
| `INVALID_CARD` | Card not in player's hand |
| `INVALID_STACK` | Stacked cards are not identical |
| `INVALID_PLAY` | Stacked cards are not identical (different type, color, or value) |
| `MUST_PLAY_FIRST` | Player tried to draw before playing |
| `ALREADY_DRAWN` | Player tried to draw more than once |
| `GAME_NOT_STARTED` | Action sent before game has begun |
| `ROOM_NOT_FOUND` | Room ID does not exist |

---

## Turn Flow Summary

```
Player connects via WebSocket
        ↓
PLAYER_JOINED (others are notified)
        ↓
Host sends START_GAME (when ready)
        ↓
GAME_STARTED (server deals 7 cards to each player)
        ↓
TURN_CHANGED (server announces whose turn it is)
        ↓
  ┌─── Active player sends PLAY_CARD ────────────────────────┐
  │    (discard high value cards from hand, any card is valid) │
  │         ↓                                                  │
  │    Server broadcasts CARD_PLAYED                           │
  │    (no special effects — all cards behave the same)        │
  │         ↓                                                  │
  │    Active player sends DRAW_CARD                           │
  │    (chooses source: "deck" for unknown or "discard" for    │
  │     top of discard pile which is visible to all)           │
  │         ↓                                                  │
  │    Server sends CARD_DRAWN (private, shows card drawn)     │
  │    Server broadcasts CARD_DRAWN_BROADCAST (all players)    │
  │         ↓                                                  │
  │    Active player sends END_TURN                            │
  │         ↓                                                  │
  └─── Server broadcasts TURN_CHANGED ───────────────────────┘
        ↓
  (or at any point on their turn)
  Player sends CALL_SHOW
        ↓
  Server broadcasts SHOW_RESULT
        ↓
  Server broadcasts GAME_OVER
```

---

## Card Object Reference

```typescript
type CardColor = "red" | "blue" | "green" | "yellow" | null; // null for Wild and Wild4

type CardType = "number" | "skip" | "reverse" | "draw2" | "wild" | "wild4";

type Card = {
  id:    string;       // unique card identifier — see ID format below
  color: CardColor;
  type:  CardType;
  value: number;
}
```

---

## Deck Reference

### Card Values

| Type | Value |
|---|---|
| Number | 0–9 (face value) |
| Wild | 0 |
| Draw 2 | 2 |
| Wild Draw 4 | 4 |
| Skip | 10 |
| Reverse | 12 |

> ⚠️ Skip, Reverse, Draw 2, and Wild Draw 4 have **no special gameplay effects** in UNO Minus. They are treated as normal cards. Their only significance is their score value.

---

### Deck Composition (108 cards total)

| Color | Type | Copies | IDs |
|---|---|---|---|
| red, blue, green, yellow | Number 0 | 1 per color | `{color}-0` |
| red, blue, green, yellow | Number 1–9 | 2 per color per number | `{color}-{n}-1`, `{color}-{n}-2` |
| red, blue, green, yellow | Skip | 2 per color | `{color}-skip-1`, `{color}-skip-2` |
| red, blue, green, yellow | Reverse | 2 per color | `{color}-reverse-1`, `{color}-reverse-2` |
| red, blue, green, yellow | Draw 2 | 2 per color | `{color}-draw2-1`, `{color}-draw2-2` |
| none | Wild | 4 total | `wild-1` → `wild-4` |
| none | Wild Draw 4 | 4 total | `wild4-1` → `wild4-4` |
| | **Total** | **108** | |

---

### ID Format

```
{color}-{type/value}[-{copy}]
```

| Card | ID examples |
|---|---|
| Red 0 | `red-0` |
| Blue 7 (first copy) | `blue-7-1` |
| Blue 7 (second copy) | `blue-7-2` |
| Green Skip (first) | `green-skip-1` |
| Yellow Reverse (second) | `yellow-reverse-2` |
| Red Draw 2 (first) | `red-draw2-1` |
| Wild (third) | `wild-3` |
| Wild Draw 4 (second) | `wild4-2` |

All 108 IDs are unique. The `-1` / `-2` suffix distinguishes the two copies of each non-zero colored card.

---

## Score Rules Reference

| Event | Score Impact |
|---|---|
| Every SHOW | All players (including caller) +their own hand value |
| SHOW incorrect (caller not lowest) | Caller gets extra +25 penalty |
| Round winner | Player with lowest total score after additions |
| End of game | Lowest cumulative total score across all rounds wins |