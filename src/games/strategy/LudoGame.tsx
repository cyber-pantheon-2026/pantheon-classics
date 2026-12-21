import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Dices } from 'lucide-react';
import { AvatarBadge } from '../../components/AvatarBadge';
import { useI18n } from '../../i18n/I18nContext';
import { parlorAudio } from '../../systems/audio';
import { useOnlineGameSync } from '../../systems/multiplayer';
import type { GameComponentProps, PartySeat } from '../../types/classics';

// 52-cell clockwise outer track on a 15x15 cross-shaped Ludo board
const TRACK_COORDS: ReadonlyArray<readonly [number, number]> = [
  // Left arm top row (0..5)
  [6, 0], [6, 1], [6, 2], [6, 3], [6, 4], [6, 5],
  // Top arm left col going up (6..11)
  [5, 6], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6],
  // Top arm turn (12)
  [0, 7],
  // Top arm right col going down (13..18)
  [0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8],
  // Right arm top row going right (19..24)
  [6, 9], [6, 10], [6, 11], [6, 12], [6, 13], [6, 14],
  // Right arm turn (25)
  [7, 14],
  // Right arm bottom row going left (26..31)
  [8, 14], [8, 13], [8, 12], [8, 11], [8, 10], [8, 9],
  // Bottom arm right col going down (32..37)
  [9, 8], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8],
  // Bottom arm turn (38)
  [14, 7],
  // Bottom arm left col going up (39..44)
  [14, 6], [13, 6], [12, 6], [11, 6], [10, 6], [9, 6],
  // Left arm bottom row going left (45..50)
  [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  // Left arm turn (51)
  [7, 0],
];

// Seat 0: Bottom-Left (Ruby) -> launches at 40 (13,6)
// Seat 1: Top-Left (Sapphire) -> launches at 1 (6,1)
// Seat 2: Top-Right (Gold) -> launches at 14 (1,8)
// Seat 3: Bottom-Right (Emerald) -> launches at 27 (8,13)
const START_TRACK_INDEX: readonly [number, number, number, number] = [40, 1, 14, 27];

// 8 Safe Star Cells: 4 launch cells + 4 mid-arm star cells
const SAFE_TRACK_INDICES = new Set<number>([1, 9, 14, 22, 27, 35, 40, 48]);

const HOME_COLUMNS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  // Seat 0 (Bottom -> Up into Sanctuary)
  [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]],
  // Seat 1 (Left -> Right into Sanctuary)
  [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],
  // Seat 2 (Top -> Down into Sanctuary)
  [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]],
  // Seat 3 (Right -> Left into Sanctuary)
  [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]],
];

const HANGAR_SLOTS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  // Seat 0 (Bottom-Left 9..14, 0..5)
  [[10.27, 1.27], [10.27, 3.73], [12.73, 1.27], [12.73, 3.73]],
  // Seat 1 (Top-Left 0..5, 0..5)
  [[1.27, 1.27], [1.27, 3.73], [3.73, 1.27], [3.73, 3.73]],
  // Seat 2 (Top-Right 0..5, 9..14)
  [[1.27, 10.27], [1.27, 12.73], [3.73, 10.27], [3.73, 12.73]],
  // Seat 3 (Bottom-Right 9..14, 9..14)
  [[10.27, 10.27], [10.27, 12.73], [12.73, 10.27], [12.73, 12.73]],
];

const SANCTUARY_POS: ReadonlyArray<readonly [number, number]> = [
  [7.85, 7.0], // Seat 0 (bottom triangle)
  [7.0, 6.15], // Seat 1 (left triangle)
  [6.15, 7.0], // Seat 2 (top triangle)
  [7.0, 7.85], // Seat 3 (right triangle)
];

const PLAYER_THEMES = [
  { main: '#f43f5e', light: '#fda4af', dark: '#881337', soft: 'rgba(244, 63, 94, 0.22)' },
  { main: '#38bdf8', light: '#bae6fd', dark: '#0c4a6e', soft: 'rgba(56, 189, 248, 0.22)' },
  { main: '#f59e0b', light: '#fde68a', dark: '#78350f', soft: 'rgba(245, 158, 11, 0.22)' },
  { main: '#10b981', light: '#a7f3d0', dark: '#064e3b', soft: 'rgba(16, 185, 129, 0.22)' },
] as const;

// Token progress: -1 = hangar, 0..50 = outer track, 51..55 = home column, 56 = finished in Star Sanctuary
type TokenProgress = number;
type TokensState = [TokenProgress[], TokenProgress[], TokenProgress[], TokenProgress[]];

function getTrackIndex(seatIdx: number, progress: number): number | null {
  if (progress < 0 || progress > 50) return null;
  return (START_TRACK_INDEX[seatIdx] + progress) % 52;
}

function getMovableTokenIndices(tokens: TokenProgress[], roll: number): number[] {
  const res: number[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const p = tokens[i];
    if (p === -1) {
      if (roll === 6) res.push(i);
    } else if (p >= 0 && p + roll <= 56) {
      res.push(i);
    }
  }
  return res;
}

function chooseLudoAiToken(allTokens: TokensState, seatIdx: number, roll: number): number {
  const myTokens = allTokens[seatIdx];
  const movable = getMovableTokenIndices(myTokens, roll);
  if (movable.length === 1) return movable[0];

  let bestIdx = movable[0];
  let bestScore = -Infinity;

  for (const idx of movable) {
    const cur = myTokens[idx];
    const next = cur === -1 ? 0 : cur + roll;
    let score = 0;

    // 1. Entering Sanctuary (finish!)
    if (next === 56) score += 1000;
    // 2. Entering safe home column
    else if (next >= 51 && cur <= 50) score += 320;
    // 3. Launching from hangar
    else if (cur === -1) score += 280;

    // 4. Capturing an opponent token on non-safe track cell
    const nextTrack = getTrackIndex(seatIdx, next);
    if (nextTrack !== null) {
      if (SAFE_TRACK_INDICES.has(nextTrack)) {
        score += 120;
      } else {
        for (let other = 0; other < 4; other++) {
          if (other === seatIdx) continue;
          for (const opP of allTokens[other]) {
            if (getTrackIndex(other, opP) === nextTrack) {
              score += 500;
            }
          }
        }
      }
    }

    // 5. Escaping danger if currently on an unsafe square with opponent behind
    const curTrack = getTrackIndex(seatIdx, cur);
    if (curTrack !== null && !SAFE_TRACK_INDICES.has(curTrack)) {
      for (let other = 0; other < 4; other++) {
        if (other === seatIdx) continue;
        for (const opP of allTokens[other]) {
          const opT = getTrackIndex(other, opP);
          if (opT !== null) {
            const dist = (curTrack - opT + 52) % 52;
            if (dist >= 1 && dist <= 6) score += 90;
          }
        }
      }
    }

    // 6. General forward progress preference
    score += next * 2.5 + Math.random() * 5;

    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  }
  return bestIdx;
}

const DIE_PIPS: Record<number, ReadonlyArray<readonly [number, number]>> = {
  1: [[50, 50]],
  2: [[28, 28], [72, 72]],
  3: [[28, 28], [50, 50], [72, 72]],
  4: [[28, 28], [72, 28], [28, 72], [72, 72]],
  5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]],
  6: [[28, 24], [72, 24], [28, 50], [72, 50], [28, 76], [72, 76]],
};

const DieFace: React.FC<{ value: number; rolling: boolean; accent: string }> = ({
  value,
  rolling,
  accent,
}) => (
  <div
    style={{
      position: 'relative',
      width: 52,
      height: 52,
      borderRadius: 12,
      background: 'linear-gradient(155deg, #fffdf6 0%, #f1e4c6 100%)',
      border: `2px solid ${accent}`,
      boxShadow: `0 6px 16px rgba(0, 0, 0, 0.55), 0 0 16px ${accent}55`,
      transform: rolling ? 'rotate(18deg) scale(1.08)' : 'none',
      transition: 'transform 120ms ease',
      flexShrink: 0,
    }}
  >
    {(DIE_PIPS[value] ?? DIE_PIPS[1]).map(([x, y], i) => (
      <span
        key={i}
        style={{
          position: 'absolute',
          left: `${x}%`,
          top: `${y}%`,
          width: 9,
          height: 9,
          borderRadius: '50%',
          transform: 'translate(-50%, -50%)',
          background: value === 6 || value === 1 ? '#dc2626' : '#1e1b2e',
        }}
      />
    ))}
  </div>
);

export const LudoGame: React.FC<GameComponentProps> = ({ seats, onComplete }) => {
  const { pick } = useI18n();

  // Always guarantee 4 seats
  const fourSeats: PartySeat[] = useMemo(() => {
    const base = [...seats];
    while (base.length < 4) {
      const idx = base.length;
      base.push({
        seatIndex: idx,
        name: `AI ${idx + 1}`,
        avatarId: (['gemini', 'chatgpt', 'claude', 'grok'] as const)[idx % 4],
        isAi: true,
      });
    }
    return base.slice(0, 4);
  }, [seats]);

  const [tokens, setTokens] = useState<TokensState>(() => [
    [-1, -1, -1, -1],
    [-1, -1, -1, -1],
    [-1, -1, -1, -1],
    [-1, -1, -1, -1],
  ]);
  const [turn, setTurn] = useState<number>(0);
  const [phase, setPhase] = useState<'roll' | 'move' | 'rolling'>('roll');
  const [dice, setDice] = useState<number>(6);
  const [turnTick, setTurnTick] = useState<number>(0);
  const [winnerSeat, setWinnerSeat] = useState<number | null>(null);
  const [actionLog, setActionLog] = useState<string[]>(() => [
    pick({
      'zh-TW': '✦ 星界飛行棋開局！擲出 6 可起飛並獲得額外擲骰！',
      en: '✦ Astral Ludo begins! Roll a 6 to launch & earn a bonus roll!',
      ja: '✦ ルドー開始！6が出ると出撃＆もう一回振れます！',
    }),
  ]);

  const completedRef = useRef(false);
  const rollIntervalRef = useRef<number | null>(null);
  const passTimerRef = useRef<number | null>(null);
  const performRollRef = useRef<() => void>(() => {});
  const executeMoveRef = useRef<(tokenIdx: number, rolledValue: number) => void>(() => {});
  const diceRef = useRef(dice);
  diceRef.current = dice;
  const turnRef = useRef(turn);
  turnRef.current = turn;

  const sync = useOnlineGameSync({
    gameId: 'ludo',
    onRemoteAction: (payload, env) => {
      if (!sync.isHost) return;
      if (env.seatIndex >= 0 && env.seatIndex !== turnRef.current) return;
      if (payload.kind === 'roll') {
        performRollRef.current();
      } else if (payload.kind === 'move' && typeof payload.tokenIdx === 'number') {
        executeMoveRef.current(payload.tokenIdx, diceRef.current);
      }
    },
    onRemoteBoardSync: (payload) => {
      if (sync.isHost) return;
      if (Array.isArray(payload.tokens)) setTokens(payload.tokens as TokensState);
      if (typeof payload.turn === 'number') setTurn(payload.turn);
      if (payload.phase === 'roll' || payload.phase === 'move' || payload.phase === 'rolling') {
        setPhase(payload.phase);
      }
      if (typeof payload.dice === 'number') setDice(payload.dice);
      if (typeof payload.winnerSeat === 'number' || payload.winnerSeat === null) {
        setWinnerSeat(payload.winnerSeat as number | null);
      }
      if (Array.isArray(payload.actionLog)) setActionLog(payload.actionLog as string[]);
    },
  });

  // Host broadcasts authoritative Ludo state on every state change
  useEffect(() => {
    if (!sync.isOnline || !sync.isHost) return;
    sync.sendGameBoardSync({
      tokens,
      turn,
      phase,
      dice,
      winnerSeat,
      actionLog,
    });
  }, [actionLog, dice, phase, sync, tokens, turn, winnerSeat]);

  // Trigger completion cleanly on Guest when synced winnerSeat arrives
  useEffect(() => {
    if (winnerSeat === null || completedRef.current) return;
    completedRef.current = true;
    const winSeat = fourSeats[winnerSeat];
    const didWin = sync.isOnline ? winnerSeat === sync.mySeatIndex : !winSeat.isAi;
    onComplete({
      outcome: didWin ? 'win' : 'loss',
      winnerSeat,
      winnerName: winSeat.name,
      score: 400,
      summary: {
        'zh-TW': `${winSeat.name} 率先讓 4 枚棋子抵達中央星域獲勝！`,
        en: `${winSeat.name} won Astral Ludo with all 4 tokens home!`,
        ja: `${winSeat.name} が4コマすべてゴールして勝利！`,
      },
    });
  }, [fourSeats, onComplete, sync.isOnline, sync.mySeatIndex, winnerSeat]);

  useEffect(() => {
    return () => {
      if (rollIntervalRef.current !== null) window.clearInterval(rollIntervalRef.current);
      if (passTimerRef.current !== null) window.clearTimeout(passTimerRef.current);
    };
  }, []);

  const activeSeat = fourSeats[turn];
  const gameOver = winnerSeat !== null;

  const pushLog = useCallback((msg: string) => {
    setActionLog((prev) => [msg, ...prev].slice(0, 4));
  }, []);

  const movableIndices = useMemo(() => {
    if (phase !== 'move' || gameOver) return [];
    return getMovableTokenIndices(tokens[turn], dice);
  }, [dice, gameOver, phase, tokens, turn]);

  const executeTokenMove = useCallback(
    (tokenIdx: number, rolledValue: number) => {
      if (gameOver) return;

      const curSeat = fourSeats[turn];
      const nextTokens: TokensState = [
        [...tokens[0]],
        [...tokens[1]],
        [...tokens[2]],
        [...tokens[3]],
      ];
      const curProg = nextTokens[turn][tokenIdx];
      const newProg = curProg === -1 ? 0 : curProg + rolledValue;
      nextTokens[turn][tokenIdx] = newProg;

      let capturedNames: string[] = [];
      const landedTrack = getTrackIndex(turn, newProg);
      if (landedTrack !== null && !SAFE_TRACK_INDICES.has(landedTrack)) {
        for (let other = 0; other < 4; other++) {
          if (other === turn) continue;
          for (let t = 0; t < 4; t++) {
            if (getTrackIndex(other, nextTokens[other][t]) === landedTrack) {
              nextTokens[other][t] = -1;
              capturedNames.push(fourSeats[other].name);
            }
          }
        }
      }

      setTokens(nextTokens);

      if (capturedNames.length > 0 || newProg === 56) {
        parlorAudio.playAlert();
      } else {
        parlorAudio.playWoodPiece();
      }

      // Check victory (all 4 tokens at 56)
      const finishedCount = nextTokens[turn].filter((p) => p === 56).length;
      if (finishedCount === 4) {
        setWinnerSeat(turn);
        pushLog(
          pick({
            'zh-TW': `🏆 ${curSeat.name} 四枚星艦全數歸巢，奪得勝利！`,
            en: `🏆 ${curSeat.name} brought all 4 tokens home to win!`,
            ja: `🏆 ${curSeat.name} の4コマがすべてゴールし勝利！`,
          }),
        );
        if (!completedRef.current) {
          completedRef.current = true;
          const didWin = sync.isOnline ? turn === sync.mySeatIndex : !curSeat.isAi;
          onComplete({
            outcome: didWin ? 'win' : 'loss',
            winnerSeat: turn,
            winnerName: curSeat.name,
            score: 400,
            summary: {
              'zh-TW': `${curSeat.name} 率先讓 4 枚棋子抵達中央星域獲勝！`,
              en: `${curSeat.name} won Astral Ludo with all 4 tokens home!`,
              ja: `${curSeat.name} が4コマすべてゴールして勝利！`,
            },
          });
        }
        return;
      }

      // Action log feedback
      if (curProg === -1) {
        pushLog(
          pick({
            'zh-TW': `✦ ${curSeat.name} 擲出 6 起飛出庫！（再擲一次）`,
            en: `✦ ${curSeat.name} rolled 6 & launched! (Bonus roll!)`,
            ja: `✦ ${curSeat.name} が6で出撃！（ボーナスロール！）`,
          }),
        );
      } else if (capturedNames.length > 0) {
        pushLog(
          pick({
            'zh-TW': `⚡ ${curSeat.name} 擊落了 ${capturedNames[0]} 的棋子送回機庫！`,
            en: `⚡ ${curSeat.name} knocked ${capturedNames[0]} back to hangar!`,
            ja: `⚡ ${curSeat.name} が ${capturedNames[0]} のコマを撃墜！`,
          }),
        );
      } else if (newProg === 56) {
        pushLog(
          pick({
            'zh-TW': `★ ${curSeat.name} 一枚棋子抵達星域終點！（${finishedCount}/4）`,
            en: `★ ${curSeat.name} reached Star Sanctuary! (${finishedCount}/4)`,
            ja: `★ ${curSeat.name} のコマがゴール到達！（${finishedCount}/4）`,
          }),
        );
      } else if (rolledValue === 6) {
        pushLog(
          pick({
            'zh-TW': `✦ ${curSeat.name} 前進 6 步，獲得額外擲骰！`,
            en: `✦ ${curSeat.name} advanced 6 — Bonus roll!`,
            ja: `✦ ${curSeat.name} が6マス前進、もう一回！`,
          }),
        );
      } else {
        pushLog(
          pick({
            'zh-TW': `${curSeat.name} 擲出 ${rolledValue} 並前進。`,
            en: `${curSeat.name} rolled ${rolledValue} and moved.`,
            ja: `${curSeat.name} は ${rolledValue} を出して前進。`,
          }),
        );
      }

      // Bonus roll on 6; otherwise pass turn
      if (rolledValue === 6) {
        setPhase('roll');
        setTurnTick((t) => t + 1);
      } else {
        setTurn((t) => (t + 1) % 4);
        setPhase('roll');
        setTurnTick((t) => t + 1);
      }
    },
    [fourSeats, gameOver, onComplete, pick, pushLog, sync.isOnline, sync.mySeatIndex, tokens, turn],
  );
  executeMoveRef.current = executeTokenMove;

  const handleUserRoll = useCallback(() => {
    if (gameOver || phase !== 'roll') return;
    if (!sync.canControlSeat(turn, activeSeat.isAi)) return;
    if (sync.isOnline && !sync.isHost) {
      parlorAudio.playDiceRoll();
      sync.sendGameAction({ kind: 'roll' });
      return;
    }
    performRollRef.current();
  }, [activeSeat.isAi, gameOver, phase, sync, turn]);

  const handleUserTokenMove = useCallback(
    (tokenIdx: number) => {
      if (gameOver || phase !== 'move') return;
      if (!sync.canControlSeat(turn, activeSeat.isAi)) return;
      if (sync.isOnline && !sync.isHost) {
        parlorAudio.playUiClick();
        sync.sendGameAction({ kind: 'move', tokenIdx });
        return;
      }
      executeTokenMove(tokenIdx, dice);
    },
    [activeSeat.isAi, dice, executeTokenMove, gameOver, phase, sync, turn],
  );

  const performRoll = useCallback(() => {
    if (gameOver || phase !== 'roll') return;
    parlorAudio.playDiceRoll();
    setPhase('rolling');

    const finalRoll = Math.floor(Math.random() * 6) + 1;
    let ticks = 0;
    if (rollIntervalRef.current !== null) window.clearInterval(rollIntervalRef.current);
    rollIntervalRef.current = window.setInterval(() => {
      ticks++;
      setDice(Math.floor(Math.random() * 6) + 1);
      if (ticks >= 5) {
        if (rollIntervalRef.current !== null) {
          window.clearInterval(rollIntervalRef.current);
          rollIntervalRef.current = null;
        }
        setDice(finalRoll);

        const movable = getMovableTokenIndices(tokens[turn], finalRoll);
        if (movable.length === 0) {
          pushLog(
            pick({
              'zh-TW': `${fourSeats[turn].name} 擲出 ${finalRoll}，無棋可動，換下一位。`,
              en: `${fourSeats[turn].name} rolled ${finalRoll} — no legal moves.`,
              ja: `${fourSeats[turn].name} は ${finalRoll}、動かせるコマなし。`,
            }),
          );
          passTimerRef.current = window.setTimeout(() => {
            passTimerRef.current = null;
            setTurn((t) => (t + 1) % 4);
            setPhase('roll');
            setTurnTick((t) => t + 1);
          }, 520);
        } else {
          setPhase('move');
        }
      }
    }, 55);
  }, [fourSeats, gameOver, phase, pick, pushLog, tokens, turn]);
  performRollRef.current = performRoll;

  // AI Turn Controller (Host-only when online; 450ms pacing)
  useEffect(() => {
    if (gameOver || !sync.shouldRunAi(activeSeat.isAi)) return;

    if (phase === 'roll') {
      const timer = window.setTimeout(() => {
        performRoll();
      }, 450);
      return () => window.clearTimeout(timer);
    }

    if (phase === 'move' && movableIndices.length > 0) {
      const timer = window.setTimeout(() => {
        const chosen = chooseLudoAiToken(tokens, turn, dice);
        executeTokenMove(chosen, dice);
      }, 450);
      return () => window.clearTimeout(timer);
    }
  }, [activeSeat.isAi, dice, executeTokenMove, gameOver, movableIndices.length, performRoll, phase, tokens, turn, turnTick]);

  // Build render descriptors for all 16 tokens with clean stacking offset when sharing cells
  const renderedTokens = useMemo(() => {
    interface RawToken {
      seat: number;
      idx: number;
      row: number;
      col: number;
      groupKey: string;
      clickable: boolean;
    }
    const list: RawToken[] = [];
    const groups = new Map<string, RawToken[]>();

    for (let s = 0; s < 4; s++) {
      for (let i = 0; i < 4; i++) {
        const p = tokens[s][i];
        let row = 7;
        let col = 7;
        let groupKey = '';

        if (p === -1) {
          [row, col] = HANGAR_SLOTS[s][i];
          groupKey = `hangar-${s}-${i}`;
        } else if (p <= 50) {
          const trackIdx = (START_TRACK_INDEX[s] + p) % 52;
          [row, col] = TRACK_COORDS[trackIdx];
          groupKey = `track-${trackIdx}`;
        } else if (p <= 55) {
          [row, col] = HOME_COLUMNS[s][p - 51];
          groupKey = `home-${s}-${p - 51}`;
        } else {
          [row, col] = SANCTUARY_POS[s];
          groupKey = `sanct-${s}`;
        }

        const clickable =
          !gameOver &&
          sync.canControlSeat(turn, activeSeat.isAi) &&
          phase === 'move' &&
          s === turn &&
          movableIndices.includes(i);

        const item: RawToken = { seat: s, idx: i, row, col, groupKey, clickable };
        list.push(item);
        const arr = groups.get(groupKey) ?? [];
        arr.push(item);
        groups.set(groupKey, arr);
      }
    }

    const OFFSETS: ReadonlyArray<readonly [number, number]> = [
      [-0.22, -0.22],
      [0.22, -0.22],
      [-0.22, 0.22],
      [0.22, 0.22],
    ];

    return list.map((item) => {
      const group = groups.get(item.groupKey) ?? [item];
      const posInGroup = group.indexOf(item);
      const [dx, dy] = group.length > 1 ? OFFSETS[posInGroup % OFFSETS.length] : [0, 0];
      return {
        ...item,
        cx: ((item.col + 0.5 + dx) / 15) * 100,
        cy: ((item.row + 0.5 + dy) / 15) * 100,
        compact: group.length > 1,
      };
    });
  }, [activeSeat.isAi, gameOver, movableIndices, phase, sync, tokens, turn]);

  // Quick lookup for home column color & safe star track cells
  const cellMetaMap = useMemo(() => {
    const map = new Map<string, { bg: string; isStar?: boolean; isStartSeat?: number }>();
    TRACK_COORDS.forEach(([r, c], idx) => {
      const startSeat = START_TRACK_INDEX.indexOf(idx);
      const isStar = SAFE_TRACK_INDICES.has(idx);
      map.set(`${r},${c}`, {
        bg: startSeat >= 0 ? PLAYER_THEMES[startSeat].main : '#efe4cc',
        isStar,
        isStartSeat: startSeat >= 0 ? startSeat : undefined,
      });
    });
    HOME_COLUMNS.forEach((colCells, seatIdx) => {
      colCells.forEach(([r, c]) => {
        map.set(`${r},${c}`, {
          bg: PLAYER_THEMES[seatIdx].main,
        });
      });
    });
    return map;
  }, []);

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
      <style>{`
        @keyframes pcLudoPulse {
          0%, 100% { box-shadow: 0 0 0 2px #fff8dc, 0 0 14px rgba(250, 227, 170, 0.95); }
          50% { box-shadow: 0 0 0 5px #fde047, 0 0 24px rgba(253, 224, 71, 1); }
        }
      `}</style>

      {/* 4-Seat Status Strip */}
      <div className="pc-status-bar" style={{ maxWidth: 880 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {fourSeats.map((s, idx) => {
            const done = tokens[idx].filter((p) => p === 56).length;
            const theme = PLAYER_THEMES[idx];
            return (
              <div
                key={s.seatIndex}
                style={{
                  borderRadius: 999,
                  padding: 2,
                  border: turn === idx && !gameOver ? `2px solid ${theme.main}` : '2px solid transparent',
                }}
              >
                <AvatarBadge
                  avatarId={s.avatarId}
                  size="sm"
                  active={!gameOver && turn === idx}
                  isAi={s.isAi}
                  label={s.name}
                  sublabel={`★ ${done}/4`}
                />
              </div>
            );
          })}
        </div>

        {/* Dice Control Widget */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <DieFace value={dice} rolling={phase === 'rolling'} accent={PLAYER_THEMES[turn].main} />
          <button
            type="button"
            className="pc-btn pc-btn--gold"
            disabled={gameOver || !sync.canControlSeat(turn, activeSeat.isAi) || phase !== 'roll'}
            onClick={handleUserRoll}
            style={{ minWidth: 112 }}
          >
            <Dices size={16} />
            {phase === 'move' && sync.canControlSeat(turn, activeSeat.isAi)
              ? pick({ 'zh-TW': '請選棋子', en: 'Pick Token', ja: 'コマ選択' })
              : !sync.canControlSeat(turn, activeSeat.isAi)
                ? activeSeat.isAi
                  ? pick({ 'zh-TW': 'AI 回合', en: 'AI Turn', ja: 'AI の番' })
                  : pick({ 'zh-TW': '對手回合', en: 'Waiting…', ja: '待機中…' })
                : pick({ 'zh-TW': '擲骰子', en: 'Roll Die', ja: 'サイコロ' })}
          </button>
        </div>
      </div>

      {/* Main Content: Board + Compact Action Log */}
      <div
        style={{
          width: '100%',
          maxWidth: 880,
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'center',
          alignItems: 'flex-start',
          gap: 14,
        }}
      >
        {/* 15x15 Luxury Cross-Shaped Ludo Board */}
        <div
          className="pc-panel"
          style={{
            padding: 12,
            width: 'min(100%, 540px)',
            backgroundColor: '#101528',
            backgroundImage:
              'linear-gradient(155deg, rgba(22, 34, 52, 0.72) 0%, rgba(12, 16, 32, 0.88) 100%), var(--pc-tex-cyber-grid)',
            backgroundSize: 'cover, 280px 280px',
            border: '2px solid var(--pc-gold-border-strong)',
            boxShadow: '0 20px 48px rgba(0, 0, 0, 0.75), 0 0 22px rgba(0, 245, 255, 0.14)',
          }}
        >
          <div
            style={{
              position: 'relative',
              width: '100%',
              aspectRatio: '1 / 1',
              borderRadius: 10,
              overflow: 'hidden',
              backgroundColor: '#0a2e30',
              backgroundImage:
                'radial-gradient(circle at 50% 50%, rgba(14, 71, 66, 0.34) 0%, rgba(7, 22, 32, 0.68) 100%), var(--pc-tex-mahjong-mat)',
              backgroundSize: 'cover, 300px 300px',
              border: '2px solid rgba(226, 194, 125, 0.65)',
              userSelect: 'none',
            }}
          >
            {/* Base 15x15 Grid for Track & Home Columns */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(15, 1fr)',
                gridTemplateRows: 'repeat(15, 1fr)',
                width: '100%',
                height: '100%',
              }}
            >
              {Array.from({ length: 15 }, (_, r) =>
                Array.from({ length: 15 }, (_, c) => {
                  const meta = cellMetaMap.get(`${r},${c}`);
                  if (!meta) {
                    return <div key={`${r}-${c}`} />;
                  }
                  return (
                    <div
                      key={`${r}-${c}`}
                      style={{
                        background: meta.bg,
                        border: '0.5px solid rgba(28, 18, 44, 0.45)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '0.72rem',
                        fontWeight: 900,
                        color: meta.isStartSeat !== undefined ? '#fffdf7' : '#854d0e',
                      }}
                    >
                      {meta.isStar ? '★' : ''}
                    </div>
                  );
                }),
              )}
            </div>

            {/* 4 Corner Hangars */}
            {[
              { seat: 1, top: '0%', left: '0%' },
              { seat: 2, top: '0%', left: '60%' },
              { seat: 0, top: '60%', left: '0%' },
              { seat: 3, top: '60%', left: '60%' },
            ].map(({ seat, top, left }) => {
              const theme = PLAYER_THEMES[seat];
              const isCurrent = !gameOver && turn === seat;
              return (
                <div
                  key={seat}
                  style={{
                    position: 'absolute',
                    top,
                    left,
                    width: '40%',
                    height: '40%',
                    backgroundColor: theme.dark,
                    backgroundImage: `linear-gradient(145deg, ${theme.dark}cc 0%, rgba(18, 11, 34, 0.88) 100%), var(--pc-tex-cyber-grid)`,
                    backgroundSize: 'cover, 200px 200px',
                    border: isCurrent
                      ? `3px solid ${theme.light}`
                      : `2px solid ${theme.main}aa`,
                    boxShadow: isCurrent ? `inset 0 0 24px ${theme.main}66` : undefined,
                    padding: '9%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <div
                    style={{
                      width: '100%',
                      height: '100%',
                      borderRadius: 12,
                      background: 'rgba(11, 8, 22, 0.72)',
                      border: `1.5px solid ${theme.main}88`,
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gridTemplateRows: '1fr 1fr',
                      placeItems: 'center',
                    }}
                  >
                    {[0, 1, 2, 3].map((slot) => (
                      <span
                        key={slot}
                        style={{
                          width: '54%',
                          height: '54%',
                          borderRadius: '50%',
                          background: theme.soft,
                          border: `1.5px dashed ${theme.main}`,
                        }}
                      />
                    ))}
                  </div>
                </div>
              );
            })}

            {/* Central 3x3 Star Sanctuary */}
            <svg
              viewBox="0 0 100 100"
              style={{
                position: 'absolute',
                top: '40%',
                left: '40%',
                width: '20%',
                height: '20%',
                border: '1.5px solid var(--pc-gold-bright)',
                pointerEvents: 'none',
              }}
            >
              {/* Bottom triangle -> Seat 0 (Ruby) */}
              <polygon points="0,100 100,100 50,50" fill={PLAYER_THEMES[0].main} />
              {/* Left triangle -> Seat 1 (Sapphire) */}
              <polygon points="0,0 0,100 50,50" fill={PLAYER_THEMES[1].main} />
              {/* Top triangle -> Seat 2 (Gold) */}
              <polygon points="0,0 100,0 50,50" fill={PLAYER_THEMES[2].main} />
              {/* Right triangle -> Seat 3 (Emerald) */}
              <polygon points="100,0 100,100 50,50" fill={PLAYER_THEMES[3].main} />
              <circle cx="50" cy="50" r="19" fill="#160f2c" stroke="#fae3aa" strokeWidth="2.5" />
              <text
                x="50"
                y="56"
                textAnchor="middle"
                fill="#fae3aa"
                fontSize="20"
                fontWeight="900"
              >
                ✦
              </text>
            </svg>

            {/* 16 Interactive Tokens Overlay */}
            {renderedTokens.map((tok) => {
              const theme = PLAYER_THEMES[tok.seat];
              return (
                <button
                  key={`${tok.seat}-${tok.idx}`}
                  type="button"
                  disabled={!tok.clickable}
                  onClick={() => tok.clickable && handleUserTokenMove(tok.idx)}
                  aria-label={`${fourSeats[tok.seat].name} token ${tok.idx + 1}`}
                  style={{
                    position: 'absolute',
                    left: `${tok.cx}%`,
                    top: `${tok.cy}%`,
                    width: tok.compact ? '4.7%' : '5.9%',
                    height: tok.compact ? '4.7%' : '5.9%',
                    transform: 'translate(-50%, -50%)',
                    borderRadius: '50%',
                    background: `radial-gradient(circle at 32% 28%, ${theme.light} 0%, ${theme.main} 55%, ${theme.dark} 100%)`,
                    border: tok.clickable ? '2px solid #fff8dc' : '1.5px solid #fffdf7',
                    boxShadow: '0 3px 6px rgba(0, 0, 0, 0.72)',
                    animation: tok.clickable ? 'pcLudoPulse 0.9s ease-in-out infinite' : undefined,
                    zIndex: tok.clickable ? 25 : 10 + tok.seat,
                    cursor: tok.clickable ? 'pointer' : 'default',
                    transition: 'left 240ms ease, top 240ms ease',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: 0,
                    fontSize: '0.56rem',
                    fontWeight: 900,
                    color: '#ffffff',
                  }}
                >
                  {tok.idx + 1}
                </button>
              );
            })}
          </div>
        </div>

        {/* Turn Indicator & Live Action Log */}
        <div
          className="pc-panel"
          style={{
            width: 'min(100%, 290px)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '0.84rem', fontWeight: 800, color: 'var(--pc-gold-bright)' }}>
              ✦ {pick({ 'zh-TW': '戰況動態', en: 'Match Feed', ja: '対局ログ' })}
            </span>
            <span
              style={{
                width: 11,
                height: 11,
                borderRadius: '50%',
                background: PLAYER_THEMES[turn].main,
                boxShadow: `0 0 10px ${PLAYER_THEMES[turn].main}`,
              }}
            />
          </div>

          <div
            style={{
              padding: '8px 10px',
              borderRadius: 10,
              background: PLAYER_THEMES[turn].soft,
              border: `1px solid ${PLAYER_THEMES[turn].main}`,
              fontSize: '0.8rem',
              fontWeight: 700,
              color: 'var(--pc-ivory)',
            }}
          >
            {gameOver
              ? pick({
                  'zh-TW': `🏆 ${fourSeats[winnerSeat!].name} 獲勝！`,
                  en: `🏆 ${fourSeats[winnerSeat!].name} Wins!`,
                  ja: `🏆 ${fourSeats[winnerSeat!].name} の勝利！`,
                })
              : phase === 'move' && !activeSeat.isAi
                ? pick({
                    'zh-TW': `${activeSeat.name} 擲出 ${dice}！請點擊閃耀的棋子移動。`,
                    en: `${activeSeat.name} rolled ${dice}! Click a glowing token to move.`,
                    ja: `${activeSeat.name} は ${dice}！光るコマをクリックして移動。`,
                  })
                : pick({
                    'zh-TW': `輪到 ${activeSeat.name} 擲骰`,
                    en: `${activeSeat.name}'s Turn to Roll`,
                    ja: `${activeSeat.name} の番`,
                  })}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {actionLog.map((entry, idx) => (
              <div
                key={idx}
                style={{
                  fontSize: '0.76rem',
                  lineHeight: 1.4,
                  color: idx === 0 ? 'var(--pc-ivory)' : 'var(--pc-ivory-muted)',
                  opacity: idx === 0 ? 1 : 0.78,
                  paddingBottom: 5,
                  borderBottom: '1px solid rgba(226, 194, 125, 0.14)',
                }}
              >
                {entry}
              </div>
            ))}
          </div>

          <div style={{ fontSize: '0.72rem', color: 'var(--pc-ivory-dim)', lineHeight: 1.45 }}>
            {pick({
              'zh-TW': '★ 帶星號格為安全格不會被擊落；擲出 6 可出庫並再擲一次！',
              en: '★ Star cells are safe from capture. Roll 6 to launch & roll again!',
              ja: '★ 星マスは安全地帯。6で出撃＆ボーナスロール！',
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
