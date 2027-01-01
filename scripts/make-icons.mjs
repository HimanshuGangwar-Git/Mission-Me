// Generates the PWA icons (PNG) with no extra packages: deep blue background, a 24-hour dial ring with a lit
// morning arc, and a white hand. Colours match the redesign's deep blue palette (docs/MISSION_ME_SPEC.md section 6).
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";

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

function png(size) {
  const bg = [23, 53, 107]; // #17356B, the top area
  const ring = [43, 81, 150]; // #2B5196, the dial ring
  const lit = [169, 214, 255]; // #A9D6FF, the lit arc from noon to 6 pm (the top-right quarter of the ring)
  const hand = [255, 255, 255];
  const cx = size / 2, cy = size / 2;
  const rOuter = size * 0.38, rInner = size * 0.27;
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 3);
    row[0] = 0;
    for (let x = 0; x < size; x++) {
      let c = bg;
      const dx = x - cx, dy = y - cy;
      const d = Math.hypot(dx, dy);
      // Angle clockwise from the top, so noon is at the top as in the app's dial.
      const angle = Math.atan2(dx, -dy);
      if (d <= rOuter && d >= rInner) c = angle >= 0 && angle <= Math.PI / 2 ? lit : ring;
      if (Math.abs(dx) <= size * 0.03 && dy <= 0 && dy >= -rOuter * 0.8) c = hand;
      if (d <= size * 0.05) c = hand;
      row.set(c, 1 + x * 3);
    }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(Buffer.concat(rows))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

mkdirSync("public/icons", { recursive: true });
writeFileSync("public/icons/icon-192.png", png(192));
writeFileSync("public/icons/icon-512.png", png(512));
console.log("icons written");
