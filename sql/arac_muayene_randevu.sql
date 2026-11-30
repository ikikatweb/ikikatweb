-- MUAYENE RANDEVUSU + RUHSAT SERİ/NO (30.11.2026).
--
-- NEDEN: TÜVTÜRK randevu ekranı ilk adımda PLAKA + RUHSAT SERİ VE NO istiyor; ruhsat
-- seri/no hiçbir yerde tutulmuyordu (yalnız ruhsat belgesinin taranmış hâli vardı), her
-- randevuda ruhsat açılıp okunuyordu. Alınan randevunun tarihi de hiçbir yere yazılamıyor,
-- ana ekran randevu alınmış araç için de "muayene yaklaşıyor" diye uyarmaya devam ediyordu.
--
-- Randevu sistemi otomatikleştirilemiyor (ilk adımda resimli güvenlik kodu var); panel
-- yalnız bilgiyi hazırlar ve alınan randevuyu hatırlar.

alter table public.araclar
  add column if not exists ruhsat_seri_no  text,
  add column if not exists muayene_randevu timestamptz;

comment on column public.araclar.ruhsat_seri_no is
  'Ruhsat seri ve no (TÜVTÜRK randevu ekranının istediği alan). Örn: AA 123456';
comment on column public.araclar.muayene_randevu is
  'Alınan TÜVTÜRK muayene randevusunun tarihi ve saati. Muayene bitiş tarihi değişince temizlenir.';

-- MUAYENE YENİLENİNCE RANDEVU DÜŞER: randevuya gidilip muayene yapıldığında kullanıcı
-- yeni bitiş tarihini giriyor. Eski randevu kaydı kalırsa ekranda geçmiş bir randevu
-- durmaya devam eder ve "randevusu var" diye yanlış güven verir.
create or replace function public.arac_muayene_randevu_temizle()
returns trigger
language plpgsql
as $$
begin
  if new.muayene_bitis is distinct from old.muayene_bitis then
    new.muayene_randevu := null;
  end if;
  return new;
end;
$$;

drop trigger if exists arac_muayene_randevu_temizle_t on public.araclar;

create trigger arac_muayene_randevu_temizle_t
  before update on public.araclar
  for each row
  execute function public.arac_muayene_randevu_temizle();
