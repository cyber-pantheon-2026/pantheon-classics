import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Undo2 } from 'lucide-react';
import { AvatarBadge } from '../../components/AvatarBadge';
import { useI18n } from '../../i18n/I18nContext';
import { parlorAudio } from '../../systems/audio';
import { useOnlineGameSync } from '../../systems/multiplayer';
import type { GameComponentProps } from '../../types/classics';

const SIZE = 15;
const STAR_POINTS: ReadonlyArray<readonly [number, number]> = [
  [3, 3],
  [3, 7],
  [3, 11],
  [7, 3],
  [7, 7],
  [7, 11],
  [11, 3],
  [11, 7],
  [11, 11],
];

const DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1],
];

type CellValue = 0 | 1 | 2; // 0 empty, 1 Black (seat 0), 2 White (seat 1)

interface MoveRecord {
  r: number;
  c: number;
  stone: 1 | 2;
}

function createEmptyBoard(): CellValue[][] {
  return Array.from({ length: SIZE }, () => Array<CellValue>(SIZE).fill(0));
}

function cloneBoard(board: CellValue[][]): CellValue[][] {
  return board.map((row) => [...row]);
}

function inBounds(r: number, c: number): boolean {
  return r >= 0 && r < SIZE && c >= 0 && c < SIZE;
}

function findWinLine(board: CellValue[][], r: number, c: number, stone: 1 | 2): [number, number][] | null {
  for (const [dr, dc] of DIRS) {
    const line: [number, number][] = [[r, c]];
    for (let step = 1; step < 5; step++) {
      const nr = r + dr * step;
      const nc = c + dc * step;
      if (inBounds(nr, nc) && board[nr][nc] === stone) line.push([nr, nc]);
      else break;
    }
    for (let step = 1; step < 5; step++) {
      const nr = r - dr * step;
      const nc = c - dc * step;
      if (inBounds(nr, nc) && board[nr][nc] === stone) line.unshift([nr, nc]);
      else break;
    }
    if (line.length >= 5) return line.slice(0, 5);
  }
  return null;
}

/**
 * Evaluate tactical pattern strength if `stone` is placed at (r, c).
 * Evaluates contiguous runs AND 1-gap split threats (e.g. X_XXX, XX_XX, X_XX).
 */
function evaluatePoint(board: CellValue[][], r: number, c: number, stone: 1 | 2): number {
  let total = 0;
  let liveThrees = 0;
  let deadFours = 0;
  let liveFours = 0;

  for (const [dr, dc] of DIRS) {
    // Count contiguous stones in both directions + check 1-gap extension
    let posCount = 0;
    let posGapCount = 0;
    let posOpen = false;
    let posGapOpen = false;

    let nr = r + dr;
    let nc = c + dc;
    while (inBounds(nr, nc) && board[nr][nc] === stone) {
      posCount++;
      nr += dr;
      nc += dc;
    }
    if (inBounds(nr, nc) && board[nr][nc] === 0) {
      posOpen = true;
      let gr = nr + dr;
      let gc = nc + dc;
      while (inBounds(gr, gc) && board[gr][gc] === stone) {
        posGapCount++;
        gr += dr;
        gc += dc;
      }
      if (inBounds(gr, gc) && board[gr][gc] === 0) {
        posGapOpen = true;
      }
    }

    let negCount = 0;
    let negGapCount = 0;
    let negOpen = false;
    let negGapOpen = false;

    nr = r - dr;
    nc = c - dc;
    while (inBounds(nr, nc) && board[nr][nc] === stone) {
      negCount++;
      nr -= dr;
      nc -= dc;
    }
    if (inBounds(nr, nc) && board[nr][nc] === 0) {
      negOpen = true;
      let gr = nr - dr;
      let gc = nc - dc;
      while (inBounds(gr, gc) && board[gr][gc] === stone) {
        negGapCount++;
        gr -= dr;
        gc -= dc;
      }
      if (inBounds(gr, gc) && board[gr][gc] === 0) {
        negGapOpen = true;
      }
    }

    const run = 1 + posCount + negCount;
    const openEnds = (posOpen ? 1 : 0) + (negOpen ? 1 : 0);

    if (run >= 5) {
      return 10_000_000;
    }

    if (run === 4) {
      if (openEnds === 2) {
        liveFours++;
        total += 450_000;
      } else if (openEnds === 1) {
        deadFours++;
        total += 55_000;
      }
    } else if (run === 3) {
      if (openEnds === 2) {
        liveThrees++;
        total += 14_000;
      } else if (openEnds === 1) {
        total += 1_400;
      }
    } else if (run === 2) {
      if (openEnds === 2) total += 750;
      else if (openEnds === 1) total += 110;
    } else if (run === 1 && openEnds === 2) {
      total += 35;
    }

    // Check split-4 (e.g. XXX_X or XX_XX) & split live-3 (X_XX)
    if (posGapCount > 0) {
      const splitLen = run + posGapCount;
      if (splitLen >= 4) {
        deadFours++;
        total += 48_000;
      } else if (splitLen === 3 && negOpen && posGapOpen) {
        liveThrees++;
        total += 9_500;
      } else if (splitLen === 2 && negOpen && posGapOpen) {
        total += 320;
      }
    }
    if (negGapCount > 0) {
      const splitLen = run + negGapCount;
      if (splitLen >= 4) {
        deadFours++;
        total += 48_000;
      } else if (splitLen === 3 && posOpen && negGapOpen) {
        liveThrees++;
        total += 9_500;
      } else if (splitLen === 2 && posOpen && negGapOpen) {
        total += 320;
      }
    }
  }

  // Fork / double-threat bonuses
  if (liveFours >= 1 || deadFours >= 2) total += 400_000;
  else if (deadFours >= 1 && liveThrees >= 1) total += 260_000;
  else if (liveThrees >= 2) total += 180_000;

  // Center proximity tie-breaker
  const centerBias = 14 - (Math.abs(r - 7) + Math.abs(c - 7));
  return total + centerBias * 3;
}

function getCandidateMoves(board: CellValue[][]): [number, number][] {
  const seen = new Uint8Array(SIZE * SIZE);
  const candidates: [number, number][] = [];
  let hasStone = false;

  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if (board[r][c] !== 0) {
        hasStone = true;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const nr = r + dr;
            const nc = c + dc;
            if (inBounds(nr, nc) && board[nr][nc] === 0) {
              const idx = nr * SIZE + nc;
              if (!seen[idx]) {
                seen[idx] = 1;
                candidates.push([nr, nc]);
              }
            }
          }
        }
      }
    }
  }

  if (!hasStone) return [[7, 7]];
  return candidates;
}

function chooseGomokuMove(board: CellValue[][], aiStone: 1 | 2): [number, number] | null {
  const oppStone: 1 | 2 = aiStone === 1 ? 2 : 1;
  const candidates = getCandidateMoves(board);
  if (candidates.length === 0) return null;

  let bestWin: [number, number] | null = null;
  let bestBlock: [number, number] | null = null;
  const scored: { r: number; c: number; atk: number; def: number; score: number }[] = [];

  for (const [r, c] of candidates) {
    const atk = evaluatePoint(board, r, c, aiStone);
    if (atk >= 10_000_000) {
      bestWin = [r, c];
      break;
    }
    const def = evaluatePoint(board, r, c, oppStone);
    if (def >= 10_000_000 && !bestBlock) {
      bestBlock = [r, c];
    }
    const score = atk * 1.08 + def;
    scored.push({ r, c, atk, def, score });
  }

  if (bestWin) return bestWin;
  if (bestBlock) return bestBlock;

  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, Math.min(8, scored.length));

  // 1-ply tactical verification on top candidates so AI respects opponent's strongest reply
  let chosen = top[0];
  let bestNet = -Infinity;

  for (const cand of top) {
    board[cand.r][cand.c] = aiStone;
    let oppBest = 0;
    const replyCandidates = getCandidateMoves(board);
    for (const [rr, cc] of replyCandidates) {
      const oppThreat = evaluatePoint(board, rr, cc, oppStone);
      if (oppThreat > oppBest) oppBest = oppThreat;
      if (oppBest >= 10_000_000) break;
    }
    board[cand.r][cand.c] = 0;

    // Slight randomness among nearly tied moves to keep matches fresh
    const net = cand.atk * 1.12 + cand.def * 0.95 - oppBest * 0.42 + Math.random() * 12;
    if (net > bestNet) {
      bestNet = net;
      chosen = cand;
    }
  }

  return [chosen.r, chosen.c];
}

const COL_LABELS = 'ABCDEFGHIJKLMNO'.split('');

export const GomokuGame: React.FC<GameComponentProps> = ({ seats, onComplete }) => {
  const { pick } = useI18n();
  const [board, setBoard] = useState<CellValue[][]>(() => createEmptyBoard());
  const [turn, setTurn] = useState<0 | 1>(0); // 0 = Black, 1 = White
  const [history, setHistory] = useState<MoveRecord[]>([]);
  const [winLine, setWinLine] = useState<[number, number][] | null>(null);
  const [isDraw, setIsDraw] = useState(false);
  const [hoverCell, setHoverCell] = useState<[number, number] | null>(null);
  const [aiThinking, setAiThinking] = useState(false);

  const completedRef = useRef(false);
  const commitMoveRef = useRef<(r: number, c: number, isRemote?: boolean) => void>(() => {});

  const sync = useOnlineGameSync({
    gameId: 'gomoku',
    onRemoteAction: (payload) => {
      if (payload.kind === 'move' && typeof payload.row === 'number' && typeof payload.col === 'number') {
        commitMoveRef.current(payload.row, payload.col, true);
      }
    },
    onRemoteBoardSync: (payload) => {
      if (Array.isArray(payload.board)) {
        setBoard(payload.board as CellValue[][]);
        if (payload.turn === 0 || payload.turn === 1) setTurn(payload.turn);
        if (Array.isArray(payload.history)) setHistory(payload.history as MoveRecord[]);
        if (payload.winLine !== undefined) setWinLine(payload.winLine as [number, number][] | null);
        if (typeof payload.isDraw === 'boolean') setIsDraw(payload.isDraw);
      }
    },
  });

  const seat0 = seats[0];
  const seat1 = seats[1] ?? seats[0];
  const activeSeat = turn === 0 ? seat0 : seat1;
  const gameOver = winLine !== null || isDraw;
  const canInteract = !gameOver && sync.canControlSeat(turn, activeSeat.isAi);

  const winSet = useMemo(() => {
    const s = new Set<string>();
    if (winLine) {
      for (const [r, c] of winLine) s.add(`${r},${c}`);
    }
    return s;
  }, [winLine]);

  const lastMove = history.length > 0 ? history[history.length - 1] : null;

  const commitMove = useCallback(
    (r: number, c: number, isRemote = false) => {
      if (gameOver || board[r][c] !== 0) return;

      const stone: 1 | 2 = turn === 0 ? 1 : 2;
      const nextBoard = cloneBoard(board);
      nextBoard[r][c] = stone;
      const nextHistory = [...history, { r, c, stone }];

      parlorAudio.playWoodPiece();
      setBoard(nextBoard);
      setHistory(nextHistory);
      setHoverCell(null);

      const line = findWinLine(nextBoard, r, c, stone);
      const nextDraw = !line && nextHistory.length >= SIZE * SIZE;
      const nextTurn: 0 | 1 = line || nextDraw ? turn : turn === 0 ? 1 : 0;

      if (sync.isOnline) {
        if (!isRemote) {
          sync.sendGameAction({ kind: 'move', row: r, col: c });
        }
        if (sync.isHost) {
          sync.sendGameBoardSync({
            board: nextBoard,
            turn: nextTurn,
            history: nextHistory,
            winLine: line,
            isDraw: nextDraw,
          });
        }
      }

      if (line) {
        setWinLine(line);
        if (!completedRef.current) {
          completedRef.current = true;
          const winnerSeat = turn;
          const winner = winnerSeat === 0 ? seat0 : seat1;
          const didWin = sync.isOnline ? winnerSeat === sync.mySeatIndex : !winner.isAi;
          onComplete({
            outcome: didWin ? 'win' : 'loss',
            winnerSeat,
            winnerName: winner.name,
            score: Math.max(100, 300 - history.length),
            summary: {
              'zh-TW': `${winner.name} 達成五子連珠獲勝！（共 ${history.length + 1} 手）`,
              en: `${winner.name} connected five in a row! (${history.length + 1} moves)`,
              ja: `${winner.name} が五目並べて勝利！（${history.length + 1} 手）`,
            },
          });
        }
        return;
      }

      if (nextDraw) {
        setIsDraw(true);
        if (!completedRef.current) {
          completedRef.current = true;
          onComplete({
            outcome: 'draw',
            summary: {
              'zh-TW': '棋盤已滿，雙方平手！',
              en: 'Board full — Match drawn!',
              ja: '盤面が埋まり、引き分けです！',
            },
          });
        }
        return;
      }

      setTurn(nextTurn);
    },
    [board, gameOver, history, onComplete, seat0, seat1, sync, turn],
  );
  commitMoveRef.current = commitMove;

  // Trigger AI move cleanly (Host-only when online)
  useEffect(() => {
    if (gameOver || !sync.shouldRunAi(activeSeat?.isAi ?? false)) {
      setAiThinking(false);
      return;
    }
    setAiThinking(true);
    const aiStone: 1 | 2 = turn === 0 ? 1 : 2;
    const timer = window.setTimeout(() => {
      const working = cloneBoard(board);
      const move = chooseGomokuMove(working, aiStone);
      setAiThinking(false);
      if (move) {
        commitMove(move[0], move[1]);
      }
    }, 340);

    return () => window.clearTimeout(timer);
  }, [activeSeat?.isAi, board, commitMove, gameOver, sync, turn]);

  const handleUndo = () => {
    if (gameOver || aiThinking || history.length === 0) return;
    const hasAi = seat0.isAi || seat1.isAi;
    const steps = hasAi ? Math.min(2, history.length) : 1;
    // In 1P vs AI where AI hasn't moved yet or human is Black, ensure we land back on a human turn if possible
    const nextHistory = history.slice(0, history.length - steps);
    const nextBoard = createEmptyBoard();
    for (const m of nextHistory) {
      nextBoard[m.r][m.c] = m.stone;
    }
    parlorAudio.playUiClick();
    setBoard(nextBoard);
    setHistory(nextHistory);
    setTurn((nextHistory.length % 2) as 0 | 1);
  };

  const blackCount = Math.ceil(history.length / 2);
  const whiteCount = Math.floor(history.length / 2);

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
      {/* Status Bar */}
      <div className="pc-status-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <AvatarBadge
            avatarId={seat0.avatarId}
            size="sm"
            active={!gameOver && turn === 0}
            isAi={seat0.isAi}
            label={seat0.name}
            sublabel={`● ${blackCount}`}
          />
          <span style={{ color: 'var(--pc-gold)', fontSize: '0.8rem', opacity: 0.7 }}>VS</span>
          <AvatarBadge
            avatarId={seat1.avatarId}
            size="sm"
            active={!gameOver && turn === 1}
            isAi={seat1.isAi}
            label={seat1.name}
            sublabel={`○ ${whiteCount}`}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ color: 'var(--pc-gold-bright)', fontSize: '0.86rem' }}>
            {gameOver
              ? winLine
                ? pick({
                    'zh-TW': `✦ ${(turn === 0 ? seat0 : seat1).name} 五子連珠獲勝！`,
                    en: `✦ ${(turn === 0 ? seat0 : seat1).name} Wins!`,
                    ja: `✦ ${(turn === 0 ? seat0 : seat1).name} の勝利！`,
                  })
                : pick({ 'zh-TW': '✦ 和局', en: '✦ Draw', ja: '✦ 引き分け' })
              : aiThinking
                ? pick({
                    'zh-TW': `${activeSeat.name} 思考落子中…`,
                    en: `${activeSeat.name} is thinking…`,
                    ja: `${activeSeat.name} が思考中…`,
                  })
                : pick({
                    'zh-TW': `輪到 ${activeSeat.name}（${turn === 0 ? '黑子' : '白子'}）`,
                    en: `${activeSeat.name}'s Turn (${turn === 0 ? 'Black' : 'White'})`,
                    ja: `${activeSeat.name} の番（${turn === 0 ? '黒' : '白'}）`,
                  })}
          </span>

          <span className="pc-tabular" style={{ fontSize: '0.78rem', color: 'var(--pc-ivory-muted)' }}>
            #{history.length}
          </span>

          <button
            type="button"
            className="pc-btn pc-btn--sm"
            onClick={handleUndo}
            disabled={sync.isOnline || gameOver || aiThinking || history.length === 0}
          >
            <Undo2 size={14} />
            {pick({ 'zh-TW': '悔棋', en: 'Undo', ja: '待った' })}
          </button>
        </div>
      </div>

      {/* Warm Wood & Gold 15x15 Goban */}
      <div
        className="pc-panel"
        style={{
          padding: 14,
          backgroundColor: '#2c1810',
          backgroundImage:
            'linear-gradient(150deg, rgba(60, 34, 20, 0.72) 0%, rgba(32, 16, 12, 0.88) 100%), var(--pc-tex-board-wood)',
          backgroundSize: 'cover, 280px 280px',
          border: '2px solid var(--pc-gold-border-strong)',
          boxShadow:
            '0 18px 46px rgba(0, 0, 0, 0.72), 0 0 22px rgba(0, 245, 255, 0.14), inset 0 0 24px rgba(250, 227, 170, 0.14)',
          width: 'min(100%, 580px)',
        }}
      >
        <div
          style={{
            position: 'relative',
            width: '100%',
            aspectRatio: '1 / 1',
            borderRadius: 10,
            backgroundColor: '#cfa05c',
            backgroundImage:
              'radial-gradient(ellipse at 30% 25%, rgba(248, 224, 174, 0.44) 0%, rgba(212, 164, 94, 0.24) 52%, rgba(138, 86, 36, 0.42) 100%), var(--pc-tex-board-wood)',
            backgroundSize: 'cover, 360px 360px',
            boxShadow:
              'inset 0 0 0 1.5px rgba(72, 42, 16, 0.65), inset 0 6px 24px rgba(255, 240, 200, 0.22), 0 0 14px rgba(0, 245, 255, 0.14)',
            padding: '4.5%',
            userSelect: 'none',
          }}
          onMouseLeave={() => setHoverCell(null)}
        >
          {/* SVG Grid Lines & Star Points */}
          <svg
            viewBox="0 0 1400 1400"
            style={{
              position: 'absolute',
              inset: '4.5%',
              width: '91%',
              height: '91%',
              pointerEvents: 'none',
            }}
          >
            {Array.from({ length: SIZE }, (_, i) => {
              const pos = i * 100;
              const isEdge = i === 0 || i === SIZE - 1;
              return (
                <g key={i}>
                  <line
                    x1={0}
                    y1={pos}
                    x2={1400}
                    y2={pos}
                    stroke="#3b2310"
                    strokeWidth={isEdge ? 4.5 : 2.4}
                    strokeOpacity={isEdge ? 0.9 : 0.72}
                  />
                  <line
                    x1={pos}
                    y1={0}
                    x2={pos}
                    y2={1400}
                    stroke="#3b2310"
                    strokeWidth={isEdge ? 4.5 : 2.4}
                    strokeOpacity={isEdge ? 0.9 : 0.72}
                  />
                </g>
              );
            })}
            {STAR_POINTS.map(([sr, sc]) => (
              <circle
                key={`${sr}-${sc}`}
                cx={sc * 100}
                cy={sr * 100}
                r={11}
                fill="#3b2310"
              />
            ))}
          </svg>

          {/* Subtle Gold Coordinate Labels */}
          <div
            style={{
              position: 'absolute',
              left: '4.5%',
              right: '4.5%',
              top: 2,
              display: 'flex',
              justifyContent: 'space-between',
              pointerEvents: 'none',
              fontSize: '0.58rem',
              fontWeight: 800,
              color: 'rgba(59, 35, 16, 0.65)',
              fontFamily: 'var(--pc-font-mono)',
            }}
          >
            {COL_LABELS.map((ch) => (
              <span key={ch} style={{ width: 12, textAlign: 'center' }}>
                {ch}
              </span>
            ))}
          </div>

          {/* 15x15 Interactive Intersections */}
          <div
            style={{
              position: 'relative',
              width: '100%',
              height: '100%',
            }}
          >
            {board.map((row, r) =>
              row.map((cell, c) => {
                const isLast = lastMove !== null && lastMove.r === r && lastMove.c === c;
                const isWin = winSet.has(`${r},${c}`);
                const isHovered =
                  canInteract &&
                  cell === 0 &&
                  hoverCell !== null &&
                  hoverCell[0] === r &&
                  hoverCell[1] === c;

                const leftPct = (c / (SIZE - 1)) * 100;
                const topPct = (r / (SIZE - 1)) * 100;

                return (
                  <button
                    key={`${r}-${c}`}
                    type="button"
                    aria-label={`Row ${r + 1} Col ${COL_LABELS[c]}`}
                    disabled={!canInteract || cell !== 0}
                    onMouseEnter={() => setHoverCell([r, c])}
                    onClick={() => canInteract && commitMove(r, c)}
                    style={{
                      position: 'absolute',
                      left: `${leftPct}%`,
                      top: `${topPct}%`,
                      width: `${100 / SIZE}%`,
                      height: `${100 / SIZE}%`,
                      transform: 'translate(-50%, -50%)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: 0,
                      cursor: canInteract && cell === 0 ? 'pointer' : 'default',
                    }}
                  >
                    {cell !== 0 && (
                      <span
                        style={{
                          position: 'relative',
                          width: '88%',
                          height: '88%',
                          borderRadius: '50%',
                          background:
                            cell === 1
                              ? 'radial-gradient(circle at 32% 28%, #52586c 0%, #171923 48%, #07080d 100%)'
                              : 'radial-gradient(circle at 32% 28%, #ffffff 0%, #f3ebd9 56%, #cbbca0 100%)',
                          boxShadow: isWin
                            ? '0 0 0 2.5px #fde047, 0 0 18px rgba(253, 224, 71, 0.95), 0 3px 6px rgba(0,0,0,0.55)'
                            : '0 3px 6px rgba(0, 0, 0, 0.52), inset 0 -1px 2px rgba(0,0,0,0.28)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          transition: 'box-shadow 180ms ease',
                        }}
                      >
                        {isLast && (
                          <span
                            style={{
                              width: '28%',
                              height: '28%',
                              borderRadius: '50%',
                              background: '#fb7185',
                              boxShadow: '0 0 8px rgba(251, 113, 133, 0.95)',
                            }}
                          />
                        )}
                      </span>
                    )}

                    {isHovered && (
                      <span
                        style={{
                          width: '82%',
                          height: '82%',
                          borderRadius: '50%',
                          background:
                            turn === 0
                              ? 'rgba(18, 20, 30, 0.42)'
                              : 'rgba(255, 250, 238, 0.58)',
                          border: '1.5px dashed rgba(250, 227, 170, 0.85)',
                          pointerEvents: 'none',
                        }}
                      />
                    )}
                  </button>
                );
              }),
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
