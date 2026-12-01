-- BORDRO TAKİBİ GİZLEMESİ — "DÜZENLE" YETKİSİ ŞART (veritabanı tarafı)
--
-- Gizleme HERKESİN listesini değiştirir (şantiye kaydında tutulur, oturuma özel değil).
-- Buna rağmen salt görüntüleme yetkisi olan bir kullanıcı karta sağ tıklayıp "Gizle"
-- diyebiliyordu: ekranda kapı yoktu, santiyeler tablosunun RLS kuralı da
-- "oturum açan her şeyi yapabilir" (Auth manage santiyeler → using true) olduğu için
-- yazma gerçekten geçiyordu. 01.12.2026'da "Deneme" kullanıcısında görüldü.
--
-- Ekran tarafı düzeltildi (menü maddesi pasif + gizleDegistir yetki kontrolü), ama ekran
-- kapısı KOZMETİKTİR: isteği doğrudan atan biri yine yazabilir. Bu betik kapıyı
-- veritabanına koyuyor — YALNIZ bordro_gizli kolonu için, başka hiçbir yazmaya karışmadan.
--
-- Not: santiyeler tablosunun genel RLS kuralı hâlâ geniş (oturum açan herkes yazabilir).
-- Bu betik onu değiştirmiyor; yalnız bu kolonu kilitliyor.

create or replace function public.bordro_gizli_yetki_kontrol()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k_rol     text;
  k_aktif   boolean;
  k_izinler jsonb;
begin
  -- Değer değişmiyorsa (tam satır güncellemelerinde kolon payloadda olsa bile) karışma.
  if new.bordro_gizli is not distinct from old.bordro_gizli then
    return new;
  end if;

  -- Sunucu tarafı yazmalar (service role, cron görevleri, API rotaları): JWT yok.
  -- Bunlar zaten kullanıcı isteği değil; engellenirse yedek/bakım işleri kırılır.
  if auth.uid() is null then
    return new;
  end if;

  select rol, aktif, izinler
    into k_rol, k_aktif, k_izinler
    from public.kullanicilar
   where auth_id = auth.uid();

  if k_rol is null or k_aktif is not true then
    raise exception 'Gizleme icin yetkiniz yok (kullanici kaydi bulunamadi ya da pasif).'
      using errcode = '42501';
  end if;

  if k_rol = 'yonetici' then
    return new;
  end if;

  if coalesce((k_izinler -> 'bordro-takibi' ->> 'duzenle')::boolean, false) then
    return new;
  end if;

  raise exception 'Bordro Takibi listesinde gizleme/gosterme icin "duzenle" yetkisi gerekir.'
    using errcode = '42501';
end;
$$;

comment on function public.bordro_gizli_yetki_kontrol() is
  'santiyeler.bordro_gizli yalnız yönetici ya da bordro-takibi "duzenle" izni olan kullanıcı tarafından değiştirilebilir; JWT yoksa (service role) serbest.';

drop trigger if exists bordro_gizli_yetki on public.santiyeler;
create trigger bordro_gizli_yetki
  before update of bordro_gizli on public.santiyeler
  for each row execute function public.bordro_gizli_yetki_kontrol();
