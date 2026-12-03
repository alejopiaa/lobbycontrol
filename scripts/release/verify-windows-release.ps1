param(
  [Parameter(Mandatory = $true)][string]$Installer,
  [Parameter(Mandatory = $true)][string]$Executable,
  [Parameter(Mandatory = $true)][string]$Checksums
)

$ErrorActionPreference = 'Stop'
foreach ($moduleName in @('Microsoft.PowerShell.Security', 'Microsoft.PowerShell.Utility')) {
  $modulePath = Join-Path $PSHOME "Modules\$moduleName\$moduleName.psd1"
  if (-not (Test-Path -LiteralPath $modulePath)) {
    throw "No se encontró el módulo requerido de Windows PowerShell en $modulePath."
  }
  Import-Module -Name $modulePath -ErrorAction Stop
}

$principal = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
if ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw 'El gate de instalación debe ejecutarse bajo una cuenta Windows sin privilegios administrativos.'
}

foreach ($target in @($Installer, $Executable)) {
  $resolved = (Resolve-Path -LiteralPath $target).Path
  $signature = Get-AuthenticodeSignature -LiteralPath $resolved
  if ($signature.Status -ne 'NotSigned') {
    throw "La política de distribución interna exige artefactos sin firma Authenticode: $resolved tiene estado $($signature.Status)."
  }
}

$checksumRoot = [IO.Path]::GetFullPath((Split-Path -Parent (Resolve-Path -LiteralPath $Checksums).Path))
$checksumPrefix = $checksumRoot.TrimEnd([IO.Path]::DirectorySeparatorChar, [IO.Path]::AltDirectorySeparatorChar) + [IO.Path]::DirectorySeparatorChar
foreach ($line in Get-Content -LiteralPath $Checksums) {
  if ($line -notmatch '^([a-fA-F0-9]{64}) \*(.+)$') { throw "Entrada de checksum inválida: $line" }
  $target = [IO.Path]::GetFullPath((Join-Path $checksumRoot $Matches[2]))
  if (-not $target.StartsWith($checksumPrefix, [StringComparison]::OrdinalIgnoreCase)) {
    throw "La entrada de checksum sale de la carpeta del release: $line"
  }
  $actual = (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash
  if ($actual -ne $Matches[1]) { throw "Checksum incorrecto para $target" }
}

$installRoot = Join-Path ([IO.Path]::GetTempPath()) ("LobbyControl-release-gate-" + [guid]::NewGuid().ToString('N'))
if (-not $installRoot.StartsWith([IO.Path]::GetFullPath([IO.Path]::GetTempPath()), [StringComparison]::OrdinalIgnoreCase)) {
  throw 'La instalación temporal quedó fuera del directorio temporal.'
}

try {
  $install = Start-Process -FilePath (Resolve-Path -LiteralPath $Installer).Path -ArgumentList @('/S', "/D=$installRoot") -Wait -PassThru -WindowStyle Hidden
  if ($install.ExitCode -ne 0) { throw "El instalador terminó con código $($install.ExitCode)." }
  $installedExe = Join-Path $installRoot 'LobbyControl v4.exe'
  if (-not (Test-Path -LiteralPath $installedExe)) { throw 'El ejecutable no quedó instalado en la ruta por usuario.' }
  $installedSignature = Get-AuthenticodeSignature -LiteralPath $installedExe
  if ($installedSignature.Status -ne 'NotSigned') { throw "El ejecutable instalado no cumple la política interna sin Authenticode: $($installedSignature.Status)" }
  $expectedExecutableHash = (Get-FileHash -LiteralPath $Executable -Algorithm SHA256).Hash
  $installedExecutableHash = (Get-FileHash -LiteralPath $installedExe -Algorithm SHA256).Hash
  if ($installedExecutableHash -ne $expectedExecutableHash) { throw 'El ejecutable instalado no coincide con el ejecutable verificado del release.' }
  $uninstaller = Join-Path $installRoot 'Uninstall LobbyControl v4.exe'
  if (-not (Test-Path -LiteralPath $uninstaller)) { throw 'No se encontró el desinstalador.' }
  $uninstall = Start-Process -FilePath $uninstaller -ArgumentList '/S' -Wait -PassThru -WindowStyle Hidden
  if ($uninstall.ExitCode -ne 0) { throw "El desinstalador terminó con código $($uninstall.ExitCode)." }
} finally {
  if (Test-Path -LiteralPath $installRoot) {
    $resolvedInstall = [IO.Path]::GetFullPath($installRoot)
    if (-not $resolvedInstall.StartsWith([IO.Path]::GetFullPath([IO.Path]::GetTempPath()), [StringComparison]::OrdinalIgnoreCase)) {
      throw 'Se rechazó limpiar una ruta fuera del directorio temporal.'
    }
    Remove-Item -LiteralPath $resolvedInstall -Recurse -Force
  }
}

Write-Output 'Gate interno aprobado: artefactos sin Authenticode, checksums válidos e instalación/desinstalación sin administrador.'
