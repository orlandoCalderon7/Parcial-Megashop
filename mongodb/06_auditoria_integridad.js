db = db.getSiblingDB("megashop_db");

const esperados = {
  clientes: 80,
  comercios: 10,
  productos: 100,
  repartidores: 20,
  pedidos: 150,
  carritos: 50,
  pagos: 120
};

function indicePorId(coleccion) {
  return new Map(
    coleccion.find().toArray().map(doc => [doc._id.toString(), doc])
  );
}

function centimos(valor) {
  return Math.round(Number(valor.toString()) * 100);
}

const clientes = indicePorId(db.clientes);
const comercios = indicePorId(db.comercios);
const productos = indicePorId(db.productos);
const repartidores = indicePorId(db.repartidores);
const pedidos = indicePorId(db.pedidos);

let total = 0;

for (const [nombre, esperado] of Object.entries(esperados)) {
  const cantidad = db.getCollection(nombre).countDocuments();

  print(nombre + ": " + cantidad);
  assert.strictEqual(esperado, cantidad, "Conteo inesperado: " + nombre);

  total += cantidad;
}

assert.strictEqual(530, total);

for (const producto of productos.values()) {
  assert(comercios.has(producto.comercio_id.toString()));
  assert(Number(producto.stock) >= 0);

  if (producto.estado === "disponible") {
    assert(Number(producto.stock) > 0);
  } else {
    assert.strictEqual(0, Number(producto.stock));
  }
}

function verificarItems(documento, campoTotal) {
  let suma = 0;

  for (const item of documento.items) {
    const producto = productos.get(item.producto_id.toString());

    assert(producto, "Producto referenciado inexistente");
    assert.strictEqual(producto.sku, item.sku);

    suma += centimos(item.precio_unitario) * Number(item.cantidad);
  }

  assert.strictEqual(
    centimos(documento[campoTotal]),
    suma,
    "Total incoherente"
  );
}

const transiciones = {
  pendiente: ["preparando", "cancelado"],
  preparando: ["en_camino", "cancelado"],
  en_camino: ["entregado", "cancelado"],
  entregado: [],
  cancelado: []
};

for (const pedido of pedidos.values()) {
  const cliente = clientes.get(pedido.cliente_id.toString());

  assert(cliente, "Cliente inexistente");

  if (pedido.repartidor_id !== null) {
    assert(repartidores.has(pedido.repartidor_id.toString()));
  }

  if (["en_camino", "entregado"].includes(pedido.estado_actual)) {
    assert(pedido.repartidor_id, "Pedido sin repartidor asignado");
  }

  const historial = pedido.historial_estados;

  assert.strictEqual("pendiente", historial[0].estado);
  assert.strictEqual(
    pedido.fecha_pedido.getTime(),
    historial[0].timestamp.getTime()
  );

  assert.strictEqual(
    pedido.estado_actual,
    historial[historial.length - 1].estado
  );

  for (let i = 1; i < historial.length; i++) {
    assert(
      historial[i].timestamp >= historial[i - 1].timestamp,
      "Historial fuera de orden"
    );

    assert(
      transiciones[historial[i - 1].estado].includes(historial[i].estado),
      "Transición de estado inválida"
    );
  }

  assert.strictEqual(
    pedido.fecha_actualizacion.getTime(),
    historial[historial.length - 1].timestamp.getTime()
  );

  assert(
    cliente.direcciones.some(
      d => d.calle === pedido.direccion_entrega.calle &&
           d.distrito === pedido.direccion_entrega.distrito
    ),
    "La dirección del dataset no corresponde al cliente"
  );

  verificarItems(pedido, "total");
}

const pagos = new Map();

db.pagos.find().forEach(pago => {
  const pedido = pedidos.get(pago.pedido_id.toString());

  assert(pedido, "Pago sin pedido");

  assert.strictEqual(
    centimos(pedido.total),
    centimos(pago.monto)
  );

  assert(pago.fecha_pago >= pedido.fecha_pedido);

  assert.strictEqual(
    pedido.estado_actual === "cancelado" ? "reembolsado" : "pagado",
    pago.estado
  );

  if (pago.estado === "reembolsado") {
    assert(pago.fecha_reembolso !== null);
    assert(pago.fecha_reembolso >= pago.fecha_pago);
  } else {
    assert.strictEqual(null, pago.fecha_reembolso);
  }

  pagos.set(pago.pedido_id.toString(), pago);
});

for (const pedido of pedidos.values()) {
  assert.strictEqual(
    pedido.estado_actual !== "pendiente",
    pagos.has(pedido._id.toString())
  );
}

db.carritos.find().forEach(carrito => {
  assert(clientes.has(carrito.cliente_id.toString()));
  assert(carrito.expira_en > new Date());
  verificarItems(carrito, "subtotal");
});

print("TOTAL: " + total);
print("Auditoría de referencias, importes, estados y fechas: OK.");
