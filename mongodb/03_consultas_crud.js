db = db.getSiblingDB("megashop_db");

print("\n=== 1. Pedidos de un cliente ===");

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

print("\n=== 2. Pedidos de los últimos 15 días ===");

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

print("\n=== 3. Productos disponibles por precio ===");

printjson(
  db.productos.find(
    {
      estado: "disponible",
      precio: { $gte: NumberDecimal("50.00") }
    },
    { _id: 0, sku: 1, nombre: 1, precio: 1, stock: 1 }
  ).sort({ precio: 1 }).limit(10).toArray()
);

print("\n=== 4. Consulta de arrays con elemMatch ===");

printjson(
  db.pedidos.find(
    {
      items: {
        $elemMatch: {
          cantidad: { $gte: 2 },
          precio_unitario: { $gte: NumberDecimal("100.00") }
        }
      }
    },
    { _id: 0, codigo_pedido: 1, items: 1 }
  ).limit(5).toArray()
);

print("\n=== 5. Direcciones mediante notación punto ===");

printjson(
  db.clientes.find(
    { "direcciones.distrito": "Piura" },
    { _id: 0, codigo_cliente: 1, direcciones: 1 }
  ).limit(5).toArray()
);

print("\n=== 6. Agregación por estado ===");

printjson(
  db.pedidos.aggregate([
    {
      $group: {
        _id: "$estado_actual",
        pedidos: { $sum: 1 },
        total: { $sum: "$total" }
      }
    },
    { $sort: { pedidos: -1, _id: 1 } }
  ]).toArray()
);

print("\n=== 7. Inserción, actualización y eliminación controlada ===");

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

print("\n=== 8. Rechazo de stock inválido ===");

const invalidoId = ObjectId();
let rechazado = false;

try {
  db.productos.insertOne({
    ...base,
    _id: invalidoId,
    sku: "DEMO-INVALIDO-001",
    stock: NumberInt(-1)
  });
} catch (error) {
  if (error.code !== 121) throw error;
  rechazado = true;
  print("Validación rechazada correctamente. Código: " + error.code);
} finally {
  db.productos.deleteOne({ _id: invalidoId });
}

assert(rechazado, "El validador permitió un stock inválido");

print("\n=== 9. Rechazo de SKU duplicado ===");

const duplicadoId = ObjectId();
let duplicadoRechazado = false;

try {
  db.productos.insertOne({ ...base, _id: duplicadoId });
} catch (error) {
  if (error.code !== 11000) throw error;
  duplicadoRechazado = true;
  print("Duplicado rechazado. Código: " + error.code);
} finally {
  db.productos.deleteOne({ _id: duplicadoId });
}

assert(duplicadoRechazado, "No se aplicó el índice único");

print("\nCRUD y validadores: comprobaciones completadas.");
