-- BİLDİRGE TAKİBİNE ŞANTİYE KOLONU
--
-- SORUN: personel_islem_takip bir işe giriş/çıkış mailinin hangi ŞANTİYE için
-- atıldığını saklamıyordu. Ana ekrandaki "bildirge bekleniyor" uyarısı şantiyeyi
-- personel_atama_gecmisi'nden TAHMİN ediyordu: "başlangıç tarihi = işlem tarihi"
-- olan atamayı bul. Aynı kişi aynı gün İKİ şantiyeye atanınca iki atama da
-- eşleşiyor ve kod rastgele birini alıyordu.
--
-- 05.12.2026'da bu görüldü: Tokat Niksar'a giren 17 kişiden 5'i (aynı gün Amasya
-- Merzifon'a da atanmış olanlar) uyarıda "Amasya Merzifon" adıyla listelendi.
-- Kullanıcı kendi gönderdiği 17 kişiyi listede bulamadı.
--
-- ÇÖZÜM: şantiye artık mail atılırken yazılır (app/api/bordro-mail-bulk).
-- Tahmin yalnızca eski kayıtlar için, "tahmin" olduğu ekranda belli edilerek kalır.
--
-- on delete set null: şantiye silinirse bildirge kaydı kaybolmasın, yalnız bağı kopsun.
alter table public.personel_islem_takip
  add column if not exists santiye_id uuid references public.santiyeler(id) on delete set null;

create index if not exists personel_islem_takip_santiye_idx
  on public.personel_islem_takip (santiye_id);

comment on column public.personel_islem_takip.santiye_id is
  'Mailin atıldığı şantiye. Gönderim anında yazılır. NULL ise ekran atamalardan tahmin eder ve bunu belirtir.';
