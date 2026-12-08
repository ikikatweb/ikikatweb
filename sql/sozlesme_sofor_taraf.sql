-- ARAÇ SÖZLEŞMESİ — şoför/operatörü hangi taraf sağlıyor?
--
-- Hazır özel şartlar buna göre kuruluyor: şoförü kim buluyorsa maaşı, sigortası,
-- konaklaması ve kusurundan doğan sorumluluk da o tarafa yazılıyor. Eskiden metin
-- şoförü KİRALAYANIN bulduğunu varsayıyor, ama kusuru KİRAYA VERENE yüklüyordu;
-- kişiyi seçmeyen tarafa o kişinin kusuru yükleniyordu (hukuken de sakat).
--
-- Varsayılan 'kiralayan': eski sözleşmelerdeki metnin dayandığı durum bu.
alter table public.sozlesmeler
  add column if not exists sofor_taraf text not null default 'kiralayan';

alter table public.sozlesmeler
  drop constraint if exists sozlesmeler_sofor_taraf_check;
alter table public.sozlesmeler
  add constraint sozlesmeler_sofor_taraf_check
  check (sofor_taraf in ('kiralayan', 'kiraya_veren'));

comment on column public.sozlesmeler.sofor_taraf is
  'Araç sözleşmesi: şoför/operatörü sağlayan taraf. Maaş, sigorta, konaklama ve kusur sorumluluğu bu tarafa yazılır.';
