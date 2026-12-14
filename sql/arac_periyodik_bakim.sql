-- PERİYODİK BAKIM GEREKİR / GEREKMEZ
--
-- Dorse, römork, tanker kasa gibi araçlarda periyodik bakım kavramı yok; bunlar
-- bakım listelerinde sürekli "bakım bilgisi yok" diye duruyordu. Araç kartında
-- açık bir seçim yapılıyor, gerekmez denilen araç bakım listelerine hiç girmiyor.
--
-- NULL = HENÜZ SEÇİLMEDİ. Listelerde yalnız AÇIKÇA false olanlar gizleniyor:
-- forma uğramadan (SQL/içe aktarma) eklenen bir araç, alanı boş diye sessizce
-- bakım takibinden düşmesin.
--
-- Mevcut araçların hepsi bugün listelerde görünüyor; davranış değişmesin diye
-- true ile dolduruluyor. Gerekmeyenleri kullanıcı tek tek işaretleyecek.

alter table araclar add column if not exists periyodik_bakim boolean;

comment on column araclar.periyodik_bakim is
  'Periyodik bakım gerekir mi? true=gerekir (aralık ve elemanlar girilir), '
  'false=gerekmez (Araç Bakım > Araç Listesi ve Bakım Elemanları sayfalarında '
  'görünmez), null=henüz seçilmedi (gerekir gibi davranılır). sql/arac_periyodik_bakim.sql';

update araclar set periyodik_bakim = true where periyodik_bakim is null;

select coalesce(periyodik_bakim::text,'secilmedi') as durum, count(*)
  from araclar group by 1 order by 1;
