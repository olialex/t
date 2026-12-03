/**
 * COLA DE CAMBIOS EN SEGUNDO PLANO ("outbox")
 *
 * Idea en simple:
 *   1) El usuario hace un cambio -> se guarda AQUÍ (en una cola) y la pantalla lo muestra al instante.
 *   2) La cola lo envía al servidor en segundo plano, sin bloquear ni redibujar la pantalla.
 *   3) Si no hay internet, los cambios esperan (y sobreviven a recargar la página) y se envían al volver.
 *   4) Si el servidor RECHAZA un cambio (permiso, dato inválido), se descarta de la cola y se avisa:
 *      como la pantalla = datos del servidor + cola, al sacarlo de la cola la fila vuelve sola a su valor real,
 *      sin tocar los demás cambios del usuario.
 *
 * Reglas importantes:
 *   - Misma "key" (p. ej. product:123) = siempre en orden y de una en una.
 *   - Distinta key = en paralelo (hasta `concurrency`).
 *   - Los cambios seguidos sobre la misma key se funden en uno (merge): 10 clics de "+1 stock" = 1 petición.
 *   - Un cambio que ya está viajando al servidor nunca se funde ni se borra.
 *
 * Este archivo no conoce Svelte ni Supabase: es TypeScript puro y se prueba con tests.
 */

export interface QueuedAction<P = any> {
  id: string;
  /** Tipo de cambio: 'product.patch', 'order.status', 'tenant.update'… */
  kind: string;
  /** A qué "cosa" afecta: product:<id>. Las acciones con la misma key van en orden. */
  key: string;
  payload: P;
  /** Cuándo lo hizo el usuario (ms). Sirve para mostrar "editado hace…" de forma estable. */
  at: number;
  /** Intentos fallidos por falta de conexión. */
  tries: number;
}

export type NewAction<P = any> = Pick<QueuedAction<P>, 'kind' | 'key' | 'payload'>;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

/** retry = problema temporal (sin internet), se reintenta · drop = el servidor dijo que no, se descarta. */
export type Verdict = 'retry' | 'drop';

export type SyncState = 'idle' | 'saving' | 'retrying' | 'offline';

export interface OutboxSnapshot {
  /** Cambios pendientes (incluye el que está viajando ahora). */
  actions: QueuedAction[];
  state: SyncState;
}

export interface OutboxOptions {
  /** Envía UNA acción al servidor. Debe lanzar un error si falla. Al terminar bien, la cola la quita. */
  run(action: QueuedAction): Promise<void>;
  classify?(error: unknown, action: QueuedAction): Verdict;
  /**
   * Funde `next` con `prev` (la última acción pendiente con la misma key que NO está viajando).
   * Devuelve: la acción fundida (reemplaza a prev) · null (se anulan entre sí) · undefined (no se funden).
   */
  merge?(prev: QueuedAction, next: QueuedAction): QueuedAction | null | undefined;
  /** Se llama cuando el servidor rechaza una acción y se descarta. */
  onDrop?(action: QueuedAction, error: unknown): void;
  storage?: StorageLike;
  storageKey?: string;
  /** Espera antes de enviar, para juntar cambios seguidos. Por defecto 350 ms. */
  debounceMs?: number;
  concurrency?: number;
  /** Esperas entre reintentos (ms). Se repite la última. */
  backoff?: number[];
  now?(): number;
  schedule?(fn: () => void, ms: number): () => void;
  uid?(): string;
}

const defaultSchedule = (fn: () => void, ms: number) => {
  const t: any = setTimeout(fn, ms);
  t?.unref?.(); // en Node no mantiene el proceso vivo (pruebas)
  return () => clearTimeout(t);
};

let counter = 0;
const defaultUid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `a-${Date.now().toString(36)}-${(counter += 1)}`;

export class Outbox {
  private actions: QueuedAction[] = [];
  private inflight = new Set<string>();
  private nextTry = new Map<string, number>();
  private listeners = new Set<(s: OutboxSnapshot) => void>();
  private online = true;
  private running: Promise<void> | null = null;
  private cancelTimer: (() => void) | null = null;
  private disposed = false;

  private readonly debounceMs: number;
  private readonly concurrency: number;
  private readonly backoff: number[];
  private readonly now: () => number;
  private readonly schedule: (fn: () => void, ms: number) => () => void;
  private readonly uid: () => string;

  private readonly o: OutboxOptions;

  constructor(options: OutboxOptions) {
    this.o = options;
    const o = options;
    this.debounceMs = o.debounceMs ?? 350;
    this.concurrency = Math.max(1, o.concurrency ?? 3);
    this.backoff = o.backoff?.length ? o.backoff : [1500, 4000, 10000, 30000];
    this.now = o.now ?? Date.now;
    this.schedule = o.schedule ?? defaultSchedule;
    this.uid = o.uid ?? defaultUid;
    this.restore();
  }

  // ---------- Lectura ----------

  /** Cambios pendientes (copia). */
  get pending(): QueuedAction[] {
    return [...this.actions];
  }

  snapshot(): OutboxSnapshot {
    let state: SyncState = 'idle';
    if (this.actions.length > 0) {
      if (!this.online) state = 'offline';
      else if (this.actions.some((a) => a.tries > 0 && !this.inflight.has(a.id))) state = 'retrying';
      else state = 'saving';
    }
    return { actions: [...this.actions], state };
  }

  /** Compatible con los stores de Svelte ($outbox). */
  subscribe(cb: (s: OutboxSnapshot) => void): () => void {
    this.listeners.add(cb);
    cb(this.snapshot());
    return () => {
      this.listeners.delete(cb);
    };
  }

  // ---------- Escritura ----------

  enqueue(n: NewAction): QueuedAction {
    const next: QueuedAction = { id: this.uid(), kind: n.kind, key: n.key, payload: n.payload, at: this.now(), tries: 0 };
    let result = next;
    // Última acción con la misma key: si no está viajando, se intenta fundir con ella.
    let i = this.actions.length - 1;
    while (i >= 0 && this.actions[i]!.key !== n.key) i -= 1;
    const prev = i >= 0 ? this.actions[i]! : undefined;
    if (prev && !this.inflight.has(prev.id) && this.o.merge) {
      const merged = this.o.merge(prev, next);
      if (merged === null) {
        this.actions.splice(i, 1);
        this.nextTry.delete(prev.id);
        this.afterChange(false);
        return next;
      }
      if (merged) {
        result = { ...merged, id: prev.id, tries: 0 };
        this.actions[i] = result;
        this.nextTry.delete(prev.id);
        this.afterChange(true);
        return result;
      }
    }
    this.actions.push(next);
    this.afterChange(true);
    return result;
  }

  /** Avisa si hay internet o no. Al volver, envía todo enseguida. */
  setOnline(value: boolean): void {
    if (this.online === value) return;
    this.online = value;
    this.emit();
    if (value) {
      this.nextTry.clear();
      this.armTimer(0);
    }
  }

  /** Envía ya lo pendiente (sin esperar el debounce) y espera a que termine la ronda. */
  async flush(retryNow = false): Promise<void> {
    if (retryNow) this.nextTry.clear();
    this.cancelPending();
    await this.pump();
  }

  /** Detiene temporizadores (la cola guardada en storage se conserva). */
  dispose(): void {
    this.disposed = true;
    this.cancelPending();
    this.listeners.clear();
  }

  /** Vacía la cola y también lo guardado. */
  clear(): void {
    this.actions = [];
    this.inflight.clear();
    this.nextTry.clear();
    this.cancelPending();
    this.persist();
    this.emit();
  }

  // ---------- Interno ----------

  private afterChange(schedulePump: boolean) {
    this.persist();
    this.emit();
    if (schedulePump) this.armTimer(this.debounceMs);
  }

  private emit() {
    if (this.disposed) return;
    const snap = this.snapshot();
    for (const l of [...this.listeners]) l(snap);
  }

  private cancelPending() {
    this.cancelTimer?.();
    this.cancelTimer = null;
  }

  private armTimer(ms: number) {
    if (this.disposed) return;
    this.cancelPending();
    this.cancelTimer = this.schedule(() => {
      this.cancelTimer = null;
      void this.pump();
    }, ms);
  }

  private pump(): Promise<void> {
    if (this.running) return this.running;
    this.running = this.loop().finally(() => {
      this.running = null;
      this.emit();
      this.armRetry();
    });
    return this.running;
  }

  private async loop() {
    for (;;) {
      if (!this.online || this.disposed) return;
      const batch = this.pickReady();
      if (batch.length === 0) return;
      this.emit();
      await Promise.all(batch.map((a) => this.runOne(a)));
    }
  }

  /** Acciones listas: la primera de cada key (para respetar el orden), sin pasar de `concurrency`. */
  private pickReady(): QueuedAction[] {
    const now = this.now();
    const seen = new Set<string>();
    const batch: QueuedAction[] = [];
    for (const a of this.actions) {
      if (seen.has(a.key)) continue;
      seen.add(a.key);
      if ((this.nextTry.get(a.id) ?? 0) > now) continue;
      batch.push(a);
      if (batch.length >= this.concurrency) break;
    }
    return batch;
  }

  private async runOne(a: QueuedAction) {
    this.inflight.add(a.id);
    try {
      await this.o.run(a);
      this.remove(a.id);
    } catch (error) {
      const verdict = this.o.classify ? this.o.classify(error, a) : 'retry';
      if (verdict === 'drop') {
        this.remove(a.id);
        this.o.onDrop?.(a, error);
      } else {
        a.tries += 1;
        const wait = this.backoff[Math.min(a.tries - 1, this.backoff.length - 1)]!;
        this.nextTry.set(a.id, this.now() + wait);
      }
    } finally {
      this.inflight.delete(a.id);
      this.persist();
      this.emit();
    }
  }

  private remove(id: string) {
    this.actions = this.actions.filter((x) => x.id !== id);
    this.nextTry.delete(id);
  }

  /** Si quedaron acciones esperando un reintento, programa el siguiente intento. */
  private armRetry() {
    if (this.disposed || !this.online || this.actions.length === 0) return;
    const now = this.now();
    let soonest = Infinity;
    for (const a of this.actions) {
      const t = this.nextTry.get(a.id);
      if (t !== undefined) soonest = Math.min(soonest, t);
    }
    if (soonest !== Infinity) this.armTimer(Math.max(0, soonest - now));
  }

  private persist() {
    const { storage, storageKey } = this.o;
    if (!storage || !storageKey) return;
    try {
      if (this.actions.length === 0) {
        if (storage.removeItem) storage.removeItem(storageKey);
        else storage.setItem(storageKey, '[]');
      } else {
        storage.setItem(storageKey, JSON.stringify(this.actions));
      }
    } catch {
      /* almacenamiento lleno o bloqueado: la cola sigue funcionando en memoria */
    }
  }

  private restore() {
    const { storage, storageKey } = this.o;
    if (!storage || !storageKey) return;
    try {
      const raw = storage.getItem(storageKey);
      if (!raw) return;
      const list = JSON.parse(raw) as unknown;
      if (!Array.isArray(list)) return;
      this.actions = list
        .filter((a): a is QueuedAction => !!a && typeof a === 'object' && typeof (a as any).id === 'string' && typeof (a as any).kind === 'string' && typeof (a as any).key === 'string')
        .map((a) => ({ ...a, tries: 0 }));
      if (this.actions.length) this.armTimer(this.debounceMs);
    } catch {
      /* contenido dañado: se ignora */
    }
  }
}

/** Texto corto para el indicador de la barra superior. */
export function describeSync(snap: OutboxSnapshot, connection: 'connecting' | 'live' | 'offline' = 'live'): string {
  const n = snap.actions.length;
  switch (snap.state) {
    case 'saving':
      return 'Guardando…';
    case 'retrying':
      return `Reintentando · ${n} sin guardar`;
    case 'offline':
      return `Sin conexión · ${n} sin guardar`;
    default:
      return connection === 'offline' ? 'Sin conexión' : connection === 'connecting' ? 'Conectando…' : 'Todo guardado';
  }
}
