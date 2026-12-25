# 下载与 Docker 构建相同的图片检索模型。只在准备环境时执行，应用运行时不联网下载。
[CmdletBinding()]
param([string]$Directory = (Join-Path $PSScriptRoot '..\..\.runtime\models'))
$ErrorActionPreference = 'Stop'
$url = 'https://huggingface.co/Xenova/dinov2-small/resolve/c2bb04a51fab207c420665f1946016107bffc701/onnx/model_quantized.onnx'
$expected = '3afdc8bc63b50558d6e5770f5b799bb82455c2311183a2de43803f343a29d917'
New-Item -ItemType Directory -Path $Directory -Force | Out-Null
$target = Join-Path (Resolve-Path -LiteralPath $Directory).Path 'dinov2-small.onnx'
if (Test-Path -LiteralPath $target) {
    if ((Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash -ne $expected) {
        throw "已有文件的校验值不符，请核查文件或指定新的 -Directory。$target"
    }
} else {
    $temporary = Join-Path $Directory ([guid]::NewGuid().ToString('N') + '.part')
    try {
        Invoke-WebRequest -Uri $url -OutFile $temporary -TimeoutSec 300 -UseBasicParsing
        if ((Get-FileHash -LiteralPath $temporary -Algorithm SHA256).Hash -ne $expected) {
            throw '模型校验失败，未安装。'
        }
        Move-Item -LiteralPath $temporary -Destination $target
    } finally {
        if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary }
    }
}
Write-Output $target
