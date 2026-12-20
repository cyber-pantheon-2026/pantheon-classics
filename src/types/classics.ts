export type Locale = 'zh-TW' | 'en' | 'ja';

export interface LocalizedText {
  'zh-TW': string;
  en: string;
  ja: string;
}

export type GameCategory = 'strategy' | 'cards' | 'tabletop' | 'arcade';

export type AvatarId = 'gemini' | 'chatgpt' | 'claude' | 'grok' | 'deepseek' | 'kimi';

export type MedalTier = 'none' | 'bronze' | 'silver' | 'gold';

export type BgmSlot = 'parlor_lounge' | 'parlor_strategy' | 'parlor_arcade';

export type GameId =
  // Strategy (6)
  | 'gomoku'
  | 'reversi'
  | 'chess'
  | 'connect_four'
  | 'mancala'
  | 'ludo'
  // Cards (6)
  | 'president'
  | 'blackjack'
  | 'texas_holdem'
  | 'sevens'
  | 'old_maid'
  | 'last_card'
  // Tabletop, Mahjong, Hanafuda & Puzzle (6)
  | 'yacht_dice'
  | 'riichi_mahjong'
  | 'hanafuda'
  | 'dominoes'
  | 'sudoku'
  | 'minesweeper'
  // Arcade & Physics (6)
  | 'air_hockey'
  | 'billiards_9ball'
  | 'bowling'
  | 'darts'
  | 'memory_match'
  | 'fishing';

export interface AvatarDef {
  id: AvatarId;
  name: LocalizedText;
  title: LocalizedText;
  primaryColor: string;
  accentColor: string;
  badgeBg: string;
  emoji: string;
}

export interface PartySeat {
  seatIndex: number; // 0..3
  name: string;
  avatarId: AvatarId;
  isAi: boolean;
  /** Optional transient mood for expressive reactions (Old Maid, wins, etc.) */
  mood?: 'neutral' | 'happy' | 'sweat' | 'smug' | 'shock';
}

export interface GameMeta {
  id: GameId;
  category: GameCategory;
  title: LocalizedText;
  subtitle: LocalizedText;
  rules: LocalizedText;
  minPlayers: 1 | 2 | 4;
  maxPlayers: 1 | 2 | 4;
  /** True when the game always seats 4 players (empty seats auto-filled with AI girls) */
  autoFillTo4?: boolean;
  playersBadge: string;
  accentColor: string;
  iconKey: string;
  bgmSlot: BgmSlot;
}

export interface GameResultPayload {
  outcome: 'win' | 'loss' | 'draw';
  score?: number;
  winnerSeat?: number;
  winnerName?: string;
  summary: LocalizedText;
  /** Optional explicit medal earned (defaults: win -> bronze->silver->gold progression) */
  medal?: MedalTier;
}

export interface GameComponentProps {
  game: GameMeta;
  /** Seats configured for this match (already auto-filled with AI girls to match game seat count!) */
  seats: PartySeat[];
  /** Number of human players in local party (1..4) */
  humanCount: number;
  /** Report match completion so ParlorHub updates medals/stats & shows celebration bar */
  onComplete: (result: GameResultPayload) => void;
  /** Trigger restart from inside game */
  onRequestRestart: () => void;
}

export interface GameProgressRecord {
  plays: number;
  wins: number;
  bestScore: number;
  medal: MedalTier;
  lastPlayedAt: number;
}

export interface ClassicsSaveData {
  version: number;
  updatedAt: number;
  locale: Locale;
  humanCount: 1 | 2 | 3 | 4;
  seatAvatars: [AvatarId, AvatarId, AvatarId, AvatarId];
  seatNames: [string, string, string, string];
  muted: boolean;
  sfxVolume: number;
  bgmMuted: boolean;
  bgmVolume: number;
  progress: Partial<Record<GameId, GameProgressRecord>>;
}
