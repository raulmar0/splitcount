# Splitcount — gastos entre amigos

Una app en español, inglés, francés, portugués e italiano para repartir gastos de viajes, hogares y planes con amigos. Diseñada desde el teléfono: crea grupos, añade gastos en un formulario, consulta balances y registra pagos para saldar cuentas.

## Desarrollo local

Necesitas Node.js 24 y npm.

```sh
npm install
npm ci --prefix sync-server
npm run dev
```

Abre la dirección que muestra Vite en la terminal. Para comprobar y compilar:

```sh
npm test
npm run build
npm run preview
```

La versión estática se genera en `dist/`. Antes de proponer cambios, ejecuta las pruebas y la compilación.

## Instalar como app (PWA)

En la web, toca **Instalar** para abrir el diálogo del navegador o **Ver pasos** para consultar las instrucciones de tu dispositivo. En iPhone/iPad, abre Splitcount en Safari y elige **Compartir → Agregar a Inicio**. Si cierras el aviso, se oculta una semana. La opción sigue en **Ajustes → Acerca de Splitcount**.

Si ya entraste con Google, la app instalada intenta recuperar tu sesión de Splitcount. Cuando el navegador copia cookies pero no `localStorage`, la app puede recuperar el identificador de sesión de una cookie propia. El servidor siempre exige la cookie `HttpOnly` correspondiente. Si el navegador aísla los datos de la app o bloquea esa cookie, toca **Sin sesión** para volver a entrar. Solo los grupos sincronizados se recuperan desde la cuenta; si el almacenamiento está separado, usa un respaldo para trasladar los locales.

La versión de producción incluye un service worker que guarda la interfaz y sus recursos para abrirla sin conexión después de una primera visita conectada y de que termine la instalación del worker. Los grupos locales siguen permitiendo cambios sin conexión; los compartidos muestran su última copia y necesitan conexión para guardar. La API de grupos no se cachea en el service worker. La fuente de Google puede sustituirse por la fuente del sistema sin conexión.

La web y la app instalada buscan actualizaciones al abrir, al volver, al recuperar la conexión y cada hora mientras están visibles. Cuando termina la descarga, la siguiente recarga usa la versión nueva aunque haya otras pestañas abiertas. Splitcount no recarga formularios por su cuenta. Para actualizar la ventana actual, toca **Actualizar** en el aviso o ve a **Ajustes → Acerca de Splitcount → Buscar actualización**. La PWA requiere HTTPS (o localhost); para probarla localmente usa `npm run build` y `npm run preview`, no el servidor de desarrollo.

## Cómo funciona

- En **Tus grupos**, desliza una fila a la izquierda o mantenla presionada para ver **Archivar** y **Eliminar**. Con el teclado, usa la flecha izquierda y luego Tab. Archivar lo oculta en este navegador sin liberar cupo. En **Archivados** puedes desarchivarlo. Eliminar pide confirmación y, si el grupo es compartido, solo te quita de la lista de acceso de tu cuenta o dispositivo.
- Pulsa **Añadir gasto** para elegir un grupo o usa el botón dentro del grupo. Indica importe, concepto, quién pagó y cómo repartirlo. Splitcount recuerda el último pagador que usaste en ese grupo y puedes cambiarlo en cada gasto. **Más detalles** permite cambiar fecha y categoría o agregar una nota.
- En **Gastos**, toca la lupa para buscar, filtrar y ordenar. Toca un gasto para abrir su detalle, leer la nota, editarlo o eliminarlo. Tu saldo se mantiene sobre las pestañas al cambiar entre **Gastos** y **Saldos**. Toca el nombre del grupo para cambiar integrantes y exportar el CSV.
- En **Saldos**, los pagos pendientes buscan saldar a todo el grupo con el menor número de transferencias. Abajo, cada persona ve cuánto recibe en verde o debe en rojo. Toca un nombre o pago para ver los movimientos de esa persona y la × para volver al grupo.
- **Registrar pago** permite anotar un pago parcial o completo y consultar el historial de pagos. Splitcount no transfiere dinero.
- En **Ajustes**, toca una sección para desplegarla. En **Moneda**, elige MXN, USD o EUR para este dispositivo y los grupos nuevos. Para convertir importes, indica cuántos pesos vale un dólar o un euro. Para convertir entre dólares y euros hacen falta ambos tipos de cambio. Mientras falte alguno, verás los importes en su moneda original. El grupo, el respaldo y el CSV conservan los centavos originales.

Atrás cierra primero el formulario o filtro abierto y conserva el grupo de origen; después recorre el historial de pantallas. Mientras se confirma una escritura, el formulario permanece abierto. Recargar restaura la pantalla guardada en el historial del navegador cuando su grupo todavía existe.

## Compartir y sincronizar

Toca **Compartir** en el grupo o elige **Crear e invitar** al crearlo. Si es local, confirma **Crear enlace** para subirlo. Usa **Compartir enlace** para elegir WhatsApp u otra aplicación en el menú del sistema, o **Copiar enlace** en cualquier navegador. No necesitas escribir un teléfono ni elegir un destinatario en Splitcount.

Al abrir una invitación puedes consultar saldos y anotar gastos de cualquier integrante sin elegir quién eres. Abrir el enlace no ocupa cupo ni cambia tu lista. Toca **Añadir a mi cuenta** para iniciar sesión y guardar el grupo. Si tu cuenta espera aprobación, toca **Comprobar aprobación** cuando tengas acceso. También puedes elegir **Solo en este dispositivo** y añadirlo a tu cuenta más tarde. Para ver tu saldo personal, toca el nombre del grupo guardado y elige **Ver mi saldo**.

El sistema decide si abre la invitación en la app instalada o en el navegador. Si se abre en el navegador, guárdala en tu cuenta y usa la misma cuenta en la app. También puedes copiar el enlace completo y pegarlo en **Tus grupos → Abrir enlace de grupo**.

**Cualquier persona que tenga el enlace puede ver y editar ese grupo.** La clave está en el fragmento de la URL y se envía a la API en `Authorization`; el registro del grupo almacena solo su hash. El acceso con Google no cambia este permiso y no hay un directorio público. El directorio privado de tu cuenta conserva la clave para recuperar el grupo en otro dispositivo. Sin cuenta, salir quita el grupo de ese dispositivo; con cuenta, lo quita de todos tus dispositivos. Los demás conservan su acceso.

Los grupos en línea se guardan en un servicio persistente de Cloudflare con un Durable Object SQLite por grupo. En modo invitado, los grupos locales permanecen en `localStorage`; solo se suben al activar Compartir o al elegir incorporarlos a una cuenta. Los grupos nuevos de una cuenta aprobada se sincronizan con la cuenta por defecto; en **Guardar en** puedes elegir **Este dispositivo** como alternativa local. Sin cuenta se crean locales. Compartir un grupo local lo convierte en uno en línea y ocupa un lugar en el cupo. Una instalación nueva empieza sin grupos, gastos ni personas de ejemplo. Los datos válidos guardados anteriormente se conservan. Sin conexión puedes consultar la última copia disponible; para guardar cambios en línea se necesita conexión. Si falla una escritura, el formulario conserva el borrador y muestra el error.

En **Ajustes → Tus datos**, exporta una copia JSON para respaldar o trasladar todos tus datos. **Incluye las claves de los grupos compartidos: guárdala como una copia privada.** La importación se valida antes de reemplazar la copia local. El CSV exporta gastos del grupo para análisis y no reemplaza al respaldo JSON. Las nuevas descargas usan nombres `splitcount-respaldo.json` y `splitcount-<grupo>.csv`.

El tema inicial es oscuro. Puedes elegir claro u oscuro en **Ajustes → Apariencia**. La preferencia se guarda en este navegador y se aplica antes de cargar React.

En **Ajustes → Idioma**, elige **Sistema** (opción inicial), **Español**, **English**, **Français**, **Português** o **Italiano**. Sistema toma el primer idioma compatible de las preferencias del navegador y usa español si ninguno coincide. La elección se guarda en este dispositivo con `splitcount-language-v1`; cambia la interfaz y los formatos de fecha e importe sin modificar nombres, notas, monedas ni datos guardados. El autocompletado de contacto se desactiva en los campos de nombre; la barra nativa del teclado depende de Safari/iOS.
## Límites de grupos

- **Sin cuenta:** grupos locales ilimitados y hasta **1 grupo compartido** en el espacio invitado de este navegador.
- **Con Google:** grupos locales ilimitados y hasta **6 grupos compartidos** por cuenta, entre todos sus dispositivos.
- Cuentan tanto los grupos creados como los aceptados por invitación o incorporados a la cuenta. Salir de un compartido libera un lugar; volver a abrir uno que ya tienes no consume otro. No se crean grupos de ejemplo al iniciar.
- No hay límite por cantidad de gastos o pagos. Siguen vigentes los límites técnicos de tamaño del servicio (256 KiB por grupo o solicitud).

Los grupos existentes que ya superen el cupo conservan sus datos y permiten ediciones; para añadir otro compartido hay que liberar espacio. Restaurar un respaldo sin cuenta valida el cupo antes de reemplazar los datos. El límite invitado se aplica en el navegador: sin registro no existe una identidad persistente en el servidor para imponerlo por persona. Estos cupos reducen uso; no garantizan por sí solos que el consumo total del servicio permanezca en el plan gratis.

## Acceso opcional con Google

En **Ajustes → Cuenta**, entra con Google para recuperar tus grupos, gastos, pagos y la identidad elegida en cada grupo en cualquier dispositivo. Puedes tener hasta **6 grupos compartidos** en tu cuenta y **grupos locales ilimitados**. Al crear un grupo con una cuenta aprobada, **Mi cuenta · sincronizado** está seleccionado por defecto y puedes elegir **Este dispositivo**; los locales se guardan solo en este navegador. Puedes seguir usando el modo invitado sin registrarte; la cuenta de Google no restringe los enlaces compartidos ni convierte la selección de integrante en un permiso de edición.

Al entrar con una cuenta aprobada o comprobar la aprobación, Splitcount recupera primero los grupos de tu cuenta. Si encuentra grupos nuevos del modo invitado en ese navegador, abre **Importar grupos**. Elige cuáles añadir con sus gastos y pagos. **Mi cuenta · sincronizado** los guarda en línea y usa el cupo de la cuenta. **Este dispositivo** copia solo los grupos locales al espacio de la cuenta en ese navegador, incluso si ya tienes seis sincronizados. Los originales siguen en modo invitado. No se sube ningún grupo sin confirmación.

Si eliges **Ahora no**, puedes volver a **Ajustes → Cuenta → Añadir grupos de este dispositivo** en el mismo navegador. El aviso automático solo se repite para grupos nuevos en esa cuenta. Los ejemplos solo aparecen en la lista manual, sin seleccionar. Si falla una importación, los grupos que ya se añadieron se conservan y no se duplican al reintentar.

Mientras Splitcount está visible, consulta la lista de grupos de la cuenta cada 15 segundos y el grupo activo cada tres segundos. Las consultas periódicas se pausan al ocultar la app y se reanudan en cuanto vuelves. También se actualizan los datos al entrar o recuperar la conexión. Si tienes un formulario abierto, la lista espera a que lo cierres para conservar tu borrador. Las modificaciones independientes se combinan y los conflictos se muestran.

Toca **Sin sesión → Continuar con Google**. En el iPhone, la app instalada intenta abrir Safari. Si tienes tus cuentas en Chrome, toca **Abrir en Chrome**. Elige tu cuenta de Google y copia el código de seis dígitos que aparece en esa misma pestaña. Vuelve a Splitcount e introduce el código. Vence a los cinco minutos y solo funciona en la ventana que inició el proceso.

Si iOS no abre el navegador, toca **Entrar aquí**. Si la pantalla de acceso se abre en la misma ventana de la app, Splitcount te permite entrar sin código o cerrar el diálogo para volver al grupo. Las cuentas que muestra Google dependen de las sesiones del navegador elegido.

Splitcount puede recordar tu sesión hasta **30 días** en ese navegador. Al abrir la app, el servidor comprueba la sesión antes de mostrar tus grupos. Si falla la conexión, puedes reintentar o continuar como invitado y recuperar la sesión desde Ajustes. Si el navegador bloquea la cookie o el almacenamiento, Ajustes te avisará que tendrás que volver a entrar al recargar.

Cada cuenta usa una caché separada; el modo invitado conserva `entre-state-v1`. **Cerrar sesión limpia la caché de los grupos compartidos de esa cuenta en este navegador** y conserva sus grupos locales para cuando vuelvas a entrar con la misma cuenta, sin borrar los grupos de Cloudflare ni los datos invitados. Si la sesión vence mientras editas, puedes volver a entrar desde el mismo formulario, sin perder el borrador. Para cambiar de cuenta, cierra sesión primero. No se guardan tokens de Google en `localStorage`, `sessionStorage` ni respaldos; los respaldos sí contienen las claves privadas de los grupos.

Importar un respaldo sin sesión conserva el comportamiento de reemplazo local. Con sesión, añade los compartidos a la cuenta y conserva los locales en este navegador, sin borrar los existentes; vincular un grupo compartido conserva su versión actual en línea. Reintentar omite copias locales idénticas y avisa si el mismo ID tiene datos diferentes, sin sobrescribirlos. Si falla una incorporación, las anteriores que terminaron permanecen guardadas.

El Client ID público está en `src/google-config.js`; Cloudflare recibe el mismo valor mediante el binding `GOOGLE_CLIENT_ID`. **Antes de publicar en Pages**, agrega `https://splitcount.raulmar.com/auth/google` a **URIs de redireccionamiento autorizados** de **Splitcount Web** en Google Cloud. Para vincular la app instalada, Google Identity Services vuelve por POST a esa ruta en la misma pestaña. El acceso directo en la web conserva la ventana emergente para no perder formularios abiertos. Ninguno de los dos flujos necesita un secreto OAuth. **No copies el JSON de credenciales al repositorio ni al frontend.**

El proyecto de Google Cloud es `splitcount-raulmar`. Para probar **Splitcount Web** usa `http://localhost:5173`: Google acepta ese origen y `https://splitcount.raulmar.com`, pero rechazó `http://127.0.0.1:5173`. Los orígenes no incluyen rutas como `/splitcount/`; otros puertos de desarrollo requieren agregarlos al cliente OAuth. Google Auth Platform está en modo de prueba. Este acceso usa únicamente Sign in with Google y los datos básicos de identidad; Google permite otras cuentas sin incluirlas como usuarios de prueba para este flujo ([excepción de identidad básica](https://support.google.com/cloud/answer/15549945?hl=en)). La aprobación de Splitcount se aplica en el Worker, después de verificar la identidad con Google.

## Aprobación de cuentas y administración

Las cuentas de Google nuevas envían una solicitud de acceso y quedan **pendientes** hasta que el administrador las apruebe. Mientras esperan funcionan igual que en modo invitado: grupos locales ilimitados y **1 grupo compartido** en el espacio invitado de este navegador. Pueden crearlo o aceptar una invitación, editar sus movimientos y elegir su identidad sin usar las rutas de la cuenta. Ese espacio se conserva al iniciar/cerrar sesión o vencer Google. Tras aprobarlas, pulsan **Comprobar aprobación** en Ajustes para abrir su espacio de cuenta con hasta seis compartidos. Los grupos invitados permanecen en este dispositivo y pueden incorporarse explícitamente desde **Añadir grupos de este dispositivo**, sin subir nada automáticamente. El acceso por enlaces del modo invitado conserva sus permisos.

El panel **Ajustes → Administración** solo está disponible para la identidad de Google verificada **raulhdz40@gmail.com**. Permite consultar pendientes, aprobadas y rechazadas; aprobar, rechazar o revocar la sincronización. Cada cambio comprueba la versión de la solicitud para impedir que dos dispositivos sobrescriban decisiones recientes. La cuenta administradora conserva su acceso. Las cuentas que aún no estén en el registro de aprobaciones deben solicitar acceso al entrar, aunque conserven datos anteriores; no se borran sus grupos.

En **Notificaciones de solicitudes**, activa los avisos en cada dispositivo y acepta el permiso del navegador. Puedes **Enviar prueba** y desactivarlos desde el mismo panel. Web Push funciona con la app cerrada en navegadores compatibles; en iPhone/iPad requiere abrir la app añadida a Inicio desde Safari. Las notificaciones usan un texto genérico, sin nombres ni correos de solicitantes. Tocarlas abre el panel o enfoca una ventana existente conservando sus formularios. Puede ser necesario entrar otra vez con Google porque los tokens no se guardan.

El primer acceso de una cuenta genera una sola solicitud y un intento de aviso; repetir el acceso no envía duplicados. Un fallo push no pierde la solicitud: el panel sigue siendo la fuente de las cuentas pendientes. Solo se guardan hasta diez dispositivos de notificaciones. Las claves VAPID se generan y conservan en el registro privado de Cloudflare; no necesitas un proveedor de notificaciones de pago ni copiar claves privadas al frontend. El permiso se solicita únicamente al pulsar **Activar en este dispositivo**.

Para publicar esta función, despliega primero el Worker con el export **AccessRegistry** y el binding **ACCESS**, conservando **GROUPS** y **ACCOUNTS**, y después el frontend. Sin el registro de acceso configurado, el servidor bloquea la sincronización de cuentas. Las notificaciones reales deben comprobarse desde la app publicada; las pruebas locales verifican el protocolo y la interfaz, no la entrega del navegador.

## Compatibilidad con datos existentes

El nombre visible es Splitcount; antes se llamó Buenpar y Entre. El repositorio es `raulmar0/splitcount` y la aplicación se publica en `https://splitcount.raulmar.com/`. La dirección anterior `https://raulmar0.github.io/splitcount/` redirige al dominio nuevo. Se conservan el formato de invitación y el servicio `entre-sync`. Las claves `entre-state-v1` y `entre-theme-v1` permanecen iguales para recuperar los grupos y la apariencia guardados en el mismo origen. El historial del navegador conserva su propiedad interna `buenpar` para restaurar la pantalla y mantener el comportamiento de Atrás. Los respaldos válidos anteriores siguen siendo compatibles; el cambio de identidad no requiere migración del backend.

Las invitaciones con vista previa usan `https://splitcount.raulmar.com/?i=…#grupo=…`. El parámetro `i` permite consultar el nombre del grupo, los nombres de sus integrantes y la imagen, sin gastos ni permisos de edición. Las aplicaciones de mensajería pueden guardar esa información en caché. Cuando cambian los nombres se retira la tarjeta y el siguiente enlace lleva una clave de vista previa nueva. Si falla la imagen, puedes reintentar o compartir el enlace directo `https://splitcount.raulmar.com/#grupo=…`. Los enlaces directos y las invitaciones anteriores de `workers.dev/i/…` siguen abriendo el grupo.

## Recuperar datos al cambiar de dominio

El almacenamiento del navegador pertenece al origen: los grupos locales de `raulmar0.github.io` no aparecen automáticamente en `splitcount.raulmar.com`. En el mismo navegador y perfil donde los usabas, abre **Ajustes → Tu dirección anterior → Recuperar grupos anteriores**. La página de [recuperación](https://raulmar0.github.io/splitcount-recovery/) lee la copia anterior sólo en ese navegador, muestra sus grupos y permite descargar un respaldo por espacio. Luego vuelve al dominio nuevo e impórtalo desde **Ajustes → Tus datos**. No borra datos del origen anterior ni los envía por red. Los respaldos con enlaces privados deben guardarse como copias privadas.

Los grupos sincronizados se recuperan al entrar con la misma cuenta de Google; el puente exporta únicamente los grupos locales de las cachés de cuenta. La preferencia de tema se elige de nuevo en Ajustes. El código autónomo del puente está en `legacy-recovery/index.html` y se publica en el repositorio `raulmar0/splitcount-recovery`, que mantiene el origen anterior sin interferir con la redirección de la app.

## Servicio de sincronización

API desplegada: `https://entre-sync.raulhdz40.workers.dev`. Su código, pruebas, configuración de Cloudflare, límites y pasos de despliegue están en [sync-server](sync-server/README.md). El frontend puede apuntar a otra instancia con `VITE_SYNC_API`; por ejemplo, `VITE_SYNC_API=http://127.0.0.1:8787 npm run dev` para desarrollo con el backend local. No se necesita ninguna clave de servidor en el frontend.

## Publicación

Para servir las vistas previas en el dominio de la app, primero actualiza `entre-sync` conservando los tres Durable Objects. En Cloudflare Pages, configura el servicio `SYNC` apuntando a `entre-sync` y publica `dist/` generado con `npm run build:pages`. El archivo `pages/_worker.js` usa `ASSETS` para la interfaz, consulta las tarjetas en `/?i=…` y envía `/api/` al servicio desde el mismo origen. La cookie de sesión anterior pertenece a `workers.dev`, así que puede ser necesario volver a entrar una vez. No cambian la cuenta ni los grupos.

Antes de cambiar el DNS, asocia `splitcount.raulmar.com` al proyecto en Cloudflare Pages. Cambia únicamente el CNAME `splitcount` en Vercel al host `pages.dev` asignado. Verifica HTTPS, una invitación con y sin sesión, la imagen y la recuperación después de recargar. El dominio de vista previa de Pages no es un origen autorizado para Google ni para la API. El flujo de GitHub Pages no actualiza Cloudflare Pages; la compilación estática sigue generando enlaces directos con la imagen general.

El flujo [pages.yml](.github/workflows/pages.yml) instala las dependencias del frontend y del Worker, ejecuta las pruebas, compila y publica `dist/` con las acciones oficiales de GitHub Pages. En el repositorio, selecciona **Settings → Pages → Source → GitHub Actions**. Cada cambio en `main` inicia el despliegue; también puede lanzarse manualmente desde Actions. La base relativa de Vite permite servir la app desde la raíz del dominio; `public/CNAME` conserva `splitcount.raulmar.com` en las publicaciones. El DNS autoritativo vive en Vercel: CNAME `splitcount` → `raulmar0.github.io`. GitHub Pages exige HTTPS y el Worker y Google OAuth admiten el nuevo origen.

Para publicar la sincronización de cuentas, despliega primero el Worker con el nuevo binding `ACCOUNTS` y el export `AccountDirectory`, sin reemplazar `GROUPS` ni `GroupLedger`; después publica el frontend. Los pasos y límites están en `sync-server/README.md`.

Publicación 1.1.0 verificada el 28 de octubre de 2026: frontend y Worker activos, cupos de 1 y 6 comprobados contra producción, aprobación y revocación probadas con una segunda cuenta, y aviso push recibido y abierto correctamente. Si mantienes una pestaña o la app antigua abierta, ciérrala y vuelve a abrirla para activar la actualización sin perder tus grupos.

Enlaces:

- Repositorio: [raulmar0/splitcount](https://github.com/raulmar0/splitcount).
- Aplicación: [splitcount.raulmar.com](https://splitcount.raulmar.com/).
- Recuperación local: [grupos de la dirección anterior](https://raulmar0.github.io/splitcount-recovery/).

## Diseño y referencias

React, Vite y Lucide, con Manrope y cifras tabulares. Splitcount usa la opción **Reparto** elegida entre tres propuestas de ImageGen: tres formas mint separadas por un espacio en Y, acompañadas por un wordmark de texto. Su procedencia y refinamiento están en [splitcount-logo.md](docs/brand/splitcount-logo.md). El diseño oscuro/claro aplica [Impeccable](https://github.com/pbakaus/impeccable) y [taste-skill](https://github.com/Leonxlnx/taste-skill): superficies neutras, contraste legible, jerarquía sobre el saldo y controles conocidos. La dirección y sus adaptaciones están en [DESIGN.md](DESIGN.md); el contexto del producto, en [PRODUCT.md](PRODUCT.md).

Los patrones de Splitwise se consultaron originalmente mediante Mobbin como inspiración; no se incorporan capturas de Mobbin.

- [Añadir integrantes e invitar](https://mobbin.com/flows/9b15f463-36ad-4752-9ccc-aec98127fa83).
- [Ajustes e integrantes del grupo](https://mobbin.com/flows/d3eee4c6-bb60-4903-a7be-8597be5b4c95).
- [Grupo y lista de gastos](https://mobbin.com/screens/9f36de33-ee48-426a-b3df-65cba508f5b2).
- [Balances y pago de deuda](https://mobbin.com/screens/a65c5e3d-efa0-456e-8cf2-dc87f760e198).
- [Total del viaje y desglose](https://mobbin.com/screens/e7c36d66-c6c5-4422-a3ac-6c35db3fee8b).

Los flujos móviles se definieron en [el diseño móvil bajo el nombre Buenpar](docs/superpowers/specs/2026-10-27-buenpar-mobile-design.md). Esa especificación, [la identidad anterior de Buenpar](docs/brand/logo-prompt.md) y [el diseño inicial de Entre](docs/superpowers/specs/2026-10-27-entre-design.md) conservan el contexto histórico. La identidad actual es Splitcount y su símbolo Reparto.

La especificación de colaboración está en [grupos compartidos](docs/superpowers/specs/2026-10-27-shared-groups-design.md).
