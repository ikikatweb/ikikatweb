-- YETKİSİZ YAZMA SESSİZ KALMASIN — NÖBETÇİ (01.12.2026)
--
-- SORUN: RLS'in update/delete kuralı satırı SÜZER, hata vermez. Yetkisi olmayan
-- birinin güncellemesi "0 satır etkilendi" diye döner; PostgREST bunu hata saymaz,
-- ekran "kaydedildi" der, kullanıcı yenileyince eski değeri görür ve sebebini bilmez.
-- Kodda 124 yerde update/delete var ve çoğunda "0 satır" MEŞRU bir sonuç (olmayan
-- alt kaydı silmek gibi) — bu yüzden her çağrıya .select() koyup "0 satır = hata"
-- demek yanlış olurdu: gerçek 0'ı yetkisizlikten ayıramaz.
--
-- ÇÖZÜM: update/delete kuralı "using (true)" yapılır, yetki kararı satır başına
-- çalışan bir NÖBETÇİye (trigger) verilir. Nöbetçi yetki yoksa 42501 ile PATLAR.
-- Böylece yetkisizlik HATA olur (koddaki "if (error) throw" yolları zaten yakalar),
-- gerçek 0 satır ise eskisi gibi sessiz kalır. Güvenlik aynı: nöbetçi atlanamaz.
--
-- insert DEĞİŞMEDİ: with check zaten 42501 fırlatıyor, sessiz değil.
-- auth.uid() yoksa (service role, cron, SECURITY DEFINER tetikleyiciler) serbest.
--
-- HIZ: karar istek başına bir kez hesaplanıp işlem boyunca saklanıyor (set_config
-- ... is_local=true). Toplu puantaj güncellemesinde satır başına sorgu atılmaz.

create or replace function public.yetki_nobetci()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  moduller text[] := tg_argv[0]::text[];
  aksiyon  text   := case tg_op when 'DELETE' then 'sil' else 'duzenle' end;
  anahtar  text;
  deger    text;
  izinli   boolean;
begin
  if auth.uid() is null then
    return case tg_op when 'DELETE' then old else new end;
  end if;

  anahtar := 'ikikat.izin_' || md5(coalesce(array_to_string(moduller, ','), '') || '|' || aksiyon);
  deger := current_setting(anahtar, true);
  if deger is null or deger = '' then
    izinli := public.modul_izni(moduller, aksiyon);
    perform set_config(anahtar, izinli::text, true);
  else
    izinli := deger::boolean;
  end if;

  if izinli then
    return case tg_op when 'DELETE' then old else new end;
  end if;

  raise exception '% kaydini % yetkiniz yok.', tg_table_name,
    case aksiyon when 'sil' then 'silme' else 'degistirme' end
    using errcode = '42501';
end;
$fn$;

comment on function public.yetki_nobetci() is
  'Tablo yazmalarinda izin matrisi kapisi. Yetki yoksa 42501 ile hata verir (RLS gibi sessizce suzmez).';

do $$
declare
  r    record;
  dizi text;
begin
  for r in
    select * from (values
      ('arac_bakim', array['arac-bakim','kasa-defteri']::text[]),
      ('arac_cinsi_yakit_limit', array['yonetim-tanimlamalar']::text[]),
      ('arac_kira_bedeli', array['puantaj-arac']::text[]),
      ('arac_police', array['araclar-sigorta-muayene','araclar-acente-takip']::text[]),
      ('arac_puantaj', array['puantaj-arac']::text[]),
      ('arac_puantaj_override', array['puantaj-arac']::text[]),
      ('arac_yakit', array['yakit']::text[]),
      ('araclar', array['yonetim-araclar','araclar-sigorta-muayene','arac-bakim','araclar-arvento-raporu','puantaj-arac','yakit','yonetim-firmalar']::text[]),
      ('arvento_ayarlar', array['araclar-arvento-raporu']::text[]),
      ('arvento_harita_katmani', array['araclar-arvento-raporu']::text[]),
      ('arvento_ocak', array['araclar-arvento-raporu']::text[]),
      ('avukatlar', array['icra']::text[]),
      ('banka_yazismalari', array['yazismalar-banka-yazismalari','yazismalar-silinen']::text[]),
      ('bordro_gonderim', array['bordro-takibi','iscilik-takibi']::text[]),
      ('bordro_gunluk_ucret', array['bordro-takibi','iscilik-takibi']::text[]),
      ('bordro_pending_mail', array['bordro-takibi','iscilik-takibi']::text[]),
      ('firma_antet_gecmisi', array['yonetim-firmalar']::text[]),
      ('firmalar', array['yonetim-firmalar']::text[]),
      ('gelen_evrak', array['yazismalar-gelen-evrak','yazismalar-silinen']::text[]),
      ('giden_evrak', array['yazismalar-giden-evrak','yazismalar-silinen']::text[]),
      ('haberler', array['yonetim-haberler']::text[]),
      ('icra', array['icra']::text[]),
      ('icra_sirket_takip', array['icra']::text[]),
      ('ihale', array['ihale']::text[]),
      ('ihale_katilimci', array['ihale']::text[]),
      ('iscilik_aylik', array['iscilik-takibi','yonetim-santiyeler']::text[]),
      ('iscilik_takibi', array['iscilik-takibi','bordro-takibi','yonetim-santiyeler']::text[]),
      ('kasa_hareketi', array['kasa-defteri']::text[]),
      ('kredi_karti', array['kredi-kartlari']::text[]),
      ('netsim_yeni_nokta', array['yonetim-santiyeler']::text[]),
      ('odeme_plani_kasa', array['odeme-plani']::text[]),
      ('odeme_plani_satir', array['odeme-plani']::text[]),
      ('personel', array['yonetim-personel','puantaj-personel','iscilik-takibi','bordro-takibi']::text[]),
      ('personel_atama_bilgi_notu', array['iscilik-takibi','bordro-takibi','puantaj-personel']::text[]),
      ('personel_atama_gecmisi', array['iscilik-takibi','bordro-takibi','puantaj-personel']::text[]),
      ('personel_atama_manuel_gun', array['iscilik-takibi','bordro-takibi','puantaj-personel']::text[]),
      ('personel_brut_ucret', array['yonetim-personel','puantaj-personel']::text[]),
      ('personel_islem_takip', array['yonetim-personel','puantaj-personel']::text[]),
      ('personel_puantaj', array['puantaj-personel']::text[]),
      ('personel_santiye', array['yonetim-personel','puantaj-personel']::text[]),
      ('personel_teknik', array['iscilik-takibi','bordro-takibi','yonetim-santiyeler']::text[]),
      ('santiye_is_gruplari', array['yonetim-santiyeler']::text[]),
      ('santiye_ortaklari', array['yonetim-santiyeler']::text[]),
      ('santiyeler', array['yonetim-santiyeler','bordro-takibi','iscilik-takibi']::text[]),
      ('sigorta_teklif', array['araclar-sigorta-muayene','araclar-acente-takip']::text[]),
      ('sigorta_vazgec', array['araclar-sigorta-muayene','araclar-acente-takip']::text[]),
      ('tanimlamalar', array['yonetim-tanimlamalar','icra','ihale','puantaj-personel','yazismalar-banka-yazismalari','yazismalar-gelen-evrak','yazismalar-giden-evrak','yonetim-personel']::text[]),
      ('tebligat', array['yazismalar-e-tebligat']::text[]),
      ('teklif_gonderim', array['araclar-sigorta-muayene','araclar-acente-takip']::text[]),
      ('yakit_alim', array['yakit']::text[]),
      ('yakit_virman', array['yakit']::text[]),
      ('yedek_kaydi', array[]::text[])
    ) as v(tablo, moduller)
  loop
    -- update/delete kurallarini "gorunur ama nobetci karar verir" haline getir.
    execute format('drop policy if exists %I on public.%I', r.tablo || '_upd', r.tablo);
    execute format('drop policy if exists %I on public.%I', r.tablo || '_del', r.tablo);
    execute format('drop policy if exists %I on public.%I', 'santiyeler_update', r.tablo);
    execute format('drop policy if exists %I on public.%I', 'santiyeler_delete', r.tablo);
    execute format(
      'create policy %I on public.%I for update to authenticated using (true) with check (true)',
      r.tablo || '_upd', r.tablo);
    execute format(
      'create policy %I on public.%I for delete to authenticated using (true)',
      r.tablo || '_del', r.tablo);

    execute format('drop trigger if exists aa_yetki_nobetci on public.%I', r.tablo);
    execute format(
      'create trigger aa_yetki_nobetci before update or delete on public.%I
         for each row execute function public.yetki_nobetci(%L)',
      r.tablo, r.moduller);
  end loop;
end $$;

notify pgrst, 'reload schema';
-- Nöbetçiye ikinci (isteğe bağlı) argüman: SİLME için ayrı modül listesi.
-- Gerekçe: santiyeler'de düzenleme üç ekrandan geliyor (iş deneyim formu, bordro,
-- işçilik) ama SİLME yalnız İş Deneyim Belgeleri'nin işi. İkinci argüman verilmezse
-- birincisi kullanılır (diğer tablolarda üç aksiyon da aynı modül kümesinden geçer).
create or replace function public.yetki_nobetci()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  aksiyon  text := case tg_op when 'DELETE' then 'sil' else 'duzenle' end;
  moduller text[];
  anahtar  text;
  deger    text;
  izinli   boolean;
begin
  if auth.uid() is null then
    return case tg_op when 'DELETE' then old else new end;
  end if;

  moduller := case
    when aksiyon = 'sil' and tg_nargs > 1 then tg_argv[1]::text[]
    else tg_argv[0]::text[]
  end;

  anahtar := 'ikikat.izin_' || md5(coalesce(array_to_string(moduller, ','), '') || '|' || aksiyon);
  deger := current_setting(anahtar, true);
  if deger is null or deger = '' then
    izinli := public.modul_izni(moduller, aksiyon);
    perform set_config(anahtar, izinli::text, true);
  else
    izinli := deger::boolean;
  end if;

  if izinli then
    return case tg_op when 'DELETE' then old else new end;
  end if;

  raise exception '% kaydini % yetkiniz yok.', tg_table_name,
    case aksiyon when 'sil' then 'silme' else 'degistirme' end
    using errcode = '42501';
end;
$fn$;

drop trigger if exists aa_yetki_nobetci on public.santiyeler;
create trigger aa_yetki_nobetci before update or delete on public.santiyeler
  for each row execute function public.yetki_nobetci(
    '{yonetim-santiyeler,bordro-takibi,iscilik-takibi}', '{yonetim-santiyeler}');

-- Ekleme de yalnız İş Deneyim Belgeleri'nden; ortak fonksiyona taşındı.
drop policy if exists santiyeler_insert on public.santiyeler;
drop policy if exists santiyeler_ins on public.santiyeler;
create policy santiyeler_ins on public.santiyeler for insert to authenticated
  with check (public.modul_izni(array['yonetim-santiyeler'], 'ekle'));

-- ---------------------------------------------------------------------------
-- TEBLİGAT: ARŞİVLEME "GÖRÜNTÜLE" YETKİSİYLE DE YAPILIR (01.12.2026)
--
-- Gerekçe: E-Tebligat modülünde "düzenle" = TEBLİGATI AÇMA yetkisi (geri alınamaz,
-- açan kişi kayda geçer — /api/tebligat/ac bu izne bakar). Ana ekrandaki
-- "Gördüm" düğmesi ise yalnız uyarıyı kaldırıyor; onu kullanabilmek için
-- kimseye açma yetkisi vermek gerekmemeli. Bu yüzden tebligatta karar
-- KOLON DÜZEYİNDE veriliyor: yalnız "arsivlendi" değişiyorsa "görüntüle" yeter.
--
-- Sınır: açılmamış (delivered) tebligatta SÜRE İŞLİYOR — 7201 s. K. 7/a,
-- beşinci günün sonunda tebliğ edilmiş sayılır. Onu uyarıdan düşürmek hak
-- kaybına yol açabilir, o yüzden yalnız süresi dolmuş (readtimeout) kayıt
-- "görüntüle" ile arşivlenebilir. Arayüz de düğmeyi yalnız orada gösteriyor.
--
-- Diğer alanlar (notlar, ilgili şantiye) eskisi gibi "düzenle" istiyor; resmî
-- alanları zaten tebligat_korumali tetikleyicisi kapatıyor.
create or replace function public.tebligat_yazma_nobetci()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  yalniz_arsiv boolean := false;
  disla        text[];
begin
  if auth.uid() is null then
    return case tg_op when 'DELETE' then old else new end;
  end if;

  if tg_op = 'UPDATE' then
    -- Karşılaştırmadan çıkarılanlar:
    --  · arsivlendi  — değişmesine izin verdiğimiz kolon,
    --  · updated_at  — onu ayrı bir tetikleyici yazıyor,
    --  · ÜRETİLEN (generated) kolonlar — Postgres onları BEFORE tetikleyicilerden
    --    SONRA hesaplar, NEW içinde NULL görünürler. Çıkarılmazsa "yalnız arşiv
    --    değişti" HİÇBİR ZAMAN doğru olmaz ve özellik sessizce hiç çalışmaz.
    --    (tebligat'ta teblig_tarihi böyle: ulaşma tarihi + 5 gün.)
    select array['arsivlendi', 'updated_at'] || coalesce(array_agg(a.attname::text), '{}')
      into disla
      from pg_attribute a
     where a.attrelid = tg_relid and a.attnum > 0
       and not a.attisdropped and a.attgenerated <> '';

    yalniz_arsiv := (new.arsivlendi is distinct from old.arsivlendi)
      and (to_jsonb(new) - disla) = (to_jsonb(old) - disla);

    if yalniz_arsiv and public.modul_izni(array['yazismalar-e-tebligat'], 'goruntule') then
      if old.durum = 'readtimeout' then
        return new;
      end if;
      if not public.modul_izni(array['yazismalar-e-tebligat'], 'duzenle') then
        raise exception 'Açılmamış tebligat arşivlenemez: süre işliyor. Bunun için "düzenle" yetkisi gerekir.'
          using errcode = '42501';
      end if;
    end if;
  end if;

  if public.modul_izni(array['yazismalar-e-tebligat'],
                       case tg_op when 'DELETE' then 'sil' else 'duzenle' end) then
    return case tg_op when 'DELETE' then old else new end;
  end if;

  raise exception 'Tebligat kaydını % yetkiniz yok.',
    case tg_op when 'DELETE' then 'silme' else 'değiştirme' end
    using errcode = '42501';
end;
$fn$;

comment on function public.tebligat_yazma_nobetci() is
  'Tebligat yazma kapisi. Yalniz arsivlendi degisiyorsa goruntule yetkisi yeter (sadece readtimeout kayitta); gerisi duzenle ister.';

drop trigger if exists aa_yetki_nobetci on public.tebligat;
create trigger aa_yetki_nobetci before update or delete on public.tebligat
  for each row execute function public.tebligat_yazma_nobetci();

notify pgrst, 'reload schema';
