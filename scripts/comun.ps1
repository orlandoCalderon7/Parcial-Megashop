#requires -Version 7.3

$ErrorActionPreference = "Stop"
$PSNativeCommandArgumentPassing = "Standard"

Set-Location (Split-Path $PSScriptRoot -Parent)

function Invoke-Docker {
    & docker @args

    if ($LASTEXITCODE -ne 0) {
        throw "Falló Docker: $($args -join ' ')"
    }
}

function Invoke-Mongo {
    Invoke-Docker compose exec -T mongodb sh -c `
        'exec mongosh --quiet --username "$MONGO_INITDB_ROOT_USERNAME" --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin megashop_db "$@"' `
        sh @args
}

function Invoke-Redis {
    Invoke-Docker compose exec -T redis redis-cli --raw -e @args
}

function Invoke-RedisBatch {
    param([string[]]$Comandos)

    $Comandos | & docker compose exec -T redis redis-cli --raw -e

    if ($LASTEXITCODE -ne 0) {
        throw "Falló la ejecución de comandos Redis."
    }
}

function Get-DatosRedis {
    $json = Invoke-Mongo --file /scripts/mongodb/07_datos_redis.js
    return (($json -join "`n") | ConvertFrom-Json)
}
