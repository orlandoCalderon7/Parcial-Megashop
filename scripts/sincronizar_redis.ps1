param(
    [switch]$CrearSesiones
)

. "$PSScriptRoot/comun.ps1"

$datos = Get-DatosRedis
$comandos = [System.Collections.Generic.List[string]]::new()

# Solo se reconstruyen estructuras derivadas de MongoDB.
# No se usa FLUSHDB y no se eliminan sesiones activas.

foreach ($patron in @("carrito:*", "pedido:estado:*")) {
    $claves = @(Invoke-Redis --scan --pattern $patron)

    foreach ($clave in $claves) {
        if ($clave) {
            $comandos.Add("DEL $clave")
        }
    }
}

foreach ($carrito in $datos.carritos) {
    $clave = "carrito:$($carrito.cliente)"

    $campos = ($carrito.items | ForEach-Object {
        "$($_.sku) $($_.cantidad)"
    }) -join " "

    $comandos.Add("HSET $clave $campos")
    $comandos.Add("EXPIRE $clave $($carrito.ttl)")
}

foreach ($pedido in $datos.pedidos) {
    $clave = "pedido:estado:$($pedido.codigo)"

    $comandos.Add(
        "HSET $clave estado $($pedido.estado) cliente $($pedido.cliente) repartidor $($pedido.repartidor)"
    )

    $comandos.Add("EXPIRE $clave 86400")
}

$comandos.Add("DEL ranking:productos")

foreach ($producto in $datos.ranking) {
    $comandos.Add(
        "ZADD ranking:productos $($producto.unidades) $($producto.sku)"
    )
}

if ($datos.ranking.Count -gt 0) {
    $comandos.Add("EXPIRE ranking:productos 3600")
}

if ($CrearSesiones) {
    foreach ($cliente in @("CLI-001", "CLI-002")) {
        $json = @{
            cliente = $cliente
            rol = "CLIENTE"
        } | ConvertTo-Json -Compress

        $comandos.Add(
            "SET sesion:demo-$cliente '$json' EX 1800"
        )
    }
}

Invoke-RedisBatch -Comandos $comandos.ToArray() | Out-Null

Write-Host "Carritos reconstruidos: $($datos.carritos.Count)"
Write-Host "Estados reconstruidos: $($datos.pedidos.Count)"
Write-Host "Productos del ranking: $($datos.ranking.Count)"
