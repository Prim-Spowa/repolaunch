# Installation de RepoLaunch sous Windows (lancé par installer.cmd).
# 1. Node.js à jour (Angular 22 : 22.22.3+, 24.15+ ou 26+), via winget si nécessaire
# 2. Nettoyage d'une installation précédente ratée
# 3. npm install (racine + interface)
# 4. Compilation
# Le déroulé est enregistré dans installer.log, à la racine du projet.

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$log = Join-Path $root 'installer.log'
"RepoLaunch — installation du $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')" | Set-Content -Path $log -Encoding UTF8

function Log([string]$msg) {
  Write-Host $msg
  $msg | Add-Content -Path $log -Encoding UTF8
}

# Exécute une commande externe en recopiant sa sortie à l'écran et dans le journal.
function Run([string]$exe, [string[]]$arguments) {
  Log "> $exe $($arguments -join ' ')"
  & $exe @arguments 2>&1 | ForEach-Object {
    $line = "$_"
    Write-Host $line
    $line | Add-Content -Path $log -Encoding UTF8
  }
  return $LASTEXITCODE
}

function Refresh-Path {
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}

function Get-NodeVersion {
  try { return ((& node -v) -replace '^v', '').Trim() } catch { return $null }
}

function Test-NodeOk {
  $v = Get-NodeVersion
  if (-not $v) { return $false }
  $p = $v.Split('.') | ForEach-Object { [int]$_ }
  if ($p[0] -eq 22) { return ($p[1] -gt 22 -or ($p[1] -eq 22 -and $p[2] -ge 3)) }
  if ($p[0] -eq 24) { return ($p[1] -ge 15) }
  return ($p[0] -ge 26)
}

function Fail([string]$msg) {
  Log ""
  Log "ÉCHEC : $msg"
  Log "Journal complet : $log"
  exit 1
}

Log "== 1/4 Node.js"
if (Test-NodeOk) {
  Log "Node $(Get-NodeVersion) : OK"
} else {
  $current = Get-NodeVersion
  if (-not $current) { $current = 'absent' }
  Log "Node $current trop ancien pour Angular 22 : installation de Node.js LTS via winget…"
  $null = Run 'winget' @('install', '--id', 'OpenJS.NodeJS.LTS', '-e', '--silent', '--accept-source-agreements', '--accept-package-agreements')
  Refresh-Path
  if (-not (Test-NodeOk)) {
    $null = Run 'winget' @('upgrade', '--id', 'OpenJS.NodeJS.LTS', '-e', '--silent', '--accept-source-agreements', '--accept-package-agreements')
    Refresh-Path
  }
  if (-not (Test-NodeOk)) { Fail "Node.js n'a pas pu être mis à jour (version actuelle : $(Get-NodeVersion)). Installe la version LTS depuis https://nodejs.org/fr/download puis relance installer.cmd." }
  Log "Node $(Get-NodeVersion) installé."
}

Log ""
Log "== 2/4 Nettoyage de l'installation précédente"
foreach ($d in @('node_modules', 'ui\node_modules', 'ui\.angular', 'dist')) {
  if (Test-Path -LiteralPath $d) {
    Remove-Item -LiteralPath $d -Recurse -Force -ErrorAction SilentlyContinue
    if (Test-Path -LiteralPath $d) { cmd /c rd /s /q "`"$d`"" 2>$null }
    if (Test-Path -LiteralPath $d) { Fail "Impossible de supprimer $d (un programme l'utilise peut-être : ferme VS Code et les terminaux ouverts dans ce dossier, puis relance)." }
    Log "$d supprimé"
  }
}

Log ""
Log "== 3/4 Installation des dépendances (quelques minutes)"
$code = Run 'npm' @('install')
if ($code -ne 0) { Fail "npm install a échoué (code $code)." }

Log ""
Log "== 4/4 Compilation"
$code = Run 'npm' @('run', 'build')
if ($code -ne 0) { Fail "La compilation a échoué (code $code)." }

Log ""
Log "OK : RepoLaunch est installé. Double-clique sur lancer.cmd pour le démarrer."
exit 0
