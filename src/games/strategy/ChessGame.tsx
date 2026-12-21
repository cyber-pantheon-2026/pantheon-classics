import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js';
import { Undo2 } from 'lucide-react';
import { AvatarBadge } from '../../components/AvatarBadge';
import { useI18n } from '../../i18n/I18nContext';
import { parlorAudio } from '../../systems/audio';
import { useOnlineGameSync } from '../../systems/multiplayer';
import type { GameComponentProps } from '../../types/classics';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'] as const;

const PIECE_GLYPH: Record<Color, Record<PieceSymbol, string>> = {
  w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' },
  b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' },
};

const PIECE_VALUE: Record<PieceSymbol, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20000,
};

// Piece-square tables from White's perspective (row 0 = rank 8, row 7 = rank 1)
const PST: Record<PieceSymbol, ReadonlyArray<ReadonlyArray<number>>> = {
  p: [
    [0, 0, 0, 0, 0, 0, 0, 0],
    [50, 50, 50, 50, 50, 50, 50, 50],
    [10, 10, 20, 30, 30, 20, 10, 10],
    [5, 5, 10, 26, 26, 10, 5, 5],
    [0, 0, 0, 22, 22, 0, 0, 0],
    [5, -5, -10, 0, 0, -10, -5, 5],
    [5, 10, 10, -20, -20, 10, 10, 5],
    [0, 0, 0, 0, 0, 0, 0, 0],
  ],
  n: [
    [-50, -40, -30, -30, -30, -30, -40, -50],
    [-40, -20, 0, 0, 0, 0, -20, -40],
    [-30, 0, 10, 15, 15, 10, 0, -30],
    [-30, 5, 15, 20, 20, 15, 5, -30],
    [-30, 0, 15, 20, 20, 15, 0, -30],
    [-30, 5, 10, 15, 15, 10, 5, -30],
    [-40, -20, 0, 5, 5, 0, -20, -40],
    [-50, -40, -30, -30, -30, -30, -40, -50],
  ],
  b: [
    [-20, -10, -10, -10, -10, -10, -10, -20],
    [-10, 0, 0, 0, 0, 0, 0, -10],
    [-10, 0, 6, 10, 10, 6, 0, -10],
    [-10, 6, 6, 10, 10, 6, 6, -10],
    [-10, 0, 10, 10, 10, 10, 0, -10],
    [-10, 10, 10, 10, 10, 10, 10, -10],
    [-10, 5, 0, 0, 0, 0, 5, -10],
    [-20, -10, -10, -10, -10, -10, -10, -20],
  ],
  r: [
    [0, 0, 0, 0, 0, 0, 0, 0],
    [6, 12, 12, 12, 12, 12, 12, 6],
    [-5, 0, 0, 0, 0, 0, 0, -5],
    [-5, 0, 0, 0, 0, 0, 0, -5],
    [-5, 0, 0, 0, 0, 0, 0, -5],
    [-5, 0, 0, 0, 0, 0, 0, -5],
    [-5, 0, 0, 0, 0, 0, 0, -5],
    [0, 0, 4, 8, 8, 4, 0, 0],
  ],
  q: [
    [-20, -10, -10, -5, -5, -10, -10, -20],
    [-10, 0, 0, 0, 0, 0, 0, -10],
    [-10, 0, 5, 5, 5, 5, 0, -10],
    [-5, 0, 5, 5, 5, 5, 0, -5],
    [0, 0, 5, 5, 5, 5, 0, -5],
    [-10, 5, 5, 5, 5, 5, 0, -10],
    [-10, 0, 5, 0, 0, 0, 0, -10],
    [-20, -10, -10, -5, -5, -10, -10, -20],
  ],
  k: [
    [-30, -40, -40, -50, -50, -40, -40, -30],
    [-30, -40, -40, -50, -50, -40, -40, -30],
    [-30, -40, -40, -50, -50, -40, -40, -30],
    [-30, -40, -40, -50, -50, -40, -40, -30],
    [-20, -30, -30, -40, -40, -30, -30, -20],
    [-10, -20, -20, -20, -20, -20, -20, -10],
    [20, 20, 0, 0, 0, 0, 20, 20],
    [20, 30, 10, 0, 0, 10, 30, 20],
  ],
};

function evaluateBoard(chess: Chess, aiColor: Color): number {
  if (chess.isCheckmate()) {
    return chess.turn() === aiColor ? -100_000 : 100_000;
  }
  if (chess.isDraw() || chess.isStalemate()) {
    return 0;
  }

  const grid = chess.board();
  let score = 0;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = grid[r][c];
      if (!piece) continue;
      const pstRow = piece.color === 'w' ? r : 7 - r;
      const val = PIECE_VALUE[piece.type] + PST[piece.type][pstRow][c];
      score += piece.color === aiColor ? val : -val;
    }
  }
  return score;
}

function moveOrderScore(m: Move): number {
  let s = 0;
  if (m.captured) {
    s += 10 * PIECE_VALUE[m.captured] - PIECE_VALUE[m.piece];
  }
  if (m.promotion) {
    s += PIECE_VALUE[m.promotion];
  }
  if (m.san.includes('+')) {
    s += 60;
  }
  return s;
}

function alphaBetaChess(
  chess: Chess,
  depth: number,
  alpha: number,
  beta: number,
  maximizing: boolean,
  aiColor: Color,
): number {
  if (depth === 0 || chess.isGameOver()) {
    const evalScore = evaluateBoard(chess, aiColor);
    // Prefer faster checkmates
    if (evalScore > 50_000) return evalScore + depth * 100;
    if (evalScore < -50_000) return evalScore - depth * 100;
    return evalScore;
  }

  const moves = chess.moves({ verbose: true });
  moves.sort((a, b) => moveOrderScore(b) - moveOrderScore(a));

  if (maximizing) {
    let best = -Infinity;
    for (const m of moves) {
      chess.move(m);
      const val = alphaBetaChess(chess, depth - 1, alpha, beta, false, aiColor);
      chess.undo();
      if (val > best) best = val;
      if (best > alpha) alpha = best;
      if (beta <= alpha) break;
    }
    return best;
  } else {
    let best = Infinity;
    for (const m of moves) {
      chess.move(m);
      const val = alphaBetaChess(chess, depth - 1, alpha, beta, true, aiColor);
      chess.undo();
      if (val < best) best = val;
      if (best < beta) beta = best;
      if (beta <= alpha) break;
    }
    return best;
  }
}

function chooseChessMove(fen: string, aiColor: Color): Move | null {
  const chess = new Chess(fen);
  const moves = chess.moves({ verbose: true });
  if (moves.length === 0) return null;

  moves.sort((a, b) => moveOrderScore(b) - moveOrderScore(a));

  // Depth 2 search with capture ordering keeps UI silky smooth (<60ms) and sharp
  const depth = 2;
  let bestMove = moves[0];
  let bestVal = -Infinity;
  let alpha = -Infinity;
  const beta = Infinity;

  for (const m of moves) {
    chess.move(m);
    const val = alphaBetaChess(chess, depth - 1, alpha, beta, false, aiColor) + Math.random() * 6;
    chess.undo();
    if (val > bestVal) {
      bestVal = val;
      bestMove = m;
    }
    if (bestVal > alpha) alpha = bestVal;
  }

  return bestMove;
}

interface PendingPromotion {
  from: Square;
  to: Square;
  color: Color;
}

export const ChessGame: React.FC<GameComponentProps> = ({ seats, onComplete }) => {
  const { pick } = useI18n();
  const chessRef = useRef<Chess>(new Chess());
  const [, setVersion] = useState(0);
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [lastMove, setLastMove] = useState<{ from: Square; to: Square } | null>(null);
  const [pendingPromo, setPendingPromo] = useState<PendingPromotion | null>(null);
  const [aiThinking, setAiThinking] = useState(false);

  const completedRef = useRef(false);
  const executeMoveRef = useRef<(from: Square, to: Square, promotion?: PieceSymbol, isRemote?: boolean) => void>(() => {});

  const sync = useOnlineGameSync({
    gameId: 'chess',
    onRemoteAction: (payload) => {
      if (payload.kind === 'move' && typeof payload.from === 'string' && typeof payload.to === 'string') {
        executeMoveRef.current(
          payload.from as Square,
          payload.to as Square,
          typeof payload.promotion === 'string' ? (payload.promotion as PieceSymbol) : undefined,
          true,
        );
      }
    },
    onRemoteBoardSync: (payload) => {
      if (typeof payload.fen === 'string' && payload.fen !== chessRef.current.fen()) {
        try {
          chessRef.current.load(payload.fen);
          if (payload.lastMove && typeof payload.lastMove === 'object') {
            const lm = payload.lastMove as { from?: Square; to?: Square };
            if (lm.from && lm.to) setLastMove({ from: lm.from, to: lm.to });
          }
          setSelectedSquare(null);
          setPendingPromo(null);
          setVersion((v) => v + 1);
        } catch {
          // Ignore malformed FEN
        }
      }
    },
  });

  const chess = chessRef.current;
  const seat0 = seats[0]; // White
  const seat1 = seats[1] ?? seats[0]; // Black
  const turnColor: Color = chess.turn();
  const turnSeatIndex: 0 | 1 = turnColor === 'w' ? 0 : 1;
  const activeSeat = turnSeatIndex === 0 ? seat0 : seat1;
  const canInteract = !chess.isGameOver() && !pendingPromo && sync.canControlSeat(turnSeatIndex, activeSeat.isAi);
  const gameOver = chess.isGameOver();
  const inCheck = chess.inCheck();

  const board = chess.board();
  const sanHistory = chess.history();

  // Compute legal moves for selected square
  const legalTargets = useMemo(() => {
    const map = new Map<Square, Move[]>();
    if (!selectedSquare || !canInteract) return map;
    const moves = chess.moves({ square: selectedSquare, verbose: true });
    for (const m of moves) {
      const existing = map.get(m.to) ?? [];
      existing.push(m);
      map.set(m.to, existing);
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSquare, canInteract, sanHistory.length]);

  // Locate checked King square for crimson glow
  const checkedKingSquare = useMemo<Square | null>(() => {
    if (!inCheck) return null;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const cell = board[r][c];
        if (cell && cell.type === 'k' && cell.color === turnColor) {
          return cell.square;
        }
      }
    }
    return null;
  }, [board, inCheck, turnColor]);

  const checkGameCompletion = useCallback(() => {
    const c = chessRef.current;
    if (!c.isGameOver() || completedRef.current) return;
    completedRef.current = true;

    if (c.isCheckmate()) {
      const winnerColor: Color = c.turn() === 'w' ? 'b' : 'w';
      const winnerSeat = winnerColor === 'w' ? 0 : 1;
      const winner = winnerSeat === 0 ? seat0 : seat1;
      const didWin = sync.isOnline ? winnerSeat === sync.mySeatIndex : !winner.isAi;
      onComplete({
        outcome: didWin ? 'win' : 'loss',
        winnerSeat,
        winnerName: winner.name,
        score: Math.max(100, 400 - c.history().length * 2),
        summary: {
          'zh-TW': `${winner.name} 將殺對手獲勝！（共 ${c.history().length} 步）`,
          en: `Checkmate! ${winner.name} wins in ${c.history().length} plies!`,
          ja: `チェックメイト！${winner.name} の勝利！（${c.history().length} 手）`,
        },
      });
    } else {
      const reasonZh = c.isStalemate()
        ? '逼和（無子可動）'
        : c.isThreefoldRepetition()
          ? '三次重複局面和棋'
          : c.isInsufficientMaterial()
            ? '子力不足和棋'
            : '雙方和棋';
      const reasonEn = c.isStalemate()
        ? 'Stalemate'
        : c.isThreefoldRepetition()
          ? 'Threefold repetition'
          : c.isInsufficientMaterial()
            ? 'Insufficient material'
            : 'Draw';
      const reasonJa = c.isStalemate()
        ? 'ステイルメイト（引き分け）'
        : c.isThreefoldRepetition()
          ? '千日手（引き分け）'
          : c.isInsufficientMaterial()
            ? '戦力不足（引き分け）'
            : '引き分け';

      onComplete({
        outcome: 'draw',
        summary: {
          'zh-TW': `${reasonZh}！`,
          en: `${reasonEn} — Draw!`,
          ja: `${reasonJa}！`,
        },
      });
    }
  }, [onComplete, seat0, seat1]);

  const executeMove = useCallback(
    (from: Square, to: Square, promotion?: PieceSymbol, isRemote = false) => {
      try {
        const move = chessRef.current.move({ from, to, promotion });
        if (!move) return;
        const lm = { from: move.from, to: move.to };
        setLastMove(lm);
        setSelectedSquare(null);
        setPendingPromo(null);
        if (chessRef.current.inCheck()) {
          parlorAudio.playAlert();
        } else {
          parlorAudio.playWoodPiece();
        }
        setVersion((v) => v + 1);
        checkGameCompletion();
        if (sync.isOnline) {
          if (!isRemote) {
            sync.sendGameAction({ kind: 'move', from: move.from, to: move.to, promotion: move.promotion });
          }
          if (sync.isHost) {
            sync.sendGameBoardSync({ fen: chessRef.current.fen(), lastMove: lm });
          }
        }
      } catch {
        // Ignore illegal move
      }
    },
    [checkGameCompletion, sync],
  );
  executeMoveRef.current = executeMove;

  // Trigger AI asynchronously so UI never freezes (Host-only when online)
  useEffect(() => {
    if (gameOver || pendingPromo || !sync.shouldRunAi(activeSeat?.isAi ?? false)) {
      setAiThinking(false);
      return;
    }
    setAiThinking(true);
    const fenSnapshot = chessRef.current.fen();
    const aiColor = chessRef.current.turn();

    const timer = window.setTimeout(() => {
      const best = chooseChessMove(fenSnapshot, aiColor);
      setAiThinking(false);
      if (best) {
        executeMove(best.from, best.to, best.promotion);
      }
    }, 340);

    return () => window.clearTimeout(timer);
  }, [activeSeat?.isAi, executeMove, gameOver, pendingPromo, sanHistory.length, sync]);

  const handleSquareClick = (sq: Square) => {
    if (!canInteract) return;

    // If clicking a legal target of the currently selected piece
    if (selectedSquare && legalTargets.has(sq)) {
      const candidateMoves = legalTargets.get(sq)!;
      const isPromotion = candidateMoves.some((m) => Boolean(m.promotion));
      if (isPromotion) {
        parlorAudio.playUiClick();
        setPendingPromo({ from: selectedSquare, to: sq, color: turnColor });
      } else {
        executeMove(selectedSquare, sq);
      }
      return;
    }

    // Otherwise select own piece
    const piece = chessRef.current.get(sq);
    if (piece && piece.color === turnColor) {
      parlorAudio.playUiClick();
      setSelectedSquare(sq === selectedSquare ? null : sq);
    } else {
      setSelectedSquare(null);
    }
  };

  const handleUndo = () => {
    if (gameOver || aiThinking || pendingPromo || sanHistory.length === 0) return;
    const isVsAi = seat0.isAi || seat1.isAi;
    const steps = isVsAi ? Math.min(2, sanHistory.length) : 1;
    for (let i = 0; i < steps; i++) {
      chessRef.current.undo();
    }
    const verboseHist = chessRef.current.history({ verbose: true });
    const prevLast = verboseHist.length > 0 ? verboseHist[verboseHist.length - 1] : null;
    setLastMove(prevLast ? { from: prevLast.from, to: prevLast.to } : null);
    setSelectedSquare(null);
    parlorAudio.playUiClick();
    setVersion((v) => v + 1);
  };

  // Format move history into numbered pairs
  const movePairs = useMemo(() => {
    const pairs: { num: number; white: string; black?: string }[] = [];
    for (let i = 0; i < sanHistory.length; i += 2) {
      pairs.push({
        num: i / 2 + 1,
        white: sanHistory[i],
        black: sanHistory[i + 1],
      });
    }
    return pairs;
  }, [sanHistory]);

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
      {/* Top Status Bar */}
      <div className="pc-status-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <AvatarBadge
            avatarId={seat0.avatarId}
            size="sm"
            active={!gameOver && turnSeatIndex === 0}
            isAi={seat0.isAi}
            label={seat0.name}
            sublabel={pick({ 'zh-TW': '白方 ♔', en: 'White ♔', ja: '白 ♔' })}
          />
          <span style={{ color: 'var(--pc-gold)', opacity: 0.7, fontSize: '0.8rem' }}>VS</span>
          <AvatarBadge
            avatarId={seat1.avatarId}
            size="sm"
            active={!gameOver && turnSeatIndex === 1}
            isAi={seat1.isAi}
            label={seat1.name}
            sublabel={pick({ 'zh-TW': '黑方 ♚', en: 'Black ♚', ja: '黒 ♚' })}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ color: inCheck ? '#fda4af' : 'var(--pc-gold-bright)', fontSize: '0.86rem' }}>
            {gameOver
              ? chess.isCheckmate()
                ? pick({ 'zh-TW': '✦ 將殺！Checkmate!', en: '✦ Checkmate!', ja: '✦ チェックメイト！' })
                : pick({ 'zh-TW': '✦ 和棋 Draw', en: '✦ Draw', ja: '✦ 引き分け' })
              : aiThinking
                ? pick({
                    'zh-TW': `${activeSeat.name} 推演戰局中…`,
                    en: `${activeSeat.name} is thinking…`,
                    ja: `${activeSeat.name} が思考中…`,
                  })
                : inCheck
                  ? pick({
                      'zh-TW': `⚠ 將軍！輪到 ${activeSeat.name}`,
                      en: `⚠ Check! ${activeSeat.name} to move`,
                      ja: `⚠ チェック！${activeSeat.name} の番`,
                    })
                  : pick({
                      'zh-TW': `輪到 ${activeSeat.name}（${turnColor === 'w' ? '白棋' : '黑棋'}）`,
                      en: `${activeSeat.name}'s Turn (${turnColor === 'w' ? 'White' : 'Black'})`,
                      ja: `${activeSeat.name} の番（${turnColor === 'w' ? '白' : '黒'}）`,
                    })}
          </span>

          <button
            type="button"
            className="pc-btn pc-btn--sm"
            onClick={handleUndo}
            disabled={sync.isOnline || gameOver || aiThinking || Boolean(pendingPromo) || sanHistory.length === 0}
          >
            <Undo2 size={14} />
            {pick({ 'zh-TW': '悔棋', en: 'Undo', ja: '待った' })}
          </button>
        </div>
      </div>

      {/* Chess Board Frame */}
      <div
        className="pc-panel"
        style={{
          padding: 14,
          width: 'min(100%, 540px)',
          backgroundColor: '#2a1614',
          backgroundImage:
            'linear-gradient(155deg, rgba(58, 30, 22, 0.72) 0%, rgba(27, 14, 18, 0.86) 100%), var(--pc-tex-board-wood)',
          backgroundSize: 'cover, 280px 280px',
          border: '2px solid var(--pc-gold-border-strong)',
          boxShadow: '0 20px 48px rgba(0, 0, 0, 0.74), inset 0 1px 0 rgba(250, 227, 170, 0.28)',
        }}
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(8, 1fr)',
            borderRadius: 8,
            overflow: 'hidden',
            border: '2px solid rgba(226, 194, 125, 0.65)',
            aspectRatio: '1 / 1',
            userSelect: 'none',
          }}
        >
          {board.map((row, r) =>
            row.map((cell, c) => {
              const sq = `${FILES[c]}${RANKS[r]}` as Square;
              const isLight = (r + c) % 2 === 0;
              const isSelected = selectedSquare === sq;
              const isLegalTarget = legalTargets.has(sq);
              const isLast = lastMove !== null && (lastMove.from === sq || lastMove.to === sq);
              const isKingChecked = checkedKingSquare === sq;

              let tint = isLight
                ? 'linear-gradient(145deg, rgba(246, 232, 200, 0.76) 0%, rgba(232, 208, 166, 0.72) 100%)'
                : 'linear-gradient(145deg, rgba(96, 56, 30, 0.74) 0%, rgba(72, 38, 20, 0.78) 100%)';
              if (isLast) {
                tint = isLight
                  ? 'linear-gradient(145deg, rgba(236, 214, 126, 0.78) 0%, rgba(212, 184, 98, 0.76) 100%)'
                  : 'linear-gradient(145deg, rgba(144, 108, 42, 0.76) 0%, rgba(114, 82, 30, 0.8) 100%)';
              }
              if (isSelected) {
                tint =
                  'linear-gradient(145deg, rgba(216, 172, 74, 0.82) 0%, rgba(182, 136, 48, 0.82) 100%)';
              }

              return (
                <button
                  key={sq}
                  type="button"
                  onClick={() => handleSquareClick(sq)}
                  aria-label={sq}
                  style={{
                    position: 'relative',
                    width: '100%',
                    height: '100%',
                    backgroundColor: isLight ? '#ead8b8' : '#6c4226',
                    backgroundImage: isKingChecked
                      ? `radial-gradient(circle, rgba(244, 63, 94, 0.92) 0%, rgba(159, 18, 57, 0.78) 62%, transparent 100%), ${tint}, var(--pc-tex-board-wood)`
                      : `${tint}, var(--pc-tex-board-wood)`,
                    backgroundSize: isKingChecked
                      ? 'cover, cover, 260px 260px'
                      : 'cover, 260px 260px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: 0,
                    cursor: canInteract ? 'pointer' : 'default',
                    boxShadow: isSelected ? 'inset 0 0 0 2.5px #fff5cf' : undefined,
                  }}
                >
                  {/* Rank label on left edge */}
                  {c === 0 && (
                    <span
                      style={{
                        position: 'absolute',
                        top: 2,
                        left: 3,
                        fontSize: '0.58rem',
                        fontWeight: 800,
                        fontFamily: 'var(--pc-font-mono)',
                        color: isLight ? 'rgba(92, 56, 30, 0.72)' : 'rgba(246, 234, 206, 0.75)',
                        pointerEvents: 'none',
                      }}
                    >
                      {RANKS[r]}
                    </span>
                  )}

                  {/* File label on bottom edge */}
                  {r === 7 && (
                    <span
                      style={{
                        position: 'absolute',
                        bottom: 1,
                        right: 3,
                        fontSize: '0.58rem',
                        fontWeight: 800,
                        fontFamily: 'var(--pc-font-mono)',
                        color: isLight ? 'rgba(92, 56, 30, 0.72)' : 'rgba(246, 234, 206, 0.75)',
                        pointerEvents: 'none',
                      }}
                    >
                      {FILES[c]}
                    </span>
                  )}

                  {/* Piece */}
                  {cell && (
                    <span
                      style={{
                        fontSize: 'clamp(1.65rem, 6.4vw, 2.7rem)',
                        lineHeight: 1,
                        color: cell.color === 'w' ? '#fffdf7' : '#12101a',
                        textShadow:
                          cell.color === 'w'
                            ? '0 1px 0 #3a2312, 0 -1px 0 #3a2312, 1px 0 0 #3a2312, -1px 0 0 #3a2312, 0 3px 5px rgba(0,0,0,0.45)'
                            : '0 1px 0 rgba(250,227,170,0.5), 0 3px 6px rgba(0,0,0,0.5)',
                        transform: isSelected ? 'scale(1.09) translateY(-2px)' : 'none',
                        transition: 'transform 120ms ease',
                        pointerEvents: 'none',
                      }}
                    >
                      {PIECE_GLYPH[cell.color][cell.type]}
                    </span>
                  )}

                  {/* Legal Move Indicator */}
                  {isLegalTarget && !cell && (
                    <span
                      style={{
                        width: '28%',
                        height: '28%',
                        borderRadius: '50%',
                        background: 'rgba(20, 14, 38, 0.44)',
                        border: '2px solid rgba(250, 227, 170, 0.85)',
                        pointerEvents: 'none',
                      }}
                    />
                  )}
                  {isLegalTarget && cell && (
                    <span
                      style={{
                        position: 'absolute',
                        inset: '6%',
                        borderRadius: '50%',
                        border: '3px solid rgba(251, 113, 133, 0.92)',
                        boxShadow: '0 0 10px rgba(251, 113, 133, 0.6)',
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

      {/* Move History Pill Ribbon */}
      <div
        className="pc-panel"
        style={{
          width: 'min(100%, 540px)',
          padding: '8px 12px',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          overflowX: 'auto',
          whiteSpace: 'nowrap',
        }}
      >
        <span style={{ fontSize: '0.75rem', fontWeight: 800, color: 'var(--pc-gold)', flexShrink: 0 }}>
          {pick({ 'zh-TW': '棋譜', en: 'Moves', ja: '棋譜' })}
        </span>
        {movePairs.length === 0 ? (
          <span style={{ fontSize: '0.76rem', color: 'var(--pc-ivory-dim)' }}>
            {pick({ 'zh-TW': '白方先行…', en: 'White to open…', ja: '白から開始…' })}
          </span>
        ) : (
          movePairs.map((pair) => (
            <span
              key={pair.num}
              className="pc-tabular"
              style={{
                padding: '2px 8px',
                borderRadius: 999,
                background: 'rgba(226, 194, 125, 0.12)',
                border: '1px solid rgba(226, 194, 125, 0.28)',
                fontSize: '0.74rem',
                color: 'var(--pc-ivory)',
                flexShrink: 0,
              }}
            >
              <span style={{ color: 'var(--pc-gold)', marginRight: 4 }}>{pair.num}.</span>
              {pair.white}
              {pair.black ? ` ${pair.black}` : ''}
            </span>
          ))
        )}
      </div>

      {/* Pawn Promotion Modal */}
      {pendingPromo && (
        <div className="pc-modal-backdrop" role="dialog" aria-modal="true">
          <div className="pc-modal-card" style={{ maxWidth: 340, textAlign: 'center' }}>
            <div className="pc-modal-title" style={{ justifyContent: 'center' }}>
              ✦ {pick({ 'zh-TW': '選擇兵升變棋子', en: 'Pawn Promotion', ja: 'プロモーション選択' })}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10 }}>
              {(['q', 'r', 'b', 'n'] as const).map((piece) => (
                <button
                  key={piece}
                  type="button"
                  className="pc-btn pc-btn--gold"
                  style={{
                    flexDirection: 'column',
                    padding: '12px 6px',
                    gap: 4,
                  }}
                  onClick={() => executeMove(pendingPromo.from, pendingPromo.to, piece)}
                >
                  <span style={{ fontSize: '2rem', lineHeight: 1 }}>
                    {PIECE_GLYPH[pendingPromo.color][piece]}
                  </span>
                  <span style={{ fontSize: '0.72rem' }}>
                    {piece === 'q'
                      ? pick({ 'zh-TW': '皇后', en: 'Queen', ja: 'クイーン' })
                      : piece === 'r'
                        ? pick({ 'zh-TW': '城堡', en: 'Rook', ja: 'ルーク' })
                        : piece === 'b'
                          ? pick({ 'zh-TW': '主教', en: 'Bishop', ja: 'ビショップ' })
                          : pick({ 'zh-TW': '騎士', en: 'Knight', ja: 'ナイト' })}
                  </span>
                </button>
              ))}
            </div>
            <button
              type="button"
              className="pc-btn pc-btn--sm"
              onClick={() => setPendingPromo(null)}
            >
              {pick({ 'zh-TW': '取消', en: 'Cancel', ja: 'キャンセル' })}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
