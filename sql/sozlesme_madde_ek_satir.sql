-- ARAÇ SÖZLEŞMESİ — MADDE 03 ve MADDE 04'e serbest satır eklenebilsin.
--
-- Kalıp cümle (kira günü / fatura zamanı + ödeme süresi) olduğu gibi kalır;
-- bu sütunlar o cümlenin ALTINA basılan ek paragrafları tutar.
--
-- SÜTUN ADLARINDA MADDE NUMARASI YOK (madde3_… demedik): araya madde
-- eklenince numaralar kayıyor, sütun adı yanlış maddeyi gösterir hale
-- gelirdi. Ad içeriğe göre: bedel / fatura.
alter table public.sozlesmeler
  add column if not exists bedel_ek_satirlar jsonb not null default '[]'::jsonb,
  add column if not exists fatura_ek_satirlar jsonb not null default '[]'::jsonb;

comment on column public.sozlesmeler.bedel_ek_satirlar is
  'Araç sözleşmesi, işin bedeli maddesi: kalıp cümlenin altına basılan serbest paragraflar (string dizisi).';
comment on column public.sozlesmeler.fatura_ek_satirlar is
  'Araç sözleşmesi, faturalandırma maddesi: kalıp cümlelerin altına basılan serbest paragraflar (string dizisi).';
