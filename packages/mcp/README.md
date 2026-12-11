# @mos/mcp

Servidor MCP de Marketing OS para operar el repo local con un agente. [`createServer()`](src/server.ts) crea el servidor sin elegir transporte y `REPO_ROOT` identifica la raíz. El punto de entrada stdio conecta el transporte y deja stdout para el protocolo.

```ts
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "@mos/mcp";

await createServer().connect(new StdioServerTransport());
```

Registra [`.mcp.json`](../../.mcp.json) y prueba `list_businesses`. El script de arranque es `pnpm --silent --filter @mos/mcp start`. `pnpm --filter @mos/mcp typecheck` y `pnpm --filter @mos/mcp test` comprueban tipos, herramientas y Website Studio. [Catálogo de herramientas](../../docs/mcp-tools.md).
