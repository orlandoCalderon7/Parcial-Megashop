. "$PSScriptRoot/comun.ps1"

$datos = Get-DatosRedis

$comandos = [System.Collections.Generic.List[string]]::new()
$esperados = [System.Collections.Generic.List[string]]::new()

foreach ($carrito in $datos.carritos) {
    $clave = "carrito:$($carrito.cliente)"

    $comandos.Add("HLEN $clave")
    $esperados.Add([string]$carrito.items.Count)

    foreach ($item in $carrito.items) {
        $comandos.Add("HGET $clave $($item.sku)")
        $esperados.Add([string]$item.cantidad)
    }
}

foreach ($pedido in $datos.pedidos) {
    $clave = "pedido:estado:$($pedido.codigo)"

    $comandos.Add("HGET $clave estado")
    $esperados.Add([string]$pedido.estado)

    $comandos.Add("HGET $clave cliente")
    $esperados.Add([string]$pedido.cliente)

    $comandos.Add("HGET $clave repartidor")
    $esperados.Add([string]$pedido.repartidor)
}

$comandos.Add("ZCARD ranking:productos")
$esperados.Add([string]$datos.ranking.Count)

foreach ($producto in $datos.ranking) {
    $comandos.Add("ZSCORE ranking:productos $($producto.sku)")
    $esperados.Add([string]$producto.unidades)
}

$resultados = @(
    Invoke-RedisBatch -Comandos $comandos.ToArray()
)

if ($resultados.Count -ne $esperados.Count) {
    throw "Cantidad inesperada de respuestas Redis."
}

for ($i = 0; $i -lt $esperados.Count; $i++) {
    if ([string]$resultados[$i] -cne $esperados[$i]) {
        throw "Inconsistencia: $($comandos[$i])"
    }
}

$ttlCarrito = [int](Invoke-Redis TTL carrito:CLI-001)
$ttlRanking = [int](Invoke-Redis TTL ranking:productos)

if ($ttlCarrito -le 0 -or $ttlRanking -le 0) {
    throw "TTL inválido en estructuras de referencia."
}

Write-Host "Comparaciones correctas: $($esperados.Count)"
Write-Host "TTL carrito: $ttlCarrito"
Write-Host "TTL ranking: $ttlRanking"
Write-Host "Coherencia MongoDB - Redis: OK"
