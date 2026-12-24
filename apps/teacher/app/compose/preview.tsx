import { Desktop } from './desktop';
import bliss from './bliss.webp';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { EMOTIONS, VOICES, boardEntries, daysUntil, endOfDay, localDate, remaining, todayAt, type Kind } from '@/lib/domain';
import type { Drafts } from './drafts';
import { BoardArt } from './board-art';

const colors = { normal: '#fff', happy: '#60a5fa', sad: '#fde047', angry: '#f87171', warning: '#fb923c' };
const paper = { yellow: '#fff1a8', blue: '#d3e5ff', green: '#d2f0dc', pink: '#ffd9e6' };

// Match the classroom's font fitting at a fixed reference resolution, then scale the whole scene.
function Fit({ max, min, scale = 1, board = false, children }: { max: number; min: number; scale?: number; board?: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current!;
    function fit() {
      if (!el.clientWidth) return;
      // BoardWindow keeps each entry intact and adds a column only for a >5% size gain.
      const columns = board ? Math.min(el.childElementCount, Math.floor((el.clientWidth + 56) / 376)) : 1;
      let best = 0, count = 1;
      for (let n = 1; n <= columns; n++) {
        if (board) el.style.columnCount = String(n);
        const fits = (size: number) => {
          el.style.fontSize = size + 'px';
          return el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth;
        };
        if (!fits(min)) continue;
        let low = min, high = max;
        while (high - low > .5) {
          const size = (low + high) / 2;
          if (fits(size)) low = size; else high = size;
        }
        if (low > best * 1.05) { best = low; count = n; }
        if (best * 1.05 >= max) break;
      }
      if (board) el.style.columnCount = best ? String(count) : 'auto';
      el.style.fontSize = (best || min) * scale + 'px';
    }
    fit();
    // Refit when the desktop preview becomes visible after a narrow layout.
    if (!window.ResizeObserver) return;
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [children, max, min, scale, board]);
  return board ? <div className="board-columns" ref={box}>{children}</div> : <div className="fit-copy" ref={box}><div>{children}</div></div>;
}

export function DraftPreview({ kind, drafts, sender, now }: { kind: Kind; drafts: Drafts; sender: string; now: number }) {
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!window.ResizeObserver) return;
    const el = frame.current!;
    const resize = () => {
      if (el.clientWidth) el.style.setProperty('--scale', String(el.clientWidth / el.firstElementChild!.clientWidth));
    };
    const observer = new ResizeObserver(resize);
    resize();
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const { alert, banner, note, board, countdown: timer } = drafts;
  const emotion = kind === 'banner' ? banner.emotion : alert.emotion;
  const emoji = EMOTIONS.find(item => item.id === emotion)?.emoji;
  const days = timer.mode === 'days';
  const until = todayAt(now, timer.until);
  const left = timer.date ? daysUntil(timer.date, now) : null;
  const digits = timer.mode === 'duration' ? (Number.isFinite(timer.minutes) ? remaining(timer.minutes * 60000) : '--:--')
    : Number.isFinite(until) ? remaining(until - now) : '--:--';
  return <>
    <div className="draft-frame" ref={frame}>
      <div key={kind} className="draft-scene" style={{ backgroundImage: `url(${bliss})` }}>
        {(kind === 'board' || kind === 'banner' || kind === 'note' || (kind === 'countdown' && (days || !timer.fullscreen))) && <Desktop now={now} />}
        {kind === 'alert' && <div className="scene-alert" style={{ color: colors[emotion] }}>
          <div className="scene-author">{sender} 发布</div>
          <Fit min={12} max={150} scale={.85}>
            {emoji && <div className="scene-emoji">{emoji}</div>}
            {alert.body.trim() || <span className="scene-placeholder">广播内容将在这里显示</span>}
          </Fit>
          {!alert.autoClose && <span className="scene-close">关闭</span>}
        </div>}
        {kind === 'banner' && <div className={'scene-banner ' + banner.position} style={{ color: colors[emotion] }}>
          {emoji && <span>{emoji}</span>}
          <Fit min={14} max={44}>{banner.body || '横幅内容将在这里显示'}</Fit>
          <span className="scene-author">{sender}</span>
        </div>}
        {kind === 'board' && <BoardPreview board={board} sender={sender} now={now} />}
        {kind === 'note' && <div className="scene-note" style={{ background: paper[note.color], fontSize: note.fontSize }}>
          <div>{note.text.trim() || '便签内容'}</div><small>— {sender}</small>
        </div>}
        {kind === 'countdown' && <div className={'scene-timer ' + (days ? 'days' : timer.fullscreen ? 'full' : 'corner')}>
          {timer.label.trim() && <span>{timer.label.trim()}</span>}
          {days ? <strong>{left !== null && left <= 0 ? '今天' : <>{left ?? '—'}<small> 天</small></>}</strong> : <>
            <Fit min={16} max={timer.fullscreen ? 600 : 64}><strong className={digits === '00:00' ? 'expired' : ''}>{digits}</strong></Fit>
            {timer.fullscreen && <span className="scene-shrink">缩小</span>}
          </>}
        </div>}
      </div>
    </div>
    {kind === 'countdown' && timer.mode === 'duration' && Number.isFinite(timer.minutes) &&
      <div className="preview-caption">发送后从 {timer.minutes} 分钟开始倒计时</div>}
    {kind === 'alert' && <div className="preview-caption">
      <span>{alert.repeatCount ? VOICES.find(v => v.id === alert.voiceType)?.name + ' 朗读 ' + alert.repeatCount + ' 遍' : '仅显示文字'}</span>
      <span>{alert.autoClose ? '自动关闭' : '手动关闭'}</span>
    </div>}
  </>;
}

function BoardPreview({ board, sender, now }: { board: Drafts['board']; sender: string; now: number }) {
  const entries = boardEntries(board.entries);
  if (!entries.length) entries.push('');
  const start = board.publishAt ? Date.parse(board.publishAt) : now;
  const end = board.endAt || endOfDay(start);
  const date = new Date(end);
  const untilDate = localDate(start) === end.slice(0, 10) ? '' : `${date.getMonth() + 1}月${date.getDate()}日 `;

  return <div className="board-window">
    <div className="board-titlebar" aria-hidden>公告<span>─　　 □　　 ×</span></div>
    <div className={'scene-board theme-' + board.theme}>
      <BoardArt theme={board.theme} />
      <Fit board min={14} max={40}>
        {entries.map((entry, i) => <div className="board-block" key={i}>
          {i === 0 && <strong>{board.title.trim() || '公告'}</strong>}
          {entry && <div className="board-line"><span>{i + 1}.</span>{entry}</div>}
          {i === entries.length - 1 && <small>{sender} · 至 {untilDate}{end.slice(11, 16)}</small>}
        </div>)}
      </Fit>
      {board.flag && <div className="board-flag"><svg width="33" height="22" viewBox="0 0 30 20" aria-hidden>
        <rect width="30" height="20" fill="currentColor" />
        {[[5,5,3,0], [10,2,1,-120], [12,4,1,-98], [12,7,1,-74], [10,9,1,-51]].map(([x,y,r,a]) =>
          <path key={y} fill="#ffde00" transform={`translate(${x} ${y}) rotate(${a}) scale(${r})`} d="M0 -1 .59 .81 -.95 -.31 .95 -.31 -.59 .81Z" />)}
      </svg>升国旗</div>}
    </div>
  </div>;
}
