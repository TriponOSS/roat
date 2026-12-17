# roat installer for Windows (PowerShell 5+ / pwsh).
#
# Interactive:    .\scripts\install.ps1
# Non-interactive:
#   .\scripts\install.ps1 client
#   .\scripts\install.ps1 node  -Bind 0.0.0.0:4001
#   .\scripts\install.ps1 hub   -Bind 0.0.0.0:4002
#   .\scripts\install.ps1 client -Version v0.6.10
#
# Linux/macOS: use scripts/install.sh instead.
[CmdletBinding()]
param(
  [ValidateSet("client", "node", "hub")]
  [string]$Mode,
  [string]$Bind,
  [string]$DataDir,
  [string]$Version,
  [switch]$Yes
)

$ErrorActionPreference = "Stop"
$Repo = "TriponOSS/roat"

function Say($m) { Write-Host $m }
function Die($m) { Write-Host "error: $m" -ForegroundColor Red; exit 1 }

# --- detect platform ---
if (-not $IsWindows -and $PSVersionTable.PSVersion.Major -ge 6) {
  Die "this script is for Windows - on Linux/macOS run scripts/install.sh"
}
$Arch = (Get-CimInstance Win32_Processor).Architecture
switch ($Arch) {
  9  { $ArchName = "x64" }     # AMD64 / x86_64
  12 { $ArchName = "arm64" }   # ARM64
  default { $ArchName = "x64"; Say "Unknown CPU architecture ($Arch) - assuming x64." }
}
Say "Detected: Windows / $ArchName"

# --- mode ---
if (-not $Mode) {
  Say ""
  Say "What do you want to install?"
  Say "  1) roat client   - the desktop messenger app"
  Say "  2) relay node    - stores sealed mailboxes for others (server)"
  Say "  3) hub           - node directory, no mailboxes (server)"
  Say "  q) quit"
  $choice = Read-Host "Choose [1-3]"
  switch ($choice) {
    "1" { $Mode = "client" }
    "2" { $Mode = "node" }
    "3" { $Mode = "hub" }
    "q" { Say "Nothing to do."; exit 0 }
    default { Die "invalid choice '$choice'" }
  }
}

# --- latest version ---
if (-not $Version -and $Mode -eq "client") {
  if (Get-Command gh -ErrorAction SilentlyContinue) {
    $Version = (gh release view -R $Repo --json tagName -q .tagName) 2>$null
  }
  if (-not $Version) {
    $loc = (Invoke-WebRequest -UseBasicParsing "https://github.com/$Repo/releases/latest" -MaximumRedirection 0 -ErrorAction SilentlyContinue).Headers.Location
    if ($loc) { $Version = ($loc -split "/")[-1] }
  }
  if (-not $Version) { Die "could not determine the latest release - pass -Version vX.Y.Z" }
}

# ---------------------------------------------------------------------------
# client
# ---------------------------------------------------------------------------
function Install-Client {
  if ($ArchName -ne "x64") {
    Die "no $ArchName Windows build is published yet. Build from source: cd frontend; npm install; npm run tauri:build"
  }
  $base = "https://github.com/$Repo/releases/download/$Version"
  $verNum = $Version.TrimStart("v")
  $msi = "roat_${verNum}_x64_en-US.msi"
  $setup = "roat_${verNum}_x64-setup.exe"
  $tmp = Join-Path $env:TEMP ("roat-" + [guid]::NewGuid().ToString("N"))

  Say ""
  Say "Installing roat client $Version..."
  try {
    New-Item -ItemType Directory -Force -Path $tmp | Out-Null
    $msiPath = Join-Path $tmp $msi
    Say "Downloading $msi..."
    Invoke-WebRequest -UseBasicParsing -Uri "$base/$msi" -OutFile $msiPath
    Say "Running the installer (MSI will ask for confirmation)..."
    Start-Process msiexec.exe -ArgumentList @("/i", "`"$msiPath`"") -Wait
    Say "Done. Launch 'roat' from the Start menu."
  } catch {
    Say "MSI install failed ($($_.Exception.Message)) - trying the setup.exe instead..."
    $exePath = Join-Path $tmp $setup
    Invoke-WebRequest -UseBasicParsing -Uri "$base/$setup" -OutFile $exePath
    Start-Process -FilePath $exePath -Wait
    Say "Done. Launch 'roat' from the Start menu."
  } finally {
    Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
  }
}

# ---------------------------------------------------------------------------
# node / hub - runs the shared relay binary in the foreground
# ---------------------------------------------------------------------------
function Install-Server {
  $bindAddr = if ($Bind) { $Bind } elseif ($Mode -eq "node") { "0.0.0.0:4001" } else { "0.0.0.0:4002" }
  $dir = if ($DataDir) { $DataDir } elseif ($Mode -eq "node") { Join-Path $env:ProgramData "roat-node" } else { Join-Path $env:ProgramData "roat-hub" }

  $bin = $null
  foreach ($c in @(
    (Join-Path $PSScriptRoot "..\target\release\roat.exe"),
    (Join-Path $PSScriptRoot "..\target\release\roat-backend.exe"),
    (Join-Path $PSScriptRoot "..\dist\roat.exe")
  )) { if (Test-Path $c) { $bin = (Resolve-Path $c).Path; break } }
  if (-not $bin) {
    if ((Get-Command cargo -ErrorAction SilentlyContinue) -and (Test-Path (Join-Path $PSScriptRoot "..\Cargo.toml"))) {
      Say "No roat binary found - building the relay from source (cargo build --release -p roat-node)..."
      Push-Location (Join-Path $PSScriptRoot "..")
      try { cargo build --release -p roat-node } finally { Pop-Location }
      $bin = (Resolve-Path (Join-Path $PSScriptRoot "..\target\release\roat.exe")).Path
    } else {
      Die "no roat binary found. Build one (cargo build --release -p roat-node) or set up dist\roat.exe"
    }
  }
  Say "Using binary: $bin"

  if (-not $Yes) {
    Say ""
    Say "About to run the roat $Mode:"
    Say "  bind:  $bindAddr"
    Say "  data:  $dir"
    Say "This runs in the foreground - keep the window open, or stop it with Ctrl+C."
    $ans = Read-Host "Continue? [y/N]"
    if ($ans -notmatch "^(y|yes)$") { Say "Cancelled."; exit 0 }
  }

  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  Say "Starting roat $Mode on $bindAddr (data: $dir). Press Ctrl+C to stop."
  if ($Mode -eq "node") {
    $env:ROAT_BIND = $bindAddr; $env:ROAT_NODE_DIR = $dir
    & $bin --node
  } else {
    $env:ROAT_BIND = $bindAddr; $env:ROAT_HUB_DIR = $dir
    & $bin --hub
  }
}

switch ($Mode) {
  "client" { Install-Client }
  "node"   { Install-Server }
  "hub"    { Install-Server }
}
