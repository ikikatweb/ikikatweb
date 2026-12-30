// SİSTEM DURUMU — "panel yalan söylemesin" katmanı.
//
// NİYE VAR (30.12.2026): Supabase düştüğünde panel arızayı ARIZA GİBİ GÖSTERMİYOR.
// İki kez yaşandı:
//   • Kota aşımında proje 402 ile kapandı; giriş ekranı "Kullanıcı adı veya şifre
//     hatalı." dedi. Kullanıcı şifresini yanlış sandı, saatlerce aradı.
//   • PostgREST cevap vermeyince listeler HATASIZ BOŞ açıldı ("Veri yok"). Kimse
//     sistemin kapalı olduğunu anlamadı, veriler silindi sanıldı.
// Yani sessiz hata yalnız sunucuda değil, EKRANDA da oluyordu. Bu dosya onu bitirir.
//
// NASIL: tarayıcıdaki her Supabase isteği lib/supabase/client.ts üzerinden geçiyor.
// Orada istek cevapsız kalırsa ya da sunucu 5xx/402/429 dönerse buraya bildiriliyor;
// panel düzenindeki <SistemUyarisi /> şeridi açılıyor. Başarılı bir istek gelince
// işaret kalkıyor.
//
// NE SAYILMAZ: 400/401/403/404. Bunlar uygulamanın kendi cevapları (yanlış şifre,
// RLS, eksik kayıt) — sistem arızası değil. Bunları şerit yapsak her yanlış şifrede
// "sistem çöktü" derdi, uyarı da güvenilirliğini yitirirdi.

export type SistemSorunTuru = "cevapsiz" | "sunucu" | "kota" | "yogunluk";

export type SistemSorun = {
  tur: SistemSorunTuru;
  /** HTTP kodu; istek hiç cevaplanmadıysa 0. */
  kod: number;
  /** İlk hatanın zamanı (Date.now()) — şerit "ne zamandır" diyebilsin. */
  baslangic: number;
};

/** Tek bir başarısız istek şerit açmaz: ağ bir an takılabilir, sekme uyanırken bir
 *  istek düşebilir. İki ARD ARDA hata gerçek arızanın işareti. Kota (402) istisna —
 *  o tek seferde kesindir, proje kapanmıştır. */
const ESIK = 2;

let sorun: SistemSorun | null = null;
let ardArdaHata = 0;
let ilkHataZamani = 0;
const dinleyiciler = new Set<(s: SistemSorun | null) => void>();

function yayinla() {
  for (const f of dinleyiciler) {
    try { f(sorun); } catch { /* bir dinleyici patlarsa ötekiler haberi almalı */ }
  }
}

/** İstek sunucuya ulaşıp düzgün cevap aldı — varsa işaret kalkar. */
export function sistemBasarili(): void {
  ardArdaHata = 0;
  ilkHataZamani = 0;
  if (sorun) { sorun = null; yayinla(); }
}

/** İstek cevapsız kaldı ya da sunucu arıza kodu döndü. */
export function sistemHatasi(tur: SistemSorunTuru, kod: number): void {
  ardArdaHata += 1;
  if (!ilkHataZamani) ilkHataZamani = Date.now();
  // Kota kapanması tek seferde kesin: beklemeye gerek yok.
  if (ardArdaHata < ESIK && tur !== "kota") return;
  // Aynı tür zaten gösteriliyorsa yeniden yayın yapma (şerit titremesin).
  if (sorun && sorun.tur === tur) return;
  sorun = { tur, kod, baslangic: ilkHataZamani };
  yayinla();
}

/** HTTP kodunu sorun türüne çevirir; arıza değilse null döner. */
export function koddanTur(kod: number): SistemSorunTuru | null {
  if (kod === 402) return "kota";        // ödeme/kota — proje kapatılmış
  if (kod === 429) return "yogunluk";    // istek sınırı
  if (kod >= 500) return "sunucu";       // 500/502/503/504 — sunucunun kendi hatası
  return null;                            // 400/401/403/404 uygulamanın cevabı, arıza değil
}

export function sistemDurumu(): SistemSorun | null {
  return sorun;
}

export function sistemDurumunuDinle(fn: (s: SistemSorun | null) => void): () => void {
  dinleyiciler.add(fn);
  return () => { dinleyiciler.delete(fn); };
}

/** Kullanıcıya gösterilecek metin. Şerit, giriş ekranı ve boş liste aynı sözü kullansın
 *  diye TEK YERDE duruyor. */
export function sistemMesaji(s: SistemSorun): { baslik: string; ayrinti: string } {
  switch (s.tur) {
    case "kota":
      return {
        baslik: "Sistem şu an kapalı (kota/ödeme).",
        ayrinti: "Veritabanı erişimi durduruldu. Şifreniz yanlış DEĞİL. Yöneticiye haber verin.",
      };
    case "sunucu":
      return {
        baslik: "Sistem şu an yanıt vermiyor.",
        ayrinti: `Sunucu hata veriyor (${s.kod}). Ekrandaki veriler EKSİK ya da BOŞ olabilir — veri silinmedi.`,
      };
    case "yogunluk":
      return {
        baslik: "Sistem çok yoğun.",
        ayrinti: "İstekler geçici olarak sınırlandı. Birkaç dakika sonra tekrar deneyin.",
      };
    default:
      return {
        baslik: "Sisteme ulaşılamıyor.",
        ayrinti: "İnternet bağlantınızı kontrol edin. Bağlantı iyiyse sistem geçici olarak kapalı olabilir; ekrandaki veriler eksik olabilir.",
      };
  }
}
