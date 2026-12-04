import type { APIRoute } from 'astro';
import { packNotes } from '../../lib/data/db-map.ts';
import { readEnv } from '../../lib/env.ts';
import { apiJson, readJsonBody } from '../../lib/server/http.ts';

/**
 * REGISTRO DEL PEDIDO (opcional).
 * La tienda abre WhatsApp aunque este endpoint falle. Aquí solo guardamos el pedido para que
 * aparezca en el panel. Solo recibimos IDs y cantidades: los precios los debe recalcular el
 * base de datos (tu función `create_order`, llamada a través de `create_order_public`) para que nadie pueda alterarlos desde el navegador.
 */
export const prerender = false;

interface OrderBody {
  code?: unknown;
  store?: unknown;
  customer?: unknown;
  fulfillment?: unknown;
  note?: unknown;
  items?: unknown;
}

export const POST: APIRoute = async ({ request, locals }) => {
  const parsed = await readJsonBody(request);
  if (!parsed.ok) return apiJson({ ok: false, error: 'JSON inválido' }, 400);
  const body = (parsed.data && typeof parsed.data === 'object' ? parsed.data : {}) as OrderBody;

  const code = typeof body.code === 'string' && /^[A-Z0-9]{6}$/.test(body.code) ? body.code : null;
  const store = typeof body.store === 'string' ? body.store.slice(0, 60) : '';
  const customer = typeof body.customer === 'string' ? body.customer.trim().slice(0, 80) : '';
  const rawItems = Array.isArray(body.items) ? body.items.slice(0, 100) : [];

  // Solo viajan ids, cantidades y opciones elegidas; los precios los calcula la base de datos.
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const items = rawItems.flatMap((it) => {
    const i = it as { productId?: unknown; quantity?: unknown; selections?: unknown };
    const qty = Number(i.quantity);
    if (typeof i.productId !== 'string' || !UUID.test(i.productId) || !Number.isInteger(qty) || qty < 1 || qty > 99) return [];
    const options: Record<string, string> = {};
    if (i.selections && typeof i.selections === 'object') {
      for (const [k, v] of Object.entries(i.selections as Record<string, unknown>)) if (typeof v === 'string') options[k.slice(0, 60)] = v.slice(0, 60);
    }
    return [{ product_id: i.productId, quantity: qty, options }];
  });

  if (!code || !store || customer.length < 2 || items.length === 0) {
    return apiJson({ ok: false, error: 'Datos incompletos' }, 422);
  }

  const url = readEnv('PUBLIC_SUPABASE_URL', locals);
  const key = readEnv('PUBLIC_SUPABASE_ANON_KEY', locals);
  if (!url || !key) {
    // Modo demo: no hay base de datos, pero respondemos bien para no mostrar errores.
    return apiJson({ ok: true, recorded: false });
  }

  try {
    const { createClient } = await import('@supabase/supabase-js');
    const db = createClient(url, key, { auth: { persistSession: false } });

    // La tabla de pedidos solo tiene `notes`: la entrega y la nota van juntas (el panel las separa al leerlas).
    const notes = packNotes(typeof body.fulfillment === 'string' ? body.fulfillment : undefined, typeof body.note === 'string' ? body.note : undefined);
    const { data, error } = await db.rpc('create_order_public', {
      p_tenant_slug: store,
      p_customer_name: customer,
      p_notes: notes || null,
      p_items: items,
      p_client_request_id: crypto.randomUUID(),
      p_code: code,
    });
    if (error) {
      // Con `code` = la base rechazó el pedido (tienda inactiva, producto agotado…): no se reintenta.
      console.error('[orders] rechazado:', error.message);
      return apiJson({ ok: false, error: error.message.slice(0, 120) }, error.code ? 422 : 502);
    }
    return apiJson({ ok: true, recorded: true, code: (data as { public_code?: string } | null)?.public_code ?? code });
  } catch (error) {
    console.error('[orders] no se pudo registrar:', error);
    return apiJson({ ok: false, error: 'No se pudo registrar' }, 502);
  }
};
