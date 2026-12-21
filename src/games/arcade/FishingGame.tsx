import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AvatarBadge } from '../../components/AvatarBadge';
import { useI18n } from '../../i18n/I18nContext';
import { parlorAudio } from '../../systems/audio';
import { getSurfaceTextureSource } from '../../systems/textures';
import type { GameComponentProps, LocalizedText, PartySeat } from '../../types/classics';

const W = 680;
const H = 420;
const TOTAL_ROUNDS = 3;

type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';

interface FishSpecies {
  id: string;
  name: LocalizedText;
  baseWeight: number;
  rarity: Rarity;
  color: string;
  agility: number; // 0.5..1.55
  zoneSize: number; // 0.25..0.38
  spawnWeight: number;
}

const FISH_SPECIES: FishSpecies[] = [
  {
    id: 'moonbeam_minnow',
    name: { 'zh-TW': '月光銀魚', en: 'Moonbeam Minnow', ja: '月光の銀魚' },
    baseWeight: 0.8,
    rarity: 'common',
    color: '#cbd5e1',
    agility: 0.55,
    zoneSize: 0.37,
    spawnWeight: 20,
  },
  {
    id: 'stardust_carp',
    name: { 'zh-TW': '星塵鯉魚', en: 'Stardust Carp', ja: '星屑コイ' },
    baseWeight: 1.2,
    rarity: 'common',
    color: '#93c5fd',
    agility: 0.65,
    zoneSize: 0.36,
    spawnWeight: 22,
  },
  {
    id: 'neon_koi',
    name: { 'zh-TW': '霓虹錦鯉', en: 'Neon Koi', ja: 'ネオン錦鯉' },
    baseWeight: 2.8,
    rarity: 'uncommon',
    color: '#fb7185',
    agility: 0.82,
    zoneSize: 0.34,
    spawnWeight: 18,
  },
  {
    id: 'sapphire_bass',
    name: { 'zh-TW': '藍寶石鱸魚', en: 'Sapphire Bass', ja: 'サファイアバス' },
    baseWeight: 4.4,
    rarity: 'uncommon',
    color: '#38bdf8',
    agility: 0.92,
    zoneSize: 0.33,
    spawnWeight: 14,
  },
  {
    id: 'prism_tuna',
    name: { 'zh-TW': '稜鏡鮪魚', en: 'Prism Tuna', ja: 'プリズムマグロ' },
    baseWeight: 6.5,
    rarity: 'rare',
    color: '#a78bfa',
    agility: 1.08,
    zoneSize: 0.3,
    spawnWeight: 11,
  },
  {
    id: 'comet_squid',
    name: { 'zh-TW': '彗星烏賊', en: 'Comet Squid', ja: '彗星イカ' },
    baseWeight: 9.2,
    rarity: 'rare',
    color: '#2dd4bf',
    agility: 1.18,
    zoneSize: 0.29,
    spawnWeight: 7,
  },
  {
    id: 'astral_marlin',
    name: { 'zh-TW': '星界旗魚', en: 'Astral Marlin', ja: 'アストラルカジキ' },
    baseWeight: 14.2,
    rarity: 'epic',
    color: '#facc15',
    agility: 1.32,
    zoneSize: 0.27,
    spawnWeight: 5,
  },
  {
    id: 'celestial_whaleshark',
    name: { 'zh-TW': '天穹鯨鯊', en: 'Celestial Whale-Shark', ja: '天穹ジンベエザメ' },
    baseWeight: 28.0,
    rarity: 'legendary',
    color: '#f472b6',
    agility: 1.48,
    zoneSize: 0.25,
    spawnWeight: 3,
  },
];

const RARITY_COLOR: Record<Rarity, string> = {
  common: '#cbd5e1',
  uncommon: '#34d399',
  rare: '#38bdf8',
  epic: '#facc15',
  legendary: '#f472b6',
};

type FishingPhase = 'ready' | 'casting' | 'waiting' | 'bite' | 'reeling' | 'result' | 'ai_turn' | 'gameover';

interface Ripple {
  x: number;
  y: number;
  r: number;
  maxR: number;
  alpha: number;
  color: string;
}

interface AmbientFish {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  phase: number;
}

interface StarMote {
  x: number;
  y: number;
  r: number;
  twinklePhase: number;
}

interface CatchRecord {
  playerIdx: number;
  species: FishSpecies | null;
  weight: number;
  escaped: boolean;
}

interface PondState {
  phase: FishingPhase;
  round: number; // 1..TOTAL_ROUNDS
  currentPlayer: number;
  playerCount: number;
  weights: number[];
  catchesCount: number[];
  bobberX: number;
  bobberY: number;
  castStartX: number;
  castStartY: number;
  castTargetX: number;
  castTargetY: number;
  castT: number;
  waitTimer: number;
  biteTimer: number;
  resultTimer: number;
  aiTimer: number;
  // Reeling tension mini-game (0 = bottom, 1 = top)
  hookedFish: FishSpecies;
  hookedWeight: number;
  zonePos: number; // center of emerald sweet-zone (0..1)
  zoneVel: number;
  fishPos: number; // 0..1
  fishTarget: number;
  fishDecisionTimer: number;
  catchProgress: number; // 0..100
  holdingReel: boolean;
  lastCatch: CatchRecord | null;
  ripples: Ripple[];
  ambientFish: AmbientFish[];
  stars: StarMote[];
  clock: number;
  winnerIdx: number | null;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function pickRandomFish(): { species: FishSpecies; weight: number } {
  const total = FISH_SPECIES.reduce((acc, s) => acc + s.spawnWeight, 0);
  let r = Math.random() * total;
  let chosen = FISH_SPECIES[0];
  for (const sp of FISH_SPECIES) {
    r -= sp.spawnWeight;
    if (r <= 0) {
      chosen = sp;
      break;
    }
  }
  const variance = 0.88 + Math.random() * 0.26;
  const weight = Math.round(chosen.baseWeight * variance * 10) / 10;
  return { species: chosen, weight };
}

function createInitialPond(playerCount: number, firstIsAi: boolean): PondState {
  const stars: StarMote[] = Array.from({ length: 46 }, () => ({
    x: 20 + Math.random() * (W - 40),
    y: 20 + Math.random() * (H - 40),
    r: 0.9 + Math.random() * 1.9,
    twinklePhase: Math.random() * Math.PI * 2,
  }));

  const ambientFish: AmbientFish[] = Array.from({ length: 6 }, () => {
    const ang = Math.random() * Math.PI * 2;
    const spd = 22 + Math.random() * 26;
    return {
      x: 90 + Math.random() * (W - 220),
      y: 80 + Math.random() * (H - 160),
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      size: 13 + Math.random() * 11,
      phase: Math.random() * Math.PI * 2,
    };
  });

  return {
    phase: firstIsAi ? 'ai_turn' : 'ready',
    round: 1,
    currentPlayer: 0,
    playerCount,
    weights: Array.from({ length: playerCount }, () => 0),
    catchesCount: Array.from({ length: playerCount }, () => 0),
    bobberX: 110,
    bobberY: H - 55,
    castStartX: 110,
    castStartY: H - 55,
    castTargetX: 340,
    castTargetY: 215,
    castT: 0,
    waitTimer: 0,
    biteTimer: 0,
    resultTimer: 0,
    aiTimer: 1.0,
    hookedFish: FISH_SPECIES[0],
    hookedWeight: 1.0,
    zonePos: 0.45,
    zoneVel: 0,
    fishPos: 0.45,
    fishTarget: 0.55,
    fishDecisionTimer: 0.4,
    catchProgress: 30,
    holdingReel: false,
    lastCatch: null,
    ripples: [],
    ambientFish,
    stars,
    clock: 0,
    winnerIdx: null,
  };
}

export const FishingGame: React.FC<GameComponentProps> = ({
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
  const stateRef = useRef<PondState>(createInitialPond(activeSeats.length, activeSeats[0].isAi));
  const completedRef = useRef(false);

  const [uiSnap, setUiSnap] = useState<{
    phase: FishingPhase;
    round: number;
    currentPlayer: number;
    weights: number[];
    lastCatch: CatchRecord | null;
    winnerIdx: number | null;
    hookedSpecies: FishSpecies | null;
  }>(() => ({
    phase: stateRef.current.phase,
    round: 1,
    currentPlayer: 0,
    weights: activeSeats.map(() => 0),
    lastCatch: null,
    winnerIdx: null,
    hookedSpecies: null,
  }));

  const syncUi = useCallback(() => {
    const st = stateRef.current;
    setUiSnap({
      phase: st.phase,
      round: st.round,
      currentPlayer: st.currentPlayer,
      weights: [...st.weights],
      lastCatch: st.lastCatch,
      winnerIdx: st.winnerIdx,
      hookedSpecies: st.phase === 'reeling' ? st.hookedFish : null,
    });
  }, []);

  const addRipple = useCallback((x: number, y: number, maxR = 46, color = '#7dd3fc') => {
    const st = stateRef.current;
    st.ripples.push({ x, y, r: 4, maxR, alpha: 0.9, color });
    if (st.ripples.length > 26) st.ripples.shift();
  }, []);

  const startCast = useCallback(() => {
    parlorAudio.unlock();
    const st = stateRef.current;
    if (st.phase !== 'ready' || activeSeats[st.currentPlayer]?.isAi) return;
    st.castStartX = 115;
    st.castStartY = H - 48;
    st.castTargetX = 240 + Math.random() * 210;
    st.castTargetY = 135 + Math.random() * 140;
    st.castT = 0;
    st.phase = 'casting';
    parlorAudio.playUiClick();
    syncUi();
  }, [activeSeats, syncUi]);

  const hookBite = useCallback(() => {
    parlorAudio.unlock();
    const st = stateRef.current;
    if (st.phase !== 'bite') return;
    const { species, weight } = pickRandomFish();
    st.hookedFish = species;
    st.hookedWeight = weight;
    st.zonePos = 0.45;
    st.zoneVel = 0;
    st.fishPos = 0.48;
    st.fishTarget = 0.65;
    st.fishDecisionTimer = 0.35;
    st.catchProgress = 30;
    st.holdingReel = true;
    st.phase = 'reeling';
    addRipple(st.bobberX, st.bobberY, 68, '#34d399');
    parlorAudio.playFishSplash();
    syncUi();
  }, [addRipple, syncUi]);

  const handlePressStart = useCallback(() => {
    const st = stateRef.current;
    if (activeSeats[st.currentPlayer]?.isAi) return;
    if (st.phase === 'ready') {
      startCast();
    } else if (st.phase === 'bite') {
      hookBite();
    } else if (st.phase === 'reeling') {
      st.holdingReel = true;
    } else if (st.phase === 'result') {
      st.resultTimer = 0.01;
    }
  }, [activeSeats, hookBite, startCast]);

  const handlePressEnd = useCallback(() => {
    stateRef.current.holdingReel = false;
  }, []);

  const resetMatch = useCallback(() => {
    stateRef.current = createInitialPond(activeSeats.length, activeSeats[0].isAi);
    completedRef.current = false;
    parlorAudio.playUiClick();
    syncUi();
  }, [activeSeats, syncUi]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) {
          handlePressStart();
        } else if (stateRef.current.phase === 'reeling') {
          stateRef.current.holdingReel = true;
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        handlePressEnd();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [handlePressEnd, handlePressStart]);

  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const advanceToNextTurn = (st: PondState) => {
      st.holdingReel = false;
      st.currentPlayer += 1;
      if (st.currentPlayer >= st.playerCount) {
        st.currentPlayer = 0;
        st.round += 1;
      }

      if (st.round > TOTAL_ROUNDS) {
        st.phase = 'gameover';
        let bestIdx = 0;
        for (let i = 1; i < st.weights.length; i++) {
          if (st.weights[i] > st.weights[bestIdx]) bestIdx = i;
        }
        const topWeight = Math.round(st.weights[bestIdx] * 10) / 10;
        const isTie = st.weights.filter((w) => Math.round(w * 10) / 10 === topWeight).length > 1;
        st.winnerIdx = bestIdx;
        syncUi();

        if (!completedRef.current) {
          completedRef.current = true;
          const winSeat = activeSeats[bestIdx];
          const humanWon = !winSeat.isAi;
          if (humanWon || isTie) parlorAudio.playWin();
          else parlorAudio.playLose();

          onComplete({
            outcome: isTie ? 'draw' : humanWon ? 'win' : 'loss',
            score: Math.round((st.weights[0] ?? 0) * 100),
            winnerSeat: winSeat.seatIndex,
            winnerName: winSeat.name,
            summary: isTie
              ? {
                  'zh-TW': `星海垂釣平手！最高總漁獲 ${topWeight.toFixed(1)} kg！`,
                  en: `Starlight Fishing ended in a tie at ${topWeight.toFixed(1)} kg!`,
                  ja: `星海フィッシング引き分け！合計 ${topWeight.toFixed(1)} kg！`,
                }
              : {
                  'zh-TW': `${winSeat.name} 以總重 ${topWeight.toFixed(1)} kg 成為星海釣王！`,
                  en: `${winSeat.name} wins Starlight Fishing with ${topWeight.toFixed(1)} kg total!`,
                  ja: `${winSeat.name} が合計 ${topWeight.toFixed(1)} kg で星海釣り王に！`,
                },
          });
        }
        return;
      }

      if (activeSeats[st.currentPlayer]?.isAi) {
        st.phase = 'ai_turn';
        st.aiTimer = 1.05;
        st.bobberX = 270 + Math.random() * 190;
        st.bobberY = 140 + Math.random() * 130;
        addRipple(st.bobberX, st.bobberY, 52, '#7dd3fc');
      } else {
        st.phase = 'ready';
      }
      syncUi();
    };

    const step = (dt: number) => {
      const st = stateRef.current;
      st.clock += dt;

      // Update ripples
      for (let i = st.ripples.length - 1; i >= 0; i--) {
        const rp = st.ripples[i];
        rp.r += dt * 44;
        rp.alpha = clamp(1 - rp.r / rp.maxR, 0, 1);
        if (rp.r >= rp.maxR) st.ripples.splice(i, 1);
      }

      // Swim ambient fish silhouettes
      for (const f of st.ambientFish) {
        f.phase += dt * 3.8;
        // Gently attract toward bobber when waiting
        if (st.phase === 'waiting' || st.phase === 'bite') {
          const dx = st.bobberX - f.x;
          const dy = st.bobberY - f.y;
          const d = Math.hypot(dx, dy) || 1;
          if (d > 26 && d < 240) {
            f.vx += (dx / d) * 18 * dt;
            f.vy += (dy / d) * 18 * dt;
          }
        }
        const spd = Math.hypot(f.vx, f.vy);
        if (spd > 48) {
          f.vx = (f.vx / spd) * 48;
          f.vy = (f.vy / spd) * 48;
        }
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        if (f.x < 45 || f.x > W - 120) f.vx *= -1;
        if (f.y < 55 || f.y > H - 75) f.vy *= -1;
      }

      if (st.phase === 'casting') {
        st.castT += dt * 2.4;
        const t = clamp(st.castT, 0, 1);
        const arc = Math.sin(t * Math.PI) * 70;
        st.bobberX = st.castStartX + (st.castTargetX - st.castStartX) * t;
        st.bobberY = st.castStartY + (st.castTargetY - st.castStartY) * t - arc;
        if (t >= 1) {
          st.phase = 'waiting';
          st.waitTimer = 1.45 + Math.random() * 1.65;
          addRipple(st.bobberX, st.bobberY, 64, '#fae3aa');
          parlorAudio.playFishSplash();
          syncUi();
        }
      } else if (st.phase === 'waiting') {
        st.waitTimer -= dt;
        if (Math.random() < dt * 1.4) {
          addRipple(st.bobberX, st.bobberY, 34, 'rgba(125,211,252,0.7)');
        }
        if (st.waitTimer <= 0) {
          st.phase = 'bite';
          st.biteTimer = 1.95;
          addRipple(st.bobberX, st.bobberY, 78, '#facc15');
          parlorAudio.playAlert();
          syncUi();
        }
      } else if (st.phase === 'bite') {
        st.biteTimer -= dt;
        if (Math.random() < dt * 7) {
          addRipple(st.bobberX, st.bobberY, 58, '#facc15');
        }
        if (st.biteTimer <= 0) {
          // Missed bite window
          st.lastCatch = {
            playerIdx: st.currentPlayer,
            species: null,
            weight: 0,
            escaped: true,
          };
          st.phase = 'result';
          st.resultTimer = 1.35;
          syncUi();
        }
      } else if (st.phase === 'reeling') {
        const sp = st.hookedFish;

        // Player emerald sweet-zone bar physics
        const accel = st.holdingReel ? 2.15 : -1.85;
        st.zoneVel = clamp(st.zoneVel + accel * dt, -1.35, 1.35);
        st.zonePos += st.zoneVel * dt;
        const halfZ = sp.zoneSize / 2;
        if (st.zonePos < halfZ) {
          st.zonePos = halfZ;
          st.zoneVel = Math.max(0, -st.zoneVel * 0.25);
        } else if (st.zonePos > 1 - halfZ) {
          st.zonePos = 1 - halfZ;
          st.zoneVel = Math.min(0, -st.zoneVel * 0.25);
        }

        // Fish AI darting movement
        st.fishDecisionTimer -= dt;
        if (st.fishDecisionTimer <= 0) {
          st.fishTarget = clamp(0.1 + Math.random() * 0.8, 0.08, 0.92);
          st.fishDecisionTimer = clamp(0.42 + Math.random() * 0.72 / sp.agility, 0.26, 1.0);
        }
        const diff = st.fishTarget - st.fishPos;
        st.fishPos += clamp(diff * 2.5 * sp.agility, -0.95 * sp.agility, 0.95 * sp.agility) * dt;
        st.fishPos = clamp(st.fishPos, 0.05, 0.95);

        const inSweetZone = Math.abs(st.fishPos - st.zonePos) <= halfZ + 0.02;
        if (inSweetZone) {
          st.catchProgress = Math.min(100, st.catchProgress + dt * 29);
          // Pull bobber gently toward dock while reeling
          st.bobberX += (190 - st.bobberX) * dt * 0.35;
          st.bobberY += (300 - st.bobberY) * dt * 0.35;
          if (Math.random() < dt * 6) {
            addRipple(st.bobberX, st.bobberY, 44, '#34d399');
          }
        } else {
          st.catchProgress = Math.max(0, st.catchProgress - dt * 13.5);
        }

        if (st.catchProgress >= 100) {
          st.weights[st.currentPlayer] =
            Math.round((st.weights[st.currentPlayer] + st.hookedWeight) * 10) / 10;
          st.catchesCount[st.currentPlayer] += 1;
          st.lastCatch = {
            playerIdx: st.currentPlayer,
            species: sp,
            weight: st.hookedWeight,
            escaped: false,
          };
          st.phase = 'result';
          st.resultTimer = 1.65;
          st.holdingReel = false;
          addRipple(st.bobberX, st.bobberY, 85, sp.color);
          parlorAudio.playFishSplash();
          parlorAudio.playAlert();
          syncUi();
        } else if (st.catchProgress <= 0) {
          st.lastCatch = {
            playerIdx: st.currentPlayer,
            species: sp,
            weight: 0,
            escaped: true,
          };
          st.phase = 'result';
          st.resultTimer = 1.35;
          st.holdingReel = false;
          syncUi();
        }
      } else if (st.phase === 'ai_turn') {
        st.aiTimer -= dt;
        if (st.aiTimer <= 0) {
          const { species, weight } = pickRandomFish();
          const success = Math.random() < 0.85;
          if (success) {
            st.weights[st.currentPlayer] =
              Math.round((st.weights[st.currentPlayer] + weight) * 10) / 10;
            st.catchesCount[st.currentPlayer] += 1;
            parlorAudio.playFishSplash();
          }
          st.lastCatch = {
            playerIdx: st.currentPlayer,
            species,
            weight: success ? weight : 0,
            escaped: !success,
          };
          st.phase = 'result';
          st.resultTimer = 1.15;
          syncUi();
        }
      } else if (st.phase === 'result') {
        st.resultTimer -= dt;
        if (st.resultTimer <= 0) {
          advanceToNextTurn(st);
        }
      }
    };

    const drawPond = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const st = stateRef.current;

      // Astral Starlight Pond water caustics texture with gentle scrolling wave drift
      const waterTex = getSurfaceTextureSource('fishingWater');
      if (waterTex) {
        const scrollX = (st.clock * 14) % W;
        const driftY = Math.sin(st.clock * 0.45) * 12;
        ctx.save();
        ctx.drawImage(waterTex, -scrollX, driftY - 12, W, H + 24);
        ctx.drawImage(waterTex, W - scrollX, driftY - 12, W, H + 24);
        ctx.restore();
      }
      const waterGrad = ctx.createRadialGradient(W * 0.44, H * 0.46, 30, W * 0.44, H * 0.46, W * 0.65);
      waterGrad.addColorStop(0, waterTex ? 'rgba(15, 43, 76, 0.24)' : '#0f2b4c');
      waterGrad.addColorStop(0.55, waterTex ? 'rgba(9, 24, 52, 0.36)' : '#091834');
      waterGrad.addColorStop(1, waterTex ? 'rgba(5, 11, 28, 0.64)' : '#050b1c');
      ctx.fillStyle = waterGrad;
      ctx.fillRect(0, 0, W, H);

      // Shimmering reflected starlight motes
      for (const star of st.stars) {
        const a = 0.28 + 0.55 * Math.abs(Math.sin(st.clock * 1.7 + star.twinklePhase));
        ctx.fillStyle = `rgba(250, 227, 170, ${a})`;
        ctx.beginPath();
        ctx.arc(star.x, star.y, star.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Gentle horizontal water shimmer bands
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.08)';
      ctx.lineWidth = 1.5;
      for (let row = 0; row < 8; row++) {
        const y = 50 + row * 46;
        ctx.beginPath();
        for (let x = 20; x < W - 95; x += 24) {
          const wy = y + Math.sin(st.clock * 1.4 + x * 0.025 + row) * 3.5;
          if (x === 20) ctx.moveTo(x, wy);
          else ctx.lineTo(x, wy);
        }
        ctx.stroke();
      }

      // Swimming fish silhouettes beneath the surface
      for (const f of st.ambientFish) {
        const ang = Math.atan2(f.vy, f.vx);
        const wag = Math.sin(f.phase) * 0.25;
        ctx.save();
        ctx.translate(f.x, f.y);
        ctx.rotate(ang);
        ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
        // Fish body
        ctx.beginPath();
        ctx.ellipse(0, 0, f.size, f.size * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
        // Wagging tail
        ctx.beginPath();
        ctx.moveTo(-f.size * 0.85, 0);
        ctx.lineTo(-f.size * 1.55, -f.size * 0.42 + wag * 8);
        ctx.lineTo(-f.size * 1.55, f.size * 0.42 + wag * 8);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // Wooden dock corner + glowing lantern bottom-left
      const dockWoodTex = getSurfaceTextureSource('boardWood');
      if (dockWoodTex) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, H - 56, 148, 56);
        ctx.clip();
        ctx.drawImage(dockWoodTex, 0, H - 56, 160, 80);
        ctx.fillStyle = 'rgba(42, 20, 14, 0.56)';
        ctx.fillRect(0, H - 56, 148, 56);
        ctx.restore();
      } else {
        ctx.fillStyle = '#3a1d17';
        ctx.fillRect(0, H - 56, 148, 56);
      }
      ctx.strokeStyle = 'rgba(226, 194, 125, 0.45)';
      ctx.lineWidth = 2;
      ctx.strokeRect(0, H - 56, 148, 56);

      // Fishing rod extending from dock
      const rodTipX = 122 + (st.phase === 'reeling' ? Math.sin(st.clock * 18) * 4 : 0);
      const rodTipY = H - 88 + (st.phase === 'reeling' ? 12 : 0);
      ctx.strokeStyle = '#e2c27d';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(30, H - 10);
      ctx.quadraticCurveTo(80, H - 54, rodTipX, rodTipY);
      ctx.stroke();

      // Concentric water ripples
      for (const rp of st.ripples) {
        ctx.save();
        ctx.globalAlpha = rp.alpha * 0.8;
        ctx.strokeStyle = rp.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(rp.x, rp.y, rp.r, rp.r * 0.56, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Fishing line & bobber when in water
      if (
        st.phase === 'casting' ||
        st.phase === 'waiting' ||
        st.phase === 'bite' ||
        st.phase === 'reeling' ||
        st.phase === 'ai_turn'
      ) {
        const bobOffset =
          st.phase === 'bite'
            ? 8 + Math.sin(st.clock * 32) * 5
            : st.phase === 'waiting'
              ? Math.sin(st.clock * 3.4) * 3.5
              : 0;
        const bx = st.bobberX + (st.phase === 'reeling' ? Math.sin(st.clock * 20) * 6 : 0);
        const by = st.bobberY + bobOffset;

        // Luminous fishing line
        ctx.strokeStyle = 'rgba(250, 227, 170, 0.72)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(rodTipX, rodTipY);
        const midX = (rodTipX + bx) / 2;
        const midY = (rodTipY + by) / 2 + (st.phase === 'reeling' ? 4 : 26);
        ctx.quadraticCurveTo(midX, midY, bx, by);
        ctx.stroke();

        // Red & gold astral bobber
        ctx.save();
        ctx.translate(bx, by);
        ctx.shadowColor = st.phase === 'bite' ? '#facc15' : '#fb7185';
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.arc(0, 0, 8.5, Math.PI, Math.PI * 2);
        ctx.fillStyle = '#f43f5e';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(0, 0, 8.5, 0, Math.PI);
        ctx.fillStyle = '#fae3aa';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Dramatic pulsing BITE! Alert
      if (st.phase === 'bite') {
        const pulse = 1 + Math.sin(st.clock * 22) * 0.08;
        ctx.save();
        ctx.translate(W * 0.45, 92);
        ctx.scale(pulse, pulse);
        ctx.font = '900 34px "Cinzel", "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = '#facc15';
        ctx.shadowBlur = 22;
        ctx.fillStyle = '#fef08a';
        ctx.fillText('⚡ 咬鉤！BITE!', 0, 0);
        ctx.restore();
      }

      // Tension Balance Gauge Overlay during Reeling
      if (st.phase === 'reeling') {
        const barX = W - 92;
        const barY = 58;
        const barW = 34;
        const barH = 304;

        // Gauge container
        ctx.fillStyle = 'rgba(7, 10, 26, 0.88)';
        ctx.strokeStyle = '#e2c27d';
        ctx.lineWidth = 2;
        ctx.fillRect(barX, barY, barW, barH);
        ctx.strokeRect(barX, barY, barW, barH);

        // Emerald Sweet-Zone
        const halfZ = st.hookedFish.zoneSize / 2;
        const zTop = barY + (1 - (st.zonePos + halfZ)) * barH;
        const zHeight = st.hookedFish.zoneSize * barH;
        const inZone = Math.abs(st.fishPos - st.zonePos) <= halfZ + 0.02;

        ctx.save();
        ctx.fillStyle = inZone ? 'rgba(52, 211, 153, 0.65)' : 'rgba(16, 185, 129, 0.34)';
        ctx.strokeStyle = inZone ? '#6ee7b7' : '#34d399';
        ctx.lineWidth = 2;
        ctx.shadowColor = '#34d399';
        ctx.shadowBlur = inZone ? 16 : 6;
        ctx.fillRect(barX + 3, zTop, barW - 6, zHeight);
        ctx.strokeRect(barX + 3, zTop, barW - 6, zHeight);
        ctx.restore();

        // Struggling Fish Marker
        const fy = barY + (1 - st.fishPos) * barH;
        ctx.save();
        ctx.translate(barX + barW / 2, fy);
        ctx.fillStyle = st.hookedFish.color;
        ctx.shadowColor = st.hookedFish.color;
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.arc(0, 0, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#090613';
        ctx.font = '800 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('🐟', 0, 1);
        ctx.restore();

        // Catch Progress Bar right next to Tension Bar
        const progX = W - 44;
        const progW = 16;
        ctx.fillStyle = 'rgba(7, 10, 26, 0.88)';
        ctx.strokeStyle = 'rgba(226,194,125,0.6)';
        ctx.lineWidth = 1.5;
        ctx.fillRect(progX, barY, progW, barH);
        ctx.strokeRect(progX, barY, progW, barH);

        const fillH = (st.catchProgress / 100) * (barH - 4);
        const pGrad = ctx.createLinearGradient(0, barY + barH, 0, barY);
        pGrad.addColorStop(0, '#f43f5e');
        pGrad.addColorStop(0.5, '#facc15');
        pGrad.addColorStop(1, '#34d399');
        ctx.fillStyle = pGrad;
        ctx.fillRect(progX + 2, barY + barH - 2 - fillH, progW - 4, fillH);

        // Progress % label
        ctx.fillStyle = '#fae3aa';
        ctx.font = '800 12px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`${Math.round(st.catchProgress)}%`, progX + progW / 2, barY - 12);
        ctx.fillText('REEL', barX + barW / 2, barY - 12);
      }

      // Catch / Escape Celebration Overlay
      if (st.phase === 'result' && st.lastCatch) {
        const rec = st.lastCatch;
        const catcher = activeSeats[rec.playerIdx];
        ctx.save();
        ctx.fillStyle = 'rgba(10, 7, 24, 0.84)';
        ctx.strokeStyle = rec.escaped ? '#fb7185' : RARITY_COLOR[rec.species?.rarity ?? 'common'];
        ctx.lineWidth = 2.5;
        const boxW = 360;
        const boxH = 112;
        const bx = W / 2 - boxW / 2;
        const by = H / 2 - boxH / 2;
        ctx.fillRect(bx, by, boxW, boxH);
        ctx.strokeRect(bx, by, boxW, boxH);

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (rec.escaped || !rec.species) {
          ctx.fillStyle = '#fda4af';
          ctx.font = '900 24px "Cinzel", "Plus Jakarta Sans", sans-serif';
          ctx.fillText('ESCAPED! 💦', W / 2, by + 44);
          ctx.fillStyle = '#cbd5e1';
          ctx.font = '700 14px "Plus Jakarta Sans", sans-serif';
          ctx.fillText(`${catcher?.name ?? ''} — 0.0 kg`, W / 2, by + 78);
        } else {
          ctx.fillStyle = RARITY_COLOR[rec.species.rarity];
          ctx.font = '900 22px "Cinzel", "Plus Jakarta Sans", sans-serif';
          ctx.fillText(`✦ ${pick(rec.species.name)} ✦`, W / 2, by + 38);
          ctx.fillStyle = '#fae3aa';
          ctx.font = '900 26px "JetBrains Mono", monospace';
          ctx.fillText(`${rec.weight.toFixed(1)} kg`, W / 2, by + 76);
        }
        ctx.restore();
      }
    };

    const loop = (now: number) => {
      const dt = Math.min(0.033, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      step(dt);
      drawPond();
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [activeSeats, addRipple, onComplete, pick, syncUi]);

  const activeSeat = activeSeats[uiSnap.currentPlayer] ?? activeSeats[0];

  const primaryActionLabel =
    uiSnap.phase === 'ready'
      ? pick({ 'zh-TW': '🎣 拋竿 (Cast / Space)', en: '🎣 Cast Line (Click / Space)', ja: '🎣 キャスト (クリック / Space)' })
      : uiSnap.phase === 'waiting'
        ? pick({ 'zh-TW': '等待星魚上鉤中…', en: 'Waiting for a bite...', ja: 'アタリを待っています…' })
        : uiSnap.phase === 'bite'
          ? pick({ 'zh-TW': '⚡ 咬鉤！快點擊拉桿！', en: '⚡ BITE! Click / Hold NOW!', ja: '⚡ ヒット！今すぐ押して！' })
          : uiSnap.phase === 'reeling'
            ? pick({ 'zh-TW': '長按收線！將魚保持在翠綠區間！', en: 'HOLD to Reel! Keep fish inside Emerald Zone!', ja: '長押しで巻く！緑ゾーン内に維持しよう！' })
            : uiSnap.phase === 'ai_turn'
              ? pick({ 'zh-TW': `${activeSeat.name} 正在星海垂釣…`, en: `${activeSeat.name} is casting...`, ja: `${activeSeat.name} が釣り中…` })
              : uiSnap.phase === 'gameover'
                ? pick({ 'zh-TW': '垂釣大賽結束！', en: 'Fishing Derby Complete!', ja: '釣り大会終了！' })
                : pick({ 'zh-TW': '結算漁獲中…', en: 'Weighing catch...', ja: '計量中…' });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, width: '100%' }}>
      {/* Round & Player Weight Leaderboard */}
      <div className="pc-status-bar" style={{ maxWidth: 680 }}>
        <span className="pc-tabular" style={{ color: '#fae3aa' }}>
          {pick({
            'zh-TW': `第 ${Math.min(uiSnap.round, TOTAL_ROUNDS)} / ${TOTAL_ROUNDS} 輪`,
            en: `Round ${Math.min(uiSnap.round, TOTAL_ROUNDS)} / ${TOTAL_ROUNDS}`,
            ja: `ラウンド ${Math.min(uiSnap.round, TOTAL_ROUNDS)} / ${TOTAL_ROUNDS}`,
          })}
        </span>
        <span style={{ fontSize: '0.82rem', color: 'rgba(248,242,230,0.82)' }}>
          {uiSnap.hookedSpecies
            ? `${pick({ 'zh-TW': '拉扯目標：', en: 'Hooked:', ja: 'ヒット中：' })} ${pick(uiSnap.hookedSpecies.name)}`
            : `${pick({ 'zh-TW': '當前釣手：', en: 'Angler:', ja: '釣り人：' })} ${activeSeat.name}`}
        </span>
      </div>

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
          const isTurn = idx === uiSnap.currentPlayer && uiSnap.phase !== 'gameover';
          return (
            <div
              key={seat.seatIndex}
              className="pc-panel"
              style={{
                padding: '8px 10px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 6,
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
              <span className="pc-tabular" style={{ fontSize: '0.96rem', fontWeight: 900, color: '#34d399' }}>
                {(uiSnap.weights[idx] ?? 0).toFixed(1)} kg
              </span>
            </div>
          );
        })}
      </div>

      {/* Astral Starlight Pond Canvas */}
      <div className="pc-canvas-frame" style={{ width: '100%', maxWidth: 680 }}>
        <canvas
          ref={canvasRef}
          width={W}
          height={H}
          onPointerDown={handlePressStart}
          onPointerUp={handlePressEnd}
          onPointerLeave={handlePressEnd}
          onPointerCancel={handlePressEnd}
          style={{
            width: '100%',
            maxWidth: '100%',
            height: 'auto',
            display: 'block',
            touchAction: 'none',
            userSelect: 'none',
            WebkitUserSelect: 'none',
            cursor: !activeSeat.isAi && uiSnap.phase !== 'gameover' ? 'pointer' : 'default',
          }}
        />
      </div>

      {/* Controls & Action Button */}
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
        <button
          type="button"
          className={`pc-btn ${uiSnap.phase === 'bite' || uiSnap.phase === 'ready' || uiSnap.phase === 'reeling' ? 'pc-btn--gold' : ''}`}
          disabled={activeSeat.isAi || uiSnap.phase === 'waiting' || uiSnap.phase === 'casting' || uiSnap.phase === 'gameover'}
          onPointerDown={handlePressStart}
          onPointerUp={handlePressEnd}
          onPointerLeave={handlePressEnd}
          onPointerCancel={handlePressEnd}
          style={{ flex: 1, minWidth: 200, touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none' }}
        >
          {primaryActionLabel}
        </button>

        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="pc-btn pc-btn--sm" onClick={resetMatch}>
            {pick({ 'zh-TW': '重新開始', en: 'Reset', ja: 'リセット' })}
          </button>
          {uiSnap.phase === 'gameover' && (
            <button type="button" className="pc-btn pc-btn--sm pc-btn--gold" onClick={onRequestRestart}>
              {pick({ 'zh-TW': '再來一局', en: 'Play Again', ja: 'もう一度' })}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
