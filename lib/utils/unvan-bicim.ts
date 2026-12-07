// FİRMA UNVANI YAZIMI — "ilk harf büyük, gerisi küçük".
//
// Sözleşmede taraf adları kayıtta nasıl duruyorsa öyle basılıyordu: bir firma
// "Kad-Tem Müh. Müt. İnş. …" diye düzgün, ötekisi "KAPAN TUR. OTO. LAST. …"
// diye tamamen büyük. Belgede ikisi yan yana durduğu için tutarsızlık göze
// çarpıyordu; kullanıcı isteğiyle ikisi de başlık yazımına çevriliyor.
//
// muhatapBicimle() NEDEN KULLANILMIYOR: o resmî yazının muhatabı için yazıldı,
// metnin sonundaki İL ADINI bilerek BÜYÜK bırakıyor (… Müdürlüğü'ne TOKAT) ve
// tireden sonrasını küçültüyor — "KAD-TEM" orada "Kad-tem" olurdu. Unvanda ise
// tire kelime başlatır ve il adı diye bir istisna yoktur.
//
// Türkçe tuzağı: "I".toLowerCase() → "i" YANLIŞ (doğrusu "ı"). Her dönüşüm
// locale'li yapılıyor.

const buyuk = (s: string) => s.toLocaleUpperCase("tr");
const kucuk = (s: string) => s.toLocaleLowerCase("tr");

/** Yeni kelime başlatan ayraçlar: nokta "A.Ş."yi, tire "Kad-Tem"i korur. */
const AYRAC = new Set([".", "-", "/", "(", "&"]);

/**
 * "KAPAN TUR. OTO. LTD. ŞTİ" → "Kapan Tur. Oto. Ltd. Şti"
 * "KAD-TEM MÜH. A.Ş."        → "Kad-Tem Müh. A.Ş."
 */
export function unvanBicimle(ham: string | null | undefined): string {
  const metin = String(ham ?? "");
  if (!metin.trim()) return metin;
  let sonuc = "";
  let basaGel = true;
  for (const ch of metin) {
    if (basaGel && /\p{L}/u.test(ch)) {
      sonuc += buyuk(ch);
      basaGel = false;
    } else {
      sonuc += kucuk(ch);
    }
    if (AYRAC.has(ch) || /\s/.test(ch)) basaGel = true;
  }
  return sonuc;
}
