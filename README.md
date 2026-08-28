# Configuración de credenciales

La app sube/baja archivos hablando directo con las APIs de OneDrive (Microsoft Graph) y MediaFire, sin depender de sus apps de escritorio. Para eso necesitás crear una "aplicación" en cada plataforma y pegar sus credenciales en la pestaña **Cuentas** de Cloud Sync. Esto se hace una sola vez.

## OneDrive (Microsoft Graph)

1. Entrá a https://portal.azure.com con tu cuenta Microsoft y buscá **"App registrations"** (Registros de aplicaciones).
2. Click en **New registration**.
   - Nombre: lo que quieras, ej. `Cloud Sync`.
   - Supported account types: elegí **"Accounts in any organizational directory and personal Microsoft accounts"** (así funciona tanto con cuenta personal de Outlook/Hotmail como con cuenta de trabajo/estudio).
   - Redirect URI: dejalo vacío, no hace falta.
   - Click **Register**.
3. En la página **Overview** de la app recién creada, copiá el **Application (client) ID** — ese es el valor que vas a pegar en el campo "Client ID" de la pestaña Cuentas de Cloud Sync.
4. Andá a **Authentication** (en el menú lateral) → bajá hasta **Advanced settings** → activá **"Allow public client flows"** en `Yes` → **Save**. (Esto es necesario para el login por código de dispositivo que usa la app.)
5. Andá a **API permissions** → **Add a permission** → **Microsoft Graph** → **Delegated permissions** → agregá:
   - `Files.ReadWrite`
   - `offline_access`
   - `User.Read`
   
   No hace falta "Grant admin consent" si vas a usar una cuenta personal; para cuentas de organización puede que tu administrador de IT deba aprobarlo.
6. Volvé a Cloud Sync, pestaña **Cuentas**, pegá el Client ID y tocá **Conectar OneDrive**. La app te va a mostrar un código y un link (`https://microsoft.com/devicelogin`) — abrilo en el navegador, pegá el código e iniciá sesión con tu cuenta de OneDrive. Cuando termines, Cloud Sync queda conectado (el token se guarda cifrado en tu máquina).

## MediaFire

1. Entrá a https://www.mediafire.com/developers/ e iniciá sesión con tu cuenta de MediaFire (si no tenés, creala primero en mediafire.com).
2. Buscá la sección de **Applications** / **My Apps** y creá una aplicación nueva (nombre y descripción, lo que quieras).
3. Una vez creada, la página de detalle de la app te muestra el **Application ID** (`app_id`) y el **API Key** (`api_key`). Copiá ambos.
4. Volvé a Cloud Sync, pestaña **Cuentas**, sección MediaFire, y completá:
   - Application ID
   - API Key
   - Tu email de MediaFire
   - Tu contraseña de MediaFire
5. Tocá **Conectar MediaFire**. La contraseña se usa solo para obtener un token de sesión (no se guarda); el token queda guardado cifrado en tu máquina y se renueva automáticamente.

> Nota: la API de MediaFire está menos estandarizada que la de Microsoft. Si al conectar o subir/bajar archivos ves un error con un mensaje devuelto tal cual por MediaFire, comparalo con la documentación oficial en https://www.mediafire.com/developers/core_api/1.5/getting_started/ — puede que algún nombre de campo haya cambiado.

## Uso

- **Sincronizar**: en la pestaña "Sincronizar", elegí una carpeta local, el servicio (OneDrive/MediaFire) y una carpeta remota (se crea sola si no existe). A partir de ahí, cualquier archivo nuevo o modificado dentro de esa carpeta se sube automáticamente. El botón "Sync ahora" fuerza una subida de todo el contenido actual (útil la primera vez).
- **Descargar**: en la pestaña "Descargar", elegí el servicio, escribí la ruta remota (dejalo vacío para la raíz), tocá "Listar" para ver el contenido, elegí una carpeta local destino y tocá "Descargar carpeta" para bajar todo (subcarpetas incluidas).
