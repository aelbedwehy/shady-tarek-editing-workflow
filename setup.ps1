$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$release = 'v24.23.0'
$runtime = if ($env:EDITING_WORKFLOW_HOME) { $env:EDITING_WORKFLOW_HOME } else { Join-Path $env:LOCALAPPDATA 'Editing Workflow' }
$installDir = Join-Path $runtime "node-$release"
$node = Join-Path $installDir 'node.exe'
$architecture = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
if ($architecture -notin @('ARM64', 'AMD64')) { throw 'INCOMPLETE - This Windows architecture is unsupported.' }
$archLabel = if ($architecture -eq 'ARM64') { 'arm64' } else { 'x64' }

$firstArg = if ($args.Count -gt 0) { [string]$args[0] } else { '' }
$checkOnly = $firstArg -eq '--check'
$toolMode = $firstArg -in @('--run', '--paths')
$bootstrapLogged = $false

function Get-EpochSec {
    return [int64](([DateTime]::UtcNow - [DateTime]'1970-01-01T00:00:00Z').TotalSeconds)
}

function Format-Sec([int64]$Seconds) {
    if ($Seconds -lt 0) { $Seconds = 0 }
    if ($Seconds -lt 60) { return "${Seconds}s" }
    $m = [math]::Floor($Seconds / 60)
    $s = $Seconds % 60
    if ($s -eq 0) { return "${m}m" }
    return "${m}m ${s}s"
}

function Write-SetupLog([string]$Message) {
    if ($toolMode) { [Console]::Error.WriteLine($Message) }
    else { Write-Output $Message }
}

function Get-HeaderContentLength([string]$HeaderFile) {
    if (-not (Test-Path -LiteralPath $HeaderFile -PathType Leaf)) { return [int64]0 }
    [int64]$len = 0
    try {
        foreach ($line in Get-Content -LiteralPath $HeaderFile -ErrorAction SilentlyContinue) {
            if ($line -match '^HTTP/\d') { $len = 0 }
            elseif ($line -match '^content-length:\s*(\d+)') { $len = [int64]$Matches[1] }
        }
    } catch { return [int64]0 }
    return $len
}

$setupStartSec = Get-EpochSec

$systemNode = Get-Command node.exe -ErrorAction SilentlyContinue
if ($systemNode) {
    $version = [version]((& $systemNode.Source --version).TrimStart('v'))
    $nodeArchitecture = & $systemNode.Source -p process.arch
    if ($version -ge [version]'22.19.0' -and $nodeArchitecture -eq 'x64' -and (Test-Path -LiteralPath (Join-Path (Split-Path -Parent $systemNode.Source) 'node_modules/npm/bin/npm-cli.js'))) { $node = $systemNode.Source }
}

if (-not (Test-Path -LiteralPath $node -PathType Leaf)) {
    if ($checkOnly) {
        Write-Output "Editing Workflow -- check (win32 / $archLabel) -- read-only, 10 steps"
        [Console]::Error.WriteLine('[FAIL] [1/10] Node.js runtime -- failed (missing; --check is read-only) (9 steps remaining | elapsed 0s)')
        Write-Output 'Summary: 0 already installed, 0 installed, 1 failed (9 steps unchecked -- Node.js is required for remaining checks) | elapsed 0s'
        Write-Output 'INCOMPLETE - Node.js is missing. Run .\setup.ps1 to install.'
        exit 1
    }

    if (-not $toolMode) {
        $bootstrapLogged = $true
        Write-SetupLog "Editing Workflow -- automatic setup (win32 / $archLabel) -- 10 steps"
    }
    $stepStartSec = Get-EpochSec
    Write-SetupLog "-> [1/10] Node.js runtime ($release) -- installing (typical ~15s-1m, network-dependent | 9 steps remaining after this | elapsed 0s)"

    $variant = 'x64'
    $checksum = '7f8cb5585b380e593928948c25f94dedea987f5f5a8d51fbbf3b2a1511cc8772'
    $stage = Join-Path $runtime ("node-install-" + [guid]::NewGuid())
    New-Item -ItemType Directory -Force $stage | Out-Null
    try {
        $name = "node-$release-win-$variant"
        $archiveName = "$name.zip"
        $archive = Join-Path $stage $archiveName
        $url = "https://nodejs.org/dist/$release/$archiveName"
        $curlExe = Join-Path $env:SystemRoot 'System32\curl.exe'

        Write-SetupLog "  [1/10] Downloading $archiveName... (step 0s | total $(Format-Sec ((Get-EpochSec) - $setupStartSec)))"
        if (Test-Path -LiteralPath $curlExe -PathType Leaf) {
            $headerFile = Join-Path $stage 'headers.txt'
            $curlErr = Join-Path $stage 'curl.err'
            $dlStartSec = Get-EpochSec
            $curlArgLine = "--fail --location --silent --show-error --retry 2 --proto =https --proto-redir =https --connect-timeout 20 --max-time 240 --dump-header `"$headerFile`" --output `"$archive`" `"$url`""
            $proc = Start-Process -FilePath $curlExe -ArgumentList $curlArgLine -NoNewWindow -PassThru -RedirectStandardError $curlErr
            $null = $proc.Handle
            try {
                while (-not $proc.HasExited) {
                    Start-Sleep -Seconds 4
                    if ($proc.HasExited) { break }
                    $now = Get-EpochSec
                    $dlElapsed = $now - $dlStartSec
                    $stepElapsed = $now - $stepStartSec
                    $totalElapsed = $now - $setupStartSec
                    [int64]$bytes = 0
                    $item = Get-Item -LiteralPath $archive -ErrorAction SilentlyContinue
                    if ($item) { $bytes = [int64]$item.Length }
                    $totalBytes = Get-HeaderContentLength $headerFile
                    if ($bytes -le 0) {
                        Write-SetupLog "  [1/10] Connecting / waiting for $archiveName... (step $(Format-Sec $stepElapsed) | total $(Format-Sec $totalElapsed))"
                    } elseif ($totalBytes -gt 0 -and $bytes -le $totalBytes) {
                        $pct = [math]::Min(100, [int][math]::Round(($bytes * 100.0) / $totalBytes))
                        $bm = '{0:N1}' -f ($bytes / 1MB)
                        $tm = '{0:N1}' -f ($totalBytes / 1MB)
                        if ($dlElapsed -ge 2 -and $bytes -gt 0) {
                            $rate = $bytes / [double]$dlElapsed
                            $spd = '{0:N1}' -f ($rate / 1MB)
                            $etaSec = [int64][math]::Max(0, [math]::Round(($totalBytes - $bytes) / $rate))
                            Write-SetupLog "  [1/10] Downloading ${archiveName}: $bm / $tm MB ($pct%, $spd MB/s, est. ~$(Format-Sec $etaSec) left) (step $(Format-Sec $stepElapsed) | total $(Format-Sec $totalElapsed))"
                        } else {
                            Write-SetupLog "  [1/10] Downloading ${archiveName}: $bm / $tm MB ($pct%) (step $(Format-Sec $stepElapsed) | total $(Format-Sec $totalElapsed))"
                        }
                    } else {
                        $bm = '{0:N1}' -f ($bytes / 1MB)
                        if ($dlElapsed -ge 2 -and $bytes -gt 0) {
                            $spd = '{0:N1}' -f (($bytes / [double]$dlElapsed) / 1MB)
                            Write-SetupLog "  [1/10] Downloading ${archiveName}: $bm MB downloaded ($spd MB/s, total size unknown) (step $(Format-Sec $stepElapsed) | total $(Format-Sec $totalElapsed))"
                        } else {
                            Write-SetupLog "  [1/10] Downloading ${archiveName}: $bm MB downloaded (step $(Format-Sec $stepElapsed) | total $(Format-Sec $totalElapsed))"
                        }
                    }
                }
                $proc.WaitForExit()
            } finally {
                if (-not $proc.HasExited) {
                    try { $proc.Kill() } catch {}
                }
            }
            if ($proc.ExitCode -ne 0) {
                $rawErr = if (Test-Path -LiteralPath $curlErr) { [string](Get-Content -LiteralPath $curlErr -Raw) } else { '' }
                $errText = ($rawErr -replace '\s+', ' ').Trim()
                throw $(if ($errText) { $errText } else { "curl exited with status $($proc.ExitCode)" })
            }
        } else {
            $oldProgress = $ProgressPreference
            $ProgressPreference = 'SilentlyContinue'
            try {
                Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 240 -OutFile $archive
            } finally {
                $ProgressPreference = $oldProgress
            }
        }

        Write-SetupLog "  [1/10] Verifying SHA-256 checksum for $archiveName... (step $(Format-Sec ((Get-EpochSec) - $stepStartSec)) | total $(Format-Sec ((Get-EpochSec) - $setupStartSec)))"
        if ((Get-FileHash $archive -Algorithm SHA256).Hash -ne $checksum) { throw 'Node.js checksum mismatch.' }

        Write-SetupLog "  [1/10] Extracting $archiveName... (step $(Format-Sec ((Get-EpochSec) - $stepStartSec)) | total $(Format-Sec ((Get-EpochSec) - $setupStartSec)))"
        $oldProgress = $ProgressPreference
        $ProgressPreference = 'SilentlyContinue'
        try {
            Expand-Archive -LiteralPath $archive -DestinationPath $stage
        } finally {
            $ProgressPreference = $oldProgress
        }
        Move-Item -LiteralPath (Join-Path $stage $name) -Destination $installDir

        $stepElapsed = (Get-EpochSec) - $stepStartSec
        $totalElapsed = (Get-EpochSec) - $setupStartSec
        Write-SetupLog "[OK] [1/10] Node.js runtime -- installed in $(Format-Sec $stepElapsed) (9 steps remaining | elapsed $(Format-Sec $totalElapsed))"
    } catch {
        $stepElapsed = (Get-EpochSec) - $stepStartSec
        $totalElapsed = (Get-EpochSec) - $setupStartSec
        [Console]::Error.WriteLine("[FAIL] [1/10] Node.js runtime -- failed after $(Format-Sec $stepElapsed) ($($_.Exception.Message)) (9 steps remaining | elapsed $(Format-Sec $totalElapsed))")
        if (-not $toolMode) {
            Write-Output "Summary: 0 already installed, 0 installed, 1 failed (9 steps unchecked) | elapsed $(Format-Sec $totalElapsed)"
            Write-Output 'INCOMPLETE - setup could not install Node.js.'
        }
        exit 1
    } finally {
        Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue
    }
}

$prevStart = $env:EDITING_WORKFLOW_SETUP_START
$prevLogged = $env:EDITING_WORKFLOW_BOOTSTRAP_LOGGED
try {
    if ($bootstrapLogged) {
        $env:EDITING_WORKFLOW_SETUP_START = [string]$setupStartSec
        $env:EDITING_WORKFLOW_BOOTSTRAP_LOGGED = '1'
    }
    & $node (Join-Path $root 'scripts/setup.mjs') @args
    $exitCode = $LASTEXITCODE
} finally {
    if ($null -eq $prevStart) { Remove-Item Env:EDITING_WORKFLOW_SETUP_START -ErrorAction SilentlyContinue }
    else { $env:EDITING_WORKFLOW_SETUP_START = $prevStart }
    if ($null -eq $prevLogged) { Remove-Item Env:EDITING_WORKFLOW_BOOTSTRAP_LOGGED -ErrorAction SilentlyContinue }
    else { $env:EDITING_WORKFLOW_BOOTSTRAP_LOGGED = $prevLogged }
}
exit $exitCode
