import type React from 'react';
import type { GameComponentProps, GameId } from '../types/classics';

// 1. Strategy Board Games (6)
import { ChessGame } from './strategy/ChessGame';
import { ConnectFourGame } from './strategy/ConnectFourGame';
import { GomokuGame } from './strategy/GomokuGame';
import { LudoGame } from './strategy/LudoGame';
import { MancalaGame } from './strategy/MancalaGame';
import { ReversiGame } from './strategy/ReversiGame';

// 2. Poker & Party Card Games (6)
import { BlackjackGame } from './cards/BlackjackGame';
import { LastCardGame } from './cards/LastCardGame';
import { OldMaidGame } from './cards/OldMaidGame';
import { PresidentGame } from './cards/PresidentGame';
import { SevensGame } from './cards/SevensGame';
import { TexasHoldemGame } from './cards/TexasHoldemGame';

// 3. Tabletop, Mahjong, Hanafuda & Puzzle (6)
import { DominoesGame } from './tabletop/DominoesGame';
import { HanafudaGame } from './tabletop/HanafudaGame';
import { MinesweeperGame } from './tabletop/MinesweeperGame';
import { RiichiMahjongGame } from './tabletop/RiichiMahjongGame';
import { SudokuGame } from './tabletop/SudokuGame';
import { YachtDiceGame } from './tabletop/YachtDiceGame';

// 4. 60 FPS Arcade & Physics Games (6)
import { AirHockeyGame } from './arcade/AirHockeyGame';
import { Billiards9BallGame } from './arcade/Billiards9BallGame';
import { BowlingGame } from './arcade/BowlingGame';
import { DartsGame } from './arcade/DartsGame';
import { FishingGame } from './arcade/FishingGame';
import { MemoryMatchGame } from './arcade/MemoryMatchGame';

export const GAME_REGISTRY: Record<GameId, React.ComponentType<GameComponentProps>> = {
  // Strategy (6)
  gomoku: GomokuGame,
  reversi: ReversiGame,
  chess: ChessGame,
  connect_four: ConnectFourGame,
  mancala: MancalaGame,
  ludo: LudoGame,

  // Cards (6)
  president: PresidentGame,
  blackjack: BlackjackGame,
  texas_holdem: TexasHoldemGame,
  sevens: SevensGame,
  old_maid: OldMaidGame,
  last_card: LastCardGame,

  // Tabletop & Puzzle (6)
  yacht_dice: YachtDiceGame,
  riichi_mahjong: RiichiMahjongGame,
  hanafuda: HanafudaGame,
  dominoes: DominoesGame,
  sudoku: SudokuGame,
  minesweeper: MinesweeperGame,

  // Arcade & Physics (6)
  air_hockey: AirHockeyGame,
  billiards_9ball: Billiards9BallGame,
  bowling: BowlingGame,
  darts: DartsGame,
  memory_match: MemoryMatchGame,
  fishing: FishingGame,
};

export function getGameComponent(gameId: GameId): React.ComponentType<GameComponentProps> {
  return GAME_REGISTRY[gameId];
}
