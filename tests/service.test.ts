import test from 'node:test';
import assert from 'node:assert/strict';
import { AI_DEFAULT, CAPABILITIES, GROUPS, OWNER_CAPABILITIES, PACKAGE_IDS, aiQuota, formatValue, isIncluded, minPackage, packageOf } from '../src/lib/service.ts';
import { can } from '../src/lib/plans.ts';
import type { Plan } from '../src/admin/types.ts';

const panelPlan = (p: 'basic' | 'pro'): Plan => (p === 'basic' ? 'basic' : 'premium');

test('service: cada función con `feature` coincide con las reglas reales de plans.ts', () => {
  for (const cap of CAPABILITIES) {
    if (!cap.feature) continue;
    for (const pkg of PACKAGE_IDS) {
      // Se prueba con el dueño (el empleado nunca gestiona marca/equipo).
      const real = can({ role: 'owner' }, panelPlan(pkg), cap.feature);
      // `inventory`/`orders` son de todos; `team` aquí es un límite numérico (siempre permitido al dueño).
      assert.equal(real, isIncluded(cap, pkg), `${cap.id} / ${pkg}`);
    }
  }
});

test('service: el superadmin puede todo y las funciones de plataforma no están en ningún paquete', () => {
  for (const cap of CAPABILITIES.filter((c) => c.group === 'Plataforma')) {
    for (const pkg of PACKAGE_IDS) assert.equal(isIncluded(cap, pkg), false, cap.id);
  }
  for (const cap of CAPABILITIES.filter((c) => c.feature)) {
    assert.equal(can({ role: 'superadmin' }, 'basic', cap.feature!), true);
  }
});

test('service: los paquetes solo crecen (lo de Esencial está en Pro y Max)', () => {
  for (const cap of CAPABILITIES) {
    const [a, b] = PACKAGE_IDS.map((p) => cap.by[p]);
    const n = (v: unknown) => (v === true ? 1 : v === false ? 0 : v === 'ilimitado' ? Infinity : (v as number));
    assert.ok(n(a) <= n(b), cap.id);
  }
});

test('service: ids únicos, grupos válidos y utilidades', () => {
  assert.equal(new Set(CAPABILITIES.map((c) => c.id)).size, CAPABILITIES.length);
  for (const c of CAPABILITIES) assert.ok((GROUPS as readonly string[]).includes(c.group), c.id);
  assert.equal(packageOf('raro'), 'basic');
  assert.equal(minPackage(CAPABILITIES.find((c) => c.id === 'ai_store')!), 'pro');
  assert.equal(formatValue('ilimitado'), 'Ilimitado');
  assert.equal(formatValue(0), '—');
  assert.equal(aiQuota(AI_DEFAULT.basic), 0);
  assert.equal(aiQuota(AI_DEFAULT.pro), null); // Pro: IA sin límite
  assert.equal(packageOf('max'), 'pro');
  assert.ok(OWNER_CAPABILITIES.every((c) => c.group !== 'Plataforma'));
});
