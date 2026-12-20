import { createClient } from '@supabase/supabase-js';
import type { Bells, BirthdayList, BoardDraftRow, Broadcast, Classroom, DisplayItem, Feedback, Schedule, Subject } from './domain';
import { fileError, type FileTransfer } from './files';
export const configured = !!(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY);
export const supabase = configured ? createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY) : null;
export const adminEmail = import.meta.env.VITE_ADMIN_EMAIL || 'admin@broadcast.local';
export const maintainerEmail = import.meta.env.VITE_MAINTAINER_EMAIL || 'maintainer@broadcast.local';
export const homeroomEmail = (classroom: string) => `homeroom-${classroom}@broadcast.local`;
// Sets the homeroom teacher's own password and returns their new account's session.
export async function claimHomeroom(classroom: string, password: string) {
  if (!supabase) throw new Error('广播服务尚未配置');
  const { data, error } = await supabase.functions.invoke('broadcast-api', { body: { action: 'claim-homeroom', classroom_id: classroom, password } });
  if (error) throw new Error((await error.context?.json?.().catch(() => null))?.error || error.message);
  const { error: sessionError } = await supabase.auth.setSession(data.session);
  if (sessionError) throw sessionError;
}
export async function claimDirector(grade: string, password: string) {
  if (!supabase) throw new Error('广播服务尚未配置');
  const { data, error } = await supabase.functions.invoke('broadcast-api', { body: { action: 'claim-director', grade, password } });
  if (error) throw new Error((await error.context?.json?.().catch(() => null))?.error || error.message);
  const { error: sessionError } = await supabase.auth.setSession(data.session);
  if (sessionError) throw sessionError;
}
export async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!supabase) throw new Error('广播服务尚未配置');
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}
export const getClassrooms = () => rpc<{ server_now: string; classrooms: Classroom[] }>('classroom_status');
export const getHistory = (before: string | null = null, id: string | null = null) =>
  rpc<Broadcast[]>('broadcast_history', { p_before: before, p_id: id });
export const getFileHistory = (before: string | null = null, id: string | null = null) => rpc<FileTransfer[]>('file_transfer_history', { p_before: before, p_id: id });
export async function sendFile(file: File, classrooms: string[], teacher: string) {
  const invalid = fileError(file);
  if (invalid) throw new Error(invalid);
  if (!supabase) throw new Error('广播服务尚未配置');
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())), b => b.toString(16).padStart(2, '0')).join('');
  return once('file-transfer-attempt', [file.name, file.size, hash, classrooms, teacher], async id => {
    const prepared = await rpc<{ path: string; sent: boolean; uploaded: boolean }>('prepare_file_transfer', { p_id: id, p_filename: file.name, p_size: file.size, p_classrooms: classrooms, p_teacher_name: teacher });
    if (prepared.sent) return id;
    if (!prepared.uploaded) {
      const { error } = await supabase!.storage.from('classroom-files').upload(prepared.path, file, { contentType: 'application/octet-stream', upsert: false });
      if (error) throw new Error(error.message);
    }
    return rpc<string>('send_file_transfer', { p_id: id });
  }).catch(error => {
    if (error instanceof Error && error.message.includes('上传已过期')) localStorage.removeItem('file-transfer-attempt');
    throw error;
  });
}
export async function getSchedules(): Promise<Schedule[]> {
  if (!supabase) throw new Error('广播服务尚未配置');
  // Older servers omit makeup_days. Selecting it explicitly would also break the regular timetable.
  const { data, error } = await supabase.from('schedules').select('*');
  if (error) throw new Error(error.message);
  return data;
}
export async function getSubjects(): Promise<Subject[]> {
  if (!supabase) throw new Error('广播服务尚未配置');
  const { data, error } = await supabase.from('subjects').select('id, label, rest, builtin').order('n');
  if (error) throw new Error(error.message);
  return data;
}
export async function getBells(): Promise<Bells> {
  if (!supabase) throw new Error('广播服务尚未配置');
  const { data, error } = await supabase.from('lesson_bells').select('days').single();
  if (error) throw new Error(error.message);
  return data.days;
}
export async function getBirthdays(): Promise<BirthdayList[]> {
  if (!supabase) throw new Error('广播服务尚未配置');
  const { data, error } = await supabase.from('birthdays').select('classroom_id, students, teacher_name, updated_at');
  if (error) throw new Error(error.message);
  return data;
}
export async function getBoardDrafts(): Promise<BoardDraftRow[]> {
  if (!supabase) throw new Error('广播服务尚未配置');
  const { data, error } = await supabase.from('board_drafts').select('id, content, classrooms, ends_at, teacher_name, updated_at');
  if (error) throw new Error(error.message);
  return data;
}
export async function getFeedback(): Promise<Feedback[]> {
  if (!supabase) throw new Error('广播服务尚未配置');
  const { data, error } = await supabase.from('feedback')
    .select('id, kind, body, teacher_name, status, created_at, updated_at, replied_at, feedback_comments(id, body, teacher_name, maintainer, created_at)')
    .order('created_at', { ascending: false }).order('created_at', { referencedTable: 'feedback_comments' });
  if (error) throw new Error(error.message);
  return data as Feedback[];
}
export const getOverview = () => rpc<{ server_now: string; items: DisplayItem[] }>('display_overview');
// A retry of the same logical request keeps its ID, so a lost response never creates a duplicate.
export async function once<T>(key: string, fingerprint: unknown, action: (id: string) => Promise<T>): Promise<T> {
  const print = JSON.stringify(fingerprint);
  let attempt: { fingerprint: string; id: string } | null = null;
  try { attempt = JSON.parse(localStorage.getItem(key) || 'null'); } catch { /* Ignore invalid local storage. */ }
  if (attempt?.fingerprint !== print) attempt = { fingerprint: print, id: crypto.randomUUID() };
  localStorage.setItem(key, JSON.stringify(attempt));
  const result = await action(attempt.id);
  localStorage.removeItem(key);
  return result;
}
