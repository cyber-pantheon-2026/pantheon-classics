import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/I18nContext';
import { parlorAudio } from '../../systems/audio';
import type { GameComponentProps, LocalizedText } from '../../types/classics';

type MinePresetKey = 'beginner' | 'intermediate' | 'expert';

interface MinePreset {
  key: MinePresetKey;
  rows: number;
  cols: number;
  mines: number;
  label: LocalizedText;
}

const PRESETS: MinePreset[] = [
  { key: 'beginner', rows: 9, cols: 9, mines: 10, label: { 'zh-TW': '初級 9×9 (10雷)', en: 'Beginner 9×9', ja: '初級 9×9' } },
  { key: 'intermediate', rows: 13, cols: 13, mines: 24, label: { 'zh-TW': '中級 13×13 (24雷)', en: 'Intermediate 13×13', ja: '中級 13×13' } },
  { key: 'expert', rows: 13, cols: 16, mines: 38, label: { 'zh-TW': '專家 16×13 (38雷)', en: 'Expert 16×13', ja: '上級 16×13' } },
];

interface CellState {
  hasMine: boolean;
  revealed: boolean;
  flagged: boolean;
  adjacent: number;
  exploded?: boolean;
}

const NUM_COLORS: Record<number, string> = {
  1: '#60a5fa',
  2: '#34d399',
  3: '#fb7185',
  4: '#c084fc',
  5: '#f59e0b',
  6: '#2dd4bf',
  7: '#f8fafc',
  8: '#94a3b8',
};

function createEmptyGrid(rows: number, cols: number): CellState[][] {
  return Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => ({
      hasMine: false,
      revealed: false,
      flagged: false,
      adjacent: 0,
    })),
  );
}

function populateMinesSafe(
  rows: number,
  cols: number,
  mines: number,
  safeR: number,
  safeC: number,
): CellState[][] {
  const grid = createEmptyGrid(rows, cols);
  const candidates: [number, number][] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (Math.abs(r - safeR) <= 1 && Math.abs(c - safeC) <= 1) continue;
      candidates.push([r, c]);
    }
  }
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }
  const count = Math.min(mines, candidates.length);
  for (let i = 0; i < count; i++) {
    const [mr, mc] = candidates[i];
    grid[mr][mc].hasMine = true;
  }

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (grid[r][c].hasMine) continue;
      let adj = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && grid[nr][nc].hasMine) adj++;
        }
      }
      grid[r][c].adjacent = adj;
    }
  }
  return grid;
}

function floodReveal(grid: CellState[][], startR: number, startC: number): void {
  const rows = grid.length;
  const cols = grid[0].length;
  const queue: [number, number][] = [[startR, startC]];
  while (queue.length > 0) {
    const [r, c] = queue.shift()!;
    const cell = grid[r][c];
    if (cell.revealed || cell.flagged) continue;
    cell.revealed = true;
    if (cell.adjacent === 0 && !cell.hasMine) {
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) {
            if (!grid[nr][nc].revealed && !grid[nr][nc].flagged && !grid[nr][nc].hasMine) {
              queue.push([nr, nc]);
            }
          }
        }
      }
    }
  }
}

export const MinesweeperGame: React.FC<GameComponentProps> = ({ seats, onComplete }) => {
  const { pick } = useI18n();
  const player = seats[0];

  const [preset, setPreset] = useState<MinePreset>(PRESETS[0]);
  const [grid, setGrid] = useState<CellState[][]>(() => createEmptyGrid(PRESETS[0].rows, PRESETS[0].cols));
  const [minesPlaced, setMinesPlaced] = useState(false);
  const [flagMode, setFlagMode] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [status, setStatus] = useState<'ready' | 'playing' | 'won' | 'lost'>('ready');

  const completedRef = useRef(false);

  const resetWithPreset = useCallback((nextPreset: MinePreset) => {
    parlorAudio.playUiClick();
    setPreset(nextPreset);
    setGrid(createEmptyGrid(nextPreset.rows, nextPreset.cols));
    setMinesPlaced(false);
    setElapsedSec(0);
    setStatus('ready');
    completedRef.current = false;
  }, []);

  useEffect(() => {
    if (status !== 'playing') return;
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [status]);

  const finalize = useCallback(
    (won: boolean, finalTime: number) => {
      if (completedRef.current) return;
      completedRef.current = true;
      setStatus(won ? 'won' : 'lost');
      if (won) {
        parlorAudio.playWin();
        const base = preset.key === 'expert' ? 1200 : preset.key === 'intermediate' ? 850 : 500;
        const score = Math.max(100, base - finalTime * 2);
        onComplete({
          outcome: 'win',
          score,
          winnerSeat: player?.seatIndex ?? 0,
          winnerName: player?.name ?? 'Player',
          medal: preset.key === 'expert' ? 'gold' : preset.key === 'intermediate' ? 'silver' : 'bronze',
          summary: {
            'zh-TW': `成功掃清星界地雷（${pick(preset.label)}）！用時 ${finalTime} 秒，得分 ${score}！`,
            en: `Cleared ${pick(preset.label)} in ${finalTime}s (Score ${score})!`,
            ja: `${pick(preset.label)} を ${finalTime} 秒でクリア！（スコア ${score}）`,
          },
        });
      } else {
        parlorAudio.playLose();
        onComplete({
          outcome: 'loss',
          score: 0,
          summary: {
            'zh-TW': `踩到星界暗雷了！再挑戰一次吧！`,
            en: `Boom! You triggered a hidden star-mine.`,
            ja: `星界地雷を踏んでしまいました！再挑戦しよう！`,
          },
        });
      }
    },
    [onComplete, pick, player, preset],
  );

  const evaluateBoard = useCallback(
    (nextGrid: CellState[][]) => {
      let hitMine = false;
      let safeUnrevealed = 0;
      for (const row of nextGrid) {
        for (const c of row) {
          if (c.revealed && c.hasMine) hitMine = true;
          if (!c.hasMine && !c.revealed) safeUnrevealed++;
        }
      }

      if (hitMine) {
        const revealedAll = nextGrid.map((row) =>
          row.map((c) => (c.hasMine ? { ...c, revealed: true } : c)),
        );
        setGrid(revealedAll);
        finalize(false, elapsedSec);
        return;
      }

      if (safeUnrevealed === 0) {
        const flaggedAll = nextGrid.map((row) =>
          row.map((c) => (c.hasMine ? { ...c, flagged: true } : c)),
        );
        setGrid(flaggedAll);
        finalize(true, elapsedSec);
        return;
      }

      setGrid(nextGrid);
    },
    [elapsedSec, finalize],
  );

  const toggleFlag = useCallback(
    (r: number, c: number) => {
      if (status === 'won' || status === 'lost') return;
      if (grid[r][c].revealed) return;
      parlorAudio.playUiClick();
      setGrid((prev) =>
        prev.map((row, rr) =>
          rr === r ? row.map((cell, cc) => (cc === c ? { ...cell, flagged: !cell.flagged } : cell)) : row,
        ),
      );
    },
    [grid, status],
  );

  const handleCellClick = useCallback(
    (r: number, c: number) => {
      if (status === 'won' || status === 'lost') return;
      const cell = grid[r][c];

      // Chord quick-reveal when clicking an already revealed number!
      if (cell.revealed && cell.adjacent > 0) {
        let adjFlags = 0;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const nr = r + dr;
            const nc = c + dc;
            if (nr >= 0 && nr < preset.rows && nc >= 0 && nc < preset.cols && grid[nr][nc].flagged) {
              adjFlags++;
            }
          }
        }
        if (adjFlags === cell.adjacent) {
          parlorAudio.playWoodPiece();
          const cloned = grid.map((row) => row.map((x) => ({ ...x })));
          for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
              const nr = r + dr;
              const nc = c + dc;
              if (nr >= 0 && nr < preset.rows && nc >= 0 && nc < preset.cols) {
                const nb = cloned[nr][nc];
                if (!nb.revealed && !nb.flagged) {
                  if (nb.hasMine) {
                    nb.revealed = true;
                    nb.exploded = true;
                  } else {
                    floodReveal(cloned, nr, nc);
                  }
                }
              }
            }
          }
          evaluateBoard(cloned);
        }
        return;
      }

      if (flagMode) {
        toggleFlag(r, c);
        return;
      }

      if (cell.flagged || cell.revealed) return;

      let working: CellState[][];
      if (!minesPlaced) {
        working = populateMinesSafe(preset.rows, preset.cols, preset.mines, r, c);
        setMinesPlaced(true);
        setStatus('playing');
      } else {
        working = grid.map((row) => row.map((x) => ({ ...x })));
      }

      if (working[r][c].hasMine) {
        working[r][c].revealed = true;
        working[r][c].exploded = true;
        evaluateBoard(working);
        return;
      }

      parlorAudio.playWoodPiece();
      floodReveal(working, r, c);
      evaluateBoard(working);
    },
    [evaluateBoard, flagMode, grid, minesPlaced, preset, status, toggleFlag],
  );

  const flaggedCount = grid.reduce(
    (sum, row) => sum + row.reduce((acc, c) => acc + (c.flagged ? 1 : 0), 0),
    0,
  );
  const minesRemaining = preset.mines - flaggedCount;
  const cellPx = preset.cols >= 16 ? 32 : preset.cols >= 13 ? 35 : 42;

  return (
    <div style={{ width: '100%', maxWidth: 860, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
      {/* Preset & Live Counters */}
      <div className="pc-status-bar" style={{ maxWidth: '100%' }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              className={`pc-btn pc-btn--sm ${preset.key === p.key ? 'pc-btn--gold' : ''}`}
              onClick={() => resetWithPreset(p)}
            >
              {pick(p.label)}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
          <span className="pc-tabular" style={{ color: '#fda4af', fontWeight: 800 }}>
            💣 {minesRemaining}
          </span>
          <span className="pc-tabular" style={{ color: '#fde68a', fontWeight: 800 }}>
            ⏱ {String(Math.floor(elapsedSec / 60)).padStart(2, '0')}:{String(elapsedSec % 60).padStart(2, '0')}
          </span>
        </div>
      </div>

      {/* Mode Bar */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center' }}>
        <button
          type="button"
          className={`pc-btn pc-btn--sm ${flagMode ? 'pc-btn--active' : ''}`}
          onClick={() => {
            parlorAudio.playUiClick();
            setFlagMode((v) => !v);
          }}
        >
          🚩{' '}
          {pick({
            'zh-TW': flagMode ? '插旗模式：開啟' : '切換插旗模式',
            en: flagMode ? 'Flag Mode: ON' : 'Flag Mode: OFF',
            ja: flagMode ? '旗モード：ON' : '旗モード切替',
          })}
        </button>
        <button type="button" className="pc-btn pc-btn--sm" onClick={() => resetWithPreset(preset)}>
          🔄 {pick({ 'zh-TW': '重新開局', en: 'New Field', ja: 'やり直す' })}
        </button>
        <span style={{ fontSize: '0.76rem', color: 'var(--pc-ivory-muted)' }}>
          {pick({
            'zh-TW': '首擊必安全！右鍵插旗，點擊已滿足數字可快速展開周圍！',
            en: 'First click is always safe! Right-click to flag; click satisfied numbers to chord-reveal!',
            ja: '初手は必ず安全！右クリックで旗、数字クリックで周囲を一括オープン！',
          })}
        </span>
      </div>

      {/* Minesweeper Board */}
      <div
        className="pc-panel"
        style={{
          padding: 14,
          overflowX: 'auto',
          maxWidth: '100%',
          backgroundColor: '#0e1328',
          backgroundImage:
            'linear-gradient(155deg, rgba(18, 24, 52, 0.68) 0%, rgba(8, 14, 28, 0.86) 100%), var(--pc-tex-cyber-grid)',
          backgroundSize: 'cover, 280px 280px',
          borderColor: 'rgba(0, 245, 255, 0.44)',
          boxShadow:
            '0 18px 44px rgba(0, 0, 0, 0.72), 0 0 24px rgba(0, 245, 255, 0.14), inset 0 1px 0 rgba(0, 245, 255, 0.28)',
        }}
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${preset.cols}, ${cellPx}px)`,
            gap: 3,
          }}
        >
          {grid.map((row, r) =>
            row.map((cell, c) => {
              const isRevealed = cell.revealed;
              return (
                <button
                  key={`${r}-${c}`}
                  type="button"
                  onClick={() => handleCellClick(r, c)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    toggleFlag(r, c);
                  }}
                  style={{
                    width: cellPx,
                    height: cellPx,
                    borderRadius: 6,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontFamily: 'var(--pc-font-mono)',
                    fontWeight: 900,
                    fontSize: cellPx >= 40 ? '1.05rem' : '0.9rem',
                    border: cell.exploded
                      ? '1.5px solid #fb7185'
                      : isRevealed
                        ? '1px solid rgba(226,194,125,0.14)'
                        : cell.flagged
                          ? '1.5px solid #f59e0b'
                          : '1px solid rgba(226,194,125,0.34)',
                    background: cell.exploded
                      ? 'rgba(225, 29, 72, 0.72)'
                      : isRevealed
                        ? 'rgba(7, 26, 22, 0.72)'
                        : cell.flagged
                          ? 'linear-gradient(145deg, rgba(64, 34, 88, 0.9), rgba(34, 18, 54, 0.95))'
                          : 'linear-gradient(145deg, rgba(46, 36, 86, 0.92), rgba(24, 17, 48, 0.96))',
                    boxShadow: isRevealed
                      ? 'inset 0 2px 5px rgba(0,0,0,0.45)'
                      : 'inset 0 1px 0 rgba(255,255,255,0.18), 0 2px 5px rgba(0,0,0,0.4)',
                    color: cell.hasMine ? '#fff' : NUM_COLORS[cell.adjacent] ?? '#f8fafc',
                    cursor: status === 'won' || status === 'lost' ? 'default' : 'pointer',
                  }}
                  aria-label={`Cell ${r + 1},${c + 1}`}
                >
                  {isRevealed ? (
                    cell.hasMine ? (
                      '✦'
                    ) : cell.adjacent > 0 ? (
                      cell.adjacent
                    ) : (
                      ''
                    )
                  ) : cell.flagged ? (
                    '🚩'
                  ) : (
                    ''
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
