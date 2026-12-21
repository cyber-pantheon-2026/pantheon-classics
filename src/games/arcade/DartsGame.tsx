import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AvatarBadge } from '../../components/AvatarBadge';
import { useI18n } from '../../i18n/I18nContext';
import { parlorAudio } from '../../systems/audio';
import { getSurfaceTextureSource } from '../../systems/textures';
import type { GameComponentProps, PartySeat } from '../../types/classics';

const SIZE = 460;
const CX = SIZE / 2;
const CY = SIZE / 2;
const R_BOARD = 214;
const R_DOUBLE_OUT = 172;
const R_DOUBLE_IN = 158;
const R_TRIPLE_OUT = 110;
const R_TRIPLE_IN = 96;
const R_BULL_OUTER = 25;
const R_BULL_INNER = 11;

const COUNT_UP_ROUNDS = 6;
const DARTS_PER_TURN = 3;

const SECTORS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5] as const;

type DartsMode = 'count_up' | '501';

interface DartHit {
  x: number;
  y: number;
  points: number;
  mult: 0 | 1 | 2 | 3;
  sector: number;
  label: string;
  isBull: boolean;
  flyT: number; // 0 -> 1 landing animation
  color: string;
}

interface DartState {
  mode: DartsMode;
  playerCount: number;
  scores: number[];
  turnStartScore: number;
  round: number; // 1-indexed
  currentPlayer: number;
  dartsThrownInTurn: number;
  turnDarts: DartHit[];
  aimX: number;
  aimY: number;
  swayT: number;
  turnPauseTimer: number;
  aiThrowTimer: number;
  calloutText: string;
  calloutSub: string;
  calloutColor: string;
  calloutAlpha: number;
  finished: boolean;
  winnerIdx: number | null;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function scoreDartAt(x: number, y: number): Omit<DartHit, 'x' | 'y' | 'flyT' | 'color'> {
  const dx = x - CX;
  const dy = y - CY;
  const r = Math.hypot(dx, dy);

  if (r <= R_BULL_INNER) {
    return { points: 50, mult: 2, sector: 25, label: 'BULLSEYE!', isBull: true };
  }
  if (r <= R_BULL_OUTER) {
    return { points: 25, mult: 1, sector: 25, label: 'OUTER BULL', isBull: true };
  }
  if (r > R_DOUBLE_OUT) {
    return { points: 0, mult: 0, sector: 0, label: 'MISS', isBull: false };
  }

  // Angle clockwise from 12 o'clock (-PI/2)
  const rawAngle = Math.atan2(dy, dx) + Math.PI / 2;
  const normAngle = ((rawAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const sectorIdx = Math.floor(((normAngle + Math.PI / 20) % (Math.PI * 2)) / (Math.PI / 10));
  const val = SECTORS[sectorIdx % 20];

  if (r >= R_DOUBLE_IN) {
    return { points: val * 2, mult: 2, sector: val, label: `DOUBLE ${val}!`, isBull: false };
  }
  if (r >= R_TRIPLE_IN && r <= R_TRIPLE_OUT) {
    return { points: val * 3, mult: 3, sector: val, label: `TRIPLE ${val}!`, isBull: false };
  }
  return { points: val, mult: 1, sector: val, label: `${val}`, isBull: false };
}

function getSectorCenterPoint(sectorVal: number, ringRadius: number): { x: number; y: number } {
  if (sectorVal === 25) return { x: CX, y: CY };
  const idx = SECTORS.indexOf(sectorVal as (typeof SECTORS)[number]);
  const angle = -Math.PI / 2 + (idx >= 0 ? idx : 0) * (Math.PI / 10);
  return {
    x: CX + Math.cos(angle) * ringRadius,
    y: CY + Math.sin(angle) * ringRadius,
  };
}

function gaussianRandom(): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

const SEAT_DART_COLORS = ['#38bdf8', '#fb7185', '#facc15', '#34d399'];

function createInitialState(mode: DartsMode, playerCount: number): DartState {
  const startScore = mode === '501' ? 501 : 0;
  return {
    mode,
    playerCount,
    scores: Array.from({ length: playerCount }, () => startScore),
    turnStartScore: startScore,
    round: 1,
    currentPlayer: 0,
    dartsThrownInTurn: 0,
    turnDarts: [],
    aimX: CX,
    aimY: CY - 103, // default hover over T20
    swayT: 0,
    turnPauseTimer: 0,
    aiThrowTimer: 0.75,
    calloutText: '',
    calloutSub: '',
    calloutColor: '#fae3aa',
    calloutAlpha: 0,
    finished: false,
    winnerIdx: null,
  };
}

export const DartsGame: React.FC<GameComponentProps> = ({
  seats,
  onComplete,
  onRequestRestart,
}) => {
  const { pick } = useI18n();
  const activeSeats: PartySeat[] = useMemo(
    () =>
      seats.length > 0
        ? seats.slice(0, 4)
        : [{ seatIndex: 0, name: 'P1', avatarId: 'gemini', isAi: false }],
    [seats],
  );

  const [mode, setMode] = useState<DartsMode>('count_up');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<DartState>(createInitialState('count_up', activeSeats.length));
  const completedRef = useRef(false);

  const [uiSnap, setUiSnap] = useState<{
    scores: number[];
    round: number;
    currentPlayer: number;
    dartsLeft: number;
    turnLabels: string[];
    finished: boolean;
    winnerIdx: number | null;
  }>(() => ({
    scores: activeSeats.map(() => 0),
    round: 1,
    currentPlayer: 0,
    dartsLeft: DARTS_PER_TURN,
    turnLabels: [],
    finished: false,
    winnerIdx: null,
  }));

  const syncUi = useCallback(() => {
    const st = stateRef.current;
    setUiSnap({
      scores: [...st.scores],
      round: st.round,
      currentPlayer: st.currentPlayer,
      dartsLeft: Math.max(0, DARTS_PER_TURN - st.dartsThrownInTurn),
      turnLabels: st.turnDarts.map((d) => (d.points > 0 ? `${d.label} (${d.points})` : 'MISS')),
      finished: st.finished,
      winnerIdx: st.winnerIdx,
    });
  }, []);

  const resetWithMode = useCallback(
    (nextMode: DartsMode) => {
      setMode(nextMode);
      stateRef.current = createInitialState(nextMode, activeSeats.length);
      completedRef.current = false;
      parlorAudio.playUiClick();
      syncUi();
    },
    [activeSeats.length, syncUi],
  );

  const finishMatch = useCallback(
    (winnerIdx: number, isTie = false) => {
      const st = stateRef.current;
      st.finished = true;
      st.winnerIdx = winnerIdx;
      syncUi();

      if (completedRef.current) return;
      completedRef.current = true;
      const winSeat = activeSeats[winnerIdx];
      const humanWon = !winSeat.isAi;
      if (humanWon || isTie) parlorAudio.playWin();
      else parlorAudio.playLose();

      const p0Score = st.scores[0] ?? 0;
      const winScore = st.scores[winnerIdx] ?? 0;
      const modeName = st.mode === '501' ? '501' : 'Count-Up';

      onComplete({
        outcome: isTie ? 'draw' : humanWon ? 'win' : 'loss',
        score: st.mode === '501' ? (winnerIdx === 0 ? 501 + Math.max(0, 15 - st.round) * 40 : 501 - p0Score) : p0Score,
        winnerSeat: winSeat.seatIndex,
        winnerName: winSeat.name,
        summary: isTie
          ? {
              'zh-TW': `射飛鏢 (${modeName}) 平手！最高分數 ${winScore} 分！`,
              en: `Darts (${modeName}) ended in a tie at ${winScore} pts!`,
              ja: `ダーツ (${modeName}) 引き分け！スコア ${winScore} 点！`,
            }
          : st.mode === '501'
            ? {
                'zh-TW': `${winSeat.name} 在第 ${st.round} 輪精準歸零，贏得 501 飛鏢勝利！`,
                en: `${winSeat.name} checked out 501 in round ${st.round}!`,
                ja: `${winSeat.name} がラウンド ${st.round} で 501 ゼロ上がり勝利！`,
              }
            : {
                'zh-TW': `${winSeat.name} 以 ${winScore} 分奪得 Count-Up 射飛鏢冠軍！`,
                en: `${winSeat.name} wins Count-Up Darts with ${winScore} points!`,
                ja: `${winSeat.name} が ${winScore} 点で Count-Up ダーツ優勝！`,
              },
      });
    },
    [activeSeats, onComplete, syncUi],
  );

  const throwDartAt = useCallback(
    (targetX: number, targetY: number) => {
      const st = stateRef.current;
      if (st.finished || st.turnPauseTimer > 0) return;

      const hit = scoreDartAt(targetX, targetY);
      const color = SEAT_DART_COLORS[st.currentPlayer % SEAT_DART_COLORS.length];
      st.turnDarts.push({
        x: targetX,
        y: targetY,
        ...hit,
        flyT: 0,
        color,
      });
      st.dartsThrownInTurn += 1;

      parlorAudio.playDartThud(hit.isBull);

      let busted = false;
      if (st.mode === 'count_up') {
        st.scores[st.currentPlayer] += hit.points;
        st.calloutText = hit.label;
        st.calloutSub = hit.points > 0 ? `+${hit.points}` : '0';
        st.calloutColor = hit.isBull ? '#fae3aa' : hit.mult === 3 ? '#34d399' : hit.mult === 2 ? '#38bdf8' : '#f8f2e6';
      } else {
        // 501 countdown
        const remaining = st.scores[st.currentPlayer] - hit.points;
        if (remaining < 0) {
          busted = true;
          st.scores[st.currentPlayer] = st.turnStartScore;
          st.calloutText = 'BUST!';
          st.calloutSub = `→ ${st.turnStartScore}`;
          st.calloutColor = '#fb7185';
          parlorAudio.playAlert();
        } else {
          st.scores[st.currentPlayer] = remaining;
          st.calloutText = remaining === 0 ? 'CHECKOUT! 🎯' : hit.label;
          st.calloutSub = remaining === 0 ? '0!' : `-${hit.points}`;
          st.calloutColor = remaining === 0 ? '#fae3aa' : hit.isBull ? '#fae3aa' : '#34d399';
          if (remaining === 0) {
            st.calloutAlpha = 1;
            finishMatch(st.currentPlayer, false);
            return;
          }
        }
      }
      st.calloutAlpha = 1;

      if (busted || st.dartsThrownInTurn >= DARTS_PER_TURN) {
        st.turnPauseTimer = 0.95;
      } else {
        st.aiThrowTimer = 0.62;
      }
      syncUi();
    },
    [finishMatch, syncUi],
  );

  const getCurrentCrosshair = useCallback((st: DartState) => {
    const swayX = Math.sin(st.swayT * 2.35) * 19;
    const swayY = Math.sin(st.swayT * 4.7 + 0.45) * 14;
    return {
      x: clamp(st.aimX + swayX, 18, SIZE - 18),
      y: clamp(st.aimY + swayY, 18, SIZE - 18),
    };
  }, []);

  const handleHumanThrow = useCallback(() => {
    parlorAudio.unlock();
    const st = stateRef.current;
    if (st.finished || st.turnPauseTimer > 0) return;
    if (activeSeats[st.currentPlayer]?.isAi) return;
    const { x, y } = getCurrentCrosshair(st);
    throwDartAt(x, y);
  }, [activeSeats, getCurrentCrosshair, throwDartAt]);

  const toCanvasCoords = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) * SIZE) / rect.width,
      y: ((clientY - rect.top) * SIZE) / rect.height,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pos = toCanvasCoords(e.clientX, e.clientY);
    if (!pos) return;
    const st = stateRef.current;
    st.aimX = clamp(pos.x, 26, SIZE - 26);
    st.aimY = clamp(pos.y, 26, SIZE - 26);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pos = toCanvasCoords(e.clientX, e.clientY);
    if (pos) {
      stateRef.current.aimX = clamp(pos.x, 26, SIZE - 26);
      stateRef.current.aimY = clamp(pos.y, 26, SIZE - 26);
    }
    handleHumanThrow();
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        handleHumanThrow();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleHumanThrow]);

  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const advanceTurn = (st: DartState) => {
      st.turnDarts = [];
      st.dartsThrownInTurn = 0;
      st.currentPlayer += 1;
      if (st.currentPlayer >= st.playerCount) {
        st.currentPlayer = 0;
        st.round += 1;
      }

      if (st.mode === 'count_up' && st.round > COUNT_UP_ROUNDS) {
        let bestIdx = 0;
        for (let i = 1; i < st.scores.length; i++) {
          if (st.scores[i] > st.scores[bestIdx]) bestIdx = i;
        }
        const bestVal = st.scores[bestIdx];
        const isTie = st.scores.filter((s) => s === bestVal).length > 1;
        finishMatch(bestIdx, isTie);
        return;
      }

      st.turnStartScore = st.scores[st.currentPlayer];
      st.aiThrowTimer = 0.7;
      syncUi();
    };

    const pickAiAimTarget = (st: DartState): { x: number; y: number } => {
      if (st.mode === '501') {
        const rem = st.scores[st.currentPlayer];
        if (rem === 50) return { x: CX, y: CY };
        if (rem === 25) return { x: CX + 16, y: CY };
        if (rem <= 20) return getSectorCenterPoint(rem, 134);
        if (rem <= 40 && rem % 2 === 0) return getSectorCenterPoint(rem / 2, 165);
        if (rem <= 60 && rem % 3 === 0) return getSectorCenterPoint(rem / 3, 103);
        if (rem < 60) return getSectorCenterPoint(Math.min(20, rem - 20 > 0 ? 20 : rem), 134);
      }
      // High-scoring target: Triple 20 (or occasional Bullseye for flair)
      if (Math.random() < 0.14) return { x: CX, y: CY };
      return getSectorCenterPoint(20, 103);
    };

    const step = (dt: number) => {
      const st = stateRef.current;
      st.swayT += dt;

      if (st.calloutAlpha > 0) {
        st.calloutAlpha = Math.max(0, st.calloutAlpha - dt * 0.9);
      }

      for (const d of st.turnDarts) {
        if (d.flyT < 1) d.flyT = Math.min(1, d.flyT + dt * 9);
      }

      if (st.finished) return;

      if (st.turnPauseTimer > 0) {
        st.turnPauseTimer -= dt;
        if (st.turnPauseTimer <= 0) {
          advanceTurn(st);
        }
        return;
      }

      if (activeSeats[st.currentPlayer]?.isAi) {
        st.aiThrowTimer -= dt;
        if (st.aiThrowTimer <= 0) {
          const target = pickAiAimTarget(st);
          const sigma = 18;
          const x = clamp(target.x + gaussianRandom() * sigma, 12, SIZE - 12);
          const y = clamp(target.y + gaussianRandom() * sigma, 12, SIZE - 12);
          throwDartAt(x, y);
        }
      }
    };

    const drawBoard = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const st = stateRef.current;

      // Parlor cabinet woodgrain + cyber-grid backdrop behind the dartboard
      const cabinetTex = getSurfaceTextureSource('boardWood');
      if (cabinetTex) {
        ctx.drawImage(cabinetTex, 0, 0, SIZE, SIZE);
      }
      const gridTex = getSurfaceTextureSource('cyberGrid');
      if (gridTex) {
        ctx.save();
        ctx.globalAlpha = 0.45;
        ctx.drawImage(gridTex, 0, 0, SIZE, SIZE);
        ctx.restore();
      }
      const bg = ctx.createRadialGradient(CX, CY, 40, CX, CY, SIZE * 0.65);
      bg.addColorStop(0, cabinetTex ? 'rgba(34, 20, 44, 0.56)' : '#18112d');
      bg.addColorStop(1, cabinetTex ? 'rgba(11, 7, 18, 0.84)' : '#090613');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, SIZE, SIZE);

      // Outer obsidian casing + gold bezel
      ctx.beginPath();
      ctx.arc(CX, CY, R_BOARD + 4, 0, Math.PI * 2);
      ctx.fillStyle = '#07060d';
      ctx.fill();
      ctx.strokeStyle = '#e2c27d';
      ctx.lineWidth = 3;
      ctx.stroke();

      // 20 Sectors (Single, Triple, Double)
      const slice = Math.PI / 10; // 18 deg
      for (let i = 0; i < 20; i++) {
        const startA = -Math.PI / 2 - slice / 2 + i * slice;
        const endA = startA + slice;
        const isEven = i % 2 === 0;
        const singleColor = isEven ? '#14131c' : '#f4ebd9';
        const ringColor = isEven ? '#dc2626' : '#16a34a';

        const drawArcBand = (rIn: number, rOut: number, color: string) => {
          ctx.beginPath();
          ctx.arc(CX, CY, rOut, startA, endA);
          ctx.arc(CX, CY, rIn, endA, startA, true);
          ctx.closePath();
          ctx.fillStyle = color;
          ctx.fill();
        };

        drawArcBand(R_BULL_OUTER, R_TRIPLE_IN, singleColor);
        drawArcBand(R_TRIPLE_IN, R_TRIPLE_OUT, ringColor);
        drawArcBand(R_TRIPLE_OUT, R_DOUBLE_IN, singleColor);
        drawArcBand(R_DOUBLE_IN, R_DOUBLE_OUT, ringColor);

        // Sector number on outer ring
        const midA = startA + slice / 2;
        const nx = CX + Math.cos(midA) * (R_DOUBLE_OUT + 22);
        const ny = CY + Math.sin(midA) * (R_DOUBLE_OUT + 22);
        ctx.fillStyle = '#fae3aa';
        ctx.font = '800 15px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(SECTORS[i]), nx, ny);
      }

      // Outer Bull (25) & Inner Bullseye (50)
      ctx.beginPath();
      ctx.arc(CX, CY, R_BULL_OUTER, 0, Math.PI * 2);
      ctx.fillStyle = '#16a34a';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(CX, CY, R_BULL_INNER, 0, Math.PI * 2);
      ctx.fillStyle = '#dc2626';
      ctx.fill();

      // Metallic spider wires
      ctx.strokeStyle = 'rgba(226, 206, 160, 0.72)';
      ctx.lineWidth = 1.25;
      for (const rad of [R_BULL_INNER, R_BULL_OUTER, R_TRIPLE_IN, R_TRIPLE_OUT, R_DOUBLE_IN, R_DOUBLE_OUT]) {
        ctx.beginPath();
        ctx.arc(CX, CY, rad, 0, Math.PI * 2);
        ctx.stroke();
      }
      for (let i = 0; i < 20; i++) {
        const a = -Math.PI / 2 - slice / 2 + i * slice;
        ctx.beginPath();
        ctx.moveTo(CX + Math.cos(a) * R_BULL_OUTER, CY + Math.sin(a) * R_BULL_OUTER);
        ctx.lineTo(CX + Math.cos(a) * R_DOUBLE_OUT, CY + Math.sin(a) * R_DOUBLE_OUT);
        ctx.stroke();
      }

      // Stuck darts from current turn
      for (const d of st.turnDarts) {
        const scale = 2.1 - d.flyT * 1.1;
        ctx.save();
        ctx.translate(d.x, d.y);
        ctx.scale(scale, scale);

        // Pin shadow
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(14, 18);
        ctx.strokeStyle = 'rgba(0,0,0,0.45)';
        ctx.lineWidth = 3;
        ctx.stroke();

        // Dart needle impact dot
        ctx.beginPath();
        ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = '#f8fafc';
        ctx.fill();

        // Dart barrel & fletching flights
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(12, -16);
        ctx.strokeStyle = '#e2c27d';
        ctx.lineWidth = 2.6;
        ctx.stroke();

        ctx.fillStyle = d.color;
        ctx.beginPath();
        ctx.moveTo(9, -12);
        ctx.lineTo(20, -18);
        ctx.lineTo(16, -24);
        ctx.lineTo(10, -21);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.restore();
      }

      // Dynamic Lissajous Crosshair for human player
      if (!st.finished && st.turnPauseTimer <= 0 && !activeSeats[st.currentPlayer]?.isAi) {
        const { x: chX, y: chY } = getCurrentCrosshair(st);

        // Subtle anchor ring
        ctx.save();
        ctx.strokeStyle = 'rgba(250, 227, 170, 0.28)';
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(st.aimX, st.aimY, 16, 0, Math.PI * 2);
        ctx.stroke();

        // Glowing live reticle
        ctx.setLineDash([]);
        ctx.strokeStyle = '#38bdf8';
        ctx.shadowColor = '#38bdf8';
        ctx.shadowBlur = 10;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(chX, chY, 11, 0, Math.PI * 2);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(chX - 16, chY);
        ctx.lineTo(chX - 5, chY);
        ctx.moveTo(chX + 5, chY);
        ctx.lineTo(chX + 16, chY);
        ctx.moveTo(chX, chY - 16);
        ctx.lineTo(chX, chY - 5);
        ctx.moveTo(chX, chY + 5);
        ctx.lineTo(chX, chY + 16);
        ctx.stroke();

        ctx.fillStyle = '#fae3aa';
        ctx.beginPath();
        ctx.arc(chX, chY, 2.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Hit Callout Popup
      if (st.calloutAlpha > 0.02) {
        ctx.save();
        ctx.globalAlpha = st.calloutAlpha;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = '#000000';
        ctx.shadowBlur = 14;
        ctx.font = '900 32px "Cinzel", "Plus Jakarta Sans", sans-serif';
        ctx.fillStyle = st.calloutColor;
        ctx.fillText(st.calloutText, CX, CY - 14);
        ctx.font = '800 22px "JetBrains Mono", monospace';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(st.calloutSub, CX, CY + 22);
        ctx.restore();
      }
    };

    const loop = (now: number) => {
      const dt = Math.min(0.033, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      step(dt);
      drawBoard();
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [activeSeats, finishMatch, getCurrentCrosshair, syncUi, throwDartAt]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, width: '100%' }}>
      {/* Mode Toggle + Round Info */}
      <div className="pc-status-bar" style={{ maxWidth: 680 }}>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            className={`pc-btn pc-btn--sm ${mode === 'count_up' ? 'pc-btn--active' : ''}`}
            onClick={() => resetWithMode('count_up')}
          >
            Count-Up ({COUNT_UP_ROUNDS}R)
          </button>
          <button
            type="button"
            className={`pc-btn pc-btn--sm ${mode === '501' ? 'pc-btn--active' : ''}`}
            onClick={() => resetWithMode('501')}
          >
            501
          </button>
        </div>

        <div className="pc-tabular" style={{ color: '#fae3aa', fontSize: '0.88rem' }}>
          {mode === 'count_up'
            ? pick({
                'zh-TW': `第 ${Math.min(uiSnap.round, COUNT_UP_ROUNDS)} / ${COUNT_UP_ROUNDS} 輪 ・ 剩餘 ${uiSnap.dartsLeft} 鏢`,
                en: `Round ${Math.min(uiSnap.round, COUNT_UP_ROUNDS)} / ${COUNT_UP_ROUNDS} · ${uiSnap.dartsLeft} darts left`,
                ja: `ラウンド ${Math.min(uiSnap.round, COUNT_UP_ROUNDS)} / ${COUNT_UP_ROUNDS} ・ 残り ${uiSnap.dartsLeft} 投`,
              })
            : pick({
                'zh-TW': `501 第 ${uiSnap.round} 輪 ・ 剩餘 ${uiSnap.dartsLeft} 鏢`,
                en: `501 Round ${uiSnap.round} · ${uiSnap.dartsLeft} darts left`,
                ja: `501 ラウンド ${uiSnap.round} ・ 残り ${uiSnap.dartsLeft} 投`,
              })}
        </div>
      </div>

      {/* Player Score Strip */}
      <div
        className="pc-seats-grid-4"
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${Math.min(activeSeats.length, 4)}, minmax(0, 1fr))`,
          gap: 8,
          width: '100%',
          maxWidth: 680,
        }}
      >
        {activeSeats.map((seat, idx) => {
          const isTurn = idx === uiSnap.currentPlayer && !uiSnap.finished;
          return (
            <div
              key={seat.seatIndex}
              className="pc-panel"
              style={{
                padding: '8px 10px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 5,
                borderColor: isTurn ? '#fae3aa' : undefined,
                boxShadow: isTurn ? '0 0 18px rgba(250, 227, 170, 0.25)' : undefined,
              }}
            >
              <AvatarBadge
                avatarId={seat.avatarId}
                size="sm"
                active={isTurn || uiSnap.winnerIdx === idx}
                isAi={seat.isAi}
                label={seat.name}
              />
              <div className="pc-tabular" style={{ fontSize: '1.35rem', fontWeight: 900, color: '#fae3aa' }}>
                {uiSnap.scores[idx]}
              </div>
            </div>
          );
        })}
      </div>

      {/* Dartboard Canvas */}
      <div className="pc-canvas-frame" style={{ width: '100%', maxWidth: 440 }}>
        <canvas
          ref={canvasRef}
          width={SIZE}
          height={SIZE}
          onPointerMove={handlePointerMove}
          onPointerDown={handlePointerDown}
          style={{
            width: '100%',
            maxWidth: '100%',
            height: 'auto',
            display: 'block',
            touchAction: 'none',
            cursor: 'crosshair',
          }}
        />
      </div>

      {/* Turn Dart Log & Controls */}
      <div
        className="pc-panel"
        style={{
          width: '100%',
          maxWidth: 680,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.78rem', color: 'rgba(248,242,230,0.7)' }}>
              {pick({ 'zh-TW': '本輪投擲：', en: 'This Turn:', ja: 'このターン：' })}
            </span>
            {uiSnap.turnLabels.length === 0 ? (
              <span style={{ fontSize: '0.78rem', color: 'rgba(248,242,230,0.45)' }}>—</span>
            ) : (
              uiSnap.turnLabels.map((lbl, i) => (
                <span key={i} className="pc-players-pill pc-tabular">
                  {lbl}
                </span>
              ))
            )}
          </div>
          <span style={{ fontSize: '0.75rem', color: 'rgba(248, 242, 230, 0.68)' }}>
            {pick({
              'zh-TW': '移動準星瞄準，抓準 8 字晃動時機點擊鏢靶（或按 Space）射出飛鏢！',
              en: 'Aim with pointer and click board (or Space) to release during the figure-8 sway!',
              ja: '照準を動かし、8の字の揺れに合わせてクリック（またはSpace）で投擲！',
            })}
          </span>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className="pc-btn pc-btn--sm pc-btn--gold"
            disabled={uiSnap.finished || activeSeats[uiSnap.currentPlayer]?.isAi}
            onClick={handleHumanThrow}
          >
            {pick({ 'zh-TW': '射出飛鏢', en: 'Throw Dart', ja: '投げる' })}
          </button>
          <button type="button" className="pc-btn pc-btn--sm" onClick={() => resetWithMode(mode)}>
            {pick({ 'zh-TW': '重開', en: 'Reset', ja: 'リセット' })}
          </button>
          {uiSnap.finished && (
            <button type="button" className="pc-btn pc-btn--sm pc-btn--gold" onClick={onRequestRestart}>
              {pick({ 'zh-TW': '再來一局', en: 'Play Again', ja: 'もう一度' })}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
