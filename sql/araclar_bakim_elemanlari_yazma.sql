-- ONERILEN BAKIM ELEMANLARI SAYFASINDAN YAZMA (16.12.2026)
--
-- Liste salt okunurdu, elemanlar yalniz arac kartindan yaziliyordu. Filtre
-- numaralari yetkili servisten toplu geliyor; 50 arac icin karti tek tek acmak
-- yerine listede hucreye tiklayip yaziliyor. Veri ayni: araclar.bakim_elemanlari.
--
-- Bu yuzden "arac-bakim-bakim-elemanlari" modulu araclar tablosunun YAZMA
-- modulleri arasina giriyor. sql/rls_yetki.sql icindeki dizi de guncellendi;
-- burasi o dosyayi bastan calistirmadan yalniz araclar kurallarini yeniliyor.
--
-- Okuma kurali degismiyor (oturum acan herkes).

do $$
declare
  pol  record;
  mods text[] := array[
    'yonetim-araclar','araclar-sigorta-muayene','arac-bakim',
    'arac-bakim-bakim-elemanlari','araclar-arvento-raporu',
    'puantaj-arac','yakit','yonetim-firmalar'
  ];
begin
  for pol in select polname from pg_policy where polrelid = 'public.araclar'::regclass loop
    execute format('drop policy %I on public.araclar', pol.polname);
  end loop;

  execute 'alter table public.araclar enable row level security';

  execute 'create policy araclar_sel on public.araclar for select to authenticated using (true)';
  execute format(
    'create policy araclar_ins on public.araclar for insert to authenticated with check (public.modul_izni(%L, ''ekle''))',
    mods);
  execute format(
    'create policy araclar_upd on public.araclar for update to authenticated using (public.modul_izni(%L, ''duzenle'')) with check (public.modul_izni(%L, ''duzenle''))',
    mods, mods);
  execute format(
    'create policy araclar_del on public.araclar for delete to authenticated using (public.modul_izni(%L, ''sil''))',
    mods);
end $$;

notify pgrst, 'reload schema';
