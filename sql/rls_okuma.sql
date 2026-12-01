-- OKUMA DA IZIN MATRISINE BAGLANDI (01.12.2026)
--
-- Buraya kadar izin matrisi yalniz YAZMAYI kapatiyordu: oturum acan herkes butun
-- tablolari okuyabiliyordu (maaslar, kasa, policeler, icra dosyalari dahil).
-- Artik select kurali da modul izninden geciyor.
--
-- DIKKAT — SESSIZ BOSLUK: RLS'in select kurali satiri SUZER, hata vermez. Yetkisi
-- olmayan bir okuma BOS doner; ekran "kayit yok" der. Bu yuzden eslemenin TAM olmasi
-- sart: bir tabloyu okuyan her ekranin modulu listede olmali. Liste koddan cikarildi
-- (her .from(...).select(...) cagrisi, onu saran dis fonksiyon ve o fonksiyonu kullanan
-- ekrana kadar izlendi; select icindeki gomulu tablolar da sayildi) ve elle dogrulandi.
--
-- Yazan okuyabilmeli: PostgREST insert/update sonrasi satiri GERI DONER, o donus
-- select izni ister. Bu yuzden kapi 'goruntule' ile sinirli degil; modulde dort
-- aksiyondan biri varsa okuma aciliyor (modul_gorur).
--
-- ACIK BIRAKILANLAR (oturum acan herkes okur) ve nedeni:
--   araclar               
--   firmalar              
--   haberler              
--   santiyeler            
--   tanimlamalar          
--   uyari_kapatma_genel   
--   uyari_onaylari        
--   yi_ufe                
-- Bunlar hemen her ekranin yapi tasi (sirket/santiye/arac adlari, acilir liste
-- degerleri). Kisitlansa listenin birlesimi "zaten herkes" olurdu; karsiligi yok.
-- NOT: firmalar.smtp_password tarayiciya kadar gidiyor (Firmalar formu select * ile
-- okuyor). Onu kapatmak formun sifreyi hic cekmemesini gerektirir — ayri is.

create or replace function public.modul_gorur(moduller text[])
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
             or exists (
                  select 1 from unnest(moduller) m
                   where (k.izinler -> m ->> 'goruntule') = 'true'
                      or (k.izinler -> m ->> 'ekle')      = 'true'
                      or (k.izinler -> m ->> 'duzenle')   = 'true'
                      or (k.izinler -> m ->> 'sil')       = 'true') )
  );
$fn$;

revoke execute on function public.modul_gorur(text[]) from anon;

comment on function public.modul_gorur(text[]) is
  'Okuma kapisi: modullerden birinde HERHANGI bir izin varsa true. Yazan okuyabilsin diye dort aksiyona birden bakar.';

-- Tablo -> okuyabilen moduller. kayit_gecmisi satir suzgeci de bunu kullanir;
-- NULL = herkese acik, bos dizi = yalniz yonetici, bilinmeyen tablo = yalniz yonetici.
create or replace function public.tablo_okuma_moduller(t text)
returns text[]
language sql
immutable
as $fn$
  select case t
    when 'arac_arvento_guzergah' then array['araclar-arvento-raporu']::text[]
    when 'arac_arvento_rapor' then array['araclar-arvento-raporu', 'yakit', 'arac-bakim-arac-listesi']::text[]
    when 'arac_bakim' then array['arac-bakim', 'arac-bakim-arac-listesi', 'kasa-defteri', 'yonetim-araclar']::text[]
    when 'arac_cinsi_yakit_limit' then array['yakit', 'puantaj-arac', 'yonetim-tanimlamalar']::text[]
    when 'arac_kira_bedeli' then array['puantaj-arac']::text[]
    when 'arac_police' then array['araclar-sigorta-muayene', 'araclar-acente-takip', 'araclar-acente-raporu', 'yonetim-araclar', 'puantaj-arac', 'yakit']::text[]
    when 'arac_puantaj' then array['puantaj-arac', 'araclar-arvento-raporu', 'yonetim-araclar', 'arac-bakim', 'arac-bakim-arac-listesi', 'yakit']::text[]
    when 'arac_puantaj_override' then array['puantaj-arac']::text[]
    when 'arac_yakit' then array['yakit', 'puantaj-arac', 'arac-bakim-arac-listesi']::text[]
    when 'araclar' then null::text[]
    when 'arvento_anlik' then array['araclar-arvento-raporu', 'yakit']::text[]
    when 'arvento_ayarlar' then array['araclar-arvento-raporu']::text[]
    when 'arvento_cihaz' then array['araclar-arvento-raporu']::text[]
    when 'arvento_damper_sinif' then array['araclar-arvento-raporu']::text[]
    when 'arvento_giris' then array['araclar-arvento-raporu']::text[]
    when 'arvento_harita_katmani' then array['araclar-arvento-raporu']::text[]
    when 'arvento_harita_ozet' then array['araclar-arvento-raporu']::text[]
    when 'arvento_ocak' then array['araclar-arvento-raporu']::text[]
    when 'avukatlar' then array['icra']::text[]
    when 'banka_yazisma_sayac' then array['yazismalar-banka-yazismalari']::text[]
    when 'banka_yazismalari' then array['yazismalar-banka-yazismalari', 'yazismalar-silinen']::text[]
    when 'bordro_gonderim' then array['bordro-takibi', 'iscilik-takibi']::text[]
    when 'bordro_gunluk_ucret' then array['bordro-takibi', 'iscilik-takibi', 'yonetim-santiyeler', 'yazismalar-giden-evrak']::text[]
    when 'bordro_pending_mail' then array['bordro-takibi', 'iscilik-takibi']::text[]
    when 'evrak_sayac' then array['yazismalar-gelen-evrak']::text[]
    when 'firma_antet_gecmisi' then array['yonetim-firmalar', 'yazismalar-banka-yazismalari', 'yazismalar-gelen-evrak', 'yazismalar-giden-evrak', 'yazismalar-silinen', 'icra']::text[]
    when 'firmalar' then null::text[]
    when 'gelen_evrak' then array['yazismalar-gelen-evrak', 'yazismalar-silinen']::text[]
    when 'giden_evrak' then array['yazismalar-giden-evrak', 'yazismalar-silinen', 'icra', 'iscilik-takibi', 'bordro-takibi']::text[]
    when 'giden_evrak_sayac' then array['yazismalar-giden-evrak']::text[]
    when 'haberler' then null::text[]
    when 'icra' then array['icra']::text[]
    when 'icra_avukat_mail_log' then array['icra']::text[]
    when 'icra_muhasebe_mail_log' then array['icra']::text[]
    when 'icra_sirket_takip' then array['icra']::text[]
    when 'ihale' then array['ihale']::text[]
    when 'ihale_katilimci' then array['ihale']::text[]
    when 'iscilik_aylik' then array['iscilik-takibi', 'bordro-takibi', 'yonetim-santiyeler', 'yazismalar-giden-evrak']::text[]
    when 'iscilik_takibi' then array['iscilik-takibi', 'bordro-takibi', 'yonetim-santiyeler', 'yazismalar-giden-evrak']::text[]
    when 'kasa_hareketi' then array['kasa-defteri']::text[]
    when 'ketsis_bildirim' then array['yazismalar-e-tebligat']::text[]
    when 'ketsis_imap_durum' then array['yazismalar-e-tebligat']::text[]
    when 'ketsis_kontrol' then array['yazismalar-e-tebligat']::text[]
    when 'konum_onaylari' then array['yakit', 'yonetim-kullanicilar']::text[]
    when 'kredi_karti' then array['kredi-kartlari']::text[]
    when 'kullanicilar' then array[]::text[]
    when 'makine_calisma_noktasi' then array['araclar-arvento-raporu']::text[]
    when 'maliyet_gizli_santiye' then array['yonetim-santiyeler']::text[]
    when 'netsim_isler' then array['yonetim-santiyeler']::text[]
    when 'netsim_yeni_nokta' then array['yonetim-santiyeler']::text[]
    when 'odeme_plani_kasa' then array['odeme-plani']::text[]
    when 'odeme_plani_satir' then array['odeme-plani']::text[]
    when 'personel' then array['yonetim-personel', 'puantaj-personel', 'iscilik-takibi', 'bordro-takibi', 'icra', 'arac-bakim', 'kasa-defteri']::text[]
    when 'personel_atama_bilgi_notu' then array['iscilik-takibi', 'bordro-takibi', 'puantaj-personel']::text[]
    when 'personel_atama_gecmisi' then array['iscilik-takibi', 'bordro-takibi', 'puantaj-personel', 'icra', 'yonetim-personel', 'yonetim-santiyeler', 'yazismalar-giden-evrak']::text[]
    when 'personel_atama_manuel_gun' then array['iscilik-takibi', 'bordro-takibi', 'puantaj-personel', 'yonetim-santiyeler', 'yazismalar-giden-evrak']::text[]
    when 'personel_brut_ucret' then array['yonetim-personel', 'puantaj-personel', 'bordro-takibi', 'iscilik-takibi', 'yonetim-santiyeler', 'yazismalar-giden-evrak']::text[]
    when 'personel_islem_takip' then array['yonetim-personel', 'puantaj-personel', 'bordro-takibi']::text[]
    when 'personel_puantaj' then array['puantaj-personel']::text[]
    when 'personel_santiye' then array['yonetim-personel', 'puantaj-personel']::text[]
    when 'personel_teknik' then array['iscilik-takibi', 'bordro-takibi', 'yonetim-santiyeler']::text[]
    when 'santiye_defteri' then array['santiye-defteri']::text[]
    when 'santiye_defteri_kayit' then array['santiye-defteri']::text[]
    when 'santiye_is_gruplari' then array['yonetim-santiyeler']::text[]
    when 'santiye_ortaklari' then array['yonetim-santiyeler']::text[]
    when 'santiyeler' then null::text[]
    when 'sigorta_teklif' then array['araclar-sigorta-muayene', 'araclar-acente-takip', 'araclar-acente-raporu']::text[]
    when 'sigorta_vazgec' then array['araclar-sigorta-muayene', 'araclar-acente-takip', 'araclar-acente-raporu']::text[]
    when 'tanimlamalar' then null::text[]
    when 'tebligat' then array['yazismalar-e-tebligat', 'icra']::text[]
    when 'teklif_gonderim' then array['araclar-sigorta-muayene', 'araclar-acente-takip', 'araclar-acente-raporu']::text[]
    when 'uyari_kapatma_genel' then null::text[]
    when 'uyari_onaylari' then null::text[]
    when 'yakit_alim' then array['yakit', 'puantaj-arac']::text[]
    when 'yakit_virman' then array['yakit', 'puantaj-arac']::text[]
    when 'yedek_kaydi' then array[]::text[]
    when 'yi_ufe' then null::text[]
    else array[]::text[]
  end;
$fn$;

do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('arac_arvento_guzergah', array['araclar-arvento-raporu']::text[]),
      ('arac_arvento_rapor', array['araclar-arvento-raporu', 'yakit', 'arac-bakim-arac-listesi']::text[]),
      ('arac_bakim', array['arac-bakim', 'arac-bakim-arac-listesi', 'kasa-defteri', 'yonetim-araclar']::text[]),
      ('arac_cinsi_yakit_limit', array['yakit', 'puantaj-arac', 'yonetim-tanimlamalar']::text[]),
      ('arac_kira_bedeli', array['puantaj-arac']::text[]),
      ('arac_police', array['araclar-sigorta-muayene', 'araclar-acente-takip', 'araclar-acente-raporu', 'yonetim-araclar', 'puantaj-arac', 'yakit']::text[]),
      ('arac_puantaj', array['puantaj-arac', 'araclar-arvento-raporu', 'yonetim-araclar', 'arac-bakim', 'arac-bakim-arac-listesi', 'yakit']::text[]),
      ('arac_puantaj_override', array['puantaj-arac']::text[]),
      ('arac_yakit', array['yakit', 'puantaj-arac', 'arac-bakim-arac-listesi']::text[]),
      ('arvento_anlik', array['araclar-arvento-raporu', 'yakit']::text[]),
      ('arvento_ayarlar', array['araclar-arvento-raporu']::text[]),
      ('arvento_cihaz', array['araclar-arvento-raporu']::text[]),
      ('arvento_damper_sinif', array['araclar-arvento-raporu']::text[]),
      ('arvento_giris', array['araclar-arvento-raporu']::text[]),
      ('arvento_harita_katmani', array['araclar-arvento-raporu']::text[]),
      ('arvento_harita_ozet', array['araclar-arvento-raporu']::text[]),
      ('arvento_ocak', array['araclar-arvento-raporu']::text[]),
      ('avukatlar', array['icra']::text[]),
      ('banka_yazisma_sayac', array['yazismalar-banka-yazismalari']::text[]),
      ('banka_yazismalari', array['yazismalar-banka-yazismalari', 'yazismalar-silinen']::text[]),
      ('bordro_gonderim', array['bordro-takibi', 'iscilik-takibi']::text[]),
      ('bordro_gunluk_ucret', array['bordro-takibi', 'iscilik-takibi', 'yonetim-santiyeler', 'yazismalar-giden-evrak']::text[]),
      ('bordro_pending_mail', array['bordro-takibi', 'iscilik-takibi']::text[]),
      ('evrak_sayac', array['yazismalar-gelen-evrak']::text[]),
      ('firma_antet_gecmisi', array['yonetim-firmalar', 'yazismalar-banka-yazismalari', 'yazismalar-gelen-evrak', 'yazismalar-giden-evrak', 'yazismalar-silinen', 'icra']::text[]),
      ('gelen_evrak', array['yazismalar-gelen-evrak', 'yazismalar-silinen']::text[]),
      ('giden_evrak', array['yazismalar-giden-evrak', 'yazismalar-silinen', 'icra', 'iscilik-takibi', 'bordro-takibi']::text[]),
      ('giden_evrak_sayac', array['yazismalar-giden-evrak']::text[]),
      ('icra', array['icra']::text[]),
      ('icra_avukat_mail_log', array['icra']::text[]),
      ('icra_muhasebe_mail_log', array['icra']::text[]),
      ('icra_sirket_takip', array['icra']::text[]),
      ('ihale', array['ihale']::text[]),
      ('ihale_katilimci', array['ihale']::text[]),
      ('iscilik_aylik', array['iscilik-takibi', 'bordro-takibi', 'yonetim-santiyeler', 'yazismalar-giden-evrak']::text[]),
      ('iscilik_takibi', array['iscilik-takibi', 'bordro-takibi', 'yonetim-santiyeler', 'yazismalar-giden-evrak']::text[]),
      ('kasa_hareketi', array['kasa-defteri']::text[]),
      ('ketsis_bildirim', array['yazismalar-e-tebligat']::text[]),
      ('ketsis_imap_durum', array['yazismalar-e-tebligat']::text[]),
      ('ketsis_kontrol', array['yazismalar-e-tebligat']::text[]),
      ('konum_onaylari', array['yakit', 'yonetim-kullanicilar']::text[]),
      ('kredi_karti', array['kredi-kartlari']::text[]),
      ('makine_calisma_noktasi', array['araclar-arvento-raporu']::text[]),
      ('netsim_isler', array['yonetim-santiyeler']::text[]),
      ('netsim_yeni_nokta', array['yonetim-santiyeler']::text[]),
      ('odeme_plani_kasa', array['odeme-plani']::text[]),
      ('odeme_plani_satir', array['odeme-plani']::text[]),
      ('personel', array['yonetim-personel', 'puantaj-personel', 'iscilik-takibi', 'bordro-takibi', 'icra', 'arac-bakim', 'kasa-defteri']::text[]),
      ('personel_atama_bilgi_notu', array['iscilik-takibi', 'bordro-takibi', 'puantaj-personel']::text[]),
      ('personel_atama_gecmisi', array['iscilik-takibi', 'bordro-takibi', 'puantaj-personel', 'icra', 'yonetim-personel', 'yonetim-santiyeler', 'yazismalar-giden-evrak']::text[]),
      ('personel_atama_manuel_gun', array['iscilik-takibi', 'bordro-takibi', 'puantaj-personel', 'yonetim-santiyeler', 'yazismalar-giden-evrak']::text[]),
      ('personel_brut_ucret', array['yonetim-personel', 'puantaj-personel', 'bordro-takibi', 'iscilik-takibi', 'yonetim-santiyeler', 'yazismalar-giden-evrak']::text[]),
      ('personel_islem_takip', array['yonetim-personel', 'puantaj-personel', 'bordro-takibi']::text[]),
      ('personel_puantaj', array['puantaj-personel']::text[]),
      ('personel_santiye', array['yonetim-personel', 'puantaj-personel']::text[]),
      ('personel_teknik', array['iscilik-takibi', 'bordro-takibi', 'yonetim-santiyeler']::text[]),
      ('santiye_is_gruplari', array['yonetim-santiyeler']::text[]),
      ('santiye_ortaklari', array['yonetim-santiyeler']::text[]),
      ('sigorta_teklif', array['araclar-sigorta-muayene', 'araclar-acente-takip', 'araclar-acente-raporu']::text[]),
      ('sigorta_vazgec', array['araclar-sigorta-muayene', 'araclar-acente-takip', 'araclar-acente-raporu']::text[]),
      ('tebligat', array['yazismalar-e-tebligat', 'icra']::text[]),
      ('teklif_gonderim', array['araclar-sigorta-muayene', 'araclar-acente-takip', 'araclar-acente-raporu']::text[]),
      ('yakit_alim', array['yakit', 'puantaj-arac']::text[]),
      ('yakit_virman', array['yakit', 'puantaj-arac']::text[]),
      ('yedek_kaydi', array[]::text[])
    ) as v(tablo, moduller)
  loop
    execute format('drop policy if exists %I on public.%I', r.tablo || '_sel', r.tablo);
    execute format('drop policy if exists %I on public.%I', r.tablo || '_oturum', r.tablo);
    execute format('drop policy if exists %I on public.%I', r.tablo || '_select', r.tablo);
    execute format(
      'create policy %I on public.%I for select to authenticated using (public.modul_gorur(%L))',
      r.tablo || '_sel', r.tablo, r.moduller);
  end loop;
end $$;

-- Herkese acik kalanlar: kural yine de burada yazili olsun ki tek kaynak bu dosya olsun.
do $$
declare
  t text;
begin
  foreach t in array array[
    'araclar', 'firmalar', 'haberler', 'santiyeler', 'tanimlamalar', 'uyari_kapatma_genel', 'uyari_onaylari', 'yi_ufe'
  ]
  loop
    execute format('drop policy if exists %I on public.%I', t || '_sel', t);
    execute format('drop policy if exists %I on public.%I', t || '_oturum', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (true)', t || '_sel', t);
  end loop;
end $$;

-- KAYIT GECMISI: butun tablolarin eski/yeni degerlerini tutuyor. Tek bir modul
-- listesi dogru olmaz — satir, GECMISI TUTULAN TABLONUN moduluyle suzuluyor.
-- Yoksa "gecmis" penceresi olan herhangi bir modulden maas degisiklikleri okunurdu.
drop policy if exists kayit_gecmisi_sel on public.kayit_gecmisi;
drop policy if exists kayit_gecmisi_oturum on public.kayit_gecmisi;
create policy kayit_gecmisi_sel on public.kayit_gecmisi for select to authenticated
  using (
    case when public.tablo_okuma_moduller(tablo) is null then true
         else public.modul_gorur(public.tablo_okuma_moduller(tablo)) end
  );

notify pgrst, 'reload schema';
