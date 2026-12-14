-- ÖNERİLEN BAKIM ELEMANLARI — SABİT BEŞ KOLON YERİNE SERBEST LİSTE
--
-- İlk hâlinde beş kolon vardı (hava/yağ/yakıt/polen filtresi, motor yağı). Araç
-- çeşidi buna sığmıyor: greyderde şanzıman filtresi, kamyonda kurutucu, jeneratörde
-- antifriz var; birinde polen filtresi hiç yok. Kullanıcı kendi elemanını ekleyip
-- gereksizini kaldırabilsin diye liste yapıldı.
--
-- Biçim: [{"ad": "Hava filtresi", "deger": "C 30 850"}, ...]
-- Sıra kullanıcının yazdığı sıradır; ad da değer de serbest metin.
--
-- Beş kolon bugün eklenmişti ve HİÇBİRİNDE VERİ YOKTU (kontrol edildi: 0 satır).
-- Yine de taşıma yazıldı: kolonlar dolu olsaydı sessizce kaybolurlardı.
-- Boş kalan kolonları DÜŞÜRMEK ayrı dosyada: sql/arac_bakim_elemanlari_kolon_dusur.sql

alter table araclar
  add column if not exists bakim_elemanlari jsonb not null default '[]'::jsonb;

update araclar set bakim_elemanlari = (
  select coalesce(jsonb_agg(jsonb_build_object('ad', x.ad, 'deger', x.deger)), '[]'::jsonb)
  from (values
    ('Hava filtresi',  hava_filtresi),
    ('Yağ filtresi',   yag_filtresi),
    ('Yakıt filtresi', yakit_filtresi),
    ('Polen filtresi', polen_filtresi),
    ('Motor yağı',     yag_marka_model)
  ) as x(ad, deger)
  where x.deger is not null and btrim(x.deger) <> ''
)
where coalesce(hava_filtresi,'') || coalesce(yag_filtresi,'') || coalesce(yakit_filtresi,'')
   || coalesce(polen_filtresi,'') || coalesce(yag_marka_model,'') <> '';

comment on column araclar.bakim_elemanlari is
  'Önerilen bakım elemanları: [{"ad","deger"}] — bakım kaydı açılırken gösterilir';

select count(*) filter (where bakim_elemanlari <> '[]'::jsonb) as dolu_arac,
       count(*) as toplam_arac
  from araclar;
