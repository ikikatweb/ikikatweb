-- YEDEK LASTİĞİN ARACI (11.12.2026).
--
-- lastik_stok.sql'de "ARAÇLA BAĞ YOK" yazıyordu: stok alınırken hangi araca
-- takılacağı belli olmuyor diye bağ kurulmamıştı. Uygulamada bazı yedekler
-- sökülüp saklanan takımlar — hangi aracın olduğu BELLİ. O yüzden araç bağı
-- eklendi.
--
-- ZORUNLU DEĞİL ve TAHMİN EDİLMEZ: boşsa "belirsiz"dir, ölçü benziyor diye
-- araca bağlanmaz. Bağı yalnız kullanıcı listeden seçerek kurar.
--
-- Plaka KOPYALANMAZ, araç kaydına bağlanır: plaka değişirse ekranda kendiliğinden
-- güncel görünsün. Araç silinirse kayıt kalır, bağ düşer (set null) — elde duran
-- lastik, aracı kayıttan çıkınca yok olmaz.

alter table public.lastik_stok
  add column if not exists arac_id uuid references public.araclar(id) on delete set null;

create index if not exists lastik_stok_arac_idx on public.lastik_stok (arac_id);

comment on column public.lastik_stok.arac_id is
  'Hangi aracin yedegi (opsiyonel); BOS = belirsiz, tahmin edilmez';

notify pgrst, 'reload schema';
