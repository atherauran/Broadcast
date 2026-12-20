// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { BirthdayEditor, type BirthdayRow } from '../app/birthdays';
import { ScheduleEditor } from '../app/schedule';
import { SUBJECTS, type Timetable } from '../lib/domain';

async function change(input: HTMLInputElement, value: string) {
  await act(async () => {
    Reflect.set(HTMLInputElement.prototype, 'value', value, input);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

it.each(['schedule', 'birthdays'] as const)('keeps %s edits made while saving', async kind => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  let finish!: (saved: boolean) => void;
  const onSave = vi.fn(() => new Promise<boolean>(resolve => { finish = resolve; }));
  const now = Date.now();
  function Editor() {
    const [schedules, setSchedules] = useState<Record<string, Timetable>>({});
    const [birthdays, setBirthdays] = useState<Record<string, BirthdayRow[]>>({});
    return kind === 'schedule'
      ? <ScheduleEditor classroom="8-1" schedules={[]} subjects={SUBJECTS} drafts={schedules} setDrafts={setSchedules}
          now={now} ready busy="" onSave={onSave} onAddSubject={async () => ''} onDeleteSubject={async () => true} onError={() => {}} />
      : <BirthdayEditor classroom="8-1" lists={[]} drafts={birthdays} setDrafts={setBirthdays}
          now={now} ready busy="" onSave={onSave} onError={() => {}} />;
  }
  try {
    await act(async () => root.render(<Editor />));
    if (kind === 'schedule') {
      const add = [...host.querySelectorAll('button')].find(button => button.textContent?.includes('添加一项'))!;
      await act(async () => add.click());
      await change(host.querySelector('[aria-label="第 1 项值日"]')!, '清洁');
    } else {
      await change(host.querySelector('[aria-label="第 1 位姓名"]')!, '小明');
      await change(host.querySelector('[aria-label="第 1 位生日（月）"]')!, '1');
      await change(host.querySelector('[aria-label="第 1 位生日（日）"]')!, '2');
    }
    const save = [...host.querySelectorAll('button')].find(button => button.textContent?.startsWith('保存 8-1'))!;
    await act(async () => save.click());
    expect(onSave).toHaveBeenCalledOnce();
    const field = host.querySelector<HTMLInputElement>(kind === 'schedule' ? '[aria-label="第 1 项值日"]' : '[aria-label="第 1 位姓名"]')!;
    await change(field, '新内容');
    await act(async () => finish(true));
    expect(field.value).toBe('新内容');
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
