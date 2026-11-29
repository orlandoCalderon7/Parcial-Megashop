db = db.getSiblingDB("megashop_db");

const texto = { bsonType: "string", minLength: 1 };
const identificador = { bsonType: "objectId" };
const fecha = { bsonType: "date" };
const booleano = { bsonType: "bool" };

const enteroPositivo = {
  bsonType: "int",
  minimum: 1
};

const enteroNoNegativo = {
  bsonType: "int",
  minimum: 0
};

const importe = {
  bsonType: "decimal",
  minimum: NumberDecimal("0.00")
};

const estadosPedido = [
  "pendiente",
  "preparando",
  "en_camino",
  "entregado",
  "cancelado"
];

const direccion = {
  bsonType: "object",
  required: ["etiqueta", "calle", "distrito", "referencia"],
  properties: {
    etiqueta: texto,
    calle: texto,
    distrito: texto,
    referencia: texto
  }
};

const item = {
  bsonType: "object",
  required: [
    "producto_id", "sku", "nombre",
    "cantidad", "precio_unitario"
  ],
  properties: {
    producto_id: identificador,
    sku: texto,
    nombre: texto,
    cantidad: enteroPositivo,
    precio_unitario: importe
  }
};

const listaItems = {
  bsonType: "array",
  minItems: 1,
  maxItems: 20,
  items: item
};

function esquema(requeridos, propiedades) {
  return {
    bsonType: "object",
    required: requeridos,
    properties: propiedades
  };
}

const esquemas = {
  clientes: esquema(
    ["codigo_cliente", "nombre", "email", "telefono",
     "direcciones", "fecha_registro", "activo"],
    {
      codigo_cliente: texto,
      nombre: texto,
      email: {
        bsonType: "string",
        pattern: "^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$"
      },
      telefono: texto,
      direcciones: {
        bsonType: "array",
        minItems: 1,
        maxItems: 5,
        items: direccion
      },
      fecha_registro: fecha,
      activo: booleano
    }
  ),

  comercios: esquema(
    ["codigo_comercio", "nombre", "direccion", "activo"],
    {
      codigo_comercio: texto,
      nombre: texto,
      direccion: direccion,
      activo: booleano
    }
  ),

  productos: esquema(
    ["sku", "comercio_id", "nombre", "categoria", "precio",
     "stock", "estado", "especificaciones", "tags"],
    {
      sku: texto,
      comercio_id: identificador,
      nombre: texto,
      categoria: texto,
      precio: importe,
      stock: enteroNoNegativo,
      estado: {
        enum: [
          "disponible",
          "agotado",
          "en_reposicion",
          "descontinuado"
        ]
      },
      especificaciones: {
        bsonType: "object"
      },
      tags: {
        bsonType: "array",
        maxItems: 20,
        uniqueItems: true,
        items: texto
      },
      fecha_actualizacion: fecha
    }
  ),

  repartidores: esquema(
    ["codigo_repartidor", "nombre", "telefono",
     "vehiculo", "zona", "disponible"],
    {
      codigo_repartidor: texto,
      nombre: texto,
      telefono: texto,
      vehiculo: {
        enum: ["Moto", "Bicicleta"]
      },
      zona: texto,
      disponible: booleano
    }
  ),

  pedidos: esquema(
    ["codigo_pedido", "cliente_id", "repartidor_id",
     "fecha_pedido", "fecha_actualizacion", "estado_actual",
     "direccion_entrega", "items", "total", "historial_estados"],
    {
      codigo_pedido: texto,
      cliente_id: identificador,
      repartidor_id: {
        bsonType: ["objectId", "null"]
      },
      fecha_pedido: fecha,
      fecha_actualizacion: fecha,
      estado_actual: {
        enum: estadosPedido
      },
      direccion_entrega: direccion,
      items: listaItems,
      total: importe,
      historial_estados: {
        bsonType: "array",
        minItems: 1,
        maxItems: 10,
        items: {
          bsonType: "object",
          required: ["estado", "timestamp"],
          properties: {
            estado: { enum: estadosPedido },
            timestamp: fecha
          }
        }
      }
    }
  ),

  carritos: esquema(
    ["cliente_id", "items", "subtotal", "estado",
     "ultima_actualizacion", "expira_en"],
    {
      cliente_id: identificador,
      items: listaItems,
      subtotal: importe,
      estado: { enum: ["activo"] },
      ultima_actualizacion: fecha,
      expira_en: fecha
    }
  ),

  pagos: esquema(
    ["codigo_pago", "pedido_id", "monto", "metodo",
     "estado", "fecha_pago", "fecha_reembolso"],
    {
      codigo_pago: texto,
      pedido_id: identificador,
      monto: importe,
      metodo: {
        enum: ["Tarjeta", "Yape", "Plin", "Efectivo"]
      },
      estado: {
        enum: ["pagado", "reembolsado"]
      },
      fecha_pago: fecha,
      fecha_reembolso: {
        bsonType: ["date", "null"]
      }
    }
  )
};

for (const [nombre, definicion] of Object.entries(esquemas)) {
  const opciones = {
    validator: { $jsonSchema: definicion },
    validationLevel: "strict",
    validationAction: "error"
  };

  if (db.getCollectionNames().includes(nombre)) {
    db.runCommand({ collMod: nombre, ...opciones });
  } else {
    db.createCollection(nombre, opciones);
  }

  print("Esquema validado: " + nombre);
}

// Identificadores comerciales e índices de acceso.
db.clientes.createIndex({ codigo_cliente: 1 }, { unique: true });
db.clientes.createIndex({ email: 1 }, { unique: true });
db.comercios.createIndex({ codigo_comercio: 1 }, { unique: true });
db.productos.createIndex({ sku: 1 }, { unique: true });
db.repartidores.createIndex({ codigo_repartidor: 1 }, { unique: true });
db.pedidos.createIndex({ codigo_pedido: 1 }, { unique: true });
db.pagos.createIndex({ codigo_pago: 1 }, { unique: true });
db.pagos.createIndex({ pedido_id: 1 }, { unique: true });
db.carritos.createIndex({ cliente_id: 1 }, { unique: true });

// Acceso al catálogo por categoría, estado y precio.
db.productos.createIndex({ categoria: 1, estado: 1, precio: 1 });

// Historial de pedidos por cliente.
db.pedidos.createIndex({ cliente_id: 1, fecha_pedido: -1 });

// Consultas generales por rango de fechas.
db.pedidos.createIndex({ fecha_pedido: -1 });

// ESR: igualdad por estado, orden por total y rango por fecha.
db.pedidos.createIndex(
  { estado_actual: 1, total: -1, fecha_pedido: 1 },
  { name: "esr_pedidos" }
);

// Eliminación automática de carritos vencidos.
db.carritos.createIndex(
  { expira_en: 1 },
  { expireAfterSeconds: 0 }
);

print("Esquemas e índices preparados correctamente.");
