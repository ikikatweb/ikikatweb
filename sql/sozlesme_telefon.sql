-- FİRMA TELEFONU — sözleşme taraflarının iletişim numarası.
--
-- İki ayrı tabloya ekleniyor çünkü sözleşmenin iki tarafı iki ayrı yerde
-- duruyor: kiralayan bizim firmalarımız (public.firmalar), kiraya veren ise
-- sözleşme defteri (public.sozlesme_taraflar). Gerekçesi:
-- sql/sozlesme_taraf_ve_numara.sql.
--
-- BELGEYE BASILMIYOR: örnek sözleşmede (06 FIP 699) telefon geçmiyor, taraf
-- bloğunda yalnız unvan, VKN-V.D. ve adres var. Numara panelde tutuluyor;
-- metne eklenmesi istenirse MADDE 01'e tek satır olarak girer.
alter table public.firmalar add column if not exists telefon text;
comment on column public.firmalar.telefon is
  'Firma iletişim telefonu — sözleşme ekranından da girilebilir, belgeye basılmaz';

alter table public.sozlesme_taraflar add column if not exists telefon text;
comment on column public.sozlesme_taraflar.telefon is
  'Kiraya veren/alt yüklenici iletişim telefonu — belgeye basılmaz';
