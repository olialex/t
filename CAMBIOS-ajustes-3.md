# Ajustes 3

`unzip -o ajustes-3.zip -d .` · no hay migraciones nuevas · `npm test`

## Colecciones (pestaña «Colecciones», solo dueño)
Crear, renombrar, elegir productos (con buscador) y borrar. Se guardan en tus tablas `collections` y `product_collections`.
Para que salgan en el inicio: engranaje de la sección «Colecciones» en Apariencia (plan premium).
Solo se guarda nombre y productos (tu tabla no tiene columnas para subtítulo ni SEO de colección).

## Equipo (pestaña «Equipo», solo dueño)
- Añadir empleado por correo: se crea su cuenta con una **contraseña temporal** (se muestra una sola vez; botón Copiar).
- «Nueva contraseña» y «Quitar» por empleado. Máximo 10. No se puede tocar al dueño.
- Un correo que ya tiene cuenta en otra tienda se rechaza (evita enlazar cuentas ajenas).
- Va por `/api/team` en el servidor con `SUPABASE_SERVICE_ROLE_KEY` (la misma de superadmin) y la función `find_user_id_by_email` que ya tienes. El servidor comprueba que quien pide sea admin activo de esa tienda (o superadmin).

## Stock del empleado
Ya estaba cubierto: el empleado puede cambiar stock e inventario (`products`, `inventory`), pero no editar productos (`products_edit`). Hay tests que lo comprueban.
