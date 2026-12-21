import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AvatarBadge } from '../../components/AvatarBadge';
import { useI18n } from '../../i18n/I18nContext';
import { parlorAudio } from '../../systems/audio';
import { useOnlineGameSync } from '../../systems/multiplayer';
import type { GameComponentProps } from '../../types/classics';

const SIZE = 8;
type Disc = 0 | 1 | 2; // 0 empty, 1 Black (seat 0), 2 White (seat 1)

const DIRS: ReadonlyArray<readonly [number, number]> = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, -1],
  [0, 1],
  [1, -1],
  [1, 0],
  [1, 1],
];

// Positional weight matrix (corners high, X-squares & C-squares penalized when corner empty)
const BASE_WEIGHTS: ReadonlyArray<ReadonlyArray<number>> = [
  [120, -25, 20, 8, 8, 20, -25, 120],
  [-25, -45, -4, -2, -2, -4, -45, -25],
  [20, -4, 14, 4, 4, 14, -4, 20],
  [8, -2, 4, 2, 2, 4, -2, 8],
  [8, -2, 4, 2, 2, 4, -2, 8],
  [20, -4, 14, 4, 4, 14, -4, 20],
  [-25, -45, -4, -2, -2, -4, -45, -25],
  [120, -25, 20, 8, 8, 20, -25, 120],
];

const CORNERS: ReadonlyArray<{ r: number; c: number; adj: ReadonlyArray<readonly [number, number]> }> = [
  { r: 0, c: 0, adj: [[0, 1], [1, 0], [1, 1]] },
  { r: 0, c: 7, adj: [[0, 6], [1, 7], [1, 6]] },
  { r: 7, c: 0, adj: [[6, 0], [7, 1], [6, 1]] },
  { r: 7, c: 7, adj: [[6, 7], [7, 6], [6, 6]] },
];

function createInitialBoard(): Disc[][] {
  const b: Disc[][] = Array.from({ length: SIZE }, () => Array<Disc>(SIZE).fill(0));
  b[3][3] = 2;
  b[3][4] = 1;
  b[4][3] = 1;
  b[4][4] = 2;
  return b;
}

function cloneBoard(board: Disc[][]): Disc[][] {
  return board.map((row) => [...row]);
}

function getFlips(board: Disc[][], r: number, c: number, player: 1 | 2): [number, number][] {
  if (board[r][c] !== 0) return [];
  const opp: 1 | 2 = player === 1 ? 2 : 1;
  const flips: [number, number][] = [];

  for (const [dr, dc] of DIRS) {
    const line: [number, number][] = [];
    let nr = r + dr;
    let nc = c + dc;
    while (nr >= 0 && nr < SIZE && nc >= 0 && nc < SIZE && board[nr][nc] === opp) {
      line.push([nr, nc]);
      nr += dr;
      nc += dc;
    }
    if (line.length > 0 && nr >= 0 && nr < SIZE && nc >= 0 && nc < SIZE && board[nr][nc] === player) {
      for (const p of line) flips.push(p);
    }
  }
  return flips;
}

function getLegalMoves(board: Disc[][], player: 1 | 2): Map<string, [number, number][]> {
  const map = new Map<string, [number, number][]>();
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if (board[r][c] === 0) {
        const flips = getFlips(board, r, c, player);
        if (flips.length > 0) {
          map.set(`${r},${c}`, flips);
        }
      }
    }
  }
  return map;
}

function applyMove(board: Disc[][], r: number, c: number, player: 1 | 2, flips: [number, number][]): Disc[][] {
  const next = cloneBoard(board);
  next[r][c] = player;
  for (const [fr, fc] of flips) {
    next[fr][fc] = player;
  }
  return next;
}

function countDiscs(board: Disc[][]): { black: number; white: number; empty: number } {
  let black = 0;
  let white = 0;
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if (board[r][c] === 1) black++;
      else if (board[r][c] === 2) white++;
    }
  }
  return { black, white, empty: SIZE * SIZE - black - white };
}

function evaluateReversi(board: Disc[][], aiPlayer: 1 | 2): number {
  const opp: 1 | 2 = aiPlayer === 1 ? 2 : 1;
  const counts = countDiscs(board);
  const myDiscs = aiPlayer === 1 ? counts.black : counts.white;
  const oppDiscs = aiPlayer === 1 ? counts.white : counts.black;

  // Endgame exact parity focus
  if (counts.empty === 0) {
    if (myDiscs > oppDiscs) return 10_000 + (myDiscs - oppDiscs);
    if (myDiscs < oppDiscs) return -10_000 + (myDiscs - oppDiscs);
    return 0;
  }

  let positional = 0;
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      const v = board[r][c];
      if (v === aiPlayer) positional += BASE_WEIGHTS[r][c];
      else if (v === opp) positional -= BASE_WEIGHTS[r][c];
    }
  }

  // Neutralize X/C square penalty once the adjacent corner is owned!
  for (const corner of CORNERS) {
    const owner = board[corner.r][corner.c];
    if (owner !== 0) {
      for (const [ar, ac] of corner.adj) {
        const av = board[ar][ac];
        if (av === owner) {
          const bonus = 40;
          positional += owner === aiPlayer ? bonus : -bonus;
        }
      }
    }
  }

  const myMob = getLegalMoves(board, aiPlayer).size;
  const oppMob = getLegalMoves(board, opp).size;
  const mobility = (myMob - oppMob) * 14;

  const discWeight = counts.empty <= 14 ? 8 : 1;
  return positional + mobility + (myDiscs - oppDiscs) * discWeight;
}

function alphaBetaReversi(
  board: Disc[][],
  depth: number,
  alpha: number,
  beta: number,
  currentPlayer: 1 | 2,
  aiPlayer: 1 | 2,
): number {
  const opp: 1 | 2 = currentPlayer === 1 ? 2 : 1;
  const moves = getLegalMoves(board, currentPlayer);

  if (depth === 0) {
    return evaluateReversi(board, aiPlayer);
  }

  if (moves.size === 0) {
    const oppMoves = getLegalMoves(board, opp);
    if (oppMoves.size === 0) {
      return evaluateReversi(board, aiPlayer);
    }
    return alphaBetaReversi(board, depth - 1, alpha, beta, opp, aiPlayer);
  }

  const maximizing = currentPlayer === aiPlayer;
  let best = maximizing ? -Infinity : Infinity;

  for (const [key, flips] of moves) {
    const [rStr, cStr] = key.split(',');
    const next = applyMove(board, Number(rStr), Number(cStr), currentPlayer, flips);
    const val = alphaBetaReversi(next, depth - 1, alpha, beta, opp, aiPlayer);
    if (maximizing) {
      if (val > best) best = val;
      if (best > alpha) alpha = best;
      if (beta <= alpha) break;
    } else {
      if (val < best) best = val;
      if (best < beta) beta = best;
      if (beta <= alpha) break;
    }
  }
  return best;
}

function chooseReversiMove(board: Disc[][], aiPlayer: 1 | 2): { r: number; c: number; flips: [number, number][] } | null {
  const moves = getLegalMoves(board, aiPlayer);
  if (moves.size === 0) return null;

  const opp: 1 | 2 = aiPlayer === 1 ? 2 : 1;
  const { empty } = countDiscs(board);
  const searchDepth = empty <= 12 ? 4 : 3;

  let bestMove: { r: number; c: number; flips: [number, number][] } | null = null;
  let bestScore = -Infinity;

  // Order corners first for better alpha-beta pruning
  const ordered = Array.from(moves.entries()).sort(([ka], [kb]) => {
    const [ra, ca] = ka.split(',').map(Number);
    const [rb, cb] = kb.split(',').map(Number);
    return BASE_WEIGHTS[rb][cb] - BASE_WEIGHTS[ra][ca];
  });

  for (const [key, flips] of ordered) {
    const [r, c] = key.split(',').map(Number);
    const next = applyMove(board, r, c, aiPlayer, flips);
    const score =
      alphaBetaReversi(next, searchDepth - 1, -Infinity, Infinity, opp, aiPlayer) + Math.random() * 2;
    if (score > bestScore) {
      bestScore = score;
      bestMove = { r, c, flips };
    }
  }
  return bestMove;
}

export const ReversiGame: React.FC<GameComponentProps> = ({ seats, onComplete }) => {
  const { pick } = useI18n();
  const [board, setBoard] = useState<Disc[][]>(() => createInitialBoard());
  const [turn, setTurn] = useState<0 | 1>(0); // 0 = Black, 1 = White
  const [lastPlaced, setLastPlaced] = useState<string | null>(null);
  const [flippedSet, setFlippedSet] = useState<Set<string>>(() => new Set());
  const [flipSeq, setFlipSeq] = useState(0);
  const [skipNotice, setSkipNotice] = useState<string | null>(null);
  const [gameOver, setGameOver] = useState(false);
  const [aiThinking, setAiThinking] = useState(false);

  const completedRef = useRef(false);
  const commitMoveRef = useRef<(r: number, c: number, flips: [number, number][], isRemote?: boolean) => void>(() => {});
  const boardRef = useRef(board);
  boardRef.current = board;
  const activeDiscRef = useRef<1 | 2>(1);

  const sync = useOnlineGameSync({
    gameId: 'reversi',
    onRemoteAction: (payload) => {
      if (payload.kind === 'move' && typeof payload.row === 'number' && typeof payload.col === 'number') {
        const flips = getFlips(boardRef.current, payload.row, payload.col, activeDiscRef.current);
        if (flips.length > 0) {
          commitMoveRef.current(payload.row, payload.col, flips, true);
        }
      }
    },
    onRemoteBoardSync: (payload) => {
      if (Array.isArray(payload.board)) {
        setBoard(payload.board as Disc[][]);
        if (payload.turn === 0 || payload.turn === 1) setTurn(payload.turn);
        if (typeof payload.lastPlaced === 'string' || payload.lastPlaced === null) {
          setLastPlaced(payload.lastPlaced as string | null);
        }
        if (Array.isArray(payload.flipped)) {
          setFlippedSet(new Set(payload.flipped as string[]));
          setFlipSeq((s) => s + 1);
        }
        if (typeof payload.gameOver === 'boolean') setGameOver(payload.gameOver);
      }
    },
  });

  const seat0 = seats[0];
  const seat1 = seats[1] ?? seats[0];
  const activeSeat = turn === 0 ? seat0 : seat1;
  const activeDisc: 1 | 2 = turn === 0 ? 1 : 2;
  activeDiscRef.current = activeDisc;
  const canInteract = !gameOver && sync.canControlSeat(turn, activeSeat.isAi);

  const counts = useMemo(() => countDiscs(board), [board]);
  const legalMoves = useMemo(() => (gameOver ? new Map() : getLegalMoves(board, activeDisc)), [activeDisc, board, gameOver]);

  const finishGame = useCallback(
    (finalBoard: Disc[][]) => {
      setGameOver(true);
      if (completedRef.current) return;
      completedRef.current = true;
      const c = countDiscs(finalBoard);
      if (c.black === c.white) {
        onComplete({
          outcome: 'draw',
          score: c.black,
          summary: {
            'zh-TW': `雙方各得 ${c.black} 子，平手！`,
            en: `Tied at ${c.black}–${c.white} — Draw!`,
            ja: `${c.black}対${c.white}で引き分け！`,
          },
        });
      } else {
        const winnerSeat = c.black > c.white ? 0 : 1;
        const winner = winnerSeat === 0 ? seat0 : seat1;
        const didWin = sync.isOnline ? winnerSeat === sync.mySeatIndex : !winner.isAi;
        onComplete({
          outcome: didWin ? 'win' : 'loss',
          winnerSeat,
          winnerName: winner.name,
          score: Math.max(c.black, c.white),
          summary: {
            'zh-TW': `${winner.name} 以 ${Math.max(c.black, c.white)} : ${Math.min(c.black, c.white)} 勝出！`,
            en: `${winner.name} wins ${Math.max(c.black, c.white)}–${Math.min(c.black, c.white)}!`,
            ja: `${winner.name} が ${Math.max(c.black, c.white)}対${Math.min(c.black, c.white)} で勝利！`,
          },
        });
      }
    },
    [onComplete, seat0, seat1],
  );

  const commitMove = useCallback(
    (r: number, c: number, flips: [number, number][], isRemote = false) => {
      if (gameOver) return;
      const nextBoard = applyMove(board, r, c, activeDisc, flips);
      const placedKey = `${r},${c}`;
      const flipKeys = flips.map(([fr, fc]) => `${fr},${fc}`);
      parlorAudio.playWoodPiece();

      setBoard(nextBoard);
      setLastPlaced(placedKey);
      setFlippedSet(new Set(flipKeys));
      setFlipSeq((s) => s + 1);
      setSkipNotice(null);

      const nextTurn: 0 | 1 = turn === 0 ? 1 : 0;
      const nextDisc: 1 | 2 = nextTurn === 0 ? 1 : 2;
      const nextMoves = getLegalMoves(nextBoard, nextDisc);
      const sameMoves = nextMoves.size === 0 ? getLegalMoves(nextBoard, activeDisc) : new Map();
      const willEnd = nextMoves.size === 0 && sameMoves.size === 0;
      const resolvedTurn: 0 | 1 = nextMoves.size > 0 ? nextTurn : turn;

      if (sync.isOnline) {
        if (!isRemote) {
          sync.sendGameAction({ kind: 'move', row: r, col: c });
        }
        if (sync.isHost) {
          sync.sendGameBoardSync({
            board: nextBoard,
            turn: resolvedTurn,
            lastPlaced: placedKey,
            flipped: flipKeys,
            gameOver: willEnd,
          });
        }
      }

      if (nextMoves.size > 0) {
        setTurn(nextTurn);
        return;
      }

      // Opponent has no moves — check if current player still has moves
      if (sameMoves.size > 0) {
        const skippedSeat = nextTurn === 0 ? seat0 : seat1;
        setSkipNotice(
          pick({
            'zh-TW': `${skippedSeat.name} 無合法落點，自動跳過回合！`,
            en: `${skippedSeat.name} has no legal moves — turn skipped!`,
            ja: `${skippedSeat.name} は打てる場所がないためパス！`,
          }),
        );
        // Keep current turn
        return;
      }

      // Neither player can move -> end match
      finishGame(nextBoard);
    },
    [activeDisc, board, finishGame, gameOver, pick, seat0, seat1, sync, turn],
  );
  commitMoveRef.current = commitMove;

  // AI Turn Effect (Host-only when online)
  useEffect(() => {
    if (gameOver || !sync.shouldRunAi(activeSeat?.isAi ?? false)) {
      setAiThinking(false);
      return;
    }
    setAiThinking(true);
    const timer = window.setTimeout(() => {
      const move = chooseReversiMove(board, activeDisc);
      setAiThinking(false);
      if (move) {
        commitMove(move.r, move.c, move.flips);
      } else {
        finishGame(board);
      }
    }, 420);

    return () => window.clearTimeout(timer);
  }, [activeDisc, activeSeat?.isAi, board, commitMove, finishGame, flipSeq, gameOver, sync, turn]);

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
      <style>{`
        @keyframes pcReversiFlip {
          0% { transform: scaleX(1) scale(1); }
          45% { transform: scaleX(0.08) scale(1.12); }
          100% { transform: scaleX(1) scale(1); }
        }
        @keyframes pcReversiPulse {
          0%, 100% { transform: scale(0.85); opacity: 0.55; }
          50% { transform: scale(1.12); opacity: 0.95; }
        }
      `}</style>

      {/* Status & Live Score Bar */}
      <div className="pc-status-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <AvatarBadge
            avatarId={seat0.avatarId}
            size="sm"
            active={!gameOver && turn === 0}
            isAi={seat0.isAi}
            label={seat0.name}
            sublabel={`● ${counts.black}`}
          />
          <span className="pc-tabular" style={{ color: 'var(--pc-gold-bright)', fontSize: '1.05rem', fontWeight: 900 }}>
            {counts.black} : {counts.white}
          </span>
          <AvatarBadge
            avatarId={seat1.avatarId}
            size="sm"
            active={!gameOver && turn === 1}
            isAi={seat1.isAi}
            label={seat1.name}
            sublabel={`○ ${counts.white}`}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ color: 'var(--pc-gold-bright)', fontSize: '0.86rem' }}>
            {gameOver
              ? pick({ 'zh-TW': '✦ 對局結束', en: '✦ Match Over', ja: '✦ 対局終了' })
              : aiThinking
                ? pick({
                    'zh-TW': `${activeSeat.name} 推演翻轉中…`,
                    en: `${activeSeat.name} is calculating…`,
                    ja: `${activeSeat.name} が思考中…`,
                  })
                : pick({
                    'zh-TW': `輪到 ${activeSeat.name}（${turn === 0 ? '黑棋' : '白棋'} · ${legalMoves.size} 步可選）`,
                    en: `${activeSeat.name}'s Turn (${turn === 0 ? 'Black' : 'White'} · ${legalMoves.size} moves)`,
                    ja: `${activeSeat.name} の番（${turn === 0 ? '黒' : '白'} · ${legalMoves.size} 手）`,
                  })}
          </span>
        </div>
      </div>

      {skipNotice && (
        <div
          className="pc-panel"
          style={{
            padding: '7px 16px',
            borderColor: 'var(--pc-gold-bright)',
            color: 'var(--pc-gold-bright)',
            fontSize: '0.84rem',
            fontWeight: 700,
          }}
        >
          ✦ {skipNotice}
        </div>
      )}

      {/* 8x8 Luxury Emerald Felt & Wood Frame Board */}
      <div
        className="pc-panel"
        style={{
          padding: 14,
          width: 'min(100%, 520px)',
          backgroundColor: '#2d181e',
          backgroundImage:
            'linear-gradient(155deg, rgba(64, 34, 24, 0.72) 0%, rgba(28, 14, 18, 0.86) 100%), var(--pc-tex-board-wood)',
          backgroundSize: 'cover, 280px 280px',
          border: '2px solid var(--pc-gold-border-strong)',
          boxShadow:
            '0 20px 46px rgba(0, 0, 0, 0.72), 0 0 22px rgba(0, 245, 255, 0.16), inset 0 1px 0 rgba(250, 227, 170, 0.32)',
        }}
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(8, 1fr)',
            gap: 3,
            padding: 6,
            borderRadius: 10,
            backgroundColor: '#0c4a3b',
            backgroundImage:
              'radial-gradient(ellipse at 50% 45%, rgba(16, 108, 86, 0.22) 0%, rgba(5, 34, 27, 0.45) 100%), var(--pc-tex-billiards-felt)',
            backgroundSize: 'cover, 320px 320px',
            border: '2px solid rgba(226, 194, 125, 0.72)',
            boxShadow: 'inset 0 0 24px rgba(0, 0, 0, 0.52), 0 0 12px rgba(0, 245, 255, 0.14)',
            aspectRatio: '1 / 1',
          }}
        >
          {board.map((row, r) =>
            row.map((cell, c) => {
              const key = `${r},${c}`;
              const flips = legalMoves.get(key) as [number, number][] | undefined;
              const canClick = canInteract && Boolean(flips);
              const isFlipped = flippedSet.has(key);
              const isLast = lastPlaced === key;
              const isCorner = (r === 0 || r === 7) && (c === 0 || c === 7);

              return (
                <button
                  key={key}
                  type="button"
                  disabled={!canClick}
                  onClick={() => flips && commitMove(r, c, flips)}
                  aria-label={`Row ${r + 1} Column ${c + 1}`}
                  style={{
                    position: 'relative',
                    width: '100%',
                    height: '100%',
                    borderRadius: 5,
                    background: isCorner
                      ? 'radial-gradient(circle at 35% 35%, rgba(34, 152, 124, 0.32) 0%, rgba(9, 46, 38, 0.36) 100%)'
                      : 'radial-gradient(circle at 35% 35%, rgba(18, 96, 78, 0.22) 0%, rgba(7, 38, 30, 0.38) 100%)',
                    border: '1px solid rgba(226, 194, 125, 0.36)',
                    boxShadow: isLast
                      ? 'inset 0 0 0 2px rgba(250, 227, 170, 0.92), 0 0 10px rgba(0, 245, 255, 0.22)'
                      : 'inset 0 1px 4px rgba(0, 0, 0, 0.42)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: canClick ? 'pointer' : 'default',
                    padding: 0,
                  }}
                >
                  {cell !== 0 && (
                    <span
                      key={isFlipped ? `${key}-${flipSeq}` : key}
                      style={{
                        width: '78%',
                        height: '78%',
                        borderRadius: '50%',
                        background:
                          cell === 1
                            ? 'radial-gradient(circle at 32% 28%, #4d556b 0%, #151824 52%, #07080e 100%)'
                            : 'radial-gradient(circle at 32% 28%, #ffffff 0%, #f5eedf 56%, #c6b79a 100%)',
                        border:
                          cell === 1
                            ? '1.5px solid rgba(226, 194, 125, 0.25)'
                            : '1.5px solid rgba(255, 255, 255, 0.85)',
                        boxShadow: '0 4px 8px rgba(0, 0, 0, 0.52)',
                        animation: isFlipped ? 'pcReversiFlip 340ms ease' : undefined,
                      }}
                    />
                  )}

                  {canClick && flips && (
                    <span
                      style={{
                        width: '32%',
                        height: '32%',
                        borderRadius: '50%',
                        background: 'rgba(250, 227, 170, 0.78)',
                        boxShadow: '0 0 12px rgba(250, 227, 170, 0.85)',
                        animation: 'pcReversiPulse 1.5s ease-in-out infinite',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '0.62rem',
                        fontWeight: 900,
                        color: '#191024',
                      }}
                      title={`+${flips.length}`}
                    />
                  )}
                </button>
              );
            }),
          )}
        </div>
      </div>
    </div>
  );
};
