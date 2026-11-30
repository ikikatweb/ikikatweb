-- TAMİRAT / YEDEK PARÇA KAYDI "SIRADAKİ BAKIM" TUTMAZ (30.11.2026).
--
-- Kural: tamir ve yedek parça kayıtları yalnız GEÇMİŞE DÖNÜK bilgidir; bir sonraki
-- bakımın km/saat hedefini ve tarihini yalnız BAKIM kaydı taşır.
--
-- Form bunu zaten uyguluyordu (tip bakım değilse null yazıyor), ama kayıt sonradan
-- başka bir yoldan (SQL ile tip düzeltmesi gibi) tamirata çevrilince eski hedef
-- üzerinde kalıyordu: 34-00-24-7675'in 13.07.2026 tarihli kaydı bakımdan tamirata
-- çevrilmişti ve 1600 sa / 12.07.2027 hedefini taşımaya devam ediyordu. Listede
-- "bakım yapılacak" gibi görünüyordu. Bu tetik nereden gelirse gelsin temizler.

create or replace function public.arac_bakim_sonraki_temizle()
returns trigger
language plpgsql
as $$
begin
  if coalesce(new.tip, 'bakim') <> 'bakim' then
    new.sonraki_bakim_km := null;
    new.sonraki_bakim_tarihi := null;
  end if;
  return new;
end;
$$;

drop trigger if exists arac_bakim_sonraki_temizle_t on public.arac_bakim;

create trigger arac_bakim_sonraki_temizle_t
  before insert or update on public.arac_bakim
  for each row
  execute function public.arac_bakim_sonraki_temizle();
