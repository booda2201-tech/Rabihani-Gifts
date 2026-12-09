const MAX_WIDTH = 1280;
const TARGET_BYTES = 250 * 1024;
const START_QUALITY = 0.72;
const MIN_QUALITY = 0.4;

export interface CompressedImage {
  blob: Blob;
  previewUrl: string;
  fileName: string;
}

/** Compress invoice photo for fast upload: max width 1280px, JPEG ~0.72, target < 250KB. */
export async function compressInvoiceImage(file: File | Blob, fileName = 'invoice.jpg'): Promise<CompressedImage> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, MAX_WIDTH / Math.max(bitmap.width, 1));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('تعذر تجهيز الصورة');
    }
    ctx.drawImage(bitmap, 0, 0, width, height);

    let quality = START_QUALITY;
    let blob = await canvasToJpeg(canvas, quality);
    while (blob.size > TARGET_BYTES && quality > MIN_QUALITY) {
      quality = Math.max(MIN_QUALITY, quality - 0.08);
      blob = await canvasToJpeg(canvas, quality);
    }

    return {
      blob,
      previewUrl: URL.createObjectURL(blob),
      fileName: ensureJpegName(fileName)
    };
  } finally {
    bitmap.close();
  }
}

function canvasToJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('تعذر ضغط الصورة'));
          return;
        }
        resolve(blob);
      },
      'image/jpeg',
      quality
    );
  });
}

function ensureJpegName(name: string): string {
  const base = (name || 'invoice').replace(/\.[^.]+$/, '');
  return `${base || 'invoice'}.jpg`;
}
