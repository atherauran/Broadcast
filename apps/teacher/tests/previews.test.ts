// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { Previews } from '../app/previews';

const { rpc, download } = vi.hoisted(() => ({ rpc: vi.fn(), download: vi.fn() }));
vi.mock('@/lib/api', () => ({ rpc, supabase: { storage: { from: () => ({ download }) } } }));

it('downloads changed screenshots for the selected class only, while the page is visible', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const revoke = vi.fn();
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:preview', revokeObjectURL: revoke });
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  const host = document.createElement('div');
  const root = createRoot(host);
  const tick = () => act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
  const select = (id: string) => act(async () => {
    [...host.querySelectorAll('button')].find(button => button.textContent === id)!.click();
  });
  const visibility = (value: boolean) => act(async () => {
    hidden.mockReturnValue(value);
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const room = { id: '8-1', device_id: 'one', device_name: null, last_seen_at: null, connected: false, preview_enabled: true };
  const rooms = [room, { ...room, id: '9-1' }, { ...room, id: '8-2', preview_enabled: false }];
  const version = '2026-12-18T01:10:00Z';
  rpc.mockResolvedValue({ '8-1': version, '9-1': version });
  download.mockResolvedValue({ data: new Blob() });
  try {
    await act(async () => root.render(createElement(Previews, { rooms, onBack: vi.fn() })));
    await tick();
    expect(rpc).not.toHaveBeenCalled();

    await select('8-1');
    await tick();
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(download.mock.calls.map(([path]) => path)).toEqual(['8-1.jpg']);
    await visibility(true);
    await tick();
    expect(rpc).toHaveBeenCalledTimes(2);

    rpc.mockResolvedValue({ '8-1': '2026-12-18T01:12:00Z', '9-1': version });
    await visibility(false);
    await select('9-1');
    expect(download.mock.calls.map(([path]) => path)).toEqual(['8-1.jpg', '8-1.jpg', '9-1.jpg']);
    expect([...host.querySelectorAll('img')].map(image => image.alt)).toEqual(['9-1 教室屏幕']);

    await select('8-2');
    await tick();
    expect(host.textContent).toContain('预览已关闭');
    expect(host.querySelector('img')).toBeNull();
    expect(rpc).toHaveBeenCalledTimes(4);
    expect(revoke).toHaveBeenCalledTimes(3);
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
