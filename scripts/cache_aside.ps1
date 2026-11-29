. "$PSScriptRoot/comun.ps1"

[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$clave = "cache:productos:audio"
$script:lecturasMongo = 0

$consulta = @"
print(JSON.stringify(
  db.productos.find(
    { categoria: "Audio", estado: "disponible" },
    { _id: 0, sku: 1, nombre: 1, precio: 1, stock: 1 }
  ).sort({ precio: 1 }).toArray().map(p => ({
    sku: p.sku,
    nombre: p.nombre,
    precio: p.precio.toString(),
    stock: Number(p.stock)
  }))
))
"@

function Leer-Catalogo {
    $reloj = [Diagnostics.Stopwatch]::StartNew()

    $valor = (Invoke-Redis GET $clave) -join "`n"

    if (-not [string]::IsNullOrEmpty($valor)) {
        $reloj.Stop()

        Write-Host "CACHE HIT - $($reloj.ElapsedMilliseconds) ms"
        return $valor
    }

    Write-Host "CACHE MISS"

    $valor = (Invoke-Mongo --eval $consulta) -join "`n"
    $script:lecturasMongo++

    if ([string]::IsNullOrWhiteSpace($valor)) {
        throw "MongoDB no devolvió JSON."
    }

    $null = $valor | ConvertFrom-Json
    $jsonEscapado = $valor.Replace('\', '\\').Replace('"', '\"')
    $comando = 'SET {0} "{1}" EX 300' -f $clave, $jsonEscapado

    $respuesta = (Invoke-RedisBatch -Comandos @($comando)) -join "`n"

    if ($respuesta.Trim() -cne "OK") {
        throw "Redis no confirmó el almacenamiento del catálogo."
    }

    $reloj.Stop()

    Write-Host "Datos recuperados de MongoDB y almacenados en Redis."
    Write-Host "Tiempo completo de la operación: $($reloj.ElapsedMilliseconds) ms"

    return $valor
}

Invoke-Redis DEL $clave | Out-Null

$primera = Leer-Catalogo
$segunda = Leer-Catalogo

if ($primera -cne $segunda) {
    throw "La caché no coincide con la consulta inicial."
}

if ($script:lecturasMongo -ne 1) {
    throw "La segunda consulta debería ser un Cache Hit."
}

Write-Host "Lecturas MongoDB en las primeras dos solicitudes: $script:lecturasMongo"
Write-Host "TTL restante:"
Invoke-Redis TTL $clave

# Cambio controlado del catálogo e invalidación.
# Se restaura el stock al finalizar la demostración.

$cambioAplicado = $false

try {
    $actualizacion = 'const r = db.productos.updateOne({sku:"PROD-001",estado:"disponible"},{$inc:{stock:1}}); assert.strictEqual(1,r.modifiedCount);'

    Invoke-Mongo --eval $actualizacion | Out-Null
    $cambioAplicado = $true

    Invoke-Redis DEL $clave | Out-Null

    $actualizada = Leer-Catalogo

    $anterior = ($primera | ConvertFrom-Json) |
        Where-Object sku -eq "PROD-001"

    $nueva = ($actualizada | ConvertFrom-Json) |
        Where-Object sku -eq "PROD-001"

    if ($nueva.stock -ne ($anterior.stock + 1)) {
        throw "La invalidación no recuperó el nuevo stock."
    }

    Write-Host "Invalidación y actualización del catálogo: OK"

} finally {
    if ($cambioAplicado) {
        Invoke-Mongo --eval `
            'db.productos.updateOne({sku:"PROD-001"},{$inc:{stock:-1}})' |
            Out-Null
    }

    Invoke-Redis DEL $clave | Out-Null
}

$catalogoRestaurado = Leer-Catalogo

Write-Host "Catálogo restaurado:"
$catalogoRestaurado | ConvertFrom-Json | Format-Table

Write-Host "Lecturas totales a MongoDB: $script:lecturasMongo"
Write-Host "Los tiempos incluyen Docker y arranque de CLI."
