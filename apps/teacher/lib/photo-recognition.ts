import type { OcrLine } from './ocr';

type Job = { resolve: (lines: OcrLine[]) => void; reject: (error: Error) => void; reading: () => void };
let worker: Worker | null = null;
let nextId = 0;
const jobs = new Map<number, Job>();

// Keep one worker and its models for later photos. The fallback supports browsers without workers.
export async function recognizePhoto(file: File, reading: () => void): Promise<OcrLine[]> {
  if (typeof Worker === 'undefined') {
    const { loadOcr, readImage } = await import('./ocr');
    const read = await loadOcr();
    reading();
    return read(await readImage(file));
  }
  if (!worker) {
    worker = new Worker(new URL('./ocr-worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = event => {
      const { id, type, lines, message } = event.data;
      const job = jobs.get(id);
      if (!job) return;
      if (type === 'reading') job.reading();
      else {
        jobs.delete(id);
        if (type === 'done') job.resolve(lines);
        else job.reject(new Error(message));
      }
    };
    worker.onerror = () => {
      worker?.terminate(); worker = null;
      for (const job of jobs.values()) job.reject(new Error('照片识别失败，请重试'));
      jobs.clear();
    };
  }
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    jobs.set(id, { resolve, reject, reading });
    worker!.postMessage({ id, file });
  });
}
