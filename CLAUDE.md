# Cartera JM — instrucciones para Claude

App personal de seguimiento de cartera (brokers Balanz e IOL), publicada en https://jmn1235.github.io/cartera-jm/ con GitHub Pages. Repositorio público: **nunca** subir datos de la cartera, respaldos, contraseñas ni claves.

## Arquitectura
- `src/engine.js`: motor de cálculo puro (PPP por broker en US$ MEP, resultados, unificación de activos con `mergeInto`/`mergeK`, IPS, evolución diaria, resumen de cuenta). Exporta `module.exports`/`window.Engine`. Todo número que se muestra sale de acá, con test.
- `src/importer.js`: importación de extractos (boletos y movimientos de Balanz, operaciones y movimientos de IOL), ticker de origen siempre (`originTicker`: METAD → META).
- `src/store.js`: capa de datos (colecciones assets, ops, prices, fx, bench, settings, jobs, reports, theses, reviews, summaries, audit).
- `src/platform.js`: capa web. Firebase (Firestore `carteras/jm/...`, login Google solo `ownerEmail`), precios y dólar desde `https://raw.githubusercontent.com/jmn1235/cartera-datos/main/data/bundle.json` (colecciones virtuales prices/fx/bench + docs manuales), IA con la clave de Anthropic del usuario guardada solo en localStorage, descargas.
- `src/app.js`: interfaz (una sola SPA, render por strings, eventos delegados). Gráficos de tiempo comunes: `tChart` (eje con fechas intermedias, cursor, minimapa arrastrable).
- `web/`: index.html (CSP sin scripts inline), config.js (config pública de Firebase), íconos. `build.py` arma `dist/` y `dist/test.html` (base simulada: `window.__seed`, `window.__bundle` o `window.__platformMock.bundle`).
- `firebase/firestore.rules`: dueño acceso total; usuario analista solo lee jobs/assets y escribe reports/theses. Prueba: `test/rules.test.mjs` (corre en Actions con el emulador).
- `worker/analista_prompt_web.md`: prompt de la tarea programada "Cartera JM · Analista (web)" (sin credenciales; las tiene la tarea).
- Repositorio hermano `jmn1235/cartera-datos`: `scripts/fetch.py` (GitHub Actions, días hábiles) baja data912, Yahoo y argentinadatos y escribe `data/bundle.json`; `scripts/fsrest.py` = Firestore por REST para el Analista.

## Flujo de trabajo
1. `python3 build.py` y `node --test test/*.test.js` (deben pasar todos).
2. Probar la interfaz con Playwright sobre `dist/test.html` (`test/ui_web.py`, `test/ui_stage91.py`, `test/a11y.py` → 0 violaciones). Revisar capturas en escritorio, celular, claro y oscuro.
3. Commit en español y push a `main`: el workflow `pages.yml` corre tests, publica y prueba las reglas.
4. Actualizar el documento de diseño del proyecto de Claude (`claude/diseno_app_cartera.md`, sección de etapas) con lo hecho.

## Reglas de producto
- Las operaciones son la fuente de verdad; valuación en US$ MEP; PPP por broker; comisiones dentro de cada operación.
- La IA no calcula números; todo dato con fecha y fuente; nada binario (no "comprá/vendé").
- Fondos (FCI), cauciones y efectivo quedan fuera de la cartera.
- IPS: bloques Acciones-Desarrolladas y Acciones-EM (un solo bloque emergente; sub-bloques EM-Argentina y EM global solo para ver, según la región), Bonos, Oro, Cash. Techos en `IPS_CEILINGS` del motor.
- Textos en español rioplatense, claros, sin jerga.
