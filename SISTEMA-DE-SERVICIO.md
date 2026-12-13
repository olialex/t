# Sistema de servicio — 2 paquetes

> La tabla vive en **un solo archivo**: `src/lib/service.ts`. Cambia una fila ahí y cambian la tarjeta «Mi plan» (dueño) y la pestaña «Planes» (superadmin). `tests/service.test.ts` falla si la tabla contradice las reglas reales de `plans.ts`.

**Regla de oro:** cada tienda ve **solo** lo que su plan incluye. Nada de candados ni «mejora tu plan» dentro del panel.

## Capas
| Capa | Quién | Qué controla |
|---|---|---|
| Plataforma | Superadmin | Diseño base, fuentes e iconos, tasa oficial, plan y estado de cada tienda |
| Marca | Dueño | Su marca, contenido y catálogo, dentro de su plan |
| Operación | Empleado | Stock y pedidos |

## Paquetes (`tenants.plan`: `basic` = Esencial, `pro` = Pro; los antiguos `max` cuentan como Pro)
| | Esencial | Pro |
|---|---|---|
| Catálogo, pedidos por WhatsApp, productos, inventario, ofertas, precio en Bs | ✓ | ✓ |
| Logo, banner, color de acento, mostrar/ocultar secciones | ✓ | ✓ |
| Slides de portada | 3 | 5 |
| Categorías, colecciones y orden de productos | ✓ | ✓ |
| Personalización detallada, fuentes, reordenar secciones, colecciones por temporada, pie de página | — | ✓ |
| Asistente (chat para clientes y del panel) | — | ✓ |
| Fichas de producto con IA | — | ✓ **sin límite** |
| Empleados / productos | 1 / 50 *(propuesta, sin aplicar)* | 3 / ilimitado *(propuesta, sin aplicar)* |

IA: Pro la incluye sin límite. En Esencial no aparece en el panel; si el superadmin asigna un complemento (`ai_plan = basic`, 100/mes) solo se aplica en el servidor.

## Qué tan real es cada fila
- **Base de datos**: personalización detallada, secciones, tasa oficial, plan/estado, iconos y fuentes.
- **Solo interfaz**: inventario, fichas con IA, límite de slides.
- **Propuesta**: límite de empleados y de productos.

## Pendiente por decidir
1. ¿Aplicamos ya en la base de datos los límites de empleados y productos?
2. ¿Qué parte del diseño queda solo para el superadmin?
3. ¿Botón «Solicitar cambio de plan» para el dueño?
