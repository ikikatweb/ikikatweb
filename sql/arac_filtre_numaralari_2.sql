-- DOĞRULANAN FİLTRE NUMARALARI — İKİNCİ TUR (şasi ile varyant kesinleştirildikten sonra)
--
-- Şasi çözümlemesi:
--   VF1HJD20... -> Duster II, H4D benzinli. Hava filtresi Renault Mais orijinal
--                  165467674R, birden çok satıcıda 1.0 TCe için listeleniyor.
--   NMB964231... -> Arocs, OM471. Yağ filtresi A4721800109; Hengst E510H07D129'un
--                  OE referansı olarak ve çok sayıda tedarikçide aynı numara.
--
-- YİNE BOŞ BIRAKILANLAR ve nedeni:
--   • Duster polen filtresi: 272775374R ile 8201370532 birbiriyle çelişiyor, biri
--     2010-2018 kasa için listeleniyor. Bizimkiler 2021/2022 Duster II.
--   • Arocs hava ve yakıt filtresi: aradığım numaralar hiçbir kaynakta çıkmadı,
--     çıkan A0040946804 ise tek kaynakta.
--
-- Tekrar çalıştırılabilir.

create temporary table _filtre2 (plaka text, ad text, deger text);
insert into _filtre2 values
  ('60 ACN 701', 'Hava filtresi', '165467674R (Renault Mais orijinal, 1.0 TCe)'),
  ('60 ACN 715', 'Hava filtresi', '165467674R (Renault Mais orijinal, 1.0 TCe)'),
  ('60 ADR 790', 'Hava filtresi', '165467674R (Renault Mais orijinal, 1.0 TCe)'),
  ('60 AHS 837', 'Hava filtresi', '165467674R (Renault Mais orijinal, 1.0 TCe)'),
  ('60 BP 842', 'Yağ filtresi', 'A4721800109 (OM471 orijinal; Hengst E510H07D129)'),
  ('60 BP 843', 'Yağ filtresi', 'A4721800109 (OM471 orijinal; Hengst E510H07D129)'),
  ('60 BP 844', 'Yağ filtresi', 'A4721800109 (OM471 orijinal; Hengst E510H07D129)'),
  ('60 BP 933', 'Yağ filtresi', 'A4721800109 (OM471 orijinal; Hengst E510H07D129)'),
  ('60 BP 934', 'Yağ filtresi', 'A4721800109 (OM471 orijinal; Hengst E510H07D129)');

update araclar a set bakim_elemanlari =
  coalesce(a.bakim_elemanlari, '[]'::jsonb) || y.ekler
from (
  select f.plaka,
         jsonb_agg(jsonb_build_object('ad', f.ad, 'deger', f.deger) order by f.ad) as ekler
  from _filtre2 f
  join araclar a2 on a2.plaka = f.plaka
  where not exists (
    select 1 from jsonb_array_elements(coalesce(a2.bakim_elemanlari, '[]'::jsonb)) e
    where lower(e->>'ad') = lower(f.ad)
  )
  group by f.plaka
) y
where a.plaka = y.plaka;

select count(*) filter (where jsonb_array_length(coalesce(bakim_elemanlari,'[]'::jsonb)) > 0) as elemani_olan,
       sum(jsonb_array_length(coalesce(bakim_elemanlari,'[]'::jsonb))) as toplam_eleman
  from araclar where tip='ozmal' and coalesce(durum,'aktif')='aktif';
