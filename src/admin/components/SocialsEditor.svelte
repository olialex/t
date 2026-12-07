<script lang="ts">
  /** Lista editable de redes sociales (icono, texto, enlace). La usan «Sobre nosotros» y el pie de página. */
  import type { SocialLink } from '../../types.ts';
  import Icon from '../../components/Icon.svelte';
  import IconPicker from './IconPicker.svelte';
  import { iconLibrary } from '../state.ts';
  import { MAX_SOCIALS, NETWORKS, guessNetwork, normalizeSocialHref } from '../../lib/socials.ts';

  let { socials, onchange, idBase = 'so' }: { socials: SocialLink[]; onchange: (next: SocialLink[]) => void; idBase?: string } = $props();

  const NETWORK_ICONS: [string, string][] = NETWORKS.map((n) => [n.key, n.label]);

  const add = () => { if (socials.length < MAX_SOCIALS) onchange([...socials, { label: '', href: '', network: 'instagram' }]); };
  const remove = (i: number) => onchange(socials.filter((_, k) => k !== i));
  function fix(i: number) {
    // Al salir del campo: se arregla el enlace (agrega https://) y, si era «web», se adivina la red.
    const it = socials[i]; if (!it) return;
    const href = normalizeSocialHref(it.href, it.network);
    if (!href) return;
    it.href = href.startsWith('mailto:') || href.startsWith('tel:') ? it.href : href;
    if (!it.network || it.network === 'web') it.network = guessNetwork(href);
  }
</script>

{#each socials as sc, i (i)}
  <div class="card" style="margin-bottom:8px">
    <div class="field"><span class="label">Icono</span>
      <IconPicker idBase={`${idBase}-${i}`} label="Icono de la red" value={sc.network ?? 'web'} builtin={NETWORK_ICONS} library={$iconLibrary} onpick={(val) => (sc.network = val || 'web')} /></div>
    <div class="cols2">
      <div class="field"><label for={`${idBase}-l-${i}`}>Texto <span class="muted">(opcional)</span></label><input id={`${idBase}-l-${i}`} type="text" bind:value={sc.label} placeholder="Instagram" /></div>
      <div class="field"><label for={`${idBase}-h-${i}`}>Enlace, correo o teléfono</label><input id={`${idBase}-h-${i}`} type="text" bind:value={sc.href} onblur={() => fix(i)} placeholder="instagram.com/mi_tienda" /></div>
    </div>
    <button type="button" class="btn ghost sm" onclick={() => remove(i)}><Icon name="trash" size={16} />Quitar</button>
  </div>
{/each}
<button type="button" class="btn ghost sm" disabled={socials.length >= MAX_SOCIALS} onclick={add}><Icon name="plus" size={16} />Añadir red social</button>
