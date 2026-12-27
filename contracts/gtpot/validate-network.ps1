param(
    [Parameter(Mandatory = $true)]
    [ValidateSet("testnet", "mainnet", "futurenet")]
    [string]$Network,

    [Parameter(Mandatory = $true)]
    [string]$SacAddress,

    [Parameter(Mandatory = $false)]
    [string]$NetworkPassphrase
)

$networkConfiguration = @{
    testnet = @{
        Passphrase = "Test SDF Network ; September 2015"
        Sac = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC"
    }
    mainnet = @{
        Passphrase = "Public Global Stellar Network ; September 2015"
        Sac = "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA"
    }
    futurenet = @{
        Passphrase = "Test SDF Future Network ; October 2022"
        Sac = "CB64D3G7SM2RTH6JSGG34DDTFTQ5CFDKVDZJZSODMCX4NJ2HV2KN7OHT"
    }
}

$expected = $networkConfiguration[$Network]
$configuredNetworks = (& stellar network ls -l) -join "`n"
$configuredPassphrase = $null
foreach ($block in ($configuredNetworks -split '(?m)(?=^Name:)')) {
    if ($block -match "(?m)^Name:\s*([^\r\n]+)\s*$") {
        if ($Matches[1].Trim() -eq $Network -and $block -match "(?m)^Network passphrase:\s*(.+)$") {
            $configuredPassphrase = $Matches[1].Trim()
            break
        }
    }
}
if (-not $configuredPassphrase) {
    throw "Stellar CLI configuration does not contain network '$Network'"
}
if ($configuredPassphrase -ne $expected.Passphrase) {
    throw "Network/passphrase mismatch: '$Network' is configured as '$configuredPassphrase', expected '$($expected.Passphrase)'"
}
if (-not [string]::IsNullOrWhiteSpace($NetworkPassphrase) -and $NetworkPassphrase -ne $configuredPassphrase) {
    throw "Requested passphrase does not match Stellar CLI configuration for '$Network'"
}
if ($SacAddress -ne $expected.Sac) {
    throw "Configured SAC '$SacAddress' does not match canonical '$Network' SAC '$($expected.Sac)'"
}

$derived = (& stellar contract id asset --asset native --network $Network).Trim()
if ($LASTEXITCODE -ne 0) {
    throw "Stellar CLI failed to derive the native SAC"
}
if ($derived -ne $expected.Sac) {
    throw "CLI-derived SAC '$derived' does not match canonical '$Network' SAC '$($expected.Sac)'"
}
if ($SacAddress -ne $derived) {
    throw "Initialization SAC '$SacAddress' does not match CLI-derived SAC '$derived'"
}

Write-Output "Validated ${Network}: SAC=$derived"
