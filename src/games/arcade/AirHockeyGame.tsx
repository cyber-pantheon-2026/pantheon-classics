import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AvatarBadge } from '../../components/AvatarBadge';
import { useI18n } from '../../i18n/I18nContext';
import { parlorAudio } from '../../systems/audio';
import { useOnlineGameSync } from '../../systems/multiplayer';
import { getSurfaceTextureSource } from '../../systems/textures';
import type { GameComponentProps, PartySeat } from '../../types/classics';

const W = 520;
const H = 720;
const WALL = 18;
const GOAL_W = 184;
const MALLET_R = 29;
const PUCK_R = 19;
const WIN_GOALS = 7;
const MAX_PUCK_SPEED = 1120;
const MAX_MALLET_SPEED = 980;
const PUCK_FRICTION = 0.994;

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
}

interface TrailPoint {
  x: number;
  y: number;
}

interface RinkState {
  puckX: number;
  puckY: number;
  puckVx: number;
  puckVy: number;
  p1X: number;
  p1Y: number;
  p1Vx: number;
  p1Vy: number;
  p1TargetX: number;
  p1TargetY: number;
  p2X: number;
  p2Y: number;
  p2Vx: number;
  p2Vy: number;
  p2TargetX: number;
  p2TargetY: number;
  scores: [number, number];
  pauseTimer: number;
  flashText: string;
  flashColor: string;
  flashAlpha: number;
  sparks: Spark[];
  trail: TrailPoint[];
  finished: boolean;
  lastServeTo: 0 | 1;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function createInitialRink(): RinkState {
  return {
    puckX: W / 2,
    puckY: H / 2,
    puckVx: 0,
    puckVy: 0,
    p1X: W / 2,
    p1Y: H - 110,
    p1Vx: 0,
    p1Vy: 0,
    p1TargetX: W / 2,
    p1TargetY: H - 110,
    p2X: W / 2,
    p2Y: 110,
    p2Vx: 0,
    p2Vy: 0,
    p2TargetX: W / 2,
    p2TargetY: 110,
    scores: [0, 0],
    pauseTimer: 0.75,
    flashText: 'FACE OFF!',
    flashColor: '#fae3aa',
    flashAlpha: 1,
    sparks: [],
    trail: [],
    finished: false,
    lastServeTo: 0,
  };
}

export const AirHockeyGame: React.FC<GameComponentProps> = ({
  seats,
  onComplete,
  onRequestRestart,
}) => {
  const { pick } = useI18n();

  const p1Seat: PartySeat = useMemo(
    () =>
      seats[0] ?? {
        seatIndex: 0,
        name: 'P1',
        avatarId: 'gemini',
        isAi: false,
      },
    [seats],
  );
  const p2Seat: PartySeat = useMemo(
    () =>
      seats[1] ?? {
        seatIndex: 1,
        name: 'AI',
        avatarId: 'chatgpt',
        isAi: true,
      },
    [seats],
  );

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<RinkState>(createInitialRink());
  const keysRef = useRef<Set<string>>(new Set());
  const pointersRef = useRef<Map<number, { half: 0 | 1 }>>(new Map());
  const completedRef = useRef(false);

  const [scores, setScores] = useState<[number, number]>([0, 0]);
  const [winnerIdx, setWinnerIdx] = useState<number | null>(null);

  const lastNetEmitRef = useRef<number>(0);
  const remoteSnapshotRef = useRef<{
    puckX: number;
    puckY: number;
    p1X: number;
    p1Y: number;
    p2X: number;
    p2Y: number;
    scores: [number, number];
    pauseTimer: number;
    flashText: string;
    flashColor: string;
    flashAlpha: number;
    finished: boolean;
  } | null>(null);

  const sync = useOnlineGameSync({
    gameId: 'air_hockey',
    onRemoteAction: (payload) => {
      if (!sync.isHost) return;
      if (payload.kind === 'paddle' && typeof payload.x === 'number' && typeof payload.y === 'number') {
        const st = stateRef.current;
        st.p2TargetX = clamp(payload.x, WALL + MALLET_R, W - WALL - MALLET_R);
        st.p2TargetY = clamp(payload.y, WALL + MALLET_R, H / 2 - MALLET_R);
      }
    },
    onRemoteBoardSync: (payload) => {
      if (sync.isHost) return;
      if (typeof payload.puckX !== 'number' || typeof payload.puckY !== 'number') return;
      const nextScores: [number, number] = Array.isArray(payload.scores) && payload.scores.length === 2
        ? [Number(payload.scores[0]), Number(payload.scores[1])]
        : [stateRef.current.scores[0], stateRef.current.scores[1]];

      remoteSnapshotRef.current = {
        puckX: payload.puckX,
        puckY: payload.puckY,
        p1X: typeof payload.p1X === 'number' ? payload.p1X : stateRef.current.p1X,
        p1Y: typeof payload.p1Y === 'number' ? payload.p1Y : stateRef.current.p1Y,
        p2X: typeof payload.p2X === 'number' ? payload.p2X : stateRef.current.p2X,
        p2Y: typeof payload.p2Y === 'number' ? payload.p2Y : stateRef.current.p2Y,
        scores: nextScores,
        pauseTimer: typeof payload.pauseTimer === 'number' ? payload.pauseTimer : 0,
        flashText: typeof payload.flashText === 'string' ? payload.flashText : '',
        flashColor: typeof payload.flashColor === 'string' ? payload.flashColor : '#fae3aa',
        flashAlpha: typeof payload.flashAlpha === 'number' ? payload.flashAlpha : 0,
        finished: Boolean(payload.finished),
      };

      const st = stateRef.current;
      if (nextScores[0] !== st.scores[0] || nextScores[1] !== st.scores[1]) {
        st.scores = [nextScores[0], nextScores[1]];
        setScores([nextScores[0], nextScores[1]]);
        parlorAudio.playAlert();
      }
      if (payload.finished && !completedRef.current) {
        completedRef.current = true;
        st.finished = true;
        const winner: 0 | 1 = nextScores[0] >= nextScores[1] ? 0 : 1;
        setWinnerIdx(winner);
        const winnerSeat = winner === 0 ? p1Seat : p2Seat;
        const didWin = winner === sync.mySeatIndex;
        if (didWin) parlorAudio.playWin();
        else parlorAudio.playLose();
        onComplete({
          outcome: didWin ? 'win' : 'loss',
          score: nextScores[sync.mySeatIndex] * 100,
          winnerSeat: winnerSeat.seatIndex,
          winnerName: winnerSeat.name,
          summary: {
            'zh-TW': `${winnerSeat.name} 以 ${nextScores[0]} : ${nextScores[1]} 贏得星光空氣曲棍球對決！`,
            en: `${winnerSeat.name} wins the Astral Air Hockey match ${nextScores[0]}–${nextScores[1]}!`,
            ja: `${winnerSeat.name} が ${nextScores[0]} - ${nextScores[1]} でエアホッケー勝利！`,
          },
        });
      }
    },
  });

  const spawnSparks = useCallback((x: number, y: number, color: string, count = 12) => {
    const st = stateRef.current;
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 90 + Math.random() * 290;
      const maxLife = 0.22 + Math.random() * 0.24;
      st.sparks.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: maxLife,
        maxLife,
        color,
      });
    }
    if (st.sparks.length > 140) {
      st.sparks.splice(0, st.sparks.length - 140);
    }
  }, []);

  const resetRink = useCallback(() => {
    stateRef.current = createInitialRink();
    completedRef.current = false;
    setScores([0, 0]);
    setWinnerIdx(null);
    parlorAudio.playUiClick();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        if (!p2Seat.isAi || k.startsWith('arrow')) {
          e.preventDefault();
        }
        keysRef.current.add(k);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.key.toLowerCase());
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [p2Seat.isAi]);

  const toCanvasCoords = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const scaleX = W / rect.width;
    const scaleY = H / rect.height;
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY,
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    parlorAudio.unlock();
    const pos = toCanvasCoords(e.clientX, e.clientY);
    if (!pos) return;
    e.currentTarget.setPointerCapture(e.pointerId);

    const half: 0 | 1 = sync.isOnline
      ? sync.mySeatIndex === 1
        ? 1
        : 0
      : !p2Seat.isAi && pos.y < H / 2
        ? 1
        : 0;
    pointersRef.current.set(e.pointerId, { half });
    const st = stateRef.current;
    if (half === 0) {
      st.p1TargetX = clamp(pos.x, WALL + MALLET_R, W - WALL - MALLET_R);
      st.p1TargetY = clamp(pos.y, H / 2 + MALLET_R, H - WALL - MALLET_R);
    } else {
      st.p2TargetX = clamp(pos.x, WALL + MALLET_R, W - WALL - MALLET_R);
      st.p2TargetY = clamp(pos.y, WALL + MALLET_R, H / 2 - MALLET_R);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pos = toCanvasCoords(e.clientX, e.clientY);
    if (!pos) return;
    const st = stateRef.current;
    const tracked = pointersRef.current.get(e.pointerId);

    if (tracked) {
      if (tracked.half === 0) {
        st.p1TargetX = clamp(pos.x, WALL + MALLET_R, W - WALL - MALLET_R);
        st.p1TargetY = clamp(pos.y, H / 2 + MALLET_R, H - WALL - MALLET_R);
      } else {
        st.p2TargetX = clamp(pos.x, WALL + MALLET_R, W - WALL - MALLET_R);
        st.p2TargetY = clamp(pos.y, WALL + MALLET_R, H / 2 - MALLET_R);
      }
      return;
    }

    // Desktop hover tracking (online Guest controls P2 top half; Host/Solo controls P1 bottom half)
    if (e.pointerType === 'mouse') {
      if (sync.isOnline && sync.mySeatIndex === 1) {
        st.p2TargetX = clamp(pos.x, WALL + MALLET_R, W - WALL - MALLET_R);
        st.p2TargetY = clamp(pos.y, WALL + MALLET_R, H / 2 - MALLET_R);
      } else if (sync.isOnline || p2Seat.isAi || pos.y >= H / 2 - 20) {
        st.p1TargetX = clamp(pos.x, WALL + MALLET_R, W - WALL - MALLET_R);
        st.p1TargetY = clamp(pos.y, H / 2 + MALLET_R, H - WALL - MALLET_R);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    pointersRef.current.delete(e.pointerId);
  };

  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const finishMatch = (winner: 0 | 1) => {
      if (completedRef.current) return;
      completedRef.current = true;
      const st = stateRef.current;
      st.finished = true;
      setWinnerIdx(winner);

      const winnerSeat = winner === 0 ? p1Seat : p2Seat;
      const humanWon = sync.isOnline ? winner === sync.mySeatIndex : !winnerSeat.isAi;
      if (humanWon) {
        parlorAudio.playWin();
      } else {
        parlorAudio.playLose();
      }

      if (sync.isOnline && sync.isHost) {
        sync.sendGameBoardSync({
          puckX: st.puckX,
          puckY: st.puckY,
          p1X: st.p1X,
          p1Y: st.p1Y,
          p2X: st.p2X,
          p2Y: st.p2Y,
          scores: st.scores,
          pauseTimer: st.pauseTimer,
          flashText: st.flashText,
          flashColor: st.flashColor,
          flashAlpha: st.flashAlpha,
          finished: true,
        });
      }

      onComplete({
        outcome: humanWon ? 'win' : 'loss',
        score: st.scores[0] * 100 - st.scores[1] * 25 + (winner === 0 ? 500 : 0),
        winnerSeat: winnerSeat.seatIndex,
        winnerName: winnerSeat.name,
        summary: {
          'zh-TW': `${winnerSeat.name} 以 ${st.scores[0]} : ${st.scores[1]} 贏得星光空氣曲棍球對決！`,
          en: `${winnerSeat.name} wins the Astral Air Hockey match ${st.scores[0]}–${st.scores[1]}!`,
          ja: `${winnerSeat.name} が ${st.scores[0]} - ${st.scores[1]} でエアホッケー勝利！`,
        },
      });
    };

    const resolveMalletPuck = (
      st: RinkState,
      mx: number,
      my: number,
      mvx: number,
      mvy: number,
      sparkColor: string,
    ) => {
      const dx = st.puckX - mx;
      const dy = st.puckY - my;
      const distSq = dx * dx + dy * dy;
      const minDist = MALLET_R + PUCK_R;

      if (distSq < minDist * minDist && distSq > 0.0001) {
        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const ny = dy / dist;

        // Separate puck from mallet
        const overlap = minDist - dist;
        st.puckX += nx * (overlap + 0.6);
        st.puckY += ny * (overlap + 0.6);

        // Relative velocity along normal
        const rvx = st.puckVx - mvx;
        const rvy = st.puckVy - mvy;
        const velAlongNormal = rvx * nx + rvy * ny;

        if (velAlongNormal < 0) {
          const restitution = 0.92;
          const impulse = -(1 + restitution) * velAlongNormal;
          st.puckVx += impulse * nx + mvx * 0.42;
          st.puckVy += impulse * ny + mvy * 0.42;
        } else {
          // Mallet pushing puck forward
          st.puckVx += mvx * 0.65 + nx * 120;
          st.puckVy += mvy * 0.65 + ny * 120;
        }

        const speed = Math.hypot(st.puckVx, st.puckVy);
        if (speed > MAX_PUCK_SPEED) {
          const s = MAX_PUCK_SPEED / speed;
          st.puckVx *= s;
          st.puckVy *= s;
        } else if (speed < 190) {
          st.puckVx += nx * 160;
          st.puckVy += ny * 160;
        }

        parlorAudio.playBilliardClack(clamp(speed / 650, 0.35, 1.1));
        spawnSparks(mx + nx * MALLET_R, my + ny * MALLET_R, sparkColor, 10);
      }
    };

    const stepPhysics = (dt: number) => {
      const st = stateRef.current;

      // Update sparks
      for (let i = st.sparks.length - 1; i >= 0; i--) {
        const sp = st.sparks[i];
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.vx *= 0.94;
        sp.vy *= 0.94;
        sp.life -= dt;
        if (sp.life <= 0) st.sparks.splice(i, 1);
      }

      if (st.flashAlpha > 0) {
        st.flashAlpha = Math.max(0, st.flashAlpha - dt * 1.15);
      }

      if (st.finished) return;

      // Keyboard controls
      const keys = keysRef.current;
      const kbSpeed = 620;
      if (keys.has('arrowleft')) st.p1TargetX -= kbSpeed * dt;
      if (keys.has('arrowright')) st.p1TargetX += kbSpeed * dt;
      if (keys.has('arrowup')) st.p1TargetY -= kbSpeed * dt;
      if (keys.has('arrowdown')) st.p1TargetY += kbSpeed * dt;
      st.p1TargetX = clamp(st.p1TargetX, WALL + MALLET_R, W - WALL - MALLET_R);
      st.p1TargetY = clamp(st.p1TargetY, H / 2 + MALLET_R, H - WALL - MALLET_R);

      if (!p2Seat.isAi) {
        if (keys.has('a')) st.p2TargetX -= kbSpeed * dt;
        if (keys.has('d')) st.p2TargetX += kbSpeed * dt;
        if (keys.has('w')) st.p2TargetY -= kbSpeed * dt;
        if (keys.has('s')) st.p2TargetY += kbSpeed * dt;
        st.p2TargetX = clamp(st.p2TargetX, WALL + MALLET_R, W - WALL - MALLET_R);
        st.p2TargetY = clamp(st.p2TargetY, WALL + MALLET_R, H / 2 - MALLET_R);
      } else {
        // Smart Goalie / Striker AI in top half
        const puckInTop = st.puckY < H / 2 + 25;
        const puckComingUp = st.puckVy < -35;

        if (st.pauseTimer > 0) {
          st.p2TargetX = W / 2;
          st.p2TargetY = 105;
        } else if (puckInTop && st.puckY > st.p2Y - 14) {
          // Strike puck with subtle bank-shot offset toward bottom goal
          const aimBank = st.puckX < W / 2 ? -10 : 10;
          st.p2TargetX = clamp(st.puckX + aimBank, WALL + MALLET_R + 6, W - WALL - MALLET_R - 6);
          st.p2TargetY = clamp(st.puckY - 12, WALL + MALLET_R + 6, H / 2 - MALLET_R - 4);
        } else if (puckInTop && st.puckY <= st.p2Y - 14) {
          // Puck slipped behind AI — recover around it without own-goaling
          const sideOffset = st.puckX < W / 2 ? 52 : -52;
          st.p2TargetX = clamp(st.puckX + sideOffset, WALL + MALLET_R + 10, W - WALL - MALLET_R - 10);
          st.p2TargetY = WALL + MALLET_R + 26;
        } else if (puckComingUp) {
          // Predict intercept X at crease Y
          const interceptY = 112;
          const tHit = (interceptY - st.puckY) / Math.min(-40, st.puckVy);
          let predX = st.puckX + st.puckVx * clamp(tHit, 0, 0.75);
          if (predX < WALL + PUCK_R) predX = 2 * (WALL + PUCK_R) - predX;
          if (predX > W - WALL - PUCK_R) predX = 2 * (W - WALL - PUCK_R) - predX;
          st.p2TargetX = clamp(predX, W / 2 - GOAL_W * 0.62, W / 2 + GOAL_W * 0.62);
          st.p2TargetY = 102;
        } else {
          // Patrol crease
          st.p2TargetX = clamp(W / 2 + (st.puckX - W / 2) * 0.45, W / 2 - 90, W / 2 + 90);
          st.p2TargetY = 92;
        }
      }

      // Move mallets smoothly with velocity cap
      const moveMallet = (
        cx: number,
        cy: number,
        tx: number,
        ty: number,
        maxSpd: number,
      ): [number, number, number, number] => {
        const dx = tx - cx;
        const dy = ty - cy;
        const dist = Math.hypot(dx, dy);
        if (dist < 0.1) return [cx, cy, 0, 0];
        const maxStep = maxSpd * dt;
        const step = Math.min(dist, maxStep);
        const nx = cx + (dx / dist) * step;
        const ny = cy + (dy / dist) * step;
        return [nx, ny, (nx - cx) / dt, (ny - cy) / dt];
      };

      const [n1x, n1y, n1vx, n1vy] = moveMallet(st.p1X, st.p1Y, st.p1TargetX, st.p1TargetY, MAX_MALLET_SPEED);
      st.p1X = n1x;
      st.p1Y = n1y;
      st.p1Vx = n1vx;
      st.p1Vy = n1vy;

      const aiSpeedCap = p2Seat.isAi ? 470 : MAX_MALLET_SPEED;
      const [n2x, n2y, n2vx, n2vy] = moveMallet(st.p2X, st.p2Y, st.p2TargetX, st.p2TargetY, aiSpeedCap);
      st.p2X = n2x;
      st.p2Y = n2y;
      st.p2Vx = n2vx;
      st.p2Vy = n2vy;

      if (st.pauseTimer > 0) {
        st.pauseTimer = Math.max(0, st.pauseTimer - dt);
        return;
      }

      // Sub-stepped puck physics (3 sub-steps prevents tunneling)
      const subSteps = 3;
      const subDt = dt / subSteps;
      const goalLeft = W / 2 - GOAL_W / 2;
      const goalRight = W / 2 + GOAL_W / 2;

      for (let s = 0; s < subSteps; s++) {
        st.puckX += st.puckVx * subDt;
        st.puckY += st.puckVy * subDt;

        // Air table friction
        const fric = Math.pow(PUCK_FRICTION, subDt * 60);
        st.puckVx *= fric;
        st.puckVy *= fric;

        // Left / right cushions
        if (st.puckX - PUCK_R < WALL) {
          st.puckX = WALL + PUCK_R;
          st.puckVx = Math.abs(st.puckVx) * 0.92;
          parlorAudio.playBilliardClack(clamp(Math.abs(st.puckVx) / 700, 0.28, 0.9));
          spawnSparks(WALL, st.puckY, '#e2c27d', 7);
        } else if (st.puckX + PUCK_R > W - WALL) {
          st.puckX = W - WALL - PUCK_R;
          st.puckVx = -Math.abs(st.puckVx) * 0.92;
          parlorAudio.playBilliardClack(clamp(Math.abs(st.puckVx) / 700, 0.28, 0.9));
          spawnSparks(W - WALL, st.puckY, '#e2c27d', 7);
        }

        // Top / bottom walls vs goals
        const inGoalX = st.puckX > goalLeft + PUCK_R * 0.35 && st.puckX < goalRight - PUCK_R * 0.35;

        if (st.puckY - PUCK_R < WALL) {
          if (inGoalX) {
            if (st.puckY < -PUCK_R * 0.5) {
              // Player 1 scored in Top Goal!
              st.scores[0] += 1;
              setScores([st.scores[0], st.scores[1]]);
              spawnSparks(st.puckX, WALL, '#38bdf8', 28);
              parlorAudio.playAlert();
              st.flashText = `${p1Seat.name} GOAL!`;
              st.flashColor = '#38bdf8';
              st.flashAlpha = 1;
              st.trail = [];
              if (st.scores[0] >= WIN_GOALS) {
                finishMatch(0);
                return;
              }
              st.puckX = W / 2;
              st.puckY = H / 2 - 65;
              st.puckVx = 0;
              st.puckVy = 0;
              st.pauseTimer = 0.85;
              return;
            }
          } else {
            st.puckY = WALL + PUCK_R;
            st.puckVy = Math.abs(st.puckVy) * 0.92;
            parlorAudio.playBilliardClack(clamp(Math.abs(st.puckVy) / 700, 0.28, 0.9));
            spawnSparks(st.puckX, WALL, '#e2c27d', 7);
          }
        } else if (st.puckY + PUCK_R > H - WALL) {
          if (inGoalX) {
            if (st.puckY > H + PUCK_R * 0.5) {
              // Player 2 scored in Bottom Goal!
              st.scores[1] += 1;
              setScores([st.scores[0], st.scores[1]]);
              spawnSparks(st.puckX, H - WALL, '#fb7185', 28);
              parlorAudio.playAlert();
              st.flashText = `${p2Seat.name} GOAL!`;
              st.flashColor = '#fb7185';
              st.flashAlpha = 1;
              st.trail = [];
              if (st.scores[1] >= WIN_GOALS) {
                finishMatch(1);
                return;
              }
              st.puckX = W / 2;
              st.puckY = H / 2 + 65;
              st.puckVx = 0;
              st.puckVy = 0;
              st.pauseTimer = 0.85;
              return;
            }
          } else {
            st.puckY = H - WALL - PUCK_R;
            st.puckVy = -Math.abs(st.puckVy) * 0.92;
            parlorAudio.playBilliardClack(clamp(Math.abs(st.puckVy) / 700, 0.28, 0.9));
            spawnSparks(st.puckX, H - WALL, '#e2c27d', 7);
          }
        }

        resolveMalletPuck(st, st.p1X, st.p1Y, st.p1Vx, st.p1Vy, '#38bdf8');
        resolveMalletPuck(st, st.p2X, st.p2Y, st.p2Vx, st.p2Vy, '#fb7185');
      }

      // Record puck trail
      st.trail.push({ x: st.puckX, y: st.puckY });
      if (st.trail.length > 15) st.trail.shift();
    };

    const drawRink = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const st = stateRef.current;

      // Brushed metallic neon air hockey rink surface
      const rinkTex = getSurfaceTextureSource('airhockeyRink');
      if (rinkTex) {
        ctx.drawImage(rinkTex, 0, 0, W, H);
      }
      const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
      bgGrad.addColorStop(0, rinkTex ? 'rgba(15, 11, 34, 0.36)' : '#0f0b22');
      bgGrad.addColorStop(0.5, rinkTex ? 'rgba(9, 7, 22, 0.24)' : '#090716');
      bgGrad.addColorStop(1, rinkTex ? 'rgba(15, 11, 34, 0.36)' : '#0f0b22');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      // Subtle starlight air-table micro grid
      ctx.fillStyle = 'rgba(226, 194, 125, 0.08)';
      for (let gx = WALL + 24; gx < W - WALL; gx += 32) {
        for (let gy = WALL + 24; gy < H - WALL; gy += 32) {
          ctx.beginPath();
          ctx.arc(gx, gy, 1.1, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Rink glowing lines
      ctx.save();
      ctx.strokeStyle = 'rgba(226, 194, 125, 0.36)';
      ctx.lineWidth = 2.5;
      ctx.shadowColor = '#e2c27d';
      ctx.shadowBlur = 10;

      // Center line
      ctx.beginPath();
      ctx.moveTo(WALL, H / 2);
      ctx.lineTo(W - WALL, H / 2);
      ctx.stroke();

      // Center faceoff circle
      ctx.beginPath();
      ctx.arc(W / 2, H / 2, 68, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(W / 2, H / 2, 8, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(250, 227, 170, 0.55)';
      ctx.fill();

      // Top & Bottom goal creases
      ctx.strokeStyle = 'rgba(251, 113, 133, 0.45)';
      ctx.shadowColor = '#fb7185';
      ctx.beginPath();
      ctx.arc(W / 2, WALL, GOAL_W * 0.52, 0, Math.PI);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
      ctx.shadowColor = '#38bdf8';
      ctx.beginPath();
      ctx.arc(W / 2, H - WALL, GOAL_W * 0.52, Math.PI, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Outer neon-gold border frame with goal openings
      const goalLeft = W / 2 - GOAL_W / 2;
      const goalRight = W / 2 + GOAL_W / 2;

      ctx.save();
      ctx.strokeStyle = '#e2c27d';
      ctx.lineWidth = WALL;
      ctx.lineCap = 'round';
      ctx.shadowColor = 'rgba(250, 227, 170, 0.45)';
      ctx.shadowBlur = 14;

      // Left rail + top-left + bottom-left
      ctx.beginPath();
      ctx.moveTo(goalLeft, WALL / 2);
      ctx.lineTo(WALL / 2, WALL / 2);
      ctx.lineTo(WALL / 2, H - WALL / 2);
      ctx.lineTo(goalLeft, H - WALL / 2);
      ctx.stroke();

      // Right rail + top-right + bottom-right
      ctx.beginPath();
      ctx.moveTo(goalRight, WALL / 2);
      ctx.lineTo(W - WALL / 2, WALL / 2);
      ctx.lineTo(W - WALL / 2, H - WALL / 2);
      ctx.lineTo(goalRight, H - WALL / 2);
      ctx.stroke();
      ctx.restore();

      // Goal mouth neon strips
      ctx.fillStyle = 'rgba(251, 113, 133, 0.25)';
      ctx.fillRect(goalLeft + 4, 0, GOAL_W - 8, WALL);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
      ctx.fillRect(goalLeft + 4, H - WALL, GOAL_W - 8, WALL);

      // Score watermark on ice
      ctx.save();
      ctx.font = '800 54px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(251, 113, 133, 0.14)';
      ctx.fillText(String(st.scores[1]), W / 2, H / 2 - 115);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.fillText(String(st.scores[0]), W / 2, H / 2 + 115);
      ctx.restore();

      // Puck motion trail
      for (let i = 0; i < st.trail.length; i++) {
        const pt = st.trail[i];
        const ratio = (i + 1) / st.trail.length;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, PUCK_R * (0.38 + 0.55 * ratio), 0, Math.PI * 2);
        ctx.fillStyle = `rgba(250, 227, 170, ${ratio * 0.24})`;
        ctx.fill();
      }

      // Draw Puck
      ctx.save();
      ctx.shadowColor = '#fae3aa';
      ctx.shadowBlur = 18;
      const puckGrad = ctx.createRadialGradient(
        st.puckX - 5,
        st.puckY - 5,
        2,
        st.puckX,
        st.puckY,
        PUCK_R,
      );
      puckGrad.addColorStop(0, '#fff9db');
      puckGrad.addColorStop(0.55, '#f5c869');
      puckGrad.addColorStop(1, '#b67d22');
      ctx.fillStyle = puckGrad;
      ctx.beginPath();
      ctx.arc(st.puckX, st.puckY, PUCK_R, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fff5cc';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Inner puck ring
      ctx.beginPath();
      ctx.arc(st.puckX, st.puckY, PUCK_R * 0.52, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(25, 16, 36, 0.45)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();

      // Helper to draw glowing mallet
      const drawMallet = (x: number, y: number, primary: string, rim: string, core: string) => {
        ctx.save();
        ctx.shadowColor = primary;
        ctx.shadowBlur = 18;
        const grad = ctx.createRadialGradient(x - 6, y - 6, 4, x, y, MALLET_R);
        grad.addColorStop(0, rim);
        grad.addColorStop(0.65, primary);
        grad.addColorStop(1, '#120c24');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(x, y, MALLET_R, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = rim;
        ctx.lineWidth = 3;
        ctx.stroke();

        // Handle knob
        ctx.shadowBlur = 0;
        ctx.beginPath();
        ctx.arc(x, y, MALLET_R * 0.44, 0, Math.PI * 2);
        ctx.fillStyle = core;
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.6)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
      };

      drawMallet(st.p2X, st.p2Y, '#e11d48', '#fda4af', '#fff1f2');
      drawMallet(st.p1X, st.p1Y, '#0284c7', '#7dd3fc', '#f0f9ff');

      // Collision sparks
      for (const sp of st.sparks) {
        const a = clamp(sp.life / sp.maxLife, 0, 1);
        ctx.save();
        ctx.globalAlpha = a;
        ctx.fillStyle = sp.color;
        ctx.shadowColor = sp.color;
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 2.5 + a * 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Flash announcement banner
      if (st.flashAlpha > 0.02) {
        ctx.save();
        ctx.globalAlpha = st.flashAlpha;
        ctx.font = '900 32px "Cinzel", "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = st.flashColor;
        ctx.shadowBlur = 18;
        ctx.fillStyle = st.flashColor;
        ctx.fillText(st.flashText, W / 2, H / 2);
        ctx.restore();
      }
    };

    const loop = (now: number) => {
      const dt = Math.min(0.033, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      if (sync.isOnline && !sync.isHost) {
        // Online Guest (P2): keyboard fallback + smooth interpolation from Host 25Hz snapshots + 25Hz paddle emit
        const st = stateRef.current;
        const keys = keysRef.current;
        const kbSpeed = 620;
        if (keys.has('a') || keys.has('arrowleft')) st.p2TargetX -= kbSpeed * dt;
        if (keys.has('d') || keys.has('arrowright')) st.p2TargetX += kbSpeed * dt;
        if (keys.has('w') || keys.has('arrowup')) st.p2TargetY -= kbSpeed * dt;
        if (keys.has('s') || keys.has('arrowdown')) st.p2TargetY += kbSpeed * dt;
        st.p2TargetX = clamp(st.p2TargetX, WALL + MALLET_R, W - WALL - MALLET_R);
        st.p2TargetY = clamp(st.p2TargetY, WALL + MALLET_R, H / 2 - MALLET_R);

        // Responsive local prediction for Guest's own paddle
        st.p2X += (st.p2TargetX - st.p2X) * Math.min(1, dt * 24);
        st.p2Y += (st.p2TargetY - st.p2Y) * Math.min(1, dt * 24);

        const snap = remoteSnapshotRef.current;
        if (snap) {
          const lerp = Math.min(1, dt * 22);
          st.puckX += (snap.puckX - st.puckX) * lerp;
          st.puckY += (snap.puckY - st.puckY) * lerp;
          st.p1X += (snap.p1X - st.p1X) * lerp;
          st.p1Y += (snap.p1Y - st.p1Y) * lerp;
          st.flashText = snap.flashText;
          st.flashColor = snap.flashColor;
          st.flashAlpha = snap.flashAlpha;
          st.trail.push({ x: st.puckX, y: st.puckY });
          if (st.trail.length > 15) st.trail.shift();
        }

        if (now - lastNetEmitRef.current >= 40) {
          lastNetEmitRef.current = now;
          sync.sendGameAction({ kind: 'paddle', x: Math.round(st.p2TargetX), y: Math.round(st.p2TargetY) });
        }
      } else {
        stepPhysics(dt);

        // Online Host (P1): broadcast authoritative 25Hz physics state
        if (sync.isOnline && sync.isHost && now - lastNetEmitRef.current >= 40) {
          lastNetEmitRef.current = now;
          const st = stateRef.current;
          sync.sendGameBoardSync({
            puckX: Math.round(st.puckX * 10) / 10,
            puckY: Math.round(st.puckY * 10) / 10,
            p1X: Math.round(st.p1X * 10) / 10,
            p1Y: Math.round(st.p1Y * 10) / 10,
            p2X: Math.round(st.p2X * 10) / 10,
            p2Y: Math.round(st.p2Y * 10) / 10,
            scores: st.scores,
            pauseTimer: st.pauseTimer,
            flashText: st.flashText,
            flashColor: st.flashColor,
            flashAlpha: st.flashAlpha,
            finished: st.finished,
          });
        }
      }

      drawRink();
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [onComplete, p1Seat, p2Seat, spawnSparks, sync]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, width: '100%' }}>
      <div className="pc-status-bar" style={{ maxWidth: 560 }}>
        <AvatarBadge
          avatarId={p1Seat.avatarId}
          size="sm"
          active={winnerIdx === 0 || winnerIdx === null}
          isAi={p1Seat.isAi}
          label={p1Seat.name}
          sublabel={pick({
            'zh-TW': `藍方・${scores[0]} / ${WIN_GOALS}`,
            en: `Blue · ${scores[0]} / ${WIN_GOALS}`,
            ja: `青・${scores[0]} / ${WIN_GOALS}`,
          })}
        />
        <div className="pc-tabular" style={{ fontSize: '1.25rem', fontWeight: 900, color: '#fae3aa' }}>
          {scores[0]} : {scores[1]}
        </div>
        <AvatarBadge
          avatarId={p2Seat.avatarId}
          size="sm"
          active={winnerIdx === 1}
          isAi={p2Seat.isAi}
          label={p2Seat.name}
          sublabel={pick({
            'zh-TW': `紅方・${scores[1]} / ${WIN_GOALS}`,
            en: `Crimson · ${scores[1]} / ${WIN_GOALS}`,
            ja: `紅・${scores[1]} / ${WIN_GOALS}`,
          })}
        />
      </div>

      <div className="pc-canvas-frame" style={{ width: '100%', maxWidth: 460 }}>
        <canvas
          ref={canvasRef}
          width={W}
          height={H}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          style={{ width: '100%', maxWidth: '100%', height: 'auto', display: 'block', cursor: 'none', touchAction: 'none' }}
        />
      </div>

      <div className="pc-panel" style={{ maxWidth: 560, width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ fontSize: '0.8rem', color: 'rgba(248, 242, 230, 0.78)' }}>
          {p2Seat.isAi
            ? pick({
                'zh-TW': `滑鼠 / 觸控拖曳下方球拍擊球，率先攻入 ${WIN_GOALS} 球獲勝！`,
                en: `Move mouse / touch in the bottom half to strike. First to ${WIN_GOALS} goals wins!`,
                ja: `下側エリアでマウス・タッチ操作！${WIN_GOALS}点先取で勝利！`,
              })
            : pick({
                'zh-TW': `P1 滑鼠/觸控下方 (或方向鍵) ・ P2 觸控上方或 W/A/S/D！先得 ${WIN_GOALS} 分勝！`,
                en: `P1: Bottom touch/mouse (or Arrows) · P2: Top touch or W/A/S/D! First to ${WIN_GOALS}!`,
                ja: `P1: 下側/矢印キー ・ P2: 上側タッチ/WASD！${WIN_GOALS}点先取！`,
              })}
        </span>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="pc-btn pc-btn--sm" onClick={resetRink}>
            {pick({ 'zh-TW': '重新開球', en: 'Reset Match', ja: 'リセット' })}
          </button>
          {winnerIdx !== null && (
            <button type="button" className="pc-btn pc-btn--sm pc-btn--gold" onClick={onRequestRestart}>
              {pick({ 'zh-TW': '再來一局', en: 'Play Again', ja: 'もう一度' })}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
