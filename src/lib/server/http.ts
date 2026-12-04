/**
 * Utilidades HTTP compartidas para los endpoints `/api/*`.
 * Evita duplicar lectura segura de JSON y respuestas JSON con `no-store`.
 */

export function apiJson(data: unknown, status = 200, noStore = true): Response {
  const headers: Record<string, string> = { 'content-type': 'application/json; charset=utf-8' };
  if (noStore) headers['cache-control'] = 'no-store';
  return new Response(JSON.stringify(data), { status, headers });
}

export async function readJsonBody(
  request: Request,
  opts: { requireJsonContentType?: boolean } = {},
): Promise<{ ok: true; data: unknown } | { ok: false; response: Response }> {
  if (opts.requireJsonContentType) {
    const contentType = request.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return { ok: false, response: apiJson({ ok: false, error: 'Formato no válido.' }, 415) };
    }
  }
  try {
    return { ok: true, data: await request.json() };
  } catch {
    return { ok: false, response: apiJson({ ok: false, error: 'JSON inválido.' }, 400) };
  }
}
