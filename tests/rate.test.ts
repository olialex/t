import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error módulo .mjs sin tipos
import { extractRate, validDateFrom, caracasDate } from '../scripts/rate-lib.mjs';
import { rateStatus } from '../src/lib/rate.ts';

test('extractRate: reconoce las formas habituales y descarta valores absurdos', () => {
  assert.equal(extractRate({ fuente: 'oficial', promedio: 915.7476 }), 915.7476);
  assert.equal(extractRate({ venta: '916,50' }), 916.5);
  assert.equal(extractRate({ monitors: { usd: { price: 920.1 } } }), 920.1);
  assert.equal(extractRate([{ fuente: 'paralelo', promedio: 1200 }, { fuente: 'oficial', promedio: 915 }]), 915);
  assert.equal(extractRate({ promedio: 0 }), null);
  assert.equal(extractRate({ promedio: 'abc' }), null);
  assert.equal(extractRate({ promedio: 9_999_999 }), null);
  assert.equal(extractRate(null), null);
});

test('extractRate/validDateFrom: formato real de rates.dolarvzla.com/bcv/current.json', () => {
  const real = { current: { date: '2026-12-02', usd: 932.0864, eur: 1012.29243472 }, previous: { date: '2026-12-01', usd: 930.0032, eur: 1012.5130839 }, changePercentage: { usd: 0.224, eur: -0.02 } };
  assert.equal(extractRate(real), 932.0864);
  assert.equal(validDateFrom(real), '2026-12-02');
});

test('validDateFrom: fecha de la fuente en hora de Caracas; sin fecha, hoy en Caracas', () => {
  // 01:30 UTC del 2 de dic = 21:30 del 1 de dic en Caracas
  assert.equal(validDateFrom({ fechaActualizacion: '2026-12-02T01:30:00.000Z' }), '2026-12-01');
  assert.equal(validDateFrom({}, new Date('2026-12-02T03:00:00Z')), '2026-12-01');
  assert.equal(caracasDate(new Date('2026-12-02T12:00:00Z')), '2026-12-02');
});

test('rateStatus: la tasa automática solo avisa si lleva más de 3 días (fin de semana normal)', () => {
  const money = (updatedAt: string, mode: 'auto' | 'manual') => ({ symbol: '$', secondary: { symbol: 'Bs', rate: 900, mode, updatedAt } }) as never;
  const now = new Date('2026-12-02T12:00:00Z');
  assert.equal(rateStatus(money('2026-11-29', 'auto'), now).state, 'ok');   // 3 días
  assert.equal(rateStatus(money('2026-11-27', 'auto'), now).state, 'stale'); // 5 días
  assert.equal(rateStatus(money('2026-11-29', 'manual'), now).state, 'stale'); // manual: 2 días
});
