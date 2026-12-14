-- HAVA FİLTRELERİ — doğrulananlar
--
-- Arocs: A0040942404 ile A0040946804 ayrımı önemli. İlki eski Axor/Actros MP2-MP3
-- ailesine ait. Bizim Arocs'lar 2017 ve 2021, yani MP4/MP5 nesli OM471 Euro 6 —
-- doğru numara A0040946804 (Mann C 50 004/1). Mercedes'in kendi kataloğunda da
-- bu numara oval kartuş hava filtresi olarak geçiyor.
--
-- Transit: şasi NM0... yani Ford Otosan üretimi V363. Ford Otosan'ın kendi orijinal
-- numarası MEGK319601AA, 2.0 EcoBlue süngerli hava filtresi. Uyarı: Autodoc'ta aynı
-- motor için üretim varyantına göre (YMF6/YMFS/YMFB) ayrı kodlar görünüyor, o yüzden
-- değerin içinde teyit notu var.

create temporary table _hava (plaka text, deger text);
insert into _hava values
  ('60 BP 842', 'A0040946804 (OM471 Euro 6 / MP4-MP5; Mann C 50 004/1)'),
  ('60 BP 843', 'A0040946804 (OM471 Euro 6 / MP4-MP5; Mann C 50 004/1)'),
  ('60 BP 844', 'A0040946804 (OM471 Euro 6 / MP4-MP5; Mann C 50 004/1)'),
  ('60 BP 933', 'A0040946804 (OM471 Euro 6 / MP4-MP5; Mann C 50 004/1)'),
  ('60 BP 934', 'A0040946804 (OM471 Euro 6 / MP4-MP5; Mann C 50 004/1)'),
  ('60 AEY 683', 'MEGK319601AA (Ford Otosan orijinal, V363 2.0 EcoBlue — şasiden teyit edin)'),
  ('60 AFA 401', 'MEGK319601AA (Ford Otosan orijinal, V363 2.0 EcoBlue — şasiden teyit edin)');

update araclar a set bakim_elemanlari =
  coalesce(a.bakim_elemanlari, '[]'::jsonb)
  || jsonb_build_array(jsonb_build_object('ad', 'Hava filtresi', 'deger', h.deger))
from _hava h
where a.plaka = h.plaka
  and not exists (
    select 1 from jsonb_array_elements(coalesce(a.bakim_elemanlari, '[]'::jsonb)) e
    where lower(e->>'ad') = 'hava filtresi'
  );

select sum(jsonb_array_length(coalesce(bakim_elemanlari,'[]'::jsonb))) as toplam_eleman
  from araclar where tip='ozmal' and coalesce(durum,'aktif')='aktif';
