/**
 * Registro compartido de huellas (SHA-256) de las fotos subidas en esta sesión del panel.
 * Lo usan ImageUploader y PhotoAssist para NO subir dos veces la misma foto,
 * sin importar por cuál de los dos caminos llegue. Se compara contra las fotos
 * ACTUALES del producto: si la foto se quitó, su huella queda libre.
 */
const bySrc = new Map<string, string>(); // src -> huella

export async function fileDigest(file: Blob & { name?: string; lastModified?: number }): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
      return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch {
    /* sin crypto: se usa nombre+tamaño */
  }
  return `${(file.name ?? '').toLowerCase()}::${file.size}::${file.lastModified ?? 0}`;
}

/** Guarda la huella de una foto recién subida. */
export function rememberDigest(src: string, digest: string): void {
  if (src && digest) bySrc.set(src, digest);
}

/** ¿Ya hay entre las fotos actuales una con esta huella? */
export function isDigestInUse(digest: string, current: readonly { src: string }[]): boolean {
  for (const img of current) if (bySrc.get(img.src) === digest) return true;
  return false;
}

/** Limpieza de huellas de fotos que ya no están (evita crecer sin fin). */
export function pruneDigests(current: readonly { src: string }[]): void {
  const keep = new Set(current.map((i) => i.src));
  for (const src of [...bySrc.keys()]) if (!keep.has(src)) bySrc.delete(src);
}

export function resetDigests(): void {
  bySrc.clear();
}
