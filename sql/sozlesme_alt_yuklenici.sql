-- ALT YÜKLENİCİ (TAŞERONLUK) SÖZLEŞMESİ — ikinci sözleşme türü.
-- Örnek belge: "Vezirköprü Yer Teslim Sözleşmesi_2026.docx"
-- (TAŞERONLUK SÖZLEŞMESİ, 3 sayfa / 12 madde).
--
-- AYNI TABLO: tur = 'alt_yuklenici'. Taraflar, numara, tarih, yetkili il, ek
-- maddeler, imzalı tarama ve silme alanları iki türde de aynı; ayrışan kısım
-- aşağıdaki alanlar ve madde metinleri (bkz. sql/sozlesmeler.sql'deki gerekçe).
-- Hepsi NULL kabul ediyor: araç sözleşmelerinde bu sütunlar boş kalacak.

-- ——— MADDE 01: taraflarda E-MAIL ve TELEFON da basılıyor ———
-- Araç sözleşmesinde taraf bloğunda yoktu; taşeronluk sözleşmesinde var ve
-- MADDE 06'da tebligat adresi sayılıyor ("faksına, e-mail adresine veyahut PTT").
alter table public.firmalar add column if not exists eposta text;
alter table public.firmalar add column if not exists faks text;
comment on column public.firmalar.eposta is
  'Kurumsal iletişim e-postası — taşeronluk sözleşmesinde MADDE 01''de basılır (SMTP gönderici adresinden ayrı)';

alter table public.sozlesme_taraflar add column if not exists eposta text;

-- İDARE işin kendisine ait: aynı şantiyenin her taşeron sözleşmesinde aynı yazılır.
-- Bir kez girilsin, sonraki sözleşmelerde kendiliğinden gelsin (firmalar.vergi_dairesi deseni).
alter table public.santiyeler add column if not exists idare_adi text;
comment on column public.santiyeler.idare_adi is
  'İhaleyi yapan idare — taşeronluk sözleşmesinde MADDE 01''de "İDARE:" satırına basılır';

-- ——— MADDE 02: hangi işin hangi kalemleri ———
alter table public.sozlesmeler add column if not exists idare_adi text;
-- İş adı ve İKN şantiye kaydından gelir; ANLIK KOPYA olarak da yazılır ki
-- şantiye adı sonradan düzeltilse imzalanmış metin değişmesin.
alter table public.sozlesmeler add column if not exists is_adi text;
alter table public.sozlesmeler add column if not exists ihale_kayit_no text;
-- İŞVEREN ile İDARE arasındaki asıl sözleşmenin tarihi (bu sözleşmenin tarihi DEĞİL).
alter table public.sozlesmeler add column if not exists ana_sozlesme_tarihi date;
-- "Madde.03'ün 3. bendinde tabloda" — asıl sözleşmedeki atıf. Örnek belgeden
-- geliyor ama her işte aynı madde/bent olmayabilir, düzenlenebilir.
alter table public.sozlesmeler add column if not exists bend_atfi text;

-- ——— MADDE 03: taşeronun yüklenimindeki iş kalemleri ———
alter table public.sozlesmeler add column if not exists kisim_adi text;
-- Satır biçimi: [{ "no": text, "ad": text, "birim": text, "fiyat": number|null }]
-- jsonb, ayrı tablo değil: satırlar belgenin kendisi, sözleşmeyle tek işlemde
-- yazılmalı (bkz. sql/sozlesme_kalemleri.sql'deki aynı gerekçe).
alter table public.sozlesmeler add column if not exists is_kalemleri jsonb not null default '[]'::jsonb;
-- Tablonun altındaki serbest cümle ("… mahallelerinde yapılacak olan yer teslim işleri …").
alter table public.sozlesmeler add column if not exists kapsam_notu text;

-- ——— MADDE 04 ———
alter table public.sozlesmeler add column if not exists fiyat_farki boolean not null default false;
comment on column public.sozlesmeler.fiyat_farki is
  'MADDE 04: true → "Fiyat Farkı Ödenecektir", false → "Ödenmeyecektir"';

-- ——— MADDE 05 ———
alter table public.sozlesmeler add column if not exists baslama_gun integer;   -- imzadan sonra kaç gün içinde işe başlanacak
alter table public.sozlesmeler add column if not exists sure_gun integer;      -- işin tamamlanma süresi

-- ——— MADDE 06 ———
-- "4734 ve 4735 sayılı şartnameler ve <X> teknik şartnamesi esas alınır" — X işe göre değişiyor.
alter table public.sozlesmeler add column if not exists teknik_sartname text;
alter table public.sozlesmeler add column if not exists bildirim_gun integer;  -- adres/e-posta değişikliğinin bildirim süresi

-- ——— MADDE 08 ———
-- ÖRNEKTEKİ ARA ÖDEME PLANI KALIPTAN ÇIKARILDI (kullanıcı: "bu sadece bu
-- örnekteki bir şey, onu kaldıralım; eğer böyle bir sözleşme olursa eklenir").
-- Alan duruyor ama BOŞ: doldurulmazsa belgeye hiçbir şey basılmıyor.
alter table public.sozlesmeler add column if not exists odeme_plani text;
comment on column public.sozlesmeler.odeme_plani is
  'MADDE 08''e isteğe bağlı ara ödeme planı paragrafı. Boşsa basılmaz — kalıpta yok';

-- ——— MADDE 11 ———
-- Sözleşmenin ekleri, sırayla. Belgedeki "a,b,c…" bentleri bu listeden türüyor.
alter table public.sozlesmeler add column if not exists ekler text[] not null default '{}';

-- ——— Kapanış ———
alter table public.sozlesmeler add column if not exists nusha integer;         -- "2 (İki) nüsha olarak"

-- TAŞERONUN telefonu ve e-postası da belgeye basılıyor → ANLIK KOPYA olarak
-- sözleşmede duruyor (karsi_unvan/adres/vkn ile aynı gerekçe: defterdeki kayıt
-- sonradan değişse imzalanmış metin değişmesin).
alter table public.sozlesmeler add column if not exists karsi_telefon text;
alter table public.sozlesmeler add column if not exists karsi_eposta text;

-- ———————————————————————————————————————————————————————————————
-- İKİ ÖRNEK DAHA GELDİ: Eskişehir Seyitgazi ("Taşeronluk Sözleşmesi.docx",
-- 19.10.2026, 5 sayfa) ve Bilecik Pazaryeri ("Ek Sözleşme 2").
-- Kullanıcı: "ilk attığım sözleşmeye bağlı kalma."
--
-- İki belge arasında DEĞİŞEN ne varsa alan oldu; kalıp artık YENİ belgeye göre
-- (19.10.2026 tarihli, daha kapsamlı olan). Vezirköprü örneğindeki sade hâl de
-- çıkıyor: oranlar/alanlar boş bırakılınca o paragraflar basılmıyor.
-- ———————————————————————————————————————————————————————————————

-- MADDE 02: konunun kuyruğu belgeden belgeye değişiyor —
--   Vezirköprü: "Madde.03'ün 3. bendinde tabloda belirtilen iş kalemlerinden
--               2. Kısım Mühendislik İşleri'nin 11 ve 14 numaralı iş kalemleridir."
--   Seyitgazi : "Madde.03 a bendindeki tabloda belirtilen iş kalemleridir."
-- Tablodan ÜRETİLMİYOR: iki belgede iki ayrı cümle kurulmuş, uydurmak yerine
-- hazır gelen metin düzenleniyor.
alter table public.sozlesmeler add column if not exists konu_metni text;
alter table public.sozlesmeler drop column if exists bend_atfi;

-- MADDE 03 tablosunun sütun başlıkları da değişiyor
-- ("İş Kalemi No / Birim Fiyatı (TL)" ↔ "Sıra No / Taşeron Birim Fiyat (TL)").
alter table public.sozlesmeler add column if not exists kalem_no_basligi text;
alter table public.sozlesmeler add column if not exists kalem_fiyat_basligi text;

-- MADDE 04: fiyat farkı ÖDENMEYEBİLİR ya da ORANIYLA ödenir. Ek Sözleşme 2'nin
-- tek konusu bu oranın %75'ten %85'e çıkarılmasıydı — oran ayrı sütun olmalı.
alter table public.sozlesmeler add column if not exists fiyat_farki_orani numeric;
alter table public.sozlesmeler add column if not exists kdv_eklenir boolean not null default true;

-- MADDE 05 seçenekleri
alter table public.sozlesmeler add column if not exists isyeri_teslimi boolean not null default false;
alter table public.sozlesmeler add column if not exists sure_uzatimi_yansir boolean not null default false;
alter table public.sozlesmeler add column if not exists odenek_sarti boolean not null default false;

-- MADDE 06 seçenekleri (proje bazlı uzun şartlar ozel_sartlar'a giriyor)
alter table public.sozlesmeler add column if not exists allrisk boolean not null default false;
alter table public.sozlesmeler add column if not exists tevkifat boolean not null default false;

-- MADDE 08: avans ve hakediş ödeme süresi
alter table public.sozlesmeler add column if not exists avans boolean not null default false;

-- MADDE 09: teminat mektubu/senedi tutarları. Boşsa o paragraf basılmaz.
alter table public.sozlesmeler add column if not exists teminat_gecici numeric;
alter table public.sozlesmeler add column if not exists teminat_kesin numeric;

-- MADDE 10: iş programına uyulmamasının günlük cezası. Boşsa basılmaz.
alter table public.sozlesmeler add column if not exists gunluk_ceza numeric;

-- MADDE 12: "mahkemeleri ve icra daireleri" / "mahkemeleri ve mercileri"
alter table public.sozlesmeler add column if not exists merci_sozu text;

-- MADDE 08'deki ödeme süresi taşeronlukta BOŞ bırakılabiliyor (o cümle basılmasın
-- diye). Araç sözleşmesinde her zaman dolu gidiyor; varsayılan 45 duruyor.
alter table public.sozlesmeler alter column odeme_gun drop not null;
