-- BAKIMDA TAKILAN PARÇA CİNSİ — ORİJİNAL / YAN SANAYİ / DEĞİŞMEDİ
--
-- Araç kartındaki "önerilen bakım elemanları" hangi filtrenin takılacağını söylüyor
-- ama TAKILANIN cinsini kimse kaydetmiyordu. Aracın hangi bakımında orijinal,
-- hangisinde yan sanayi parça kullanıldığı sonradan sorulduğunda cevap yoktu.
--
-- Biçim: [{"ad": "Yağ filtresi", "secim": "orijinal"}, ...]
--   secim: 'orijinal' | 'yan_sanayi' | 'degismedi'
-- Ad, o anki araç kartındaki eleman adının KOPYASIDIR: araç kartı sonradan
-- değişse bile geçmiş bakımda ne seçildiği olduğu gibi kalsın.
--
-- Eski kayıtlarda boş kalır; zorunluluk yalnız yeni/düzenlenen kayıtlarda, arayüzde.
-- Geçmişe dönük doldurma YOK: kimse o bakımda ne takıldığını hatırlamıyor,
-- tahminle doldurmak kaydı yanlış yapar.

alter table arac_bakim
  add column if not exists parca_secimleri jsonb not null default '[]'::jsonb;

comment on column arac_bakim.parca_secimleri is
  'Takilan parca cinsi: [{"ad":"Yag filtresi","secim":"orijinal|yan_sanayi|degismedi"}]. Ad, o anki arac kartindan kopyalanir.';
