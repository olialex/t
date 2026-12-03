import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeSvg, iconSlug, isLibIcon, libSlug, MAX_SVG_BYTES } from '../src/lib/svg.ts';

const GOOD = '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2 2 22h20z"/><circle cx="12" cy="12" r="3"/></svg>';

test('acepta un SVG normal y lo reconstruye', () => {
  const r = sanitizeSvg(GOOD);
  assert.equal(r.ok, true);
  assert.match(r.svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">/);
  assert.match(r.svg, /<path d="M12 2 2 22h20z"\/>/);
  assert.doesNotMatch(r.svg, /width="24"/);
  assert.ok(r.svg.endsWith('</svg>'));
});

test('quita script, onclick, style, foreignObject y enlaces externos', () => {
  const evil = '<svg viewBox="0 0 10 10" onload="alert(1)"><script>alert(1)</script><style>*{}</style><foreignObject><div>x</div></foreignObject><a href="javascript:alert(1)"><path d="M0 0h10v10z" onclick="x()" style="fill:red" fill="javascript:alert(1)"/></a><image href="http://evil/x.png"/><use href="#a"/></svg>';
  const r = sanitizeSvg(evil);
  assert.equal(r.ok, true);
  for (const bad of ['script', 'onload', 'onclick', 'style', 'foreignObject', 'href', 'javascript', 'image', '<use', '<a ']) assert.ok(!r.svg.includes(bad), bad);
  assert.match(r.svg, /<path d="M0 0h10v10z"\/>/);
});

test('url() solo hacia un id interno', () => {
  const r = sanitizeSvg('<svg viewBox="0 0 10 10"><defs><linearGradient id="g"><stop offset="0" stop-color="#f00"/></linearGradient></defs><rect width="10" height="10" fill="url(#g)"/><rect width="5" height="5" fill="url(http://evil/y)"/></svg>');
  assert.equal(r.ok, true);
  assert.match(r.svg, /fill="url\(#g\)"/);
  assert.doesNotMatch(r.svg, /evil|x\/y/);
  assert.match(r.svg, /<linearGradient id="g">/);
});

test('rechaza lo que no es SVG, vacío, sin formas, sin viewBox, demasiado grande y entidades', () => {
  assert.equal(sanitizeSvg('').ok, false);
  assert.equal(sanitizeSvg(null).ok, false);
  assert.equal(sanitizeSvg('<html></html>').ok, false);
  assert.equal(sanitizeSvg('<svg viewBox="0 0 1 1"></svg>').ok, false);
  assert.equal(sanitizeSvg('<svg><path d="M0 0"/></svg>').ok, false);
  assert.equal(sanitizeSvg('<svg width="10" height="10"><path d="M0 0h10"/></svg>').ok, true);
  assert.equal(sanitizeSvg('<svg viewBox="0 0 1 1">' + '<path d="M0 0"/>'.repeat(MAX_SVG_BYTES / 10) + '</svg>').ok, false);
  assert.equal(sanitizeSvg('<!DOCTYPE svg [<!ENTITY x "y">]><svg viewBox="0 0 1 1"><path d="M0 0"/></svg>').ok, false);
});

test('cierra etiquetas abiertas y limita elementos', () => {
  const r = sanitizeSvg('<svg viewBox="0 0 10 10"><g><path d="M0 0h1"/>');
  assert.equal(r.ok, true);
  assert.ok(r.svg.endsWith('</g></svg>'));
  assert.equal(sanitizeSvg('<svg viewBox="0 0 10 10">' + '<path d="M0 0"/>'.repeat(401) + '</svg>').ok, false);
});

test('iconSlug y prefijo lib:', () => {
  assert.equal(iconSlug('Mi Icono Bonito.svg'), 'mi-icono-bonito');
  assert.equal(iconSlug('Camión ñandú'), 'camion-nandu');
  assert.equal(iconSlug('***'), '');
  assert.equal(isLibIcon('lib:gorra'), true);
  assert.equal(isLibIcon('lib:'), false);
  assert.equal(isLibIcon('gorra'), false);
  assert.equal(libSlug('lib:gorra'), 'gorra');
});
