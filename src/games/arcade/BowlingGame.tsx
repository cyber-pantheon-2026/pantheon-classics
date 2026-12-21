import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AvatarBadge } from '../../components/AvatarBadge';
import { useI18n } from '../../i18n/I18nContext';
import { parlorAudio } from '../../systems/audio';
import { getSurfaceTextureSource } from '../../systems/textures';
import type { GameComponentProps, PartySeat } from '../../types/classics';

const W = 540;
const H = 520;
const LANE_W = 260;
const LANE_L = (W - LANE_W) / 2;
const LANE_R = LANE_L + LANE_W;
const GUTTER_W = 34;
const FOUL_Y = 444;
const PIN_DECK_Y = 128;
const BALL_R = 16;
const PIN_R = 9.5;

type ThrowPhase = 'pos' | 'spin' | 'power' | 'ai_prep' | 'rolling' | 'settle' | 'gameover';

interface Pin {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  angVel: number;
  standing: boolean;
  knockedThisRoll: boolean;
  removed: boolean;
}

interface BowlingBall {
  x: number;
  y: number;
  vx: number;
  vy: number;
  spin: number; // -1..+1
  inGutter: boolean;
  rotation: number;
}

interface FrameCell {
  marks: string[];
  cumulative: number | null;
}

interface BowlerScore {
  frames: FrameCell[];
  total: number;
  isComplete: boolean;
}

interface LaneState {
  playerCount: number;
  currentFrame: number; // 0..9
  currentPlayer: number; // 0..playerCount-1
  rollInFrame: number; // 0, 1, or 2 (frame 10)
  rollsByPlayer: number[][];
  phase: ThrowPhase;
  meterT: number;
  chosenX: number;
  chosenSpin: number; // -1..+1
  chosenPower: number; // 0.35..1
  ball: BowlingBall;
  pins: Pin[];
  pinsUpAtRollStart: number;
  rollTimer: number;
  settleTimer: number;
  aiPrepTimer: number;
  aiTargetX: number;
  aiTargetSpin: number;
  aiTargetPower: number;
  hitSoundPlayed: boolean;
  calloutText: string;
  calloutColor: string;
  calloutAlpha: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function createPinRack(): Pin[] {
  const pins: Pin[] = [];
  const rowGap = 24;
  const colGap = 29;
  let id = 1;
  // Standard 10-pin triangle (front pin at bottom of rack, row 3 at back)
  for (let row = 0; row < 4; row++) {
    const count = row + 1;
    const y = PIN_DECK_Y - row * rowGap;
    const startX = W / 2 - ((count - 1) * colGap) / 2;
    for (let i = 0; i < count; i++) {
      pins.push({
        id: id++,
        x: startX + i * colGap,
        y,
        vx: 0,
        vy: 0,
        angle: 0,
        angVel: 0,
        standing: true,
        knockedThisRoll: false,
        removed: false,
      });
    }
  }
  return pins;
}

function computeBowlerScore(rolls: number[]): BowlerScore {
  const frames: FrameCell[] = [];
  let idx = 0;
  let running = 0;
  let lastValidTotal = 0;
  let complete = false;

  for (let f = 0; f < 10; f++) {
    if (f < 9) {
      const r1 = rolls[idx];
      if (r1 === undefined) {
        frames.push({ marks: ['', ''], cumulative: null });
        continue;
      }
      if (r1 === 10) {
        const b1 = rolls[idx + 1];
        const b2 = rolls[idx + 2];
        let cum: number | null = null;
        if (b1 !== undefined && b2 !== undefined) {
          running += 10 + b1 + b2;
          cum = running;
          lastValidTotal = running;
        }
        frames.push({ marks: ['', 'X'], cumulative: cum });
        idx += 1;
      } else {
        const r2 = rolls[idx + 1];
        const m1 = r1 === 0 ? '-' : String(r1);
        if (r2 === undefined) {
          frames.push({ marks: [m1, ''], cumulative: null });
          idx += 1;
          continue;
        }
        const isSpare = r1 + r2 === 10;
        const m2 = isSpare ? '/' : r2 === 0 ? '-' : String(r2);
        let cum: number | null = null;
        if (isSpare) {
          const b1 = rolls[idx + 2];
          if (b1 !== undefined) {
            running += 10 + b1;
            cum = running;
            lastValidTotal = running;
          }
        } else {
          running += r1 + r2;
          cum = running;
          lastValidTotal = running;
        }
        frames.push({ marks: [m1, m2], cumulative: cum });
        idx += 2;
      }
    } else {
      // Frame 10
      const r1 = rolls[idx];
      const r2 = rolls[idx + 1];
      const r3 = rolls[idx + 2];
      const m1 = r1 === undefined ? '' : r1 === 10 ? 'X' : r1 === 0 ? '-' : String(r1);
      let m2 = '';
      if (r2 !== undefined && r1 !== undefined) {
        if (r1 === 10) {
          m2 = r2 === 10 ? 'X' : r2 === 0 ? '-' : String(r2);
        } else {
          m2 = r1 + r2 === 10 ? '/' : r2 === 0 ? '-' : String(r2);
        }
      }
      let m3 = '';
      if (r3 !== undefined && r1 !== undefined && r2 !== undefined) {
        if (r3 === 10) {
          m3 = 'X';
        } else if (r1 === 10 && r2 < 10 && r2 + r3 === 10) {
          m3 = '/';
        } else {
          m3 = r3 === 0 ? '-' : String(r3);
        }
      }

      const tenthDone =
        (r1 !== undefined && r2 !== undefined && r1 < 10 && r1 + r2 < 10) ||
        r3 !== undefined;

      let cum: number | null = null;
      if (tenthDone && r1 !== undefined && r2 !== undefined) {
        running += r1 + r2 + (r3 ?? 0);
        cum = running;
        lastValidTotal = running;
        complete = true;
      }
      frames.push({ marks: [m1, m2, m3], cumulative: cum });
    }
  }

  return { frames, total: lastValidTotal, isComplete: complete };
}

function createInitialLane(playerCount: number, firstIsAi: boolean): LaneState {
  return {
    playerCount,
    currentFrame: 0,
    currentPlayer: 0,
    rollInFrame: 0,
    rollsByPlayer: Array.from({ length: playerCount }, () => []),
    phase: firstIsAi ? 'ai_prep' : 'pos',
    meterT: 0,
    chosenX: W / 2,
    chosenSpin: 0,
    chosenPower: 0.85,
    ball: {
      x: W / 2,
      y: FOUL_Y + 18,
      vx: 0,
      vy: 0,
      spin: 0,
      inGutter: false,
      rotation: 0,
    },
    pins: createPinRack(),
    pinsUpAtRollStart: 10,
    rollTimer: 0,
    settleTimer: 0,
    aiPrepTimer: 0.85,
    aiTargetX: W / 2 + (Math.random() - 0.5) * 32,
    aiTargetSpin: (Math.random() - 0.5) * 0.45,
    aiTargetPower: 0.78 + Math.random() * 0.18,
    hitSoundPlayed: false,
    calloutText: '',
    calloutColor: '#fae3aa',
    calloutAlpha: 0,
  };
}

export const BowlingGame: React.FC<GameComponentProps> = ({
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

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<LaneState>(createInitialLane(activeSeats.length, activeSeats[0].isAi));
  const completedRef = useRef(false);

  const [uiSnap, setUiSnap] = useState<{
    currentFrame: number;
    currentPlayer: number;
    rollInFrame: number;
    phase: ThrowPhase;
    scores: BowlerScore[];
    winnerIdx: number | null;
  }>(() => ({
    currentFrame: 0,
    currentPlayer: 0,
    rollInFrame: 0,
    phase: stateRef.current.phase,
    scores: activeSeats.map(() => computeBowlerScore([])),
    winnerIdx: null,
  }));

  const syncUi = useCallback(
    (winnerIdx: number | null = null) => {
      const st = stateRef.current;
      setUiSnap({
        currentFrame: st.currentFrame,
        currentPlayer: st.currentPlayer,
        rollInFrame: st.rollInFrame,
        phase: st.phase,
        scores: st.rollsByPlayer.map((r) => computeBowlerScore(r)),
        winnerIdx,
      });
    },
    [],
  );

  const launchBall = useCallback((x: number, spin: number, power: number) => {
    const st = stateRef.current;
    st.chosenX = x;
    st.chosenSpin = spin;
    st.chosenPower = power;
    st.pinsUpAtRollStart = st.pins.filter((p) => p.standing && !p.removed).length;
    st.ball = {
      x,
      y: FOUL_Y + 12,
      vx: -spin * 52, // initial push opposite hook so ball arcs back into pocket!
      vy: -(410 + power * 360),
      spin,
      inGutter: false,
      rotation: 0,
    };
    st.rollTimer = 0;
    st.hitSoundPlayed = false;
    st.phase = 'rolling';
    parlorAudio.playUiClick();
    syncUi();
  }, [syncUi]);

  const advanceThrowStep = useCallback(() => {
    parlorAudio.unlock();
    const st = stateRef.current;
    if (activeSeats[st.currentPlayer]?.isAi) return;

    if (st.phase === 'pos') {
      st.phase = 'spin';
      st.meterT = 0;
      parlorAudio.playUiClick();
      syncUi();
    } else if (st.phase === 'spin') {
      st.phase = 'power';
      st.meterT = 0;
      parlorAudio.playUiClick();
      syncUi();
    } else if (st.phase === 'power') {
      launchBall(st.chosenX, st.chosenSpin, st.chosenPower);
    }
  }, [activeSeats, launchBall, syncUi]);

  const resetMatch = useCallback(() => {
    stateRef.current = createInitialLane(activeSeats.length, activeSeats[0].isAi);
    completedRef.current = false;
    parlorAudio.playUiClick();
    syncUi(null);
  }, [activeSeats, syncUi]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'Enter') {
        const ph = stateRef.current.phase;
        if (ph === 'pos' || ph === 'spin' || ph === 'power') {
          e.preventDefault();
          advanceThrowStep();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [advanceThrowStep]);

  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const setupNextTurn = (st: LaneState, resetPins: boolean) => {
      if (resetPins) {
        st.pins = createPinRack();
      } else {
        for (const p of st.pins) {
          if (!p.standing) p.removed = true;
          p.vx = 0;
          p.vy = 0;
          p.angVel = 0;
        }
      }

      const nextIsAi = activeSeats[st.currentPlayer]?.isAi ?? false;
      st.meterT = 0;
      st.chosenX = W / 2;
      st.chosenSpin = 0;
      st.chosenPower = 0.85;
      st.ball = {
        x: W / 2,
        y: FOUL_Y + 18,
        vx: 0,
        vy: 0,
        spin: 0,
        inGutter: false,
        rotation: 0,
      };

      if (nextIsAi) {
        // AI aims toward center of standing pins
        const standing = st.pins.filter((p) => p.standing && !p.removed);
        const avgX =
          standing.length > 0
            ? standing.reduce((acc, p) => acc + p.x, 0) / standing.length
            : W / 2;
        const pocketOffset = standing.length === 10 ? 14 : 0;
        st.aiTargetX = clamp(avgX + pocketOffset + (Math.random() - 0.5) * 34, LANE_L + 36, LANE_R - 36);
        st.aiTargetSpin = clamp((W / 2 - st.aiTargetX) / 140 + (Math.random() - 0.5) * 0.25, -0.65, 0.65);
        st.aiTargetPower = clamp(0.76 + Math.random() * 0.2, 0.65, 0.96);
        st.aiPrepTimer = 0.72;
        st.phase = 'ai_prep';
      } else {
        st.phase = 'pos';
      }
      syncUi();
    };

    const finishRoll = (st: LaneState) => {
      const standingNow = st.pins.filter((p) => p.standing && !p.removed).length;
      const knocked = Math.max(0, st.pinsUpAtRollStart - standingNow);
      const pRolls = st.rollsByPlayer[st.currentPlayer];
      pRolls.push(knocked);

      const isTenth = st.currentFrame === 9;
      let frameOver = false;
      let resetPins = false;

      // Determine callout banner
      if (knocked === 0) {
        st.calloutText = st.ball.inGutter ? 'GUTTER!' : 'MISS!';
        st.calloutColor = '#94a3b8';
      } else if (st.pinsUpAtRollStart === 10 && knocked === 10) {
        st.calloutText = 'STRIKE! ⚡';
        st.calloutColor = '#fae3aa';
        parlorAudio.playAlert();
      } else if (standingNow === 0) {
        st.calloutText = 'SPARE! ✨';
        st.calloutColor = '#34d399';
        parlorAudio.playAlert();
      } else {
        st.calloutText = `+${knocked} PINS`;
        st.calloutColor = '#7dd3fc';
      }
      st.calloutAlpha = 1;

      if (!isTenth) {
        if (st.rollInFrame === 0 && knocked === 10) {
          frameOver = true;
          resetPins = true;
        } else if (st.rollInFrame === 1) {
          frameOver = true;
          resetPins = true;
        } else {
          st.rollInFrame = 1;
          resetPins = false;
        }
      } else {
        // Frame 10 logic
        if (st.rollInFrame === 0) {
          st.rollInFrame = 1;
          resetPins = knocked === 10;
        } else if (st.rollInFrame === 1) {
          const r1 = pRolls[pRolls.length - 2] ?? 0;
          if (r1 === 10 || r1 + knocked === 10) {
            st.rollInFrame = 2;
            resetPins = standingNow === 0;
          } else {
            frameOver = true;
            resetPins = true;
          }
        } else {
          frameOver = true;
          resetPins = true;
        }
      }

      if (frameOver) {
        st.rollInFrame = 0;
        st.currentPlayer += 1;
        if (st.currentPlayer >= st.playerCount) {
          st.currentPlayer = 0;
          st.currentFrame += 1;
        }
      }

      // Check game completion
      if (st.currentFrame >= 10) {
        st.phase = 'gameover';
        const finalScores = st.rollsByPlayer.map((r) => computeBowlerScore(r).total);
        let bestIdx = 0;
        for (let i = 1; i < finalScores.length; i++) {
          if (finalScores[i] > finalScores[bestIdx]) bestIdx = i;
        }
        syncUi(bestIdx);

        if (!completedRef.current) {
          completedRef.current = true;
          const winnerSeat = activeSeats[bestIdx];
          const topScore = finalScores[bestIdx];
          const isTie = finalScores.filter((s) => s === topScore).length > 1;
          const humanWon = !winnerSeat.isAi;
          if (humanWon || isTie) parlorAudio.playWin();
          else parlorAudio.playLose();

          onComplete({
            outcome: isTie ? 'draw' : humanWon ? 'win' : 'loss',
            score: finalScores[0] ?? topScore,
            winnerSeat: winnerSeat.seatIndex,
            winnerName: winnerSeat.name,
            summary: isTie
              ? {
                  'zh-TW': `星界保齡球平手！最高總分 ${topScore} 分！`,
                  en: `Astral Bowling ended in a tie at ${topScore} points!`,
                  ja: `アストラルボウリング引き分け！最高スコア ${topScore} 点！`,
                }
              : {
                  'zh-TW': `${winnerSeat.name} 以 ${topScore} 分奪下星界保齡球冠軍！`,
                  en: `${winnerSeat.name} wins Astral Bowling with ${topScore} points!`,
                  ja: `${winnerSeat.name} が ${topScore} 点でアストラルボウリング優勝！`,
                },
          });
        }
        return;
      }

      st.phase = 'settle';
      st.settleTimer = 1.05;
      // Store whether pins should reset once settle finishes
      (st as LaneState & { _pendingResetPins?: boolean })._pendingResetPins = resetPins;
      syncUi();
    };

    const step = (dt: number) => {
      const st = stateRef.current;

      if (st.calloutAlpha > 0) {
        st.calloutAlpha = Math.max(0, st.calloutAlpha - dt * 0.72);
      }

      if (st.phase === 'pos') {
        st.meterT += dt * 2.1;
        const s = Math.sin(st.meterT);
        st.chosenX = W / 2 + s * (LANE_W / 2 - BALL_R - 14);
        st.ball.x = st.chosenX;
        st.ball.y = FOUL_Y + 18;
      } else if (st.phase === 'spin') {
        st.meterT += dt * 2.75;
        st.chosenSpin = Math.sin(st.meterT);
      } else if (st.phase === 'power') {
        st.meterT += dt * 3.1;
        st.chosenPower = 0.38 + ((Math.sin(st.meterT) + 1) / 2) * 0.62;
      } else if (st.phase === 'ai_prep') {
        st.aiPrepTimer -= dt;
        st.chosenX += (st.aiTargetX - st.chosenX) * Math.min(1, dt * 8);
        st.chosenSpin = st.aiTargetSpin;
        st.chosenPower = st.aiTargetPower;
        st.ball.x = st.chosenX;
        st.ball.y = FOUL_Y + 18;
        if (st.aiPrepTimer <= 0) {
          launchBall(st.aiTargetX, st.aiTargetSpin, st.aiTargetPower);
        }
      } else if (st.phase === 'rolling') {
        st.rollTimer += dt;
        const b = st.ball;

        // Hook curve intensifies in backend of lane
        if (!b.inGutter) {
          const backendFactor = b.y < 300 ? 1.55 : 0.72;
          b.vx += b.spin * 155 * backendFactor * dt;
        }

        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.rotation += b.vy * dt * 0.04;

        // Gutter capture
        if (!b.inGutter && (b.x - BALL_R * 0.45 < LANE_L || b.x + BALL_R * 0.45 > LANE_R)) {
          b.inGutter = true;
          b.vx = 0;
          b.x = b.x < W / 2 ? LANE_L - GUTTER_W / 2 : LANE_R + GUTTER_W / 2;
        }

        // Ball-Pin collisions
        let hitThisFrame = 0;
        for (const p of st.pins) {
          if (p.removed) continue;
          const dx = p.x - b.x;
          const dy = p.y - b.y;
          const dist = Math.hypot(dx, dy);
          const minDist = BALL_R + PIN_R;
          if (!b.inGutter && dist < minDist && dist > 0.001) {
            const nx = dx / dist;
            const ny = dy / dist;
            const overlap = minDist - dist;
            p.x += nx * overlap;
            p.y += ny * overlap;

            const ballSpd = Math.hypot(b.vx, b.vy);
            p.vx += nx * ballSpd * 0.72 + b.vx * 0.25 + (Math.random() - 0.5) * 35;
            p.vy += ny * ballSpd * 0.72 + b.vy * 0.22;
            p.angVel += (nx > 0 ? 1 : -1) * (5 + Math.random() * 7);
            p.standing = false;
            p.knockedThisRoll = true;
            // Slight ball deflection
            b.vx -= nx * 16;
            b.vy *= 0.96;
            hitThisFrame++;
          }
        }

        // Pin-Pin chain scatter collisions
        for (let i = 0; i < st.pins.length; i++) {
          const a = st.pins[i];
          if (a.removed) continue;
          for (let j = i + 1; j < st.pins.length; j++) {
            const c = st.pins[j];
            if (c.removed) continue;
            const dx = c.x - a.x;
            const dy = c.y - a.y;
            const dist = Math.hypot(dx, dy);
            const minDist = PIN_R * 2.15;
            if (dist < minDist && dist > 0.001) {
              const spdA = Math.hypot(a.vx, a.vy);
              const spdC = Math.hypot(c.vx, c.vy);
              if (spdA > 28 || spdC > 28) {
                const nx = dx / dist;
                const ny = dy / dist;
                const overlap = (minDist - dist) * 0.5;
                a.x -= nx * overlap;
                a.y -= ny * overlap;
                c.x += nx * overlap;
                c.y += ny * overlap;

                const rvx = c.vx - a.vx;
                const rvy = c.vy - a.vy;
                const vn = rvx * nx + rvy * ny;
                if (vn < 0) {
                  const imp = -0.92 * vn;
                  a.vx -= imp * nx;
                  a.vy -= imp * ny;
                  c.vx += imp * nx;
                  c.vy += imp * ny;
                  a.standing = false;
                  c.standing = false;
                  a.knockedThisRoll = true;
                  c.knockedThisRoll = true;
                  a.angVel += (Math.random() - 0.5) * 10;
                  c.angVel += (Math.random() - 0.5) * 10;
                  hitThisFrame++;
                }
              }
            }
          }
        }

        if (hitThisFrame > 0 && !st.hitSoundPlayed) {
          st.hitSoundPlayed = true;
          parlorAudio.playBowlingPins(Math.max(4, hitThisFrame * 3));
        }

        // Update moving pins
        for (const p of st.pins) {
          if (p.removed) continue;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.vx *= Math.pow(0.93, dt * 60);
          p.vy *= Math.pow(0.93, dt * 60);
          p.angle += p.angVel * dt;
          p.angVel *= Math.pow(0.94, dt * 60);
          if (Math.hypot(p.vx, p.vy) > 45) {
            p.standing = false;
            p.knockedThisRoll = true;
          }
        }

        const ballPastPit = b.y < 14;
        const pinsSettled = st.pins.every(
          (p) => p.removed || (Math.abs(p.vx) < 12 && Math.abs(p.vy) < 12),
        );
        if ((ballPastPit && pinsSettled && st.rollTimer > 0.95) || st.rollTimer > 2.8) {
          finishRoll(st);
        }
      } else if (st.phase === 'settle') {
        st.settleTimer -= dt;
        if (st.settleTimer <= 0) {
          const pendingReset =
            (st as LaneState & { _pendingResetPins?: boolean })._pendingResetPins ?? true;
          setupNextTurn(st, pendingReset);
        }
      }
    };

    const draw = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const st = stateRef.current;

      // Obsidian starlight hall backdrop with subtle cyber-grid texture
      const hallGrad = ctx.createLinearGradient(0, 0, 0, H);
      hallGrad.addColorStop(0, '#0a0718');
      hallGrad.addColorStop(1, '#140e2a');
      ctx.fillStyle = hallGrad;
      ctx.fillRect(0, 0, W, H);
      const gridTex = getSurfaceTextureSource('cyberGrid');
      if (gridTex) {
        ctx.save();
        ctx.globalAlpha = 0.55;
        ctx.drawImage(gridTex, 0, 0, W, H);
        ctx.restore();
      }

      // Left & right glowing gutters
      ctx.fillStyle = '#070512';
      ctx.fillRect(LANE_L - GUTTER_W, 24, GUTTER_W, H - 48);
      ctx.fillRect(LANE_R, 24, GUTTER_W, H - 48);
      ctx.strokeStyle = 'rgba(226, 194, 125, 0.35)';
      ctx.lineWidth = 2;
      ctx.strokeRect(LANE_L - GUTTER_W, 24, LANE_W + GUTTER_W * 2, H - 48);

      // Polished maple bowling lane with plank texture + perspective gloss overlay
      const laneTex = getSurfaceTextureSource('bowlingLane');
      if (laneTex) {
        ctx.drawImage(laneTex, LANE_L, 24, LANE_W, H - 48);
      }
      const laneGrad = ctx.createLinearGradient(LANE_L, 0, LANE_R, 0);
      laneGrad.addColorStop(0, laneTex ? 'rgba(64, 30, 14, 0.45)' : '#4f2718');
      laneGrad.addColorStop(0.22, laneTex ? 'rgba(110, 56, 26, 0.2)' : '#7b4125');
      laneGrad.addColorStop(0.5, laneTex ? 'rgba(255, 244, 214, 0.08)' : '#965632');
      laneGrad.addColorStop(0.78, laneTex ? 'rgba(110, 56, 26, 0.2)' : '#7b4125');
      laneGrad.addColorStop(1, laneTex ? 'rgba(64, 30, 14, 0.45)' : '#4f2718');
      ctx.fillStyle = laneGrad;
      ctx.fillRect(LANE_L, 24, LANE_W, H - 48);

      // Subtle vertical perspective polish along lane length
      const laneDepthGrad = ctx.createLinearGradient(0, 24, 0, H - 24);
      laneDepthGrad.addColorStop(0, 'rgba(18, 12, 34, 0.35)');
      laneDepthGrad.addColorStop(0.45, 'rgba(0, 245, 255, 0.04)');
      laneDepthGrad.addColorStop(1, 'rgba(255, 250, 232, 0.08)');
      ctx.fillStyle = laneDepthGrad;
      ctx.fillRect(LANE_L, 24, LANE_W, H - 48);

      // Vertical wooden planks
      ctx.strokeStyle = 'rgba(30, 12, 8, 0.24)';
      ctx.lineWidth = 1;
      for (let x = LANE_L + 16; x < LANE_R; x += 16) {
        ctx.beginPath();
        ctx.moveTo(x, 24);
        ctx.lineTo(x, H - 24);
        ctx.stroke();
      }

      // Pin deck backdrop glow
      const pitGrad = ctx.createLinearGradient(0, 24, 0, 160);
      pitGrad.addColorStop(0, 'rgba(10, 7, 24, 0.92)');
      pitGrad.addColorStop(1, 'rgba(10, 7, 24, 0)');
      ctx.fillStyle = pitGrad;
      ctx.fillRect(LANE_L, 24, LANE_W, 136);

      // Starlight aim arrows
      ctx.fillStyle = 'rgba(250, 227, 170, 0.72)';
      const arrowOffsets = [-84, -56, -28, 0, 28, 56, 84];
      arrowOffsets.forEach((dx, idx) => {
        const ax = W / 2 + dx;
        const ay = 345 - Math.abs(idx - 3) * 10;
        ctx.beginPath();
        ctx.moveTo(ax, ay - 10);
        ctx.lineTo(ax - 5, ay + 4);
        ctx.lineTo(ax + 5, ay + 4);
        ctx.closePath();
        ctx.fill();
      });

      // Foul line
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(LANE_L, FOUL_Y);
      ctx.lineTo(LANE_R, FOUL_Y);
      ctx.stroke();

      // Trajectory preview curve during pos / spin / power
      if (st.phase === 'pos' || st.phase === 'spin' || st.phase === 'power' || st.phase === 'ai_prep') {
        ctx.save();
        ctx.strokeStyle = 'rgba(250, 227, 170, 0.65)';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        const startX = st.chosenX;
        const startY = FOUL_Y;
        const hook = st.phase === 'pos' ? 0 : st.chosenSpin;
        ctx.moveTo(startX, startY);
        ctx.quadraticCurveTo(startX - hook * 34, 290, startX + hook * 68, PIN_DECK_Y - 12);
        ctx.stroke();
        ctx.restore();
      }

      // Draw 10 Pins (3D-shaded white/crimson)
      for (const p of st.pins) {
        if (p.removed) continue;
        ctx.save();
        ctx.translate(p.x, p.y);
        if (!p.standing) {
          ctx.rotate(p.angle);
          ctx.globalAlpha = 0.88;
        }

        // Shadow
        ctx.beginPath();
        ctx.ellipse(2, 4, PIN_R, PIN_R * 0.72, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0,0,0,0.42)';
        ctx.fill();

        if (p.standing) {
          // Standing pin body (overhead 3D perspective)
          const pGrad = ctx.createRadialGradient(-3, -4, 1, 0, 0, PIN_R);
          pGrad.addColorStop(0, '#ffffff');
          pGrad.addColorStop(0.65, '#f1ebe0');
          pGrad.addColorStop(1, '#a89d8e');
          ctx.fillStyle = pGrad;
          ctx.beginPath();
          ctx.arc(0, 0, PIN_R, 0, Math.PI * 2);
          ctx.fill();

          // Crimson neck ring
          ctx.strokeStyle = '#dc2626';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(0, 0, PIN_R * 0.62, 0, Math.PI * 2);
          ctx.stroke();

          // Pin head cap
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(0, 0, PIN_R * 0.34, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Toppled elongated pin silhouette
          ctx.fillStyle = '#f8f4ec';
          ctx.beginPath();
          ctx.ellipse(0, 0, PIN_R * 1.45, PIN_R * 0.65, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#dc2626';
          ctx.fillRect(3, -PIN_R * 0.56, 3.5, PIN_R * 1.12);
        }
        ctx.restore();
      }

      // Draw Bowling Ball
      const b = st.ball;
      if (b.y > 0) {
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.beginPath();
        ctx.arc(3, 5, BALL_R, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.fill();

        const bGrad = ctx.createRadialGradient(-5, -5, 2, 0, 0, BALL_R);
        bGrad.addColorStop(0, '#a78bfa');
        bGrad.addColorStop(0.45, '#4c1d95');
        bGrad.addColorStop(1, '#1e1b4b');
        ctx.fillStyle = bGrad;
        ctx.beginPath();
        ctx.arc(0, 0, BALL_R, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(250, 227, 170, 0.65)';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Rotating 3 finger holes
        ctx.rotate(b.rotation);
        ctx.fillStyle = '#090616';
        ctx.beginPath();
        ctx.arc(-4, -5, 2.2, 0, Math.PI * 2);
        ctx.arc(4, -5, 2.2, 0, Math.PI * 2);
        ctx.arc(0, 3, 2.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Side HUD Meters on Canvas (Spin + Power)
      // Spin Gauge (Left side)
      const spinX = 36;
      const meterTop = 180;
      const meterH = 200;
      ctx.fillStyle = 'rgba(12, 9, 28, 0.85)';
      ctx.strokeStyle = st.phase === 'spin' ? '#fae3aa' : 'rgba(226,194,125,0.35)';
      ctx.lineWidth = st.phase === 'spin' ? 2.5 : 1.5;
      ctx.fillRect(spinX - 16, meterTop, 32, meterH);
      ctx.strokeRect(spinX - 16, meterTop, 32, meterH);

      ctx.fillStyle = '#e2c27d';
      ctx.font = '800 10px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('SPIN', spinX, meterTop - 10);

      // Center line on spin meter
      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.beginPath();
      ctx.moveTo(spinX - 14, meterTop + meterH / 2);
      ctx.lineTo(spinX + 14, meterTop + meterH / 2);
      ctx.stroke();

      const spinIndicatorY = meterTop + meterH / 2 + st.chosenSpin * (meterH / 2 - 10);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(spinX - 12, spinIndicatorY - 5, 24, 10);

      // Power Gauge (Right side)
      const pwrX = W - 36;
      ctx.fillStyle = 'rgba(12, 9, 28, 0.85)';
      ctx.strokeStyle = st.phase === 'power' ? '#fae3aa' : 'rgba(226,194,125,0.35)';
      ctx.lineWidth = st.phase === 'power' ? 2.5 : 1.5;
      ctx.fillRect(pwrX - 16, meterTop, 32, meterH);
      ctx.strokeRect(pwrX - 16, meterTop, 32, meterH);

      ctx.fillStyle = '#e2c27d';
      ctx.fillText('PWR', pwrX, meterTop - 10);

      const pwrFillH = st.chosenPower * (meterH - 6);
      const pwrGrad = ctx.createLinearGradient(0, meterTop + meterH, 0, meterTop);
      pwrGrad.addColorStop(0, '#34d399');
      pwrGrad.addColorStop(0.7, '#facc15');
      pwrGrad.addColorStop(1, '#f43f5e');
      ctx.fillStyle = pwrGrad;
      ctx.fillRect(pwrX - 12, meterTop + meterH - 3 - pwrFillH, 24, pwrFillH);

      // Callout banner
      if (st.calloutAlpha > 0.02) {
        ctx.save();
        ctx.globalAlpha = st.calloutAlpha;
        ctx.font = '900 38px "Cinzel", "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = st.calloutColor;
        ctx.shadowBlur = 18;
        ctx.fillStyle = st.calloutColor;
        ctx.fillText(st.calloutText, W / 2, H / 2 - 20);
        ctx.restore();
      }
    };

    const loop = (now: number) => {
      const dt = Math.min(0.033, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      step(dt);
      draw();
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [activeSeats, launchBall, onComplete, syncUi]);

  const activeSeat = activeSeats[uiSnap.currentPlayer] ?? activeSeats[0];
  const canInteract =
    !activeSeat.isAi &&
    (uiSnap.phase === 'pos' || uiSnap.phase === 'spin' || uiSnap.phase === 'power');

  const stepLabel =
    uiSnap.phase === 'pos'
      ? pick({ 'zh-TW': '① 鎖定球道位置 (點擊 / Space)', en: '1) Lock Lane Position (Click / Space)', ja: '① 位置を決定 (クリック / Space)' })
      : uiSnap.phase === 'spin'
        ? pick({ 'zh-TW': '② 鎖定曲球旋轉 (點擊 / Space)', en: '2) Lock Curve Hook Spin (Click / Space)', ja: '② カーブ回転を決定 (クリック / Space)' })
        : uiSnap.phase === 'power'
          ? pick({ 'zh-TW': '③ 釋放力量投球！(點擊 / Space)', en: '3) Release Power Throw! (Click / Space)', ja: '③ パワー決定・投球！(クリック / Space)' })
          : uiSnap.phase === 'ai_prep'
            ? pick({ 'zh-TW': `${activeSeat.name} 正在助跑瞄準…`, en: `${activeSeat.name} is lining up the throw...`, ja: `${activeSeat.name} が狙っています…` })
            : uiSnap.phase === 'gameover'
              ? pick({ 'zh-TW': '10 局比賽結束！', en: '10 Frames Complete!', ja: '10フレーム終了！' })
              : pick({ 'zh-TW': '星界保齡球滾動中…', en: 'Ball rolling down the lane...', ja: 'ボール転がり中…' });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, width: '100%' }}>
      {/* Authentic 10-Frame Scoreboard */}
      <div className="pc-panel" style={{ width: '100%', maxWidth: 820, overflowX: 'auto', padding: '10px 12px' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 620, fontSize: '0.76rem' }}>
          <thead>
            <tr style={{ color: '#e2c27d', borderBottom: '1px solid rgba(226,194,125,0.28)' }}>
              <th style={{ textAlign: 'left', padding: '4px 6px', width: 118 }}>
                {pick({ 'zh-TW': '選手', en: 'Player', ja: '選手' })}
              </th>
              {Array.from({ length: 10 }, (_, idx) => (
                <th
                  key={idx}
                  className="pc-tabular"
                  style={{
                    padding: '4px 2px',
                    textAlign: 'center',
                    background: idx === uiSnap.currentFrame && uiSnap.phase !== 'gameover' ? 'rgba(250,227,170,0.16)' : 'transparent',
                  }}
                >
                  {idx + 1}
                </th>
              ))}
              <th style={{ textAlign: 'right', padding: '4px 6px', width: 56 }}>
                {pick({ 'zh-TW': '總分', en: 'Total', ja: '合計' })}
              </th>
            </tr>
          </thead>
          <tbody>
            {activeSeats.map((seat, pIdx) => {
              const sc = uiSnap.scores[pIdx] ?? computeBowlerScore([]);
              const isTurn = pIdx === uiSnap.currentPlayer && uiSnap.phase !== 'gameover';
              return (
                <tr
                  key={seat.seatIndex}
                  style={{
                    borderBottom: '1px solid rgba(226,194,125,0.12)',
                    background: isTurn ? 'rgba(56, 189, 248, 0.1)' : 'transparent',
                  }}
                >
                  <td style={{ padding: '6px 4px' }}>
                    <AvatarBadge
                      avatarId={seat.avatarId}
                      size="sm"
                      active={isTurn || uiSnap.winnerIdx === pIdx}
                      isAi={seat.isAi}
                      label={seat.name}
                    />
                  </td>
                  {sc.frames.map((cell, fIdx) => (
                    <td
                      key={fIdx}
                      className="pc-tabular"
                      style={{
                        borderLeft: '1px solid rgba(226,194,125,0.16)',
                        padding: '3px 2px',
                        textAlign: 'center',
                        verticalAlign: 'top',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'center', gap: 3, fontSize: '0.68rem', color: '#fae3aa', minHeight: 15 }}>
                        {cell.marks.map((m, mi) => (
                          <span key={mi} style={{ minWidth: 10 }}>
                            {m || '·'}
                          </span>
                        ))}
                      </div>
                      <div style={{ fontWeight: 800, fontSize: '0.78rem', color: '#f8f2e6', marginTop: 2 }}>
                        {cell.cumulative !== null ? cell.cumulative : ''}
                      </div>
                    </td>
                  ))}
                  <td
                    className="pc-tabular"
                    style={{
                      textAlign: 'right',
                      padding: '4px 6px',
                      fontWeight: 900,
                      fontSize: '0.98rem',
                      color: '#fae3aa',
                    }}
                  >
                    {sc.total}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="pc-canvas-frame" style={{ width: '100%', maxWidth: 500 }}>
        <canvas
          ref={canvasRef}
          width={W}
          height={H}
          onPointerDown={() => {
            if (canInteract) advanceThrowStep();
          }}
          style={{
            width: '100%',
            maxWidth: '100%',
            height: 'auto',
            display: 'block',
            touchAction: 'none',
            cursor: canInteract ? 'pointer' : 'default',
          }}
        />
      </div>

      <div
        className="pc-panel"
        style={{
          width: '100%',
          maxWidth: 560,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <button
          type="button"
          className="pc-btn pc-btn--gold"
          disabled={!canInteract}
          onClick={advanceThrowStep}
          style={{ flex: 1, minWidth: 210 }}
        >
          {stepLabel}
        </button>
        <button type="button" className="pc-btn pc-btn--sm" onClick={resetMatch}>
          {pick({ 'zh-TW': '重新開局', en: 'Reset', ja: 'リセット' })}
        </button>
        {uiSnap.winnerIdx !== null && (
          <button type="button" className="pc-btn pc-btn--sm pc-btn--gold" onClick={onRequestRestart}>
            {pick({ 'zh-TW': '再來一局', en: 'Play Again', ja: 'もう一度' })}
          </button>
        )}
      </div>
    </div>
  );
};
