# Campamento de Jóvenes 2027 · Estaca Central

Página para que los jóvenes confirmen su asistencia al campamento de Hombres Jóvenes y Mujeres Jóvenes (4–6 de enero de 2027, «Regocíjate en Cristo»).

## Qué hace

1. **Búscate**: el joven escribe su nombre (o un apellido) y un teléfono que puso en la inscripción (el suyo o el de su papá, mamá o tutor). Si está en la lista de inscritos, sus datos se llenan solos. Si no, puede registrarse como nuevo.
2. **Tus datos**: confirma si asiste y revisa sus datos y los del tutor.
3. **Salud**: alergias y medicamentos, con el recordatorio en rojo de llevarlos.
4. **Talleres**: elige un taller distinto para cada bloque del martes 5 (9:00 y 10:00), con cupos en vivo.
5. **Permisos**: sube fotos o PDF del permiso médico y de la autorización de uso de imagen. Puede volver después a subirlos.

Al final recibe su «pasaporte del campista». También hay una lista interactiva de qué llevar.

## Dónde están las respuestas

Todo se guarda en Supabase, en el proyecto **Administrative - Church**:

- **Table Editor → `campamento_reporte`**: una fila por joven con asistencia, talleres, salud y si ya subió cada permiso. Se puede exportar a CSV.
- **Storage → `campamento-permisos`**: los archivos subidos, en una carpeta por joven (el nombre de la carpeta es el `id` del joven).
- `campamento_talleres`: nombres y **cupo** por bloque de cada taller (por defecto 30). Se puede cambiar ahí.

Los datos personales **no están en este repositorio** (es público). La página solo puede usar funciones que verifican nombre + teléfono; nadie puede listar a los jóvenes ni ver los archivos subidos desde la web.

## Panel de líderes (`lideres.html`)

Página privada para líderes: `…/lideres.html` (no aparece enlazada en la página de los jóvenes).

- **Resumen**: cuántos van, no van o no han respondido, permisos subidos y tabla por barrio.
- **Jóvenes**: buscar por nombre, tutor o teléfono; filtrar por barrio, estado y permisos; ver todos los datos, llamar al tutor con un toque y abrir los permisos subidos. Exportar a Excel (CSV).
- **Salud**: hoja de alergias, medicamentos y condiciones, para imprimir.
- **Talleres**: inscritos por taller y bloque, con lista de nombres.
- **Líderes** (solo administradores): dar o quitar acceso. Cada líder puede ver toda la estaca o solo su barrio.

El acceso se controla en la tabla `campamento_lideres` (correo, barrio, admin). Es independiente de los roles del otro sitio. El líder entra con correo y contraseña (o crea su cuenta con el correo autorizado).

Requisitos en Supabase → Authentication:
- **Sign In / Providers → Email → “Confirm email” activado** (así nadie puede crear una cuenta con el correo de otro líder).
- **URL Configuration → Redirect URLs**: agregar `https://josevasquez096-spec.github.io/Campamento-Estaca/**` para que los enlaces de confirmación y de “olvidé mi contraseña” regresen al panel.

## Publicar

Es un sitio estático (HTML, CSS y JS sin dependencias). Con GitHub Pages: *Settings → Pages → Deploy from a branch*, elegir la rama y la carpeta `/ (root)`.

## Configuración

`js/config.js`: URL y clave pública de Supabase, fecha de inicio para la cuenta regresiva, lista de barrios y los enlaces a los formularios. Si tienen el formulario de autorización de uso de imagen en PDF, pónganlo en `docs/` y su ruta en `formularioImagen`.
