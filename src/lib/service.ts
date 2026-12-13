import { PHOTO_LIMITS, UNLIMITED_SCANS, type AiPlan } from './ai/product-photo.ts';
import type { Feature } from '../admin/types.ts';

/**
 * SISTEMA DE SERVICIO — la ÚNICA tabla que describe qué ofrece cada paquete y quién controla cada cosa.
 *
 * Tres CAPAS de control:
 *   - platform: solo el superadmin (diseño base de la web, bibliotecas de fuentes e iconos, planes, límites, tasa oficial).
 *   - brand:    el dueño de la tienda (su marca, contenido y catálogo), según su paquete.
 *   - ops:      el empleado (operación diaria: stock y pedidos).
 *
 * Dos PAQUETES: Esencial (tenants.plan = basic) y Pro (pro; los antiguos «max» cuentan como Pro).
 * IA: Pro la incluye SIN LÍMITE. En Esencial el superadmin puede asignar un complemento (tenants.ai_plan = basic, 100/mes).
 *
 * `enforced` dice qué tan real es cada fila hoy:
 *   'db'    = la interfaz Y la base de datos lo bloquean (no se puede saltar).
 *   'ui'    = solo la interfaz lo bloquea.
 *   'plan'  = propuesta todavía NO aplicada en el código (aparece como «próximamente»).
 */

export type PackageId = 'basic' | 'pro';
export type Layer = 'platform' | 'brand' | 'ops';
export type Enforced = 'db' | 'ui' | 'plan';

export const PACKAGE_IDS: readonly PackageId[] = ['basic', 'pro'];

export const PACKAGES: Record<PackageId, { label: string; short: string }> = {
  basic: { label: 'Esencial', short: 'Para empezar a vender' },
  pro: { label: 'Pro', short: 'Tu marca, tu estilo, IA sin límite' },
};

export const AI_LABEL: Record<AiPlan, string> = { off: 'Sin IA', basic: 'IA básica (100/mes)', pro: 'IA sin límite' };
export const AI_DEFAULT: Record<PackageId, AiPlan> = { basic: 'off', pro: 'pro' };

export type Value = boolean | number | 'ilimitado';

export interface Capability {
  id: string;
  group: 'Tienda' | 'Marca' | 'Diseño' | 'IA' | 'Equipo' | 'Plataforma';
  label: string;
  /** Texto corto para el tooltip. */
  tip: string;
  layer: Layer;
  /** Qué valor tiene en cada paquete (true/false, o un número/«ilimitado» si es un límite). */
  by: Record<PackageId, Value>;
  enforced: Enforced;
  /** Si existe, debe coincidir con RULES de plans.ts (lo comprueba una prueba). */
  feature?: Feature;
}

const yes = { basic: true, pro: true } as const;
const proUp = { basic: false, pro: true } as const;
const no = { basic: false, pro: false } as const;

export const CAPABILITIES: Capability[] = [
  // ---- Tienda (todos los paquetes) ----
  { id: 'catalog', group: 'Tienda', label: 'Catálogo y pedidos por WhatsApp', tip: 'Tus clientes eligen y el pedido te llega a WhatsApp.', layer: 'brand', by: yes, enforced: 'db', feature: 'orders' },
  { id: 'products', group: 'Tienda', label: 'Productos, fotos y variantes', tip: 'Crear y editar productos con colores, tallas y fotos.', layer: 'brand', by: yes, enforced: 'db', feature: 'products_edit' },
  { id: 'inventory', group: 'Tienda', label: 'Inventario y alertas de stock', tip: 'Te avisa antes de que se acabe un producto.', layer: 'ops', by: yes, enforced: 'ui', feature: 'inventory' },
  { id: 'offers', group: 'Tienda', label: 'Ofertas con fecha límite', tip: 'Precio rebajado que termina solo.', layer: 'brand', by: yes, enforced: 'db' },
  { id: 'collections', group: 'Tienda', label: 'Categorías y colecciones', tip: 'Ordena tu catálogo para que se encuentre fácil.', layer: 'brand', by: yes, enforced: 'ui', feature: 'catalog_edit' },
  { id: 'rate', group: 'Tienda', label: 'Precio en bolívares (tasa oficial)', tip: 'La tasa del día la pone la plataforma; tú no tienes que tocarla.', layer: 'platform', by: yes, enforced: 'db' },
  // ---- Marca ----
  { id: 'brand', group: 'Marca', label: 'Nombre, logo, banner y color de acento', tip: 'Lo básico de tu marca.', layer: 'brand', by: yes, enforced: 'db', feature: 'branding' },
  { id: 'hero', group: 'Marca', label: 'Portada con slides', tip: 'Cuántos slides puede tener tu portada.', layer: 'brand', by: { basic: 3, pro: 5 }, enforced: 'ui' },
  { id: 'sections_show', group: 'Marca', label: 'Mostrar u ocultar secciones del inicio', tip: 'Activa o apaga Novedades, Ofertas, Nosotros…', layer: 'brand', by: yes, enforced: 'db' },
  { id: 'seo', group: 'Marca', label: 'Aparecer en Google y al compartir', tip: 'Título, descripción e imagen para buscadores y redes.', layer: 'brand', by: yes, enforced: 'ui', feature: 'settings' },
  // ---- Diseño (lo diseña la plataforma; el dueño solo elige entre lo disponible) ----
  { id: 'design_detail', group: 'Diseño', label: 'Personalización detallada', tip: 'Modo claro/oscuro, fondos, colores, esquinas y diseño de tarjetas.', layer: 'brand', by: proUp, enforced: 'db', feature: 'appearance_detail' },
  { id: 'fonts', group: 'Diseño', label: 'Fuentes de la biblioteca', tip: 'Elige entre las fuentes que sube la plataforma (hasta 2 por página).', layer: 'brand', by: { basic: 0, pro: 2 }, enforced: 'ui' },
  { id: 'sections_order', group: 'Diseño', label: 'Reordenar secciones y menú', tip: 'Decide qué va primero en tu inicio y en el menú.', layer: 'brand', by: proUp, enforced: 'db' },
  { id: 'home_collections', group: 'Diseño', label: 'Elegir colecciones del inicio por temporada', tip: 'Muestra Navidad, Día de las Madres, etc.', layer: 'brand', by: proUp, enforced: 'db' },
  { id: 'merch', group: 'Diseño', label: 'Orden de productos en colecciones', tip: 'Fijar o bajar productos en una colección.', layer: 'brand', by: yes, enforced: 'ui' },
  // ---- IA ----
  { id: 'ai_store', group: 'IA', label: 'Asistente para tus clientes', tip: 'Un chat en tu tienda que responde dudas y recomienda productos.', layer: 'brand', by: proUp, enforced: 'db', feature: 'assistant' },
  { id: 'ai_photo', group: 'IA', label: 'Fichas de producto desde fotos', tip: 'Sube fotos y la IA redacta nombre, descripción y datos. Sin límite en Pro.', layer: 'brand', by: proUp, enforced: 'ui', feature: 'photo_ai' },
  // ---- Equipo ----
  { id: 'staff', group: 'Equipo', label: 'Empleados con acceso', tip: 'Personas que pueden gestionar stock y pedidos.', layer: 'brand', by: { basic: 1, pro: 3 }, enforced: 'plan', feature: 'team' },
  { id: 'products_limit', group: 'Equipo', label: 'Productos publicados', tip: 'Máximo de productos activos.', layer: 'brand', by: { basic: 50, pro: 'ilimitado' }, enforced: 'plan' },
  // ---- Plataforma (solo superadmin; el dueño nunca lo ve) ----
  { id: 'design_base', group: 'Plataforma', label: 'Diseño base de la web (plantillas, secciones, tarjetas)', tip: 'Lo diseña y mantiene el superadmin para todas las tiendas.', layer: 'platform', by: no, enforced: 'db' },
  { id: 'font_library', group: 'Plataforma', label: 'Biblioteca de fuentes e iconos', tip: 'Solo el superadmin sube fuentes e iconos.', layer: 'platform', by: no, enforced: 'db' },
  { id: 'plans_admin', group: 'Plataforma', label: 'Asignar plan, IA y estado de cada tienda', tip: 'Solo el superadmin cambia el plan o suspende una tienda.', layer: 'platform', by: no, enforced: 'db' },
];

export const GROUPS = ['Tienda', 'Marca', 'Diseño', 'IA', 'Equipo', 'Plataforma'] as const;

export const LAYER_LABEL: Record<Layer, string> = { platform: 'Superadmin', brand: 'Dueño', ops: 'Empleado' };

/** Paquete a partir del valor de tenants.plan (cualquier otro valor se trata como Esencial). */
export function packageOf(dbPlan: unknown): PackageId {
  return dbPlan === 'pro' || dbPlan === 'max' ? 'pro' : 'basic';
}

export function valueFor(cap: Capability, pkg: PackageId): Value {
  return cap.by[pkg];
}

export function isIncluded(cap: Capability, pkg: PackageId): boolean {
  const v = cap.by[pkg];
  return v === true || v === 'ilimitado' || (typeof v === 'number' && v > 0);
}

export function formatValue(v: Value): string {
  if (v === true) return 'Incluido';
  if (v === false || v === 0) return '—';
  return v === 'ilimitado' ? 'Ilimitado' : String(v);
}

/** Primer paquete que incluye la función (para decir «disponible desde Pro»). */
export function minPackage(cap: Capability): PackageId | null {
  return PACKAGE_IDS.find((p) => isIncluded(cap, p)) ?? null;
}

/** Cupo mensual de la IA de fichas (null = sin límite). */
export function aiQuota(ai: AiPlan): number | null {
  const n = PHOTO_LIMITS[ai]?.scans ?? 0;
  return n >= UNLIMITED_SCANS ? null : n;
}

/** Funciones que el dueño ve en su panel (se excluye lo que es solo del superadmin). */
export const OWNER_CAPABILITIES = CAPABILITIES.filter((c) => c.group !== 'Plataforma');
