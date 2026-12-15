// GELEN SİGORTA TEKLİFLERİNİ MAİLDEN OKU
//
// Teklif istediğimiz acenteler cevabı maille gönderiyor. Üç biçim geliyor:
//   • PDF ek       → sigorta şirketinin poliçe teklifi; rakam metinden birebir okunur.
//   • mail gövdesi → "en uygun Doğa sigortadan 11.895 tl" gibi cümleler.
//   • resim ek     → acentenin karşılaştırma tablosunun ekran görüntüsü. Makine okuyamaz;
//                    ek saklanır, kayıt "elle bakılmalı" diye işaretlenir.
//
// Okunanlar sigorta_teklif tablosuna yazılır → ana sayfadaki "Teklif Karşılaştır" ekranında
// elle girilenlerle yan yana görünür, en ucuz zaten orada vurgulanıyor.
//
// KESİLMİŞ POLİÇE gelirse (teklif değil, poliçenin kendisi) arac_police kaydı AÇILIR:
// PDF depoya yüklenir, aracın sigorta bitiş tarihi güncellenir, o dönemin teklifleri
// poliçeye bağlanır. Böylece "Poliçe Ekle" ekranını elle doldurmaya gerek kalmaz.
//
// NEREDE ÇALIŞIR: Vercel paylaşımlı hosting'in IMAP'ına bağlanamıyor (Arvento mail senkronunda
// da aynı sorun var) → bu script ŞİRKET MAKİNESİNDE zamanlanmış görevle çalışır.
//
// Çalıştırma:
//   node scripts/sigorta-teklif-mail.mjs            → son duruma göre yeni mailler
//   node scripts/sigorta-teklif-mail.mjs --gun 90   → son 90 günü yeniden tara
//   node scripts/sigorta-teklif-mail.mjs --deneme   → hiçbir şey yazma, ne bulduğunu göster
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { createClient } from "@supabase/supabase-js";
// pdfjs'in node sürümü yüklenirken DOMMatrix arar; bunu @napi-rs/canvas sağlıyor. Paket
// pdfjs'in İSTEĞE BAĞLI eşi olduğu için bir npm kurulumunda sessizce düşebiliyor — 05.11.2026'da
// düştü ve bu script günlerce ilk satırında öldü. O yüzden package.json'da AÇIKÇA yazılı
// (devDependencies; yalnız yerel scriptler kullanıyor, Vercel'e gerek yok). Kaldırma.
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { teklifResminiOku } from "./teklif-resim-oku.mjs";
import { policePdfOku } from "./police-pdf-oku.mjs";
import { pushGonder } from "./push-gonder.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const kok = path.join(__dirname, "..");
const env = Object.fromEntries(
  fs.readFileSync(path.join(kok, ".env.local"), "utf8").split(/\r?\n/)
    .filter((l) => l.includes("=") && !l.startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]),
);
const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);

const arg = process.argv.slice(2);
const DENEME = arg.includes("--deneme");
const GUN = (() => { const i = arg.indexOf("--gun"); return i >= 0 ? Number(arg[i + 1]) || 30 : null; })();

const log = (...a) => console.log(new Date().toLocaleTimeString("tr-TR"), ...a);

// ───────────────────────── yardımcılar ─────────────────────────

const plakaNorm = (s) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/**
 * Para ayrıştırma. İki biçim de geliyor:
 *   "12,522.00 TL"  → PDF (İngiliz biçimi)
 *   "11.895,00 TL"  → mail gövdesi (Türk biçimi)
 * Kural: iki ayraç da varsa SONUNCUSU ondalıktır; tek ayraç varsa ve sağında tam 3 hane
 * varsa binliktir, değilse ondalıktır.
 */
function paraCoz(ham) {
  let s = String(ham).replace(/[^\d.,]/g, "");
  if (!s) return NaN;
  const sonNokta = s.lastIndexOf("."), sonVirgul = s.lastIndexOf(",");
  if (sonNokta >= 0 && sonVirgul >= 0) {
    const ondalik = sonNokta > sonVirgul ? "." : ",";
    const binlik = ondalik === "." ? "," : ".";
    s = s.split(binlik).join("").replace(ondalik, ".");
  } else if (sonNokta >= 0 || sonVirgul >= 0) {
    const ayrac = sonNokta >= 0 ? "." : ",";
    const sag = s.length - s.lastIndexOf(ayrac) - 1;
    s = sag === 3 ? s.split(ayrac).join("") : s.replace(ayrac, ".");
  }
  const v = parseFloat(s);
  return Number.isFinite(v) ? v : NaN;
}

/** Metinde geçen ilk tanımlı plakayı bul (yazım farklarına dayanıklı). */
function plakaBul(metin, plakalar) {
  const n = plakaNorm(metin);
  let enIyi = null;
  for (const p of plakalar) {
    if (p.norm.length >= 6 && n.includes(p.norm)) {
      if (!enIyi || p.norm.length > enIyi.norm.length) enIyi = p;
    }
  }
  return enIyi;
}

/** Kasko mu trafik mi? Konu ve gövdeye bakar; ipucu yoksa trafik sayılır (talep çoğunlukla o). */
function tipBul(metin) {
  return /kasko/i.test(metin) ? "kasko" : "trafik";
}

/**
 * Metinde geçen tanımlı sigorta firmasını bul.
 *
 * KELİME SINIRI ŞART: ilk sürüm düz "içeriyor mu" bakıyordu ve Sompo poliçesindeki
 * "işletilmesinden DOĞAN zararları" ifadesini "Doğa Sigorta" sanıyordu. Artık eşleşme
 * ancak kelime başı/sonu tamsa sayılıyor.
 *
 * Her firma için birden çok anahtar denenir: tam ad, "sigorta"sız hâli ve ayırt edici
 * ilk kelime ("Sompo Japan Sigorta" → "sompo"; poliçede yalnız "SOMPO SİGORTA" yazıyor).
 * En UZUN eşleşme kazanır — "Türkiye Sigorta" ile "Türkiye Katılım Sigorta" karışmasın.
 */
function firmaAnahtarlari(f) {
  const tam = f.toLocaleLowerCase("tr").trim();
  const sigortasiz = tam.replace(/\s*sigorta(sı)?\s*$/u, "").trim();
  const ilk = sigortasiz.split(/\s+/)[0] ?? "";
  const set = new Set([tam, sigortasiz]);
  if (ilk.length >= 4) set.add(ilk);
  return [...set].filter((k) => k.length >= 3);
}

/**
 * TÜRKÇE HARF KATLAMA — eşleştirmenin İKİ tarafına da uygulanır.
 *
 * 12.12.2026, 60 DB 904 trafik teklifi: panelde "firma belirtilmemiş" kaldı. Tanımlarda
 * şirket "Allıanz Sigorta" diye NOKTASIZ ı ile kayıtlıydı (büyük "ALLIANZ" yazısının
 * Türkçe küçültülmesinden kalma bir yazım), acente ise mailde "Allianz" yazmıştı.
 * Aynı tuzak Hdı / Quıck / Unıco'da da duruyor; onlar bugüne kadar acente markayı BÜYÜK
 * harfle yazdığı için TESADÜFEN tutuyordu ("HDI" → tr küçültme → "hdı").
 * Yazımdaki ı/i, ş/s, ğ/g farkı artık eşleşmeyi bozmuyor.
 */
function katla(s) {
  return String(s ?? "").toLocaleLowerCase("tr")
    .replace(/ı/g, "i").replace(/ş/g, "s").replace(/ğ/g, "g")
    .replace(/ü/g, "u").replace(/ö/g, "o").replace(/ç/g, "c");
}

/**
 * ORTAK ANAHTAR SAYILMAZ.
 *
 * "Türkiye Sigorta" ile "Türkiye Katılım Sigorta"nın ikisi de "türkiye" anahtarını
 * üretiyor ve bu kelime acente adreslerinde geçiyor ("TÜRKİYE, Ankara 6530, Çankaya...").
 * Allianz teklif PDF'inin ilk satırları bu yüzden "Türkiye Katılım Sigorta" sanılıyordu.
 * Birden fazla firmada çıkan anahtar atılır: YANLIŞ firma yazmaktansa boş bırakmak yeğdir
 * (boş alan ekranda görünür ve elle seçilir, yanlış isim fark edilmez).
 */
// ŞEHİR ADI OLAN ŞİRKETLER. "Ankara Sigorta" gerçek bir şirket ama "ankara" tek başına
// her poliçenin acente adresinde geçiyor ("TÜRKİYE, Ankara 6530, Çankaya..."). Bir Allianz
// teklifi bu yüzden "Ankara Sigorta" okunuyordu. Bu şirketler yalnız TAM adıyla aranır.
const SEHIR_ADI = new Set(["ankara"]);
function firmaAnahtarTablosu(firmalar) {
  const tablo = firmalar.map((f) => ({
    ad: f,
    anahtarlar: [...new Set(firmaAnahtarlari(f).map(katla))].filter((a) => !SEHIR_ADI.has(a)),
  }));
  const sayac = new Map();
  for (const t of tablo) for (const a of t.anahtarlar) sayac.set(a, (sayac.get(a) ?? 0) + 1);
  for (const t of tablo) t.anahtarlar = t.anahtarlar.filter((a) => sayac.get(a) === 1);
  return tablo;
}
const HARF = "a-z0-9";   // katla() sonrası Türkçe harf kalmıyor
function kelimeVarMi(alt, anahtar) {
  const kacir = anahtar.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // "sigorta" ile biten anahtarda Türkçe EK serbest: "Ankara sigortadan", "Doğa
  // sigortasından", "Neova sigortaya". Kelime sınırı şartı eki de dışarıda bırakıyordu;
  // kısa anahtarı ("ankara") olmayan şirketler bu yüzden hiç bulunamıyordu.
  const ek = anahtar.endsWith("sigorta") ? `[${HARF}]{0,6}` : "";
  return new RegExp(`(^|[^${HARF}])${kacir}${ek}([^${HARF}]|$)`, "i").test(alt);
}
function firmaBul(metin, firmalar) {
  // ŞİRKET ADI GİBİ GÖRÜNEN AMA ŞİRKET OLMAYAN İKİ KALIP — ikisi de ölçümle çıktı:
  //  • Genel şartlarda her poliçede geçen "...türkiye sigorta reasürans ve emeklilik
  //    şirketleri birliği (TSB)..." ibaresi. Dört Doğa poliçesi bu yüzden "Türkiye
  //    Sigorta" okunuyordu.
  //  • "Ö.Şirket Kodu SOMPO JAPAN SİGORTA A.Ş." — bu ÖNCEKİ sigortacıdır, poliçeyi kesen
  //    değil. Bir Neova poliçesi bu yüzden Sompo sanılıyordu.
  const alt = katla(metin)
    .replace(/turkiye sigorta[\s\S]{0,80}?birligi/g, " ")
    .replace(/(?<![a-z0-9])(onceki\s*(sigorta\s*)?|o\.\s*)sirket[^\n]{0,70}/g, " ");
  let enIyi = null;
  for (const t of firmaAnahtarTablosu(firmalar)) {
    for (const anahtar of t.anahtarlar) {
      if (!kelimeVarMi(alt, anahtar)) continue;
      if (!enIyi || anahtar.length > enIyi.uzunluk) enIyi = { ad: t.ad, uzunluk: anahtar.length };
    }
  }
  return enIyi?.ad ?? null;
}

/** PDF'ten düz metin (satır düzeni korunarak). */
async function pdfMetin(buf) {
  const pdf = await getDocument({ data: new Uint8Array(buf), useSystemFonts: true }).promise;
  let cikti = "";
  for (let i = 1; i <= pdf.numPages; i++) {
    const t = await (await pdf.getPage(i)).getTextContent();
    const satirlar = new Map();
    for (const it of t.items) {
      if (!it.str?.trim()) continue;
      const y = Math.round(it.transform[5]);
      if (!satirlar.has(y)) satirlar.set(y, []);
      satirlar.get(y).push({ x: it.transform[4], s: it.str });
    }
    for (const [, p] of [...satirlar.entries()].sort((a, b) => b[0] - a[0])) {
      cikti += p.sort((a, b) => a.x - b.x).map((q) => q.s).join(" ").replace(/\s+/g, " ").trim() + "\n";
    }
  }
  return cikti;
}

/**
 * Etiket eşleştirme için metni sadeleştirir: DÖRT i harfi de ("İ I ı i") tek "i"ye
 * indirilir, sonra küçültülür.
 *
 * NİYE: JavaScript'te "PRİM".toLowerCase() = "pri̇m" — araya U+0307 (birleşen nokta)
 * giriyor ve düz "prim" ile EŞİT ÇIKMIYOR. Bu yüzden /Prim/i deseni büyük harfle
 * yazılmış "PRİM"i hiç yakalamıyor. Aynı tuzak bu dosyada trNorm'da da anlatılıyor.
 */
const etiketNorm = (s) => String(s ?? "").replace(/[İIıi]/g, "i").toLowerCase();

/**
 * PDF teklifinden ÖDENECEK tutar. Net prim DEĞİL — vergiler dahil brüt rakam.
 *
 * İKİ KURAL, ikisi de pahalıya öğrenildi:
 *
 * 1) TÜRKÇE "İ" TUZAĞI — 24.11.2026: Serdar ÇUHADAROĞLU'nun 60 AFA 401 kasko teklifinde
 *    PDF'te "BRÜT PRİM 19,308.17 TL" yazılıydı, desen /Brüt\s*Prim/i idi ve eşleşmedi:
 *    "PRİM".toLowerCase() = "pri̇m" (araya U+0307 giriyor). Mail "rakam yok" diye kapandı,
 *    19.308,17 TL'lik teklif hiç görünmedi. Metin önce etiketNorm'dan geçer, desenler küçük harf.
 *
 * 2) DESEN SATIR SINIRINI GEÇMEZ. Allianz trafik poliçesinde etiketler bir satırda
 *    ("... Garanti Fonu Trafik Fonu Ödenecek Prim"), rakamlar ALT satırda duruyor. \s* satır
 *    sonunu aştığı için alt satırın ilk sayısı (415,88) prim sanıldı — oysa prim 23.289,44.
 *    YANLIŞ RAKAM, rakamsızlıktan kötüdür: teklif ekranında "en ucuz" diye öne çıkar.
 *    Artık her satır ayrı denenir; etiket ile rakam AYNI satırda olmak zorunda.
 *
 * Depodaki 46 poliçe PDF'i (14 sigorta şirketi) ile ölçüldü: eski hâli 28'inde tutar
 * buluyordu, bu hâli 35'inde buluyor ve hiçbirinde satır atlayıp yanlış sayı almıyor.
 * Okunamayan 11'i hep trafik poliçesi; rakam etiketten ayrı bir tablo hücresinde duruyor.
 * MODEL DENENDİ, OLMADI: aynı 11 belgede policePdfOku 4'ünü doğru okudu, birkaçında sigorta
 * şirketini bile uydurdu (Axa poliçesine "Allianz" dedi). Okunamayan belge artık sessizce
 * düşmüyor; "elle girilmeli" kaydı açılıp bildirim gidiyor (bkz. elleBekleyenAc).
 */
function pdfTutar(metin) {
  const desenler = [
    // "prim\w*": PRİMİ / PRİMİ: gibi ekli yazımlar da tutsun (Türkiye Katılım: "BRÜT PRİMİ 13974.84").
    /toplam\s*brüt\s*prim\w*\s*:?\s*([\d.,]+)/,
    /brüt\s*prim\w*\s*:?\s*([\d.,]+)/,
    /toplam\s*ödenecek\s*prim\w*\s*:?\s*([\d.,]+)/,
    /ödenecek\s*prim\w*\s*:?\s*([\d.,]+)/,
    /ödenecek\s*tutar\s*:?\s*([\d.,]+)/,
    /toplam\s*prim\w*\s*:?\s*([\d.,]+)/,
    /genel\s*toplam\s*:?\s*([\d.,]+)/,
    // Poliçe/teklif metinlerindeki kalıp cümle: "...ait toplam 11,343.08 TRY tutarındaki prim..."
    /toplam\s*([\d.,]+)\s*(?:tl|try)?\s*tutarındaki\s*prim/,
  ];
  // "NET PRİM" hiçbir desende yok ve olmamalı: ödenecek rakam brüt olandır. Araya kelime
  // giremediği için /toplam\s*prim/ de "TOPLAM NET PRİM" satırını yakalamaz.
  const satirlar = etiketNorm(metin).split(/\r?\n/);
  for (const d of desenler) {
    for (const satir of satirlar) {
      const m = satir.match(d);
      // 100 TL ALTI KABUL EDİLMEZ: araç poliçesinde böyle bir prim yok, o rakam tablodan
      // yanlışlıkla kapılmış bir yan kalem demektir. Kabul edilmeyince belge "elle girilmeli"
      // listesine düşer — sessizce yanlış rakam yazmaktan iyidir.
      if (m) { const v = paraCoz(m[1]); if (v >= 100) return v; }
    }
  }

  // ETİKET ÜSTTE, RAKAM ALT SATIRDA — tablo başlığı. 12.12.2026, 60 DB 904 Allianz trafik
  // teklifi bu yüzden okunamadı ve ekteki belge sessizce düştü:
  //     "garanti fonu trafik fonu ödenecek prim"
  //     "32.88 tl  82.21 tl  1,841.44 tl"
  // Yukarıdaki notta anlatılan ESKİ hata alt satırın İLK sayısını almaktı (415,88 → yanlış).
  // Buradaki kural farklı ve dar: etiket başlık satırının SONUNDA olacak (yani son sütun),
  // o zaman karşılığı da alt satırın SON rakamıdır. Başlık satırında rakam varsa buraya
  // hiç gelinmez; üstteki döngü zaten aynı satırda arıyor.
  const sonSutunEtiketi = [
    /toplam\s*brüt\s*prim\w*$/, /brüt\s*prim\w*$/,
    /toplam\s*ödenecek\s*prim\w*$/, /ödenecek\s*prim\w*$/,
    /ödenecek\s*tutar$/, /toplam\s*prim\w*$/, /genel\s*toplam$/,
  ];
  for (let i = 0; i < satirlar.length - 1; i++) {
    const baslik = satirlar[i].trim();
    if (/\d/.test(baslik)) continue;                       // rakamlı satır başlık değildir
    if (!sonSutunEtiketi.some((d) => d.test(baslik))) continue;
    const sayilar = [...satirlar[i + 1].matchAll(/([\d][\d.,]*)/g)]
      .map((x) => paraCoz(x[1])).filter((v) => v >= 100);
    if (sayilar.length) return sayilar[sayilar.length - 1];
  }
  return NaN;
}

/**
 * Mailin okunabilir metni: imza/altıntı kuyruğu atılır, boş satırlar sadeleştirilir.
 * Teklif ekranında "maili oku" ile gösterilecek; çok uzun olmasının anlamı yok.
 */
function mailGovdesi(govde) {
  const kesik = String(govde ?? "").split(/\n-{2,}\s*\n|\n_{4,}\s*\n|\nOn .* wrote:|\n\d{1,2}[.\/]\d{1,2}[.\/]\d{4}.*yazdı:/)[0];
  const temiz = kesik.replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim();
  return temiz ? temiz.slice(0, 4000) : null;
}

/**
 * Türkçe duyarsız arama için normalize.
 *
 * JavaScript'te "İ".toLowerCase() = "i" + birleşen nokta (U+0307); düz "i" ile EŞİT DEĞİL.
 * Bu yüzden /TEKLİF/i deseni "Teklif" yazısını HİÇ yakalamıyordu. Harfler önce elle
 * eşlenir, sonra küçültülür.
 */
function trNorm(s) {
  return String(s ?? "")
    .replace(/İ/g, "i").replace(/I/g, "ı")
    .toLocaleLowerCase("tr")
    .replace(/\s+/g, " ");
}

/**
 * Gelen PDF KESİLMİŞ POLİÇE mi, yoksa teklif mi?
 *
 * Eski kural "ilk 200 karakterde TEKLİF geçmiyorsa poliçedir" idi ve iki yerden kırıldı:
 *   • /TEKLİF/i Türkçe büyük İ yüzünden "Teklif" ile eşleşmiyordu (yukarıya bakın).
 *   • HDI teklifinde "Teklif Bilgileri" 250. karakterde başlıyor, pencere dışında kalıyordu.
 * Sonuç: bir TEKLİF poliçe olarak kaydedildi, araç sigortalı göründü ve o araca gelen
 * bütün teklifler o sahte poliçeye bağlanıp ekrandan kayboldu.
 *
 * Bu YALNIZCA ÖN ELEMEDİR. Desenle kesin ayrım yapılamıyor: Sompo teklifi "işbu poliçede
 * belirtilen" diye genel şart metni taşıyor, HDI teklifinde "Önceki Poliçe No" yazıyor.
 * Son kararı belgeyi zaten okuyan model veriyor (police-pdf-oku.mjs → belgeTipi).
 * Buradaki eleme sadece "hiç ilgisiz PDF'i modele göndermemek" içindir.
 */
function kesilmisPoliceMi(metin) {
  const n = trNorm(metin.slice(0, 4000))
    .replace(/önceki poliçe[^.]{0,40}/g, " ");      // "Önceki Poliçe No ..." poliçe kanıtı sayılmaz
  const teklifIzi = /teklif no|teklif bilgileri|teklif formu|fiyat teklifi|sigortası teklifi|teklifidir/.test(n);
  if (teklifIzi) return false;
  return /poliçe no|poliçesi|poliçesidir|police no/.test(n);
}

/**
 * Kesilmiş poliçeyi sisteme kaydet: arac_police satırı + PDF + araç bitiş tarihi.
 *
 * ACENTE POLİÇEDE YAZMAZ — poliçede yalnız acente NUMARASI var, adı yok. Bu yüzden acente
 * maili GÖNDERENDEN alınır; tekliflerde de aynı kaynak kullanılıyor.
 *
 * EKSİK ALANLA KAYIT AÇILMAZ: poliçe no, bitiş tarihi ve plaka şart. Yarım bir poliçe
 * kaydı, hiç kayıt olmamasından kötüdür — elle girilmesi için log'a yazılır.
 */
async function policeyiKaydet(metin, ek, arac, acente, p, { plakalar, firmalar }) {
  const dosyaAdi = ek.filename ?? "police.pdf";
  if (!env.ANTHROPIC_API_KEY) { log(`  [poliçe] ${dosyaAdi} — okuma anahtarı yok, elle girilmeli`); return false; }

  let v;
  try {
    v = await policePdfOku(metin, env.ANTHROPIC_API_KEY);
  } catch (e) { log(`  [poliçe] ${dosyaAdi} — okunamadı: ${e.message}`); return false; }

  // BELGE GERÇEKTEN POLİÇE Mİ? Desen eleme yanılabiliyor (teklif belgeleri de "poliçe"
  // kelimesi taşıyor); son söz belgeyi okuyan modelde. Teklifse buradan çıkılır, mailin
  // normal teklif akışı devam eder.
  if (v.belgeTipi !== "police") {
    log(`  [teklif] ${dosyaAdi} — bu bir teklif belgesi, poliçe açılmadı`);
    return "teklif";
  }

  // Plaka: poliçeden okunan öncelikli, tutmazsa mailden bulunan araç kullanılır.
  const pdfArac = v.plaka ? plakaBul(v.plaka, plakalar) : null;
  const hedefArac = pdfArac ?? arac;
  const tip = v.tip ?? tipBul(`${p.subject ?? ""} ${metin.slice(0, 300)}`);

  const eksik = [];
  if (!hedefArac) eksik.push("plaka");
  if (!v.policeNo) eksik.push("poliçe no");
  if (!v.bitisTarihi) eksik.push("bitiş tarihi");
  if (eksik.length) { log(`  [poliçe] ${dosyaAdi} — ${eksik.join(", ")} okunamadı, elle girilmeli`); return false; }

  // AYNI POLİÇE İKİNCİ KEZ YAZILMASIN. Numara birebir karşılaştırılamıyor: aynı belge
  // bir kez "140065714", bir kez "140065714/0" (zeyil no ekli) okunabiliyor. Rakamlar
  // sadeleştirilerek ve ayrıca aynı dönem+tutar kaydı aranarak bakılır.
  const sadeNo = (x) => String(x ?? "").replace(/\D/g, "").replace(/0+$/, "");
  const { data: mevcutlar } = await sb.from("arac_police")
    .select("id, police_no, baslangic_tarihi, tutar")
    .eq("arac_id", hedefArac.id).eq("police_tipi", tip);
  const ayni = (mevcutlar ?? []).find((m) =>
    (m.police_no && sadeNo(m.police_no) === sadeNo(v.policeNo))
    || (m.baslangic_tarihi && m.baslangic_tarihi === v.baslangicTarihi
        && Math.abs(Number(m.tutar ?? 0) - Number(v.brutPrim ?? 0)) < 1));
  if (ayni) { log(`  [poliçe] ${hedefArac.plaka} ${tip} ${v.policeNo} — zaten kayıtlı`); return false; }

  const firma = v.sigortaFirmasi ? (firmaBul(v.sigortaFirmasi, firmalar) ?? v.sigortaFirmasi) : null;

  // POLİÇELEŞTİRME İSTEDİĞİMİZ TEKLİFTEN Mİ KESİLMİŞ?
  // Teklifler ekranından "Poliçeleştir" denince o teklife police_talep_tarihi yazılıyor.
  // Gelen poliçe başka firmadan ya da başka rakama kesilmişse kayıt YİNE açılır (poliçe
  // gerçek, kayda girmemesi daha kötü) ama sebebi yazılır ve ekranda kırmızı görünür.
  let uyari = null;
  const { data: istenenler } = await sb.from("sigorta_teklif")
    .select("sigorta_firmasi, teklif_tutari, police_talep_tarihi")
    .eq("arac_id", hedefArac.id).eq("police_tipi", tip)
    .not("police_talep_tarihi", "is", null)
    .order("police_talep_tarihi", { ascending: false }).limit(1);
  const istenen = istenenler?.[0];
  if (istenen) {
    const farklar = [];
    const sadeles = (x) => String(x ?? "").toLocaleLowerCase("tr").replace(/\s+/g, " ").trim();
    if (firma && istenen.sigorta_firmasi && sadeles(firma) !== sadeles(istenen.sigorta_firmasi)) {
      farklar.push(`firma: ${istenen.sigorta_firmasi} istenmişti, ${firma} kesilmiş`);
    }
    // 1 TL'nin altındaki fark yuvarlamadır, uyarı sayılmaz.
    if (v.brutPrim != null && istenen.teklif_tutari > 0 && Math.abs(v.brutPrim - istenen.teklif_tutari) >= 1) {
      const yaz = (n) => n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      farklar.push(`tutar: ${yaz(istenen.teklif_tutari)} TL istenmişti, ${yaz(v.brutPrim)} TL kesilmiş`);
    }
    if (farklar.length) uyari = farklar.join(" · ");
  }

  const kayit = {
    arac_id: hedefArac.id,
    police_tipi: tip,
    tutar: v.brutPrim,
    sigorta_firmasi: firma,
    acente: acente.ad,                                   // poliçede yok → maili gönderen acente
    islem_tarihi: (p.date ?? new Date()).toISOString().slice(0, 10),
    baslangic_tarihi: v.baslangicTarihi,
    bitis_tarihi: v.bitisTarihi,
    police_no: v.policeNo,
    police_url: null,
    created_by: null,                                    // insan değil, mail okuyucu açtı
    otomatik_uyari: uyari,
  };
  if (DENEME) {
    log(`  [deneme/poliçe] ${hedefArac.plaka} ${tip} ${firma} ${v.brutPrim} TL · ${v.baslangicTarihi}→${v.bitisTarihi} · ${v.policeNo} · ${acente.ad}`);
    if (uyari) log(`     UYUŞMUYOR → ${uyari}`);
    return false;
  }

  const { data: yeni, error } = await sb.from("arac_police").insert(kayit).select("id").single();
  if (error) { log(`  [poliçe] ${hedefArac.plaka} YAZILAMADI: ${error.message}`); return false; }

  // PDF depoya: ekrandaki "Poliçe PDF" alanının indirdiği yolun aynısı (police/<id>/police.pdf).
  const yol = `police/${yeni.id}/police.pdf`;
  const { error: yErr } = await sb.storage.from("araclar").upload(yol, ek.content, {
    contentType: ek.contentType ?? "application/pdf", upsert: true,
  });
  if (yErr) log(`  [poliçe] PDF yüklenemedi: ${yErr.message}`);
  else {
    const url = sb.storage.from("araclar").getPublicUrl(yol).data.publicUrl;
    await sb.from("arac_police").update({ police_url: url }).eq("id", yeni.id);
  }

  // Ekrandan kaydedilince ne oluyorsa aynısı: araç bitiş tarihi, teklif isteği temizliği,
  // tekliflerin poliçeye bağlanması, "vazgeçildi" işaretinin kalkması.
  await sb.from("araclar")
    .update({ [tip === "kasko" ? "kasko_bitis" : "trafik_sigorta_bitis"]: v.bitisTarihi })
    .eq("id", hedefArac.id);
  await sb.from("teklif_gonderim").delete().eq("arac_id", hedefArac.id).eq("police_tipi", tip);
  await sb.from("sigorta_teklif").update({ police_id: yeni.id })
    .eq("arac_id", hedefArac.id).eq("police_tipi", tip).is("police_id", null);
  await sb.from("sigorta_vazgec").delete().eq("arac_id", hedefArac.id).eq("police_tipi", tip);

  log(`  ★ POLİÇE ${hedefArac.plaka} ${tip} · ${firma ?? "?"} · ${(v.brutPrim ?? 0).toLocaleString("tr-TR")} TL · ${v.baslangicTarihi}→${v.bitisTarihi} · ${acente.ad}`);
  if (uyari) log(`     ! UYUŞMUYOR → ${uyari}`);

  await bildirimGonder(hedefArac, tip, {
    baslik: uyari
      ? `${hedefArac.plaka} — poliçe geldi, DİKKAT`
      : `${hedefArac.plaka} ${tip === "kasko" ? "Kasko" : "Trafik"} poliçesi kaydedildi`,
    govde: uyari
      ? uyari
      : `${firma ?? "?"} · ${(v.brutPrim ?? 0).toLocaleString("tr-TR")} ₺ · ${v.bitisTarihi} tarihine kadar`,
    etiket: `police-${hedefArac.id}-${tip}`,
    kategori: "sigorta-police",
  });
  return true;
}

/**
 * Bildirimi gönder: TEKLİFİ İSTEYEN kullanıcı + yöneticiler.
 *
 * İsteyen kişi teklif_gonderim.isteyen_id'de duruyor (teklif istenirken yazılıyor).
 * Eski kayıtlarda boş olabilir — o zaman yalnız yöneticilere gider, bildirim hiç
 * gitmemesindense eksik gitmesi yeğdir.
 */
async function bildirimGonder(arac, tip, icerik) {
  try {
    const { data: g } = await sb.from("teklif_gonderim")
      .select("isteyen_id").eq("arac_id", arac.id).eq("police_tipi", tip)
      .not("isteyen_id", "is", null)
      .order("created_at", { ascending: false }).limit(1);
    const isteyen = g?.[0]?.isteyen_id ? [g[0].isteyen_id] : [];
    const n = await pushGonder(sb, env, { ...icerik, url: "/dashboard" }, isteyen);
    if (n > 0) log(`     bildirim → ${n} cihaz`);
  } catch (e) {
    log(`     bildirim gönderilemedi: ${e.message}`);   // bildirim hatası veriyi etkilemesin
  }
}

/**
 * Bu maili bir daha işleme — okuma masrafı boşa gitmesin.
 *
 * İLK işaret kalır: bir mailde hem poliçe eki hem rakamsız gövde olabiliyor; poliçe
 * işlendikten sonra gövde "rakam yok" deyip ilk kaydın üstüne yazıyordu ve kayıtta
 * mailin ne olduğu yanlış görünüyordu.
 */
async function mailiIsaretle(kimlik, sonuc) {
  if (DENEME) return;
  await sb.from("sigorta_mail_islenen")
    .upsert({ kimlik, sonuc }, { onConflict: "kimlik", ignoreDuplicates: true });
}

/** Teklif resmini depoya yükle, herkese açık adresini döndür (yüklenemezse null). */
async function ekYukle(ek, aracId, uid) {
  if (DENEME) return null;
  const uzanti = (ek.filename?.split(".").pop() ?? "png").replace(/[^\w]/g, "");
  const yol = `sigorta-teklif/${aracId}/${uid}.${uzanti}`;
  const { error } = await sb.storage.from("araclar").upload(yol, ek.content, {
    contentType: ek.contentType ?? "image/png", upsert: true,
  });
  if (error) { log(`  ek yüklenemedi (${ek.filename ?? "ek"}): ${error.message}`); return null; }
  return sb.storage.from("araclar").getPublicUrl(yol).data.publicUrl;
}

/**
 * Ek gerçekten TEKLİF RESMİ mi, yoksa mail imzasındaki logo mu?
 *
 * Anadolu Sigorta'nın mailinde 8 adet resim eki var: şirket logosu, sosyal medya ikonları,
 * kampanya afişi... Bunları "teklif resmi" sayınca her imzalı mail elle-girilecek listesine
 * düşüyordu. Ayırt edici iki işaret: BOYUT (teklif tabloları 500 KB+, logolar 1-40 KB) ve
 * DOSYA ADI (logo/icon/banner gibi kelimeler).
 */
const IMZA_ADI = /logo|icon|banner|signature|imza|gptw|footer|sosyal/i;
function teklifResmiMi(ek) {
  if (!/^image\//i.test(ek.contentType ?? "")) return false;
  if (IMZA_ADI.test(ek.filename ?? "")) return false;
  return (ek.size ?? 0) >= 80 * 1024;
}

/**
 * Gönderenin alan adından sigorta firmasını çıkar: egur@anadolusigorta.com.tr → Anadolu Sigorta.
 *
 * Burada kelime sınırı ARANMAZ — alan adları bitişik yazılır ("anadolusigorta"), sınır şartı
 * aramayı engelliyordu. Alan adı zaten çok ayırt edici olduğu için gevşek eşleşme güvenli.
 * İmza metni için sınırlı arama sürer (orada normal cümleler var, yanlış eşleşme riski gerçek).
 */
function gonderendenFirma(gonderen, govde, firmalar) {
  const alan = katla(gonderen.split("@")[1] ?? "").replace(/[^a-z0-9]/g, "");
  let enIyi = null;
  for (const f of firmalar) {
    for (const anahtar of firmaAnahtarlari(f).map(katla)) {
      const bitisik = anahtar.replace(/\s+/g, "");
      if (bitisik.length >= 5 && alan.includes(bitisik) && (!enIyi || bitisik.length > enIyi.uzunluk)) {
        enIyi = { ad: f, uzunluk: bitisik.length };
      }
    }
  }
  return enIyi?.ad ?? firmaBul((govde ?? "").slice(-600), firmalar);
}

/**
 * Mail gövdesinden tutarlar: "Doğa sigortadan 11.895 tl" / "Neova şirketinden 10.330 tl".
 * Firma adı ile tutarın aynı cümlede olmasını arar; birden fazla varsa hepsini döndürür.
 */
function govdedenTeklifler(metin, firmalar) {
  const sonuc = [];
  // Alıntılanan eski mailleri ("Gönderen:" sonrası) kesip yalnız acentenin yazdığına bak.
  const kesik = (metin.split(/_{5,}|Gönderen:|From:|-----Original/i)[0] ?? metin).replace(/\s+/g, " ");
  // NOKTADAN BÖLME YOK: "11.895" sayısı ikiye ayrılıyordu. Tutarları tarayıp her birinin
  // ÖNCESİNDEKİ pencerede firma adı arıyoruz ("En uygun Doğa sigortadan 11.895 tl").
  const re = /([\d][\d.,]{2,})\s*(?:tl|try|₺)\b/gi;
  let m;
  while ((m = re.exec(kesik)) !== null) {
    const tutar = paraCoz(m[1]);
    if (!(tutar > 0)) continue;
    const oncesi = kesik.slice(Math.max(0, m.index - 90), m.index);
    const firma = firmaBul(oncesi, firmalar);
    const kanit = kesik.slice(Math.max(0, m.index - 90), m.index + m[0].length).trim().slice(-160);
    // Firma adı cümlede geçmiyor olabilir ("Merhaba, 17.230 TL kredi kartına 7 taksit") —
    // acentenin kendi şirketini yazmasına gerek yok. Böyle tutarlar da alınır, firması
    // sonra gönderen alan adından/imzadan tamamlanır; olmazsa ekranda elle seçilir.
    // Makul aralık şartı, imza/telefon gibi alakasız sayıları eler.
    if (!firma && !(tutar >= 500 && tutar <= 500000)) continue;
    sonuc.push({ firma, tutar, kanit });
  }
  return sonuc;
}

// ───────────────────────── ana akış ─────────────────────────

async function main() {
  // Tanımlar
  // Yalnız gereken iki kategori: tablonun tamamı 38 KB, bu ikisi 1 KB'nin altında.
  // Script sık çalıştığı için (dakikalar) fark doğrudan aylık egress'e yansıyor.
  const { data: tanimlar } = await sb.from("tanimlamalar")
    .select("kategori, deger, kisa_ad, aktif")
    .in("kategori", ["sigorta_acente", "sigorta_firmasi"]);
  const acenteler = [];
  for (const t of tanimlar ?? []) {
    if (t.kategori !== "sigorta_acente" || !t.kisa_ad) continue;
    try {
      const j = typeof t.kisa_ad === "string" ? JSON.parse(t.kisa_ad) : t.kisa_ad;
      if (j?.e) acenteler.push({ ad: t.deger, email: String(j.e).toLowerCase().trim() });
    } catch { /* kisa_ad JSON değil → atla */ }
  }
  const firmalar = (tanimlar ?? []).filter((t) => t.kategori === "sigorta_firmasi").map((t) => t.deger);

  // ARAÇ ve POLİÇE listeleri TEMBEL yüklenir: yeni mail yoksa hiç okunmaz.
  // Script 15 dakikada bir (daha sık da olabilir) çalışıyor ve çoğu çalışmada yeni mail
  // olmuyor. 119 araç + 300 poliçe satırını her seferinde indirmek boşuna egress.
  let plakalar = null, policeler = null;
  async function referansYukle() {
    if (plakalar) return;
    const { data: aracRows } = await sb.from("araclar").select("id, plaka");
    plakalar = (aracRows ?? []).map((a) => ({ id: a.id, plaka: a.plaka, norm: plakaNorm(a.plaka) }));
    // Kesilmiş poliçeler: teklif o döneme aitse yeni poliçeye değil, O poliçeye bağlanır.
    const { data: policeRows } = await sb.from("arac_police").select("id, arac_id, police_tipi, islem_tarihi, bitis_tarihi");
    policeler = policeRows ?? [];
  }

  const { data: firmaRows } = await sb.from("firmalar").select("smtp_user, smtp_password").not("smtp_user", "is", null);
  const hesaplar = new Map();
  for (const f of firmaRows ?? []) if (f.smtp_user && f.smtp_password) hesaplar.set(f.smtp_user, f.smtp_password);

  log(`${acenteler.length} acente, ${firmalar.length} sigorta firması, ${hesaplar.size} posta kutusu`);
  if (acenteler.length === 0) { log("Acente e-postası tanımlı değil — çıkılıyor."); return; }

  const { data: durumlar } = await sb.from("sigorta_mail_durum").select("*");
  const durumMap = new Map((durumlar ?? []).map((d) => [d.hesap, d]));

  // İŞLENMİŞ MAİLLER — bunlara bir daha dokunulmaz.
  // Script her çalışmada 1 gün geriye bakıyor (sınırdaki mailler kaçmasın diye) ve
  // 15 dakikada bir çalışıyor. Bu kayıt olmadan, resim eki olan bir mail o pencerede
  // kaldığı sürece ~96 kez yapay zekâya okutuluyordu; okuma ücretli, sonuç hep aynı.
  // Tabloyu tümüyle okumak zamanla büyür; yalnız bu çalışmada karşılaşılan kimlikler
  // sorulur (aşağıda, uid listesi elde edildikten sonra).
  async function islenmisleriGetir(kimlikler) {
    if (!kimlikler.length) return new Set();
    const bulunan = new Set();
    for (let i = 0; i < kimlikler.length; i += 200) {
      const { data } = await sb.from("sigorta_mail_islenen")
        .select("kimlik").in("kimlik", kimlikler.slice(i, i + 200));
      for (const x of data ?? []) bulunan.add(x.kimlik);
    }
    return bulunan;
  }

  let toplamYeni = 0, toplamBekleyen = 0;
  let toplamPolice = 0;   // mailden otomatik açılan poliçe kaydı

  for (const [user, pass] of hesaplar) {
   // Bir hesapta çıkan hata diğerini engellemesin; tek tek yalıtılır.
   try {
    const oncekiTarih = durumMap.get(user)?.son_tarih;
    const since = GUN ? new Date(Date.now() - GUN * 86400000)
      : oncekiTarih ? new Date(Date.parse(oncekiTarih) - 86400000)   // 1 gün geri: sınırdakiler kaçmasın
      : new Date(Date.now() - 30 * 86400000);
    let enSonTarih = oncekiTarih ? new Date(oncekiTarih) : since;

    // HER ÇALIŞMADA "YAŞIYORUM" DAMGASI. Eskiden durum satırı yalnız yeni mail işlenince
    // yazılıyordu; script 05.11.2026'da pdfjs bağımlılığı düşünce günlerce ölü kaldı ve
    // son_calisma da donduğu için "ölü mü, sakin mi" ayırt edilemiyordu. Artık yeni mail
    // olmasa da yazılır → son_calisma eskimişse görev gerçekten çalışmıyor demektir.
    const durumYaz = async () => {
      if (DENEME) return;
      await sb.from("sigorta_mail_durum").upsert({
        hesap: user, son_tarih: enSonTarih.toISOString(),
        son_calisma: new Date().toISOString(),
        son_sonuc: `${toplamYeni} teklif, ${toplamBekleyen} elle bekleyen`,
      }, { onConflict: "hesap" });
    };

    const c = new ImapFlow({
      host: `mail.${user.split("@")[1]}`, port: 993, secure: true,
      auth: { user, pass }, logger: false, tls: { rejectUnauthorized: false },
    });
    // ImapFlow bağlantı hatalarını OLAY olarak yayıyor; dinlenmezse Node süreci çökertiyor.
    // (Zamanlanmış görev ile elle çalıştırma çakışınca ECONNRESET alındı ve script öldü.)
    c.on("error", (e) => log(`${user}: bağlantı hatası — ${e.message}`));
    try {
      await c.connect();
    } catch (e) { log(`${user}: bağlanılamadı — ${e.message}`); continue; }

    try {
      await c.mailboxOpen("INBOX");
      const uidler = await c.search({ since }, { uid: true });
      if (!uidler?.length) { log(`${user}: yeni mesaj yok`); await durumYaz(); continue; }

      // İNDİRMEDEN ÖNCE İKİ ELEME. Pencerede 29 mail varken hepsinin GÖVDESİ indiriliyordu;
      // oysa çoğu banka bildirimi, acente maili bile değil. Asıl yük buydu.
      //   1) ZARF (gönderen/tarih) çekilir — gövdeye göre çok küçük bir istek.
      //   2) Acente olmayanlar ve daha önce işlenmiş olanlar elenir.
      // Geriye kalan avuç dolusu mailin gövdesi indirilir.
      const zarflar = new Map();
      for await (const m of c.fetch(uidler.join(","), { uid: true, envelope: true }, { uid: true })) {
        const adres = (m.envelope?.from?.[0]?.address ?? "").toLowerCase();
        zarflar.set(m.uid, adres);
      }
      const acenteUid = uidler.filter((u) => acenteler.some((a) => a.email === zarflar.get(u)));
      const islenmis = await islenmisleriGetir(acenteUid.map((u) => `${user}/INBOX/${u}`));
      const yeniUid = acenteUid.filter((u) => !islenmis.has(`${user}/INBOX/${u}`));
      log(`${user}: ${uidler.length} mesaj · ${acenteUid.length} acenteden · ${yeniUid.length} yeni`);
      if (!yeniUid.length) { await durumYaz(); continue; }
      await referansYukle();

      // Mesajlar ÖNCE baştan sona indirilir, işleme SONRA yapılır.
      // Sebep: resim okuma (yapay zekâ çağrısı) ~15 saniye sürüyor; o sürede IMAP
      // bağlantısı boşta kalınca sunucu bağlantıyı düşürüyor (ECONNRESET) ve kalan
      // mailler hiç okunmuyordu. İndirme hızlı, arada bekleme olmuyor.
      const mesajlar = [];
      for await (const m of c.fetch(yeniUid.join(","), { uid: true, source: true }, { uid: true })) {
        mesajlar.push({ uid: m.uid, source: m.source });
      }
      try { await c.logout(); } catch { /* işimiz bitti, kapanmaması önemli değil */ }

      for (const m of mesajlar) {
        const p = await simpleParser(m.source);
        const gonderen = (p.from?.value?.[0]?.address ?? "").toLowerCase();
        const acente = acenteler.find((a) => a.email === gonderen);
        if (!acente) continue;                                  // acente değil → ilgilenmiyoruz
        if (p.date && p.date > enSonTarih) enSonTarih = p.date;

        const konu = p.subject ?? "";
        const govde = p.text ?? "";
        const arac = plakaBul(`${konu} ${govde}`, plakalar);
        const tip = tipBul(`${konu} ${govde}`);
        const kimlikKok = `${user}/INBOX/${m.uid}`;

        if (!arac) { log(`  [atlandı] ${konu.slice(0, 50)} — plaka bulunamadı`); await mailiIsaretle(kimlikKok, "plaka yok"); continue; }

        /**
         * "ELLE GİRİLECEK" KAYDI AÇ — teklif geldi ama makine tutarı okuyamadı.
         * Eki depoya koyar, tutarsız kaydı açar ve HABER VERİR. İki yerden çağrılıyor
         * (okunamayan PDF, okunamayan resim); tek yerde durması, birinin düzeltilip
         * öbürünün geride kalmasını önlüyor.
         */
        const elleBekleyenAc = async (ek, kaynak, not, bildirimGovde, policeId = null) => {
          const ekUrl = await ekYukle(ek, arac.id, m.uid);
          const kayit = {
            arac_id: arac.id, police_tipi: tip, acente_adi: acente.ad,
            sigorta_firmasi: null, teklif_tutari: 0,
            teklif_tarihi: (p.date ?? new Date()).toISOString().slice(0, 10),
            notlar: not,
            kaynak, elle_bekliyor: true, ek_url: ekUrl, police_id: policeId,
            mail_kimlik: `${kimlikKok}#${kaynak}`, mail_konu: konu.slice(0, 200),
            mail_tarih: (p.date ?? new Date()).toISOString(),
          };
          if (DENEME) { log(`  [deneme] ${arac.plaka} ${tip} ${acente.ad} → ${kaynak.toUpperCase()} (elle girilecek)`); return; }
          const { error } = await sb.from("sigorta_teklif").insert(kayit);
          if (error) { if (!/duplicate|unique/i.test(error.message)) log(`  YAZILAMADI: ${error.message}`); return; }
          toplamBekleyen++;
          log(`  ~ ${arac.plaka} ${tip} ${acente.ad} → ${kaynak}, elle girilecek`);
          // KİMSEYE SÖYLENMEZSE teklif ekranında gözle fark edilene kadar bekler.
          await bildirimGonder(arac, tip, {
            baslik: `${arac.plaka} — teklif geldi, elle girilmeli`,
            govde: bildirimGovde,
            etiket: `teklif-elle-${arac.id}-${tip}`,
            kategori: "sigorta-police",
          });
        };

        const bulunanlar = [];   // {firma, tutar, kaynak, kanit, onay, ek}
        // POLİÇE MAİLİ TEKLİF DEĞİLDİR. Acente poliçeyi gönderirken gövdeye tutarı da
        // yazıyor ("...39.500 TL..."); bu rakam teklif sanılıp poliçenin YANINA ikinci bir
        // kayıt olarak yazılıyordu. O kayıt hiçbir poliçeye bağlı olmadığı için ana sayfada
        // "teklif süreci sürüyor" gibi görünüyor ve poliçe kesilmiş araç listede kalıyordu.
        let policeYazildi = false;

        // 1) PDF ekleri
        const pdfEkleri = (p.attachments ?? []).filter((ek) => /pdf/i.test(ek.contentType ?? ""));
        // Tutarı okunamayan teklif PDF'i: ATILMAZ, aşağıda ya tekliften birine iliştirilir
        // ya da "elle girilmeli" kaydıyla haber verilir (bkz. AGENTS.md "Sessiz hata yok").
        let okunamayanPdf = null;
        for (const ek of pdfEkleri) {
          try {
            const metin = await pdfMetin(ek.content);
            const tutar = pdfTutar(metin);
            const firma = firmaBul(metin.slice(0, 400), firmalar) ?? firmaBul(metin, firmalar);
            const policeMi = kesilmisPoliceMi(metin);
            if (policeMi) {
              const sonuc = await policeyiKaydet(metin, ek, arac, acente, p, { plakalar, firmalar });
              if (sonuc === "teklif") {
                // Model "bu teklif" dedi → normal teklif akışına düş, rakamı al.
                if (tutar > 0) bulunanlar.push({ firma, tutar, kaynak: "pdf", kanit: ek.filename ?? "ek.pdf" });
                continue;
              }
              policeYazildi = true;
              if (sonuc) toplamPolice++;
              await mailiIsaretle(kimlikKok, "poliçe");
              continue;
            }
            if (tutar > 0) { bulunanlar.push({ firma, tutar, kaynak: "pdf", kanit: ek.filename ?? "ek.pdf" }); continue; }
            // Rakam çıkmadı. Belgenin kendisi yine de değerli: içinde şirket adı yazıyor ve
            // kullanıcı ekrandan açıp bakmak istiyor. Birincisini saklamak yeter; acenteler
            // tek teklif belgesi gönderiyor, ikincisi genelde antet/şartname oluyor.
            if (!okunamayanPdf) okunamayanPdf = { ek, firma };
          } catch (e) { log(`  PDF okunamadı (${ek.filename}): ${e.message}`); }
        }

        // 2) Mail gövdesi
        for (const g of govdedenTeklifler(govde, firmalar)) {
          // Aynı firma PDF'ten de geldiyse tekrar ekleme
          if (bulunanlar.some((b) => b.firma === g.firma)) continue;
          bulunanlar.push({ firma: g.firma, tutar: g.tutar, kaynak: "mail", kanit: g.kanit });
        }

        // 3) Resim ekleri — acentenin karşılaştırma tablosunun ekran görüntüsü.
        //    İmza logoları elenir (bkz. teklifResmiMi).
        const resimler = (p.attachments ?? []).filter(teklifResmiMi);

        // Resimdeki TABLONUN TAMAMINI oku. Bir resimde 13-14 şirketin fiyatı olabiliyor;
        // mail metninde ise acente yalnız kendi önerdiğini yazıyor. Okuma başarılıysa metinden
        // çıkan tek satırın YERİNE tablo kullanılır — aynı teklif iki kez yazılmasın.
        if (resimler.length > 0 && env.ANTHROPIC_API_KEY) {
          for (const ek of resimler) {
            try {
              const sonuc = await teklifResminiOku(ek.content, ek.contentType ?? "image/png", env.ANTHROPIC_API_KEY);
              if (sonuc.satirlar.length > 0) {
                // Tablo okunsa da ASLI saklanır: teklif satırındaki "resmi aç" bağlantısı buna gider,
                // okunan rakamdan şüphe edilirse kaynağa bakılabilsin.
                const ekUrl = await ekYukle(ek, arac.id, m.uid);
                bulunanlar.length = 0;
                for (const r of sonuc.satirlar) {
                  bulunanlar.push({
                    firma: firmaBul(r.firma, firmalar) ?? r.firma,   // tanımlı yazıma eşle, yoksa olduğu gibi
                    tutar: r.tutar, kaynak: "resim", onay: r.onay ?? null, ek: ekUrl,
                    kanit: "Acentenin karşılaştırma tablosundan okundu",
                  });
                }
                log(`  resim okundu: ${sonuc.satirlar.length} firma (${ek.filename ?? "resim"})`);
              }
            } catch (e) { log(`  resim okunamadı (${ek.filename}): ${e.message}`); }
          }
        }

        // Firması belirlenemeyen tutarları gönderenin şirketiyle tamamla.
        // ÖNCE EKTEKİ BELGEDEN. Acente gövdeye markayı küçük harfle/kısaltarak yazmış
        // olabilir ama teklif PDF'inin başlığında şirketin tam adı durur. Yalnız TEK teklif
        // varken uygulanır: karşılaştırma listesinde boş kalanlara tek bir PDF'in şirketini
        // dağıtmak, teklifleri yanlış şirkete yazmak olurdu.
        if (bulunanlar.length === 1 && !bulunanlar[0].firma && okunamayanPdf?.firma) {
          bulunanlar[0].firma = okunamayanPdf.firma;
          log(`  firma ekteki belgeden alındı: ${okunamayanPdf.firma}`);
        }
        const gonderenFirma = gonderendenFirma(gonderen, govde, firmalar);
        for (const b of bulunanlar) if (!b.firma) b.firma = gonderenFirma;

        // MÜKERRER AYIKLAMA — firma boşlukları DOLDURULDUKTAN SONRA.
        //
        // Adım 2'deki "aynı firma PDF'ten de geldiyse ekleme" süzgeci yetmiyor: PDF satırının
        // firması o anda çoğu kez BOŞ oluyor (firmaBul pdf metninde bulamıyor), gönderenin
        // şirketiyle ancak burada dolduruluyor. Sonuç: aynı teklif iki kez yazılıyordu.
        // 24.11.2026 — 60 AFA 401 kaskosu: ekteki PDF'ten 20.605,50 ve gövde metninden
        // 20.605 diye iki kayıt açıldı, bildirim de "İş Bankası 2 firma teklifi gönderdi" dedi.
        // Oysa teklif tek, firma tek (Anadolu Sigorta).
        //
        // Hangi kaynak kalır: PDF > resim > gövde. PDF acentenin RESMİ belgesi, kuruşu da
        // doğru veriyor; gövdedeki rakam yuvarlanmış oluyor.
        // Firması hâlâ boş olanlara DOKUNULMAZ — onları tek satıra indirmek gerçek bir
        // teklifi sessizce silebilirdi.
        const kaynakOnceligi = { pdf: 0, resim: 1, mail: 2 };
        // Türkçe "I" tuzağı: toLocaleLowerCase("tr") "SIGORTA"yı "sıgorta" yapar, "sigorta" ile
        // eşleşmez. Dört i harfi de tek harfe indirilip ondan sonra küçültülür.
        const firmaAnahtari = (f) => (f ?? "").replace(/[İIıi]/g, "i").toLowerCase().replace(/\s+/g, " ").trim();
        const firmaliTekil = new Map();
        const firmasizlar = [];
        for (const b of bulunanlar) {
          const anahtar = firmaAnahtari(b.firma);
          if (!anahtar) { firmasizlar.push(b); continue; }
          const eski = firmaliTekil.get(anahtar);
          if (!eski || (kaynakOnceligi[b.kaynak] ?? 9) < (kaynakOnceligi[eski.kaynak] ?? 9)) {
            firmaliTekil.set(anahtar, b);
          }
        }
        const tekilBulunanlar = [...firmaliTekil.values(), ...firmasizlar];
        if (tekilBulunanlar.length < bulunanlar.length) {
          log(`  mükerrer ayıklandı: ${bulunanlar.length} → ${tekilBulunanlar.length} (aynı firma birden çok kaynaktan)`);
          bulunanlar.length = 0;
          bulunanlar.push(...tekilBulunanlar);
        }

        // Poliçe geldiyse gövdedeki rakamlar teklif değil, poliçenin kendi tutarıdır.
        if (policeYazildi) { bulunanlar.length = 0; }

        // EKTEKİ TEKLİF BELGESİ KAYBOLMASIN.
        //
        // 12.12.2026, 60 DB 904: acente "teklif poliçeniz ekte sunulmuştur" deyip taslak
        // poliçeyi eklemiş, rakamı da gövdeye yazmıştı. Gövdeden tutar okununca PDF yoluna
        // hiç bakılmıyordu: tutarı okunamayan ek ne kayda bağlandı, ne depoya kondu, ne de
        // haber verildi — panelde teklif göründü ama belge yok sayıldı. Aşağıdaki "hiç
        // bulunamadı" dalı da devreye girmiyor, çünkü teklif BULUNMUŞTU.
        // Artık belge o teklifin ekine iliştiriliyor; hangi teklife ait olduğu
        // seçilemiyorsa ayrı bir "elle girilmeli" kaydıyla haber veriliyor.
        if (okunamayanPdf && bulunanlar.length > 0) {
          const hedef = bulunanlar.length === 1
            ? bulunanlar[0]
            : bulunanlar.find((x) => x.firma && okunamayanPdf.firma
                && firmaAnahtari(x.firma) === firmaAnahtari(okunamayanPdf.firma));
          const ad = okunamayanPdf.ek.filename ?? "ek.pdf";
          if (hedef && !hedef.ek) {
            hedef.ek = await ekYukle(okunamayanPdf.ek, arac.id, m.uid);
            log(`  ek bağlandı: ${ad} → ${hedef.firma ?? "firma yok"} ${hedef.tutar}`);
          } else if (!hedef) {
            await elleBekleyenAc(okunamayanPdf.ek, "pdf-ek",
              `Teklif belgesi ekte geldi, tutarı okunamadı ve hangi teklife ait olduğu seçilemedi (${ad}) — elle bakılmalı.`,
              `${acente.ad} teklif belgesi gönderdi, hangi teklife ait olduğu belirlenemedi.`);
          }
        }

        // EK VAR AMA RAKAM ÇIKMADI → SESSİZCE GEÇME (AGENTS.md: "Sessiz hata yok").
        // 24.11.2026: Serdar ÇUHADAROĞLU'nun 60 AFA 401 kasko teklifi PDF'i okundu, tutar
        // deseni "İ" tuzağına takıldı (bkz. pdfTutar) ve mail "rakam yok" diye işaretlenip
        // SESSİZCE kapatıldı. Teklif panelde hiç görünmedi, kimse haberdar olmadı. Desen
        // düzeltildi; yine de okunamayan bir ek gelirse artık kayıt açılır ve haber verilir.
        // Rakamsız DÜZ METİN maili (ör. "teklifi hazırlıyoruz") bu kapsamda değil: ek yoksa
        // ortada girilecek bir teklif de yok, bildirim gürültü olurdu.
        if (bulunanlar.length === 0 && resimler.length === 0) {
          if (pdfEkleri.length > 0 && !policeYazildi) {
            await elleBekleyenAc(pdfEkleri[0], "pdf",
              `Teklif PDF olarak geldi, tutar okunamadı (${pdfEkleri[0].filename ?? "ek.pdf"}) — elle girilmeli.`,
              `${acente.ad} teklifi PDF gönderdi, tutar okunamadı.`);
            await mailiIsaretle(kimlikKok, "pdf okunamadı — elle girilecek");
          } else {
            log(`  [boş] ${konu.slice(0, 50)} — rakam bulunamadı`);
            await mailiIsaretle(kimlikKok, "rakam yok");
          }
          continue;
        }

        // Bu teklif hangi döneme ait? Mail geldikten SONRA o araç+tip için poliçe kesildiyse
        // teklif o poliçenin dönemine aittir; police_id verilerek geçmişe yazılır. Yoksa null
        // kalır ve "güncel dönem" teklifi olarak karşılaştırma ekranında görünür.
        // (Elle girilmiş aynı teklifler zaten poliçeye bağlı; bu olmadan aynı teklif bir de
        //  güncel dönemde çıkıp poliçesi çoktan kesilmiş aracı bekliyormuş gibi gösteriyordu.)
        const mailGun = (p.date ?? new Date()).toISOString().slice(0, 10);
        const donemPolice = policeler
          .filter((x) => x.arac_id === arac.id && x.police_tipi === tip && (x.islem_tarihi ?? "") >= mailGun)
          .sort((a, b) => String(a.islem_tarihi).localeCompare(String(b.islem_tarihi)))[0] ?? null;

        let sira = 0;
        let yeniSayi = 0;      // bu mailden KAÇ teklif gerçekten yazıldı (mükerrerler hariç)
        for (const b of bulunanlar) {
          sira++;
          const kayit = {
            arac_id: arac.id, police_tipi: tip, acente_adi: acente.ad,
            sigorta_firmasi: b.firma, teklif_tutari: b.tutar,
            teklif_tarihi: (p.date ?? new Date()).toISOString().slice(0, 10),
            notlar: b.kanit, kaynak: b.kaynak, mail_kimlik: `${kimlikKok}#${sira}`,
            onay_durumu: b.onay ?? null, ek_url: b.ek ?? null,
            police_id: donemPolice?.id ?? null,
            mail_konu: konu.slice(0, 200), mail_tarih: (p.date ?? new Date()).toISOString(),
            // Acente şartı metinde yazıyor ("2 taksit vade farksız tanzim edilebilir" gibi);
            // rakam kadar önemli olduğu için mailin kendisi de saklanır.
            mail_govde: mailGovdesi(govde),
          };
          if (DENEME) { log(`  [deneme] ${arac.plaka} ${tip} ${acente.ad} → ${b.firma ?? "?"} ${b.tutar.toLocaleString("tr-TR")} TL (${b.kaynak})`); continue; }
          const { error } = await sb.from("sigorta_teklif").insert(kayit);
          if (error) {
            if (/duplicate|unique/i.test(error.message)) {
              // Kayıt zaten var ama sonradan eklenen alanlar (onay işareti, mailin metni,
              // resmin adresi) boş olabilir — rakama dokunmadan bunları tamamla.
              await sb.from("sigorta_teklif").update({
                onay_durumu: kayit.onay_durumu, mail_govde: kayit.mail_govde,
                ...(kayit.ek_url ? { ek_url: kayit.ek_url } : {}),
              }).eq("mail_kimlik", kayit.mail_kimlik);
              continue;
            }
            log(`  YAZILAMADI: ${error.message}`);
          } else { toplamYeni++; yeniSayi++; log(`  + ${arac.plaka} ${tip} ${acente.ad} → ${b.firma ?? "?"} ${b.tutar.toLocaleString("tr-TR")} TL (${b.kaynak})`); }
        }

        await mailiIsaretle(kimlikKok, `${bulunanlar.length} teklif`);

        // BİLDİRİM — mail başına TEK tane. Bir acente 14 firmalık tablo gönderdiğinde
        // 14 ayrı bildirim telefonu kilitlerdi; özet yeterli, ayrıntı ekranda.
        // DİKKAT: burada `arac` kullanılır. Eskiden `hedefArac ?? arac` yazıyordu ama hedefArac
        // policeyiKaydet()'in İÇİNDE tanımlı — bu kapsamda yok. Sonuç: her yeni teklifte
        // ReferenceError atılıyor, hesap "atlandı" diye kesiliyordu. Teklifler kaydedilmiş
        // oluyordu (insert bundan önce) ama BİLDİRİM HİÇ GİTMİYOR, aynı maildeki sonraki
        // işler ve durum damgası da yapılmıyordu. Teklifin plakası zaten mailden bulunur.
        if (yeniSayi > 0 && !DENEME) {
          const tutarlar = bulunanlar.map((b) => b.tutar).filter((t) => t > 0);
          const enUcuz = tutarlar.length ? Math.min(...tutarlar) : null;
          await bildirimGonder(arac, tip, {
            baslik: `${arac.plaka} — ${yeniSayi} yeni teklif`,
            govde: `${acente.ad} ${yeniSayi} firma teklifi gönderdi`
              // Rakam YALNIZ bu mailin içindeki en düşüktür, dönemin tamamının değil; metinde
              // bunun yazmaması KULLANICI TERCİHİ (05.11.2026, iki kez denendi ve bu hâli seçildi).
              // Dönem geneli karşılaştırma ekranında duruyor. "Yanlış en ucuz" diye değiştirmeyin.
              + (enUcuz ? ` · en uygun ${enUcuz.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₺` : ""),
            etiket: `teklif-${arac.id}-${tip}`,
            kategori: "sigorta-police",
          });
        }

        // Resim okunamadıysa (anahtar yok ya da hata): "elle bakılmalı" kaydı aç, eki sakla.
        if (resimler.length > 0 && bulunanlar.length === 0) {
          await elleBekleyenAc(resimler[0], "resim",
            "Teklif resim olarak geldi — tutar elle girilmeli.",
            `${acente.ad} teklifi resim olarak gönderdi, tutar okunamadı.`,
            donemPolice?.id ?? null);
        }
      }
    } finally {
      try { await c.logout(); } catch { /* bağlantı zaten kapanmış olabilir */ }
    }

    await durumYaz();
   } catch (e) {
     log(`${user}: bu hesap atlandı — ${e.message}`);
   }
  }

  log(`BİTTİ — ${toplamYeni} teklif, ${toplamPolice} poliçe yazıldı, ${toplamBekleyen} mail elle girilmeyi bekliyor${DENEME ? " (deneme modu, hiçbir şey yazılmadı)" : ""}`);
}

main().catch((e) => { console.error("HATA:", e); process.exit(1); });
