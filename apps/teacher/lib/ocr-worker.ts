import { loadOcr, readImage } from './ocr';

self.onmessage = async (event: MessageEvent<{ id: number; file: File }>) => {
  const { id, file } = event.data;
  try {
    const read = await loadOcr();
    self.postMessage({ id, type: 'reading' });
    const lines = await read(await readImage(file));
    self.postMessage({ id, type: 'done', lines });
  } catch (error) {
    self.postMessage({ id, type: 'error', message: error instanceof Error ? error.message : '识别失败' });
  }
};
