# Does the fixed setup do everything the published one did? Only for throwaway test PCs.
$ErrorActionPreference = 'Stop'
Add-Type 'using System; using System.Runtime.InteropServices; public class W {
  [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr w, int id);
  [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr w);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr w, int m, IntPtr a, IntPtr b); }'
New-Item -ItemType Directory C:\pictures -Force | Out-Null
$old = '1.2.2'; $new = '1.2.3'
function Entries { @(Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction Ignore | Where-Object DisplayName -like 'Nexapop*') }
function Run($name, $options) {
  foreach ($i in 1..15) { $p = Start-Process "C:\t\$name.exe" $options -PassThru; $null = $p.Handle; $p.WaitForExit(); if ($p.ExitCode -ge 0) { break } }
  "$name $options -> exit $($p.ExitCode) on try $i"
  if ($p.ExitCode) { throw 'the setup failed' }
  if ($name -eq 'fixed' -and $i -gt 1) { throw 'the fixed setup crashed' }
}
$dirs = @{ me = "$env:LOCALAPPDATA\Programs\Nexapop"; all = "$env:ProgramFiles\Nexapop" }
function Check($where, $version) {
  $e = @(Entries)
  if ($e.Count -ne 1) { throw "there are $($e.Count) entries in Installed apps" }
  if ($e[0].DisplayVersion -ne $version) { throw "it is $($e[0].DisplayVersion)" }
  $v = (Get-Item "$($dirs[$where])\Nexapop.exe").VersionInfo; if ($v.ProductVersion -notlike "$version*") { throw "the file is $($v.ProductVersion)" }
  if ($v.FileDescription -ne 'Nexapop by NexaSecure AI') { throw "the description is $($v.FileDescription)" }
  $desk = if ($where -eq 'me') { [Environment]::GetFolderPath('Desktop') } else { [Environment]::GetFolderPath('CommonDesktopDirectory') }
  $menu = if ($where -eq 'me') { [Environment]::GetFolderPath('Programs') } else { [Environment]::GetFolderPath('CommonPrograms') }
  foreach ($l in "$desk\Nexapop.lnk", "$menu\Nexapop.lnk") { if (-not (Test-Path $l)) { throw "no shortcut at $l" } }
  "  Installed apps shows '$($e[0].DisplayName)' $version by '$($e[0].Publisher)', file $($v.ProductVersion) '$($v.FileDescription)', both shortcuts there"
}
function Files($where) { Get-ChildItem $dirs[$where] -Recurse -File | ForEach-Object { "$($_.FullName.Substring($dirs[$where].Length))`t$($_.Length)" } }
function Open-App($where, $version, $data) {
  $dir = $dirs[$where]
  Start-Process "$dir\Nexapop.exe" '--remote-debugging-port=9333' -WorkingDirectory $dir
  for ($i = 0; $i -lt 60; $i++) { Start-Sleep 1; $w = Get-Process Nexapop* | Where-Object MainWindowTitle; if ($w) { break } }
  if (-not $w -or -not $w[0].Responding) { throw 'the app did not open' }
  "  opens: '$($w[0].MainWindowTitle)'"
  $script:n++; node test/setup-crash/app-check.mjs $version $data "C:\pictures\$($script:n)-$version.png"
  if ($LASTEXITCODE) { throw 'the app check failed' }
  if ($version -eq $new) { node test/setup-crash/about-check.mjs $version $data C:\pictures; if ($LASTEXITCODE) { throw 'the About check failed' } }
  $kids = @(Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { (Get-Process -Id $_.ParentProcessId -ErrorAction Ignore).Name -eq 'Nexapop' })
  if (-not $kids.Count) { throw 'the Ctrl+Right-click helper is not running' }; '  the Ctrl+Right-click helper is running'
}
function Close-App { Get-Process Nexapop* -ErrorAction Ignore | Stop-Process -Force; Start-Sleep 3 }
function Uninstall($where) {
  $dir = $dirs[$where]; Start-Process "$dir\Uninstall Nexapop.exe" "/S _?=$dir" -Wait
  if (@(Entries).Count) { throw 'still in Installed apps' }
  if (Test-Path "$dir\Nexapop.exe") { throw 'the app is still there' }
  Remove-Item $dir -Recurse -Force -ErrorAction Ignore; '  uninstalled'
}
if (@(Entries).Count) { throw 'Nexapop is already here' }

'1. Silent install for me'
Run fixed '/S /currentuser'; Check me $new; $newFiles = Files me; Open-App me $new new; Close-App; Uninstall me
Remove-Item "$env:APPDATA\Nexapop" -Recurse -Force
"2. Over the published $old, for me, keeping the saved words and settings"
Run published '/S /currentuser'; Check me $old; $oldFiles = Files me; Open-App me $old save; Close-App
Run fixed '/S /currentuser'; Check me $new; Open-App me $new kept
'3. Again while the app is open'
Run fixed '/S /currentuser'; Check me $new; "  left running: $(@(Get-Process Nexapop* -ErrorAction Ignore).Count)"; Open-App me $new kept; Close-App; Uninstall me
"4. Over the published $old while that one is open"
Run published '/S /currentuser'; Open-App me $old kept; Run fixed '/S /currentuser'; Check me $new; Open-App me $new kept; Close-App; Uninstall me
"5. For everyone, over the published $old"
Run published '/S /allusers'; Check all $old; Run fixed '/S /allusers'; Check all $new; Open-App all $new kept; Close-App; Uninstall all
'6. By hand, pressing Next, Install and Finish'
$p = Start-Process C:\t\fixed.exe -PassThru; $null = $p.Handle; $pressed = 0
for ($i = 0; $i -lt 600 -and -not $p.HasExited; $i++) {
  Start-Sleep -Milliseconds 500; $p.Refresh(); if ($p.HasExited -or -not $p.MainWindowTitle) { continue }
  $b = [W]::GetDlgItem($p.MainWindowHandle, 1)
  if ($b -ne 0 -and [W]::IsWindowEnabled($b)) { $null = [W]::PostMessage($b, 0xF5, 0, 0); $pressed++ }
}
if (-not $p.HasExited) { throw "the setup is still open: $($p.MainWindowTitle)" }
"  exit $($p.ExitCode) after $pressed presses"; Check me $new
for ($i = 0; $i -lt 30 -and -not ($w = Get-Process Nexapop* | Where-Object MainWindowTitle); $i++) { Start-Sleep 1 }
if (-not $w) { throw 'the app did not open at the end' }; '  the app opened at the end'; Close-App; Uninstall me
"7. Files that differ between $old (<=) and $new (=>)"
Compare-Object $oldFiles $newFiles | ForEach-Object { "  $($_.SideIndicator) $($_.InputObject)" }
"  $($oldFiles.Count) files before, $($newFiles.Count) now"
'ALL PASSED'
