import { deepClone } from './clone.ts';
import { normalizeMerchandising } from './merchandising.ts';
import type { Feature, Plan, Role, Session, EditableConfig } from '../admin/types.ts';
import type { StoreConfig } from '../types.ts';

/**
 * PLANES Y PERMISOS
 * Una sola tabla decide qué puede hacer cada rol en cada plan.
 *   - Esencial (basic): branding (logo, nombre, hero, banner, color de acento), productos, pedidos y ajustes.
 *   - Pro/Max (premium): todo lo del Esencial + personalización detallada + asistente de IA.
 * El superadmin (tú) puede todo, sin importar el plan.
 *
 * ⚠️ Esto controla la interfaz. La seguridad real debe estar también en la base de datos
 * (ver supabase/panel.sql): nadie debe poder saltarse el plan editando peticiones a mano.
 */

interface Rule {
  plans: Plan[];
  roles: Role[];
}

const ALL: Plan[] = ['basic', 'premium'];
const OWNER: Role[] = ['superadmin', 'owner'];
const EVERYONE: Role[] = ['superadmin', 'owner', 'staff'];

export const RULES: Record<Feature, Rule> = {
  dashboard: { plans: ALL, roles: OWNER },
  products: { plans: ALL, roles: EVERYONE },
  products_edit: { plans: ALL, roles: OWNER },
  inventory: { plans: ALL, roles: EVERYONE },
  orders: { plans: ALL, roles: EVERYONE },
  branding: { plans: ALL, roles: OWNER },
  appearance_detail: { plans: ['premium'], roles: OWNER },
  catalog_edit: { plans: ALL, roles: OWNER },
  team: { plans: ALL, roles: OWNER },
  photo_ai: { plans: ['premium'], roles: OWNER },
  settings: { plans: ALL, roles: OWNER },
  assistant: { plans: ['premium'], roles: OWNER },
};

export const PLAN_LABEL: Record<Plan, string> = { basic: 'Esencial', premium: 'Pro' };

export const PLAN_FEATURES: Record<Plan, string[]> = {
  basic: [
    'Gestión de productos y stock en tiempo real',
    'Pedidos por WhatsApp',
    'Branding: logo, hero, banner y color de acento',
    'Páginas propias de catálogo, categorías, colecciones y productos',
    'Novedades y Ofertas automáticas en el inicio (se pueden ocultar)',
  ],
  premium: [
    'Todo lo del plan Esencial',
    'Personalización detallada (modo claro/oscuro, fondos, colores, 2 fuentes por página y 2 diseños de cards)',
    'Elegir qué colecciones mostrar en el inicio según la temporada',
    'Asistente de IA para tus clientes',
  ],
};

export type Access =
  | { allowed: true }
  | { allowed: false; reason: 'role' | 'plan' };

export function access(session: Pick<Session, 'role'>, plan: Plan, feature: Feature): Access {
  if (session.role === 'superadmin') return { allowed: true };
  const rule = RULES[feature];
  if (!rule.roles.includes(session.role)) return { allowed: false, reason: 'role' };
  if (!rule.plans.includes(plan)) return { allowed: false, reason: 'plan' };
  return { allowed: true };
}

export function can(session: Pick<Session, 'role'>, plan: Plan, feature: Feature): boolean {
  return access(session, plan, feature).allowed;
}

// ---------- Pestañas del panel ----------

export type TabId = 'dashboard' | 'productos' | 'inventario' | 'pedidos' | 'colecciones' | 'categorias' | 'apariencia' | 'ajustes' | 'asistente' | 'equipo';

export const TABS: { id: TabId; label: string; icon: string; feature: Feature }[] = [
  { id: 'dashboard', label: 'Resumen', icon: 'chart', feature: 'dashboard' },
  { id: 'productos', label: 'Productos', icon: 'tag', feature: 'products' },
  { id: 'inventario', label: 'Inventario', icon: 'box', feature: 'inventory' },
  { id: 'categorias', label: 'Categorías', icon: 'folder', feature: 'catalog_edit' },
  { id: 'colecciones', label: 'Colecciones', icon: 'tag', feature: 'catalog_edit' },
  { id: 'pedidos', label: 'Pedidos', icon: 'bag', feature: 'orders' },
  { id: 'apariencia', label: 'Apariencia', icon: 'sparkles', feature: 'branding' },
  { id: 'asistente', label: 'Asistente', icon: 'chat', feature: 'assistant' },
  { id: 'equipo', label: 'Equipo', icon: 'users', feature: 'team' },
  { id: 'ajustes', label: 'Ajustes', icon: 'gear', feature: 'settings' },
];

/**
 * Pestañas que se muestran: SOLO las que el rol y el plan permiten. Lo que no está incluido no aparece
 * (sin candados ni avisos), así el panel no se llena de cosas que la persona no puede usar.
 */
export function visibleTabs(session: Pick<Session, 'role'>, plan: Plan) {
  return TABS.map((tab) => ({ ...tab, access: access(session, plan, tab.feature) })).filter((tab) => tab.access.allowed);
}

export function defaultTab(session: Pick<Session, 'role'>, plan: Plan): TabId {
  return visibleTabs(session, plan).find((t) => t.access.allowed)?.id ?? 'pedidos';
}

export const SIDEBAR_PRIMARY_IDS: readonly TabId[] = ['dashboard', 'productos', 'pedidos'];

export interface SidebarGroupDef {
  id: 'catalogo' | 'gestion';
  label: string;
  icon: string;
  tabIds: readonly TabId[];
}

export const SIDEBAR_GROUPS: readonly SidebarGroupDef[] = [
  { id: 'catalogo', label: 'Catálogo y tienda', icon: 'sparkles', tabIds: ['inventario', 'colecciones', 'apariencia', 'asistente'] },
  { id: 'gestion', label: 'Gestión y ajustes', icon: 'gear', tabIds: ['equipo', 'ajustes'] },
];

export function partitionSidebarTabs<T extends { id: TabId }>(tabs: readonly T[]) {
  const byId = new Map(tabs.map((t) => [t.id, t]));
  const primary = SIDEBAR_PRIMARY_IDS.map((id) => byId.get(id)).filter((t): t is T => !!t);
  const groups = SIDEBAR_GROUPS.map((g) => ({
    id: g.id,
    label: g.label,
    icon: g.icon,
    tabs: g.tabIds.map((id) => byId.get(id)).filter((t): t is T => !!t),
  })).filter((g) => g.tabs.length > 0);
  return { primary, groups };
}

export const MOBILE_PINNED_TAB_IDS: readonly TabId[] = ['dashboard', 'productos', 'pedidos', 'asistente'];

/**
 * Separa las pestañas visibles entre barra inferior móvil (máximo 4 accesos directos)
 * y cajón ("Menú") para el resto de opciones, evitando saturar pantallas estrechas.
 */
export function partitionMobileTabs<T extends { id: TabId }>(
  tabs: readonly T[],
  pinnedIds: readonly TabId[] = MOBILE_PINNED_TAB_IDS,
): { primary: T[]; drawer: T[] } {
  const pinnedSet = new Set(pinnedIds);
  const primary = tabs.filter((t) => pinnedSet.has(t.id)).slice(0, 4);
  const primaryIds = new Set(primary.map((t) => t.id));
  const drawer = tabs.filter((t) => !primaryIds.has(t.id));
  return { primary, drawer };
}

// ---------- Qué partes de la configuración toca cada función ----------

type Config = EditableConfig | StoreConfig;

const SECTION_ORDER = ['hero', 'banner', 'categories', 'collections', 'catalog', 'highlights', 'testimonials', 'about'] as const;

/**
 * Plan básico: puede mostrar u ocultar secciones, pero NO cambiar su orden.
 * Se parte del orden actual, se quitan las ocultadas y las nuevas entran en su lugar habitual.
 */
export function mergeSectionVisibility<K extends string>(prev: K[], next: K[]): K[] {
  const visible = new Set(next);
  const out = prev.filter((k) => visible.has(k));
  const order = SECTION_ORDER as readonly string[];
  for (const key of next) {
    if (out.includes(key)) continue;
    const at = out.findIndex((k) => order.indexOf(k) > order.indexOf(key));
    if (at === -1) out.push(key);
    else out.splice(at, 0, key);
  }
  return out;
}

/**
 * Devuelve la configuración resultante de aplicar los cambios de `next` sobre `prev`,
 * pero SOLO en las partes que el usuario puede editar con su rol y plan. El resto se conserva.
 * Así un plan básico nunca guarda cambios de premium aunque alguien manipule la interfaz.
 */
export function sanitizeConfig<T extends Config>(
  next: T,
  prev: T,
  session: Pick<Session, 'role'>,
  plan: Plan,
): T {
  const out = deepClone(prev) as T;
  const take = <K extends keyof T>(key: K) => {
    out[key] = deepClone(next[key]);
  };

  if (can(session, plan, 'branding')) {
    take('name');
    take('tagline');
    take('logo');
    take('banner');
    take('categoryVisuals'); // foto o icono de cada categoría (lo puede cambiar cualquier plan)
    const nextHero = deepClone(next.hero);
    const prevSlides = Array.isArray(prev.hero?.slides) ? prev.hero.slides : [];
    const fallbackStyle = prev.hero?.layout === 'split' ? 'split' : 'editorial';
    if (Array.isArray(nextHero.slides)) {
      nextHero.slides = nextHero.slides.slice(0, 5).map((s, i) => {
        const prevSlide = prevSlides[i];
        return {
          ...s,
          style: prevSlide?.style ?? fallbackStyle,
          ...(prevSlide?.tone !== undefined ? { tone: prevSlide.tone } : { tone: 'auto' }),
          ...(prevSlide?.bgColor ? { bgColor: prevSlide.bgColor } : { bgColor: undefined }),
        };
      });
    }
    out.hero = { ...out.hero, ...nextHero, layout: out.hero.layout };
    out.theme = { ...out.theme, accent: next.theme.accent };
    // Básico: puede ocultar (o volver a mostrar) Novedades y Ofertas, pero no elegir otras colecciones.
    out.home = { ...out.home, news: !!next.home?.news, offers: !!next.home?.offers };
    out.sections = mergeSectionVisibility(out.sections, next.sections) as typeof out.sections;
  }

  if (can(session, plan, 'appearance_detail')) {
    out.theme = deepClone(next.theme);
    out.hero = deepClone(next.hero);
    take('sections');
    take('nav');
    take('about');
    take('highlights');
    take('testimonials');
    take('catalog');
    take('footer');
    out.home = deepClone(next.home);
  }

  if (can(session, plan, 'settings')) {
    take('money');
    take('checkout');
    take('seo');
    take('pagesSeo');
    take('inventory');
  }

  if (can(session, plan, 'settings') || can(session, plan, 'catalog_edit')) {
    out.merchandising = normalizeMerchandising(next.merchandising);
  }

  if (can(session, plan, 'assistant')) take('assistant');

  return out;
}
