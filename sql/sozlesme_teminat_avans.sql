-- ARAÇ SÖZLEŞMESİ — teminat ve avans, sözleşme yapılırken girilebilsin.
--
-- İkisi de SEÇİMLİK: boş bırakılırsa belgeye o cümle hiç basılmaz (her
-- sözleşmede teminat/avans olmuyor).
alter table public.sozlesmeler
  add column if not exists teminat_tutari numeric,
  add column if not exists avans_tutari numeric;

comment on column public.sozlesmeler.teminat_tutari is
  'Araç sözleşmesi: kiraya verenin vereceği teminat (TL). Boşsa belgede teminat cümlesi basılmaz.';
comment on column public.sozlesmeler.avans_tutari is
  'Araç sözleşmesi: kiralayanın ödeyeceği, hakedişlerden mahsup edilecek avans (TL). Boşsa basılmaz.';
