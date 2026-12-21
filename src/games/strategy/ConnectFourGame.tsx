import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AvatarBadge } from '../../components/AvatarBadge';
import { useI18n } from '../../i18n/I18nContext';
import { parlorAudio } from '../../systems/audio';
import { useOnlineGameSync } from '../../systems/multiplayer';
import type { GameComponentProps } from '../../types/classics';

const ROWS = 6;
const COLS = 7;
const COL_ORDER = [3, 2, 4, 1, 5, 0, 6] as const;

type Cell = 0 | 1 | 2; // 0 empty, 1 Ruby (seat 0), 2 Gold (seat 1)

function createBoard(): Cell[][] {
  return Array.from({ length: ROWS }, () => Array<Cell>(COLS).fill(0));
}

function cloneBoard(b: Cell[][]): Cell[][] {
  return b.map((r) => [...r]);
}

function getDropRow(board: Cell[][], col: number): number {
  for (let r = ROWS - 1; r >= 0; r--) {
    if (board[r][col] === 0) return r;
  }
  return -1;
}

function findWinCells(board: Cell[][], player: 1 | 2): [number, number][] | null {
  // Horizontal
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c <= COLS - 4; c++) {
      if (
        board[r][c] === player &&
        board[r][c + 1] === player &&
        board[r][c + 2] === player &&
        board[r][c + 3] === player
      ) {
        return [
          [r, c],
          [r, c + 1],
          [r, c + 2],
          [r, c + 3],
        ];
      }
    }
  }
  // Vertical
  for (let c = 0; c < COLS; c++) {
    for (let r = 0; r <= ROWS - 4; r++) {
      if (
        board[r][c] === player &&
        board[r + 1][c] === player &&
        board[r + 2][c] === player &&
        board[r + 3][c] === player
      ) {
        return [
          [r, c],
          [r + 1, c],
          [r + 2, c],
          [r + 3, c],
        ];
      }
    }
  }
  // Diagonal down-right
  for (let r = 0; r <= ROWS - 4; r++) {
    for (let c = 0; c <= COLS - 4; c++) {
      if (
        board[r][c] === player &&
        board[r + 1][c + 1] === player &&
        board[r + 2][c + 2] === player &&
        board[r + 3][c + 3] === player
      ) {
        return [
          [r, c],
          [r + 1, c + 1],
          [r + 2, c + 2],
          [r + 3, c + 3],
        ];
      }
    }
  }
  // Diagonal up-right
  for (let r = 3; r < ROWS; r++) {
    for (let c = 0; c <= COLS - 4; c++) {
      if (
        board[r][c] === player &&
        board[r - 1][c + 1] === player &&
        board[r - 2][c + 2] === player &&
        board[r - 3][c + 3] === player
      ) {
        return [
          [r, c],
          [r - 1, c + 1],
          [r - 2, c + 2],
          [r - 3, c + 3],
        ];
      }
    }
  }
  return null;
}

function scoreWindow(w: Cell[], ai: 1 | 2, opp: 1 | 2): number {
  let aiCnt = 0;
  let oppCnt = 0;
  let emptyCnt = 0;
  for (const v of w) {
    if (v === ai) aiCnt++;
    else if (v === opp) oppCnt++;
    else emptyCnt++;
  }
  if (aiCnt === 4) return 10_000;
  if (oppCnt === 4) return -10_000;
  if (aiCnt === 3 && emptyCnt === 1) return 14;
  if (aiCnt === 2 && emptyCnt === 2) return 3;
  if (oppCnt === 3 && emptyCnt === 1) return -18;
  if (oppCnt === 2 && emptyCnt === 2) return -3;
  return 0;
}

function evaluateBoard(board: Cell[][], ai: 1 | 2): number {
  const opp: 1 | 2 = ai === 1 ? 2 : 1;
  let score = 0;

  // Center column preference
  for (let r = 0; r < ROWS; r++) {
    if (board[r][3] === ai) score += 5;
    else if (board[r][3] === opp) score -= 5;
    if (board[r][2] === ai || board[r][4] === ai) score += 2;
  }

  // Horizontal windows
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c <= COLS - 4; c++) {
      score += scoreWindow([board[r][c], board[r][c + 1], board[r][c + 2], board[r][c + 3]], ai, opp);
    }
  }
  // Vertical windows
  for (let c = 0; c < COLS; c++) {
    for (let r = 0; r <= ROWS - 4; r++) {
      score += scoreWindow([board[r][c], board[r + 1][c], board[r + 2][c], board[r + 3][c]], ai, opp);
    }
  }
  // Diagonal down-right
  for (let r = 0; r <= ROWS - 4; r++) {
    for (let c = 0; c <= COLS - 4; c++) {
      score += scoreWindow(
        [board[r][c], board[r + 1][c + 1], board[r + 2][c + 2], board[r + 3][c + 3]],
        ai,
        opp,
      );
    }
  }
  // Diagonal up-right
  for (let r = 3; r < ROWS; r++) {
    for (let c = 0; c <= COLS - 4; c++) {
      score += scoreWindow(
        [board[r][c], board[r - 1][c + 1], board[r - 2][c + 2], board[r - 3][c + 3]],
        ai,
        opp,
      );
    }
  }

  return score;
}

function validCols(board: Cell[][]): number[] {
  return COL_ORDER.filter((c) => board[0][c] === 0);
}

function alphaBetaC4(
  board: Cell[][],
  depth: number,
  alpha: number,
  beta: number,
  maximizing: boolean,
  ai: 1 | 2,
): number {
  const opp: 1 | 2 = ai === 1 ? 2 : 1;
  if (findWinCells(board, ai)) return 100_000 + depth * 100;
  if (findWinCells(board, opp)) return -100_000 - depth * 100;

  const cols = validCols(board);
  if (cols.length === 0) return 0;
  if (depth === 0) return evaluateBoard(board, ai);

  if (maximizing) {
    let best = -Infinity;
    for (const col of cols) {
      const row = getDropRow(board, col);
      board[row][col] = ai;
      const val = alphaBetaC4(board, depth - 1, alpha, beta, false, ai);
      board[row][col] = 0;
      if (val > best) best = val;
      if (best > alpha) alpha = best;
      if (beta <= alpha) break;
    }
    return best;
  } else {
    let best = Infinity;
    for (const col of cols) {
      const row = getDropRow(board, col);
      board[row][col] = opp;
      const val = alphaBetaC4(board, depth - 1, alpha, beta, true, ai);
      board[row][col] = 0;
      if (val < best) best = val;
      if (best < beta) beta = best;
      if (beta <= alpha) break;
    }
    return best;
  }
}

function chooseConnectFourCol(board: Cell[][], ai: 1 | 2): number | null {
  const opp: 1 | 2 = ai === 1 ? 2 : 1;
  const cols = validCols(board);
  if (cols.length === 0) return null;

  const work = cloneBoard(board);

  // 1. Immediate win check
  for (const col of cols) {
    const r = getDropRow(work, col);
    work[r][col] = ai;
    const wins = findWinCells(work, ai) !== null;
    work[r][col] = 0;
    if (wins) return col;
  }

  // 2. Immediate block check
  for (const col of cols) {
    const r = getDropRow(work, col);
    work[r][col] = opp;
    const oppWins = findWinCells(work, opp) !== null;
    work[r][col] = 0;
    if (oppWins) return col;
  }

  // 3. Depth-4 Alpha-Beta search
  let bestCol = cols[0];
  let bestVal = -Infinity;

  for (const col of cols) {
    const r = getDropRow(work, col);
    work[r][col] = ai;
    const val = alphaBetaC4(work, 4, -Infinity, Infinity, false, ai) + Math.random() * 1.5;
    work[r][col] = 0;
    if (val > bestVal) {
      bestVal = val;
      bestCol = col;
    }
  }
  return bestCol;
}

export const ConnectFourGame: React.FC<GameComponentProps> = ({ seats, onComplete }) => {
  const { pick } = useI18n();
  const [board, setBoard] = useState<Cell[][]>(() => createBoard());
  const [turn, setTurn] = useState<0 | 1>(0);
  const [hoverCol, setHoverCol] = useState<number | null>(null);
  const [lastDrop, setLastDrop] = useState<{ r: number; c: number; seq: number } | null>(null);
  const [winCells, setWinCells] = useState<[number, number][] | null>(null);
  const [isDraw, setIsDraw] = useState(false);
  const [moveCount, setMoveCount] = useState(0);
  const [aiThinking, setAiThinking] = useState(false);

  const completedRef = useRef(false);
  const dropRef = useRef<(col: number, isRemote?: boolean) => void>(() => {});

  const sync = useOnlineGameSync({
    gameId: 'connect_four',
    onRemoteAction: (payload) => {
      if (payload.kind === 'move' && typeof payload.col === 'number') {
        dropRef.current(payload.col, true);
      }
    },
    onRemoteBoardSync: (payload) => {
      if (Array.isArray(payload.board)) {
        setBoard(payload.board as Cell[][]);
        if (payload.turn === 0 || payload.turn === 1) setTurn(payload.turn);
        if (typeof payload.moveCount === 'number') setMoveCount(payload.moveCount);
        if (payload.lastDrop !== undefined) setLastDrop(payload.lastDrop as { r: number; c: number; seq: number } | null);
        if (payload.winCells !== undefined) setWinCells(payload.winCells as [number, number][] | null);
        if (typeof payload.isDraw === 'boolean') setIsDraw(payload.isDraw);
      }
    },
  });

  const seat0 = seats[0];
  const seat1 = seats[1] ?? seats[0];
  const activeSeat = turn === 0 ? seat0 : seat1;
  const gameOver = winCells !== null || isDraw;
  const canInteract = !gameOver && sync.canControlSeat(turn, activeSeat.isAi);

  const winSet = useMemo(() => {
    const s = new Set<string>();
    if (winCells) {
      for (const [r, c] of winCells) s.add(`${r},${c}`);
    }
    return s;
  }, [winCells]);

  const dropInColumn = useCallback(
    (col: number, isRemote = false) => {
      if (gameOver) return;
      const row = getDropRow(board, col);
      if (row === -1) return;

      const disc: 1 | 2 = turn === 0 ? 1 : 2;
      const nextBoard = cloneBoard(board);
      nextBoard[row][col] = disc;

      parlorAudio.playWoodPiece();
      setBoard(nextBoard);
      const nextDrop = { r: row, c: col, seq: (lastDrop?.seq ?? 0) + 1 };
      setLastDrop(nextDrop);
      const nextCount = moveCount + 1;
      setMoveCount(nextCount);

      const line = findWinCells(nextBoard, disc);
      const nextDraw = !line && nextCount >= ROWS * COLS;
      const nextTurn: 0 | 1 = line || nextDraw ? turn : turn === 0 ? 1 : 0;

      if (sync.isOnline) {
        if (!isRemote) {
          sync.sendGameAction({ kind: 'move', col });
        }
        if (sync.isHost) {
          sync.sendGameBoardSync({
            board: nextBoard,
            turn: nextTurn,
            lastDrop: nextDrop,
            moveCount: nextCount,
            winCells: line,
            isDraw: nextDraw,
          });
        }
      }

      if (line) {
        setWinCells(line);
        if (!completedRef.current) {
          completedRef.current = true;
          const winner = turn === 0 ? seat0 : seat1;
          const didWin = sync.isOnline ? turn === sync.mySeatIndex : !winner.isAi;
          onComplete({
            outcome: didWin ? 'win' : 'loss',
            winnerSeat: turn,
            winnerName: winner.name,
            score: Math.max(100, 260 - nextCount * 3),
            summary: {
              'zh-TW': `${winner.name} 完成四子連線獲勝！（共 ${nextCount} 手）`,
              en: `${winner.name} connected four in a row! (${nextCount} moves)`,
              ja: `${winner.name} が4つ並べて勝利！（${nextCount} 手）`,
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
              'zh-TW': '棋架已滿，雙方平手！',
              en: 'Grid full — Match drawn!',
              ja: '盤面が埋まり、引き分けです！',
            },
          });
        }
        return;
      }

      setTurn(nextTurn);
    },
    [board, gameOver, lastDrop?.seq, moveCount, onComplete, seat0, seat1, sync, turn],
  );
  dropRef.current = dropInColumn;

  // AI Turn (Host-only when online)
  useEffect(() => {
    if (gameOver || !sync.shouldRunAi(activeSeat?.isAi ?? false)) {
      setAiThinking(false);
      return;
    }
    setAiThinking(true);
    const aiDisc: 1 | 2 = turn === 0 ? 1 : 2;
    const timer = window.setTimeout(() => {
      const col = chooseConnectFourCol(board, aiDisc);
      setAiThinking(false);
      if (col !== null) {
        dropInColumn(col);
      }
    }, 380);

    return () => window.clearTimeout(timer);
  }, [activeSeat?.isAi, board, dropInColumn, gameOver, sync, turn]);

  const discStyle = (disc: 1 | 2, isWin: boolean): React.CSSProperties => ({
    width: '84%',
    height: '84%',
    borderRadius: '50%',
    background:
      disc === 1
        ? 'radial-gradient(circle at 32% 28%, #fda4af 0%, #e11d48 46%, #881337 100%)'
        : 'radial-gradient(circle at 32% 28%, #fef9c3 0%, #eab308 48%, #854d0e 100%)',
    border: disc === 1 ? '2px solid rgba(254, 205, 211, 0.55)' : '2px solid rgba(254, 240, 138, 0.72)',
    boxShadow: isWin
      ? '0 0 0 3px #fff7d6, 0 0 22px rgba(250, 227, 170, 0.98), inset 0 -3px 6px rgba(0,0,0,0.4)'
      : 'inset 0 -4px 8px rgba(0, 0, 0, 0.42), 0 4px 10px rgba(0, 0, 0, 0.5)',
  });

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
      <style>{`
        @keyframes pcC4Drop {
          0% { transform: translateY(var(--drop-start, -260px)); opacity: 0.92; }
          78% { transform: translateY(4px); }
          90% { transform: translateY(-4px); }
          100% { transform: translateY(0); opacity: 1; }
        }
      `}</style>

      {/* Status Bar */}
      <div className="pc-status-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <AvatarBadge
            avatarId={seat0.avatarId}
            size="sm"
            active={!gameOver && turn === 0}
            isAi={seat0.isAi}
            label={seat0.name}
            sublabel={pick({ 'zh-TW': '紅寶石盤', en: 'Ruby', ja: 'ルビー' })}
          />
          <span style={{ color: 'var(--pc-gold)', opacity: 0.7, fontSize: '0.8rem' }}>VS</span>
          <AvatarBadge
            avatarId={seat1.avatarId}
            size="sm"
            active={!gameOver && turn === 1}
            isAi={seat1.isAi}
            label={seat1.name}
            sublabel={pick({ 'zh-TW': '香檳金盤', en: 'Gold', ja: 'ゴールド' })}
          />
        </div>

        <span style={{ color: 'var(--pc-gold-bright)', fontSize: '0.86rem' }}>
          {gameOver
            ? winCells
              ? pick({
                  'zh-TW': `✦ ${(turn === 0 ? seat0 : seat1).name} 四子連線獲勝！`,
                  en: `✦ ${(turn === 0 ? seat0 : seat1).name} Wins!`,
                  ja: `✦ ${(turn === 0 ? seat0 : seat1).name} の勝利！`,
                })
              : pick({ 'zh-TW': '✦ 平手', en: '✦ Draw', ja: '✦ 引き分け' })
            : aiThinking
              ? pick({
                  'zh-TW': `${activeSeat.name} 瞄準落點中…`,
                  en: `${activeSeat.name} is thinking…`,
                  ja: `${activeSeat.name} が思考中…`,
                })
              : pick({
                  'zh-TW': `輪到 ${activeSeat.name} 投子`,
                  en: `${activeSeat.name}'s Turn — Drop a Disc`,
                  ja: `${activeSeat.name} の番 — コマを落とす`,
                })}
        </span>
      </div>

      {/* Hover Preview Strip + 7x6 Mahogany-Gold Frame */}
      <div
        style={{
          width: 'min(100%, 540px)',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          userSelect: 'none',
        }}
        onMouseLeave={() => setHoverCol(null)}
      >
        {/* Top Floating Preview Disc */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(7, 1fr)',
            padding: '0 14px',
            height: 44,
          }}
        >
          {Array.from({ length: COLS }, (_, c) => {
            const canDrop = canInteract && board[0][c] === 0;
            const showPreview = canDrop && hoverCol === c;
            return (
              <div
                key={c}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {showPreview && (
                  <div
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: '50%',
                      background:
                        turn === 0
                          ? 'radial-gradient(circle at 32% 28%, #fda4af 0%, #e11d48 55%, #881337 100%)'
                          : 'radial-gradient(circle at 32% 28%, #fef9c3 0%, #eab308 55%, #854d0e 100%)',
                      boxShadow: '0 6px 14px rgba(0, 0, 0, 0.55), 0 0 14px rgba(250, 227, 170, 0.45)',
                      transform: 'translateY(2px)',
                    }}
                  />
                )}
              </div>
            );
          })}
        </div>

        {/* Slotted Cyber-Metallic Board */}
        <div
          className="pc-panel"
          style={{
            padding: 14,
            backgroundColor: '#121831',
            backgroundImage:
              'linear-gradient(160deg, rgba(24, 36, 74, 0.68) 0%, rgba(12, 18, 42, 0.78) 55%, rgba(8, 12, 28, 0.88) 100%), var(--pc-tex-cyber-grid)',
            backgroundSize: 'cover, 280px 280px',
            border: '2px solid rgba(0, 245, 255, 0.48)',
            boxShadow:
              '0 22px 48px rgba(0, 0, 0, 0.75), 0 0 26px rgba(0, 245, 255, 0.16), inset 0 1px 0 rgba(0, 245, 255, 0.42), inset 0 -2px 14px rgba(255, 42, 157, 0.16)',
          }}
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(7, 1fr)',
              gap: 8,
            }}
          >
            {Array.from({ length: COLS }, (_, c) => {
              const colFull = board[0][c] !== 0;
              const clickable = canInteract && !colFull;
              const isHovered = clickable && hoverCol === c;

              return (
                <button
                  key={c}
                  type="button"
                  disabled={!clickable}
                  onMouseEnter={() => setHoverCol(c)}
                  onClick={() => dropInColumn(c)}
                  aria-label={`Drop in column ${c + 1}`}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    padding: '4px 2px',
                    borderRadius: 12,
                    background: isHovered ? 'rgba(250, 227, 170, 0.1)' : 'transparent',
                    transition: 'background 120ms ease',
                    cursor: clickable ? 'pointer' : 'default',
                  }}
                >
                  {Array.from({ length: ROWS }, (_, r) => {
                    const cell = board[r][c];
                    const isWin = winSet.has(`${r},${c}`);
                    const isJustDropped =
                      lastDrop !== null && lastDrop.r === r && lastDrop.c === c;

                    return (
                      <div
                        key={r}
                        style={{
                          width: '100%',
                          aspectRatio: '1 / 1',
                          borderRadius: '50%',
                          background:
                            'radial-gradient(circle at 50% 60%, #092a22 0%, #051713 78%, #030d0b 100%)',
                          border: '1.5px solid rgba(226, 194, 125, 0.42)',
                          boxShadow: 'inset 0 4px 10px rgba(0, 0, 0, 0.78)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          overflow: 'visible',
                        }}
                      >
                        {cell !== 0 && (
                          <span
                            key={isJustDropped ? `${r}-${c}-${lastDrop.seq}` : `${r}-${c}`}
                            style={{
                              ...discStyle(cell, isWin),
                              ...(isJustDropped
                                ? ({
                                    ['--drop-start' as string]: `${-(r + 1.2) * 58}px`,
                                    animation: `pcC4Drop ${210 + r * 42}ms cubic-bezier(0.22, 0.85, 0.36, 1)`,
                                  } as React.CSSProperties)
                                : undefined),
                            }}
                          />
                        )}
                      </div>
                    );
                  })}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
