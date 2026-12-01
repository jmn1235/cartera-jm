# Cartera JM — versión web

App personal de seguimiento de cartera (Balanz + IOL), valuada en dólar MEP. Se publica con GitHub Pages; los datos viven en Firebase (Firestore) y solo entra la cuenta de Google del dueño.

- **Precios y dólar**: los baja todos los días el repositorio público [cartera-datos](https://github.com/jmn1235/cartera-datos) (`data/bundle.json`). La app los lee directo, no hay que pedir actualizaciones.
- **Asistente e IA de la app**: usan la clave de Anthropic que cargás en *Ajustes*. Queda guardada solo en ese navegador (nunca en el repositorio ni en Firebase).
- **Analista** (noticias, tesis, normas impositivas): no usa la API. Lo corre una tarea programada de Claude con tu plan, que lee los pedidos en Firebase con el usuario `analista` y escribe los informes ahí mismo (`worker/analista_prompt_web.md`).

## Puesta en marcha (una sola vez)
1. **Firebase**: proyecto nuevo → Authentication: habilitar *Google* y *Correo/contraseña* → crear el usuario `analista` (correo y contraseña propios) → Firestore en `southamerica-east1`, modo producción → pegar `firebase/firestore.rules` (con tu correo y el del analista) y publicar.
2. **Configuración**: guardar el bloque `firebaseConfig` de la consola en un archivo y correr `python3 configure.py firebase_config.txt --owner <tu correo> --analyst <correo del analista>` (completa `web/config.js` y los correos de las reglas).
   En Authentication → Settings → *User actions*, desactivar **Enable create (sign-up)**: así nadie puede crearse una cuenta desde afuera.
3. **GitHub Pages**: Settings → Pages → Source: *GitHub Actions*. Cada push a `main` corre los tests y publica.
4. **Dominio autorizado**: en Firebase → Authentication → Settings → Authorized domains, agregar `jmn1235.github.io`.
5. **Migración**: en la app nueva, Ajustes → *Restaurar respaldo* con el archivo de migración.
6. **cartera-datos** (opcional, para que tome activos nuevos solo): secretos `FS_API_KEY`, `FS_PROJECT`, `FS_EMAIL`, `FS_PASSWORD` del usuario analista.

## Desarrollo
```
python3 build.py            # arma dist/ (y dist/test.html con base simulada)
node --test test/*.test.js  # motor e importador
python3 test/ui_web.py      # interfaz web con la API simulada
# reglas de Firestore (necesita Java; corre solo en GitHub Actions, job "reglas"):
npx firebase emulators:exec --only firestore --project demo-cartera-jm "node test/rules.test.mjs"
```
