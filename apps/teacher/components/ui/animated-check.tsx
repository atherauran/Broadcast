export function AnimatedCheck({ size = 20 }: { size?: number }) {
  return <svg className="animated-check" aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none">
    <circle cx="12" cy="12" r="11" fill="currentColor" />
    <path d="M6.8 12.2 10.4 15.8 17.5 8.5" stroke="white" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" pathLength="1" />
  </svg>;
}
