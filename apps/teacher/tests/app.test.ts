// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { serverNow, syncClock } from '../lib/clock';
import App from '../app/page';
import { OnScreen } from '../app/on-screen';
import { Devices } from '../app/devices';
import { DirectorClaimPrompt, HomeroomPanel } from '../app/homeroom';
import { CLASSROOM_IDS, type Classroom, type DisplayItem } from '../lib/domain';

let root: Root;
let host: HTMLDivElement;
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  localStorage.clear();
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(createElement(App)));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
async function click(text: string, root: ParentNode = host) {
  const button = Array.from(root.querySelectorAll('button')).find(b => b.textContent?.trim() === text);
  if (!button) throw new Error('Missing button: ' + text);
  await act(async () => button.click());
}
async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    Reflect.set(HTMLInputElement.prototype, 'value', value, input);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
it('reorders announcement lines by accessible buttons', async () => {
  await click('公告板');
  await type(host.querySelector<HTMLInputElement>('[aria-label="第 1 条"]')!, '第一条');
  await click('添加一条');
  await type(host.querySelector<HTMLInputElement>('[aria-label="第 2 条"]')!, '第二条');
  const down = host.querySelector<HTMLButtonElement>('[aria-label="下移第 1 条"]')!;
  await act(async () => down.click());
  expect(host.querySelector<HTMLInputElement>('[aria-label="第 1 条"]')!.value).toBe('第二条');
  expect(host.querySelector<HTMLInputElement>('[aria-label="第 2 条"]')!.value).toBe('第一条');
});
it('signs every type with the teacher\'s own name unless changed', async () => {
  await act(async () => root.unmount());
  localStorage.setItem('broadcast-teacher-session-v2', '王老师');
  root = createRoot(host); await act(async () => root.render(createElement(App)));
  for (const kind of ['全屏广播', '横幅', '公告板', '便签', '倒计时']) {
    await click(kind);
    expect(host.querySelector<HTMLInputElement>('[aria-label="署名"]')!.value).toBe('王老师');
  }
  const sign = host.querySelector<HTMLInputElement>('[aria-label="署名"]')!;
  await type(sign, '李老师'); await click('全屏广播');
  expect(host.querySelector<HTMLInputElement>('[aria-label="署名"]')!.value).toBe('李老师');
  await type(host.querySelector<HTMLInputElement>('[aria-label="署名"]')!, ' ');
  expect(host.querySelector<HTMLInputElement>('[aria-label="署名"]')!.className).toContain('invalid');
});
it('keeps recipients across grades and toggles each grade separately', async () => {
  expect(host.querySelector('.classrooms-section .section-heading [aria-label="选择年级"]')).not.toBeNull();
  const markedGrades = () => [...host.querySelectorAll('.grade-picker [data-has-selection]')].map(button => button.textContent);
  expect(markedGrades()).toEqual([]);
  await click('G8');
  await click('九年级');
  expect([...host.querySelectorAll('.class-number')].map(el => el.textContent)).toEqual(['9-1','9-2','9-3','9-4','9-5','9-6','9-7']);
  expect(host.querySelectorAll('.class-card.selected')).toHaveLength(0);
  expect(markedGrades()).toEqual(['八年级']);
  await click('G9');
  expect(host.querySelectorAll('.class-card.selected')).toHaveLength(7);
  expect(markedGrades()).toEqual(['八年级', '九年级']);
  expect(host.querySelector('.selected-count strong')?.textContent).toBe('13');
  expect(host.querySelector('.other-recipients')?.textContent).toContain('8-1');
  await click('八年级');
  expect(host.querySelectorAll('.class-card.selected')).toHaveLength(6);
  await click('G8');
  expect(markedGrades()).toEqual(['九年级']);
  expect(host.querySelectorAll('.class-card.selected')).toHaveLength(0);
  expect(host.querySelector('.selected-count strong')?.textContent).toBe('7');
  await act(async () => host.querySelector<HTMLButtonElement>('.class-card')!.click());
  await click('九年级');
  expect(host.querySelectorAll('.class-card.selected')).toHaveLength(7);
  expect(host.querySelector('.selected-count strong')?.textContent).toBe('8');
  await click('清空全部');
  expect(markedGrades()).toEqual([]);
  expect(host.querySelectorAll('.class-card.selected')).toHaveLength(0);
  expect(host.querySelector('.other-recipients')).toBeNull();
});
it('keeps the file and recipients when switching grades, including hidden unbound rooms', async () => {
  await click('文件传输');
  const input = host.querySelector<HTMLInputElement>('#classroom-file')!;
  const file = new File(['test'], '练习.pdf');
  Object.defineProperty(input, 'files', { value: [file] });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
  await click('G8');
  await click('九年级');
  expect(host.querySelector('.grade-picker [data-has-selection]')?.textContent).toBe('八年级');
  expect(host.querySelector('.file-input-label')?.textContent).toContain(file.name);
  expect(host.querySelector('.other-recipients')?.textContent).toContain('8-1');
  await click('G9');
  await click('八年级');
  expect(host.querySelectorAll('.class-card.selected')).toHaveLength(6);
  expect(host.querySelector('.other-recipients')?.textContent).toContain('9-7');
  await click('G8');
  expect(host.querySelector('.file-upload .error')?.textContent).toContain('9-7');
  await click('清空全部');
  expect(host.querySelector('.file-upload .error')).toBeNull();
  expect(input.files?.[0]).toBe(file);
});
it('collects every blank before replacing the broadcast text', async () => {
  await click('请人到办公室');
  const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('.blank-input'));
  expect(inputs).toHaveLength(2);
  const submit = Array.from(document.querySelectorAll('button')).find(b => b.textContent?.trim() === '填入广播') as HTMLButtonElement;
  expect(submit.disabled).toBe(true);
  await type(inputs[0], '张小明');
  await type(inputs[1], '二楼');
  expect(submit.disabled).toBe(false);
  await act(async () => submit.click());
  expect(host.querySelector('textarea')?.value).toBe('请张小明到二楼办公室');
  expect(document.querySelector('.blank-input')).toBeNull();
});
it('remembers the voice through text-only mode', async () => {
  const selected = () => host.querySelector('[aria-label="播报次数"] [aria-pressed="true"]')?.textContent;
  expect(selected()).toBe('1 遍');
  const voices = () => host.querySelectorAll<HTMLInputElement>('input[name="voice"]');
  await act(async () => voices()[1].click());
  await click('仅文字');
  expect(selected()).toBe('仅文字');
  expect(voices()).toHaveLength(0);
  expect(host.textContent).not.toContain('试听');
  await click('2 遍');
  expect(selected()).toBe('2 遍');
  expect(voices()[1].checked).toBe(true);
  await click('3 遍');
  expect(selected()).toBe('3 遍');
});
it('picks the type first and shows only the options that apply', async () => {
  const radio = (label: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('.kind-card')).find(b => b.textContent === label)!;
  expect(radio('全屏广播').getAttribute('aria-pressed')).toBe('true');
  expect([...host.querySelectorAll('[aria-label="播报次数"] button')].map(b => b.textContent)).toEqual(['仅文字', '1 遍', '2 遍', '3 遍']);
  await act(async () => radio('横幅').click());
  expect(host.textContent).toContain('横幅内容'); expect(host.textContent).toContain('屏幕底部');
  expect(host.textContent).not.toContain('播报次数'); expect(host.textContent).not.toContain('试听');
  await act(async () => radio('公告板').click());
  expect(host.querySelector('[aria-label="结束日期"]')).not.toBeNull(); expect(host.textContent).not.toContain('定时显示');
  expect(host.textContent).not.toContain('试听');
  expect(host.textContent).not.toContain('朗读');
  await click('添加一条'); expect(host.querySelectorAll('.entry-row')).toHaveLength(2);
  const entries = () => Array.from(host.querySelectorAll<HTMLInputElement>('.entry-row input'));
  const press = (input: HTMLInputElement, isComposing = false) => act(async () => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, isComposing }));
  });
  await type(entries()[0], '明天穿校服');
  await press(entries()[0], true); expect(entries()).toHaveLength(2);
  await press(entries()[0]);
  expect(entries().map(input => input.value)).toEqual(['明天穿校服', '', '']);
  expect(document.activeElement).toBe(entries()[1]);
  await act(async () => radio('倒计时').click());
  expect(host.querySelector('[aria-label="目标日期（年/月/日）"]')).not.toBeNull();
  await click('按时长'); expect(host.textContent).toContain('25 分钟');
  await act(async () => radio('便签').click());
  const send = Array.from(host.querySelectorAll('button')).find(b => b.textContent?.trim() === '贴上便签');
  expect(send?.disabled).toBe(true);
});
it('keeps each draft when switching types', async () => {
  const radio = (label: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('.kind-card')).find(b => b.textContent === label)!;
  await click('戴好红领巾');
  await act(async () => radio('横幅').click()); expect(host.querySelector('textarea')?.value).toBe('');
  await act(async () => radio('全屏广播').click()); expect(host.querySelector('textarea')?.value).toBe('戴好红领巾');
});
it('folds each class on the on-screen tab and removes ticked items together', async () => {
  const now = Date.now(); const onRemove = vi.fn(async () => true);
  const rooms: Classroom[] = ['8-1', '8-2', '8-3'].map(id => ({ id, device_id: null, device_name: null, connected: false, last_seen_at: null }));
  const note = (id: string, request: string, classroom: string, text: string): DisplayItem => ({ id, request_id: request, classroom_id: classroom, kind: 'note',
    content: { text, color: 'yellow' }, starts_at: new Date(now).toISOString(), ends_at: new Date(now + 3_600_000).toISOString(), teacher_name: '李老师',
    created_at: new Date(now).toISOString() });
  const items = [note('a1', 'a', '8-1', '带水杯'), note('a2', 'a', '8-2', '带水杯'), note('b', 'b', '8-1', '交作业')];
  await act(async () => root.render(createElement(OnScreen, { items, rooms, classes: CLASSROOM_IDS, known: false, now, ready: true, busy: '', onRemove, onEdit: vi.fn(), onCopy: vi.fn(), onError: vi.fn() })));
  const headings = () => Array.from(host.querySelectorAll<HTMLButtonElement>('.screen-heading'));
  expect(headings()[0].getAttribute('aria-expanded')).toBe('false'); expect(host.textContent).not.toContain('带水杯');
  expect(headings()[2].disabled).toBe(true); expect(headings()[2].textContent).toContain('没有显示内容');
  await act(async () => headings()[0].click()); expect(host.textContent).toContain('带水杯');
  expect(host.querySelector('.selection-bar')).toBeNull();
  const select = (text: string) => act(async () => Array.from(host.querySelectorAll<HTMLButtonElement>('.screen-select')).find(b => b.textContent?.includes(text))!.click());
  await select('交作业'); expect(host.querySelector('.selection-bar')?.textContent).toContain('已选择 1 项');
  await click('选中全部 2 个班级'); expect(host.querySelector('.selection-bar')?.textContent).toContain('已选择 3 项');
  await click('取消全部 2 个班级'); await click('选中全部 2 个班级');
  await click('移除', host.querySelector('.selection-bar')!);
  expect(onRemove).toHaveBeenCalledWith(['b', 'a1', 'a2']); expect(host.querySelector('.selection-bar')).toBeNull();
  await act(async () => headings()[0].click()); expect(host.textContent).not.toContain('带水杯');
});
it('edits items that show the same thing, and hides boards that have not appeared yet', async () => {
  const now = Date.now(); const onEdit = vi.fn(async () => true);
  const rooms: Classroom[] = ['8-1', '8-2'].map(id => ({ id, device_id: null, device_name: null, connected: false, last_seen_at: null }));
  const at = (ms: number) => new Date(ms).toISOString();
  const content = { title: '通知', entries: ['带水杯'], theme: 'plain' as const };
  const board = (id: string, classroom: string, start: number, title = content.title): DisplayItem => ({ id, request_id: id[0], classroom_id: classroom, kind: 'board',
    content: { ...content, title }, starts_at: at(start), ends_at: at(now + 3_600_000), teacher_name: '李老师', created_at: at(now) });
  // A realtime update lists the content keys in another order than the overview.
  const reordered: DisplayItem = { ...board('a2', '8-2', now), kind: 'board', content: Object.fromEntries(Object.entries(content).reverse()) as typeof content };
  const items = [board('a1', '8-1', now), reordered, board('b', '8-1', now, '作业'), board('later', '8-2', now + 600_000, '明天的')];
  await act(async () => root.render(createElement(OnScreen, { items, rooms, classes: CLASSROOM_IDS, known: false, now, ready: true, busy: '', onRemove: vi.fn(), onEdit, onCopy: vi.fn(), onError: vi.fn() })));
  const headings = () => Array.from(host.querySelectorAll<HTMLButtonElement>('.screen-heading'));
  await act(async () => headings()[0].click()); await act(async () => headings()[1].click());
  expect(host.textContent).not.toContain('明天的');
  const select = (text: string, index = 0) => act(async () => Array.from(host.querySelectorAll<HTMLButtonElement>('.screen-select')).filter(b => b.textContent?.includes(text))[index].click());
  await click('选中全部 2 个班级');
  expect(host.querySelector('.selection-bar')?.textContent).toContain('编辑');
  await select('作业'); expect(host.querySelector('.selection-bar')?.textContent).not.toContain('编辑');
  await select('作业'); await click('编辑', host.querySelector('.selection-bar')!);
  const entry = document.querySelector<HTMLInputElement>('.edit-card [aria-label="第 1 条"]')!;
  expect(entry.value).toBe('带水杯');
  await type(entry, '带水杯和雨伞');
  await click('保存', document.querySelector('.edit-card')!);
  expect(onEdit).toHaveBeenCalledWith(['a1', 'a2'], { ...content, entries: ['带水杯和雨伞'] }, at(now + 3_600_000));
  expect(document.querySelector('.edit-card')).toBeNull(); expect(host.querySelector('.selection-bar')).toBeNull();
});
it('lists scheduled notes with their start and copies ticked items to other classes', async () => {
  const now = Date.now(); const onCopy = vi.fn(async () => true);
  const rooms: Classroom[] = ['8-1', '8-2'].map(id => ({ id, device_id: null, device_name: null, connected: false, last_seen_at: null }));
  const at = (ms: number) => new Date(ms).toISOString();
  const note = (id: string, request: string, classroom: string, start: number): DisplayItem => ({ id, request_id: request, classroom_id: classroom, kind: 'note',
    content: { text: '下午带伞', color: 'blue' }, starts_at: at(start), ends_at: at(now + 7_200_000), teacher_name: '李老师', created_at: at(now) });
  const items = [note('a1', 'a', '8-1', now + 3_600_000), note('a2', 'a', '8-2', now + 3_600_000), note('b', 'b', '8-1', now)];
  await act(async () => root.render(createElement(OnScreen, { items, rooms, classes: CLASSROOM_IDS, known: false, now, ready: true, busy: '', onRemove: vi.fn(), onEdit: vi.fn(), onCopy, onError: vi.fn() })));
  await act(async () => host.querySelector<HTMLButtonElement>('.screen-heading')!.click());
  expect(host.querySelectorAll('.screen-item')).toHaveLength(2); expect(host.querySelector('.screen-item .blue')?.textContent).toContain('发布');
  for (const button of Array.from(host.querySelectorAll<HTMLButtonElement>('.screen-select'))) await act(async () => button.click());
  await click('选中全部 2 个班级');
  await click('复制', host.querySelector('.selection-bar')!);
  const dialog = document.querySelector('.template-card')!;
  expect(dialog.textContent).toContain('复制 2 项到');
  const confirm = () => Array.from(dialog.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent === '复制')!;
  expect(confirm().disabled).toBe(true);
  await click('8-4', dialog); await click('8-3', dialog);
  await click('九年级', dialog);
  expect(dialog.querySelector('.grade-picker [data-has-selection]')?.textContent).toBe('八年级');
  expect(dialog.querySelector('.other-recipients')?.textContent).toContain('8-3、8-4');
  await click('G9', dialog);
  expect(dialog.querySelectorAll('.class-card.selected')).toHaveLength(7);
  await click('G9', dialog);
  await click('9-7', dialog);
  await click('八年级', dialog);
  expect(dialog.querySelectorAll('.class-card.selected')).toHaveLength(2);
  await act(async () => confirm().click());
  expect(onCopy).toHaveBeenCalledWith(['a1', 'b', 'a2'], ['8-3', '8-4', '9-7']);
  expect(document.querySelector('.template-card')).toBeNull(); expect(host.querySelector('.selection-bar')).toBeNull();
});
it('retains selected source items across grades and reports hidden selections', async () => {
  const now = Date.now();
  const rooms: Classroom[] = ['8-1', '9-1'].map(id => ({ id, device_id: null, device_name: null, connected: false, last_seen_at: null }));
  const items: DisplayItem[] = rooms.map(({ id }) => ({ id, request_id: id, classroom_id: id, kind: 'note',
    content: { text: id, color: 'blue' }, starts_at: new Date(now).toISOString(), ends_at: new Date(now + 60000).toISOString(),
    teacher_name: '李老师', created_at: new Date(now).toISOString() }));
  const render = (room: Classroom) => act(async () => root.render(createElement(OnScreen, { items, rooms: [room], classes: CLASSROOM_IDS,
    known: true, now, ready: true, busy: '', onRemove: vi.fn(), onEdit: vi.fn(), onCopy: vi.fn(), onError: vi.fn() })));
  for (const room of rooms) {
    await render(room);
    await act(async () => host.querySelector<HTMLButtonElement>('.screen-heading')!.click());
    await act(async () => host.querySelector<HTMLButtonElement>('.screen-select')!.click());
  }
  expect(host.querySelector('.other-picked')?.textContent).toContain('8-1');
  expect(host.querySelector('.selection-bar strong')?.textContent).toBe('2');
  await render(rooms[0]);
  expect(host.querySelector('.screen-select')?.getAttribute('aria-pressed')).toBe('true');
});
it('fills the morning meeting template and schedules a board for later', async () => {
  const radio = (label: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('.kind-card')).find(b => b.textContent === label)!;
  await act(async () => radio('公告板').click());
  await click('晨会通知');
  expect(host.querySelector<HTMLInputElement>('[aria-label="公告标题"]')?.value).toBe('晨会通知');
  const time = (label: string) => [host.querySelector<HTMLSelectElement>(`[aria-label="${label}（时）"]`)!.value, host.querySelector<HTMLSelectElement>(`[aria-label="${label}（分）"]`)!.value].join(':');
  expect(time('结束时间')).toBe('08:30');
  expect(host.querySelector('[aria-label="发布日期"]')).toBeNull();
  await click('定时');
  expect(host.querySelector('[aria-label="发布日期"]')).not.toBeNull();
  expect(Array.from(host.querySelectorAll('button')).some(b => b.textContent?.trim() === '定时发布')).toBe(true);
  expect(Array.from(host.querySelectorAll('button')).some(b => b.textContent?.trim() === '存草稿')).toBe(true);
  await click('立即');
  expect(host.querySelector('[aria-label="发布日期"]')).toBeNull();
});
it('builds a weekly schedule day by day and keeps it across tabs', async () => {
  await click('班务'); expect(host.querySelector('.day-tabs')).toBeNull();
  await click('8-2'); expect(localStorage.getItem('broadcast-schedule-class')).toBe('8-2');
  const day = (label: string) => act(async () => Array.from(host.querySelectorAll<HTMLButtonElement>('.day-tabs button')).find(b => b.textContent?.startsWith(label))!.click());
  await day('周一');
  for (const subject of ['英语 English', '数学 Math', '午餐 Lunch']) await click(subject);
  const selects = () => Array.from(host.querySelectorAll<HTMLSelectElement>('.period-select')).map(select => select.value);
  expect(selects()).toEqual(['english', 'math', 'lunch']);
  await act(async () => (host.querySelector('[aria-label="删除第 2 节"]') as HTMLButtonElement).click());
  expect(selects()).toEqual(['english', 'lunch']);
  await day('周二'); expect(selects()).toEqual([]); await click('体育 PE');
  expect(host.querySelector('.day-tabs')?.textContent).toContain('周一1 节');
  await click('发布'); await click('班务');
  expect(host.querySelector('.day-tabs')?.textContent).toContain('周二1 节');
  const save = () => Array.from(host.querySelectorAll('button')).find(b => b.textContent?.includes('保存 8-2 课表/值日'))!;
  expect(save().disabled).toBe(true);
  await day('周二'); await click('添加一项');
  await type(host.querySelector<HTMLInputElement>('[aria-label="第 1 项值日"]')!, '白板');
  await type(host.querySelector<HTMLInputElement>('[aria-label="周二白板值日生"]')!, 'Penny');
  await day('周三'); expect(host.querySelector<HTMLInputElement>('[aria-label="周三白板值日生"]')!.value).toBe('');
  await type(host.querySelector<HTMLInputElement>('[aria-label="第 1 项值日"]')!, '');
  await type(host.querySelector<HTMLInputElement>('[aria-label="周三第 1 项值日生"]')!, 'Eva');
  expect(host.querySelector('.duty-task.invalid')).not.toBeNull();
});
it('leaves rest rows out of the lesson numbers and the day\'s count, and takes a typed subject that already exists', async () => {
  await click('班务'); await click('8-2');
  await act(async () => Array.from(host.querySelectorAll<HTMLButtonElement>('.day-tabs button')).find(b => b.textContent?.startsWith('周一'))!.click());
  for (const subject of ['英语 English', '午餐 Lunch', '体育 PE']) await click(subject);
  const numbers = () => Array.from(host.querySelectorAll('.period-list .entry-number')).map(number => number.textContent);
  expect(numbers()).toEqual(['1', '', '2']);
  expect(host.querySelector('.day-tabs')?.textContent).toContain('周一2 节');
  await type(host.querySelector<HTMLInputElement>('[aria-label="新课程名称"]')!, 'pe');
  await act(async () => host.querySelector<HTMLFormElement>('.subject-add')!.requestSubmit());
  expect(Array.from(host.querySelectorAll<HTMLSelectElement>('.period-select')).map(select => select.value)).toEqual(['english', 'lunch', 'pe', 'pe']);
  expect(numbers()).toEqual(['1', '', '2', '3']);
});
it('reorders schedule periods up and down with accessible buttons', async () => {
  await click('班务'); await click('8-2');
  await act(async () => Array.from(host.querySelectorAll<HTMLButtonElement>('.day-tabs button')).find(b => b.textContent?.startsWith('周一'))!.click());
  for (const subject of ['英语 English', '午餐 Lunch', '体育 PE']) await click(subject);
  const selects = () => Array.from(host.querySelectorAll<HTMLSelectElement>('.period-select')).map(select => select.value);
  const numbers = () => Array.from(host.querySelectorAll('.period-list .entry-number')).map(number => number.textContent);
  expect(host.querySelector<HTMLButtonElement>('[aria-label="上移第 1 节"]')!.disabled).toBe(true);
  expect(host.querySelector<HTMLButtonElement>('[aria-label="下移第 3 节"]')!.disabled).toBe(true);
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="上移第 3 节"]')!.click());
  expect(selects()).toEqual(['english', 'pe', 'lunch']);
  expect(numbers()).toEqual(['1', '2', '']);
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="下移第 1 节"]')!.click());
  expect(selects()).toEqual(['pe', 'english', 'lunch']);
});
it('combines birthdays and schedules under class affairs with one class selection and preserved drafts', async () => {
  expect([...host.querySelectorAll('nav[aria-label="主要导航"] button')].map(b => b.textContent?.trim()))
    .toEqual(['发布', '正在显示', '广播历史', '文件传输', '班务']);
  await click('班务'); await click('8-2');
  await click('英语 English');
  await click('生日');
  expect(host.querySelectorAll('.schedule-classes')).toHaveLength(1);
  expect(host.querySelector('.grade-heading [aria-label="选择年级"]')).not.toBeNull();
  expect(host.querySelector('.weekend-schedule')).toBeNull();
  expect(host.querySelector('.schedule-classes [aria-pressed="true"]')?.textContent).toBe('8-2');
  expect(host.textContent).toContain('8-2 学生生日');
  await type(host.querySelector<HTMLInputElement>('[aria-label="第 1 位姓名"]')!, '张三');
  await type(host.querySelector<HTMLInputElement>('[aria-label="第 1 位生日（月）"]')!, '5');
  await type(host.querySelector<HTMLInputElement>('[aria-label="第 1 位生日（日）"]')!, '12');
  await click('8-3');
  expect(host.textContent).toContain('8-3 学生生日');
  expect(host.querySelector<HTMLInputElement>('[aria-label="第 1 位姓名"]')!.value).toBe('');
  await click('课表/值日');
  expect(host.querySelectorAll('.period-select')).toHaveLength(0);
  await click('8-2');
  expect([...host.querySelectorAll<HTMLSelectElement>('.period-select')].map(s => s.value)).toEqual(['english']);
  await click('生日');
  expect(host.querySelector<HTMLInputElement>('[aria-label="第 1 位姓名"]')!.value).toBe('张三');
  expect(host.querySelector<HTMLInputElement>('[aria-label="第 1 位生日（月）"]')!.value).toBe('5');
  expect(host.querySelector<HTMLInputElement>('[aria-label="第 1 位生日（日）"]')!.value).toBe('12');
  await click('发布'); await click('班务');
  expect(host.textContent).toContain('8-2 学生生日');
  expect(host.querySelector<HTMLInputElement>('[aria-label="第 1 位姓名"]')!.value).toBe('张三');
});
it('lets a homeroom teacher clear the screen, hide the timetable and lift a pause', async () => {
  const onHide = vi.fn().mockResolvedValue(true); const onHideSchedule = vi.fn().mockResolvedValue(true);
  const onMute = vi.fn().mockResolvedValue(true);
  const now = Date.parse('2026-11-18T02:00:00Z');
  const room: Classroom = { id: '8-2', device_id: 'pc', device_name: null, connected: true, last_seen_at: null, own: true, manage: true,
    mute_from: '2026-11-18T01:00:00Z', mute_until: '2026-11-18T09:00:00Z' };
  await act(async () => root.render(createElement(HomeroomPanel, { room, now, ready: true, busy: '', onHide, onHideSchedule, onMute })));
  expect(host.textContent).toContain('暂停中');
  await click('一键清屏'); expect(onHide).toHaveBeenCalledWith(true);
  await click('隐藏课表'); expect(onHideSchedule).toHaveBeenCalledWith(true);
  await click('解除暂停'); expect(onMute).toHaveBeenCalledWith(null, null);
  await act(async () => root.render(createElement(HomeroomPanel, { room: { ...room, mute_until: '2026-11-18T01:30:00Z' }, now, ready: true, busy: '', onHide, onHideSchedule, onMute })));
  expect(host.textContent).toContain('正常接收');
  await click('暂停接收');
  await click('暂停', document.body);
  expect(onMute).toHaveBeenLastCalledWith(null, expect.any(String));
});
it('leaves the desktop and timetable buttons to the homeroom teacher of a claimed class', async () => {
  const claimed: Classroom = { id: '8-2', device_id: 'pc', device_name: null, connected: true, last_seen_at: null, manage: false,
    homeroom: { teacher_name: 'Mr. Steven', claimed: true, mine: false } };
  const onRoster = vi.fn().mockResolvedValue(true);
  const onPreview = vi.fn().mockResolvedValue(true);
  const render = (room: Classroom) => act(async () => root.render(createElement(Devices, { onRoster, onPreview, rooms: [room], now: 0, ready: true, busy: '',
    onBack: vi.fn(), onUnbind: vi.fn(), onHide: vi.fn(), onHideSchedule: vi.fn() })));
  const labels = () => [...host.querySelectorAll('button')].map(b => b.textContent);
  await render(claimed);
  expect(host.textContent).toContain('班主任 Mr. Steven');
  expect(labels()).not.toContain('隐藏桌面'); expect(labels()).not.toContain('隐藏课表'); expect(labels()).not.toContain('解绑');
  await render({ ...claimed, manage: true, own: true, can_unbind: true, manages_grade: false, homeroom: { ...claimed.homeroom!, mine: true } });
  expect(labels()).toContain('隐藏桌面'); expect(labels()).toContain('隐藏课表'); expect(labels()).toContain('解绑');
  await click('隐藏留堂名单');
  expect(onRoster).toHaveBeenCalledWith(expect.objectContaining({ id: '8-2' }), false);
  await click('开启监控');
  expect(onPreview).toHaveBeenCalledWith(expect.objectContaining({ id: '8-2' }));
  await render({ ...claimed, own: true, roster_enabled: false, preview_enabled: true });
  await click('显示留堂名单');
  expect(onRoster).toHaveBeenLastCalledWith(expect.objectContaining({ id: '8-2' }), true);
  await click('关闭监控');
  expect(onPreview).toHaveBeenLastCalledWith(expect.objectContaining({ id: '8-2', preview_enabled: true }));
  await render({ ...claimed, id: '9-2', own: true });
  expect(host.textContent).not.toContain('留堂名单');
  await render({ ...claimed, manage: true, own: true, can_unbind: true });
  expect(labels()).toContain('解绑');
  expect(labels()).toContain('隐藏桌面'); expect(labels()).toContain('隐藏课表');
  await render({ ...claimed, manage: true, homeroom: { ...claimed.homeroom!, claimed: false } });
  expect(labels()).not.toContain('隐藏桌面'); expect(labels()).not.toContain('隐藏课表');
});

it('defaults a Saturday makeup to today and uses the selected weekday', async () => {
  const onMakeup = vi.fn().mockResolvedValue(true);
  const now = new Date(2026, 9, 17, 9).getTime();
  const saved = { classroom_id: 'Test', days: [[], [], ['math'], [], []], duties: [], teacher_name: '老师', updated_at: new Date(now).toISOString() };
  const props = { rooms: [{ id: 'Test', device_id: null, device_name: null, connected: false, last_seen_at: null, own: true, can_unbind: true }],
    schedules: [saved], now, ready: true, busy: '', onBack: vi.fn(), onHide: vi.fn(), onHideSchedule: vi.fn(), onUnbind: vi.fn() };
  await act(async () => root.render(createElement(Devices, props)));
  expect(host.querySelector('.weekend-schedule')).toBeNull();
  await act(async () => root.render(createElement(Devices, { ...props, onMakeup })));
  await act(async () => host.querySelector('summary')!.click());
  expect(host.querySelector('[aria-label="调课日期"]')?.textContent).toBe('今天');
  expect([...host.querySelectorAll('[aria-label="调课范围"] option')].map(option => option.textContent)).toEqual(['八年级', '九年级', 'Test 班']);
  for (const [label, value] of [['调课范围', 'Test'], ['沿用课表', '3']]) {
    const select = host.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
    await act(async () => { select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })); });
  }
  await click('确认调课');
  expect(onMakeup).toHaveBeenCalledWith('Test', '2026-10-17', 3);
});

it('lets an unclaimed director set a matching private password', async () => {
  const claim = vi.fn().mockResolvedValue(true);
  await act(async () => root.render(createElement(DirectorClaimPrompt, { grade: '8', busy: '', onClaim: claim })));
  await click('设置密码');
  const password = document.querySelector<HTMLInputElement>('[aria-label="新密码"]')!;
  const repeat = document.querySelector<HTMLInputElement>('[aria-label="再次输入"]')!;
  await type(password, 'private-password');
  await type(repeat, 'different');
  const submit = document.querySelector<HTMLButtonElement>('.claim-form button[type="submit"]')!;
  expect(submit.disabled).toBe(true);
  await type(repeat, 'private-password');
  await act(async () => submit.click());
  expect(claim).toHaveBeenCalledWith('private-password');
});

it('updates the classroom preview without publishing and keeps uncertain recipients separate', async () => {
  await click('G8');
  expect(host.querySelector('.recipient-counts')?.textContent).toContain('6 待确认');
  await click('戴好红领巾');
  const scene = () => host.querySelector('.draft-scene')!;
  expect(scene().textContent).toContain('戴好红领巾');
  await type(host.querySelector<HTMLInputElement>('[aria-label="署名"]')!, '林老师');
  expect(scene().textContent).toContain('林老师 发布');
  await click('仅文字');
  expect(host.querySelector('.preview-caption')?.textContent).toContain('仅显示文字');
  await click('横幅');
  await click('屏幕底部');
  expect(scene().querySelector('.scene-banner.bottom')).not.toBeNull();
  await click('公告板');
  await click('清新');
  await type(host.querySelector<HTMLInputElement>('[aria-label="第 1 条"]')!, '周五运动会');
  expect(scene().querySelector('.board-window .theme-fresh .board-line')?.textContent).toContain('周五运动会');
  expect(scene().querySelector('.board-block small')?.textContent).toBe('林老师 · 至 23:59');
  await click('显示升旗按钮');
  expect(scene().querySelector('.board-flag')?.textContent).toBe('升国旗');
  await click('便签');
  expect(scene().querySelector('.scene-note')).not.toBeNull();
  await click('倒计时');
  await click('按时长');
  await click('全屏');
  expect(scene().querySelector('.scene-timer.full strong')?.textContent).toBe('25:00');
  expect(scene().querySelector('.scene-shrink')?.textContent).toBe('缩小');
});

it('toggles an entire hidden grade and completes a partial selection without duplicates', async () => {
  const state = () => [...host.querySelectorAll('.grade-shortcuts button')].map(button => button.getAttribute('aria-pressed'));
  await act(async () => host.querySelector<HTMLButtonElement>('.class-card')!.click());
  expect(state()).toEqual(['mixed', 'false']);
  await click('G9');
  expect(state()).toEqual(['mixed', 'true']);
  expect(host.querySelector('.class-number')?.textContent).toBe('8-1');
  expect(host.querySelector('.selected-count strong')?.textContent).toBe('8');
  await click('G8');
  expect(host.querySelector('.selected-count strong')?.textContent).toBe('13');
  await click('G9');
  expect(state()).toEqual(['true', 'false']);
  expect(host.querySelector('.selected-count strong')?.textContent).toBe('6');
});

it('shows the full unsent duration in both previews even when enlarged later', async () => {
  await click('倒计时');
  await click('按时长');
  const now = serverNow();
  try {
    await act(async () => syncClock(new Date(now + 5000).toISOString()));
    await click('放大');
    expect([...document.querySelectorAll('.scene-timer strong')].map(el => el.textContent)).toEqual(['25:00', '25:00']);
  } finally {
    await act(async () => syncClock(new Date(now).toISOString()));
  }
});
