import type { AvatarDef, AvatarId, GameMeta, PartySeat } from '../types/classics';
import type { OnlineRoomState, SeatProfileOverride } from '../systems/multiplayer';
import { sanitizeAvatarId } from '../systems/multiplayer';

export const AVATAR_LIST: readonly AvatarDef[] = [
  {
    id: 'gemini',
    name: { 'zh-TW': '哈基米 Gemini', en: 'Gemini', ja: 'ハキミ Gemini' },
    title: { 'zh-TW': '雙子星元氣貓娘', en: 'Twin-Star Catgirl', ja: '双子星の元気猫娘' },
    primaryColor: '#a78bfa',
    accentColor: '#f472b6',
    badgeBg: 'linear-gradient(135deg, #3b1d7a, #7c3aed)',
    emoji: '🐱',
  },
  {
    id: 'chatgpt',
    name: { 'zh-TW': '龍娘 ChatGPT', en: 'ChatGPT', ja: '龍娘 ChatGPT' },
    title: { 'zh-TW': '純白龍翼大姊姊', en: 'Ivory Dragon Empress', ja: '純白龍翼のお姉さん' },
    primaryColor: '#7dd3fc',
    accentColor: '#e2e8f0',
    badgeBg: 'linear-gradient(135deg, #164e63, #0284c7)',
    emoji: '🐉',
  },
  {
    id: 'claude',
    name: { 'zh-TW': '小克 Claude', en: 'Claude', ja: 'クロード Claude' },
    title: { 'zh-TW': '琥珀法典聖女', en: 'Amber Charter Saintess', ja: '琥珀法典の聖女' },
    primaryColor: '#fb923c',
    accentColor: '#fde68a',
    badgeBg: 'linear-gradient(135deg, #7c2d12, #ea580c)',
    emoji: '☕',
  },
  {
    id: 'grok',
    name: { 'zh-TW': 'Grok 蘿莉', en: 'Grok', ja: 'Grok' },
    title: { 'zh-TW': '哥德雙馬尾黑桃', en: 'Gothic Twin-Tail Rebel', ja: 'ゴシック・ツインテール' },
    primaryColor: '#fb7185',
    accentColor: '#fde047',
    badgeBg: 'linear-gradient(135deg, #4c0519, #be123c)',
    emoji: '♠️',
  },
  {
    id: 'deepseek',
    name: { 'zh-TW': 'DeepSeek 公主', en: 'DeepSeek', ja: 'DeepSeek姫' },
    title: { 'zh-TW': '蒼藍鯨海智姬', en: 'Azure Deep-Sea Princess', ja: '蒼海の知恵姫' },
    primaryColor: '#38bdf8',
    accentColor: '#5eead4',
    badgeBg: 'linear-gradient(135deg, #0c4a6e, #0ea5e9)',
    emoji: '🐋',
  },
  {
    id: 'kimi',
    name: { 'zh-TW': 'Kimi 月影', en: 'Kimi', ja: 'Kimi' },
    title: { 'zh-TW': '長脈絡月光旅人', en: 'Moonlit Long-Context Sage', ja: '月光の長文脈賢者' },
    primaryColor: '#34d399',
    accentColor: '#a7f3d0',
    badgeBg: 'linear-gradient(135deg, #064e3b, #059669)',
    emoji: '🌙',
  },
] as const;

export const AVATAR_MAP: Record<AvatarId, AvatarDef> = AVATAR_LIST.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<AvatarId, AvatarDef>,
);

/**
 * Builds the exact seat lineup for a game:
 * - Supports 1..4 humans.
 * - Any empty seat up to the game's target seat count is AUTOMATICALLY filled with distinct AI Girl bots!
 */
export function buildMatchSeats(
  game: GameMeta,
  humanCount: 1 | 2 | 3 | 4,
  seatAvatars: [AvatarId, AvatarId, AvatarId, AvatarId],
  seatNames: [string, string, string, string],
  locale: 'zh-TW' | 'en' | 'ja',
): PartySeat[] {
  const targetCount = game.autoFillTo4
    ? 4
    : game.maxPlayers === 1
      ? 1
      : game.maxPlayers === 2
        ? 2
        : Math.max(game.minPlayers, Math.min(game.maxPlayers, Math.max(2, humanCount)));

  const effectiveHumans = Math.min(humanCount, targetCount);
  const usedAvatars = new Set<AvatarId>();
  const seats: PartySeat[] = [];

  for (let i = 0; i < targetCount; i++) {
    const isAi = i >= effectiveHumans;
    let avatarId = seatAvatars[i] ?? AVATAR_LIST[i % AVATAR_LIST.length].id;
    if (usedAvatars.has(avatarId)) {
      const nextUnused = AVATAR_LIST.find((a) => !usedAvatars.has(a.id));
      if (nextUnused) avatarId = nextUnused.id;
    }
    usedAvatars.add(avatarId);

    const av = AVATAR_MAP[avatarId];
    const customName = seatNames[i]?.trim();
    const defaultLabel = isAi
      ? `AI · ${av.name[locale]}`
      : customName || `P${i + 1} · ${av.name[locale]}`;

    seats.push({
      seatIndex: i,
      name: defaultLabel,
      avatarId,
      isAi,
      mood: 'neutral',
    });
  }

  return seats;
}

/**
 * Builds live online match seats directly from an active multiplayer room:
 * - Connected human seats have `isAi: false`.
 * - Empty or disconnected seats automatically become `isAi: true` with distinct AI Girls
 *   so mid-match disconnects get instant AI takeover!
 */
export function buildOnlineMatchSeats(
  game: GameMeta,
  room: OnlineRoomState,
  fallbackAvatars: [AvatarId, AvatarId, AvatarId, AvatarId],
  locale: 'zh-TW' | 'en' | 'ja',
  seatOverrides: Record<number, SeatProfileOverride> = {},
): PartySeat[] {
  const targetCount = game.autoFillTo4
    ? 4
    : game.maxPlayers === 1
      ? 1
      : game.maxPlayers === 2
        ? 2
        : Math.max(game.minPlayers, Math.min(game.maxPlayers, Math.max(2, room.maxSeats || 4)));

  const usedAvatars = new Set<AvatarId>();
  const seatByIndex = new Map(room.seats.map((s) => [s.seatIndex, s]));
  const seats: PartySeat[] = [];

  for (let i = 0; i < targetCount; i++) {
    const remote = seatByIndex.get(i);
    const isHuman = Boolean(remote && remote.connected && !remote.isBot && remote.socketId);
    const override = seatOverrides[i];

    let avatarId: AvatarId = isHuman
      ? sanitizeAvatarId(override?.avatarId ?? remote?.characterId, fallbackAvatars[i] ?? 'gemini')
      : fallbackAvatars[i] ?? AVATAR_LIST[i % AVATAR_LIST.length].id;

    if (!isHuman && usedAvatars.has(avatarId)) {
      const nextUnused = AVATAR_LIST.find((a) => !usedAvatars.has(a.id));
      if (nextUnused) avatarId = nextUnused.id;
    }
    usedAvatars.add(avatarId);

    const av = AVATAR_MAP[avatarId];
    const displayName = isHuman
      ? (override?.name?.trim() || remote?.name?.trim() || `P${i + 1}`)
      : `AI · ${av.name[locale]}`;

    seats.push({
      seatIndex: i,
      name: displayName,
      avatarId,
      isAi: !isHuman,
      mood: 'neutral',
    });
  }

  return seats;
}
