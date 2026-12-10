-- YEDEK LASTİK STOĞUNA MEVSİM (10.12.2026).
--
-- ZORUNLU DEĞİL: elde duran lastiğin mevsimi her zaman bilinmiyor ya da fark
-- etmiyor. Boş bırakılırsa ekranda "Belirtilmemiş" görünür — "dört mevsim"
-- sayılmaz, uydurulmaz.

alter table public.lastik_stok
  add column if not exists mevsim text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'lastik_stok_mevsim_chk'
  ) then
    alter table public.lastik_stok
      add constraint lastik_stok_mevsim_chk
      check (mevsim is null or mevsim in ('yazlik', 'kislik', 'dort_mevsim'));
  end if;
end $$;

comment on column public.lastik_stok.mevsim is
  'yazlik / kislik / dort_mevsim; BOS = belirtilmemis (dort mevsim demek degil)';

notify pgrst, 'reload schema';
