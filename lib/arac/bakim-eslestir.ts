// AYNI BAKIM İKİ KEZ GİRİLMESİN — kasa defteri ile Araç Bakım arasındaki eşleştirme.
//
// NEDEN VAR: Bakımı yaptıran kişi Araç Bakım ekranından kaydı açıyor, ödemeyi yapan kişi
// de kasa defterine "Araç Bakım" gideri giriyor — ve kasa defteri İKİNCİ bir bakım kaydı
// açıyordu. 60 AAG 486: 24.10.2026'da 325.177 km'de 1,00 ₺'lik kayıt (tutar henüz
// bilinmiyordu), 14.12.2026'da aynı 325.177 km'de 3.500,00 ₺'lik ikinci kayıt. Aynı iş,
// iki satır, bakım geçmişi ve maliyet raporu iki katına çıkıyor.
//
// YALNIZ "BAKIM" TİPİNDE ÇALIŞIR (kasa defteri öyle çağırır). Tamiratta ve yedek
// parçada aynı gün aynı kilometrede birden çok meşru kalem oluyor — 34 GF 3763,
// 21.05.2026, 483.379 km: ön tampon 12.000 ₺ + boya işçiliği 30.000 ₺ + kaporta
// işçiliği 10.000 ₺, üçü ayrı fatura. Orada uyarı yalnız gürültü olurdu.
//
// EŞLEŞME ÖLÇÜSÜ SAYAÇ: aynı araçta, aynı tipte, sayacı eşik kadar yakın kayıt "aynı iş"
// sayılır. Tutar ölçü DEĞİL: yukarıdaki örnekte bakımı giren kişi tutarı bilmediği için
// 1,00 ₺ yazmış, ödeme 3.500,00 ₺. Tutarın birebir tutması yalnız eşleşmeyi GÜÇLENDİRİR.
//
// ÖDEME DURUMUNA BAKILMAZ: o örnekte eski kayıt zaten "ödendi" işaretliydi, bu yüzden
// kasa defterinin önerdiği listede hiç görünmüyordu ve kullanıcının yenisini açmaktan
// başka seçeneği kalmıyordu.

/**
 * Sayaç yakınlık eşiği: kilometreli araçta km, saatli makinede saat.
 * 15.12.2026'da 500/20'den 100/10'a indirildi — dar eşik yanlış uyarıyı azaltır,
 * aynı bakımın iki kez girildiği durumda sayaç zaten birebir aynı yazılıyor.
 */
export const ESLESME_ESIK = { km: 100, saat: 10 } as const;

export type EslesmeAdayi = {
  id: string;
  tip: string | null;
  bakim_tarihi: string;
  km: number | null;
  tutar: number | null;
  detay: string | null;
  odeme_yapildi?: boolean | null;
  odeyen_adi?: string | null;
};

export type Eslesme<T> = {
  kayit: T;
  /** Sayaç farkı (mutlak). Kayıtta ya da aramada sayaç yoksa null. */
  sayacFarki: number | null;
  /** Tutar birebir aynı mı — eşleşmeyi güçlendirir, şart değildir. */
  tutarAyni: boolean;
};

/**
 * Verilen sayaç / tutar ile "aynı iş" olabilecek kayıtlar — en yakını başta.
 *
 * Sayaç verilmişse yalnız eşik içindekiler döner. Sayaç verilmemişse (yedek parça
 * ya da kullanıcı boş bıraktı) tutarı birebir tutanlar döner: ölçü olarak elde
 * yalnız o kalır.
 */
export function bakimEslesmeleri<T extends EslesmeAdayi>(
  kayitlar: T[],
  ara: { km: number | null; tutar: number | null; sayacTipi: "km" | "saat" },
): Eslesme<T>[] {
  const esik = ESLESME_ESIK[ara.sayacTipi];
  const cikti: Eslesme<T>[] = [];
  for (const k of kayitlar) {
    const tutarAyni = ara.tutar != null && k.tutar != null && Math.abs(k.tutar - ara.tutar) < 0.005;
    const fark = ara.km != null && k.km != null ? Math.abs(k.km - ara.km) : null;
    if (fark != null ? fark <= esik : tutarAyni) {
      cikti.push({ kayit: k, sayacFarki: fark, tutarAyni });
    }
  }
  // Sayacı en yakın olan başa; sayaç farkı bilinmeyen sona.
  cikti.sort((a, b) => (a.sayacFarki ?? Number.MAX_SAFE_INTEGER) - (b.sayacFarki ?? Number.MAX_SAFE_INTEGER));
  return cikti;
}

/** Eşleşmeyi tek satırda anlatır — uyarı kutusunda ve onay penceresinde aynı metin. */
export function eslesmeOzeti(e: Eslesme<EslesmeAdayi>, sayacTipi: "km" | "saat"): string {
  const birim = sayacTipi === "saat" ? "saat" : "km";
  const gun = e.kayit.bakim_tarihi?.split("-").reverse().join(".") ?? "";
  const parcalar = [gun];
  if (e.kayit.km != null) {
    parcalar.push(`${e.kayit.km.toLocaleString("tr-TR")} ${birim}`
      + (e.sayacFarki ? ` (${e.sayacFarki.toLocaleString("tr-TR")} ${birim} fark)` : " (aynı sayaç)"));
  }
  parcalar.push(e.kayit.tutar == null ? "ücreti belli değil"
    : e.kayit.tutar === 0 ? "ücretsiz"
    : `${e.kayit.tutar.toLocaleString("tr-TR")} ₺`);
  const detay = (e.kayit.detay ?? "").trim();
  if (detay) parcalar.push(detay.slice(0, 40));
  return parcalar.join(" · ");
}
