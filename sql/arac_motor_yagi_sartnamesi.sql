-- ÖNERİLEN MOTOR YAĞI — ÜRETİCİ ŞARTNAMESİ
--
-- Kaynak: üreticilerin kendi şartname adları (MB 228.51/229.52, Ford WSS-M2C950-A,
-- Renault RN17/RN0720, GM dexos1 Gen2, VW 504.00, Cat ECF) ve o onayı taşıdığı
-- ürün föyünde yazan örnek ürünler. Araçların MOTOR NUMARASI motor ailesini verdiği
-- için eşleştirme tahminle değil motor koduyla yapıldı (OM471, OM651, OM642, H4D,
-- K9K, B14NET).
--
-- YAZILMAYANLAR: motor ailesi ya da şartname adı doğrulanamayan araçlar BOŞ BIRAKILDI.
-- Uydurma bir yağ adı yazmak, yanlış parça numarası yazmaktan farksız.
--
-- Tekrar çalıştırılabilir: "Motor yağı" satırı zaten varsa araç atlanır.

create temporary table _yag (plaka text primary key, deger text);
insert into _yag values
  -- Mercedes Arocs — OM 471. FE1 nesli 228.61 ister; motor plakasından doğrulanmalı.
  ('60 BP 842', 'MB 228.51 onaylı 5W-30 (ör. Mobil Delvac XHP Ultra LE 5W-30) — motor OM 471 FE1 ise MB 228.61'),
  ('60 BP 843', 'MB 228.51 onaylı 5W-30 (ör. Mobil Delvac XHP Ultra LE 5W-30) — motor OM 471 FE1 ise MB 228.61'),
  ('60 BP 844', 'MB 228.51 onaylı 5W-30 (ör. Mobil Delvac XHP Ultra LE 5W-30) — motor OM 471 FE1 ise MB 228.61'),
  ('60 BP 933', 'MB 228.51 onaylı 5W-30 (ör. Mobil Delvac XHP Ultra LE 5W-30) — motor OM 471 FE1 ise MB 228.61'),
  ('60 BP 934', 'MB 228.51 onaylı 5W-30 (ör. Mobil Delvac XHP Ultra LE 5W-30) — motor OM 471 FE1 ise MB 228.61'),
  -- Mercedes binek/kamyonet — OM 651 ve OM 642. 229.52, 229.51'i de kapsıyor.
  ('06 BC 0679', 'MB 229.52 onaylı 5W-30 (229.51''i de kapsar, ör. Mobil Super 3000 XE1 5W-30)'),
  ('35 GA 8108', 'MB 229.52 onaylı 5W-30 (229.51''i de kapsar, ör. Mobil Super 3000 XE1 5W-30)'),
  ('60 HN 887',  'MB 229.52 onaylı 5W-30 (ör. Mobil Super 3000 XE1 5W-30)'),
  -- Ford Transit 2.0 EcoBlue — şartname 0W-30, 5W-30 DEĞİL.
  ('60 AEY 683', 'Ford WSS-M2C950-A onaylı 0W-30 (ör. Mobil Super 3000 Formula F 0W-30)'),
  ('60 AFA 401', 'Ford WSS-M2C950-A onaylı 0W-30 (ör. Mobil Super 3000 Formula F 0W-30)'),
  -- Ford Cargo 1838 (2011, Euro V) — Ford Otosan şartnamesi.
  ('34 GF 3763', 'Ford WSS-M2C944-A onaylı 10W-40 (Cargo Euro V; ör. Opet Fuchs FMY Formula LD 10W-40)'),
  -- Dacia Duster — H4D 1.0 TCe. Renault''un kendi yağ kataloğundaki ürün.
  ('60 ACN 701', 'RN17 onaylı 5W-30 (Renault kataloğu: Castrol GTX RN-SPEC 5W-30 RN17)'),
  ('60 ACN 715', 'RN17 onaylı 5W-30 (Renault kataloğu: Castrol GTX RN-SPEC 5W-30 RN17)'),
  ('60 ADR 790', 'RN17 onaylı 5W-30 (Renault kataloğu: Castrol GTX RN-SPEC 5W-30 RN17)'),
  ('60 AHS 837', 'RN17 onaylı 5W-30 (Renault kataloğu: Castrol GTX RN-SPEC 5W-30 RN17)'),
  -- Renault Fluence — K9K 1.5 dCi, DPF''li.
  ('60 HN 450',  'RN0720 onaylı 5W-30 (DPF''li 1.5 dCi; ör. Motul Specific 0720 5W-30)'),
  -- Opel Astra — motor kodu B14NET, dexos1 Gen2 listesinde birebir geçiyor.
  ('60 AHH 726', 'dexos1 Gen2 onaylı 5W-30 (ör. Liqui Moly Special Tec DX1 5W-30)'),
  -- Skoda — Škoda''nın kendi şartname sayfası: tüm benzinli motorlarda VW 504.00.
  ('06 FF 3260', 'VW 504.00 onaylı yağ (Škoda: tüm benzinli motorlar; orijinal Longlife III FE 0W-30)'),
  -- Caterpillar — emisyon sonrası işlem yok (1974/1987/1995), Cat ECF-2 sınıfı yeterli.
  ('06-00-10-1096', 'Cat DEO 15W-40 (Cat ECF-2, API CI-4/CH-4) — viskoziteyi ortam sıcaklığına göre makine kılavuzundan doğrulayın'),
  ('60-04-07-008',  'Cat DEO 15W-40 (Cat ECF-2, API CI-4/CH-4) — viskoziteyi ortam sıcaklığına göre makine kılavuzundan doğrulayın'),
  ('61-00-16-0054', 'Cat DEO 15W-40 (Cat ECF-2, API CI-4/CH-4) — viskoziteyi ortam sıcaklığına göre makine kılavuzundan doğrulayın'),
  -- Hidromek — Isuzu 4HK1 / 6HK1 motorlar (motor numarasından).
  ('34-00-24-2834', 'API CJ-4 / CK-4 sınıfı 15W-40 (Isuzu 4HK1) — viskoziteyi makine kılavuzundan doğrulayın'),
  ('34-00-24-5563', 'API CJ-4 / CK-4 sınıfı 15W-40 (Isuzu 4HK1) — viskoziteyi makine kılavuzundan doğrulayın'),
  ('60-00-10-0011', 'API CJ-4 / CK-4 sınıfı 15W-40 (Isuzu 6HK1) — viskoziteyi makine kılavuzundan doğrulayın');

update araclar a set bakim_elemanlari =
  coalesce(a.bakim_elemanlari, '[]'::jsonb)
  || jsonb_build_array(jsonb_build_object('ad', 'Motor yağı', 'deger', y.deger))
from _yag y
where a.plaka = y.plaka
  and not exists (
    select 1 from jsonb_array_elements(coalesce(a.bakim_elemanlari, '[]'::jsonb)) e
    where lower(e->>'ad') like '%motor ya%'
  );

select count(*) filter (where bakim_elemanlari::text ilike '%Motor ya%') as yagi_yazilan,
       count(*) as toplam_ozmal
  from araclar where tip = 'ozmal' and coalesce(durum,'aktif') = 'aktif';
