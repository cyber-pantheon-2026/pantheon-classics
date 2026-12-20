import type {
  AvatarId,
  ClassicsSaveData,
  GameId,
  GameProgressRecord,
  GameResultPayload,
  MedalTier,
} from '../types/classics';

export const GOOGLE_DRIVE_CLIENT_ID =
  '963564688649-l5ts761tpkccsi848hvdqppch5mnv7qo.apps.googleusercontent.com';
export const CLOUD_SAVE_FILENAME = 'pantheon-classics-save.json';
const LOCAL_STORAGE_KEY = 'pantheon_classics_save_v1';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';

const MEDAL_RANK: Record<MedalTier, number> = {
  none: 0,
  bronze: 1,
  silver: 2,
  gold: 3,
};

export function createDefaultSave(): ClassicsSaveData {
  return {
    version: 1,
    updatedAt: Date.now(),
    locale: 'zh-TW',
    humanCount: 1,
    seatAvatars: ['gemini', 'chatgpt', 'claude', 'grok'],
    seatNames: ['', '', '', ''],
    muted: false,
    sfxVolume: 0.65,
    bgmMuted: false,
    bgmVolume: 0.4,
    progress: {},
  };
}

export function loadLocalSave(): ClassicsSaveData {
  const def = createDefaultSave();
  if (typeof window === 'undefined') return def;
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return def;
    const parsed = JSON.parse(raw) as Partial<ClassicsSaveData>;
    return {
      ...def,
      ...parsed,
      seatAvatars:
        Array.isArray(parsed.seatAvatars) && parsed.seatAvatars.length === 4
          ? (parsed.seatAvatars as [AvatarId, AvatarId, AvatarId, AvatarId])
          : def.seatAvatars,
      seatNames:
        Array.isArray(parsed.seatNames) && parsed.seatNames.length === 4
          ? (parsed.seatNames as [string, string, string, string])
          : def.seatNames,
      progress: parsed.progress ?? {},
    };
  } catch {
    return def;
  }
}

export function saveLocalSave(data: ClassicsSaveData): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // ignore storage quota errors
  }
}

export function nextMedalForWins(wins: number, explicit?: MedalTier): MedalTier {
  const computed: MedalTier =
    wins >= 3 ? 'gold' : wins === 2 ? 'silver' : wins >= 1 ? 'bronze' : 'none';
  if (!explicit) return computed;
  return MEDAL_RANK[explicit] > MEDAL_RANK[computed] ? explicit : computed;
}

export function recordGameOutcome(
  save: ClassicsSaveData,
  gameId: GameId,
  result: GameResultPayload,
): ClassicsSaveData {
  const prev: GameProgressRecord = save.progress[gameId] ?? {
    plays: 0,
    wins: 0,
    bestScore: 0,
    medal: 'none',
    lastPlayedAt: 0,
  };
  const nextWins = prev.wins + (result.outcome === 'win' ? 1 : 0);
  const nextBest = Math.max(prev.bestScore, Math.floor(result.score ?? 0));
  const candidateMedal = nextMedalForWins(nextWins, result.medal);
  const finalMedal =
    MEDAL_RANK[candidateMedal] > MEDAL_RANK[prev.medal] ? candidateMedal : prev.medal;

  const updated: ClassicsSaveData = {
    ...save,
    updatedAt: Date.now(),
    progress: {
      ...save.progress,
      [gameId]: {
        plays: prev.plays + 1,
        wins: nextWins,
        bestScore: nextBest,
        medal: finalMedal,
        lastPlayedAt: Date.now(),
      },
    },
  };
  saveLocalSave(updated);
  return updated;
}

export function mergeSaveData(a: ClassicsSaveData, b: ClassicsSaveData): ClassicsSaveData {
  const newer = a.updatedAt >= b.updatedAt ? a : b;
  const mergedProgress: Partial<Record<GameId, GameProgressRecord>> = { ...a.progress };
  for (const [k, recB] of Object.entries(b.progress) as Array<[GameId, GameProgressRecord]>) {
    const recA = mergedProgress[k];
    if (!recA) {
      mergedProgress[k] = recB;
    } else {
      mergedProgress[k] = {
        plays: Math.max(recA.plays, recB.plays),
        wins: Math.max(recA.wins, recB.wins),
        bestScore: Math.max(recA.bestScore, recB.bestScore),
        medal: MEDAL_RANK[recA.medal] >= MEDAL_RANK[recB.medal] ? recA.medal : recB.medal,
        lastPlayedAt: Math.max(recA.lastPlayedAt, recB.lastPlayedAt),
      };
    }
  }
  return {
    ...newer,
    updatedAt: Math.max(a.updatedAt, b.updatedAt),
    progress: mergedProgress,
  };
}

// ============================================================================
// Google Drive AppData Cloud Save (GIS Token Client)
// ============================================================================

interface GisTokenResponse {
  access_token?: string;
  error?: string;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (resp: GisTokenResponse) => void;
          }) => { requestAccessToken: (opts?: { prompt?: string }) => void };
        };
      };
    };
  }
}

let gisScriptPromise: Promise<boolean> | null = null;
let cachedAccessToken: string | null = null;

function loadGisScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.google?.accounts?.oauth2) return Promise.resolve(true);
  if (gisScriptPromise) return gisScriptPromise;
  gisScriptPromise = new Promise<boolean>((resolve) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.defer = true;
    s.onload = () => resolve(Boolean(window.google?.accounts?.oauth2));
    s.onerror = () => resolve(false);
    document.head.appendChild(s);
  });
  return gisScriptPromise;
}

export function isCloudConnected(): boolean {
  return Boolean(cachedAccessToken);
}

export async function connectGoogleDrive(): Promise<string> {
  const loaded = await loadGisScript();
  if (!loaded || !window.google?.accounts?.oauth2) {
    throw new Error('Google Identity Services unavailable.');
  }
  return new Promise<string>((resolve, reject) => {
    const client = window.google!.accounts!.oauth2!.initTokenClient({
      client_id: GOOGLE_DRIVE_CLIENT_ID,
      scope: DRIVE_SCOPE,
      callback: (resp) => {
        if (resp.access_token) {
          cachedAccessToken = resp.access_token;
          resolve(resp.access_token);
        } else {
          reject(new Error(resp.error || 'OAuth authorization cancelled.'));
        }
      },
    });
    client.requestAccessToken({ prompt: '' });
  });
}

async function findCloudFileId(token: string): Promise<string | null> {
  const q = encodeURIComponent(`name='${CLOUD_SAVE_FILENAME}' and trashed=false`);
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,modifiedTime)`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!res.ok) throw new Error(`Drive list failed (${res.status})`);
  const json = (await res.json()) as { files?: Array<{ id: string }> };
  return json.files?.[0]?.id ?? null;
}

export async function uploadCloudSave(data: ClassicsSaveData): Promise<void> {
  const token = cachedAccessToken ?? (await connectGoogleDrive());
  const existingId = await findCloudFileId(token);
  const bodyStr = JSON.stringify(data);

  if (existingId) {
    const res = await fetch(
      `https://www.googleapis.com/upload/drive/v3/files/${existingId}?uploadType=media`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: bodyStr,
      },
    );
    if (!res.ok) throw new Error(`Drive upload failed (${res.status})`);
    return;
  }

  const boundary = 'pantheon_classics_boundary_2026';
  const metadata = JSON.stringify({
    name: CLOUD_SAVE_FILENAME,
    parents: ['appDataFolder'],
  });
  const multipart =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
    `--${boundary}\r\nContent-Type: application/json\r\n\r\n${bodyStr}\r\n--${boundary}--`;

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipart,
    },
  );
  if (!res.ok) throw new Error(`Drive create failed (${res.status})`);
}

export async function downloadCloudSave(): Promise<ClassicsSaveData | null> {
  const token = cachedAccessToken ?? (await connectGoogleDrive());
  const existingId = await findCloudFileId(token);
  if (!existingId) return null;
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${existingId}?alt=media`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!res.ok) throw new Error(`Drive download failed (${res.status})`);
  return (await res.json()) as ClassicsSaveData;
}
