import { isValidTenantSlug, RESERVED_SLUGS } from './urls.ts';
import { normalizeText } from './filters.ts';

/**
 * REGLAS DEL PANEL DE SUPERADMIN (TypeScript puro, con tests).
 * Las usan tanto la pantalla como el servidor, para validar igual en los dos lados.
 */

/** Planes y estados tal como están en TU base de datos (tenants.plan, tenants.ai_plan, tenants.status). */
export type TenantPlan = 'basic' | 'pro' | 'max';
export type AiPlan = 'off' | 'basic' | 'pro';
/** activa → suspendida (se puede reactivar) → archivada (se puede borrar para siempre). */
export type TenantStatus = 'active' | 'suspended' | 'archived';

export const PLAN_LABEL: Record<TenantPlan, string> = { basic: 'Básico', pro: 'Pro', max: 'Max' };
export const AI_LABEL: Record<AiPlan, string> = { off: 'Sin asistente', basic: 'Asistente básico', pro: 'Asistente pro' };
export const TENANT_PLANS: TenantPlan[] = ['basic', 'pro', 'max'];
export const AI_PLANS: AiPlan[] = ['off', 'basic', 'pro'];

export interface TenantRow {
  id: string;
  slug: string;
  name: string;
  plan: TenantPlan;
  aiPlan: AiPlan;
  status: TenantStatus;
  suspendedReason?: string;
  createdAt: string;
  updatedAt: string;
  ownerEmail?: string;
  products: number;
  orders30d: number;
  members: number;
}

export interface NewTenantInput {
  slug: string;
  name: string;
  plan: TenantPlan;
  aiPlan: AiPlan;
  ownerEmail: string;
}

/** Lo que el superadmin puede cambiar de una tienda ya creada. */
export interface TenantPatch {
  plan?: TenantPlan;
  aiPlan?: AiPlan;
  status?: TenantStatus;
  /** Motivo de la suspensión (null = borrar). */
  suspendedReason?: string | null;
  name?: string;
}

export type AuditAction =
  | 'tenant.create' | 'tenant.plan' | 'tenant.ai_plan' | 'tenant.suspend' | 'tenant.reactivate' | 'tenant.archive' | 'tenant.rename' | 'tenant.password';

export interface AuditEntry {
  id: string;
  at: string;
  actor: string;
  action: AuditAction;
  tenantSlug: string;
  detail: Record<string, unknown>;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const isEmail = (v: unknown): v is string => typeof v === 'string' && v.length <= 254 && EMAIL.test(v.trim());

/** "Café Aroma & Más" -> "cafe-aroma-mas" (máx. 40 caracteres, válido como enlace de tienda). */
export function slugFromName(name: string): string {
  const s = normalizeText(name).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/g, '');
  return s;
}

export interface NewTenantErrors { slug?: string; name?: string; ownerEmail?: string; plan?: string }

export function validateNewTenant(input: Partial<Record<keyof NewTenantInput, unknown>>): {
  valid: boolean;
  errors: NewTenantErrors;
  clean: NewTenantInput | null;
} {
  const errors: NewTenantErrors = {};
  const name = typeof input.name === 'string' ? input.name.trim().replace(/\s+/g, ' ') : '';
  const slug = typeof input.slug === 'string' ? input.slug.trim().toLowerCase() : '';
  const email = typeof input.ownerEmail === 'string' ? input.ownerEmail.trim().toLowerCase() : '';
  const plan = input.plan;
  const aiPlan = input.aiPlan === undefined || input.aiPlan === '' ? 'off' : input.aiPlan;

  if (name.length < 2 || name.length > 60) errors.name = 'Escribe el nombre de la tienda (2 a 60 letras).';
  if (!slug) errors.slug = 'Escribe la dirección de la tienda.';
  else if (RESERVED_SLUGS.has(slug)) errors.slug = 'Ese nombre está reservado por el sistema. Elige otro.';
  else if (slug.length < 3) errors.slug = 'La dirección necesita al menos 3 caracteres.';
  else if (!isValidTenantSlug(slug)) errors.slug = 'Solo minúsculas, números y guiones (ej.: cafe-aroma). Sin guion al inicio ni al final.';
  if (!isEmail(email)) errors.ownerEmail = 'Escribe un correo válido para el dueño.';
  if (!TENANT_PLANS.includes(plan as TenantPlan)) errors.plan = 'Elige un plan.';
  if (!AI_PLANS.includes(aiPlan as AiPlan)) errors.plan = 'Elige un plan de asistente válido.';

  const valid = Object.keys(errors).length === 0;
  return { valid, errors, clean: valid ? { slug, name, plan: plan as TenantPlan, aiPlan: aiPlan as AiPlan, ownerEmail: email } : null };
}

// ---------- Lista: filtros y orden ----------

export type TenantFilter = 'all' | 'active' | 'suspended' | 'archived' | 'basic' | 'paid';

export function filterTenants(list: TenantRow[], query: string, filter: TenantFilter): TenantRow[] {
  const q = normalizeText(query.trim());
  return list.filter((t) => {
    if (filter === 'active' && t.status !== 'active') return false;
    if (filter === 'suspended' && t.status !== 'suspended') return false;
    if (filter === 'archived' && t.status !== 'archived') return false;
    if (filter === 'basic' && t.plan !== 'basic') return false;
    if (filter === 'paid' && t.plan === 'basic') return false;
    if (!q) return true;
    return [t.name, t.slug, t.ownerEmail ?? ''].some((v) => normalizeText(v).includes(q));
  });
}

export function tenantCounts(list: TenantRow[]): Record<TenantFilter, number> {
  return {
    all: list.length,
    active: list.filter((t) => t.status === 'active').length,
    suspended: list.filter((t) => t.status === 'suspended').length,
    archived: list.filter((t) => t.status === 'archived').length,
    basic: list.filter((t) => t.plan === 'basic').length,
    paid: list.filter((t) => t.plan !== 'basic').length,
  };
}

/** Aplica un cambio a una fila. Al reactivar se borra el motivo de suspensión. */
export function applyTenantPatch(row: TenantRow, patch: TenantPatch, at?: string): TenantRow {
  const next: TenantRow = { ...row };
  if (patch.plan) next.plan = patch.plan;
  if (patch.aiPlan) next.aiPlan = patch.aiPlan;
  if (patch.name !== undefined) next.name = patch.name;
  if (patch.status) next.status = patch.status;
  if (patch.suspendedReason !== undefined) {
    if (patch.suspendedReason) next.suspendedReason = patch.suspendedReason;
    else delete next.suspendedReason;
  }
  if (next.status === 'active') delete next.suspendedReason;
  if (at) next.updatedAt = at;
  return next;
}

export const STATUS_LABEL: Record<TenantStatus, string> = { active: 'Activa', suspended: 'Suspendida', archived: 'Archivada' };

export const AUDIT_LABEL: Record<AuditAction, string> = {
  'tenant.create': 'Tienda creada',
  'tenant.plan': 'Cambio de plan',
  'tenant.ai_plan': 'Cambio de plan del asistente',
  'tenant.suspend': 'Tienda suspendida',
  'tenant.reactivate': 'Tienda reactivada',
  'tenant.archive': 'Tienda archivada',
  'tenant.rename': 'Cambio de nombre',
  'tenant.password': 'Contraseña del dueño restablecida',
};
