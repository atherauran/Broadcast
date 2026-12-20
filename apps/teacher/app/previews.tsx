import { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { rpc, supabase } from '@/lib/api';
import { useNow } from '@/lib/clock';
import { isOnline, type Classroom } from '@/lib/domain';

type Versions = Record<string, string | null>;
const format = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
});

export function Previews({ rooms, onBack }: { rooms: Classroom[]; onBack: () => void }) {
  const now = useNow();
  const [versions, setVersions] = useState<Versions>({});
  const [visible, setVisible] = useState(!document.hidden);
  const [failed, setFailed] = useState(false);
  const enabled = rooms.filter(room => room.preview_enabled).map(room => room.id).join(',');
  useEffect(() => {
    const changed = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', changed);
    return () => document.removeEventListener('visibilitychange', changed);
  }, []);
  useEffect(() => {
    if (!visible || !enabled) return;
    let stopped = false;
    let timer: number;
    async function refresh() {
      try {
        const result = await rpc<Versions>('screen_previews');
        if (!stopped) { setVersions(result); setFailed(false); }
      } catch {
        if (!stopped) { setFailed(true); setVersions({}); }
      } finally {
        if (!stopped) timer = window.setTimeout(refresh, 30_000);
      }
    }
    void refresh();
    return () => { stopped = true; clearTimeout(timer); };
  }, [visible, enabled]);

  return <section className="section devices-panel preview-page">
    <Button variant="ghost" className="back-button" onClick={onBack}><ArrowLeft size={18} />返回广播</Button>
    <div className="section-heading"><h1>屏幕预览</h1></div>
    {failed && <p role="alert">刷新失败，稍后自动重试</p>}
    {!rooms.length && <p>暂无可查看的教室</p>}
    {Object.entries({ '8': '八年级', '9': '九年级', Test: '测试班' }).map(([id, label]) => {
      const group = rooms.filter(room => room.id.split('-')[0] === id);
      return group.length > 0 && <section key={id}>
        <h2>{label}</h2>
        <div className="preview-grid">{group.map(room => {
          const online = isOnline(room, now);
          const version = versions[room.id];
          return <article key={room.id}>
            <header><strong>{room.id}</strong><span className={online ? 'text-green-800' : 'muted'}>{!room.device_id ? '未绑定' : online ? '在线' : '离线'}</span></header>
            <div className="preview-image">{!room.preview_enabled ? '预览已关闭' : version
              ? <Snapshot id={room.id} version={version} visible={visible} versions={versions} />
              : version === null ? '等待课间截图' : failed ? '暂时无法查看' : '暂无截图'}</div>
          </article>;
        })}</div>
      </section>;
    })}
  </section>;
}

function Snapshot({ id, version, visible, versions }: { id: string; version: string; visible: boolean; versions: Versions }) {
  const [image, setImage] = useState<{ url: string; version: string }>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!visible || image?.version === version) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const { data, error } = await supabase!.storage.from('screen-previews')
          .download(id + '.jpg', { cacheNonce: version }, { signal, cache: 'no-store' });
        if (error) throw error;
        if (!signal.aborted) {
          setImage({ url: URL.createObjectURL(data), version });
          setFailed(false);
        }
      } catch { if (!signal.aborted) setFailed(true); }
    }
    void load();
    return () => controller.abort();
  }, [visible, id, version, image, versions]);
  useEffect(() => () => { if (image) URL.revokeObjectURL(image.url); }, [image]);
  if (failed) return <>图片加载失败</>;
  if (!image) return <>加载中…</>;
  const updated = <time dateTime={image.version}>更新于 {format.format(new Date(image.version))}</time>;
  return <>
    <Dialog>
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
    </Dialog>
    {updated}
  </>;
}
