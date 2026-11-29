db = db.getSiblingDB("megashop_db");

const pedido = db.pedidos.find({
  estado_actual: "preparando"
}).sort({ codigo_pedido: 1 }).limit(1).toArray()[0];

if (!pedido) {
  throw new Error("No existen pedidos en preparación.");
}

const repartidor = db.repartidores.findOne({
  disponible: true
});

assert(repartidor, "No existen repartidores disponibles");

const momento = new Date();

const resultado = db.pedidos.updateOne(
  {
    _id: pedido._id,
    estado_actual: "preparando"
  },
  {
    $set: {
      estado_actual: "en_camino",
      repartidor_id: repartidor._id,
      fecha_actualizacion: momento
    },
    $push: {
      historial_estados: {
        estado: "en_camino",
        timestamp: momento
      }
    }
  }
);

assert.strictEqual(1, resultado.modifiedCount);

printjson(
  db.pedidos.findOne({ _id: pedido._id })
);
