-- NETSİM'DE YENİ AÇILAN İŞLEM NOKTALARI
--
-- Netsim'de yeni bir iş açıldığında sitede karşılığı (iş deneyim belgesi / şantiye) yoksa
-- bu fark edilmiyor: hakedişler Netsim'de işlendiği hâlde iş sitede hiç görünmüyor ve
-- tamamlanan keşif tutarı hiçbir yere akmıyor. Şu an böyle 64 nokta var.
--
-- Senkron artık gördüğü her noktayı buraya yazıyor. Bu tabloda OLMAYAN bir nokta çıkarsa
-- "yeni açılmış" demektir ve ana ekranda sorulur: "Netsim'de şu iş açıldı, iş deneyim
-- belgelerine ekleyelim mi?"
--
-- durum: 'bekliyor'  → ana ekranda sorulur + yeni iş formunda sorulur
--        'eklendi'   → şantiye açıldı, santiye_id dolu
--        'yoksayildi'→ ANA EKRANDA "hayır" dendi (ya da ilk kurulumda zaten vardı).
--                      Ana ekrandan düşer; karar_veren doluysa yeni iş ekleme formu
--                      onu 30 gün daha önerir — iş hâlâ Netsim'de ve sitede yok.
--        'reddedildi'→ YENİ İŞ FORMUNDA da "hayır" dendi: hiçbir yerde sorulmaz.
--                      Satır silinmez; silinseydi senkron noktayı "hiç görülmemiş"
--                      sanıp baştan sorardı. (04.12.2026, kullanıcı isteği)
create table if not exists netsim_yeni_nokta (
  nokta_no     integer primary key,
  ad           text not null,
  ilk_gorulme  timestamptz not null default now(),
  durum        text not null default 'bekliyor',
  santiye_id   uuid references santiyeler(id) on delete set null,
  karar_veren  text,
  karar_at     timestamptz
);

comment on table netsim_yeni_nokta is
  'Netsim işlem noktalarının görülme kaydı — yeni açılanlar ana ekranda sorulur';

create index if not exists netsim_yeni_nokta_durum_idx on netsim_yeni_nokta (durum);

-- ── RLS ──
-- Bu satırlar ilk sürümde eksik kalmıştı: tabloda RLS açıktı ama hiç politika yoktu,
-- bu yüzden oturum açmış kullanıcı sorguyu HATASIZ 0 satır olarak alıyordu. Senkron
-- service-role ile yazdığı için 277 tabloda duruyordu, ana ekran ise boş görüyordu.
alter table public.netsim_yeni_nokta enable row level security;

drop policy if exists "netsim_yeni_nokta_authenticated_all" on public.netsim_yeni_nokta;
create policy "netsim_yeni_nokta_authenticated_all"
  on public.netsim_yeni_nokta for all to authenticated using (true) with check (true);
