import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ClipboardPaste, Copy, FileCheck2, ShieldCheck, Sparkles, TriangleAlert, X } from 'lucide-react';
import { AnimatedCheck } from '@/components/ui/animated-check';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { importPrompt, readDays, readStudents, studentIssues, type ImportedDay } from '@/lib/ai-import';
import { SCHOOL_DAYS, monthDay, type Birthday, type Subject } from '@/lib/domain';

type Props = { classroom: string; disabled: boolean } & (
  | { subjects: Subject[]; onApply: (days: ImportedDay[]) => void }
  | { subjects?: undefined; onApply: (students: Birthday[]) => void }
);

export function AiImport(props: Props) {
  const [open, setOpen] = useState(false);
  const [applied, setApplied] = useState(false);
  useEffect(() => {
    if (!applied) return;
    const timeout = window.setTimeout(() => setApplied(false), 4500);
    return () => clearTimeout(timeout);
  }, [applied]);
  return <>
    <Button type="button" variant="outline" className="action ai-launch" disabled={props.disabled} onClick={() => {
      setApplied(false); setOpen(true);
    }}><Sparkles size={17} />AI 辅助导入</Button>
    {applied && <output className="import-status"><AnimatedCheck />已导入草稿，请检查后保存</output>}
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="ai-import">
        <ImportSteps {...props} done={() => { setApplied(true); setOpen(false); }} />
      </DialogContent>
    </Dialog>
  </>;
}

function ImportSteps(props: Props & { done: () => void }) {
  const prompt = importPrompt(props.subjects);
  const promptField = useRef<HTMLTextAreaElement>(null);
  const [copy, setCopy] = useState<'idle' | 'copied' | 'manual'>('idle');
  const [reply, setReply] = useState('');
  const [error, setError] = useState('');
  const [review, setReview] = useState(false);
  const [students, setStudents] = useState<Birthday[]>([]);
  const [days, setDays] = useState<ImportedDay[]>([]);
  const issues = studentIssues(students);
  const subjects = props.subjects;
  const known = (id: string) => subjects?.some(s => s.id === id);
  const problems = subjects ? days.flatMap(d => d.lessons).filter(id => !known(id)).length : issues.filter(Boolean).length;
  const empty = !subjects && !students.length;
  const count = subjects ? `${days.length} 天课表` : `${students.length} 名学生`;

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopy('copied');
    } catch {
      setCopy('manual');
      promptField.current?.focus();
      promptField.current?.select();
    }
  }
  function parse() {
    try {
      if (subjects) setDays(readDays(reply, subjects));
      else setStudents(readStudents(reply));
      setReview(true);
    } catch (e) { setError((e as Error).message); }
  }
  function apply() {
    if (props.subjects) props.onApply(days);
    else props.onApply(students.map(row => ({ name: row.name.trim(), date: monthDay(row.date) })));
    props.done();
  }
  return <>
    <DialogTitle className="ai-title"><Sparkles size={21} />{props.classroom} {subjects ? '课表' : '生日'} AI 辅助导入</DialogTitle>
    {!review ? <>
      <div className="ai-privacy"><ShieldCheck size={18} /><p>请使用学校认可的 AI 助手，遮挡学号、联系方式等无关信息。若不方便分享资料，请用本机拍照识别。</p></div>
      <div className="ai-step">
        <div className="ai-step-heading"><h3>1　复制提示词</h3>
          <Button variant="outline" onClick={copyPrompt}>{copy === 'copied' ? <><AnimatedCheck />已复制</> : <><Copy />复制提示词</>}</Button>
        </div>
        <textarea aria-label="提示词" ref={promptField} readOnly value={prompt} rows={3} />
        {copy === 'manual' && <output>请手动复制上方已选中的提示词。</output>}
      </div>
      <div className="ai-step">
        <h3>2　交给 AI 助手</h3>
        <p>在助手中粘贴提示词，附上照片、PDF 或表格并发送。本应用不会自动上传文件。</p>
      </div>
      <div className="ai-step">
        <label htmlFor="ai-reply">3　粘贴 AI 回复</label>
        <textarea id="ai-reply" rows={4} placeholder="可直接粘贴带有说明和代码块的完整回复" value={reply}
          onChange={e => { setReply(e.target.value); setError(''); }} />
        {error && <p className="ai-warning" role="alert">{error}</p>}
      </div>
      <div className="ai-actions"><Button className="action primary" disabled={!reply.trim()} onClick={parse}><ClipboardPaste />检查并预览</Button></div>
    </> : <>
      <output className={'import-status' + (problems || empty ? ' ai-warning' : '')}>
        {problems || empty ? <TriangleAlert size={20} /> : <AnimatedCheck key={count} size={22} />}
        {empty ? '没有可导入的学生，请重新粘贴' : `已识别 ${count}`}{problems > 0 && `，${problems} 项需要修正`}
      </output>
      <p className="muted">{subjects ? '仅替换下方列出的课表，其余日期和原有值日安排保持不变。' : '确认后将替换本班的生日草稿。请核对姓名、人数和月日。'}保存后才会生效。</p>
      <div className="ai-review">
        {subjects ? days.map(day => <fieldset key={day.index}>
          <legend>{SCHOOL_DAYS[day.index]}</legend>
          {day.lessons.map((id, i) => <label key={i}>
            <span>{i + 1}</span>
            <select aria-label={`${SCHOOL_DAYS[day.index]}第 ${i + 1} 项`} aria-invalid={!known(id)} value={id}
              onChange={e => setDays(days.map(d => d !== day ? d : { ...d, lessons: d.lessons.map((v, at) => at === i ? e.target.value : v) }))}>
              {!known(id) && <option disabled value={id}>{id ? `未匹配：${id}` : '请选择科目'}</option>}
              {subjects.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </label>)}
        </fieldset>) : students.map((row, i) => <div className="ai-student" key={i}>
          <span>{i + 1}</span>
          <input aria-label={`姓名 ${i + 1}`} placeholder="姓名" value={row.name}
            onChange={e => setStudents(students.map((s, at) => at === i ? { ...s, name: e.target.value } : s))} />
          <input aria-label={`生日 ${i + 1}`} placeholder="MM-DD" value={row.date} aria-invalid={!monthDay(row.date)}
            onChange={e => setStudents(students.map((s, at) => at === i ? { ...s, date: e.target.value } : s))} />
          <button type="button" aria-label={`移除第 ${i + 1} 位`} onClick={() => setStudents(students.filter((_, at) => at !== i))}><X size={17} /></button>
          {issues[i] && <small className="ai-warning">{issues[i]}</small>}
        </div>)}
      </div>
      <div className="ai-actions">
        <Button variant="ghost" onClick={() => setReview(false)}><ArrowLeft />重新粘贴</Button>
        <Button className="action primary" disabled={props.disabled || !!problems || empty} onClick={apply}><FileCheck2 />确认导入草稿</Button>
      </div>
    </>}
  </>;
}
