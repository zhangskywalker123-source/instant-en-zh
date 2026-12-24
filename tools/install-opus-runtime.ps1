# Developer preparation: packages executable runtime locally; model data can be bundled as well.
param(
  [ValidateSet('China','Official')][string]$Source = 'China',
  [switch]$SkipModel
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$stage = Join-Path $env:TEMP ('ut-opus-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $stage | Out-Null
$registry = if ($Source -eq 'China') {'https://registry.npmmirror.com/'} else {'https://registry.npmjs.org/'}
$endpoint = if ($Source -eq 'China') {'https://hf-mirror.com'} else {'https://huggingface.co'}
$revision = '4dc37afc6deb160f4c9048260d48019ee497658e'
$model = 'onnx-community/opus-mt-en-zh'
Write-Host "Runtime registry: $registry"
& npm.cmd install --prefix $stage '@huggingface/transformers@3.8.1' --registry=$registry --cache "$stage/npm-cache" --ignore-scripts --no-audit --no-fund --fetch-retries=1 --fetch-timeout=60000
if ($LASTEXITCODE -ne 0) { throw 'Runtime download failed; no new runtime installed.' }
$hf = Join-Path $stage 'node_modules/@huggingface/transformers'
$ort = Join-Path $stage 'node_modules/onnxruntime-web'
$dist = Join-Path $hf 'dist'
if (!(Test-Path (Join-Path $dist 'transformers.web.js'))) { throw 'Expected web distribution not found.' }
$vendorStage = Join-Path $stage 'vendor'
New-Item -ItemType Directory -Path $vendorStage | Out-Null
Copy-Item -Path (Join-Path $dist '*') -Destination $vendorStage -Recurse -Force
if (Test-Path (Join-Path $ort 'dist')) {
  Get-ChildItem -LiteralPath (Join-Path $ort 'dist') -File | Where-Object { $_.Extension -in '.wasm','.mjs' } | ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $vendorStage -Force }
}
if (!(Get-ChildItem -LiteralPath $vendorStage -Filter '*.wasm' -File)) { throw 'WASM binaries missing.' }
foreach ($entry in @(@($hf,'transformers-LICENSE'),@($ort,'onnxruntime-LICENSE'))) {
  $license = Get-ChildItem -LiteralPath $entry[0] -Filter 'LICENSE*' -File -ErrorAction SilentlyContinue | Select-Object -First 1
  if (!$license) { throw "Missing dependency license: $($entry[1])" }
  Copy-Item -LiteralPath $license.FullName -Destination (Join-Path $vendorStage $entry[1])
}
Copy-Item -LiteralPath (Join-Path $stage 'package-lock.json') -Destination (Join-Path $vendorStage 'dependency-lock.json')
if (!$SkipModel) {
  $modelStage = Join-Path $stage 'model'
  New-Item -ItemType Directory -Path (Join-Path $modelStage 'onnx') -Force | Out-Null
  $files = @('config.json','generation_config.json','tokenizer.json','tokenizer_config.json','special_tokens_map.json','vocab.json','source.spm','target.spm','README.md','onnx/encoder_model_quantized.onnx','onnx/decoder_model_merged_quantized.onnx')
  foreach ($file in $files) {
    $dest = Join-Path $modelStage $file
    Write-Host "Downloading $file from $endpoint"
    & curl.exe --fail --location --retry 2 --connect-timeout 20 --max-time 1800 --output "$dest.part" "$endpoint/$model/resolve/$revision/$file"
    if ($LASTEXITCODE -ne 0) { throw "Model download failed: $file; no new model installed." }
    $length = (Get-Item -LiteralPath "$dest.part").Length
    if ($length -eq 0 -or ($file.EndsWith('.onnx') -and $length -lt 50000000)) { throw "Invalid model file: $file" }
    if ($file.EndsWith('.json')) { Get-Content -Raw -LiteralPath "$dest.part" | ConvertFrom-Json | Out-Null }
    if ($file -eq 'onnx/decoder_model_merged_quantized.onnx' -and (Get-FileHash -Algorithm SHA256 -LiteralPath "$dest.part").Hash.ToLowerInvariant() -ne 'c6fe901b5bae6235237f07ac0dfb421bf2a14aaaa02d4024bd1965be5b1d215e') { throw 'Decoder SHA256 mismatch.' }
    Move-Item -LiteralPath "$dest.part" -Destination $dest
  }
  $destination = Join-Path $root "models/$model"
  New-Item -ItemType Directory -Force -Path $destination | Out-Null
  Copy-Item -Path (Join-Path $modelStage '*') -Destination $destination -Recurse -Force
}
$vendor = Join-Path $root 'src/light/vendor'
New-Item -ItemType Directory -Force -Path $vendor | Out-Null
Copy-Item -Path (Join-Path $vendorStage '*') -Destination $vendor -Recurse -Force
Write-Host 'Files installed. Reload extension, run the settings test, then translate a real page. Downloaded files alone do not prove inference works.'
