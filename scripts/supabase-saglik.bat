@echo off
REM SUPABASE SAGLIK NOBETCISI - 15 dakikada bir dort ucu yoklar.
REM
REM Log BURADA SIFIRLANMAZ (diger gorevlerden farki): nobetcinin isi gecmisi tutmak.
REM Arizanin ne zaman basladigini ve ne kadar surdugunu ancak birikmis log soyler.
REM Dosyayi .mjs kendisi aciyor (UTF-8 BOM ile) ve son 2000 satirda tutuyor.
cd /d "%~dp0.."
if not exist logs mkdir logs
node scripts\supabase-saglik.mjs >> logs\supabase-saglik-cikti.log 2>&1
set KOD=%ERRORLEVEL%
if not "%KOD%"=="0" node scripts\gorev-hata-bildir.mjs "Supabase Saglik" %KOD% "logs\supabase-saglik.log"
exit /b %KOD%
