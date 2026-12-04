import { test } from 'node:test';
import assert from 'node:assert/strict';

import { makeUrls, safeCssBgUrl } from '../src/lib/urls.ts';
import { notFoundResponse } from '../src/lib/http.ts';
import { configFromRows, mergeDeep } from '../src/lib/data/db-map.ts';
import { demoStorefront } from '../src/lib/data/demo.ts';
import { sanitizeCart } from '../src/lib/cart.ts';
import { resolveTenantSlug } from '../src/lib/data/index.ts';
import { buildThemeVars } from '../src/lib/theme.ts';
import { createLocalRepo, type KeyValueStorage } from '../src/admin/repo-local.ts';
import { RepoError } from '../src/admin/repo.ts';

function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
  };
}

test('urls.resolve bloquea esquemas peligrosos y caracteres de control', () => {
  const u = makeUrls('/demo');
  assert.equal(u.resolve('javascript:alert(1)'), '/demo');
  assert.equal(u.resolve('  JaVaScRiPt:alert(1)'), '/demo');
  assert.equal(u.resolve('data:text/html,<script>alert(1)</script>'), '/demo');
  assert.equal(u.resolve('vbscript:msgbox(1)'), '/demo');
  assert.equal(u.resolve('file:///etc/passwd'), '/demo');
  assert.equal(u.resolve('java\u0000script:alert(1)'), '/demo');

  assert.equal(u.resolve('https://ejemplo.com/ruta'), 'https://ejemplo.com/ruta');
  assert.equal(u.resolve('mailto:hola@ejemplo.com'), 'mailto:hola@ejemplo.com');
  assert.equal(u.resolve('tel:+584141234567'), 'tel:+584141234567');
  assert.equal(u.resolve('//cdn.ejemplo.com/img.png'), '//cdn.ejemplo.com/img.png');
  assert.equal(u.resolve('#nosotros'), '/demo#nosotros');
  assert.equal(u.resolve('/colecciones'), '/demo/colecciones');
});

test('safeCssBgUrl rechaza esquemas inseguros, SVG data URLs e inyección CSS', () => {
  assert.equal(safeCssBgUrl('javascript:alert(1)'), null);
  assert.equal(safeCssBgUrl('data:image/svg+xml;base64,PHN2Zz4='), null);
  assert.equal(safeCssBgUrl('data:text/html;base64,PGh0bWw+'), null);
  assert.equal(safeCssBgUrl('//evil.example/a.png'), null);
  assert.equal(safeCssBgUrl(''), null);
  assert.equal(safeCssBgUrl(null), null);

  assert.equal(safeCssBgUrl('https://cdn.ejemplo.com/hero.jpg'), 'https://cdn.ejemplo.com/hero.jpg');
  assert.equal(safeCssBgUrl('/assets/banner.webp'), '/assets/banner.webp');
  assert.equal(safeCssBgUrl('data:image/webp;base64,UklGRh4='), 'data:image/webp;base64,UklGRh4=');
  assert.equal(safeCssBgUrl('https://ejemplo.com/a("x")\\y'), 'https://ejemplo.com/a%28%22x%22%29y');
});

test('notFoundResponse escapa HTML en el mensaje', async () => {
  const res = notFoundResponse('<script>alert(1)</script>');
  assert.equal(res.status, 404);
  const html = await res.text();
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
});

test('mergeDeep y configFromRows bloquean prototype pollution y normalizan footer.socials', () => {
  const malicious = JSON.parse('{"__proto__":{"polluted":true},"constructor":{"bad":1},"prototype":{"bad":2},"ok":"yes"}');
  const merged = mergeDeep({ ok: 'no', nested: { a: 1 } }, malicious) as Record<string, unknown>;
  assert.equal(merged.ok, 'yes');
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.equal(Object.hasOwn(merged, 'constructor'), false);
  assert.equal(Object.hasOwn(merged, 'prototype'), false);

  const demo = demoStorefront().config;
  const cfg = configFromRows({
    slug: 't1',
    tenantName: 'Tienda',
    settings: {
      content: {
        v: 2,
        footer: {
          text: 'Pie',
          socials: [
            { network: 'instagram', href: 'javascript:alert(1)' },
            { network: 'whatsapp', href: 'https://wa.me/584141234567' },
          ],
        },
      },
    },
    rate: null,
    defaults: demo,
  });
  assert.equal(cfg.footer.socials?.length, 1);
  assert.equal(cfg.footer.socials?.[0]?.network, 'whatsapp');
});

test('sanitizeCart descarta claves peligrosas en selections', () => {
  const malicious = JSON.parse(
    '[{"key":"a","productId":"p1","name":"Prod","price":10,"quantity":1,"image":{"src":"/a.png","alt":"A"},"selections":{"__proto__":"evil","constructor":"evil","prototype":"evil","Talla":"M"}}]',
  );
  const clean = sanitizeCart(malicious);
  assert.equal(clean.length, 1);
  assert.deepEqual(Object.keys(clean[0]!.selections), ['Talla']);
  assert.equal(clean[0]!.selections.Talla, 'M');
});

test('resolveTenantSlug reconoce sufijos de plataformas cloud y evita confundir subdominios de preview', () => {
  assert.equal(resolveTenantSlug('mi-app.a.run.app', 'demo'), 'demo');
  assert.equal(resolveTenantSlug('mi-app.vercel.app', 'demo'), 'demo');
  assert.equal(resolveTenantSlug('mi-app.netlify.app', 'demo'), 'demo');
  assert.equal(resolveTenantSlug('mi-app.onrender.com', 'demo'), 'demo');
  assert.equal(resolveTenantSlug('mi-tienda.comercio.app', 'demo'), 'mi-tienda');
});

test('buildThemeVars usa fuente sans por defecto si theme.font es desconocido', () => {
  const demo = demoStorefront().config;
  const vars = buildThemeVars({ ...demo.theme, font: 'desconocida' as never });
  assert.ok(vars['--font'] && vars['--font'].length > 0);
});

test('repo-local simulateOrder maneja catálogo vacío y único producto, y saveProduct respeta opts.position', async () => {
  const repo = createLocalRepo({ storage: memoryStorage(), latency: 0 });
  const initial = await repo.listProducts();
  assert.ok(initial.length > 0);

  const created = await repo.saveProduct(
    {
      name: 'Nuevo test',
      slug: 'nuevo-test',
      price: 15,
      categoryId: initial[0]!.categoryId,
      stock: 5,
      active: true,
      images: [],
      options: [],
      specs: [],
    },
    { position: 42 },
  );
  assert.equal(created.position, 42);

  // Dejar solo 1 producto activo con stock
  await repo.deleteProducts(initial.map((p) => p.id));
  const oneOrder = await repo.demo!.simulateOrder();
  assert.equal(oneOrder.items.length, 1);
  assert.equal(oneOrder.items[0]!.productId, created.id);

  // Dejar 0 productos activos con stock -> error controlado RepoError
  await repo.deleteProducts([created.id]);
  await assert.rejects(() => repo.demo!.simulateOrder(), (err: unknown) => err instanceof RepoError);
});
