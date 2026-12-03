import { validateNewTenant, type TenantRow } from '../super.ts';

/**
 * LÓGICA DEL SERVIDOR PARA CREAR TIENDAS Y RESTABLECER CONTRASEÑAS
 * Se separa de la ruta de Astro y de Supabase (se recibe un objeto `db`) para poder probarla con tests.
 * Estas acciones necesitan la clave de servicio (SUPABASE_SERVICE_ROLE_KEY), que NUNCA llega al navegador.
 *
 * Seguridad, en este orden:
 *   1) ¿Viene un token de sesión?            -> si no, 401
 *   2) ¿Ese usuario es superadmin?           -> si no, 403
 *   3) ¿Los datos son válidos?               -> si no, 422
 */

export interface SuperDb {
  userFromToken(token: string): Promise<{ id: string; email: string } | null>;
  isPlatformAdmin(userId: string): Promise<boolean>;
  slugTaken(slug: string): Promise<boolean>;
  insertTenant(t: { slug: string; name: string; plan: string; aiPlan: string }): Promise<{ id: string; createdAt: string }>;
  deleteTenant(id: string): Promise<void>;
  findUserIdByEmail(email: string): Promise<string | null>;
  createUser(email: string, password: string): Promise<string>;
  deleteUser(id: string): Promise<void>;
  addOwner(tenantId: string, userId: string): Promise<void>;
  findOwner(tenantId: string): Promise<{ id: string; email: string; slug: string } | null>;
  setPassword(userId: string, password: string): Promise<void>;
  audit(e: { actorId: string; actor: string; tenantId: string; tenantSlug: string; action: string; detail: object }): Promise<void>;
}

/** El slug ya existe (choque de clave única al insertar). */
export class DbConflict extends Error {}

export type ApiResult =
  | { status: 200; body: { ok: true; tenant: TenantRow; owner: { email: string; password?: string; existing: boolean } } }
  | { status: 200; body: { ok: true; owner: { email: string; password: string } } }
  | { status: number; body: { ok: false; error: string; field?: string } };

const fail = (status: number, error: string, field?: string): ApiResult => ({ status, body: { ok: false, error, ...(field ? { field } : {}) } });

export function bearerToken(header: string | null | undefined): string | null {
  const m = /^Bearer\s+([\w\-.~+/=]{20,4096})$/.exec(header ?? '');
  return m ? m[1]! : null;
}

const ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin 0/O, 1/l/I: se dicta por WhatsApp
/** Contraseña temporal de 12 caracteres, fácil de leer y copiar. `random` se puede inyectar en pruebas. */
export function tempPassword(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const bytes = random(12);
  // Se descartan los bytes que sesgarían el resultado (módulo): 256 no es múltiplo de la longitud del alfabeto.
  const limit = 256 - (256 % ALPHABET.length);
  let out = '';
  for (const b of bytes) if (b < limit) out += ALPHABET[b % ALPHABET.length];
  while (out.length < 12) {
    for (const b of random(12)) if (b < limit && out.length < 12) out += ALPHABET[b % ALPHABET.length];
  }
  return out.slice(0, 12);
}

async function authorize(db: SuperDb, authorization: string | null | undefined): Promise<{ error: ApiResult; user?: undefined } | { error?: undefined; user: { id: string; email: string } }> {
  const token = bearerToken(authorization);
  if (!token) return { error: fail(401, 'Inicia sesión otra vez.') };
  const user = await db.userFromToken(token);
  if (!user) return { error: fail(401, 'Tu sesión expiró. Inicia sesión otra vez.') };
  if (!(await db.isPlatformAdmin(user.id))) return { error: fail(403, 'No tienes permiso para esto.') };
  return { user };
}

export async function handleSuperAction(
  db: SuperDb,
  authorization: string | null | undefined,
  body: unknown,
  password: () => string = tempPassword,
): Promise<ApiResult> {
  const auth = await authorize(db, authorization);
  if (auth.error) return auth.error;
  const actor = auth.user;
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;

  if (b.action === 'create') return createTenant(db, actor, b, password);
  if (b.action === 'reset-password') return resetPassword(db, actor, b, password);
  return fail(422, 'Acción desconocida.');
}

async function createTenant(
  db: SuperDb,
  actor: { id: string; email: string },
  b: Record<string, unknown>,
  genPassword: () => string,
): Promise<ApiResult> {
  const v = validateNewTenant(b as never);
  if (!v.valid || !v.clean) {
    const [field, error] = Object.entries(v.errors)[0]!;
    return fail(422, error as string, field);
  }
  const { slug, name, plan, aiPlan, ownerEmail } = v.clean;

  if (await db.slugTaken(slug)) return fail(409, 'Esa dirección ya está en uso. Elige otra.', 'slug');

  let tenant: { id: string; createdAt: string };
  try {
    tenant = await db.insertTenant({ slug, name, plan, aiPlan });
  } catch (e) {
    if (e instanceof DbConflict) return fail(409, 'Esa dirección ya está en uso. Elige otra.', 'slug');
    console.error('[super] no se pudo crear la tienda:', e);
    return fail(502, 'No se pudo crear la tienda. Inténtalo de nuevo.');
  }

  // Dueño: si el correo ya tiene cuenta se enlaza; si no, se crea con una contraseña temporal.
  let userId: string | null = null;
  let createdUserId: string | null = null;
  let temp: string | undefined;
  try {
    userId = await db.findUserIdByEmail(ownerEmail);
    if (!userId) {
      temp = genPassword();
      userId = createdUserId = await db.createUser(ownerEmail, temp);
    }
    await db.addOwner(tenant.id, userId);
  } catch (e) {
    console.error('[super] no se pudo asignar el dueño:', e);
    // Se deshace todo: no queda una tienda sin dueño ni un usuario huérfano.
    await db.deleteTenant(tenant.id).catch((x) => console.error('[super] rollback tienda falló:', x));
    if (createdUserId) await db.deleteUser(createdUserId).catch((x) => console.error('[super] rollback usuario falló:', x));
    return fail(502, 'No se pudo crear el usuario dueño. No se creó la tienda; inténtalo de nuevo.');
  }

  await db
    .audit({ actorId: actor.id, actor: actor.email, tenantId: tenant.id, tenantSlug: slug, action: 'tenant.create', detail: { plan, aiPlan, owner: ownerEmail } })
    .catch((x) => console.error('[super] auditoría falló:', x));

  const row: TenantRow = {
    id: tenant.id, slug, name, plan, aiPlan, status: 'active', createdAt: tenant.createdAt, updatedAt: tenant.createdAt,
    ownerEmail, products: 0, orders30d: 0, members: 1,
  };
  return { status: 200, body: { ok: true, tenant: row, owner: { email: ownerEmail, existing: !temp, ...(temp ? { password: temp } : {}) } } };
}

async function resetPassword(
  db: SuperDb,
  actor: { id: string; email: string },
  b: Record<string, unknown>,
  genPassword: () => string,
): Promise<ApiResult> {
  const tenantId = typeof b.tenantId === 'string' && /^[0-9a-f-]{32,36}$/i.test(b.tenantId) ? b.tenantId : null;
  if (!tenantId) return fail(422, 'Tienda no válida.');
  const owner = await db.findOwner(tenantId);
  if (!owner) return fail(404, 'Esa tienda no tiene dueño asignado.');
  const temp = genPassword();
  try {
    await db.setPassword(owner.id, temp);
  } catch (e) {
    console.error('[super] no se pudo restablecer la contraseña:', e);
    return fail(502, 'No se pudo restablecer la contraseña. Inténtalo de nuevo.');
  }
  await db
    .audit({ actorId: actor.id, actor: actor.email, tenantId, tenantSlug: owner.slug, action: 'tenant.password', detail: { owner: owner.email } })
    .catch((x) => console.error('[super] auditoría falló:', x));
  return { status: 200, body: { ok: true, owner: { email: owner.email, password: temp } } };
}
