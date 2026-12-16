// Taking the plain background off a producer logo, so only the artwork is left
// (shown on the light logo tiles and printed on the 3D bottle labels). It works
// only where it's safe: a plain, light background around the edge. Photos and
// patterned or dark backgrounds are left alone. The background is taken out from
// the edges inwards, plus small enclosed patches of exactly the same colour (the
// insides of letters); edges are softened and lose the background's tint.
// Pure: pixels in, pixels out, so it can be unit-tested.

export type ClearResult =
  | { result: "cleared"; px: Uint8ClampedArray; bg: [number, number, number] }
  /** No one colour around the outside (a photo, a pattern, or artwork already cut out). */
  | { result: "busy" }
  /** The background is dark or strong: the artwork would vanish on the light tiles. */
  | { result: "dark" }
  /** Hardly anything would change, or hardly anything would be left. */
  | { result: "none" };

/** Colour distance: below this a pixel is background, above HI it's artwork, between is a soft edge. */
const LO = 22;
const HI = 64;
/** Share of the edge that has to be the background colour. */
const PLAIN = 0.6;

const dist = (px: Uint8ClampedArray, i: number, bg: number[]) =>
  Math.hypot(px[i] - bg[0], px[i + 1] - bg[1], px[i + 2] - bg[2]);

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
};

export function clearBackground(src: Uint8ClampedArray, w: number, h: number, opts: { allowDark?: boolean } = {}): ClearResult {
  const n = w * h;
  if (n === 0) return { result: "none" };

  // The picture's outside: solid pixels on its edge or next to a see-through one. (Logos
  // saved from the crop screen often sit in see-through margins, background and all.)
  const alpha = (p: number) => src[p * 4 + 3];
  const edge: number[] = [];
  let opaque = 0;
  for (let p = 0; p < n; p++) {
    if (alpha(p) < 128) continue;
    opaque++;
    const x = p % w, y = (p - x) / w;
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || alpha(p - 1) < 128 || alpha(p + 1) < 128 || alpha(p - w) < 128 || alpha(p + w) < 128) edge.push(p);
  }
  if (!edge.length || opaque === 0) return { result: opaque ? "busy" : "none" };

  const bg = [0, 1, 2].map((c) => median(edge.map((p) => src[p * 4 + c]))) as [number, number, number];
  const plain = edge.filter((p) => dist(src, p * 4, bg) < LO * 1.6).length / edge.length;
  if (plain < PLAIN) return { result: "busy" };
  const lum = 0.2126 * bg[0] + 0.7152 * bg[1] + 0.0722 * bg[2];
  const grey = Math.max(...bg) - Math.min(...bg);
  if (!opts.allowDark && (lum < 185 || grey > 40)) return { result: "dark" };

  // From the edges inwards: everything close to the background colour that touches it.
  const d = new Float32Array(n);
  for (let p = 0; p < n; p++) d[p] = src[p * 4 + 3] < 8 ? 0 : dist(src, p * 4, bg);
  const out = new Uint8Array(n); // 1: background (or soft edge)
  const queue = new Int32Array(n);
  let head = 0, tail = 0;
  const seed = (p: number) => {
    out[p] = 1;
    queue[tail++] = p;
  };
  for (const p of edge) if (!out[p] && d[p] < HI) seed(p);
  // Enclosed patches of the very same colour too (inside an "o", between letters), with their soft edges.
  for (let p = 0; p < n; p++) if (!out[p] && d[p] < LO) seed(p);
  while (head < tail) {
    const p = queue[head++];
    // Soft edge pixels don't carry the fill further in, so it can't creep through pale artwork.
    if (d[p] >= LO * 1.6) continue;
    const x = p % w, y = (p - x) / w;
    const near = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1];
    for (const q of near) {
      if (q >= 0 && !out[q] && d[q] < HI) {
        out[q] = 1;
        queue[tail++] = q;
      }
    }
  }

  const px = new Uint8ClampedArray(src);
  let gone = 0;
  for (let p = 0; p < n; p++) {
    if (!out[p]) continue;
    const i = p * 4;
    if (src[i + 3] < 128) {
      px[i + 3] = 0; // see-through already
      continue;
    }
    const a = Math.max(0, Math.min(1, (d[p] - LO) / (HI - LO))) * (src[i + 3] / 255);
    if (a <= 0) {
      px[i + 3] = 0;
      gone++;
      continue;
    }
    // Take the background's tint out of the soft edge.
    for (let c = 0; c < 3; c++) px[i + c] = (src[i + c] - (1 - a) * bg[c]) / a;
    px[i + 3] = Math.round(a * 255);
    if (a < 0.5) gone++;
  }
  // Of what was solid: how much comes off.
  const share = gone / opaque;
  if (share < 0.03 || share > 0.985) return { result: "none" };
  return { result: "cleared", px, bg };
}

/** Reads a picture's pixels (at most `max` pixels on its longer side). */
export async function readPixels(blob: Blob, max = 1024): Promise<{ px: Uint8ClampedArray; w: number; h: number }> {
  const img = await createImageBitmap(blob);
  const s = Math.min(1, max / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * s));
  const h = Math.max(1, Math.round(img.height * s));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const x = c.getContext("2d", { willReadFrequently: true })!;
  x.drawImage(img, 0, 0, w, h);
  img.close();
  return { px: x.getImageData(0, 0, w, h).data, w, h };
}

/** Pixels back into a PNG. */
export async function toPng(px: Uint8ClampedArray, w: number, h: number): Promise<Blob> {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(px), w, h), 0, 0);
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't make the picture."))), "image/png"));
}
