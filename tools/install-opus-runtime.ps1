# Optional developer-side preparation; run only where npm access is available.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$stage = Join-Path ([IO.Path]::GetTempPath()) ('ut-opus-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $stage | Out-Null
npm install --prefix $stage '@huggingface/transformers@3' --ignore-scripts --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { throw 'Transformers.js download failed. No bundled runtime was installed.' }
$hf = Join-Path $stage 'node_modules\@huggingface\transformers'
$ort = Join-Path $stage 'node_modules\onnxruntime-web'
$dist = Join-Path $hf 'dist'
if (!(Test-Path (Join-Path $dist 'transformers.web.js'))) { throw 'Expected Transformers.js web distribution not found.' }
$vendor = Join-Path $root 'src\light\vendor'
New-Item -ItemType Directory -Force -Path $vendor | Out-Null
Copy-Item -Path (Join-Path $dist '*') -Destination $vendor -Recurse -Force
if (Test-Path (Join-Path $ort 'dist')) {
  Get-ChildItem (Join-Path $ort 'dist') -File | Where-Object { $_.Extension -in '.wasm','.mjs' } | ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $vendor -Force }
}
foreach ($entry in @(@($hf,'transformers-LICENSE'),@($ort,'onnxruntime-LICENSE'))) {
  $license = Get-ChildItem -LiteralPath $entry[0] -Filter 'LICENSE*' -File -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($license) { Copy-Item -LiteralPath $license.FullName -Destination (Join-Path $vendor $entry[1]) -Force }
}
Copy-Item -LiteralPath (Join-Path $stage 'package-lock.json') -Destination (Join-Path $vendor 'dependency-lock.json') -Force
Write-Host 'Runtime copied. Reload the unpacked extension, choose OPUS-MT and click initialize. Model weights need Hugging Face access on first use. Verify package licenses before redistribution.'
