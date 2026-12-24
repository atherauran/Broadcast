import { useId, useState } from 'react';
import { ChevronUp, Expand, Eye, ClipboardList, Megaphone, Monitor, PanelTop, Send, StickyNote, Timer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { DraftPreview } from './preview';
import { Input } from '@/components/ui/input';
import { ALERT_LIMIT, KINDS, broadcastPaused, isOnline, chars, countdownError, endError, publishError, validAlert, validBanner, validBoard, validNote, validTeacherName, type Classroom, type Kind, type SavedBoard } from '@/lib/domain';
import { ClassPicker, type GradePickerProps } from '../class-picker';
import { AlertForm, BannerForm, BoardForm, CountdownForm, NoteForm } from './forms';
import { SavedBoards } from './saved-boards';
import type { Drafts, Patch } from './drafts';

const icons = { alert: Megaphone, banner: PanelTop, board: ClipboardList, note: StickyNote, countdown: Timer };
const actions: Record<Kind, string> = { alert: '发送广播', banner: '发送横幅', board: '发布公告', note: '贴上便签', countdown: '开始倒计时' };

export function draftCheck(kind: Kind, drafts: Drafts, now: number): { ok: boolean; hint: string } {
  if (kind === 'alert') {
    const body = drafts.alert.body;
    return { ok: validAlert(body), hint: chars(body) > ALERT_LIMIT ? `全屏广播最多 ${ALERT_LIMIT} 字` : '' };
  }
  if (kind === 'banner') return { ok: validBanner(drafts.banner.body), hint: '' };
  if (kind === 'board') {
    const b = drafts.board;
    const hint = publishError(b.publishAt, now) || endError(b.endAt, now, b.publishAt ? Date.parse(b.publishAt) : now);
    return { ok: validBoard(b.title, b.entries) && !hint, hint };
  }
  if (kind === 'note') {
    const n = drafts.note;
    const hint = publishError(n.publishAt, now) || endError(n.endAt, now, n.publishAt ? Date.parse(n.publishAt) : now);
    return { ok: validNote(n.text) && !hint, hint };
  }
  const c = drafts.countdown;
  const hint = countdownError(c.mode, c.minutes, c.until, now, c.date);
  return { ok: !hint && (c.mode !== 'days' || !!c.date) && Array.from(c.label.trim()).length <= 20, hint };
}

export function Compose({ gradePicker, onViewScreen, kind, setKind, rooms, known, now, selected, setSelected, drafts, patch, ready, busy, onSubmit, onError,
  saved, teacherName, signAs, setSignAs, onSaveDraft, onOpenSaved, onDeleteSaved, savedLoading = false }: {
  gradePicker?: GradePickerProps; onViewScreen?: (id: string) => void;
  kind: Kind; setKind: (kind: Kind) => void; rooms: Classroom[]; known: boolean; now: number;
  selected: string[]; setSelected: (update: (old: string[]) => string[]) => void;
  drafts: Drafts; patch: Patch; ready: boolean; busy: string; onSubmit: () => void; onError: (message: string) => void;
  savedLoading?: boolean;
  saved: SavedBoard[]; teacherName: string; signAs: string; setSignAs: (name: string) => void; onSaveDraft: () => void; onOpenSaved: (board: SavedBoard) => void; onDeleteSaved: (id: string) => void;
}) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const check = draftCheck(kind, drafts, now);
  const signed = validTeacherName(signAs);
  const signId = useId();
  const action = (kind === 'board' && drafts.board.publishAt) || (kind === 'note' && drafts.note.publishAt) ? '定时发布' : actions[kind];
  const recipients = selected.toSorted().map(id => {
    const room = rooms.find(item => item.id === id);
    const status = !known || !room ? '待确认'
      : (kind === 'alert' || kind === 'banner') && broadcastPaused(room, now) ? '已暂停'
      : !room.device_id ? '未绑定' : isOnline(room, now) ? '在线' : '离线';
    return { id, status };
  });
  const counts = ['在线', '离线', '未绑定', '已暂停', '待确认'].map(status => ({
    status, count: recipients.filter(room => room.status === status).length,
  })).filter(group => group.count);
  const preview = <DraftPreview kind={kind} drafts={drafts} sender={signAs.trim()} now={now} />;
  return <>
    <section className="section"><div className="kind-picker" aria-label="发布方式">{KINDS.map(item => {
      const Icon = icons[item.id];
      return <button key={item.id} type="button" aria-pressed={kind === item.id} className={'kind-card ' + (kind === item.id ? 'selected' : '')}
        onClick={() => setKind(item.id)}><Icon size={22} />{item.label}</button>;
    })}</div></section>
    <div className="compose-layout">
      <aside className="compose-side">
        <ClassPicker gradePicker={gradePicker} rooms={rooms} known={known} now={now} selected={selected} setSelected={setSelected} broadcast={kind === 'alert' || kind === 'banner'} />
        <section className="inline-preview">
          <div className="section-heading"><h2>教室预览</h2>
            <button type="button" className="enlarge" onClick={() => setPreviewOpen(true)}><Expand size={16} />放大</button>
          </div>
          {preview}
        </section>
      </aside>
      <section className="section composer">
        {kind === 'alert' && <AlertForm draft={drafts.alert} onChange={change => patch('alert', change)} onError={onError} />}
        {kind === 'banner' && <BannerForm draft={drafts.banner} onChange={change => patch('banner', change)} />}
        {kind === 'board' && <BoardForm draft={drafts.board} now={now} onChange={change => patch('board', change)} onError={onError} />}
        {kind === 'note' && <NoteForm draft={drafts.note} now={now} onChange={change => patch('note', change)} />}
        {kind === 'countdown' && <CountdownForm draft={drafts.countdown} now={now} onChange={change => patch('countdown', change)} />}
        {check.hint && <p className="form-hint error-text">{check.hint}</p>}
        <div className="signature-row">
            <label className="sign-as" htmlFor={signId}>署名<Input id={signId} aria-label="署名" value={signAs} placeholder={teacherName} maxLength={40}
              className={signed ? '' : 'invalid'} onChange={e => setSignAs(e.target.value)} /></label>
            {kind === 'board' && <Button variant="outline" className="action" onClick={onSaveDraft}
              disabled={!ready || !!busy || !signed || !validBoard(drafts.board.title, drafts.board.entries)}>{busy === 'draft' ? '保存中…' : '存草稿'}</Button>}
        </div>
      </section>
    </div>
    <footer className="publish-bar">
      <div className="publish-inner">
        {selected.length ? <Dialog>
          <DialogTrigger className="recipient-summary">
            <span className="selected-count">已选 <strong key={selected.length}>{selected.length}</strong> 个班级 <ChevronUp size={15} /></span>
            <span className="recipient-counts">{counts.map(({ status, count }) =>
              <span key={status} className={status === '在线' ? 'available' : 'attention'}>{count} {status}</span>)}</span>
          </DialogTrigger>
          <DialogContent className="recipient-list">
            <DialogTitle>接收班级</DialogTitle>
            {recipients.map(({ id, status }) => <div key={id}>
              <strong>{id}</strong><span>{status}</span>
              {onViewScreen && <Button variant="outline" className="view-screen" aria-label={`查看 ${id} 屏幕`} onClick={() => onViewScreen(id)}>
                <Monitor />查看屏幕
              </Button>}
              <Button variant="outline" className="remove-room" disabled={!!busy} aria-label={'移除 ' + id} onClick={() => setSelected(old => old.filter(value => value !== id))}>移除</Button>
            </div>)}
          </DialogContent>
        </Dialog> : <span className="recipient-empty">请选择接收班级</span>}
        <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
          <DialogTrigger className="preview-trigger"><Eye size={18} />预览</DialogTrigger>
          <DialogContent className="expanded-preview">
            <DialogTitle>教室预览</DialogTitle>
            {preview}
          </DialogContent>
        </Dialog>
        <Button className="action primary" onClick={onSubmit} disabled={!ready || !!busy || !signed || !check.ok || !selected.length}>
          <Send size={17} />{busy === 'send' ? '发送中…' : action}
        </Button>
      </div>
    </footer>
    {kind === 'board' && savedLoading && <p className="section section-loading muted">正在加载公告草稿…</p>}
    {kind === 'board' && !savedLoading && saved.length > 0 && <SavedBoards boards={saved} teacher={teacherName} editing={drafts.board.draftId} now={now} ready={ready} busy={busy}
      onOpen={onOpenSaved} onDelete={onDeleteSaved} />}
  </>;
}
