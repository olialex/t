#!/usr/bin/env node
/**
 * ACTUALIZA LA TASA OFICIAL (Bs por 1 USD) en Supabase.
 *
 * Uso:   node scripts/update-rate.mjs            -> consulta la fuente y guarda
 *        node scripts/update-rate.mjs --dry-run  -> consulta y MUESTRA lo que guardaría (no escribe)
 *
 * Variables de entorno:
 *   SUPABASE_URL                 (o PUBLIC_SUPABASE_URL)
 *   SUPABASE_SERVICE_ROLE_KEY    clave service_role (secreto)
 *   RATE_SOURCE_URL              opcional; por defecto https://rates.dolarvzla.com/bcv/current.json
 *   RATE_SOURCE_NAME             opcional; nombre que se guarda como origen (por defecto «bcv»)
 *
 * Sale con error (código 1) si algo falla, para que GitHub Actions lo marque en rojo y te avise.
 * La base rechaza saltos de más del 25 % respecto a la tasa anterior (dato dañado).
 */
import { extractRate, validDateFrom } from './rate-lib.mjs';

const DEFAULT_SOURCE = 'https://rates.dolarvzla.com/bcv/current.json';
const dry = process.argv.includes('--dry-run');
const url = (process.env.SUPABASE_URL || process.env.PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const sourceUrl = process.env.RATE_SOURCE_URL || DEFAULT_SOURCE;
const sourceName = process.env.RATE_SOURCE_NAME || 'bcv';

const fail = (msg) => { console.error(`✖ ${msg}`); process.exit(1); };

async function getJson(target, init = {}, tries = 3) {
  let last;
  for (let i = 1; i <= tries; i += 1) {
    try {
      const res = await fetch(target, { ...init, signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      last = e;
      if (i < tries) await new Promise((r) => setTimeout(r, 2000 * i));
    }
  }
  throw last;
}

if (!dry && (!url || !key)) fail('Faltan SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY.');

let json;
try { json = await getJson(sourceUrl, { headers: { accept: 'application/json' } }); }
catch (e) { fail(`No se pudo leer la fuente (${sourceUrl}): ${e.message}`); }

const rate = extractRate(json);
if (rate === null) fail(`La fuente respondió, pero no se encontró una tasa válida: ${JSON.stringify(json).slice(0, 300)}`);
const validDate = validDateFrom(json);
console.log(`Fuente: ${sourceUrl}\nTasa: ${rate} Bs/USD · vigente: ${validDate} · origen: ${sourceName}`);

if (dry) { console.log('(prueba: no se guardó nada)'); process.exit(0); }

try {
  const row = await getJson(`${url}/rest/v1/rpc/upsert_official_rate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: key, authorization: `Bearer ${key}` },
    body: JSON.stringify({ p_source: sourceName, p_rate: rate, p_valid_date: validDate }),
  }, 1);
  console.log(`✔ Guardada: ${row.rate_bs_per_usd} (${row.valid_date})`);
} catch (e) {
  fail(`No se pudo guardar en Supabase: ${e.message}`);
}
