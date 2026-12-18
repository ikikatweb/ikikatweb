-- Ödeme Planı — satıra ÖDEME ŞEKLİ kutucukları (kart / nakit).
-- NİYE: plandaki bir kalemin kartla mı nakit mi ödeneceği/tahsil edileceği
-- bilinsin. İkisi de false olabilir (henüz belli değil); arayüz birini
-- işaretleyince diğerini kaldırır, ikisi birden işaretli kalmaz.
alter table public.odeme_plani_satir add column if not exists kart  boolean not null default false;
alter table public.odeme_plani_satir add column if not exists nakit boolean not null default false;
