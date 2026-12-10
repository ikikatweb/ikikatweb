-- BİNEK ARAÇ LASTİKLERİ — hangi araçta yazlık/kışlık/dört mevsim takım VAR (10.12.2026).
--
-- NEDEN: binek araçların kiminde yazlık, kiminde kışlık, kiminde dört mevsim takım
-- duruyor; hangisinde ne olduğu hiçbir yerde yazmıyordu. Mevsim dönüşünde ya da
-- lastik alınırken tek tek sorulup bulunuyordu.
--
-- BOŞ TİK "YOK" DEMEK DEĞİL: hiç dokunulmamış araç ile "bu araçta kışlık yok"
-- denen araç ayrılabilsin diye damga kolonları var. lastik_guncelleme BOŞSA o
-- aracın lastik bilgisi HENÜZ GİRİLMEMİŞTİR; ekran da öyle gösterir, üç boş
-- kutucuk "hiç lastiği yok" diye okunmaz.
--
-- DAMGAYI VERİTABANI VURUR (gösterge okumasındaki usul): kim/ne zaman bilgisi
-- tetikleyicide auth.uid() üzerinden yazılır, panel göndermez. Service role ile
-- yazan senkron/cron işleri damgalanmaz — onlar bir insanın beyanı değildir.

alter table public.araclar
  add column if not exists lastik_yazlik boolean not null default false,
  add column if not exists lastik_kislik boolean not null default false,
  add column if not exists lastik_dort_mevsim boolean not null default false,
  add column if not exists lastik_guncelleme timestamptz,
  add column if not exists lastik_guncelleyen_by uuid references public.kullanicilar(id) on delete set null,
  add column if not exists lastik_guncelleyen_ad text;

comment on column public.araclar.lastik_yazlik is 'Aracta yazlik lastik takimi var mi';
comment on column public.araclar.lastik_kislik is 'Aracta kislik lastik takimi var mi';
comment on column public.araclar.lastik_dort_mevsim is 'Aracta dort mevsim lastik takimi var mi';
comment on column public.araclar.lastik_guncelleme is 'Lastik bilgisi en son ne zaman kaydedildi; BOSSA hic girilmemistir';
comment on column public.araclar.lastik_guncelleyen_by is 'Lastik bilgisini en son yazan panel kullanicisi';
comment on column public.araclar.lastik_guncelleyen_ad is 'Yazan kullanicinin o andaki adi (kullanici silinse de kalsin)';

create or replace function public.arac_lastik_damga()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_kid uuid;
  v_ad  text;
  v_degisti boolean;
begin
  if TG_OP = 'INSERT' then
    v_degisti := NEW.lastik_yazlik or NEW.lastik_kislik or NEW.lastik_dort_mevsim;
  else
    v_degisti := (NEW.lastik_yazlik is distinct from OLD.lastik_yazlik)
              or (NEW.lastik_kislik is distinct from OLD.lastik_kislik)
              or (NEW.lastik_dort_mevsim is distinct from OLD.lastik_dort_mevsim);
  end if;

  if not v_degisti then
    return NEW;
  end if;

  select k.id, k.ad_soyad into v_kid, v_ad
  from public.kullanicilar k
  where k.auth_id = auth.uid();

  -- Panel kullanicisi yoksa (service role / cron) damgalama: beyan eden bir insan yok.
  if v_kid is null then
    return NEW;
  end if;

  NEW.lastik_guncelleme     := now();
  NEW.lastik_guncelleyen_by := v_kid;
  NEW.lastik_guncelleyen_ad := v_ad;
  return NEW;
end;
$$;

drop trigger if exists arac_lastik_damga_trg on public.araclar;
create trigger arac_lastik_damga_trg
  before insert or update on public.araclar
  for each row execute function public.arac_lastik_damga();
