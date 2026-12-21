import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n/I18nContext';
import { parlorAudio } from '../../systems/audio';
import type { GameComponentProps, LocalizedText } from '../../types/classics';

export type SudokuDifficulty = 'easy' | 'medium' | 'hard';

function shuffleNums<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function isValidPlacement(grid: number[][], r: number, c: number, num: number): boolean {
  for (let i = 0; i < 9; i++) {
    if (grid[r][i] === num || grid[i][c] === num) return false;
  }
  const br = Math.floor(r / 3) * 3;
  const bc = Math.floor(c / 3) * 3;
  for (let dr = 0; dr < 3; dr++) {
    for (let dc = 0; dc < 3; dc++) {
      if (grid[br + dr][bc + dc] === num) return false;
    }
  }
  return true;
}

function fillBoardBacktrack(grid: number[][]): boolean {
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      if (grid[r][c] === 0) {
        const candidates = shuffleNums([1, 2, 3, 4, 5, 6, 7, 8, 9]);
        for (const n of candidates) {
          if (isValidPlacement(grid, r, c, n)) {
            grid[r][c] = n;
            if (fillBoardBacktrack(grid)) return true;
            grid[r][c] = 0;
          }
        }
        return false;
      }
    }
  }
  return true;
}

function countSolutions(grid: number[][], limit: number): number {
  // MRV heuristic (pick empty cell with fewest candidates) for very fast uniqueness check
  let bestR = -1;
  let bestC = -1;
  let bestCands: number[] | null = null;

  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      if (grid[r][c] !== 0) continue;
      const cands: number[] = [];
      for (let n = 1; n <= 9; n++) {
        if (isValidPlacement(grid, r, c, n)) cands.push(n);
      }
      if (cands.length === 0) return 0;
      if (bestCands === null || cands.length < bestCands.length) {
        bestR = r;
        bestC = c;
        bestCands = cands;
        if (cands.length === 1) break;
      }
    }
    if (bestCands !== null && bestCands.length === 1) break;
  }

  if (bestCands === null) return 1;

  let count = 0;
  for (const n of bestCands) {
    grid[bestR][bestC] = n;
    count += countSolutions(grid, limit - count);
    grid[bestR][bestC] = 0;
    if (count >= limit) return count;
  }
  return count;
}

export function generateSudokuPuzzle(difficulty: SudokuDifficulty): {
  puzzle: number[][];
  solution: number[][];
} {
  const solution: number[][] = Array.from({ length: 9 }, () => Array(9).fill(0));

  // Seed diagonal 3x3 boxes independently first (no conflicts between them)
  for (let box = 0; box < 9; box += 3) {
    const nums = shuffleNums([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    let k = 0;
    for (let dr = 0; dr < 3; dr++) {
      for (let dc = 0; dc < 3; dc++) {
        solution[box + dr][box + dc] = nums[k++];
      }
    }
  }
  fillBoardBacktrack(solution);

  const puzzle = solution.map((row) => [...row]);
  const targetRemovals = difficulty === 'easy' ? 35 : difficulty === 'medium' ? 45 : 53;
  const cells = shuffleNums(Array.from({ length: 81 }, (_, idx) => [Math.floor(idx / 9), idx % 9] as const));

  let removed = 0;
  for (const [r, c] of cells) {
    if (removed >= targetRemovals) break;
    const backup = puzzle[r][c];
    puzzle[r][c] = 0;
    const testGrid = puzzle.map((row) => [...row]);
    if (countSolutions(testGrid, 2) === 1) {
      removed++;
    } else {
      puzzle[r][c] = backup;
    }
  }

  return { puzzle, solution };
}

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const DIFF_LABELS: Record<SudokuDifficulty, LocalizedText> = {
  easy: { 'zh-TW': '簡單', en: 'Easy', ja: '初級' },
  medium: { 'zh-TW': '普通', en: 'Medium', ja: '中級' },
  hard: { 'zh-TW': '困難', en: 'Hard', ja: '上級' },
};

export const SudokuGame: React.FC<GameComponentProps> = ({ seats, onComplete }) => {
  const { pick } = useI18n();
  const player = seats[0];

  const [difficulty, setDifficulty] = useState<SudokuDifficulty>('easy');
  const [gameData, setGameData] = useState(() => generateSudokuPuzzle('easy'));
  const [board, setBoard] = useState<number[][]>(() => gameData.puzzle.map((r) => [...r]));
  const [notes, setNotes] = useState<number[][][]>(() =>
    Array.from({ length: 9 }, () => Array.from({ length: 9 }, () => [])),
  );
  const [selected, setSelected] = useState<[number, number] | null>([0, 0]);
  const [noteMode, setNoteMode] = useState(false);
  const [hintsLeft, setHintsLeft] = useState(3);
  const [mistakes, setMistakes] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [finished, setFinished] = useState(false);

  const completedRef = useRef(false);

  const startNewPuzzle = useCallback((diff: SudokuDifficulty) => {
    parlorAudio.playUiClick();
    const next = generateSudokuPuzzle(diff);
    setDifficulty(diff);
    setGameData(next);
    setBoard(next.puzzle.map((r) => [...r]));
    setNotes(Array.from({ length: 9 }, () => Array.from({ length: 9 }, () => [])));
    setSelected([0, 0]);
    setHintsLeft(3);
    setMistakes(0);
    setElapsedSec(0);
    setFinished(false);
    completedRef.current = false;
  }, []);

  useEffect(() => {
    if (finished) return;
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [finished]);

  const conflictSet = useMemo(() => {
    const bad = new Set<string>();
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        const val = board[r][c];
        if (val === 0) continue;
        // Row/col/box duplicate check
        for (let i = 0; i < 9; i++) {
          if (i !== c && board[r][i] === val) bad.add(`${r},${c}`);
          if (i !== r && board[i][c] === val) bad.add(`${r},${c}`);
        }
        const br = Math.floor(r / 3) * 3;
        const bc = Math.floor(c / 3) * 3;
        for (let dr = 0; dr < 3; dr++) {
          for (let dc = 0; dc < 3; dc++) {
            const nr = br + dr;
            const nc = bc + dc;
            if ((nr !== r || nc !== c) && board[nr][nc] === val) {
              bad.add(`${r},${c}`);
            }
          }
        }
        // Also flag if non-given value doesn't match solution
        if (gameData.puzzle[r][c] === 0 && val !== gameData.solution[r][c]) {
          bad.add(`${r},${c}`);
        }
      }
    }
    return bad;
  }, [board, gameData]);

  const checkSolved = useCallback(
    (nextBoard: number[][]) => {
      for (let r = 0; r < 9; r++) {
        for (let c = 0; c < 9; c++) {
          if (nextBoard[r][c] !== gameData.solution[r][c]) return false;
        }
      }
      if (!completedRef.current) {
        completedRef.current = true;
        setFinished(true);
        parlorAudio.playWin();
        const base = difficulty === 'hard' ? 1200 : difficulty === 'medium' ? 900 : 650;
        const score = Math.max(100, base - elapsedSec - mistakes * 35 - (3 - hintsLeft) * 60);
        onComplete({
          outcome: 'win',
          score,
          winnerSeat: player?.seatIndex ?? 0,
          winnerName: player?.name ?? 'Player',
          medal: difficulty === 'hard' ? 'gold' : difficulty === 'medium' ? 'silver' : 'bronze',
          summary: {
            'zh-TW': `完成 ${pick(DIFF_LABELS[difficulty])} 數獨！用時 ${formatTimer(elapsedSec)}，得分 ${score}！`,
            en: `Solved ${pick(DIFF_LABELS[difficulty])} Sudoku in ${formatTimer(elapsedSec)} (Score ${score})!`,
            ja: `${pick(DIFF_LABELS[difficulty])}数独を ${formatTimer(elapsedSec)} でクリア！（スコア ${score}）`,
          },
        });
      }
      return true;
    },
    [difficulty, elapsedSec, gameData.solution, hintsLeft, mistakes, onComplete, pick, player],
  );

  const applyDigit = useCallback(
    (num: number) => {
      if (finished || !selected) return;
      const [r, c] = selected;
      if (gameData.puzzle[r][c] !== 0) return;

      if (noteMode) {
        parlorAudio.playUiClick();
        setNotes((prev) =>
          prev.map((row, rr) =>
            rr === r
              ? row.map((cell, cc) =>
                  cc === c
                    ? cell.includes(num)
                      ? cell.filter((x) => x !== num)
                      : [...cell, num].sort((a, b) => a - b)
                    : cell,
                )
              : row,
          ),
        );
        return;
      }

      const nextBoard = board.map((row, rr) => (rr === r ? row.map((v, cc) => (cc === c ? num : v)) : row));
      setBoard(nextBoard);

      if (num !== gameData.solution[r][c]) {
        parlorAudio.playLose();
        setMistakes((m) => m + 1);
      } else {
        parlorAudio.playWoodPiece();
        // Clear matching pencil notes in same row, col, and 3x3 box
        const br = Math.floor(r / 3) * 3;
        const bc = Math.floor(c / 3) * 3;
        setNotes((prev) =>
          prev.map((row, rr) =>
            row.map((cell, cc) => {
              if (rr === r && cc === c) return [];
              const sameBox = rr >= br && rr < br + 3 && cc >= bc && cc < bc + 3;
              if (rr === r || cc === c || sameBox) {
                return cell.filter((x) => x !== num);
              }
              return cell;
            }),
          ),
        );
        checkSolved(nextBoard);
      }
    },
    [board, checkSolved, finished, gameData.puzzle, gameData.solution, noteMode, selected],
  );

  const eraseSelected = useCallback(() => {
    if (finished || !selected) return;
    const [r, c] = selected;
    if (gameData.puzzle[r][c] !== 0) return;
    parlorAudio.playUiClick();
    setBoard((prev) => prev.map((row, rr) => (rr === r ? row.map((v, cc) => (cc === c ? 0 : v)) : row)));
    setNotes((prev) => prev.map((row, rr) => (rr === r ? row.map((v, cc) => (cc === c ? [] : v)) : row)));
  }, [finished, gameData.puzzle, selected]);

  const useHint = useCallback(() => {
    if (finished || hintsLeft <= 0) return;
    // Prefer selected cell if empty/wrong, otherwise first empty/wrong cell
    let target: [number, number] | null = null;
    if (selected && board[selected[0]][selected[1]] !== gameData.solution[selected[0]][selected[1]]) {
      target = selected;
    } else {
      for (let r = 0; r < 9 && !target; r++) {
        for (let c = 0; c < 9 && !target; c++) {
          if (board[r][c] !== gameData.solution[r][c]) target = [r, c];
        }
      }
    }
    if (!target) return;
    const [tr, tc] = target;
    const ans = gameData.solution[tr][tc];
    parlorAudio.playAlert();
    const nextBoard = board.map((row, rr) => (rr === tr ? row.map((v, cc) => (cc === tc ? ans : v)) : row));
    setBoard(nextBoard);
    setSelected([tr, tc]);
    setHintsLeft((h) => h - 1);
    setNotes((prev) => prev.map((row, rr) => (rr === tr ? row.map((v, cc) => (cc === tc ? [] : v)) : row)));
    checkSolved(nextBoard);
  }, [board, checkSolved, finished, gameData.solution, hintsLeft, selected]);

  // Keyboard navigation & input
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (finished) return;
      if (e.key >= '1' && e.key <= '9') {
        e.preventDefault();
        applyDigit(Number(e.key));
      } else if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') {
        e.preventDefault();
        eraseSelected();
      } else if (e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setNoteMode((v) => !v);
      } else if (selected && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
        const [r, c] = selected;
        if (e.key === 'ArrowUp') setSelected([(r + 8) % 9, c]);
        if (e.key === 'ArrowDown') setSelected([(r + 1) % 9, c]);
        if (e.key === 'ArrowLeft') setSelected([r, (c + 8) % 9]);
        if (e.key === 'ArrowRight') setSelected([r, (c + 1) % 9]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [applyDigit, eraseSelected, finished, selected]);

  const digitCounts = useMemo(() => {
    const counts = Array(10).fill(0);
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        const v = board[r][c];
        if (v >= 1 && v <= 9) counts[v]++;
      }
    }
    return counts;
  }, [board]);

  const selectedVal = selected ? board[selected[0]][selected[1]] : 0;

  return (
    <div style={{ width: '100%', maxWidth: 820, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
      {/* Top Bar */}
      <div className="pc-status-bar" style={{ maxWidth: '100%' }}>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          {(['easy', 'medium', 'hard'] as SudokuDifficulty[]).map((d) => (
            <button
              key={d}
              type="button"
              className={`pc-btn pc-btn--sm ${difficulty === d ? 'pc-btn--gold' : ''}`}
              onClick={() => startNewPuzzle(d)}
            >
              {pick(DIFF_LABELS[d])}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
          <span className="pc-tabular" style={{ color: '#fde68a' }}>
            ⏱ {formatTimer(elapsedSec)}
          </span>
          <span className="pc-tabular" style={{ color: mistakes > 0 ? '#fda4af' : 'var(--pc-ivory-muted)' }}>
            {pick({ 'zh-TW': `失誤：${mistakes}`, en: `Mistakes: ${mistakes}`, ja: `ミス：${mistakes}` })}
          </span>
        </div>
      </div>

      {/* Board + Controls */}
      <div
        style={{
          display: 'flex',
          gap: 18,
          flexWrap: 'wrap',
          justifyContent: 'center',
          alignItems: 'flex-start',
          width: '100%',
        }}
      >
        {/* 9x9 Luxury Cyber-Deck Gold-Bordered Sudoku Grid */}
        <div
          className="pc-panel"
          style={{
            padding: 12,
            backgroundColor: '#0e1328',
            backgroundImage:
              'linear-gradient(160deg, rgba(20, 24, 52, 0.7) 0%, rgba(9, 12, 26, 0.88) 100%), var(--pc-tex-cyber-grid)',
            backgroundSize: 'cover, 280px 280px',
            borderColor: 'rgba(0, 245, 255, 0.44)',
            boxShadow:
              '0 18px 44px rgba(0, 0, 0, 0.72), 0 0 24px rgba(0, 245, 255, 0.14), inset 0 1px 0 rgba(0, 245, 255, 0.28)',
          }}
        >
          <div
            className="pc-sudoku-grid"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(9, minmax(34px, 46px))',
              border: '2.5px solid #e2c27d',
              borderRadius: 6,
              overflow: 'hidden',
              backgroundColor: '#10152b',
              backgroundImage:
                'radial-gradient(ellipse at 50% 45%, rgba(20, 28, 56, 0.4) 0%, rgba(8, 11, 24, 0.72) 100%), var(--pc-tex-cyber-grid)',
              backgroundSize: 'cover, 260px 260px',
              boxShadow: 'inset 0 0 20px rgba(0, 0, 0, 0.55)',
            }}
          >
            {board.map((row, r) =>
              row.map((val, c) => {
                const isGiven = gameData.puzzle[r][c] !== 0;
                const isSel = selected?.[0] === r && selected?.[1] === c;
                const inPeer =
                  selected !== null &&
                  !isSel &&
                  (selected[0] === r ||
                    selected[1] === c ||
                    (Math.floor(selected[0] / 3) === Math.floor(r / 3) &&
                      Math.floor(selected[1] / 3) === Math.floor(c / 3)));
                const sameNum = selectedVal !== 0 && val === selectedVal && !isSel;
                const isConflict = conflictSet.has(`${r},${c}`);
                const cellNotes = notes[r][c];

                return (
                  <button
                    key={`${r}-${c}`}
                    type="button"
                    onClick={() => {
                      parlorAudio.playUiClick();
                      setSelected([r, c]);
                    }}
                    style={{
                      aspectRatio: '1 / 1',
                      width: '100%',
                      padding: 0,
                      position: 'relative',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderRight: c === 8 ? 'none' : c % 3 === 2 ? '2px solid #e2c27d' : '1px solid rgba(226,194,125,0.2)',
                      borderBottom: r === 8 ? 'none' : r % 3 === 2 ? '2px solid #e2c27d' : '1px solid rgba(226,194,125,0.2)',
                      background: isConflict
                        ? 'rgba(225, 29, 72, 0.38)'
                        : isSel
                          ? 'rgba(250, 227, 170, 0.28)'
                          : sameNum
                            ? 'rgba(16, 185, 129, 0.26)'
                            : inPeer
                              ? 'rgba(139, 92, 246, 0.16)'
                              : (Math.floor(r / 3) + Math.floor(c / 3)) % 2 === 0
                                ? 'rgba(255, 255, 255, 0.025)'
                                : 'transparent',
                      boxShadow: isConflict
                        ? 'inset 0 0 10px rgba(251, 113, 133, 0.85)'
                        : isSel
                          ? 'inset 0 0 0 2px #fae3aa'
                          : 'none',
                      color: isConflict
                        ? '#fecdd3'
                        : isGiven
                          ? '#f8f2e6'
                          : '#7dd3fc',
                      fontWeight: isGiven ? 900 : 700,
                      fontSize: '1.22rem',
                      fontFamily: 'var(--pc-font-mono)',
                    }}
                  >
                    {val !== 0 ? (
                      val
                    ) : cellNotes.length > 0 ? (
                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(3, 1fr)',
                          width: '92%',
                          height: '92%',
                          fontSize: '0.56rem',
                          lineHeight: 1.1,
                          color: '#d8b4fe',
                          alignItems: 'center',
                          justifyItems: 'center',
                        }}
                      >
                        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
                          <span key={n}>{cellNotes.includes(n) ? n : ''}</span>
                        ))}
                      </div>
                    ) : null}
                  </button>
                );
              }),
            )}
          </div>
        </div>

        {/* Right Control Pad */}
        <div className="pc-panel pc-sudoku-pad" style={{ width: 256, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
            {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => {
              const remaining = Math.max(0, 9 - digitCounts[n]);
              return (
                <button
                  key={n}
                  type="button"
                  disabled={finished}
                  className="pc-btn"
                  onClick={() => applyDigit(n)}
                  style={{
                    flexDirection: 'column',
                    gap: 1,
                    padding: '9px 6px',
                    opacity: remaining === 0 && !noteMode ? 0.45 : 1,
                  }}
                >
                  <span className="pc-tabular" style={{ fontSize: '1.18rem', color: '#fde68a' }}>
                    {n}
                  </span>
                  <span className="pc-tabular" style={{ fontSize: '0.64rem', color: 'var(--pc-ivory-dim)' }}>
                    {remaining}
                  </span>
                </button>
              );
            })}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button
              type="button"
              className={`pc-btn pc-btn--sm ${noteMode ? 'pc-btn--active' : ''}`}
              onClick={() => {
                parlorAudio.playUiClick();
                setNoteMode((v) => !v);
              }}
            >
              ✏️{' '}
              {pick({
                'zh-TW': noteMode ? '筆記：開' : '筆記草稿',
                en: noteMode ? 'Notes: ON' : 'Notes',
                ja: noteMode ? 'メモ：ON' : 'メモ',
              })}
            </button>
            <button type="button" className="pc-btn pc-btn--sm" onClick={eraseSelected} disabled={finished}>
              ⌫ {pick({ 'zh-TW': '清除', en: 'Erase', ja: '消去' })}
            </button>
          </div>

          <button
            type="button"
            className="pc-btn pc-btn--gold pc-btn--sm"
            disabled={finished || hintsLeft <= 0}
            onClick={useHint}
          >
            💡{' '}
            {pick({
              'zh-TW': `星界提示 (剩 ${hintsLeft} 次)`,
              en: `Hint (${hintsLeft} left)`,
              ja: `ヒント (残り ${hintsLeft})`,
            })}
          </button>

          <div style={{ fontSize: '0.74rem', color: 'var(--pc-ivory-muted)', lineHeight: 1.45 }}>
            {pick({
              'zh-TW': '支援鍵盤方向鍵移動、數字鍵 1–9 填入、N 切換筆記模式！',
              en: 'Tip: Use Arrow keys, 1–9 keys, Backspace to erase, and N for Notes!',
              ja: 'キーボードの矢印キー・1〜9・N(メモ切替)にも対応しています！',
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
