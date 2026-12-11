# Marketing OS — instrucciones para agentes

Marketing OS es un repositorio de marketing guiado por agentes. Convierte material real grabado (por ejemplo, un lote de vídeos de una pizzería) en reels revisados, fotos, calendario, webs Astro e informes. Se usa desde tres sitios con el mismo núcleo: el repo con tu propio agente (MCP/CLI), la Web App y un Community Panel de Deska.

Lee el [contrato de integración](docs/integration.md) antes de editar. El [índice de guías](docs/README.md) enlaza la puesta en marcha, los contratos y la demo.

## Reglas de trabajo (todos los agentes)

1. **Trabaja solo en tus carpetas.** La tabla de propiedad está en `docs/integration.md`. Si necesitas un cambio fuera de ellas (sobre todo en `packages/schemas`), no lo hagas: descríbelo en `docs/requests/<tu-area>.md` y sigue con un adaptador local.
2. **Los contratos mandan.** Todos los tipos compartidos salen de `@mos/schemas` (Zod). No redefinas `Business`, `MediaAsset`, `EditPlan`, `Job`… en otro sitio. El núcleo devuelve IDs, estados, versiones y rutas, no texto libre.
3. **TypeScript primero.** Node 24, pnpm workspaces, ESM y TS estricto. Los paquetes exportan su fuente `.ts` directamente (`main: ./src/index.ts`); se ejecutan con `tsx` y Next usa `transpilePackages`. Los imports relativos llevan la extensión `.ts`. Python solo se usa en `workers/local/python` (adaptador de cómputo).
4. **Nunca modifiques originales.** Las carpetas de origen autorizadas son de solo lectura. Todo lo derivado (proxies, previews, exports) va dentro de `workspaces/<slug>/`.
5. **Nada de secretos en el código.** Se leen de `.env` en la raíz (ver `.env.example`). No imprimas claves en logs.
6. **Nada de simulaciones presentadas como reales.** Un stub debe decir que es stub (`NotImplemented` o un log claro). El jurado debe ver acciones reales.
7. **Idioma:** código, identificadores y commits en inglés. Producto (UI, textos al usuario, skills de cara al usuario, informes) en español. Los subtítulos y el copy siguen `business.languages.content`.
8. **Commits pequeños y frecuentes** en tu rama, con mensajes en inglés (`feat(media-engine): ...`). No hagas push a ningún remoto. No hagas merge a `dev`: lo hace el orquestador.
9. **Pruebas:** cada paquete tiene `typecheck` y `test` (vitest). Antes de terminar, `pnpm -r typecheck` y tus tests deben pasar.
10. **No copies trabajo previo de clientes reales** salvo lo que se indique explícitamente. Las reglas editoriales de un negocio no se fijan en el código: salen del onboarding (`preferences.json`).

## Ejecutar

```bash
pnpm install --frozen-lockfile
pnpm -r typecheck
pnpm -r test
node docs/check-links.mjs
```

Puertos locales: API `8787`, Web `3000`. MCP por stdio (`pnpm --filter @mos/mcp start`).
