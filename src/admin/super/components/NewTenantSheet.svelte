<script lang="ts">
  import Sheet from '../../components/Sheet.svelte';
  import { createTenant } from '../state.ts';
  import { AI_LABEL, AI_PLANS, PLAN_LABEL, TENANT_PLANS, slugFromName, validateNewTenant, type AiPlan, type TenantPlan } from '../../../lib/super.ts';
  import { makeUrls, storeBase } from '../../../lib/urls.ts';
  import type { CreatedTenant } from '../types.ts';
  import Credentials from './Credentials.svelte';

  let { open = $bindable(false) }: { open: boolean } = $props();

  let name = $state('');
  let slug = $state('');
  let slugTouched = $state(false);
  let plan = $state<TenantPlan>('basic');
  let aiPlan = $state<AiPlan>('off');
  let ownerEmail = $state('');
  let busy = $state(false);
  let showErrors = $state(false);
  let created = $state<CreatedTenant | null>(null);

  const check = $derived(validateNewTenant({ name, slug, plan, aiPlan, ownerEmail }));
  const err = (k: 'name' | 'slug' | 'ownerEmail') => (showErrors ? check.errors[k] : undefined);

  // Mientras no se edite a mano, la dirección sale del nombre.
  $effect(() => { if (!slugTouched) slug = slugFromName(name); });

  // Al cerrar se limpia todo (la contraseña temporal no debe quedar en pantalla).
  $effect(() => {
    if (!open) { name = ''; slug = ''; slugTouched = false; plan = 'basic'; aiPlan = 'off'; ownerEmail = ''; showErrors = false; created = null; busy = false; }
  });

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    showErrors = true;
    if (!check.valid || !check.clean) return;
    busy = true;
    created = await createTenant(check.clean);
    busy = false;
  }
</script>

<Sheet bind:open title={created ? 'Tienda creada' : 'Nueva tienda'}>
  {#if created}
    <p>La tienda <b>{created.tenant.name}</b> ya está activa.</p>
    <Credentials owner={created.owner} storeUrl={origin + makeUrls(storeBase(created.tenant.slug)).home()} panelUrl={origin + '/admin?t=' + created.tenant.slug} />
    <div class="row" style="margin-top:14px"><button type="button" class="btn" onclick={() => (open = false)}>Listo</button></div>
  {:else}
    <form onsubmit={submit} novalidate id="new-tenant">
      <div class="field">
        <label for="nt-name">Nombre de la tienda</label>
        <input id="nt-name" type="text" bind:value={name} autocomplete="off" aria-invalid={!!err('name')} aria-describedby={err('name') ? 'nt-name-e' : undefined} />
        {#if err('name')}<span id="nt-name-e" class="err" role="alert">{err('name')}</span>{/if}
      </div>
      <div class="field">
        <label for="nt-slug">Dirección (enlace)</label>
        <input id="nt-slug" type="text" bind:value={slug} oninput={() => (slugTouched = true)} autocomplete="off" autocapitalize="none" spellcheck="false" aria-invalid={!!err('slug')} aria-describedby="nt-slug-h" />
        <span id="nt-slug-h" class={err('slug') ? 'err' : 'hint'} role={err('slug') ? 'alert' : undefined}>{err('slug') ?? `Quedará así: ${origin}/${slug || 'mi-tienda'}`}</span>
      </div>
      <div class="field">
        <label for="nt-plan">Plan</label>
        <select id="nt-plan" bind:value={plan}>{#each TENANT_PLANS as p}<option value={p}>{PLAN_LABEL[p]}</option>{/each}</select>
      </div>
      <div class="field">
        <label for="nt-ai">Asistente de IA</label>
        <select id="nt-ai" bind:value={aiPlan}>{#each AI_PLANS as p}<option value={p}>{AI_LABEL[p]}</option>{/each}</select>
      </div>
      <div class="field">
        <label for="nt-owner">Correo del dueño</label>
        <input id="nt-owner" type="email" bind:value={ownerEmail} autocomplete="off" aria-invalid={!!err('ownerEmail')} aria-describedby="nt-owner-h" />
        <span id="nt-owner-h" class={err('ownerEmail') ? 'err' : 'hint'} role={err('ownerEmail') ? 'alert' : undefined}>{err('ownerEmail') ?? 'Si no tiene cuenta, se crea con una contraseña temporal que verás al terminar.'}</span>
      </div>
      <div class="row"><button type="submit" class="btn" disabled={busy}>{busy ? 'Creando…' : 'Crear tienda'}</button><button class="btn ghost" type="button" onclick={() => (open = false)}>Cancelar</button></div>
    </form>
  {/if}
</Sheet>

<script lang="ts" module>
  const origin = typeof location !== 'undefined' ? location.origin : '';
</script>
