# Contribuir

Lee [AGENTS.md](../AGENTS.md) y la [tabla de propiedad](integration.md#1-propiedad-de-carpetas). Trabaja en tu rama o worktree y mantén los commits pequeños, en inglés. El orquestador integra en `dev`. Registra cambios que necesiten otra área en [solicitudes de integración](requests/README.md).

- TypeScript estricto y ESM. Los imports relativos llevan extensión `.ts`. Los tipos compartidos se exportan como contratos Zod desde `@mos/schemas`. Python queda en el adaptador del trabajador local.
- Usa inglés en código e identificadores y español en UI, documentación e instrucciones. El contenido y los subtítulos siguen el idioma del negocio.
- Usa originales autorizados en solo lectura y mantén los derivados en el espacio de trabajo. Las reglas editoriales específicas viven en preferencias. Usa fixtures identificados como tales y conserva las credenciales fuera del repo.
- Registra las comprobaciones hechas y las dependencias externas que falten. Para cambios de documentación, ejecuta el comprobador de enlaces relativos. Admite rutas y anclas de GitHub Markdown.

```bash
pnpm install --frozen-lockfile
pnpm -r typecheck
pnpm -r test
node docs/check-links.mjs
```

El panel dispone de `pnpm panel:check`, `pnpm panel:release` y su suite de pruebas en `tools/deska-panel-dev/`. [Comprobaciones del panel](../apps/deska-panel/README.md).
