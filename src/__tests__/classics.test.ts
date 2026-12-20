import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { AVATAR_LIST, buildMatchSeats } from '../data/avatars';
import { GAMES_CATALOG, GAME_MAP } from '../data/catalog';
import {
  createStandardDeck,
  evaluateHoldemHand,
  presidentRankStrength,
} from '../games/cards/deckUtils';
import { GAME_REGISTRY } from '../games/registry';
import { generateSudokuPuzzle } from '../games/tabletop/SudokuGame';
import { createDefaultSave, mergeSaveData, recordGameOutcome } from '../systems/save';

describe('Pantheon Classics — Catalog, Registry & Branding Integrity', () => {
  it('contains exactly 24 games split evenly across 4 categories (6 each)', () => {
    expect(GAMES_CATALOG).toHaveLength(24);
    const counts = { strategy: 0, cards: 0, tabletop: 0, arcade: 0 };
    for (const g of GAMES_CATALOG) {
      counts[g.category] += 1;
      expect(GAME_REGISTRY[g.id]).toBeTypeOf('function');
    }
    expect(counts).toEqual({ strategy: 6, cards: 6, tabletop: 6, arcade: 6 });
  });

  it('never contains forbidden Nintendo "51" branding in catalog metadata', () => {
    const serialized = JSON.stringify(GAMES_CATALOG);
    expect(serialized).not.toMatch(/\b51\b/);
  });

  it('auto-fills empty party seats with distinct AI Girls for 4-player games', () => {
    const ludo = GAME_MAP.ludo;
    const seats1P = buildMatchSeats(
      ludo,
      1,
      ['gemini', 'chatgpt', 'claude', 'grok'],
      ['', '', '', ''],
      'zh-TW',
    );
    expect(seats1P).toHaveLength(4);
    expect(seats1P.filter((s) => !s.isAi)).toHaveLength(1);
    expect(seats1P.filter((s) => s.isAi)).toHaveLength(3);
    expect(new Set(seats1P.map((s) => s.avatarId)).size).toBe(4);
    expect(AVATAR_LIST).toHaveLength(6);
  });
});

describe('Card & Poker Engine (deckUtils)', () => {
  it('creates 52-card standard deck and 53-card Joker deck with unique IDs', () => {
    const d52 = createStandardDeck(false);
    const d53 = createStandardDeck(true);
    expect(d52).toHaveLength(52);
    expect(d53).toHaveLength(53);
    expect(new Set(d53.map((c) => c.id)).size).toBe(53);
  });

  it('accurately ranks Texas Holdem hands (Royal Flush > Full House > Wheel Straight)', () => {
    const royal = evaluateHoldemHand([
      { id: '1', suit: 'spades', rank: 1 },
      { id: '2', suit: 'spades', rank: 13 },
      { id: '3', suit: 'spades', rank: 12 },
      { id: '4', suit: 'spades', rank: 11 },
      { id: '5', suit: 'spades', rank: 10 },
      { id: '6', suit: 'hearts', rank: 2 },
      { id: '7', suit: 'clubs', rank: 3 },
    ]);
    const fullHouse = evaluateHoldemHand([
      { id: 'a', suit: 'spades', rank: 9 },
      { id: 'b', suit: 'hearts', rank: 9 },
      { id: 'c', suit: 'diamonds', rank: 9 },
      { id: 'd', suit: 'clubs', rank: 4 },
      { id: 'e', suit: 'hearts', rank: 4 },
      { id: 'f', suit: 'spades', rank: 2 },
    ]);
    const wheel = evaluateHoldemHand([
      { id: 'w1', suit: 'spades', rank: 1 },
      { id: 'w2', suit: 'hearts', rank: 2 },
      { id: 'w3', suit: 'diamonds', rank: 3 },
      { id: 'w4', suit: 'clubs', rank: 4 },
      { id: 'w5', suit: 'spades', rank: 5 },
      { id: 'w6', suit: 'hearts', rank: 9 },
    ]);

    expect(royal.category).toBe(9);
    expect(fullHouse.category).toBe(6);
    expect(wheel.category).toBe(4);
    expect(royal.score).toBeGreaterThan(fullHouse.score);
    expect(fullHouse.score).toBeGreaterThan(wheel.score);
  });

  it('flips Daifugo rank strength during Revolution while keeping Joker strongest', () => {
    expect(presidentRankStrength(2, false)).toBeGreaterThan(presidentRankStrength(3, false));
    expect(presidentRankStrength(3, true)).toBeGreaterThan(presidentRankStrength(2, true));
    expect(presidentRankStrength(14, true)).toBeGreaterThan(presidentRankStrength(3, true));
  });
});

describe('Chess, Sudoku & Medal Progression', () => {
  it('validates Scholar Mate checkmate with chess.js', () => {
    const chess = new Chess();
    chess.move('e4');
    chess.move('e5');
    chess.move('Qh5');
    chess.move('Nc6');
    chess.move('Bc4');
    chess.move('Nf6');
    chess.move('Qxf7#');
    expect(chess.isCheckmate()).toBe(true);
  });

  it('generates valid solvable Sudoku puzzles across difficulties', () => {
    for (const diff of ['easy', 'medium', 'hard'] as const) {
      const { puzzle, solution } = generateSudokuPuzzle(diff);
      expect(puzzle).toHaveLength(9);
      expect(solution).toHaveLength(9);
      for (let r = 0; r < 9; r++) {
        expect(new Set(solution[r]).size).toBe(9);
        for (let c = 0; c < 9; c++) {
          if (puzzle[r][c] !== 0) {
            expect(puzzle[r][c]).toBe(solution[r][c]);
          }
        }
      }
    }
  });

  it('progresses medals bronze -> silver -> gold and merges saves cleanly', () => {
    let save = createDefaultSave();
    const winRes = {
      outcome: 'win' as const,
      score: 1200,
      summary: { 'zh-TW': '勝', en: 'Win', ja: '勝' },
    };
    save = recordGameOutcome(save, 'gomoku', winRes);
    expect(save.progress.gomoku?.medal).toBe('bronze');
    save = recordGameOutcome(save, 'gomoku', winRes);
    expect(save.progress.gomoku?.medal).toBe('silver');
    save = recordGameOutcome(save, 'gomoku', winRes);
    expect(save.progress.gomoku?.medal).toBe('gold');

    const other = recordGameOutcome(createDefaultSave(), 'chess', winRes);
    const merged = mergeSaveData(save, other);
    expect(merged.progress.gomoku?.medal).toBe('gold');
    expect(merged.progress.chess?.medal).toBe('bronze');
  });
});
