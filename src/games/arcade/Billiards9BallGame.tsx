import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AvatarBadge } from '../../components/AvatarBadge';
import { useI18n } from '../../i18n/I18nContext';
import { parlorAudio } from '../../systems/audio';
import { useOnlineGameSync } from '../../systems/multiplayer';
import { getSurfaceTextureSource } from '../../systems/textures';
import type { GameComponentProps, LocalizedText, PartySeat } from '../../types/classics';

const W = 780;
const H = 420;
const RAIL = 36;
const BALL_R = 11.5;
const MAX_POWER = 1040;
const MAX_DRAG = 165;
const FRICTION_PER_FRAME = 0.985;
const STOP_SPEED = 8;

interface Pocket {
  x: number;
  y: number;
  r: number;
}

const POCKETS: Pocket[] = [
  { x: RAIL + 2, y: RAIL + 2, r: 21 },
  { x: W / 2, y: RAIL - 4, r: 19 },
  { x: W - RAIL - 2, y: RAIL + 2, r: 21 },
  { x: RAIL + 2, y: H - RAIL - 2, r: 21 },
  { x: W / 2, y: H - RAIL + 4, r: 19 },
  { x: W - RAIL - 2, y: H - RAIL - 2, r: 21 },
];

const BALL_COLORS: Record<number, { color: string; stripe?: boolean }> = {
  0: { color: '#fcfaf2' },
  1: { color: '#facc15' },
  2: { color: '#2563eb' },
  3: { color: '#dc2626' },
  4: { color: '#7c3aed' },
  5: { color: '#ea580c' },
  6: { color: '#16a34a' },
  7: { color: '#881337' },
  8: { color: '#18181b' },
  9: { color: '#facc15', stripe: true },
};

interface Ball {
  num: number; // 0 = cue, 1..9 = object
  x: number;
  y: number;
  vx: number;
  vy: number;
  pocketed: boolean;
  sinking: number; // 0 = active, 0..1 = shrink into pocket
  sinkX: number;
  sinkY: number;
}

type Phase = 'aim' | 'ball_in_hand' | 'moving' | 'ai_thinking' | 'gameover';

interface TableState {
  balls: Ball[];
  turn: 0 | 1;
  phase: Phase;
  lowestAtShotStart: number;
  firstHit: number | null;
  pocketedThisShot: number[];
  scratchedThisShot: boolean;
  dragging: boolean;
  dragAnchorX: number;
  dragAnchorY: number;
  dragCurrX: number;
  dragCurrY: number;
  dragFromCue: boolean;
  hoverX: number;
  hoverY: number;
  aiTimer: number;
  aiAimAngle: number;
  aiPower: number;
  winner: 0 | 1 | null;
  statusMsg: LocalizedText;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function createInitialBalls(): Ball[] {
  const balls: Ball[] = [
    {
      num: 0,
      x: 205,
      y: H / 2,
      vx: 0,
      vy: 0,
      pocketed: false,
      sinking: 0,
      sinkX: 0,
      sinkY: 0,
    },
  ];

  const fx = 555;
  const fy = H / 2;
  const stepR = BALL_R + 0.35;
  const dx = stepR * Math.sqrt(3);

  const rackLayout: Array<[number, number, number]> = [
    [1, fx - 2 * dx, fy],
    [2, fx - dx, fy - stepR],
    [3, fx - dx, fy + stepR],
    [4, fx, fy - 2 * stepR],
    [9, fx, fy],
    [5, fx, fy + 2 * stepR],
    [6, fx + dx, fy - stepR],
    [7, fx + dx, fy + stepR],
    [8, fx + 2 * dx, fy],
  ];

  for (const [num, x, y] of rackLayout) {
    balls.push({
      num,
      x,
      y,
      vx: 0,
      vy: 0,
      pocketed: false,
      sinking: 0,
      sinkX: 0,
      sinkY: 0,
    });
  }
  return balls;
}

function getLowestObjectBall(balls: Ball[]): number {
  let lowest = 10;
  for (const b of balls) {
    if (b.num > 0 && !b.pocketed && b.sinking === 0 && b.num < lowest) {
      lowest = b.num;
    }
  }
  return lowest === 10 ? 9 : lowest;
}

function isSpotClear(balls: Ball[], x: number, y: number, ignoreNum = 0): boolean {
  if (x < RAIL + BALL_R + 1 || x > W - RAIL - BALL_R - 1) return false;
  if (y < RAIL + BALL_R + 1 || y > H - RAIL - BALL_R - 1) return false;
  for (const p of POCKETS) {
    if (Math.hypot(x - p.x, y - p.y) < p.r + BALL_R * 0.4) return false;
  }
  for (const b of balls) {
    if (b.num === ignoreNum || b.pocketed || b.sinking > 0) continue;
    if (Math.hypot(x - b.x, y - b.y) < BALL_R * 2 + 1.5) return false;
  }
  return true;
}

function findRespotPosition(balls: Ball[], prefX: number, prefY: number, ignoreNum: number): { x: number; y: number } {
  for (let offset = 0; offset <= 240; offset += 8) {
    if (isSpotClear(balls, prefX + offset, prefY, ignoreNum)) return { x: prefX + offset, y: prefY };
    if (isSpotClear(balls, prefX - offset, prefY, ignoreNum)) return { x: prefX - offset, y: prefY };
    if (isSpotClear(balls, prefX, prefY + offset, ignoreNum)) return { x: prefX, y: prefY + offset };
    if (isSpotClear(balls, prefX, prefY - offset, ignoreNum)) return { x: prefX, y: prefY - offset };
  }
  return { x: 205, y: H / 2 };
}

function raycastAim(
  balls: Ball[],
  startX: number,
  startY: number,
  dirX: number,
  dirY: number,
): {
  hitX: number;
  hitY: number;
  hitBall: Ball | null;
  targetDirX: number;
  targetDirY: number;
} {
  let bestT = 1200;
  let hitBall: Ball | null = null;

  // Cushion intersections
  const minX = RAIL + BALL_R;
  const maxX = W - RAIL - BALL_R;
  const minY = RAIL + BALL_R;
  const maxY = H - RAIL - BALL_R;

  if (dirX > 0.0001) bestT = Math.min(bestT, (maxX - startX) / dirX);
  if (dirX < -0.0001) bestT = Math.min(bestT, (minX - startX) / dirX);
  if (dirY > 0.0001) bestT = Math.min(bestT, (maxY - startY) / dirY);
  if (dirY < -0.0001) bestT = Math.min(bestT, (minY - startY) / dirY);

  // Ball intersections (circle radius = 2 * BALL_R)
  const hitR = BALL_R * 2;
  const hitR2 = hitR * hitR;

  for (const b of balls) {
    if (b.num === 0 || b.pocketed || b.sinking > 0) continue;
    const ox = b.x - startX;
    const oy = b.y - startY;
    const proj = ox * dirX + oy * dirY;
    if (proj <= 0) continue;
    const perp2 = ox * ox + oy * oy - proj * proj;
    if (perp2 >= hitR2) continue;
    const t = proj - Math.sqrt(hitR2 - perp2);
    if (t > 0 && t < bestT) {
      bestT = t;
      hitBall = b;
    }
  }

  const hitX = startX + dirX * bestT;
  const hitY = startY + dirY * bestT;
  let targetDirX = 0;
  let targetDirY = 0;
  if (hitBall) {
    const dx = hitBall.x - hitX;
    const dy = hitBall.y - hitY;
    const len = Math.hypot(dx, dy) || 1;
    targetDirX = dx / len;
    targetDirY = dy / len;
  }
  return { hitX, hitY, hitBall, targetDirX, targetDirY };
}

function createInitialTable(): TableState {
  return {
    balls: createInitialBalls(),
    turn: 0,
    phase: 'aim',
    lowestAtShotStart: 1,
    firstHit: null,
    pocketedThisShot: [],
    scratchedThisShot: false,
    dragging: false,
    dragAnchorX: 0,
    dragAnchorY: 0,
    dragCurrX: 0,
    dragCurrY: 0,
    dragFromCue: true,
    hoverX: 205,
    hoverY: H / 2,
    aiTimer: 0,
    aiAimAngle: 0,
    aiPower: 0,
    winner: null,
    statusMsg: {
      'zh-TW': '開球！拖曳向後蓄力並鬆開擊球，必須先碰觸檯面最小號球（1 號）',
      en: 'Break shot! Drag backward to aim & charge, release to strike ball #1 first.',
      ja: 'ブレイク！後ろへドラッグして狙いを定め、離して1番ボールを狙おう！',
    },
  };
}

export const Billiards9BallGame: React.FC<GameComponentProps> = ({
  seats,
  onComplete,
  onRequestRestart,
}) => {
  const { pick } = useI18n();

  const seatPair = useMemo<[PartySeat, PartySeat]>(
    () => [
      seats[0] ?? {
        seatIndex: 0,
        name: 'P1',
        avatarId: 'gemini',
        isAi: false,
      },
      seats[1] ?? {
        seatIndex: 1,
        name: 'AI',
        avatarId: 'claude',
        isAi: true,
      },
    ],
    [seats],
  );
  const [p1Seat, p2Seat] = seatPair;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<TableState>(createInitialTable());
  const completedRef = useRef(false);
  const lastSyncEmitRef = useRef(0);
  const launchCueBallRef = useRef<(dirX: number, dirY: number, powerRatio: number, isRemote?: boolean) => void>(() => {});
  const syncUiRef = useRef<() => void>(() => {});

  const sync = useOnlineGameSync({
    gameId: 'billiards_9ball',
    onRemoteAction: (payload) => {
      const st = stateRef.current;
      if (payload.kind === 'place_cue' && typeof payload.x === 'number' && typeof payload.y === 'number') {
        if (st.phase === 'ball_in_hand' && isSpotClear(st.balls, payload.x, payload.y, 0)) {
          const cue = st.balls[0];
          cue.x = payload.x;
          cue.y = payload.y;
          cue.vx = 0;
          cue.vy = 0;
          cue.pocketed = false;
          cue.sinking = 0;
          st.phase = 'aim';
          st.statusMsg = {
            'zh-TW': `母球已擺放！請拖曳瞄準 ${getLowestObjectBall(st.balls)} 號球。`,
            en: `Cue ball placed! Drag to aim at ball #${getLowestObjectBall(st.balls)}.`,
            ja: `手球を配置しました！${getLowestObjectBall(st.balls)}番ボールを狙おう！`,
          };
          parlorAudio.playUiClick();
          syncUiRef.current();
          if (sync.isHost) {
            sync.sendGameBoardSync({
              balls: st.balls,
              turn: st.turn,
              phase: st.phase,
              winner: st.winner,
              statusMsg: st.statusMsg,
            });
          }
        }
      } else if (
        payload.kind === 'shot' &&
        typeof payload.dirX === 'number' &&
        typeof payload.dirY === 'number' &&
        typeof payload.powerRatio === 'number'
      ) {
        if (st.phase === 'aim') {
          launchCueBallRef.current(payload.dirX, payload.dirY, payload.powerRatio, true);
        }
      }
    },
    onRemoteBoardSync: (payload) => {
      if (sync.isHost) return;
      const st = stateRef.current;
      if (Array.isArray(payload.balls)) {
        st.balls = (payload.balls as Ball[]).map((b) => ({ ...b }));
      }
      if (payload.turn === 0 || payload.turn === 1) st.turn = payload.turn;
      if (typeof payload.phase === 'string') st.phase = payload.phase as Phase;
      if (payload.statusMsg && typeof payload.statusMsg === 'object') {
        st.statusMsg = payload.statusMsg as LocalizedText;
      }
      if (payload.winner === 0 || payload.winner === 1 || payload.winner === null) {
        st.winner = payload.winner as 0 | 1 | null;
      }
      syncUiRef.current();
      if (st.winner !== null && !completedRef.current) {
        completedRef.current = true;
        const winSeat = seatPair[st.winner];
        const didWin = st.winner === sync.mySeatIndex;
        if (didWin) parlorAudio.playWin();
        else parlorAudio.playLose();
        const ballsPocketed = st.balls.filter((b) => b.num > 0 && b.pocketed).length;
        onComplete({
          outcome: didWin ? 'win' : 'loss',
          score: didWin ? 600 + ballsPocketed * 45 : ballsPocketed * 25,
          winnerSeat: winSeat.seatIndex,
          winnerName: winSeat.name,
          summary: st.statusMsg,
        });
      }
    },
  });

  const [uiSnap, setUiSnap] = useState<{
    turn: 0 | 1;
    phase: Phase;
    lowest: number;
    remaining: number[];
    statusMsg: LocalizedText;
    winner: 0 | 1 | null;
    powerPct: number;
  }>({
    turn: 0,
    phase: 'aim',
    lowest: 1,
    remaining: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    statusMsg: stateRef.current.statusMsg,
    winner: null,
    powerPct: 0,
  });

  const syncUi = useCallback(() => {
    const st = stateRef.current;
    const remaining = st.balls
      .filter((b) => b.num > 0 && !b.pocketed && b.sinking === 0)
      .map((b) => b.num)
      .sort((a, b) => a - b);
    setUiSnap({
      turn: st.turn,
      phase: st.phase,
      lowest: remaining[0] ?? 9,
      remaining,
      statusMsg: st.statusMsg,
      winner: st.winner,
      powerPct: 0,
    });
  }, []);
  syncUiRef.current = syncUi;

  const resetTable = useCallback(() => {
    stateRef.current = createInitialTable();
    completedRef.current = false;
    parlorAudio.playUiClick();
    syncUi();
  }, [syncUi]);

  const toCanvasCoords = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) * W) / rect.width,
      y: ((clientY - rect.top) * H) / rect.height,
    };
  }, []);

  const computeDragVector = (st: TableState) => {
    const cue = st.balls[0];
    const originX = st.dragFromCue ? cue.x : st.dragAnchorX;
    const originY = st.dragFromCue ? cue.y : st.dragAnchorY;
    const dx = originX - st.dragCurrX;
    const dy = originY - st.dragCurrY;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, MAX_DRAG);
    const powerRatio = clamped / MAX_DRAG;
    const dirX = dist > 0.001 ? dx / dist : 1;
    const dirY = dist > 0.001 ? dy / dist : 0;
    return { dist, clamped, powerRatio, dirX, dirY };
  };

  const launchCueBall = useCallback(
    (dirX: number, dirY: number, powerRatio: number, isRemote = false) => {
      const st = stateRef.current;
      const cue = st.balls[0];
      const speed = Math.max(120, powerRatio * MAX_POWER);
      cue.vx = dirX * speed;
      cue.vy = dirY * speed;
      st.lowestAtShotStart = getLowestObjectBall(st.balls);
      st.firstHit = null;
      st.pocketedThisShot = [];
      st.scratchedThisShot = false;
      st.dragging = false;
      st.phase = 'moving';
      parlorAudio.playBilliardClack(clamp(powerRatio * 1.15, 0.35, 1.1));
      syncUi();
      if (sync.isOnline && !isRemote) {
        sync.sendGameAction({ kind: 'shot', dirX, dirY, powerRatio });
      }
    },
    [sync, syncUi],
  );
  launchCueBallRef.current = launchCueBall;

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    parlorAudio.unlock();
    const pos = toCanvasCoords(e.clientX, e.clientY);
    if (!pos) return;
    const st = stateRef.current;
    if (!sync.canControlSeat(st.turn, seatPair[st.turn].isAi)) return;

    if (st.phase === 'ball_in_hand') {
      const px = clamp(pos.x, RAIL + BALL_R + 2, W - RAIL - BALL_R - 2);
      const py = clamp(pos.y, RAIL + BALL_R + 2, H - RAIL - BALL_R - 2);
      if (isSpotClear(st.balls, px, py, 0)) {
        const cue = st.balls[0];
        cue.x = px;
        cue.y = py;
        cue.vx = 0;
        cue.vy = 0;
        cue.pocketed = false;
        cue.sinking = 0;
        st.phase = 'aim';
        st.statusMsg = {
          'zh-TW': `母球已擺放！請拖曳瞄準 ${getLowestObjectBall(st.balls)} 號球。`,
          en: `Cue ball placed! Drag to aim at ball #${getLowestObjectBall(st.balls)}.`,
          ja: `手球を配置しました！${getLowestObjectBall(st.balls)}番ボールを狙おう！`,
        };
        parlorAudio.playUiClick();
        syncUi();
        if (sync.isOnline) {
          sync.sendGameAction({ kind: 'place_cue', x: px, y: py });
          if (sync.isHost) {
            sync.sendGameBoardSync({
              balls: st.balls,
              turn: st.turn,
              phase: st.phase,
              winner: st.winner,
              statusMsg: st.statusMsg,
            });
          }
        }
      } else {
        parlorAudio.playAlert();
      }
      return;
    }

    if (st.phase !== 'aim') return;

    e.currentTarget.setPointerCapture(e.pointerId);
    const cue = st.balls[0];
    const distToCue = Math.hypot(pos.x - cue.x, pos.y - cue.y);
    st.dragging = true;
    st.dragFromCue = distToCue <= 75;
    st.dragAnchorX = pos.x;
    st.dragAnchorY = pos.y;
    st.dragCurrX = pos.x;
    st.dragCurrY = pos.y;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pos = toCanvasCoords(e.clientX, e.clientY);
    if (!pos) return;
    const st = stateRef.current;
    st.hoverX = pos.x;
    st.hoverY = pos.y;

    if (st.dragging && st.phase === 'aim') {
      st.dragCurrX = pos.x;
      st.dragCurrY = pos.y;
      const { powerRatio } = computeDragVector(st);
      setUiSnap((prev) => ({ ...prev, powerPct: Math.round(powerRatio * 100) }));
    }
  };

  const handlePointerUp = () => {
    const st = stateRef.current;
    if (!st.dragging || st.phase !== 'aim') return;
    const { dist, powerRatio, dirX, dirY } = computeDragVector(st);
    st.dragging = false;
    if (dist < 12) {
      setUiSnap((prev) => ({ ...prev, powerPct: 0 }));
      return;
    }
    launchCueBall(dirX, dirY, powerRatio);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && stateRef.current.dragging) {
        stateRef.current.dragging = false;
        setUiSnap((prev) => ({ ...prev, powerPct: 0 }));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const finishGame = (winner: 0 | 1, reason: LocalizedText) => {
      const st = stateRef.current;
      st.phase = 'gameover';
      st.winner = winner;
      st.statusMsg = reason;
      syncUi();

      if (completedRef.current) return;
      completedRef.current = true;
      const winSeat = seatPair[winner];
      const humanWon = sync.isOnline ? winner === sync.mySeatIndex : !winSeat.isAi;
      if (humanWon) {
        parlorAudio.playWin();
      } else {
        parlorAudio.playLose();
      }
      if (sync.isOnline && sync.isHost) {
        sync.sendGameBoardSync({
          balls: st.balls,
          turn: st.turn,
          phase: st.phase,
          winner: st.winner,
          statusMsg: st.statusMsg,
        });
      }
      const ballsPocketed = st.balls.filter((b) => b.num > 0 && b.pocketed).length;
      onComplete({
        outcome: humanWon ? 'win' : 'loss',
        score: humanWon ? 600 + ballsPocketed * 45 : ballsPocketed * 25,
        winnerSeat: winSeat.seatIndex,
        winnerName: winSeat.name,
        summary: reason,
      });
    };

    const prepareAiTurn = (st: TableState) => {
      const cue = st.balls[0];
      const lowestNum = getLowestObjectBall(st.balls);
      const target = st.balls.find((b) => b.num === lowestNum && !b.pocketed);
      if (!target) return;

      // If AI has ball-in-hand, place cue ball nicely aligned behind target ball toward best pocket
      if (st.phase === 'ball_in_hand') {
        let placed = false;
        for (const p of POCKETS) {
          const dx = target.x - p.x;
          const dy = target.y - p.y;
          const len = Math.hypot(dx, dy) || 1;
          const candX = target.x + (dx / len) * 110;
          const candY = target.y + (dy / len) * 110;
          if (isSpotClear(st.balls, candX, candY, 0)) {
            cue.x = candX;
            cue.y = candY;
            placed = true;
            break;
          }
        }
        if (!placed) {
          const fallback = findRespotPosition(st.balls, 205, H / 2, 0);
          cue.x = fallback.x;
          cue.y = fallback.y;
        }
        cue.pocketed = false;
        cue.sinking = 0;
        cue.vx = 0;
        cue.vy = 0;
      }

      // Evaluate best pocket shot onto lowest object ball
      let bestScore = -Infinity;
      let bestAngle = Math.atan2(target.y - cue.y, target.x - cue.x);
      let bestPower = 0.62;

      for (const p of POCKETS) {
        const tpx = p.x - target.x;
        const tpy = p.y - target.y;
        const tpDist = Math.hypot(tpx, tpy);
        if (tpDist < 1) continue;
        const ghostX = target.x - (tpx / tpDist) * (BALL_R * 2);
        const ghostY = target.y - (tpy / tpDist) * (BALL_R * 2);

        const cgx = ghostX - cue.x;
        const cgy = ghostY - cue.y;
        const cgDist = Math.hypot(cgx, cgy);
        if (cgDist < 4) continue;

        const dirX = cgx / cgDist;
        const dirY = cgy / cgDist;
        const alignment = dirX * (tpx / tpDist) + dirY * (tpy / tpDist);
        if (alignment < 0.22) continue; // impossible back-cut

        // Verify cue hits target first
        const ray = raycastAim(st.balls, cue.x, cue.y, dirX, dirY);
        if (ray.hitBall?.num !== target.num) continue;

        const shotScore = alignment * 120 - tpDist * 0.12 - cgDist * 0.08;
        if (shotScore > bestScore) {
          bestScore = shotScore;
          bestAngle = Math.atan2(dirY, dirX);
          bestPower = clamp(0.42 + (tpDist + cgDist) / 950, 0.45, 0.88);
        }
      }

      // Add subtle realistic human-like dispersion (±1.4°)
      const jitter = (Math.random() - 0.5) * 0.048;
      st.aiAimAngle = bestAngle + jitter;
      st.aiPower = bestPower;
      st.aiTimer = 0.95;
      st.phase = 'ai_thinking';
      st.statusMsg = {
        'zh-TW': `${seatPair[st.turn].name} 正在瞄準 ${lowestNum} 號球…`,
        en: `${seatPair[st.turn].name} is lining up ball #${lowestNum}...`,
        ja: `${seatPair[st.turn].name} が ${lowestNum}番ボールを狙っています…`,
      };
      syncUi();
    };

    const resolveEndOfShot = (st: TableState) => {
      const shooter = st.turn;
      const opponent: 0 | 1 = shooter === 0 ? 1 : 0;
      const shooterName = seatPair[shooter].name;
      const oppName = seatPair[opponent].name;

      const wrongFirstHit = st.firstHit === null || st.firstHit !== st.lowestAtShotStart;
      const isFoul = st.scratchedThisShot || wrongFirstHit;
      const ninePocketed = st.pocketedThisShot.includes(9);

      if (ninePocketed && !isFoul) {
        finishGame(shooter, {
          'zh-TW': `${shooterName} 合法打進 9 號球，贏得本局 9 號球撞球勝利！`,
          en: `${shooterName} legally pocketed the 9-Ball to win the rack!`,
          ja: `${shooterName} が9番ボールを合法的に沈めて勝利！`,
        });
        return;
      }

      // Respot 9-ball if pocketed on a foul
      if (ninePocketed && isFoul) {
        const nine = st.balls.find((b) => b.num === 9);
        if (nine) {
          const spot = findRespotPosition(st.balls, 555, H / 2, 9);
          nine.x = spot.x;
          nine.y = spot.y;
          nine.vx = 0;
          nine.vy = 0;
          nine.pocketed = false;
          nine.sinking = 0;
        }
      }

      const nextLowest = getLowestObjectBall(st.balls);

      if (isFoul) {
        const cue = st.balls[0];
        cue.vx = 0;
        cue.vy = 0;
        cue.pocketed = false;
        cue.sinking = 0;
        st.turn = opponent;
        st.phase = 'ball_in_hand';
        const reasonZh = st.scratchedThisShot
          ? '母球洗袋犯規！'
          : `未先碰觸最小號球 (${st.lowestAtShotStart} 號) 犯規！`;
        const reasonEn = st.scratchedThisShot
          ? 'Scratch foul!'
          : `Foul (must hit ball #${st.lowestAtShotStart} first)!`;
        const reasonJa = st.scratchedThisShot
          ? 'スクラッチ反則！'
          : `最小番号(${st.lowestAtShotStart}番)未接触の反則！`;

        st.statusMsg = {
          'zh-TW': `${reasonZh} ${oppName} 獲得自由球（點擊檯面放置母球）。`,
          en: `${reasonEn} ${oppName} gets Ball-in-Hand (click table to place cue ball).`,
          ja: `${reasonJa} ${oppName} にフリーボール！盤面をクリックして配置。`,
        };
        parlorAudio.playAlert();
        syncUi();
        if (sync.isOnline && sync.isHost) {
          sync.sendGameBoardSync({
            balls: st.balls,
            turn: st.turn,
            phase: st.phase,
            winner: st.winner,
            statusMsg: st.statusMsg,
          });
        }
        if (sync.shouldRunAi(seatPair[opponent].isAi)) {
          prepareAiTurn(st);
        }
        return;
      }

      const objectPocketed = st.pocketedThisShot.some((n) => n > 0);
      if (objectPocketed) {
        st.phase = 'aim';
        st.statusMsg = {
          'zh-TW': `漂亮進袋！${shooterName} 繼續出桿，目標：${nextLowest} 號球。`,
          en: `Nice pot! ${shooterName} shoots again — target ball #${nextLowest}.`,
          ja: `ナイスショット！${shooterName} の連続ターン（目標：${nextLowest}番）。`,
        };
        syncUi();
        if (sync.isOnline && sync.isHost) {
          sync.sendGameBoardSync({
            balls: st.balls,
            turn: st.turn,
            phase: st.phase,
            winner: st.winner,
            statusMsg: st.statusMsg,
          });
        }
        if (sync.shouldRunAi(seatPair[shooter].isAi)) {
          prepareAiTurn(st);
        }
      } else {
        st.turn = opponent;
        st.phase = 'aim';
        st.statusMsg = {
          'zh-TW': `輪到 ${oppName} 出桿，目標：${nextLowest} 號球。`,
          en: `${oppName}'s turn — target ball #${nextLowest}.`,
          ja: `${oppName} のターン（目標：${nextLowest}番）。`,
        };
        syncUi();
        if (sync.isOnline && sync.isHost) {
          sync.sendGameBoardSync({
            balls: st.balls,
            turn: st.turn,
            phase: st.phase,
            winner: st.winner,
            statusMsg: st.statusMsg,
          });
        }
        if (sync.shouldRunAi(seatPair[opponent].isAi)) {
          prepareAiTurn(st);
        }
      }
    };

    const stepPhysics = (dt: number) => {
      const st = stateRef.current;

      if (st.phase === 'ai_thinking') {
        st.aiTimer -= dt;
        if (st.aiTimer <= 0) {
          launchCueBall(Math.cos(st.aiAimAngle), Math.sin(st.aiAimAngle), st.aiPower);
        }
        return;
      }

      if (st.phase !== 'moving') return;

      // Animate sinking balls
      let anySinking = false;
      for (const b of st.balls) {
        if (b.sinking > 0 && !b.pocketed) {
          anySinking = true;
          b.sinking = Math.min(1, b.sinking + dt * 4.5);
          b.x += (b.sinkX - b.x) * Math.min(1, dt * 12);
          b.y += (b.sinkY - b.y) * Math.min(1, dt * 12);
          if (b.sinking >= 1) {
            b.pocketed = true;
            b.vx = 0;
            b.vy = 0;
          }
        }
      }

      const subSteps = 4;
      const subDt = dt / subSteps;
      const fric = Math.pow(FRICTION_PER_FRAME, subDt * 60);

      for (let s = 0; s < subSteps; s++) {
        // Move & check pockets / cushions
        for (const b of st.balls) {
          if (b.pocketed || b.sinking > 0) continue;
          b.x += b.vx * subDt;
          b.y += b.vy * subDt;
          b.vx *= fric;
          b.vy *= fric;

          if (Math.hypot(b.vx, b.vy) < STOP_SPEED) {
            b.vx = 0;
            b.vy = 0;
          }

          // Pocket check
          let sunk = false;
          for (const p of POCKETS) {
            if (Math.hypot(b.x - p.x, b.y - p.y) < p.r) {
              b.sinking = 0.05;
              b.sinkX = p.x;
              b.sinkY = p.y;
              b.vx = 0;
              b.vy = 0;
              if (b.num === 0) {
                st.scratchedThisShot = true;
              } else {
                st.pocketedThisShot.push(b.num);
              }
              parlorAudio.playBilliardClack(0.5);
              sunk = true;
              break;
            }
          }
          if (sunk) continue;

          // Cushion bounces (avoid blocking pocket jaws)
          const minX = RAIL + BALL_R;
          const maxX = W - RAIL - BALL_R;
          const minY = RAIL + BALL_R;
          const maxY = H - RAIL - BALL_R;

          if (b.x < minX) {
            b.x = minX;
            b.vx = Math.abs(b.vx) * 0.84;
            parlorAudio.playBilliardClack(clamp(Math.abs(b.vx) / 700, 0.25, 0.75));
          } else if (b.x > maxX) {
            b.x = maxX;
            b.vx = -Math.abs(b.vx) * 0.84;
            parlorAudio.playBilliardClack(clamp(Math.abs(b.vx) / 700, 0.25, 0.75));
          }

          if (b.y < minY) {
            b.y = minY;
            b.vy = Math.abs(b.vy) * 0.84;
            parlorAudio.playBilliardClack(clamp(Math.abs(b.vy) / 700, 0.25, 0.75));
          } else if (b.y > maxY) {
            b.y = maxY;
            b.vy = -Math.abs(b.vy) * 0.84;
            parlorAudio.playBilliardClack(clamp(Math.abs(b.vy) / 700, 0.25, 0.75));
          }
        }

        // Elastic ball-ball collisions
        for (let i = 0; i < st.balls.length; i++) {
          const a = st.balls[i];
          if (a.pocketed || a.sinking > 0) continue;
          for (let j = i + 1; j < st.balls.length; j++) {
            const b = st.balls[j];
            if (b.pocketed || b.sinking > 0) continue;

            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const distSq = dx * dx + dy * dy;
            const minDist = BALL_R * 2;
            if (distSq < minDist * minDist && distSq > 0.0001) {
              const dist = Math.sqrt(distSq);
              const nx = dx / dist;
              const ny = dy / dist;
              const overlap = (minDist - dist) * 0.5 + 0.05;
              a.x -= nx * overlap;
              a.y -= ny * overlap;
              b.x += nx * overlap;
              b.y += ny * overlap;

              // Record first object ball struck by cue ball
              if (st.firstHit === null) {
                if (a.num === 0 && b.num > 0) st.firstHit = b.num;
                else if (b.num === 0 && a.num > 0) st.firstHit = a.num;
              }

              const rvx = b.vx - a.vx;
              const rvy = b.vy - a.vy;
              const vn = rvx * nx + rvy * ny;
              if (vn < 0) {
                const restitution = 0.94;
                const imp = -((1 + restitution) * vn) / 2;
                a.vx -= imp * nx;
                a.vy -= imp * ny;
                b.vx += imp * nx;
                b.vy += imp * ny;
                parlorAudio.playBilliardClack(clamp(Math.abs(vn) / 620, 0.25, 1.05));
              }
            }
          }
        }
      }

      const anyMoving = st.balls.some(
        (b) => !b.pocketed && b.sinking === 0 && (Math.abs(b.vx) > 0.5 || Math.abs(b.vy) > 0.5),
      );
      if (!anyMoving && !anySinking) {
        resolveEndOfShot(st);
      }
    };

    const drawBall = (ctx: CanvasRenderingContext2D, b: Ball, overrideRadius?: number) => {
      const r = overrideRadius ?? BALL_R * (1 - b.sinking * 0.72);
      if (r <= 1) return;
      const spec = BALL_COLORS[b.num] ?? { color: '#fff' };

      ctx.save();
      // Drop shadow
      ctx.beginPath();
      ctx.arc(b.x + 2.5, b.y + 3, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
      ctx.fill();

      // Base sphere
      ctx.beginPath();
      ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
      ctx.clip();

      if (spec.stripe) {
        ctx.fillStyle = '#fcfaf2';
        ctx.fillRect(b.x - r, b.y - r, r * 2, r * 2);
        ctx.fillStyle = spec.color;
        ctx.fillRect(b.x - r, b.y - r * 0.54, r * 2, r * 1.08);
      } else {
        ctx.fillStyle = spec.color;
        ctx.fillRect(b.x - r, b.y - r, r * 2, r * 2);
      }

      // Glossy 3D shading overlay
      const shade = ctx.createRadialGradient(b.x - r * 0.35, b.y - r * 0.38, r * 0.1, b.x, b.y, r);
      shade.addColorStop(0, 'rgba(255,255,255,0.52)');
      shade.addColorStop(0.45, 'rgba(255,255,255,0.06)');
      shade.addColorStop(1, 'rgba(0,0,0,0.42)');
      ctx.fillStyle = shade;
      ctx.fillRect(b.x - r, b.y - r, r * 2, r * 2);

      // Crisp white number badge for object balls 1..9
      if (b.num > 0 && r > 6) {
        ctx.beginPath();
        ctx.arc(b.x, b.y, r * 0.48, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();

        ctx.fillStyle = '#111827';
        ctx.font = `900 ${Math.round(r * 0.78)}px "Plus Jakarta Sans", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(b.num), b.x, b.y + 0.6);
      }

      ctx.restore();
    };

    const drawTable = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const st = stateRef.current;

      // Mahogany wood outer frame with procedural/artist woodgrain texture
      const woodTex = getSurfaceTextureSource('boardWood');
      if (woodTex) {
        ctx.drawImage(woodTex, 0, 0, W, H);
      }
      const woodGrad = ctx.createLinearGradient(0, 0, W, H);
      woodGrad.addColorStop(0, woodTex ? 'rgba(74, 29, 25, 0.62)' : '#4a1d19');
      woodGrad.addColorStop(0.5, woodTex ? 'rgba(104, 44, 35, 0.52)' : '#682c23');
      woodGrad.addColorStop(1, woodTex ? 'rgba(59, 21, 18, 0.7)' : '#3b1512');
      ctx.fillStyle = woodGrad;
      ctx.fillRect(0, 0, W, H);

      // Gold trim bevel
      ctx.strokeStyle = 'rgba(226, 194, 125, 0.55)';
      ctx.lineWidth = 2;
      ctx.strokeRect(8, 8, W - 16, H - 16);

      // Emerald felt surface with woven tournament felt texture
      const feltW = W - RAIL * 2;
      const feltH = H - RAIL * 2;
      const feltTex = getSurfaceTextureSource('billiardsFelt');
      if (feltTex) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(RAIL, RAIL, feltW, feltH);
        ctx.clip();
        const tileSize = 360;
        for (let tx = RAIL; tx < W - RAIL; tx += tileSize) {
          for (let ty = RAIL; ty < H - RAIL; ty += tileSize) {
            ctx.drawImage(feltTex, tx, ty, tileSize, tileSize);
          }
        }
        ctx.restore();
      }
      const feltGrad = ctx.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.56);
      feltGrad.addColorStop(0, feltTex ? 'rgba(18, 107, 81, 0.18)' : '#126b51');
      feltGrad.addColorStop(0.68, feltTex ? 'rgba(12, 77, 58, 0.28)' : '#0c4d3a');
      feltGrad.addColorStop(1, feltTex ? 'rgba(5, 34, 26, 0.56)' : '#073326');
      ctx.fillStyle = feltGrad;
      ctx.fillRect(RAIL, RAIL, feltW, feltH);

      // Inner cushion shadow
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.lineWidth = 5;
      ctx.strokeRect(RAIL + 2, RAIL + 2, W - RAIL * 2 - 4, H - RAIL * 2 - 4);

      // Head string & foot spot
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(205, RAIL);
      ctx.lineTo(205, H - RAIL);
      ctx.stroke();

      ctx.fillStyle = 'rgba(250, 227, 170, 0.32)';
      ctx.beginPath();
      ctx.arc(555, H / 2, 3.5, 0, Math.PI * 2);
      ctx.fill();

      // Gold diamond rail sights
      ctx.fillStyle = '#e2c27d';
      const sightXs = [150, 265, 515, 630];
      for (const sx of sightXs) {
        ctx.beginPath();
        ctx.arc(sx, RAIL / 2, 3, 0, Math.PI * 2);
        ctx.arc(sx, H - RAIL / 2, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      const sightYs = [130, 210, 290];
      for (const sy of sightYs) {
        ctx.beginPath();
        ctx.arc(RAIL / 2, sy, 3, 0, Math.PI * 2);
        ctx.arc(W - RAIL / 2, sy, 3, 0, Math.PI * 2);
        ctx.fill();
      }

      // 6 Pockets
      for (const p of POCKETS) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r + 3, 0, Math.PI * 2);
        ctx.fillStyle = '#c59b48';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = '#07060d';
        ctx.fill();
      }

      // Highlight lowest-numbered target ball with subtle golden aura
      const lowestNum = getLowestObjectBall(st.balls);
      const lowestBall = st.balls.find((b) => b.num === lowestNum && !b.pocketed && b.sinking === 0);
      if (lowestBall && st.phase !== 'gameover') {
        ctx.save();
        ctx.strokeStyle = 'rgba(250, 227, 170, 0.85)';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(lowestBall.x, lowestBall.y, BALL_R + 5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Draw all active/sinking balls
      for (const b of st.balls) {
        if (b.pocketed) continue;
        if (b.num === 0 && st.phase === 'ball_in_hand' && !seatPair[st.turn].isAi) continue;
        drawBall(ctx, b);
      }

      // Ball-in-hand placement preview
      if (st.phase === 'ball_in_hand' && !seatPair[st.turn].isAi) {
        const px = clamp(st.hoverX, RAIL + BALL_R + 2, W - RAIL - BALL_R - 2);
        const py = clamp(st.hoverY, RAIL + BALL_R + 2, H - RAIL - BALL_R - 2);
        const valid = isSpotClear(st.balls, px, py, 0);
        ctx.save();
        ctx.globalAlpha = 0.78;
        drawBall(
          ctx,
          { num: 0, x: px, y: py, vx: 0, vy: 0, pocketed: false, sinking: 0, sinkX: 0, sinkY: 0 },
          BALL_R,
        );
        ctx.strokeStyle = valid ? '#34d399' : '#fb7185';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(px, py, BALL_R + 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Aiming trajectory guide + Ghost target preview + Cue stick
      const cue = st.balls[0];
      const showHumanAim = st.phase === 'aim' && !seatPair[st.turn].isAi && !cue.pocketed;
      const showAiAim = st.phase === 'ai_thinking' && !cue.pocketed;

      if (showHumanAim || showAiAim) {
        let dirX = 1;
        let dirY = 0;
        let powerRatio = 0;
        let activeAim = false;

        if (showAiAim) {
          dirX = Math.cos(st.aiAimAngle);
          dirY = Math.sin(st.aiAimAngle);
          powerRatio = st.aiPower * (1 - clamp(st.aiTimer, 0, 1) * 0.45);
          activeAim = true;
        } else if (st.dragging) {
          const vec = computeDragVector(st);
          if (vec.dist >= 8) {
            dirX = vec.dirX;
            dirY = vec.dirY;
            powerRatio = vec.powerRatio;
            activeAim = true;
          }
        } else {
          // Subtle live hover aim toward mouse cursor
          const dx = st.hoverX - cue.x;
          const dy = st.hoverY - cue.y;
          const len = Math.hypot(dx, dy);
          if (len > 14) {
            dirX = dx / len;
            dirY = dy / len;
            activeAim = true;
          }
        }

        if (activeAim) {
          const ray = raycastAim(st.balls, cue.x, cue.y, dirX, dirY);

          // Dashed trajectory line
          ctx.save();
          ctx.strokeStyle = st.dragging || showAiAim ? 'rgba(250, 227, 170, 0.88)' : 'rgba(255, 255, 255, 0.35)';
          ctx.lineWidth = st.dragging || showAiAim ? 2 : 1.4;
          ctx.setLineDash([7, 6]);
          ctx.beginPath();
          ctx.moveTo(cue.x, cue.y);
          ctx.lineTo(ray.hitX, ray.hitY);
          ctx.stroke();

          // Ghost cue ball at impact point
          ctx.setLineDash([]);
          ctx.strokeStyle =
            ray.hitBall && ray.hitBall.num !== lowestNum
              ? 'rgba(251, 113, 133, 0.85)'
              : 'rgba(250, 227, 170, 0.85)';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(ray.hitX, ray.hitY, BALL_R, 0, Math.PI * 2);
          ctx.stroke();

          // Deflected object ball direction preview
          if (ray.hitBall) {
            ctx.strokeStyle =
              ray.hitBall.num === lowestNum
                ? 'rgba(52, 211, 153, 0.92)'
                : 'rgba(251, 113, 133, 0.78)';
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.moveTo(ray.hitBall.x, ray.hitBall.y);
            ctx.lineTo(
              ray.hitBall.x + ray.targetDirX * 82,
              ray.hitBall.y + ray.targetDirY * 82,
            );
            ctx.stroke();
          }

          // Animated Cue Stick behind cue ball
          const pullback = 16 + powerRatio * 64;
          const stickLen = 190;
          const tipX = cue.x - dirX * pullback;
          const tipY = cue.y - dirY * pullback;
          const buttX = cue.x - dirX * (pullback + stickLen);
          const buttY = cue.y - dirY * (pullback + stickLen);

          const stickGrad = ctx.createLinearGradient(tipX, tipY, buttX, buttY);
          stickGrad.addColorStop(0, '#38bdf8'); // blue chalk tip
          stickGrad.addColorStop(0.04, '#f8fafc'); // ferrule
          stickGrad.addColorStop(0.35, '#e8c48d'); // maple shaft
          stickGrad.addColorStop(1, '#3b1512'); // mahogany butt

          ctx.strokeStyle = stickGrad;
          ctx.lineWidth = 5.5;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(tipX, tipY);
          ctx.lineTo(buttX, buttY);
          ctx.stroke();

          // On-canvas power gauge bar while dragging
          if (st.dragging && powerRatio > 0.04) {
            const barW = 160;
            const barH = 10;
            const bx = W / 2 - barW / 2;
            const by = H - 22;
            ctx.fillStyle = 'rgba(10, 7, 20, 0.82)';
            ctx.fillRect(bx - 2, by - 2, barW + 4, barH + 4);
            const pGrad = ctx.createLinearGradient(bx, 0, bx + barW, 0);
            pGrad.addColorStop(0, '#34d399');
            pGrad.addColorStop(0.6, '#facc15');
            pGrad.addColorStop(1, '#f43f5e');
            ctx.fillStyle = pGrad;
            ctx.fillRect(bx, by, barW * powerRatio, barH);
          }

          ctx.restore();
        }
      }
    };

    const loop = (now: number) => {
      const dt = Math.min(0.033, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      if (!sync.isOnline || sync.isHost) {
        stepPhysics(dt);
        if (sync.isOnline && sync.isHost && stateRef.current.phase === 'moving' && now - lastSyncEmitRef.current >= 50) {
          lastSyncEmitRef.current = now;
          const st = stateRef.current;
          sync.sendGameBoardSync({
            balls: st.balls,
            turn: st.turn,
            phase: st.phase,
            winner: st.winner,
            statusMsg: st.statusMsg,
          });
        }
      }
      drawTable();
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [launchCueBall, onComplete, seatPair, sync, syncUi]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, width: '100%' }}>
      <div className="pc-status-bar" style={{ maxWidth: 800 }}>
        <AvatarBadge
          avatarId={p1Seat.avatarId}
          size="sm"
          active={uiSnap.turn === 0 && uiSnap.winner === null}
          isAi={p1Seat.isAi}
          label={p1Seat.name}
          sublabel={uiSnap.turn === 0 ? pick({ 'zh-TW': '擊球中', en: 'Shooting', ja: 'ターン中' }) : undefined}
        />

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
          <span style={{ fontSize: '0.74rem', color: 'rgba(248,242,230,0.72)' }}>
            {pick({ 'zh-TW': '目標球', en: 'Target', ja: '狙い球' })}:
          </span>
          {uiSnap.remaining.map((num) => {
            const spec = BALL_COLORS[num];
            const isTarget = num === uiSnap.lowest;
            return (
              <span
                key={num}
                className="pc-tabular"
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: '50%',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '0.72rem',
                  fontWeight: 900,
                  background: spec.stripe
                    ? `linear-gradient(180deg, #fcfaf2 20%, ${spec.color} 20%, ${spec.color} 80%, #fcfaf2 80%)`
                    : spec.color,
                  color: num === 1 || num === 9 ? '#111827' : '#ffffff',
                  border: isTarget ? '2px solid #fae3aa' : '1px solid rgba(255,255,255,0.35)',
                  boxShadow: isTarget ? '0 0 12px rgba(250, 227, 170, 0.85)' : 'none',
                  transform: isTarget ? 'scale(1.16)' : 'scale(1)',
                }}
              >
                {num}
              </span>
            );
          })}
        </div>

        <AvatarBadge
          avatarId={p2Seat.avatarId}
          size="sm"
          active={uiSnap.turn === 1 && uiSnap.winner === null}
          isAi={p2Seat.isAi}
          label={p2Seat.name}
          sublabel={uiSnap.turn === 1 ? pick({ 'zh-TW': '擊球中', en: 'Shooting', ja: 'ターン中' }) : undefined}
        />
      </div>

      <div className="pc-canvas-frame" style={{ width: '100%', maxWidth: 780 }}>
        <canvas
          ref={canvasRef}
          width={W}
          height={H}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          style={{
            width: '100%',
            maxWidth: '100%',
            height: 'auto',
            display: 'block',
            touchAction: 'none',
            cursor: uiSnap.phase === 'ball_in_hand' ? 'crosshair' : 'grab',
          }}
        />
      </div>

      <div
        className="pc-panel"
        style={{
          width: '100%',
          maxWidth: 780,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontSize: '0.84rem', fontWeight: 700, color: '#fae3aa' }}>
            {pick(uiSnap.statusMsg)}
          </span>
          <span style={{ fontSize: '0.75rem', color: 'rgba(248, 242, 230, 0.68)' }}>
            {uiSnap.powerPct > 0
              ? pick({
                  'zh-TW': `蓄力強度：${uiSnap.powerPct}%（鬆開擊球，按 Esc 取消）`,
                  en: `Shot Power: ${uiSnap.powerPct}% (Release to strike, Esc to cancel)`,
                  ja: `パワー：${uiSnap.powerPct}%（離してショット、Escでキャンセル）`,
                })
              : pick({
                  'zh-TW': '操作：往反方向拖曳蓄力並鬆開出桿。合法打進 9 號球即獲勝！',
                  en: 'Controls: Drag backward from cue ball (or table) and release to shoot. Legally pot the 9-ball to win!',
                  ja: '操作：後ろへドラッグして離すとショット。9番を合法的に落とせば勝利！',
                })}
          </span>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="pc-btn pc-btn--sm" onClick={resetTable}>
            {pick({ 'zh-TW': '重新排球', en: 'Re-Rack', ja: 'リラック' })}
          </button>
          {uiSnap.winner !== null && (
            <button type="button" className="pc-btn pc-btn--sm pc-btn--gold" onClick={onRequestRestart}>
              {pick({ 'zh-TW': '再來一局', en: 'Play Again', ja: 'もう一度' })}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
