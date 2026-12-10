param([Parameter(Mandatory)][string]$EngineWheel)
$ErrorActionPreference = 'Stop'

function Invoke-Checked {
    param([string]$Program, [Parameter(ValueFromRemainingArguments)][string[]]$Arguments)
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program exited with code $LASTEXITCODE" }
}

function Get-VerifiedDownload($Url, $Name, $Hash) {
    $file = Join-Path $downloads $Name
    if ((Test-Path -LiteralPath $file) -and (Get-FileHash -LiteralPath $file).Hash -eq $Hash) {
        return $file
    }
    $temporary = Join-Path $work $Name
    Invoke-WebRequest -Uri $Url -OutFile $temporary -UseBasicParsing
    if ((Get-FileHash -LiteralPath $temporary).Hash -ne $Hash) {
        throw "SHA-256 mismatch: $Name"
    }
    Move-Item -LiteralPath $temporary -Destination $file -Force
    return $file
}

$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$engine = (Resolve-Path -LiteralPath $EngineWheel).Path
$build = Join-Path $root 'build/desktop'
$downloads = Join-Path $build 'downloads'
$work = Join-Path $build ([guid]::NewGuid().ToString('N'))
$payload = Join-Path $work 'payload'
$zip = Join-Path $work 'payload.zip'
$csc = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
if (-not (Test-Path -LiteralPath $csc)) { throw '.NET Framework 4.8 x64 compiler is required.' }

[void](New-Item -ItemType Directory -Force $downloads, $payload)
Push-Location $root
try {
    $pythonName = 'cpython-3.11.18+20261208-x86_64-pc-windows-msvc-install_only_stripped.tar.gz'
    $pythonUrl = 'https://github.com/astral-sh/python-build-standalone/releases/download/20261208/' +
        $pythonName.Replace('+', '%2B')
    $python = Get-VerifiedDownload $pythonUrl $pythonName `
        '1F61B4B9E48E99514977DA02067D56042FA98D489D838E67B8916AD7FEA08EDB'
    $sdkVersion = '1.0.4370.26'
    $sdkUrl = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$sdkVersion/microsoft.web.webview2.$sdkVersion.nupkg"
    $sdk = Get-VerifiedDownload $sdkUrl "webview2.$sdkVersion.zip" `
        '1C0DACAC84B70109B3FD42F90C53A0BA942ABC3A87590D7A4E0CCD86E4A06CF4'

    Invoke-Checked npm.cmd --prefix src/web ci --no-audit --no-fund
    Invoke-Checked npm.cmd --prefix src/web run build
    $requirements = Join-Path $root 'requirements.txt'
    if (-not (Test-Path -LiteralPath $requirements)) {
        $requirements = Join-Path $work 'requirements.txt'
        Invoke-Checked uv export --locked --no-dev --no-emit-workspace --output-file $requirements --quiet
    }
    Invoke-Checked uv run --no-project --python 3.11 python scripts/verify_bundle.py $engine
    Invoke-Checked uv run --no-project --python 3.11 python scripts/bundle.py $payload --runtime $python --webview $sdk

    $site = Join-Path $payload 'python/Lib/site-packages'
    Invoke-Checked uv pip install --python-version 3.11 --python-platform x86_64-pc-windows-msvc `
        --target $site --require-hashes --no-deps --only-binary ':all:' -r $requirements
    Invoke-Checked uv pip install --python-version 3.11 --python-platform x86_64-pc-windows-msvc --target $site --no-deps $engine
    Copy-Item -Recurse -LiteralPath 'src/api/src/fzzc_paperformat_api' -Destination $site
    Copy-Item -LiteralPath 'src/desktop/backend.py', 'src/desktop/storage.py' -Destination $payload

    $web = Join-Path $payload 'src/web'
    [void](New-Item -ItemType Directory -Force $web)
    Copy-Item -Recurse -LiteralPath 'src/web/dist' -Destination $web
    $oldLogo = Join-Path $web 'dist/zhicheng-logo.png'
    if (Test-Path -LiteralPath $oldLogo) { Remove-Item -LiteralPath $oldLogo }
    Invoke-Checked uv run --no-project --python 3.11 python scripts/bundle.py $payload --prune
    Invoke-Checked uv run --no-project --python 3.11 python scripts/stage_licenses.py $payload
    Invoke-Checked uv run --no-project --python 3.11 python scripts/verify_bundle.py $payload
    Invoke-Checked (Join-Path $payload 'python/python.exe') -I -B tests/distribution.py runtime $payload

    Invoke-Checked uv run --no-project --python 3.11 python scripts/bundle.py $payload --output $zip
    $hash = (Get-FileHash -LiteralPath $zip).Hash.Substring(0, 24)
    $exe = Join-Path $work 'FZZC-PaperFormat.exe'
    $core = Join-Path $payload 'webview/Microsoft.Web.WebView2.Core.dll'
    $forms = Join-Path $payload 'webview/Microsoft.Web.WebView2.WinForms.dll'
    $launcher = Join-Path $root 'src/desktop/Launcher.cs'
    $processJob = Join-Path $root 'src/desktop/ProcessJob.cs'
    Invoke-Checked $csc /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 `
        "/out:$exe" "/resource:$zip,FZZC-PaperFormat.Payload.$hash" "/reference:$core" "/reference:$forms" `
        /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll `
        $launcher $processJob

    $dist = Join-Path $root 'dist'
    [void](New-Item -ItemType Directory -Force $dist)
    $output = Join-Path $dist 'FZZC-PaperFormat.exe'
    Move-Item -LiteralPath $exe -Destination $output -Force
    Invoke-Checked uv run --no-project --python 3.11 python tests/distribution.py cli $output
    Get-Item -LiteralPath $output
}
finally {
    Pop-Location
    if (Test-Path -LiteralPath $work) {
        $resolvedWork = (Resolve-Path -LiteralPath $work).Path
        if ((Split-Path -Parent $resolvedWork) -ne (Resolve-Path -LiteralPath $build).Path) {
            throw "Unexpected build directory: $resolvedWork"
        }
        Remove-Item -LiteralPath $resolvedWork -Recurse -Force
    }
}
