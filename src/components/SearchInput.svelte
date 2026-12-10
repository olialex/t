<script lang="ts">
  import Icon from './Icon.svelte';

  let {
    id,
    label,
    placeholder = 'Buscar…',
    value = $bindable(''),
    inputEl = $bindable<HTMLInputElement | undefined>(undefined),
    className = '',
    clearable = false,
    oninput,
    onsubmit,
    onclear,
  }: {
    id: string;
    label: string;
    placeholder?: string;
    value?: string;
    inputEl?: HTMLInputElement | undefined;
    className?: string;
    clearable?: boolean;
    oninput?: (value: string) => void;
    onsubmit?: (event: SubmitEvent) => void;
    onclear?: () => void;
  } = $props();

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    onsubmit?.(event);
  }

  function handleInput(event: Event) {
    const next = (event.currentTarget as HTMLInputElement).value;
    value = next;
    oninput?.(next);
  }

  function clear() {
    value = '';
    oninput?.('');
    onclear?.();
    inputEl?.focus();
  }
</script>

<form class={`search${className ? ` ${className}` : ''}`} role="search" onsubmit={handleSubmit}>
  <label for={id} class="sr-only">{label}</label>
  <Icon name="search" size={18} />
  <input
    {id}
    bind:this={inputEl}
    type="search"
    {placeholder}
    autocomplete="off"
    {value}
    oninput={handleInput}
  />
  {#if clearable && value.trim()}
    <button
      type="button"
      class="icon-btn icon-btn--sm"
      aria-label="Limpiar búsqueda"
      onclick={clear}
    >
      <Icon name="close" size={16} />
    </button>
  {/if}
</form>
