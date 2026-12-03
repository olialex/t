<script lang="ts">
  /**
   * Chat del asistente de la tienda: burbuja flotante + ventana de conversación (no bloquea la página).
   * Habla con /api/assistant (el servidor tiene la clave de Gemini). La conversación vive solo en esta pestaña.
   */
  import { tick } from 'svelte';
  import Icon from './Icon.svelte';

  let { store, name, welcome, faqs = [], whatsappUrl = '' }: {
    store: string; name: string; welcome: string; faqs?: { q: string; a: string }[]; whatsappUrl?: string;
  } = $props();

  interface Msg { role: 'user' | 'assistant'; content: string; error?: boolean }
  let open = $state(false);
  let text = $state('');
  let busy = $state(false);
  let msgs = $state<Msg[]>([]);
  let list: HTMLElement | undefined = $state();
  let input: HTMLTextAreaElement | undefined = $state();
  let launcher: HTMLButtonElement | undefined = $state();

  const MAX = 500;
  const suggestions = $derived(faqs.map((f) => f.q).filter(Boolean).slice(0, 3));

  async function toggle(next = !open) {
    open = next;
    if (open) { await tick(); input?.focus(); }
    else launcher?.focus();
  }

  async function scroll() { await tick(); list?.scrollTo({ top: list.scrollHeight }); }

  async function send(raw = text) {
    const content = raw.trim().slice(0, MAX);
    if (!content || busy) return;
    text = '';
    msgs.push({ role: 'user', content });
    busy = true;
    void scroll();
    try {
      // Solo viajan los mensajes reales (sin los de error) para que el servidor los valide.
      const history = msgs.filter((m) => !m.error).map(({ role, content }) => ({ role, content }));
      const res = await fetch('/api/assistant', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ store, messages: history }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; text?: string; message?: string };
      if (res.ok && data.ok && data.text) msgs.push({ role: 'assistant', content: data.text });
      else msgs.push({ role: 'assistant', content: data.message || 'El asistente no pudo responder ahora.', error: true });
    } catch {
      msgs.push({ role: 'assistant', content: 'No hay conexión. Inténtalo de nuevo.', error: true });
    } finally {
      busy = false;
      void scroll();
      input?.focus();
    }
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); }
    if (e.key === 'Escape') void toggle(false);
  }
</script>

<button bind:this={launcher} type="button" class="ai-launch" aria-expanded={open} aria-controls="ai-chat" onclick={() => toggle()}>
  <Icon name="chat" size={22} />
  <span class="ai-launch-text">{name}</span>
</button>

{#if open}
  <section id="ai-chat" class="ai-panel" role="dialog" aria-label={`Chat con ${name}`} aria-modal="false">
    <header class="ai-head">
      <div><b>{name}</b><div class="ai-sub">Asistente virtual (IA)</div></div>
      <button type="button" class="ai-close" aria-label="Cerrar el chat" onclick={() => toggle(false)}><Icon name="close" size={20} /></button>
    </header>

    <div class="ai-list" bind:this={list} role="log" aria-live="polite" aria-relevant="additions">
      <p class="ai-msg bot">{welcome}</p>
      {#each msgs as m}
        <p class="ai-msg" class:me={m.role === 'user'} class:bot={m.role === 'assistant'} class:err={m.error}>{m.content}</p>
      {/each}
      {#if busy}<p class="ai-msg bot ai-typing" aria-label="Escribiendo">…</p>{/if}
      {#if msgs.length === 0 && suggestions.length}
        <div class="ai-chips">
          {#each suggestions as q}<button type="button" onclick={() => send(q)}>{q}</button>{/each}
        </div>
      {/if}
    </div>

    <form class="ai-form" onsubmit={(e) => { e.preventDefault(); void send(); }}>
      <label class="sr-only" for="ai-input">Escribe tu pregunta</label>
      <textarea id="ai-input" bind:this={input} bind:value={text} rows="1" maxlength={MAX} placeholder="Escribe tu pregunta…" onkeydown={onKey}></textarea>
      <button type="submit" class="ai-send" disabled={busy || !text.trim()} aria-label="Enviar">Enviar</button>
    </form>
    {#if whatsappUrl}<a class="ai-wa" href={whatsappUrl} target="_blank" rel="noopener">¿Prefieres hablar con la tienda? Escríbenos por WhatsApp</a>{/if}
  </section>
{/if}

<style>
  .ai-launch {
    position: fixed; z-index: 55; right: 16px; bottom: 16px; display: inline-flex; align-items: center; gap: 8px;
    min-height: 48px; padding: 0 16px; border: 0; border-radius: 999px; cursor: pointer; font: inherit; font-weight: 600;
    background: var(--accent); color: var(--on-accent); box-shadow: 0 6px 20px rgb(0 0 0 / 0.22);
  }
  .ai-launch:focus-visible, .ai-close:focus-visible, .ai-send:focus-visible, .ai-chips button:focus-visible { outline: 3px solid var(--accent-ink); outline-offset: 2px; }
  .ai-panel {
    position: fixed; z-index: 56; right: 16px; bottom: 76px; width: min(380px, calc(100vw - 32px)); height: min(560px, calc(100dvh - 110px));
    display: flex; flex-direction: column; background: var(--bg); color: var(--text); border: 1px solid var(--line);
    border-radius: var(--radius-lg); box-shadow: 0 16px 48px rgb(0 0 0 / 0.28); overflow: hidden;
  }
  .ai-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 12px 14px; background: var(--accent); color: var(--on-accent); }
  .ai-sub { font-size: 0.78rem; opacity: 0.9; }
  .ai-close { display: grid; place-items: center; width: 44px; height: 44px; border: 0; border-radius: 50%; background: transparent; color: inherit; cursor: pointer; }
  .ai-list { flex: 1; overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 8px; overscroll-behavior: contain; }
  .ai-msg { margin: 0; padding: 9px 12px; max-width: 86%; border-radius: var(--radius-sm); line-height: 1.4; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 0.95rem; }
  .ai-msg.bot { background: var(--surface); align-self: flex-start; }
  .ai-msg.me { background: var(--accent); color: var(--on-accent); align-self: flex-end; }
  .ai-msg.err { background: #fde8e8; color: #7a1d1d; }
  .ai-typing { letter-spacing: 2px; }
  .ai-chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .ai-chips button { min-height: 44px; padding: 0 12px; border: 1px solid var(--line); border-radius: 999px; background: var(--bg); color: var(--text); font: inherit; font-size: 0.88rem; cursor: pointer; text-align: left; }
  .ai-form { display: flex; gap: 8px; padding: 10px; border-top: 1px solid var(--line); align-items: flex-end; }
  .ai-form textarea { flex: 1; resize: none; max-height: 96px; min-height: 44px; padding: 10px 12px; border: 1px solid var(--line); border-radius: var(--radius-sm); font: inherit; background: var(--bg); color: var(--text); }
  .ai-send { min-height: 44px; padding: 0 14px; border: 0; border-radius: var(--radius-sm); background: var(--accent); color: var(--on-accent); font: inherit; font-weight: 600; cursor: pointer; }
  .ai-send:disabled { opacity: 0.5; cursor: not-allowed; }
  .ai-wa { display: block; padding: 8px 12px 12px; font-size: 0.8rem; color: var(--muted); text-align: center; }
  @media (max-width: 759px) {
    .ai-launch { bottom: calc(var(--bottom-nav-h) + 12px + env(safe-area-inset-bottom)); }
    .ai-launch-text { display: none; }
    .ai-launch { width: 52px; padding: 0; justify-content: center; }
    .ai-panel { right: 8px; left: 8px; width: auto; bottom: calc(var(--bottom-nav-h) + 72px + env(safe-area-inset-bottom)); height: min(520px, calc(100dvh - var(--bottom-nav-h) - 100px)); }
  }
  @media (prefers-reduced-motion: no-preference) { .ai-panel { animation: ai-in 0.18s var(--ease); } }
  @keyframes ai-in { from { opacity: 0; transform: translateY(8px); } }
</style>
