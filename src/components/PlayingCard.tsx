import React from 'react';
import { useParlorAssets } from '../systems/assets';

export type CardSuit = 'spades' | 'hearts' | 'diamonds' | 'clubs' | 'joker';

export interface PlayingCardModel {
  id: string;
  suit: CardSuit;
  rank: number; // 1=A, 2..10, 11=J, 12=Q, 13=K, 14=Joker
}

export const SUIT_SYMBOL: Record<CardSuit, string> = {
  spades: '♠',
  hearts: '♥',
  diamonds: '♦',
  clubs: '♣',
  joker: '★',
};

export function rankLabel(rank: number): string {
  if (rank === 1) return 'A';
  if (rank === 11) return 'J';
  if (rank === 12) return 'Q';
  if (rank === 13) return 'K';
  if (rank === 14) return 'JK';
  return String(rank);
}

export interface PlayingCardProps {
  card?: PlayingCardModel;
  faceDown?: boolean;
  selected?: boolean;
  playable?: boolean;
  disabled?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  onClick?: () => void;
  className?: string;
}

export const PlayingCard: React.FC<PlayingCardProps> = ({
  card,
  faceDown = false,
  selected = false,
  playable = false,
  disabled = false,
  size = 'md',
  onClick,
  className = '',
}) => {
  const assets = useParlorAssets();
  const isRed = card?.suit === 'hearts' || card?.suit === 'diamonds';
  const isJoker = card?.suit === 'joker' || card?.rank === 14;

  const interactive = Boolean(onClick) && !disabled;

  return (
    <button
      type="button"
      disabled={!interactive}
      onClick={interactive ? onClick : undefined}
      className={[
        'pc-card',
        `pc-card--${size}`,
        faceDown ? 'pc-card--back' : 'pc-card--front',
        isRed ? 'pc-card--red' : '',
        isJoker ? 'pc-card--joker' : '',
        selected ? 'pc-card--selected' : '',
        playable ? 'pc-card--playable' : '',
        interactive ? 'pc-card--interactive' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {faceDown || !card ? (
        <div
          className="pc-card-back-art"
          style={
            assets.cardBackParlor
              ? { backgroundImage: `url('${assets.cardBackParlor}')` }
              : undefined
          }
        >
          {!assets.cardBackParlor && (
            <div className="pc-card-back-emblem">
              <span>✦</span>
            </div>
          )}
        </div>
      ) : (
        <div className="pc-card-face">
          <div className="pc-card-corner pc-card-corner--tl">
            <span className="pc-card-rank">{rankLabel(card.rank)}</span>
            <span className="pc-card-suit">{SUIT_SYMBOL[card.suit]}</span>
          </div>
          <div className="pc-card-center">
            {isJoker ? '🃏' : SUIT_SYMBOL[card.suit]}
          </div>
          <div className="pc-card-corner pc-card-corner--br">
            <span className="pc-card-rank">{rankLabel(card.rank)}</span>
            <span className="pc-card-suit">{SUIT_SYMBOL[card.suit]}</span>
          </div>
        </div>
      )}
    </button>
  );
};
