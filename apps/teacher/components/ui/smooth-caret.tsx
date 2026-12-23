import { useEffect, useRef, type ReactElement } from 'react';

// Normalized logistic curve sampled from -5 to 5.
const glide = 'linear(0, .011, .041, .114, .266, .5, .734, .886, .959, .989, 1)';

export function SmoothCaret({ children }: { children: ReactElement }) {
  const container = useRef<HTMLDivElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const caret = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!window.ResizeObserver || !CSS.supports('animation-timing-function', glide)) return;
    const field = container.current!.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')!;
    const single = field instanceof HTMLInputElement;
    const copy = mirror.current!, bar = caret.current!;
    const reduced = matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)');
    let composing = false;
    let blink: Animation | undefined;
    let lastEdit = -Infinity;
    let lastLine = 0;
    let lastTarget = '';
    function hide() {
      field.style.removeProperty('caret-color');
      bar.hidden = true;
      blink?.cancel();
      lastEdit = -Infinity;
    }
    function update(event?: Event) {
      const editing = event instanceof Event && event.type === 'input';
      if (document.activeElement !== field || composing || reduced.matches || field.selectionStart !== field.selectionEnd) {
        hide();
        return;
      }
      // Keep the entire line for wrapping. A final zero-width space gives empty lines a measurable box.
      const style = getComputedStyle(field);
      copy.style.font = style.font;
      copy.style.lineHeight = style.lineHeight;
      copy.style.letterSpacing = style.letterSpacing;
      copy.style.padding = style.padding;
      copy.style.whiteSpace = single ? 'pre' : 'pre-wrap';
      copy.style.width = field.clientWidth + 'px';
      const text = field.value + '\u200b';
      if (copy.textContent !== text) copy.textContent = text;
      const range = document.createRange();
      range.setStart(copy.firstChild!, field.selectionStart ?? 0);
      range.collapse(true);
      const rect = range.getBoundingClientRect();
      if (!rect.height) return hide();
      const origin = copy.getBoundingClientRect();
      // A single-line input scrolls its inner editor before scrollLeft settles.
      const position = rect.left - origin.left + parseFloat(style.borderLeftWidth) - field.scrollLeft;
      const x = single ? Math.max(parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft),
        Math.min(position, field.offsetWidth - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight))) : position;
      const y = single ? (field.offsetHeight - rect.height) / 2 : rect.top - origin.top + field.clientTop - field.scrollTop;
      const target = `translate(${x}px, ${y}px)`;
      if (!bar.hidden && lastTarget === target && bar.style.height === rect.height + 'px') return;
      lastTarget = target;
      // As in VS Code, let CSS retarget an in-flight transition from its current position.
      // Shorten it continuously as typing speeds up. Never sweep across the field on a line wrap.
      const now = performance.now();
      const duration = Math.max(36, Math.min(64, (now - lastEdit) * .75));
      const jump = bar.hidden || event?.type === 'scroll' || (editing && Math.abs(y - lastLine) > 2);
      if (editing) lastEdit = now;
      lastLine = y;
      bar.style.transition = jump ? 'none' : editing
        ? `transform ${duration}ms cubic-bezier(.15,.65,.3,1)`
        : `transform 80ms ${glide}`;
      bar.hidden = false;
      bar.style.height = rect.height + 'px';
      bar.style.transform = target;
      field.style.caretColor = 'transparent';
      if (!blink) {
        blink = bar.animate([{ opacity: 1 }, { opacity: 0 }, { opacity: 1 }], { delay: 500, duration: 1100, iterations: Infinity });
      } else {
        blink.currentTime = 0;
        blink.play();
      }
    }
    let frame = 0;
    function afterEdit() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => update());
    }
    function start() { composing = true; hide(); }
    function end() { composing = false; update(); }
    const observer = new ResizeObserver(() => update());
    observer.observe(field);
    if (single) field.addEventListener('input', afterEdit);
    const events = ['focus', 'blur', 'input', 'selectionchange', 'scroll', 'keyup', 'click'];
    events.forEach(event => field.addEventListener(event, update));
    field.addEventListener('compositionstart', start);
    field.addEventListener('compositionend', end);
    reduced.addEventListener('change', update);
    return () => {
      blink?.cancel();
      observer.disconnect();
      cancelAnimationFrame(frame);
      field.removeEventListener('input', afterEdit);
      events.forEach(event => field.removeEventListener(event, update));
      field.removeEventListener('compositionstart', start);
      field.removeEventListener('compositionend', end);
      reduced.removeEventListener('change', update);
    };
  }, []);

  return <div ref={container} className="smooth-field">
    {children}
    <div className="caret-layer" aria-hidden="true">
      <div ref={mirror} className="caret-copy" />
      <span ref={caret} className="smooth-caret" hidden />
    </div>
  </div>;
}
