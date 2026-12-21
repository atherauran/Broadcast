import { Check, Square } from 'lucide-react';
import { isOnline, broadcastPaused, type Classroom } from '@/lib/domain';

export type GradePickerProps = { grade: string; busy: string; onChange: (grade: string) => void };

export function GradePicker({ grade, busy, onChange, selected = [] }: GradePickerProps & { selected?: string[] }) {
  return <fieldset className="choice-row grade-picker mb-3" aria-label="选择年级" disabled={!!busy}>
    {['8', '9'].map(id => {
      const label = id === '8' ? '八年级' : '九年级';
      const hasSelection = selected.some(room => gradeOf(room) === id);
      return <button key={id} type="button" className={grade === id ? 'active' : ''} aria-pressed={grade === id}
        data-has-selection={hasSelection || undefined} aria-label={hasSelection ? `${label}，已有班级被选中` : undefined}
        onClick={() => { if (grade !== id) onChange(id); }}>{label}</button>;
    })}
  </fieldset>;
}

export const gradeOf = (id: string) => id.startsWith('9-') ? '9' : '8';

export function roomStatus(room: Classroom, known: boolean, now: number): string {
  if (!known) return '状态待确认';
  return isOnline(room, now) ? '在线' : room.device_id ? '离线' : '离线，未绑定';
}

// With broadcasts, classes whose homeroom teacher paused them say so; the server leaves them out.
export function ClassPicker({ gradePicker, rooms, known, now, selected, setSelected, broadcast = false }: {
  gradePicker?: GradePickerProps;
  broadcast?: boolean; rooms: Classroom[]; known: boolean; now: number; selected: string[]; setSelected: (update: (old: string[]) => string[]) => void;
}) {
  return <ClassSelection ids={rooms.map(room => room.id)} selected={selected} setSelected={setSelected} gradePicker={gradePicker}
    status={index => {
      const room = rooms[index];
      return <>
        <span className="class-status"><span className={'tiny-dot ' + (known && isOnline(room, now) ? 'online' : '')} />{roomStatus(room, known, now)}</span>
        {broadcast && broadcastPaused(room, now) && <span className="class-paused">已暂停广播</span>}
      </>;
    }} />;
}

export function ClassSelection({ ids, selected, setSelected, gradePicker, status }: {
  ids: string[]; selected: string[]; setSelected: (update: (old: string[]) => string[]) => void;
  gradePicker?: GradePickerProps; status?: (index: number) => React.ReactNode;
}) {
  const other = selected.filter(id => !ids.includes(id));
  const all = ids.length > 0 && ids.every(id => selected.includes(id));
  const toggle = (id: string) => setSelected(old => old.includes(id) ? old.filter(other => other !== id) : [...old, id]);
  return <section className="section classrooms-section">
    <div className="section-heading grade-heading">
      {status && <h1>选择班级</h1>}
      {gradePicker && <GradePicker {...gradePicker} selected={selected} />}
      <button className="select-all" onClick={() => setSelected(() => all ? other : [...other, ...ids])}>{all ? <Check size={17} /> : <Square size={17} />}{all ? '取消全选' : '全选'}</button>
    </div>
    <div className="class-grid">{ids.map((id, index) => {
      const on = selected.includes(id);
      return <button key={id} className={'class-card ' + (on ? 'selected' : '')} aria-pressed={on} onClick={() => toggle(id)}>
        <span className="class-top"><span className="class-number">{id}</span><span className="selection-mark">{on && <Check size={15} strokeWidth={3} />}</span></span>
        {status?.(index)}
      </button>;
    })}</div>
    {other.length > 0 && <div className="other-recipients">
      <span>另已选 {other.toSorted().join('、')}</span>
      <button type="button" onClick={() => setSelected(() => [])}>清空全部</button>
    </div>}
  </section>;
}
