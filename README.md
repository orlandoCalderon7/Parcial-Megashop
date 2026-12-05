# MEGASHOP TECNOLOGÍA

## Evaluación parcial — Bases de Datos no Relacionales

**Institución:** Zegel

**Docente:** Contreras Martínez Félix Rafael 

**Periodo:** 2026-II

**Grupo:** 05

**Integrantes:** 

Calderon Agip Jose Orlando

Pomacarhua Alberco Hilda Lisbet

Querevalu Puescas Elmer David

## Índice

1. [Análisis del caso](#1-análisis-del-caso)
2. [Objetivos y arquitectura](#2-objetivos-y-arquitectura)
3. [Entidades y patrones de acceso](#3-entidades-y-patrones-de-acceso)
4. [Diccionario de datos](#4-diccionario-de-datos)
5. [Validación e índices](#5-validación-e-índices)
6. [Modelo Redis](#6-modelo-redis)
7. [Consultas implementadas](#7-consultas-implementadas)
8. [Cache-Aside y persistencia](#8-cache-aside-y-persistencia)
9. [Comparación tecnológica](#9-comparación-tecnológica)
10. [Instalación y ejecución](#10-instalación-y-ejecución)
11. [Pruebas y evidencias](#11-pruebas-y-evidencias)
12. [Conclusiones](#12-conclusiones)

## 1. Análisis del caso

MegaShop es una propuesta académica de comercio electrónico
y delivery de productos tecnológicos en Piura.

El uso de hojas de cálculo dificulta mantener identificadores únicos,
relacionar clientes con pedidos y recuperar información rápidamente.

La solución utiliza persistencia políglota mediante MongoDB y Redis.

Todos los datos del laboratorio son ficticios. Los importes se
expresan en soles peruanos.

## 2. Objetivos y arquitectura

### Objetivo general

Diseñar una solución NoSQL que permita organizar, consultar
y mantener información comercial, complementada con una capa
en memoria para operaciones temporales de acceso frecuente.

### Objetivos específicos

- Evitar duplicidad mediante identificadores e índices únicos.
- Validar estructuras BSON.
- Consultar pedidos mediante operadores nativos e índices.
- Generar reportes mediante Aggregation Pipeline.
- Recuperar estados y carritos mediante Redis.
- Demostrar expiración, caché y persistencia.

```mermaid
flowchart TD
    A[Scripts del laboratorio] --> B{Consultar Redis}
    B -->|Cache Hit| C[Respuesta en memoria]
    B -->|Cache Miss| D[MongoDB]
    D --> E[Guardar resultado con TTL]
    E --> C
    D --> F[Datos maestros y pedidos]
    B --> G[RDB y AOF]
```

MongoDB es la fuente definitiva. Redis conserva representaciones
derivadas y estados de corta duración.

Los scripts coordinan ambos motores. No existe una API ni una
sincronización automática en segundo plano.

## 3. Entidades y patrones de acceso

| Colección | Documentos iniciales | Finalidad |
|---|---:|---|
| clientes | 80 | Perfiles y direcciones |
| comercios | 10 | Tiendas afiliadas |
| productos | 100 | Catálogo e inventario |
| repartidores | 20 | Recursos de distribución |
| pedidos | 150 | Órdenes e historial de estados |
| carritos | 50 | Carritos activos recuperables |
| pagos | 120 | Transacciones y reembolsos |
| Total | 530 | Dataset inicial |

Se incluyen comercios, pedidos y productos, más cuatro
colecciones adicionales con responsabilidades diferenciadas.

### Relaciones

- Cliente 1:N pedidos mediante ObjectId.
- Comercio 1:N productos mediante ObjectId.
- Pedido 1:N ítems embebidos.
- Pedido 1:N eventos de estado embebidos.
- Repartidor 1:N pedidos mediante ObjectId.
- Cliente 1:0..1 carrito activo.
- Pedido 1:0..1 pago en el modelo simplificado.

El historial embebido está acotado por el flujo de estados.
No se emplea un array de crecimiento ilimitado.

Los ítems conservan nombre y precio histórico. Esta duplicación
es deliberada y evita alterar pedidos anteriores cuando cambia
el catálogo.

### Patrones de acceso

| Necesidad | Diseño |
|---|---|
| Pedidos de un cliente | Índice cliente_id y fecha_pedido |
| Pedidos por periodo | Índice fecha_pedido |
| Pedidos por estado, importe y fecha | Índice ESR |
| Consulta por SKU | Índice único |
| Catálogo disponible | Índice categoría, estado y precio |
| Carrito activo | Hash de Redis por código de cliente |
| Ranking | Sorted Set generado desde pedidos entregados |

## 4. Diccionario de datos

Todas las colecciones poseen _id de tipo ObjectId.

| Colección | Campos principales y tipos BSON |
|---|---|
| clientes | codigo_cliente, nombre, email, telefono: String; direcciones: Array de Object; fecha_registro: Date; activo: Boolean |
| comercios | codigo_comercio, nombre: String; direccion: Object; activo: Boolean |
| productos | sku, nombre, categoria, estado: String; comercio_id: ObjectId; precio: Decimal128; stock: Int32; especificaciones: Object; tags: Array de String; fecha_actualizacion: Date |
| repartidores | codigo_repartidor, nombre, telefono, vehiculo, zona: String; disponible: Boolean |
| pedidos | codigo_pedido, estado_actual: String; cliente_id: ObjectId; repartidor_id: ObjectId o Null; fecha_pedido y fecha_actualizacion: Date; direccion_entrega: Object; items e historial_estados: Array de Object; total: Decimal128 |
| carritos | cliente_id: ObjectId; items: Array de Object; subtotal: Decimal128; estado: String; ultima_actualizacion y expira_en: Date |
| pagos | codigo_pago, metodo, estado: String; pedido_id: ObjectId; monto: Decimal128; fecha_pago: Date; fecha_reembolso: Date o Null |

### Subdocumentos

Dirección:

```javascript
{
  etiqueta: "Principal",
  calle: "Calle de prueba 100",
  distrito: "Piura",
  referencia: "Referencia ficticia 100"
}
```

Ítem de pedido (ejemplo conceptual):

```javascript
{
  producto_id: ObjectId(),
  sku: "PROD-001",
  nombre: "Audífonos Bluetooth",
  cantidad: NumberInt(2),
  precio_unitario: NumberDecimal("89.00")
}
```

Evento del historial:

```javascript
{
  estado: "preparando",
  timestamp: new Date()
}
```

Los esquemas BSON completos, restricciones y campos obligatorios
se encuentran en mongodb/01_esquemas_validacion.js.

## 5. Validación e índices

Se utilizan validadores JSON Schema con nivel estricto y acción
de rechazo. Se comprueban tipos, campos obligatorios, estados
permitidos, cantidades positivas y montos no negativos.

Los validadores no garantizan por sí solos integridad referencial
entre colecciones ni igualdad entre totales calculados.
Por ello se incorpora una auditoría de referencias e importes.

### Regla ESR

Índice principal:

```javascript
{ estado_actual: 1, total: -1, fecha_pedido: 1 }
```

- Equality: estado_actual.
- Sort: total descendente.
- Range: fecha_pedido.

El laboratorio compara un escaneo natural forzado, el índice
forzado y el plan elegido libremente por MongoDB.

Las métricas son nReturned, totalDocsExamined,
totalKeysExamined y executionTimeMillis.

Los índices implican costo de almacenamiento y mantenimiento.
No se crean para campos sin patrones de acceso definidos.

Los importes se calculan inicialmente en céntimos enteros
y se almacenan con Decimal128 para evitar errores monetarios
de punto flotante durante la suma.

## 6. Modelo Redis

| Clave | Tipo | Datos | TTL |
|---|---|---|---:|
| sesion:demo-{cliente} | String | Identificador y rol ficticio | 1800 s |
| carrito:{cliente} | Hash | SKU y cantidad | Hasta 7200 s |
| pedido:estado:{pedido} | Hash | Estado, cliente y repartidor | 86400 s |
| ranking:productos | Sorted Set | SKU y unidades vendidas | 3600 s |
| cache:productos:audio | String JSON | Catálogo derivado | 300 s |
| demo:notificaciones:{cliente} | List | Notificaciones FIFO | 3600 s |

Los carritos persistentes de MongoDB tienen una retención de
siete días. El TTL de Redis no elimina su respaldo documental.

Las operaciones de modificación de carritos y rankings se
demuestran con claves demo para no alterar los datos maestros.

La reconstrucción de Redis se realiza mediante
scripts/sincronizar_redis.ps1, que extrae datos de MongoDB.

### Política de memoria

Se configura maxmemory de 128 MB y noeviction.

Se elige noeviction porque el laboratorio comparte caché y estados
de pedidos. volatile-lru podría desalojar estados con TTL;
allkeys-lru podría desalojar cualquier clave.

En una arquitectura de producción podría separarse una instancia
de caché de otra destinada a estados de negocio.

Noeviction puede rechazar escrituras al llegar al límite.
Se requiere monitoreo; no garantiza disponibilidad ilimitada.

## 7. Consultas implementadas

| Archivo | Contenido |
|---|---|
| mongodb/03_consultas_crud.js | Búsquedas, rango, filtros, proyecciones, agregación, inserción, actualización y eliminación controlada |
| mongodb/04_indices_esr.js | Comparación de planes de ejecución |
| mongodb/05_agregaciones.js | Ranking, ingresos, ticket promedio, comercios y pagos |
| mongodb/06_auditoria_integridad.js | Conteos, referencias, importes, estados y fechas |
| mongodb/08_actualizar_pedido.js | Actualización atómica de estado e historial |
| redis/01_sesiones.redis | SET, GET, TTL, DEL |
| redis/02_carritos.redis | HSET, HGETALL, HINCRBY, HDEL |
| redis/03_rankings_notificaciones.redis | ZADD, ZINCRBY, ZREVRANGE, LPUSH, RPOP |
| redis/04_ciclo_ttl.redis | EXPIRE, PERSIST, TTL, SCAN |

La atomicidad de MongoDB se aplica a un documento individual.
Las operaciones sobre MongoDB y Redis no constituyen una
transacción distribuida.

## 8. Cache-Aside y persistencia

El script cache_aside.ps1 ejecuta una primera consulta sin caché,
recupera el catálogo real desde MongoDB y almacena el resultado
en Redis durante 300 segundos.

La segunda consulta debe recuperar el mismo resultado sin
consultar MongoDB.

También modifica temporalmente un stock, invalida la clave,
recupera el dato actualizado y restaura el stock inicial.

Los tiempos incluyen el costo de Docker y del cliente de consola.
No representan exclusivamente la latencia interna del motor.

### Persistencia

Redis utiliza:

- RDB: snapshot con save 60 1.
- AOF: registro de escrituras con appendonly yes.
- appendfsync everysec.
- Volumen nombrado montado en /data.

El script de persistencia crea una clave temporal, solicita un
snapshot, verifica AOF, reinicia Redis y comprueba la recuperación.

Un reinicio ordenado no equivale a una prueba de corte eléctrico.
La configuración reduce la ventana de pérdida, pero no garantiza
pérdida cero frente a cualquier fallo.

## 9. Comparación tecnológica

| Modelo | Ventaja | Limitación | Aplicabilidad |
|---|---|---|---|
| Relacional | Integridad referencial, joins y transacciones | Adaptar esquemas y optimizar consultas complejas puede requerir más trabajo | Facturación y procesos relacionales |
| MongoDB | Documentos flexibles, datos embebidos e índices | Integridad entre colecciones requiere diseño y control | Catálogo y pedidos |
| Redis | Acceso rápido por clave y estructuras nativas | RAM limitada y necesidad de expiración y persistencia | Carritos, caché y sesiones |
| Cassandra | Escrituras distribuidas y almacenamiento de gran escala | Requiere diseñar por patrones de consulta | Telemetría futura |
| Neo4j | Consultas sobre relaciones y caminos | No es necesario para las operaciones básicas actuales | Recomendaciones y relaciones complejas |

Una alternativa relacional separaría clientes, direcciones,
pedidos, detalle_pedido y pagos en tablas con claves foráneas.

La propuesta documental embebería aquellos datos requeridos juntos,
manteniendo referencias para entidades independientes.

La decisión no presupone que NoSQL sea siempre más rápido.
El rendimiento depende del volumen, los índices, el hardware
y las consultas reales.

## Comparación con una Alternativa Relacional

A continuación, se contrasta la solución políglota implementada (MongoDB + Redis) frente a una arquitectura relacional tradicional (por ejemplo, PostgreSQL o SQL Server) para el caso MegaShop:

| Dimensión | Propuesta NoSQL (MongoDB + Redis) | Alternativa Relacional (SQL) |
| :--- | :--- | :--- |
| **Catálogo heterogéneo** | **Ventaja:** Atributos variables en `especificaciones` sin tablas EAV ni columnas nulas. | **Limitación:** Requiere tablas auxiliares o columnas `JSONB` para productos distintos. |
| **Lectura de pedidos** | **Ventaja:** Ítems, dirección e historial se recuperan en un solo documento sin *joins*. | **Limitación:** Exige unir 4 o 5 tablas (`pedidos`, `detalle`, `direcciones`, `historial`). |
| **Integridad referencial** | **Limitación:** Sin claves foráneas nativas; requiere validación aplicativa y auditoría (`06_auditoria_integridad.js`). | **Ventaja:** Claves foráneas y restricciones `CHECK` garantizadas por el motor. |
| **Transacciones** | **Limitación:** Atomicidad nativa por documento; sincronización MongoDB-Redis eventual. | **Ventaja:** Transacciones ACID multi-tabla nativas, ideales para contabilidad estricta. |
| **Datos volátiles y caché** | **Ventaja:** Redis ofrece TTL nativo y estructuras en RAM para carritos, sesiones y estados. | **Limitación:** El almacenamiento en disco y la limpieza de sesiones vencidas generan sobrecarga. |

## 10. Instalación y ejecución

Requisitos: Windows, PowerShell 7.3 o superior, Docker Desktop.

Desde la raíz del proyecto:

```powershell
pwsh -File .\scripts\inicializar.ps1
```

Este comando crea .env con credenciales locales, inicia Docker,
prepara esquemas, carga el dataset y reconstruye Redis.

Los puertos son 27018 para MongoDB y 6380 para Redis.
Estos puertos permiten evitar conflictos con otras instancias locales de MongoDB y Redis.

Para iniciar posteriormente sin cargar otra vez:

```powershell
pwsh -File .\scripts\inicializar.ps1 -SoloArranque
```

Para ejecutar todas las pruebas:

```powershell
pwsh -File .\scripts\probar.ps1
```

Si los datos derivados de Redis expiran:

```powershell
pwsh -File .\scripts\sincronizar_redis.ps1
```

Para demostrar una transición real de pedido:

```powershell
pwsh -File .\scripts\actualizar_estado.ps1
```

Esta última operación cambia voluntariamente un pedido en preparación
a en camino y reconstruye sus representaciones Redis.

Para detener los servicios sin eliminar datos:

```powershell
docker compose down
```

No utilizar docker compose down -v.

No volver a generar credenciales mientras se conserven
volúmenes inicializados con las credenciales anteriores.

### Consola MongoDB

Desde PowerShell:

```powershell
docker compose exec mongodb sh -c 'exec mongosh -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin megashop_db'
```

Dentro de mongosh:

```javascript
show collections
db.pedidos.countDocuments()
```

Salir mediante exit.

### Consola Redis

Desde PowerShell:

```powershell
docker compose exec redis redis-cli
```

Dentro de redis-cli:

```redis
PING
SCAN 0 MATCH carrito:* COUNT 20
HGETALL carrito:CLI-001
TTL carrito:CLI-001
ZREVRANGE ranking:productos 0 4 WITHSCORES
```

Salir mediante exit.

MongoDB Compass puede conectarse a localhost:27018
utilizando las credenciales locales de .env y autenticación admin.

Redis Insight se inicia automáticamente con Docker Compose en http://localhost:5540.

Para conectarlo al contenedor de Redis, utilizar la URL interna redis://default:<REDIS_PASSWORD>@redis:6379 (tomando <REDIS_PASSWORD> del archivo .env). 

No se requiere Redis Stack para las estructuras nativas utilizadas.


En Windows, si otra persona ejecuta pwsh -File .\scripts\inicializar.ps1,

PowerShell suele bloquear el script con un error de firma (SecurityError).

Puedes prevenirlo cambiando el comando inicial a:

```powershell
pwsh -ExecutionPolicy Bypass -File .\scripts\inicializar.ps1
```

## 11. Pruebas y evidencias

Las pruebas funcionales fueron ejecutadas en Windows mediante
PowerShell 7.7 y Docker Desktop el 28 de noviembre de 2026.

### Ejecución de comandos en la Consola de Mongosh

Consultar un solo producto

```powershell
db.productos.findOne()
```

```mermaid
flowchart LR
    DOC["<b>Colección: productos</b><br/>db.productos.findOne()"]

    DOC --> ID["_id: ObjectId('6b139a745083cf789b6ed535')"]
    DOC --> SKU["sku: 'PROD-001'"]
    DOC --> COM["comercio_id: ObjectId('6b139a745083cf789b6ed52c')"]
    DOC --> NOM["nombre: 'Audífonos Bluetooth – Modelo T1'"]
    DOC --> CAT["categoria: 'Audio'"]
    DOC --> PRE["precio: Decimal128('89.00')"]
    DOC --> STK["stock: 20"]
    DOC --> EST["estado: 'disponible'"]
    DOC --> FEC["fecha_actualizacion: ISODate('2026-12-05T05:00:36.891Z')"]

    DOC --> ESP["<b>especificaciones (Objeto)</b>"]
    ESP --> CON["conexion: 'Bluetooth'"]

    DOC --> TAG["<b>tags (Arreglo)</b>"]
    TAG --> T1["'catalogo'"]
    TAG --> T2["'Audio'"]
```
Buscar un producto específico

```powershell
db.productos.find({ sku: 'PROD-004' })
```
```mermaid
flowchart LR
    DOC["<b>Colección: productos</b><br/>db.productos.find({ sku: 'PROD-004' })"]

    DOC --> ID["_id: ObjectId('6b139a745083cf789b6ed538')"]
    DOC --> SKU["sku: 'PROD-004'"]
    DOC --> COM["comercio_id: ObjectId('6b139a745083cf789b6ed52f')"]
    DOC --> NOM["nombre: 'Mouse inalámbrico – Modelo T1'"]
    DOC --> CAT["categoria: 'Periféricos'"]
    DOC --> PRE["precio: Decimal128('59.00')"]
    DOC --> STK["stock: 23"]
    DOC --> EST["estado: 'disponible'"]
    DOC --> FEC["fecha_actualizacion: ISODate('2026-12-05T05:00:36.891Z')"]

    DOC --> ESP["<b>especificaciones (Objeto)</b>"]
    ESP --> SEN["sensor: 'Óptico'"]

    DOC --> TAG["<b>tags (Arreglo)</b>"]
    TAG --> T1["'catalogo'"]
    TAG --> T2["'Periféricos'"]
```

Contar los productos existentes

```powershell
db.productos.countDocuments()
```

```mermaid
flowchart LR
    DB["<b>Base de datos: megashop_db</b>"] --> CMD["db.productos.countDocuments()"]
    CMD --> RES["<b>Total de documentos:</b> 100"]
```

### Ejecución de comandos en el Workbench de Redis Insight

Para demostrar el manejo de sesiones activas en memoria sin sobrecargar MongoDB, se utilizan claves de tipo **String** con expiración automática (**TTL**):

Guarda en la memoria RAM de Redis una sesión temporal para el cliente CLI-001 que se borra sola a los 30 minutos

Lee y recupera desde la memoria RAM el valor guardado para la sesión del cliente CLI-001C

Consulta cuántos segundos le quedan de vida a la sesión del cliente CLI-001 antes de eliminarse automáticamente de la memoria RAM

```powershell
SET demo:sesion:CLI-001 '{"cliente":"CLI-001","rol":"CLIENTE"}' EX 1800
GET demo:sesion:CLI-001
TTL demo:sesion:CLI-001
```

```mermaid
flowchart TD
    R["<b>Redis: Sesión Temporal</b><br/>Clave: demo:sesion:CLI-001"]

    R --> S1["<b>1. SET</b> demo:sesion:CLI-001<br/>'{cliente: CLI-001, rol: CLIENTE}' EX 1800"]
    S1 --> R1["Respuesta: OK"]

    R1 --> S2["<b>2. GET</b> demo:sesion:CLI-001"]
    S2 --> R2["Respuesta: '{cliente: CLI-001, rol: CLIENTE}'"]

    R2 --> S3["<b>3. TTL</b> demo:sesion:CLI-001"]
    S3 --> R3["Respuesta: (integer) 1800 s"]
```

### Resultados funcionales

| Indicador | Resultado |
|---|---|
| Contenedores MongoDB y Redis | Healthy |
| Colecciones MongoDB | 7 |
| Documentos iniciales | 530 |
| Integridad referencial del dataset | Correcta |
| Coherencia de importes, estados y fechas | Correcta |
| Consultas CRUD | Correctas |
| Stock negativo | Rechazado: error 121 |
| SKU duplicado | Rechazado: error 11000 |
| Aggregation Pipeline | Correcto |
| Operaciones nativas Redis | Correctas |
| Cache-Aside e invalidación | Correctos |
| Comparaciones MongoDB y Redis | 409 correctas |
| Persistencia tras reinicio ordenado | Correcta |
| Ejecución integral de probar.ps1 | Sin excepciones |

### Evaluación del índice ESR

| Métrica | COLLSCAN | IXSCAN |
|---|---:|---:|
| Documentos recuperados | 30 | 30 |
| Documentos examinados | 150 | 30 |
| Claves examinadas | 0 | 31 |
| Ordenamiento adicional | Sí | No |
| Tiempo de ejecución | 0 ms | 0 ms |

El índice ESR redujo en 80% los documentos examinados.
MongoDB seleccionó también el índice en el plan no forzado.

Debido al tamaño del dataset, los tiempos registrados no
demuestran una reducción de latencia interna de MongoDB.

```mermaid
flowchart TD
    Q["<b>Evaluación del Índice ESR (esr_pedidos)</b><br/>db.pedidos.find(...).sort({ total: -1 }).explain('executionStats')"]

    Q --> C["<b>COLLSCAN (Sin índice)</b>"]
    Q --> I["<b>IXSCAN (Con índice ESR)</b>"]

    C --> C1["Documentos recuperados: 30"]
    C --> C2["Documentos examinados: 150"]
    C --> C3["Claves examinadas: 0"]
    C --> C4["Ordenamiento adicional (SORT): Sí"]
    C --> C5["Tiempo de ejecución: 0 ms"]

    I --> I1["Documentos recuperados: 30"]
    I --> I2["Documentos examinados: 30"]
    I --> I3["Claves examinadas: 31"]
    I --> I4["Ordenamiento adicional (SORT): No"]
    I --> I5["Tiempo de ejecución: 0 ms"]
```

### Evaluación Cache-Aside

| Indicador | Resultado |
|---|---:|
| Cache Miss | 1277 ms |
| Cache Hit | 308 ms |
| TTL configurado | 300 segundos |
| TTL observado | 299 segundos |
| Lecturas MongoDB para dos solicitudes | 1 |
| Reducción de tiempo observada | 75.88% |

La medición incluye Docker y el arranque de las consolas.
Corresponde a una ejecución individual, no a un benchmark
estadístico ni a la latencia interna de los motores.

```mermaid
flowchart TD
    CA["<b>Evaluación Cache-Aside (MongoDB + Redis)</b><br/>Clave: cache:producto:PROD-004"]

    CA --> M["<b>1. Cache Miss (1277 ms)</b><br/>Redis vacío → Lectura en MongoDB → Guarda en Redis"]
    CA --> H["<b>2. Cache Hit (308 ms)</b><br/>Lectura directa desde Redis (sin consultar MongoDB)"]

    M --> RES["<b>Resultados de la Evaluación</b>"]
    H --> RES

    RES --> R1["TTL configurado: 300 segundos"]
    RES --> R2["TTL observado: 299 segundos"]
    RES --> R3["Lecturas MongoDB (2 solicitudes): 1"]
    RES --> R4["Reducción de tiempo observada: 75.88%"]
```
````[cite: 13]

### Evaluación de Redis

| Indicador | Resultado |
|---|---|
| Carritos reconstruidos | 50 |
| Estados reconstruidos | 60 |
| Productos en ranking | 55 |
| RDB | 10 KB |
| AOF registrado | 100644 bytes |
| Memoria utilizada | Aproximadamente 1 MB |
| Memoria máxima | 128 MB |
| Política | noeviction |
| Último snapshot | Correcto |
| AOF habilitado | Sí |
| Recuperación después del reinicio | Correcta |

### Reproducibilidad

El dataset contiene datos ficticios generados mediante patrones
deterministas. Las distribuciones de estados, categorías y stock
no pretenden representar estadísticas comerciales reales.

La auditoría completa está diseñada para el dataset inicial
de 530 documentos. Los carritos tienen una retención de siete
días, por lo que el conteo puede disminuir después de ese periodo.

Redis contiene estructuras temporales que pueden reconstruirse
desde MongoDB mediante sincronizar_redis.ps1.

Para una nueva evaluación después del vencimiento de los carritos,
utilizar una instancia de laboratorio nueva e independiente.

La auditoría carga el dataset académico en memoria. En producción
se requerirían mecanismos de procesamiento por lotes.

Las capturas deben corresponder a ejecuciones reales y guardarse
en la carpeta evidencias/. El registro de ejecución se encuentra en [pruebas_funcionales.txt](evidencias/pruebas_funcionales.txt).

## 12. Conclusiones

La propuesta integra almacenamiento documental y estructuras
en memoria, aplicando validación, indexación, atomicidad,
agregaciones, expiración y persistencia.

El cumplimiento definitivo debe corroborarse mediante las pruebas
locales, evidencias y sustentación técnica.

## Referencias académicas

- Contreras Martínez, F. R. Bases de Datos no Relacionales:
  Bloque 1, ciclo 2026-II. Sesiones 1 a 10. Zegel.
- Zegel. Rúbrica de evaluación parcial de Bases de Datos
  no Relacionales.
- Indicaciones de la sesión 8 proporcionadas mediante transcripción.

Los manuales oficiales de MongoDB y Redis pueden utilizarse
como apoyo complementario.
