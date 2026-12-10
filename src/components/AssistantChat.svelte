<script lang="ts">
  /**
   * Asesor de ventas interactivo de la tienda:
   *  - Conversación cercana con Gemini (vía /api/assistant).
   *  - Slide horizontal de productos recomendados con botones reales de "Ver" y "Añadir".
   *  - Botones de recorrido tipo embudo hacia colecciones, categorías, ofertas o catálogo filtrado.
   *  - En móvil se posa sobre la barra inferior y se adapta a visualViewport cuando aparece el teclado.
   */
  import { onMount, tick } from 'svelte';
  import { get } from 'svelte/store';
  import Icon from './Icon.svelte';
  import type { Img, MoneyConfig, Product } from '../types.ts';
  import type { AssistantAction } from '../lib/ai/gemini.ts';
  import {
    clearChatCache,
    readChatCache,
    storefrontChatCacheKey,
    writeChatCache,
  } from '../lib/ai/chat-cache.ts';
  import { DEFAULT_FILTERS, isOnSale } from '../lib/filters.ts';
  import { formatPrice } from '../lib/format.ts';
  import { safeCssBgUrl } from '../lib/urls.ts';
  import { addToCart, catalogReady, filters, openPanel, openProduct, showToast } from '../stores/index.ts';

  let {
    store,
    name,
    welcome,
    avatar,
    faqs = [],
    whatsappUrl = '',
    money,
  }: {
    store: string;
    name: string;
    welcome: string;
    avatar?: Img;
    faqs?: { q: string; a: string }[];
    whatsappUrl?: string;
    money: MoneyConfig;
    base?: string;
  } = $props();

  interface Msg {
    role: 'user' | 'assistant';
    content: string;
    products?: Product[];
    actions?: AssistantAction[];
    error?: boolean;
  }

  let open = $state(false);
  let text = $state('');
  let busy = $state(false);
  let msgs = $state<Msg[]>([]);
  let justAdded = $state<Record<string, boolean>>({});
  let list: HTMLElement | undefined = $state();
  let input: HTMLTextAreaElement | undefined = $state();
  let launcher: HTMLButtonElement | undefined = $state();

  let vpHeight = $state(0);
  let vpTop = $state(0);
  let isCompact = $state(false);

  const MAX = 500;
  const cacheKey = $derived(storefrontChatCacheKey(store));
  const avatarSrc = $derived(avatar?.src ? safeCssBgUrl(avatar.src) : null);
  const suggestions = $derived(faqs.map((f) => f.q).filter(Boolean).slice(0, 3));

  function persistMsgs() {
    if (typeof localStorage === 'undefined') return;
    writeChatCache(
      localStorage,
      cacheKey,
      msgs.filter((m) => !m.error),
    );
  }

  function clearHistory() {
    if (busy) return;
    msgs = [];
    if (typeof localStorage !== 'undefined') clearChatCache(localStorage, cacheKey);
    input?.focus();
  }

  onMount(() => {
    if (typeof localStorage === 'undefined') return;
    const cached = readChatCache<Msg>(localStorage, cacheKey);
    if (cached.length) msgs = cached;
  });

  function syncViewport() {
    if (typeof window === 'undefined') return;
    const isMobile = window.matchMedia('(max-width: 759px)').matches;
    const vv = window.visualViewport;
    const h = vv ? Math.round(vv.height) : window.innerHeight;
    const top = vv ? Math.round(vv.offsetTop) : 0;
    vpHeight = h;
    vpTop = top;
    isCompact = isMobile && (h <= 540 || window.innerHeight - h > 110);
  }

  $effect(() => {
    if (!open || typeof window === 'undefined') return;
    syncViewport();
    const onResize = () => {
      syncViewport();
      if (isCompact) void scroll();
    };
    const vv = window.visualViewport;
    vv?.addEventListener('resize', onResize);
    vv?.addEventListener('scroll', onResize);
    window.addEventListener('resize', onResize);
    return () => {
      vv?.removeEventListener('resize', onResize);
      vv?.removeEventListener('scroll', onResize);
      window.removeEventListener('resize', onResize);
    };
  });

  function resizeInput() {
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 96)}px`;
  }

  async function toggle(next = !open) {
    open = next;
    if (open) {
      syncViewport();
      await tick();
      resizeInput();
      input?.focus();
      void scroll();
    } else {
      isCompact = false;
      launcher?.focus();
    }
  }

  async function scroll(toStartOfLastAssistant = false) {
    await tick();
    if (!list) return;
    if (toStartOfLastAssistant) {
      const last = list.lastElementChild as HTMLElement | null;
      if (last) {
        list.scrollTop = Math.max(0, last.offsetTop - 12);
        return;
      }
    }
    list.scrollTop = list.scrollHeight;
  }

  function inspectProduct(p: Product) {
    openProduct(p);
  }

  function quickAdd(p: Product) {
    if (!p.inStock) return;
    if (p.options?.some((o) => o.required)) {
      openProduct(p);
      return;
    }
    addToCart(p);
    justAdded = { ...justAdded, [p.id]: true };
    setTimeout(() => {
      const next = { ...justAdded };
      delete next[p.id];
      justAdded = next;
    }, 1800);
    showToast(`«${p.name}» añadido a la bolsa`, { label: 'Ver bolsa', run: () => openPanel('cart') });
  }

  function canFilterInPlace(a: AssistantAction): boolean {
    return get(catalogReady) && (a.kind === 'category' || a.kind === 'offers' || a.kind === 'catalog');
  }

  function runInPlaceAction(a: AssistantAction) {
    filters.set({
      ...DEFAULT_FILTERS,
      category: a.categoryId ?? 'all',
      query: a.query ?? '',
      onlyOffers: a.kind === 'offers',
    });
    if (window.matchMedia('(max-width: 759px)').matches) {
      void toggle(false);
    }
    document.getElementById('catalogo')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    history.replaceState(null, '', '#catalogo');
  }

  function actionIcon(kind: AssistantAction['kind']): string {
    if (kind === 'offers') return 'tag';
    if (kind === 'collection' || kind === 'collections') return 'sparkles';
    return 'grid';
  }

  function slideBy(container: Element | null, dir: -1 | 1) {
    if (!container) return;
    container.scrollBy({ left: dir * 210, behavior: 'smooth' });
  }

  async function send(raw = text) {
    const content = raw.trim().slice(0, MAX);
    if (!content || busy) return;
    text = '';
    if (input) input.style.height = 'auto';
    msgs.push({ role: 'user', content });
    persistMsgs();
    busy = true;
    void scroll();
    try {
      // Solo viajan los mensajes reales (sin errores ni tarjetas) para mantener limpio el historial.
      const history = msgs.filter((m) => !m.error).map(({ role, content }) => ({ role, content }));
      const res = await fetch('/api/assistant', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ store, messages: history }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        text?: string;
        products?: Product[];
        actions?: AssistantAction[];
        message?: string;
      };
      if (res.ok && data.ok && data.text) {
        msgs.push({
          role: 'assistant',
          content: data.text,
          products: Array.isArray(data.products) ? data.products : undefined,
          actions: Array.isArray(data.actions) ? data.actions : undefined,
        });
        persistMsgs();
      } else {
        msgs.push({ role: 'assistant', content: data.message || 'El asistente no pudo responder ahora.', error: true });
      }
    } catch {
      msgs.push({ role: 'assistant', content: 'No hay conexión. Inténtalo de nuevo.', error: true });
    } finally {
      busy = false;
      const last = msgs[msgs.length - 1];
      void scroll(last?.role === 'assistant' && !last.error);
      input?.focus();
    }
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); }
    if (e.key === 'Escape') void toggle(false);
  }
</script>

<svelte:window onkeydown={(e) => { if (open && e.key === 'Escape' && !document.querySelector('dialog[open]')) void toggle(false); }} />

<button
  bind:this={launcher}
  type="button"
  class="ai-launch"
  aria-expanded={open}
  aria-controls="ai-chat"
  aria-label={open ? `Cerrar chat con ${name}` : `Abrir chat con ${name}`}
  onclick={() => toggle()}
>
  {#if open}
    <Icon name="close" size={22} />
  {:else if avatarSrc}
    <img class="ai-launch-avatar" src={avatarSrc} alt="" width="28" height="28" />
  {:else}
    <Icon name="chat" size={22} />
  {/if}
  <span class="ai-launch-text">{open ? 'Cerrar' : name}</span>
</button>

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="ai-backdrop" onclick={() => toggle(false)}></div>
  <section
    id="ai-chat"
    class="ai-panel"
    class:is-compact={isCompact}
    style:--vvh={vpHeight ? `${vpHeight}px` : undefined}
    style:--vvt={`${vpTop}px`}
    role="dialog"
    aria-label={`Chat con ${name}`}
    aria-modal="false"
  >
    <header class="ai-head">
      <div class="ai-persona">
        <span class="ai-avatar" aria-hidden="true">
          {#if avatarSrc}
            <img class="ai-avatar-img" src={avatarSrc} alt="" width="38" height="38" />
          {:else}
            <Icon name="chat" size={19} />
          {/if}
        </span>
        <div class="ai-id">
          <strong class="ai-title">{name}</strong>
          <span class="ai-sub">Asesor de compras</span>
        </div>
      </div>
      <div class="ai-head-actions">
        {#if msgs.length > 0}
          <button
            type="button"
            class="ai-head-btn ai-clear-btn"
            aria-label="Limpiar chat"
            title="Limpiar chat"
            disabled={busy}
            onclick={clearHistory}
          >
            <Icon name="trash" size={18} />
          </button>
        {/if}
        {#if whatsappUrl}
          <a class="ai-head-btn" href={whatsappUrl} target="_blank" rel="noopener" aria-label="Escribir por WhatsApp" title="Escribir por WhatsApp">
            <Icon name="whatsapp" size={19} />
          </a>
        {/if}
        <button type="button" class="ai-head-btn" aria-label="Cerrar el chat" onclick={() => toggle(false)}>
          <Icon name="close" size={20} />
        </button>
      </div>
    </header>

    <div class="ai-list" bind:this={list} role="log" aria-live="polite" aria-relevant="additions">
      <p class="ai-msg bot">{welcome}</p>
      {#each msgs as m, i (`${i}:${m.role}`)}
        <div class="ai-turn" class:is-me={m.role === 'user'}>
          <p class="ai-msg" class:me={m.role === 'user'} class:bot={m.role === 'assistant'} class:err={m.error}>{m.content}</p>

          {#if m.role === 'assistant' && m.products && m.products.length > 0}
            <div class="ai-carousel-wrap" role="region" aria-label="Productos recomendados">
              {#if m.products.length > 1}
                <div class="ai-carousel-bar">
                  <span class="ai-carousel-label">Sugerencias para ti</span>
                  <div class="ai-carousel-nav">
                    <button
                      type="button"
                      class="ai-slide-btn"
                      aria-label="Anterior"
                      onclick={(e) => slideBy((e.currentTarget.closest('.ai-carousel-wrap')?.querySelector('.ai-carousel')) ?? null, -1)}
                    >
                      <Icon name="left" size={14} />
                    </button>
                    <button
                      type="button"
                      class="ai-slide-btn"
                      aria-label="Siguiente"
                      onclick={(e) => slideBy((e.currentTarget.closest('.ai-carousel-wrap')?.querySelector('.ai-carousel')) ?? null, 1)}
                    >
                      <Icon name="right" size={14} />
                    </button>
                  </div>
                </div>
              {/if}

              <div class="ai-carousel">
                {#each m.products as p (p.id)}
                  <article class="ai-card" class:is-out={!p.inStock}>
                    <button
                      type="button"
                      class="ai-card-media"
                      aria-label={`Ver ${p.name}`}
                      onclick={() => inspectProduct(p)}
                    >
                      {#if p.image.thumb || p.image.src}
                        <img src={p.image.thumb || p.image.src} alt="" width="180" height="140" loading="lazy" decoding="async" />
                      {:else}
                        <span class="ai-card-empty" aria-hidden="true">
                          <Icon name="bag" size={24} />
                        </span>
                      {/if}
                      {#if !p.inStock}
                        <span class="ai-card-tag is-out">Agotado</span>
                      {:else if isOnSale(p)}
                        <span class="ai-card-tag is-sale">Oferta</span>
                      {/if}
                    </button>
                    <div class="ai-card-body">
                      <button type="button" class="ai-card-name" onclick={() => inspectProduct(p)}>{p.name}</button>
                      <p class="ai-card-price">
                        <span>{formatPrice(p.price, money)}</span>
                        {#if isOnSale(p) && p.compareAtPrice}
                          <s>{formatPrice(p.compareAtPrice, money)}</s>
                        {/if}
                      </p>
                      <div class="ai-card-btns">
                        <button type="button" class="ai-btn-ver" onclick={() => inspectProduct(p)}>Ver</button>
                        <button
                          type="button"
                          class="ai-btn-add"
                          class:is-added={!!justAdded[p.id]}
                          disabled={!p.inStock}
                          onclick={() => quickAdd(p)}
                        >
                          {#if !p.inStock}
                            Agotado
                          {:else if justAdded[p.id]}
                            En bolsa
                          {:else}
                            Añadir
                          {/if}
                        </button>
                      </div>
                    </div>
                  </article>
                {/each}
              </div>
            </div>
          {/if}

          {#if m.role === 'assistant' && m.actions && m.actions.length > 0}
            <div class="ai-actions" role="group" aria-label="Explorar en la tienda">
              {#each m.actions as a (`${a.kind}:${a.href}`)}
                {#if canFilterInPlace(a)}
                  <button type="button" class="ai-action-btn" onclick={() => runInPlaceAction(a)}>
                    <Icon name={actionIcon(a.kind)} size={14} />
                    <span>{a.label}</span>
                    <Icon name="right" size={14} />
                  </button>
                {:else}
                  <a class="ai-action-btn" href={a.href}>
                    <Icon name={actionIcon(a.kind)} size={14} />
                    <span>{a.label}</span>
                    <Icon name="right" size={14} />
                  </a>
                {/if}
              {/each}
            </div>
          {/if}
        </div>
      {/each}

      {#if busy}
        <p class="ai-msg bot ai-typing" aria-label="Escribiendo">
          <span></span><span></span><span></span>
        </p>
      {/if}
      {#if msgs.length === 0 && suggestions.length}
        <div class="ai-chips">
          {#each suggestions as q (q)}
            <button type="button" onclick={() => send(q)}>
              <span>{q}</span>
              <Icon name="right" size={14} />
            </button>
          {/each}
        </div>
      {/if}
    </div>

    <footer class="ai-foot">
      <form class="ai-form" onsubmit={(e) => { e.preventDefault(); void send(); }}>
        <label class="sr-only" for="ai-input">Escribe tu pregunta</label>
        <textarea
          id="ai-input"
          bind:this={input}
          bind:value={text}
          rows="1"
          maxlength={MAX}
          placeholder="¿Qué buscas o para quién es?"
          oninput={resizeInput}
          onfocus={() => setTimeout(() => void scroll(), 120)}
          onkeydown={onKey}
        ></textarea>
        <button type="submit" class="ai-send" disabled={busy || !text.trim()} aria-label="Enviar mensaje" title="Enviar">
          <Icon name="send" size={17} />
        </button>
      </form>
      {#if whatsappUrl && !isCompact}
        <p class="ai-wa">
          <a href={whatsappUrl} target="_blank" rel="noopener">¿Prefieres hablar directo? Escríbenos por WhatsApp</a>
        </p>
      {/if}
    </footer>
  </section>
{/if}

<style>
  .ai-launch {
    position: fixed;
    z-index: 55;
    right: 16px;
    bottom: 16px;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 48px;
    padding: 0 18px;
    border: 0;
    border-radius: 999px;
    cursor: pointer;
    font: inherit;
    font-weight: 600;
    background: var(--accent);
    color: var(--on-accent);
    box-shadow: 0 8px 24px rgb(0 0 0 / 0.18);
    transition: transform 0.16s var(--ease), box-shadow 0.16s var(--ease);
  }
  .ai-launch:hover {
    transform: translateY(-1px);
    box-shadow: 0 10px 28px rgb(0 0 0 / 0.22);
  }
  .ai-launch:focus-visible,
  .ai-head-btn:focus-visible,
  .ai-send:focus-visible,
  .ai-chips button:focus-visible,
  .ai-action-btn:focus-visible,
  .ai-slide-btn:focus-visible,
  .ai-btn-ver:focus-visible,
  .ai-btn-add:focus-visible,
  .ai-card-media:focus-visible,
  .ai-card-name:focus-visible {
    outline: 3px solid var(--accent-ink);
    outline-offset: 2px;
  }

  .ai-launch[aria-expanded='true'] { display: none; }

  .ai-backdrop { display: none; }

  .ai-panel {
    position: fixed;
    z-index: 70;
    top: 0;
    right: 0;
    bottom: 0;
    width: min(440px, 100vw);
    height: 100dvh;
    display: flex;
    flex-direction: column;
    background: var(--bg);
    color: var(--text);
    border: 0;
    border-left: 1px solid var(--line);
    border-radius: var(--radius-lg) 0 0 var(--radius-lg);
    box-shadow: -12px 0 36px rgb(0 0 0 / 0.14);
    overflow: hidden;
    overscroll-behavior: contain;
  }

  .ai-head {
    flex: none;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    padding: 12px 12px 12px 16px;
    background: var(--bg);
    color: var(--text);
    border-bottom: 1px solid var(--line);
  }
  .ai-persona {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .ai-avatar {
    display: grid;
    place-items: center;
    flex: none;
    width: 38px;
    height: 38px;
    border-radius: 50%;
    overflow: hidden;
    background: var(--accent-soft);
    color: var(--accent-ink);
  }
  .ai-avatar-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .ai-launch-avatar {
    width: 28px;
    height: 28px;
    border-radius: 50%;
    object-fit: cover;
    display: block;
    border: 1.5px solid rgb(255 255 255 / 0.65);
  }
  .ai-id { display: grid; min-width: 0; }
  .ai-title {
    font-size: 0.96875rem;
    font-weight: 700;
    line-height: 1.2;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ai-sub {
    font-size: 0.8125rem;
    color: var(--muted);
    line-height: 1.25;
  }
  .ai-head-actions {
    display: flex;
    align-items: center;
    gap: 2px;
    flex: none;
  }
  .ai-head-btn {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--muted);
    cursor: pointer;
    text-decoration: none;
    transition: background 0.15s, color 0.15s;
  }
  .ai-head-btn:hover { background: var(--surface); color: var(--text); }

  .ai-list {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    background: color-mix(in srgb, var(--surface) 75%, var(--bg));
    overscroll-behavior: contain;
  }
  .ai-turn {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    min-width: 0;
  }
  .ai-turn.is-me { align-items: flex-end; }

  .ai-msg {
    margin: 0;
    padding: 10px 14px;
    max-width: 88%;
    line-height: 1.45;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font-size: 0.9375rem;
  }
  .ai-msg.bot {
    align-self: flex-start;
    background: var(--bg);
    color: var(--text);
    border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
    border-radius: 18px 18px 18px 6px;
    box-shadow: 0 1px 2px rgb(0 0 0 / 0.04);
  }
  .ai-msg.me {
    align-self: flex-end;
    background: var(--accent);
    color: var(--on-accent);
    border-radius: 18px 18px 6px 18px;
  }
  .ai-msg.err {
    background: #fef2f2;
    color: #991b1b;
    border-color: #fecaca;
  }

  /* ---------- Slide de productos dentro del chat ---------- */
  .ai-carousel-wrap {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }
  .ai-carousel-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-inline: 2px;
  }
  .ai-carousel-label {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--muted);
  }
  .ai-carousel-nav { display: none; gap: 4px; }
  @media (min-width: 760px) {
    .ai-carousel-nav { display: flex; }
  }
  .ai-slide-btn {
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    padding: 0;
    border: 1px solid var(--line);
    border-radius: 50%;
    background: var(--bg);
    color: var(--muted);
    cursor: pointer;
  }
  .ai-slide-btn:hover { color: var(--text); border-color: var(--text); }

  .ai-carousel {
    display: flex;
    gap: 8px;
    overflow-x: auto;
    scroll-snap-type: x mandatory;
    padding: 2px 2px 4px;
    scrollbar-width: none;
  }
  .ai-carousel::-webkit-scrollbar { display: none; }

  .ai-card {
    flex: 0 0 168px;
    scroll-snap-align: start;
    display: flex;
    flex-direction: column;
    background: var(--bg);
    border: 1px solid var(--line);
    border-radius: 14px;
    overflow: hidden;
    box-shadow: 0 1px 3px rgb(0 0 0 / 0.04);
  }
  .ai-card.is-out { opacity: 0.8; }
  .ai-card-media {
    position: relative;
    display: block;
    width: 100%;
    aspect-ratio: 4 / 3;
    padding: 0;
    border: 0;
    background: var(--surface);
    cursor: pointer;
    overflow: hidden;
  }
  .ai-card-media img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .ai-card-empty {
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    color: var(--muted);
    background: color-mix(in srgb, var(--accent-soft) 55%, var(--surface));
  }
  .ai-card-tag {
    position: absolute;
    left: 6px;
    top: 6px;
    padding: 2px 7px;
    border-radius: 6px;
    font-size: 0.6875rem;
    font-weight: 700;
    background: var(--bg);
    color: var(--text);
  }
  .ai-card-tag.is-sale { background: var(--accent); color: var(--on-accent); }
  .ai-card-tag.is-out { background: var(--text); color: var(--bg); }

  .ai-card-body {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 8px 9px 9px;
  }
  .ai-card-name {
    border: 0;
    padding: 0;
    background: transparent;
    color: var(--text);
    text-align: left;
    font-size: 0.8125rem;
    font-weight: 600;
    line-height: 1.25;
    cursor: pointer;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .ai-card-name:hover { text-decoration: underline; }
  .ai-card-price {
    margin: 0;
    display: flex;
    align-items: baseline;
    gap: 5px;
    font-size: 0.875rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    color: var(--text);
  }
  .ai-card-price s { font-size: 0.75rem; font-weight: 400; color: var(--muted); }

  .ai-card-btns {
    margin-top: auto;
    padding-top: 4px;
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 5px;
  }
  .ai-btn-ver,
  .ai-btn-add {
    min-height: 34px;
    padding: 0 10px;
    border-radius: 9px;
    font-size: 0.78125rem;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.14s, border-color 0.14s, color 0.14s;
  }
  .ai-btn-ver {
    border: 1px solid var(--line);
    background: var(--bg);
    color: var(--text);
  }
  .ai-btn-ver:hover { background: var(--surface); border-color: var(--text); }
  .ai-btn-add {
    border: 1px solid transparent;
    background: var(--accent);
    color: var(--on-accent);
  }
  .ai-btn-add:hover:not(:disabled):not(.is-added) { background: var(--accent-hover); }
  .ai-btn-add.is-added {
    background: var(--accent-soft);
    color: var(--accent-ink);
    border-color: color-mix(in srgb, var(--accent) 28%, transparent);
  }
  .ai-btn-add:disabled { opacity: 0.5; cursor: not-allowed; }

  /* ---------- Botones de recorrido / embudo en tienda ---------- */
  .ai-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    width: 100%;
  }
  .ai-action-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 36px;
    padding: 6px 11px;
    border: 1px solid color-mix(in srgb, var(--accent) 30%, var(--line));
    border-radius: 12px;
    background: var(--bg);
    color: var(--accent-ink);
    font: inherit;
    font-size: 0.8125rem;
    font-weight: 600;
    text-decoration: none;
    cursor: pointer;
    transition: background 0.15s, border-color 0.15s, transform 0.12s;
  }
  .ai-action-btn:hover {
    background: var(--accent-soft);
    border-color: var(--accent-ink);
  }

  .ai-typing {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 13px 16px;
  }
  .ai-typing span {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--muted);
    opacity: 0.45;
  }
  @media (prefers-reduced-motion: no-preference) {
    .ai-typing span { animation: ai-dot 1.1s infinite ease-in-out; }
    .ai-typing span:nth-child(2) { animation-delay: 0.15s; }
    .ai-typing span:nth-child(3) { animation-delay: 0.3s; }
  }
  @keyframes ai-dot {
    0%, 80%, 100% { opacity: 0.35; transform: translateY(0); }
    40% { opacity: 1; transform: translateY(-2px); }
  }

  .ai-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 2px;
  }
  .ai-chips button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 40px;
    padding: 8px 12px;
    border: 1px solid var(--line);
    border-radius: 14px;
    background: var(--bg);
    color: var(--text);
    font: inherit;
    font-size: 0.875rem;
    font-weight: 500;
    cursor: pointer;
    text-align: left;
    transition: border-color 0.15s, background 0.15s, color 0.15s;
  }
  .ai-chips button:hover {
    border-color: var(--accent-ink);
    background: var(--accent-soft);
    color: var(--accent-ink);
  }

  .ai-foot {
    flex: none;
    padding: 10px 12px;
    background: var(--bg);
    border-top: 1px solid var(--line);
  }
  .ai-form {
    display: flex;
    align-items: flex-end;
    gap: 6px;
    padding: 4px 4px 4px 14px;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 24px;
    transition: border-color 0.15s, background 0.15s, box-shadow 0.15s;
  }
  .ai-form:focus-within {
    background: var(--bg);
    border-color: var(--accent-ink);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 16%, transparent);
  }
  .ai-form textarea {
    flex: 1;
    min-width: 0;
    resize: none;
    max-height: 96px;
    min-height: 36px;
    padding: 7px 0;
    border: 0;
    background: transparent;
    font: inherit;
    font-size: 0.9375rem;
    line-height: 1.35;
    color: var(--text);
  }
  .ai-form textarea:focus { outline: none; }
  .ai-send {
    display: grid;
    place-items: center;
    flex: none;
    width: 40px;
    height: 40px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: var(--accent);
    color: var(--on-accent);
    cursor: pointer;
    transition: opacity 0.15s, transform 0.12s;
  }
  .ai-send:active:not(:disabled) { transform: scale(0.95); }
  .ai-send:disabled { opacity: 0.42; cursor: not-allowed; }

  .ai-wa {
    margin: 8px 0 0;
    font-size: 0.78rem;
    text-align: center;
    color: var(--muted);
  }
  .ai-wa a {
    color: var(--muted);
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .ai-wa a:hover { color: var(--accent-ink); }

  @media (max-width: 759px) {
    .ai-launch {
      bottom: calc(var(--bottom-nav-h) + 12px + env(safe-area-inset-bottom));
      width: 52px;
      height: 52px;
      padding: 0;
      justify-content: center;
      transition: bottom 0.2s var(--ease), transform 0.15s;
    }
    :global(body.has-pdp-sticky) .ai-launch {
      bottom: calc(var(--bottom-nav-h) + 74px + env(safe-area-inset-bottom));
    }
    .ai-launch-text { display: none; }

    .ai-backdrop {
      display: block;
      position: fixed;
      inset: 0;
      z-index: 69;
      background: rgb(0 0 0 / 0.42);
      overscroll-behavior: contain;
    }

    /* Pantalla completa desde el top hasta abajo por encima de la barra móvil. */
    .ai-panel {
      left: 0;
      right: 0;
      top: var(--vvt, 0px);
      bottom: auto;
      width: 100%;
      height: var(--vvh, 100dvh);
      max-height: var(--vvh, 100dvh);
      border: 0;
      border-radius: 0;
      box-shadow: none;
    }
    .ai-head {
      padding-top: calc(12px + env(safe-area-inset-top));
    }
    .ai-head-btn { width: 44px; height: 44px; }
    .ai-foot { padding-bottom: calc(10px + env(safe-area-inset-bottom)); }
    /* 16px evita que iOS Safari haga zoom automático al enfocar el campo. */
    .ai-form textarea { font-size: 1rem; }

    .ai-panel.is-compact .ai-head { padding: calc(8px + env(safe-area-inset-top)) 10px 8px 14px; }
    .ai-panel.is-compact .ai-list { padding: 10px 12px; gap: 10px; }
    .ai-panel.is-compact .ai-foot { padding: 8px 10px calc(8px + env(safe-area-inset-bottom)); }
  }

  @media (max-width: 759px) and (max-height: 540px) {
    .ai-head { padding: calc(8px + env(safe-area-inset-top)) 10px 8px 14px; }
    .ai-list { padding: 10px 12px; gap: 10px; }
    .ai-foot { padding: 8px 10px calc(8px + env(safe-area-inset-bottom)); }
    .ai-wa { display: none; }
  }

  @media (prefers-reduced-motion: no-preference) {
    .ai-panel { animation: ai-in 0.2s var(--ease); }
    .ai-backdrop { animation: ai-fade 0.2s var(--ease); }
  }
  @keyframes ai-in { from { opacity: 0; transform: translateX(16px); } }
  @media (max-width: 759px) {
    @keyframes ai-in { from { opacity: 0; transform: translateY(14px); } }
  }
  @keyframes ai-fade { from { opacity: 0; } }
</style>
