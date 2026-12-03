import { iconSlug, sanitizeSvg, type LibraryIcon } from '../../lib/svg.ts';
import { derived, get, writable } from 'svelte/store';
import { RepoError } from '../repo.ts';
import type { AuditEntry, NewTenantInput, TenantPatch, TenantRow } from '../../lib/super.ts';
import { Outbox, type OutboxSnapshot, type QueuedAction } from '../../lib/sync/outbox.ts';
import { attachBrowser, browserStorage, classifyRepoError } from '../../lib/sync/browser.ts';
import { createSuperLocalRepo } from './repo-local.ts';
import { mergeTenant, overlayTenants, tenantKey } from './sync-actions.ts';
import type { CreatedTenant, OwnerCredentials, SuperRepo, SuperSession } from './types.ts';

/**
 * ESTADO DEL PANEL DE SUPERADMIN. Misma regla que el panel de tienda:
 *   pantalla = datos del servidor + cambios pendientes (cola)
 * Cambiar plan, suspender o renombrar se ve al instante y se guarda en segundo plano.
 * Esta pantalla NO escucha cambios del servidor: solo se actualiza al pulsar "Actualizar" o al hacer una acción tuya.
 * Crear tienda y restablecer contraseña SÍ esperan al servidor (necesitan su respuesta: la contraseña temporal).
 */

export const superRepo = writable<SuperRepo | null>(null);
export const superSession = writable<SuperSession | null>(null);
export const booting = writable(true);
export const loading = writable(false);

const tenantsBase = writable<TenantRow[]>([]);
export const audit = writable<AuditEntry[]>([]);
export const icons = writable<LibraryIcon[]>([]);
export const sync = writable<OutboxSnapshot>({ actions: [], state: 'idle' });
const pending = writable<QueuedAction[]>([]);
export const tenants = derived([tenantsBase, pending], ([b, p]) => overlayTenants(b, p));

export interface Notice { id: number; kind: 'ok' | 'error'; text: string }
export const notices = writable<Notice[]>([]);
let noticeId = 0;
export function notify(text: string, kind: Notice['kind'] = 'ok') {
  const id = (noticeId += 1);
  notices.update((n) => [...n.slice(-2), { id, kind, text }]);
  setTimeout(() => notices.update((n) => n.filter((x) => x.id !== id)), kind === 'error' ? 6000 : 2800);
}
const errText = (e: unknown) => (e instanceof Error ? e.message : 'Algo salió mal. Inténtalo otra vez.');

let outbox: Outbox | null = null;
let teardown: (() => void) | null = null;

export async function createRepo(): Promise<SuperRepo> {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  if (env.PUBLIC_SUPABASE_URL && env.PUBLIC_SUPABASE_ANON_KEY) {
    const { createSuperSupabaseRepo } = await import('./repo-supabase.ts');
    return createSuperSupabaseRepo({ url: env.PUBLIC_SUPABASE_URL, anonKey: env.PUBLIC_SUPABASE_ANON_KEY });
  }
  return createSuperLocalRepo({ storage: localStorage, latency: 120 });
}

export async function boot() {
  booting.set(true);
  try {
    const r = await createRepo();
    superRepo.set(r);
    const s = await r.getSession();
    superSession.set(s);
    if (s) await loadAll();
  } catch (e) {
    notify(errText(e), 'error');
  } finally {
    booting.set(false);
  }
}

export async function login(email: string, password: string) {
  const r = get(superRepo)!;
  superSession.set(await r.signIn(email, password));
  await loadAll();
}

export async function logout() {
  if (outbox) await Promise.race([outbox.flush(true), new Promise((r) => { const t: any = setTimeout(r, 4000); t?.unref?.(); })]);
  stopOutbox();
  await get(superRepo)?.signOut();
  superSession.set(null);
  tenantsBase.set([]);
  audit.set([]);
  icons.set([]);
}

export async function loadAll() {
  const r = get(superRepo)!;
  tenantsBase.set(await r.listTenants());
  startOutbox(r);
}

/** "Actualizar": vuelve a pedir la lista al servidor (los cambios sin enviar se siguen viendo encima). */
export async function refresh() {
  const r = get(superRepo);
  if (!r) return;
  loading.set(true);
  try {
    tenantsBase.set(await r.listTenants());
    if (get(audit).length) audit.set(await r.listAudit());
  } catch (e) {
    notify(errText(e), 'error');
  } finally {
    loading.set(false);
  }
}

export async function loadIcons() {
  try {
    icons.set(await get(superRepo)!.listIcons());
  } catch (e) {
    notify(errText(e), 'error');
  }
}

/** Sube uno o varios archivos .svg: cada uno se limpia, se le pone nombre y se guarda. Devuelve cuántos se guardaron. */
export async function uploadIcons(files: File[]): Promise<number> {
  const r = get(superRepo)!;
  let saved = 0;
  for (const file of files) {
    if (!/\.svg$/i.test(file.name) && file.type !== 'image/svg+xml') { notify(`${file.name}: no es un archivo .svg.`, 'error'); continue; }
    const res = sanitizeSvg(await file.text());
    if (!res.ok) { notify(`${file.name}: ${res.error}`, 'error'); continue; }
    const base = file.name.replace(/\.svg$/i, '').replace(/[-_]+/g, ' ').trim();
    const slug = iconSlug(base);
    if (!slug) { notify(`${file.name}: ponle un nombre con letras o números.`, 'error'); continue; }
    try {
      const icon = await r.saveIcon({ slug, name: base.slice(0, 60) || slug, svg: res.svg });
      icons.update((list) => [...list.filter((x) => x.slug !== icon.slug), icon].sort((a, b) => a.name.localeCompare(b.name)));
      saved += 1;
    } catch (e) {
      notify(`${file.name}: ${errText(e)}`, 'error');
    }
  }
  if (saved) notify(saved === 1 ? 'Icono guardado.' : `${saved} iconos guardados.`);
  return saved;
}

export async function removeIcon(slug: string) {
  try {
    await get(superRepo)!.deleteIcon(slug);
    icons.update((list) => list.filter((x) => x.slug !== slug));
    notify('Icono borrado. Las tiendas que lo usaban muestran el icono por defecto.');
  } catch (e) {
    notify(errText(e), 'error');
  }
}

export async function loadAudit() {
  try {
    audit.set(await get(superRepo)!.listAudit());
  } catch (e) {
    notify(errText(e), 'error');
  }
}

// ---------- Cola ----------

function startOutbox(r: SuperRepo) {
  stopOutbox();
  const box = new Outbox({
    run: async (a) => {
      if (a.kind !== 'tenant.update') throw new RepoError(`Cambio desconocido: ${a.kind}`, 'validation');
      const { id, patch } = a.payload as { id: string; patch: TenantPatch };
      const saved = await r.updateTenant(id, patch);
      tenantsBase.update((l) => l.map((t) => {
        if (t.id !== id) return t;
        const { suspendedReason, ...rest } = { ...t, ...saved };
        return suspendedReason ? { ...rest, suspendedReason } : rest;
      }));
    },
    classify: classifyRepoError,
    merge: mergeTenant,
    onDrop: (_a, e) => notify(`No se guardó el cambio: ${errText(e)}`, 'error'),
    storage: browserStorage(),
    storageKey: 'listo.outbox.super',
  });
  outbox = box;
  const unsub = box.subscribe((snap) => {
    sync.set(snap);
    const prev = get(pending);
    const same = prev.length === snap.actions.length && prev.every((p, i) => p.id === snap.actions[i]!.id && p.payload === snap.actions[i]!.payload);
    if (!same) pending.set(snap.actions);
  });
  const detach = attachBrowser(box);
  teardown = () => { unsub(); detach(); };
}

function stopOutbox() {
  teardown?.();
  teardown = null;
  outbox?.dispose();
  outbox = null;
  sync.set({ actions: [], state: 'idle' });
  pending.set([]);
}

export async function settled(retryNow = false) {
  await outbox?.flush(retryNow);
}

// ---------- Acciones ----------

/** Cambia plan, estado o nombre. Se ve al instante. */
export function updateTenant(id: string, patch: TenantPatch) {
  if (!outbox) return;
  const cur = get(tenants).find((t) => t.id === id);
  if (!cur) return;
  const same =
    (patch.plan === undefined || patch.plan === cur.plan) &&
    (patch.aiPlan === undefined || patch.aiPlan === cur.aiPlan) &&
    (patch.status === undefined || patch.status === cur.status) &&
    (patch.name === undefined || patch.name === cur.name);
  const reasonChanged = patch.status !== undefined && patch.status !== 'active' && patch.suspendedReason !== undefined && patch.suspendedReason !== (cur.suspendedReason ?? null);
  if (same && !reasonChanged) return;
  outbox.enqueue({ kind: 'tenant.update', key: tenantKey(id), payload: { id, patch } });
}

/** Crea una tienda. Espera al servidor (hay que crear el usuario dueño y puede fallar). */
export async function createTenant(input: NewTenantInput): Promise<CreatedTenant | null> {
  try {
    const created = await get(superRepo)!.createTenant(input);
    tenantsBase.update((l) => [created.tenant, ...l.filter((t) => t.id !== created.tenant.id)]);
    return created;
  } catch (e) {
    notify(errText(e), 'error');
    return null;
  }
}

export async function resetOwnerPassword(tenantId: string): Promise<OwnerCredentials | null> {
  try {
    return await get(superRepo)!.resetOwnerPassword(tenantId);
  } catch (e) {
    notify(errText(e), 'error');
    return null;
  }
}

/** Borra para siempre una tienda archivada (pide escribir su dirección). Espera al servidor: no se puede deshacer. */
export async function deleteTenant(id: string, slug: string): Promise<boolean> {
  try {
    await get(superRepo)!.deleteTenant(id, slug);
    tenantsBase.update((l) => l.filter((t) => t.id !== id));
    notify('Tienda eliminada');
    return true;
  } catch (e) {
    notify(errText(e), 'error');
    return false;
  }
}
