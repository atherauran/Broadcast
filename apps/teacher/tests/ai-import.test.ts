import { expect, it } from 'vitest';
import { importPrompt, readDays, readStudents, studentIssues } from '../lib/ai-import';
import { BIRTHDAY_LIMIT, DAY_PERIODS, SUBJECTS } from '../lib/domain';

it('reads fenced replies and keeps uncertain birthday rows for correction', () => {
  const rows = readStudents('结果如下\n```json\n{"students":[{"name":" 小林 ","date":"2月29日"},{"name":"小林","date":"02-29"},{"name":"林","date":"2/30"},null]}\n```\n请核对');
  expect(rows[0]).toEqual({ name: '小林', date: '02-29' });
  expect(studentIssues(rows)).toEqual(['', '姓名和生日重复', '请核对月日', '请核对姓名']);
});
it('rejects malformed, empty or oversized imports without truncation', () => {
  expect(() => readStudents('{"students":[]}')).toThrow();
  expect(() => readStudents(JSON.stringify({ students: Array(BIRTHDAY_LIMIT + 1).fill(null) }))).toThrow();
  expect(() => readDays('{oops}', SUBJECTS)).toThrow();
  expect(() => readDays('{"friday":[]}', SUBJECTS)).toThrow();
  expect(() => readDays(JSON.stringify({ monday: Array(DAY_PERIODS + 1).fill('PE') }), SUBJECTS)).toThrow();
});
it('matches configured subjects and keeps missing cells in their original positions', () => {
  const subjects = [...SUBJECTS, { id: 'custom', label: '机器人', rest: false, builtin: false }];
  expect(importPrompt(subjects)).toContain('机器人');
  expect(readDays('{"Friday":["PE","机器人"],"周二":["数学","English","午餐",null,"绘本","Math"],"周一":[]}', subjects))
    .toEqual([{ index: 1, lessons: ['math', 'english', 'lunch', '', '绘本', 'math'] }, { index: 4, lessons: ['pe', 'custom'] }]);
});
