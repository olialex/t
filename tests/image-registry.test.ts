import test from 'node:test';
import assert from 'node:assert/strict';
import { claimFile, dedupeByDigest, releaseFile, fileDigest, findUploaded, isDigestInUse, pruneDigests, rememberDigest, resetDigests } from '../src/lib/image-registry.ts';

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

test('findUploaded: una foto ya subida se reutiliza aunque se haya quitado del producto', async () => {
  resetDigests();
  const d = await fileDigest(blob('taladro'));
  assert.equal(findUploaded(d), undefined);
  rememberDigest('https://x/t.webp', d, 'https://x/t-thumb.webp');
  assert.deepEqual(findUploaded(d), { src: 'https://x/t.webp', thumb: 'https://x/t-thumb.webp' });
  pruneDigests([]); // el producto ya no la tiene, pero el archivo sigue en el bucket
  assert.equal(findUploaded(d)?.src, 'https://x/t.webp');
});

test('claimFile: el mismo archivo recibido dos veces a la vez solo pasa una vez', () => {
  const f = { name: 'taladro.jpg', size: 1234, lastModified: 99 };
  assert.equal(claimFile(f), true);
  assert.equal(claimFile(f), false);
  releaseFile(f);
  assert.equal(claimFile(f), true);
});

test('dedupeByDigest: deja la primera de dos fotos iguales y conserva las desconocidas', () => {
  resetDigests();
  rememberDigest('a', 'H'); rememberDigest('b', 'H'); rememberDigest('c', 'K');
  assert.deepEqual(dedupeByDigest([{ src: 'a' }, { src: 'b' }, { src: 'c' }, { src: 'z' }]).map((i) => i.src), ['a', 'c', 'z']);
});
