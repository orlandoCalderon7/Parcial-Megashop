. "$PSScriptRoot/comun.ps1"

Invoke-Docker compose ps

Write-Host "`n=== Auditoría MongoDB ==="
Invoke-Mongo --file /scripts/mongodb/06_auditoria_integridad.js

Write-Host "`n=== Reconstrucción de datos Redis ==="
& "$PSScriptRoot/sincronizar_redis.ps1" -CrearSesiones

Write-Host "`n=== CRUD ==="
Invoke-Mongo --file /scripts/mongodb/03_consultas_crud.js

Write-Host "`n=== Índices ESR ==="
Invoke-Mongo --file /scripts/mongodb/04_indices_esr.js

Write-Host "`n=== Agregaciones ==="
Invoke-Mongo --file /scripts/mongodb/05_agregaciones.js

Write-Host "`n=== Redis ==="

foreach ($archivo in @(
    "01_sesiones.redis",
    "02_carritos.redis",
    "03_rankings_notificaciones.redis",
    "04_ciclo_ttl.redis"
)) {
    $comandos = Get-Content (Join-Path "redis" $archivo)
    Invoke-RedisBatch -Comandos $comandos
}

Write-Host "`n=== Expiración natural de una clave ==="

Invoke-Redis SET demo:expiracion "Temporal" EX 5

$existe = [int](Invoke-Redis EXISTS demo:expiracion)

if ($existe -ne 1) {
    throw "La clave temporal no está disponible."
}

Write-Host "TTL inicial:"
Invoke-Redis TTL demo:expiracion

Start-Sleep -Seconds 6

$ttlFinal = [int](Invoke-Redis TTL demo:expiracion)

if ($ttlFinal -ne -2) {
    throw "La clave no expiró correctamente."
}

Write-Host "Expiración natural: OK"
Write-Host "TTL final: $ttlFinal"

Write-Host "`n=== Cache-Aside ==="
& "$PSScriptRoot/cache_aside.ps1"

Write-Host "`n=== Auditoría integrada ==="
& "$PSScriptRoot/auditar_redis.ps1"

Write-Host "`n=== Persistencia ==="
& "$PSScriptRoot/verificar_persistencia.ps1"

Write-Host "`n=== Auditoría final ==="
Invoke-Mongo --file /scripts/mongodb/06_auditoria_integridad.js
& "$PSScriptRoot/auditar_redis.ps1"

Write-Host "Pruebas ejecutadas sin excepciones." -ForegroundColor Green
