<script lang="ts">
  import { tick } from 'svelte';
  import Dialog from './Dialog.svelte';
  import Icon from './Icon.svelte';
  import RateBadge from './RateBadge.svelte';
  import type { CheckoutConfig, MoneyConfig } from '../types.ts';
  import { cart, changeQty, removeFromCart, clearCart, closePanel, panel } from '../stores/index.ts';
  import { cartMetrics, describeSelections } from '../lib/cart.ts';
  import { formatPrice, formatRateBadge, formatSecondary } from '../lib/format.ts';
  import {
    buildOrderMessage,
    buildWhatsAppUrl,
    makeOrderCode,
    validateCheckout,
    type CheckoutErrors,
  } from '../lib/whatsapp.ts';

  let {
    storeName,
    storeSlug,
    money,
    checkout,
  }: { storeName: string; storeSlug: string; money: MoneyConfig; checkout: CheckoutConfig } = $props();

  type Step = 'bag' | 'form' | 'done';
  let step: Step = $state('bag');
  let name = $state('');
  let fulfillment = $state('');
  let note = $state('');
  let errors: CheckoutErrors = $state({});
  let sentUrl = $state('');
  let sentCode = $state('');
  let heading: HTMLHeadingElement | undefined = $state();

  const metrics = $derived(cartMetrics($cart, checkout.freeShippingFrom));
  const secondary = $derived(formatSecondary(metrics.subtotal, money));

  // Si el carrito se vacía en el paso del formulario, volvemos a la bolsa.
  $effect(() => {
    if ($cart.length === 0 && step === 'form') step = 'bag';
  });

  // Si cierran la bolsa estando en "Pedido enviado", la próxima vez empieza limpia.
  $effect(() => {
    if ($panel !== 'cart' && step === 'done') step = 'bag';
  });

  async function goTo(next: Step) {
    step = next;
    await tick();
    heading?.focus(); // el lector de pantalla anuncia el nuevo paso
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    const result = validateCheckout({ name, fulfillment, note }, checkout.fulfillment);
    errors = result.errors;
    if (!result.valid) {
      await tick();
      (document.querySelector('#cart-form [aria-invalid="true"]') as HTMLElement | null)?.focus();
      return;
    }

    const code = makeOrderCode();
    const message = buildOrderMessage({
      storeName,
      code,
      customerName: name,
      fulfillment: fulfillment || undefined,
      note,
      items: $cart,
      subtotal: metrics.subtotal,
      money,
    });
    const url = buildWhatsAppUrl(checkout.phone, message);

    // 1) Registramos el pedido en el servidor SIN esperar la respuesta:
    //    así la ventana de WhatsApp se abre dentro del clic y el navegador no la bloquea.
    //    Si el endpoint no existe o falla, la venta igual sigue por WhatsApp.
    try {
      fetch('/api/orders', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({
          code,
          store: storeSlug,
          customer: name.trim(),
          fulfillment,
          note: note.trim(),
          items: $cart.map((i) => ({ productId: i.productId, quantity: i.quantity, selections: i.selections })),
        }),
      }).catch(() => {});
    } catch {
      /* sin red: se ignora */
    }

    // 2) Abrimos WhatsApp (en iframes restringidos puede bloquearse; el enlace queda disponible en el paso final).
    try {
      window.open(url, '_blank', 'noopener');
    } catch {
      /* sin ventana emergente: el cliente puede usar el enlace directo */
    }

    sentUrl = url;
    sentCode = code;
    clearCart();
    await goTo('done');
  }

  function finish() {
    step = 'bag';
    name = '';
    note = '';
    errors = {};
    closePanel();
  }
</script>

<Dialog id="cart" variant="right" label="Tu bolsa de compras">
  <header class="dlg-head">
    <h2 bind:this={heading} tabindex="-1">
      {#if step === 'form'}Tus datos{:else if step === 'done'}Pedido enviado{:else}Tu bolsa{/if}
    </h2>
    <button type="button" class="icon-btn" aria-label="Cerrar bolsa" onclick={closePanel}>
      <Icon name="close" />
    </button>
  </header>

  {#if step === 'done'}
    <div class="dlg-body">
      <div class="notice">
        <p class="notice-title"><Icon name="check" size={18} /> Pedido #{sentCode}</p>
        <p>
          Abrimos WhatsApp con tu pedido listo. Solo falta que pulses <strong>Enviar</strong> en el chat
          para que {storeName} lo reciba.
        </p>
      </div>
      <p class="muted small">
        ¿No se abrió?
        <a href={sentUrl} target="_blank" rel="noopener">Abrir WhatsApp de nuevo</a>
      </p>
    </div>
    <footer class="dlg-foot">
      <button type="button" class="btn btn--block" onclick={finish}>Seguir explorando</button>
    </footer>
  {:else if $cart.length === 0}
    <div class="dlg-body">
      <div class="empty">
        <Icon name="bag" size={32} />
        <p class="empty-title">Tu bolsa está vacía</p>
        <p class="muted">Añade productos y envía tu pedido por WhatsApp en un momento.</p>
        <button type="button" class="btn btn--soft" onclick={closePanel}>Ver productos</button>
      </div>
    </div>
  {:else}
    <div class="dlg-body">
      {#if metrics.freeShipping}
        <div class="progress-box">
          <p class="small" aria-live="polite">
            {#if metrics.freeShipping.reached}
              ¡Tienes envío gratis!
            {:else}
              Te faltan <strong>{formatPrice(metrics.freeShipping.remaining, money)}</strong> para envío gratis
            {/if}
          </p>
          <div
            class="progress"
            role="progressbar"
            aria-label="Progreso hacia envío gratis"
            aria-valuemin="0"
            aria-valuemax="100"
            aria-valuenow={metrics.freeShipping.percent}
          >
            <span style={`width:${metrics.freeShipping.percent}%`}></span>
          </div>
        </div>
      {/if}

      <ul class="cart-list">
        {#each $cart as item (item.key)}
          <li class="cart-item">
            <img src={item.image.src} alt="" width="72" height="90" loading="lazy" decoding="async" />
            <div class="cart-info">
              <p class="cart-name">{item.name}</p>
              {#if describeSelections(item.selections)}
                <p class="muted small">{describeSelections(item.selections)}</p>
              {/if}
              <div class="cart-row">
                <div class="stepper" role="group" aria-label={`Cantidad de ${item.name}`}>
                  <button type="button" aria-label={`Quitar una unidad de ${item.name}`} onclick={() => changeQty(item.key, -1)}>
                    <Icon name="minus" size={14} />
                  </button>
                  <span aria-live="polite">{item.quantity}</span>
                  <button type="button" aria-label={`Añadir una unidad de ${item.name}`} onclick={() => changeQty(item.key, 1)}>
                    <Icon name="plus" size={14} />
                  </button>
                </div>
                <span class="cart-price">{formatPrice(item.price * item.quantity, money)}</span>
              </div>
            </div>
            <button type="button" class="icon-btn icon-btn--sm" aria-label={`Eliminar ${item.name} de la bolsa`} onclick={() => removeFromCart(item.key)}>
              <Icon name="trash" size={16} />
            </button>
          </li>
        {/each}
      </ul>

      {#if step === 'form'}
        <form id="cart-form" class="form" novalidate onsubmit={submit}>
          <div class="field">
            <label for="co-name">Tu nombre</label>
            <input
              id="co-name"
              type="text"
              autocomplete="name"
              bind:value={name}
              aria-invalid={errors.name ? 'true' : undefined}
              aria-describedby={errors.name ? 'co-name-err' : undefined}
            />
            {#if errors.name}<p id="co-name-err" class="error" role="alert">{errors.name}</p>{/if}
          </div>

          {#if checkout.fulfillment.length > 0}
            <fieldset class="field">
              <legend>¿Cómo quieres recibirlo?</legend>
              <div class="choices">
                {#each checkout.fulfillment as option, i}
                  <label class="choice">
                    <input
                      type="radio"
                      name="fulfillment"
                      value={option}
                      bind:group={fulfillment}
                      aria-invalid={errors.fulfillment ? 'true' : undefined}
                      aria-describedby={errors.fulfillment && i === 0 ? 'co-ful-err' : undefined}
                    />
                    <span>{option}</span>
                  </label>
                {/each}
              </div>
              {#if errors.fulfillment}<p id="co-ful-err" class="error" role="alert">{errors.fulfillment}</p>{/if}
            </fieldset>
          {/if}

          <div class="field">
            <label for="co-note">Nota (opcional)</label>
            <textarea id="co-note" rows="2" bind:value={note} placeholder="Dirección, hora de retiro, dudas…"></textarea>
          </div>
        </form>
      {/if}
    </div>

    <footer class="dlg-foot">
      {#if formatRateBadge(money)}<p class="rate-line"><RateBadge {money} /></p>{/if}
      <dl class="totals">
        <div>
          <dt>Total</dt>
          <dd>
            <strong>{formatPrice(metrics.subtotal, money)}</strong>
            {#if secondary}<span class="muted small"> · {secondary}</span>{/if}
          </dd>
        </div>
      </dl>
      {#if checkout.note}<p class="muted small">{checkout.note}</p>{/if}

      {#if step === 'bag'}
        <button type="button" class="btn btn--block" onclick={() => goTo('form')}>Continuar</button>
      {:else}
        <button type="submit" form="cart-form" class="btn btn--block">
          <Icon name="chat" size={18} /> Enviar pedido por WhatsApp
        </button>
        <button type="button" class="btn btn--ghost btn--block" onclick={() => goTo('bag')}>Volver a la bolsa</button>
      {/if}
    </footer>
  {/if}
</Dialog>
