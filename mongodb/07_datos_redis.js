db = db.getSiblingDB("megashop_db");

const clientes = new Map(
  db.clientes.find().toArray().map(
    c => [c._id.toString(), c.codigo_cliente]
  )
);

const repartidores = new Map(
  db.repartidores.find().toArray().map(
    r => [r._id.toString(), r.codigo_repartidor]
  )
);

const carritos = db.carritos.find({
  estado: "activo",
  expira_en: { $gt: new Date() }
}).toArray().map(c => ({
  cliente: clientes.get(c.cliente_id.toString()),
  ttl: Math.max(1, Math.min(
    7200,
    Math.floor((c.expira_en.getTime() - Date.now()) / 1000)
  )),
  items: c.items.map(item => ({
    sku: item.sku,
    cantidad: Number(item.cantidad)
  }))
}));

const pedidos = db.pedidos.find({
  estado_actual: { $in: ["preparando", "en_camino"] }
}).toArray().map(p => ({
  codigo: p.codigo_pedido,
  cliente: clientes.get(p.cliente_id.toString()),
  estado: p.estado_actual,
  repartidor: p.repartidor_id
    ? repartidores.get(p.repartidor_id.toString())
    : "sin_asignar"
}));

const ranking = db.pedidos.aggregate([
  { $match: { estado_actual: "entregado" } },
  { $unwind: "$items" },
  {
    $group: {
      _id: "$items.sku",
      unidades: { $sum: "$items.cantidad" }
    }
  },
  { $sort: { unidades: -1, _id: 1 } }
]).toArray().map(p => ({
  sku: p._id,
  unidades: Number(p.unidades)
}));

print(JSON.stringify({ carritos, pedidos, ranking }));
