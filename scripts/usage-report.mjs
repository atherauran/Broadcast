import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { dateLabel, reportPeriod, summarize } from './usage-report/stats.mjs';

const help = `Usage: node --env-file=.env.usage-report scripts/usage-report.mjs [options]

  --from YYYY-MM-DD   First school-local date, inclusive
  --to YYYY-MM-DD     Last school-local date, inclusive
  --output PATH       PNG destination (default: artifacts/usage-report-<from>_<to>.png)
  --lang en|zh-CN     Report language (default: English)
  --hide-teachers     Omit the teacher signature breakdown
  --help             Show this help

Without dates, the report covers the last complete month in Asia/Shanghai.
Set SUPABASE_URL and SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY).`;

function reader(projectUrl, headers) {
  return async (table, select, orderKey, filters) => {
    const url = new URL(`/rest/v1/${table}`, projectUrl);
    url.search = new URLSearchParams([['select', select], ['order', `${orderKey}.asc`], ['limit', '500'], ...filters]);
    const rows = [];
    let cursor;
    while (true) {
      const pageUrl = new URL(url);
      if (cursor !== undefined) pageUrl.searchParams.append(orderKey, `gt.${cursor}`);
      const response = await fetch(pageUrl, { headers, redirect: 'error', signal: AbortSignal.timeout(30_000) });
      if (!response.ok) {
        const detail = await response.json().catch(() => null);
        throw new Error(`Supabase query for ${table} failed (HTTP ${response.status}${detail?.code ? `, ${detail.code}` : ''}).`);
      }
      const page = await response.json();
      if (!Array.isArray(page)) throw new Error(`Unexpected Supabase response for ${table}.`);
      if (page.length === 0) return rows;
      rows.push(...page);
      cursor = page.at(-1)[orderKey];
    }
  };
}

async function main() {
  const { values } = parseArgs({ options: {
    from: { type: 'string' }, to: { type: 'string' }, output: { type: 'string' }, lang: { type: 'string', default: 'en' },
    'hide-teachers': { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  } });
  if (values.help) {
    console.log(help);
    return;
  }

  const language = values.lang === 'zh' ? 'zh-CN' : values.lang;
  if (language !== 'en' && language !== 'zh-CN') throw new Error('Use --lang en or --lang zh-CN.');
  const period = reportPeriod(values.from, values.to);
  const projectUrl = process.env.SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!projectUrl || !(secretKey || serviceRoleKey)) {
    throw new Error('Set SUPABASE_URL and SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY).');
  }
  const headers = { apikey: secretKey || serviceRoleKey };
  if (!secretKey) headers.Authorization = `Bearer ${serviceRoleKey}`;
  const read = reader(projectUrl, headers);
  const { renderReport } = await import('./usage-report/image.mjs');

  const dates = column => [
    [column, `gte.${period.startInstant}`],
    [column, `lt.${period.endInstant}`],
  ];
  const realClass = column => [column, 'neq.Test'];
  const showTeachers = !values['hide-teachers'];
  const signedBy = showTeachers ? ',teacher_name' : '';
  const [classrooms, broadcasts, items, fileTransfers, homerooms] = await Promise.all([
    read('classrooms', 'id', 'id', [realClass('id')]),
    read('broadcasts', `id,created_at,style,repeat_count${signedBy},deliveries!inner(classroom_id,online_at_send,displayed_at,played_at)`,
      'id', [...dates('created_at'), realClass('deliveries.classroom_id')]),
    read('display_items', `id,classroom_id,kind,created_at${signedBy}`, 'id', [...dates('created_at'), realClass('classroom_id')]),
    read('file_transfers', 'id,sent_at,file_deliveries!inner(classroom_id)',
      'id', [...dates('sent_at'), realClass('file_deliveries.classroom_id')]),
    showTeachers ? read('homerooms', 'classroom_id,teacher_name,aliases', 'classroom_id', [realClass('classroom_id')]) : [],
  ]);
  const stats = summarize({ classrooms, broadcasts, items, fileTransfers, homerooms }, period, showTeachers);
  const languageSuffix = language === 'en' ? '' : `-${language}`;
  const output = resolve(values.output ?? `artifacts/usage-report-${dateLabel(period.start)}_${dateLabel(period.end - 1)}${languageSuffix}.png`);
  await mkdir(dirname(output), { recursive: true });
  await renderReport(output, period, stats, showTeachers, language);
  console.log(`Saved ${output}`);
}

main().catch(error => {
  console.error(`Usage report: ${error.message}`);
  process.exitCode = 1;
});
