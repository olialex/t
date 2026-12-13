<script lang="ts">
  import Tip from './Tip.svelte';
  /** Equipo: el dueño añade empleados (correo → contraseña temporal), restablece su contraseña o los quita. */
  import { onMount } from 'svelte';
  import { notify, repo } from '../state.ts';
  import Icon from '../../components/Icon.svelte';
  import ConfirmDialog from './ConfirmDialog.svelte';
  import type { TeamMember } from '../../lib/server/team-api.ts';
  import type { TeamCredentials } from '../repo.ts';

  let members = $state<TeamMember[]>([]);
  let loaded = $state(false);
  let email = $state('');
  let busy = $state(false);
  let creds = $state<TeamCredentials | null>(null);
  let confirmAction = $state<{ kind: 'reset' | 'remove'; member: TeamMember } | null>(null);

  const msg = (e: unknown) => (e instanceof Error ? e.message : 'Algo salió mal.');

  onMount(async () => {
    try { members = await $repo!.teamList(); } catch (e) { notify(msg(e), 'error'); }
    loaded = true;
  });

  async function add(ev: Event) {
    ev.preventDefault();
    if (busy || !email.trim()) return;
    busy = true;
    try {
      const r = await $repo!.teamAdd(email);
      members = r.members; creds = r.credentials; email = '';
    } catch (e) { notify(msg(e), 'error'); } finally { busy = false; }
  }
  async function runConfirmedAction() {
    const act = confirmAction;
    if (!act) return;
    try {
      if (act.kind === 'reset') {
        creds = await $repo!.teamResetPassword(act.member.userId);
      } else {
        members = await $repo!.teamRemove(act.member.userId);
        notify('Empleado quitado.');
      }
      confirmAction = null;
    } catch (e) {
      notify(msg(e), 'error');
    }
  }
  async function copy() {
    if (!creds) return;
    try { await navigator.clipboard.writeText(`Correo: ${creds.email}\nContraseña temporal: ${creds.password}`); notify('Copiado.'); } catch { notify('No se pudo copiar; selecciónalo a mano.', 'error'); }
  }
</script>

<section aria-label="Equipo">
  <p class="small muted team-note">Empleados: gestionan stock y pedidos. <Tip text="Pueden ver pedidos, productos e inventario y cambiar el stock. No editan productos, apariencia ni ajustes." label="Ayuda: qué puede hacer un empleado" /></p>

  {#if creds}
    <div class="card" role="status" style="margin-bottom:12px">
      <p style="margin:0 0 6px"><b>Entrégale estos datos al empleado.</b> La contraseña solo se muestra ahora.</p>
      <p style="margin:0">Correo: <b>{creds.email}</b><br />Contraseña temporal: <b style="font-family:monospace;user-select:all">{creds.password}</b></p>
      <div class="row" style="gap:8px;margin-top:8px">
        <button type="button" class="btn sm" onclick={copy}>Copiar</button>
        <button type="button" class="btn ghost sm" onclick={() => (creds = null)}>Listo</button>
      </div>
    </div>
  {/if}

  <div class="page-col">
  <form class="card add-row" onsubmit={add}>
    <div class="field"><label for="tm-e">Añadir empleado</label>
      <input id="tm-e" type="email" autocomplete="off" placeholder="correo@ejemplo.com" bind:value={email} /></div>
    <button type="submit" class="btn" disabled={busy || !email.trim()}>{busy ? 'Añadiendo…' : 'Añadir'}</button>
  </form>
  {#if !loaded}
    <div class="skeleton" style="height:48px" role="status" aria-label="Cargando"></div>
  {:else}
    <ul class="list">
      {#each members as m (m.userId)}
        <li>
          <span>{m.email} <span class="chip {m.role === 'admin' ? 'accent' : ''}">{m.role === 'admin' ? 'Dueño' : 'Empleado'}</span></span>
          {#if m.role === 'staff'}
            <span class="row" style="gap:4px">
              <button type="button" class="btn ghost sm" onclick={() => (confirmAction = { kind: 'reset', member: m })}>Nueva contraseña</button>
              <button type="button" class="btn ghost sm" aria-label={`Quitar a ${m.email}`} onclick={() => (confirmAction = { kind: 'remove', member: m })}><Icon name="trash" size={16} />Quitar</button>
            </span>
          {/if}
        </li>
      {:else}
        <li class="muted">Todavía no hay nadie.</li>
      {/each}
    </ul>
  {/if}
  </div>
</section>

<ConfirmDialog
  open={confirmAction !== null}
  title={confirmAction?.kind === 'reset' ? 'Restablecer contraseña' : 'Quitar empleado'}
  message={confirmAction
    ? confirmAction.kind === 'reset'
      ? `¿Restablecer la contraseña de ${confirmAction.member.email}? La anterior dejará de servir.`
      : `¿Quitar a ${confirmAction.member.email} del equipo? Ya no podrá entrar al panel.`
    : ''}
  confirmLabel={confirmAction?.kind === 'reset' ? 'Restablecer' : 'Quitar'}
  danger={confirmAction?.kind === 'remove'}
  onconfirm={runConfirmedAction}
  oncancel={() => (confirmAction = null)}
/>
