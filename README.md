# Bola de Oro Bingo — Sistema Integral de Sala Física y Virtual

Sistema completo listo para ejecutarse localmente en cualquier navegador moderno (sin necesidad de instalar servidores ni dependencias externas) o subirse a un hosting web.

## Estructura del Proyecto

- `index.html`: Interfaz principal dividida en 4 módulos (Taquilla y Folios, Cabina y Sorteo, Sala Virtual en Línea y Corte de Caja).
- `css/styles.css`: Estilos visuales de la marca **Bola de Oro Bingo** y diseño exacto de los cartones físicos (**Rojo**, **Verde 2x1** y **Negro Especial/Magna**).
- `js/app.js`: Motor financiero por porcentajes, validación de rangos de folios sin traslape, generador criptográficamente seguro de 75 bolas, mecánica progresiva de **El Cachito** y exportación de corte en CSV.

## Cómo Usarlo

1. Descomprime este archivo `.zip` dentro de tu carpeta de proyectos.
2. Haz doble clic sobre `index.html` para abrirlo directamente en Chrome, Edge, Safari o Firefox.

## Alcance real (v1.1)

- **Persistencia local:** todo el estado (venta, bolas cantadas, configuración y corte) se guarda en el navegador (`localStorage`). Si se recarga la página, la corrida se recupera. No hay base de datos ni cuentas: es una sola sala en un solo equipo/navegador.
- **Sala Virtual:** es una simulación local en el mismo navegador donde corre la cabina. **No** es multijugador en línea real: jugadores remotos en otros dispositivos requerirían un servidor (sockets + base de datos + pagos), que es la fase 2.
- **Validador de cartones físicos:** la matriz de cada folio se genera de forma determinista desde su número (`CORRIDA-folio`). Solo coincide con cartones impresos generados por este mismo sistema; un cartón impreso por otro medio no se puede validar con esta matriz.
- **Protecciones de dinero:** los porcentajes deben sumar 100 para guardarse, un mismo folio no puede cobrar dos veces el mismo premio en la corrida, y si El Cachito cae, el pozo reinicia a su base en la siguiente corrida (no se duplica).

## Despliegue

Sitio estático sin dependencias: se publica tal cual en Vercel (o cualquier hosting) usando la raíz del repositorio como salida.
