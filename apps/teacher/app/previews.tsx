import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { rpc, supabase } from '@/lib/api';
import { useNow } from '@/lib/clock';
import { isOnline, type Classroom } from '@/lib/domain';

const grades = { '8': '八年级', '9': '九年级', Test: '测试班' };
const format = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
});

export function Previews({ rooms, initialRoom = '', onBack }: { rooms: Classroom[]; initialRoom?: string; onBack: () => void }) {
  const [selected, setSelected] = useState(initialRoom);
  const room = rooms.find(room => room.id === selected);

  return <section className="section devices-panel preview-page">
    <Button variant="ghost" className="back-button" onClick={onBack}><ArrowLeft size={18} />返回广播</Button>
    <div className="section-heading"><h1>屏幕预览</h1></div>
    {!rooms.length && <p>暂无可查看的教室</p>}
    {Object.entries(grades).map(([grade, label]) => {
      const group = rooms.filter(room => room.id.split('-')[0] === grade);
      return group.length > 0 && <fieldset className="preview-options" key={grade}>
        <legend>{label}</legend>
        <div className="choice-row">{group.map(({ id }) =>
          <button key={id} type="button" className={selected === id ? 'active' : ''} aria-pressed={selected === id} onClick={() => setSelected(id)}>{id}</button>
        )}</div>
      </fieldset>;
    })}
    {room && <ClassPreview key={room.id} room={room} />}
  </section>;
}

function ClassPreview({ room }: { room: Classroom }) {
  return <article className="preview-card" aria-label={`${room.id} 教室屏幕`}>
    {room.preview_enabled ? <Snapshot room={room} /> : <>
      <div className="preview-image">预览已关闭</div>
      <PreviewFooter room={room} />
    </>}
  </article>;
}

function PreviewFooter({ room, updated }: { room: Classroom; updated?: ReactNode }) {
  const online = isOnline(room, useNow());
  return <footer className="preview-meta">
    {updated}
    <span className={online ? 'text-green-800' : ''}>{!room.device_id ? '未绑定' : online ? '在线' : '离线'}</span>
  </footer>;
}

function Snapshot({ room }: { room: Classroom }) {
  const { id } = room;
  const lastVersion = useRef<string | null>(null);
  const [image, setImage] = useState<{ url: string; version: string } | null>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let timer: number;
    let request: AbortController;
    async function refresh() {
      request = new AbortController();
      const { signal } = request;
      try {
        const versions = await rpc<Record<string, string | null>>('screen_previews');
        if (signal.aborted) return;
        const version = versions[id] ?? null;
        if (!version) setImage(null);
        else if (version !== lastVersion.current) {
          const { data, error } = await supabase!.storage.from('screen-previews')
            .download(id + '.jpg', { cacheNonce: version }, { signal, cache: 'no-store' });
          if (signal.aborted) return;
          if (error) throw error;
          setImage({ url: URL.createObjectURL(data), version });
        }
        lastVersion.current = version;
        setFailed(false);
      } catch {
        if (!signal.aborted) setFailed(true);
      } finally {
        if (!signal.aborted) timer = window.setTimeout(refresh, 30_000);
      }
    }
    function stop() { clearTimeout(timer); request?.abort(); }
    function updateVisibility() {
      stop();
      if (!document.hidden) void refresh();
    }
    document.addEventListener('visibilitychange', updateVisibility);
    updateVisibility();
    return () => { document.removeEventListener('visibilitychange', updateVisibility); stop(); };
  }, [id]);
  useEffect(() => () => { if (image) URL.revokeObjectURL(image.url); }, [image]);

  const updated = image && <time dateTime={image.version}>更新于 {format.format(new Date(image.version))}</time>;
  return <>
    <div className="preview-image">
      {image ? <Dialog>
        <DialogTrigger className="preview-zoom" aria-label={`放大查看 ${id} 教室屏幕`}>
          <img src={image.url} alt={id + ' 教室屏幕'} />
        </DialogTrigger>
        <DialogContent className="gap-2 overflow-hidden p-0 sm:max-w-[min(1100px,calc(100%-2rem))]">
          <div className="flex flex-wrap items-center gap-x-4 px-4 pt-3 pr-12">
            <DialogTitle>{id} 教室屏幕</DialogTitle>
            <DialogDescription>{updated}</DialogDescription>
          </div>
          <img className="w-full max-h-[calc(100dvh-8rem)] object-contain" src={image.url} alt={id + ' 教室屏幕'} />
        </DialogContent>
      </Dialog> : <output>{failed ? '刷新失败，稍后自动重试' : image === null ? '等待课间截图' : '正在加载…'}</output>}
    </div>
    <PreviewFooter room={room} updated={updated} />
  </>;
}
