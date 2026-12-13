import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addValue, addValues, cleanOptions, cleanSpecs, inkFor, isColorOption, mergeSpecs, nearestColorName,
  normalizeHex, recolor, setColorMode, splitValues, uniqueLabel, MAX_SPECS, MAX_VALUES,
} from '../src/lib/product-props.ts';
import { optionsFromFields } from '../src/lib/data/db-map.ts';

test('normalizeHex: acepta #abc / ABCDEF y rechaza todo lo demás (nada de estilos raros)', () => {
  assert.equal(normalizeHex('#abc'), '#AABBCC');
  assert.equal(normalizeHex(' d93636 '), '#D93636');
  for (const bad of ['red', '#12345', 'url(x)', '#fff;background:red', '', null, 5]) assert.equal(normalizeHex(bad), undefined);
});

test('nearestColorName: sugiere el nombre del color más parecido', () => {
  assert.equal(nearestColorName('#FF0000'), 'Rojo');
  assert.equal(nearestColorName('#0000ff'), 'Azul');
  assert.equal(nearestColorName('#000'), 'Negro');
  assert.equal(nearestColorName('#ffffff'), 'Blanco');
  assert.equal(nearestColorName('#00ff00'), 'Verde');
  assert.equal(nearestColorName('nada'), '');
});

test('inkFor: texto legible sobre claro y oscuro', () => {
  assert.equal(inkFor('#FFFFFF'), '#111111');
  assert.equal(inkFor('#1F2A5C'), '#FFFFFF');
});

test('splitValues / addValues: coma, barra y salto de línea; sin repetidos (ni por mayúsculas ni tildes)', () => {
  assert.deepEqual(splitValues('S, M | L;\nXL,, '), ['S', 'M', 'L', 'XL']);
  const v = addValues([{ label: 'Marrón' }], 'marron, Rojo, rojo, S');
  assert.deepEqual(v.map((x) => x.label), ['Marrón', 'Rojo', 'S']);
});

test('addValue: respeta el máximo y valida el color', () => {
  let v: { label: string; hex?: string }[] = [];
  for (let i = 0; i < MAX_VALUES + 5; i += 1) v = addValue(v, `v${i}`);
  assert.equal(v.length, MAX_VALUES);
  assert.deepEqual(addValue([], 'Rojo', 'javascript:1'), [{ label: 'Rojo' }]);
  assert.deepEqual(addValue([], 'Rojo', '#d93636'), [{ label: 'Rojo', hex: '#D93636' }]);
});

test('uniqueLabel', () => {
  assert.equal(uniqueLabel([{ label: 'Rojo' }], 'rojo'), 'rojo 2');
  assert.equal(uniqueLabel([{ label: 'Rojo' }], 'rojo', 0), 'rojo'); // editando el mismo valor
});

test('recolor: el nombre sigue al color mientras sea el sugerido; si lo escribió la persona, se respeta', () => {
  const auto = recolor([{ label: '', hex: '#808080' }], 0, '#FF0000');
  assert.deepEqual(auto, [{ label: 'Rojo', hex: '#FF0000' }]);
  const again = recolor(auto, 0, '#0000FF');
  assert.equal(again[0]!.label, 'Azul');
  const custom = recolor([{ label: 'Rojo pasión', hex: '#FF0000' }], 0, '#0000FF');
  assert.deepEqual(custom, [{ label: 'Rojo pasión', hex: '#0000FF' }]);
  // si el nombre sugerido ya existe en otra muestra, no se repite
  const dup = recolor([{ label: 'Rojo', hex: '#FF0000' }, { label: '', hex: '#111111' }], 1, '#FF0000');
  assert.equal(dup[1]!.label, 'Rojo 2');
  assert.deepEqual(recolor([{ label: 'A' }], 3, '#FF0000'), [{ label: 'A' }]);
  assert.deepEqual(recolor([{ label: 'A' }], 0, 'rojo'), [{ label: 'A' }]);
});

test('setColorMode: texto ↔ colores (reconoce «Rojo», «Azul»… y conserva lo ya elegido)', () => {
  const on = setColorMode({ name: 'Color', values: [{ label: 'Rojo' }, { label: 'Turquesa' }, { label: 'Azul', hex: '#123456' }] }, true);
  assert.equal(on.values[0]!.hex, '#D93636');
  assert.equal(on.values[1]!.hex, '#808080');
  assert.equal(on.values[2]!.hex, '#123456');
  assert.equal(isColorOption(on), true);
  const off = setColorMode(on, false);
  assert.deepEqual(off.values, [{ label: 'Rojo' }, { label: 'Turquesa' }, { label: 'Azul' }]);
  assert.equal(isColorOption(off), false);
});

test('cleanOptions: sin vacías ni repetidas, colores válidos, límites', () => {
  const out = cleanOptions([
    { name: ' Talla ', values: [{ label: 'S' }, { label: 's' }, { label: '' }, { label: 'M' }] },
    { name: 'talla', values: [{ label: 'X' }] },
    { name: '', values: [{ label: 'x' }] },
    { name: 'Color', kind: 'radio', required: true, values: [{ label: 'Rojo', hex: '#d93636' }, { label: 'Malo', hex: 'x;y' }] },
    { name: 'Vacía', values: [] },
    null, 'x',
  ]);
  assert.deepEqual(out, [
    { name: 'Talla', values: [{ label: 'S' }, { label: 'M' }] },
    { name: 'Color', values: [{ label: 'Rojo', hex: '#D93636' }, { label: 'Malo' }], kind: 'radio', required: true },
  ]);
  assert.deepEqual(cleanOptions('x'), []);
  assert.equal(cleanOptions(Array.from({ length: 12 }, (_, i) => ({ name: `o${i}`, values: [{ label: 'a' }] }))).length, 6);
});

test('cleanSpecs / mergeSpecs: filas completas, sin repetir nombre, límites; datos raros no rompen', () => {
  const out = cleanSpecs([
    { label: ' Material ', value: '  100%  algodón ' },
    { label: 'material', value: 'otro' },
    { label: 'Peso', value: '' },
    { label: '', value: 'x' },
    { label: 'Origen', value: 5 },
    null, 'x', { label: 'Cuidado', value: 'Lavar a 30 °C' },
  ]);
  assert.deepEqual(out, [{ label: 'Material', value: '100% algodón' }, { label: 'Cuidado', value: 'Lavar a 30 °C' }]);
  assert.deepEqual(cleanSpecs(undefined), []);
  assert.equal(cleanSpecs(Array.from({ length: 50 }, (_, i) => ({ label: `p${i}`, value: 'v' }))).length, MAX_SPECS);
  assert.deepEqual(cleanSpecs([{ label: 'a'.repeat(100), value: 'b'.repeat(500) }])[0]!.label.length, 40);
  assert.deepEqual(mergeSpecs([{ label: 'Material', value: 'Lana' }], [{ label: 'material', value: 'Algodón' }, { label: 'Peso', value: '1 kg' }]),
    [{ label: 'Material', value: 'Lana' }, { label: 'Peso', value: '1 kg' }]);
});

test('db-map: un color guardado con texto raro NO llega al estilo de la tienda', () => {
  const [o] = optionsFromFields([{ name: 'Color', kind: 'select', options: ['Rojo', 'Hack'], colors: { Rojo: '#d93636', Hack: 'red;background:url(//x)' } }]);
  assert.deepEqual(o!.values, [{ label: 'Rojo', hex: '#D93636' }, { label: 'Hack' }]);
});

// ---------- Categorías ----------
import { categoryTree, deleteBlockedReason, productCounts, validateCategory } from '../src/lib/category-admin.ts';
const cats = [
  { id: 'ropa', name: 'Ropa', parentId: null },
  { id: 'cam', name: 'Camisetas', parentId: 'ropa' },
  { id: 'hogar', name: 'Hogar', parentId: null },
];

test('categorías: validación (nombre, duplicados, 2 niveles, padre)', () => {
  assert.equal(validateCategory({ name: 'Calzado', parentId: null }, cats), null);
  assert.match(validateCategory({ name: ' a ', parentId: null }, cats)!, /mínimo 2/);
  assert.match(validateCategory({ name: 'x'.repeat(61), parentId: null }, cats)!, /largo/);
  assert.match(validateCategory({ name: 'ROPA', parentId: null }, cats)!, /ya existe/i);
  assert.equal(validateCategory({ id: 'ropa', name: 'Ropa', parentId: null }, cats), null); // editarse a sí misma
  assert.match(validateCategory({ name: 'camisetas', parentId: 'ropa' }, cats)!, /subcategoría con ese nombre/);
  assert.equal(validateCategory({ name: 'Camisetas', parentId: 'hogar' }, cats), null); // mismo nombre, otro padre
  assert.match(validateCategory({ name: 'Mangas', parentId: 'cam' }, cats)!, /dos niveles/);
  assert.match(validateCategory({ id: 'ropa', name: 'Ropa', parentId: 'ropa' }, cats)!, /sí misma/);
  assert.match(validateCategory({ id: 'ropa', name: 'Ropa', parentId: 'hogar' }, cats)!, /tiene subcategorías/);
  assert.match(validateCategory({ name: 'Z', parentId: 'nada' }, cats)!, /mínimo 2/);
  assert.match(validateCategory({ name: 'Zeta', parentId: 'nada' }, cats)!, /ya no existe/);
});

test('categorías: árbol con conteos y bloqueo de borrado', () => {
  const counts = productCounts([{ categoryId: 'cam' }, { categoryId: 'cam' }, { categoryId: 'hogar' }]);
  const tree = categoryTree([...cats, { id: 'huerfana', name: 'Aparte', parentId: 'borrada' }], counts);
  assert.deepEqual(tree.map((n) => n.category.id), ['huerfana', 'hogar', 'ropa']); // Aparte, Hogar, Ropa
  const ropa = tree.find((n) => n.category.id === 'ropa')!;
  assert.equal(ropa.total, 2); assert.equal(ropa.own, 0); assert.deepEqual(ropa.children.map((c) => c.id), ['cam']);
  assert.match(deleteBlockedReason('ropa', cats, counts)!, /1 subcategoría\./);
  assert.match(deleteBlockedReason('cam', cats, counts)!, /2 productos/);
  assert.match(deleteBlockedReason('hogar', cats, counts)!, /1 producto\./);
  assert.equal(deleteBlockedReason('hogar', cats, new Map()), null);
});

// ---------- Tema del panel ----------
import { THEME_BOOT_SCRIPT, THEME_KEY, applyTheme, normalizeTheme, readTheme, setTheme, theme as themeStore } from '../src/admin/theme.ts';

test('tema del panel: normaliza, guarda, aplica y no se rompe sin almacenamiento', () => {
  assert.equal(normalizeTheme('dark'), 'dark');
  assert.equal(normalizeTheme('rojo'), 'auto');
  assert.equal(normalizeTheme(null), 'auto');
  const mem = new Map<string, string>();
  const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
  const attrs = new Map<string, string>();
  const root = { setAttribute: (k: string, v: string) => void attrs.set(k, v), removeAttribute: (k: string) => void attrs.delete(k) };
  assert.equal(readTheme(storage), 'auto');
  setTheme('dark', storage, root);
  assert.equal(mem.get(THEME_KEY), 'dark'); assert.equal(attrs.get('data-theme'), 'dark'); assert.equal(readTheme(storage), 'dark');
  setTheme('auto', storage, root);
  assert.equal(attrs.has('data-theme'), false);
  setTheme('light', storage, root);
  assert.equal(attrs.get('data-theme'), 'light');
  applyTheme('dark', root); assert.equal(attrs.get('data-theme'), 'dark');
  const broken = { getItem: () => { throw new Error('bloqueado'); }, setItem: () => { throw new Error('bloqueado'); } };
  assert.equal(readTheme(broken), 'auto');
  assert.doesNotThrow(() => setTheme('dark', broken, root));
  let seen = ''; themeStore.subscribe((v) => (seen = v))();
  assert.equal(seen, 'dark');
  // El script de arranque solo acepta valores válidos
  assert.ok(THEME_BOOT_SCRIPT.includes("t==='light'||t==='dark'"));
});

// ---------- Menú lateral por grupos ----------
import { GROUPS, PINNED, groupOf, groupTabs, toggleGroup } from '../src/lib/nav-groups.ts';
import { TABS } from '../src/lib/plans.ts';

test('menú: fijas arriba, grupos sin vacíos, y toda pestaña aparece una sola vez', () => {
  const { pinned, groups } = groupTabs(TABS);
  assert.deepEqual(pinned.map((t) => t.id), ['dashboard', 'pedidos', 'productos']);
  const all = [...pinned.map((t) => t.id), ...groups.flatMap((g) => g.items.map((t) => t.id))];
  assert.equal(new Set(all).size, all.length);
  assert.deepEqual([...all].sort(), TABS.map((t) => t.id).sort()); // no se pierde ninguna
  // Un empleado solo ve algunas pestañas: los grupos sin nada desaparecen
  const staff = groupTabs(TABS.filter((t) => ['pedidos', 'productos'].includes(t.id)));
  assert.deepEqual(staff.groups, []);
  assert.deepEqual(staff.pinned.map((t) => t.id), ['pedidos', 'productos']);
  // Pestaña futura desconocida: va a «Cuenta»
  const future = groupTabs([...TABS, { id: 'sucursales' } as never]);
  assert.ok(future.groups.find((g) => g.id === 'cuenta')!.items.some((t) => (t.id as string) === 'sucursales'));
  assert.ok(PINNED.every((id) => !GROUPS.some((g) => (g.tabs as readonly string[]).includes(id))));
});

test('menú: grupo de una pestaña y acordeón exclusivo', () => {
  assert.equal(groupOf('dashboard'), null);
  assert.equal(groupOf('inventario'), 'catalogo');
  assert.equal(groupOf('ajustes'), 'cuenta');
  assert.equal(groupOf('algo-nuevo'), 'cuenta');
  assert.equal(toggleGroup(null, 'tienda'), 'tienda');
  assert.equal(toggleGroup('catalogo', 'tienda'), 'tienda'); // abre una → la anterior se cierra
  assert.equal(toggleGroup('tienda', 'tienda'), null);
});

// ---------- Flechas que aparecen al interactuar ----------
import { REVEAL_MS, revealArrows } from '../src/lib/reveal-arrows.ts';

test('flechas: aparecen al interactuar y se ocultan solas; destroy limpia', async () => {
  const attrs = new Map<string, string>();
  const handlers = new Map<string, () => void>();
  const node = {
    setAttribute: (k: string, v: string) => void attrs.set(k, v),
    addEventListener: (e: string, h: () => void) => void handlers.set(e, h),
    removeEventListener: (e: string) => void handlers.delete(e),
  } as unknown as HTMLElement;
  const act = revealArrows(node, 30);
  assert.equal(attrs.get('data-arrows'), 'off');
  assert.ok(['pointerdown', 'touchstart', 'scroll', 'focusin', 'keydown'].every((e) => handlers.has(e)));
  handlers.get('touchstart')!();
  assert.equal(attrs.get('data-arrows'), 'on');
  await new Promise((r) => setTimeout(r, 15)); handlers.get('scroll')!(); // renueva el plazo
  await new Promise((r) => setTimeout(r, 20)); assert.equal(attrs.get('data-arrows'), 'on');
  await new Promise((r) => setTimeout(r, 40)); assert.equal(attrs.get('data-arrows'), 'off');
  act.destroy(); assert.equal(handlers.size, 0);
  assert.ok(REVEAL_MS >= 1500);
});

// ---------- Teléfono con +58 fijo ----------
import { cleanLocal, isForeign, phoneError, toLocal, toStored } from '../src/lib/phone.ts';

test('teléfono: +58 fijo, 10 dígitos, acepta pegados con 0, 58 o +', () => {
  assert.equal(cleanLocal('0414 123-4567'), '4141234567');
  assert.equal(cleanLocal('+58 414 1234567'), '4141234567');
  assert.equal(cleanLocal('584141234567'), '4141234567');
  assert.equal(cleanLocal('0058 414 1234567'), '4141234567');
  assert.equal(cleanLocal('41412345678999'), '4141234567'); // máximo 10
  assert.equal(cleanLocal('abc'), '');
  assert.equal(toStored('414 1234567'), '584141234567');
  assert.equal(toStored(''), '');
  assert.equal(toLocal('584141234567'), '4141234567');
  assert.equal(toLocal('58414'), '414'); // a medio escribir
  assert.equal(toLocal(''), '');
  assert.equal(toLocal(undefined), '');
  // ida y vuelta
  assert.equal(toStored(toLocal('584121112233')), '584121112233');
});

test('teléfono: validación y números de otro país no se rompen', () => {
  assert.equal(phoneError('584141234567'), '');
  assert.match(phoneError('58414123'), /10 dígitos/);
  assert.match(phoneError(''), /Escribe/);
  assert.equal(isForeign('15551234567'), true);
  assert.equal(isForeign('584141234567'), false);
  assert.equal(toLocal('15551234567'), '15551234567'); // se muestra completo y no se toca
  assert.equal(phoneError('15551234567'), '');
  assert.match(phoneError('1555'), /válido/);
});

// ---------- Combos ----------
import { cleanRelated, comboFor, comboTotal } from '../src/lib/combo.ts';
import { footerSocials } from '../src/lib/socials.ts';

const mk = (id: string, categoryId: string, extra: Record<string, unknown> = {}) =>
  ({ id, slug: id, name: id, price: 10, categoryId, inStock: true, image: { src: '', alt: '' }, gallery: [], ...extra }) as any;
const cCats = [{ id: 'tec', name: 'Tec', parentId: undefined }, { id: 'acc', name: 'Acc', parentId: undefined }] as any;

test('cleanRelated: limpia ids, sin repetidos ni el propio, máximo 4', () => {
  assert.deepEqual(cleanRelated(['a', 'a', ' b ', '', 3, 'self', 'c', 'd', 'e', 'f'], 'self'), ['a', 'b', 'c', 'd']);
  assert.deepEqual(cleanRelated('x'), []);
});

test('comboFor: manual manda y salta agotados/inexistentes', () => {
  const phone = mk('phone', 'tec', { related: ['funda', 'agotado', 'fantasma'] });
  const all = [phone, mk('funda', 'acc'), mk('agotado', 'acc', { inStock: false }), mk('otro', 'tec', { soldCount: 99 })];
  const r = comboFor(all, phone, cCats);
  assert.equal(r.auto, false);
  assert.deepEqual(r.items.map((p: any) => p.id), ['funda']);
});

test('comboFor: sin manuales sugiere misma categoría, más vendido primero, máx. 2, solo con stock', () => {
  const base = mk('base', 'tec');
  const all = [base, mk('a', 'tec', { soldCount: 5 }), mk('b', 'tec', { soldCount: 50 }), mk('c', 'tec', { soldCount: 20 }), mk('d', 'tec', { soldCount: 90, inStock: false }), mk('x', 'acc', { soldCount: 500 })];
  const r = comboFor(all, base, cCats);
  assert.equal(r.auto, true);
  assert.deepEqual(r.items.map((p: any) => p.id), ['b', 'c']);
});

test('comboTotal suma sin errores de decimales', () => {
  assert.equal(comboTotal([{ price: 0.1 }, { price: 0.2 }]), 0.3);
});

test('footerSocials: mismas redes que Sobre nosotros salvo que se desactive', () => {
  const a = [{ network: 'instagram', url: 'https://instagram.com/a' }] as any;
  const f = [{ network: 'tiktok', url: 'https://tiktok.com/@f' }] as any;
  assert.deepEqual(footerSocials({ about: { socials: a }, footer: { socials: f } }), a);
  assert.deepEqual(footerSocials({ about: { socials: a }, footer: { socials: f, sameAsAbout: false } }), f);
  assert.deepEqual(footerSocials({ about: { socials: [] }, footer: { socials: f } }), f);
});
