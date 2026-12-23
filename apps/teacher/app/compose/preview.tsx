import { Desktop } from './desktop';
import bliss from './bliss.webp';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { EMOTIONS, VOICES, boardEntries, daysUntil, remaining, todayAt, type Kind } from '@/lib/domain';
import type { Drafts } from './drafts';
import { ThemeArt } from './forms';

const colors = { normal: '#fff', happy: '#60a5fa', sad: '#fde047', angry: '#f87171', warning: '#fb923c' };
const paper = { yellow: '#fff1a8', blue: '#d3e5ff', green: '#d2f0dc', pink: '#ffd9e6' };

// Match the classroom's font fitting at a fixed reference resolution, then scale the whole scene.
function Fit({ max, min, scale = 1, children }: { max: number; min: number; scale?: number; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current!;
    function fit() {
      if (!el.clientWidth) return;
      let low = min, high = max;
      while (high - low > .5) {
        const size = (low + high) / 2;
        el.style.fontSize = size + 'px';
        if (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth) high = size;
        else low = size;
      }
      el.style.fontSize = low * scale + 'px';
    }
    fit();
    // Refit when the desktop preview becomes visible after a narrow layout.
    if (!window.ResizeObserver) return;
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [children, max, min, scale]);
  return <div className="fit-copy" ref={box}><div>{children}</div></div>;
}

function DurationDigits({ minutes, now }: { minutes: number; now: number }) {
  const [start] = useState(now);
  return Number.isFinite(minutes) ? remaining(minutes * 60000 - (now - start)) : '--:--';
}

export function DraftPreview({ kind, drafts, sender, now }: { kind: Kind; drafts: Drafts; sender: string; now: number }) {
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!window.ResizeObserver) return;
    const el = frame.current!;
    const resize = () => el.style.setProperty('--scale', String(el.clientWidth / 1280));
    const observer = new ResizeObserver(resize);
    resize();
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const { alert, banner, note, board, countdown: timer } = drafts;
  const emotion = kind === 'banner' ? banner.emotion : alert.emotion;
  const emoji = EMOTIONS.find(item => item.id === emotion)?.emoji;
  const entries = boardEntries(board.entries);
  const days = timer.mode === 'days';
  const until = todayAt(now, timer.until);
  const digits = days ? (timer.date ? daysUntil(timer.date, now) + ' 天' : '— 天')
    : timer.mode === 'duration' ? <DurationDigits key={timer.minutes} minutes={timer.minutes} now={now} />
    : Number.isFinite(until) ? remaining(until - now) : '--:--';
  return <>
    <div className="draft-frame" ref={frame}>
      <div key={kind} className="draft-scene" style={{ backgroundImage: `url(${bliss})` }}>
        {(kind === 'banner' || kind === 'note' || (kind === 'countdown' && (days || !timer.fullscreen))) && <Desktop now={now} />}
        {kind === 'alert' && <div className="scene-alert" style={{ color: colors[emotion] }}>
          <div className="scene-author">{sender} 发布</div>
          {emoji && <div className="scene-emoji">{emoji}</div>}
          <Fit min={12} max={150} scale={.85}>{alert.body.trim() || <span className="scene-placeholder">广播内容将在这里显示</span>}</Fit>
          {!alert.autoClose && <span className="scene-close">关闭</span>}
        </div>}
        {kind === 'banner' && <div className={'scene-banner ' + banner.position} style={{ color: colors[emotion] }}>
          {emoji && <span>{emoji}</span>}
          <Fit min={14} max={44}>{banner.body || '横幅内容将在这里显示'}</Fit>
          <span className="scene-author">{sender}</span>
        </div>}
        {kind === 'board' && <div className={'scene-board theme-' + board.theme}>
          <ThemeArt theme={board.theme} />
          <Fit min={14} max={40}>
            <strong>{board.title.trim() || '公告'}</strong>
            {entries.map((entry, index) => <div key={index}>{index + 1}. {entry}</div>)}
            <small>{sender}　{board.endAt ? board.endAt.replace('T', ' ') : '当天结束'}</small>
          </Fit>
          {board.flag && <span className="scene-close">升旗</span>}
        </div>}
        {kind === 'note' && <div className="scene-note" style={{ background: paper[note.color], fontSize: note.fontSize }}>
          {note.text.trim() || '便签内容'}<small>— {sender}</small>
        </div>}
        {kind === 'countdown' && <div className={'scene-timer ' + (days ? 'days' : timer.fullscreen ? 'full' : 'corner')}>
          {timer.label.trim()}<strong className={timer.mode === 'duration' ? (timer.minutes >= 60 ? 'hours' : '') : !days && until - now >= 3600000 ? 'hours' : ''}>{digits}</strong>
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
