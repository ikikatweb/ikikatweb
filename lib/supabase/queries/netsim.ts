import { createClient } from "@/lib/supabase/client";

// Netsim iş listesi aynası — şantiye formundaki "Netsim'deki karşılığını seç" önerisi.
//
// Tarayıcı Netsim'in Firebird sunucusuna (şirket ağı) erişemez; bu tabloyu şirket
// ağındaki bilgisayarda 15 dakikada bir dönen scripts/netsim-sync.ts tazeler.
// Bkz. sql/netsim_isler.sql

export type NetsimIs = {
  nokta_no: number;
  ad: string;
  kesif: number | null;
  fark: number | null;
  bagli: boolean;
  guncellendi: string;
};

// Henüz bir şantiyeye bağlanmamış Netsim işleri — öneri havuzu.
// Tablo yoksa/okunamazsa boş döner: form önerisi sessizce devre dışı kalır.
export async function getBagsizNetsimIsleri(): Promise<NetsimIs[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("netsim_isler")
    .select("nokta_no, ad, kesif, fark, bagli, guncellendi")
    .eq("bagli", false)
    .order("ad");
  if (error) return [];
  const isler = (data ?? []) as NetsimIs[];

  // "bagli" bayragi 15 dakikada bir tazeleniyor; aradaki surede baglanmis bir isi
  // onermeyelim. Ayni Netsim isi iki santiyeye baglanamaz (benzersiz indeks), o
  // yuzden onerilseydi kayit anlasilmaz bir hatayla reddedilirdi.
  const { data: kullanilan } = await supabase
    .from("santiyeler")
    .select("netsim_nokta_no")
    .not("netsim_nokta_no", "is", null);
  const dolu = new Set((kullanilan ?? []).map((r: { netsim_nokta_no: number | null }) => r.netsim_nokta_no));
  return isler.filter((i) => !dolu.has(i.nokta_no));
}

// Tek bir Netsim işi — bağlı olsun olmasın. Form, seçili işin ADINI göstermek için
// kullanır (öneri listesi yalnız bağsızları taşıdığından bağlandıktan sonra orada bulunmaz).
export async function getNetsimIs(noktaNo: number): Promise<NetsimIs | null> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("netsim_isler")
    .select("nokta_no, ad, kesif, fark, bagli, guncellendi")
    .eq("nokta_no", noktaNo)
    .maybeSingle();
  if (error || !data) return null;
  return data as NetsimIs;
}

// Türkçe-duyarlı normalize. Sunucudaki otomatik eşleştiriciden farklı olarak
// rakamları ve kısa parçaları ATMAZ — "2/B", "3. Grup" gibi ekler öneriyi
// doğru yöne çekiyor, kararı zaten kullanıcı veriyor.
function normalize(s: string): string {
  return (s || "")
    .toLocaleUpperCase("tr-TR")
    .replace(/İ/g, "I").replace(/Ş/g, "S").replace(/Ğ/g, "G")
    .replace(/Ü/g, "U").replace(/Ö/g, "O").replace(/Ç/g, "C")
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
}

function kelimeler(s: string): Set<string> {
  // Tek haneli rakamlar KORUNUR: "1. Kısım" ile "2. Kısım" arasındaki tek fark bu.
  // Tek harfli parçalar (bağlaç kırıntıları) elenir.
  return new Set(normalize(s).split(" ").filter((x) => x.length > 1 || /^[0-9]$/.test(x)));
}

// 0–1 arası benzerlik. Netsim adları 40 karakterde kırpıldığı için ön-ek eşleşmesi
// en güçlü sinyal; değilse ortak kelime oranı.
export function netsimBenzerlik(netsimAd: string, isAdi: string): number {
  const n = normalize(netsimAd);
  const s = normalize(isAdi);
  if (!n || !s) return 0;
  if (n.length >= 12 && (s.startsWith(n) || n.startsWith(s))) return 1;

  const kn = kelimeler(n);
  const ks = kelimeler(s);
  if (kn.size === 0 || ks.size === 0) return 0;
  let ortak = 0;
  for (const k of kn) if (ks.has(k)) ortak++;
  return ortak / Math.min(kn.size, ks.size);
}

// İş adına en çok benzeyen Netsim işleri, en iyisi başta.
export function netsimOnerileri(isAdi: string, isler: NetsimIs[], adet = 4): (NetsimIs & { skor: number })[] {
  if (!isAdi || isAdi.trim().length < 4) return [];
  return isler
    .map((i) => ({ ...i, skor: netsimBenzerlik(i.ad, isAdi) }))
    .filter((i) => i.skor >= 0.34)
    .sort((a, b) => b.skor - a.skor)
    .slice(0, adet);
}

// ── SORULMUŞ AMA EKLENMEMİŞ İŞLER ───────────────────────────────────────────────────
//
// Ana ekranda "Netsim'de yeni iş açılmış" diye sorulan ama şantiyeye dönüşmemiş işler.
// "Hayır" denmesi işin ÖLMESİ demek değil: 280 numaralı Niksar İş Merkezi 20.11.2026'da
// sorulmuş, 01.12.2026'da "Hayır" denmiş, sonra kullanıcı aynı işi elle eklemek isteyince
// hiçbir yerde önerilmiyordu. Artık yeni iş formu açılırken bu havuz tekrar sorulur.
//
// DURUMLARIN ANLAMI (kullanıcı kararı, 04.12.2026):
//   'bekliyor'   → ana ekranda SORULUR + yeni iş formunda sorulur
//   'yoksayildi' → ana ekranda "Hayır" dendi: ana ekrandan DÜŞER, yeni iş formunda
//                  ONERI_GUN gün daha sorulur (iş hâlâ Netsim'de ve sitede yok)
//   'reddedildi' → yeni iş formunda da "Hayır" dendi: HİÇBİR YERDE sorulmaz
//   'eklendi'    → şantiye açıldı, santiye_id dolu
//
// Bu havuz yeni iş formunun listesidir: 'bekliyor' + yakın tarihli 'yoksayildi'.
//   • şantiyeye bağlanmamış olacak
//   • GERÇEKTEN sorulmuş olacak: 'yoksayildi' satırın karar_veren'i dolu olacak.
//     İlk kurulumda/15 günlük pencere dışında kaldığı için kendiliğinden
//     'yoksayildi' olan 129 eski nokta buraya GİRMEZ — onlar hiç sorulmadı.
//   • "Hayır" denmişse son ONERI_GUN gün içinde sorulmuş olacak (ilk_gorulme).
//     HÂLÂ BEKLEYENLERE bu süre UYGULANMAZ: onlar ana ekranda zaten duruyor,
//     yaşlandı diye listeden düşerlerse ekranın iki yeri farklı şey söylerdi.
export const ONERI_GUN = 30;

/** netsim_yeni_nokta'daki, forma ön dolgu olarak geçebilen bütün alanlar. */
export type NetsimSorulanIs = {
  nokta_no: number;
  ad: string;
  ilk_gorulme: string;
  durum: string;
  karar_veren: string | null;
  karar_at: string | null;
  kod: string | null;
  sorumlu: string | null;
  is_grubu: string | null;
  sozlesme_bedeli: number | null;
  ek_sozlesme_bedeli: number | null;
  yaklasik_maliyet: number | null;
  ihale_tarihi: string | null;
  ilan_tarihi: string | null;
  ihale_kayit_no: string | null;
  sozlesme_tarihi: string | null;
  isyeri_teslim_tarihi: string | null;
  ortaklik_orani: number | null;
  pilot_firma: string | null;
  asgari_iscilik_orani: number | null;
  yuklenici_firma_id: string | null;
  ortak_girisim: boolean | null;
  firma_adlari: string | null;
};

const SORULAN_ALANLAR =
  "nokta_no, ad, ilk_gorulme, durum, karar_veren, karar_at, kod, sorumlu, is_grubu, sozlesme_bedeli, " +
  "ek_sozlesme_bedeli, yaklasik_maliyet, ihale_tarihi, ilan_tarihi, ihale_kayit_no, " +
  "sozlesme_tarihi, isyeri_teslim_tarihi, ortaklik_orani, pilot_firma, asgari_iscilik_orani, " +
  "yuklenici_firma_id, ortak_girisim, firma_adlari";

export async function getSorulanEklenmemisIsler(): Promise<NetsimSorulanIs[]> {
  const supabase = createClient();
  const esik = new Date(Date.now() - ONERI_GUN * 86400000).toISOString();
  const oku = (secim: string) => supabase
    .from("netsim_yeni_nokta")
    .select(secim)
    .or(`durum.eq.bekliyor,and(durum.eq.yoksayildi,karar_veren.not.is.null,ilk_gorulme.gte.${esik})`)
    // Sıralama ŞART: PostgREST'te order'sız sorgunun satır sırası garanti değil, en yeni
    // iş listenin başında olsun. En yenisi en çok ihtimal.
    .order("ilk_gorulme", { ascending: false });

  let { data, error } = await oku(SORULAN_ALANLAR);
  // Ek bilgi sütunları açılmamışsa (sql/netsim_yeni_nokta_bilgiler.sql) sorgu TÜMDEN
  // hata verir ve uyarı hiç görünmezdi. Sade sütunlarla yeniden denenir: iş adı yine
  // çıkar, ön dolgu o kadar boş kalır.
  if (error) ({ data, error } = await oku("nokta_no, ad, ilk_gorulme, durum, karar_veren, karar_at"));
  // Tablo hiç yoksa sessiz geç: öneri devre dışı kalır, ekran/form normal çalışır.
  if (error) return [];

  const havuz = ((data ?? []) as unknown as NetsimSorulanIs[])
    .filter((r) => r.durum === "bekliyor" || (r.durum === "yoksayildi" && r.karar_veren != null));
  if (havuz.length === 0) return [];

  // Araya şantiye açılmış olabilir (uyarı bileşeni de aynı elemeyi yapıyor): aynı Netsim
  // noktasına iki şantiye bağlanamaz, önerilse kayıt anlaşılmaz bir hatayla reddedilirdi.
  const { data: bagli } = await supabase
    .from("santiyeler")
    .select("netsim_nokta_no")
    .in("netsim_nokta_no", havuz.map((r) => r.nokta_no));
  const dolu = new Set(
    (bagli ?? []).map((r: { netsim_nokta_no: number | null }) => Number(r.netsim_nokta_no)),
  );
  return havuz.filter((r) => !dolu.has(r.nokta_no));
}

/**
 * Yeni iş formunda "Hayır" — bu nokta bir daha HİÇBİR YERDE sorulmaz.
 *
 * Ana ekrandaki "Hayır"dan farkı: o yalnız ana ekranı susturuyor ('yoksayildi'),
 * iş formda ONERI_GUN gün daha öneriliyordu. Buradaki "Hayır" son söz.
 *
 * Kayıt SİLİNMEZ, 'reddedildi' olarak durur — senkron noktayı her turda yeniden
 * görüyor; satır silinseydi "hiç görülmemiş yeni nokta" sanılıp baştan sorulurdu.
 *
 * Yazılamazsa (yetki) hata FIRLATIR: çağıran sessizce "tamam" demesin, kullanıcı
 * bir daha sorulmayacak sanıp aldanmasın.
 */
export async function netsimNoktayiReddet(noktaNo: number, kararVeren: string | null): Promise<void> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("netsim_yeni_nokta")
    .update({ durum: "reddedildi", karar_veren: kararVeren, karar_at: new Date().toISOString() })
    .eq("nokta_no", noktaNo)
    .select("nokta_no");
  if (error) throw error;
  // .select() ŞART: RLS satırı engellediğinde UPDATE hata vermeden 0 satır yazıyor.
  if (!data?.length) throw new Error("Kaydedilemedi: yetkiniz yok görünüyor.");
}
