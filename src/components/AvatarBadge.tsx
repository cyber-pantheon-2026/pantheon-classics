import React from 'react';
import { AVATAR_MAP } from '../data/avatars';
import { useParlorAssets } from '../systems/assets';
import type { AvatarId, PartySeat } from '../types/classics';

export interface AvatarBadgeProps {
  avatarId: AvatarId;
  size?: 'sm' | 'md' | 'lg';
  active?: boolean;
  isAi?: boolean;
  mood?: PartySeat['mood'];
  label?: string;
  sublabel?: string;
}

const MOOD_ICON: Record<NonNullable<PartySeat['mood']>, string> = {
  neutral: '',
  happy: '✨',
  sweat: '💦',
  smug: '😏',
  shock: '❗',
};

export const AvatarBadge: React.FC<AvatarBadgeProps> = ({
  avatarId,
  size = 'md',
  active = false,
  isAi = false,
  mood = 'neutral',
  label,
  sublabel,
}) => {
  const assets = useParlorAssets();
  const def = AVATAR_MAP[avatarId] ?? AVATAR_MAP.gemini;
  const imgUrl = assets.avatars[avatarId] ?? null;

  return (
    <div
      className={`pc-avatar-pill pc-avatar-pill--${size} ${active ? 'pc-avatar-pill--active' : ''}`}
      style={{ ['--pc-av-color' as string]: def.primaryColor }}
    >
      <div className="pc-avatar-circle" style={{ background: def.badgeBg }}>
        {imgUrl ? (
          <img src={imgUrl} alt={def.id} className="pc-avatar-img" draggable={false} />
        ) : (
          <span className="pc-avatar-emoji" aria-hidden="true">
            {def.emoji}
          </span>
        )}
        {isAi && <span className="pc-avatar-ai-tag">AI</span>}
        {mood !== 'neutral' && (
          <span className="pc-avatar-mood" aria-hidden="true">
            {MOOD_ICON[mood]}
          </span>
        )}
      </div>
      {(label || sublabel) && (
        <div className="pc-avatar-text">
          {label && <div className="pc-avatar-name">{label}</div>}
          {sublabel && <div className="pc-avatar-sub">{sublabel}</div>}
        </div>
      )}
    </div>
  );
};
