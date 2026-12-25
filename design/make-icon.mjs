// Music:mark 아이콘: Diary:mark 와 같은 규칙 (DM Serif Display Italic 소문자, 흰 글자 + 검정 외곽선 잔상)
// 실행: npm i --no-save opentype.js sharp @expo-google-fonts/dm-serif-display && node design/make-icon.mjs
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
const ROOT = path.resolve(import.meta.dirname, '..');
const LIB = path.resolve(process.argv[2] || ROOT) + '/';
const require = createRequire(LIB);
const opentype = require('opentype.js'), sharp = require('sharp');
const b = fs.readFileSync(LIB + 'node_modules/@expo-google-fonts/dm-serif-display/400Regular_Italic/DMSerifDisplay_400Regular_Italic.ttf');
const f = opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
const BG = '#F4721E', INK = '#FFFFFF', LINE = '#111111';
const DX = 0.0749, DY = -0.0467, SW = 0.0068; // 잔상 위치와 선 굵기: 시리즈 공통 값
const n = v => (Math.round(v * 100) / 100).toString();
const pd = p => p.commands.map(c => c.type === 'Z' ? 'Z' : c.type === 'Q' ? `Q${n(c.x1)} ${n(c.y1)} ${n(c.x)} ${n(c.y)}` : c.type === 'C' ? `C${n(c.x1)} ${n(c.y1)} ${n(c.x2)} ${n(c.y2)} ${n(c.x)} ${n(c.y)}` : `${c.type}${n(c.x)} ${n(c.y)}`).join('');
function icon(ch, w) {
  const u = f.getPath(ch, 0, 0, 1000).getBoundingBox();
  const size = w / ((u.x2 - u.x1) + DX * 1000 + SW * 1000) * 1000, k = size / 1000, sw = SW * size;
  const ox = 512 - (u.x1 * k + u.x2 * k + DX * size) / 2, oy = 512 - (u.y1 * k + DY * size + u.y2 * k) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024"><rect width="1024" height="1024" fill="${BG}"/><path d="${pd(f.getPath(ch, ox, oy, size))}" fill="${INK}"/><path d="${pd(f.getPath(ch, ox + DX * size, oy + DY * size, size))}" fill="none" stroke="${LINE}" stroke-width="${n(sw)}" stroke-linejoin="miter"/></svg>`;
}
const main = icon('m', 780);  // 780: 시리즈에서 m 에 쓰는 폭
const mask = icon('m', 640);  // 안드로이드가 동그랗게 잘라도 글자가 남는 크기
const png = (svg, size, name) => sharp(Buffer.from(svg)).resize(size).flatten({ background: BG }).removeAlpha().png().toFile(path.join(ROOT, name));
fs.writeFileSync(path.join(ROOT, 'icon.svg'), main);
await Promise.all([png(main, 1024, 'design/Musicmark-icon-1024.png'), png(main, 192, 'icon-192.png'), png(main, 512, 'icon-512.png'), png(mask, 512, 'icon-maskable-512.png')]);
