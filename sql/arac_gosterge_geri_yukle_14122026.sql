-- 14.12.2026 — BEŞ ARACIN GÖSTERGESİNİ GERİ YÜKLE
--
-- NE OLDU: kalibrasyon script'i, doldurulmamış bir okuma listesiyle çalıştırıldı.
-- Satırlar "60 AFA 401 =" biçimindeydi, değer kısmı boştu. Ayrıştırıcının "son sayı
-- değerdir" kuralı plakanın son hanesini DEĞER sandı (plaka "60 AFA", değer 401).
-- Beş aracın göstergesi plakasının son hanesine düştü, arvento_fark da buna göre
-- eksi yazıldı. Script 14.12.2026 13:16:48 UTC'de yazmış.
--
-- DEĞERLER: C:\ikikatweb-yedek\db\ikikatweb-yedek-2026-12-12_12-00.json.enc
-- yedeğinden birebir alındı (hasardan iki gün önce).
--
-- Ayrıştırıcı düzeltildi (scripts/arvento-gosterge-kalibre.ts): "=" işaretinin sağı
-- boşsa satır artık hata sayılıyor, araca yazılamıyor.

update araclar set guncel_gosterge = 60235,  son_okuma_deger = null, son_okuma_tarihi = null, son_okuma_ad = null, arvento_fark = null, arvento_fark_tarihi = null where plaka = '06 FF 3260';
update araclar set guncel_gosterge = 105479, son_okuma_deger = null, son_okuma_tarihi = null, son_okuma_ad = null, arvento_fark = null, arvento_fark_tarihi = null where plaka = '60 ADR 790';
update araclar set guncel_gosterge = 247800, son_okuma_deger = null, son_okuma_tarihi = null, son_okuma_ad = null, arvento_fark = null, arvento_fark_tarihi = null where plaka = '35 GA 8108';
update araclar set guncel_gosterge = 82783,  son_okuma_deger = null, son_okuma_tarihi = null, son_okuma_ad = null, arvento_fark = null, arvento_fark_tarihi = null where plaka = '60 AFA 401';

-- 60 AHS 837'de 29.11.2026'da Asım AYKUT'un yazdığı gerçek bir okuma vardı; o da geri konuyor.
update araclar set guncel_gosterge = 87842, son_okuma_deger = 87842,
       son_okuma_tarihi = '2026-11-29T09:23:42.329226+00:00', son_okuma_ad = 'Asım AYKUT',
       arvento_fark = null, arvento_fark_tarihi = null
 where plaka = '60 AHS 837';

select plaka, guncel_gosterge, son_okuma_deger, son_okuma_tarihi::text, son_okuma_ad, arvento_fark
  from araclar
 where plaka in ('06 FF 3260','60 ADR 790','35 GA 8108','60 AFA 401','60 AHS 837')
 order by plaka;
