import type { Category, Collection, Img, Product, ProductOption, Storefront } from '../../types.ts';
import { sortByBestSelling } from '../best-sellers.ts';

/**
 * DATOS DE EJEMPLO (rubro mixto, sin marca real).
 * Sirven para ver la tienda funcionando sin Supabase y como guía de la forma de los datos.
 */

const img = (file: string, alt: string): Img => ({ src: `/demo-assets/${file}.svg`, alt });

const sizes: ProductOption = {
  name: 'Talla',
  values: [{ label: 'S' }, { label: 'M' }, { label: 'L' }],
};
const colors: ProductOption = {
  name: 'Color',
  values: [
    { label: 'Arena', hex: '#D9C7A8' },
    { label: 'Salvia', hex: '#9DB5A0' },
    { label: 'Grafito', hex: '#3C3F46' },
  ],
};

/** Fecha relativa a hoy, para que «Novedades» del demo siempre tenga productos recientes. */
const daysAgo = (n: number): string => new Date(Date.now() - n * 86_400_000).toISOString();

function product(p: Partial<Product> & Pick<Product, 'id' | 'name' | 'price' | 'categoryId'> & { file: string }): Product {
  const { file, ...rest } = p;
  const main = img(file, `Foto de ${p.name}`);
  return {
    slug: p.id,
    inStock: true,
    image: main,
    gallery: [main, img('about-1', `Ambiente de ${p.name}`), img('about-2', `Detalle de ${p.name}`)],
    ...rest,
  };
}

export const demoCategories: Category[] = [
  { id: 'ropa', name: 'Ropa', parentId: null, icon: 'shirt', description: 'Básicos cómodos para todos los días' },
  { id: 'ropa-camisetas', name: 'Camisetas', parentId: 'ropa' },
  { id: 'ropa-abrigo', name: 'Abrigo', parentId: 'ropa' },
  { id: 'ropa-accesorios', name: 'Gorras y accesorios', parentId: 'ropa' },
  { id: 'hogar', name: 'Hogar', parentId: null, icon: 'home', description: 'Detalles que hacen tu casa más cálida' },
  { id: 'hogar-cocina', name: 'Cocina', parentId: 'hogar' },
  { id: 'hogar-ambiente', name: 'Ambiente', parentId: 'hogar' },
  { id: 'tecnologia', name: 'Tecnología', parentId: null, icon: 'plug', description: 'Accesorios útiles' },
  { id: 'cuidado', name: 'Cuidado personal', parentId: null, icon: 'sparkles', description: 'Rutinas simples y naturales' },
  { id: 'papeleria', name: 'Papelería', parentId: null, icon: 'pencil' },
  { id: 'proximamente', name: 'Próximamente', parentId: null, icon: 'gift' },
];

export const demoProducts: Product[] = [
  product({ id: 'camiseta-basica', soldCount: 84, createdAt: daysAgo(60), name: 'Camiseta básica de algodón', subtitle: 'Corte regular, tacto suave', price: 18, categoryId: 'ropa-camisetas', file: 'p-camiseta', badge: 'Más vendido', options: [sizes, colors], description: 'Algodón peinado de gramaje medio. Mantiene la forma lavado tras lavado y no se transparenta.', specs: [{ label: 'Material', value: '100% algodón' }, { label: 'Cuidado', value: 'Lavar a 30 °C' }] }),
  product({ id: 'gorra-lisa', soldCount: 47, createdAt: daysAgo(90), name: 'Gorra lisa ajustable', subtitle: 'Visera curva', price: 12, compareAtPrice: 15, categoryId: 'ropa-accesorios', file: 'p-gorra', badge: 'Oferta', options: [colors] }),
  product({ id: 'sudadera-capucha', soldCount: 39, createdAt: daysAgo(20), name: 'Sudadera con capucha', subtitle: 'Felpa interior', price: 42, categoryId: 'ropa-abrigo', file: 'p-sudadera', options: [sizes], description: 'Felpa interior cepillada, bolsillo canguro y puños elásticos.' }),
  product({ id: 'vela-soja', soldCount: 54, createdAt: daysAgo(5), name: 'Vela de soja aromática', subtitle: '40 horas de duración', price: 14, categoryId: 'hogar-ambiente', file: 'p-vela', badge: 'Nuevo', options: [{ name: 'Aroma', values: [{ label: 'Vainilla' }, { label: 'Lavanda' }, { label: 'Cítrico' }] }], description: 'Cera de soja con mecha de algodón. Quema limpia y pareja.' }),
  product({ id: 'taza-ceramica', soldCount: 62, createdAt: daysAgo(120), name: 'Taza de cerámica', subtitle: '350 ml, apta para microondas', price: 9, compareAtPrice: 12, categoryId: 'hogar-cocina', file: 'p-taza', badge: 'Oferta' }),
  product({ id: 'manta-tejida', soldCount: 14, createdAt: daysAgo(12), name: 'Manta tejida', subtitle: '130 × 170 cm', price: 36, categoryId: 'hogar-ambiente', file: 'p-manta' }),
  product({ id: 'cargador-rapido', related: ['crema-manos', 'jabon-artesanal'], soldCount: 22, createdAt: daysAgo(70), name: 'Cargador rápido USB-C', subtitle: '20 W', price: 16, categoryId: 'tecnologia', file: 'p-cargador', specs: [{ label: 'Potencia', value: '20 W' }, { label: 'Puerto', value: 'USB-C' }] }),
  product({ id: 'funda-telefono', soldCount: 4, createdAt: daysAgo(100), name: 'Funda para teléfono', subtitle: 'Silicona suave', price: 8, categoryId: 'tecnologia', file: 'p-funda', inStock: false, badge: 'Agotado' }),
  product({ id: 'crema-manos', soldCount: 26, createdAt: daysAgo(3), name: 'Crema de manos', subtitle: 'Karité y aloe', price: 7, categoryId: 'cuidado', file: 'p-crema' }),
  product({ id: 'jabon-artesanal', soldCount: 18, createdAt: daysAgo(80), name: 'Jabón artesanal', subtitle: 'Avena y miel', price: 5, compareAtPrice: 6.5, categoryId: 'cuidado', file: 'p-jabon', badge: 'Oferta' }),
  product({ id: 'bolso-tela', soldCount: 31, createdAt: daysAgo(30), name: 'Bolso de tela', subtitle: 'Resistente, con bolsillo interno', price: 15, categoryId: 'ropa-accesorios', file: 'p-bolso', options: [colors] }),
  product({ id: 'cuaderno-tapa-dura', soldCount: 9, createdAt: daysAgo(150), name: 'Cuaderno de tapa dura', subtitle: '120 hojas punteadas', price: 10, categoryId: 'papeleria', file: 'p-cuaderno' }),
];

export const demoCollections: Collection[] = [
  { id: 'basicos', slug: 'basicos-del-dia', title: 'Básicos del día a día', kicker: 'Imprescindibles', subtitle: 'Lo que usas siempre, en versión cómoda y duradera.', productIds: ['camiseta-basica', 'gorra-lisa', 'sudadera-capucha', 'bolso-tela', 'cuaderno-tapa-dura'] },
  { id: 'regalos', slug: 'ideas-para-regalar', title: 'Ideas para regalar', kicker: 'Con cariño', subtitle: 'Detalles pequeños que siempre acompañan.', productIds: ['vela-soja', 'taza-ceramica', 'jabon-artesanal', 'crema-manos', 'manta-tejida'] },
  { id: 'ofertas', slug: 'ofertas-de-temporada', title: 'Ofertas de temporada', kicker: 'Por tiempo limitado', subtitle: 'Precios rebajados mientras duren.', productIds: ['gorra-lisa', 'taza-ceramica', 'jabon-artesanal'] },
];

export function demoStorefront(slug = 'demo'): Storefront {
  return {
    // Copias: quien reciba la tienda puede modificarla sin alterar los datos de ejemplo compartidos.
    categories: structuredClone(demoCategories),
    collections: structuredClone(demoCollections),
    products: sortByBestSelling(structuredClone(demoProducts)),
    config: {
      slug,
      name: 'Tienda Demo',
      tagline: 'Catálogo de ejemplo',
      lang: 'es',
      theme: {
        preset: 'light',
        bgTone: 'pure',
        accent: '#2F6F5E',
        radius: 14,
        font: 'sans',
        headingFont: 'plus-jakarta-sans',
        bodyFont: 'inter',
        cardRatio: '4 / 5',
        cardStyle: 'classic',
      },
      money: { locale: 'es-VE', symbol: '$', currency: 'USD', secondary: { symbol: 'Bs', rate: 36.5 } },
      checkout: {
        phone: '584141234567',
        fulfillment: ['Retiro en tienda', 'Delivery'],
        freeShippingFrom: 60,
      },
      sections: ['hero', 'banner', 'categories', 'collections', 'catalog', 'highlights', 'testimonials', 'about'],
      nav: [
        { label: 'Inicio', href: '/' },
        { label: 'Catálogo', href: '/catalogo' },
        { label: 'Colecciones', href: '/colecciones' },
        { label: 'Nosotros', href: '/nosotros' },
      ],
      hero: {
        layout: 'image',
        badge: 'Nueva temporada',
        title: 'Cosas simples que se sienten *bien*',
        subtitle: 'Productos escogidos con cuidado, a buen precio. Elige lo que te guste y pídelo directo por WhatsApp.',
        image: img('hero', 'Paisaje suave en tonos verdes'),
        primaryCta: { label: 'Ver catálogo', href: '/catalogo' },
        secondaryCta: { label: 'Explorar colecciones', href: '/colecciones' },
      },
      banner: {
        enabled: true,
        text: 'Envío gratis en compras desde $60',
        subtitle: 'Aprovecha esta semana: pide por WhatsApp y coordinamos la entrega.',
        image: img('about-3', 'Fondo suave en tonos rosados'),
        cta: { label: 'Ver ofertas', href: '/colecciones/ofertas' },
      },
      assistant: {
        enabled: true,
        name: 'Asistente',
        welcome: '¡Hola! Soy el asistente virtual de la tienda. ¿Qué estás buscando?',
        tone: 'cercano',
        knowledge: 'Atendemos de lunes a sábado de 9:00 a 18:00. Pagos por transferencia, pago móvil o efectivo.',
        faqs: [{ q: '¿Hacen envíos?', a: 'Sí, coordinamos delivery o retiro en tienda por WhatsApp.' }],
        showBubble: true,
      },
      about: {
        badge: 'Sobre nosotros',
        title: 'Hola, somos *Tienda Demo*',
        text: 'Somos un comercio local que selecciona productos útiles y bonitos. Aquí cuentas quién eres, desde cuándo trabajas y por qué tus clientes pueden confiar en ti. Este texto se edita desde el panel.',
        avatar: img('avatar', 'Retrato del dueño de la tienda'),
        gallery: [img('about-1', 'Nuestro local'), img('about-2', 'Preparando pedidos'), img('about-3', 'Productos en exhibición')],
        cta: { label: 'Escríbenos por WhatsApp', href: '#' },
        secondaryCta: { label: 'Conócenos más', href: '/nosotros' },
      },
      highlights: [
        { icon: 'chat', title: 'Pide por WhatsApp', text: 'Armas tu bolsa y el pedido llega directo a nuestro chat.' },
        { icon: 'truck', title: 'Entrega o retiro', text: 'Coordinamos contigo la forma más cómoda de recibir.' },
        { icon: 'shield', title: 'Compra con confianza', text: 'Confirmamos disponibilidad y pago antes de enviar.' },
      ],
      testimonials: [
        { quote: 'Pedí un domingo y el lunes ya lo tenía. Todo tal cual la foto.', author: 'María G.', role: 'Clienta frecuente' },
        { quote: 'Me encanta poder ver todo y escribir directo. Súper fácil.', author: 'Luis P.' },
        { quote: 'Buenos precios y atención rápida por WhatsApp.', author: 'Andrea R.' },
      ],
      catalog: { kicker: 'Todo en un lugar', title: 'Catálogo', searchPlaceholder: 'Buscar productos…' },
      footer: { text: 'Pedidos y consultas por WhatsApp.', socials: [{ label: 'Instagram', href: 'https://instagram.com' }] },
      home: { news: true, offers: true, collectionIds: [] },
      seo: { title: 'Tienda Demo — Catálogo', description: 'Catálogo de ejemplo con pedidos por WhatsApp.' },
    },
  };
}
