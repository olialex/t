/**
 * Lectura unificada de variables de entorno para Astro SSR (Node y edge), cliente Vite y pruebas.
 * Orden de prioridad en servidor: `locals.runtime.env` -> `process.env` -> `import.meta.env`.
 * En navegador `process` no existe, así que se accede con guarda segura.
 */

export type EnvRecord = Record<string, string | undefined>;

function nodeProcessEnv(): EnvRecord | undefined {
  if (typeof process === 'undefined' || !process.env) return undefined;
  return process.env as EnvRecord;
}

function viteImportMetaEnv(): EnvRecord | undefined {
  return (import.meta as unknown as { env?: EnvRecord }).env;
}

function runtimeEnv(locals?: unknown): EnvRecord | undefined {
  return (locals as { runtime?: { env?: EnvRecord } } | undefined)?.runtime?.env;
}

/** Lee una variable de entorno por nombre (devuelve undefined si está vacía). */
export function readEnv(name: string, locals?: unknown): string | undefined {
  const fromRuntime = runtimeEnv(locals)?.[name];
  if (fromRuntime !== undefined && fromRuntime !== '') return fromRuntime;
  const fromProcess = nodeProcessEnv()?.[name];
  if (fromProcess !== undefined && fromProcess !== '') return fromProcess;
  const fromMeta = viteImportMetaEnv()?.[name];
  return fromMeta !== undefined && fromMeta !== '' ? fromMeta : undefined;
}

/** Combina las variables disponibles en un objeto plano (para rutas SSR / API). */
export function allEnv(locals?: unknown): EnvRecord {
  return {
    ...(viteImportMetaEnv() ?? {}),
    ...(nodeProcessEnv() ?? {}),
    ...(runtimeEnv(locals) ?? {}),
  };
}
