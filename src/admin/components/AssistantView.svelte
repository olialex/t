<script lang="ts">
  import { deepClone } from '../../lib/clone.ts';
  import { stableJson } from '../../lib/sync/held.ts';
  import { untrack } from 'svelte';
  import type { AssistantConfig } from '../../types.ts';
  import { buildAssistantPrompt } from '../../lib/assistant.ts';
  import { toStorefrontProduct } from '../../lib/products-admin.ts';
  import { categories, config, products, saveConfig } from '../state.ts';
  import SaveBar from './SaveBar.svelte';

  const clone = <T,>(v: T): T => deepClone($state.snapshot(v)) as T;
  let draft = $state<AssistantConfig>(clone($config!.assistant));
  let busy = $state(false);
  const dirty = $derived(stableJson(draft) !== stableJson($config!.assistant));
  const reset = () => (draft = clone($config!.assistant));
  // Tras publicar, el servidor puede devolver la configuración «normalizada» (valores por defecto, orden…). Si la persona
  // no volvió a editar, se adopta esa versión; así «Publicar» no reaparece.
  let published: string | null = null;
  $effect(() => {
    void $config;
    untrack(() => {
      if (!dirty || (published !== null && stableJson(draft) === published)) { reset(); published = null; }
    });
  });

  const prompt = $derived(buildAssistantPrompt({ ...$config!, assistant: clone(draft) }, $categories, $products.filter((p) => p.active).map(toStorefrontProduct)));
  let showPrompt = $state(false);

  async function save() {
    busy = true;
    const saved = await saveConfig({ ...clone($config!), assistant: clone(draft) });
    busy = false;
    if (saved) { reset(); published = stableJson(draft); }
  }
  // ¿El servidor tiene la clave de Gemini? (solo se pregunta si está activado; la clave nunca viaja al navegador)
  let ai = $state<'checking' | 'ok' | 'missing'>('checking');
  $effect(() => {
    if (!draft.enabled) return;
    untrack(() => {
      fetch('/api/assistant')
        .then((r) => r.json())
        .then((d: { configured?: boolean }) => (ai = d.configured ? 'ok' : 'missing'))
        .catch(() => (ai = 'missing'));
    });
  });
  const addFaq = () => (draft.faqs = [...draft.faqs, { q: '', a: '' }]);
</script>

<div class="two-col">
<div class="col">
  <section class="card">
    <div class="row between"><h2>Asistente virtual</h2>
      <label class="switch"><input type="checkbox" bind:checked={draft.enabled} />{draft.enabled ? 'Activado' : 'Desactivado'}</label></div>
    <p class="muted small">Responde las dudas de tus clientes sobre productos, precios y entregas. Siempre se presenta como asistente de IA.</p>
    {#if draft.enabled}
      {#if ai === 'ok'}
        <p class="chip ok" role="status">IA conectada · aparece como burbuja en tu tienda al publicar</p>
      {:else if ai === 'missing'}
        <div class="card" role="alert" style="border-color:var(--a-warn,#c98a00)">
          <b>Falta conectar la IA.</b>
          <p class="small" style="margin:4px 0 0">La clave de Gemini es un secreto del servidor: no se escribe aquí. Configura la variable de entorno <code>GEMINI_API_KEY</code> en el servidor (o en el panel de secretos de tu hosting) y reinicia el servidor.</p>
        </div>
      {/if}
    {/if}

    <div class="cols2" style="margin-top:12px">
      <div class="field"><label for="a-name">Nombre</label><input id="a-name" type="text" bind:value={draft.name} /></div>
      <div class="field"><label for="a-tone">Tono</label>
        <select id="a-tone" bind:value={draft.tone}><option value="cercano">Cercano</option><option value="formal">Formal</option><option value="divertido">Divertido</option></select></div>
    </div>
    <div class="field"><label for="a-wel">Mensaje de bienvenida</label><textarea id="a-wel" bind:value={draft.welcome} style="min-height:70px"></textarea></div>
    <label class="switch"><input type="checkbox" bind:checked={draft.showBubble} />Mostrar la burbuja de chat en la tienda</label>
  </section>
</div>
<div class="col">

  <section class="card">
    <h2>Lo que debe saber de tu negocio</h2>
    <div class="field" style="margin-top:10px">
      <label for="a-know">Información general</label>
      <textarea id="a-know" bind:value={draft.knowledge} placeholder="Horarios, zonas de entrega, formas de pago, garantías…"></textarea>
      <span class="hint">Ya conoce tus productos, precios, stock y categorías automáticamente.</span>
    </div>
    <h3 style="margin:8px 0">Preguntas frecuentes</h3>
    {#each draft.faqs as faq, i}
      <div class="card" style="margin-bottom:10px">
        <div class="field"><label for={`fq-${i}`}>Pregunta</label><input id={`fq-${i}`} type="text" bind:value={faq.q} /></div>
        <div class="field"><label for={`fa-${i}`}>Respuesta</label><textarea id={`fa-${i}`} bind:value={faq.a} style="min-height:60px"></textarea></div>
        <button type="button" class="btn danger sm" onclick={() => (draft.faqs = draft.faqs.filter((_, k) => k !== i))}>Quitar</button>
      </div>
    {/each}
    <button type="button" class="btn ghost sm" onclick={addFaq}>+ Añadir pregunta</button>
  </section>

  <section class="card">
    <div class="row between"><h2>Instrucciones que recibirá la IA</h2><button type="button" class="btn ghost sm" aria-expanded={showPrompt} onclick={() => (showPrompt = !showPrompt)}>{showPrompt ? 'Ocultar' : 'Ver'}</button></div>
    {#if showPrompt}<pre style="white-space:pre-wrap;font-size:.8rem;max-height:320px;overflow:auto;background:var(--a-bg);padding:12px;border-radius:8px;margin-top:10px" tabindex="0">{prompt}</pre>{/if}
    <p class="small muted" style="margin-bottom:0">Se genera sola con tus productos y categorías, y se actualiza con cada cambio.</p>
  </section>
</div>
</div>

<SaveBar {dirty} {busy} onsave={save} ondiscard={reset} />
