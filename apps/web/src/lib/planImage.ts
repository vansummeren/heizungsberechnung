// FR-01b, D-11, D-38: a plan is uploaded as an image the browser produced itself.
// Photos and scans are redrawn (which drops EXIF data such as the GPS position) and
// scaled down to at most MAX_SIDE; a PDF page is rendered here with pdf.js, which is
// loaded only when a PDF is chosen.

export const MAX_SIDE = 4096;
/** Below the server's 15 MB: a PNG above this is sent as JPEG instead. */
const MAX_PNG_BYTES = 12 * 1024 * 1024;

export const ACCEPT = 'image/png,image/jpeg,image/webp,application/pdf';

export const isPdf = (file: File) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name);

export function fitSize(width: number, height: number, max = MAX_SIDE): { width: number; height: number } {
  const f = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * f)), height: Math.max(1, Math.round(height * f)) };
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode'))), type, quality),
  );
}

/** Line drawings stay sharp as PNG; photos and very large drawings go as JPEG. */
async function encode(canvas: HTMLCanvasElement, photo: boolean): Promise<Blob> {
  if (!photo) {
    const png = await toBlob(canvas, 'image/png');
    if (png.size <= MAX_PNG_BYTES) return png;
  }
  return toBlob(canvas, 'image/jpeg', 0.9);
}

function canvasOf(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  // A transparent PNG would be black in a JPEG: start from white paper.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  return [canvas, ctx];
}

/** An image file as the image to upload. */
export async function prepareImage(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const { width, height } = fitSize(bitmap.width, bitmap.height);
    const [canvas, ctx] = canvasOf(width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    return await encode(canvas, file.type === 'image/jpeg');
  } finally {
    bitmap.close();
  }
}

export interface PdfFile {
  pages: number;
  /** Renders one page (1-based) at upload size. */
  render(page: number, maxSide?: number): Promise<HTMLCanvasElement>;
  close(): void;
}

export async function openPdf(file: File): Promise<PdfFile> {
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  // No XFA forms and no WebAssembly decoders (the CSP allows neither eval nor wasm).
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), enableXfa: false, useWasm: false });
  const doc = await task.promise;
  return {
    pages: doc.numPages,
    async render(n, maxSide = MAX_SIDE) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const { width } = fitSize(base.width * 8, base.height * 8, maxSide);
      const viewport = page.getViewport({ scale: width / base.width });
      const [canvas] = canvasOf(Math.round(viewport.width), Math.round(viewport.height));
      await page.render({ canvas, viewport }).promise;
      return canvas;
    },
    close() {
      void task.destroy();
    },
  };
}

export async function preparePdfPage(pdf: PdfFile, page: number): Promise<Blob> {
  return encode(await pdf.render(page), false);
}
