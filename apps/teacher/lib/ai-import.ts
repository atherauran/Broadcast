import { BIRTHDAY_LIMIT, DAY_PERIODS, SCHOOL_DAYS, monthDay, type Birthday, type Subject } from './domain';

const keys = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];
export type ImportedDay = { index: number; lessons: string[] };

export function importPrompt(subjects?: Subject[]) {
  const common = '请从我提供的图片、PDF 或表格中提取数据。只输出一个 JSON 对象，不要解释。看不清的字段用 null 占位，不猜测、不跳过。';
  if (!subjects) return common + '\n提取每位学生的姓名和生日，保持原顺序。日期只保留 MM-DD，不输出年份、学号或其他个人信息。格式示例：\n{"students":[{"name":"示例姓名","date":"03-15"}]}';
  return common + '\n按周一至周五提取课表，按节次排列，保留午餐和重复课程。不含教师姓名、教室、值日或时间。' +
    '只输出资料中出现的工作日，缺失的整天省略，不要补空数组。课程用下列科目名称，未匹配的保留原文。\n' +
    JSON.stringify(subjects.map(s => s.label)) + '\n使用以下英文键，每天的值为科目名称数组：\n' +
    JSON.stringify(Object.fromEntries(keys.map(key => [key, ['科目名称']])));
}

function readObject(raw: string): Record<string, unknown> {
  const start = raw.indexOf('{'), end = raw.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(raw.slice(start, end + 1));
    } catch { /* Show a short correction instead of the JSON engine error. */ }
  }
  throw new Error('没有找到有效的 JSON 对象，请复制完整回复，检查括号和引号。');
}

export function readStudents(raw: string): Birthday[] {
  const { students } = readObject(raw);
  if (!Array.isArray(students) || !students.length) throw new Error('请提供包含学生姓名和生日的 students 数组。');
  if (students.length > BIRTHDAY_LIMIT) throw new Error(`每班最多 ${BIRTHDAY_LIMIT} 位学生，请检查是否包含其他班级。`);
  return students.map(row => {
    const name = typeof row?.name === 'string' ? row.name.trim() : '';
    const date = typeof row?.date === 'string' ? row.date.trim() : '';
    return { name, date: monthDay(date) || date };
  });
}

export function studentIssues(rows: Birthday[]) {
  return rows.map(({ name, date }, i) => {
    const text = name.trim();
    if (!text || /^(未知|不详|null|[?？]+)$/i.test(text)) return '请核对姓名';
    if (Array.from(text).length > 40) return '姓名不能超过 40 字';
    if (!monthDay(date)) return '请核对月日';
    if (rows.some((row, j) => j < i && row.name.trim() === text && monthDay(row.date) === monthDay(date))) return '姓名和生日重复';
    return '';
  });
}

function matchSubject(text: string, subjects: Subject[]) {
  const key = text.toLowerCase();
  const exact = subjects.find(s => s.id.toLowerCase() === key || s.label.toLowerCase() === key);
  if (exact) return exact.id;
  const matches = subjects.filter(s => s.builtin && s.label.toLowerCase().split(/[ /]+/).includes(key));
  return matches.length === 1 ? matches[0].id : text;
}

export function readDays(raw: string, subjects: Subject[]): ImportedDay[] {
  const input = readObject(raw);
  const days: ImportedDay[] = [];
  SCHOOL_DAYS.forEach((label, index) => {
    const names = [keys[index], label, label.replace('周', '星期')];
    const found = Object.keys(input).filter(key => names.includes(key.toLowerCase()));
    if (!found.length) return;
    if (found.length > 1) throw new Error(`${label}出现多次，请只保留一份。`);
    const lessons = input[found[0]];
    if (!Array.isArray(lessons)) throw new Error(`${label}的课程必须是数组。`);
    if (lessons.length > DAY_PERIODS) throw new Error(`${label}超过 ${DAY_PERIODS} 项，请检查节次。`);
    if (lessons.length) days.push({ index, lessons: lessons.map(item => typeof item === 'string' ? matchSubject(item.trim(), subjects) : '') });
  });
  if (!days.length) throw new Error('没有找到课程，请检查回复中是否包含 monday 至 friday 的课程数组。');
  return days;
}
