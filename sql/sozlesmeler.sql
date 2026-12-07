-- SÖZLEŞMELER — Büro Yönetimi > Sözleşme sekmesi.
--
-- Kiralanan iş makinesi/araç ve (sonra) alt yüklenici sözleşmeleri panelden
-- üretilsin: değişken bilgiler girilir, sözleşme metni otomatik yazılır.
-- Örnek alınan belge: "06 FIP 699 Sözleşme iş makinesi ve araç sözleşmesi.pdf"
-- (KİRA SÖZLEŞMESİ, 2 sayfa / 9 madde).
--
-- TÜR SÜTUNU: iki sözleşme çeşidi aynı tabloda. Alanların çoğu ortak (taraflar,
-- bedel, ödeme, yer, tarih); ayrışan kısım madde metinleri. Ayrı tablo açmak
-- listeyi, aramayı ve yetkiyi ikiye bölerdi.
create table if not exists public.sozlesmeler (
  id            uuid primary key default gen_random_uuid(),
  tur           text        not null default 'arac',   -- 'arac' | 'alt_yuklenici'
  sozlesme_no   text,                                   -- elle verilen dosya/sıra no
  sozlesme_tarihi date      not null,                   -- MADDE 09'da basılan tarih

  -- MADDE 01-A: KİRALAYAN (biz). firmalar'dan seçilir; ad/VKN/adres oradan okunur.
  firma_id      uuid        references public.firmalar(id) on delete restrict,
  -- firmalar'da VERGİ DAİRESİ sütunu YOK, belgede ise yazıyor ("Tokat V.D.").
  -- Firmaya eklemek yerine sözleşmede tutuluyor: aynı firmanın geçmiş
  -- sözleşmeleri, daire sonradan değişse bile kendi metnini korusun.
  kiralayan_vergi_dairesi text,

  -- MADDE 01-B: KİRAYA VEREN (karşı taraf). Panelde kayıtlı olmayabilir: serbest metin.
  karsi_unvan   text        not null,
  karsi_adres   text,
  karsi_vkn     text,                                   -- örnekte yok, boş bırakılabilir

  -- Hangi iş için kiralandı. Zorunlu değil: sözleşme işten önce de yapılabilir.
  santiye_id    uuid        references public.santiyeler(id) on delete set null,

  konu          text        not null default 'Araç Kiralama',  -- MADDE 02

  -- MADDE 03/04: bedel ve ödeme
  kira_gun      integer     not null default 30,        -- kira bedeli kaç günlük çalışma karşılığı
  fatura_zamani text        not null default 'Her ayın sonunda',
  odeme_gun     integer     not null default 45,        -- fatura tarihinden itibaren
  aylik_kira    numeric,                                -- KDV hariç
  kdv_fatura    numeric,                                -- faturada kesilecek oran (%)
  -- Faturadakinden FARKLI ödenecekse doldurulur; boşsa parantez içi not basılmaz.
  kdv_odeme     numeric,

  -- MADDE 05: kiralanan makine
  plaka         text,
  makine_cinsi  text,                                   -- "FORD KARGO 2530D"

  -- MADDE 06: özel şartlar. SERBEST LİSTE — her sözleşmede değişiyor; metin
  -- kalıbına gömülemez. Arayüz varsayılan maddelerle doldurup düzenletiyor.
  ozel_sartlar  text[]      not null default '{}',

  yetkili_il    text,                                   -- MADDE 07: "TOKAT"

  notlar        text,                                   -- panelde görünür, belgeye basılmaz
  -- public.kullanicilar, auth.users DEĞİL: panelin kullanıcı kaydı burada ve
  -- id'si auth.users'takiyle aynı değil (bkz. sql/sozlesme_kalemleri.sql sonu).
  olusturan_id  uuid        references public.kullanicilar(id) on delete set null,
  olusturan_ad  text,                                   -- anlık kopya (bkz. icra.avukat_adi)
  silindi       boolean     not null default false,     -- silme YUMUŞAK: imzalı belge kaybolmasın
  silme_nedeni  text,
  silen_ad      text,
  silinme_tarihi timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

comment on table public.sozlesmeler is
  'İş makinesi/araç ve alt yüklenici sözleşmeleri — Büro Yönetimi > Sözleşme';
comment on column public.sozlesmeler.kdv_odeme is
  'Faturadaki orandan farklı ödenecekse doldurulur; boşsa belgeye parantez içi not basılmaz';
comment on column public.sozlesmeler.ozel_sartlar is
  'MADDE 06 maddeleri, sırayla. Sözleşmeden sözleşmeye değişir; varsayılanı arayüz verir';

create index if not exists sozlesmeler_tarih_idx on public.sozlesmeler (sozlesme_tarihi desc);
create index if not exists sozlesmeler_santiye_idx on public.sozlesmeler (santiye_id);
create index if not exists sozlesmeler_firma_idx on public.sozlesmeler (firma_id);

alter table public.sozlesmeler enable row level security;
drop policy if exists "sozlesmeler_authenticated_all" on public.sozlesmeler;
create policy "sozlesmeler_authenticated_all"
  on public.sozlesmeler for all to authenticated using (true) with check (true);

-- MADDE 09'da basılan sayfa sayısı. ÖLÇÜLEMEZ: çıktı yazıcıya/sürücüye göre
-- 2 ya da 3 sayfa olabiliyor; belgedeki cümle yanlış sayı yazmasın diye elle verilir.
alter table public.sozlesmeler add column if not exists sayfa_sayisi integer not null default 2;
comment on column public.sozlesmeler.sayfa_sayisi is
  'MADDE 09''da basılan sayfa sayısı — elle verilir, ölçülmez';
