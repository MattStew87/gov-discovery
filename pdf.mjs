import { Worker, parentPort, workerData } from 'node:worker_threads';
import { InputError, check } from './records.mjs';
import { extractProfile } from './domain.mjs';

async function read(data) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({
    data,
    disableFontFace: true,
    useSystemFonts: false,
    isEvalSupported: false,
    useWorkerFetch: false,
    verbosity: 0,
    stopAtErrors: true,
  });
  try {
    const doc = await task.promise;
    if (doc.numPages > 20) throw Error();
    const lines = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const { items } = await page.getTextContent();
      let line = '',
        y;
      for (const item of items) {
        if (!item.str) continue;
        if (y != null && Math.abs(item.transform[5] - y) > 3) {
          lines.push(line);
          line = '';
        }
        line += ' ' + item.str;
        y = item.transform[5];
        if (item.hasEOL) {
          lines.push(line);
          line = '';
        }
      }
      lines.push(line);
      page.cleanup();
    }
    const text = lines.join('\n').trim();
    if (!text) throw Error();
    const extracted = extractProfile(text.slice(0, 64000));
    return {
      name:
        extracted.name ||
        lines
          .map((l) => l.trim())
          .find((l) => l.length > 2 && l.length < 80 && !/statement|@|https?:/i.test(l)) ||
        '',
      capabilities: extracted.capabilities,
      ideas: '',
    };
  } finally {
    await task.destroy();
  }
}
if (parentPort && workerData?.pdf)
  read(workerData.pdf)
    .then((v) => parentPort.postMessage(v))
    .catch(() => parentPort.postMessage(null));

export function extract(buffer) {
  check(buffer.subarray(0, 5).toString() === '%PDF-', 'Upload a PDF capability statement.');
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), {
      workerData: { pdf: Uint8Array.from(buffer) },
      resourceLimits: { maxOldGenerationSizeMb: 192 },
    });
    const finish = (result) => {
      clearTimeout(timer);
      worker.terminate();
      if (result) resolve(result);
      else
        reject(new InputError('Use an unlocked, text-based PDF of 20 pages or fewer. Scans need OCR first.'));
    };
    const timer = setTimeout(() => finish(null), 15000);
    worker.once('message', finish);
    worker.once('error', () => finish(null));
    worker.once('exit', () => {
      clearTimeout(timer);
      reject(new InputError('PDF processing stopped. Try a smaller file.'));
    });
  });
}
