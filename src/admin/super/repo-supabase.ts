import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { RepoError } from '../repo.ts';
import type { AuditEntry, NewTenantInput, TenantPatch, TenantRow } from '../../lib/super.ts';
import type { LibraryIcon } from '../../lib/svg.ts';
import type { CreatedTenant, OwnerCredentials, SuperRepo, SuperSession, TenantSaved } from './types.ts';
import type { PlatformFont } from '../../types.ts';
import { sanitizePlatformFont } from '../../lib/fonts.ts';

/**
 * SUPERADMIN CON SUPABASE REAL
 * - Lista y cambios (plan, estado, nombre): directo con Supabase; la seguridad la hace la base de datos (RLS + triggers).
 * - Crear tienda y restablecer contraseña: pasan por /api/super/tenants (servidor), porque necesitan la clave de servicio.
 * Ver supabase/migrations/20261204000000_superadmin_listo_web.sql (usa tus funciones is_platform_admin y platform_delete_tenant).
 */

interface Options {
  url: string;
  anonKey: string;
  /** Para pruebas: reemplaza a fetch. */
  fetch?: typeof fetch;
}

type Row = Record<string, any>;

const toStatus = (v: unknown): TenantRow['status'] => (v === 'suspended' || v === 'archived' ? v : 'active');
const toPlan = (v: unknown): TenantRow['plan'] => (v === 'pro' || v === 'max' ? v : 'basic');
const toAi = (v: unknown): TenantRow['aiPlan'] => (v === 'basic' || v === 'pro' ? v : 'off');

const toTenant = (r: Row): TenantRow => ({
  id: r.id, slug: r.slug, name: r.name ?? r.slug, plan: toPlan(r.plan), aiPlan: toAi(r.ai_plan), status: toStatus(r.status),
  suspendedReason: r.status_note ?? undefined, createdAt: r.created_at, updatedAt: r.updated_at ?? r.created_at,
  ownerEmail: r.owner_email ?? undefined, products: Number(r.products ?? 0), orders30d: Number(r.orders_30d ?? 0), members: Number(r.members ?? 0),
});

/** Igual que en el panel de tienda: sin `code` = no llegó (temporal); con `code` = rechazo definitivo. */
const SQL_MESSAGES: Record<string, [string, RepoError['code']]> = {
  forbidden: ['No tienes permiso para hacer eso.', 'forbidden'],
  not_found: ['Esa tienda ya no existe.', 'not_found'],
  not_archived: ['Primero archiva la tienda.', 'validation'],
  slug_mismatch: ['La dirección escrita no coincide.', 'validation'],
  has_data: ['La tienda tiene pedidos u otros datos y no se puede borrar. Déjala archivada.', 'validation'],
};

function explain(error: { message: string; code?: string } | null): RepoError {
  const code = error?.code;
  const known = error && SQL_MESSAGES[error.message.trim()];
  if (known) return new RepoError(known[0], known[1]);
  if (code === '42501') return new RepoError('No tienes permiso para hacer eso.', 'forbidden');
  if (code === 'PGRST116') return new RepoError('Esa tienda ya no existe.', 'not_found');
  if (code && /^23/.test(code)) return new RepoError('Ese dato no es válido o ya existe.', 'validation');
  if (code) return new RepoError('El servidor no aceptó el cambio.', 'validation');
  return new RepoError('No se pudo completar la acción. Revisa tu conexión.', 'network');
}

export function createSuperSupabaseRepo(opts: Options): SuperRepo {
  const sb: SupabaseClient = createClient(opts.url, opts.anonKey);
  const doFetch = opts.fetch ?? fetch;

  // platform_admins no tiene políticas de lectura: se pregunta con tu función is_platform_admin().
  async function isAdmin() {
    const { data, error } = await sb.rpc('is_platform_admin');
    return !error && data === true;
  }

  async function callApi(body: object): Promise<Row> {
    const { data } = await sb.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new RepoError('Tu sesión expiró. Entra otra vez.', 'auth');
    let res: Response;
    try {
      res = await doFetch('/api/super/tenants', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
    } catch {
      throw new RepoError('No se pudo conectar con el servidor. Revisa tu conexión.', 'network');
    }
    const json = (await res.json().catch(() => ({}))) as Row;
    if (res.ok && json.ok) return json;
    const message = typeof json.error === 'string' ? json.error : 'No se pudo completar la acción.';
    const code = res.status === 401 ? 'auth' : res.status === 403 ? 'forbidden' : res.status >= 500 ? 'network' : 'validation';
    throw new RepoError(message, code);
  }

  return {
    mode: 'supabase',

    async getSession() {
      const { data } = await sb.auth.getSession();
      const user = data.session?.user;
      if (!user || !(await isAdmin())) return null;
      return { userId: user.id, email: user.email ?? '' } satisfies SuperSession;
    },
    async signIn(email, password) {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw new RepoError('Correo o contraseña incorrectos.', 'auth');
      const s = await this.getSession();
      if (!s) {
        await sb.auth.signOut();
        throw new RepoError('Este usuario no es superadmin.', 'forbidden');
      }
      return s;
    },
    async signOut() {
      await sb.auth.signOut();
    },

    async listTenants() {
      const { data, error } = await sb.rpc('super_list_tenants');
      if (error) throw explain(error);
      return ((data ?? []) as Row[]).map(toTenant);
    },

    async createTenant(input: NewTenantInput): Promise<CreatedTenant> {
      const json = await callApi({ action: 'create', ...input });
      return { tenant: json.tenant as TenantRow, owner: json.owner as OwnerCredentials };
    },

    async updateTenant(id: string, patch: TenantPatch): Promise<TenantSaved> {
      const row: Row = {};
      if (patch.plan) row.plan = patch.plan;
      if (patch.aiPlan) row.ai_plan = patch.aiPlan;
      if (patch.name !== undefined) row.name = patch.name.trim();
      if (patch.status) {
        row.status = patch.status;
        if (patch.status === 'active') row.status_note = null;
        else if (patch.suspendedReason !== undefined) row.status_note = patch.suspendedReason;
      } else if (patch.suspendedReason !== undefined) {
        row.status_note = patch.suspendedReason;
      }
      // Tu política tenants_write_superadmin deja al superadmin editar cualquier tienda.
      const { data, error } = await sb.from('tenants').update(row).eq('id', id).select('id, plan, ai_plan, status, name, status_note, updated_at').single();
      if (error) throw explain(error);
      return {
        id: data.id, plan: toPlan(data.plan), aiPlan: toAi(data.ai_plan), status: toStatus(data.status),
        name: data.name ?? '', suspendedReason: data.status_note ?? undefined, updatedAt: data.updated_at,
      };
    },

    async deleteTenant(id: string, slug: string) {
      const { error } = await sb.rpc('platform_delete_tenant', { p_tenant_id: id, p_slug: slug });
      if (error) throw explain(error);
    },

    async resetOwnerPassword(tenantId: string): Promise<OwnerCredentials> {
      const json = await callApi({ action: 'reset-password', tenantId });
      return json.owner as OwnerCredentials;
    },

    async listIcons() {
      const { data, error } = await sb.from('platform_icons').select('slug, name, svg, created_at').order('name');
      if (error) throw explain(error);
      return ((data ?? []) as Row[]).map((r) => ({ slug: String(r.slug), name: String(r.name), svg: String(r.svg) }));
    },
    async saveIcon(icon: LibraryIcon) {
      const { data, error } = await sb.from('platform_icons').upsert({ slug: icon.slug, name: icon.name, svg: icon.svg }).select('slug, name, svg').single();
      if (error) throw explain(error);
      return { slug: String(data.slug), name: String(data.name), svg: String(data.svg) };
    },
    async deleteIcon(slug: string) {
      const { error } = await sb.from('platform_icons').delete().eq('slug', slug);
      if (error) throw explain(error);
    },

    async listFonts() {
      const { data, error } = await sb.from('platform_fonts').select('id, name, family, category, source, url, format, created_at').order('name');
      if (error) throw explain(error);
      return ((data ?? []) as Row[]).map(sanitizePlatformFont).filter((f): f is PlatformFont => f !== null);
    },
    async saveFont(font: PlatformFont, file?: { bytes: Uint8Array; mime: string; fileName: string }) {
      let url = font.url;
      if (file) {
        const ext = (/\.(woff2|woff|ttf|otf)$/i.exec(file.fileName)?.[1] ?? 'woff2').toLowerCase();
        const path = `${font.id}/${crypto.randomUUID()}.${ext}`;
        const blob = new Blob([new Uint8Array(file.bytes)], { type: file.mime });
        const { error: upErr } = await sb.storage.from('platform-fonts').upload(path, blob, {
          contentType: file.mime,
          cacheControl: '31536000',
          upsert: true,
        });
        if (upErr) throw new RepoError('No se pudo subir el archivo de fuente.', 'validation');
        url = sb.storage.from('platform-fonts').getPublicUrl(path).data.publicUrl;
      }
      const row = {
        id: font.id,
        name: font.name,
        family: font.family,
        category: font.category,
        source: font.source,
        url,
        format: font.format ?? null,
      };
      const { data, error } = await sb.from('platform_fonts').upsert(row).select('id, name, family, category, source, url, format, created_at').single();
      if (error) throw explain(error);
      return sanitizePlatformFont(data)!;
    },
    async deleteFont(id: string) {
      const { error } = await sb.from('platform_fonts').delete().eq('id', id);
      if (error) throw explain(error);
    },

    async listAudit(limit = 50): Promise<AuditEntry[]> {
      const { data, error } = await sb.from('platform_audit').select('*').order('at', { ascending: false }).limit(limit);
      if (error) throw explain(error);
      return ((data ?? []) as Row[]).map((r) => ({
        id: String(r.id), at: r.at, actor: r.actor_email ?? 'sistema', action: r.action, tenantSlug: r.tenant_slug ?? '', detail: r.detail ?? {},
      }));
    },
  };
}
