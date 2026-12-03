import { applyTenantPatch, type TenantPatch, type TenantRow } from '../../lib/super.ts';
import type { QueuedAction } from '../../lib/sync/outbox.ts';

/** Cambios de tiendas en cola y cómo se ven mientras esperan (ver src/admin/sync-actions.ts para la idea general). */

export const tenantKey = (id: string) => `tenant:${id}`;

export function overlayTenants(base: TenantRow[], pending: QueuedAction[]): TenantRow[] {
  let list = base;
  for (const a of pending) {
    if (a.kind !== 'tenant.update') continue;
    const { id, patch } = a.payload as { id: string; patch: TenantPatch };
    if (list.some((t) => t.id === id)) {
      list = list.map((t) => (t.id === id ? applyTenantPatch(t, patch, new Date(a.at).toISOString()) : t));
    }
  }
  return list;
}

/** Dos cambios seguidos a la misma tienda se envían como uno (el último valor de cada campo gana). */
export function mergeTenant(prev: QueuedAction, next: QueuedAction): QueuedAction | undefined {
  if (prev.kind !== 'tenant.update' || next.kind !== 'tenant.update') return undefined;
  const p = prev.payload as { id: string; patch: TenantPatch };
  const n = next.payload as { id: string; patch: TenantPatch };
  const patch: TenantPatch = { ...p.patch, ...n.patch };
  // Reactivar borra el motivo de suspensión aunque un cambio anterior lo hubiera puesto.
  if (patch.status === 'active') patch.suspendedReason = null;
  return { ...prev, payload: { id: p.id, patch } };
}
