<script lang="ts">
  import { AUDIT_LABEL, type AuditEntry } from '../../../lib/super.ts';

  let { entries }: { entries: AuditEntry[] } = $props();

  const when = (iso: string) => new Date(iso).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' });
  /** Detalle legible según el tipo de acción. */
  function detail(e: AuditEntry): string {
    const d = e.detail as Record<string, unknown>;
    if (e.action === 'tenant.plan' || e.action === 'tenant.ai_plan') return `${d.from} → ${d.to}`;
    if (e.action === 'tenant.suspend' || e.action === 'tenant.archive') return d.reason ? `Motivo: ${d.reason}` : 'Sin motivo';
    if (e.action === 'tenant.create') return `Plan ${d.plan} · dueño ${d.owner}`;
    if (e.action === 'tenant.rename') return `${d.from} → ${d.to}`;
    if (e.action === 'tenant.password') return `Dueño ${d.owner}`;
    return '';
  }
</script>

{#if entries.length === 0}
  <div class="card"><p class="muted" style="margin:0">Aún no hay movimientos registrados.</p></div>
{:else}
  <ul class="card audit" aria-label="Historial de cambios">
    {#each entries as e (e.id)}
      <li>
        <span><b>{AUDIT_LABEL[e.action] ?? e.action}</b> · {e.tenantSlug}</span>
        {#if detail(e)}<span class="small">{detail(e)}</span>{/if}
        <span class="small muted">{when(e.at)} · {e.actor}</span>
      </li>
    {/each}
  </ul>
{/if}
