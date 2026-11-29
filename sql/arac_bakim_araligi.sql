-- BAKIM ARALIĞI ARACIN KENDİ KARTINDA (30.11.2026).
--
-- NEDEN: "sıradaki bakım km/saat"i her bakım kaydında insan elle yazıyordu. Hedef sayı
-- yazıldığı için aralık kayıt kayıt oynuyordu: aynı araçta bir kayıtta 10.000 km, başka
-- kayıtta 13.816 km (155.000 hedefi yazılmış), bir iş makinesinde 234 sa, ötekinde 295 sa.
-- Bakım formunda yalnız iş makinesine sabit 250 saat öneriliyordu (koda gömülü), km'li
-- araçta hiçbir öneri yoktu.
--
-- ARTIK: aralık araç kartında bir kez tanımlanır (iş makinesinde SAAT, araçta KM), bakım
-- kaydedilirken sıradaki bakım = o bakımda okunan değer + aralık olarak kendiliğinden
-- dolar. Tarih de bakım tarihi + gün (varsayılan 365). İkisi de gerektiğinde elle
-- değiştirilebilir — istisna her zaman olur, kilitlemek yerine doğru değeri hazır veriyoruz.
--
-- BOŞ BIRAKILABİLİR: aralığı tanımlanmamış araçta öneri YAPILMAZ. Uydurma bir sayı
-- yazmaktansa alan boş kalır, bakım formu "bu araçta bakım aralığı tanımlı değil" der.

alter table public.araclar
  add column if not exists bakim_araligi     numeric,
  add column if not exists bakim_araligi_gun integer;

comment on column public.araclar.bakim_araligi is
  'Periyodik bakim araligi — sayac_tipi saat ise SAAT, km ise KM. Bos ise oneri yapilmaz.';
comment on column public.araclar.bakim_araligi_gun is
  'Periyodik bakim araliginin gun karsiligi (bos ise 365 varsayilir).';

-- ── MEVCUT ARAÇLARA İLK DOLUM (30.11.2026'da çalıştırıldı) ──
-- Aralık, her aracın SON bakım kaydındaki "sıradaki hedef − o günkü sayaç" farkından
-- çıkarıldı. YALNIZ TEMİZ ÇIKANLAR yazıldı: km'de 1.000'in, saatte 50'nin katı olanlar
-- (10.000 / 15.000 / 20.000 km · 150 / 200 / 250 / 300 sa) — 18 araç.
-- Tuhaf çıkanlar (13.816 · 14.600 · 17.490 · 19.045 · 20.441 km · 234 · 295 sa) hedef
-- sayının elle yazılmasından doğmuştu, aralık değil; onlara DOKUNULMADI, boş kaldı.
-- Kullanıcı onayı 30.11.2026. "is null" koşulu: elle girilen değeri asla ezmez.
with son as (
  select distinct on (b.arac_id)
         b.arac_id, b.km, b.sonraki_bakim_km
  from arac_bakim b
  where b.tip = 'bakim'
  order by b.arac_id, b.bakim_tarihi desc, b.created_at desc
), hesap as (
  select s.arac_id, a.sayac_tipi, (s.sonraki_bakim_km - s.km) as aralik
  from son s
  join araclar a on a.id = s.arac_id
  where s.km is not null and s.sonraki_bakim_km is not null and s.sonraki_bakim_km > s.km
)
update araclar a
set bakim_araligi = h.aralik
from hesap h
where a.id = h.arac_id
  and a.bakim_araligi is null
  and ((h.sayac_tipi = 'km' and h.aralik % 1000 = 0)
    or (h.sayac_tipi = 'saat' and h.aralik % 50 = 0));
