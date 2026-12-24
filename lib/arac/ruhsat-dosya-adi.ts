// RUHSAT İNDİRME ADI — "60 BP 164 - Mercedes Actros 1845".
//
// NEDEN ORTAK: ruhsat iki yerden indiriliyor (Yönetim > Araçlar listesi ve araç formu).
// Ayrı yazılsaydı iki ekran farklı adla indirir, dosyalar klasörde karışırdı.
//
// Storage'daki yol rastgele ("ruhsat/9f3c…-1731.pdf"); indirilen dosyadan hangi araca
// ait olduğu okunamıyordu. Uzantıyı bu ad TAŞIMAZ, kayıtlı yoldan alınır (dosyaIndirUrl).

/** Araçtan ruhsat dosya adını kurar. Marka/model boşsa yalnız plaka döner — uydurulmaz. */
export function ruhsatDosyaAdi(arac: { plaka: string; marka?: string | null; model?: string | null }): string {
  const markaModel = [arac.marka, arac.model].map((x) => (x ?? "").trim()).filter(Boolean).join(" ");
  const plaka = (arac.plaka ?? "").trim();
  if (!plaka) return markaModel;          // plakasız iş makinesi: adı marka/modelden kalsın
  return markaModel ? `${plaka} - ${markaModel}` : plaka;
}
