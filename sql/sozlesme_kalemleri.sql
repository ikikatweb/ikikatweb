-- SÖZLEŞME — MADDE 05 artık ÇOK SATIRLI: bir sözleşmeyle birden fazla araç
-- ve/veya iş makinesi kiralanabiliyor, kira bedeli de her satırın kendisinde.
-- (Önceki kurulum: sql/sozlesmeler.sql, sql/sozlesme_taraf_ve_numara.sql)
--
-- NİYE AYRI TABLO DEĞİL, JSONB:
-- Bu satırlar sözleşme metninin KENDİSİ — belgeye ne basıldıysa o. Ayrı tabloda
-- tutulsa sözleşme kaydedilip satırları yazılamadığında yarım bir belge kalırdı;
-- jsonb ile sözleşme ve içeriği tek işlemde yazılıyor. Aynı desen panelde
-- santiyeler.teknik_personeller ve firmalar.yetkililer'de de kullanılıyor.
--
-- Satır biçimi: [{ "tip": "arac" | "is_makinesi",
--                 "plaka": text|null, "cinsi": text|null, "kira": number|null }]
alter table public.sozlesmeler
  add column if not exists kalemler jsonb not null default '[]'::jsonb;

comment on column public.sozlesmeler.kalemler is
  'MADDE 05 satırları: [{tip, plaka, cinsi, kira}]. Sözleşmenin konusu (MADDE 02) ve MADDE 05 başlığı bu satırların tiplerinden türetilir';

-- ESKİ TEK-SATIR SÜTUNLARI KALKIYOR.
-- Tablo henüz boş (0 kayıt), veri kaybı yok. Bırakılsalardı iki ayrı doğru
-- kaynak olurdu: biri "aracın plakası", diğeri "araçların plakaları".
--   · plaka / makine_cinsi / aylik_kira → kalemler satırlarına taşındı
--   · kiralama_tipi → tek bir tip yok artık; satırların tiplerinden türetiliyor
--     (ikisi birden varsa "Araç ve İş Makinesi Kiralama")
alter table public.sozlesmeler drop column if exists plaka;
alter table public.sozlesmeler drop column if exists makine_cinsi;
alter table public.sozlesmeler drop column if exists aylik_kira;
alter table public.sozlesmeler drop column if exists kiralama_tipi;

-- ———————————————————————————————————————————————————————————————
-- olusturan_id YANLIŞ TABLOYA bağlıydı: auth.users(id).
--
-- Panelin kullanıcı kaydı public.kullanicilar ve onun id'si auth.users'taki
-- id'den FARKLI — tabloda ayrı bir auth_id sütunu var, 27 kullanıcının
-- hiçbirinde id'ler örtüşmüyor. Arayüz kullanici.id gönderdiği için HER
-- sözleşme kaydı yabancı anahtar ihlaliyle düşüyordu ("Kaydedilemedi").
-- Karşılaştırma: banka_yazismalari.olusturan_id'de hiç FK yok.
-- ———————————————————————————————————————————————————————————————
alter table public.sozlesmeler drop constraint if exists sozlesmeler_olusturan_id_fkey;
alter table public.sozlesmeler
  add constraint sozlesmeler_olusturan_id_fkey
  foreign key (olusturan_id) references public.kullanicilar(id) on delete set null;
