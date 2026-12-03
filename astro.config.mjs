// @ts-check
import { defineConfig } from 'astro/config';
import svelte from '@astrojs/svelte';
import cloudflare from '@astrojs/cloudflare';

// SSR (output "server") porque cada petición debe saber de qué comercio (tenant) es.
// Si solo quieres probar el demo sin servidor, puedes quitar `adapter` y poner output: 'static'.
export default defineConfig({
  output: 'server',
  // platformProxy: en `pnpm dev` lee los secretos del archivo .dev.vars, igual que Cloudflare en producción.
  adapter: cloudflare({ platformProxy: { enabled: true } }),
  integrations: [svelte()],
});
