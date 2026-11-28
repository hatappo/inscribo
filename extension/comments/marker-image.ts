export const MARKER_IMAGE_KEY = 'commentMarkerImage';
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_STORED_BYTES = 100 * 1024;
const INVALID = 'Choose a static PNG, JPEG or WebP image.';

/** Inspect dimensions before decoding; reject animations rather than silently choosing a frame. */
export function inspectImage(bytes: Uint8Array, type: string) {
  if (bytes.length > MAX_IMAGE_BYTES) throw new Error('Choose an image smaller than 5 MB.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = (offset: number, length: number) => String.fromCharCode(...bytes.subarray(offset, offset + length));
  let width = 0, height = 0;
  try {
    if (type === 'image/png' && text(0, 8) === '\x89PNG\r\n\x1a\n') {
      if (view.getUint32(8) !== 13 || text(12, 4) !== 'IHDR') throw new Error(INVALID);
      width = view.getUint32(16); height = view.getUint32(20);
      let ended = false;
      for (let at = 8; at < bytes.length;) {
        const length = view.getUint32(at), name = text(at + 4, 4);
        if (at + length + 12 > bytes.length || name === 'acTL') throw new Error(INVALID);
        at += length + 12;
        if (name === 'IEND') { if (length || at !== bytes.length) throw new Error(INVALID); ended = true; break; }
      }
      if (!ended) throw new Error(INVALID);
    } else if (type === 'image/jpeg' && view.getUint16(0) === 0xffd8) {
      for (let at = 2; at < bytes.length;) {
        if (bytes[at++] !== 0xff) throw new Error(INVALID);
        while (bytes[at] === 0xff) at++;
        const marker = view.getUint8(at++);
        if (marker === 0xda || marker === 0xd9) break;
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
        const length = view.getUint16(at);
        if (length < 2 || at + length > bytes.length) throw new Error(INVALID);
        if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
          height = view.getUint16(at + 3); width = view.getUint16(at + 5); break;
        }
        at += length;
      }
    } else if (type === 'image/webp' && text(0, 4) === 'RIFF' && text(8, 4) === 'WEBP') {
      if (view.getUint32(4, true) + 8 !== bytes.length) throw new Error(INVALID);
      for (let at = 12; at < bytes.length;) {
        const name = text(at, 4), length = view.getUint32(at + 4, true), start = at + 8;
        if (start + length > bytes.length || name === 'ANIM' || name === 'ANMF') throw new Error(INVALID);
        if (name === 'VP8X') {
          if (length !== 10 || (view.getUint8(start) & 2)) throw new Error(INVALID);
          width = 1 + view.getUint8(start + 4) + (view.getUint8(start + 5) << 8) + (view.getUint8(start + 6) << 16);
          height = 1 + view.getUint8(start + 7) + (view.getUint8(start + 8) << 8) + (view.getUint8(start + 9) << 16);
        } else if (name === 'VP8 ' && !width) {
          if (length < 10 || text(start + 3, 3) !== '\x9d\x01\x2a') throw new Error(INVALID);
          width = view.getUint16(start + 6, true) & 0x3fff; height = view.getUint16(start + 8, true) & 0x3fff;
        } else if (name === 'VP8L' && !width) {
          if (length < 5 || bytes[start] !== 0x2f) throw new Error(INVALID);
          const bits = view.getUint32(start + 1, true);
          width = (bits & 0x3fff) + 1; height = ((bits >>> 14) & 0x3fff) + 1;
        }
        at = start + length + (length % 2);
      }
    }
  } catch { throw new Error(INVALID); }
  if (!width || !height) throw new Error(INVALID);
  if (width > 4096 || height > 4096) throw new Error('Image dimensions must be 4096 × 4096 pixels or smaller.');
  return {width, height};
}

/** Only the normalized, bounded raster format may reach a page. */
export function readMarkerImage(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > Math.ceil(MAX_STORED_BYTES / 3) * 4 + 22 || !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  try {
    const bytes = Uint8Array.from(atob(value.slice(22)), character => character.charCodeAt(0));
    const {width, height} = inspectImage(bytes, 'image/png');
    return bytes.length <= MAX_STORED_BYTES && width === 128 && height === 128 ? value : null;
  } catch { return null; }
}
export function markerBlob(value: string) {
  return new Blob([Uint8Array.from(atob(value.slice(22)), character => character.charCodeAt(0))], {type: 'image/png'});
}
export async function normalizeMarkerImage(file: File): Promise<string> {
  if (file.size > MAX_IMAGE_BYTES) throw new Error('Choose an image smaller than 5 MB.');
  inspectImage(new Uint8Array(await file.arrayBuffer()), file.type);
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Error(INVALID); }
  try {
    if (bitmap.width > 4096 || bitmap.height > 4096) throw new Error('Image dimensions must be 4096 × 4096 pixels or smaller.');
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 128;
    const context = canvas.getContext('2d'); if (!context) throw new Error(INVALID);
    const scale = 128 / Math.max(bitmap.width, bitmap.height), width = bitmap.width * scale, height = bitmap.height * scale;
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, (128 - width) / 2, (128 - height) / 2, width, height);
    return await encodeMarkerCanvas(canvas);
  } finally { bitmap.close(); }
}

/** One emoji grapheme, including joined families, flags, keycaps and skin tones. */
export function readMarkerEmoji(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 64) return null;
  const emoji = value.trim();
  if ([...new Intl.Segmenter(undefined, {granularity: 'grapheme'}).segment(emoji)].length !== 1) return null;
  return /\p{Extended_Pictographic}/u.test(emoji) || /^\p{Regional_Indicator}{2}$/u.test(emoji) || /^[0-9#*]\ufe0f?\u20e3$/u.test(emoji) ? emoji : null;
}
/** Rasterize locally so pages use the same bounded image path as uploaded icons. */
export async function normalizeMarkerEmoji(value: string): Promise<string> {
  const emoji = readMarkerEmoji(value);
  if (!emoji) throw new Error('Enter one emoji.');
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not create the emoji icon.');
  const family = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  context.font = '96px ' + family;
  let metrics = context.measureText(emoji);
  const width = Math.max(metrics.width, metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight);
  const height = metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent;
  context.font = (96 * Math.min(1, 108 / Math.max(1, width, height))) + 'px ' + family;
  metrics = context.measureText(emoji);
  const x = (128 - metrics.actualBoundingBoxLeft - metrics.actualBoundingBoxRight) / 2 + metrics.actualBoundingBoxLeft;
  const y = (128 - metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2 + metrics.actualBoundingBoxAscent;
  context.fillText(emoji, x, y);
  return encodeMarkerCanvas(canvas);
}
async function encodeMarkerCanvas(canvas: HTMLCanvasElement): Promise<string> {
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob || blob.size > MAX_STORED_BYTES) throw new Error(INVALID);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte);
  return 'data:image/png;base64,' + btoa(binary);
}
