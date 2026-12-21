// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { Previews } from '../app/previews';

const { rpc, download } = vi.hoisted(() => ({ rpc: vi.fn(), download: vi.fn() }));
vi.mock('@/lib/api', () => ({ rpc, supabase: { storage: { from: () => ({ download }) } } }));

it('downloads only changed previews while the page is visible and releases images on exit', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const revoke = vi.fn();
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:preview', revokeObjectURL: revoke });
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  const root = createRoot(document.createElement('div'));
  const tick = () => act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
  const visibility = (value: boolean) => act(async () => {
    hidden.mockReturnValue(value);
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const room = { id: '8-1', device_id: 'one', device_name: null, last_seen_at: null, connected: false, preview_enabled: true };
  rpc.mockResolvedValue({ '8-1': '2026-12-18T01:10:00Z' });
  download.mockResolvedValue({ data: new Blob() });
  try {
    await act(async () => root.render(createElement(Previews, { rooms: [room], onBack: vi.fn() })));
    await tick();
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(download).toHaveBeenCalledTimes(1);
    await visibility(true);
    await tick();
    expect(rpc).toHaveBeenCalledTimes(2);
    rpc.mockResolvedValue({ '8-1': '2026-12-18T01:12:00Z' });
    await visibility(false);
    expect(download).toHaveBeenCalledTimes(2);
    await act(async () => root.render(null));
    await tick();
    expect(rpc).toHaveBeenCalledTimes(3);
    expect(revoke).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
