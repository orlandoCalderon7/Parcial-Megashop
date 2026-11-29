. "$PSScriptRoot/comun.ps1"

# Cambia un pedido en preparación a en camino.
# Ejecutar voluntariamente: modifica un pedido real del dataset.

Invoke-Mongo --file /scripts/mongodb/08_actualizar_pedido.js

# MongoDB es la fuente definitiva.
# Si Redis falla, ejecutar nuevamente sincronizar_redis.ps1.

& "$PSScriptRoot/sincronizar_redis.ps1"

Write-Host "Actualización y reconstrucción de estados completadas."
