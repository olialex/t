import type { Img, ProductOption, SeoMeta, StoreConfig } from '../types.ts';

/**
 * TIPOS DEL PANEL DE GESTIÓN
 * El panel trabaja con `AdminProduct` (más datos que el producto público: stock, activo, SKU…).
 * Para la tienda se convierte con `toStorefrontProduct` (src/lib/products-admin.ts).
 */

// ---------- Planes y roles ----------

export type Plan = 'basic' | 'premium';

/** owner = comerciante (admin) · staff = empleado · superadmin = tú (ve todo). */
export type Role = 'superadmin' | 'owner' | 'staff';

export type Feature =
  | 'dashboard' // resumen y métricas
  | 'products' // ver productos y cambiar stock
  | 'products_edit' // crear/editar/borrar productos
  | 'inventory' // inventario preventivo: ABC, cobertura, semáforo, conteo cíclico
  | 'orders' // ver y gestionar pedidos
  | 'branding' // logo, nombre, hero, banner, color de acento (plan básico)
  | 'appearance_detail' // preset, esquinas, fuente, cards, layout, orden de secciones, about… (premium)
  | 'catalog_edit' // colecciones (crear, editar, borrar)
  | 'team' // añadir y quitar empleados
  | 'photo_ai' // producto desde fotos con IA
  | 'settings' // WhatsApp, tasa, entregas, SEO
  | 'assistant'; // asistente de IA (premium)

export interface Session {
  userId: string;
  email: string;
  role: Role;
}

export interface TenantInfo {
  id: string;
  slug: string;
  plan: Plan;
  /** Paquete real de la base (basic · pro · max) y complemento de IA (off · basic · pro). */
  dbPlan?: string;
  aiPlan?: 'off' | 'basic' | 'pro';
}

// ---------- Productos ----------

export interface AdminProduct {
  id: string;
  name: string;
  slug: string;
  /** Enlaces anteriores: quien entre por ellos es redirigido al actual (301). Lo gestiona el sistema. */
  previousSlugs?: string[];
  /** Textos para buscadores y Open Graph (opcionales; si faltan se generan). */
  seo?: SeoMeta;
  subtitle?: string;
  description?: string;
  sku?: string;
  /** Precio en la moneda principal (USD). */
  price: number;
  compareAtPrice?: number;
  /** ISO. Fecha límite opcional de la oferta vigente. */
  offerEndsAt?: string;
  categoryId: string;
  /** null = sin control de stock (siempre disponible). */
  stock: number | null;
  /** Días que tarda el proveedor en entregar este producto (si falta, se usa el general de Ajustes). */
  leadTime?: number;
  active: boolean;
  badge?: string;
  images: Img[];
  options: ProductOption[];
  specs: { label: string; value: string }[];
  /** Ids de productos que se venden bien juntos (máx. 4). */
  related?: string[];
  position: number;
  /** ISO. Lo pone el servidor; se usa para ignorar cambios viejos del tiempo real. */
  updatedAt: string;
  /** ISO. Cuándo se creó (alimenta «Novedades»). */
  createdAt?: string;
  /** Datos de tu base que el panel no edita (otras características, claves extra). Se devuelven tal cual al guardar. */
  foreign?: { fields: unknown[]; rest: Record<string, unknown> };
}

export type ProductDraft = Omit<AdminProduct, 'id' | 'slug' | 'previousSlugs' | 'position' | 'updatedAt' | 'createdAt'> & {
  id?: string;
  slug?: string;
};

/** Campos que se pueden cambiar en lote o en línea sin abrir el editor. */
export type ProductPatch = Partial<
  Pick<AdminProduct, 'price' | 'compareAtPrice' | 'offerEndsAt' | 'stock' | 'active' | 'categoryId' | 'name' | 'badge' | 'leadTime'>
>;

// ---------- Pedidos ----------

/** pending → confirmed → paid → completed (y cancelled desde cualquiera de los tres primeros). Igual que tu base de datos. */
export type OrderStatus = 'pending' | 'confirmed' | 'paid' | 'completed' | 'cancelled';

export interface OrderItem {
  productId: string;
  name: string;
  price: number;
  quantity: number;
  selections: Record<string, string>;
}

export interface Order {
  id: string;
  /** Código corto que el cliente ve en WhatsApp (#A7K2QX). */
  code: string;
  customer: string;
  phone?: string;
  fulfillment?: string;
  note?: string;
  items: OrderItem[];
  total: number;
  status: OrderStatus;
  createdAt: string;
}

// ---------- Tiempo real ----------

export type ChangeEvent<T> =
  | { type: 'upsert'; row: T }
  | { type: 'delete'; id: string };

export type Unsubscribe = () => void;

export type Connection = 'connecting' | 'live' | 'offline';

// ---------- Configuración editable ----------

/** La configuración que edita el comerciante (todo `StoreConfig` salvo lo que fija el sistema). */
export type EditableConfig = Omit<StoreConfig, 'slug' | 'lang'>;

export type { Img };
