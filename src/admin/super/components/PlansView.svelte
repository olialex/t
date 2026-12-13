<script lang="ts">
  /** Matriz de planes (solo lectura): qué incluye cada paquete, quién lo controla y qué tan aplicado está. */
  import { AI_DEFAULT, AI_LABEL, CAPABILITIES, GROUPS, LAYER_LABEL, PACKAGES, PACKAGE_IDS, formatValue } from '../../../lib/service.ts';
  import Tip from '../../components/Tip.svelte';

  const ENF = { db: 'Protegido en base de datos', ui: 'Solo en la interfaz', plan: 'Propuesta (aún sin aplicar)' } as const;
</script>

<div class="card plans-card">
  <h2>Planes y permisos</h2>
  <div class="tablewrap">
    <table class="plans-table">
      <thead>
        <tr>
          <th scope="col">Función</th>
          {#each PACKAGE_IDS as p (p)}<th scope="col" class="c">{PACKAGES[p].label}</th>{/each}
          <th scope="col">Controla</th>
          <th scope="col">Estado</th>
        </tr>
      </thead>
      <tbody>
        {#each GROUPS as g (g)}
          <tr class="plans-group"><th colspan="6" scope="colgroup">{g}</th></tr>
          {#each CAPABILITIES.filter((c) => c.group === g) as c (c.id)}
            <tr>
              <th scope="row"><span class="plan-lbl">{c.label}<Tip text={c.tip} label={`Qué es: ${c.label}`} /></span></th>
              {#each PACKAGE_IDS as p (p)}
                <td class="c" class:no={formatValue(c.by[p]) === '—'}>{c.group === 'Plataforma' ? '' : formatValue(c.by[p])}</td>
              {/each}
              <td><span class="chip">{LAYER_LABEL[c.layer]}</span></td>
              <td class="small muted">{ENF[c.enforced]}</td>
            </tr>
          {/each}
        {/each}
        <tr class="plans-group"><th colspan="6" scope="colgroup">Complemento de IA (se asigna por tienda)</th></tr>
        <tr>
          <th scope="row">Sugerido por paquete</th>
          {#each PACKAGE_IDS as p (p)}<td class="c">{AI_LABEL[AI_DEFAULT[p]]}</td>{/each}
          <td><span class="chip">Superadmin</span></td>
          <td class="small muted">{ENF.db}</td>
        </tr>
      </tbody>
    </table>
  </div>
</div>
