import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_FONT_BYTES,
  SEED_PLATFORM_FONTS,
  buildFontFaceCss,
  cleanFontFamily,
  detectFontFile,
  googleFontCssUrl,
  resolvePageFonts,
  safeFontUrl,
} from '../src/lib/fonts.ts';
import { createSuperLocalRepo } from '../src/admin/super/repo-local.ts';
import { createLocalRepo } from '../src/admin/repo-local.ts';

function memory() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

function bytesWithTag(tag: string | number[], total = 32): Uint8Array {
  const arr = new Uint8Array(total);
  if (typeof tag === 'string') {
    for (let i = 0; i < tag.length; i += 1) arr[i] = tag.charCodeAt(i);
  } else {
    tag.forEach((b, i) => (arr[i] = b));
  }
  return arr;
}

test('detectFontFile valida firma binaria real y rechaza archivos falsificados o enormes', () => {
  assert.deepEqual(detectFontFile('MiFuente.woff2', bytesWithTag('wOF2')), {
    ok: true,
    format: 'woff2',
    mime: 'font/woff2',
  });
  assert.deepEqual(detectFontFile('MiFuente.woff', bytesWithTag('wOFF')), {
    ok: true,
    format: 'woff',
    mime: 'font/woff',
  });
  assert.deepEqual(detectFontFile('MiFuente.otf', bytesWithTag('OTTO')), {
    ok: true,
    format: 'opentype',
    mime: 'font/otf',
  });
  assert.deepEqual(detectFontFile('MiFuente.ttf', bytesWithTag([0x00, 0x01, 0x00, 0x00])), {
    ok: true,
    format: 'truetype',
    mime: 'font/ttf',
  });

  // Falsificación de extensión
  assert.equal(detectFontFile('mal.woff2', bytesWithTag('<svg')).ok, false);
  assert.equal(detectFontFile('mal.ttf', bytesWithTag('<!DO')).ok, false);
  assert.equal(detectFontFile('mal.exe', bytesWithTag('wOF2')).ok, false);
  // Tamaño excesivo
  assert.equal(detectFontFile('grande.woff2', bytesWithTag('wOF2', MAX_FONT_BYTES + 1)).ok, false);
});

test('cleanFontFamily, googleFontCssUrl y safeFontUrl evitan inyecciones CSS', () => {
  assert.equal(cleanFontFamily('Plus Jakarta Sans!'), 'Plus Jakarta Sans');
  assert.equal(cleanFontFamily('"><script>'), 'script');
  assert.equal(googleFontCssUrl('DM Sans'), 'https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700;800&display=swap');
  assert.equal(googleFontCssUrl('DM";alert(1)'), null);
  assert.equal(safeFontUrl('javascript:alert(1)'), null);
  assert.equal(safeFontUrl('https://cdn.example.com/a.woff2"'), null);
  assert.equal(safeFontUrl('https://cdn.example.com/a.woff2'), 'https://cdn.example.com/a.woff2');
  assert.equal(safeFontUrl('data:font/woff2;base64,d09GMg=='), 'data:font/woff2;base64,d09GMg==');
});

test('resolvePageFonts limita a máximo 2 fuentes por página y deduplica si son iguales', () => {
  const fonts = SEED_PLATFORM_FONTS;
  const two = resolvePageFonts(
    { font: 'sans', headingFont: 'playfair-display', bodyFont: 'inter' },
    fonts,
  );
  assert.equal(two.loaded.length, 2);
  assert.match(two.headingStack, /^"Playfair Display"/);
  assert.match(two.bodyStack, /^"Inter"/);
  assert.equal(two.stylesheets.length, 2);

  const same = resolvePageFonts(
    { font: 'sans', headingFont: 'outfit', bodyFont: 'outfit' },
    fonts,
  );
  assert.equal(same.loaded.length, 1);
  assert.equal(same.stylesheets.length, 1);

  const sys = resolvePageFonts(
    { font: 'sans', headingFont: 'system-serif', bodyFont: 'system-sans' },
    fonts,
  );
  assert.equal(sys.loaded.length, 0);
  assert.equal(sys.stylesheets.length, 0);
});

test('buildFontFaceCss genera @font-face solo para archivos locales seguros', () => {
  const css = buildFontFaceCss([
    {
      id: 'custom-brand',
      name: 'Custom Brand',
      family: 'Custom Brand',
      category: 'display',
      source: 'file',
      url: 'https://cdn.example.com/custom.woff2',
      format: 'woff2',
    },
    ...SEED_PLATFORM_FONTS.slice(0, 1),
  ]);
  assert.match(css, /@font-face/);
  assert.match(css, /font-family:"Custom Brand"/);
  assert.match(css, /format\("woff2"\)/);
  assert.doesNotMatch(css, /Plus Jakarta Sans/);
});

test('superadmin y admin comparten el catálogo local de fuentes', async () => {
  const storage = memory();
  const superRepo = createSuperLocalRepo({ storage });
  await superRepo.signIn('super@demo.test', 'demo');

  const initial = await superRepo.listFonts();
  assert.ok(initial.length >= 6);

  const uploaded = await superRepo.saveFont(
    {
      id: 'marca-display',
      name: 'Marca Display',
      family: 'Marca Display',
      category: 'display',
      source: 'file',
      url: '',
      format: 'woff2',
    },
    { bytes: bytesWithTag('wOF2', 24), mime: 'font/woff2', fileName: 'marca.woff2' },
  );
  assert.equal(uploaded.source, 'file');
  assert.ok(uploaded.url.startsWith('data:font/woff2;base64,'));

  const adminRepo = createLocalRepo({ storage });
  const fromAdmin = await adminRepo.listFonts();
  assert.ok(fromAdmin.some((f) => f.id === 'marca-display'));

  await superRepo.deleteFont('marca-display');
  const afterDelete = await adminRepo.listFonts();
  assert.equal(afterDelete.some((f) => f.id === 'marca-display'), false);
});
