# LobbyControl

Sistema local de escritorio para la gestión y control de audiencias de la Ley de Lobby (Ley N° 20.730).

---

## Arquitectura y Stack (v4.0.0)

- **Plataforma y UI:** Electron 45, React 19, TypeScript 7, Tailwind CSS 4 y Vite 8.
- **Separación de procesos:** `main` (Electron, protocolo de aplicación y despacho IPC), `persistence` (`utilityProcess` dedicado con `node:sqlite`), `preload` (`contextBridge` con `contextIsolation: true` y `nodeIntegration: false`) y `renderer` (interfaz React).
- **Autenticación y publicación:** sesión SSO en partición aislada de Electron con cifrado local mediante `safeStorage` (y soporte opcional para MSAL con `@azure/msal-node` cuando se configuran las variables de Entra ID), además de sincronización y publicación firmada con verificación SHA-256 y Ed25519.

---

## Estructura del Repositorio

```text
apps/desktop/       Procesos de la aplicación (main, persistence, preload, renderer, assets)
packages/           Módulos compartidos (application, contracts, identity, persistence, publication, ui)
config/             Configuraciones de Vite, Vitest y Electron Builder
scripts/            Utilidades de desarrollo, validación, Electron Fuses (desktop/) y release (release/)
tests/              Pruebas organizadas por dominio (application, identity, ipc, persistence, publication, release, smoke)
```

---

## Comandos Principales

### Desarrollo y Compilación
- `npm run dev`: compila el backend si hace falta, activa el watch del renderer y abre Electron.
- `npm run desktop:build`: limpia `out/desktop`, valida la base, compila los paquetes y construye los procesos.

### Verificación Estática
- `npm run desktop:typecheck`: verificación de tipos TypeScript en `apps/desktop` y `packages`.
- `npm run desktop:lint`: revisión ESLint en código, scripts, pruebas y configuración.
- `npm run desktop:validate`: validación de reglas de arquitectura, seguridad y configuración base.

### Pruebas (Ejecución Manual)
- `npm test`: compila los paquetes, ejecuta las pruebas unitarias con Vitest (`config/vitest.config.mts`) y la verificación de release (`tests/release/release-pipeline.test.cjs`).
- `npm run test:smoke`: ejecuta las pruebas smoke de `tests/smoke` sobre procesos de Electron.

### Empaquetado (Windows x64)
- `npm run electron:build`: empaqueta la aplicación en directorio con `electron-builder`.
- `npm run electron:installer`: genera el instalador NSIS para Windows x64 sin publicación automática.
- `npm run release:build`: ejecuta el flujo de release interno con `SHA256SUMS.txt`, manifiesto y SBOM.

---

## Contexto de Desarrollo e Integración Interna

Este sistema ha sido construido a medida para resolver las necesidades particulares de gestión, visualización y auditoría de audiencias públicas reguladas por la Ley de Lobby (Ley N° 20.730). Su arquitectura de comunicación (basada en el puente IPC nativo de Electron) y su motor de sincronización de bases de datos se encuentran acoplados a servicios y repositorios específicos de este entorno interno.

## Nota Técnica sobre Portabilidad y Adaptabilidad

Si bien el proyecto está configurado para operar en un entorno cerrado y específico:
* **Arquitectura Base:** La estructura del proyecto y su separación en procesos de Electron (`contextBridge`, `preload` y `utilityProcess` de persistencia) sirve como referencia para aplicaciones de escritorio con comunicación local controlada.
* **Adaptación de APIs:** La lógica de negocio y las consultas de sincronización de base de datos pueden modificarse o adaptarse para interactuar con otras APIs de almacenamiento en la nube, bases de datos remotas u otros sistemas de autenticación empresarial y directorios externos.
