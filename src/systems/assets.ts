import { useEffect, useState } from 'react';
import type { AvatarId } from '../types/classics';

export interface ParlorAssetManifest {
  parlorLobbyBg: string | null;
  feltTableTexture: string | null;
  cardBackParlor: string | null;
  avatars: Partial<Record<AvatarId, string>>;
}

const EMPTY_MANIFEST: ParlorAssetManifest = {
  parlorLobbyBg: null,
  feltTableTexture: null,
  cardBackParlor: null,
  avatars: {},
};

let cachedManifest: ParlorAssetManifest | null = null;
let manifestPromise: Promise<ParlorAssetManifest> | null = null;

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
        feltTableTexture: json?.feltTableTexture ?? null,
        cardBackParlor: json?.cardBackParlor ?? null,
        avatars: json?.avatars ?? {},
      };
      if (typeof document !== 'undefined') {
        if (cachedManifest.parlorLobbyBg) {
          document.documentElement.style.setProperty(
            '--pc-lobby-bg-image',
            `url('${cachedManifest.parlorLobbyBg}')`,
          );
        }
        if (cachedManifest.feltTableTexture) {
          document.documentElement.style.setProperty(
            '--pc-felt-bg-image',
            `url('${cachedManifest.feltTableTexture}')`,
          );
        }
      }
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
