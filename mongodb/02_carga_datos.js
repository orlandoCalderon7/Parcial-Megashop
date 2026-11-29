db = db.getSiblingDB("megashop_db");

const colecciones = [
  "clientes", "comercios", "productos", "repartidores",
  "pedidos", "carritos", "pagos"
];

// No eliminar datos existentes durante una carga normal.
for (const nombre of colecciones) {
  if (db.getCollection(nombre).countDocuments() !== 0) {
    throw new Error(
      "La base contiene datos. Se cancela la carga para protegerlos."
    );
  }
}

const ahora = Date.now();
const minuto = 60000;
const dia = 86400000;

const distritos = [
  "Piura", "Castilla", "Veintiséis de Octubre",
  "Catacaos", "La Arena", "La Unión"
];

const metodosPago = ["Tarjeta", "Yape", "Plin", "Efectivo"];

function codigo(prefijo, numero, longitud = 3) {
  return prefijo + String(numero).padStart(longitud, "0");
}

function decimal(centimos) {
  return NumberDecimal((centimos / 100).toFixed(2));
}

function centimos(valor) {
  return Math.round(Number(valor.toString()) * 100);
}

function direccion(numero, distrito) {
  return {
    etiqueta: "Principal",
    calle: "Calle de prueba " + numero,
    distrito: distrito,
    referencia: "Referencia ficticia " + numero
  };
}

// 80 clientes ficticios.
const clientes = Array.from({ length: 80 }, (_, i) => ({
  _id: ObjectId(),
  codigo_cliente: codigo("CLI-", i + 1),
  nombre: "Cliente de prueba " + (i + 1),
  email: "cliente" + (i + 1) + "@example.com",
  telefono: "SIM-CLI-" + (i + 1),
  direcciones: [
    direccion(100 + i, distritos[i % distritos.length])
  ],
  fecha_registro: new Date(ahora - (60 + i) * dia),
  activo: true
}));

db.clientes.insertMany(clientes);

// 10 comercios afiliados.
const comercios = Array.from({ length: 10 }, (_, i) => ({
  _id: ObjectId(),
  codigo_comercio: codigo("COM-", i + 1),
  nombre: "Tienda tecnológica de prueba " + (i + 1),
  direccion: direccion(200 + i, distritos[i % distritos.length]),
  activo: true
}));

db.comercios.insertMany(comercios);

// Catálogo con especificaciones variables según el producto.
const catalogo = [
  ["Audífonos Bluetooth", "Audio", 8900, { conexion: "Bluetooth" }],
  ["Laptop portátil", "Computación", 189900, { ram: "16 GB", almacenamiento: "512 GB" }],
  ["Teclado mecánico", "Periféricos", 15900, { conexion: "USB" }],
  ["Mouse inalámbrico", "Periféricos", 5900, { sensor: "Óptico" }],
  ["Monitor LED", "Monitores", 49900, { pulgadas: 24 }],
  ["Teléfono inteligente", "Celulares", 79900, { almacenamiento: "128 GB" }],
  ["Cargador USB-C", "Accesorios", 4900, { potencia: "30 W" }],
  ["Parlante portátil", "Audio", 12900, { conexion: "Bluetooth" }],
  ["Disco SSD externo", "Computación", 27900, { capacidad: "500 GB" }],
  ["Cable HDMI", "Accesorios", 2900, { longitud: "2 m" }]
];

const productos = Array.from({ length: 100 }, (_, i) => {
  const tipo = catalogo[i % catalogo.length];
  const variante = Math.floor(i / catalogo.length) + 1;

  let estado = "disponible";

  if ((i + 1) % 10 === 0) estado = "agotado";
  else if ((i + 1) % 13 === 0) estado = "en_reposicion";
  else if ((i + 1) % 17 === 0) estado = "descontinuado";

  return {
    _id: ObjectId(),
    sku: codigo("PROD-", i + 1),
    comercio_id: comercios[(i + variante) % comercios.length]._id,
    nombre: tipo[0] + " — Modelo T" + variante,
    categoria: tipo[1],
    precio: decimal(tipo[2] + (variante - 1) * 500),
    stock: NumberInt(estado === "disponible" ? 20 + (i % 40) : 0),
    estado: estado,
    especificaciones: tipo[3],
    tags: ["catalogo", tipo[1]],
    fecha_actualizacion: new Date(ahora)
  };
});

db.productos.insertMany(productos);

const disponibles = productos.filter(
  p => p.estado === "disponible"
);

// 20 repartidores.
const repartidores = Array.from({ length: 20 }, (_, i) => ({
  _id: ObjectId(),
  codigo_repartidor: codigo("REP-", i + 1),
  nombre: "Repartidor de prueba " + (i + 1),
  telefono: "SIM-REP-" + (i + 1),
  vehiculo: i % 2 === 0 ? "Moto" : "Bicicleta",
  zona: distritos[i % distritos.length],
  disponible: true
}));

db.repartidores.insertMany(repartidores);

function generarItems(semilla, cantidadItems) {
  return Array.from({ length: cantidadItems }, (_, j) => {
    const p = disponibles[
      (semilla * 3 + j * 7) % disponibles.length
    ];

    return {
      producto_id: p._id,
      sku: p.sku,
      nombre: p.nombre,
      cantidad: NumberInt(1 + (semilla + j) % 3),
      precio_unitario: p.precio
    };
  });
}

function calcularTotal(items) {
  return decimal(items.reduce(
    (total, item) =>
      total + centimos(item.precio_unitario) * Number(item.cantidad),
    0
  ));
}

const flujoEstados = {
  pendiente: ["pendiente"],
  preparando: ["pendiente", "preparando"],
  en_camino: ["pendiente", "preparando", "en_camino"],
  entregado: ["pendiente", "preparando", "en_camino", "entregado"],
  cancelado: ["pendiente", "cancelado"]
};

const estados = Object.keys(flujoEstados);
const pedidos = [];
const pagos = [];

// 150 pedidos y 120 pagos.
for (let i = 0; i < 150; i++) {
  const cliente = clientes[i % clientes.length];
  const estado = estados[i % estados.length];

  const inicio = ahora - (1 + i % 30) * dia - i * minuto;

  const items = generarItems(i, 1 + i % 3);

  const historial = flujoEstados[estado].map((evento, j) => ({
    estado: evento,
    timestamp: new Date(inicio + j * 30 * minuto)
  }));

  const pedido = {
    _id: ObjectId(),
    codigo_pedido: codigo("PED-", i + 1, 4),
    cliente_id: cliente._id,
    repartidor_id: ["en_camino", "entregado"].includes(estado)
      ? repartidores[i % repartidores.length]._id
      : null,
    fecha_pedido: new Date(inicio),
    fecha_actualizacion: historial[historial.length - 1].timestamp,
    estado_actual: estado,
    direccion_entrega: cliente.direcciones[0],
    items: items,
    total: calcularTotal(items),
    historial_estados: historial
  };

  pedidos.push(pedido);

  if (estado !== "pendiente") {
    pagos.push({
      _id: ObjectId(),
      codigo_pago: codigo("PAG-", pagos.length + 1, 4),
      pedido_id: pedido._id,
      monto: pedido.total,
      metodo: metodosPago[i % metodosPago.length],
      estado: estado === "cancelado" ? "reembolsado" : "pagado",
      fecha_pago: new Date(inicio + 5 * minuto),
      fecha_reembolso: estado === "cancelado"
        ? historial[historial.length - 1].timestamp
        : null
    });
  }
}

db.pedidos.insertMany(pedidos);
db.pagos.insertMany(pagos);

// 50 carritos activos con fechas dinámicas.
const carritos = Array.from({ length: 50 }, (_, i) => {
  const items = generarItems(i + 20, 1 + i % 4);
  const ultima = ahora - i * minuto;

  return {
    cliente_id: clientes[i]._id,
    items: items,
    subtotal: calcularTotal(items),
    estado: "activo",
    ultima_actualizacion: new Date(ultima),
    expira_en: new Date(ultima + 7 * dia)
  };
});

db.carritos.insertMany(carritos);

let total = 0;

for (const nombre of colecciones) {
  const cantidad = db.getCollection(nombre).countDocuments();
  print(nombre + ": " + cantidad);
  total += cantidad;
}

print("Total de documentos: " + total);

assert.strictEqual(530, total, "Cantidad inicial inesperada");
