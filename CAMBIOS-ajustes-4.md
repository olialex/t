# Ajustes 4 (sobre tu zip tienda-pública)

`unzip -o ajustes-4.zip -d .` · sin migraciones · `npm test`

- **Iconos/fotos de categorías no se guardaban**: al publicar, `sanitizeConfig` descartaba `categoryVisuals`. Ahora se conservan (cualquier plan; el empleado no puede).
- **Vista previa de categorías**: la franja es una isla de Svelte y la vista previa solo parcheaba el HTML. Ahora el puente envía un evento y la franja se redibuja al instante (incluye iconos de la biblioteca recién elegidos).
- **«Publicar cambios» no se quitaba**: tras publicar, el servidor devuelve la configuración normalizada (valores por defecto, orden…) y quedaba distinta de lo que tenía el formulario. Ahora, si no editaste de nuevo, el formulario adopta la versión del servidor. Aplicado en Apariencia, Ajustes y Asistente.
- **Fin de colección**: ya lo tenías hecho en tu zip (CollectionDiscovery); no lo toqué.
