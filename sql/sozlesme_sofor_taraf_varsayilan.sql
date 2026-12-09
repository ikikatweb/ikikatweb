-- ARAÇ SÖZLEŞMESİ — şoförü/operatörü sağlayan tarafın varsayılanı değişti.
--
-- Şoförü genelde aracın SAHİBİ (kiraya veren) buluyor; form da artık böyle
-- açılıyor. Kolonun varsayılanı 'kiralayan' kalmıştı, panelle aynı olsun diye
-- güncelleniyor. VERİ DEĞİŞMİYOR: mevcut satırların değerine dokunulmuyor,
-- yalnız bundan sonraki (alan verilmeden yapılan) eklemeler etkilenir.
alter table public.sozlesmeler
  alter column sofor_taraf set default 'kiraya_veren';
