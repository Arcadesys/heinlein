# Installs the built app for the current user, opens it, and photographs the screen.
# Fails if the app exits by itself or never shows a window. For throwaway machines only.
param([string]$Installer, [string]$Out)
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force $Out | Out-Null
Start-Process $Installer -ArgumentList '/S' -Wait
$app = Get-ChildItem "$env:LOCALAPPDATA" -Recurse -Depth 3 -Filter 'heinlein-studio.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $app) { throw 'The installer did not put heinlein-studio.exe in the user folder' }
Write-Host "Installed: $($app.FullName)"
$run = Start-Process $app.FullName -PassThru
Start-Sleep 25
$run.Refresh()
if ($run.HasExited) { throw "The app closed by itself with code $($run.ExitCode)" }
Write-Host "Window title: '$($run.MainWindowTitle)'"
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$area = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$image = New-Object System.Drawing.Bitmap $area.Width, $area.Height
[System.Drawing.Graphics]::FromImage($image).CopyFromScreen($area.Location, [System.Drawing.Point]::Empty, $area.Size)
$image.Save((Join-Path $Out 'first-screen.png'))
if (-not $run.MainWindowHandle -or $run.MainWindowHandle -eq 0) { throw 'The app is running but shows no window' }
# A second launch must hand over to the first window and leave.
$second = Start-Process $app.FullName -PassThru
if (-not $second.WaitForExit(15000)) { throw 'A second copy stayed open' }
Write-Host 'A second launch handed over to the open window.'
Stop-Process $run -Force
