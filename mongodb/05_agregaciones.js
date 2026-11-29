db = db.getSiblingDB("megashop_db");

print("\n=== TOP 5 productos vendidos en pedidos entregados ===");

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

print("\n=== Facturación entregada y ticket promedio por distrito ===");

printjson(
  db.pedidos.aggregate([
    { $match: { estado_actual: "entregado" } },
    {
      $group: {
        _id: "$direccion_entrega.distrito",
        pedidos: { $sum: 1 },
        ingresos: { $sum: "$total" },
        ticket_promedio: { $avg: "$total" }
      }
    },
    { $sort: { ingresos: -1 } }
  ]).toArray()
);

print("\n=== Catálogo y comercios mediante lookup ===");

printjson(
  db.productos.aggregate([
    { $match: { estado: "disponible" } },
    { $sort: { precio: -1 } },
    { $limit: 5 },
    {
      $lookup: {
        from: "comercios",
        localField: "comercio_id",
        foreignField: "_id",
        as: "comercio"
      }
    },
    { $unwind: "$comercio" },
    {
      $project: {
        _id: 0,
        sku: 1,
        nombre: 1,
        precio: 1,
        comercio: "$comercio.nombre"
      }
    }
  ]).toArray()
);

print("\n=== Pagos agrupados por método y estado ===");

printjson(
  db.pagos.aggregate([
    {
      $group: {
        _id: { metodo: "$metodo", estado: "$estado" },
        cantidad: { $sum: 1 },
        importe: { $sum: "$monto" }
      }
    },
    { $sort: { importe: -1 } }
  ]).toArray()
);
