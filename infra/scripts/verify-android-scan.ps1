# Check the APK that will actually be installed, including the native shell.
param(
    [Parameter(Mandatory)][string]$Apk,
    [string]$Aapt2 = 'aapt2',
    [string]$AppId = '__UNI__A608B14'
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$path = (Resolve-Path -LiteralPath $Apk).Path
$badging = & $Aapt2 dump badging $path
if ($LASTEXITCODE -ne 0) { throw 'Cannot read Android package metadata.' }
$issues = [Collections.Generic.List[string]]::new()
if (!($badging -match "^uses-permission[^:]*: name='android\.permission\.CAMERA'")) {
    $issues.Add('Android CAMERA permission missing')
}
function Read-ApkText([IO.Compression.ZipArchive]$Archive, [string]$Name) {
    $entry = $Archive.GetEntry($Name)
    if (!$entry) { throw "APK missing $Name" }
    $reader = [IO.StreamReader]::new($entry.Open())
    try { $reader.ReadToEnd() } finally { $reader.Dispose() }
}
$zip = [IO.Compression.ZipFile]::OpenRead($path)
try {
    $root = "assets/apps/$AppId/www"
    if (!$zip.GetEntry("$root/manifest.json")) {
        $issues.Add("App-Plus bundle for $AppId missing")
    } else {
        $manifest = Read-ApkText $zip "$root/manifest.json" | ConvertFrom-Json
        if ($manifest.id -cne $AppId) { $issues.Add('Embedded AppID mismatch') }
        foreach ($module in 'Camera', 'Barcode') {
            if (!$manifest.permissions.PSObject.Properties[$module]) {
                $issues.Add("App-Plus $module missing")
            }
        }
        foreach ($name in 'app-service.js', '__uniappscan.js') {
            if (!$zip.GetEntry("$root/$name").Length) { $issues.Add("$name missing") }
        }
    }
    $properties = 'assets/data/dcloud_properties.xml'
    if (!$zip.GetEntry($properties)) {
        $issues.Add('DCloud native module registry missing')
    } else {
        [xml]$registry = Read-ApkText $zip $properties
        foreach ($module in 'Camera', 'Gallery', 'Barcode') {
            $feature = $registry.SelectSingleNode("//features/feature[@name='$module']")
            if (!$feature -or !$feature.GetAttribute('value')) { $issues.Add("Native $module missing") }
        }
    }
} finally {
    $zip.Dispose()
}
if ($issues.Count) { throw ($issues -join ' / ') }
Write-Output "Verified Android CAMERA, App-Plus $AppId, scanner resources and Camera/Gallery/Barcode registration."
