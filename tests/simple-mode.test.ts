import test from 'node:test';
import assert from 'node:assert/strict';
import { PANEL_ADVANCED, visibleSettingsSections } from '../src/lib/simple-mode.ts';

test('panel simple: oculta Orden y Google del índice de Ajustes mientras estén apagados', () => {
  const all = [['s-pedidos', 'Pedidos'], ['merchandising', 'Orden'], ['s-seo', 'Google'], ['s-plan', 'Mi plan']] as const;
  const ids = visibleSettingsSections(all).map(([id]) => id);
  assert.equal(ids.includes('merchandising'), PANEL_ADVANCED.merchandising);
  assert.equal(ids.includes('s-seo'), PANEL_ADVANCED.siteSeo);
  assert.ok(ids.includes('s-pedidos') && ids.includes('s-plan'));
});
