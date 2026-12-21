// PANELE "BURADAYIM" DER (v1.2.0 ile geldi).
//
// NİYE: panel (ikikat.net) bir eklentinin kurulu olup olmadığını kendiliğinden anlayamaz —
// tarayıcı sayfaya eklenti listesini vermez. Kurulu değilken "Randevu Al" sessizce normal
// sayfayı açıyordu, kullanıcı alanların niye dolmadığını bilmiyordu (21.12.2026'da soruldu).
//
// ÇÖZÜM: bu betik yalnız panel adreslerinde çalışır ve <html> etiketine sürümünü yazar:
//   <html data-ikikat-eklenti="1.2.0">
// Panel bu damgayı okur; yoksa "bu bilgisayarda eklenti kurulu değil" uyarısını gösterir.
//
// VERİ ALMAZ, VERİ GÖNDERMEZ: sayfadan hiçbir şey okumaz, yalnız bu damgayı bırakır.
(() => {
  const SURUM = chrome.runtime.getManifest().version;

  function damgala() {
    const kok = document.documentElement;
    if (!kok) return false;
    kok.setAttribute("data-ikikat-eklenti", SURUM);
    return true;
  }

  // document_start'ta <html> genelde vardır; yoksa belge kurulunca yazılır.
  if (!damgala()) {
    document.addEventListener("DOMContentLoaded", damgala, { once: true });
  }

  // Panel kendisi de sorabilsin: çerçeve yeniden çizerken damga silinirse
  // (Next.js <html> üzerinde oynar) panel olayı yollar, damga geri konur.
  document.addEventListener("ikikat-eklenti-sor", damgala);
})();
