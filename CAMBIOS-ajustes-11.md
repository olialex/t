# Ajustes 11 (alineación de formularios)

Instala encima de ajustes-10: `unzip -o ajustes-11.zip -d .` (solo 2 archivos + este .md).

## Causa del desnivel
En una fila de dos campos (ej. «Tasa» y «Símbolo»), si uno llevaba un texto de ayuda largo, el otro se estiraba para igualar el alto y su input crecía. Además las columnas `1fr 1fr` se ensanchaban según el texto.

## Arreglo (src/styles/admin.css, afecta a todo el panel)
- Cada campo arranca arriba y no reparte el alto sobrante: etiqueta, input y ayuda quedan pegados.
- Columnas iguales (`minmax(0,1fr)`) y campos alineados por arriba en todas las filas de dos columnas (Ajustes, Apariencia, Asistente, Producto, Redes…).
- Barras de herramientas: inputs, selects, botones pequeños y pills miden lo mismo (38 px) y se centran.
- Formulario «Nueva categoría»: campos y botón «Crear» alineados por la base (clase `form-row`).

Medido en maqueta con el CSS real: inputs de Tasa/Símbolo 42/42 px a la misma altura y ancho; fila de categorías 42/42/42; barra de herramientas 38 ×4.

## Límite
No puedo abrir tu panel real; si ves otro desnivel, mándame captura de esa pantalla.
