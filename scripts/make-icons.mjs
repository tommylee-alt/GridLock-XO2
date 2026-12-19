// Generates public/icon.svg and PNG icons. Run: npm run icons
import {writeFileSync} from 'node:fs';
import sharp from 'sharp';

const grid = `
  <rect x="96" y="96" width="320" height="320" rx="48" fill="#0A3C94" fill-opacity=".55" stroke="#BFE9FF" stroke-opacity=".5" stroke-width="6"/>
  <rect x="198" y="108" width="14" height="296" rx="4" fill="#EAF6FF"/>
  <rect x="300" y="108" width="14" height="296" rx="4" fill="#EAF6FF"/>
  <rect x="108" y="198" width="296" height="14" rx="4" fill="#EAF6FF"/>
  <rect x="108" y="300" width="296" height="14" rx="4" fill="#EAF6FF"/>
  <g stroke="#FF7A1A" stroke-width="20" stroke-linecap="round"><path d="M128 128L176 176M176 128L128 176"/></g>
  <circle cx="358" cy="358" r="27" fill="none" stroke="#7FD6FF" stroke-width="18"/>`;

const defs = `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0AA0C8"/><stop offset="1" stop-color="#1F5BFF"/></linearGradient></defs>`;
const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${defs}<rect width="512" height="512" rx="112" fill="url(#g)"/>${grid}</svg>`;
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${defs}<rect width="512" height="512" fill="url(#g)"/><g transform="translate(256 256) scale(.78) translate(-256 -256)">${grid}</g></svg>`;

writeFileSync('public/icon.svg', icon);
const png = (svg, size, out) => sharp(Buffer.from(svg)).resize(size, size).png().toFile(out);
await Promise.all([
  png(icon, 192, 'public/pwa-192x192.png'),
  png(icon, 512, 'public/pwa-512x512.png'),
  png(maskable, 512, 'public/pwa-maskable-512x512.png'),
  png(icon, 180, 'public/apple-touch-icon.png'),
]);
console.log('icons written to public/');
