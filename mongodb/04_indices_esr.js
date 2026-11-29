db = db.getSiblingDB("megashop_db");

const filtro = {
  estado_actual: "entregado",
  fecha_pedido: {
    $gte: new Date(Date.now() - 30 * 86400000),
    $lt: new Date()
  }
};

function resumir(resultado) {
  return {
    plan: resultado.queryPlanner.winningPlan,
    nReturned: resultado.executionStats.nReturned,
    totalDocsExamined: resultado.executionStats.totalDocsExamined,
    totalKeysExamined: resultado.executionStats.totalKeysExamined,
    executionTimeMillis: resultado.executionStats.executionTimeMillis
  };
}

print("\n=== Índices existentes ===");
printjson(db.pedidos.getIndexes());

print("\n=== Escaneo natural forzado ===");

const sinIndice = db.pedidos.find(filtro)
  .sort({ total: -1 })
  .hint({ $natural: 1 })
  .explain("executionStats");

printjson(resumir(sinIndice));

print("\n=== Índice ESR forzado ===");

const conIndice = db.pedidos.find(filtro)
  .sort({ total: -1 })
  .hint("esr_pedidos")
  .explain("executionStats");

printjson(resumir(conIndice));

assert.strictEqual(
  sinIndice.executionStats.nReturned,
  conIndice.executionStats.nReturned,
  "Las consultas deben recuperar la misma cantidad de documentos"
);

print("\n=== Plan elegido libremente por MongoDB ===");

printjson(
  resumir(
    db.pedidos.find(filtro)
      .sort({ total: -1 })
      .explain("executionStats")
  )
);

print(
  "Tamaño de índices en bytes: " + db.pedidos.totalIndexSize()
);

print("Interpretar los resultados reales; no asumir una latencia fija.");
