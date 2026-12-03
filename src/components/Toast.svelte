<script lang="ts">
  import { toast } from '../stores/index.ts';
</script>

<!-- Región "viva": los lectores de pantalla anuncian el mensaje cuando aparece -->
<div class="toast-region" role="status" aria-live="polite">
  {#if $toast}
    {#key $toast.id}
      <div class="toast">
        <span>{$toast.message}</span>
        {#if $toast.actionLabel && $toast.onAction}
          <button type="button" class="toast-action" onclick={() => { $toast?.onAction?.(); toast.set(null); }}>
            {$toast.actionLabel}
          </button>
        {/if}
      </div>
    {/key}
  {/if}
</div>
