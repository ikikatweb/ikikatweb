-- ASGARİ İŞÇİLİK ORANI — iş deneyim belgesine (şantiyeye) taşınıyor
--
-- Oran, SGK prim hesabının çarpanıdır:
--   yatması gereken prim = (sözleşme bedeli + ek sözleşme + fiyat farkı + tahmini FF) × oran / 100
--
-- NEREDEYDİ: iscilik_takibi.iscilik_orani — yalnız İşçilik Durum Raporu'nun bilgi
-- kartından elle giriliyordu. Netsim'de bu bilgi İŞ KARTINDA zaten duruyor
-- (ISLMNOKT.K_ASGARI_ISCILIK_ORANI, 04.12.2026'da 140 noktanın 27'sinde dolu) ve
-- elle girilen değerler onunla birebir aynı çıkıyordu — aynı rakam iki kez giriliyordu.
--
-- NEDEN ŞANTİYEDE: oran işin SÖZLEŞMESİNE ait bir veri (iş deneyim belgesi > Sözleşme ve
-- Mali Veri sekmesi). İhaleli işte artık ZORUNLU; yeni iş kaydedilirken henüz bir
-- iscilik_takibi satırı olmadığı için orada tutulsa yazacak yer olmazdı.
--
-- asgari_iscilik_orani        = sitenin kullandığı değer (Netsim doldurur, elle değiştirilebilir)
-- netsim_asgari_iscilik_orani = senkronun en son yazdığı değer (gölge alan).
--   İkisi eşitse değer Netsim kaynaklıdır → ekranda "N" rozeti çıkar. Kullanıcı elle
--   değiştirince ikisi tutmaz; senkron o işin oranına BİR DAHA DOKUNMAZ. Fiyat farkında
--   olduğu gibi her turda geri yazılsaydı elle girilen oran 15 dakikada eziliyordu.
alter table public.santiyeler add column if not exists asgari_iscilik_orani numeric(6,3);
alter table public.santiyeler add column if not exists netsim_asgari_iscilik_orani numeric(6,3);

comment on column public.santiyeler.asgari_iscilik_orani is
  'Asgari işçilik oranı (%) — prim hesabının çarpanı. Netsim iş kartından gelir, formdan değiştirilebilir.';
comment on column public.santiyeler.netsim_asgari_iscilik_orani is
  'Senkronun en son yazdığı asgari işçilik oranı — rozet ve "elle değiştirildi mi?" kontrolü için.';

-- TAŞIMA: elle girilmiş eski oranlar kaybolmasın. Netsim'de karşılığı olmayan 11 işin
-- oranı (ör. %10,5 kadastro işleri, %8 toprak etüt) yalnız burada duruyor.
update public.santiyeler s
   set asgari_iscilik_orani = it.iscilik_orani
  from public.iscilik_takibi it
 where it.santiye_id = s.id
   and coalesce(it.silindi, false) = false
   and it.iscilik_orani is not null
   and it.iscilik_orani <> 0
   and s.asgari_iscilik_orani is null;

-- iscilik_takibi.iscilik_orani SİLİNMEZ: eski kayıt kalsın, taşımanın doğruluğu
-- sonradan karşılaştırılabilsin. Artık hiçbir ekran onu OKUMUYOR.
