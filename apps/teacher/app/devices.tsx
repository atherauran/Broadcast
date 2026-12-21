import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { localDate, shiftDays, weekday, SCHOOL_DAYS, type Classroom, type Schedule } from '@/lib/domain';
import { DatePick } from './compose/fields';
import { muteStatus } from './homeroom';

const makeupScopes = { '8': '八年级', '9': '九年级', Test: 'Test 班' };
type MakeupScope = keyof typeof makeupScopes;
type SetMakeup = (scope: MakeupScope, date: string, weekday: number | null) => Promise<boolean>;

export function Devices({ rooms, schedules = [], onMakeup, now, ready, busy, onBack, onRoster, onPreview, onUnbind, onHide, onHideSchedule }: {
  onRoster?: (room: Classroom, enabled: boolean) => Promise<boolean>;
  onPreview?: (room: Classroom) => Promise<boolean>;
  schedules?: Schedule[]; onMakeup?: SetMakeup;
  rooms: Classroom[]; now: number; ready: boolean; busy: string; onBack: () => void; onUnbind: (room: Classroom) => Promise<boolean>;
  onHide: (room: Classroom, hidden: boolean) => Promise<boolean>; onHideSchedule: (room: Classroom, hidden: boolean) => Promise<boolean>;
}) {
  const [confirmRoom, setConfirmRoom] = useState<Classroom | null>(null);
  return <section className="section devices-panel">
    <Button variant="ghost" className="back-button" onClick={onBack}><ArrowLeft size={18} />返回广播</Button>
    <div className="section-heading"><h1>教室设备</h1></div>
    {onMakeup && <WeekendSchedule schedules={schedules} rooms={rooms} now={now} disabled={!ready || !!busy} onMakeup={onMakeup} />}
    {rooms.map(room => <div className="device-row" key={room.id}>
      <div><p className="device-title"><strong>{room.id}</strong><span className="muted">{room.device_name || '未绑定设备'}</span>{room.screen_hidden && <span className="screen-hidden">桌面已隐藏</span>}{room.schedule_hidden && <span className="screen-hidden">课表已隐藏</span>}</p>
        {room.homeroom && <p className="muted">班主任 {room.homeroom.teacher_name}{room.homeroom.claimed ? '' : '（未设置密码）'}</p>}
        {muteStatus(room, now) && <p className="screen-hidden">广播{muteStatus(room, now)}</p>}</div>
      {room.own && <div className="device-actions">
        <Button variant="outline" className="action" disabled={!ready || !!busy} onClick={() => void onHide(room, !room.screen_hidden)}>{room.screen_hidden ? '恢复桌面' : '隐藏桌面'}</Button>
        <Button variant="outline" className="action" disabled={!ready || !!busy} onClick={() => void onHideSchedule(room, !room.schedule_hidden)}>{room.schedule_hidden ? '显示课表' : '隐藏课表'}</Button>
        {onRoster && room.id.startsWith('8-') && <Button variant="outline" className="action" disabled={!ready || !!busy}
          onClick={() => void onRoster(room, room.roster_enabled === false)}>{room.roster_enabled === false ? '显示留堂和迟到名单' : '隐藏留堂和迟到名单'}</Button>}
        {onPreview && <Button variant="outline" className="action" disabled={!room.device_id || !ready || !!busy}
          onClick={() => void onPreview(room)}>{room.preview_enabled ? '关闭屏幕预览' : '开启屏幕预览'}</Button>}
        {room.can_unbind && <Button variant="outline" className="action" disabled={!room.device_id || !ready || !!busy} onClick={() => setConfirmRoom(room)}>解绑</Button>}
      </div>}
    </div>)}
    <AlertDialog open={!!confirmRoom} onOpenChange={open => { if (!open && !busy) setConfirmRoom(null); }}>
      <AlertDialogContent className="confirm-card">
        <AlertDialogTitle>解除 {confirmRoom?.id} 的绑定？</AlertDialogTitle>
        <AlertDialogDescription>这台电脑将停止接收广播，班级可以绑定新设备。</AlertDialogDescription>
        <div className="confirm-actions">
          <AlertDialogCancel className="action" disabled={!!busy}>取消</AlertDialogCancel>
          <Button className="action primary" disabled={!!busy} onClick={() => void onUnbind(confirmRoom!).then(ok => { if (ok) setConfirmRoom(null); })}>确认解绑</Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  </section>;
}

function WeekendSchedule({ schedules, rooms, now, disabled, onMakeup }: {
  schedules: Schedule[]; rooms: Classroom[]; now: number; disabled: boolean; onMakeup: SetMakeup;
}) {
  const [scope, setScope] = useState<MakeupScope>('8');
  const [picked, setPicked] = useState('');
  const [day, setDay] = useState(0);
  const today = localDate(now);
  const dow = new Date(now).getDay();
  const date = picked >= today ? picked : shiftDays(today + 'T00:00', dow === 0 ? 0 : 6 - dow).slice(0, 10);
  const targets = rooms.filter(room => room.id.split('-')[0] === scope);
  const saved = schedules.filter(item => targets.some(room => room.id === item.classroom_id));
  const hasLessons = (index: number) => saved.some(item => item.days[index]?.length);
  const dates = [...new Set(saved.flatMap(item => Object.keys(item.makeup_days ?? {})))]
    .filter(key => key >= today).sort((a, b) => a.localeCompare(b));
  const unchanged = saved.every(item => item.makeup_days?.[date] === day);
  return <details className="weekend-schedule">
    <summary>周末调课</summary>
    <div className="choice-row">
      <select className="period-select" aria-label="调课范围" value={scope} onChange={e => { setScope(e.target.value as MakeupScope); setDay(0); }}>
        {Object.entries(makeupScopes).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
      <DatePick weekendsOnly label="调课日期" value={date} min={today} now={now} onChange={setPicked} />
      <select className="period-select" aria-label="沿用课表" value={day} disabled={!saved.length} onChange={e => setDay(Number(e.target.value))}>
        <option value={0}>选择课表</option>
        {SCHOOL_DAYS.map((label, i) => <option key={label} value={i + 1} disabled={!hasLessons(i)}>{label}课表和值日</option>)}
      </select>
      <Button variant="outline" disabled={disabled || !hasLessons(day - 1) || unchanged}
        onClick={() => void onMakeup(scope, date, day)}>确认调课</Button>
    </div>
    {!saved.length ? <p className="muted">请先在班务中保存{makeupScopes[scope]}的课表。</p>
      : saved.length < targets.length && <p className="muted">仅对已保存课表的 {saved.length} 个班生效。</p>}
    {dates.map(key => {
      const sources = new Set(saved.map(item => item.makeup_days?.[key]));
      const source = saved[0].makeup_days?.[key];
      return <div className="flex items-center justify-between" key={key}>
        <span>{makeupScopes[scope]} {key} {weekday(new Date(key + 'T00:00'))} {sources.size === 1 && source ? `按${SCHOOL_DAYS[source - 1]}上课` : '各班安排不同'}</span>
        <Button variant="link" disabled={disabled} onClick={() => void onMakeup(scope, key, null)}>取消调课</Button>
      </div>;
    })}
  </details>;
}
