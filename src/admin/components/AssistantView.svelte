<script lang="ts">
  import { deepClone } from '../../lib/clone.ts';
  import { stableJson } from '../../lib/sync/held.ts';
  import { untrack } from 'svelte';
  import type { AssistantConfig } from '../../types.ts';
  import { buildAssistantPrompt } from '../../lib/assistant.ts';
  import { toStorefrontProduct } from '../../lib/products-admin.ts';
  import { categories, config, products, repo, saveConfig } from '../state.ts';
  import SaveBar from './SaveBar.svelte';
  import ImageUploader from './ImageUploader.svelte';
  import AdminAssistantChat from './AdminAssistantChat.svelte';
  import Locked from './Locked.svelte';
  import Tip from './Tip.svelte';

  let { lockedStoreAssistant = false }: { lockedStoreAssistant?: boolean } = $props();

  let subtab = $state<'admin' | 'storefront'>('admin');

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

<div class="pill-tabs ai-mode-tabs" role="tablist" aria-label="Modo de asistente">
  <button
    type="button"
    class="pill"
    role="tab"
    aria-selected={subtab === 'admin'}
    aria-pressed={subtab === 'admin'}
    onclick={() => (subtab = 'admin')}
  >
    Chat IA (Admin)
  </button>
  <button
    type="button"
    class="pill"
    role="tab"
    aria-selected={subtab === 'storefront'}
    aria-pressed={subtab === 'storefront'}
    onclick={() => (subtab = 'storefront')}
  >
    Asistente de tienda
  </button>
</div>

{#if subtab === 'admin'}
  <AdminAssistantChat />
{:else if lockedStoreAssistant}
  <Locked feature="Asistente para clientes" />
  {#if $repo?.demo}
    <div style="margin-top:12px">
      <button
        type="button"
        class="btn ghost sm"
        onclick={async () => {
          await $repo?.demo?.setPlan('premium');
          location.reload();
        }}
      >
        Probar plan Pro en demo
      </button>
    </div>
  {/if}
{:else}
  <div class="store-ai-grid">
    <section class="card">
      <div class="row between"><h2>Asistente virtual <Tip text="Responde las dudas de tus clientes sobre productos, precios y entregas. Siempre se presenta como asistente de IA." label="Ayuda: asistente virtual" /></h2>
        <label class="switch"><input type="checkbox" bind:checked={draft.enabled} />{draft.enabled ? 'Activado' : 'Desactivado'}</label></div>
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
        <div class="field"><label for="a-tone">Tono base</label>
          <select id="a-tone" bind:value={draft.tone}><option value="cercano">Cercano</option><option value="formal">Formal</option><option value="divertido">Divertido</option></select></div>
      </div>

      <div class="field">
        <span class="label-row"><label for="a-pers">Personalidad</label><Tip text="Opcional. Define cómo habla, sin cambiar precios ni reglas de la tienda." label="Ayuda: personalidad" /></span>
        <textarea
          id="a-pers"
          maxlength={600}
          bind:value={draft.personality}
          placeholder="Ej: Eres Sofía, amable y experta en regalos minimalistas. Das ideas concretas sin presionar."
          style="min-height:72px"
        ></textarea>
      </div>

      <div class="field">
        <span class="label-row"><span class="label">Foto del asistente</span><Tip text="Opcional. Aparece en la burbuja y en la cabecera del chat de tu tienda." label="Ayuda: foto del asistente" /></span>
        <ImageUploader
          kind="brand"
          max={1}
          altBase={draft.name || 'Asistente'}
          bind:images={() => (draft.avatar?.src ? [draft.avatar] : []), (v) => (draft.avatar = v[v.length - 1])}
        />
      </div>

      <div class="field"><label for="a-wel">Mensaje de bienvenida</label><textarea id="a-wel" bind:value={draft.welcome} style="min-height:70px"></textarea></div>
      <label class="switch"><input type="checkbox" bind:checked={draft.showBubble} />Mostrar la burbuja de chat en la tienda</label>
    </section>

    <section class="card">
      <h2>Lo que debe saber</h2>
      <div class="field" style="margin-top:10px">
        <span class="label-row"><label for="a-know">Información de tu negocio</label><Tip text="Ya conoce tus productos, precios, stock y categorías. Agrega lo demás: horarios, zonas de entrega, formas de pago, garantías." label="Ayuda: información del negocio" /></span>
        <textarea id="a-know" bind:value={draft.knowledge} placeholder="Horarios, zonas de entrega, formas de pago, garantías…"></textarea>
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

    <section class="card store-ai-wide">
      <div class="row between"><h2>Instrucciones de la IA <Tip text="Se generan solas con tus productos y categorías y se actualizan con cada cambio." label="Ayuda: instrucciones" /></h2><button type="button" class="btn ghost sm" aria-expanded={showPrompt} onclick={() => (showPrompt = !showPrompt)}>{showPrompt ? 'Ocultar' : 'Ver'}</button></div>
      {#if showPrompt}<pre style="white-space:pre-wrap;font-size:.8rem;max-height:320px;overflow:auto;background:var(--a-bg);padding:12px;border-radius:8px;margin-top:10px" tabindex="0">{prompt}</pre>{/if}
    </section>
  </div>

  <SaveBar {dirty} {busy} onsave={save} ondiscard={reset} />
{/if}

<style>
  .ai-mode-tabs {
    flex-wrap: wrap;
    overflow-x: visible;
    margin-bottom: 8px;
    padding-bottom: 0;
  }
  .store-ai-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
    max-width: 900px;
  }
  .store-ai-grid > .card {
    margin-top: 0;
  }
  .store-ai-wide {
    grid-column: 1 / -1;
  }
</style>

