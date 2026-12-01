-- İHALE KATILIMCISI: VERGİ / SGK BORCU SÜTUNLARI (01.12.2026)
--
-- "Tekliflerin Açılmasına İlişkin Tutanak" dosyasında her isteklinin yanında
-- "Vergi Borcu" ve "SGK Borcu" sütunları var. Bu bilgi tutanaktan okunuyordu ama
-- hiçbir yere YAZILMIYORDU: ihale kaydedilip tekrar açılınca uyarı kayboluyor,
-- dolayısıyla Excel/PDF çıktısında da görünmüyordu.
--
-- Bayrak değil METNİN KENDİSİ saklanıyor ("5.000 TL tutarını aşan borç
-- bulunmaktadır" / "Yoktur" / "Kontrol Edilmektedir"). Sebep: tutanaktaki ifade
-- idareden idareye değişiyor; ham metin dururken yarın kuralı düzeltmek mümkün,
-- boolean'a çevrilmiş veride eski karar donup kalıyor. Ekranda rozetin üstüne
-- gelince de tutanaktaki cümlenin aynısı gösteriliyor.

alter table public.ihale_katilimci
  add column if not exists vergi_borcu text,
  add column if not exists sgk_borcu   text;

comment on column public.ihale_katilimci.vergi_borcu is
  'Tutanaktaki "Vergi Borcu" hucresinin HAM metni. Borc var/yok karari kodda verilir.';
comment on column public.ihale_katilimci.sgk_borcu is
  'Tutanaktaki "SGK Borcu" hucresinin HAM metni. Borc var/yok karari kodda verilir.';

notify pgrst, 'reload schema';
