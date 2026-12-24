import type { BoardTheme } from '@/lib/domain';

// The classroom paints these details around the edge of the window (Backdrop.cs).
const confetti = ['#f472b6', '#fb923c', '#facc15', '#34d399', '#60a5fa', '#a78bfa'];
const bursts = [[960, 94, 72, 16], [787, 39, 33, 12], [76, 476, 55, 14], [1038, 453, 39, 12], [546, 536, 28, 10]];

export function BoardArt({ theme }: { theme: BoardTheme }) {
  if (theme === 'plain') return null;
  return <svg className="theme-art" viewBox="0 0 1093 553" preserveAspectRatio="none" aria-hidden>
    {theme === 'festive' && bursts.map(([x, y, r, rays]) =>
      <g key={x} transform={`translate(${x} ${y}) scale(${r / 50})`} opacity=".34" stroke="#fde68a" strokeWidth="1.6">
        {Array.from({ length: rays }, (_, i) => <path key={i} transform={`rotate(${i * 360 / rays + 11})`} d={`M${i % 2 ? 22 : 15} 0H45M50 0h4`} />)}
      </g>)}
    {theme === 'joyful' && Array.from({ length: 70 }, (_, i) => {
      const edge = i * 23 % 40, along = i * 137;
      const x = i % 4 < 2 ? along % 1093 : i % 4 === 2 ? edge : 1093 - edge;
      const y = i % 4 >= 2 ? along % 553 : i % 4 ? edge : 553 - edge;
      return <rect key={i} transform={`translate(${x} ${y}) rotate(${i * 47})`} width="7" height={i % 3 ? 13 : 7} rx={i % 3 ? 1.5 : 4} fill={confetti[i % 6]} opacity=".55" />;
    })}
    {theme === 'fresh' && <g fill="#059669" opacity=".18">
      <path d="M1081 545l-182-100" stroke="#059669" strokeWidth="2" />
      {Array.from({ length: 6 }, (_, i) => <path key={i} transform={`translate(${1051 - 30 * i} ${528 - 16.6 * i}) rotate(${i % 2 ? 126 : -52})`} d="M0 0Q14 -13 28 0Q14 13 0 0" />)}
    </g>}
    {theme === 'tech' && <g stroke="#38bdf8" fill="none">
      <path opacity=".06" d={Array.from({ length: 27 }, (_, i) => `M${40 * (i + 1)} 0v553M0 ${40 * (i + 1)}h1093`).join('')} />
      <path opacity=".3" strokeWidth="2" d="M973 0V40H893M1033 0V90H943M1069 0V140H1003M110 553V517H190M50 553V473H130" />
      <path opacity=".45" strokeWidth="8" strokeLinecap="round" d="M893 40h0M943 90h0M1003 140h0M190 517h0M130 473h0" />
    </g>}
    {theme === 'safety' && <>
      <path fill="#1f2937" opacity=".82" d={Array.from({ length: 47 }, (_, i) => `M${i * 24} 0h12l-12 12h-12ZM${i * 24} 541h12l-12 12h-12Z`).join('')} />
      <path d="M978 368l88 155H890ZM978 426v48m0 23v1" fill="none" stroke="#b45309" opacity=".1" strokeWidth="13" strokeLinejoin="round" strokeLinecap="round" />
    </>}
  </svg>;
}
