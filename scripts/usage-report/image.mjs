import { createRequire } from 'node:module';
import { messages } from './messages.mjs';
import { dateLabel } from './stats.mjs';

const require = createRequire(new URL('../../apps/teacher/package.json', import.meta.url));
const sharp = require('sharp');

const width = 1200;
const margin = 72;
const contentWidth = width - 2 * margin;
const colors = {
  canvas: '#f4f5ee', paper: '#ffffff', ink: '#142c2a', muted: '#4d635e', rule: '#d9e2da',
  hero: '#123b37', heroTile: '#1e4b45', heroText: '#f8fbf3', heroMuted: '#c3dfd5',
  teal: '#087565', blue: '#315799', amber: '#935718',
};

const rate = stats => stats.deliveries ? 100 * stats.displayed / stats.deliveries : null;
const asDate = day => new Date(`${dateLabel(day)}T00:00:00Z`);
const escape = value => String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/gu, '')
  .replace(/[&<>]/gu, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[character]);

export function weeklyTickIndices(labels, plotWidth) {
  // Weekly labels use 17 px Latin letters, digits, and date separators in both languages.
  const widths = labels.map(label => [...label].reduce((sum, char) => {
    if (/[\s/]/u.test(char)) return sum + 5;
    return sum + (char === 'M' ? 15 : 10);
  }, 0));
  const pointSpacing = plotWidth / (labels.length - 1);
  for (let count = Math.min(5, labels.length); count >= 2; count--) {
    const indices = Array.from({ length: count }, (_, i) => Math.round(i * (labels.length - 1) / (count - 1)));
    const fits = indices.slice(1).every((index, i) => {
      const previous = indices[i];
      const gap = (index - previous) * pointSpacing - (widths[index] + widths[previous]) / 2;
      return gap >= 10;
    });
    if (fits) return indices;
  }
  return [0];
}

export async function renderReport(output, period, stats, showTeachers, language = 'en') {
  const copy = messages[language];
  const integer = new Intl.NumberFormat(copy.locale);
  const decimal = new Intl.NumberFormat(copy.locale, { maximumFractionDigits: 1 });
  const count = value => integer.format(value);
  const percent = value => value === null ? copy.unavailable : `${decimal.format(value)}%`;
  const fullDate = new Intl.DateTimeFormat(copy.locale, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
  const shortDate = new Intl.DateTimeFormat(copy.locale, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const dateRange = ({ start, end }, formatter) => formatter.formatRange(asDate(start), asDate(end - 1));
  function weekLabel(week) {
    if (language === 'en') return dateRange(week, shortDate).replace(/\s*–\s*/gu, '–');
    const first = asDate(week.start);
    const last = asDate(week.end - 1);
    const start = `${first.getUTCMonth() + 1}/${first.getUTCDate()}`;
    if (week.end === week.start + 1) return start;
    const end = first.getUTCMonth() === last.getUTCMonth() ? last.getUTCDate() : `${last.getUTCMonth() + 1}/${last.getUTCDate()}`;
    return `${start}–${end}`;
  }
  const parts = [];
  const label = (x, y, value, size, { fill = colors.ink, weight = 400, anchor = 'start' } = {}) => {
    parts.push(`<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" fill="${fill}">${escape(value)}</text>`);
  };
  const rect = (x, y, w, h, fill, radius = 0) => {
    parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${radius}" fill="${fill}"/>`);
  };
  const rule = (x1, x2, y) => {
    parts.push(`<path d="M${x1} ${y}H${x2}" stroke="${colors.rule}"/>`);
  };
  const number = (x, y, value, size = 24) => label(x, y, count(value), size, { anchor: 'end', weight: 600 });
  const section = (y, title) => label(margin, y, title, 37, { weight: 700 });

  const heroHeight = 387;
  const tileTop = 241;
  rect(0, 0, width, heroHeight, colors.hero);
  label(margin, 66, copy.brand, 27, { fill: colors.heroMuted, weight: 700 });
  label(margin, 151, copy.title, 67, { fill: colors.heroText, weight: 700 });
  label(margin, 216, dateRange(period, fullDate), 32, { fill: colors.heroText, weight: 600 });

  const kpis = [
    [copy.broadcasts, count(stats.totals.broadcasts)],
    [copy.deliveries, count(stats.totals.deliveries)],
    [copy.notesAdded, count(stats.totals.notes)],
    [copy.displayConfirmed, percent(rate(stats.totals))],
  ];
  const tileWidth = (contentWidth - 3 * 16) / 4;
  kpis.forEach(([title, value], index) => {
    const x = margin + index * (tileWidth + 16);
    const textX = x + 18;
    rect(x, tileTop, tileWidth, 104, colors.heroTile, 14);
    label(textX, tileTop + 35, title, 21, { fill: colors.heroMuted, weight: 600 });
    label(textX, tileTop + 81, value, 40, { fill: colors.heroText, weight: 700 });
  });

  const chartWidth = (contentWidth - 20) / 2;
  const chartLeftInset = 75;
  const chartRightInset = 60;
  const weekLabels = stats.weeks.map(weekLabel);
  const weekTicks = weeklyTickIndices(weekLabels, chartWidth - chartLeftInset - chartRightInset);
  function trend(x, y, title, values, color, isRate = false) {
    rect(x, y, chartWidth, 215, colors.paper, 15);
    label(x + 24, y + 34, title, 23, { weight: 700 });
    const max = isRate ? 100 : Math.max(2, 2 * Math.ceil(values.reduce((high, value) => Math.max(high, value), 0) / 2));
    const left = x + chartLeftInset;
    const right = x + chartWidth - chartRightInset;
    const base = y + 166;
    const pointX = index => values.length === 1 ? (left + right) / 2 : left + index * (right - left) / (values.length - 1);
    const pointY = value => base - value / max * 105;
    for (const value of [max, max / 2, 0]) {
      label(left - 10, pointY(value) + 6, isRate ? percent(value) : count(value), 17, { fill: colors.muted, anchor: 'end' });
      rule(left, right, pointY(value));
    }
    const path = [];
    values.forEach((value, index) => {
      if (value === null) return;
      path.push(`${index === 0 || values[index - 1] === null ? 'M' : 'L'}${pointX(index)} ${pointY(value)}`);
    });
    if (path.length) {
      parts.push(`<path d="${path.join(' ')}" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round"/>`);
      values.forEach((value, index) => {
        const isolated = values[index - 1] == null && values[index + 1] == null;
        if (value !== null && (values.length <= 14 || isolated)) {
          parts.push(`<circle cx="${pointX(index)}" cy="${pointY(value)}" r="4.5" fill="${color}"/>`);
        }
      });
    } else {
      label((left + right) / 2, y + 121, copy.noDeliveries, 20, { fill: colors.muted, anchor: 'middle' });
    }
    for (const index of weekTicks) {
      const tickX = pointX(index);
      parts.push(`<path d="M${tickX} ${base}v7" stroke="${colors.rule}"/>`);
      label(tickX, y + 197, weekLabels[index], 17, { fill: colors.muted, anchor: 'middle' });
    }
  }

  let y = heroHeight + 68;
  section(y, copy.weekly);
  const column2 = margin + chartWidth + 20;
  trend(margin, y + 30, copy.broadcasts, stats.weeks.map(week => week.broadcasts), colors.teal);
  trend(column2, y + 30, copy.deliveries, stats.weeks.map(week => week.deliveries), colors.blue);
  trend(margin, y + 265, copy.notesAdded, stats.weeks.map(week => week.notes), colors.amber);
  trend(column2, y + 265, copy.displayRate, stats.weeks.map(rate), colors.teal, true);

  y += 550;
  section(y, copy.classrooms);
  const roomColumns = [380, 542, 714, 918, 1096];
  rect(margin, y + 30, contentWidth, 60 + stats.classrooms.length * 52, colors.paper, 15);
  label(margin + 24, y + 67, copy.classroom, 20, { fill: colors.muted, weight: 700 });
  [copy.targeted, copy.displayed, copy.unconfirmed, copy.offline, copy.notes].forEach((title, index) => {
    label(roomColumns[index], y + 67, title, 20, { fill: colors.muted, weight: 700, anchor: 'end' });
  });
  stats.classrooms.forEach((row, index) => {
    const rowY = y + 90 + index * 52;
    rule(margin + 24, width - margin - 24, rowY);
    label(margin + 24, rowY + 35, row.id, 25, { weight: 700 });
    [row.targeted, row.displayed, row.targeted - row.displayed, row.offline, row.notes].forEach((value, column) => {
      number(roomColumns[column], rowY + 35, value);
    });
  });

  y += 156 + stats.classrooms.length * 52;
  section(y, copy.reliability);
  const { offline, audioTargets, audioPlayed, medianSeconds } = stats.deliveryHealth;
  const unconfirmed = stats.totals.deliveries - stats.totals.displayed;
  const health = [
    [copy.displayUnconfirmed, count(unconfirmed)],
    [copy.offline, count(offline)],
    [copy.median, medianSeconds === null ? copy.unavailable : copy.seconds(decimal.format(medianSeconds))],
    [copy.audioConfirmed, audioTargets ? copy.fraction(count(audioPlayed), count(audioTargets)) : copy.unavailable],
  ];
  health.forEach(([title, value], index) => {
    const x = index % 2 ? column2 : margin;
    const top = y + 30 + Math.floor(index / 2) * 124;
    rect(x, top, chartWidth, 104, colors.paper, 15);
    label(x + 24, top + 34, title, 22, { weight: 700 });
    label(x + 24, top + 78, value, 37, { weight: 700 });
  });

  y += 324;
  section(y, copy.features);
  const featureRows = [
    [copy.fullscreen, stats.features.fullscreen, copy.sendCount], [copy.banners, stats.features.banner, copy.sendCount],
    [copy.files, stats.features.file, copy.sendCount], [copy.notes, stats.features.note, copy.placementCount],
    [copy.boards, stats.features.board, copy.placementCount], [copy.countdowns, stats.features.countdown, copy.placementCount],
  ];
  rect(margin, y + 30, contentWidth, 226, colors.paper, 15);
  const featureColumnWidth = contentWidth / 3;
  featureRows.forEach(([title, value, unit], index) => {
    const x = margin + 24 + index % 3 * featureColumnWidth;
    const top = y + 30 + Math.floor(index / 3) * 113;
    if (index === 3) rule(margin + 24, width - margin - 24, top);
    label(x, top + 41, title, 22, { weight: 700 });
    label(x, top + 79, unit(count(value), value !== 1), 24, { fill: colors.muted });
  });

  y += 322;
  section(y, copy.sendingTimes);
  rect(margin, y + 30, contentWidth, 326, colors.paper, 15);
  const shades = ['#edf0ea', '#c6e6d8', '#86c5ad', '#409c80', '#17765f', '#124b40'];
  const startHour = 7;
  const endHour = 18;
  const visibleHours = stats.heatmap.map(hours => hours.slice(startHour, endHour));
  const busiest = Math.max(...visibleHours.flat());
  const heatX = margin + 92;
  const cellWidth = (width - margin - 34 - heatX) / (endHour - startHour);
  for (let hour = startHour; hour <= endHour; hour++) {
    label(heatX + (hour - startHour) * cellWidth, y + 65, `${hour}:00`, 18,
      { fill: colors.muted, anchor: 'middle' });
  }
  visibleHours.forEach((hours, day) => {
    const rowY = y + 78 + day * 34;
    label(margin + 23, rowY + 21, copy.weekdays[day], 20, { fill: colors.muted, weight: 600 });
    hours.forEach((value, index) => {
      const shade = value ? Math.ceil(5 * value / busiest) : 0;
      rect(heatX + index * cellWidth + 2, rowY, cellWidth - 4, 29, shades[shade], 4);
    });
  });
  label(heatX, y + 336, '0', 18, { fill: colors.muted });
  const legendShades = busiest ? shades : [shades[0]];
  legendShades.forEach((shade, index) => rect(heatX + 22 + index * 25, y + 320, 21, 20, shade, 3));
  if (busiest) label(heatX + 181, y + 336, count(busiest), 18, { fill: colors.muted });

  y += 356;
  if (showTeachers) {
    y += 66;
    section(y, copy.teachers);
    const rows = stats.teachers.map(row => ({ ...row, lines: wrapSignature(row.name) }));
    const tableHeight = 60 + (rows.length ? rows.reduce((sum, row) => sum + 54 + (row.lines.length - 1) * 27, 0) : 55);
    rect(margin, y + 30, contentWidth, tableHeight, colors.paper, 15);
    const columns = [margin + 24, 742, 921, 1096];
    [copy.signature, copy.broadcasts, copy.targets, copy.notes].forEach((title, index) => {
      label(columns[index], y + 67, title, 20, { fill: colors.muted, weight: 700, anchor: index ? 'end' : 'start' });
    });
    let top = y + 90;
    if (!rows.length) label(columns[0], top + 35, copy.noSignatures, 22, { fill: colors.muted });
    for (const row of rows) {
      rule(columns[0], width - margin - 24, top);
      row.lines.forEach((line, index) => label(columns[0], top + 35 + index * 27, line, 23));
      [row.broadcasts, row.targets, row.notes].forEach((value, index) => number(columns[index + 1], top + 35, value));
      top += 54 + (row.lines.length - 1) * 27;
    }
    y += 30 + tableHeight;
  }

  y += 43;
  rule(margin, width - margin, y);
  label(margin, y + 36, copy.counting.title, 24, { weight: 700 });
  y += 36;
  const countingNotes = [copy.counting.broadcasts, copy.counting.notes];
  if (showTeachers) countingNotes.unshift(copy.counting.signatures);
  for (const note of countingNotes) {
    y += 31;
    label(margin, y, note, 21, { fill: colors.muted });
  }

  const height = y + 54;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="${width}" height="${height}" fill="${colors.canvas}"/>
    <g font-family="Inter, Helvetica Neue, Arial, PingFang SC, Hiragino Sans GB, Noto Sans CJK SC, sans-serif">${parts.join('')}</g>
  </svg>`;
  await sharp(Buffer.from(svg))
    .resize({ width: 1080 })
    .png({ compressionLevel: 9, palette: true, dither: 0 })
    .toFile(output);
}

function wrapSignature(name) {
  const lines = [];
  let line = '';
  let width = 0;
  for (const character of name.replace(/\s+/gu, ' ')) {
    const advance = character.codePointAt(0) < 128 ? 16 : 25;
    if (width + advance > 440) {
      lines.push(line.trim());
      line = '';
      width = 0;
    }
    line += character;
    width += advance;
  }
  lines.push(line.trim());
  return lines;
}
