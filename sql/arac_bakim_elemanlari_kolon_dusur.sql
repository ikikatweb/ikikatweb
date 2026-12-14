-- ÖNERİLEN BAKIM ELEMANLARI — ARTIK KULLANILMAYAN BEŞ KOLONU DÜŞÜR
--
-- sql/arac_bakim_elemanlari_liste.sql ile veri jsonb listeye taşındı. Bu beş kolon
-- 14.12.2026'da eklenmişti, hiç veri girilmedi (0 satır) ve kod artık okumuyor.
--
-- YIKICI: scripts/sql-calistir.mjs bunu --zorla olmadan çalıştırmaz. Çalıştırmadan
-- önce liste dosyasının çalıştığından ve bakim_elemanlari'nın dolduğundan emin olun.

alter table araclar
  drop column if exists hava_filtresi,
  drop column if exists yag_filtresi,
  drop column if exists yakit_filtresi,
  drop column if exists polen_filtresi,
  drop column if exists yag_marka_model;


select string_agg(column_name, ', ') as kalan_kolonlar
  from information_schema.columns
 where table_name = 'araclar'
   and column_name in ('hava_filtresi','yag_filtresi','yakit_filtresi','polen_filtresi','yag_marka_model');
