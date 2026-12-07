-- SÖZLEŞME — serbest EK MADDELER ve İMZALI TARAMA.
-- (Önceki kurulum: sql/sozlesmeler.sql, sql/sozlesme_taraf_ve_numara.sql,
--  sql/sozlesme_kalemleri.sql, sql/sozlesme_telefon.sql)

-- ———————————————————————————————————————————————————————————————
-- 1) EK MADDELER — kalıpta olmayan, o sözleşmeye özgü maddeler.
--
-- MADDE 06'daki "özel şartlar" bir imli LİSTE; buradakiler ise kendi başlığı
-- olan tam madde (MADDE 09, 10 …). İkisi ayrı tutuluyor çünkü belgede ayrı
-- biçimde basılıyorlar.
--
-- NEREYE GİRERLER: MADDE 08 (fesih) ile YÜRÜRLÜK maddesinin ARASINA. Yürürlük
-- maddesi sözleşmeyi kapatan madde ("… ve N maddeden ibaret olup … imzalanmıştır");
-- arkasına madde eklenirse o cümle metnin ortasında kalır ve kendisini saymayan
-- bir sayı yazar. Bu yüzden ekler 09'dan başlıyor, YÜRÜRLÜK en son numarayı
-- alıyor ve madde sayısı 8 + ek sayısı + 1 olarak basılıyor.
--
-- Satır biçimi: [{ "baslik": text|null, "metin": text }]
alter table public.sozlesmeler
  add column if not exists ek_maddeler jsonb not null default '[]'::jsonb;

comment on column public.sozlesmeler.ek_maddeler is
  'Kalıpta olmayan ek maddeler: [{baslik, metin}]. MADDE 08 ile YÜRÜRLÜK arasına, 09''dan başlayarak basılır';

-- ———————————————————————————————————————————————————————————————
-- 2) İMZALI TARAMA — karşılıklı imzalandıktan sonra belgenin taraması.
--
-- Panelden üretilen metin TASARI; hukuken geçerli olan ıslak imzalı nüshadır.
-- Tarama sözleşme kaydının yanında dursun ki listede "bu imzalandı mı" sorusu
-- bir bakışta cevaplanabilsin.
--
-- KOVA: "sozlesmeler" — ÖZEL (public = false), proje kuralı. Dosya adresi eski
-- genel biçimde kaydediliyor (panelin her yerinde öyle); görüntülerken
-- dosyaUrl() ile /api/dosya geçidinden geçilir, sunucuda storageIndir() ile inilir.
alter table public.sozlesmeler add column if not exists imzali_url text;
alter table public.sozlesmeler add column if not exists imzali_ad text;
alter table public.sozlesmeler add column if not exists imzali_tarih timestamptz;
alter table public.sozlesmeler add column if not exists imzali_yukleyen text;

comment on column public.sozlesmeler.imzali_url is
  'Karşılıklı imzalı nüshanın taraması (kova: sozlesmeler, ÖZEL). Arayüzde dosyaUrl() ile açılır';
comment on column public.sozlesmeler.imzali_ad is
  'Yüklenen dosyanın adı — listede ve bağlantı başlığında gösterilir';
