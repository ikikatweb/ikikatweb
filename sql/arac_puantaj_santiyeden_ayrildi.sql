-- ARAÇ PUANTAJI: "Şantiyeden ayrıldı" durumu
--
-- Aracın şantiyeyi TAM OLARAK hangi gün terk ettiğini puantajın kendisinde
-- işaretleyebilmek için yeni bir durum. Arayüzde bu durum seçilince araç aynı
-- anda şantiye atamasından da düşürülür (araclar.santiye_id = null), böylece
-- ayrılış tarihi puantaj ızgarasında kalıcı olarak görünür.
--
-- Açıklama arayüzde ZORUNLU tutulur (nereye gitti / niçin ayrıldı).
alter table public.arac_puantaj drop constraint if exists arac_puantaj_durum_check;
alter table public.arac_puantaj add constraint arac_puantaj_durum_check
  check (durum = any (array[
    'calisti'::text, 'yarim_gun'::text, 'calismadi'::text, 'arizali'::text,
    'operator_yok'::text, 'tatil'::text, 'dis_gorev'::text, 'santiyeden_ayrildi'::text
  ]));
notify pgrst, 'reload schema';
