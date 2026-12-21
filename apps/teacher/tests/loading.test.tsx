// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { DEFAULT_BELLS, SUBJECTS } from '../lib/domain';

const mock = vi.hoisted(() => ({
  restore: vi.fn(),
  schedule: vi.fn(),
  rooms: vi.fn(),
  overview: vi.fn(),
  birthdays: vi.fn(),
  files: vi.fn(),
  handlers: new Map<string, (payload: unknown) => void>(),
  autoSubscribe: true,
  subscription: null as null | ((status: string) => void),
}));
vi.mock('@/lib/api', async importOriginal => {
  const original = await importOriginal<typeof import('../lib/api')>();
  const channel = {
    on(_kind: string, filter: { table: string }, callback: (payload: unknown) => void) { mock.handlers.set(filter.table, callback); return this; },
    subscribe(callback: (status: string) => void) { mock.subscription = callback; if (mock.autoSubscribe) callback('SUBSCRIBED'); return this; },
  };
  const session = { user: { id: 'teacher', email: 'teacher@example.com', app_metadata: { role: 'admin' } } };
  return {
    ...original,
    configured: true,
    supabase: {
      auth: {
        getSession: async () => { await mock.restore(); return { data: { session }, error: null }; },
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      },
      channel: () => channel,
      removeChannel: async () => {},
    },
    rpc: async () => null,
    getClassrooms: mock.rooms,
    getHistory: async () => [], getFileHistory: mock.files,
    getOverview: mock.overview,
    getStartup: async () => ({ ...await mock.rooms(), schedules: await mock.schedule(), bells: DEFAULT_BELLS }),
    getBoardDrafts: async () => [], getBirthdays: mock.birthdays, getFeedback: async () => [],
    getSubjects: async () => SUBJECTS,
  };
});
import App from '../app/page';

it('offers a retry for slow login recovery and opens the composer once the initial data is ready', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  let restore!: () => void;
  mock.restore.mockReturnValueOnce(new Promise<void>(resolve => { restore = resolve; }));
  localStorage.setItem('broadcast-teacher-session-v2', '王老师');
  let finish!: (value: []) => void;
  mock.schedule.mockReturnValue(new Promise<[]>(resolve => { finish = resolve; }));
  mock.birthdays.mockResolvedValue([]);
  mock.overview.mockResolvedValue({ server_now: new Date().toISOString(), items: [] });
  mock.files.mockResolvedValue([]);
  mock.rooms.mockResolvedValue({ server_now: new Date().toISOString(), classrooms: [
    { id: '8-1', device_id: 'device', device_name: null, connected: false, last_seen_at: null },
  ] });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<App />));
    expect(host.textContent).toContain('正在恢复登录');
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(host.textContent).toContain('暂时无法恢复登录');
    expect(host.querySelector('button')?.textContent).toBe('重试');
    await act(async () => restore());
    expect(host.textContent).toContain('正在加载');
    expect(host.querySelector('textarea')).toBeNull();
    await act(async () => mock.handlers.get('devices')!({ eventType: 'UPDATE', new: {
      id: 'device', name: 'PC', connected: true, last_seen_at: new Date().toISOString(),
    } }));
    mock.rooms.mockResolvedValue({ server_now: new Date().toISOString(), classrooms: [
      { id: '8-1', device_id: 'device', device_name: 'PC', connected: true, last_seen_at: new Date().toISOString() },
    ] });
    await act(async () => finish([]));
    expect(host.querySelector('textarea')).not.toBeNull();
    expect(host.querySelector('.class-status')?.textContent).toContain('在线');
    expect(mock.rooms).toHaveBeenCalledOnce();
    expect(mock.schedule).toHaveBeenCalledOnce();
    expect(mock.files).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    localStorage.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it('opens the composer while unrelated data is loading', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  localStorage.setItem('broadcast-teacher-session-v2', '王老师');
  mock.rooms.mockClear(); mock.schedule.mockReset(); mock.files.mockClear();
  mock.schedule.mockResolvedValue([]);
  let finish!: (value: []) => void;
  mock.birthdays.mockReturnValue(new Promise<[]>(resolve => { finish = resolve; }));
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<App />));
    expect(host.querySelector('textarea')).not.toBeNull();
    const tab = [...host.querySelectorAll('button')].find(button => button.textContent?.includes('班务'))!;
    await act(async () => tab.click());
    expect(host.textContent).toContain('正在加载班务');
    await act(async () => finish([]));
    expect(host.textContent).not.toContain('正在加载班务');
    expect(mock.files).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    host.remove(); localStorage.clear(); vi.unstubAllGlobals();
  }
});

it('receives device updates while the display overview is still loading', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  localStorage.setItem('broadcast-teacher-session-v2', '王老师');
  mock.schedule.mockResolvedValue([]); mock.birthdays.mockResolvedValue([]);
  let finish!: (value: { server_now: string; items: [] }) => void;
  mock.overview.mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const host = document.createElement('div'); document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<App />));
    expect(host.querySelector('textarea')).not.toBeNull();
    await act(async () => mock.handlers.get('devices')!({ eventType: 'UPDATE', new: {
      id: 'device', name: 'PC', connected: false, last_seen_at: new Date().toISOString(),
    } }));
    expect(host.querySelector('.class-status')?.textContent).toBe('离线');
    const screen = [...host.querySelectorAll('button')].find(button => button.textContent?.includes('正在显示'))!;
    await act(async () => screen.click());
    expect(host.textContent).toContain('正在加载显示内容');
    await act(async () => finish({ server_now: new Date().toISOString(), items: [] }));
    expect(host.textContent).not.toContain('正在加载显示内容');
  } finally {
    await act(async () => root.unmount());
    host.remove(); localStorage.clear(); vi.unstubAllGlobals();
  }
});

it('starts loading before Realtime connects and reconciles afterwards', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  localStorage.setItem('broadcast-teacher-session-v2', '王老师');
  vi.useFakeTimers();
  mock.autoSubscribe = false; mock.rooms.mockClear(); mock.schedule.mockResolvedValue([]);
  mock.birthdays.mockResolvedValue([]);
  mock.overview.mockResolvedValue({ server_now: new Date().toISOString(), items: [] });
  const host = document.createElement('div'); document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<App />));
    expect(mock.rooms).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(200));
    expect(host.querySelector('textarea')).not.toBeNull();
    expect(mock.rooms).toHaveBeenCalledOnce();
    await act(async () => mock.subscription!('SUBSCRIBED'));
    expect(mock.rooms).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    host.remove(); localStorage.clear(); mock.autoSubscribe = true; vi.useRealTimers(); vi.unstubAllGlobals();
  }
});
