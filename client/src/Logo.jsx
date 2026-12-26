/** The signal ball: a cricket ball that sends out waves. Its colours never change. The same drawing is in public/icons. */
export default function Logo() {
  return (
    <svg className="logo" viewBox="0 0 62 48" aria-hidden="true">
      <circle cx="22" cy="24" r="20" fill="#ff4438" />
      <g transform="rotate(24 22 24)" stroke="#fff" fill="none" strokeLinecap="round">
        <path d="M19 4.6V43.4M25 4.6V43.4" strokeWidth="2" />
        <path d="M13.5 10h3M13.5 17h3M13.5 24h3M13.5 31h3M13.5 38h3M27.5 10h3M27.5 17h3M27.5 24h3M27.5 31h3M27.5 38h3" strokeWidth="2.6" />
      </g>
      <path d="M40.5 8.5a24.5 24.5 0 0 1 0 31M50 2.5a35 35 0 0 1 0 43" fill="none" stroke="#ffa62b" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}
