/**
 * Panel simple (primera versión comercial).
 * Oculta lo avanzado para que el cliente solo vea lo esencial.
 * Para volver a mostrar algo, cambia su valor a `true`. No se borra nada: los datos
 * ya guardados se conservan y la tienda sigue usando sus valores automáticos.
 */
export const PANEL_ADVANCED = {
  /** Propiedades (ficha técnica) en cada producto. */
  productSpecs: false,
  /** «Google y redes (SEO)» dentro de cada producto. */
  productSeo: false,
  /** «Google y redes (SEO)» de inicio, catálogo y colecciones, en Ajustes. */
  siteSeo: false,
  /** «Orden» de la tienda (destacados, orden del catálogo…), en Ajustes. */
  merchandising: false,
} as const;

/** Secciones del índice de Ajustes que dependen de una función avanzada. */
export function visibleSettingsSections<T extends readonly (readonly [string, string])[]>(sections: T): T[number][] {
  const hidden = new Set<string>();
  if (!PANEL_ADVANCED.merchandising) hidden.add('merchandising');
  if (!PANEL_ADVANCED.siteSeo) hidden.add('s-seo');
  return sections.filter(([id]) => !hidden.has(id));
}
