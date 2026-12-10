-- Kısmi teklifli ihaleler: aynı İhale Kayıt Numarası altında birden çok kısım
-- (alt iş) açılıyor. Her kısmın kendi yaklaşık maliyeti, kendi istekli listesi ve
-- kendi sınır değeri var. Panel her kısmı AYRI ihale kaydı olarak tutar; bu iki
-- kolon kaydın hangi kısma ait olduğunu söyler.
--   kisim_no     : tutanaktaki sıra (1, 2, 3...)
--   kisim_toplam : o ihaledeki toplam kısım sayısı
-- Kısmi olmayan ihalelerde ikisi de NULL kalır.
alter table public.ihale add column if not exists kisim_no integer;
alter table public.ihale add column if not exists kisim_toplam integer;
