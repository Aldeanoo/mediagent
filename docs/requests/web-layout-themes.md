# Datos del calendario y de los dispositivos

## Calendario

La interfaz lee `getCalendar` y guarda cambios vinculados mediante `syncPush` con `expectedVersion`. El contrato actual de `CalendarEntry` requiere `contentId` y carece de ID y título propios. Los eventos sin pieza quedan en el navegador y la interfaz lo indica.

Se necesita ampliar el contrato compartido con un ID estable, título y pieza opcional, con compatibilidad de lectura para las entradas actuales. Las mutaciones del calendario deben validar que la pieza, si existe, pertenece al negocio y conservar la protección contra versiones obsoletas. Cubrir creación, edición, cambio de fecha, borrado y conflicto entre clientes.

## Dispositivos

`Device` comunica nombre, disponibilidad y última conexión. Para mostrar tipo y capacidades reales por tarjeta, el registro y las señales del worker deben incluir tipo de equipo y resultados de las pruebas de GPU/NVENC, FFmpeg y Whisper. La UI usa el nombre para elegir el icono y muestra «Sin datos» para capacidades que el contrato no comunica.

