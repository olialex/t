import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveAboutButtons } from '../src/lib/about.ts';
import { buildInternalDestinations, makeUrls } from '../src/lib/urls.ts';

const urls = makeUrls('/demo');
const WA = 'https://wa.me/584141234567?text=Hola';

test('resolveAboutButtons: WhatsApp (#) y fallback clásico de botón secundario', () => {
  const res = resolveAboutButtons(
    { cta: { label: 'Escríbenos', href: '#' } },
    urls,
    WA,
  );
  assert.deepEqual(res.primary, {
    visible: true,
    label: 'Escríbenos',
    href: WA,
    external: true,
  });
  assert.deepEqual(res.secondary, {
    visible: true,
    label: 'Conócenos más',
    href: '/demo/nosotros',
    external: false,
  });
});

test('resolveAboutButtons: en /nosotros el fallback apunta al catálogo y respeta destinos personalizados', () => {
  const fallback = resolveAboutButtons(
    { cta: { label: 'WhatsApp', href: '#' }, secondaryCta: { label: 'Conócenos más', href: '/nosotros' } },
    urls,
    WA,
    { onAboutPage: true },
  );
  assert.deepEqual(fallback.secondary, {
    visible: true,
    label: 'Explorar catálogo',
    href: '/demo/catalogo',
    external: false,
  });

  const custom = resolveAboutButtons(
    {
      cta: { label: 'Ver novedades', href: '/colecciones/novedades' },
      secondaryCta: { label: 'Visitar Instagram', href: 'https://instagram.com/mi_tienda' },
    },
    urls,
    WA,
    { onAboutPage: true },
  );
  assert.deepEqual(custom.primary, {
    visible: true,
    label: 'Ver novedades',
    href: '/demo/colecciones/novedades',
    external: false,
  });
  assert.deepEqual(custom.secondary, {
    visible: true,
    label: 'Visitar Instagram',
    href: 'https://instagram.com/mi_tienda',
    external: true,
  });
});

test('resolveAboutButtons: oculta cualquiera de los botones cuando su texto está vacío', () => {
  const hidden = resolveAboutButtons(
    { cta: undefined, secondaryCta: { label: '   ', href: '/nosotros' } },
    urls,
    WA,
  );
  assert.equal(hidden.primary.visible, false);
  assert.equal(hidden.secondary.visible, false);
});

test('buildInternalDestinations: incluye Chat directo de WhatsApp (#) cuando se solicita', () => {
  const withWa = buildInternalDestinations([], [], { includeWhatsApp: true });
  const withoutWa = buildInternalDestinations([], []);
  assert.equal(withWa[0]?.value, '#');
  assert.equal(withoutWa.some((d) => d.value === '#'), false);
});
