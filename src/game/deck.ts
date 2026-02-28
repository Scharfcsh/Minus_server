export type CardColor = "red" | "blue" | "green" | "yellow" | null;
export type CardType = "number" | "skip" | "reverse" | "draw2" | "wild" | "wild4";

export type Card = {
  id: string;
  color: CardColor;
  type: CardType;
  value: number;
};

const COLORS: Exclude<CardColor, null>[] = ["red", "blue", "green", "yellow"];

export function createDeck(): Card[] {
  const cards: Card[] = [];

  for (const color of COLORS) {
    // Number 0: 1 per color
    cards.push({ id: `${color}-0`, color, type: "number", value: 0 });

    // Number 1–9: 2 per color
    for (let n = 1; n <= 9; n++) {
      cards.push({ id: `${color}-${n}-1`, color, type: "number", value: n });
      cards.push({ id: `${color}-${n}-2`, color, type: "number", value: n });
    }

    // Skip: 2 per color, value 10
    cards.push({ id: `${color}-skip-1`, color, type: "skip", value: 10 });
    cards.push({ id: `${color}-skip-2`, color, type: "skip", value: 10 });

    // Reverse: 2 per color, value 12
    cards.push({ id: `${color}-reverse-1`, color, type: "reverse", value: 12 });
    cards.push({ id: `${color}-reverse-2`, color, type: "reverse", value: 12 });

    // Draw 2: 2 per color, value 2
    cards.push({ id: `${color}-draw2-1`, color, type: "draw2", value: 2 });
    cards.push({ id: `${color}-draw2-2`, color, type: "draw2", value: 2 });
  }

  // Wild: 4 total, value 0
  for (let i = 1; i <= 4; i++) {
    cards.push({ id: `wild-${i}`, color: null, type: "wild", value: 0 });
  }

  // Wild Draw 4: 4 total, value 4
  for (let i = 1; i <= 4; i++) {
    cards.push({ id: `wild4-${i}`, color: null, type: "wild4", value: 4 });
  }

  return cards; // 108 cards total
}

export function shuffle<T>(arr: T[]): T[] {
  const result = [...arr];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j] as T, result[i] as T];
  }
  return result;
}
