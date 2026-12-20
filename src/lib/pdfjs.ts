import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

/** Charge pdfjs-dist à la demande et configure son Web Worker sans alourdir le bundle principal. */
export async function loadPdfJs() {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  return pdfjs;
}
