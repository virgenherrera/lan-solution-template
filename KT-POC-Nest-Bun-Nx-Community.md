# KT para agente — POC de ejecutable autocontenido (NestJS + Bun + Nx Community)

**Fecha:** 2026-11-27  
**Naturaleza:** instrucciones ejecutables para un agente de desarrollo, NO decisión de arquitectura tomada.  
**Idioma de comunicación:** español; nombres de símbolos y código en inglés.

## 0. Objetivo y restricción principal

Validar si **Bun `build --compile`** es un camino viable para distribuir un backend **NestJS** y el resultado estático de un frontend **Angular** (React podría ser otro consumidor) dentro de **un solo ejecutable**, **sin desplegar archivos del frontend**, **sin VFS en la ruta de serving** y sin exigir Bun/Node instalados en el equipo de destino.

Se compara, si el repositorio ya incluye el candidato, contra **Node.js 26 + SEA**; no seleccionar ganador antes de medir. **Este KT se centra en implementar el candidato Bun, no en migrar toda la plataforma.**

**Pregunta explícita: ¿puedo evitar construir las apps?**

- **Para probar el empaquetador, sí:** usar primero una *fixture* de archivos estáticos (`index.html`, `main.js`, `styles.css`, `assets/logo.svg`, una ruta anidada y un archivo inexistente). No crear ni compilar una app Angular completa para ese primer experimento.
- **Para demostrar el caso real, no:** Angular requiere un build de producción para producir HTML, JS, CSS, chunks lazy y rutas/hashes correctos. Reutilizar ese `dist` mediante caché local de Nx para no repetir builds sin cambios.
- **Backend Bun:** intentar compilar **directamente el entrypoint `.ts`** de NestJS en el ejecutable. No ejecutar `nest build` por inercia. Si la inyección por metadata, imports dinámicos o dependencias impiden ese camino, documentar evidencia y aplicar un fallback de transpilación **solo si es necesario**.
- **Nx Community (gratis)** ejecuta el grafo, `affected` y caché local; **no convierte un build indispensable en innecesario**. No habilitar Nx Cloud ni servicios de pago.

## 1. Alcance explícito

### En alcance

1. POC mínimo **100 % TypeScript**: código, scripts de tooling, tipos, configuración y pruebas E2E; los archivos JSON/TOML/YAML normales de herramientas son aceptables.
2. Un backend NestJS mínimo **o reutilizar el existente**. No crear controladores de negocio ficticios; basta un `GET /api/health`.
3. Un `ServeBlobModule` dinámico, activo únicamente cuando se hayan descubierto assets embebidos.
4. Una capa de indexado en runtime, p. ej. `ReadonlyMap<string, AssetDescriptor>`; las claves son **URLs públicas normalizadas**, no paths físicos. Map vacío = no montar rutas estáticas.
5. Adapter de Bun basado en `Bun.embeddedFiles` (`Blob`); **NO `fs`, `Bun.file(path)`, `/$bunfs/` ni extracción a disco para servir requests**. Las APIs de archivos sí están permitidas **en build time**.
6. Un paso de packaging que toma el `dist` de Angular o una fixture; descubrimiento recursivo **solo durante packaging**.
7. Ejecutable que funcione desde un directorio limpio sin `dist`, `node_modules` ni runtime instalado.
8. Nx Community + caché local, E2E reales y medición de cold start.

### Fuera de alcance

- Migrar monorepo completo, reemplazar Angular CLI, reescribir APIs de NestJS, diseñar deployment empresarial.
- SSR, prerender/SSG con servidor en runtime o streaming SSR: **este POC entrega SPA estática**. Si la app actual tiene SSR, registrar el requisito y abrir POC distinto.
- Docker, Tauri, SQLite, base de datos, RAG, múltiples procesos, CI/CD de releases, infraestructura cloud.
- Crear suites de pruebas unitarias/integración para este experimento. **Solamente E2E** y benchmarks.
- Ganancias de rendimiento asumidas sin pruebas.

## 2. Stack y convenciones

- **TypeScript estricto**: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noFallthroughCasesInSwitch` cuando correspondan; `unknown` + validación en fronteras, **prohibido `any`** y `@ts-ignore` como solución.
- Mantener `emitDecoratorMetadata` y `experimentalDecorators` para Nest; **verificar su emisión efectiva en el ejecutable compilado**, no suponer que `tsconfig` implica funcionamiento.
- **NestJS**: DI explícita, módulos pequeños, rutas HTTP reales, no confiar en un orden implícito de lifecycle hooks.
- **Bun**: motor del **ejecutable** y runner de los scripts TS del empaquetador. No obligar a usar `bun install` si el workspace ya usa **pnpm**.
- **Nx CLI Community**, sin Nx Cloud, sin login, sin licencias ni servicios opcionales. Conservar `pnpm-workspace.yaml` si existe.
- **Versiones exactas** (`^`/`~` prohibidos en dependencias nuevas); **no actualizar dependencias del monorepo sin necesidad justificada**. Registrar versiones reales con `bun --version`, `node --version`, `pnpm --version`, `nx --version`.
- Seguridad: no introducir paths servibles fuera de la lista de assets, no exponer source maps/secrets por accidente.

## 3. Flujo de build vs runtime

```mermaid
flowchart TD
  F[Fixture estática o Angular dist/browser] --> P[tools/packaging/*.ts]
  B[NestJS src/main.ts] --> P
  P --> C[Bun build --compile + assets]
  C --> X[app / app.exe autocontenido]
  X --> N[NestJS]
  N --> M{assets Map.size > 0?}
  M -->|Sí| S[ServeBlobModule + controlador]
  M -->|No| A[API only]
  S --> H[GET /main.js -> Blob embebido]
  S --> R[GET /missing.js -> 404]
```

**Build time** (puede leer disco): generación de fixture o `ng build`, exploración del directorio, staging/manifest, compilación Bun, verificación del artefacto.  
**Runtime** (no puede leer el frontend del disco): inicialización de Nest y de **un índice** de assets, resolución URL→asset, `Blob`→HTTP y 404. El cliente sigue obteniendo su JS/CSS por HTTP como antes.

## 4. Diseño de componentes y contrato

Propuesta mínima (adaptar nombres al repositorio, sin duplicar infraestructura):

```text
apps/
  backend/                     # Nest existente, si lo hay
  frontend/                    # Angular existente, no recrearlo
libs/
  serve-blob/                  # provider, controller, module, types
  embedded-assets/             # contrato runtime sin dependencia del packaging
 tools/
  packaging/
    package-bun.ts              # TS: discover, stage, manifest, Bun.build
    fixture.ts                  # TS: crea contenido estático sintético
    verify-release.ts           # TS: prueba artefacto aislado
    benchmark.ts                # TS: múltiples arranques y métricas
    README.md
```

> La ubicación `libs/` es orientativa. El agente debe reutilizar la estructura existente y **evitar crear proyectos Nx nuevos por cada archivo de tooling**.

Contratos sugeridos (tipos, NO código final):

```ts
export interface AssetDescriptor {
  readonly mediaType: string;
  readonly byteLength: number;
  readonly blob: Blob;
}

export interface EmbeddedAssetIndex {
  readonly assets: ReadonlyMap<string, AssetDescriptor>;
}
```

- `ServeBlobProvider`: una clase `@Injectable()` con `static readonly assets` o un getter estático cacheado; puede publicar su `static readonly provider` como `ClassProvider<ServeBlobProvider>` usando **`provide: ServeBlobProvider, useClass: ServeBlobProvider`**, si esto mejora la encapsulación.
- **Cuidado**: los `static` de clase se evalúan cuando se carga el módulo; evitar dependencias circulares, descubrimiento duplicado y lecturas de filesystem en ese momento.
- `ServeBlobModule.register()` decide si registrar controller/providers según `assets.size`. Preferir que `AppModule` **omita por completo el import** cuando `size === 0`; no hace falta montar un módulo vacío.
- `ServeBlobController`: handler de **GET y HEAD** para recursos estáticos; `Content-Type`, `Cache-Control`, `ETag` o equivalente, `404`, fallback de SPA solo para **rutas de navegación HTML**; nunca dar `index.html` para un `.js`/`.css`/imagen que no existe. Evitar interferir con `/api/*`.
- **No asumir que `blob.name` conserva rutas relativas anidadas.** Verificarlo en el Bun instalado. Para no colisionar con `assets/logo.svg` y `icons/logo.svg`, generar en **build time** un staging con nombres únicos y un manifest que conserve URL pública→ID único. Resolver `Blob`s por ese ID al inicio. Mantener la salida de Angular intacta desde la perspectiva del navegador.
- El `Map` puede contener `Blob`s y metadata: no es obligatorio cargar previamente todos los bytes como `Buffer`; registrar el coste de inicialización y memoria.

## 5. Pipeline mínimo sin builds innecesarios

**Fase A: smoke/fixture — sin Angular ni `nest build`**

1. Generar fixture con URLs anidadas y nombres duplicados en carpetas distintas.
2. Implementar `package-bun.ts` con **Bun.build + `compile.assets`** (o equivalente CLI confirmado para la versión fijada).
3. Compilar directamente `apps/backend/src/main.ts` si los decoradores y dependencias funcionan correctamente; ejecutar **`tsc --noEmit`** de forma independiente para typecheck, porque el bundler no sustituye automáticamente la comprobación de tipos.
4. Ejecutar binario desde directorio temporal vacío y probar HTTP por E2E.
5. Si falla, **reportar el error real** antes de añadir transpilación previa o paquetes.

**Fase B: integración real — Angular build solo cuando cambie**

1. Obtener la salida de **`frontend:build`** (no suponer el path; leer el `outputPath` real, frecuentemente `dist/.../browser`).
2. Nx reutiliza el build si las entradas no cambiaron.
3. Sustituir fixture por ese `dist` durante packaging (mismo adaptador; no tocar el código FE).
4. E2E con navegación SPA, chunks lazy, CSS, imágenes, fonts, rutas inexistentes.

**Fase C: evaluación comparativa opcional con Node SEA 26**

- Si existe el candidato SEA, usar **los mismos assets, Nest y tests**, pero `node:sea.getRawAsset()` + `getAssetKeys()`; `useVfs: false`.
- No comparar tiempos de *build* con *cold start*. Reportarlos como métricas separadas.
- No declarar Bun mejor por intuición: exigir datos reproducibles.

## 6. Nx Community: orquestación y caché GRATIS

Configurar targets **sobre proyectos existentes** (no inventar un workspace nuevo):

```text
fixture:generate         -> solo assets sintéticos (sin Angular build)
backend:typecheck        -> tsc --noEmit
poc:package:bun:fixture  -> fixture + backend TS -> ejecutable
poc:e2e:fixture          -> ejecutable de fixture + E2E
frontend:build           -> Angular CLI build, cacheado
poc:package:bun:real     -> frontend:build + backend TS -> ejecutable
poc:e2e:real             -> E2E del frontend real
poc:bench                -> no cachear benchmarks
```

Reglas:

- `cache: true` para builds y typecheck reproducibles; definir **inputs/outputs reales** y `dependsOn` cuando haya productores aguas arriba.
- No cachear targets con efectos externos, ejecución del servidor ni benchmarks (`cache: false`).
- Usar `nx affected` cuando corresponda. La caché local puede reutilizar el `dist` incluso tras limpiar el árbol de salida.
- No usar Nx Cloud, Nx Agents, remote cache de pago ni reemplazar `pnpm` por defecto.
- **Si la caché reporta hit, verificar que restauró los artefactos requeridos**; no configurar inputs tan escasos que permitan paquetes con frontend viejo.
- El empaquetado debe invalidarse ante cambios en frontend emitido, entrypoint BE, dependencias relevantes, manifest, configuración o versión de compilador/runtime.

## 7. Seguridad y semántica HTTP mínima

- URL: validar y normalizar `pathname` **una sola vez**. Rechazar NUL, escapes inválidos, intentos de traversal, separadores codificados ambiguos y rutas fuera de los assets.
- **Mapa exacto** de URLs permitidas. Solo navegación SPA (`Accept: text/html`, método GET/HEAD, ruta sin extensión bajo prefijos autorizados) puede regresar `/index.html`.
- Los recursos con hash admiten caché larga e `immutable`; `index.html`, no.
- `HEAD`: mismos headers que GET y cuerpo vacío.
- MIME correcto para JS, CSS, HTML, SVG, fuentes, JSON e imágenes. Nunca cambiar JS faltante por HTML.
- Si faltan assets esperados del manifest, **fallar startup con diagnóstico claro**; no ofrecer un servidor aparentemente sano pero roto.
- No exponer manifest interno, source maps no aprobados, archivos `.env`, credenciales ni archivos fuente.
- No escribir ni extraer los bytes del frontend al disco durante las peticiones.

## 8. Quality gates (solo pruebas E2E reales)

1. Arranca el ejecutable sin `dist`, `node_modules` ni runtime externo en un entorno aislado adecuado.
2. `GET /api/health` → 200, con Nest funcional y DI probada.
3. `GET /` → HTML; `GET /main.js` → JS; `/styles.css` → CSS; `/assets/logo.svg` → SVG.
4. URL anidada válida → asset correcto; dos archivos con el mismo basename en carpetas diferentes no colisionan.
5. `GET /missing.js` y `/assets/missing.svg` → **404 real**, no fallback HTML.
6. `GET /dashboard/settings` → HTML solo cuando sea navegación SPA.
7. `HEAD` y cache headers correctos; `/api/*` nunca interceptado.
8. Con **0 assets**, el backend funciona y el módulo de assets no monta sus rutas.
9. Demostrar que ejecución y serving no leen el `dist` físico ni escriben assets temporales.
10. Typecheck sin `any`, suites E2E verdes y un binario reproducible.

## 9. Benchmark: cold start antes de decidir

- Medir **desde `spawn` hasta que `/api/health` responde HTTP 200** (no desde el primer log). Guardar tiempos por corrida.
- Mínimo 30 arranques por candidato/variante, en la **misma máquina**, arquitectura, ambiente y carga. Reportar mediana, p95 y dispersión; distinguir arranque del proceso y preparación de Nest.
- Medir RSS pico/estable, tamaño final de ejecutable, primera respuesta de HTML/JS y tiempos de build **por separado**.
- Probar Bun `--compile` con y sin `--bytecode`, si aplica; Node SEA con y sin code cache si se implementa comparación.
- Registrar OS, CPU, RAM, versión exacta de runtime, opciones, cantidad/tamaño de assets y resultados crudos en CSV/JSON.
- No afirmar «zero-copy», «más rápido» ni «sin filesystem» para el proceso completo sin evidencia: la restricción concreta es **no leer assets FE del disco en el serving**.

## 10. Orden de trabajo para el agente

1. Inspeccionar repositorio y herramientas: identificar proyectos Nx, Angular builder/outputPath, `main.ts`, paths, versiones, package manager y `tsconfig`. **No asumir que los ejemplos anteriores son rutas reales**.
2. Escribir nota corta `poc-plan.md`: archivos nuevos/cambiados, riesgos, comandos, criterios de aceptación.
3. Implementar fixture y contrato común.
4. Implementar empaquetado Bun en TypeScript, incluidos nombres únicos/manifest si hacen falta.
5. Implementar provider/módulo/controller en Nest, con la condición `assets.size`.
6. Compilar, ejecutar desde directorio limpio, **E2E** y solucionar incompatibilidades evidenciadas.
7. Conectar el `dist/browser` real mediante Nx caching, sin reescribir Angular.
8. Ejecutar benchmark y generar tabla de resultados; si no está implementado Node SEA, marcar comparación como pendiente y no emitir veredicto.

**Entrega final obligatoria:** código TS y configuración mínima; comandos exactos reproducibles; lista breve de archivos modificados; resultados E2E; informe de incompatibilidades/costos; mediciones (o `NOT MEASURED` donde no haya datos). **No afirmar éxito sin ejecutar las pruebas.**

## 11. Referencias oficiales verificadas

- Bun — Single-file executables, assets, `Bun.embeddedFiles`, bytecode: https://bun.sh/docs/compiler/executables
- Bun — compatibilidad de ejecutables y límites: https://bun.com/docs/compiler/compatibility
- Bun — cambio sobre `emitDecoratorMetadata`: https://bun.com/blog/bun-v1.4
- Nx CLI Community vs Nx Cloud: https://nx.dev/docs/kb/nx-vs-turborepo
- Nx — caching y definición de inputs/outputs: https://nx.dev/docs/getting-started/tutorials/caching
- Angular — build oficial: https://angular.dev/tools/cli/build
- NestJS — decorators y metadata en DI: https://docs.nestjs.com/recipes/spring-boot
- Node 26 — SEA (candidato alternativo): https://nodejs.org/api/single-executable-applications.html

---

**Regla final para el agente:** *Implementa el POC mínimo que demuestre o descarte viabilidad; no construyas una plataforma antes de elegir runtime.*
