// 產生 PWA 圖示：紫底 + 白色麥克風。無第三方相依，純 Node 手刻 PNG。
import zlib from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1));
  }
  return (~c) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const t = Buffer.from(type, 'ascii');
  const body = Buffer.concat([t, data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function png(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit, RGBA
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter none
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

function draw(size) {
  const buf = Buffer.alloc(size * size * 4);
  const set = (x, y, r, g, b, a = 255) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const i = (y * size + x) * 4;
    buf[i] = r; buf[i + 1] = g; buf[i + 2] = b; buf[i + 3] = a;
  };
  // 背景：垂直漸層 紫
  for (let y = 0; y < size; y++) {
    const t = y / size;
    const r = Math.round(108 + (139 - 108) * t);
    const g = Math.round(92 + (123 - 92) * t);
    const b = Math.round(231 + (255 - 231) * t);
    for (let x = 0; x < size; x++) set(x, y, r, g, b);
  }
  const cx = size / 2;
  const W = 255, GW = 255, BW = 255; // 白
  // 麥克風主體（膠囊）
  const bodyW = size * 0.22, bodyTop = size * 0.20, bodyBot = size * 0.52;
  const rad = bodyW / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - cx;
      if (y >= bodyTop + rad && y <= bodyBot - rad) {
        if (Math.abs(dx) <= rad) set(x, y, W, GW, BW);
      } else if (y < bodyTop + rad) {
        if (dx * dx + (y - (bodyTop + rad)) ** 2 <= rad * rad) set(x, y, W, GW, BW);
      } else if (y > bodyBot - rad && y <= bodyBot) {
        if (dx * dx + (y - (bodyBot - rad)) ** 2 <= rad * rad) set(x, y, W, GW, BW);
      }
    }
  }
  // 下方支架弧線（U 形托架）
  const arcR = size * 0.20, arcCy = bodyBot - rad, thick = size * 0.035;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - cx, dy = y - arcCy;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (dy >= 0 && d >= arcR - thick && d <= arcR) set(x, y, W, GW, BW);
    }
  }
  // 立柱
  const stemTop = arcCy + arcR - thick, stemBot = size * 0.80;
  for (let y = stemTop; y <= stemBot; y++)
    for (let x = Math.round(cx - thick / 2); x <= Math.round(cx + thick / 2); x++) set(x, y, W, GW, BW);
  // 底座
  const baseW = size * 0.16;
  for (let x = Math.round(cx - baseW / 2); x <= Math.round(cx + baseW / 2); x++)
    for (let y = Math.round(stemBot); y <= Math.round(stemBot + thick); y++) set(x, y, W, GW, BW);

  return png(size, size, buf);
}

mkdirSync(new URL('./icons/', import.meta.url), { recursive: true });
for (const s of [192, 512]) {
  writeFileSync(new URL(`./icons/icon-${s}.png`, import.meta.url), draw(s));
  console.log(`icons/icon-${s}.png 產生完成`);
}
