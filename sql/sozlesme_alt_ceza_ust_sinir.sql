-- TAŞERONLUK SÖZLEŞMESİ — cezaların üst sınırı (yüzde).
--
-- Neden: günlük ceza + İDARE cezalarının aynen yansıtılması + teminatın gelir
-- kaydı birikerek iş bedelini aşabiliyordu. Üst sınırı olmayan cezai şartı hâkim
-- aşırı görüp kendiliğinden indirebiliyor; sınır yazmak maddeyi ayakta tutuyor.
--
-- Boş bırakılırsa belgeye üst sınır cümlesi hiç basılmaz (eski davranış).
alter table public.sozlesmeler
  add column if not exists ceza_ust_sinir numeric;

comment on column public.sozlesmeler.ceza_ust_sinir is
  'Taşeronluk sözleşmesi: kesilecek cezaların toplam iş bedeline oranla üst sınırı (%). Boşsa cümle basılmaz.';
