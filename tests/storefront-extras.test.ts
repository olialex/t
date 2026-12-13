import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nudgeOffset } from '../src/lib/scroll-hint.ts';
import { formatRateBadge } from '../src/lib/format.ts';
import { makeUrls } from '../src/lib/urls.ts';
import { libSvg, usedLibSlugs } from '../src/lib/svg.ts';
import { createSuperLocalRepo } from '../src/admin/super/repo-local.ts';

test('nudgeOffset: empieza en 0, avanza, rebota y vuelve a 0', () => {
  assert.equal(nudgeOffset(0, 40), 0);
  assert.ok(Math.abs(nudgeOffset(0.45, 40) - 40) < 1e-9);
  assert.ok(nudgeOffset(0.525, 40) < 40 && nudgeOffset(0.525, 40) > 30); // rebote pequeño
  assert.ok(Math.abs(nudgeOffset(1, 40)) < 1e-9);
  for (let t = 0; t <= 1; t += 0.01) { const v = nudgeOffset(t, 40); assert.ok(v >= 0 && v <= 40.0001); }
});

test('formatRateBadge: valor y fecha; null sin tasa', () => {
  const money: any = { locale: 'es-VE', secondary: { symbol: 'Bs', rate: 932.0864, updatedAt: '2026-12-02T12:00:00Z' } };
  const b = formatRateBadge(money)!;
  assert.match(b.value, /^Bs\s932,09$/);
  assert.equal(b.date, '02/12');
  assert.equal(formatRateBadge({ locale: 'es-VE' } as any), null);
  assert.equal(formatRateBadge({ locale: 'es-VE', secondary: { symbol: 'Bs', rate: 0 } } as any), null);
});

test('urls.about() cuelga de la tienda', () => {
  assert.equal(makeUrls('/demo').about(), '/demo/nosotros');
});

test('libSvg usa solo iconos limpios y usedLibSlugs no repite', () => {
  const icons = { ok: '<svg viewBox="0 0 1 1"><path d="M0 0h1"/></svg>', mal: '<svg viewBox="0 0 1 1"><script>x</script></svg>' };
  assert.ok(libSvg('lib:ok', icons)?.startsWith('<svg'));
  assert.equal(libSvg('lib:mal', icons), undefined);
  assert.equal(libSvg('lib:nada', icons), undefined);
  assert.equal(libSvg('star', icons), undefined);
  assert.deepEqual(usedLibSlugs(['lib:a', 'star', undefined, 'lib:a', 'lib:b']), ['a', 'b']);
});

test('super admin (demo): guarda, reemplaza y borra iconos', async () => {
  const store = new Map<string, string>();
  const repo = createSuperLocalRepo({ storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) } });
  await repo.signIn('super@demo.test', 'demo');
  const svg = '<svg viewBox="0 0 1 1"><path d="M0 0h1"/></svg>';
  await repo.saveIcon({ slug: 'gorra', name: 'Gorra', svg });
  await repo.saveIcon({ slug: 'gorra', name: 'Gorra 2', svg });
  assert.deepEqual((await repo.listIcons()).map((i) => i.name), ['Gorra 2']);
  await repo.deleteIcon('gorra');
  assert.equal((await repo.listIcons()).length, 0);
});

// ---------- Colecciones y equipo del panel (repo demo) y permisos ----------
import { createLocalRepo } from '../src/admin/repo-local.ts';
import { can, visibleTabs } from '../src/lib/plans.ts';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };

test('colecciones: crear, editar sin duplicar, validar nombre y borrar', async () => {
  const r = createLocalRepo({ storage: mem(), now: () => new Date('2026-12-01T12:00:00Z') });
  const before = (await r.listCollections()).length;
  const c = await r.saveCollection({ title: ' Navidad ', productIds: ['a', 'a', 'b'] });
  assert.equal(c.title, 'Navidad');
  assert.deepEqual(c.productIds, ['a', 'b']);
  const again = await r.saveCollection({ id: c.id, title: 'Navidad 2026', productIds: ['b'] });
  assert.equal(again.id, c.id);
  assert.equal((await r.listCollections()).length, before + 1);
  await assert.rejects(() => r.saveCollection({ title: 'x', productIds: [] }), /nombre/);
  await r.deleteCollection(c.id);
  assert.equal((await r.listCollections()).length, before);
});

test('equipo (demo): añadir, repetido, quitar sin tocar al dueño', async () => {
  const r = createLocalRepo({ storage: mem(), now: () => new Date('2026-12-01T12:00:00Z') });
  const a = await r.teamAdd('Nuevo@Demo.test');
  assert.equal(a.credentials.email, 'nuevo@demo.test');
  await assert.rejects(() => r.teamAdd('nuevo@demo.test'), /ya está/);
  await assert.rejects(() => r.teamAdd('mal'), /válido/);
  const staff = a.members.find((m) => m.role === 'staff')!;
  const owner = a.members.find((m) => m.role === 'admin')!;
  assert.equal((await r.teamRemove(owner.userId)).length, 2);
  assert.equal((await r.teamRemove(staff.userId)).length, 1);
});

test('permisos: el empleado no ve Equipo ni Colecciones; el dueño sí; el stock sigue para ambos', () => {
  const ids = (role: 'staff' | 'owner') => visibleTabs({ role }, 'basic').map((t) => t.id);
  assert.ok(!ids('staff').includes('equipo') && !ids('staff').includes('colecciones'));
  assert.ok(ids('owner').includes('equipo') && ids('owner').includes('colecciones'));
  assert.equal(can({ role: 'staff' }, 'basic', 'team'), false);
  assert.equal(can({ role: 'staff' }, 'basic', 'products'), true);
  assert.equal(can({ role: 'staff' }, 'basic', 'products_edit'), false);
});

// ---------- Iconos de categorías: se guardan y llegan a la vista previa ----------
import { sanitizeConfig } from '../src/lib/plans.ts';
import { applyConfig } from '../src/lib/preview-bridge.ts';
import { demoStorefront } from '../src/lib/data/demo.ts';

test('sanitizeConfig conserva categoryVisuals (plan básico y dueño); el empleado no los cambia', () => {
  const prev = demoStorefront().config;
  const next: typeof prev = { ...prev, categoryVisuals: { c1: { icon: 'lib:gorra' } } };
  for (const plan of ['basic', 'premium'] as const) {
    assert.deepEqual(sanitizeConfig(next, prev, { role: 'owner' }, plan).categoryVisuals, { c1: { icon: 'lib:gorra' } });
  }
  assert.notDeepEqual(sanitizeConfig(next, prev, { role: 'staff' }, 'premium').categoryVisuals, { c1: { icon: 'lib:gorra' } });
});

test('la vista previa avisa a la franja de categorías con un evento', () => {
  const events: any[] = [];
  const win: any = { CustomEvent: class { type: string; detail: any; constructor(t: string, o: any) { this.type = t; this.detail = o.detail; } }, dispatchEvent: (e: any) => events.push(e) };
  const doc: any = { defaultView: win, documentElement: { style: { setProperty() {} }, dataset: {} }, querySelectorAll: () => [], querySelector: () => null };
  const cfg = { ...demoStorefront().config, categoryVisuals: { c1: { icon: 'lib:gorra' } } };
  applyConfig(doc, cfg, { gorra: '<svg viewBox="0 0 1 1"><path d="M0 0h1"/></svg>' });
  assert.equal(events[0].type, 'listo:category-visuals');
  assert.deepEqual(events[0].detail.visuals, { c1: { icon: 'lib:gorra' } });
  assert.ok(events[0].detail.icons.gorra.startsWith('<svg'));
  assert.deepEqual(win.__listoCategoryVisuals, events[0].detail);
});

import {
  discountPercent, isNewProduct, parseDescriptionSections, previewSummary, resolveProductBadge, uniqueGallery,
} from '../src/lib/product-presentation.ts';

test('product-presentation: uniqueGallery filtra vacíos y duplicados sin perder alt/thumb', () => {
  const out = uniqueGallery(
    [
      { src: '', alt: 'vacío' },
      { src: 'https://img/a.webp', alt: 'A', thumb: 'https://img/a_t.webp' },
      { src: 'https://img/a.webp', alt: 'Duplicada' },
      { src: 'https://img/b.webp', alt: 'B' },
    ],
    { src: 'https://img/a.webp', alt: 'Portada' },
  );
  assert.equal(out.length, 2);
  assert.deepEqual(out.map((i) => i.src), ['https://img/a.webp', 'https://img/b.webp']);
  assert.equal(out[0]!.thumb, 'https://img/a_t.webp');
  assert.deepEqual(uniqueGallery([], { src: '', alt: '' }), []);
  // Regresión: la miniatura de portada (otra URL de la misma foto) no debe contarse como 2.ª foto
  assert.equal(uniqueGallery([{ src: 'https://img/full.webp', alt: 'A' }], { src: 'https://img/full-thumb.webp', alt: 'A' }).length, 1);
  assert.equal(uniqueGallery([], { src: 'https://img/solo-thumb.webp', alt: 'A' }).length, 1);
});

test('product-presentation: discountPercent, previewSummary y parseDescriptionSections', () => {
  assert.equal(discountPercent({ price: 15, compareAtPrice: 20 }), 25);
  assert.equal(discountPercent({ price: 20, compareAtPrice: 20 }), null);
  assert.equal(discountPercent({ price: 10 }), null);

  assert.equal(previewSummary('Texto largo\n- punto', 'Subtítulo breve'), 'Subtítulo breve');
  const trimmed = previewSummary('- Primer beneficio importante con mucho texto adicional para validar el corte en palabras limpias sin cortar a mitad de palabra.', undefined, 65);
  assert.ok(trimmed.length <= 65 && trimmed.endsWith('…'));

  const parsed = parseDescriptionSections('Fórmula suave diaria.\n\n- Sin fragancia\n• Apta para piel sensible\n✔ Hidratación 48h\n\nModo de uso diario.');
  assert.deepEqual(parsed.paragraphs, ['Fórmula suave diaria.', 'Modo de uso diario.']);
  assert.deepEqual(parsed.highlights, ['Sin fragancia', 'Apta para piel sensible', 'Hidratación 48h']);
});

test('product-presentation: resolveProductBadge calcula etiquetas por algoritmo incluyendo Nuevo configurable', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  const recentIso = '2026-12-01T12:00:00Z';
  const fifteenDaysIso = '2026-11-25T12:00:00Z';
  const oldIso = '2026-08-01T12:00:00Z';

  // 1. Agotado gana sobre oferta, nuevo y más vendido
  assert.deepEqual(
    resolveProductBadge({ inStock: false, price: 10, compareAtPrice: 20, soldCount: 50, createdAt: recentIso }, now),
    { kind: 'out', label: 'Agotado' },
  );
  // 2. Oferta activa gana sobre nuevo y más vendido (y discountPercent conserva el -25%)
  assert.deepEqual(
    resolveProductBadge({ inStock: true, price: 15, compareAtPrice: 20, offerEndsAt: '2026-12-20T23:59:59Z', soldCount: 50, createdAt: recentIso }, now),
    { kind: 'sale', label: 'Oferta' },
  );
  assert.equal(discountPercent({ price: 15, compareAtPrice: 20, offerEndsAt: '2026-12-20T23:59:59Z' }, now), 25);
  // Oferta expirada ya no marca oferta y cae a Nuevo o Más vendido según corresponda
  assert.deepEqual(
    resolveProductBadge({ inStock: true, price: 15, compareAtPrice: 20, offerEndsAt: '2026-12-05T00:00:00Z', soldCount: 40, createdAt: oldIso }, now),
    { kind: 'popular', label: 'Más vendido' },
  );
  assert.equal(
    resolveProductBadge({ inStock: true, price: 15, compareAtPrice: 20, offerEndsAt: '2026-12-05T00:00:00Z', soldCount: 2, createdAt: oldIso }, now),
    null,
  );
  // 3. Producto reciente recibe «Nuevo» dentro de los días configurados y caduca después
  assert.equal(isNewProduct({ createdAt: recentIso }, now), true);
  assert.equal(isNewProduct({ createdAt: oldIso }, now), false);
  assert.deepEqual(
    resolveProductBadge({ inStock: true, price: 20, soldCount: 2, createdAt: recentIso }, now),
    { kind: 'new', label: 'Nuevo' },
  );
  // Con límite personalizado de 10 días, un producto de hace 15 días ya deja de ser "Nuevo"
  assert.equal(
    resolveProductBadge({ inStock: true, price: 20, soldCount: 2, createdAt: fifteenDaysIso }, { now, merchandising: { newDays: 10 } }),
    null,
  );
  // Desactivar showNewBadge oculta "Nuevo" y permite caer a "Más vendido"
  assert.deepEqual(
    resolveProductBadge({ inStock: true, price: 20, soldCount: 40, createdAt: recentIso }, { now, merchandising: { showNewBadge: false } }),
    { kind: 'popular', label: 'Más vendido' },
  );
  // 4. Más vendido en productos no recientes
  assert.deepEqual(
    resolveProductBadge({ inStock: true, price: 20, soldCount: 40, createdAt: oldIso }, now),
    { kind: 'popular', label: 'Más vendido' },
  );
  // 5. Sin condición especial -> null
  assert.equal(
    resolveProductBadge({ inStock: true, price: 20, soldCount: 3, createdAt: oldIso }, now),
    null,
  );
});

