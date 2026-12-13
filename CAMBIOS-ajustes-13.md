# Ajustes 13 — panel compacto, una columna, tooltips y sistema de servicio

## Interfaz
- **Menos espacio**: márgenes y rellenos del panel reducidos (marco, tarjetas, acordeones, campos). En móvil casi sin marco.
- **Una sola columna** en Ajustes, Equipo y Asistente (las 2 columnas se quitaron). Ajustes tiene un **índice fijo** arriba (Pedidos · Precios · Inventario · Orden · Google · Mi plan).
- **Menos texto**: los párrafos de ayuda pasaron a **tooltips «?»** (`Tip.svelte`): funcionan con ratón, teclado (Tab, Esc cierra) y toque.
- Campos cortos en 2–3 columnas *dentro* de cada sección (envío/nota, días/proveedor, clases A/B/C).
- Nombres unificados: **Esencial / Pro / Max** (antes Básico/Premium).

## Sistema de servicio
- `src/lib/service.ts`: tabla única de paquetes, capas (superadmin / dueño / empleado) y qué tan aplicado está cada punto.
- **Mi plan** (en Ajustes): lista corta con ✓ / 🔒 «Desde Pro» y tooltip por función.
- **Superadmin → pestaña Planes**: matriz completa solo lectura.
- `SISTEMA-DE-SERVICIO.md`: la propuesta y las 6 decisiones que te tocan.
- `tests/service.test.ts`: falla si la tabla contradice las reglas reales de `plans.ts`.

## Verificado / no verificado
- Pruebas: todas pasan (excepto `admin-assistant-api`, que necesita `pnpm install`). Tipos y estructura Svelte sin errores.
- Maqueta con el CSS real en escritorio y móvil: sin desbordes, tooltips dentro de pantalla.
- **No compilé Svelte** aquí: pruébalo y dime si algo falla.
- Pendiente para la siguiente ronda: aplicar el mismo recorte de texto/tooltips al resto de pestañas (Productos, Apariencia, Colecciones, Inventario).
