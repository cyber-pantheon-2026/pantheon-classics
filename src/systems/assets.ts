import { useEffect, useState } from 'react';
import type { AvatarId } from '../types/classics';

export type SurfaceTextureKey =
  | 'cafeTable'
  | 'boardWood'
  | 'billiardsFelt'
  | 'mahjongMat'
  | 'bowlingLane'
  | 'airhockeyRink'
  | 'fishingWater';

export interface MascotSprites {
  idle: string;
  talk: string;
}

export interface ParlorAssetManifest {
  parlorLobbyBg: string | null;
  cyberCafeBg: string | null;
  feltTableTexture: string | null;
  cardBackParlor: string | null;
  avatars: Partial<Record<AvatarId, string>>;
  mascots: Partial<Record<AvatarId, MascotSprites>>;
  textures: Partial<Record<SurfaceTextureKey, string>>;
}

const EMPTY_MANIFEST: ParlorAssetManifest = {
  parlorLobbyBg: null,
  cyberCafeBg: null,
  feltTableTexture: null,
  cardBackParlor: null,
  avatars: {},
  mascots: {},
  textures: {},
};

let cachedManifest: ParlorAssetManifest | null = null;
let manifestPromise: Promise<ParlorAssetManifest> | null = null;
const manifestListeners = new Set<(m: ParlorAssetManifest) => void>();

export function getCachedParlorManifest(): ParlorAssetManifest {
  return cachedManifest ?? EMPTY_MANIFEST;
}

export function onParlorManifestLoaded(cb: (m: ParlorAssetManifest) => void): () => void {
  manifestListeners.add(cb);
  if (cachedManifest) cb(cachedManifest);
  return () => {
    manifestListeners.delete(cb);
  };
}

export function loadParlorAssetManifest(): Promise<ParlorAssetManifest> {
  if (cachedManifest) return Promise.resolve(cachedManifest);
  if (manifestPromise) return manifestPromise;
  if (typeof fetch !== 'function') {
    cachedManifest = EMPTY_MANIFEST;
    return Promise.resolve(EMPTY_MANIFEST);
  }
  manifestPromise = fetch('./assets/manifest.json', { cache: 'no-cache' })
    .then((res) => (res.ok ? res.json() : EMPTY_MANIFEST))
    .then((json: Partial<ParlorAssetManifest>) => {
      cachedManifest = {
        parlorLobbyBg: json?.parlorLobbyBg ?? null,
        cyberCafeBg: json?.cyberCafeBg ?? null,
        feltTableTexture: json?.feltTableTexture ?? null,
        cardBackParlor: json?.cardBackParlor ?? null,
        avatars: json?.avatars ?? {},
        mascots: json?.mascots ?? {},
        textures: json?.textures ?? {},
      };
      if (typeof document !== 'undefined') {
        const resolveUrl = (u: string) => {
          try {
            return new URL(u, document.baseURI).href;
          } catch {
            return u;
          }
        };
        const bgUrl = cachedManifest.cyberCafeBg ?? cachedManifest.parlorLobbyBg;
        if (bgUrl) {
          document.documentElement.style.setProperty(
            '--pc-lobby-bg-image',
            `url('${resolveUrl(bgUrl)}')`,
          );
        }
        if (cachedManifest.cyberCafeBg) {
          document.documentElement.style.setProperty(
            '--pc-cyber-cafe-bg',
            `url('${resolveUrl(cachedManifest.cyberCafeBg)}')`,
          );
        }
        if (cachedManifest.feltTableTexture) {
          document.documentElement.style.setProperty(
            '--pc-felt-bg-image',
            `url('${resolveUrl(cachedManifest.feltTableTexture)}')`,
          );
        }
      }
      manifestListeners.forEach((cb) => cb(cachedManifest!));
      return cachedManifest;
    })
    .catch(() => {
      cachedManifest = EMPTY_MANIFEST;
      return EMPTY_MANIFEST;
    });
  return manifestPromise;
}

export function useParlorAssets(): ParlorAssetManifest {
  const [manifest, setManifest] = useState<ParlorAssetManifest>(
    () => cachedManifest ?? EMPTY_MANIFEST,
  );

  useEffect(() => {
    let alive = true;
    void loadParlorAssetManifest().then((m) => {
      if (alive) setManifest(m);
    });
    return () => {
      alive = false;
    };
  }, []);

  return manifest;
}
