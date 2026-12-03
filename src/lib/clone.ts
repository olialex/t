/**
 * Copia profunda que NO falla con objetos de Svelte ($state es un Proxy y structuredClone lanza DataCloneError con ellos).
 * Primero intenta structuredClone; si no puede, usa JSON (los datos del panel son JSON puro).
 */
export function deepClone<T>(value: T): T {
  try {
    return structuredClone(value);
  } catch {
    return JSON.parse(JSON.stringify(value)) as T;
  }
}
