import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HERO_MAX_SLIDES,
  nextHeroIndex,
  resolveHeroSlides,
  resolveSlideTargets,
  resolveSwipeDirection,
  slideVisualVars,
  syncHeroRootFromSlides,
} from '../src/lib/hero.ts';
import { demoStorefront } from '../src/lib/data/demo.ts';
import { makeUrls } from '../src/lib/urls.ts';
import { contrastRatio } from '../src/lib/theme.ts';

test('resolveHeroSlides limita a 5 slides y cae en el hero base si no hay slides', () => {
  const baseHero = demoStorefront().config.hero;
  const legacyHero = { ...baseHero, slides: undefined, layout: 'image' as const };
  const fromLegacy = resolveHeroSlides(legacyHero);
  assert.equal(fromLegacy.length, 1);
  assert.equal(fromLegacy[0]!.style, 'editorial');
  assert.equal(fromLegacy[0]!.title, legacyHero.title);

  const manySlides = Array.from({ length: 8 }, (_, i) => ({
    id: `s-${i + 1}`,
    style: i % 2 === 0 ? ('split' as const) : ('editorial' as const),
    title: `Slide ${i + 1}`,
    image: { src: `/demo-assets/hero.svg`, alt: `Alt ${i + 1}` },
    primaryCta: { label: 'Ir', href: '/catalogo' },
  }));
  const capped = resolveHeroSlides({ ...baseHero, slides: manySlides });
  assert.equal(capped.length, HERO_MAX_SLIDES);
  assert.equal(capped[4]!.title, 'Slide 5');
});

test('syncHeroRootFromSlides refleja el primer slide en los campos raíz y conserva descripción/móvil', () => {
  const baseHero = demoStorefront().config.hero;
  const updated = syncHeroRootFromSlides(baseHero, [
    {
      id: 's1',
      style: 'split',
      tone: 'accent',
      badge: 'Promo',
      title: 'Título *nuevo*',
      subtitle: 'Subtítulo',
      description: 'Descripción breve opcional',
      image: { src: '/a.webp', alt: 'Desktop' },
      mobileImage: { src: '/m.webp', alt: 'Mobile' },
      mobileHref: '/colecciones/ofertas',
      primaryCta: { label: 'Comprar', href: '/catalogo' },
      secondaryCta: { label: 'Más', href: '/nosotros' },
    },
  ]);
  assert.equal(updated.layout, 'split');
  assert.equal(updated.badge, 'Promo');
  assert.equal(updated.title, 'Título *nuevo*');
  assert.equal(updated.description, 'Descripción breve opcional');
  assert.equal(updated.mobileImage?.src, '/m.webp');
  assert.equal(updated.mobileHref, '/colecciones/ofertas');
});

test('nextHeroIndex rota de manera circular infinita en ambas direcciones', () => {
  assert.equal(nextHeroIndex(0, 5, 1), 1);
  assert.equal(nextHeroIndex(4, 5, 1), 0);
  assert.equal(nextHeroIndex(0, 5, -1), 4);
  assert.equal(nextHeroIndex(2, 1, 1), 0);
  assert.equal(nextHeroIndex(0, 0, 1), 0);
});

test('resolveSlideTargets usa la imagen móvil exclusiva 1:1 y destino móvil o primaryCta', () => {
  const urls = makeUrls('/tienda');
  const slide = resolveHeroSlides(demoStorefront().config.hero)[0]!;
  const targets = resolveSlideTargets(
    {
      ...slide,
      mobileImage: { src: '/demo-assets/about-2.svg', alt: 'Banner móvil' },
      mobileHref: 'https://ejemplo.com/promo',
    },
    urls,
  );
  assert.equal(targets.mobileImageSrc, '/demo-assets/about-2.svg');
  assert.equal(targets.mobileHref, 'https://ejemplo.com/promo');
  assert.equal(targets.mobileExternal, true);
  assert.equal(targets.primary.href, '/tienda/catalogo');

  const fallbackTargets = resolveSlideTargets({ ...slide, mobileImage: undefined, mobileHref: undefined }, urls);
  assert.equal(fallbackTargets.mobileImageSrc, slide.image.src);
  assert.equal(fallbackTargets.mobileHref, '/tienda/catalogo');
  assert.equal(fallbackTargets.mobileExternal, false);
});

test('slideVisualVars garantiza contraste AA en todos los tonos y colores personalizados', () => {
  const cfg = demoStorefront().config;
  const slide = resolveHeroSlides(cfg.hero)[0]!;
  for (const tone of ['auto', 'accent', 'secondary', 'dark', 'light'] as const) {
    for (const preset of ['light', 'dark'] as const) {
      const vars = slideVisualVars({ ...slide, tone }, { ...cfg.theme, preset, accent: '#E91E63', secondaryColor: '#0EA5E9' });
      assert.ok(contrastRatio(vars['--slide-fg'], vars['--slide-bg']) >= 4.5, `${preset}/${tone} fg`);
      assert.ok(contrastRatio(vars['--slide-muted'], vars['--slide-bg']) >= 4.5, `${preset}/${tone} muted`);
      assert.ok(contrastRatio(vars['--slide-btn-fg'], vars['--slide-btn-bg']) >= 4.5, `${preset}/${tone} btn`);
      assert.ok(contrastRatio(vars['--slide-badge-fg'], vars['--slide-badge-bg']) >= 4.5, `${preset}/${tone} badge`);
    }
  }
  const custom = slideVisualVars({ ...slide, bgColor: '#FFE066' }, cfg.theme);
  assert.equal(custom['--slide-bg'], '#FFE066');
  assert.ok(contrastRatio(custom['--slide-fg'], custom['--slide-bg']) >= 4.5);
});

test('resolveSwipeDirection distingue deslizamiento horizontal de scroll vertical o toque corto', () => {
  assert.equal(resolveSwipeDirection(-60, 10), 1);
  assert.equal(resolveSwipeDirection(60, 12), -1);
  assert.equal(resolveSwipeDirection(-15, 0), 0);
  assert.equal(resolveSwipeDirection(-50, 75), 0);
  assert.equal(resolveSwipeDirection(0, 0), 0);
});
