// Turns a phone photo into a web-ready product photo in the browser, like scripts/add-photos.mjs:
// 800 x 800 white square, product centred with a margin, WebP under 150 KB (JPEG where WebP can't be made).
const SIZE = 800;
const PAD = 40;
const MAX_BYTES = 150 * 1024;

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const src = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, src });
    img.onerror = () => {
      URL.revokeObjectURL(src);
      reject(new Error('That file is not a photo this browser can open (try a JPEG or PNG).'));
    };
    img.src = src;
  });
}

const toBlob = (canvas, type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));

function base64(buffer) {
  const bytes = new Uint8Array(buffer);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/**
 * Returns { blob, data (base64), ext ('webp' | 'jpg'), previewUrl, bytes }.
 * The white border around the product is trimmed first, so tubs fill the square evenly.
 */
export async function squarePhoto(file) {
  const { img, src } = await loadImage(file);
  try {
    // Find the product: the box of pixels that are not near-white (photos on a white sheet).
    const probe = document.createElement('canvas');
    const scale = Math.min(1, 400 / Math.max(img.naturalWidth, img.naturalHeight));
    probe.width = Math.max(1, Math.round(img.naturalWidth * scale));
    probe.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const pc = probe.getContext('2d', { willReadFrequently: true });
    pc.fillStyle = '#fff';
    pc.fillRect(0, 0, probe.width, probe.height);
    pc.drawImage(img, 0, 0, probe.width, probe.height);
    const { data } = pc.getImageData(0, 0, probe.width, probe.height);
    let x0 = probe.width;
    let y0 = probe.height;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < probe.height; y++) {
      for (let x = 0; x < probe.width; x++) {
        const i = (y * probe.width + x) * 4;
        if (data[i] < 240 || data[i + 1] < 240 || data[i + 2] < 240) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    let sx = 0;
    let sy = 0;
    let sw = img.naturalWidth;
    let sh = img.naturalHeight;
    if (x1 > x0 && y1 > y0) {
      sx = x0 / scale;
      sy = y0 / scale;
      sw = (x1 - x0 + 1) / scale;
      sh = (y1 - y0 + 1) / scale;
    }
    const canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, SIZE, SIZE);
    const room = SIZE - PAD * 2;
    const k = Math.min(room / sw, room / sh);
    const w = sw * k;
    const h = sh * k;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, sw, sh, (SIZE - w) / 2, (SIZE - h) / 2, w, h);

    let ext = 'webp';
    let blob = null;
    for (const q of [0.82, 0.72, 0.62, 0.5, 0.4]) {
      blob = await toBlob(canvas, 'image/webp', q);
      if (!blob || blob.type !== 'image/webp') {
        blob = null;
        break;
      }
      if (blob.size <= MAX_BYTES) break;
    }
    if (!blob) {
      ext = 'jpg';
      for (const q of [0.85, 0.75, 0.65, 0.55, 0.45]) {
        blob = await toBlob(canvas, 'image/jpeg', q);
        if (blob.size <= MAX_BYTES) break;
      }
    }
    return { blob, ext, bytes: blob.size, data: base64(await blob.arrayBuffer()), previewUrl: URL.createObjectURL(blob) };
  } finally {
    URL.revokeObjectURL(src);
  }
}
