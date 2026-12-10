import type { LibraryIcon } from '../lib/svg.ts';
import type { TeamMember } from '../lib/server/team-api.ts';
import type { CurrentProductContext, ExtractedProduct, PhotoInput } from '../lib/ai/product-photo.ts';
import type { AdminAttachmentInput, AdminReport, RawAdminOperation, ResolvedAdminChange } from '../lib/ai/admin-assistant.ts';
import type { ChatTurn } from '../lib/ai/gemini.ts';

export interface TeamCredentials { email: string; password: string }

export interface PhotoAssistInput {
  photos: PhotoInput[];
  hint: string;
  overwrite?: boolean;
  categories: { id: string; name: string }[];
  current?: CurrentProductContext;
}
export interface PhotoAssistResult {
  product: ExtractedProduct;
  warnings: string[];
  left: { scans: number };
}
export interface AdminAiChatInput {
  messages: ChatTurn[];
  attachment?: AdminAttachmentInput | null;
}
export interface AdminAiChatResult {
  text: string;
  report?: AdminReport;
  operations: RawAdminOperation[];
  changes: ResolvedAdminChange[];
}
import type {
  AdminProduct, ChangeEvent, Connection, Order, OrderStatus, ProductDraft, ProductPatch,
  Session, TenantInfo, Unsubscribe,
} from './types.ts';
import type { Category, Collection, StoreConfig } from '../types.ts';

/**
 * CONTRATO DE DATOS DEL PANEL
 * Las pantallas solo conocen esta interfaz. Hay dos implementaciones:
 *   - repo-local.ts    -> demo en el navegador (localStorage), sin Supabase. Probada con tests.
 *   - repo-supabase.ts -> Supabase real (Auth + Realtime + Storage).
 * Así el panel funciona igual en ambos y se puede probar sin servidor.
 */
export interface AdminRepo {
  readonly mode: 'local' | 'supabase';

  // Sesión
  getSession(): Promise<Session | null>;
  signIn(email: string, password: string): Promise<Session>;
  signOut(): Promise<void>;

  // Comercio
  getTenant(): Promise<TenantInfo>;
  getConfig(): Promise<StoreConfig>;
  saveConfig(config: StoreConfig): Promise<StoreConfig>;
  subscribeConfig(cb: (config: StoreConfig) => void): Unsubscribe;

  // Categorías
  listCategories(): Promise<Category[]>;
  saveCategory(category: Omit<Category, 'id'> & { id?: string }): Promise<Category>;
  deleteCategory(id: string): Promise<void>;

  // Colecciones (solo lectura por ahora: el panel las usa para elegir cuáles van en el inicio)
  listCollections(): Promise<Collection[]>;
  /** Crea o edita una colección (nombre y productos). Sin `id` = crea. */
  saveCollection(c: { id?: string; title: string; productIds: string[] }): Promise<Collection>;
  deleteCollection(id: string): Promise<void>;

  /** IA: analiza las fotos y/o los datos cargados del producto para completar la ficha en el editor. */
  aiProductFromPhotos(input: PhotoAssistInput): Promise<PhotoAssistResult>;
  /** Copiloto IA privado del administrador (reportes, PDF/CSV y cambios propuestos con confirmación). */
  aiAdminChat(input: AdminAiChatInput): Promise<AdminAiChatResult>;

  // Equipo (solo el dueño). Las contraseñas temporales se muestran una sola vez.
  teamList(): Promise<TeamMember[]>;
  teamAdd(email: string): Promise<{ members: TeamMember[]; credentials: TeamCredentials }>;
  teamRemove(userId: string): Promise<TeamMember[]>;
  teamResetPassword(userId: string): Promise<TeamCredentials>;

  /** Biblioteca de iconos SVG de la plataforma (solo lectura; la administra el super admin). */
  listIcons(): Promise<LibraryIcon[]>;
  /** Biblioteca de fuentes cargadas en Superadmin (solo lectura; la administra el super admin). */
  listFonts(): Promise<import('../types.ts').PlatformFont[]>;

  // Productos
  listProducts(): Promise<AdminProduct[]>;
  /**
   * Guarda un producto. Con `create: true` el `id` lo eligió el panel (así la pantalla ya lo conoce antes de que
   * el servidor responda) y repetir la misma llamada no duplica nada.
   */
  saveProduct(draft: ProductDraft, opts?: { create?: boolean; position?: number }): Promise<AdminProduct>;
  /** Crea o reemplaza muchos productos completos de una vez (importación CSV). Los ids y enlaces ya vienen decididos. */
  importProducts(products: AdminProduct[]): Promise<void>;
  /** Cambios rápidos (en línea o en lote). Una sola ida al servidor para todos. */
  patchProducts(updates: { id: string; patch: ProductPatch }[]): Promise<AdminProduct[]>;
  deleteProducts(ids: string[]): Promise<void>;
  subscribeProducts(cb: (event: ChangeEvent<AdminProduct>) => void): Unsubscribe;

  // Pedidos
  listOrders(): Promise<Order[]>;
  setOrderStatus(id: string, status: OrderStatus): Promise<Order>;
  subscribeOrders(cb: (event: ChangeEvent<Order>) => void): Unsubscribe;

  // Archivos
  /** Sube una imagen ya comprimida y devuelve su URL pública. `brand` = logo, banner, imágenes para compartir. */
  uploadImage(blob: Blob, fileName: string, kind?: 'product' | 'brand'): Promise<string>;

  // Estado de la conexión en tiempo real
  onConnection(cb: (state: Connection) => void): Unsubscribe;

  /** Solo en el modo demo: herramientas para probar planes, roles y pedidos nuevos. */
  demo?: {
    setPlan(plan: TenantInfo['plan']): Promise<void>;
    setRole(role: Session['role']): Promise<void>;
    simulateOrder(): Promise<Order>;
    reset(): Promise<void>;
  };
}

/** Mensajes de error entendibles (los muestran las pantallas tal cual). */
export type RepoErrorCode = 'auth' | 'validation' | 'network' | 'forbidden' | 'not_found';
export class RepoError extends Error {
  code: RepoErrorCode;
  constructor(message: string, code: RepoErrorCode = 'network') {
    super(message);
    this.name = 'RepoError';
    this.code = code;
  }
}

export function createEmitter<T>() {
  const listeners = new Set<(value: T) => void>();
  return {
    emit(value: T) {
      for (const l of [...listeners]) l(value);
    },
    on(cb: (value: T) => void): Unsubscribe {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    get size() {
      return listeners.size;
    },
  };
}
