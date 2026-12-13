import test from 'node:test';
import assert from 'node:assert/strict';
import { fileDigest, isDigestInUse, pruneDigests, rememberDigest, resetDigests } from '../src/lib/image-registry.ts';

const blob = (txt: string) => new Blob([txt]);

test('fileDigest: mismo contenido, misma huella; distinto contenido, distinta', async () => {
  assert.equal(await fileDigest(blob('abc')), await fileDigest(blob('abc')));
  assert.notEqual(await fileDigest(blob('abc')), await fileDigest(blob('abd')));
});

test('registro: detecta foto repetida solo si sigue entre las actuales', async () => {
  resetDigests();
  const d = await fileDigest(blob('foto'));
  rememberDigest('https://x/a.webp', d);
  assert.equal(isDigestInUse(d, [{ src: 'https://x/a.webp' }]), true);
  // la foto fue quitada del producto → se puede volver a subir
  assert.equal(isDigestInUse(d, []), false);
  assert.equal(isDigestInUse(d, [{ src: 'https://x/otra.webp' }]), false);
});

test('pruneDigests olvida huellas de fotos que ya no están', async () => {
  resetDigests();
  rememberDigest('a', '1'); rememberDigest('b', '2');
  pruneDigests([{ src: 'a' }]);
  assert.equal(isDigestInUse('1', [{ src: 'a' }]), true);
  assert.equal(isDigestInUse('2', [{ src: 'b' }]), false);
});
