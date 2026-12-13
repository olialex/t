/**
 * TIPOS DE LA TIENDA PÚBLICA
 * Todo lo que la tienda necesita para pintarse viene en un `Storefront`.
 * No hay nada de un rubro concreto: el comerciante define textos, colores,
 * categorías y productos desde su panel.
 */

// ---------- Catálogo ----------

export interface Img {
  src: string;
  alt: string;
  /** Versión pequeña (para cards y carrito). Si falta, se usa `src`. */
  thumb?: string;
}

export interface OptionValue {
  label: string;
  /** Si viene un color (#RRGGBB) se dibuja como círculo de color. */
  hex?: string;
}

/** Una característica opcional del producto: talla, color, sabor... */
export interface ProductOption {
  name: string;
  values: OptionValue[];
  /** Cómo se elige: lista (por defecto) o botones. Lo conserva la base de datos. */
  kind?: 'select' | 'radio';
  /** Si es obligatorio elegirla antes de añadir al carrito. */
  required?: boolean;
}

/** Textos para buscadores y para compartir en redes (Open Graph). Todo es opcional: si falta, se genera. */
export interface SeoMeta {
  title?: string;
  description?: string;
  /** Imagen al compartir (si falta, se usa la primera foto). */
  image?: Img;
}

export interface Product {
  id: string;
  slug: string;
  /** Enlaces anteriores del producto: si alguien entra por uno, se redirige al actual (301). */
  previousSlugs?: string[];
  seo?: SeoMeta;
  /** ISO. Sirve para la colección automática «Novedades». */
  createdAt?: string;
  name: string;
  subtitle?: string;
  description?: string;
  /** Precio base (en la moneda principal de la tienda, p. ej. USD). */
  price: number;
  /** Precio anterior. Si es mayor que `price`, el producto está en oferta. */
  compareAtPrice?: number;
  /** ISO. Fecha límite opcional de la oferta vigente. */
  offerEndsAt?: string;
  image: Img;
  gallery: Img[];
  /** Categoría a la que pertenece (puede ser padre o hija). */
  categoryId: string;
  badge?: string;
  inStock: boolean;
  /** Unidades disponibles si el producto controla inventario (`null` o `undefined` = sin límite). */
  stock?: number | null;
  options?: ProductOption[];
  /** Datos técnicos opcionales: [{ label: 'Material', value: 'Algodón' }] */
  specs?: { label: string; value: string }[];
  /** Unidades vendidas en pedidos válidos (para ordenar de más vendidos a menos vendidos). */
  soldCount?: number;
  /** Ids de productos que se ofrecen juntos («Completa tu compra»). */
  related?: string[];
}

export interface Category {
  id: string;
  /** Texto de la URL (/catalogo/<slug>). Si falta se usa el id. */
  slug?: string;
  name: string;
  /** null = categoría padre. Soporta varios niveles. */
  parentId: string | null;
  description?: string;
  /** Nombre de un icono de `Icon.svelte` (tag, bag, shirt, home...). */
  icon?: string;
}

/** Cómo se dibuja cada categoría en la franja de categorías (por id de categoría). Sin entrada = icono por defecto. */
export interface CategoryVisual {
  /** Foto propia (branding). Tiene prioridad sobre el icono. */
  image?: Img;
  /** Icono: nombre de Icon.svelte o `lib:<slug>` de la biblioteca SVG. */
  icon?: string;
}

export type ShelfStrategy =
  | 'balanced'
  | 'best-sellers'
  | 'new-first'
  | 'offers-first'
  | 'low-stock-first'
  | 'manual'
  | 'price-asc'
  | 'price-desc';

export interface CollectionMerchandisingRule {
  /** 'inherit' o undefined = usa la estrategia general de la tienda. */
  strategy?: ShelfStrategy | 'inherit';
  /** undefined = hereda la configuración general; true = agotados al final; false = respetar orden elegido. */
  outOfStockToEnd?: boolean;
  /** Productos fijados al inicio de la colección (en este orden). */
  pinnedProductIds?: string[];
  /** Productos enviados al final de la colección (antes de agotados si aplica). */
  demotedProductIds?: string[];
  /** Orden manual explícito de productos en esta colección (cuando la estrategia es 'manual'). */
  orderedProductIds?: string[];
}

export interface MerchandisingConfig {
  defaultStrategy: ShelfStrategy;
  outOfStockToEnd: boolean;
  lowStockThreshold: number;
  showNewBadge: boolean;
  newDays: number;
  showOfferBadge: boolean;
  showBestSellerBadge: boolean;
  bestSellerMinUnits: number;
  pinnedProductIds: string[];
  demotedProductIds: string[];
  collectionRules?: Record<string, CollectionMerchandisingRule>;
}

export interface Collection {
  id: string;
  slug: string;
  title: string;
  kicker?: string;
  subtitle?: string;
  seo?: SeoMeta;
  productIds: string[];
  /** Colección «de temporada»: solo se muestra entre estas fechas (YYYY-MM-DD o ISO). Ambas son opcionales. */
  startsAt?: string;
  endsAt?: string;
  /** Reglas opcionales de organización para el estante de esta colección. */
  merchandising?: CollectionMerchandisingRule;
}

// ---------- Configuración visual y de contenido ----------

export type ThemePreset = 'light' | 'dark';
export type BgTone = 'pure' | 'soft' | 'gray';
/** Los 2 diseños de card: clásica (limpia con botón completo) y cards (enmarcada con botón circular). */
export type CardStyle = 'classic' | 'boxed';
export type FontKind = 'sans' | 'serif' | 'rounded';
export type FontCategory = 'sans' | 'serif' | 'display' | 'mono';

export interface PlatformFont {
  id: string;
  name: string;
  family: string;
  category: FontCategory;
  source: 'google' | 'file';
  url: string;
  format?: 'woff2' | 'woff' | 'truetype' | 'opentype';
  createdAt?: string;
}

export type SectionKey =
  | 'hero'
  | 'banner'
  | 'categories'
  | 'collections'
  | 'catalog'
  | 'highlights'
  | 'testimonials'
  | 'about';

export interface ThemeConfig {
  preset: ThemePreset;
  /** 3 opciones de fondo por estilo: pure (blanco/negro), soft (intermedio), gray (gris). */
  bgTone?: BgTone;
  /** Color principal de marca en hexadecimal (#RRGGBB). */
  accent: string;
  /** Color secundario de marca en hexadecimal (#RRGGBB, opcional). */
  secondaryColor?: string;
  /** Color personalizado para títulos en hexadecimal (#RRGGBB, opcional). */
  headingColor?: string;
  /** Color de fondo personalizado para el encabezado (#RRGGBB, opcional). */
  headerBg?: string;
  /** Redondeo de esquinas en px (0 a 28). */
  radius: number;
  font: FontKind;
  /** ID de la fuente elegida para títulos (máximo 2 fuentes por página). */
  headingFont?: string;
  /** ID de la fuente elegida para texto normal. */
  bodyFont?: string;
  /** Nombre de una fuente de Google Fonts (legado/opcional). */
  googleFont?: string;
  /** Proporción de las imágenes de las cards. */
  cardRatio: '1 / 1' | '4 / 5';
  /** Diseño de las cards de producto. Si falta se usa 'classic'. */
  cardStyle?: CardStyle;
}

export interface Cta {
  label: string;
  href: string;
}

export type HeroSlideStyle = 'editorial' | 'split';
export type HeroSlideTone = 'auto' | 'accent' | 'secondary' | 'dark' | 'light';

export interface HeroSlide {
  id: string;
  /** Estilo visual del slide en escritorio: editorial (fondo inmersivo) o split (texto a la izquierda, imagen a la derecha). */
  style: HeroSlideStyle;
  /** Personalización cromática propia del slide (auto, acento, secundario, oscuro, claro). */
  tone?: HeroSlideTone;
  /** Color de fondo personalizado opcional en hexadecimal (#RRGGBB). */
  bgColor?: string;
  badge?: string;
  /** Texto con *partes resaltadas* entre asteriscos. */
  title: string;
  subtitle?: string;
  /** Descripción breve opcional (se muestra debajo del subtítulo en escritorio). */
  description?: string;
  /** Imagen principal (escritorio y respaldo en móvil si no se define mobileImage). */
  image: Img;
  /** Imagen exclusiva para móvil 1:1 (sin texto ni botones; toda la imagen funciona como botón). */
  mobileImage?: Img;
  /** Destino exclusivo al pulsar la imagen en móvil (si falta, usa primaryCta.href). */
  mobileHref?: string;
  primaryCta: Cta;
  secondaryCta?: Cta;
}

export interface HeroConfig {
  layout: 'image' | 'split';
  badge?: string;
  /** Texto con *partes resaltadas* entre asteriscos. */
  title: string;
  subtitle?: string;
  description?: string;
  image: Img;
  mobileImage?: Img;
  mobileHref?: string;
  primaryCta: Cta;
  secondaryCta?: Cta;
  /** Hasta 5 slides configurables del hero estilo eBay. */
  slides?: HeroSlide[];
}

export interface AboutConfig {
  badge?: string;
  title: string;
  text: string;
  avatar?: Img;
  gallery: Img[];
  cta?: Cta;
  secondaryCta?: Cta;
  /** Redes sociales: se muestran en la sección y en la página «Nosotros». Sin límite práctico. */
  socials?: SocialLink[];
}

/** Banner promocional (franja con texto, botón y foto de fondo opcional). */
export interface BannerConfig {
  enabled: boolean;
  text: string;
  subtitle?: string;
  image?: Img;
  cta?: Cta;
}

export type AssistantTone = 'cercano' | 'formal' | 'divertido';

export interface AssistantConfig {
  enabled: boolean;
  name: string;
  welcome: string;
  tone: AssistantTone;
  /** Personalidad o estilo propio adicional del asistente (opcional). */
  personality?: string;
  /** Foto o avatar opcional del asistente para la tienda. */
  avatar?: Img;
  /** Texto libre: horarios, formas de pago, zonas de entrega, políticas... */
  knowledge: string;
  faqs: { q: string; a: string }[];
  /** Muestra la burbuja flotante en la tienda. */
  showBubble: boolean;
}

export interface Highlight {
  icon: string;
  title: string;
  text: string;
}

export interface Testimonial {
  quote: string;
  author: string;
  role?: string;
}

export interface MoneyConfig {
  locale: string;
  /** Símbolo de la moneda principal. */
  symbol: string;
  /** Código ISO de la moneda principal (para Google y redes). Por defecto USD. */
  currency?: string;
  /** Moneda secundaria (Bs). `updatedAt`: cuándo se cambió la tasa (para avisar si está vieja). */
  secondary?: {
    symbol: string;
    rate: number;
    updatedAt?: string;
    /** auto = tasa del día de la plataforma · manual = la escribe el comerciante. */
    mode?: 'auto' | 'manual';
    /** De dónde viene la tasa automática (solo informativo). */
    source?: string;
  };
}

export interface CheckoutConfig {
  /** Teléfono de WhatsApp del comercio. Mejor en formato internacional: 584141234567. */
  phone: string;
  /** Opciones de entrega (si está vacío no se pregunta). */
  fulfillment: string[];
  /** Monto desde el cual el envío es gratis (muestra una barra de progreso). */
  freeShippingFrom?: number;
  note?: string;
}

export interface NavLink {
  label: string;
  href: string;
}

export interface SocialLink {
  label: string;
  href: string;
  /** Icono: red conocida (instagram, facebook…) o `lib:<slug>` de la biblioteca SVG. Si falta se adivina por el enlace. */
  network?: string;
}

export interface StoreConfig {
  slug: string;
  name: string;
  tagline?: string;
  logo?: Img;
  lang: string;
  theme: ThemeConfig;
  money: MoneyConfig;
  checkout: CheckoutConfig;
  /** Secciones de la página de inicio, en orden. Lo que no esté aquí no se muestra. */
  sections: SectionKey[];
  /** Parámetros del control de inventario (días de venta, lead time, seguridad). Opcional: hay valores por defecto. */
  inventory?: { windowDays?: number; leadTime?: number; safetyA?: number; safetyB?: number; safetyC?: number };
  nav: NavLink[];
  hero: HeroConfig;
  banner: BannerConfig;
  assistant: AssistantConfig;
  about: AboutConfig;
  highlights: Highlight[];
  /** Imagen o icono de cada categoría (clave = id de la categoría). */
  categoryVisuals?: Record<string, CategoryVisual>;
  testimonials: Testimonial[];
  catalog: { kicker?: string; title: string; searchPlaceholder: string };
  /** `sameAsAbout` (por defecto sí): el pie muestra las redes de «Sobre nosotros»; en false usa su propia lista (`socials`). */
  footer: { text: string; socials: SocialLink[]; sameAsAbout?: boolean };
  /** Qué colecciones se ven en el inicio. */
  home: HomeConfig;
  /** Organización general del estante y etiquetas automáticas (Nuevo, Oferta, Más vendido). */
  merchandising?: MerchandisingConfig;
  /** SEO general de la tienda; `image` es la imagen por defecto al compartir cualquier página. */
  seo: { title: string; description: string; image?: Img };
  /** SEO propio de las páginas fijas (el inicio usa `seo`). Si falta algo, se usa un texto automático. */
  pagesSeo?: { catalog?: SeoMeta; collections?: SeoMeta; about?: SeoMeta };
}

/**
 * Colecciones del inicio. Novedades y Ofertas son automáticas (se llenan solas) y vienen activas.
 * `collectionIds` (elegir otras, por temporada) es de plan premium.
 */
export interface HomeConfig {
  news: boolean;
  offers: boolean;
  collectionIds: string[];
}

export interface Storefront {
  config: StoreConfig;
  categories: Category[];
  collections: Collection[];
  products: Product[];
  /** Biblioteca de iconos SVG de la plataforma (slug → SVG limpio). Solo se carga si se usa algún `lib:`. */
  icons?: Record<string, string>;
  /** Fuentes cargadas desde Superadmin (solo las usadas en el tema de la tienda, máx. 2). */
  fonts?: PlatformFont[];
}

// ---------- Carrito y filtros ----------

export type Selections = Record<string, string>;

export interface CartItem {
  key: string;
  productId: string;
  name: string;
  price: number;
  image: Img;
  selections: Selections;
  quantity: number;
}

export type SortId = 'featured' | 'price-asc' | 'price-desc' | 'name-asc';

export interface Filters {
  /** 'all' | 'offers' | id de categoría */
  category: string;
  query: string;
  minPrice: number | null;
  maxPrice: number | null;
  onlyOffers: boolean;
  onlyInStock: boolean;
  sort: SortId;
}
