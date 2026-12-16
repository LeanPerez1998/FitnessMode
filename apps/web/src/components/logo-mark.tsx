export const BRAND = '#f7931e';

/** Isotipo redibujado sobre el logo original. Sin hooks ni CSS: también lo usa el generador de íconos. */
export const LogoMark = ({ size }: { size: number }) => (
  <svg width={size} height={size} viewBox="338 207 344 344" aria-hidden="true">
    <circle cx="510" cy="379" r="156" fill="none" stroke={BRAND} strokeWidth="29" />
    <path d="M450.5 318A85 85 0 1 0 569.5 318" fill="none" stroke={BRAND} strokeWidth="29" strokeLinecap="round" />
    <path
      fill={BRAND}
      d="M503 250h14l4 7h-22zM498 260h24l4 9h-32zM494 272h32a6 6 0 0 1 0 12h-32a6 6 0 0 1 0-12zM505 284h10v43h-10zM494 327h32a6 6 0 0 1 0 12h-32a6 6 0 0 1 0-12zM494 341h32l-4 9h-24zM499 353h22l-4 7h-14z"
    />
  </svg>
);
