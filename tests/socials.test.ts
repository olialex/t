import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSocialHref, guessNetwork, normalizeSocials, MAX_SOCIALS } from '../src/lib/socials.ts';

test('normalizeSocialHref: https, mailto, tel y rechazos', () => {
  assert.equal(normalizeSocialHref('instagram.com/tienda'), 'https://instagram.com/tienda');
  assert.equal(normalizeSocialHref('https://t.me/x'), 'https://t.me/x');
  assert.equal(normalizeSocialHref('hola@tienda.com'), 'mailto:hola@tienda.com');
  assert.equal(normalizeSocialHref('hola@tienda.com', 'email'), 'mailto:hola@tienda.com');
  assert.equal(normalizeSocialHref('+58 412 123 4567', 'phone'), 'tel:+584121234567');
  assert.equal(normalizeSocialHref('12', 'phone'), null);
  assert.equal(normalizeSocialHref('javascript:alert(1)'), null);
  assert.equal(normalizeSocialHref('data:text/html,x'), null);
  assert.equal(normalizeSocialHref('ftp://x.com'), null);
  assert.equal(normalizeSocialHref(''), null);
  assert.equal(normalizeSocialHref('algo'), null);
  assert.equal(normalizeSocialHref('x'.repeat(400)), null);
});

test('guessNetwork reconoce redes por el dominio', () => {
  assert.equal(guessNetwork('https://www.instagram.com/a'), 'instagram');
  assert.equal(guessNetwork('https://twitter.com/a'), 'x');
  assert.equal(guessNetwork('https://youtu.be/a'), 'youtube');
  assert.equal(guessNetwork('https://wa.me/58412'), 'whatsapp');
  assert.equal(guessNetwork('mailto:a@b.co'), 'email');
  assert.equal(guessNetwork('https://tutienda.com'), 'web');
  assert.equal(guessNetwork('https://notinstagram.com/x'), 'web');
});

test('normalizeSocials: limpia, completa icono y etiqueta, descarta inválidas y limita', () => {
  const r = normalizeSocials([
    { label: '', href: 'instagram.com/t' },
    { label: 'Mi canal', href: 'https://youtube.com/@t', network: 'youtube' },
    { label: 'x', href: 'javascript:1' },
    { label: 'Propio', href: 'https://a.com', network: 'lib:mi-icono' },
    { label: 'Raro', href: 'https://a.com', network: 'lib:MAL ICONO' },
    null, 5,
  ]);
  assert.deepEqual(r.map((s) => [s.label, s.network]), [['Instagram', 'instagram'], ['Mi canal', 'youtube'], ['Propio', 'lib:mi-icono'], ['Raro', 'web']]);
  assert.deepEqual(normalizeSocials('nada'), []);
  const many = Array.from({ length: 50 }, (_, i) => ({ label: `L${i}`, href: `https://a${i}.com` }));
  assert.equal(normalizeSocials(many).length, MAX_SOCIALS);
});
