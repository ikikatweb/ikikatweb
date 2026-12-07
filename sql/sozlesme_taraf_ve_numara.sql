-- SÖZLEŞME — karşı taraf defteri, otomatik numara, kiralama tipi.
-- (İlk kurulum: sql/sozlesmeler.sql)

-- ———————————————————————————————————————————————————————————————
-- 1) KİRALAYAN tarafının vergi dairesi artık FİRMA KAYDINDA.
--
-- Önce sözleşmede tutuluyordu; her sözleşmede yeniden yazmak gerekiyordu.
-- Vergi dairesi firmanın kalıcı bilgisi, sözleşmeye özgü değil: firma seçilince
-- VKN ve adresle birlikte otomatik gelsin.
-- ———————————————————————————————————————————————————————————————
alter table public.firmalar add column if not exists vergi_dairesi text;
comment on column public.firmalar.vergi_dairesi is
  'Bağlı olunan vergi dairesi (ör. "Tokat V.D.") — sözleşmelerde VKN ile birlikte basılır';

-- ———————————————————————————————————————————————————————————————
-- 2) SÖZLEŞME TARAFLARI — kiraya veren / alt yüklenici firmaları.
--
-- NİYE public.firmalar'A YAZILMIYOR: firmalar BİZİM firmalarımız. SMTP şifresi,
-- antet, kaşe, logo orada duruyor ve panelin her yerindeki firma listeleri
-- (yazışmalar, araçlar, ihale, bordro) o tablodan besleniyor. Karşı tarafı oraya
-- eklemek, kiraladığımız firmayı "bizim firma" gibi her açılır listede gösterirdi.
-- ———————————————————————————————————————————————————————————————
create table if not exists public.sozlesme_taraflar (
  id            uuid primary key default gen_random_uuid(),
  unvan         text        not null,
  adres         text,
  vergi_no      text,
  vergi_dairesi text,
  aktif         boolean     not null default true,  -- çalışılmayan firma silinmez, pasife alınır
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

comment on table public.sozlesme_taraflar is
  'Sözleşmelerde karşı taraf olan firmalar (kiraya veren / alt yüklenici). Bizim firmalarımız public.firmalar''da';

-- Aynı firma iki kez girilmesin. Türkçe harflerde upper() tam doğru çalışmadığı
-- için lower() ile; amaç kazara tekrarı önlemek (public.avukatlar ile aynı desen).
create unique index if not exists sozlesme_taraflar_unvan_uq
  on public.sozlesme_taraflar (lower(unvan));

alter table public.sozlesme_taraflar enable row level security;
drop policy if exists "sozlesme_taraflar_authenticated_all" on public.sozlesme_taraflar;
create policy "sozlesme_taraflar_authenticated_all"
  on public.sozlesme_taraflar for all to authenticated using (true) with check (true);

-- ———————————————————————————————————————————————————————————————
-- 3) SÖZLEŞME: taraf bağlantısı, kiralama tipi, otomatik numara
-- ———————————————————————————————————————————————————————————————

-- Bağlantı + ANLIK KOPYA birlikte: karsi_unvan/adres/vkn sütunları duruyor.
-- Defterdeki firma sonradan düzeltilirse ya da silinirse, İMZALANMIŞ sözleşmenin
-- metni değişmesin — belgeye ne basıldıysa o kalsın (icra.avukat_adi ile aynı desen).
alter table public.sozlesmeler
  add column if not exists taraf_id uuid references public.sozlesme_taraflar(id) on delete set null;
alter table public.sozlesmeler add column if not exists karsi_vergi_dairesi text;

-- MADDE 02 ve MADDE 05 bu seçime göre yazılıyor: 'arac' → "Araç Kirası" /
-- "KİRALANACAK ARAÇ PLAKASI", 'is_makinesi' → "İş Makinesi Kirası" /
-- "KİRALANACAK İŞ MAKİNESİ PLAKASI".
alter table public.sozlesmeler
  add column if not exists kiralama_tipi text not null default 'arac';
comment on column public.sozlesmeler.kiralama_tipi is
  'arac | is_makinesi — MADDE 02 konusunu ve MADDE 05 başlığını belirler';

-- OTOMATİK NUMARA: firma başına 1, 2, 3… sozlesme_no ise basılan metin
-- ("KAT-1"). İkisi de tutuluyor: kısa ad sonradan değişirse eski sözleşmenin
-- numarası değişmesin (anlık kopya), sıradaki numara yine sira_no'dan bulunsun.
alter table public.sozlesmeler add column if not exists sira_no integer;

-- AYNI NUMARA İKİ KEZ VERİLMESİN. İki kişi aynı anda sözleşme açarsa ikisi de
-- aynı sırayı hesaplayabilir; o durumda ikinci kayıt HATA VERİP durmalı, sessizce
-- aynı numarayı almamalı (iki sözleşme "KAT-7" olurdu ve kimse fark etmezdi).
create unique index if not exists sozlesmeler_firma_sira_uq
  on public.sozlesmeler (firma_id, sira_no) where sira_no is not null;

-- Sayfa sayısı artık ÖLÇÜLÜYOR (belge yüksekliği / A4 baskı alanı), elle girilmiyor.
-- Tablo henüz boş olduğu için sütun kaldırılıyor; veri kaybı yok.
alter table public.sozlesmeler drop column if exists sayfa_sayisi;

-- ———————————————————————————————————————————————————————————————
-- 4) YETKİLİ MAHKEME İLİ de firma kaydında.
--
-- Vergi dairesiyle aynı gerekçe: firmanın kalıcı bilgisi, her sözleşmede
-- yeniden yazılmasın. Firma adresinden ÇIKARILMIYOR — adres serbest metin ve
-- "Karşıyaka Mah. ... Merkez/TOKAT" gibi biçimlerden il tahmin etmek, yanlış
-- mahkeme yazmak demek olurdu. Sözleşmede alan yine düzenlenebilir: tarafların
-- başka bir il üzerinde anlaştığı sözleşme olabilir.
-- ———————————————————————————————————————————————————————————————
alter table public.firmalar add column if not exists yetkili_il text;
comment on column public.firmalar.yetkili_il is
  'Sözleşmelerde MADDE 07 yetkili mahkeme ili (ör. "TOKAT") — sözleşmede düzenlenebilir';
