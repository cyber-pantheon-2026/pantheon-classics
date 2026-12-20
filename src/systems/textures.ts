import { onParlorManifestLoaded, type SurfaceTextureKey } from './assets';

export type ExtendedTextureKey = SurfaceTextureKey | 'cyberGrid';

const proceduralCache = new Map<ExtendedTextureKey, HTMLCanvasElement>();
const loadedWebpCache = new Map<SurfaceTextureKey, HTMLImageElement>();
const textureListeners = new Set<() => void>();
let initialized = false;

const CSS_VAR_MAP: Record<ExtendedTextureKey, string> = {
  cafeTable: '--pc-tex-cafe-table',
  boardWood: '--pc-tex-board-wood',
  billiardsFelt: '--pc-tex-billiards-felt',
  mahjongMat: '--pc-tex-mahjong-mat',
  bowlingLane: '--pc-tex-bowling-lane',
  airhockeyRink: '--pc-tex-airhockey-rink',
  fishingWater: '--pc-tex-fishing-water',
  cyberGrid: '--pc-tex-cyber-grid',
};

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w = 512, h = 512): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function buildProceduralTexture(key: ExtendedTextureKey): HTMLCanvasElement | null {
  const cached = proceduralCache.get(key);
  if (cached) return cached;

  const canvas = makeCanvas(512, 512);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const rand = mulberry32(
    key.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 1337),
  );

  if (key === 'cafeTable') {
    // Sleek dark walnut cyberpunk cafe counter with fine longitudinal grain & glossy reflections
    const bg = ctx.createLinearGradient(0, 0, 0, 512);
    bg.addColorStop(0, '#16111e');
    bg.addColorStop(0.5, '#1d1628');
    bg.addColorStop(1, '#120e1a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle brushed wood planks
    for (let y = 0; y < 512; y += 64) {
      ctx.fillStyle = y % 128 === 0 ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.08)';
      ctx.fillRect(0, y, 512, 64);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(0, y, 512, 1.5);
    }

    // Fine organic wood fibers
    for (let i = 0; i < 420; i++) {
      const y = rand() * 512;
      const alpha = 0.03 + rand() * 0.08;
      ctx.strokeStyle =
        rand() > 0.35 ? `rgba(120, 86, 62, ${alpha})` : `rgba(22, 14, 34, ${alpha + 0.08})`;
      ctx.lineWidth = 0.6 + rand() * 2.2;
      ctx.beginPath();
      ctx.moveTo(0, y);
      const wave = (rand() - 0.5) * 14;
      ctx.bezierCurveTo(170, y + wave, 340, y - wave, 512, y);
      ctx.stroke();
    }

    // Subtle neon cyan/pink ambient countertop reflection shimmer
    const sheen = ctx.createLinearGradient(0, 0, 512, 512);
    sheen.addColorStop(0, 'rgba(0, 245, 255, 0.05)');
    sheen.addColorStop(0.5, 'rgba(255, 255, 255, 0.02)');
    sheen.addColorStop(1, 'rgba(255, 42, 157, 0.06)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, 512, 512);
  } else if (key === 'boardWood') {
    // Rich warm kaya/walnut board game woodgrain
    const bg = ctx.createLinearGradient(0, 0, 512, 512);
    bg.addColorStop(0, '#b9834c');
    bg.addColorStop(0.5, '#c89259');
    bg.addColorStop(1, '#a9733f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 512);

    for (let i = 0; i < 520; i++) {
      const y = rand() * 512;
      const light = rand() > 0.45;
      ctx.strokeStyle = light
        ? `rgba(246, 214, 162, ${0.05 + rand() * 0.08})`
        : `rgba(88, 50, 22, ${0.06 + rand() * 0.11})`;
      ctx.lineWidth = 0.8 + rand() * 2.4;
      ctx.beginPath();
      ctx.moveTo(0, y);
      const amp = (rand() - 0.5) * 18;
      ctx.bezierCurveTo(160, y + amp, 350, y - amp, 512, y);
      ctx.stroke();
    }
    // Fine pore grain speckles
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = `rgba(72, 38, 14, ${0.04 + rand() * 0.06})`;
      ctx.fillRect(rand() * 512, rand() * 512, 3 + rand() * 8, 1);
    }
  } else if (key === 'billiardsFelt') {
    // Fine woven emerald-teal tournament felt
    const bg = ctx.createRadialGradient(256, 256, 30, 256, 256, 380);
    bg.addColorStop(0, '#136b55');
    bg.addColorStop(0.6, '#0d5342');
    bg.addColorStop(1, '#083a2f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle cloth weave crosshatch
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.024)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 512; i += 4) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(512, i);
      ctx.stroke();
    }
    // Micro felt fibers
    for (let i = 0; i < 2400; i++) {
      const x = rand() * 512;
      const y = rand() * 512;
      ctx.fillStyle =
        rand() > 0.5
          ? `rgba(110, 240, 200, ${0.02 + rand() * 0.035})`
          : `rgba(3, 24, 18, ${0.04 + rand() * 0.06})`;
      ctx.fillRect(x, y, 2, 1.5);
    }
  } else if (key === 'mahjongMat') {
    // Deep cyber-brocade woven emerald-indigo parlor mat with geometric gold/cyan trim
    const bg = ctx.createRadialGradient(256, 256, 20, 256, 256, 360);
    bg.addColorStop(0, '#0e4742');
    bg.addColorStop(0.65, '#0a3335');
    bg.addColorStop(1, '#072228');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle traditional Asanoha / diamond brocade weave
    ctx.strokeStyle = 'rgba(0, 245, 255, 0.055)';
    ctx.lineWidth = 1;
    const step = 32;
    for (let y = 0; y < 512; y += step) {
      for (let x = 0; x < 512; x += step) {
        ctx.beginPath();
        ctx.moveTo(x + step / 2, y);
        ctx.lineTo(x + step, y + step / 2);
        ctx.lineTo(x + step / 2, y + step);
        ctx.lineTo(x, y + step / 2);
        ctx.closePath();
        ctx.stroke();
      }
    }
    // Micro fabric nap
    for (let i = 0; i < 1600; i++) {
      ctx.fillStyle =
        rand() > 0.5 ? 'rgba(245, 200, 107, 0.025)' : 'rgba(0, 0, 0, 0.06)';
      ctx.fillRect(rand() * 512, rand() * 512, 2, 2);
    }
  } else if (key === 'bowlingLane') {
    // Maple wood bowling lane strips with warm gloss sheen
    const strips = 32;
    const stripW = 512 / strips;
    for (let s = 0; s < strips; s++) {
      const shade = 200 + Math.floor((rand() - 0.5) * 28);
      const r = Math.min(242, shade + 24);
      const g = Math.min(204, shade - 12);
      const b = Math.min(148, shade - 62);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(s * stripW, 0, stripW + 0.5, 512);
      ctx.fillStyle = 'rgba(92, 56, 24, 0.22)';
      ctx.fillRect(s * stripW, 0, 1, 512);
    }
    // Fine vertical maple wood fibers
    for (let i = 0; i < 650; i++) {
      const x = rand() * 512;
      ctx.strokeStyle =
        rand() > 0.5 ? 'rgba(255, 245, 220, 0.09)' : 'rgba(105, 62, 25, 0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + (rand() - 0.5) * 3, 512);
      ctx.stroke();
    }
    // Neon lane polish reflection
    const sheen = ctx.createLinearGradient(0, 0, 512, 0);
    sheen.addColorStop(0, 'rgba(0, 245, 255, 0.08)');
    sheen.addColorStop(0.5, 'rgba(255, 255, 255, 0.12)');
    sheen.addColorStop(1, 'rgba(255, 42, 157, 0.08)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, 512, 512);
  } else if (key === 'airhockeyRink') {
    // Brushed metallic ice-slate cyberpunk rink with air-jet perforations
    const bg = ctx.createRadialGradient(256, 256, 30, 256, 256, 370);
    bg.addColorStop(0, '#13243b');
    bg.addColorStop(0.65, '#0b1629');
    bg.addColorStop(1, '#070e1c');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 512);

    // Brushed horizontal metal streaks
    for (let i = 0; i < 480; i++) {
      const y = rand() * 512;
      ctx.strokeStyle = `rgba(140, 220, 255, ${0.015 + rand() * 0.03})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();
    }
    // Perforated air table micro-holes
    ctx.fillStyle = 'rgba(0, 245, 255, 0.14)';
    for (let y = 16; y < 512; y += 24) {
      for (let x = 16; x < 512; x += 24) {
        ctx.beginPath();
        ctx.arc(x, y, 1.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (key === 'fishingWater') {
    // Deep luminous starlight ocean water with layered caustics & nebula shimmer
    const bg = ctx.createLinearGradient(0, 0, 0, 512);
    bg.addColorStop(0, '#07152e');
    bg.addColorStop(0.45, '#0a2146');
    bg.addColorStop(1, '#061229');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 512);

    // Glowing water caustics
    for (let i = 0; i < 95; i++) {
      const x = rand() * 512;
      const y = rand() * 512;
      const rx = 24 + rand() * 68;
      const ry = 6 + rand() * 14;
      const g = ctx.createRadialGradient(x, y, 1, x, y, rx);
      g.addColorStop(
        0,
        rand() > 0.3 ? 'rgba(0, 245, 255, 0.09)' : 'rgba(168, 85, 247, 0.08)',
      );
      g.addColorStop(1, 'rgba(0, 245, 255, 0)');
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1, ry / rx);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Crisp shimmering wave crests & star reflections
    for (let i = 0; i < 42; i++) {
      const y = rand() * 512;
      const x = rand() * 440;
      const len = 32 + rand() * 88;
      ctx.strokeStyle = `rgba(130, 240, 255, ${0.08 + rand() * 0.14})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + len / 2, y - 4, x + len, y);
      ctx.stroke();
    }
    for (let i = 0; i < 60; i++) {
      ctx.fillStyle = `rgba(255, 245, 210, ${0.25 + rand() * 0.55})`;
      ctx.beginPath();
      ctx.arc(rand() * 512, rand() * 512, 0.7 + rand() * 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (key === 'cyberGrid') {
    // Sleek dark carbon-indigo cyber parlor deck texture for puzzle & arcade boards
    const bg = ctx.createRadialGradient(256, 256, 20, 256, 256, 380);
    bg.addColorStop(0, '#141933');
    bg.addColorStop(1, '#090c1b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 512);

    ctx.strokeStyle = 'rgba(0, 245, 255, 0.06)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 512; i += 32) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(512, i);
      ctx.stroke();
    }
    // Micro carbon noise
    for (let i = 0; i < 1200; i++) {
      ctx.fillStyle =
        rand() > 0.5 ? 'rgba(255, 42, 157, 0.025)' : 'rgba(255, 255, 255, 0.02)';
      ctx.fillRect(rand() * 512, rand() * 512, 2, 2);
    }
  }

  proceduralCache.set(key, canvas);
  return canvas;
}

function setCssVarFromCanvas(key: ExtendedTextureKey, canvas: HTMLCanvasElement): void {
  if (typeof document === 'undefined') return;
  try {
    const dataUrl = canvas.toDataURL('image/webp', 0.85);
    document.documentElement.style.setProperty(CSS_VAR_MAP[key], `url('${dataUrl}')`);
  } catch {
    // Ignore in non-canvas jsdom test environments
  }
}

function setCssVarFromUrl(key: SurfaceTextureKey, url: string): void {
  if (typeof document === 'undefined') return;
  let resolved = url;
  try {
    resolved = new URL(url, document.baseURI).href;
  } catch {
    resolved = url;
  }
  document.documentElement.style.setProperty(CSS_VAR_MAP[key], `url('${resolved}')`);
}

export function initParlorTextures(): void {
  if (initialized || typeof document === 'undefined') return;
  initialized = true;

  const keys: ExtendedTextureKey[] = [
    'cafeTable',
    'boardWood',
    'billiardsFelt',
    'mahjongMat',
    'bowlingLane',
    'airhockeyRink',
    'fishingWater',
    'cyberGrid',
  ];

  for (const key of keys) {
    const canvas = buildProceduralTexture(key);
    if (canvas) setCssVarFromCanvas(key, canvas);
  }

  onParlorManifestLoaded((manifest) => {
    const texMap = manifest.textures ?? {};
    const entries = Object.entries(texMap) as Array<[SurfaceTextureKey, string | undefined]>;
    for (const [key, url] of entries) {
      if (!url) continue;
      setCssVarFromUrl(key, url);
      if (typeof Image !== 'undefined') {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          loadedWebpCache.set(key, img);
          textureListeners.forEach((cb) => cb());
        };
        img.src = url;
      }
    }
  });
}

export function getSurfaceTextureSource(
  key: ExtendedTextureKey,
): HTMLImageElement | HTMLCanvasElement | null {
  if (key !== 'cyberGrid') {
    const img = loadedWebpCache.get(key);
    if (img && img.complete && img.naturalWidth > 0) return img;
  }
  return buildProceduralTexture(key);
}

export function onTexturesUpdated(cb: () => void): () => void {
  textureListeners.add(cb);
  return () => {
    textureListeners.delete(cb);
  };
}
