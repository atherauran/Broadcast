import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { weeklyTickIndices } from './image.mjs';
import { dateLabel, reportPeriod, summarize } from './stats.mjs';

test('calendar month and inclusive custom dates use school midnight', () => {
  const now = Date.parse('2027-01-31T16:00:00Z'); // February 1 in school time
  const month = reportPeriod(undefined, undefined, now);
  assert.equal(month.startInstant, '2026-12-31T16:00:00.000Z');
  assert.equal(month.endInstant, '2027-01-31T16:00:00.000Z');

  const custom = reportPeriod('2028-02-29', '2028-03-01');
  assert.equal(custom.startInstant, '2028-02-28T16:00:00.000Z');
  assert.equal(custom.endInstant, '2028-03-01T16:00:00.000Z');
  assert.throws(() => reportPeriod('2026-02-29', '2026-03-01'), /Invalid date/);
  assert.throws(() => reportPeriod('2026-11-01'), /both --from and --to/);
  assert.throws(() => reportPeriod('2026-11-02', '2026-11-01'), /on or before/);
});

const period = reportPeriod('2026-11-01', '2026-11-09');

test('weekly axes keep both endpoints and space out cross-month labels', () => {
  const longRange = ['Oct 9–15', 'Oct 16–22', 'Oct 23–29', 'Oct 30–Nov 5', 'Nov 6–12',
    'Nov 13–19', 'Nov 20–26', 'Nov 27–Dec 3', 'Dec 4–10', 'Dec 11–17'];
  assert.deepEqual(weeklyTickIndices(longRange, 383), [0, 3, 6, 9]);
  const month = ['Nov 1–7', 'Nov 8–14', 'Nov 15–21', 'Nov 22–28', 'Nov 29–30'];
  assert.deepEqual(weeklyTickIndices(month, 383), [0, 1, 2, 3, 4]);
});

const room = (classroom_id, displayed_at = null, played_at = null, online_at_send = true) => ({
  classroom_id, displayed_at, played_at, online_at_send,
});
const broadcast = (id, created_at, deliveries, { style = 'fullscreen', repeat_count = 1, teacher_name = 'Ms. Tong' } = {}) => ({
  id, created_at, style, repeat_count, teacher_name, deliveries,
});
const note = (id, classroom_id, created_at, teacher_name = '童老师') => ({ id, classroom_id, kind: 'note', created_at, teacher_name });
const sunday = '2026-10-31T16:00:00.000Z';
const monday = '2026-11-02T00:00:00.000Z';
const mondayDisplayed = '2026-11-02T00:00:04.000Z';
const fixtures = {
  classrooms: [{ id: '8-1' }, { id: '8-2' }, { id: 'Test' }],
  broadcasts: [
    broadcast('a', sunday, [room('8-1', '2026-10-31T16:00:02.000Z', '2026-10-31T16:00:07.000Z'),
      room('8-2', null, null, false), room('Test')]),
    broadcast('b', monday, [room('8-2', mondayDisplayed)], { style: 'banner', repeat_count: 0, teacher_name: '童老师' }),
    broadcast('c', monday, [room('Test')]),
    broadcast('d', '2026-10-31T15:59:59.000Z', [room('8-1')]),
    broadcast('e', period.endInstant, [room('8-1')]),
  ],
  items: [note('a', '8-1', sunday), note('b', '8-2', sunday), note('c', 'Test', monday),
    note('d', '8-2', '2026-10-31T15:59:59.000Z'), { ...note('e', '8-2', monday), kind: 'board' }],
  fileTransfers: [
    { id: 'a', sent_at: monday, file_deliveries: [room('8-2'), room('Test')] },
    { id: 'b', sent_at: monday, file_deliveries: [room('Test')] },
  ],
  homerooms: [{ classroom_id: '8-1', teacher_name: '童老师', aliases: ['Ms Tong'] }],
};

test('counts real classroom placements, signed broadcasts, and receipt outcomes once', () => {
  const stats = summarize(fixtures, period, true);
  assert.deepEqual(stats.totals, { broadcasts: 2, deliveries: 3, displayed: 2, notes: 2 });
  assert.deepEqual(stats.features, { fullscreen: 1, banner: 1, note: 2, board: 1, countdown: 0, file: 1 });
  assert.deepEqual(stats.deliveryHealth, { offline: 1, audioTargets: 2, audioPlayed: 1, medianSeconds: 3 });
  assert.deepEqual(stats.teachers, [{ name: '童老师', broadcasts: 2, targets: 3, notes: 2 }]);
  assert.deepEqual(stats.classrooms, [
    { id: '8-1', targeted: 1, displayed: 1, notes: 1, offline: 0 },
    { id: '8-2', targeted: 2, displayed: 1, notes: 1, offline: 1 },
  ]);
  assert.deepEqual(stats.weeks.map(week => [dateLabel(week.start), dateLabel(week.end - 1), week.broadcasts, week.notes]), [
    ['2026-11-01', '2026-11-07', 2, 2], ['2026-11-08', '2026-11-09', 0, 0],
  ]);
  assert.equal(stats.heatmap[6][0], 1);
  assert.equal(stats.heatmap[0][8], 1);
});

test('CLI paginates a capped REST response and renders a Chinese PNG with signatures hidden', async t => {
  const requests = [];
  const tables = { ...fixtures, display_items: fixtures.items, file_transfers: fixtures.fileTransfers };
  const server = createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost');
    const table = url.pathname.split('/').at(-1);
    requests.push({ table, query: url.searchParams, key: request.headers.apikey, method: request.method });
    if (!tables[table]) return response.writeHead(404).end();
    const filter = url.searchParams.getAll('id').find(value => value.startsWith('gt.'));
    const rows = tables[table].filter(row => !filter || row.id > filter.slice(3));
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(rows.slice(0, 1)));
  });
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
  t.after(() => server.close());
  const temporary = await mkdtemp(join(tmpdir(), 'broadcast-report-'));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const output = join(temporary, 'folder', 'usage.png');
  const entry = fileURLToPath(new URL('../usage-report.mjs', import.meta.url));
  await promisify(execFile)(process.execPath,
    [entry, '--from', '2026-11-01', '--to', '2026-11-09', '--lang', 'zh-CN', '--output', output, '--hide-teachers'],
    { env: { ...process.env, SUPABASE_URL: `http://127.0.0.1:${server.address().port}`, SUPABASE_SECRET_KEY: 'test-key' } });

  const png = await readFile(output);
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  assert.equal(png.readUInt32BE(16), 1080);
  assert.ok(png.readUInt32BE(20) > 2000);
  assert.ok(requests.every(request => request.method === 'GET' && request.key === 'test-key'));
  assert.ok(requests.every(({ table, query }) => table !== 'homerooms' && !query.get('select').includes('teacher_name')));
  const classroomQueries = requests.filter(request => request.table === 'classrooms').map(request => request.query.getAll('id'));
  assert.deepEqual(classroomQueries.slice(0, 2), [['neq.Test'], ['neq.Test', 'gt.8-1']]);
  const broadcastQueries = requests.filter(request => request.table === 'broadcasts').map(request => request.query);
  assert.ok(broadcastQueries.length > fixtures.broadcasts.length);
  assert.deepEqual(broadcastQueries[0].getAll('created_at'), [`gte.${period.startInstant}`, `lt.${period.endInstant}`]);
  assert.equal(broadcastQueries[0].get('deliveries.classroom_id'), 'neq.Test');
});
