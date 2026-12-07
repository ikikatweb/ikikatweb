-- SÖZLEŞME · bizim hangi tarafta olduğumuz
--
-- Araç/iş makinesi sözleşmesinde şimdiye kadar HEP kiralayan (aracı kiralayan,
-- bedeli ödeyen) taraftaydık; kalıp da öyle yazılmıştı. Artık kiraya veren
-- taraf da olabiliyoruz. Hangi tarafta olursak olalım BİZİM adımız A) şıkkında,
-- yani belgenin en üstünde duruyor; karşı taraf B) şıkkında.
--
-- Taşeronluk sözleşmesinde böyle bir seçim yok: orada her zaman İŞVERENİZ.
alter table public.sozlesmeler
  add column if not exists bizim_rol text not null default 'kiralayan';

comment on column public.sozlesmeler.bizim_rol is
  'Araç sözleşmesinde bizim tarafımız: kiralayan (aracı kiralayan) | kiraya_veren (aracın sahibi)';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'sozlesmeler_bizim_rol_check') then
    alter table public.sozlesmeler add constraint sozlesmeler_bizim_rol_check
      check (bizim_rol in ('kiralayan', 'kiraya_veren'));
  end if;
end $$;
