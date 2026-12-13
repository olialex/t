/**
 * Registro compartido de huellas (SHA-256) de las fotos subidas en esta sesión del panel.
 * Lo usan ImageUploader y PhotoAssist para NO subir dos veces la misma foto,
 * sin importar por cuál de los dos caminos llegue. Se compara contra las fotos
 * ACTUALES del producto: si la foto se quitó, su huella queda libre.
 */
const bySrc = new Map<string, string>(); // src -> huella
const byDigest = new Map<string, { src: string; thumb?: string }>(); // huella -> foto ya subida
const KEY = 'listo:foto-huellas';
let loaded = false;

function load(): void {
  if (loaded) return;
  loaded = true;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    for (const [d, v] of Object.entries(JSON.parse(raw ?? '{}') as Record<string, { src: string; thumb?: string }>)) {
      if (v?.src) { byDigest.set(d, v); bySrc.set(v.src, d); }
    }
  } catch { /* sin almacenamiento: solo vale durante esta sesión */ }
}

function save(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const last = [...byDigest.entries()].slice(-200); // las más recientes
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(last)));
  } catch { /* ignorar */ }
}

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
export function rememberDigest(src: string, digest: string, thumb?: string): void {
  load();
  if (!src || !digest) return;
  bySrc.set(src, digest);
  byDigest.delete(digest); // reinsertar = pasa a ser la más reciente
  byDigest.set(digest, { src, ...(thumb ? { thumb } : {}) });
  save();
}

/** Si esta misma foto ya se subió antes (aunque sea en otra sesión), devuelve su URL para reutilizarla en vez de subirla otra vez. */
export function findUploaded(digest: string): { src: string; thumb?: string } | undefined {
  load();
  return byDigest.get(digest);
}

/** ¿Ya hay entre las fotos actuales una con esta huella? */
export function isDigestInUse(digest: string, current: readonly { src: string }[]): boolean {
  load();
  for (const img of current) if (bySrc.get(img.src) === digest) return true;
  return false;
}

/** Limpieza de huellas de fotos que ya no están (evita crecer sin fin). */
export function pruneDigests(current: readonly { src: string }[]): void {
  const keep = new Set(current.map((i) => i.src));
  for (const src of [...bySrc.keys()]) if (!keep.has(src)) bySrc.delete(src);
}

export function resetDigests(): void {
  loaded = true;
  bySrc.clear();
  byDigest.clear();
  try { if (typeof localStorage !== 'undefined') localStorage.removeItem(KEY); } catch { /* ignorar */ }
}

/** Quita de una lista las fotos repetidas (misma huella) y deja la primera. Las que no conocemos se conservan. */
export function dedupeByDigest<T extends { src: string }>(list: readonly T[]): T[] {
  load();
  const seen = new Set<string>();
  return list.filter((img) => {
    const d = bySrc.get(img.src);
    if (!d) return true;
    if (seen.has(d)) return false;
    seen.add(d);
    return true;
  });
}

/**
 * Reserva una foto de forma INSTANTÁNEA (sin await) por nombre+tamaño+fecha.
 * Si el navegador dispara dos veces el mismo evento, la segunda llamada llega mientras la primera
 * aún calcula su huella y así se descarta; con solo la huella (que es asíncrona) las dos pasaban.
 */
const claimed = new Map<string, number>();
export function claimFile(f: { name?: string; size: number; lastModified?: number }, ttlMs = 15000): boolean {
  const k = `${f.name ?? ''}|${f.size}|${f.lastModified ?? 0}`;
  const now = Date.now();
  for (const [key, t] of claimed) if (now - t > ttlMs) claimed.delete(key);
  if (claimed.has(k)) return false;
  claimed.set(k, now);
  return true;
}
export function releaseFile(f: { name?: string; size: number; lastModified?: number }): void {
  claimed.delete(`${f.name ?? ''}|${f.size}|${f.lastModified ?? 0}`);
}
