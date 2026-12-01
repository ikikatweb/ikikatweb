-- ACİL: RLS'İ HİÇ AÇIK OLMAYAN TABLOLAR (01.12.2026)
--
-- Bu 20 tabloda satır güvenliği (RLS) KAPALIYDI. PostgREST'te anon ve authenticated
-- rollerine tablo yetkileri verilmiş olduğu için, RLS kapalıyken bu tablolara
-- OTURUM AÇMADAN erişiliyordu. Anon anahtarı tarayıcıya gönderilen pakette duruyor;
-- yani siteyi açan herkes onu alıp doğrudan Supabase'e istek atabilirdi.
--
-- ÖLÇÜLDÜ (01.12.2026, yalnız anon anahtarıyla, oturum YOK):
--   GET    /rest/v1/personel_brut_ucret  → 200   (maaşlar)
--   GET    /rest/v1/kasa_hareketi        → 200   (kasa)
--   GET    /rest/v1/arac_police          → 200   (poliçeler)
--   DELETE /rest/v1/kasa_hareketi?id=eq.<uyuşmayan> → 204 (yani silme de kabul ediliyordu;
--          gerçek bir id verilseydi satır GİDECEKTİ)
--
-- BU BETİK YALNIZ KAPIYI KAPATIR, yetki ayrımı YAPMAZ: oturum açmış kullanıcı için
-- davranış birebir aynı kalır (diğer tablolardaki "Auth manage" kuralının eşi).
-- Amaç, modül bazlı yetkilendirme (sql/rls_yetki_*.sql) tamamlanana kadar geçen
-- sürede tabloların internete açık kalmaması. Kullanıcıyı etkileyen hiçbir değişiklik
-- yok; kaybedilen tek erişim OTURUMSUZ erişim.

do $$
declare
  t text;
  tablolar text[] := array[
    'arac_arvento_guzergah', 'arac_cinsi_yakit_limit', 'arac_police',
    'arac_puantaj_override', 'arac_yakit', 'arvento_ayarlar',
    'arvento_damper_sinif', 'arvento_giris', 'arvento_harita_katmani',
    'arvento_ocak', 'bordro_pending_mail', 'ihale', 'ihale_katilimci',
    'kasa_hareketi', 'personel_brut_ucret', 'personel_santiye',
    'santiye_is_gruplari', 'teklif_gonderim', 'yakit_alim', 'yakit_virman'
  ];
begin
  foreach t in array tablolar loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_oturum', t);
    -- Oturum açmış kullanıcı: eskisi gibi. Anon: kural yok → hiçbir şey yapamaz.
    execute format(
      'create policy %I on public.%I for all to authenticated using (true) with check (true)',
      t || '_oturum', t);
  end loop;
end $$;

-- DEPO (storage.objects): "Kasa slipleri" kovasının yükleme ve silme kuralları
-- PUBLIC rolüne tanımlıydı — yani oturumsuz bir istek de silebilir/yükleyebilirdi.
-- (Okuma kuralı yoktu, o yüzden listeleme boş dönüyordu; silme için dosya adını
-- bilmek yeterliydi.) Oturum açmış kullanıcıya daraltıldı:
alter policy "Kasa slipleri silinebilir"   on storage.objects to authenticated;
alter policy "Kasa slipleri yüklenebilir" on storage.objects to authenticated;
