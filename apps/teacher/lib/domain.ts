export const CLASSROOM_IDS = ['8-1', '8-2', '8-3', '8-4', '8-5', '8-6', '9-1', '9-2', '9-3', '9-4', '9-5', '9-6', '9-7'];
// A class for the maintainer's test PC, hidden from every other account.
export const TEST_CLASSROOM = 'Test';
export type Emotion = 'normal' | 'happy' | 'sad' | 'angry' | 'warning';
export const EMOTIONS: { id: Emotion; label: string; emoji: string }[] = [
  { id: 'normal', label: '普通', emoji: '' },
  { id: 'happy', label: '高兴', emoji: '😀' },
  { id: 'sad', label: '难过', emoji: '☹️' },
  { id: 'angry', label: '生气', emoji: '😡' },
  { id: 'warning', label: '提醒', emoji: '⚠️' },
];
export const VOICES = [
  { id: 101001, name: '智瑜', detail: '情感女声' },
  { id: 101004, name: '智云', detail: '通用男声' },
  { id: 101011, name: '智燕', detail: '新闻女声' },
  { id: 101013, name: '智辉', detail: '新闻男声' },
  { id: 101016, name: '智甜', detail: '女童声' },
] as const;
export const TEMPLATES: { label: string; text: string }[] = [
  { label: '请人到办公室', text: '请_到_办公室' },
  { label: '请到某处集合', text: '请到_集合' },
  { label: '请把东西交到某处', text: '请把_交到_' },
  { label: '下节课去某处', text: '下节课去_' },
  { label: '戴好红领巾', text: '戴好红领巾' },
  { label: '回到座位，保持安静', text: '回到座位，保持安静' },
];
// Board templates fill the title and end the board at a fixed time on the day it appears.
export const BOARD_TEMPLATES = [{ label: '晨会通知', title: '晨会通知', end: '08:30' }];
export interface Classroom {
  id: string; device_id: string | null; device_name: string | null;
  last_seen_at: string | null; connected: boolean; preview_enabled?: boolean; roster_enabled?: boolean; screen_hidden?: boolean; schedule_hidden?: boolean;
  // manage: may clear the screen and edit class data; own: this class's homeroom account (or the maintainer).
  can_unbind?: boolean; manages_grade?: boolean; grade_from?: string | null; grade_until?: string | null;
  mute_from?: string | null; mute_until?: string | null; manage?: boolean; own?: boolean;
  homeroom?: { teacher_name: string; claimed: boolean; mine: boolean } | null;
}
// Whether the class's homeroom teacher has paused broadcasts at this time.
export const muted = (room: Classroom, now: number) => !!room.mute_from && !!room.mute_until && Date.parse(room.mute_from) <= now && now < Date.parse(room.mute_until);
export function broadcastPaused(room: Classroom, now: number) {
  return (!room.own && muted(room, now)) || (!room.manages_grade && !!room.grade_from && !!room.grade_until
    && Date.parse(room.grade_from) <= now && now < Date.parse(room.grade_until));
}
export interface Delivery {
  id: string; classroom_id: string; device_id: string | null; online_at_send: boolean;
  received_at: string | null; started_at: string | null; displayed_at: string | null;
  playback_started_at: string | null; played_at: string | null; finished_at: string | null;
  audio_error: string | null;
  execution_error?: string | null;
}
export type Style = 'fullscreen' | 'banner';
export type BannerPosition = 'top' | 'bottom';
export interface Broadcast {
  id: string; body: string; created_at: string; expires_at: string;
  source_id: string | null; teacher_name: string; repeat_count: number; auto_close: boolean;
  emotion: Emotion; voice_type: number; style: Style; banner_position: BannerPosition;
  deliveries: Delivery[];
}
export type Kind = 'alert' | 'banner' | 'board' | 'note' | 'countdown';
export const KINDS: { id: Kind; label: string }[] = [
  { id: 'alert', label: '全屏广播' },
  { id: 'banner', label: '横幅' },
  { id: 'board', label: '公告板' },
  { id: 'note', label: '便签' },
  { id: 'countdown', label: '倒计时' },
];
export const ALERT_LIMIT = 200;
export const BANNER_LIMIT = 80;
export const BOARD_ENTRIES = 12;
export const BOARD_ENTRY_LIMIT = 300;
export const NOTE_LIMIT = 300;
export const NOTE_FONTS: { id: number; label: string }[] = [{ id: 18, label: '小' }, { id: 20, label: '标准' }, { id: 24, label: '大' }, { id: 28, label: '特大' }];
export type NoteColor = 'yellow' | 'blue' | 'green' | 'pink';
export const NOTE_COLORS: { id: NoteColor; label: string }[] = [
  { id: 'yellow', label: '黄' }, { id: 'blue', label: '蓝' }, { id: 'green', label: '绿' }, { id: 'pink', label: '粉' },
];
export const COUNTDOWN_MINUTES = [5, 10, 15, 25, 45];
export type BoardTheme = 'plain' | 'festive' | 'joyful' | 'fresh' | 'tech' | 'safety';
export const BOARD_THEMES: { id: BoardTheme; label: string }[] = [
  { id: 'plain', label: '简洁' }, { id: 'festive', label: '节日' }, { id: 'joyful', label: '欢快' },
  { id: 'fresh', label: '清新' }, { id: 'tech', label: '科技' }, { id: 'safety', label: '提醒' },
];
// flag adds a button that plays the national anthem with the flag in the classroom.
export interface BoardContent { title: string; entries: string[]; theme?: BoardTheme; flag?: boolean }
export interface NoteContent { text: string; color: NoteColor; font_size?: number }
export interface CountdownContent { label: string; fullscreen: boolean; date?: string }
export type DisplayItem = {
  id: string; request_id: string; classroom_id: string; starts_at: string; ends_at: string;
  teacher_name: string; created_at: string;
} & ({ kind: 'board'; content: BoardContent } | { kind: 'note'; content: NoteContent } | { kind: 'countdown'; content: CountdownContent });
export function isOnline(room: Classroom, now: number): boolean {
  return !!room.device_id && room.connected && !!room.last_seen_at && now - Date.parse(room.last_seen_at) < 270_000;
}
export function deliveryStatus(d: Delivery, b: Broadcast, now: number): { label: string; tone: string } {
  if (d.played_at) return { label: `已播放 ${b.repeat_count} 遍`, tone: 'success' };
  if (d.execution_error) return { label: d.execution_error, tone: 'warning' };
  if (d.started_at && !d.finished_at && now - Date.parse(d.started_at) > 300_000) return { label: '结果待确认（回执中断）', tone: 'warning' };
  if (d.audio_error && d.displayed_at) return { label: '语音失败，仅显示文字', tone: 'warning' };
  if (d.finished_at) return { label: b.repeat_count === 0 ? '已完成（仅文字）' : '展示已结束', tone: 'muted' };
  if (d.playback_started_at) return { label: '播放中', tone: 'blue' };
  if (d.displayed_at) return { label: b.repeat_count === 0 ? '正在展示文字' : '正文已显示', tone: 'blue' };
  if (d.started_at) return { label: '正在打开广播', tone: 'blue' };
  if (now >= Date.parse(b.expires_at)) return { label: d.received_at ? '排队过期，未播放' : '已过期，未收到', tone: 'muted' };
  if (d.received_at) return { label: '已收到，等待播放', tone: 'blue' };
  return { label: d.device_id ? '等待接收' : '未绑定设备', tone: 'muted' };
}
export type DeliveryRow = Delivery & { broadcast_id: string };
// Realtime rows carry the whole record, so the screen is patched from them instead of being fetched again.
// Delivery times only ever go from empty to set, so a row and a fetched snapshot can be merged in any order.
export function patchDelivery(history: Broadcast[], row: DeliveryRow): Broadcast[] {
  return history.map(item => {
    if (item.id !== row.broadcast_id) return item;
    const old = item.deliveries.find(d => d.id === row.id);
    if (!old) return { ...item, deliveries: [...item.deliveries, row].sort((a, b) => a.classroom_id.localeCompare(b.classroom_id)) };
    const set = Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null && value !== undefined));
    return { ...item, deliveries: item.deliveries.map(d => d.id === row.id ? { ...d, ...set } : d) };
  });
}
export function patchRoom(rooms: Classroom[], device: { id: string; name: string; last_seen_at: string | null; connected: boolean }): Classroom[] {
  return rooms.map(room => room.device_id === device.id
    ? { ...room, device_name: device.name, last_seen_at: device.last_seen_at, connected: device.connected } : room);
}
// Only a scheduled item starts later than it was created; one sent right away starts at its creation,
// so the page's clock, which lags the server by up to a few seconds, can never make it look pending.
export const upcoming = (item: Pick<DisplayItem, 'starts_at' | 'created_at'>, now: number) =>
  Date.parse(item.starts_at) > Math.max(now, Date.parse(item.created_at));
// A board saved for later: a draft (no publish_at) or scheduled boards that have not appeared yet.
export interface SavedBoard {
  id: string; content: BoardContent; classrooms: string[]; ends_at: string | null; publish_at: string | null;
  teacher_name: string; updated_at: string;
}
export type BoardDraftRow = Omit<SavedBoard, 'publish_at'>;
// Scheduled boards are display items whose start lies ahead; each request is one saved board across its classes.
export function savedBoards(drafts: BoardDraftRow[], items: DisplayItem[], now: number): SavedBoard[] {
  const scheduled = new Map<string, SavedBoard>();
  for (const item of items) {
    if (item.kind !== 'board' || !upcoming(item, now)) continue;
    const old = scheduled.get(item.request_id);
    if (old) old.classrooms.push(item.classroom_id);
    else scheduled.set(item.request_id, { id: item.request_id, content: item.content, classrooms: [item.classroom_id], ends_at: item.ends_at,
      publish_at: item.starts_at, teacher_name: item.teacher_name, updated_at: item.created_at });
  }
  return [...[...scheduled.values()].sort((a, b) => a.publish_at!.localeCompare(b.publish_at!)),
    ...drafts.map(draft => ({ ...draft, publish_at: null })).sort((a, b) => b.updated_at.localeCompare(a.updated_at))];
}
export function patchBoardDrafts(drafts: BoardDraftRow[], removal: boolean, row: Pick<BoardDraftRow, 'id'> & Partial<BoardDraftRow>): BoardDraftRow[] {
  const rest = drafts.filter(draft => draft.id !== row.id);
  if (removal) return rest;
  const { id, content, classrooms, ends_at, teacher_name, updated_at } = row as BoardDraftRow;
  return [...rest, { id, content, classrooms, ends_at, teacher_name, updated_at }];
}
export type DisplayRow = DisplayItem & { removed_at?: string | null; created_by?: string };
export function patchDisplayItems(items: DisplayItem[], removal: boolean, row: Pick<DisplayRow, 'id'> & Partial<DisplayRow>): DisplayItem[] {
  const rest = items.filter(item => item.id !== row.id);
  if (removal || row.removed_at) return rest;
  const { removed_at: _removed, created_by: _creator, ...item } = row as DisplayRow;
  return [...rest, item as DisplayItem].sort((a, b) => a.classroom_id.localeCompare(b.classroom_id)
    || Date.parse(a.starts_at) - Date.parse(b.starts_at) || Date.parse(a.created_at) - Date.parse(b.created_at));
}
// The overview and realtime updates list content keys in different orders, so items are compared by value.
const canonical = (value: unknown): string => Array.isArray(value) ? `[${value.map(canonical).join()}]`
  : value && typeof value === 'object' ? `{${Object.entries(value).toSorted(([a], [b]) => a.localeCompare(b)).map(([key, v]) => `${JSON.stringify(key)}:${canonical(v)}`).join()}}`
  : JSON.stringify(value);
export const sameContent = (a: object, b: object) => canonical(a) === canonical(b);
// Length in characters as the server counts them, so an emoji is one.
export const chars = (value: string) => Array.from(value.trim()).length;
export function validAlert(body: string): boolean {
  return chars(body) > 0 && chars(body) <= ALERT_LIMIT;
}
export function validTeacherName(name: string): boolean {
  const length = Array.from(name.trim()).length;
  return length > 0 && length <= 40;
}
export function templateBlanks(template: string): number {
  return template.split('_').length - 1;
}
export function fillTemplate(template: string, blanks: string[]): string {
  let index = 0;
  return template.replace(/_/g, () => blanks[index++]?.trim() ?? '');
}
export function validBanner(body: string): boolean {
  return chars(body) > 0 && chars(body) <= BANNER_LIMIT;
}
export function boardEntries(entries: string[]): string[] {
  return entries.map(entry => entry.trim()).filter(Boolean);
}
export function moveEntry(entries: string[], from: number, to: number): string[] {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= entries.length || to >= entries.length) return entries;
  const next = [...entries];
  next.splice(to, 0, next.splice(from, 1)[0]);
  return next;
}
// Splits pasted text into announcement lines, dropping blank lines and "1." / "2、" / "(3)" style numbering.
export function pastedLines(text: string): string[] {
  return text.split(/\r?\n/).map(line => line.replace(/^\s*[(（]?\d+\s*[.、)）．]\s*/, '').trim()).filter(Boolean);
}
export function validBoard(title: string, entries: string[]): boolean {
  const list = boardEntries(entries);
  return chars(title) <= 30 && list.length > 0 && list.length <= BOARD_ENTRIES && list.every(entry => chars(entry) <= BOARD_ENTRY_LIMIT);
}
export function validNote(text: string): boolean {
  return chars(text) > 0 && chars(text) <= NOTE_LIMIT;
}
export const pad = (value: number) => String(value).padStart(2, '0');
// Values for <input type="datetime-local">, in the teacher's local time.
export function localInput(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export const localDate = (ms: number) => localInput(ms).slice(0, 10);
export function endOfDay(ms: number): string {
  return localDate(ms) + 'T23:59';
}
// Moves a local "YYYY-MM-DDTHH:mm" by whole calendar days.
export function shiftDays(value: string, days: number): string {
  const d = new Date(value); d.setDate(d.getDate() + days);
  return localInput(d.getTime());
}
// "HH:mm" at least 10 minutes ahead, on the 5-minute grid.
export function soonTime(now: number): string {
  return localInput(Math.ceil((now + 600_000) / 300_000) * 300_000).slice(11);
}
// Today's time "HH:mm" as an absolute instant.
export function todayAt(now: number, time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  const d = new Date(now); d.setHours(hours, minutes, 0, 0);
  return d.getTime();
}
// The next "HH:mm" after from, today or tomorrow, as a local input value.
export const nextAt = (from: number, time: string) => shiftDays(`${localDate(from)}T${time}`, todayAt(from, time) > from ? 0 : 1);
// End dates can be picked up to this many days ahead.
export const END_DAYS = 365;
// An empty endAt means the end of the day the item starts, which is today unless it is scheduled.
export function endError(endAt: string, now: number, start = now): string {
  const end = Date.parse(endAt || endOfDay(start));
  if (Number.isNaN(end) || end <= now) return '结束时间已过';
  if (end <= start) return '结束时间需晚于发布时间';
  if (end > now + (END_DAYS + 1) * 86_400_000) return '最多显示一年';
  return '';
}
export function publishError(publishAt: string, now: number): string {
  return publishAt && Date.parse(publishAt) <= now ? '发布时间已过' : '';
}
export const COUNTDOWN_DAYS = 366;
// Whole calendar days from today to a "YYYY-MM-DD" date.
export function daysUntil(date: string, now: number): number {
  const [y, m, d] = date.split('-').map(Number);
  const today = new Date(now);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 86_400_000);
}
export function countdownError(mode: 'duration' | 'until' | 'days', minutes: number, until: string, now: number, date = ''): string {
  if (mode === 'days') {
    if (!date) return '';
    const days = daysUntil(date, now);
    return days < 0 ? '日期已过' : days > COUNTDOWN_DAYS ? `最多倒数 ${COUNTDOWN_DAYS} 天` : '';
  }
  if (mode === 'duration') return Number.isInteger(minutes) && minutes >= 1 && minutes <= 720 ? '' : '请填写 1–720 分钟';
  const end = todayAt(now, until);
  if (end <= now) return '结束时间已过';
  return end - now > 12 * 3_600_000 ? '倒计时最长 12 小时' : '';
}
export const weekday = (date: Date) => '周' + '日一二三四五六'[date.getDay()];
export function clockText(value: string, now: number): string {
  const d = new Date(value); const today = new Date(now);
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return d.toDateString() === today.toDateString() ? hm : `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
}
export function remaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600), m = Math.floor(total % 3600 / 60), s = total % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

// A subject in the shared list; a rest subject (lunch, a long break) takes no lesson number.
export interface Subject { id: string; label: string; rest: boolean; builtin: boolean }
// What the list holds before the server's arrives, and always: the built-in subjects can neither be renamed nor deleted.
export const SUBJECTS: Subject[] = [
  ['english', '英语 English'], ['chinese', '语文 Chinese'], ['math', '数学 Math'], ['physics', '物理 Physics'], ['biology', '生物 Biology'],
  ['chemistry', '化学 Chemistry'], ['history', '历史 History'], ['pe', '体育 PE'], ['morality', '道德与法治'], ['art', '艺术 Art/Music'],
  ['it', '信息科技 IT'], ['elective', '选修 Optional'], ['club', '社团 Club'], ['lunch', '午餐 Lunch'],
].map(([id, label]) => ({ id, label, rest: id === 'lunch', builtin: true }));
export const SCHOOL_DAYS = ['周一', '周二', '周三', '周四', '周五'];
export const DAY_PERIODS = 12;
// Monday to Friday, each an ordered list of subject ids.
export type Week = string[][];
export const emptyWeek = (): Week => SCHOOL_DAYS.map(() => []);
// One duty job and who does it Monday to Friday ('' when nobody); the classroom shows the day's jobs as the first note.
export interface Duty { task: string; days: string[] }
export const DUTY_LIMIT = 8;
// What the 课表/值日 tab edits for one class.
export type Timetable = { days: Week; duties: Duty[] };
export interface Schedule { makeup_days?: Record<string, number>; classroom_id: string; days: Week; duties: Duty[]; teacher_name: string; updated_at: string }
export function patchSchedule(schedules: Schedule[], row: Schedule): Schedule[] {
  const { classroom_id, days, duties, teacher_name, updated_at } = row;
  const makeup_days = row.makeup_days ?? schedules.find(item => item.classroom_id === classroom_id)?.makeup_days;
  return [...schedules.filter(item => item.classroom_id !== classroom_id), { classroom_id, days, duties, teacher_name, updated_at, makeup_days }];
}
// The grade's lesson times: for Monday to Friday, "HH:mm-HH:mm" of lesson 1, 2, 3 and so on. Rest rows are not counted.
export type Bells = string[][];
const LESSONS = ['08:30-09:10', '09:25-10:05', '10:20-11:00', '11:15-11:50', '12:40-13:20', '13:35-14:15', '14:30-15:10', '15:25-16:05'];
// Before the server's bells arrive: eight lessons a day, and on Wednesday a ninth after a 10-minute break.
export const DEFAULT_BELLS: Bells = [1, 2, 3, 4, 5].map(day => day === 3 ? [...LESSONS, '16:15-16:55'] : [...LESSONS]);
export const BELL_LIMIT = 12;
export function inLesson(now: number, bells: Bells, weekday = new Date(now).getDay()): boolean {
  const date = new Date(now);
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return weekday >= 1 && weekday <= 5 && (bells[weekday - 1] ?? []).some(range => time >= range.slice(0, 5) && time < range.slice(6));
}
// A bell day is valid when each lesson ends after it starts and the next starts no earlier.
export const bellsError = (bells: Bells): boolean => bells.some(day => day.some((range, at) => range.slice(0, 5) >= range.slice(6) || (at > 0 && range.slice(0, 5) < day[at - 1].slice(6))));
const minutes = (time: string) => +time.slice(0, 2) * 60 + +time.slice(3);
const clock = (total: number) => `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
// Moving a lesson's start moves it and every later lesson that day by the same amount; false when that would leave the day.
export function shiftBells(day: string[], at: number, start: string): string[] | false {
  const delta = minutes(start) - minutes(day[at].slice(0, 5));
  const moved = day.map((range, index) => index < at ? [minutes(range.slice(0, 5)), minutes(range.slice(6))] : [minutes(range.slice(0, 5)) + delta, minutes(range.slice(6)) + delta]);
  return moved.every(([from, to]) => from >= 0 && to < 1440) && moved.map(([from, to]) => `${clock(from)}-${clock(to)}`);
}
// Jobs as saved: trimmed, and blank rows dropped.
export const dutyRows = (duties: Duty[]): Duty[] => duties.map(duty => ({ task: duty.task.trim(), days: duty.days.map(name => name.trim()) }))
  .filter(duty => duty.task || duty.days.some(Boolean));

// A class's birthdays as "MM-DD" without the year; the classroom greets them on the day, weekend ones on Friday.
export interface Birthday { name: string; date: string }
export interface BirthdayList { classroom_id: string; students: Birthday[]; teacher_name: string; updated_at: string }
export const BIRTHDAY_LIMIT = 80;
export const monthDays = (month: number) => new Date(2000, month, 0).getDate();
// "1/2", "1-2", "1.2", "1月2日" or a full date such as "2013/1/2" as "01-02"; empty when it is not a real day.
export function monthDay(text: string): string {
  const found = /^(?:\d{4}[/.-])?(\d{1,2})[/.\-月](\d{1,2})日?$/.exec(text.trim());
  if (!found) return '';
  const [month, day] = [+found[1], +found[2]];
  return month >= 1 && month <= 12 && day >= 1 && day <= monthDays(month) ? `${pad(month)}-${pad(day)}` : '';
}
export function patchBirthdays(lists: BirthdayList[], row: BirthdayList): BirthdayList[] {
  const { classroom_id, students, teacher_name, updated_at } = row;
  return [...lists.filter(item => item.classroom_id !== classroom_id), { classroom_id, students, teacher_name, updated_at }];
}
// Rows copied from a spreadsheet: one student per line with a date such as 2013/1/2 or 1月2日. Number-only cells (a row number) are dropped,
// and with several name cells the first and last are kept, so "胡昊凯 | Hu, Hao Kai | Martin" becomes "胡昊凯 Martin". Lines without a date are skipped.
export function pastedBirthdays(text: string): Birthday[] {
  return text.split(/\r?\n/).flatMap(line => {
    const cells = (line.includes('\t') ? line.split('\t') : line.split(/\s+/)).map(cell => cell.trim()).filter(Boolean);
    let date = '';
    const names = cells.filter(cell => {
      if (/^(?:\d{4}[/.-])?\d{1,2}[/.\-月]\d{1,2}日?$/.test(cell)) { date ||= monthDay(cell); return false; }
      return !/^\d+$/.test(cell);
    });
    const name = (names.length > 1 ? `${names[0]} ${names.at(-1)}` : names[0] ?? '').slice(0, 40);
    return date && name ? [{ name, date }] : [];
  });
}

export type FeedbackKind = 'feature' | 'bug' | 'other';
export type FeedbackStatus = 'open' | 'doing' | 'install' | 'done' | 'declined';
export const FEEDBACK_KINDS: Record<FeedbackKind, string> = { feature: '新功能', bug: '问题 Bug', other: '其他' };
export const FEEDBACK_STATUSES: Record<FeedbackStatus, string> = { open: '待处理', doing: '处理中', install: '开发完成，待安装', done: '已完成', declined: '已拒绝' };
export type FeedbackComment = { id: string; body: string; teacher_name: string; maintainer: boolean; created_at: string };
export type Feedback = {
  id: string; kind: FeedbackKind; body: string; teacher_name: string; status: FeedbackStatus;
  created_at: string; updated_at: string; replied_at: string | null; feedback_comments: FeedbackComment[];
};
