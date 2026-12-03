/**
 * Imágenes: se reducen y convierten a WebP en el navegador antes de subirlas
 * (menos peso = tienda más rápida y menos Storage).
 */

/** Tamaño final que cabe en `max` x `max` conservando proporción. Nunca agranda. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 0, height: 0 };
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

export const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif'];
export const MAX_INPUT_BYTES = 12 * 1024 * 1024;

export function validateImageFile(file: { type: string; size: number }): string | null {
  if (!ACCEPTED_TYPES.includes(file.type)) return 'Usa una imagen JPG, PNG o WebP.';
  if (file.size > MAX_INPUT_BYTES) return 'La imagen pesa más de 12 MB.';
  return null;
}

/**
 * Solo navegador. Devuelve un Blob WebP de máximo `max` píxeles de lado.
 * Si pesa más de `maxBytes` baja la calidad poco a poco (tu bucket de Supabase rechaza archivos de más de 1 MB).
 */
export async function compressToWebp(file: File | Blob, max = 1600, quality = 0.82, maxBytes = 900 * 1024): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const { width, height } = fitWithin(bitmap.width, bitmap.height, max);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('El navegador no permite procesar imágenes.');
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  let blob: Blob | null = null;
  for (const q of [quality, quality - 0.1, quality - 0.2, quality - 0.3, 0.4]) {
    blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', Math.max(0.3, q)));
    if (!blob) break;
    if (blob.size <= maxBytes) return blob;
  }
  if (!blob) throw new Error('No se pudo convertir la imagen.');
  throw new Error('La imagen sigue siendo muy pesada. Prueba con una más pequeña.');
}

/** Miniatura para las cards y el carrito (≈480 px). */
export const THUMB = { max: 480, quality: 0.75, maxBytes: 120 * 1024 } as const;

// ---------- Nombres de archivo ----------

/**
 * Nombre de archivo para el buscador de imágenes: "Camiseta Básica" + 2 -> "camiseta-basica-2.webp".
 * Solo se renombra al SUBIR la foto (cambiar el nombre del producto después no cambia fotos ya subidas).
 */
export function imageFileName(base: string, n: number, ext = 'webp'): string {
  const slug =
    base
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'foto';
  return `${slug}-${Math.max(1, Math.floor(n))}.${ext}`;
}

// ---------- Imagen para compartir en redes (Open Graph) ----------

/** 1200x630 es la proporción que usan WhatsApp, Facebook, X y LinkedIn; por debajo de 300 KB carga rápido en el chat. */
export const SHARE_IMAGE = { width: 1200, height: 630, maxBytes: 300 * 1024 } as const;

/** Recorte centrado de la foto original para que llene `w x h` sin deformarse. */
export function coverRect(srcW: number, srcH: number, w: number, h: number): { sx: number; sy: number; sw: number; sh: number } {
  if (srcW <= 0 || srcH <= 0 || w <= 0 || h <= 0) return { sx: 0, sy: 0, sw: 0, sh: 0 };
  const target = w / h;
  const current = srcW / srcH;
  const sw = current > target ? Math.round(srcH * target) : srcW;
  const sh = current > target ? srcH : Math.round(srcW / target);
  return { sx: Math.round((srcW - sw) / 2), sy: Math.round((srcH - sh) / 2), sw, sh };
}

/** Solo navegador. JPEG de 1200x630 que baja la calidad hasta pesar menos de 300 KB. */
export async function compressToShareJpeg(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const { width, height, maxBytes } = SHARE_IMAGE;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('El navegador no permite procesar imágenes.');
  ctx.fillStyle = '#ffffff'; // JPEG no tiene transparencia
  ctx.fillRect(0, 0, width, height);
  const r = coverRect(bitmap.width, bitmap.height, width, height);
  ctx.drawImage(bitmap, r.sx, r.sy, r.sw, r.sh, 0, 0, width, height);
  bitmap.close();
  let last: Blob | null = null;
  for (const quality of [0.85, 0.78, 0.7, 0.6, 0.5, 0.4]) {
    const blob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (!blob) throw new Error('No se pudo convertir la imagen.');
    last = blob;
    if (blob.size <= maxBytes) break;
  }
  return last!;
}
