import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { ArrowUpRight, AudioLines, Cake, CalendarDays, Clock3, FileUp, LogOut, MessageSquareText, MonitorPlay, Radio, Settings2, WifiOff, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { adminEmail, claimHomeroom, configured, getBirthdays, getBoardDrafts, getClassrooms, getFeedback, getFileHistory, getHistory, getBells, getOverview, getSchedules, getSubjects, homeroomEmail, maintainerEmail, once, rpc, sendFile, supabase } from '@/lib/api';
import { serverNow, setTickRate, syncClock, useNow } from '@/lib/clock';
import type { FileTransfer } from '@/lib/files';
import { CLASSROOM_IDS, DEFAULT_BELLS, SUBJECTS, TEST_CLASSROOM, boardEntries, inLesson, endOfDay, localInput, muted, patchBirthdays, patchBoardDrafts, patchDelivery, patchDisplayItems, patchRoom, patchSchedule, savedBoards,
  todayAt, validTeacherName, type BoardDraftRow, type Broadcast, type Classroom, type DeliveryRow, type DisplayItem, type DisplayRow, type Kind,
  type BirthdayList, type Feedback, type FeedbackKind, type FeedbackStatus, type SavedBoard, type Bells, type Schedule, type Subject, type Timetable } from '@/lib/domain';
import { Login } from './login';
import { Compose } from './compose/compose';
import { blankBoard, initialDrafts, type Drafts, type Patch } from './compose/drafts';
import { History, Receipts, broadcastMeta, time } from './history';
import { OnScreen } from './on-screen';
import { Devices } from './devices';
import { BirthdayEditor, type BirthdayRow } from './birthdays';
import { BellEditor } from './bells';
import { ScheduleEditor } from './schedule';
import { FeedbackDialog, FeedbackNews } from './feedback';
import { Files } from './files';
import { ClaimPrompt, HomeroomPanel } from './homeroom';

const emptyRooms: Classroom[] = CLASSROOM_IDS.map(id => ({ id, device_id: null, device_name: null, connected: false, last_seen_at: null }));
// Temporary until the ninth-grade expansion is ready to release.
const releasedClassroom = (id: string) => !id.startsWith('9-');
// Re-renders only its own subtree on each clock tick, so the rest of the page does not.
function Clocked({ children }: { children: (now: number) => ReactNode }) { return <>{children(useNow())}</>; }
const message = (error: unknown) => error instanceof Error ? error.message : '操作未完成，请重试';
const teacherKey = 'broadcast-teacher-session-v2';
const rememberedTeacher = () => localStorage.getItem(teacherKey)?.trim() || '';
const introKey = 'broadcast-feedback-intro';
const claimSeenKey = 'broadcast-homeroom-claimed-seen';
// The newest feedback activity each teacher name has seen in this browser.
const seenKey = 'broadcast-feedback-seen';
const readSeen = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(seenKey) || '{}'); } catch { return {}; } };
// An empty endAt means the end of the day the item starts.
const endsAt = (endAt: string, start: number) => new Date(endAt || endOfDay(start)).toISOString();

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(!configured);
  const [password, setPassword] = useState('');
  const [loginName, setLoginName] = useState('');
  const [teacherName, setTeacherName] = useState(rememberedTeacher);
  // The name shown on what is sent; null means the signed-in teacher's own name.
  const [signAs, setSignAs] = useState<string | null>(null);
  const [rooms, setRooms] = useState<Classroom[]>(emptyRooms);
  const [selected, setSelected] = useState<string[]>([]);
  const [kind, setKind] = useState<Kind>('alert');
  const [drafts, setDrafts] = useState<Drafts>(initialDrafts);
  const [history, setHistory] = useState<Broadcast[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [fileHistory, setFileHistory] = useState<FileTransfer[]>([]);
  const [moreFiles, setMoreFiles] = useState(false);
  const [overview, setOverview] = useState<DisplayItem[]>([]);
  const [boardDrafts, setBoardDrafts] = useState<BoardDraftRow[]>([]);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>(SUBJECTS);
  const [bells, setBells] = useState<Bells>(DEFAULT_BELLS);
  const [birthdays, setBirthdays] = useState<BirthdayList[]>([]);
  const [birthdayDrafts, setBirthdayDrafts] = useState<Record<string, BirthdayRow[]>>({});
  const [weekDrafts, setWeekDrafts] = useState<Record<string, Timetable>>({});
  const [feedback, setFeedback] = useState<Feedback[] | null>(null);
  const [feedbackOpen, setFeedbackOpen] = useState<{ focus: string | null } | null>(null);
  const [seenMap, setSeenMap] = useState(readSeen);
  const [intro, setIntro] = useState(() => !localStorage.getItem(introKey));
  const [tab, setTab] = useState<'send' | 'screen' | 'history' | 'files' | 'class' | 'devices'>('send');
  const [classroom, setClassroom] = useState(() => localStorage.getItem('broadcast-schedule-class') || '');
  const [classSection, setClassSection] = useState<'schedule' | 'birthdays'>('schedule');
  const [latestId, setLatestId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  // The class whose homeroom teacher signs with the current name.
  const [homeroom, setHomeroom] = useState<{ classroom_id: string; claimed: boolean } | null>(null);
  const [claimSeen, setClaimSeen] = useState(() => !!localStorage.getItem(claimSeenKey));
  const [busy, setBusy] = useState('');
  // A fullscreen send during a lesson waits for the teacher's confirmation.
  const [confirmLesson, setConfirmLesson] = useState(false);
  const [live, setLive] = useState(false);
  const [network, setNetwork] = useState(navigator.onLine);
  const [slow, setSlow] = useState(false);
  const [roomsLoaded, setRoomsLoaded] = useState(false);
  const historyRef = useRef(history);
  const sw = useRegisterSW();
  const userId = session?.user.id;
  const maintainer = session?.user.app_metadata.maintainer === true;

  useEffect(() => {
    if (!supabase) return;
    let mounted = true;
    void supabase.auth.getSession().then(async ({ data, error }) => {
      if (!mounted) return;
      if (error) setError('登录状态读取失败，请重新登录');
      if (data.session && !validTeacherName(rememberedTeacher())) {
        await supabase!.auth.signOut({ scope: 'local' });
        if (!mounted) return;
        setSession(null); setTeacherName(''); setSignAs(null); setAuthReady(true);
        return;
      }
      setSession(data.session); setAuthReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, current) => { setSession(current); setAuthReady(true); if (!current) setLive(false); });
    return () => { mounted = false; data.subscription.unsubscribe(); };
  }, []);
  useEffect(() => {
    const online = () => setNetwork(true);
    const offline = () => { setNetwork(false); setLive(false); };
    window.addEventListener('online', online); window.addEventListener('offline', offline);
    return () => { window.removeEventListener('online', online); window.removeEventListener('offline', offline); };
  }, []);
  useEffect(() => { setTickRate(tab === 'screen' ? 1000 : 5000); }, [tab]);
  useEffect(() => { historyRef.current = history; }, [history]);
  const mergeHistory = useCallback((items: Broadcast[]) => setHistory(old => {
    const all = new Map(old.map(item => [item.id, item]));
    items.forEach(item => all.set(item.id, item));
    return [...all.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
  }), []);
  const refreshRooms = useCallback(async () => {
    const result = await getClassrooms();
    syncClock(result.server_now); setRooms(result.classrooms); setRoomsLoaded(true);
  }, []);
  const refreshFeedback = useCallback(async () => setFeedback(await getFeedback()), []);
  const refreshFiles = useCallback(async (id: string | null = null) => {
    const items = await getFileHistory(null, id);
    setFileHistory(old => [...new Map([...old, ...items].map(item => [item.id, item])).values()].sort((a, b) => b.created_at.localeCompare(a.created_at)));
    if (!id) setMoreFiles(items.length === 20);
  }, []);
  const refreshOverview = useCallback(async () => {
    const result = await getOverview();
    syncClock(result.server_now); setOverview(result.items);
  }, []);
  useEffect(() => {
    if (!userId || !supabase || !network) return;
    let disposed = false;
    // Deliveries of a broadcast this page has not loaded yet wait here while its history is fetched once.
    const loading = new Map<string, DeliveryRow[]>();
    const apply = <T,>(request: Promise<T>, set: (value: T) => void) => request.then(value => { if (!disposed) set(value); });
    // `full` fetches everything; otherwise only what other devices change by the second (status, history, screen, files).
    // Resolves to whether it succeeded.
    const load = async (full = true) => {
      try {
        const jobs: Promise<unknown>[] = [refreshRooms(), refreshFiles(), refreshOverview(), apply(getHistory(), items => { mergeHistory(items); setHasMore(items.length === 20); })];
        if (full) jobs.push(apply(getSchedules(), setSchedules), apply(getBoardDrafts(), setBoardDrafts), apply(getBirthdays(), setBirthdays), apply(getFeedback(), setFeedback), apply(getSubjects(), setSubjects), apply(getBells(), setBells));
        await Promise.all(jobs);
        return true;
      } catch (e) { if (!disposed) { setError(message(e)); setLive(false); } return false; }
    };
    let firstFetch = true;
    const first = load();
    const channel = supabase.channel('teacher-status')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'file_transfers' }, payload => { void refreshFiles((payload.new as { id: string }).id).catch(e => setError(message(e))); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'file_deliveries' }, payload => { void refreshFiles((payload.new as { transfer_id: string }).transfer_id).catch(e => setError(message(e))); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'devices' }, payload => {
        if (payload.eventType !== 'DELETE') setRooms(old => patchRoom(old, payload.new as Parameters<typeof patchRoom>[1]));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'classrooms' }, () => { void refreshRooms().catch(e => setError(message(e))); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'display_items' }, payload => {
        const removal = payload.eventType === 'DELETE';
        setOverview(old => patchDisplayItems(old, removal, (removal ? payload.old : payload.new) as DisplayRow));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'board_drafts' }, payload => {
        const removal = payload.eventType === 'DELETE';
        setBoardDrafts(old => patchBoardDrafts(old, removal, (removal ? payload.old : payload.new) as BoardDraftRow));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'schedules' }, payload => {
        if (payload.eventType !== 'DELETE') setSchedules(old => patchSchedule(old, payload.new as Schedule));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'subjects' }, () => { void getSubjects().then(setSubjects).catch(e => setError(message(e))); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'lesson_bells' }, () => { void getBells().then(setBells).catch(e => setError(message(e))); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'birthdays' }, payload => {
        if (payload.eventType !== 'DELETE') setBirthdays(old => patchBirthdays(old, payload.new as BirthdayList));
      })
      // Comments touch their feedback row too, so this one table covers all feedback activity.
      .on('postgres_changes', { event: '*', schema: 'public', table: 'feedback' }, () => { void refreshFeedback().catch(e => setError(message(e))); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'deliveries' }, payload => {
        if (payload.eventType === 'DELETE') return;
        const row = payload.new as DeliveryRow;
        const id = row.broadcast_id;
        if (historyRef.current.some(item => item.id === id)) { setHistory(old => patchDelivery(old, row)); return; }
        const waiting = loading.get(id);
        if (waiting) { waiting.push(row); return; }
        loading.set(id, [row]);
        void getHistory(null, id).then(items => {
          if (disposed) return;
          mergeHistory(items);
          setHistory(old => (loading.get(id) ?? []).reduce(patchDelivery, old));
        }).catch(e => { if (!disposed) setError(message(e)); }).finally(() => loading.delete(id));
      })
      .subscribe(status => {
        if (disposed) return;
        setLive(status === 'SUBSCRIBED');
        if (status !== 'SUBSCRIBED') return;
        if (!firstFetch) { void load(); return; }
        firstFetch = false;
        // The first fetch started before the socket was ready. Once it lands, refresh only what could have changed meanwhile,
        // or everything if it failed or is taking too long.
        void Promise.race([first, new Promise<boolean>(done => setTimeout(done, 8000, false))]).then(ok => { if (!disposed) void load(!ok); });
      });
    // A brief switch away keeps the socket alive and misses nothing; a longer one may have lost events, so reload then.
    let hiddenAt = 0;
    const resume = () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now();
      else if (Date.now() - hiddenAt > 30_000) void load();
    };
    document.addEventListener('visibilitychange', resume);
    return () => { disposed = true; document.removeEventListener('visibilitychange', resume); void supabase!.removeChannel(channel); };
  }, [userId, network, refreshRooms, refreshOverview, refreshFeedback, refreshFiles, mergeHistory]);
  useEffect(() => {
    if (!userId || !network || !validTeacherName(teacherName)) return;
    let current = true;
    void rpc<{ classroom_id: string; claimed: boolean } | null>('homeroom_for_name', { p_name: teacherName })
      .then(match => { if (current) setHomeroom(match); }).catch(() => {});
    return () => { current = false; };
  }, [userId, network, teacherName]);
  useEffect(() => { localStorage.setItem('broadcast-draft', drafts.alert.body); }, [drafts.alert.body]);
  const patch: Patch = useCallback((key, change) => setDrafts(old => ({ ...old, [key]: { ...old[key], ...change } })), []);

  async function run(name: string, action: () => Promise<void>): Promise<boolean> {
    setBusy(name); setError(''); setNotice('');
    try { await action(); return true; } catch (e) { setError(message(e)); return false; } finally { setBusy(''); }
  }
  function logout() {
    void run('logout', async () => {
      const { error } = await supabase!.auth.signOut({ scope: 'local' });
      if (error) throw error;
      localStorage.removeItem(teacherKey);
      setTeacherName(''); setSignAs(null); setHomeroom(null); setHistory([]); setOverview([]); setBoardDrafts([]); setSchedules([]); setWeekDrafts({}); setBirthdays([]); setBirthdayDrafts({}); setRooms(emptyRooms); setRoomsLoaded(false); setFeedback(null); setFeedbackOpen(null);
    });
  }
  async function login() {
    if (!validTeacherName(loginName)) { setError('请输入 1–40 字老师姓名'); return; }
    await run('login', async () => {
      // A homeroom teacher who set a password has their own account; everyone else shares one, and the maintainer has theirs.
      const match = await rpc<{ classroom_id: string; claimed: boolean } | null>('homeroom_for_name', { p_name: loginName });
      const emails = [...match?.claimed ? [homeroomEmail(match.classroom_id)] : [], adminEmail, maintainerEmail];
      let result!: Awaited<ReturnType<NonNullable<typeof supabase>['auth']['signInWithPassword']>>;
      for (const email of emails) {
        result = await supabase!.auth.signInWithPassword({ email, password });
        if (!result.error) break;
      }
      if (result.error) throw new Error('密码不正确或登录服务暂不可用');
      if (result.data.user.app_metadata.role !== 'admin') { await supabase!.auth.signOut(); throw new Error('此账号没有管理员权限'); }
      const name = loginName.trim();
      localStorage.setItem(teacherKey, name); setTeacherName(name); setPassword(''); setLoginName('');
    });
  }
  const sender = (signAs ?? teacherName).trim();
  const hideScreen = (room: Classroom, hidden: boolean) => run('hide', async () => {
    await rpc('set_screen_hidden', { p_classroom: room.id, p_hidden: hidden });
    setRooms(old => old.map(item => item.id === room.id ? { ...item, screen_hidden: hidden } : item));
  });
  const hideSchedule = (room: Classroom, hidden: boolean) => run('hide-schedule', async () => {
    await rpc('set_schedule_hidden', { p_classroom: room.id, p_hidden: hidden });
    setRooms(old => old.map(item => item.id === room.id ? { ...item, schedule_hidden: hidden } : item));
  });
  async function sendBroadcast(input: Record<string, unknown>) {
    const classrooms = [...selected].sort();
    const paused = rooms.filter(room => classrooms.includes(room.id) && muted(room, serverNow()) && !room.own).map(room => room.id);
    const id = await once('broadcast-attempt', [input, classrooms, sender], id =>
      rpc<string>('create_broadcast', { p_id: id, p_classrooms: classrooms, p_teacher_name: sender, ...input }));
    setLatestId(id);
    if (paused.length) setNotice(`${paused.join('、')} 班主任已暂停接收广播，未发送到${paused.length > 1 ? '这些' : '该'}班`);
    // While live, the new delivery rows arrive over Realtime and fetch this broadcast themselves.
    if (!live) await getHistory(null, id).then(mergeHistory).catch(() => setError('广播已创建，回执暂时无法读取，请检查历史记录'));
  }
  const boardContent = () => {
    const b = drafts.board;
    return { title: b.title.trim(), entries: boardEntries(b.entries), theme: b.theme, flag: b.flag };
  };
  // Saving under the same id replaces the earlier draft or schedule; without publishAt it stays a draft.
  async function saveBoard(publishAt: string) {
    const b = drafts.board;
    const start = publishAt ? Date.parse(publishAt) : serverNow();
    await rpc('save_board_draft', { p_id: b.draftId ?? crypto.randomUUID(), p_content: boardContent(), p_classrooms: [...selected].sort(),
      p_teacher_name: sender, p_ends_at: publishAt || b.endAt ? endsAt(b.endAt, start) : null, p_publish_at: publishAt ? new Date(start).toISOString() : null });
    if (!live) await Promise.all([getBoardDrafts().then(setBoardDrafts), refreshOverview()]);
  }
  function saveDraft() {
    void run('draft', async () => { await saveBoard(''); patch('board', blankBoard()); setSignAs(null); });
  }
  function openSaved(board: SavedBoard) {
    const { content } = board;
    patch('board', { title: content.title, entries: content.entries, theme: content.theme ?? 'plain', flag: !!content.flag,
      endAt: board.ends_at ? localInput(Date.parse(board.ends_at)) : '', publishAt: board.publish_at ? localInput(Date.parse(board.publish_at)) : '', draftId: board.id });
    setSelected(board.classrooms.filter(releasedClassroom)); setSignAs(board.teacher_name === teacherName ? null : board.teacher_name);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function deleteSaved(id: string) {
    void run('draft', async () => {
      await rpc('delete_board_draft', { p_id: id });
      if (drafts.board.draftId === id) patch('board', { draftId: null });
      if (!live) await Promise.all([getBoardDrafts().then(setBoardDrafts), refreshOverview()]);
    });
  }
  async function createDisplay(display: 'board' | 'note' | 'countdown', content: object, times: object) {
    const classrooms = [...selected].sort();
    await once('display-attempt', [display, content, times, classrooms, sender], id =>
      rpc('create_display_item', { p_request: id, p_kind: display, p_classrooms: classrooms, p_content: content, p_teacher_name: sender, ...times }));
    if (!live) await refreshOverview().catch(e => setError(message(e)));
  }
  // What takes over the whole classroom screen asks first during a lesson.
  function submit() {
    const c = drafts.countdown;
    const fullscreen = kind === 'alert' || (kind === 'countdown' && c.mode !== 'days' && c.fullscreen);
    if (fullscreen && inLesson(serverNow(), bells)) setConfirmLesson(true); else send();
  }
  function send() {
    void run('send', async () => {
      if (kind === 'alert') {
        const a = drafts.alert;
        await sendBroadcast({ p_body: a.body, p_source: a.sourceId, p_repeat_count: a.repeatCount, p_auto_close: a.autoClose, p_emotion: a.emotion,
          p_voice_type: a.voiceType, p_style: 'fullscreen', p_banner_position: 'top' });
        patch('alert', { sourceId: null });
      } else if (kind === 'banner') {
        const b = drafts.banner;
        await sendBroadcast({ p_body: b.body, p_source: null, p_repeat_count: 0, p_auto_close: true, p_emotion: b.emotion,
          p_voice_type: 101001, p_style: 'banner', p_banner_position: b.position });
      } else if (kind === 'board') {
        const b = drafts.board;
        if (b.publishAt) await saveBoard(b.publishAt);
        else {
          await createDisplay('board', boardContent(), { p_ends_at: endsAt(b.endAt, serverNow()) });
          // Published from a saved board, which is no longer needed.
          if (b.draftId) await rpc('delete_board_draft', { p_id: b.draftId });
        }
        patch('board', blankBoard());
      } else if (kind === 'note') {
        const n = drafts.note;
        const start = n.publishAt ? Date.parse(n.publishAt) : serverNow();
        await createDisplay('note', { text: n.text.trim(), color: n.color, font_size: n.fontSize },
          { p_ends_at: endsAt(n.endAt, start), p_starts_at: n.publishAt ? new Date(start).toISOString() : null });
        // An end set for a scheduled day does not carry over to the next note.
        patch('note', n.publishAt ? { text: '', publishAt: '', endAt: '' } : { text: '' });
      } else {
        const c = drafts.countdown;
        if (c.mode === 'days') await createDisplay('countdown', { label: c.label.trim(), fullscreen: false, date: c.date }, { p_ends_at: new Date(`${c.date}T23:59:59`).toISOString() });
        else await createDisplay('countdown', { label: c.label.trim(), fullscreen: c.fullscreen }, c.mode === 'until'
          ? { p_ends_at: new Date(todayAt(serverNow(), c.until)).toISOString() } : { p_duration_seconds: c.minutes * 60 });
        patch('countdown', { label: '' });
      }
      setSignAs(null);
    });
  }
  function resend(item: Broadcast) {
    if (item.style === 'banner') { patch('banner', { body: item.body, emotion: item.emotion, position: item.banner_position }); setKind('banner'); }
    else {
      patch('alert', { body: item.body, sourceId: item.id, repeatCount: item.repeat_count, autoClose: item.auto_close, emotion: item.emotion, voiceType: item.voice_type });
      setKind('alert');
    }
    setSelected(item.deliveries.map(d => d.classroom_id));
    setTab('send'); setLatestId(null); window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  // Teachers follow the maintainer's replies to their own feedback; the maintainer follows all activity.
  const mark = (item: Feedback) => maintainer ? item.updated_at : item.teacher_name === teacherName ? item.replied_at : null;
  const latestMark = (feedback ?? []).reduce((max, item) => { const at = mark(item); return at && at > max ? at : max; }, '');
  const seen = seenMap[teacherName];
  const unread = !!feedback && seen !== undefined && latestMark > seen;
  function markSeen(at: string) {
    const next = { ...seenMap, [teacherName]: at };
    localStorage.setItem(seenKey, JSON.stringify(next)); setSeenMap(next);
  }
  // Nothing is announced until this browser has opened feedback or sent some, so old replies never pop up on a new device.
  const news = !maintainer && unread && !feedbackOpen ? feedback.filter(item => item.teacher_name === teacherName && item.replied_at && item.replied_at > seen) : [];
  function openFeedback(focus: string | null = null) {
    setFeedbackOpen({ focus });
    if (intro) { localStorage.setItem(introKey, '1'); setIntro(false); }
  }
  function closeFeedback() { setFeedbackOpen(null); markSeen(latestMark); }
  async function submitFeedback(kind: FeedbackKind, body: string) {
    await once('feedback-attempt', [kind, body, teacherName], id => rpc('submit_feedback', { p_id: id, p_kind: kind, p_body: body, p_teacher_name: teacherName }));
    if (seen === undefined) markSeen(latestMark);
    if (!live) await refreshFeedback();
  }
  async function commentFeedback(id: string, body: string) {
    await once('comment-attempt', [id, body, teacherName], cid => rpc('comment_feedback', { p_id: cid, p_feedback: id, p_body: body, p_teacher_name: teacherName }));
    if (!live) await refreshFeedback();
  }
  async function setFeedbackStatus(id: string, status: FeedbackStatus) {
    await rpc('set_feedback_status', { p_feedback: id, p_status: status });
    if (!live) await refreshFeedback();
  }

  // Class status is only known once the class list has loaded; before that every room looks unbound.
  const known = configured && !!session && live && network && roomsLoaded;
  // A normal connect takes a moment; only warn once it is clearly slow, so the page does not jump.
  useEffect(() => {
    if (known || !userId) return;
    const timer = window.setTimeout(() => setSlow(true), 3000);
    return () => { clearTimeout(timer); setSlow(false); };
  }, [known, userId]);
  const ready = configured && !!session && network && validTeacherName(teacherName);
  // The test class, and what was sent only there, exist for the maintainer alone.
  const shown = (id: string) => releasedClassroom(id) && (maintainer || id !== TEST_CLASSROOM);
  const visibleRooms = rooms.filter(room => shown(room.id));
  const classIds = visibleRooms.map(room => room.id);
  const adminClassroom = classIds.includes(classroom) ? classroom : '';
  const visibleOverview = overview.filter(item => shown(item.classroom_id));
  const visibleDrafts = boardDrafts.filter(draft => !draft.classrooms.length || draft.classrooms.some(shown))
    .map(draft => ({ ...draft, classrooms: draft.classrooms.filter(shown) }));
  const visibleHistory = history.map(item => ({ ...item, deliveries: item.deliveries.filter(d => shown(d.classroom_id)) })).filter(item => item.deliveries.length);
  const latest = visibleHistory.find(b => b.id === latestId);
  const myRoom = visibleRooms.find(room => room.homeroom?.mine);
  const classRoom = rooms.find(room => room.id === adminClassroom);
  const classLocked = classRoom?.manage === false;
  const homeroomAccount = !!session?.user.email?.startsWith('homeroom-');
  const showClaim = homeroom && shown(homeroom.classroom_id) && !homeroomAccount && !maintainer && (!homeroom.claimed || !claimSeen);

  if (configured && !authReady) return <main className="login-shell"><p>正在恢复登录…</p></main>;
  if (configured && !session) return <Login name={loginName} setName={setLoginName} password={password} setPassword={setPassword}
    error={error} busy={busy} network={network} onSubmit={() => void login()} />;
  return <div className="app-shell">
    <header className="app-header">
      <div className="brand"><span className="brand-icon"><Radio size={22} /></span><span>校园广播</span></div>
      <div className="header-actions">
        <span className="teacher-chip">{teacherName}{myRoom && `（${myRoom.id} 班主任）`}</span>
        <Button variant="ghost" className="icon-action" aria-label="设备管理" onClick={() => setTab('devices')}><Settings2 size={20} /></Button>
        {session && <span className="feedback-anchor">
          <Button variant="ghost" className="icon-action" aria-label="反馈" onClick={() => openFeedback()}><MessageSquareText size={19} /></Button>
          {maintainer && unread && !feedbackOpen && <span className="unread-dot" />}
          {intro && !news.length && <div className="intro-bubble">遇到问题或者有建议，都可以写在这里
            <button onClick={() => { localStorage.setItem(introKey, '1'); setIntro(false); }}>知道了</button></div>}
        </span>}
        {session && <Button variant="ghost" className="icon-action" aria-label="退出登录" onClick={logout}><LogOut size={19} /></Button>}
      </div>
    </header>
    <main className="workspace">
      <nav className="tabs" aria-label="主要导航">
        <button className={tab === 'send' ? 'active' : ''} onClick={() => setTab('send')}><AudioLines size={19} />发布</button>
        <button className={tab === 'screen' ? 'active' : ''} onClick={() => setTab('screen')}><MonitorPlay size={18} />正在显示</button>
        <button className={tab === 'history' ? 'active' : ''} onClick={() => setTab('history')}><Clock3 size={18} />广播历史</button>
        <button className={tab === 'files' ? 'active' : ''} onClick={() => setTab('files')}><FileUp size={18} />文件传输</button>
        <button className={tab === 'class' ? 'active' : ''} onClick={() => setTab('class')}><CalendarDays size={18} />班务</button>
      </nav>
      {!configured && <div className="feedback config-notice"><span className="tiny-dot" />广播服务尚未配置，连接后即可使用。</div>}
      {configured && !known && (!network || slow) && <output className="feedback warning"><WifiOff size={17} />{network ? '正在连接，设备状态待确认' : '网络已断开，草稿已保留'}</output>}
      {error && <div className="feedback error" role="alert">{error}<button aria-label="关闭提示" onClick={() => setError('')}><X size={17} /></button></div>}
      {notice && <div className="feedback info">{notice}<button aria-label="关闭提示" onClick={() => setNotice('')}><X size={17} /></button></div>}
      {showClaim && <ClaimPrompt classroom={homeroom.classroom_id} claimed={homeroom.claimed} busy={busy}
        onDismiss={() => { localStorage.setItem(claimSeenKey, '1'); setClaimSeen(true); }}
        onClaim={password => run('claim', () => claimHomeroom(homeroom.classroom_id, password))} />}
      {sw.needRefresh[0] && <div className="feedback info">有新版本可用<Button variant="link" onClick={() => void sw.updateServiceWorker(true)} disabled={!!busy}>更新应用</Button></div>}
      {tab === 'send' && <>
        {myRoom && <Clocked>{now => <HomeroomPanel room={myRoom} now={now} ready={ready} busy={busy} onHide={hidden => hideScreen(myRoom, hidden)} onHideSchedule={hidden => hideSchedule(myRoom, hidden)}
          onMute={(from, until) => run('mute', async () => {
            await rpc('set_broadcast_mute', { p_classroom: myRoom.id, p_from: from, p_until: until });
            await refreshRooms();
          })} />}</Clocked>}
        <Clocked>{now => <Compose kind={kind} setKind={setKind} rooms={visibleRooms} known={known} now={now} selected={selected} setSelected={setSelected}
          drafts={drafts} patch={patch} ready={ready} busy={busy} onSubmit={submit} onError={setError}
          saved={savedBoards(visibleDrafts, visibleOverview, now)} teacherName={teacherName} signAs={signAs ?? teacherName} setSignAs={setSignAs} onSaveDraft={saveDraft} onOpenSaved={openSaved} onDeleteSaved={deleteSaved} />}</Clocked>
        <AlertDialog open={confirmLesson} onOpenChange={setConfirmLesson}>
          <AlertDialogContent className="confirm-card">
            <AlertDialogTitle>现在是上课时间，可能影响当前的课堂进程，您确认要发布吗？</AlertDialogTitle>
            <div className="confirm-actions">
              <AlertDialogCancel className="action">取消</AlertDialogCancel>
              <Button className="action primary" onClick={() => { setConfirmLesson(false); send(); }}>确认发布</Button>
            </div>
          </AlertDialogContent>
        </AlertDialog>
        {latest && <section className="section delivery-panel" aria-live="polite">
          <div className="section-heading"><h2>本次广播 · {latest.teacher_name}</h2><span className="muted">{time(latest.created_at)}</span></div>
          <p className="broadcast-body">{latest.body}</p>
          <p className="broadcast-meta">{broadcastMeta(latest)}</p>
          <Clocked>{now => <Receipts item={latest} rooms={visibleRooms} known={known} now={now} />}</Clocked>
        </section>}
        {!latest && visibleHistory.length > 0 && <button className="recent-link" onClick={() => { setTab('history'); setExpanded(visibleHistory[0].id); }}>
          <span><span className="muted">最近广播 · {time(visibleHistory[0].created_at)}</span><span className="recent-body">{visibleHistory[0].body}</span></span>
          <ArrowUpRight size={20} />
        </button>}
      </>}
      {tab === 'screen' && <Clocked>{now => <OnScreen items={visibleOverview} rooms={visibleRooms} classes={classIds} known={known} now={now} ready={ready} busy={busy}
        onRemove={ids => run('remove', async () => { await rpc('remove_display_items', { p_ids: ids }); if (!live) await refreshOverview(); })}
        onEdit={(ids, content, ends) => run('edit', async () => {
          await rpc('update_display_items', { p_ids: ids, p_content: content, p_ends_at: ends }); if (!live) await refreshOverview();
        })}
        onCopy={(ids, classrooms) => run('copy', async () => {
          await once('copy-attempt', [ids, classrooms, teacherName], id =>
            rpc('copy_display_items', { p_request: id, p_ids: ids, p_classrooms: classrooms, p_teacher_name: teacherName }));
          if (!live) await refreshOverview();
        })} onError={setError} />}</Clocked>}
      {tab === 'history' && <Clocked>{now => <History history={visibleHistory} expanded={expanded} setExpanded={setExpanded} hasMore={hasMore} canLoad={!busy && ready}
        onLoadMore={() => void run('history', async () => { const items = await getHistory(history.at(-1)!.created_at); mergeHistory(items); setHasMore(items.length === 20); })}
        onResend={resend} rooms={visibleRooms} known={known} now={now} configured={configured} />}</Clocked>}
      {tab === 'files' && <Clocked>{now => <Files rooms={visibleRooms} known={known} now={now} ready={ready} busy={busy} onError={setError}
        history={fileHistory.map(item => ({ ...item, deliveries: item.deliveries.filter(d => shown(d.classroom_id)) })).filter(item => item.deliveries.length)}
        hasMore={moreFiles} onMore={() => void run('file-history', async () => {
          const items = await getFileHistory(fileHistory.at(-1)!.created_at);
          setFileHistory(old => [...new Map([...old, ...items].map(item => [item.id, item])).values()]); setMoreFiles(items.length === 20);
        })}
        onSend={(file, classrooms) => run('files', async () => {
          const id = await sendFile(file, classrooms, teacherName);
          void refreshFiles(id).catch(e => setError(message(e)));
        })} />}</Clocked>}
      {tab === 'class' && <>
        <section className="section">
          <div className="section-heading"><h1>班务</h1>
            <BellEditor bells={bells} ready={ready} busy={busy} onSave={days => run('bells', async () => { await rpc('set_lesson_bells', { p_days: days }); setBells(days); })} /></div>
          <div className="choice-row schedule-classes" aria-label="班级">
            {classIds.map(id => <button type="button" key={id} className={id === adminClassroom ? 'active' : ''} aria-pressed={id === adminClassroom}
              onClick={() => { setClassroom(id); localStorage.setItem('broadcast-schedule-class', id); }}>{id}</button>)}
          </div>
          <div className="choice-row class-sections" aria-label="班务内容">
            <button type="button" className={classSection === 'schedule' ? 'active' : ''} aria-pressed={classSection === 'schedule'}
              onClick={() => setClassSection('schedule')}><CalendarDays size={17} />课表/值日</button>
            <button type="button" className={classSection === 'birthdays' ? 'active' : ''} aria-pressed={classSection === 'birthdays'}
              onClick={() => setClassSection('birthdays')}><Cake size={17} />生日</button>
          </div>
        </section>
        {classLocked && <div className="feedback info">只有 {adminClassroom} 班主任{classRoom.homeroom && ` ${classRoom.homeroom.teacher_name}`} 可以修改本班课表、值日和生日</div>}
        {adminClassroom && classSection === 'schedule' && <Clocked>{now => <ScheduleEditor classroom={adminClassroom} schedules={schedules} subjects={subjects}
          onAddSubject={async (label, rest) => {
            let id = '';
            await run('subject', async () => { id = await rpc<string>('add_subject', { p_label: label, p_rest: rest }); setSubjects(old => [...old, { id, label: id, rest, builtin: false }]); });
            return id;
          }}
          onDeleteSubject={id => run('subject', async () => { await rpc('delete_subject', { p_id: id }); setSubjects(old => old.filter(subject => subject.id !== id)); })} drafts={weekDrafts} setDrafts={setWeekDrafts} now={now} ready={ready && !classLocked} busy={busy} onError={setError}
          onSave={(classroom, { days, duties }) => run('schedule', async () => {
            await rpc('set_schedule', { p_classroom: classroom, p_days: days, p_duties: duties, p_teacher_name: teacherName });
            setSchedules(old => patchSchedule(old, { classroom_id: classroom, days, duties, teacher_name: teacherName, updated_at: new Date(now).toISOString() }));
          })} />}</Clocked>}
        {adminClassroom && classSection === 'birthdays' && <Clocked>{now => <BirthdayEditor classroom={adminClassroom} lists={birthdays} drafts={birthdayDrafts} setDrafts={setBirthdayDrafts} now={now} ready={ready && !classLocked} busy={busy}
          onError={setError} onSave={(classroom, students) => run('birthdays', async () => {
            await rpc('set_birthdays', { p_classroom: classroom, p_students: students, p_teacher_name: teacherName });
            setBirthdays(old => patchBirthdays(old, { classroom_id: classroom, students, teacher_name: teacherName, updated_at: new Date(now).toISOString() }));
          })} />}</Clocked>}
      </>}
      {tab === 'devices' && <Clocked>{now => <Devices rooms={visibleRooms} now={now} ready={ready} busy={busy} onBack={() => setTab('send')} onHideSchedule={hideSchedule}
        onUnbind={room => run('unbind', async () => { await rpc('unbind_device', { p_classroom: room.id }); if (!live) await refreshRooms(); })}
        onHide={hideScreen} />}</Clocked>}
    </main>
    {feedbackOpen && <FeedbackDialog items={feedback ?? []} maintainer={maintainer} focus={feedbackOpen.focus} onClose={closeFeedback}
      onSubmit={submitFeedback} onComment={commentFeedback} onStatus={setFeedbackStatus} />}
    {news.length > 0 && <FeedbackNews items={news} onDismiss={() => markSeen(latestMark)} onView={() => openFeedback(news[0].id)} />}
  </div>;
}
