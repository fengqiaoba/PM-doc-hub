import React from 'react';
import { Folder } from 'lucide-react';
import { darkenHex, isHexColor, isVeryLightHex, lightenHex } from '../lib/color-utils';

interface GroupFolderIconProps {
  color?: string | null;
  size?: number;
  className?: string;
}

export function GroupFolderIcon({ color, size = 16, className = '' }: GroupFolderIconProps) {
  const normalized = color && isHexColor(color) ? color.trim().toUpperCase() : null;

  if (!normalized) {
    return (
      <Folder
        size={size}
        aria-hidden="true"
        className={`shrink-0 text-[#57534e] ${className}`}
      />
    );
  }

  const tabFill = darkenHex(normalized, 0.16);
  const rimStroke = lightenHex(normalized, 0.28);
  const lightOutline = isVeryLightHex(normalized);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <path
        d="M2.2 5.4C2.2 4.3 3.1 3.4 4.2 3.4H7.65C8.26 3.4 8.83 3.68 9.21 4.16L10.18 5.4H15.8C16.9 5.4 17.8 6.3 17.8 7.4V9H2.2V5.4Z"
        fill={tabFill}
        stroke={lightOutline ? 'rgba(28, 25, 23, 0.28)' : undefined}
        strokeWidth={lightOutline ? 0.9 : undefined}
      />
      <rect
        x="2"
        y="6.7"
        width="16"
        height="10.1"
        rx="2.3"
        fill={normalized}
        stroke={lightOutline ? 'rgba(28, 25, 23, 0.28)' : undefined}
        strokeWidth={lightOutline ? 0.9 : undefined}
      />
      {!lightOutline && (
        <path
          d="M4.2 7.55H15.8"
          stroke={rimStroke}
          strokeOpacity="0.55"
          strokeWidth="0.9"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}
