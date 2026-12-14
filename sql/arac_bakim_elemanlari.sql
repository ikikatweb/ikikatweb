-- GEÇERSİZ — 14.12.2026'da aynı gün yerini sql/arac_bakim_elemanlari_liste.sql aldı.
-- Sabit beş kolon araç çeşidine yetmedi; veri jsonb listeye taşındı. Buradaki beş
-- kolon artık okunmuyor; düşürmek için sql/arac_bakim_elemanlari_kolon_dusur.sql.
--
-- ARACIN ÖNERİLEN BAKIM ELEMANLARI
--
-- Araç kartında (Araç Düzenle > Bakım) bir kez yazılır, bakım kaydı açılırken
-- "Önerilen Bakım Elemanları" olarak kullanıcıya gösterilir. Amaç, her bakımda
-- hangi filtrenin takılacağını yeniden aratmamak.
--
-- Hepsi SERBEST METİN: parça numarası markaya göre biçim değiştiriyor
-- (Mann C 30 850, Ford 1727201, Donaldson P77-9409). Sayıya çevirmek ya da
-- biçim dayatmak kaydı engeller; olduğu gibi saklanır.

alter table araclar
  add column if not exists hava_filtresi    text,
  add column if not exists yag_filtresi     text,
  add column if not exists yakit_filtresi   text,
  add column if not exists polen_filtresi   text,
  add column if not exists yag_marka_model  text;

comment on column araclar.hava_filtresi   is 'Önerilen hava filtresi parça numarası (serbest metin)';
comment on column araclar.yag_filtresi    is 'Önerilen yağ filtresi parça numarası (serbest metin)';
comment on column araclar.yakit_filtresi  is 'Önerilen yakıt filtresi parça numarası (serbest metin)';
comment on column araclar.polen_filtresi  is 'Önerilen polen filtresi parça numarası (serbest metin)';
comment on column araclar.yag_marka_model is 'Önerilen motor yağı marka ve modeli, örn. Shell Rimula R4 15W-40';

select column_name, data_type from information_schema.columns
 where table_name = 'araclar'
   and column_name in ('hava_filtresi','yag_filtresi','yakit_filtresi','polen_filtresi','yag_marka_model')
 order by column_name;
