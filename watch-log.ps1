$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
$log = Join-Path $PSScriptRoot "data\runtime.log"
if (-not (Test-Path $log)) {
    New-Item -ItemType File -Path $log -Force | Out-Null
}
Write-Host "正在跟踪运行日志：$log"
Write-Host "对话检索和抓取结果会持续显示在这里。按 Ctrl+C 停止跟踪。"
Write-Host ""
Get-Content -Path $log -Wait -Tail 80 -Encoding utf8
