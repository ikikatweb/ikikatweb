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

  /**
   * Değeri "kullanıcı yazmış gibi" koyar.
   *
   * PLAKA KUTUSUNDA MASKE VAR (jquery.inputmask 3.x, regex [a-zA-Z0-9]{8}). Maskenin kendi
   * belleği ayrı tutuluyor: değeri yalnız `value` ile yazarsak bellek boş kalır ve fare
   * kutunun üzerine gelir gelmez maske kendi (boş) belleğinden yeniden çizip yazdığımızı
   * SİLER. 30.11.2026'da bu yaşandı. Çözüm: yazdıktan sonra `setvalue` olayını tetiklemek —
   * inputmask'in "değeri dışarıdan verdim, belleğini güncelle" dediği olay bu. jQuery
   * gerekmiyor: inputmask dinleyicisi addEventListener ile bağlı olduğu için doğal olay
   * yeterli (ölçüldü: fare üzerine gelince, odak alıp bırakınca değer duruyor).
   */
  function yaz(alan, deger) {
    if (!alan || !deger) return false;
    const proto = alan instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) setter.call(alan, deger); else alan.value = deger;
    alan.dispatchEvent(new Event("input", { bubbles: true }));
    alan.dispatchEvent(new Event("change", { bubbles: true }));
    alan.dispatchEvent(new Event("setvalue", { bubbles: true }));
    return true;
  }

  /**
   * NÖBET — yazdığımız değer silinirse geri yazar.
   *
   * Plaka kutusundaki maske değeri temizleyebiliyor ve BUNU NE ZAMAN YAPTIĞI kesin değil:
   * maske bizden sonra kurulursa `setvalue` olayımızı duyan kimse olmuyor, kutu ilk fare
   * temasında boşalıyor. Tek seferlik yazma bu yüzden yetmiyor. Burada kutu 30 saniye
   * gözlenir; BOŞALMIŞSA ve kullanıcı orada yazmıyorsa yeniden yazılır.
   *
   * Kullanıcıyla inatlaşmaz: kutuya odaklandığı anda nöbet biter, kutuda bizimkinden
   * başka bir değer varsa (kullanıcı düzeltmiştir) dokunulmaz.
   */
  function nobetTut(alan, beklenen) {
    if (!alan || !beklenen) return;
    let kalanTur = 100; // 100 × 300 ms ≈ 30 sn
    const bitir = () => clearInterval(sayac);
    const sayac = setInterval(() => {
      if (kalanTur-- <= 0) return bitir();
      if (!alan.isConnected) return bitir();
      if (document.activeElement === alan) return bitir(); // kullanıcı kutuda, karışma
      const simdi = (alan.value || "").trim();
      if (simdi === beklenen) return;        // yerinde duruyor
      if (simdi === "") { yaz(alan, beklenen); return; } // silinmiş → geri yaz
      return bitir();                        // başka bir şey yazılmış → kullanıcınındır
    }, 300);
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

    // PLAKA KUTUSU EN ÇOK 8 KARAKTER ALIYOR (maske: [a-zA-Z0-9]{8}, ölçüldü 30.11.2026).
    // Daha uzunu yazılırsa SESSİZCE KIRPILIYOR: "3400242834" → "34002428". Böyle bir
    // kırpma yanlış plakayla randevu demek; o yüzden sığmıyorsa hiç yazmıyoruz ve
    // kutuda sebebini söylüyoruz. (Bu uzunluktakiler iş makinesi tescil numaraları.)
    const plakaSigdi = p.length > 0 && p.length <= 8;

    let doldu = 0;
    if (plakaSigdi && yaz(plaka, p)) { doldu++; nobetTut(plaka, p); }
    if (yaz(seri, sr)) { doldu++; nobetTut(seri, sr); }
    if (sehriSec(sehir, veri.sehir)) doldu++;
    if (plakaSigdi && yaz(anaPlaka, p)) { doldu++; nobetTut(anaPlaka, p); }
    if (yaz(anaSeri, sr)) { doldu++; nobetTut(anaSeri, sr); }
    if (sehriSec(anaSehir, veri.sehir)) doldu++;

    const formVar = !!(plaka || anaPlaka);
    if (doldu > 0 || (!plakaSigdi && formVar)) {
      const kod = document.querySelector("#imageControl, [name='imageControl']");
      if (kod) { kod.focus(); kod.placeholder = "Güvenlik kodunu yazın"; }
      bilgiVer(veri, !!kod, plakaSigdi ? null : p);
    }
    return doldu;
  }

  /**
   * KUTUYU GÖRÜNEN YERE KOY.
   *
   * Randevu ekranı www.tuvturk.com.tr sayfasının içine gömülü bir iframe ve iframe sayfadan
   * UZUN: ölçüldü (30.11.2026) → iframe 1200 px, tarayıcı penceresi 768 px. `position: fixed`
   * iframe'in KENDİ görüntü alanına göre konumlandığı için sağ alt köşeye konan kutu sayfanın
   * ~1380 px aşağısına düşüyor; kullanıcı sayfayı sonuna kadar kaydırmadıkça göremiyor.
   * Bu yüzden iframe içindeyken kutu akışın içine, kullanıcının baktığı yerin yanına konur.
   */
  function kutuyuKoy(k, referans) {
    const iframeIci = window.top !== window.self;
    if (!iframeIci) {
      k.style.position = "fixed";
      k.style.right = "12px";
      k.style.bottom = "12px";
      document.documentElement.appendChild(k);
      return;
    }
    k.style.position = "relative"; // içindeki × düğmesi kutuya göre konumlansın
    k.style.margin = "14px auto";
    k.style.maxWidth = "520px";
    k.style.textAlign = "center";
    if (referans && referans.parentElement) referans.parentElement.insertBefore(k, referans.nextSibling);
    else document.body.insertBefore(k, document.body.firstChild);
  }

  /** Sayfada metni verilen parçayı içeren en küçük öğeyi bulur (kutuyu oraya iliştirmek için). */
  function metinliOge(parca) {
    const p = parca.toLocaleLowerCase("tr-TR");
    const hepsi = [...document.querySelectorAll("h1,h2,h3,h4,div,span,p,strong,b,label")];
    const bulunan = hepsi.filter((e) => sadeMetin(e.textContent).toLocaleLowerCase("tr-TR").includes(p));
    // En içteki (en kısa metinli) öğe: başlığın kendisi, onu saran kocaman kapsayıcı değil.
    return bulunan.sort((a, b) => a.textContent.length - b.textContent.length)[0] ?? null;
  }

  /** Kısa bir not: ne dolduruldu, sırada ne var. Kullanıcı neyin olduğunu görsün.
   *  Sürüm de yazılır: eklenti her bilgisayara elle kurulduğu için, eski kalmış bir kopya
   *  ancak böyle görünür (not v1.0.1 derken manifest 1.0.3 ise o makine güncellenmemiş). */
  function bilgiVer(veri, kodVar, sigmayanPlaka) {
    if (document.getElementById("ikikat-not")) return;
    const surum = chrome.runtime.getManifest?.()?.version ?? "";
    const k = document.createElement("div");
    k.id = "ikikat-not";
    if (sigmayanPlaka) {
      // Kırpılmış plakayla randevu alınmasındansa kullanıcı uyarılsın.
      k.textContent = `İkikat${surum ? " v" + surum : ""}: "${veri.plaka}" plaka kutusuna sığmadı `
        + `(kutu en çok 8 karakter alıyor, bu ${sigmayanPlaka.length}). Plakayı elle yazın.`;
      k.style.background = "#b91c1c";
    } else {
      k.textContent = `İkikat${surum ? " v" + surum : ""}: ${veri.plaka}${veri.seri ? " · " + veri.seri : ""} dolduruldu`
        + (kodVar ? " — güvenlik kodunu siz yazın." : ".");
      k.style.background = "#0f766e";
    }
    k.style.cssText += ";z-index:2147483647;max-width:320px;"
      + "color:#fff;font:600 12px/1.4 system-ui,sans-serif;padding:8px 12px;"
      + "border-radius:8px;box-shadow:0 2px 10px rgba(0,0,0,.25)";
    // Güvenlik kodu kutusunun hemen üstü: kullanıcının sıradaki işi orada.
    const kodAlani = document.querySelector("#imageControl, [name='imageControl']");
    kutuyuKoy(k, kodAlani?.parentElement ?? document.querySelector("#txtPlate")?.parentElement ?? null);
    setTimeout(() => k.remove(), sigmayanPlaka ? 15000 : 8000);
  }

  // ─── RANDEVU ONAY EKRANI ───────────────────────────────────────────────────────────────
  // Randevu onaylandığında TÜVTÜRK "Randevunuz Başarıyla Alınmıştır" ekranını gösterir:
  //   Plaka No 60AAG665 | Araç Tipi Traktör | Hizmet Türü ... | Randevu Tarihi 12.12.2026
  //   | İstasyon Ve Saat  Turhal 11:15
  // Burada o üç bilgi okunur ve köşeye "İkikat'a Yaz" bağlantısı konur. Bağlantı paneli açar,
  // kaydı KULLANICI onaylar — eklenti kendi başına panele hiçbir şey yazmaz.

  const PANEL = "https://ikikat.net/dashboard/araclar/sigorta-muayene";

  function sadeMetin(s) {
    return (s || "").replace(/\s+/g, " ").trim();
  }

  /**
   * Etiketi (ör. "Randevu Tarihi") sayfada bulup değerini döndürür. Sınıf adlarına bağlı
   * değil: TÜVTÜRK düzeni değiştirse de etiket yazısı durdukça çalışır.
   */
  function etiketDegeri(etiket) {
    const hedef = sadeMetin(etiket).toLocaleLowerCase("tr-TR");
    const adaylar = [...document.querySelectorAll("div,span,p,td,th,li,label,strong,b,h1,h2,h3,h4,h5,h6")];
    const el = adaylar.find((e) => e.children.length === 0 && sadeMetin(e.textContent).toLocaleLowerCase("tr-TR") === hedef);
    if (!el) return null;
    // Önce kardeşlerde ilk dolu metin (etiket üstte, değer altta düzeni).
    for (let n = el.nextElementSibling; n; n = n.nextElementSibling) {
      const t = sadeMetin(n.textContent);
      if (t) return t;
    }
    // Olmazsa ebeveynin metninden etiketi düş.
    const ust = el.parentElement;
    if (ust) {
      const t = sadeMetin(sadeMetin(ust.textContent).replace(sadeMetin(el.textContent), ""));
      if (t) return t;
    }
    return null;
  }

  /** Sayfanın tamamında TEK bir eşleşme varsa onu döndürür; birden çoksa TAHMİN ETMEZ. */
  function tekEslesme(desen) {
    const hepsi = [...new Set((document.body.innerText || "").match(desen) || [])];
    return hepsi.length === 1 ? hepsi[0] : null;
  }

  function onayEkraniniOku() {
    const govde = document.body.innerText || "";

    const plaka = etiketDegeri("Plaka No");
    const tarihHam = etiketDegeri("Randevu Tarihi");
    const saatHam = etiketDegeri("İstasyon Ve Saat");

    // Etiketten okunamadıysa sayfanın tamamına bak — ama yalnız TEK aday varsa.
    const tarih = (tarihHam && /^\d{2}\.\d{2}\.\d{4}$/.test(tarihHam) ? tarihHam : null)
      ?? tekEslesme(/\b\d{2}\.\d{2}\.\d{4}\b/g);
    const saat = (saatHam && /\b(\d{1,2}:\d{2})\b/.exec(saatHam)?.[1]) ?? tekEslesme(/\b\d{1,2}:\d{2}\b/g);

    // "İstasyon Ve Saat" sayfanın üstündeki ADIM ÇUBUĞUNDA da geçiyor ve oradaki değer
    // "4 Turhal 11:15" gibi adım numarasıyla başlıyor. Baştaki numarayı at.
    const istasyon = saatHam
      ? sadeMetin(saatHam.replace(/\b\d{1,2}:\d{2}\b/, "").replace(/^\s*\d+\s+/, ""))
      : "";

    // ONAY EKRANI MI? Adım çubuğundaki "Tarih"/"İstasyon ve Saat" yazıları randevu daha
    // alınmadan da ekranda duruyor; orada kutu açıp kullanıcıyı yanıltmayalım. Ya onay
    // cümlesi görünür, ya da onay kartına özgü "Plaka No" + "Randevu Tarihi" birlikte okunur.
    const onaylandi = /Randevunuz\s+Başarıyla\s+Alınmıştır/i.test(govde);
    if (!onaylandi && !(plaka && tarihHam)) return null;

    return { plaka: plaka || "", tarih: tarih || "", saat: saat || "", istasyon, govde };
  }

  /**
   * Okunan randevuyu köşede gösterir. Eksik okunduysa SESSİZ GEÇMEZ: ne okuyabildiğini
   * yazar ve ekranın metnini kopyalatır, kullanıcı tarihi elle girebilsin / bize iletebilsin.
   */
  function randevuKutusu(r) {
    if (document.getElementById("ikikat-randevu")) return;
    const tam = r.plaka && r.tarih && r.saat;

    const k = document.createElement("div");
    k.id = "ikikat-randevu";
    k.style.cssText = "z-index:2147483647;max-width:340px;"
      + "background:#fff;color:#0f172a;font:13px/1.5 system-ui,sans-serif;padding:12px 14px;"
      + "border:2px solid #0f766e;border-radius:10px;box-shadow:0 4px 16px rgba(0,0,0,.2)";

    const baslik = document.createElement("div");
    baslik.style.cssText = "font-weight:700;color:#0f766e;margin-bottom:6px";
    baslik.textContent = tam ? "İkikat — randevu okundu" : "İkikat — randevu tam okunamadı";
    k.appendChild(baslik);

    const satir = document.createElement("div");
    satir.style.cssText = "margin-bottom:8px";
    satir.textContent = tam
      ? `${r.plaka} — ${r.tarih} ${r.saat}${r.istasyon ? " (" + r.istasyon + ")" : ""}`
      : `Okunabilen: ${[r.plaka, r.tarih, r.saat].filter(Boolean).join(" · ") || "—"}`;
    k.appendChild(satir);

    if (tam) {
      const a = document.createElement("a");
      const veri = encodeURIComponent(JSON.stringify({ plaka: r.plaka, tarih: r.tarih, saat: r.saat, istasyon: r.istasyon }));
      a.href = `${PANEL}#randevu=${veri}`;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = "İkikat'a Yaz";
      a.style.cssText = "display:inline-block;background:#0f766e;color:#fff;text-decoration:none;"
        + "padding:6px 12px;border-radius:6px;font-weight:600";
      k.appendChild(a);
      const not = document.createElement("div");
      not.style.cssText = "margin-top:6px;color:#64748b;font-size:11px";
      not.textContent = "Panel açılır, kaydetmeden önce size sorar.";
      k.appendChild(not);
    } else {
      const b = document.createElement("button");
      b.textContent = "Ekran metnini kopyala";
      b.style.cssText = "background:#0f766e;color:#fff;border:0;padding:6px 12px;border-radius:6px;"
        + "font-weight:600;cursor:pointer";
      b.addEventListener("click", () => {
        navigator.clipboard.writeText(r.govde).then(
          () => { b.textContent = "Kopyalandı"; },
          () => { b.textContent = "Kopyalanamadı — elle seçin"; },
        );
      });
      k.appendChild(b);
      const not = document.createElement("div");
      not.style.cssText = "margin-top:6px;color:#b91c1c;font-size:11px";
      not.textContent = "Randevu tarihini panele elle girin (Randevu Gir).";
      k.appendChild(not);
    }

    const kapat = document.createElement("button");
    kapat.textContent = "×";
    kapat.setAttribute("aria-label", "Kapat");
    kapat.style.cssText = "position:absolute;top:4px;right:8px;background:none;border:0;"
      + "font-size:18px;line-height:1;color:#94a3b8;cursor:pointer";
    kapat.addEventListener("click", () => k.remove());
    k.appendChild(kapat);

    // Onay başlığının hemen altı — kullanıcının gözü zaten orada.
    kutuyuKoy(k, metinliOge("Başarıyla Alınmıştır") ?? metinliOge("Randevu Tarihi"));
  }

  function onayiDenetle() {
    const r = onayEkraniniOku();
    if (!r) return false;
    // Hiçbir şey okunamadıysa kutu açma: boş kutu kullanıcıyı yanıltır.
    if (!r.plaka && !r.tarih && !r.saat) return false;
    randevuKutusu(r);
    return true;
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

  // ONAY EKRANI her çerçevede, panelden gelinmiş olsun olmasın denetlenir: kullanıcı randevuyu
  // başka bir sekmede ya da doğrudan TÜVTÜRK'ten de almış olabilir. Onay ekranı iframe'de
  // açılıyor (ölçüldü: üst sayfada "Başarıyla Alınmıştır" metni yok).
  bekleVeOnayaBak();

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

  /**
   * Onay ekranı ASP.NET postback'i sonrası geldiği için sayfa yeniden yüklenir; yine de
   * geç gelen bir parça olabilir diye 20 saniye izlenir. Kutu bir kez açılır.
   */
  function bekleVeOnayaBak() {
    if (onayiDenetle()) return;
    // SÜRE SINIRI YOK: randevu almak dakikalar sürüyor ve adımlar sayfa yenilenmeden
    // (kısmi postback ile) ilerleyebiliyor. Gözlemciye süre koyarsak onay ekranı geldiğinde
    // çoktan durmuş olur. Kutu bir kez açılınca gözlemci kendiliğinden kapanır.
    const gozlemci = new MutationObserver(() => { if (onayiDenetle()) gozlemci.disconnect(); });
    gozlemci.observe(document.documentElement, { childList: true, subtree: true });
  }

  /** Alanlar sonradan geliyor olabilir: 15 saniye boyunca sayfayı izler, dolunca durur. */
  function bekleVeDoldur(v) {
    if (alanlariDoldur(v) > 0) return;
    const gozlemci = new MutationObserver(() => { if (alanlariDoldur(v) > 0) gozlemci.disconnect(); });
    gozlemci.observe(document.documentElement, { childList: true, subtree: true });
    setTimeout(() => gozlemci.disconnect(), 15000);
  }
})();
