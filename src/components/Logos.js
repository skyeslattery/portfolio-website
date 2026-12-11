import React from 'react';

const ICON_MAP = {
  ramp: (
    <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor" aria-hidden="true">
      <path d="M5 17.5C10.5 17 15.5 12 18 5l2 1.8C17.5 14 12.2 19 6.2 19.5L5 17.5zm6.5 1.5h7.5l-1.6-2.5h-4.5L11.5 19z" />
    </svg>
  ),
  google: (
    <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true">
      <path d="M20 12.2A8 8 0 1 1 17.6 6.4" />
      <path d="M12.5 12H20" />
    </svg>
  ),
  onestream: (
    <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="8" />
      <path d="M6.5 8.5c3.5 0 7.5 7 11 7" />
    </svg>
  ),
  cornell: (
    <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 4h12v8c0 4.5-6 8-6 8s-6-3.5-6-8V4z" />
      <path d="M9.5 9h5M9.5 12.5h5" />
    </svg>
  ),
  eatery: (
    <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
      <path d="M7 4v7a2.5 2.5 0 0 0 5 0V4M9.5 4v16M16.5 4v16M16.5 4c2 2 2 5.5 0 7.5" />
    </svg>
  ),
  score: (
    <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="8" />
      <path d="M8 8c2.5 2.5 2.5 5.5 0 8M16 8c-2.5 2.5-2.5 5.5 0 8" />
    </svg>
  ),
  log: (
    <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="5" width="16" height="4" rx="1" />
      <rect x="4" y="10" width="16" height="4" rx="1" />
      <rect x="4" y="15" width="16" height="4" rx="1" />
    </svg>
  ),
  snail: (
    <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
      <path d="M4 16h12a4 4 0 0 0 4-4v-1" />
      <circle cx="10.5" cy="12" r="4" />
      <circle cx="10.5" cy="12" r="1.4" />
      <path d="M18 10l1.5-3M16.5 10.5L15 7.5" />
    </svg>
  )
};

export function LogoMark({ name }) {
  return ICON_MAP[name] || null;
}
