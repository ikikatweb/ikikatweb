-- GERİYE DÖNÜK: okumayı kimin yazdığını kayıt geçmişinden doldur (28.11.2026).
--
-- son_okuma_by/son_okuma_ad sütunları bugün eklendi; daha önce yazılmış okumalarda boş.
-- Ama kayıt geçmişi tetikleyicisi son_okuma_tarihi DEĞİŞİKLİĞİNİ kullanıcısıyla birlikte
-- yazıyor (guncel_gosterge'i atlıyor, son_okuma_tarihi'ni atlamıyor). Okumanın anı ile
-- geçmişteki yeni_deger birebir eşleşiyorsa yazan kesindir — tahmin yürütmüyoruz.
--
-- Eşleşme bulunamayan araçta sütunlar BOŞ KALIR: ipucunda "yazan kayıtlı değil" yazar.
-- Uydurma bir ad yazmak, kimin sorumlu olduğunu yanlış göstermek olurdu.

update public.araclar a
   set son_okuma_by = k.kullanici_id,
       son_okuma_ad = k.kullanici_ad
  from (
    select distinct on (g.kayit_id, g.yeni_deger)
           g.kayit_id, g.yeni_deger::timestamptz as an, g.kullanici_id, g.kullanici_ad
      from public.kayit_gecmisi g
     where g.tablo = 'araclar'
       and g.alan = 'son_okuma_tarihi'
       and g.kullanici_id is not null
       and g.yeni_deger is not null
     order by g.kayit_id, g.yeni_deger, g.tarih asc
  ) k
 where a.id::text = k.kayit_id
   and a.son_okuma_tarihi = k.an
   and a.son_okuma_by is null;

-- ARAÇ YENİ EKLENDİYSE: alan bazlı satır yoktur, geçmişte yalnız "ekleme" satırı vardır.
-- Okuma anı aracın OLUŞTURULMA anına denk geliyorsa yazan, aracı ekleyen kişidir. Pay 5 dk:
-- okuma anını tarayıcı (form gönderilirken), ekleme satırını sunucu damgalıyor; 20 ADU 078
-- kaydında arada 68 saniye vardı. Eşleşme kayıt bazında olduğu için yanlış kişiye yazılamaz.
update public.araclar a
   set son_okuma_by = k.kullanici_id,
       son_okuma_ad = k.kullanici_ad
  from (
    select distinct on (g.kayit_id)
           g.kayit_id, g.tarih, g.kullanici_id, g.kullanici_ad
      from public.kayit_gecmisi g
     where g.tablo = 'araclar'
       and g.islem = 'ekleme'
       and g.kullanici_id is not null
     order by g.kayit_id, g.tarih asc
  ) k
 where a.id::text = k.kayit_id
   and a.son_okuma_by is null
   and a.son_okuma_tarihi is not null
   and abs(extract(epoch from (a.son_okuma_tarihi - a.created_at))) <= 300
   and abs(extract(epoch from (k.tarih - a.created_at))) <= 300;
