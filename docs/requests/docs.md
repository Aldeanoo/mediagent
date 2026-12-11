# Seguimiento de pruebas en Windows

Observado al validar la base `32bda37` en Windows con Node 24, pnpm 12.8.1 y FFmpeg 9.

- **MCP y Website Studio.** `pnpm --filter @mos/mcp test` puede devolver `EBUSY` al eliminar `.runner.sqlite` en la limpieza de `packages/mcp/test/website.test.ts`. El archivo sigue abierto cuando se elimina el espacio temporal. La prueba también pasó en otra ejecución. Revisar la finalización del ejecutor antes de retirar ese espacio.
- **Web y ESLint.** La invocación por `npm exec` falló con `ENOENT` en el manifiesto de su caché `_npx`. La prueba aislada pasó con npm 10.9.4, las versiones de ESLint y su preset fijadas por Web instaladas en una carpeta temporal del worktree, y npm en modo offline. Revisar el arranque de lint en una instalación limpia de Windows.
- **Suite recursiva.** La ejecución paralela alcanzó el límite predeterminado de 5 s en pruebas de CLI y del motor multimedia. Las ejecuciones por paquete y con más tiempo permiten distinguir estos fallos de la limpieza de MCP.

Estos son resultados de validación local. Las [instrucciones de contribución](../contributing.md) conservan los comandos habituales de prueba.
