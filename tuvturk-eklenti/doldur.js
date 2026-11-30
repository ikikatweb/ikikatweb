// TÜVTÜRK RANDEVU EKRANINI DOLDURUR.
//
// İkikat panelindeki "Randevu Al" bağlantısı şu adresi açar:
//   https://www.tuvturk.com.tr/hizmetlerimiz/hizli-islemler/arac-muayene-randevusu-alma#ikikat=<veri>
// <veri> = encodeURIComponent(JSON.stringify({plaka, seri, sehir}))
//
// NE YAPAR: plaka, ruhsat seri/no ve (bilindiğinde) şehir alanlarını doldurur, imleci güvenlik
// kodu kutusuna bırakır. FORMU GÖNDERMEZ. Güvenlik kodunu ve randevunun onayını kullanıcı verir
// — o kod zaten işlemin bir program tarafından yapılmasını engellemek için konmuş.
//
// NEDEN EKLENTİ: panel (ikikat.net) başka bir sitenin sayfasına yazamaz, tarayıcı engeller.
// TÜVTÜRK de adres satırından ön doldurma kabul etmiyor (denendi: ?txtPlate=..., ?plakaNo=...).
// Araya giren tek yol, kullanıcının kendi tarayıcısında çalışan bu küçük eklenti.

(() => {
  const ANAHTAR = "#ikikat=";

  /** React/ASP.NET fark etsin diye değeri "kullanıcı yazmış gibi" koyar. */
  function yaz(alan, deger) {
    if (!alan || !deger) return false;
    const proto = alan instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) setter.call(alan, deger); else alan.value = deger;
    alan.dispatchEvent(new Event("input", { bubbles: true }));
    alan.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  /** "İstanbul Anadolu", "Afyon" gibi yazımlar tutsun diye gevşek karşılaştırma. */
  function sadelestir(s) {
    return (s || "")
      .toLocaleLowerCase("tr-TR")
      .replace(/ı/g, "i").replace(/ş/g, "s").replace(/ğ/g, "g")
      .replace(/ü/g, "u").replace(/ö/g, "o").replace(/ç/g, "c")
      .replace(/[^a-z]/g, "");
  }

  function sehriSec(secim, sehir) {
    if (!secim || !sehir) return false;
    const hedef = sadelestir(sehir);
    let bulunan = [...secim.options].find((o) => sadelestir(o.textContent) === hedef);
    // Birebir yoksa baştan eşleşme: "Afyonkarahisar" → "Afyon".
    if (!bulunan) bulunan = [...secim.options].find((o) => {
      const t = sadelestir(o.textContent);
      return t && (t.startsWith(hedef) || hedef.startsWith(t));
    });
    // EMİN DEĞİLSEK DOKUNMAYIZ: yanlış şehir seçilmiş bir randevu, boş bırakılmış
    // bir kutudan daha kötüdür (kullanıcı fark etmeden başka ildeki istasyona gider).
    if (!bulunan) return false;
    return yaz(secim, bulunan.value);
  }

  // TÜVTÜRK kutularında maske yok, biçimi sunucu doğruluyor. Boşluksuz yazıyoruz:
  // "60 AAG 665" → "60AAG665", "ED 329821" → "ED329821". Ruhsatın üstünde de böyle basılı.
  function bosluksuz(s) {
    return (s || "").replace(/\s+/g, "").toLocaleUpperCase("tr-TR");
  }

  function alanlariDoldur(veri) {
    // Randevu uygulaması (iframe içindeki ASP.NET ekranı)
    const plaka = document.querySelector("#txtPlate, [name='txtPlate']");
    const seri = document.querySelector("#txtSerial, [name='txtSerial']");
    const sehir = document.querySelector("#ddlCity, [name='ddlCity']");
    // TÜVTÜRK ana sayfasındaki kısa form (aynı bilgileri soruyor)
    const anaPlaka = document.querySelector("[name='plakaNo']");
    const anaSeri = document.querySelector("[name='seriNo']");
    const anaSehir = document.querySelector("[name='şehir'], [name='sehir']");

    const p = bosluksuz(veri.plaka), sr = bosluksuz(veri.seri);
    let doldu = 0;
    if (yaz(plaka, p)) doldu++;
    if (yaz(seri, sr)) doldu++;
    if (sehriSec(sehir, veri.sehir)) doldu++;
    if (yaz(anaPlaka, p)) doldu++;
    if (yaz(anaSeri, sr)) doldu++;
    if (sehriSec(anaSehir, veri.sehir)) doldu++;

    if (doldu > 0) {
      const kod = document.querySelector("#imageControl, [name='imageControl']");
      if (kod) { kod.focus(); kod.placeholder = "Güvenlik kodunu yazın"; }
      bilgiVer(veri, !!kod);
    }
    return doldu;
  }

  /** Köşede kısa bir not: ne dolduruldu, sırada ne var. Kullanıcı neyin olduğunu görsün.
   *  Sürüm de yazılır: eklenti her bilgisayara elle kurulduğu için, eski kalmış bir kopya
   *  ancak böyle görünür (not v1.0.1 derken manifest 1.0.3 ise o makine güncellenmemiş). */
  function bilgiVer(veri, kodVar) {
    if (document.getElementById("ikikat-not")) return;
    const surum = chrome.runtime.getManifest?.()?.version ?? "";
    const k = document.createElement("div");
    k.id = "ikikat-not";
    k.textContent = `İkikat${surum ? " v" + surum : ""}: ${veri.plaka}${veri.seri ? " · " + veri.seri : ""} dolduruldu`
      + (kodVar ? " — güvenlik kodunu siz yazın." : ".");
    k.style.cssText = "position:fixed;right:12px;bottom:12px;z-index:2147483647;max-width:320px;"
      + "background:#0f766e;color:#fff;font:600 12px/1.4 system-ui,sans-serif;padding:8px 12px;"
      + "border-radius:8px;box-shadow:0 2px 10px rgba(0,0,0,.25)";
    document.documentElement.appendChild(k);
    setTimeout(() => k.remove(), 8000);
  }

  function veriyiAl() {
    const h = location.hash;
    if (!h.startsWith(ANAHTAR)) return null;
    try {
      const v = JSON.parse(decodeURIComponent(h.slice(ANAHTAR.length)));
      return v && v.plaka ? v : null;
    } catch { return null; }
  }

  const ustCerceve = window.top === window.self;
  const veri = veriyiAl();

  if (ustCerceve) {
    if (!veri) return;
    // Alt çerçeve (reservation.tuvturk.com.tr) üstteki adresi okuyamaz → arka plana bırakılır.
    chrome.runtime.sendMessage({ tip: "kaydet", veri }, () => void chrome.runtime.lastError);
    // Adres çubuğunda plaka/seri kalmasın (geçmişe, yer imine, paylaşıma sızmasın).
    history.replaceState(null, "", location.pathname + location.search);
    bekleVeDoldur(veri);
    return;
  }

  // İframe: bilgiyi arka plandan iste.
  chrome.runtime.sendMessage({ tip: "iste" }, (kayit) => {
    void chrome.runtime.lastError;
    if (kayit?.plaka) bekleVeDoldur(kayit);
  });

  /** Alanlar sonradan geliyor olabilir: 15 saniye boyunca sayfayı izler, dolunca durur. */
  function bekleVeDoldur(v) {
    if (alanlariDoldur(v) > 0) return;
    const gozlemci = new MutationObserver(() => { if (alanlariDoldur(v) > 0) gozlemci.disconnect(); });
    gozlemci.observe(document.documentElement, { childList: true, subtree: true });
    setTimeout(() => gozlemci.disconnect(), 15000);
  }
})();
