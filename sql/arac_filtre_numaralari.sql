-- ORİJİNAL FİLTRE NUMARALARI — YALNIZ MOTOR SEVİYESİ, YALNIZ DOĞRULANANLAR
--
-- Neden bu kadar az: filtre numarası motor koduna VE kasa/donanıma bağlı. Araştırmada
-- iki somut yanlış yakalandı:
--   • Dacia Duster için en çok listelenen yağ filtresi 152089599R, 1.5 dCi DİZEL K9K
--     motora ait. Bizim Duster'lar H4D BENZİNLİ — numara yanlış olurdu.
--   • Mercedes OM651'de A6511800009 numarası eskimiş, güncel numara A6511800109.
--
-- Bu yüzden yalnız MOTORA bağlı filtreler (yağ, yakıt) yazıldı; hava ve polen filtresi
-- kasaya göre değiştiği için (Transit ile Transit Custom farklı) BOŞ BIRAKILDI.
-- Değerlerin içinde "şasiden teyit" notu duruyor: numarayı parçacıya götüren kişi
-- bunun doğrulanması gereken bir numara olduğunu görsün.
--
-- Tekrar çalıştırılabilir: aynı adlı satır zaten varsa o satır eklenmez.

create temporary table _filtre (plaka text, ad text, deger text);
insert into _filtre values
  -- Ford Transit 2.0 EcoBlue (2023). Orijinal Ford servis kiti içeriğinden.
  ('60 AEY 683', 'Yağ filtresi',   '2007929 (Ford orijinal, 2.0 EcoBlue — şasiden teyit edin)'),
  ('60 AEY 683', 'Yakıt filtresi', '2005485 (Ford orijinal, 2.0 EcoBlue — şasiden teyit edin)'),
  ('60 AFA 401', 'Yağ filtresi',   '2007929 (Ford orijinal, 2.0 EcoBlue — şasiden teyit edin)'),
  ('60 AFA 401', 'Yakıt filtresi', '2005485 (Ford orijinal, 2.0 EcoBlue — şasiden teyit edin)'),
  -- Mercedes OM651. A6511800009 eskimiş, güncel numara bu.
  ('06 BC 0679', 'Yağ filtresi',   'A6511800109 (OM651 orijinal; eski no A6511800009)'),
  ('35 GA 8108', 'Yağ filtresi',   'A6511800109 (OM651 orijinal; eski no A6511800009)');

update araclar a set bakim_elemanlari =
  coalesce(a.bakim_elemanlari, '[]'::jsonb) || y.ekler
from (
  select f.plaka,
         jsonb_agg(jsonb_build_object('ad', f.ad, 'deger', f.deger) order by f.ad) as ekler
  from _filtre f
  join araclar a2 on a2.plaka = f.plaka
  where not exists (
    select 1 from jsonb_array_elements(coalesce(a2.bakim_elemanlari, '[]'::jsonb)) e
    where lower(e->>'ad') = lower(f.ad)
  )
  group by f.plaka
) y
where a.plaka = y.plaka;

select plaka, jsonb_array_length(bakim_elemanlari) as eleman_sayisi
  from araclar
 where plaka in ('60 AEY 683','60 AFA 401','06 BC 0679','35 GA 8108')
 order by plaka;
