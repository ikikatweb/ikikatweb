-- OKUMA GÜNÜNÜN KALANI — sayaç okunduktan SONRA aynı gün yapılan mesafe (28.11.2026).
--
-- NEDEN: Tahmin tabanı artık saat-dakika taşıyor ("09:40'ta 143.000 km yazdı"). Arvento'nun
-- günlük raporu ise bütün günün mesafesini tek sayı veriyor; o gün okumadan ÖNCE yapılan
-- yol da içinde. Eski kod bu yüzden okuma gününü tamamen atlıyordu — sabah okunan araç
-- öğleden sonra 200 km yapsa o 200 km tahmine HİÇ girmiyordu, kalıcı eksik sayım oluyordu.
--
-- NASIL: Güzergah noktalarında cihazın kendi sayacı (odo) ve noktanın saati var. Okuma
-- saatindeki odo ile günün son odo'su arasındaki FARK alınır. Fark olduğu için cihazın
-- sayacı araçtan sapsa bile (60 AHS 837'de 267 km geride, 60 AJ 465'te 34 km ileride)
-- sonuç etkilenmez.
--
-- NEDEN SUNUCUDA: noktalar sütunu ağır (tek günde 1.700 nokta, tabloda ~124 MB). Tarayıcıya
-- indirilmez; Postgres tek sayı döndürür.
--
-- DÖNEN kaynak alanı SESSİZ KALMAZ: 'guzergah' = kesin ölçüm, 'yok' = o güne ait nokta
-- bulunamadı. Çağıran taraf 'yok' gelince o günü hesaba katmadığını ekranda yazar.

create or replace function public.arac_gun_ici_mesafe(istekler jsonb)
returns table (anahtar text, mesafe numeric, kaynak text)
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  r        record;
  v_son    numeric;
  v_ilk    numeric;
  v_kesit  numeric;
begin
  for r in
    select x->>'anahtar' as a,
           upper(regexp_replace(x->>'plaka', '[^A-Za-z0-9]', '', 'g')) as p,
           (x->>'tarih')::date as t,
           (x->>'saat')::time  as s
    from jsonb_array_elements(istekler) x
  loop
    select max((n->>'odo')::numeric), min((n->>'odo')::numeric)
      into v_son, v_ilk
    from public.arac_arvento_guzergah g
    cross join lateral jsonb_array_elements(g.noktalar) n
    where upper(regexp_replace(g.plaka, '[^A-Za-z0-9]', '', 'g')) = r.p
      and g.rapor_tarihi = r.t;

    if v_son is null then
      anahtar := r.a; mesafe := null; kaynak := 'yok';
      return next;
      continue;
    end if;

    select max((n->>'odo')::numeric)
      into v_kesit
    from public.arac_arvento_guzergah g
    cross join lateral jsonb_array_elements(g.noktalar) n
    where upper(regexp_replace(g.plaka, '[^A-Za-z0-9]', '', 'g')) = r.p
      and g.rapor_tarihi = r.t
      and (n->>'saat')::time <= r.s;

    -- Okuma o günün ilk noktasından önceyse kesit yok: günün tamamı okumadan sonradır.
    anahtar := r.a;
    mesafe  := greatest(v_son - coalesce(v_kesit, v_ilk), 0);
    kaynak  := 'guzergah';
    return next;
  end loop;
end;
$$;

revoke all on function public.arac_gun_ici_mesafe(jsonb) from public;
grant execute on function public.arac_gun_ici_mesafe(jsonb) to service_role;
