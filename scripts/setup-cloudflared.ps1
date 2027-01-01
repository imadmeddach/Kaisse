# Kaiss — Script d'installation Cloudflare Tunnel (Windows)
# Exécuter en tant qu'Administrateur une seule fois sur le PC du magasin.

param(
  [Parameter(Mandatory=$true)]
  [string]$TunnelToken
)

Write-Host "1. Installation de cloudflared via winget..." -ForegroundColor Cyan
winget install --id Cloudflare.cloudflared --accept-package-agreements --accept-source-agreements

Write-Host "2. Enregistrement du service Windows Cloudflare Tunnel..." -ForegroundColor Cyan
cloudflared service install $TunnelToken

Write-Host "3. Terminé ! Configurez dans Cloudflare Zero Trust le routage Public Hostname -> http://127.0.0.1:4321" -ForegroundColor Green
