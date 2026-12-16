// components/AppLogo.tsx
'use client';

import React, { useState } from 'react';

interface AppLogoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AppLogoProps['size']>, string> = {
  xs: 'w-7 h-7 rounded-lg',
  sm: 'w-8 h-8 rounded-xl',
  md: 'w-9 h-9 rounded-xl',
  lg: 'w-11 h-11 rounded-2xl',
};

export function AppLogo({ size = 'md', className = '' }: AppLogoProps) {
  const [failed, setFailed] = useState(false);

  return (
    <span
      className={`relative inline-flex items-center justify-center overflow-hidden bg-[#E94E0F] shadow-sm shrink-0 ${SIZE_CLASSES[size]} ${className}`}
    >
      {!failed ? (
        <img
          src="/assets/aistudio/81a5adb22210b056e2d0deeefc9e63e7_f145dbd4.jpg"
          alt="Virtual Class Studio Logo"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <svg
          viewBox="0 0 32 32"
          className="w-5 h-5 text-white"
          fill="currentColor"
          aria-hidden="true"
        >
          <path d="M16 4a12 12 0 1 0 12 12A12 12 0 0 0 16 4Zm0 15.2L12.8 16 16 12.8 19.2 16Z" />
        </svg>
      )}
    </span>
  );
}
