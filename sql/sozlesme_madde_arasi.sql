-- EK MADDE ARAYA GİREBİLSİN + KALIP MADDEYE EK AÇIKLAMA
--
-- 1) EK MADDENİN YERİ (ek_maddeler[].sonra)
-- Ek madde artık yalnız sona değil ARAYA da giriyor (kullanıcı: "madde 3 ile
-- madde 4 arasına madde ekleyip eski madde 4'ü 5, 5'i 6 yapmalıyız"). Yer bilgisi
-- jsonb satırının içinde (`sonra`: kaçıncı kalıp maddeden sonra), o yüzden ayrı
-- sütun gerekmiyor; eski kayıtlarda alan yok ve "sona" sayılıyor.
--
-- 2) KALIP MADDEYE EK AÇIKLAMA (madde_notlari)
-- Numarası olmayan ek: kalıp maddenin sonuna eklenen serbest paragraf
-- (kullanıcı: "MADDE 03-04 bölümünde de yeni veri ekleyebilmeliyiz, + koyalım").
-- Ek maddeden farkı: numara almaz, kendi başlığı yoktur, ait olduğu maddenin
-- içinde kalır — bu yüzden sonraki maddelerin numarasını da kaydırmaz.
--
-- Satır biçimi: [{ "madde": 3, "metin": "…" }]  (madde = KALIPTAKİ sıra numarası,
-- basılan numara değil: araya madde girince atıf kaymasın).
alter table public.sozlesmeler
  add column if not exists madde_notlari jsonb not null default '[]'::jsonb;

comment on column public.sozlesmeler.madde_notlari is
  'Kalıp maddelerin sonuna eklenen serbest paragraflar: [{madde, metin}]. madde = kalıptaki sıra no';
