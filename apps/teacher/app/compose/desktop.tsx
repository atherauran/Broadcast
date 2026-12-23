import { useId } from 'react';
import { Volume2 } from 'lucide-react';

const files = [
  ['folder', '教学资料'],
  ['doc', '期中考试答案（绝密）.doc'],
  ['xls', '直升名单_最终版_真的最终版.xls'],
  ['folder', '新建文件夹 (3)'],
  ['bin', '回收站'],
] as const;

// Decorative only. The inline and expanded previews can both be mounted.
export function Desktop({ now }: { now: number }) {
  const id = useId();
  const clock = new Date(now).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
  return <div className="preview-desktop" aria-hidden="true">
    <svg width="0" height="0">
      <defs>
        <linearGradient id={id + 'paper'} x2=".6" y2="1">
          <stop stopColor="white" /><stop offset="1" stopColor="#c1ddfa" />
        </linearGradient>
        <linearGradient id={id + 'gold'} x2=".3" y2="1">
          <stop stopColor="#fffbd1" /><stop offset=".42" stopColor="#ffe384" /><stop offset="1" stopColor="#f9ae30" />
        </linearGradient>
        <g id={id + 'folder'} stroke="#af6b0c" strokeLinejoin="round">
          <path fill="#f4b33f" d="M3 40V8Q3 6 6 6h13l5 5h16v29Z" />
          <path fill="white" d="M7 15h32v19H7z" stroke="#d4af60" />
          <path fill={`url(#${id}gold)`} d="M3 41l4-21h38l-4 21Z" />
          <path stroke="#fff9c0" d="M5 39l3-18h35" fill="none" />
        </g>
        <g id={id + 'page'} stroke="#51779b" strokeLinejoin="round">
          <path fill={`url(#${id}paper)`} d="M10 2h21l10 10v33H10Z" />
          <path fill="#94b7df" d="M31 2v10h10Z" />
        </g>
        <g id={id + 'doc'}>
          <use href={'#' + id + 'page'} />
          <path stroke="#5479ad" strokeWidth="2" d="M16 17h19m-19 5h19m-19 5h19m-19 5h19m-19 5h15" />
          <rect x="2" y="22" width="23" height="21" rx="3" fill="#2253b0" />
          <path d="M6 27l3 11 4-9 4 9 3-11" stroke="white" strokeWidth="2.5" fill="none" />
        </g>
        <g id={id + 'xls'}>
          <use href={'#' + id + 'page'} />
          <path fill="#edfcef" stroke="#409364" d="M14 16h23v24H14Zm0 6h23m-23 6h23m-23 6h23m-8-24v24m-8-24v24" />
          <rect x="1" y="20" width="26" height="23" rx="3" fill="#087344" />
          <path stroke="white" strokeWidth="1.6" strokeLinecap="round" d="M8 24h14m-7 0v4M4 28l7 4m1 6h10m-6-3v3" />
          <path fill="white" d="M10 28h9q8 7 1 7h-7l-3-3Z" />
          <path fill="#75cbe7" d="M17 29h2l3 3h-5Z" />
        </g>
        <g id={id + 'bin'}>
          <path fill={`url(#${id}paper)`} stroke="#5b87ae" d="M6 9h36l-5 32q-13 6-26 0Z" />
          <ellipse cx="24" cy="9" rx="18" ry="5" fill="#7ba3c9" stroke="#ecfaff" strokeWidth="2" />
          <path stroke="#16905c" strokeWidth="3" fill="none" d="M17 26l6-8 5 7m1 1 4 8h-9m-2 0h-7l3-6" />
        </g>
      </defs>
    </svg>
    <div className="desktop-files">
      {files.map(([icon, name]) => <div key={name}>
        <svg viewBox="0 0 48 48"><use href={'#' + id + icon} /></svg>
        {name}
      </div>)}
    </div>
    <div className="desktop-taskbar"><strong>开始</strong><span><Volume2 size={16} />{clock}</span></div>
  </div>;
}
