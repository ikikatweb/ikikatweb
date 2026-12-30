# SUPABASE SAGLIK NOBETCISINI KUR - Windows Gorev Zamanlayici.
#
# BU DOSYA SADECE ASCII. Turkce harf, uzun tire (U+2014) vb. YAZMAYIN.
# Sebep: dosya BOM'suz UTF-8 kaydediliyor, PowerShell 5.1 BOM yoksa ANSI sanip
# okuyor; UTF-8 baytlari bozulunca dizgi icindeki tirnak satiri kesiyor.
#
# NEDEN AYRI BETIK: S4U gorevi (oturum acilmadan calisan gorev) kaydetmek YONETICI
# yetkisi istiyor. Yonetici olarak acilmis bir PowerShell'de tek satirla:
#
#   powershell -ExecutionPolicy Bypass -File C:\ikikatweb\scripts\supabase-saglik-gorev-kur.ps1
#
# NE KURAR: 15 dakikada bir, dakikanin 45. SANIYESINDE donen "Supabase Saglik" gorevi.
# PostgREST, Auth, Storage ve ikikat.net yoklanir; Supabase metrik ucundan 4xx/5xx
# sayaclari okunup bir onceki olcumle farki alinir. Bozulursa yoneticilere telefon
# bildirimi gider (gorev-hata-bildir, ayni ariza icin en cok 6 saatte bir).
#
# NIYE 45. SANIYE: bu makinede Personel Bildirge Sync (cift dakikalar) ve Sigorta
# Teklif Mail (tek dakikalar) 2 dakikada bir, dakikanin :01'inde basliyor; KETSIS
# :30'da. Hepsi :05'ten once bitiyor. 45. saniye bu pencerenin tamamen disi.
#
# NIYE 15 DAKIKA: nobetci ariza ANINDA mudahale etmiyor, HABER veriyor. Bildirim zaten
# 6 saatte bir sinirli; daha sik yoklamak bildirimi hizlandirmaz, yalniz istek uretir.
#
# NIYE OTOMATIK RESTART YOK: 30.12.2026'da "Unhealthy" rozeti soguk baslangictandi ve
# kendiliginden gecti; o sirada restart atmak isi uzatirdi. Ayrica .env.local'daki
# erisim jetonunda project_admin izni yok (API 403 veriyor) ve kendi kendine restart
# atan bir nobetci ariza surerse donguye girer. Restart insan karari.

$ErrorActionPreference = 'Stop'

$kimlik = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if (-not $kimlik.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Host "Bu betik YONETICI olarak calistirilmali." -ForegroundColor Red
  Write-Host "Baslat > PowerShell > sag tik > 'Yonetici olarak calistir', sonra:"
  Write-Host "  powershell -ExecutionPolicy Bypass -File C:\ikikatweb\scripts\supabase-saglik-gorev-kur.ps1"
  exit 1
}

$vbs = Join-Path $PSScriptRoot 'supabase-saglik-gizli.vbs'
if (-not (Test-Path $vbs)) { throw "Bulunamadi: $vbs" }

$eylem = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument "`"$vbs`""
$tetik = New-ScheduledTaskTrigger -Once -At '00:00:45' -RepetitionInterval (New-TimeSpan -Minutes 15)
$asil  = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType S4U -RunLevel Limited
$ayar  = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew `
          -ExecutionTimeLimit (New-TimeSpan -Minutes 5) -StartWhenAvailable

Register-ScheduledTask -TaskName 'Supabase Saglik' -Action $eylem -Trigger $tetik `
  -Principal $asil -Settings $ayar -Force `
  -Description 'PostgREST, Auth, Storage ve ikikat.net yoklanir; 4xx/5xx sayaclarinin farki alinir. Bozulursa yoneticilere bildirim gider. Restart ATMAZ.' | Out-Null

$g = Get-ScheduledTask -TaskName 'Supabase Saglik'
Write-Host "KURULDU: $($g.TaskName) | $($g.Principal.UserId) | LogonType=$($g.Principal.LogonType) | State=$($g.State)" -ForegroundColor Green
$g.Triggers | ForEach-Object { Write-Host "  baslangic=$($_.StartBoundary)  tekrar=$($_.Repetition.Interval)" }
Write-Host "Hemen denemek icin: Start-ScheduledTask -TaskName 'Supabase Saglik'"
Write-Host "Sonuc: logs\supabase-saglik.log"

$sb = ($g.Triggers | Select-Object -First 1).StartBoundary
if ($sb -match 'T\d{2}:\d{2}:45') { Write-Host "Baslangic saniyesi 45 - mail gorevleriyle cakismiyor." -ForegroundColor Green }
else { Write-Host "DIKKAT: baslangic saniyesi 45 DEGIL ($sb) - mail gorevleriyle cakisabilir." -ForegroundColor Red }
