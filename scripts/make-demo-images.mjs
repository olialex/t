// Genera imágenes SVG de ejemplo en public/demo-assets/ (sin descargar nada).
// Uso: pnpm demo-images
import { mkdirSync, writeFileSync } from 'node:fs';

const out = new URL('../public/demo-assets/', import.meta.url);
mkdirSync(out, { recursive: true });

// nombre, tono (0-360), forma
const items = [
  ['hero', 160, 'scene'],
  ['p-camiseta', 215, 'shirt'],
  ['p-gorra', 28, 'cap'],
  ['p-sudadera', 340, 'shirt'],
  ['p-vela', 38, 'jar'],
  ['p-taza', 190, 'mug'],
  ['p-manta', 12, 'blanket'],
  ['p-cargador', 250, 'box'],
  ['p-funda', 275, 'box'],
  ['p-crema', 150, 'jar'],
  ['p-jabon', 95, 'box'],
  ['p-bolso', 20, 'bag'],
  ['p-cuaderno', 225, 'box'],
  ['about-1', 200, 'scene'],
  ['about-2', 40, 'scene'],
  ['about-3', 320, 'scene'],
  ['avatar', 30, 'face'],
];

const hsl = (h, s, l) => `hsl(${h} ${s}% ${l}%)`;

function shape(kind, h) {
  const body = hsl(h, 38, 42);
  const light = hsl(h, 45, 62);
  const shadow = `<ellipse cx="400" cy="640" rx="190" ry="20" fill="${hsl(h, 20, 40)}" opacity=".18"/>`;
  switch (kind) {
    case 'shirt':
      return `${shadow}<path d="M250 250l90-40q60 40 120 0l90 40 70 110-70 40-30-40v250H280V360l-30 40-70-40z" fill="${body}"/><path d="M340 210q60 40 120 0" fill="none" stroke="${light}" stroke-width="10"/>`;
    case 'cap':
      return `${shadow}<path d="M230 470q0-190 170-190t170 190z" fill="${body}"/><path d="M215 470h390q-30 60-195 60t-195-60z" fill="${light}"/>`;
    case 'jar':
      return `${shadow}<rect x="290" y="330" width="220" height="290" rx="36" fill="${body}"/><rect x="310" y="280" width="180" height="64" rx="14" fill="${light}"/>`;
    case 'mug':
      return `${shadow}<rect x="280" y="320" width="220" height="280" rx="34" fill="${body}"/><path d="M500 380h30a52 52 0 010 104h-30" fill="none" stroke="${light}" stroke-width="26"/>`;
    case 'blanket':
      return `${shadow}<rect x="230" y="300" width="340" height="300" rx="20" fill="${body}"/><path d="M230 380h340M230 460h340M230 540h340" stroke="${light}" stroke-width="14"/>`;
    case 'bag':
      return `${shadow}<path d="M330 330q0-90 70-90t70 90" fill="none" stroke="${light}" stroke-width="22"/><rect x="260" y="330" width="280" height="290" rx="30" fill="${body}"/>`;
    case 'face':
      return `<circle cx="400" cy="330" r="130" fill="${light}"/><path d="M190 760q0-250 210-250t210 250z" fill="${body}"/>`;
    case 'scene':
      return `<circle cx="560" cy="250" r="110" fill="${light}" opacity=".55"/><path d="M0 560q200-140 400-40t400-60v340H0z" fill="${body}" opacity=".85"/><path d="M0 660q220-100 420-20t380-30v190H0z" fill="${hsl(h, 40, 32)}"/>`;
    default:
      return `${shadow}<rect x="270" y="300" width="260" height="320" rx="30" fill="${body}"/><rect x="300" y="340" width="200" height="14" rx="7" fill="${light}"/><rect x="300" y="372" width="140" height="14" rx="7" fill="${light}"/>`;
  }
}

for (const [name, h, kind] of items) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800" width="800" height="800"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${hsl(h, 55, 93)}"/><stop offset="1" stop-color="${hsl(h + 25, 50, 84)}"/></linearGradient></defs><rect width="800" height="800" fill="url(#g)"/>${shape(kind, h)}</svg>\n`;
  writeFileSync(new URL(`${name}.svg`, out), svg);
}
console.log(`Listo: ${items.length} imágenes en public/demo-assets/`);
