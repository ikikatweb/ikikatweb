-- SONRADAN NOT (01.12.2026): aynı desen bütün tablolara uygulandı —
-- sql/rls_yetki.sql (kurallar) ve sql/rls_yetki_nobetci.sql (yetkisiz yazma
-- sessiz kalmasın diye hata fırlatan nöbetçi). Bu dosyadaki santiyeler kuralları
-- da orada güncellendi; buradaki gerekçeler tarih olarak duruyor.

-- SANTIYELER TABLOSU — YAZMA YETKİSİ ARTIK İZİN MATRİSİNDEN GEÇİYOR
--
-- ÖNCESİ: tek bir kural vardı — "Auth manage santiyeler" (for all, using true).
-- Yani OTURUM AÇAN HERKES her işi ekleyebiliyor, değiştirebiliyor, silebiliyordu.
-- Yetki denetimi yalnız ekrandaydı; isteği doğrudan atan biri (ya da ekranda unutulmuş
-- bir düğme) kuralı hiç görmüyordu. 01.12.2026'da Bordro Takibi'nde gizleme üzerinden
-- ortaya çıktı: salt görüntüleme yetkili "Deneme" kullanıcısı işi herkes için gizledi.
--
-- SONRASI: okuma aynı kaldı, YAZMA izin matrisine bağlandı.
--
--   ekle    → yonetim-santiyeler.ekle
--   sil     → yonetim-santiyeler.sil
--   duzenle → yonetim-santiyeler.duzenle  VEYA  bordro-takibi.duzenle
--                                         VEYA  iscilik-takibi.duzenle
--   (yönetici her zaman; service role RLS'e zaten tabi değil → sunucu/cron işleri
--    ve yedekleme etkilenmez.)
--
-- "duzenle"nin ÜÇ MODÜLDEN gelmesinin sebebi: santiyeler tablosuna üç ekran yazıyor.
--   · İş Deneyim Belgeleri formu + liste (yonetim-santiyeler) — işin bütün alanları
--   · Bordro Takibi (bordro-takibi) — bordro_gizli, teknik_dis_atama ve sağ tıkla açılan
--     Sicil Bilgileri penceresindeki süre/teslim alanları
--   · İşçilik Durum Raporu (iscilik-takibi) — aynı bilgi kartı oradan da açılıyor
--
-- KALAN KABALIK (bilerek): RLS satır düzeyinde çalışır, kolon düzeyinde değil. Yani
-- bordro-takibi.duzenle yetkisi olan biri, isteği elle kurarsa sözleşme bedelini de
-- yazabilir. Kolon kolon ayırmak için nöbetçi (trigger) gerekir; şimdilik yalnız
-- gizleme kolonunda var (sql/bordro_gizli_yetki.sql). Asıl delik — HİÇBİR yazma
-- yetkisi olmayan kullanıcının yazabilmesi — bu betikle kapanıyor.
--
-- OKUMA DEĞİŞMEDİ: oturum açan herkes bütün işleri okuyabiliyor (eskisi gibi).
-- Okumayı da santiye_ids'e bağlamak ayrı bir karardır: iş adı onlarca ekranda
-- (yakıt, puantaj, araç, kasa, icra, maliyet) yan bilgi olarak çekiliyor; kısıtlanırsa
-- o ekranlarda isimler sessizce boş görünür. Bilerek dokunulmadı.

create or replace function public.santiyeler_yazabilir(aksiyon text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.kullanicilar k
     where k.auth_id = auth.uid()
       and k.aktif is true
       and (
            k.rol = 'yonetici'
         -- ->> jsonb'den metin verir: 'true' / 'false' / NULL. Cast YOK —
         -- izinler alanına beklenmedik bir değer düşerse kural patlamasın, sadece
         -- "yetki yok" desin.
         or (k.izinler -> 'yonetim-santiyeler' ->> aksiyon) = 'true'
         or (aksiyon = 'duzenle' and (
                  (k.izinler -> 'bordro-takibi'  ->> 'duzenle') = 'true'
               or (k.izinler -> 'iscilik-takibi' ->> 'duzenle') = 'true'
            ))
       )
  );
$$;

comment on function public.santiyeler_yazabilir(text) is
  'santiyeler tablosuna yazma kapısı. aksiyon: ekle | duzenle | sil. Yönetici her zaman true.';

-- Eski "her şeyi herkes yapabilir" kuralı kalkıyor; yerine komut başına dört kural.
drop policy if exists "Auth manage santiyeler" on public.santiyeler;
drop policy if exists santiyeler_select on public.santiyeler;
drop policy if exists santiyeler_insert on public.santiyeler;
drop policy if exists santiyeler_update on public.santiyeler;
drop policy if exists santiyeler_delete on public.santiyeler;

-- OKUMA: eskisi gibi — oturum açan herkes.
create policy santiyeler_select on public.santiyeler
  for select to authenticated
  using (true);

create policy santiyeler_insert on public.santiyeler
  for insert to authenticated
  with check (public.santiyeler_yazabilir('ekle'));

create policy santiyeler_update on public.santiyeler
  for update to authenticated
  using (public.santiyeler_yazabilir('duzenle'))
  with check (public.santiyeler_yazabilir('duzenle'));

create policy santiyeler_delete on public.santiyeler
  for delete to authenticated
  using (public.santiyeler_yazabilir('sil'));

-- Oturumsuz (anon) çağıran için zaten false döner, yine de gereksiz duruyor: kaldırılır.
revoke execute on function public.santiyeler_yazabilir(text) from anon;

-- PostgREST yeni fonksiyonu/kuralları görsün.
notify pgrst, 'reload schema';
