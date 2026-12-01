// Generates PNG app icons (iOS requires PNG for apple-touch-icon) without dependencies.
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

function icon(size) {
  const px = Buffer.alloc(size * (size * 3 + 1));
  const c = size / 2;
  for (let y = 0; y < size; y++) {
    const row = y * (size * 3 + 1);
    px[row] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      const dx = (x - c) / size, dy = (y - c) / size;
      const r = Math.hypot(dx, dy);
      // background gradient
      let R = 15 + 10 * (y / size), G = 23 + 30 * (y / size), B = 32 + 20 * (y / size);
      // ring (progress-style): 3/4 green arc
      const ang = (Math.atan2(dy, dx) + Math.PI * 2.5) % (Math.PI * 2);
      if (r > 0.27 && r < 0.36) {
        if (ang < Math.PI * 1.5) { R = 52; G = 211; B = 153; } else { R = 45; G = 60; B = 75; }
      }
      // inner leaf dot
      if (Math.hypot(dx, dy + 0.02) < 0.11) { R = 250; G = 204; B = 21; }
      const i = row + 1 + x * 3;
      px[i] = R; px[i + 1] = G; px[i + 2] = B;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(px)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

mkdirSync("public/icons", { recursive: true });
for (const s of [180, 192, 512]) writeFileSync(`public/icons/icon-${s}.png`, icon(s));
console.log("icons written");
