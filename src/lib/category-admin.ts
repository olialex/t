/**
 * CATEGORÍAS (panel) — piezas puras, con tests.
 * Reglas: hasta 2 niveles (categoría y subcategoría), nombres de 2 a 60 letras, sin repetir nombre entre hermanas,
 * y no se puede borrar una categoría que tenga productos o subcategorías (se pide moverlos primero).
 */
import type { Category } from '../types.ts';

export const MAX_CATEGORIES = 200;
export const NAME_MAX = 60;

const key = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

export interface CategoryInput { id?: string; name: string; parentId: string | null }

/** Mensaje para la persona, o null si todo está bien. */
export function validateCategory(input: CategoryInput, all: Category[]): string | null {
  const name = input.name.replace(/\s+/g, ' ').trim();
  if (name.length < 2) return 'Escribe el nombre de la categoría (mínimo 2 letras).';
  if (name.length > NAME_MAX) return `El nombre es muy largo (máximo ${NAME_MAX} letras).`;
  if (!input.id && all.length >= MAX_CATEGORIES) return `Llegaste al máximo de ${MAX_CATEGORIES} categorías.`;
  const parentId = input.parentId || null;
  if (parentId) {
    if (parentId === input.id) return 'Una categoría no puede estar dentro de sí misma.';
    const parent = all.find((c) => c.id === parentId);
    if (!parent) return 'La categoría padre ya no existe.';
    if (parent.parentId) return 'Solo se permiten dos niveles: elige una categoría principal como padre.';
    if (input.id && all.some((c) => c.parentId === input.id)) return 'Esta categoría tiene subcategorías; muévelas antes de meterla dentro de otra.';
  }
  const twin = all.find((c) => c.id !== input.id && (c.parentId ?? null) === parentId && key(c.name) === key(name));
  if (twin) return parentId ? 'Ya hay una subcategoría con ese nombre en esa categoría.' : 'Ya existe una categoría con ese nombre.';
  return null;
}

export interface CategoryNode { category: Category; children: Category[]; own: number; total: number }

/** Árbol de 2 niveles con el número de productos (propios y con subcategorías), en orden alfabético. */
export function categoryTree(all: Category[], counts: ReadonlyMap<string, number>): CategoryNode[] {
  const byName = (a: Category, b: Category) => a.name.localeCompare(b.name, 'es');
  const ids = new Set(all.map((c) => c.id));
  // Una subcategoría cuyo padre no existe se muestra como principal (no se pierde).
  const roots = all.filter((c) => !c.parentId || !ids.has(c.parentId)).sort(byName);
  return roots.map((category) => {
    const children = all.filter((c) => c.parentId === category.id).sort(byName);
    const own = counts.get(category.id) ?? 0;
    return { category, children, own, total: own + children.reduce((n, c) => n + (counts.get(c.id) ?? 0), 0) };
  });
}

export function productCounts(products: { categoryId: string }[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const p of products) m.set(p.categoryId, (m.get(p.categoryId) ?? 0) + 1);
  return m;
}

/** Por qué NO se puede borrar (o null si se puede). */
export function deleteBlockedReason(id: string, all: Category[], counts: ReadonlyMap<string, number>): string | null {
  const kids = all.filter((c) => c.parentId === id).length;
  if (kids) return `Tiene ${kids} subcategoría${kids === 1 ? '' : 's'}. Bórralas o muévelas primero.`;
  const n = counts.get(id) ?? 0;
  if (n) return `Tiene ${n} producto${n === 1 ? '' : 's'}. Muévelos a otra categoría primero.`;
  return null;
}
