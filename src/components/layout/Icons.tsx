import React from 'react';

export const IconCam: React.FC = () => (
  <svg width="34" height="30" viewBox="0 0 34 30" aria-hidden="true">
    <rect x="2" y="8" width="30" height="20" rx="3" fill="#333" />
    <rect x="11" y="4" width="12" height="6" rx="1.5" fill="#333" />
    <circle cx="17" cy="18" r="7" fill="#fff" />
    <circle cx="17" cy="18" r="4.5" fill="#555" />
    <circle cx="27" cy="12" r="1.6" fill="#e33" />
  </svg>
);

export const IconSave: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true">
    <path d="M1 1h11l3 3v11H1z" fill="#3b6fb6" />
    <rect x="4" y="1" width="7" height="5" fill="#fff" />
    <rect x="3.5" y="9" width="9" height="5" fill="#e8eef7" />
  </svg>
);

export const IconClose: React.FC = () => (
  <svg width="20" height="18" viewBox="0 0 20 16" aria-hidden="true">
    <path d="M1 3h6l2 2h10v10H1z" fill="#ecc94b" stroke="#8a6d0b" />
    <path d="M13 1l3 3m0-3l-3 3" stroke="#1d5fbf" strokeWidth="1.6" />
  </svg>
);

export const IconDoc: React.FC = () => (
  <svg width="14" height="16" viewBox="0 0 14 16" aria-hidden="true">
    <path d="M1 1h8l4 4v10H1z" fill="#fff" stroke="#222" />
    <path d="M9 1v4h4" fill="none" stroke="#222" />
  </svg>
);

export const IconDel: React.FC = () => (
  <svg width="22" height="16" viewBox="0 0 22 16" aria-hidden="true">
    <rect x="1" y="2" width="15" height="10" fill="#dfe8ff" stroke="#1d3d8f" />
    <path d="M3 5h11M3 8h11" stroke="#1d3d8f" />
    <path d="M14 8l7 7m0-7l-7 7" stroke="#e00" strokeWidth="2" />
  </svg>
);

export const IconPrn: React.FC = () => (
  <svg width="18" height="16" viewBox="0 0 18 16" aria-hidden="true">
    <rect x="4" y="1" width="10" height="5" fill="#fff" stroke="#222" />
    <rect x="1" y="6" width="16" height="6" rx="1" fill="#555" stroke="#222" />
    <rect x="4" y="10" width="10" height="5" fill="#fff" stroke="#222" />
  </svg>
);

export const IconExit: React.FC = () => (
  <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true">
    <rect x="2" y="2" width="36" height="36" fill="#3a9bd5" stroke="#1d4f73" />
    <rect x="18" y="6" width="14" height="28" fill="#e8f4fc" stroke="#1d4f73" />
    <path d="M6 20h14m-5-5l5 5-5 5" stroke="#fff" strokeWidth="3" fill="none" />
  </svg>
);

export const IconSvg: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
);
