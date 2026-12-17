const dayMs = 86_400_000;
const schoolOffset = 8 * 3_600_000;
const localDay = instant => Math.floor((instant + schoolOffset) / dayMs);
const weekday = day => new Date(day * dayMs).getUTCDay();

// Calendar days are represented as UTC day numbers. Convert to school time only at the database boundary.
export const dateLabel = day => new Date(day * dayMs).toISOString().slice(0, 10);

function parseDate(value) {
  const day = Date.parse(`${value}T00:00:00Z`) / dayMs;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(day) || dateLabel(day) !== value) {
    throw new Error(`Invalid date ${value}. Use YYYY-MM-DD.`);
  }
  return day;
}

function period(start, end) {
  const instant = day => new Date(day * dayMs - schoolOffset).toISOString();
  return { start, end, startInstant: instant(start), endInstant: instant(end) };
}

export function reportPeriod(from, to, now = Date.now()) {
  if (from === undefined && to === undefined) {
    const month = new Date(localDay(now) * dayMs);
    month.setUTCDate(1);
    const end = month.valueOf() / dayMs;
    const start = month.setUTCMonth(month.getUTCMonth() - 1) / dayMs;
    return period(start, end);
  }
  if (from === undefined || to === undefined) throw new Error('Provide both --from and --to.');
  const start = parseDate(from);
  const end = parseDate(to) + 1;
  if (start >= end) throw new Error('--from must be on or before --to.');
  return period(start, end);
}

const totals = () => ({ broadcasts: 0, deliveries: 0, displayed: 0, notes: 0 });
const signatureKey = name => name.toLowerCase().replace(/[\s.·。]/gu, '');

function teacherLookup(homerooms) {
  const aliases = new Map();
  for (const { teacher_name: name, aliases: otherNames } of homerooms) {
    for (const spelling of [name, ...otherNames]) {
      const key = signatureKey(spelling);
      if (!aliases.has(key)) aliases.set(key, name);
      else if (aliases.get(key) !== name) aliases.set(key, null);
    }
  }
  return signature => aliases.get(signatureKey(signature)) ?? signature;
}

export function summarize({ classrooms, broadcasts, items, fileTransfers, homerooms }, period, showTeachers) {
  const byRoom = new Map(classrooms.filter(room => room.id !== 'Test').map(({ id }) => [id, {
    id, targeted: 0, displayed: 0, notes: 0, offline: 0,
  }]));
  const summary = totals();
  const weeks = [];
  for (let start = period.start; start < period.end; start += 7) {
    weeks.push({ start, end: Math.min(period.end, start + 7), ...totals() });
  }
  const weekOf = day => weeks[Math.floor((day - period.start) / 7)];
  const heatmap = Array.from({ length: 7 }, () => Array(24).fill(0));
  const features = { fullscreen: 0, banner: 0, note: 0, board: 0, countdown: 0, file: 0 };
  const teachers = new Map();
  const teacherName = teacherLookup(homerooms);
  const latencies = [];
  const deliveryHealth = { offline: 0, audioTargets: 0, audioPlayed: 0, medianSeconds: null };

  function addTeacher(signature, broadcastCount, targets, notes) {
    if (!showTeachers) return;
    const name = teacherName(signature);
    const key = signatureKey(name) || name;
    const row = teachers.get(key) ?? { name, broadcasts: 0, targets: 0, notes: 0 };
    row.broadcasts += broadcastCount;
    row.targets += targets;
    row.notes += notes;
    teachers.set(key, row);
  }

  const inPeriod = day => day >= period.start && day < period.end;
  for (const broadcast of broadcasts) {
    const sent = Date.parse(broadcast.created_at);
    const day = localDay(sent);
    const targets = broadcast.deliveries.filter(row => byRoom.has(row.classroom_id));
    if (!targets.length || !inPeriod(day)) continue;
    const displayed = targets.filter(row => row.displayed_at !== null).length;
    summary.broadcasts++;
    summary.deliveries += targets.length;
    summary.displayed += displayed;

    const week = weekOf(day);
    week.broadcasts++;
    week.deliveries += targets.length;
    week.displayed += displayed;
    features[broadcast.style]++;
    const hour = new Date(sent + schoolOffset).getUTCHours();
    heatmap[(weekday(day) + 6) % 7][hour]++;
    addTeacher(broadcast.teacher_name, 1, targets.length, 0);
    for (const delivery of targets) {
      const room = byRoom.get(delivery.classroom_id);
      room.targeted++;
      if (delivery.displayed_at !== null) {
        room.displayed++;
        // A calibrated device can be slightly ahead or behind the server.
        latencies.push(Math.max(0, (Date.parse(delivery.displayed_at) - sent) / 1000));
      }
      if (!delivery.online_at_send) {
        room.offline++;
        deliveryHealth.offline++;
      }
      if (broadcast.repeat_count > 0) {
        deliveryHealth.audioTargets++;
        if (delivery.played_at !== null) deliveryHealth.audioPlayed++;
      }
    }
  }

  for (const item of items) {
    const room = byRoom.get(item.classroom_id);
    if (!room) continue;
    const day = localDay(Date.parse(item.created_at));
    if (!inPeriod(day)) continue;
    features[item.kind]++;
    if (item.kind === 'note') {
      summary.notes++;
      weekOf(day).notes++;
      room.notes++;
      addTeacher(item.teacher_name, 0, 0, 1);
    }
  }
  features.file = fileTransfers.filter(file => inPeriod(localDay(Date.parse(file.sent_at)))
    && file.file_deliveries.some(row => byRoom.has(row.classroom_id))).length;

  latencies.sort((a, b) => a - b);
  if (latencies.length) {
    const lower = latencies[Math.floor((latencies.length - 1) / 2)];
    const upper = latencies[Math.floor(latencies.length / 2)];
    deliveryHealth.medianSeconds = (lower + upper) / 2;
  }
  return { totals: summary, weeks, heatmap, features, deliveryHealth,
    classrooms: [...byRoom.values()],
    teachers: [...teachers.values()].sort((a, b) => b.broadcasts - a.broadcasts || b.notes - a.notes || a.name.localeCompare(b.name)),
  };
}
