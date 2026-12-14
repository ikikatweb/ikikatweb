-- GLK 220 hava filtresi. Şasi WDC204984 = X204 kasa; kaynaklar bu numarayı birebir
-- X204 GLK için veriyor, Mann çapraz referansı C 35 005.
-- SPRINTER'A YAZILMADI: motor aynı (OM651) ama 906 kasanın hava kutusu farklı,
-- hiçbir kaynak Sprinter uyumu göstermedi.
update araclar set bakim_elemanlari = coalesce(bakim_elemanlari,'[]'::jsonb)
  || jsonb_build_array(jsonb_build_object(
       'ad','Hava filtresi','deger','A6510940104 (OM651 / X204 orijinal; Mann C 35 005)'))
where plaka = '06 BC 0679'
  and not exists (select 1 from jsonb_array_elements(coalesce(bakim_elemanlari,'[]'::jsonb)) e
                  where lower(e->>'ad') = 'hava filtresi');
select plaka, jsonb_array_length(bakim_elemanlari) n from araclar where plaka='06 BC 0679';
