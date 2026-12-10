-- YEDEK LASTİK STOĞU — elde duran lastikler (10.12.2026).
--
-- NEDEN: araçlara fazladan lastik alınıyor, "hangi ölçüden kaç tane var"
-- hiçbir yerde yazmıyordu; aynı ölçü ikinci kez alınıyor ya da elde dururken
-- yenisi isteniyordu. Ayarlar → Araç Lastikleri ekranında araç tiklerinin
-- altında listelenir.
--
-- YER ALANI: hangi lastik nerede duruyor — aranan ölçü bulunduğunda nereye
-- gidileceği bilinsin diye. Serbest metin, önceki kayıtlardan öneri verilir.
--
-- ARAÇLA BAĞ YOK: stok "şu ölçüden şu kadar var" demektir, hangi araca
-- takılacağı alınırken belli olmuyor. Bağ kurulmadı ki uydurma eşleşme olmasın.
--
-- ÜRETİM YILI ile ALINMA TARİHİ AYRI: lastiğin DOT yılı (kaç yıllık ürün) ile
-- bizim satın aldığımız tarih başka şeyler; depoda bekleyen eski üretimi
-- ayırmak için ikisi birden tutuluyor.
--
-- YETKİ: Araçlar modülüne bağlı (ayrı modül anahtarı açılmadı). Yazma izin
-- matrisinden geçer, yetkisiz yazma nöbetçide 42501 ile patlar — sessizce
-- süzülüp "kaydedildi" denmesin (sql/rls_yetki_nobetci.sql).

create table if not exists public.lastik_stok (
  id            uuid primary key default gen_random_uuid(),
  olcu          text not null,
  marka         text,
  adet          integer not null default 1 check (adet > 0),
  uretim_yili   integer check (uretim_yili between 1980 and 2100),
  alinma_tarihi date,
  -- NEREDE DURUYOR: serbest metin. Depo adı, şantiye, araç plakası ya da
  -- "Ahmet'in garajı" — önceden bilinen bir liste olmadığı için seçenek
  -- dayatılmadı; ekranda daha önce yazılanlar öneri olarak çıkar.
  yer           text,
  ekleyen_by    uuid references public.kullanicilar(id) on delete set null,
  ekleyen_ad    text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

comment on table  public.lastik_stok         is 'Elde duran yedek lastikler: olcu bazinda adet';
comment on column public.lastik_stok.olcu    is 'Lastik olcusu, orn. 205/55 R16';
comment on column public.lastik_stok.uretim_yili   is 'Lastigin uretim (DOT) yili';
comment on column public.lastik_stok.alinma_tarihi is 'Bizim satin aldigimiz tarih';
comment on column public.lastik_stok.yer is 'Lastiklerin muhafaza edildigi yer (depo, santiye, arac...)';

create index if not exists lastik_stok_olcu_idx on public.lastik_stok (olcu);

-- EKLEYEN DAMGASI + updated_at: kim yazdi veritabaninda tutulur, panel gondermez.
create or replace function public.lastik_stok_damga()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_kid uuid;
  v_ad  text;
begin
  if TG_OP = 'UPDATE' then
    NEW.updated_at := now();
  end if;

  select k.id, k.ad_soyad into v_kid, v_ad
  from public.kullanicilar k
  where k.auth_id = auth.uid();

  if TG_OP = 'INSERT' and v_kid is not null then
    NEW.ekleyen_by := v_kid;
    NEW.ekleyen_ad := v_ad;
  end if;

  return NEW;
end;
$$;

drop trigger if exists lastik_stok_damga_trg on public.lastik_stok;
create trigger lastik_stok_damga_trg
  before insert or update on public.lastik_stok
  for each row execute function public.lastik_stok_damga();

alter table public.lastik_stok enable row level security;

drop policy if exists lastik_stok_sel on public.lastik_stok;
create policy lastik_stok_sel on public.lastik_stok
  for select to authenticated using (true);

drop policy if exists lastik_stok_ins on public.lastik_stok;
create policy lastik_stok_ins on public.lastik_stok
  for insert to authenticated
  with check (public.modul_izni(array['yonetim-araclar'], 'ekle'));

drop policy if exists lastik_stok_upd on public.lastik_stok;
create policy lastik_stok_upd on public.lastik_stok
  for update to authenticated using (true) with check (true);

drop policy if exists lastik_stok_del on public.lastik_stok;
create policy lastik_stok_del on public.lastik_stok
  for delete to authenticated using (true);

drop trigger if exists aa_yetki_nobetci on public.lastik_stok;
create trigger aa_yetki_nobetci before update or delete on public.lastik_stok
  for each row execute function public.yetki_nobetci('{yonetim-araclar}');

notify pgrst, 'reload schema';
