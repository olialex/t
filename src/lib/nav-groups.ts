import type { TabId } from './plans.ts';

/**
 * MENÚ LATERAL DEL PANEL (estilo Discord)
 * - «Fijas»: lo que se usa todos los días, siempre a la vista.
 * - Grupos: etiquetas que se despliegan; al abrir una, la anterior se cierra.
 * En móvil la barra de abajo muestra todo seguido (los grupos solo existen en escritorio).
 */
export const PINNED: readonly TabId[] = ['dashboard', 'pedidos', 'productos'];

export const GROUPS: readonly { id: string; label: string; icon: string; tabs: readonly TabId[] }[] = [
  { id: 'catalogo', label: 'Catálogo', icon: 'folder', tabs: ['categorias', 'colecciones', 'inventario'] },
  { id: 'tienda', label: 'Mi tienda', icon: 'sparkles', tabs: ['apariencia', 'asistente'] },
  { id: 'cuenta', label: 'Cuenta', icon: 'gear', tabs: ['equipo', 'ajustes'] },
];

export interface NavGroup<T extends { id: string }> { id: string; label: string; icon: string; items: T[] }

/** Separa las pestañas visibles en fijas y grupos (sin grupos vacíos). Una pestaña nueva sin grupo va a «Cuenta». */
export function groupTabs<T extends { id: string }>(tabs: readonly T[]): { pinned: T[]; groups: NavGroup<T>[] } {
  const pinned = PINNED.map((id) => tabs.find((t) => t.id === id)).filter((t): t is T => !!t);
  const known = new Set<string>([...PINNED, ...GROUPS.flatMap((g) => g.tabs)]);
  const groups = GROUPS.map((g) => ({
    id: g.id, label: g.label, icon: g.icon,
    items: [
      ...g.tabs.map((id) => tabs.find((t) => t.id === id)).filter((t): t is T => !!t),
      ...(g.id === 'cuenta' ? tabs.filter((t) => !known.has(t.id)) : []),
    ],
  })).filter((g) => g.items.length > 0);
  return { pinned, groups };
}

/** Grupo al que pertenece una pestaña (null si es de las fijas). */
export function groupOf(tabId: string): string | null {
  const g = GROUPS.find((x) => (x.tabs as readonly string[]).includes(tabId));
  if (g) return g.id;
  return (PINNED as readonly string[]).includes(tabId) ? null : 'cuenta';
}

/** Abrir un grupo cierra el anterior; pulsar el abierto lo cierra. */
export const toggleGroup = (open: string | null, id: string): string | null => (open === id ? null : id);
