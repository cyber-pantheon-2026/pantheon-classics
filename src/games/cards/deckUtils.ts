import type { CardSuit, PlayingCardModel } from '../../components/PlayingCard';
import type { LocalizedText } from '../../types/classics';

export const STANDARD_SUITS: readonly Exclude<CardSuit, 'joker'>[] = [
  'spades',
  'hearts',
  'diamonds',
  'clubs',
] as const;

export const SUIT_ORDER: Record<CardSuit, number> = {
  spades: 0,
  hearts: 1,
  diamonds: 2,
  clubs: 3,
  joker: 4,
};

/**
 * Create a standard 52-card deck, optionally including a single Joker (rank 14).
 */
export function createStandardDeck(includeJoker = false): PlayingCardModel[] {
  const deck: PlayingCardModel[] = [];
  for (const suit of STANDARD_SUITS) {
    for (let rank = 1; rank <= 13; rank++) {
      deck.push({
        id: `${suit}-${rank}`,
        suit,
        rank,
      });
    }
  }
  if (includeJoker) {
    deck.push({
      id: 'joker-14',
      suit: 'joker',
      rank: 14,
    });
  }
  return deck;
}

/**
 * Pure Fisher-Yates shuffle returning a new shuffled array.
 */
export function shuffleDeck<T>(arr: readonly T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

/**
 * Daifugo / President rank comparator strength.
 * Normal:     3 < 4 < 5 < 6 < 7 < 8 < 9 < 10 < J < Q < K < A < 2 < Joker
 * Revolution: 2 < A < K < Q < J < 10 < 9 < 8 < 7 < 6 < 5 < 4 < 3 < Joker
 */
export function presidentRankStrength(rank: number, revolution: boolean): number {
  if (rank === 14) return 99; // Joker is always strongest
  let base: number;
  if (rank === 1) {
    base = 11; // Ace
  } else if (rank === 2) {
    base = 12; // 2
  } else {
    base = rank - 3; // 3 -> 0 ... K(13) -> 10
  }
  return revolution ? 12 - base : base;
}

export interface HoldemHandEval {
  category: number; // 0..9
  score: number;
  name: LocalizedText;
}

const HOLDEM_CATEGORY_NAMES: readonly LocalizedText[] = [
  { 'zh-TW': '高牌', en: 'High Card', ja: 'ハイカード' },
  { 'zh-TW': '一對', en: 'One Pair', ja: 'ワンペア' },
  { 'zh-TW': '兩對', en: 'Two Pair', ja: 'ツーペア' },
  { 'zh-TW': '三條', en: 'Three of a Kind', ja: 'スリーカード' },
  { 'zh-TW': '順子', en: 'Straight', ja: 'ストレート' },
  { 'zh-TW': '同花', en: 'Flush', ja: 'フラッシュ' },
  { 'zh-TW': '葫蘆', en: 'Full House', ja: 'フルハウス' },
  { 'zh-TW': '四條 (鐵支)', en: 'Four of a Kind', ja: 'フォーカード' },
  { 'zh-TW': '同花順', en: 'Straight Flush', ja: 'ストレートフラッシュ' },
  { 'zh-TW': '皇家同花順', en: 'Royal Flush', ja: 'ロイヤルフラッシュ' },
];

export function holdemRankValue(rank: number): number {
  return rank === 1 ? 14 : rank;
}

function encodeHandScore(category: number, tiebreakers: number[]): number {
  const b = 15;
  let score = category * b * b * b * b * b;
  const weights = [b * b * b * b, b * b * b, b * b, b, 1];
  for (let i = 0; i < 5; i++) {
    score += (tiebreakers[i] ?? 0) * weights[i];
  }
  return score;
}

function evaluateExactFive(five: PlayingCardModel[]): HoldemHandEval {
  const vals = five.map((c) => holdemRankValue(c.rank)).sort((a, b) => b - a);
  const isFlush = five.every((c) => c.suit === five[0].suit);

  // Check straight (including A-2-3-4-5 wheel)
  const uniqueVals = Array.from(new Set(vals));
  let isStraight = false;
  let straightHigh = 0;

  if (uniqueVals.length === 5) {
    if (uniqueVals[0] - uniqueVals[4] === 4) {
      isStraight = true;
      straightHigh = uniqueVals[0];
    } else if (
      uniqueVals[0] === 14 &&
      uniqueVals[1] === 5 &&
      uniqueVals[2] === 4 &&
      uniqueVals[3] === 3 &&
      uniqueVals[4] === 2
    ) {
      isStraight = true;
      straightHigh = 5;
    }
  }

  // Frequency count
  const counts = new Map<number, number>();
  for (const v of vals) {
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  const groups = Array.from(counts.entries()).sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1];
    return b[0] - a[0];
  });

  if (isStraight && isFlush) {
    const category = straightHigh === 14 ? 9 : 8;
    const tb = straightHigh === 5 ? [5, 4, 3, 2, 1] : [straightHigh, straightHigh - 1, straightHigh - 2, straightHigh - 3, straightHigh - 4];
    return {
      category,
      score: encodeHandScore(category, tb),
      name: HOLDEM_CATEGORY_NAMES[category],
    };
  }

  if (groups[0][1] === 4) {
    const quad = groups[0][0];
    const kicker = groups[1][0];
    return {
      category: 7,
      score: encodeHandScore(7, [quad, quad, quad, quad, kicker]),
      name: HOLDEM_CATEGORY_NAMES[7],
    };
  }

  if (groups[0][1] === 3 && groups[1]?.[1] === 2) {
    const trip = groups[0][0];
    const pair = groups[1][0];
    return {
      category: 6,
      score: encodeHandScore(6, [trip, trip, trip, pair, pair]),
      name: HOLDEM_CATEGORY_NAMES[6],
    };
  }

  if (isFlush) {
    return {
      category: 5,
      score: encodeHandScore(5, vals),
      name: HOLDEM_CATEGORY_NAMES[5],
    };
  }

  if (isStraight) {
    const tb = straightHigh === 5 ? [5, 4, 3, 2, 1] : vals;
    return {
      category: 4,
      score: encodeHandScore(4, tb),
      name: HOLDEM_CATEGORY_NAMES[4],
    };
  }

  if (groups[0][1] === 3) {
    const trip = groups[0][0];
    const kickers = groups.slice(1).map((g) => g[0]);
    return {
      category: 3,
      score: encodeHandScore(3, [trip, trip, trip, kickers[0] ?? 0, kickers[1] ?? 0]),
      name: HOLDEM_CATEGORY_NAMES[3],
    };
  }

  if (groups[0][1] === 2 && groups[1]?.[1] === 2) {
    const highPair = groups[0][0];
    const lowPair = groups[1][0];
    const kicker = groups[2]?.[0] ?? 0;
    return {
      category: 2,
      score: encodeHandScore(2, [highPair, highPair, lowPair, lowPair, kicker]),
      name: HOLDEM_CATEGORY_NAMES[2],
    };
  }

  if (groups[0][1] === 2) {
    const pair = groups[0][0];
    const kickers = groups.slice(1).map((g) => g[0]);
    return {
      category: 1,
      score: encodeHandScore(1, [pair, pair, kickers[0] ?? 0, kickers[1] ?? 0, kickers[2] ?? 0]),
      name: HOLDEM_CATEGORY_NAMES[1],
    };
  }

  return {
    category: 0,
    score: encodeHandScore(0, vals),
    name: HOLDEM_CATEGORY_NAMES[0],
  };
}

/**
 * Evaluate the best 5-card Texas Hold'em hand from 5..7 cards.
 * Gracefully handles <5 cards for pre-flop/mid-hand AI estimation.
 */
export function evaluateHoldemHand(cards: PlayingCardModel[]): HoldemHandEval {
  const standard = cards.filter((c) => c.suit !== 'joker' && c.rank >= 1 && c.rank <= 13);
  const n = standard.length;

  if (n < 5) {
    // Fallback heuristic for <5 cards (used if called on partial hands)
    const vals = standard.map((c) => holdemRankValue(c.rank)).sort((a, b) => b - a);
    const counts = new Map<number, number>();
    for (const v of vals) counts.set(v, (counts.get(v) ?? 0) + 1);
    const groups = Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || b[0] - a[0]);
    if (groups[0]?.[1] === 4) {
      return { category: 7, score: encodeHandScore(7, [groups[0][0], groups[0][0], groups[0][0], groups[0][0], 0]), name: HOLDEM_CATEGORY_NAMES[7] };
    }
    if (groups[0]?.[1] === 3) {
      return { category: 3, score: encodeHandScore(3, [groups[0][0], groups[0][0], groups[0][0], groups[1]?.[0] ?? 0, 0]), name: HOLDEM_CATEGORY_NAMES[3] };
    }
    if (groups[0]?.[1] === 2 && groups[1]?.[1] === 2) {
      return { category: 2, score: encodeHandScore(2, [groups[0][0], groups[0][0], groups[1][0], groups[1][0], 0]), name: HOLDEM_CATEGORY_NAMES[2] };
    }
    if (groups[0]?.[1] === 2) {
      return { category: 1, score: encodeHandScore(1, [groups[0][0], groups[0][0], groups[1]?.[0] ?? 0, groups[2]?.[0] ?? 0, 0]), name: HOLDEM_CATEGORY_NAMES[1] };
    }
    return { category: 0, score: encodeHandScore(0, vals), name: HOLDEM_CATEGORY_NAMES[0] };
  }

  let best: HoldemHandEval | null = null;
  for (let a = 0; a < n - 4; a++) {
    for (let b = a + 1; b < n - 3; b++) {
      for (let c = b + 1; c < n - 2; c++) {
        for (let d = c + 1; d < n - 1; d++) {
          for (let e = d + 1; e < n; e++) {
            const ev = evaluateExactFive([standard[a], standard[b], standard[c], standard[d], standard[e]]);
            if (!best || ev.score > best.score) {
              best = ev;
            }
          }
        }
      }
    }
  }

  return (
    best ?? {
      category: 0,
      score: 0,
      name: HOLDEM_CATEGORY_NAMES[0],
    }
  );
}
