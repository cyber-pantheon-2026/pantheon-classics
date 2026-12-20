import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { GameId } from '../types/classics';

export interface CarouselModelEntry {
  group: THREE.Group;
  /** Natural resting height offset so base sits cleanly on y = 0 */
  baseY: number;
}

// Reusable shared geometries to keep GPU draw calls and memory ultra-low
const sharedGeo = {
  plinth: new THREE.CylinderGeometry(0.92, 0.98, 0.08, 32),
  coin: new THREE.CylinderGeometry(0.16, 0.16, 0.055, 20),
  stone: new THREE.SphereGeometry(0.11, 16, 12),
  ball: new THREE.SphereGeometry(0.125, 20, 16),
  die: new RoundedBoxGeometry(0.24, 0.24, 0.24, 3, 0.045),
  card: new RoundedBoxGeometry(0.56, 0.82, 0.022, 2, 0.01),
  tile: new RoundedBoxGeometry(0.32, 0.44, 0.22, 3, 0.03),
};

const canvasTexCache = new Map<string, THREE.CanvasTexture>();

function getOrCreateCanvasTexture(
  key: string,
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): THREE.CanvasTexture {
  const existing = canvasTexCache.get(key);
  if (existing) return existing;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  canvasTexCache.set(key, tex);
  return tex;
}

function makeCardTexture(
  key: string,
  rank: string,
  suit: string,
  color: string,
  accent = '#00f5ff',
): THREE.CanvasTexture {
  return getOrCreateCanvasTexture(`card_${key}`, 160, 224, (ctx, w, h) => {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = color;
    ctx.font = 'bold 42px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(rank, 20, 52);
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText(suit, 22, 88);
    ctx.font = 'bold 84px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(suit, w / 2, h / 2 + 28);
  });
}

function makeCardBackTexture(): THREE.CanvasTexture {
  return getOrCreateCanvasTexture('card_back_3d', 160, 224, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#131738');
    g.addColorStop(1, '#26143d');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#f5c86b';
    ctx.lineWidth = 6;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.strokeStyle = '#00f5ff';
    ctx.lineWidth = 2;
    ctx.strokeRect(20, 20, w - 40, h - 40);
    // Starburst
    ctx.fillStyle = '#f5c86b';
    ctx.beginPath();
    ctx.moveTo(w / 2, h / 2 - 42);
    ctx.lineTo(w / 2 + 12, h / 2 - 12);
    ctx.lineTo(w / 2 + 42, h / 2);
    ctx.lineTo(w / 2 + 12, h / 2 + 12);
    ctx.lineTo(w / 2, h / 2 + 42);
    ctx.lineTo(w / 2 - 12, h / 2 + 12);
    ctx.lineTo(w / 2 - 42, h / 2);
    ctx.lineTo(w / 2 - 12, h / 2 - 12);
    ctx.closePath();
    ctx.fill();
  });
}

function makeMahjongFaceTexture(symbol: string, color: string): THREE.CanvasTexture {
  return getOrCreateCanvasTexture(`mj_${symbol}`, 128, 176, (ctx, w, h) => {
    ctx.fillStyle = '#f9f5eb';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#d4c8b0';
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, w - 12, h - 12);
    if (symbol === '白') {
      ctx.strokeStyle = '#1e3a8a';
      ctx.lineWidth = 8;
      ctx.strokeRect(24, 24, w - 48, h - 48);
    } else {
      ctx.fillStyle = color;
      ctx.font = 'bold 92px serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(symbol, w / 2, h / 2 + 4);
    }
  });
}

function makeDieFaceTexture(pips: number): THREE.CanvasTexture {
  return getOrCreateCanvasTexture(`die_${pips}`, 96, 96, (ctx, w, h) => {
    ctx.fillStyle = '#f8f5ef';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#d7cfc2';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, w - 4, h - 4);
    const coords: Record<number, Array<[number, number]>> = {
      1: [[0.5, 0.5]],
      2: [[0.28, 0.28], [0.72, 0.72]],
      3: [[0.26, 0.26], [0.5, 0.5], [0.74, 0.74]],
      4: [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]],
      5: [[0.26, 0.26], [0.74, 0.26], [0.5, 0.5], [0.26, 0.74], [0.74, 0.74]],
      6: [[0.28, 0.24], [0.72, 0.24], [0.28, 0.5], [0.72, 0.5], [0.28, 0.76], [0.72, 0.76]],
    };
    ctx.fillStyle = pips === 1 ? '#e11d48' : '#111827';
    for (const [px, py] of coords[pips] ?? coords[1]) {
      ctx.beginPath();
      ctx.arc(px * w, py * h, pips === 1 ? 13 : 8.5, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

function makeBilliardBallTexture(num: number, color: string, striped = false): THREE.CanvasTexture {
  return getOrCreateCanvasTexture(`ball_${num}`, 256, 128, (ctx, w, h) => {
    ctx.fillStyle = striped ? '#f8fafc' : color;
    ctx.fillRect(0, 0, w, h);
    if (striped) {
      ctx.fillStyle = color;
      ctx.fillRect(0, h * 0.24, w, h * 0.52);
    }
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.5, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 26px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(num), w * 0.5, h * 0.51);
  });
}

function makeDartboardTexture(): THREE.CanvasTexture {
  return getOrCreateCanvasTexture('dartboard_3d', 256, 256, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, w, h);
    const slices = 20;
    for (let i = 0; i < slices; i++) {
      const a0 = (i / slices) * Math.PI * 2;
      const a1 = ((i + 1) / slices) * Math.PI * 2;
      const even = i % 2 === 0;
      const drawRing = (r: number, col: string) => {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, r, a0, a1);
        ctx.closePath();
        ctx.fill();
      };
      drawRing(116, even ? '#e11d48' : '#10b981');
      drawRing(104, even ? '#111827' : '#f5ebd8');
      drawRing(68, even ? '#e11d48' : '#10b981');
      drawRing(56, even ? '#111827' : '#f5ebd8');
    }
    ctx.fillStyle = '#10b981';
    ctx.beginPath();
    ctx.arc(cx, cy, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e11d48';
    ctx.beginPath();
    ctx.arc(cx, cy, 9, 0, Math.PI * 2);
    ctx.fill();
  });
}

function makeCheckerboardTexture(c1: string, c2: string, n = 8): THREE.CanvasTexture {
  return getOrCreateCanvasTexture(`chk_${c1}_${c2}_${n}`, 256, 256, (ctx, w, h) => {
    const cell = w / n;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? c1 : c2;
        ctx.fillRect(c * cell, r * cell, cell, cell);
      }
    }
  });
}

function makeGobanTexture(): THREE.CanvasTexture {
  return getOrCreateCanvasTexture('goban_3d', 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#d49e5d';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#3b2410';
    ctx.lineWidth = 2;
    const pad = 20;
    const step = (w - pad * 2) / 8;
    for (let i = 0; i <= 8; i++) {
      const p = pad + i * step;
      ctx.beginPath();
      ctx.moveTo(p, pad);
      ctx.lineTo(p, h - pad);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(pad, p);
      ctx.lineTo(w - pad, p);
      ctx.stroke();
    }
  });
}

function makeSudokuFaceTexture(): THREE.CanvasTexture {
  return getOrCreateCanvasTexture('sudoku_3d', 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#0e162e';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#00f5ff';
    ctx.lineWidth = 4;
    const cell = w / 3;
    for (let i = 0; i <= 3; i++) {
      ctx.beginPath();
      ctx.moveTo(i * cell, 0);
      ctx.lineTo(i * cell, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i * cell);
      ctx.lineTo(w, i * cell);
      ctx.stroke();
    }
    const nums = ['9', '4', '2', '3', '7', '1', '8', '5', '6'];
    ctx.font = 'bold 46px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    nums.forEach((n, idx) => {
      const r = Math.floor(idx / 3);
      const c = idx % 3;
      ctx.fillStyle = idx % 2 === 0 ? '#00f5ff' : '#ff52b8';
      ctx.fillText(n, c * cell + cell / 2, r * cell + cell / 2 + 2);
    });
  });
}

function makeHanafudaTexture(variant: 'crane' | 'sakura' | 'ribbon'): THREE.CanvasTexture {
  return getOrCreateCanvasTexture(`hana_${variant}`, 128, 200, (ctx, w, h) => {
    ctx.fillStyle = '#11121b';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = variant === 'sakura' ? '#1e1635' : variant === 'crane' ? '#16243a' : '#26132b';
    ctx.fillRect(8, 8, w - 16, h - 16);
    if (variant === 'crane') {
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(w * 0.65, 52, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.moveTo(14, h - 14);
      ctx.lineTo(w / 2, 95);
      ctx.lineTo(w - 14, h - 14);
      ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.ellipse(w * 0.45, 118, 26, 14, -0.3, 0, Math.PI * 2);
      ctx.fill();
    } else if (variant === 'sakura') {
      ctx.fillStyle = '#f472b6';
      for (const [px, py] of [[42, 48], [80, 42], [62, 76], [90, 86], [38, 92]]) {
        ctx.beginPath();
        ctx.arc(px, py, 14, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(14, h - 54, w - 28, 38);
    } else {
      ctx.fillStyle = '#e11d48';
      ctx.fillRect(w / 2 - 22, 26, 44, 130);
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 4;
      ctx.strokeRect(w / 2 - 22, 26, 44, 130);
    }
  });
}

// Material helpers
const matDarkMetal = new THREE.MeshStandardMaterial({
  color: '#1b2236',
  roughness: 0.3,
  metalness: 0.78,
});
const matGold = new THREE.MeshStandardMaterial({
  color: '#f5c86b',
  roughness: 0.25,
  metalness: 0.85,
});
const matCyanNeon = new THREE.MeshStandardMaterial({
  color: '#00f5ff',
  emissive: '#00d8ff',
  emissiveIntensity: 1.4,
  roughness: 0.2,
  metalness: 0.2,
});
const matPinkNeon = new THREE.MeshStandardMaterial({
  color: '#ff2a9d',
  emissive: '#ff2a9d',
  emissiveIntensity: 1.35,
  roughness: 0.2,
  metalness: 0.2,
});
const matWoodRich = new THREE.MeshStandardMaterial({
  color: '#a86b3a',
  roughness: 0.42,
  metalness: 0.08,
});
const matDarkWood = new THREE.MeshStandardMaterial({
  color: '#4a2917',
  roughness: 0.36,
  metalness: 0.12,
});
const matIvory = new THREE.MeshStandardMaterial({
  color: '#f4efe2',
  roughness: 0.24,
  metalness: 0.08,
});
const matObsidian = new THREE.MeshStandardMaterial({
  color: '#181c2b',
  roughness: 0.18,
  metalness: 0.35,
});

function createLatheChessKing(mat: THREE.Material, scale = 1): THREE.Group {
  const g = new THREE.Group();
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.32, 0.0),
    new THREE.Vector2(0.30, 0.09),
    new THREE.Vector2(0.22, 0.16),
    new THREE.Vector2(0.16, 0.42),
    new THREE.Vector2(0.14, 0.68),
    new THREE.Vector2(0.22, 0.78),
    new THREE.Vector2(0.17, 0.88),
    new THREE.Vector2(0.23, 1.02),
    new THREE.Vector2(0.14, 1.12),
    new THREE.Vector2(0.0, 1.14),
  ];
  const lathe = new THREE.Mesh(new THREE.LatheGeometry(pts, 24), mat);
  g.add(lathe);
  // Crown cross
  const vBar = new THREE.Mesh(new RoundedBoxGeometry(0.06, 0.24, 0.06, 2, 0.01), matGold);
  vBar.position.y = 1.24;
  const hBar = new THREE.Mesh(new RoundedBoxGeometry(0.18, 0.055, 0.055, 2, 0.01), matGold);
  hBar.position.y = 1.28;
  g.add(vBar, hBar);
  g.scale.setScalar(scale);
  return g;
}

function createLatheBowlingPin(): THREE.Group {
  const g = new THREE.Group();
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.11, 0.0),
    new THREE.Vector2(0.17, 0.26),
    new THREE.Vector2(0.14, 0.48),
    new THREE.Vector2(0.075, 0.68),
    new THREE.Vector2(0.11, 0.84),
    new THREE.Vector2(0.09, 0.96),
    new THREE.Vector2(0.0, 0.99),
  ];
  const body = new THREE.Mesh(new THREE.LatheGeometry(pts, 20), matIvory);
  const stripe = new THREE.Mesh(
    new THREE.CylinderGeometry(0.092, 0.088, 0.06, 18),
    new THREE.MeshStandardMaterial({ color: '#e11d48', roughness: 0.3 }),
  );
  stripe.position.y = 0.69;
  g.add(body, stripe);
  return g;
}

function createCardMesh(
  frontTex: THREE.Texture,
  backTex: THREE.Texture,
  scale = 1,
): THREE.Mesh {
  const edgeMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.4 });
  const frontMat = new THREE.MeshStandardMaterial({ map: frontTex, roughness: 0.32, metalness: 0.08 });
  const backMat = new THREE.MeshStandardMaterial({ map: backTex, roughness: 0.35, metalness: 0.16 });
  const mesh = new THREE.Mesh(sharedGeo.card, [
    edgeMat,
    edgeMat,
    edgeMat,
    edgeMat,
    frontMat,
    backMat,
  ]);
  mesh.scale.setScalar(scale);
  return mesh;
}

function createChipStack(color: string, count: number): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.28, metalness: 0.25 });
  const trim = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.3 });
  for (let i = 0; i < count; i++) {
    const chip = new THREE.Mesh(sharedGeo.coin, i % 2 === 0 ? mat : trim);
    chip.position.y = 0.028 + i * 0.058;
    chip.position.x = (i % 2) * 0.008;
    g.add(chip);
  }
  return g;
}

function createDieMesh(): THREE.Mesh {
  const mats = [1, 6, 2, 5, 3, 4].map(
    (p) =>
      new THREE.MeshStandardMaterial({
        map: makeDieFaceTexture(p),
        roughness: 0.22,
        metalness: 0.06,
      }),
  );
  return new THREE.Mesh(sharedGeo.die, mats);
}

/**
 * Builds a unique, high-craft Lit PBR 3D tabletop game piece representing each of the 24 classics.
 */
export function buildCarouselGameModel(gameId: GameId): CarouselModelEntry {
  const g = new THREE.Group();
  const backTex = makeCardBackTexture();

  switch (gameId) {
    case 'gomoku': {
      const board = new THREE.Mesh(
        new RoundedBoxGeometry(1.36, 0.16, 1.36, 3, 0.03),
        [
          matWoodRich,
          matWoodRich,
          new THREE.MeshStandardMaterial({ map: makeGobanTexture(), roughness: 0.38 }),
          matWoodRich,
          matWoodRich,
          matWoodRich,
        ],
      );
      board.position.y = 0.08;
      g.add(board);
      const positions: Array<[number, number, boolean]> = [
        [-0.22, -0.18, true],
        [-0.04, -0.02, true],
        [0.14, 0.14, true],
        [0.32, 0.3, true],
        [-0.22, 0.18, false],
        [0.16, -0.22, false],
        [0.34, -0.04, false],
      ];
      for (const [x, z, black] of positions) {
        const s = new THREE.Mesh(sharedGeo.stone, black ? matObsidian : matIvory);
        s.scale.set(0.85, 0.42, 0.85);
        s.position.set(x, 0.19, z);
        g.add(s);
      }
      break;
    }

    case 'reversi': {
      const frame = new THREE.Mesh(
        new RoundedBoxGeometry(1.34, 0.14, 1.34, 3, 0.03),
        matDarkMetal,
      );
      frame.position.y = 0.07;
      const top = new THREE.Mesh(
        new THREE.BoxGeometry(1.18, 0.03, 1.18),
        new THREE.MeshStandardMaterial({
          map: makeCheckerboardTexture('#0d6b52', '#0a5843', 6),
          roughness: 0.45,
        }),
      );
      top.position.y = 0.145;
      g.add(frame, top);
      const discGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.04, 20);
      const placements: Array<[number, number, number, boolean]> = [
        [-0.24, 0.18, -0.22, false],
        [0.18, 0.18, -0.22, true],
        [-0.24, 0.18, 0.2, true],
        [0.18, 0.18, 0.2, false],
      ];
      for (const [x, y, z, flip] of placements) {
        const dTop = new THREE.Mesh(discGeo, flip ? matObsidian : matIvory);
        const dBot = new THREE.Mesh(discGeo, flip ? matIvory : matObsidian);
        dTop.position.set(x, y + 0.02, z);
        dBot.position.set(x, y - 0.015, z);
        g.add(dTop, dBot);
      }
      // Mid-flip hovering disc
      const midFlip = new THREE.Group();
      const f1 = new THREE.Mesh(discGeo, matIvory);
      f1.position.y = 0.02;
      const f2 = new THREE.Mesh(discGeo, matObsidian);
      f2.position.y = -0.02;
      midFlip.add(f1, f2);
      midFlip.position.set(0, 0.56, 0);
      midFlip.rotation.z = Math.PI * 0.35;
      g.add(midFlip);
      break;
    }

    case 'chess': {
      const base = new THREE.Mesh(
        new RoundedBoxGeometry(1.36, 0.12, 1.36, 3, 0.03),
        [
          matDarkWood,
          matDarkWood,
          new THREE.MeshStandardMaterial({
            map: makeCheckerboardTexture('#e9dcc7', '#5a3925', 4),
            roughness: 0.32,
          }),
          matDarkWood,
          matDarkWood,
          matDarkWood,
        ],
      );
      base.position.y = 0.06;
      const whiteKing = createLatheChessKing(matIvory, 0.92);
      whiteKing.position.set(-0.24, 0.12, 0.12);
      const blackKing = createLatheChessKing(matObsidian, 0.8);
      blackKing.position.set(0.28, 0.12, -0.22);
      g.add(base, whiteKing, blackKing);
      break;
    }

    case 'connect_four': {
      const stand = new THREE.Mesh(
        new RoundedBoxGeometry(1.38, 0.14, 0.42, 3, 0.03),
        matDarkMetal,
      );
      stand.position.y = 0.07;
      const wall = new THREE.Mesh(
        new RoundedBoxGeometry(1.24, 0.98, 0.12, 3, 0.03),
        new THREE.MeshStandardMaterial({
          color: '#1e3a8a',
          roughness: 0.25,
          metalness: 0.45,
        }),
      );
      wall.position.y = 0.62;
      g.add(stand, wall);
      const tokenGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.15, 18);
      tokenGeo.rotateX(Math.PI / 2);
      const yellowMat = new THREE.MeshStandardMaterial({
        color: '#fbbf24',
        emissive: '#d97706',
        emissiveIntensity: 0.35,
        roughness: 0.22,
      });
      const redMat = new THREE.MeshStandardMaterial({
        color: '#f43f5e',
        emissive: '#e11d48',
        emissiveIntensity: 0.35,
        roughness: 0.22,
      });
      const slots: Array<[number, number, boolean]> = [
        [-0.38, 0.32, true],
        [-0.12, 0.32, false],
        [0.14, 0.32, true],
        [0.38, 0.32, false],
        [-0.12, 0.58, true],
        [0.14, 0.58, true],
        [0.38, 0.58, true],
        [0.14, 0.84, false],
      ];
      for (const [x, y, isYellow] of slots) {
        const t = new THREE.Mesh(tokenGeo, isYellow ? yellowMat : redMat);
        t.position.set(x, y, 0);
        g.add(t);
      }
      break;
    }

    case 'mancala': {
      const tray = new THREE.Mesh(
        new RoundedBoxGeometry(1.62, 0.18, 0.72, 4, 0.06),
        matWoodRich,
      );
      tray.position.y = 0.09;
      g.add(tray);
      const gemColors = ['#00f5ff', '#ff2a9d', '#fbbf24', '#a855f7', '#34d399'];
      for (let i = 0; i < 6; i++) {
        const x = -0.5 + i * 0.2;
        for (const z of [-0.15, 0.15]) {
          const pit = new THREE.Mesh(
            new THREE.CylinderGeometry(0.075, 0.06, 0.05, 16),
            matDarkWood,
          );
          pit.position.set(x, 0.17, z);
          g.add(pit);
          const gem = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.055, 0),
            new THREE.MeshStandardMaterial({
              color: gemColors[(i + (z > 0 ? 2 : 0)) % gemColors.length],
              emissive: gemColors[(i + (z > 0 ? 2 : 0)) % gemColors.length],
              emissiveIntensity: 0.45,
              roughness: 0.12,
              metalness: 0.3,
            }),
          );
          gem.position.set(x, 0.23, z);
          g.add(gem);
        }
      }
      break;
    }

    case 'ludo': {
      const board = new THREE.Mesh(
        new RoundedBoxGeometry(1.36, 0.1, 1.36, 3, 0.03),
        matDarkMetal,
      );
      board.position.y = 0.05;
      g.add(board);
      const quadColors = ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b'];
      const quads: Array<[number, number]> = [
        [-0.36, -0.36],
        [0.36, -0.36],
        [-0.36, 0.36],
        [0.36, 0.36],
      ];
      quads.forEach(([x, z], idx) => {
        const pad = new THREE.Mesh(
          new RoundedBoxGeometry(0.46, 0.04, 0.46, 2, 0.02),
          new THREE.MeshStandardMaterial({ color: quadColors[idx], roughness: 0.35 }),
        );
        pad.position.set(x, 0.11, z);
        const pawn = new THREE.Mesh(
          new THREE.ConeGeometry(0.11, 0.34, 16),
          new THREE.MeshStandardMaterial({
            color: quadColors[idx],
            roughness: 0.2,
            metalness: 0.4,
          }),
        );
        pawn.position.set(x, 0.3, z);
        g.add(pad, pawn);
      });
      const die = createDieMesh();
      die.position.set(0, 0.24, 0);
      die.rotation.set(0.3, 0.6, 0.2);
      g.add(die);
      break;
    }

    case 'president': {
      const ranks: Array<[string, string, string]> = [
        ['2', '♠', '#111827'],
        ['2', '♥', '#e11d48'],
        ['2', '♦', '#e11d48'],
        ['2', '♣', '#111827'],
      ];
      ranks.forEach(([r, s, c], i) => {
        const card = createCardMesh(makeCardTexture(`p_${i}`, r, s, c, '#f5c86b'), backTex, 0.96);
        const angle = (i - 1.5) * 0.24;
        card.position.set(Math.sin(angle) * 0.42, 0.56 - Math.abs(angle) * 0.08, i * 0.04 - 0.06);
        card.rotation.z = -angle;
        g.add(card);
      });
      const crown = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.045, 12, 24), matGold);
      crown.rotation.x = Math.PI / 2;
      crown.position.set(0, 1.08, 0.06);
      g.add(crown);
      break;
    }

    case 'blackjack': {
      const c1 = createCardMesh(makeCardTexture('bj_a', 'A', '♠', '#111827', '#00f5ff'), backTex, 1.0);
      c1.position.set(-0.24, 0.52, -0.04);
      c1.rotation.z = 0.18;
      const c2 = createCardMesh(makeCardTexture('bj_k', 'K', '♥', '#e11d48', '#ff2a9d'), backTex, 1.0);
      c2.position.set(0.14, 0.55, 0.04);
      c2.rotation.z = -0.15;
      const stack = createChipStack('#e11d48', 6);
      stack.position.set(0.5, 0, 0.24);
      g.add(c1, c2, stack);
      break;
    }

    case 'texas_holdem': {
      const s1 = createChipStack('#0ea5e9', 7);
      s1.position.set(-0.42, 0, 0.14);
      const s2 = createChipStack('#f43f5e', 5);
      s2.position.set(-0.14, 0, 0.34);
      const s3 = createChipStack('#f59e0b', 6);
      s3.position.set(0.46, 0, 0.18);
      const a1 = createCardMesh(makeCardTexture('th_a1', 'A', '♠', '#111827', '#f5c86b'), backTex, 0.94);
      a1.position.set(-0.08, 0.52, -0.12);
      a1.rotation.z = 0.14;
      const a2 = createCardMesh(makeCardTexture('th_a2', 'A', '♦', '#e11d48', '#f5c86b'), backTex, 0.94);
      a2.position.set(0.2, 0.54, -0.06);
      a2.rotation.z = -0.14;
      g.add(s1, s2, s3, a1, a2);
      break;
    }

    case 'sevens': {
      const cards: Array<[string, string, string]> = [
        ['6', '♠', '#111827'],
        ['7', '♠', '#111827'],
        ['8', '♠', '#111827'],
      ];
      cards.forEach(([r, s, c], i) => {
        const m = createCardMesh(makeCardTexture(`sev_${i}`, r, s, c, '#38bdf8'), backTex, 0.92);
        m.position.set((i - 1) * 0.42, 0.46 + (i === 1 ? 0.12 : 0), i * 0.05 - 0.05);
        m.rotation.y = (1 - i) * 0.14;
        g.add(m);
      });
      break;
    }

    case 'old_maid': {
      for (let i = 0; i < 5; i++) {
        const isJoker = i === 2;
        const m = createCardMesh(
          isJoker ? makeCardTexture('om_j', 'J', '★', '#ff2a9d', '#ff2a9d') : backTex,
          backTex,
          0.9,
        );
        const ang = (i - 2) * 0.22;
        m.position.set(Math.sin(ang) * 0.48, (isJoker ? 0.72 : 0.48) - Math.abs(ang) * 0.08, i * 0.03 - 0.06);
        m.rotation.z = -ang;
        g.add(m);
      }
      break;
    }

    case 'last_card': {
      const wilds: Array<[string, string, string]> = [
        ['8', '♥', '#ef4444'],
        ['8', '♠', '#3b82f6'],
        ['8', '♦', '#f59e0b'],
        ['8', '♣', '#10b981'],
      ];
      wilds.forEach(([r, s, col], i) => {
        const m = createCardMesh(makeCardTexture(`lc_${i}`, r, s, col, col), backTex, 0.9);
        const ang = (i - 1.5) * 0.26;
        m.position.set(Math.sin(ang) * 0.44, 0.52, i * 0.04 - 0.06);
        m.rotation.z = -ang;
        g.add(m);
      });
      break;
    }

    case 'yacht_dice': {
      const cup = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.24, 0.62, 24),
        new THREE.MeshStandardMaterial({ color: '#2b1b3d', roughness: 0.55, metalness: 0.2 }),
      );
      cup.position.set(-0.32, 0.36, -0.1);
      cup.rotation.z = -0.35;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.025, 10, 24), matGold);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.31;
      cup.add(rim);
      g.add(cup);
      const diePos: Array<[number, number, number, number]> = [
        [0.14, 0.12, 0.26, 0.2],
        [0.44, 0.12, 0.1, -0.4],
        [0.2, 0.12, -0.18, 0.8],
        [0.46, 0.12, -0.26, 0.5],
        [0.28, 0.36, 0.04, 1.1],
      ];
      for (const [x, y, z, ry] of diePos) {
        const d = createDieMesh();
        d.position.set(x, y, z);
        d.rotation.set(ry * 0.3, ry, ry * 0.2);
        g.add(d);
      }
      break;
    }

    case 'riichi_mahjong': {
      const backMat = new THREE.MeshStandardMaterial({
        color: '#0d9488',
        roughness: 0.28,
        metalness: 0.18,
      });
      const tiles: Array<[string, string]> = [
        ['中', '#dc2626'],
        ['發', '#059669'],
        ['白', '#1e3a8a'],
      ];
      tiles.forEach(([sym, col], i) => {
        const faceMat = new THREE.MeshStandardMaterial({
          map: makeMahjongFaceTexture(sym, col),
          roughness: 0.22,
        });
        const mesh = new THREE.Mesh(sharedGeo.tile, [
          matIvory,
          matIvory,
          matIvory,
          matIvory,
          faceMat,
          backMat,
        ]);
        mesh.position.set((i - 1) * 0.38, 0.24, 0);
        mesh.rotation.y = (1 - i) * 0.18;
        g.add(mesh);
      });
      // 1000-point Riichi stick in front
      const stick = new THREE.Mesh(
        new RoundedBoxGeometry(1.15, 0.045, 0.11, 2, 0.015),
        matIvory,
      );
      stick.position.set(0, 0.025, 0.34);
      const dot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.032, 0.032, 0.05, 16),
        new THREE.MeshStandardMaterial({ color: '#e11d48', emissive: '#e11d48', emissiveIntensity: 0.6 }),
      );
      dot.position.set(0, 0.03, 0.34);
      g.add(stick, dot);
      break;
    }

    case 'hanafuda': {
      const variants: Array<'crane' | 'sakura' | 'ribbon'> = ['crane', 'sakura', 'ribbon'];
      variants.forEach((v, i) => {
        const face = new THREE.MeshStandardMaterial({
          map: makeHanafudaTexture(v),
          roughness: 0.26,
        });
        const back = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.3 });
        const card = new THREE.Mesh(
          new RoundedBoxGeometry(0.46, 0.72, 0.038, 2, 0.01),
          [back, back, back, back, face, back],
        );
        const ang = (i - 1) * 0.28;
        card.position.set(Math.sin(ang) * 0.45, 0.44, i * 0.05 - 0.05);
        card.rotation.z = -ang;
        g.add(card);
      });
      break;
    }

    case 'dominoes': {
      const domGeo = new RoundedBoxGeometry(0.32, 0.62, 0.11, 3, 0.025);
      for (let i = 0; i < 4; i++) {
        const m = new THREE.Mesh(domGeo, matObsidian);
        m.position.set((i - 1.5) * 0.32, 0.31, Math.sin(i * 0.7) * 0.14);
        m.rotation.y = (i - 1.5) * 0.22;
        if (i === 3) {
          m.rotation.z = -0.35;
          m.position.y = 0.29;
        }
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.02, 0.12), matGold);
        m.add(bar);
        g.add(m);
      }
      break;
    }

    case 'sudoku': {
      const faceMat = new THREE.MeshStandardMaterial({
        map: makeSudokuFaceTexture(),
        roughness: 0.2,
        metalness: 0.28,
      });
      const cube = new THREE.Mesh(new RoundedBoxGeometry(0.86, 0.86, 0.86, 4, 0.07), faceMat);
      cube.position.y = 0.56;
      cube.rotation.set(0.35, 0.6, 0.15);
      g.add(cube);
      break;
    }

    case 'minesweeper': {
      const body = new THREE.Mesh(
        new THREE.SphereGeometry(0.38, 24, 20),
        matDarkMetal,
      );
      body.position.y = 0.48;
      const spikeGeo = new THREE.ConeGeometry(0.06, 0.24, 12);
      const dirs: Array<[number, number, number]> = [
        [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
        [0.7, 0.7, 0], [-0.7, 0.7, 0], [0, 0.7, 0.7], [0, 0.7, -0.7],
      ];
      for (const [dx, dy, dz] of dirs) {
        const s = new THREE.Mesh(spikeGeo, matPinkNeon);
        const dir = new THREE.Vector3(dx, dy, dz).normalize();
        s.position.copy(dir.clone().multiplyScalar(0.42)).add(new THREE.Vector3(0, 0.48, 0));
        s.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        g.add(s);
      }
      const core = new THREE.Mesh(new THREE.TorusGeometry(0.39, 0.025, 10, 28), matCyanNeon);
      core.position.y = 0.48;
      core.rotation.x = Math.PI / 2;
      g.add(body, core);
      break;
    }

    case 'air_hockey': {
      const rink = new THREE.Mesh(
        new THREE.CylinderGeometry(0.76, 0.8, 0.08, 32),
        matDarkMetal,
      );
      rink.position.y = 0.04;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.74, 0.022, 10, 36), matCyanNeon);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.09;
      // Mallet
      const malletBase = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.3, 0.09, 24),
        matPinkNeon,
      );
      malletBase.position.set(-0.22, 0.13, 0.08);
      const malletHandle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.11, 0.24, 20),
        matIvory,
      );
      malletHandle.position.set(-0.22, 0.26, 0.08);
      // Puck
      const puck = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.16, 0.06, 24),
        matCyanNeon,
      );
      puck.position.set(0.3, 0.11, -0.14);
      g.add(rink, ring, malletBase, malletHandle, puck);
      break;
    }

    case 'billiards_9ball': {
      const rackBalls: Array<[number, number, number, string, boolean]> = [
        [0, 0.125, -0.34, '#eab308', false], // 1
        [-0.13, 0.125, -0.12, '#2563eb', false], // 2
        [0.13, 0.125, -0.12, '#dc2626', false], // 3
        [0, 0.125, 0.1, '#facc15', true], // 9-ball center!
        [-0.25, 0.125, 0.1, '#7c3aed', false], // 4
        [0.25, 0.125, 0.1, '#f97316', false], // 5
        [0, 0.125, 0.32, '#16a34a', false], // 6
      ];
      for (const [x, y, z, col, striped] of rackBalls) {
        const b = new THREE.Mesh(
          sharedGeo.ball,
          new THREE.MeshStandardMaterial({
            map: makeBilliardBallTexture(striped ? 9 : 1, col, striped),
            roughness: 0.12,
            metalness: 0.15,
          }),
        );
        b.position.set(x, y, z);
        g.add(b);
      }
      // Hero large 9-ball perched cleanly behind
      const hero9 = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 28, 20),
        new THREE.MeshStandardMaterial({
          map: makeBilliardBallTexture(9, '#facc15', true),
          roughness: 0.08,
          metalness: 0.18,
        }),
      );
      hero9.position.set(0, 0.44, -0.02);
      hero9.rotation.y = -Math.PI * 0.5;
      // Angled cue stick
      const cue = new THREE.Mesh(
        new THREE.CylinderGeometry(0.018, 0.036, 1.5, 12),
        matWoodRich,
      );
      cue.rotation.z = Math.PI * 0.42;
      cue.rotation.y = 0.25;
      cue.position.set(0.05, 0.22, 0.42);
      g.add(hero9, cue);
      break;
    }

    case 'bowling': {
      const ball = new THREE.Mesh(
        new THREE.SphereGeometry(0.36, 28, 22),
        new THREE.MeshStandardMaterial({
          color: '#1d4ed8',
          emissive: '#0ea5e9',
          emissiveIntensity: 0.25,
          roughness: 0.1,
          metalness: 0.45,
        }),
      );
      ball.position.set(-0.28, 0.36, 0.2);
      g.add(ball);
      const pinOffsets: Array<[number, number]> = [
        [0.24, -0.1],
        [0.44, -0.32],
        [0.06, -0.34],
      ];
      for (const [x, z] of pinOffsets) {
        const p = createLatheBowlingPin();
        p.position.set(x, 0, z);
        g.add(p);
      }
      break;
    }

    case 'darts': {
      const board = new THREE.Mesh(
        new THREE.CylinderGeometry(0.56, 0.56, 0.1, 32),
        [
          matDarkMetal,
          new THREE.MeshStandardMaterial({ map: makeDartboardTexture(), roughness: 0.6 }),
          matDarkMetal,
        ],
      );
      board.rotation.x = Math.PI / 2;
      board.position.y = 0.62;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.57, 0.025, 10, 32), matCyanNeon);
      rim.position.y = 0.62;
      // Embedded bullseye dart
      const dart = new THREE.Group();
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.026, 0.46, 12), matGold);
      shaft.rotation.x = Math.PI / 2;
      shaft.position.z = 0.25;
      const flight1 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.012, 0.14), matPinkNeon);
      flight1.position.z = 0.46;
      const flight2 = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.16, 0.14), matPinkNeon);
      flight2.position.z = 0.46;
      dart.add(shaft, flight1, flight2);
      dart.position.set(0.02, 0.63, 0.05);
      dart.rotation.set(-0.12, 0.1, 0);
      g.add(board, rim, dart);
      break;
    }

    case 'memory_match': {
      const c1 = createCardMesh(
        makeCardTexture('mem_1', '✦', '★', '#00f5ff', '#00f5ff'),
        backTex,
        0.96,
      );
      c1.position.set(-0.34, 0.52, 0);
      c1.rotation.y = 0.35;
      const c2 = createCardMesh(
        makeCardTexture('mem_2', '✦', '★', '#ff2a9d', '#ff2a9d'),
        backTex,
        0.96,
      );
      c2.position.set(0.34, 0.56, 0.08);
      c2.rotation.y = -0.35;
      g.add(c1, c2);
      break;
    }

    case 'fishing': {
      const rod = new THREE.Mesh(
        new THREE.CylinderGeometry(0.014, 0.038, 1.48, 12),
        matDarkMetal,
      );
      rod.position.set(-0.18, 0.64, 0);
      rod.rotation.z = -0.58;
      const reel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.09, 18), matGold);
      reel.rotation.x = Math.PI / 2;
      reel.position.set(-0.46, 0.3, 0.08);
      // Glowing cyber starlight bobber
      const bobberTop = new THREE.Mesh(
        new THREE.SphereGeometry(0.16, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2),
        matPinkNeon,
      );
      const bobberBot = new THREE.Mesh(
        new THREE.SphereGeometry(0.16, 20, 14, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
        matIvory,
      );
      const bobber = new THREE.Group();
      bobber.add(bobberTop, bobberBot);
      bobber.position.set(0.38, 0.3, 0.14);
      // Translucent water ripple disc
      const ripple = new THREE.Mesh(
        new THREE.TorusGeometry(0.34, 0.018, 8, 28),
        matCyanNeon,
      );
      ripple.rotation.x = Math.PI / 2;
      ripple.position.set(0.38, 0.04, 0.14);
      g.add(rod, reel, bobber, ripple);
      break;
    }
  }

  return { group: g, baseY: 0 };
}
