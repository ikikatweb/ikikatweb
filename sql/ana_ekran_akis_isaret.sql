-- ANA EKRAN "YAPILACAKLAR" AKIŞI — kişi bazlı işaretler (deneme tasarımı B)
--
-- NE SAKLANIR: ana ekrandaki tek akış listesinde her satırın üç işareti.
--   • ilk_gorulme → satır ilk kez ne zaman listeye düştü ("yeni" rozeti bundan doğar)
--   • gorulen_at  → kullanıcı "gördüm" dedi (satır soluklaşır, yeni sayılmaz)
--   • sonra_at    → "sonra bak": bu ana kadar akışta gizli (kartında yine durur)
--
-- NİYE TARAYICIDA DEĞİL SUNUCUDA: aynı hata bir kez yapıldı. SGK prim uyarısının
-- "Anladım" kaydı localStorage'daydı; bilgisayarda kapatılan uyarı telefonda
-- yeniden çıkıyordu, iOS'ta ana ekrana eklenmiş uygulamanın deposu Safari'den
-- ayrı olduğu için aynı telefonda bile iki hafıza vardı
-- (gerekçe: sql/prim_dengesi_gorulen.sql, 10.11.2026). Bu tablo baştan kişiye yazar.
--
-- NİYE İMZA VAR: işaret KALICI SUSTURMA DEĞİL. İşin durumu değişirse (poliçe
-- yenilendi ve yeniden bitmek üzere, bakım tarihi ileri alındı, icra dosyasına
-- yeni tebliğ işlendi) satır tekrar bakılması gereken bir iştir. imza o anki son
-- tarihin/ölçünün damgası; eşleşmiyorsa gorulen_at ve sonra_at yok sayılır.
-- Böylece "gördüm" demek işi sonsuza kadar gizlemez.
--
-- SATIR SİLİNİRSE iş yeniden "yeni" olur — kasıtlı. Akıştan düşen (tamamlanan) bir
-- işin satırını temizlemiyoruz: iş geri gelirse geçmişi hatırlansın. Tablo küçük
-- kalır, anahtar başına tek satır.
create table if not exists public.ana_ekran_akis_isaret (
  kullanici_id  uuid not null references public.kullanicilar(id) on delete cascade,
  -- Kaynak + kayıt: "sig:<aracId>:<alan>", "bak:<aracId>", "sgk:<santiyeId>",
  -- "icr:<icraId>", "ode:<takipId>". Kaynak öneki olmadan iki tablonun id'si çakışırdı.
  anahtar       text not null,
  ilk_gorulme   timestamptz not null default now(),
  gorulen_at    timestamptz,
  sonra_at      timestamptz,
  -- Son tarih / ölçü damgası; değişirse işaretler düşer (yukarıdaki nota bakın).
  imza          text,
  guncelleme    timestamptz not null default now(),
  primary key (kullanici_id, anahtar)
);

alter table public.ana_ekran_akis_isaret enable row level security;

-- Kullanıcı yalnız KENDİ işaretlerini okur. Yazma sunucudan (service role) geçer;
-- kullanıcı oturumdan çözülür, kimse başkasının listesini işaretleyemez.
drop policy if exists ana_ekran_akis_isaret_oku on public.ana_ekran_akis_isaret;
create policy ana_ekran_akis_isaret_oku on public.ana_ekran_akis_isaret
  for select to authenticated
  using (kullanici_id in (select id from public.kullanicilar where auth_id = auth.uid()));

comment on table public.ana_ekran_akis_isaret is
  'Ana ekran yapılacaklar akışının kişi bazlı işaretleri (yeni / gördüm / sonra bak). '
  'Cihazdan bağımsız. İşin durum imzası değişirse işaretler düşer, iş yeniden görünür.';
