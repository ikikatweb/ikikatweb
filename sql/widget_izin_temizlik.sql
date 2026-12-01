-- ANA EKRAN WIDGET LISTELERINI IZINLE UYUMLU HALE GETIR (01.12.2026)
--
-- Widget gorunurlugu artik izin de istiyor (lib/permissions.ts -> WIDGET_MODULLERI),
-- yani izni olmayan kutu cizilmiyor. Kullanici kayitlarindaki dashboard_widgets
-- listelerinde ise o kutular hala duruyordu: islevsiz, ama Kullanicilar ekranindaki
-- kutucuk isaretli gorunuyor ve "bu kisi bunu goruyor" yanilgisi veriyor.
-- Bu betik yalnizca LISTEYI temizler; izinlere ve veriye dokunmaz.
--
-- GUVENLIK KILIDI: kisitli/santiye admini kullanicida BOS liste "hic widget yok"
-- anlamina geliyor (app/dashboard/page.tsx). Bu yuzden temizlik sonucu liste bos
-- kalacaksa o kullaniciya DOKUNULMAZ — yanlislikla ana ekrani bosaltmayalim.

create temp table widget_modul(widget text, moduller text[]);
insert into widget_modul values
  ('yiufe',             array[]::text[]),            -- izin gerekmez
  ('kasa_ozet',         array['kasa-defteri']),
  ('icra_ozet',         array['icra']),
  ('odeme_emri',        array['icra']),
  ('sigorta_muayene',   array['araclar-sigorta-muayene','araclar-acente-takip']),
  ('yaklasan_bakim',    array['arac-bakim','arac-bakim-arac-listesi']),
  ('depo_yakit',        array['yakit']),
  ('son_yakit',         array['yakit']),
  ('eksik_evrak',       array['yazismalar-giden-evrak']),
  ('santiye_defteri',   array['santiye-defteri']),
  ('bordro_ozet',       array['bordro-takibi','iscilik-takibi']),
  ('eksik_veri_girisi', array['iscilik-takibi','bordro-takibi']),
  ('arvento',           array['araclar-arvento-raporu']);

-- Once ONCESI kaydedilir (geri almak gerekirse elde dursun).
create temp table oncesi as
select id, ad_soyad, dashboard_widgets
  from public.kullanicilar
 where aktif is true and rol <> 'yonetici' and dashboard_widgets is not null;

-- Kalacak kutular: modul gerekmeyenler + kullanicinin izninin oldugu moduller.
create temp table yenisi as
select o.id, o.ad_soyad, o.dashboard_widgets as eski,
       array(
         select w
           from unnest(o.dashboard_widgets) w
          where not exists (select 1 from widget_modul m where m.widget = w)
             or cardinality((select m.moduller from widget_modul m where m.widget = w)) = 0
             or exists (
                  select 1
                    from widget_modul m,
                         unnest(m.moduller) mod
                   where m.widget = w
                     and ( (k.izinler -> mod ->> 'goruntule') = 'true'
                        or (k.izinler -> mod ->> 'ekle')      = 'true'
                        or (k.izinler -> mod ->> 'duzenle')   = 'true'
                        or (k.izinler -> mod ->> 'sil')       = 'true' ) )
       ) as yeni
  from oncesi o
  join public.kullanicilar k on k.id = o.id;

update public.kullanicilar k
   set dashboard_widgets = y.yeni
  from yenisi y
 where k.id = y.id
   and y.yeni <> y.eski
   and cardinality(y.yeni) > 0;      -- bos kalacaksa dokunma

select ad_soyad,
       array_to_string(eski, ', ') as eski_liste,
       array_to_string(yeni, ', ') as yeni_liste,
       array_to_string(array(select e from unnest(eski) e
                              where not e = any(yeni)), ', ') as cikarilan,
       case when cardinality(yeni) = 0 then 'DOKUNULMADI (bos kalirdi)'
            when yeni <> eski then 'guncellendi' else 'degisiklik yok' end as durum
  from yenisi
 where yeni <> eski
 order by ad_soyad;
