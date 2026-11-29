-- GÖSTERGE OKUMASI — elle yazılan km/saat O ANIN okumasıdır (28.11.2026).
--
-- NEDEN: Araç kartındaki guncel_gosterge elle değiştirilebiliyordu ama NE ZAMAN ve KİM
-- yazdı kaydedilmiyordu. Tahmini gösterge (lib/arac/tahmini-gosterge) tabanı en son
-- GERÇEK okumaya oturtuyor; tarihsiz bir kart değeri taban olamadığı için eski bir yakıt/
-- bakım kaydı taban kalıyordu. 60 ACN 701'de taban 14.02.2026 bakımındaki 123.171 km,
-- kart ise 138.892 idi; aradaki 15.721 km "zaten karta işlenmiş" sayılıp Arvento'nun
-- saydığı 12.958 km'nin TAMAMINI yutuyordu. Araç 169 günde 12.958 km yapmışken ekranda
-- sayı hiç kıpırdamıyor, sıradaki bakım eşiği de yanlış hesaplanıyordu.
--
-- KURAL: panelde oturumu olan bir kullanıcı göstergeyi yazarsa/değiştirirse o değer, o AN
-- (saat-dakika dahil) aracın sayacı kabul edilir; değer + an + kullanıcı saklanır. Arvento
-- o andan SONRA yaptığı mesafeyi bunun üstüne ekler.
--
-- SERVİS ROLÜ DOKUNULMAZ: yakıt kaydının km'sini karta yansıtan /api/arac-gosterge, cron
-- ve senkron işleri service role ile yazar, auth.uid() boştur. Onlar "sayaçtan okuma"
-- değildir — okuma olarak damgalanırsa taban yanlış ankraja oturur, bu yüzden atlanır.

alter table public.araclar
  add column if not exists son_okuma_by uuid references public.kullanicilar(id) on delete set null,
  add column if not exists son_okuma_ad text;

comment on column public.araclar.son_okuma_by is 'Göstergeyi en son elle yazan panel kullanicisi';
comment on column public.araclar.son_okuma_ad is 'Yazan kullanicinin o andaki adi (kullanici silinse de kalsin)';

create or replace function public.arac_gosterge_okumasi()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_kid uuid;
  v_ad  text;
begin
  select k.id, k.ad_soyad into v_kid, v_ad
  from public.kullanicilar k
  where k.auth_id = auth.uid();

  -- Panel kullanicisi yoksa (service role / cron) dokunma: bu bir sayac okumasi degil.
  if v_kid is null then
    return NEW;
  end if;

  if TG_OP = 'INSERT' then
    if NEW.guncel_gosterge is not null and NEW.son_okuma_deger is null then
      NEW.son_okuma_deger  := NEW.guncel_gosterge;
      NEW.son_okuma_tarihi := now();
    end if;
    if NEW.son_okuma_tarihi is not null then
      NEW.son_okuma_by := v_kid;
      NEW.son_okuma_ad := v_ad;
    end if;
    return NEW;
  end if;

  -- Gosterge degisti ve cagiran okumayi kendisi yazmadiysa (gosterge hucresi / arac formu
  -- yaziyor) okumayi burada damgala. Yazmissa onun degerine dokunma.
  if NEW.guncel_gosterge is distinct from OLD.guncel_gosterge
     and NEW.guncel_gosterge is not null
     and NEW.son_okuma_tarihi is not distinct from OLD.son_okuma_tarihi then
    NEW.son_okuma_deger  := NEW.guncel_gosterge;
    NEW.son_okuma_tarihi := now();
  end if;

  if NEW.son_okuma_tarihi is distinct from OLD.son_okuma_tarihi then
    NEW.son_okuma_by := v_kid;
    NEW.son_okuma_ad := v_ad;
  end if;

  return NEW;
end;
$$;

drop trigger if exists arac_gosterge_okumasi_trg on public.araclar;
create trigger arac_gosterge_okumasi_trg
  before insert or update on public.araclar
  for each row execute function public.arac_gosterge_okumasi();
