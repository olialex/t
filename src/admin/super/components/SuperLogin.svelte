<script lang="ts">
  import { login, superRepo } from '../state.ts';

  let email = $state('');
  let password = $state('');
  let error = $state('');
  let busy = $state(false);

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    busy = true;
    try {
      await login(email, password);
    } catch (err) {
      error = err instanceof Error ? err.message : 'No se pudo entrar.';
    } finally {
      busy = false;
    }
  }
</script>

<main class="login" id="main">
  <form class="card" onsubmit={submit} novalidate>
    <h1>Superadmin</h1>
    <p class="muted">Acceso solo para la administración de la plataforma.</p>
    {#if $superRepo?.mode === 'local'}
      <p class="chip accent" style="display:block;border-radius:10px;padding:8px 12px;line-height:1.45;margin:0 0 12px">Modo demo · super@demo.test · contraseña: demo</p>
    {/if}
    <div class="field">
      <label for="s-email">Correo</label>
      <input id="s-email" type="email" autocomplete="username" bind:value={email} required />
    </div>
    <div class="field">
      <label for="s-pass">Contraseña</label>
      <input id="s-pass" type="password" autocomplete="current-password" bind:value={password} required aria-describedby={error ? 's-err' : undefined} />
    </div>
    {#if error}<p id="s-err" class="err" role="alert">{error}</p>{/if}
    <button type="submit" class="btn" style="width:100%" disabled={busy || !email || !password}>{busy ? 'Entrando…' : 'Entrar'}</button>
  </form>
</main>
