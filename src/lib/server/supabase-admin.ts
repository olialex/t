import { createClient } from '@supabase/supabase-js';
import { DbConflict, type SuperDb } from './tenants-api.ts';
import type { TeamDb, TeamMember } from './team-api.ts';
import type { PhotoDb } from './photo-api.ts';

/**
 * CONEXIÓN CON LA CLAVE DE SERVICIO (solo servidor).
 * ⚠️ La clave de servicio se salta TODA la seguridad (RLS). Por eso:
 *   - nunca se llama PUBLIC_…, así Astro no la envía al navegador;
 *   - en producción vive como secreto en Cloudflare (no en el repositorio);
 *   - en tu computador va en el archivo .dev.vars (ignorado por git).
 */
export function createSuperDb(url: string, serviceKey: string): SuperDb {
  const sb = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  // Nota: en tu base de datos el dueño de una tienda tiene el rol 'admin' (tenant_members.role).
  const fail = (what: string, error: { message: string } | null) => {
    if (error) throw new Error(`${what}: ${error.message}`);
  };

  return {
    async userFromToken(token) {
      const { data, error } = await sb.auth.getUser(token);
      if (error || !data.user) return null;
      return { id: data.user.id, email: data.user.email ?? '' };
    },
    async isPlatformAdmin(userId) {
      const { data, error } = await sb.from('platform_admins').select('user_id').eq('user_id', userId).maybeSingle();
      fail('platform_admins', error);
      return !!data;
    },
    async slugTaken(slug) {
      const { data, error } = await sb.from('tenants').select('id').eq('slug', slug).maybeSingle();
      fail('tenants', error);
      return !!data;
    },
    async insertTenant(t) {
      // La fila de ajustes (tenant_settings) la crea sola el trigger de tu base de datos.
      const { data, error } = await sb.from('tenants').insert({ slug: t.slug, name: t.name, plan: t.plan, ai_plan: t.aiPlan }).select('id, created_at').single();
      if (error?.code === '23505') throw new DbConflict(error.message);
      fail('insert tenants', error);
      return { id: data!.id as string, createdAt: data!.created_at as string };
    },
    async deleteTenant(id) {
      fail('delete tenants', (await sb.from('tenants').delete().eq('id', id)).error);
    },
    async findUserIdByEmail(email) {
      const { data, error } = await sb.rpc('find_user_id_by_email', { p_email: email });
      fail('find_user_id_by_email', error);
      return (data as string | null) ?? null;
    },
    async createUser(email, password) {
      const { data, error } = await sb.auth.admin.createUser({ email, password, email_confirm: true });
      fail('createUser', error);
      return data.user!.id;
    },
    async deleteUser(id) {
      fail('deleteUser', (await sb.auth.admin.deleteUser(id)).error);
    },
    async addOwner(tenantId, userId) {
      fail('tenant_members', (await sb.from('tenant_members').insert({ tenant_id: tenantId, user_id: userId, role: 'admin', status: 'active' })).error);
    },
    async findOwner(tenantId) {
      const { data: t, error: e1 } = await sb.from('tenants').select('slug').eq('id', tenantId).maybeSingle();
      fail('tenants', e1);
      if (!t) return null;
      const { data: m, error: e2 } = await sb.from('tenant_members').select('user_id').eq('tenant_id', tenantId).eq('role', 'admin').eq('status', 'active').limit(1).maybeSingle();
      fail('tenant_members', e2);
      if (!m) return null;
      const { data: u, error: e3 } = await sb.auth.admin.getUserById(m.user_id as string);
      fail('getUserById', e3);
      return u.user ? { id: u.user.id, email: u.user.email ?? '', slug: t.slug as string } : null;
    },
    async setPassword(userId, password) {
      fail('updateUserById', (await sb.auth.admin.updateUserById(userId, { password })).error);
    },
    async audit(e) {
      fail('platform_audit', (await sb.from('platform_audit').insert({
        actor: e.actorId, actor_email: e.actor, tenant_id: e.tenantId, tenant_slug: e.tenantSlug, action: e.action, detail: e.detail,
      })).error);
    },
  };
}

/** Equipo de la tienda: misma clave de servicio, otras operaciones (ver team-api.ts). */
export function createTeamDb(url: string, serviceKey: string): TeamDb {
  const sb = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const fail = (what: string, error: { message: string } | null) => {
    if (error) throw new Error(`${what}: ${error.message}`);
  };
  return {
    async userFromToken(token) {
      const { data, error } = await sb.auth.getUser(token);
      if (error || !data.user) return null;
      return { id: data.user.id, email: data.user.email ?? '' };
    },
    async isPlatformAdmin(userId) {
      const { data, error } = await sb.from('platform_admins').select('user_id').eq('user_id', userId).maybeSingle();
      fail('platform_admins', error);
      return !!data;
    },
    async isTenantAdmin(userId, tenantId) {
      const { data, error } = await sb.from('tenant_members').select('user_id').eq('tenant_id', tenantId).eq('user_id', userId).eq('role', 'admin').eq('status', 'active').maybeSingle();
      fail('tenant_members', error);
      return !!data;
    },
    async listMembers(tenantId) {
      const { data, error } = await sb.from('tenant_members').select('user_id, role, status, created_at').eq('tenant_id', tenantId).eq('status', 'active').order('created_at');
      fail('tenant_members', error);
      const out: TeamMember[] = [];
      for (const m of data ?? []) {
        const { data: u } = await sb.auth.admin.getUserById(m.user_id as string);
        out.push({ userId: m.user_id as string, email: u.user?.email ?? '', role: m.role === 'admin' ? 'admin' : 'staff', createdAt: m.created_at as string });
      }
      return out;
    },
    async findUserIdByEmail(email) {
      const { data, error } = await sb.rpc('find_user_id_by_email', { p_email: email });
      fail('find_user_id_by_email', error);
      return (data as string | null) ?? null;
    },
    async hasAnyMembership(userId) {
      const { count, error } = await sb.from('tenant_members').select('user_id', { count: 'exact', head: true }).eq('user_id', userId);
      fail('tenant_members', error);
      return (count ?? 0) > 0;
    },
    async createUser(email, password) {
      const { data, error } = await sb.auth.admin.createUser({ email, password, email_confirm: true });
      fail('createUser', error);
      return data.user!.id;
    },
    async deleteUser(id) {
      fail('deleteUser', (await sb.auth.admin.deleteUser(id)).error);
    },
    async setPassword(userId, password) {
      fail('updateUserById', (await sb.auth.admin.updateUserById(userId, { password })).error);
    },
    async addStaff(tenantId, userId) {
      fail('tenant_members', (await sb.from('tenant_members').insert({ tenant_id: tenantId, user_id: userId, role: 'staff', status: 'active' })).error);
    },
    async removeStaff(tenantId, userId) {
      fail('tenant_members', (await sb.from('tenant_members').delete().eq('tenant_id', tenantId).eq('user_id', userId).eq('role', 'staff')).error);
    },
  };
}

/** IA de productos desde fotos: plan de IA y cupo mensual de la tienda (ver migración 20261210). */
export function createPhotoDb(url: string, serviceKey: string): PhotoDb {
  const sb = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const team = createTeamDb(url, serviceKey);
  return {
    async userFromToken(token) {
      const u = await team.userFromToken(token);
      return u ? { id: u.id } : null;
    },
    isTenantAdmin: (userId, tenantId) => team.isTenantAdmin(userId, tenantId),
    isPlatformAdmin: (userId) => team.isPlatformAdmin(userId),
    async aiPlan(tenantId) {
      const { data, error } = await sb.from('tenants').select('plan, ai_plan').eq('id', tenantId).maybeSingle();
      if (error) throw new Error(`tenants: ${error.message}`);
      // El plan Pro incluye la IA sin límite. En Esencial solo hay IA si el superadmin asignó un complemento (ai_plan).
      if (data?.plan === 'pro' || data?.plan === 'max') return 'pro';
      return data?.ai_plan === 'basic' || data?.ai_plan === 'pro' ? data.ai_plan : 'off';
    },
    async usage(tenantId) {
      const { data, error } = await sb.rpc('ai_photo_usage_get', { p_tenant: tenantId });
      if (error) throw new Error(`ai_photo_usage_get: ${error.message}`);
      const row = Array.isArray(data) ? data[0] : data;
      return { scans: Number(row?.scans) || 0, images: Number(row?.images) || 0 };
    },
    async bump(tenantId, images) {
      const { error } = await sb.rpc('ai_photo_bump', { p_tenant: tenantId, p_images: images });
      if (error) throw new Error(`ai_photo_bump: ${error.message}`);
    },
  };
}
