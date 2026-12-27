param(
    [Parameter(Mandatory = $true)]
    [string]$SourceAccount,

    [string]$Alias = "gtpot-testnet",

    [switch]$BuildOnly
)

$ErrorActionPreference = "Stop"
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$wasm = Resolve-Path (Join-Path $repoRoot "target\wasm32v1-none\release\gtpot_contract.wasm") -ErrorAction Stop
$expectedSac = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC"
$network = "testnet"
$passphrase = "Test SDF Network ; September 2015"

& stellar network info -n $network --rpc-url "https://soroban-testnet.stellar.org" --network-passphrase $passphrase
if ($LASTEXITCODE -ne 0) { throw "Testnet RPC/network verification failed." }

$derivedSac = (& stellar contract id asset --asset native --network $network).Trim()
if ($LASTEXITCODE -ne 0) { throw "Native XLM SAC derivation failed." }
if ($derivedSac -ne $expectedSac) { throw "Derived Testnet SAC did not match the approved SAC." }

$args = @(
    "contract","deploy",
    "--network",$network,
    "--network-passphrase",$passphrase,
    "--rpc-url","https://soroban-testnet.stellar.org",
    "--source-account",$SourceAccount,
    "--wasm",$wasm.Path,
    "--alias",$Alias
)
if ($BuildOnly) { $args += "--build-only" }

& stellar @args
if ($LASTEXITCODE -ne 0) { throw "Contract deployment failed." }
