// Original geometric house-roof & dual-curve icon for Mortgage Lab.
import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

function number(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
}
function chunk(type, data) {
  const input = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([number(data.length), input, number(crc32(input))]);
}
function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return Math.hypot(px - cx, py - cy);
}
function blend(bg, fg, alpha) {
  const a = Math.max(0, Math.min(1, alpha));
  const br = (bg >> 16) & 255, bgc = (bg >> 8) & 255, bb = bg & 255;
  const fr = (fg >> 16) & 255, fgc = (fg >> 8) & 255, fb = fg & 255;
  const r = Math.round(br + (fr - br) * a);
  const g = Math.round(bgc + (fgc - bgc) * a);
  const b = Math.round(bb + (fb - bb) * a);
  return (r << 16) | (g << 8) | b;
}

const BG = 0x2f5d49;        // Deep sage green
const BG_CORNER = 0x254b3a; // Subtle depth gradient
const CREAM = 0xf5f3ec;     // Warm rice paper roofline & loan curve
const BLUE = 0x8ec0e4;      // Soft sky blue ETF ascending curve
const GOLD = 0xe3b97a;      // Warm crossover node

mkdirSync('icons', { recursive: true });
for (const n of [180, 192, 512]) {
  const data = Buffer.alloc((n * 3 + 1) * n);
  const aa = 1.6 / n;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = (x + 0.5) / n;
      const v = (y + 0.5) / n;
      const grad = Math.max(0, Math.min(1, (u + v) * 0.55));
      let color = blend(BG, BG_CORNER, grad * 0.65);

      // Minimalist house roofline chevron
      const dRoofL = distToSegment(u, v, 0.22, 0.43, 0.50, 0.20);
      const dRoofR = distToSegment(u, v, 0.50, 0.20, 0.78, 0.43);
      const dRoof = Math.min(dRoofL, dRoofR);
      const roofA = Math.max(0, Math.min(1, (0.036 - dRoof) / aa));
      if (roofA > 0) color = blend(color, CREAM, roofA);

      // Base axis hairline
      const dBase = distToSegment(u, v, 0.22, 0.79, 0.78, 0.79);
      const baseA = Math.max(0, Math.min(1, (0.018 - dBase) / aa));
      if (baseA > 0) color = blend(color, CREAM, baseA * 0.55);

      // Prepay curve (smooth steady rise cleanly inside house)
      const px = Math.max(0.25, Math.min(0.75, u));
      const t = (px - 0.25) / 0.50;
      const prepayY = 0.74 - 0.20 * t;
      const dPrepay = (u >= 0.23 && u <= 0.77) ? Math.hypot(u - px, v - prepayY) : 1;
      const prepayA = Math.max(0, Math.min(1, (0.025 - dPrepay) / aa));
      if (prepayA > 0) color = blend(color, CREAM, prepayA);

      // ETF curve (exponential sweep crossing upward cleanly below roofline)
      const etfY = 0.75 - 0.29 * Math.pow(t, 1.85);
      const dEtf = (u >= 0.23 && u <= 0.77) ? Math.hypot(u - px, v - etfY) : 1;
      const etfA = Math.max(0, Math.min(1, (0.027 - dEtf) / aa));
      if (etfA > 0) color = blend(color, BLUE, etfA);

      // Warm crossover dot near t = 0.65
      const crossT = 0.65;
      const cx = 0.25 + 0.50 * crossT;
      const cy = 0.74 - 0.20 * crossT;
      const dDot = Math.hypot(u - cx, v - cy);
      const dotA = Math.max(0, Math.min(1, (0.042 - dDot) / aa));
      if (dotA > 0) color = blend(color, GOLD, dotA);

      data.writeUIntBE(color, y * (n * 3 + 1) + 1 + x * 3, 3);
    }
  }
  const png = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([number(n), number(n), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', deflateSync(data)),
    chunk('IEND', Buffer.alloc(0))
  ]);
  writeFileSync('icons/app-' + n + '.png', png);
}
console.log('Generated Mortgage Lab icons (180, 192, 512)');
