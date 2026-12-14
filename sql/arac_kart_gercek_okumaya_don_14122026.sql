-- 14.12.2026 — ARAÇ KARTINI SON GERÇEK OKUMAYA DÖNDÜR (9 araç)
--
-- NEDEN: araclar.guncel_gosterge "son gerçek okuma" demektir; yakıt, bakım, puantaj ve
-- elle giriş onu yazar. scripts/arvento-anlik-sync.mjs de her dakika cihaz sayacından
-- yazıyordu ve kart hep gerçek okumanın ileresinde kalıyordu. Bu yüzden yakıt fişindeki
-- rakam göstergeyi DÜZELTEMİYORDU (60 BP 844'te 26.10.2026 fişindeki 180.518 km hiçbir
-- şeyi düzeltmedi — kart 180.647'ydi ve taban kartın değerine çekiliyordu).
--
-- O yazma kaldırıldı. Kartta kalan cihaz değerleri de gerçek okumaya döndürülüyor;
-- yoksa kart kalıcı olarak yüksek kalır ve puantajdaki "yalnız daha büyük değer yazılır"
-- kuralı yüzünden doğru bir okuma bile kartı düzeltemez.
--
-- SAYI DÜŞÜYOR ama bilgi kaybolmuyor: cihazın ne dediği arvento_gosterge'de duruyor,
-- ekranda görünen gösterge ise son gerçek okuma + Arvento (sapma düzeltmeli) oluyor.

update araclar set guncel_gosterge = 487119, updated_at = now() where plaka = '34 GF 3763';
update araclar set guncel_gosterge =  72525, updated_at = now() where plaka = '60 AEY 683';
update araclar set guncel_gosterge = 396211, updated_at = now() where plaka = '60 BC 866';
update araclar set guncel_gosterge = 265127, updated_at = now() where plaka = '60 BP 164';
update araclar set guncel_gosterge = 177997, updated_at = now() where plaka = '60 BP 842';
update araclar set guncel_gosterge = 175250, updated_at = now() where plaka = '60 BP 843';
update araclar set guncel_gosterge = 180518, updated_at = now() where plaka = '60 BP 844';
update araclar set guncel_gosterge = 121398, updated_at = now() where plaka = '60 BP 933';
update araclar set guncel_gosterge = 121100, updated_at = now() where plaka = '60 BP 934';

select plaka, guncel_gosterge, arvento_gosterge from araclar
 where plaka in ('34 GF 3763','60 AEY 683','60 BC 866','60 BP 164','60 BP 842','60 BP 843','60 BP 844','60 BP 933','60 BP 934')
 order by plaka;
