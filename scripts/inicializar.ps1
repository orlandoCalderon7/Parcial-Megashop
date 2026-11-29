param(
    [switch]$SoloArranque
)

. "$PSScriptRoot/comun.ps1"

if (-not (Test-Path ".env")) {
    $mongoPassword = [Guid]::NewGuid().ToString("N")
    $redisPassword = [Guid]::NewGuid().ToString("N")

    @(
        "MONGO_USER=admin"
        "MONGO_PASSWORD=$mongoPassword"
        "REDIS_PASSWORD=$redisPassword"
        "MONGO_PORT=27018"
        "REDIS_PORT=6380"
    ) | Set-Content ".env" -Encoding utf8NoBOM

    Write-Host "Credenciales locales generadas en .env"
}

Invoke-Docker compose config --quiet
Invoke-Docker compose up -d --wait --wait-timeout 180
Invoke-Docker compose ps

if ($SoloArranque) {
    return
}

Invoke-Mongo --file /scripts/mongodb/01_esquemas_validacion.js
Invoke-Mongo --file /scripts/mongodb/02_carga_datos.js

& "$PSScriptRoot/sincronizar_redis.ps1" -CrearSesiones

Write-Host "Inicialización completada." -ForegroundColor Green
