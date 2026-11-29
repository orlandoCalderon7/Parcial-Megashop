. "$PSScriptRoot/comun.ps1"

function Esperar-Snapshot {
    for ($i = 0; $i -lt 60; $i++) {
        $info = (Invoke-Redis INFO persistence) -join "`n"

        if ($info -match "rdb_bgsave_in_progress:0") {
            if ($info -notmatch "rdb_last_bgsave_status:ok") {
                throw "El último snapshot no fue exitoso."
            }

            return
        }

        Start-Sleep -Seconds 1
    }

    throw "El snapshot no terminó dentro del tiempo esperado."
}

$clave = "prueba:reinicio"
$valor = "megashop-persistencia-" + [Guid]::NewGuid().ToString("N")

Invoke-Redis SET $clave $valor EX 600 | Out-Null

$itemsAntes = [int](Invoke-Redis HLEN carrito:CLI-001)

if ($itemsAntes -le 0) {
    throw "No existe el carrito de referencia. Reconstruir Redis."
}

Esperar-Snapshot

Invoke-Redis BGSAVE
Esperar-Snapshot

Write-Host "Último guardado:"
Invoke-Redis LASTSAVE

$persistencia = (Invoke-Redis INFO persistence) -join "`n"

if ($persistencia -notmatch "aof_enabled:1") {
    throw "AOF no está habilitado."
}

$persistencia

Write-Host "Reiniciando únicamente Redis de MegaShop..."
Invoke-Docker compose restart redis

$conectado = $false

for ($i = 0; $i -lt 30; $i++) {
    try {
        if ((Invoke-Redis PING) -eq "PONG") {
            $conectado = $true
            break
        }
    } catch {
        Start-Sleep -Seconds 2
    }
}

if (-not $conectado) {
    throw "Redis no volvió a estar disponible."
}

$recuperado = Invoke-Redis GET $clave

if ($recuperado -cne $valor) {
    throw "La clave no se recuperó después del reinicio."
}

$itemsDespues = [int](Invoke-Redis HLEN carrito:CLI-001)

if ($itemsAntes -ne $itemsDespues) {
    throw "El carrito no conservó sus campos."
}

Write-Host "Clave recuperada: $recuperado"
Write-Host "Carrito recuperado:"
Invoke-Redis HGETALL carrito:CLI-001

Invoke-Docker compose exec -T redis ls -lh /data
Invoke-Redis INFO memory

Invoke-Redis DEL $clave | Out-Null

Write-Host "Persistencia después de reinicio ordenado: OK"
