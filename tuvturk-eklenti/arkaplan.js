// ARKA PLAN — iki çerçeve arasında köprü.
//
// NEDEN GEREKLİ: randevu ekranı www.tuvturk.com.tr sayfasının içinde, AYRI BİR ALAN ADINDAN
// (reservation.tuvturk.com.tr) gelen bir iframe. Üst sayfanın adresindeki #ikikat=... bilgisini
// iframe KENDİSİ okuyamaz (tarayıcı farklı alan adları arasında buna izin vermez). Üstteki
// içerik betiği bilgiyi buraya yollar, iframe'deki betik buradan ister.
//
// Bilgi yalnız oturum belleğinde (chrome.storage.session) tutulur: tarayıcı kapanınca silinir,
// diske yazılmaz. Plaka ve ruhsat seri/no dışarı HİÇBİR yere gönderilmez.

const ANAHTAR = "ikikatRandevu";

chrome.runtime.onMessage.addListener((mesaj, _gonderen, cevapla) => {
  if (mesaj?.tip === "kaydet") {
    chrome.storage.session.set({ [ANAHTAR]: { ...mesaj.veri, an: Date.now() } }).then(() => cevapla({ ok: true }));
    return true; // cevap asenkron
  }
  if (mesaj?.tip === "iste") {
    chrome.storage.session.get(ANAHTAR).then((d) => {
      const kayit = d?.[ANAHTAR];
      // 10 dakikadan eski bilgi kullanılmaz: kullanıcı başka bir araç için sayfayı
      // yeniden açtığında önceki aracın plakası dolmasın.
      if (!kayit || Date.now() - kayit.an > 10 * 60 * 1000) { cevapla(null); return; }
      cevapla(kayit);
    });
    return true;
  }
  return false;
});
