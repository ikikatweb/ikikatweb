-- TAŞERONLUK SÖZLEŞMESİ · ikinci tur alanlar
--
-- Üç örnek karşılaştırıldı: Vezirköprü (2026), Bilecik Pazaryeri Taslak
-- (11.09.2023) ve Eskişehir Seyitgazi (19.10.2026). Kalıpta YAZILI olup
-- örnekler arasında DEĞİŞEN her şey alana çevriliyor; metni olmayan hiçbir şey
-- varsayılan olarak basılmıyor.

alter table public.sozlesmeler
  -- MADDE 06'nın İLK paragrafı: "%30'luk ve %70'lik kısımları tamamladıktan
  -- sonra İDAREDEN olur alınacak…". Bilecik + Eskişehir'de var, Vezirköprü'de
  -- yok. Özel şart listesinden çıkarıldı: oraya konunca maddenin SONUNA
  -- basılıyordu, örneklerde ise maddenin başında duruyor.
  add column if not exists olur_sarti boolean not null default true,
  -- "İŞVEREN işlerin gereğinden yavaş gitmesi … TAŞERON nam ve hesabına yapar."
  -- Yine iki yeni örnekte var, Vezirköprü'de yok; sarf gideri paragrafından
  -- hemen sonra basılıyor.
  add column if not exists yavas_gidis boolean not null default true,
  -- MADDE 05: "İşler TAŞERON nam ve hesabına yapılır ya da yaptırılır…" —
  -- YALNIZ Eskişehir'de var, o yüzden varsayılan kapalı.
  add column if not exists nam_hesabina boolean not null default false,
  -- MADDE 06 sarf gideri paragrafının SONU iki örnekte farklı:
  --   'teminat' → "TAŞERONDAN alınan teminat senedi İŞVEREN lehine gelir
  --                kaydedilebilir." (Bilecik + Eskişehir)
  --   'kesinti' → "TAŞERONA yapılacak olan ödemelerden kesilerek üçüncü
  --                şahıslara ödeme yapılabilir." (Vezirköprü)
  add column if not exists borc_yaptirimi text not null default 'teminat',
  -- MADDE 03, tablonun altı: revize/yeni birim fiyat tenzilat oranı (%25).
  -- Boşsa paragraf hiç basılmaz (Vezirköprü'de yok).
  add column if not exists tenzilat_orani numeric,
  -- MADDE 07: "geçici ve kesin kabule hazır" / yalnız "kabule hazır".
  add column if not exists gecici_kesin_kabul boolean not null default true,
  -- Madde başlığının yazımı. İki ayrı ev usulü var:
  --   'no_once'    → "3. MADDE - İŞİN BEDELİ:"      (Bilecik + Eskişehir)
  --   'madde_once' → "MADDE 03- İŞİN BEDELİ:"       (Vezirköprü)
  -- Yeni örneklerin biçimi varsayılan: metnin içindeki "3. Maddesinin a
  -- bendinde" atfı o yazımla okunuyor.
  add column if not exists baslik_bicimi text not null default 'no_once';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'sozlesmeler_borc_yaptirimi_check') then
    alter table public.sozlesmeler add constraint sozlesmeler_borc_yaptirimi_check
      check (borc_yaptirimi in ('teminat', 'kesinti'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'sozlesmeler_baslik_bicimi_check') then
    alter table public.sozlesmeler add constraint sozlesmeler_baslik_bicimi_check
      check (baslik_bicimi in ('no_once', 'madde_once'));
  end if;
end $$;
