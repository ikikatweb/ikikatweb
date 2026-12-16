-- TABLO TABLO YAZMA YETKİSİ — İZİN MATRİSİNDEN (01.12.2026)
--
-- sql/santiyeler_rls.sql'deki desen bütün tablolara uygulanıyor. Önceki durum:
-- hemen her tabloda tek bir kural vardı — "oturum açan herkes her şeyi yapabilir".
-- Yetki yalnız ekranda denetleniyordu; isteği doğrudan atan biri hiç görmüyordu.
--
-- KURAL: okuma eskisi gibi (oturum açan herkes), YAZMA izin matrisinden geçer.
--   insert -> ilgili modüllerden birinde "ekle"
--   update -> "duzenle"
--   delete -> "sil"
-- Yönetici her zaman geçer. Service role RLS'e tabi değil → cron, mail işleyicileri,
-- yedekleme ve SECURITY DEFINER tetikleyiciler (kayit_gecmisi_yaz dahil) etkilenmez.
--
-- TABLO -> MODÜL eşlemesi koddan çıkarıldı: her .from("tablo") yazması, onu saran
-- dışa açık fonksiyona, oradan o fonksiyonu kullanan dashboard sayfasına kadar
-- izlendi. Ölü fonksiyonlar (hiç çağrılmayanlar) eşlemeye alınmadı.
--
-- ÜÇ GRUP:
--   1) Tarayıcıdan yazılan tablolar  → modül kuralı
--   2) Tarayıcıdan HİÇ yazılmayanlar → yalnız okuma (yazma yalnız service role)
--   3) Modülü olmayan (yedek_kaydi) → yalnız yönetici
--
-- DOKUNULMAYANLAR ve sebebi:
--   santiyeler            — ayrı betikte zaten yapıldı (sql/santiyeler_rls.sql)
--   santiye_defteri(+kayit) — zaten şantiye bazlı koşullu kuralları var; yalnız
--                           herkese açık okuma kuralı kaldırıldı
--   kullanicilar          — yalnız kendi satırını okur, yazma zaten service role
--   bildirim_gecmisi      — "oturum açan herkes" kuralı kaldırıldı, kendi
--                           bildirimini okuma/işaretleme kuralları kaldı
--   prim_dengesi_gorulen, push_subscriptions — zaten kişiye özel
--
-- KALAN KABALIK: RLS satır düzeyinde çalışır, kolon düzeyinde değil. Bir modülde
-- "duzenle" yetkisi olan, isteği elle kurarsa o tablonun BAŞKA kolonlarını da
-- yazabilir. Kolon ayrımı gereken yerde nöbetçi (trigger) gerekir.

create or replace function public.modul_izni(moduller text[], aksiyon text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select exists (
    select 1
      from public.kullanicilar k
     where k.auth_id = auth.uid()
       and k.aktif is true
       and ( k.rol = 'yonetici'
             -- ->> metin verir ('true'/'false'/NULL). Cast YOK: izinler alanına
             -- beklenmedik bir değer düşerse kural patlamasın, "yetki yok" desin.
             or exists (select 1 from unnest(moduller) m
                         where (k.izinler -> m ->> aksiyon) = 'true') )
  );
$fn$;

comment on function public.modul_izni(text[], text) is
  'Kullanicinin verilen modullerden birinde o aksiyona izni var mi? Yonetici her zaman true.';

revoke execute on function public.modul_izni(text[], text) from anon;

do $$
declare
  r      record;
  pol    record;
  dizi   text;
begin
  for r in
    select * from (values
      ('arac_bakim', array['arac-bakim','kasa-defteri'], true),
      ('arac_cinsi_yakit_limit', array['yonetim-tanimlamalar'], true),
      ('arac_kira_bedeli', array['puantaj-arac'], true),
      ('arac_police', array['araclar-sigorta-muayene','araclar-acente-takip'], true),
      ('arac_puantaj', array['puantaj-arac'], true),
      ('arac_puantaj_override', array['puantaj-arac'], true),
      ('arac_yakit', array['yakit'], true),
      ('araclar', array['yonetim-araclar','araclar-sigorta-muayene','arac-bakim','arac-bakim-bakim-elemanlari','araclar-arvento-raporu','puantaj-arac','yakit','yonetim-firmalar'], true),
      ('arvento_ayarlar', array['araclar-arvento-raporu'], true),
      ('arvento_harita_katmani', array['araclar-arvento-raporu'], true),
      ('arvento_ocak', array['araclar-arvento-raporu'], true),
      ('avukatlar', array['icra'], true),
      ('banka_yazismalari', array['yazismalar-banka-yazismalari','yazismalar-silinen'], true),
      ('bordro_gonderim', array['bordro-takibi','iscilik-takibi'], true),
      ('bordro_gunluk_ucret', array['bordro-takibi','iscilik-takibi'], true),
      ('bordro_pending_mail', array['bordro-takibi','iscilik-takibi'], true),
      ('firma_antet_gecmisi', array['yonetim-firmalar'], true),
      ('firmalar', array['yonetim-firmalar'], true),
      ('gelen_evrak', array['yazismalar-gelen-evrak','yazismalar-silinen'], true),
      ('giden_evrak', array['yazismalar-giden-evrak','yazismalar-silinen'], true),
      ('haberler', array['yonetim-haberler'], true),
      ('icra', array['icra'], true),
      ('icra_sirket_takip', array['icra'], true),
      ('ihale', array['ihale'], true),
      ('ihale_katilimci', array['ihale'], true),
      ('iscilik_aylik', array['iscilik-takibi','yonetim-santiyeler'], true),
      ('iscilik_takibi', array['iscilik-takibi','bordro-takibi','yonetim-santiyeler'], true),
      ('kasa_hareketi', array['kasa-defteri'], true),
      ('kredi_karti', array['kredi-kartlari'], true),
      ('netsim_yeni_nokta', array['yonetim-santiyeler'], true),
      ('odeme_plani_kasa', array['odeme-plani'], true),
      ('odeme_plani_satir', array['odeme-plani'], true),
      ('personel', array['yonetim-personel','puantaj-personel','iscilik-takibi','bordro-takibi'], true),
      ('personel_atama_bilgi_notu', array['iscilik-takibi','bordro-takibi','puantaj-personel'], true),
      ('personel_atama_gecmisi', array['iscilik-takibi','bordro-takibi','puantaj-personel'], true),
      ('personel_atama_manuel_gun', array['iscilik-takibi','bordro-takibi','puantaj-personel'], true),
      ('personel_brut_ucret', array['yonetim-personel','puantaj-personel'], true),
      ('personel_islem_takip', array['yonetim-personel','puantaj-personel'], true),
      ('personel_puantaj', array['puantaj-personel'], true),
      ('personel_santiye', array['yonetim-personel','puantaj-personel'], true),
      ('personel_teknik', array['iscilik-takibi','bordro-takibi','yonetim-santiyeler'], true),
      ('santiye_is_gruplari', array['yonetim-santiyeler'], true),
      ('santiye_ortaklari', array['yonetim-santiyeler'], true),
      ('sigorta_teklif', array['araclar-sigorta-muayene','araclar-acente-takip'], true),
      ('sigorta_vazgec', array['araclar-sigorta-muayene','araclar-acente-takip'], true),
      ('tanimlamalar', array['yonetim-tanimlamalar','icra','ihale','puantaj-personel','yazismalar-banka-yazismalari','yazismalar-gelen-evrak','yazismalar-giden-evrak','yonetim-personel'], true),
      ('tebligat', array['yazismalar-e-tebligat'], true),
      ('teklif_gonderim', array['araclar-sigorta-muayene','araclar-acente-takip'], true),
      ('yakit_alim', array['yakit'], true),
      ('yakit_virman', array['yakit'], true),
      ('arac_arvento_guzergah', array[]::text[], false),
      ('arac_arvento_rapor', array[]::text[], false),
      ('arvento_anlik', array[]::text[], false),
      ('arvento_cihaz', array[]::text[], false),
      ('arvento_damper_sinif', array[]::text[], false),
      ('arvento_giris', array[]::text[], false),
      ('arvento_harita_ozet', array[]::text[], false),
      ('banka_yazisma_sayac', array[]::text[], false),
      ('evrak_sayac', array[]::text[], false),
      ('giden_evrak_sayac', array[]::text[], false),
      ('icra_avukat_mail_log', array[]::text[], false),
      ('icra_muhasebe_mail_log', array[]::text[], false),
      ('kayit_gecmisi', array[]::text[], false),
      ('ketsis_bildirim', array[]::text[], false),
      ('ketsis_imap_durum', array[]::text[], false),
      ('ketsis_kontrol', array[]::text[], false),
      ('konum_onaylari', array[]::text[], false),
      ('makine_calisma_noktasi', array[]::text[], false),
      ('netsim_isler', array[]::text[], false),
      ('uyari_kapatma_genel', array[]::text[], false),
      ('uyari_onaylari', array[]::text[], false),
      ('yi_ufe', array[]::text[], false),
      ('yedek_kaydi', array[]::text[], true)
    ) as v(tablo, moduller, yazilabilir)
  loop
    -- Tabloda ne varsa temizle, kuralları sıfırdan kur (tekrar çalıştırılabilir olsun).
    for pol in select polname from pg_policy where polrelid = ('public.' || r.tablo)::regclass loop
      execute format('drop policy %I on public.%I', pol.polname, r.tablo);
    end loop;

    execute format('alter table public.%I enable row level security', r.tablo);

    execute format(
      'create policy %I on public.%I for select to authenticated using (true)',
      r.tablo || '_sel', r.tablo);

    if r.yazilabilir then
      execute format(
        'create policy %I on public.%I for insert to authenticated with check (public.modul_izni(%L, ''ekle''))',
        r.tablo || '_ins', r.tablo, r.moduller);
      execute format(
        'create policy %I on public.%I for update to authenticated using (public.modul_izni(%L, ''duzenle'')) with check (public.modul_izni(%L, ''duzenle''))',
        r.tablo || '_upd', r.tablo, r.moduller, r.moduller);
      execute format(
        'create policy %I on public.%I for delete to authenticated using (public.modul_izni(%L, ''sil''))',
        r.tablo || '_del', r.tablo, r.moduller);
    end if;
  end loop;
end $$;

-- ——— TEK TEK ELE ALINANLAR ———

-- Herkese açık (anon dahil) okuma kuralları. Hiçbiri gerekli değil: ana sayfa
-- haberleri ve projeleri service role ile çekiyor.
drop policy if exists "santiye_defteri_kayit_select" on public.santiye_defteri_kayit;
drop policy if exists "haberler_select_public" on public.haberler;

-- bildirim_gecmisi: "oturum açan herkes her şeyi yapabilir" kuralı kalkıyor;
-- kendi bildirimini okuma/işaretleme kuralları yerinde kalıyor.
drop policy if exists "Auth full bildirim_gecmisi" on public.bildirim_gecmisi;

notify pgrst, 'reload schema';
