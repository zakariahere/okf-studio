# Builds the portable OKF Studio executable: dist\okf-studio.exe
# Needs: Go 1.26+, Bun 1.3+ (https://bun.sh). No C compiler, no installer tooling.
$ErrorActionPreference = 'Stop'
Push-Location "$PSScriptRoot\web"
try {
    bun install --frozen-lockfile
    bun run build            # -> internal\webui\dist, embedded into the executable
} finally { Pop-Location }
if (-not (Test-Path "$PSScriptRoot\internal\webui\dist\.gitkeep")) { New-Item -ItemType File "$PSScriptRoot\internal\webui\dist\.gitkeep" | Out-Null }
New-Item -ItemType Directory -Force "$PSScriptRoot\dist" | Out-Null
go build -trimpath -ldflags "-H windowsgui -s -w" -o "$PSScriptRoot\dist\okf-studio.exe" "$PSScriptRoot\cmd\okf-studio"
Get-Item "$PSScriptRoot\dist\okf-studio.exe" | Select-Object Name, @{n='MB';e={[math]::Round($_.Length/1MB,1)}}
