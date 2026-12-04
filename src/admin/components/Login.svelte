<script lang="ts">
  import { login, repo } from '../state.ts';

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
    <h1>Panel de gestión</h1>
    <p class="muted">Entra para administrar tu tienda.</p>
    {#if $repo?.mode === 'local'}
      <p class="chip accent" style="display:block;border-radius:10px;padding:8px 12px;line-height:1.45;margin:0 0 12px">Modo demo · contraseña: demo · prueba <b>staff@…</b> para ver el rol empleado</p>
    {/if}
    <div class="field">
      <label for="email">Correo</label>
      <input id="email" type="email" autocomplete="username" bind:value={email} required />
    </div>
    <div class="field">
      <label for="pass">Contraseña</label>
      <input id="pass" type="password" autocomplete="current-password" bind:value={password} required aria-describedby={error ? 'login-err' : undefined} />
    </div>
    {#if error}<p id="login-err" class="err" role="alert">{error}</p>{/if}
    <button type="submit" class="btn" style="width:100%" disabled={busy || !email || !password}>{busy ? 'Entrando…' : 'Entrar'}</button>
  </form>
</main>
