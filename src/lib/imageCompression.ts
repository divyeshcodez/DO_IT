/**
 * Client-side image validation & compression for ephemeral evidence verification.
 * Keeps payloads small for Vercel Hobby (4.5 MB body limit) and avoids any cloud image storage.
 */

export const MAX_RAW_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB raw input cap
export const MAX_COMPRESSED_BYTES = 900 * 1024; // ~900 KB max JPEG payload sent to API
const MAX_DIMENSION_PX = 1024;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export interface CompressedEvidenceImage {
  base64Data: string; // raw base64 (without data: prefix) sent ephemerally to /api/verify-evidence
  mimeType: 'image/jpeg';
  sizeBytes: number;
  previewUrl: string; // temporary in-memory preview ONLY — NEVER saved to Firestore or localStorage
}

export async function compressImageFile(file: File): Promise<CompressedEvidenceImage> {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    throw new Error('Only JPG, PNG, and WebP images are supported.');
  }
  if (file.size > MAX_RAW_IMAGE_BYTES) {
    throw new Error('Image is too large (max 5 MB before compression).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image file.'));
      el.src = objectUrl;
    });

    const longest = Math.max(img.naturalWidth || 1, img.naturalHeight || 1);
    const scale = longest > MAX_DIMENSION_PX ? MAX_DIMENSION_PX / longest : 1;
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas compression unavailable in this browser.');
    ctx.drawImage(img, 0, 0, width, height);

    let dataUrl = canvas.toDataURL('image/jpeg', 0.72);
    let base64Data = dataUrl.split(',')[1] ?? '';
    let approxBytes = Math.floor((base64Data.length * 3) / 4);

    if (approxBytes > MAX_COMPRESSED_BYTES) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.5);
      base64Data = dataUrl.split(',')[1] ?? '';
      approxBytes = Math.floor((base64Data.length * 3) / 4);
    }

    if (approxBytes > MAX_COMPRESSED_BYTES) {
      throw new Error('Compressed image still exceeds 900 KB. Please capture a simpler photo.');
    }

    return {
      base64Data,
      mimeType: 'image/jpeg',
      sizeBytes: approxBytes,
      previewUrl: dataUrl,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function compressDataUrl(dataUrl: string): Promise<CompressedEvidenceImage> {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  const file = new File([blob], 'capture.jpg', { type: blob.type || 'image/jpeg' });
  return compressImageFile(file);
}
