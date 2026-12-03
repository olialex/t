// Piezas puras del actualizador de la tasa oficial (con tests en tests/rate.test.ts).

/** Busca el número de la tasa en respuestas con distintas formas (dolarvzla, DolarApi y parecidas). */
export function extractRate(json) {
  const candidates = [
    json?.current?.usd, // https://rates.dolarvzla.com/bcv/current.json
    json?.promedio, json?.venta, json?.price, json?.rate, json?.valor, json?.precio,
    json?.usd?.promedio, json?.usd?.price, json?.monitors?.usd?.price, json?.monitors?.bcv?.price,
    json?.data?.promedio, json?.data?.price,
    Array.isArray(json) ? json.find((x) => /oficial|bcv/i.test(`${x?.fuente ?? ''}${x?.nombre ?? ''}`))?.promedio : undefined,
  ];
  for (const c of candidates) {
    const n = typeof c === 'string' ? Number(c.replace(/\./g, '').replace(',', '.')) : Number(c);
    // La tasa oficial en Bs por USD es de dos o tres cifras enteras o más; un valor absurdo se descarta.
    if (Number.isFinite(n) && n > 1 && n < 100000) return Math.round(n * 10000) / 10000;
  }
  return null;
}

/** Fecha (AAAA-MM-DD) en hora de Caracas. */
export function caracasDate(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Caracas', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** Fecha de vigencia: la que informe la fuente (en hora de Caracas) o, si no hay, hoy. */
export function validDateFrom(json, now = new Date()) {
  const raw = json?.current?.date ?? json?.fechaActualizacion ?? json?.last_update ?? json?.fecha ?? json?.date;
  // «2026-12-02» (solo fecha) ya es la fecha de vigencia: no se convierte de zona horaria.
  if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) return raw.trim();
  const t = typeof raw === 'string' ? Date.parse(raw) : NaN;
  return Number.isFinite(t) ? caracasDate(new Date(t)) : caracasDate(now);
}
