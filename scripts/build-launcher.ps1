$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) { throw 'Windows .NET Framework C# compiler is unavailable.' }
$target = Join-Path $root 'build-assets'
New-Item -ItemType Directory -Path $target -Force | Out-Null
& $compiler /nologo /target:winexe /platform:x64 "/out:$target\GridDraft.exe" "/win32icon:$root\ui\griddraft.ico" /reference:System.Web.Extensions.dll /reference:System.Windows.Forms.dll (Join-Path $root 'launcher\Launcher.cs')
if ($LASTEXITCODE -ne 0) { throw 'Project launcher compilation failed.' }
