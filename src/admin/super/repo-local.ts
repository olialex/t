import { RepoError } from '../repo.ts';
import { applyTenantPatch, validateNewTenant, type AuditAction, type AuditEntry, type NewTenantInput, type TenantPatch, type TenantRow } from '../../lib/super.ts';
import type { LibraryIcon } from '../../lib/svg.ts';
import type { CreatedTenant, OwnerCredentials, SuperRepo, SuperSession, TenantSaved } from './types.ts';
import type { PlatformFont } from '../../types.ts';
import { PLATFORM_FONTS_STORAGE_KEY, SEED_PLATFORM_FONTS, sanitizePlatformFont } from '../../lib/fonts.ts';

/**
 * SUPERADMIN DEMO (localStorage). Funciona sin Supabase y se usa en las pruebas.
 * Entrar con: super@demo.test / demo
 */

interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

interface State {
  signedIn: boolean;
  tenants: TenantRow[];
  audit: AuditEntry[];
  owners: Record<string, string>; // tenantId -> contraseña actual (solo demo)
  icons?: LibraryIcon[];
}

export interface SuperLocalOptions {
  storage: KeyValueStorage;
  now?: () => Date;
  key?: string;
  latency?: number;
  password?: () => string;
}

const DAY = 86_400_000;

export function seedSuper(now: Date): State {
  const t = (i: number, slug: string, name: string, plan: TenantRow['plan'], status: TenantRow['status'], products: number, orders30d: number, reason?: string): TenantRow => ({
    id: `t${i}`, slug, name, plan, aiPlan: i === 2 ? 'basic' : 'off', status, suspendedReason: reason, createdAt: new Date(now.getTime() - (40 - i * 6) * DAY).toISOString(),
    updatedAt: new Date(now.getTime() - i * DAY).toISOString(), ownerEmail: `${slug}@correo.test`, products, orders30d, members: 1 + (i % 2),
  });
  return {
    signedIn: false,
    tenants: [
      t(1, 'demo', 'Tienda Demo', 'basic', 'active', 12, 8),
      t(2, 'cafe-aroma', 'Café Aroma', 'pro', 'active', 34, 61),
      t(3, 'boutique-luna', 'Boutique Luna', 'basic', 'suspended', 58, 0, 'Pago pendiente de noviembre'),
      t(4, 'ferreteria-sol', 'Ferretería Sol', 'basic', 'active', 210, 23),
      t(5, 'dulces-ana', 'Dulces Ana', 'max', 'active', 19, 37),
      t(6, 'vieja-tienda', 'Vieja Tienda', 'basic', 'archived', 3, 0),
    ].map((r) => (r.suspendedReason ? r : (delete r.suspendedReason, r))),
    audit: [],
    owners: {},
  };
}

export function createSuperLocalRepo(opts: SuperLocalOptions): SuperRepo {
  const key = opts.key ?? 'listo_super_demo_v1';
  const now = opts.now ?? (() => new Date());
  const latency = opts.latency ?? 0;
  const wait = () => (latency ? new Promise<void>((r) => setTimeout(r, latency)) : Promise.resolve());
  const genPassword = opts.password ?? (() => Math.random().toString(36).slice(2, 14).padEnd(12, 'x'));
  let seq = 0;
  let last = 0;
  const stamp = () => { last = Math.max(now().getTime(), last + 1); return new Date(last).toISOString(); };

  const load = (): State => {
    try {
      const raw = opts.storage.getItem(key);
      if (raw) return JSON.parse(raw) as State;
    } catch { /* se re-crea */ }
    return seedSuper(now());
  };
  const state = load();
  const save = () => opts.storage.setItem(key, JSON.stringify(state));
  const log = (action: AuditAction, tenantSlug: string, detail: Record<string, unknown>) => {
    state.audit.unshift({ id: `a${Date.now()}${(seq += 1)}`, at: stamp(), actor: 'super@demo.test', action, tenantSlug, detail });
  };
  const need = () => { if (!state.signedIn) throw new RepoError('Entra otra vez.', 'auth'); };
  const clone = <T,>(v: T): T => structuredClone(v);

  return {
    mode: 'local',
    async getSession() {
      await wait();
      return state.signedIn ? ({ userId: 'super', email: 'super@demo.test' } satisfies SuperSession) : null;
    },
    async signIn(email, password) {
      await wait();
      if (email.trim().toLowerCase() !== 'super@demo.test' || password !== 'demo') throw new RepoError('Correo o contraseña incorrectos.', 'auth');
      state.signedIn = true;
      save();
      return { userId: 'super', email: 'super@demo.test' };
    },
    async signOut() {
      state.signedIn = false;
      save();
    },
    async listTenants() {
      await wait();
      need();
      return clone(state.tenants).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    },
    async createTenant(input: NewTenantInput): Promise<CreatedTenant> {
      await wait();
      need();
      const v = validateNewTenant(input);
      if (!v.valid || !v.clean) throw new RepoError(Object.values(v.errors)[0]!, 'validation');
      const c = v.clean;
      if (state.tenants.some((t) => t.slug === c.slug)) throw new RepoError('Esa dirección ya está en uso. Elige otra.', 'validation');
      const existingOwner = state.tenants.some((t) => t.ownerEmail === c.ownerEmail);
      const password = existingOwner ? undefined : genPassword();
      const at = stamp();
      const tenant: TenantRow = {
        id: `t${Date.now().toString(36)}${(seq += 1)}`, slug: c.slug, name: c.name, plan: c.plan, aiPlan: c.aiPlan, status: 'active',
        createdAt: at, updatedAt: at, ownerEmail: c.ownerEmail, products: 0, orders30d: 0, members: 1,
      };
      state.tenants.push(tenant);
      if (password) state.owners[tenant.id] = password;
      log('tenant.create', c.slug, { plan: c.plan, aiPlan: c.aiPlan, owner: c.ownerEmail });
      save();
      const owner: OwnerCredentials = { email: c.ownerEmail, existing: existingOwner, ...(password ? { password } : {}) };
      return { tenant: clone(tenant), owner };
    },
    async updateTenant(id: string, patch: TenantPatch): Promise<TenantSaved> {
      await wait();
      need();
      const i = state.tenants.findIndex((t) => t.id === id);
      if (i === -1) throw new RepoError('Esa tienda ya no existe.', 'not_found');
      const cur = state.tenants[i]!;
      if (patch.name !== undefined && patch.name.trim().length < 2) throw new RepoError('El nombre es muy corto.', 'validation');
      const next = applyTenantPatch(cur, { ...patch, ...(patch.status === 'active' ? { suspendedReason: null } : {}) }, stamp());
      if (patch.plan && patch.plan !== cur.plan) log('tenant.plan', cur.slug, { from: cur.plan, to: patch.plan });
      if (patch.aiPlan && patch.aiPlan !== cur.aiPlan) log('tenant.ai_plan', cur.slug, { from: cur.aiPlan, to: patch.aiPlan });
      if (patch.status && patch.status !== cur.status) {
        log(patch.status === 'suspended' ? 'tenant.suspend' : patch.status === 'archived' ? 'tenant.archive' : 'tenant.reactivate', cur.slug, { reason: next.suspendedReason ?? null });
      }
      if (patch.name !== undefined && patch.name !== cur.name) log('tenant.rename', cur.slug, { from: cur.name, to: patch.name });
      state.tenants[i] = next;
      save();
      return { id, plan: next.plan, aiPlan: next.aiPlan, status: next.status, name: next.name, updatedAt: next.updatedAt, suspendedReason: next.suspendedReason };
    },
    async deleteTenant(id, slug) {
      await wait();
      need();
      const t = state.tenants.find((x) => x.id === id);
      if (!t) throw new RepoError('Esa tienda ya no existe.', 'not_found');
      if (t.status !== 'archived') throw new RepoError('Primero archiva la tienda.', 'validation');
      if (t.slug !== slug) throw new RepoError('La dirección escrita no coincide.', 'validation');
      if (t.orders30d > 0 || t.products > 50) throw new RepoError('La tienda tiene pedidos u otros datos y no se puede borrar. Déjala archivada.', 'validation');
      state.tenants = state.tenants.filter((x) => x.id !== id);
      save();
    },
    async resetOwnerPassword(tenantId) {
      await wait();
      need();
      const t = state.tenants.find((x) => x.id === tenantId);
      if (!t?.ownerEmail) throw new RepoError('Esa tienda no tiene dueño asignado.', 'not_found');
      const password = genPassword();
      state.owners[tenantId] = password;
      log('tenant.password', t.slug, { owner: t.ownerEmail });
      save();
      return { email: t.ownerEmail, password };
    },
    async listIcons() {
      await wait();
      need();
      return clone(state.icons ?? []);
    },
    async saveIcon(icon: LibraryIcon) {
      await wait();
      need();
      const list = (state.icons ??= []);
      const i = list.findIndex((x) => x.slug === icon.slug);
      if (i >= 0) list[i] = icon; else list.push(icon);
      save();
      return clone(icon);
    },
    async deleteIcon(slug: string) {
      await wait();
      need();
      state.icons = (state.icons ?? []).filter((x) => x.slug !== slug);
      save();
    },
    async listFonts() {
      await wait();
      need();
      try {
        const raw = opts.storage.getItem(PLATFORM_FONTS_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            return parsed.map(sanitizePlatformFont).filter((f): f is PlatformFont => f !== null);
          }
        }
      } catch {
        /* fallback a las fuentes curadas */
      }
      const seeded = clone(SEED_PLATFORM_FONTS);
      opts.storage.setItem(PLATFORM_FONTS_STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    },
    async saveFont(font: PlatformFont, file?: { bytes: Uint8Array; mime: string; fileName: string }) {
      await wait();
      need();
      let next = clone(font);
      if (file) {
        let binary = '';
        for (const b of file.bytes) binary += String.fromCharCode(b);
        next.url = `data:${file.mime};base64,${btoa(binary)}`;
        next.source = 'file';
      }
      next.createdAt ??= stamp();
      const clean = sanitizePlatformFont(next);
      if (!clean) throw new RepoError('La fuente no es válida.', 'validation');
      const list = await this.listFonts();
      const idx = list.findIndex((x) => x.id === clean.id);
      if (idx >= 0) list[idx] = clean;
      else list.push(clean);
      list.sort((a, b) => a.name.localeCompare(b.name));
      opts.storage.setItem(PLATFORM_FONTS_STORAGE_KEY, JSON.stringify(list));
      return clone(clean);
    },
    async deleteFont(id: string) {
      await wait();
      need();
      const list = (await this.listFonts()).filter((x) => x.id !== id);
      opts.storage.setItem(PLATFORM_FONTS_STORAGE_KEY, JSON.stringify(list));
    },
    async listAudit(limit = 50) {
      await wait();
      need();
      return clone(state.audit).slice(0, limit);
    },
  };
}
