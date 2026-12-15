$ErrorActionPreference = "Stop"
$dir = "C:\Users\rrash\.gemini\antigravity\scratch\telegram-persona-app"
Set-Location $dir

# Stop any existing bot or cloudflared processes for this project
Get-CimInstance Win32_Process | Where-Object {
  ($_.Name -eq "node.exe" -and $_.CommandLine -like "*dist*index.js*") -or
  ($_.Name -eq "cloudflared.exe" -and $_.CommandLine -like "*localhost:3000*")
} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

New-Item -ItemType Directory -Force -Path "$dir\data" | Out-Null

$cf = @("cloudflared", "C:\Program Files (x86)\cloudflared\cloudflared.exe", "C:\Program Files\cloudflared\cloudflared.exe") |
  Where-Object { Get-Command $_ -ErrorAction SilentlyContinue } |
  Select-Object -First 1

if ($cf) {
  Start-Process -FilePath $cf -ArgumentList "tunnel --url http://localhost:3000 --no-autoupdate" -RedirectStandardError "$dir\data\tunnel.log" -WindowStyle Hidden
  Start-Sleep -Seconds 6
  if (Test-Path "$dir\data\tunnel.log") {
    $match = Select-String -Path "$dir\data\tunnel.log" -Pattern "https://[a-z0-9-]+\.trycloudflare\.com" | Select-Object -First 1
    if ($match) {
      $url = $match.Matches[0].Value
      $envContent = Get-Content "$dir\.env" -Raw
      $envContent = $envContent -replace "WEBAPP_URL=.*", "WEBAPP_URL=$url"
      Set-Content -Path "$dir\.env" -Value $envContent -NoNewline
      Write-Output "Tunnel URL: $url"
    }
  }
}

Start-Process -FilePath "node" -ArgumentList "dist/index.js" -WorkingDirectory $dir -RedirectStandardOutput "$dir\data\bot.log" -RedirectStandardError "$dir\data\bot.err.log" -WindowStyle Hidden
Start-Sleep -Seconds 3
Get-Content "$dir\data\bot.log" -Tail 10
