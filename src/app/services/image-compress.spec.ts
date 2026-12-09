import { compressInvoiceImage } from './image-compress';

describe('compressInvoiceImage', () => {
  it('returns a jpeg blob and preview url', async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 40;
    canvas.height = 30;
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((value) => (value ? resolve(value) : reject(new Error('blob'))), 'image/png');
    });

    const result = await compressInvoiceImage(blob, 'shot.png');
    expect(result.blob.type).toBe('image/jpeg');
    expect(result.fileName).toBe('shot.jpg');
    expect(result.previewUrl.startsWith('blob:')).toBeTrue();
    URL.revokeObjectURL(result.previewUrl);
  });
});
