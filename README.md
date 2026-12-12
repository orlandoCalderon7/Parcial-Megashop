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

**Link del video** 

https://www.youtube.com/watch?v=4PLYzyuXtdE


## Índice

1. [Análisis del caso](#1-análisis-del-caso)
2. [Instalación, ejecución y conexión](#2-instalación-ejecución-y-conexión)
3. [Objetivos y arquitectura](#3-objetivos-y-arquitectura)
4. [Entidades y patrones de acceso](#4-entidades-y-patrones-de-acceso)
5. [Diccionario de datos](#5-diccionario-de-datos)
6. [Validación e índices](#6-validación-e-índices)
7. [Modelo Redis](#7-modelo-redis)
8. [Consultas y casos de uso](#8-consultas-y-casos-de-uso)
9. [Cache-Aside y persistencia](#9-cache-aside-y-persistencia)
10. [Comparación tecnológica](#10-comparación-tecnológica)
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

## 2. Instalación, ejecución y conexión

**Requisitos:** Windows, Git, PowerShell 7.3 o superior y Docker Desktop en ejecución. MongoDB Compass es opcional.

### Primera instalación

**Paso 1. Clonar el repositorio**

```powershell
git clone https://github.com/orlandoCalderon7/Parcial-Megashop.git
```

**Paso 2. Ingresar a la carpeta del proyecto**

```powershell
cd Parcial-Megashop
```

**Paso 3. Inicializar el proyecto**

```powershell
pwsh -ExecutionPolicy Bypass -File .\scripts\inicializar.ps1
```

El script genera el `.env` local si no existe, inicia Docker, prepara los esquemas e índices, carga los 530 documentos y sincroniza Redis. La carga inicial requiere una base vacía.

**Paso 4. Verificar los servicios**

```powershell
docker compose ps
```

### Conexión a MongoDB y Redis

Las credenciales de conexión se encuentran en el archivo `.env`:

```powershell
Get-Content .env
```

**MongoDB (Mongosh):**

```powershell
docker compose exec mongodb sh -c 'exec mongosh -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin megashop_db'
```

**MongoDB Compass:** `localhost:27018`, usuario y contraseña de `.env`, autenticación en `admin` y base `megashop_db`.

**Redis (Redis CLI):**

```powershell
docker compose exec redis redis-cli
```

**RedisInsight:** abrir [http://localhost:5540](http://localhost:5540) y agregar una conexión con host `redis`, puerto `6379`, usuario `default` y contraseña `REDIS_PASSWORD` de `.env`.

Los puertos locales predeterminados son 27018 para MongoDB y 6380 para Redis. No se requiere Redis Stack.

### Actualización y uso posterior

Actualizar el repositorio:

```powershell
git pull origin main
```

Iniciar sin volver a cargar los datos:

```powershell
pwsh -ExecutionPolicy Bypass -File .\scripts\inicializar.ps1 -SoloArranque
```

Detener los servicios:

```powershell
docker compose down
```

Para conservar los datos, mantener el `.env` y los volúmenes existentes.

**Otros comandos del proyecto:**

| Operación | Comando |
|---|---|
| Ejecutar las pruebas | `pwsh -ExecutionPolicy Bypass -File .\scripts\probar.ps1` |
| Reconstruir los datos de Redis | `pwsh -ExecutionPolicy Bypass -File .\scripts\sincronizar_redis.ps1` |
| Demostrar un cambio de estado de pedido | `pwsh -ExecutionPolicy Bypass -File .\scripts\actualizar_estado.ps1` |

## 3. Objetivos y arquitectura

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

El diagrama representa el flujo Cache-Aside de las consultas que utilizan caché, no todas las operaciones del laboratorio.

MongoDB es la fuente definitiva de los datos maestros. Redis conserva representaciones
derivadas y estados de corta duración.

Los scripts coordinan ambos motores. No existe una API ni una
sincronización automática en segundo plano.

## 4. Entidades y patrones de acceso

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

## 5. Diccionario de datos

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

Ítem de pedido (ejemplo conceptual; `ObjectId()` representa una referencia a un producto existente):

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

## 6. Validación e índices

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

## 7. Modelo Redis

### ¿Por qué utilizamos Redis?

MegaShop necesita consultar constantemente información como carritos, estados de pedidos y sesiones de clientes. Elegimos Redis porque almacena datos en memoria RAM y permite recuperar información frecuente sin tener que consultar MongoDB cada vez, siempre que esté disponible en Redis.

Mientras MongoDB conserva la información principal del negocio, Redis facilita el acceso rápido a datos temporales o de consulta frecuente. Esta combinación se conoce como **persistencia políglota**.

### Estructuras de datos

| Clave | Tipo | Datos | TTL |
|---|---|---|---:|
| `sesion:demo-{cliente}` | String | Identificador y rol ficticio | 1800 s |
| `carrito:{cliente}` | Hash | SKU y cantidad | Hasta 7200 s |
| `pedido:estado:{pedido}` | Hash | Estado, cliente y repartidor | 86400 s |
| `ranking:productos` | Sorted Set | SKU y unidades vendidas | 3600 s |
| `cache:productos:audio` | String JSON | Catálogo derivado | 300 s |
| `demo:notificaciones:{cliente}` | List | Notificaciones FIFO | 3600 s |

String permite guardar valores simples o JSON; Hash organiza varios campos de un mismo registro; Sorted Set mantiene productos ordenados por unidades vendidas y List permite atender notificaciones en orden de llegada.

El TTL elimina automáticamente claves temporales al vencer su plazo. Los carritos de MongoDB tienen una retención de siete días, independiente de la expiración en Redis.

Las modificaciones de carritos y rankings se demuestran con claves de prueba. Las sesiones de la sincronización usan `sesion:demo-{cliente}` y las pruebas independientes usan `demo:sesion:{cliente}`. El script `scripts/sincronizar_redis.ps1` reconstruye carritos, estados y rankings desde MongoDB; con `-CrearSesiones` también genera sesiones ficticias.

### Política de memoria

Se configura `maxmemory` de 128 MB y la política `noeviction` para evitar que Redis desaloje información importante al alcanzar el límite de memoria. La expiración por TTL sigue funcionando.

Se descartan `volatile-lru` y `allkeys-lru` porque podrían desalojar estados de pedidos antes de su vencimiento. `noeviction` puede rechazar escrituras que necesiten más memoria cuando se alcanza el límite, por lo que requiere monitoreo. En producción se podría separar la caché de los estados del negocio en instancias independientes de Redis.

## 8. Consultas y casos de uso

Las siguientes consultas representan ocho necesidades del negocio. Las capturas corresponden a ejecuciones reales del 11 de diciembre de 2026. Las fechas, los identificadores internos y los TTL pueden variar según el momento de ejecución.

### Casos de uso de MongoDB

Desde la raíz del proyecto, en PowerShell 7, cargar las funciones de conexión y ejecutar los scripts correspondientes:

```powershell
. .\scripts\comun.ps1
Invoke-Mongo --file /scripts/mongodb/03_consultas_crud.js
Invoke-Mongo --file /scripts/mongodb/05_agregaciones.js
```

Los ejemplos siguientes son fragmentos de esos scripts; se ejecutan en Mongosh sobre `megashop_db`. Las capturas muestran las secciones relevantes de la salida de los scripts.

#### MongoDB 01 — Historial de pedidos de un cliente

**Objetivo:** Atender una consulta del cliente CLI-001 y conocer sus pedidos, fechas, importes y estados, del más reciente al más antiguo.

```javascript
const cliente = db.clientes.findOne({
  codigo_cliente: "CLI-001"
});

assert(cliente, "Cliente de prueba inexistente");

printjson(
  db.pedidos.find(
    { cliente_id: cliente._id },
    {
      _id: 0,
      codigo_pedido: 1,
      fecha_pedido: 1,
      total: 1,
      estado_actual: 1
    }
  ).sort({ fecha_pedido: -1 }).toArray()
);
```

![MongoDB 01 — Historial de pedidos de un cliente](evidencias/mongodb/01_historial_cliente.png)

**Resultado:** Se encontraron dos pedidos, PED-0001 por S/ 89.00 y PED-0081 por S/ 1969.00, ambos pendientes. Esto permite a atención al cliente conocer sus compras y su estado.

#### MongoDB 02 — Pedidos de los últimos 15 días

**Objetivo:** Consultar hasta diez pedidos recientes para que el área de operaciones pueda revisar la actividad comercial.

```javascript
printjson(
  db.pedidos.find(
    {
      fecha_pedido: {
        $gte: new Date(Date.now() - 15 * 86400000),
        $lt: new Date()
      }
    },
    { _id: 0, codigo_pedido: 1, total: 1, fecha_pedido: 1 }
  ).sort({ fecha_pedido: -1 }).limit(10).toArray()
);
```

![MongoDB 02 — Pedidos de los últimos 15 días](evidencias/mongodb/02_pedidos_recientes.png)

**Resultado:** Se mostraron diez pedidos ordenados por fecha descendente, con su código, fecha e importe. El límite de diez corresponde a la consulta, no al total de pedidos del periodo.

#### MongoDB 03 — Gestión controlada del inventario

**Objetivo:** Comprobar que podemos registrar un producto temporal, descontar dos unidades de stock, actualizar sus etiquetas y eliminarlo sin afectar el catálogo principal.

```javascript
const base = db.productos.findOne({ sku: "PROD-001" });
const demoId = ObjectId();

const demo = {
  ...base,
  _id: demoId,
  sku: "DEMO-CRUD-001",
  nombre: "Producto temporal de prueba",
  stock: NumberInt(10),
  estado: "disponible"
};

assert(
  !db.productos.findOne({ sku: demo.sku }),
  "Existe un producto temporal anterior. Revisarlo antes de continuar."
);

try {
  printjson(db.productos.insertOne(demo));

  printjson(
    db.productos.updateOne(
      { _id: demoId, stock: { $gte: 2 } },
      {
        $inc: { stock: -2 },
        $set: { estado: "disponible" },
        $currentDate: { fecha_actualizacion: true },
        $addToSet: { tags: "demostracion" }
      }
    )
  );

  printjson(
    db.productos.updateOne(
      { _id: demoId },
      { $push: { tags: "temporal" } }
    )
  );

  printjson(
    db.productos.updateOne(
      { _id: demoId },
      { $pull: { tags: "temporal" } }
    )
  );

  const resultado = db.productos.findOne({ _id: demoId });

  printjson(resultado);
  assert.strictEqual(8, Number(resultado.stock));

} finally {
  const eliminado = db.productos.deleteOne({ _id: demoId });
  printjson(eliminado);
}

assert.strictEqual(0, db.productos.countDocuments({ _id: demoId }));
```

![MongoDB 03 — Gestión controlada del inventario](evidencias/mongodb/03_crud_producto.png)

**Resultado:** La inserción fue reconocida, las tres actualizaciones modificaron un documento y el stock pasó de 10 a 8. La eliminación devolvió `deletedCount: 1`, retirando el producto temporal DEMO-CRUD-001.

#### MongoDB 04 — Productos más vendidos

**Objetivo:** Identificar los cinco productos con más unidades vendidas en pedidos entregados y conocer sus ingresos, para orientar las decisiones de inventario.

```javascript
printjson(
  db.pedidos.aggregate([
    { $match: { estado_actual: "entregado" } },
    { $project: { items: 1 } },
    { $unwind: "$items" },
    {
      $group: {
        _id: "$items.sku",
        nombre: { $first: "$items.nombre" },
        unidades: { $sum: "$items.cantidad" },
        ingresos: {
          $sum: {
            $multiply: [
              "$items.cantidad",
              "$items.precio_unitario"
            ]
          }
        }
      }
    },
    { $sort: { unidades: -1, _id: 1 } },
    { $limit: 5 }
  ]).toArray()
);
```

![MongoDB 04 — Productos más vendidos](evidencias/mongodb/04_productos_vendidos.png)

**Resultado:** PROD-049 lideró con cinco unidades e ingresos de S/ 1495.00, seguido de PROD-031 y PROD-059 con cuatro unidades cada uno. La agregación agrupa los ítems por SKU y calcula unidades e ingresos.

### Casos de uso de Redis

Desde PowerShell, con los servicios iniciados, preparar las funciones y reconstruir los datos temporales si fuera necesario:

```powershell
. .\scripts\comun.ps1
.\scripts\sincronizar_redis.ps1 -CrearSesiones
```

#### Redis 01 — Sesión temporal de un cliente

**Objetivo:** Guardar una sesión ficticia por 30 minutos, recuperarla y verificar cuánto tiempo le queda.

```powershell
Invoke-Redis SET demo:sesion:CLI-001 '{"cliente":"CLI-001","rol":"CLIENTE"}' EX 1800
Invoke-Redis GET demo:sesion:CLI-001
Invoke-Redis TTL demo:sesion:CLI-001
```

![Redis 01 — Sesión temporal de un cliente](evidencias/redis/01_sesion_temporal.png)

**Resultado:** Redis respondió `OK`, devolvió el JSON de la sesión y mostró 1797 segundos de vida restante. El ejemplo no representa una autenticación real.

#### Redis 02 — Carrito de compras

**Objetivo:** Consultar los productos y cantidades del carrito del cliente CLI-001 sin recuperar nuevamente su documento de MongoDB.

```powershell
Invoke-Redis HGETALL carrito:CLI-001
Invoke-Redis TTL carrito:CLI-001
```

![Redis 02 — Carrito de compras](evidencias/redis/02_carrito_compras.png)

**Resultado:** El carrito contenía tres unidades de PROD-077 y tenía 7112 segundos de vida restante.

#### Redis 03 — Seguimiento de un pedido activo

**Objetivo:** Obtener el estado, cliente y repartidor de un pedido activo guardado en memoria para facilitar su seguimiento.

```powershell
$pedido = Invoke-Redis --scan --pattern 'pedido:estado:*' | Select-Object -First 1
$pedido
Invoke-Redis HGETALL $pedido
Invoke-Redis TTL $pedido
```

![Redis 03 — Seguimiento de un pedido activo](evidencias/redis/03_estado_pedido.png)

**Resultado:** Se recuperó PED-0107, del cliente CLI-027, en estado `preparando` y sin repartidor asignado. Su TTL restante era de 86251 segundos. SCAN puede devolver otro pedido en ejecuciones posteriores.

#### Redis 04 — Ranking de productos

**Objetivo:** Recuperar rápidamente los cinco productos con más unidades vendidas en pedidos entregados.

```powershell
Invoke-Redis ZREVRANGE ranking:productos 0 4 WITHSCORES
```

![Redis 04 — Ranking de productos](evidencias/redis/04_ranking_productos.png)

**Resultado:** PROD-049 obtuvo cinco unidades; PROD-059 y PROD-031, cuatro; PROD-094 y PROD-092, tres. Los puntajes coinciden con las cantidades del ranking. Cuando hay empate, MongoDB ordena por SKU ascendente y ZREVRANGE por orden lexicográfico inverso, por lo que pueden aparecer diferentes SKU empatados en el límite del top 5.

### Inventario de consultas y scripts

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

## 9. Cache-Aside y persistencia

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

## 10. Comparación tecnológica

### ¿Por qué elegimos MongoDB en lugar de una base de datos relacional?

MegaShop ofrece diferentes productos tecnológicos. Por ejemplo, una laptop tiene memoria RAM y almacenamiento, mientras que unos audífonos tienen características como conectividad. Elegimos MongoDB porque permite guardar estas diferencias sin tener que modificar constantemente la estructura de la base de datos.

También podemos guardar en un mismo pedido los productos comprados, la dirección de entrega y el historial de estados, facilitando la consulta de esta información.

Una base de datos relacional como MySQL o PostgreSQL también podría resolver estas necesidades. Sin embargo, consideramos que MongoDB se adapta mejor a la variedad de productos y a la forma en que consultamos los pedidos de MegaShop. Esta flexibilidad requiere un mayor control de los datos; por eso implementamos validaciones, índices y auditorías.

### Comparación de modelos

| Modelo | Ventaja | Limitación | Aplicabilidad |
|---|---|---|---|
| Relacional | Integridad referencial, joins y transacciones | Adaptar esquemas y optimizar consultas complejas puede requerir más trabajo | Facturación y procesos relacionales |
| MongoDB | Documentos flexibles, datos embebidos e índices | Integridad entre colecciones requiere diseño y control | Catálogo y pedidos |
| Redis | Acceso rápido por clave y estructuras nativas | RAM limitada y necesidad de expiración y persistencia | Carritos, caché y sesiones |
| Cassandra | Escrituras distribuidas y almacenamiento de gran escala | Requiere diseñar por patrones de consulta | Telemetría futura |
| Neo4j | Consultas sobre relaciones y caminos | No es necesario para las operaciones básicas actuales | Recomendaciones y relaciones complejas |

Una alternativa relacional separaría clientes, direcciones,
pedidos, detalle_pedido y pagos en tablas con claves foráneas.

La propuesta documental almacena juntos los datos que se consultan en conjunto,
manteniendo referencias para entidades independientes.

La decisión no presupone que NoSQL sea siempre más rápido.
El rendimiento depende del volumen, los índices, el hardware
y las consultas reales.

### Comparación con una alternativa relacional

A continuación, se contrasta la solución políglota implementada (MongoDB + Redis) frente a una arquitectura relacional tradicional (por ejemplo, PostgreSQL o SQL Server) para el caso MegaShop:

| Dimensión | Propuesta NoSQL (MongoDB + Redis) | Alternativa Relacional (SQL) |
| :--- | :--- | :--- |
| **Catálogo heterogéneo** | **Ventaja:** Atributos variables en `especificaciones` sin tablas EAV ni columnas nulas. | **Consideración:** Puede usar tablas auxiliares o campos JSON (por ejemplo, `JSONB` en PostgreSQL) para productos distintos. |
| **Lectura de pedidos** | **Ventaja:** Ítems, dirección e historial se recuperan en un solo documento sin *joins*. | **Consideración:** En un modelo normalizado puede requerir varios JOIN entre `pedidos`, `detalle`, `direcciones` e `historial`. |
| **Integridad referencial** | **Limitación:** Sin claves foráneas nativas; requiere validación aplicativa y auditoría (`06_auditoria_integridad.js`). | **Ventaja:** Claves foráneas y restricciones `CHECK` garantizadas por el motor. |
| **Transacciones** | **Consideración:** El laboratorio aplica atomicidad por documento; MongoDB también admite transacciones multidocumento en configuraciones compatibles. La sincronización con Redis es explícita, no una transacción distribuida. | **Ventaja:** Transacciones ACID multi-tabla nativas, ideales para contabilidad estricta. |
| **Datos volátiles y caché** | **Ventaja:** Redis ofrece TTL nativo y estructuras en RAM para carritos, sesiones y estados. | **Consideración:** Puede gestionar sesiones y caché, pero generalmente necesita mecanismos adicionales de expiración y optimización. |

## 11. Pruebas y evidencias

Las pruebas funcionales completas se ejecutaron en Windows mediante PowerShell 7.7 y Docker Desktop el 28 de noviembre de 2026. Los resultados históricos de esta sección corresponden al [registro de ejecución original](evidencias/pruebas_funcionales.txt). Las ocho capturas nuevas del 11 de diciembre se presentan en el punto 8 y no sustituyen ese registro.

<details>
<summary>Ejemplos y diagramas de consultas de la documentación original</summary>

Los identificadores, fechas y TTL de los diagramas son ejemplos previos; no corresponden necesariamente a la ejecución del 11 de diciembre.

#### Ejemplos de comandos en Mongosh

Consultar un solo producto

```javascript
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

```javascript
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

```javascript
db.productos.countDocuments()
```

```mermaid
flowchart LR
    DB["<b>Base de datos: megashop_db</b>"] --> CMD["db.productos.countDocuments()"]
    CMD --> RES["<b>Total de documentos:</b> 100"]
```

#### Ejemplo de sesión en el Workbench de RedisInsight

Para demostrar el manejo de sesiones activas en memoria sin sobrecargar MongoDB, se utilizan claves de tipo **String** con expiración automática (**TTL**):

Guarda en la memoria RAM de Redis una sesión temporal para el cliente CLI-001 que se borra sola a los 30 minutos

Lee y recupera desde la memoria RAM el valor guardado para la sesión del cliente CLI-001

Consulta cuántos segundos le quedan de vida a la sesión del cliente CLI-001 antes de eliminarse automáticamente de la memoria RAM

```redis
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
    S3 --> R3["TTL inicial configurado: 1800 s"]
```

</details>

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
| Cache Miss | 1464 ms |
| Cache Hit | 295 ms |
| TTL configurado | 300 segundos |
| TTL observado | 299 segundos |
| Lecturas MongoDB para dos solicitudes | 1 |
| Reducción de tiempo observada | 79.85% |

La medición incluye Docker y el arranque de las consolas.
Corresponde a una ejecución individual, no a un benchmark
estadístico ni a la latencia interna de los motores.

```mermaid
flowchart TD
    CA["<b>Evaluación Cache-Aside (MongoDB + Redis)</b><br/>Clave: cache:productos:audio"]

    CA --> M["<b>1. Cache Miss (1464 ms)</b><br/>Redis vacío → Lectura en MongoDB → Guarda en Redis"]
    CA --> H["<b>2. Cache Hit (295 ms)</b><br/>Lectura directa desde Redis (sin consultar MongoDB)"]

    M --> RES["<b>Resultados de la Evaluación</b>"]
    H --> RES

    RES --> R1["TTL configurado: 300 segundos"]
    RES --> R2["TTL observado: 299 segundos"]
    RES --> R3["Lecturas MongoDB (2 solicitudes): 1"]
    RES --> R4["Reducción de tiempo observada: 79.85%"]
```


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

Las ocho capturas de los casos de uso están guardadas en `evidencias/mongodb/` y `evidencias/redis/` y se muestran en el punto 8. El registro de ejecución completo se conserva en [pruebas_funcionales.txt](evidencias/pruebas_funcionales.txt).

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
