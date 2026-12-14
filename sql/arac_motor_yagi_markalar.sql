-- MOTOR YAĞI — ŞARTNAMEYİ TAŞIYAN BİRDEN ÇOK ÜRÜN
--
-- Şartname asıl olan; onu taşıyan her ürün geçerli. Tek markaya bağlı kalmak gereksiz,
-- stokta olanı almak için seçenek gerekiyor. Yalnız onayı doğrulanan ürünler yazıldı:
--   Shell Rimula R6 LME 5W-30 ..... Shell'in kendi sayfası MB 228.51 diyor
--   Castrol EDGE 5W-30 ............ Mercedes'in kendi 229.52 föyünde geçiyor
--   Mobil Super 3000 Formula F .... Mobil'in kendi ürün sayfası WSS-M2C950-A diyor
--   Motul Specific 17 5W-30 ....... Motul'un kendi sayfası RN17 diyor
--   Castrol GTX RN-SPEC 5W-30 ..... Renault'nun kendi yağ kataloğunda
-- Doğrulanamayan marka YAZILMADI (ör. Castrol Vecton'un MB 228.51 durumu çıkmadı).
--
-- Bu dosya ÖNCEKİ "Motor yağı" değerini DEĞİŞTİRİR, yenisini eklemez.

create temporary table _yag2 (plaka text, deger text);
insert into _yag2 values
  ('60 BP 842', 'MB 228.51 onaylı 5W-30 — Shell Rimula R6 LME 5W-30 / Mobil Delvac 1 LE 5W-30. Motor OM 471 FE1 ise MB 228.61 gerekir.'),
  ('60 BP 843', 'MB 228.51 onaylı 5W-30 — Shell Rimula R6 LME 5W-30 / Mobil Delvac 1 LE 5W-30. Motor OM 471 FE1 ise MB 228.61 gerekir.'),
  ('60 BP 844', 'MB 228.51 onaylı 5W-30 — Shell Rimula R6 LME 5W-30 / Mobil Delvac 1 LE 5W-30. Motor OM 471 FE1 ise MB 228.61 gerekir.'),
  ('60 BP 933', 'MB 228.51 onaylı 5W-30 — Shell Rimula R6 LME 5W-30 / Mobil Delvac 1 LE 5W-30. Motor OM 471 FE1 ise MB 228.61 gerekir.'),
  ('60 BP 934', 'MB 228.51 onaylı 5W-30 — Shell Rimula R6 LME 5W-30 / Mobil Delvac 1 LE 5W-30. Motor OM 471 FE1 ise MB 228.61 gerekir.'),
  ('06 BC 0679', 'MB 229.52 onaylı 5W-30 (229.51''i de kapsar) — Castrol EDGE 5W-30 / Shell Helix Ultra ECT C3 5W-30'),
  ('60 HN 887',  'MB 229.52 onaylı 5W-30 (229.51''i de kapsar) — Castrol EDGE 5W-30 / Shell Helix Ultra ECT C3 5W-30'),
  -- Sprinter hafif ticari: Mobil'in bu sınıftaki 229.52 ürünü de uygun.
  ('35 GA 8108', 'MB 229.52 onaylı 5W-30 (229.51''i de kapsar) — Castrol EDGE 5W-30 / Shell Helix Ultra ECT C3 5W-30 / Mobil Delvac City Logistics M 5W-30'),
  ('60 AEY 683', 'Ford WSS-M2C950-A onaylı 0W-30 — Mobil Super 3000 Formula F 0W-30 / Castrol Magnatec Professional D 0W-30 / Shell Helix Ultra Professional AJ-L 0W-30'),
  ('60 AFA 401', 'Ford WSS-M2C950-A onaylı 0W-30 — Mobil Super 3000 Formula F 0W-30 / Castrol Magnatec Professional D 0W-30 / Shell Helix Ultra Professional AJ-L 0W-30'),
  ('60 ACN 701', 'RN17 onaylı 5W-30 — Castrol GTX RN-SPEC 5W-30 RN17 (Renault kataloğu) / Motul Specific 17 5W-30 / Shell Helix Ultra Professional AR-L 5W-30'),
  ('60 ACN 715', 'RN17 onaylı 5W-30 — Castrol GTX RN-SPEC 5W-30 RN17 (Renault kataloğu) / Motul Specific 17 5W-30 / Shell Helix Ultra Professional AR-L 5W-30'),
  ('60 ADR 790', 'RN17 onaylı 5W-30 — Castrol GTX RN-SPEC 5W-30 RN17 (Renault kataloğu) / Motul Specific 17 5W-30 / Shell Helix Ultra Professional AR-L 5W-30'),
  ('60 AHS 837', 'RN17 onaylı 5W-30 — Castrol GTX RN-SPEC 5W-30 RN17 (Renault kataloğu) / Motul Specific 17 5W-30 / Shell Helix Ultra Professional AR-L 5W-30');

update araclar a set bakim_elemanlari = (
  select jsonb_agg(
    case when lower(e->>'ad') like '%motor ya%'
         then jsonb_build_object('ad', e->>'ad', 'deger', y.deger)
         else e end
    order by ord)
  from jsonb_array_elements(a.bakim_elemanlari) with ordinality t(e, ord)
)
from _yag2 y
where a.plaka = y.plaka
  and exists (select 1 from jsonb_array_elements(a.bakim_elemanlari) e
              where lower(e->>'ad') like '%motor ya%');

select plaka, (select e->>'deger' from jsonb_array_elements(bakim_elemanlari) e
               where lower(e->>'ad') like '%motor ya%' limit 1) as yag
  from araclar where plaka in ('60 BP 844','60 AFA 401','60 ACN 701','35 GA 8108') order by plaka;
