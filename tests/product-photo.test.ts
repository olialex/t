import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkQuota, dedupeAddedImages, dedupeFiles, hasCurrentContext, mergeIntoDraft, parseExtraction,
  validatePhotoRequest, buildExtractionPrompt, MAX_PHOTOS, PHOTO_LIMITS,
} from '../src/lib/ai/product-photo.ts';

const T = '11111111-1111-1111-1111-111111111111';
const cats = [{ id: 'c1', name: 'Calzado' }, { id: 'c2', name: 'Ropa' }];
const photo = { mime: 'image/jpeg', data: 'QUJD' };

test('validatePhotoRequest: acepta lo correcto y limpia', () => {
  const r = validatePhotoRequest({ tenantId: T, photos: [photo], hint: '  zapatos  ', categories: [...cats, { id: 5 }, null] });
  assert.equal(r.ok, true);
  if (r.ok) { assert.equal(r.value.hint, 'zapatos'); assert.equal(r.value.categories.length, 2); }
});

test('validatePhotoRequest: permite completar sin fotos cuando hay título, descripción o indicación', () => {
  const byTitle = validatePhotoRequest({ tenantId: T, photos: [], hint: '', current: { name: 'Camisa polo', description: 'Algodón peinado' }, categories: cats });
  assert.equal(byTitle.ok, true);
  if (byTitle.ok) assert.equal(byTitle.value.current?.name, 'Camisa polo');

  const byHint = validatePhotoRequest({ tenantId: T, photos: [], hint: 'Termo de acero 1L', categories: cats });
  assert.equal(byHint.ok, true);

  // Solo categoría preseleccionada sin nombre/texto/fotos sigue rechazando
  const onlyCat = validatePhotoRequest({ tenantId: T, photos: [], hint: '', current: { categoryId: 'c1' }, categories: cats });
  assert.equal(onlyCat.ok, false);
});

test('validatePhotoRequest: rechaza tienda, fotos, tipo, base64 y tamaño', () => {
  const bad = (b: object) => { const r: any = validatePhotoRequest({ tenantId: T, photos: [photo], ...b }); assert.equal(r.ok, false); return r.error as string; };
  assert.match(bad({ tenantId: 'x' }), /Tienda/);
  assert.match(bad({ photos: [] }), /al menos una/);
  assert.match(bad({ photos: Array(MAX_PHOTOS + 1).fill(photo) }), /Máximo/);
  assert.match(bad({ photos: [{ mime: 'image/gif', data: 'QUJD' }] }), /JPG/);
  assert.match(bad({ photos: [{ mime: 'image/png', data: 'no es base64!' }] }), /leer/);
  assert.match(bad({ photos: [{ mime: 'image/png', data: 'A'.repeat(3_000_000) }] }), /pesa/);
  assert.equal((validatePhotoRequest(null) as any).ok, false);
});

test('dedupeFiles y dedupeAddedImages: evita duplicar fotos nuevas o ya cargadas', () => {
  const f1 = { name: 'Frente.jpg', size: 1000, lastModified: 1 };
  const f2 = { name: 'Etiqueta.jpg', size: 2000, lastModified: 2 };
  const d = dedupeFiles([f1], [f1, f2, { ...f1 }], 3);
  assert.equal(d.next.length, 2);
  assert.equal(d.added, 1);
  assert.equal(d.skippedDuplicates, 2);

  // Filtra duplicados tanto contra imágenes ya cargadas como dentro del mismo lote nuevo
  assert.deepEqual(
    dedupeAddedImages([{ src: 'a' }], [{ src: 'a' }, { src: 'b' }, { src: 'b' }, { src: 'c' }]),
    [{ src: 'b' }, { src: 'c' }],
  );
});

test('checkQuota: off, básico y pro con topes mensuales', () => {
  assert.equal((checkQuota('off', { scans: 0, images: 0 }) as any).code, 'ai_off');
  assert.deepEqual(checkQuota('basic', { scans: 1, images: 0 }), { ok: true });
  assert.deepEqual(checkQuota('pro', { scans: 1, images: 0 }), { ok: true });
  assert.equal((checkQuota('basic', { scans: PHOTO_LIMITS.basic.scans, images: 0 }) as any).code, 'quota');
  assert.deepEqual(checkQuota('pro', { scans: 5000, images: 0 }), { ok: true }); // Pro: sin límite
});

test('parseExtraction: limpia, valida categoría, precio, opciones, especificaciones e imageAlt', () => {
  const raw = '```json\n' + JSON.stringify({
    name: '  Zapato   Nike Air  ', description: 'Cómodo', categoryId: 'c1', price: '49,9', confidence: 3,
    imageAlt: 'Zapato deportivo Nike Air',
    options: [{ name: 'Talla', values: ['40', '41', '40', ''] }, { name: '', values: ['x'] }, { name: 'Color', values: [] }],
    specs: [{ label: 'Material', value: 'Malla transpirable' }, { label: 'material', value: 'duplicado' }, { label: '', value: 'x' }],
    missing: ['color', ''],
  }) + '\n```';
  const e = parseExtraction(raw, cats)!;
  assert.equal(e.name, 'Zapato Nike Air');
  assert.equal(e.categoryId, 'c1');
  assert.equal(e.price, 49.9);
  assert.equal(e.confidence, 1);
  assert.equal(e.imageAlt, 'Zapato deportivo Nike Air');
  assert.deepEqual(e.options, [{ name: 'Talla', values: ['40', '41'] }]);
  assert.deepEqual(e.specs, [{ label: 'Material', value: 'Malla transpirable' }]);
  assert.deepEqual(e.missing, ['color']);
});

test('parseExtraction: categoría inventada, precio absurdo, JSON roto o vacío', () => {
  assert.equal(parseExtraction(JSON.stringify({ name: 'A', categoryId: 'zzz', price: -5 }), cats)!.categoryId, '');
  assert.equal(parseExtraction(JSON.stringify({ name: 'A', price: -5 }), cats)!.price, null);
  assert.equal(parseExtraction(JSON.stringify({ name: 'A', price: 'gratis' }), cats)!.price, null);
  assert.equal(parseExtraction('no json', cats), null);
  assert.equal(parseExtraction('[]', cats), null);
  assert.equal(parseExtraction(JSON.stringify({ brand: 'X' }), cats), null);
});

test('mergeIntoDraft: solo rellena vacíos, nunca el código, incluye especificaciones y avisa qué rellenó', () => {
  const ex = parseExtraction(JSON.stringify({ name: 'Camisa azul', subtitle: 'Fresca', description: 'Gancho.\n\n\nSegundo párrafo.', seoTitle: 'Camisa azul manga larga', seoDescription: 'Camisa cómoda.', sku: 'CA-1', categoryId: 'c2', price: 12, options: [{ name: 'Talla', values: ['M'] }] }), cats)!;
  assert.equal(ex.description, 'Gancho.\n\nSegundo párrafo.'); // conserva párrafos
  assert.equal((ex as any).sku, undefined);
  const empty = mergeIntoDraft({ name: '', categoryId: '', price: NaN, options: [] }, ex);
  assert.deepEqual(empty.filled, ['nombre', 'subtítulo', 'descripción', 'categoría', 'precio', 'opciones', 'SEO (título y descripción para Google)']);
  assert.equal('sku' in empty.patch, false);
  assert.deepEqual(empty.patch.options, [{ name: 'Talla', values: [{ label: 'M' }] }]);
  assert.equal(empty.patch.seo?.title, 'Camisa azul manga larga');
  const partly = mergeIntoDraft({ name: 'Mi nombre', subtitle: 'x', description: 'Mía', categoryId: 'c1', price: 20, options: [{ name: 'Color', values: [] }], seo: { title: 'T', description: 'D' } }, ex);
  assert.deepEqual(partly.filled, []);
  assert.equal(partly.patch.name, undefined);

  const withSpecs = parseExtraction(JSON.stringify({ name: 'Camisa azul', description: 'D', specs: [{ label: 'Material', value: 'Lino' }], options: [{ name: 'Color', values: ['Negro'] }] }), cats)!;
  const merged = mergeIntoDraft({ name: 'Camisa', categoryId: 'c2', price: 20, options: [] }, withSpecs);
  assert.deepEqual(merged.patch.specs, [{ label: 'Material', value: 'Lino' }]);
  assert.deepEqual(merged.patch.options, [{ name: 'Color', values: [{ label: 'Negro', hex: '#18181b' }] }]);
});

test('mergeIntoDraft con reemplazo: reescribe textos y SEO, conserva la imagen SEO y no inventa precio', () => {
  const ex = parseExtraction(JSON.stringify({ name: 'Camisa azul', description: 'Nueva', seoTitle: 'Nuevo T', seoDescription: 'Nueva D', categoryId: 'c2', options: [] }), cats)!;
  const r = mergeIntoDraft({ name: 'Viejo', description: 'Vieja', categoryId: 'c1', price: 20, options: [{ name: 'Color', values: [] }], seo: { title: 'T', description: 'D', image: 'img' } }, ex, true);
  assert.equal(r.patch.name, 'Camisa azul'); assert.equal(r.patch.description, 'Nueva'); assert.equal(r.patch.categoryId, 'c2');
  assert.equal(r.patch.price, undefined); assert.equal(r.patch.options, undefined); // sin precio impreso / sin opciones leídas: no se toca
  assert.deepEqual(r.patch.seo, { title: 'Nuevo T', description: 'Nueva D', image: 'img' });
});

test('el prompt incluye categorías, regla de no inventar, datos ya cargados y la indicación', () => {
  const p = buildExtractionPrompt(cats, 'ropa de bebé', { name: 'Body algodón', description: 'Suave para recién nacido' }, { hasPhotos: false, overwrite: false });
  assert.match(p, /c1: Calzado/); assert.match(p, /no los inventes/); assert.match(p, /seoTitle/); assert.match(p, /no lo incluyas/); assert.match(p, /ropa de bebé/);
  assert.match(p, /Body algodón/); assert.match(p, /Suave para recién nacido/);
  assert.match(buildExtractionPrompt([], ''), /sin categorías/);
  assert.equal(hasCurrentContext({ categoryId: 'c1' }), false);
  assert.equal(hasCurrentContext({ name: 'Camisa' }), true);
});

// ---------- Endpoint (lógica) ----------
import { handleProductPhoto, type PhotoAi, type PhotoDb } from '../src/lib/server/photo-api.ts';

const OWNER = 'aaaaaaaa-aaaa-aaaa-aaaa-000000000001';
function mk(over: { plan?: any; used?: any; admin?: boolean; platform?: boolean; extract?: () => Promise<string>; bumpFails?: boolean } = {}) {
  const calls: string[] = [];
  const db: PhotoDb = {
    async userFromToken() { return { id: OWNER }; },
    async isTenantAdmin() { return over.admin ?? true; },
    async isPlatformAdmin() { return over.platform ?? false; },
    async aiPlan() { return over.plan ?? 'pro'; },
    async usage() { return over.used ?? { scans: 0, images: 0 }; },
    async bump(_t, images) { calls.push(`bump:${images}`); if (over.bumpFails) throw new Error('x'); },
  };
  const ai: PhotoAi = {
    extract: over.extract ?? (async () => JSON.stringify({ name: 'Gorra negra', description: 'Gorra lisa', categoryId: 'c1', options: [], specs: [], missing: ['talla'], confidence: 0.8 })),
  };
  return { db, ai, calls };
}
const body = (b: object = {}) => ({ tenantId: T, photos: [photo], hint: '', categories: cats, ...b });
const run = (m: ReturnType<typeof mk>, b: unknown = body(), auth: string | null = 'Bearer ' + 'x'.repeat(30)) => handleProductPhoto(m.db, m.ai, auth, b);

test('endpoint: sin sesión 401, datos malos 422, no dueño 403', async () => {
  assert.equal((await run(mk(), body(), null)).status, 401);
  assert.equal((await run(mk(), body({ photos: [] }))).status, 422);
  assert.equal((await run(mk({ admin: false }))).status, 403);
  assert.equal((await run(mk({ admin: false, platform: true }))).status, 200); // superadmin entrando al panel de una tienda
});

test('endpoint: permite completar solo con datos ya escritos (sin fotos)', async () => {
  const m = mk();
  const r: any = await run(m, body({ photos: [], current: { name: 'Audífonos Bluetooth', description: 'Cancelación de ruido' } }));
  assert.equal(r.status, 200);
  assert.deepEqual(m.calls, ['bump:0']);
  assert.deepEqual(r.body.warnings, []);
});

test('endpoint: plan off 403, básico analiza datos, cupo agotado 429', async () => {
  const off: any = await run(mk({ plan: 'off' }));
  assert.equal(off.status, 403); assert.equal(off.body.code, 'ai_off');
  const m = mk({ plan: 'basic' });
  const basic: any = await run(m);
  assert.equal(basic.status, 200);
  assert.deepEqual(m.calls, ['bump:0']);
  assert.equal((await run(mk({ plan: 'basic', used: { scans: 100, images: 0 } }))).status, 429);
  assert.equal((await run(mk({ plan: 'pro', used: { scans: 5000, images: 0 } }))).status, 200);
});

test('endpoint: pro devuelve datos extraídos y anota consumo', async () => {
  const m = mk();
  const r: any = await run(m);
  assert.equal(r.status, 200);
  assert.equal(r.body.product.name, 'Gorra negra');
  assert.deepEqual(m.calls, ['bump:0']);
  assert.ok(r.body.left.scans > 100000); // Pro: sin límite
});

test('endpoint: si falla la lectura, error claro y sin cobrar', async () => {
  const bad = mk({ extract: async () => { throw Object.assign(new Error('La IA está ocupada.'), { statusCode: 429 }); } });
  const e: any = await run(bad);
  assert.equal(e.status, 429); assert.equal(bad.calls.filter((c) => c.startsWith('bump')).length, 0);
  const junk: any = await run(mk({ extract: async () => 'nada útil' }));
  assert.equal(junk.status, 422);
});

test('endpoint: si no se puede anotar el consumo igual se entrega el resultado', async () => {
  const r: any = await run(mk({ bumpFails: true }));
  assert.equal(r.status, 200);
});

// ---------- Panel: permisos y modo demo ----------
import { can } from '../src/lib/plans.ts';
import { createLocalRepo } from '../src/admin/repo-local.ts';

test('permiso photo_ai: solo dueño y plan premium', () => {
  assert.equal(can({ role: 'owner' }, 'premium', 'photo_ai'), true);
  assert.equal(can({ role: 'owner' }, 'basic', 'photo_ai'), false);
  assert.equal(can({ role: 'staff' }, 'premium', 'photo_ai'), false);
});

test('modo demo: aiProductFromPhotos responde usando datos cargados o por defecto y aviso', async () => {
  const m = new Map<string, string>();
  const r = createLocalRepo({ storage: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }, now: () => new Date('2026-12-01T12:00:00Z') });
  const out = await r.aiProductFromPhotos({ photos: [], hint: '', categories: cats, current: { name: 'Termo térmico', description: 'Acero inoxidable' } });
  assert.equal(out.product.name, 'Termo térmico');
  assert.match(out.warnings[0]!, /demo/);
});
