param(
    [Parameter(Mandatory = $true)][string]$HostCompiler,
    [Parameter(Mandatory = $true)][string]$AvrBin
)
$ErrorActionPreference = 'Stop'
$firmwareRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$buildDir = Join-Path $firmwareRoot 'build/zl-i2c-check'
New-Item -ItemType Directory -Force $buildDir | Out-Null
function Assert-Exit([string]$step) {
    if ($LASTEXITCODE -ne 0) { throw "$step failed (exit $LASTEXITCODE)" }
}
& $HostCompiler -Wall -Werror -o "$buildDir/legacy-test.exe" "$firmwareRoot/tests/i2c_legacy_test.c"
Assert-Exit 'Legacy adapter compilation'
& "$buildDir/legacy-test.exe"
Assert-Exit 'Legacy adapter tests'
$avrCompiler = Join-Path $AvrBin 'avr-gcc.exe'
$flags = @('-mmcu=atmega328pb', '-DF_CPU=16000000UL', '-std=c99', '-Os',
    '-fshort-enums', '-funsigned-char', '-ffunction-sections', '-fdata-sections',
    '-Wall', '-Wextra', '-Werror')
$objects = @()
foreach ($sourceName in @('atmega/i2c', 'zl_version/timebase', 'atmega/esp_link', 'atmega/main.example')) {
    $objectPath = Join-Path $buildDir (([IO.Path]::GetFileName($sourceName)) + '.o')
    & $avrCompiler @flags -c "$firmwareRoot/$sourceName.c" -o $objectPath
    Assert-Exit "AVR compile $sourceName"
    $objects += $objectPath
}
$elf = Join-Path $buildDir 'compatible.elf'
$map = Join-Path $buildDir 'compatible.map'
# GNU AVR libc does not provide XC8 smart-IO symbols. This alias is only for
# the local link check, not a change to the retained IMU object or MPLAB setup.
& $avrCompiler -mmcu=atmega328pb @objects "$firmwareRoot/atmega/lib_i2c_imu.a" `
    "-Wl,--gc-sections,-Map=$map,--undefined=printf,--defsym=_printf_cdopuxX=printf" -o $elf
Assert-Exit 'AVR compatibility link'
$mapText = [IO.File]::ReadAllText($map)
if ($mapText -match 'lib_i2c_imu\.a\(i2c\.o\)') { throw 'Old I2C object still linked.' }
if ($mapText -notmatch 'lib_i2c_imu\.a\(imu\.o\)') { throw 'Original IMU object missing.' }
$symbols = & (Join-Path $AvrBin 'avr-nm.exe') --defined-only $elf
Assert-Exit 'AVR symbol inspection'
foreach ($symbol in @('i2c_init', 'i2c_start', 'i2c_read_burst', 'IMU_init', 'IMU_getAll')) {
    if (@($symbols | Where-Object { $_ -match "\sT\s+$symbol`$" }).Count -ne 1) {
        throw "Expected exactly one $symbol definition."
    }
}
& (Join-Path $AvrBin 'avr-size.exe') $elf
Assert-Exit 'AVR size report'
Write-Output 'PASS: LiZheng I2C source replaces old i2c.o; original imu.o, sensor calls and UART retained.'
Write-Output 'Native MPLAB XC8 and board verification are still pending.'