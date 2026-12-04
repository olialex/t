import { escapeHtml } from './format.ts';
import { readEnv } from './env.ts';

/** Respuesta 404 sencilla para tiendas o páginas que no existen. */
export function notFoundResponse(message = 'No encontramos lo que buscas.'): Response {
  const safe = escapeHtml(message);
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>No encontrado</title><style>body{font:16px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:100dvh;margin:0;padding:24px;text-align:center;color:#18181b}a{color:#4f46e5}</style></head><body><main><h1>404</h1><p>${safe}</p><p><a href="/">Volver al inicio</a></p></main></body></html>`;
  return new Response(html, { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } });
}

/** Dirección pública del sitio (para canonical, Open Graph y sitemap): PUBLIC_SITE_URL o el origen de la petición. */
export function siteOrigin(requestUrl: URL): string {
  const configured = readEnv('PUBLIC_SITE_URL');
  return (configured || requestUrl.origin).replace(/\/+$/, '');
}
