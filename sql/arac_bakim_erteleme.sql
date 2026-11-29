-- BAKIM ERTELEME — sezon dışı parka çekilen makineler (30.11.2026).
--
-- NEDEN: Sezon mayıs–aralık arası; aralık–nisan arası makineler parkta durur. Bakım saati
-- sezon sonunda dolan makine için "şimdi bakım yap" uyarısı ana sayfada aylarca durup
-- GERÇEKTEN bakım bekleyenleri gölgeliyor. Erteleme bu uyarıyı sezon başına taşır.
--
-- NEREDE DURUR: aracın SON bakım kaydında (tip='bakim'). Sıradaki bakımı tanımlayan kayıt
-- orası; mayısta bakım yapılıp yeni kayıt girildiğinde erteleme kendiliğinden geçersiz olur
-- (yeni kayıt "son bakım" olur, üstünde erteleme yoktur).
--
-- KENDİLİĞİNDEN DÜŞMESİ: erteleme körlük değil.
--   1) erteleme_bitis günü geçerse düşer,
--   2) erteleme anındaki gösterge saklanır; Arvento o andan sonra 5 saat / 50 km'den fazla
--      çalışma eklerse düşer. Parka çekerken, lowbed'e yüklerken oluşan 1-2 saatlik rölanti
--      ertelemeyi bozmaz; yarım günlük gerçek iş bozar (lib/arac/bakim-erteleme.ts).
-- Araç Bakım > Araç Listesi'nde satır KIRMIZI kalır, yanına "Ertelendi" rozeti düşer —
-- erteleme bilgiyi saklamaz, yalnız ana sayfadaki/bildirimdeki hatırlatmayı susturur.

alter table public.arac_bakim
  add column if not exists erteleme_bitis    date,
  add column if not exists erteleme_an       timestamptz,
  add column if not exists erteleme_gosterge numeric,
  add column if not exists erteleme_by       uuid references public.kullanicilar(id) on delete set null,
  add column if not exists erteleme_ad       text,
  add column if not exists erteleme_not      text;

comment on column public.arac_bakim.erteleme_bitis is 'Siradaki bakim hatirlatmasi bu tarihe kadar ertelendi (sezon basi)';
comment on column public.arac_bakim.erteleme_an is 'Ertelemenin yapildigi an (tetikleyici damgalar)';
comment on column public.arac_bakim.erteleme_gosterge is 'Erteleme anindaki km/saat — bu degerin 5sa/50km uzerine cikan calisma ertelemeyi dusurur';
comment on column public.arac_bakim.erteleme_by is 'Erteleyen panel kullanicisi';
comment on column public.arac_bakim.erteleme_ad is 'Erteleyenin o andaki adi (kullanici silinse de kalsin)';
comment on column public.arac_bakim.erteleme_not is 'Erteleme gerekcesi (or. sezon bitti, parka cekildi)';

-- Erteleyen + an SUNUCUDA damgalanir: istemci "kim erteledi" yazmaz, yazamaz.
create or replace function public.arac_bakim_erteleme()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_kid uuid;
  v_ad  text;
begin
  -- Erteleme alanina dokunulmamis (bakim formu kaydediyor, odeme isaretleniyor vs.): gec.
  if TG_OP = 'UPDATE'
     and NEW.erteleme_bitis is not distinct from OLD.erteleme_bitis
     and NEW.erteleme_gosterge is not distinct from OLD.erteleme_gosterge then
    return NEW;
  end if;

  if NEW.erteleme_bitis is null then
    -- Erteleme kaldirildi: izleri de temizle, yarim kayit kalmasin.
    NEW.erteleme_an       := null;
    NEW.erteleme_gosterge := null;
    NEW.erteleme_by       := null;
    NEW.erteleme_ad       := null;
    NEW.erteleme_not      := null;
    return NEW;
  end if;

  select k.id, k.ad_soyad into v_kid, v_ad
  from public.kullanicilar k
  where k.auth_id = auth.uid();

  NEW.erteleme_an := now();
  NEW.erteleme_by := v_kid;   -- service role ise null kalir, an yine yazilir
  NEW.erteleme_ad := v_ad;
  return NEW;
end;
$$;

drop trigger if exists arac_bakim_erteleme_trg on public.arac_bakim;
create trigger arac_bakim_erteleme_trg
  before insert or update on public.arac_bakim
  for each row execute function public.arac_bakim_erteleme();
