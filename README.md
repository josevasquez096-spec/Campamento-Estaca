# Campamento de Jóvenes 2027 · Estaca Central

Página para que los jóvenes confirmen su asistencia al campamento de Hombres Jóvenes y Mujeres Jóvenes (4–6 de enero de 2027, «Regocíjate en Cristo»).

## Qué hace

1. **Búscate**: la lista precargada son los inscritos del **campamento pasado (2026)**, tomados del formulario de 2025. Si el joven fue el año pasado, escribe su nombre (o un apellido) y un teléfono de esa inscripción (el suyo o el de su papá, mamá o tutor) y sus datos se llenan solos, menos la edad, que debe escribir de nuevo. Si no fue, se registra como nuevo.
2. **Tus datos**: confirma si asiste y revisa sus datos y los del tutor.
3. **Salud**: alergias y medicamentos, con el recordatorio en rojo de llevarlos.
4. **Talleres**: elige un taller distinto para cada bloque del martes 5 (9:00 y 10:00), con cupos en vivo.
5. **Permisos**: sube fotos o PDF del permiso médico y de la autorización de uso de imagen, **firmados por el padre, madre o tutor** (en la autorización de imagen, la sección “Consentimiento del Padre” de la página 1). Puede volver después a subirlos.

Al final recibe su «pasaporte del campista». También hay una lista interactiva de qué llevar.

## Dónde están las respuestas

Todo se guarda en Supabase, en el proyecto **Administrative - Church**:

- **Table Editor → `campamento_reporte`**: una fila por joven con asistencia, talleres, salud y si ya subió cada permiso. Se puede exportar a CSV.
- **Storage → `campamento-permisos`**: los archivos subidos, en una carpeta por joven (el nombre de la carpeta es el `id` del joven).
- `campamento_talleres`: nombres y **cupo** por bloque de cada taller (por defecto 30). Se puede cambiar ahí.

Los datos personales **no están en este repositorio** (es público). La página solo puede usar funciones que verifican nombre + teléfono; nadie puede listar a los jóvenes ni ver los archivos subidos desde la web.

## Adultos, líderes y voluntarios (`adultos.html`)

Formulario aparte para mayores de 18 años (enlazado desde la página de los jóvenes). Sin permisos ni talleres: pide rol (líder, obispado, estaca, voluntario, padre/madre, joven adulto), días que va, en qué puede ayudar, salud, contacto de emergencia y aceptar las normas para adultos (incluida la regla de dos adultos). Si alguien lo llena otra vez con el mismo nombre y teléfono, se actualiza su inscripción; si estaba en la lista de jóvenes, pasa a adultos. El formulario de jóvenes no acepta edades de 18 o más y manda al de adultos. Los adultos no cuentan en los cupos de talleres.

## Panel de líderes (`lideres.html`)

Página privada para líderes: `…/lideres.html` (no aparece enlazada en la página de los jóvenes). **Todos los líderes entran con la misma clave.**

- **Resumen**: cuántos van, no van o no han respondido, permisos subidos y tabla por barrio.
- **Jóvenes**: buscar por nombre, tutor o teléfono; filtrar por barrio, estado y permisos; ver todos los datos, llamar al tutor con un toque y abrir los permisos subidos. Exportar a Excel (.xlsx: abre bien en Excel de PC, Google Sheets y el celular).
- **Salud**: hoja de alergias, medicamentos y condiciones, para imprimir.
- **Talleres**: inscritos por taller y bloque, con lista de nombres.
- **Abrir / cerrar inscripciones de jóvenes**: arriba en Resumen. Con las inscripciones cerradas, la página de jóvenes muestra "Inscripciones cerradas" y el servidor rechaza buscar, registrarse, confirmar y subir permisos desde la página (aunque alguien tenga la página vieja abierta). Los líderes siguen pudiendo confirmar, añadir y subir permisos desde el panel. El formulario de adultos no se afecta.
- **Cómo se cuenta**: *inscritos* son los que confirmaron que van. *Potenciales* son los de la lista del campamento pasado (jóvenes de 17 años o menos, y adultos) que aún no responden y se pueden confirmar. *Potencial total* = inscritos + potenciales. Los que dijeron que no van no se cuentan; siguen disponibles en el filtro "Dijeron que no van". Las listas de Jóvenes y Adultos muestran primero a los inscritos; el filtro de estado cambia a potenciales o a todos.
- **Confirmar por un joven**: en la ficha de cada joven (pestaña Jóvenes) el botón **Confirmar asistencia** / **Editar datos** abre un formulario para registrar que va o no va y corregir sus datos (edad, barrio, tutor, teléfonos, emergencia, salud y talleres, respetando los cupos). Sirve para los del campamento pasado que avisan por teléfono o WhatsApp. Queda anotado que lo registró un líder. Si al corregir la edad tiene 18 o más, pasa a Adultos.
- **Inscribir joven** (pestaña Jóvenes): para inscribir a alguien que no está en la lista, por ejemplo con el formulario ya cerrado. Usa el mismo formulario de confirmar (datos, salud, talleres y permisos); el barrio es obligatorio. Queda como inscrito normal ("Inscrito por un líder") y **no** lo marca como que llegó; si ya existe alguien con el mismo nombre, avisa antes. Para el día del campamento, usa "Añadir joven en el momento" en Pasar lista.
- **Subir permisos enviados aparte**: en la ficha, **Subir permiso médico** y **Subir autorización de imagen** (fotos o PDF; también se pueden adjuntar desde el formulario de confirmar). La ✕ junto a cada archivo lo quita si se subió uno equivocado.
- **Pasar lista** (día del campamento): elige el barrio y marca a cada uno con ✓ (llegó) o ✗ (no vino); tocar otra vez la marca la quita. Arriba se ve cuántos llegaron, cuántos no vinieron y cuántos faltan (tocar cada número filtra la lista). Por defecto muestra a los que confirmaron que van; "Toda la lista" o el buscador muestran también a los que no confirmaron. **+ Añadir joven en el momento** pide solo nombre, apellido y lo básico (edad, barrio, tutor, teléfonos, alergias/medicamentos) y lo añade ya marcado como que llegó; mientras escribes el nombre avisa si ya está en la lista. Si no hay señal, lo marcado se guarda en el teléfono y se envía solo cuando vuelve la conexión (no cierres la página). La lista se actualiza sola cada 30 s para ver lo que marcan otros líderes. Exporta la asistencia a Excel.
- **Adultos**: inscritos, quiénes van, por rol, por día y en qué pueden ayudar; lista con datos y exportar a Excel. Botones **Pasar a adultos / Pasar a jóvenes** por si alguien quedó en el lugar equivocado.
- **Borrar registros**: cada ficha (jóvenes y adultos) tiene **Borrar registro**. El registro deja de contar, el joven ya no puede buscarse ni actualizarlo, y queda en la sección **Borrados** (al final de la lista) donde se puede **Restaurar** o **Borrar para siempre** (pide escribir BORRAR; elimina también su confirmación y los permisos subidos).
- **Duplicados**: jóvenes que parecen estar dos veces (p. ej. estaban en la lista del campamento pasado y se registraron otra vez como nuevos). Se detectan por nombre parecido (también escrito distinto: Ibelise/Ivelisse, González/Gonzales) más apellido, teléfono o fecha de nacimiento. Por cada par: **Unir registros** (queda uno solo con los datos más recientes, la confirmación más reciente y todos los permisos de ambos; el otro queda archivado y su teléfono sigue sirviendo para buscarse), **No son la misma persona** (el par no vuelve a salir) y **Deshacer** en "Uniones recientes".

La clave es la contraseña de una cuenta compartida de Supabase Auth (`lideres@campamento-estaca.local`, configurada en `js/config.js`). La clave no está en el código. Supabase limita los intentos fallidos.

**Cambiar la clave** (por ejemplo, después del campamento): en Supabase → SQL Editor, ejecutar:

```sql
update auth.users set encrypted_password = extensions.crypt('NUEVA-CLAVE', extensions.gen_salt('bf'))
where email = 'lideres@campamento-estaca.local';
```

Para además cerrar la sesión en los teléfonos que ya habían entrado, borrar en `auth.refresh_tokens` las filas de esa cuenta (las sesiones abiertas duran como máximo una hora más).

## Publicar

Es un sitio estático (HTML, CSS y JS sin dependencias). Con GitHub Pages: *Settings → Pages → Deploy from a branch*, elegir la rama y la carpeta `/ (root)`.

## Configuración

`js/config.js`: URL y clave pública de Supabase, fecha de inicio para la cuenta regresiva, lista de barrios y los enlaces a los formularios. Los formularios para descargar están en `docs/` (`formularioMedico` y `formularioImagen`).

## Publicación

Cada cambio en `main` se publica solo en GitHub Pages (normalmente en menos de un minuto). Si la página no muestra un cambio, revisa en la pestaña **Actions** del repositorio que "pages build and deployment" haya terminado y luego recarga la página en el navegador.
