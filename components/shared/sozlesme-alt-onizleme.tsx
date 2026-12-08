// TAŞERONLUK SÖZLEŞMESİ ÖN İZLEME — A4, çıktıya birebir giden metin.
//
// ÜÇ ÖRNEK BELGEYE bakılarak kuruldu:
//   · "Vezirköprü Yer Teslim Sözleşmesi_2026.docx" (3 sayfa, sade)
//   · "Taşeronluk Sözleşmesi.docx" — Eskişehir Seyitgazi, 19.10.2026 (5 sayfa, kapsamlı)
//   · "Ek Sözleşme 2-(Değişiklik-2).docx" — Bilecik Pazaryeri (revize sözleşme)
//
// KALIP YENİ BELGEYE GÖRE (kullanıcı: "ilk attığım sözleşmeye bağlı kalma").
// İki belge arasında değişen her şey alan oldu; alan boş bırakılınca o cümle ya
// da paragraf BASILMIYOR — sade Vezirköprü hâli de buradan çıkıyor.
//
// Sabit metinler örneklerde ne yazıyorsa odur. İfade bozuklukları ("3. Maddesinin
// a bendinde", "İŞVREN", çift nokta) DÜZELTİLMEDİ sayılmaz: yazım yanlışları
// düzeltildi ama cümle kurulumuna dokunulmadı — ev usulü metin, imzalanmış
// örnekleriyle aynı okunsun.
"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { SozlesmeWithRelations } from "@/lib/supabase/types";
import { sayiVeYazi } from "@/lib/utils/sayi-yazi";
import { ekSartlari } from "@/lib/utils/madde-sira";
import { dosyaUrlHam } from "@/lib/utils/dosya-url";

const MM = 3.7795275591; // 1mm ≈ 3.78px (96dpi)

// A4 ve BASKI KENAR BOŞLUKLARI — app/globals.css'teki @page kuralıyla BİREBİR aynı
// olmak zorunda; ekrandaki dolgu farklı olursa satırlar başka sarar ve ÖLÇÜLEN
// SAYFA SAYISI çıktıdakinden farklı çıkar (kapanış cümlesi o sayıyı yazıyor).
const UST_MM = 12.5, ALT_MM = 25, YAN_MM = 22.5;
const SAYFA_ICERIK_PX = (297 - UST_MM - ALT_MM) * MM;

/**
 * MADDE NUMARALARI tek yerde. Metnin kendi içinde atıflar var ("3. Maddesinin a
 * bendinde", "11. maddesinin … bentlerindeki"); araya kalıp madde eklenince bu
 * atıflar elle güncellenmezse sessizce yanlış maddeyi gösteriyordu.
 */
const NO_ISLER = 3;      // TAŞERONUN YÜKLENİMİNDEKİ İŞLER
const NO_BEDEL = 4;      // İŞİN BEDELİ
const NO_SURE = 5;       // İŞE BAŞLANMASI, ÖDENEK VE İŞİN SÜRESİ
const NO_YAPIM = 6;      // İŞİN YAPIMI VE YÜRÜTÜLMESİ
const NO_ISCILIK = 7;    // İŞÇİLİK, SOSYAL GÜVENLİK VE İŞ SAĞLIĞI GÜVENLİĞİ
const NO_KONTROL = 8;    // KONTROLLÜK VE KABUL
const NO_HAKEDIS = 9;    // HAKEDİŞLERİN TANZİMİ VE ÖDEME ŞEKLİ
const NO_CEZA = 10;      // CEZAİ ŞARTLAR
const NO_FESIH = 11;     // SÖZLEŞMENİN FESHİ
const NO_EKLER = 12;     // SÖZLEŞMENİN EKİ/EKLERİ VE MAHİYETİ
const NO_YETKI = 13;     // YETKİLİ MAHKEME VE MERCİLER

/** Kalıptaki madde sayısı. Ek madde girilirse sona eklenir ve sayı büyür. */
export const ALT_MADDE_SAYISI = NO_YETKI;

/** "2026-10-19" → "19.10.2026" (örnek belgelerdeki yazım). */
function tarihNoktali(t: string | null | undefined): string {
  if (!t) return "";
  const [y, a, g] = t.slice(0, 10).split("-");
  return y && a && g ? `${g}.${a}.${y}` : "";
}

/** 75 → "75,00" · 3750 → "3.750,00". Birim fiyatta KURUŞ VAR (kira bedelinden farkı bu). */
function fiyatYaz(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "";
  return n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** 2000000 → "2.000.000,00 TL (İki Milyon Türk Lirası)" biçiminde teminat/ceza tutarı. */
function tutarVeYazi(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "";
  const rakam = n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // Milyon üstü sayılar yazıyla verilmiyor (sayiYaziyla sınırı); o zaman yalnız rakam.
  const yazi = tutarYaziyla(n);
  return yazi ? `${rakam} TL (${yazi} Türk Lirası)` : `${rakam} TL`;
}

/** 2.000.000 → "İki Milyon". Milyon basamağı sayiYaziyla'nın sınırının dışında. */
function tutarYaziyla(n: number): string {
  // Kuruşlu tutar yazıya çevrilmiyor: belgede yazı hep tam tutar için yazılmış.
  if (!Number.isInteger(n) || n <= 0) return "";
  // sayiYaziyla 1.000.000'a kadar; milyonu burada ayırıyoruz.
  const milyon = Math.floor(n / 1_000_000);
  const kalan = n % 1_000_000;
  const parcalar: string[] = [];
  if (milyon > 0) {
    const m = sayiVeYazi(milyon).match(/\((.+)\)/);
    if (!m) return "";
    parcalar.push(`${m[1]} Milyon`);
  }
  if (kalan > 0) {
    const m = sayiVeYazi(kalan).match(/\((.+)\)/);
    if (!m) return "";
    parcalar.push(m[1]);
  }
  return parcalar.join(" ");
}

/** 0 → "a", 1 → "b" … bent harfleri listeden türüyor. */
export function bentHarfi(i: number): string {
  return String.fromCharCode(97 + i);
}

/** Oran: 75 → "%75". */
function oran(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "";
  return `%${n.toLocaleString("tr-TR", { maximumFractionDigits: 2 })}`;
}

/** Çok satırlı serbest metni paragraflara ayırır — boş satırlar atılır. */
function paragraflar(metin: string | null | undefined): string[] {
  return (metin ?? "").split(/\n+/).map((x) => x.trim()).filter(Boolean);
}

const P: React.CSSProperties = { fontSize: "11pt", lineHeight: 1.5, textAlign: "justify", margin: "0 0 0.4cm 0" };
const BASLIK: React.CSSProperties = { fontSize: "11pt", fontWeight: "bold", margin: "0 0 0.25cm 0" };
const TARAF: React.CSSProperties = { fontSize: "11pt", lineHeight: 1.45 };
/**
 * Bent paragrafı — "a) …". Üç örneğin HEPSİNDE MADDE 03'ün giriş cümlesi ile
 * MADDE 04'ün paragrafları Word'de harfli liste; biz harfi hiç basmıyorduk,
 * o yüzden metnin kendi atfı ("3. Maddesinin a bendinde", "Madde.03 a
 * bendindeki tablo") havada kalıyordu.
 */
const BENT: React.CSSProperties = { ...P, paddingLeft: "0.9cm", textIndent: "-0.9cm" };
const HUCRE: React.CSSProperties = {
  border: "1px solid #000", padding: "0.08cm 0.15cm", fontSize: "9pt",
  lineHeight: 1.25, verticalAlign: "top",
};

export default function SozlesmeAltOnIzleme({ s, onSayfaSayisi }: {
  s: SozlesmeWithRelations;
  onSayfaSayisi?: (n: number) => void;
}) {
  // Sayfa sayısı ÖLÇÜLÜYOR (araç sözleşmesindeki yöntemin aynısı).
  const icerikRef = useRef<HTMLDivElement>(null);
  const [sayfa, setSayfa] = useState(1);

  useLayoutEffect(() => {
    const olc = () => {
      const h = icerikRef.current?.offsetHeight ?? 0;
      if (h <= 0) return;
      const n = Math.max(1, Math.ceil(h / SAYFA_ICERIK_PX));
      setSayfa((eski) => (eski === n ? eski : n));
    };
    olc();
    const ro = new ResizeObserver(olc);
    if (icerikRef.current) ro.observe(icerikRef.current);
    const t = setTimeout(olc, 250);
    return () => { clearTimeout(t); ro.disconnect(); };
  }, []);

  useEffect(() => { onSayfaSayisi?.(sayfa); }, [sayfa, onSayfaSayisi]);

  const firma = s.firma;
  const kalemler = (s.is_kalemleri ?? []).filter(
    (k) => k.no?.trim() || k.ad?.trim() || k.birim?.trim() || k.fiyat !== null);
  const sartlar = (s.ozel_sartlar ?? []).filter((x) => x?.trim());
  const ekler = (s.ekler ?? []).filter((x) => x?.trim());
  const ekMaddeler = (s.ek_maddeler ?? []).filter((e) => e?.baslik?.trim() || ekSartlari(e).length);
  const maddeSayisi = ALT_MADDE_SAYISI + ekMaddeler.length;
  const ffOran = oran(s.fiyat_farki_orani);
  const teminatVar = s.teminat_gecici !== null || s.teminat_kesin !== null;

  /**
   * MADDE başlığı. İki ev usulü var, ikisi de kullanılıyor:
   *   'no_once'    → "3. MADDE - İŞİN BEDELİ:"   (Bilecik, Eskişehir)
   *   'madde_once' → "MADDE 03- İŞİN BEDELİ:"    (Vezirköprü)
   * Yeni örneklerin biçimi varsayılan; metin içindeki atıflar ("3. Maddesinin")
   * o yazımla okunuyor.
   */
  const M = (n: number, baslik: string) => (
    <div style={BASLIK}>
      {s.baslik_bicimi === "madde_once"
        ? `MADDE ${String(n).padStart(2, "0")}- ${baslik}`
        : `${n}. MADDE - ${baslik}`}
    </div>
  );

  return (
    <div className="evrak-onizleme evrak-sozlesme bg-white mx-auto" style={{
      fontFamily: "Arial, Helvetica, sans-serif", width: "210mm", minHeight: "297mm",
      paddingTop: `${UST_MM}mm`, paddingBottom: `${ALT_MM}mm`,
      paddingLeft: `${YAN_MM}mm`, paddingRight: `${YAN_MM}mm`,
      boxSizing: "border-box", color: "#000",
    }}>
      <div ref={icerikRef}>
        {/* ANTET — firmaya göre, ham geçitten (bkz. dosyaUrlHam). */}
        {firma?.antet_url && (
          <div style={{ marginBottom: "0.5cm" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={dosyaUrlHam(firma.antet_url)} alt="Antet"
              style={{ width: "100%", height: "auto" }} loading="eager" decoding="sync" />
          </div>
        )}
        <div style={{ textAlign: "center", fontSize: "12pt", fontWeight: "bold", marginBottom: "0.7cm" }}>
          TAŞERONLUK SÖZLEŞMESİ
        </div>

        {/* MADDE 01 — taraflar. Boş satır basılmıyor: "Tel:" yazıp yanını boş
            bırakmak bilgiyi hiç yazmamaktan kötü görünüyor. */}
        {M(1, "TARAFLAR VE ADRESLERİ:")}
        <div style={{ marginBottom: "0.35cm" }}>
          <div style={TARAF}><b>İŞVEREN:</b> {firma?.firma_adi ?? ""}</div>
          {firma?.adres && <div style={TARAF}>{firma.adres}</div>}
          {firma?.eposta && <div style={TARAF}>E-Mail: {firma.eposta}</div>}
          {(firma?.telefon || firma?.faks || firma?.vergi_dairesi || firma?.vergi_no) && (
            <div style={TARAF}>
              {[
                firma?.telefon ? `Tel: ${firma.telefon}` : "",
                firma?.faks ? `Faks: ${firma.faks}` : "",
                firma?.vergi_dairesi ? ` V.D.: ${firma.vergi_dairesi}` : "",
                firma?.vergi_no ? `V. No.: ${firma.vergi_no}` : "",
              ].filter(Boolean).join(" ")}
            </div>
          )}
        </div>
        <div style={{ marginBottom: "0.35cm" }}>
          <div style={TARAF}><b>TAŞERON:</b> {s.karsi_unvan}</div>
          {s.karsi_adres && <div style={TARAF}>Adres: {s.karsi_adres}</div>}
          {s.karsi_eposta && <div style={TARAF}>E-Mail: {s.karsi_eposta}</div>}
          {(s.karsi_telefon || s.karsi_vergi_dairesi || s.karsi_vkn) && (
            <div style={TARAF}>
              {[
                s.karsi_telefon ? `Tel: ${s.karsi_telefon}` : "",
                s.karsi_vergi_dairesi ? ` V.D.: ${s.karsi_vergi_dairesi}` : "",
                s.karsi_vkn ? `V.No: ${s.karsi_vkn}` : "",
              ].filter(Boolean).join(" ")}
            </div>
          )}
        </div>
        <div style={{ ...TARAF, marginBottom: "0.5cm" }}>
          <b>İDARE:</b> {s.idare_adi ?? ""}
        </div>

        {/* MADDE 02 */}
        {M(2, "SÖZLEŞMENİN KONUSU İŞ:")}
        <p style={P}>
          {`İŞVEREN ile İDARE arasında ${tarihNoktali(s.ana_sozlesme_tarihi)} tarihinde imzalanan ${s.ihale_kayit_no ?? ""} ihale kayıt numaralı ${s.is_adi ?? s.santiye?.is_adi ?? ""} işinin ${s.konu_metni ?? ""}`}
        </p>

        {/* MADDE 03 — iş kalemleri tablosu */}
        {M(NO_ISLER, "TAŞERONUN YÜKLENİMİNDEKİ İŞLER:")}
        <p style={BENT}>a) Sözleşmenin aşağıdaki belirtilen iş kısımlarını TAŞERON yapacaktır.</p>
        {kalemler.length > 0 && (
          <table style={{ width: "100%", borderCollapse: "collapse", margin: "0 0 0.35cm 0" }}>
            <tbody>
              {s.kisim_adi?.trim() && (
                <tr>
                  <td colSpan={4} style={{ ...HUCRE, fontWeight: "bold", textAlign: "center" }}>
                    {s.kisim_adi.trim()}
                  </td>
                </tr>
              )}
              <tr>
                <td style={{ ...HUCRE, fontWeight: "bold", width: "14%" }}>{s.kalem_no_basligi ?? "Sıra No"}</td>
                <td style={{ ...HUCRE, fontWeight: "bold" }}>İş Kaleminin Adı ve Kısa Açıklaması</td>
                <td style={{ ...HUCRE, fontWeight: "bold", width: "12%" }}>Ölçü Birimi</td>
                <td style={{ ...HUCRE, fontWeight: "bold", width: "17%" }}>{s.kalem_fiyat_basligi ?? "Taşeron Birim Fiyat (TL)"}</td>
              </tr>
              {kalemler.map((k, i) => (
                <tr key={i}>
                  <td style={{ ...HUCRE, textAlign: "center" }}>{k.no ?? ""}</td>
                  <td style={HUCRE}>{k.ad ?? ""}</td>
                  <td style={{ ...HUCRE, textAlign: "center" }}>{k.birim ?? ""}</td>
                  <td style={{ ...HUCRE, textAlign: "right" }}>{fiyatYaz(k.fiyat)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {/* Revize/yeni birim fiyat tenzilatı — iki yeni örnekte tablonun altında,
            Vezirköprü'de yok. Oran boşsa paragraf hiç basılmıyor. Eskiden özel
            şart listesinden eklenebiliyordu ama oraya konunca MADDE 06'ya
            düşüyordu; yeri burası. */}
        {s.tenzilat_orani !== null && s.tenzilat_orani !== undefined && (
          <p style={P}>
            {`İŞVERENİN birim fiyat teklif cetvelinde bulunan kalemlerden bir ve/veya birkaçının revize fiyat yapılması durumunda ve/veya birim fiyat cetvelinde bulunmayan fakat İDARENİN gördüğü lüzum üzerine belirlenecek olan yeni bir iş kalemine yeni birim fiyat yapılması durumunda İŞVERENE yapılacak hakediş ödeme listesinde bulunan birim fiyatlara ${oran(s.tenzilat_orani)} tenzilat uygulanarak TAŞERONA ait yeni birim fiyat ve/veya revize birim fiyat belirlenir.`}
          </p>
        )}
        {paragraflar(s.kapsam_notu).map((x, i) => <p key={i} style={P}>{x}</p>)}

        {/* MADDE 04 — fiyat farkı oranı ve KDV cümlesi seçime bağlı */}
        {M(NO_BEDEL, "İŞİN BEDELİ:")}
        {/* Bent harfleri LİSTEDEN türüyor: damga vergisi bendi eklenince elle
            yazılmış "b)" ile çakışmasın. Fiyat farkı ödenmiyorsa o bent basılmaz. */}
        {[
          `İşin bedeli; İŞVEREN hakedişlerindeki İDARENİN kabul etmiş olduğu ve TAŞERONUN da yapımını gerçekleştirdiği miktarlar ile bu sözleşmenin ${NO_ISLER}. Maddesinin a bendinde belirtilen birim fiyatların çarpımı üzerinden bulunan rakama`
          + (s.fiyat_farki && ffOran ? ` yine İŞVEREN hakedişindeki fiyat farkının ${ffOran}’i yansıtılarak bulunan rakama` : "")
          + (s.kdv_eklenir ? " yürürlükteki KDV eklenerek bulunacaktır." : " ulaşılacaktır."),
          !s.fiyat_farki ? "Fiyat Farkı Ödenmeyecektir." : null,
          // DAMGA VERGİSİ: kimin ödeyeceği yazmazsa imzalayanlar müteselsilen
          // sorumlu olduğu için idare İŞVERENDEN de isteyebiliyordu.
          "Bu sözleşmeden doğacak damga vergisi ve benzeri yükümlülükler TAŞERONA aittir.",
        ].filter((x): x is string => !!x).map((x, i) => (
          <p key={i} style={BENT}>{`${bentHarfi(i)}) ${x}`}</p>
        ))}

        {/* MADDE 05 */}
        {M(NO_SURE, "İŞE BAŞLANMASI, ÖDENEK VE İŞİN SÜRESİ:")}
        <p style={P}>
          {`TAŞERONA sözleşmenin imzalanmasını müteakip ${s.baslama_gun ?? ""} gün içerisinde ${s.isyeri_teslimi ? "işyeri teslimi yapılacak ve işe başlayacaktır." : "işe başlayacaktır."}`}
          {s.odenek_sarti
            ? " TAŞERON, İDARENİN tespit ettiği ve İŞVERENİN yazılı olur verdiği yıllık ödenek kadar iş yapmak zorundadır."
            : ""}
        </p>
        <p style={P}>
          {`İşlerin tamamlanma süresi, TAŞERON sözleşmesinin imzalandığı tarihinden itibaren ${sayiVeYazi(s.sure_gun)} gündür.`}
          {s.sure_uzatimi_yansir ? " İDARECE verilen süre uzatımları TAŞERONA yansıtılacaktır." : ""}
          {" Ancak, TAŞERON yukarıda belirtilen süre içerisinde işe başlamadığı takdirde, hiçbir yazılı ihbara hacet kalmadan TAŞERON sözleşmesi İŞVEREN tarafından fesih edilebilir."}
          {s.nam_hesabina
            ? " İşler TAŞERON nam ve hesabına yapılır ya da yaptırılır. Bu durumda işin TAŞERON sözleşmesindeki bedeli ile İŞVERENE mal oluş bedeli arasındaki fark TAŞERON hesabına borç ya da alacak kaydedilir."
            : ""}
          {" İşlerin veya bu işlerden bir kısmının ilerleme hızı, İŞVERENİN tespitlerine göre, işin tamamlanma süresi içinde bitirilmesini riske sokacak derecede yavaş ise, İŞVEREN bu konuda TAŞERONA uyarıda bulunur. TAŞERON bunun üzerine işlerin veya ilgili kısmının öngörülen zaman içinde tamamlanması için çalışma temposunu hızlandıracak ve İŞVEREN tarafından da uygun görülen önlemleri alacaktır. Bu önlemleri almak TAŞERONA ek ödeme talebinde bulunma hakkını vermeyecektir."}
        </p>
        {s.odenek_sarti && (
          <p style={P}>
            TAŞERON bu tarihe kadar yıllık ödenek dilimi kadar ve iş programına uygun olarak işini
            tamamlamak zorundadır.
          </p>
        )}
        {/* MÜCBİR SEBEP: belgede hiç yoktu. Süre uzatımı İDARENİN verdiği kadarla
            sınırlı tutuldu — İŞVEREN kendisine verilmeyen süreyi TAŞERONA vermek
            zorunda kalmasın. */}
        <p style={P}>
          Deprem, sel, yangın, salgın, seferberlik, genel grev ve idari makamların kararları gibi
          tarafların kusuru dışında kalan ve işin yürütülmesini engelleyen mücbir sebep hâllerinde,
          İDARECE İŞVERENE verilen süre uzatımı kadar TAŞERONA da süre uzatımı verilir ve bu süre
          için TAŞERONA ceza uygulanmaz. İDARECE süre uzatımı verilmeyen hâllerde TAŞERON süre
          uzatımı talep edemez.
        </p>

        {/* MADDE 06 */}
        {M(NO_YAPIM, "İŞİN YAPIMI VE YÜRÜTÜLMESİ:")}
        {/* Örneklerde maddenin İLK paragrafı bu; özel şartlar maddenin sonunda
            basıldığı için buraya kalıp olarak alındı. */}
        {s.olur_sarti && (
          <p style={P}>
            TAŞERON sözleşme kapsamında taahhüt ettiği işlerin parasal tutarının %30’luk ve %70’lik
            kısımlarını tamamladıktan sonra iki defa olmak üzere İŞVEREN tarafından İDAREDEN
            TAŞERONUN işlere devam etmesi hususunda olur alınacak, TAŞERON bu olura müteakip işe
            devam edecektir. İDARENİN olur vermemesi hâlinde İŞVEREN sözleşmeyi tek taraflı olarak
            feshedebilir; bu durumda TAŞERON, fesih tarihine kadar yaptığı ve İDARECE kabul edilen
            işlerin bedeli dışında herhangi bir talepte bulunamaz.
          </p>
        )}
        <p style={P}>
          TAŞERON kendi yüklenimindeki işleri İDARENİN İŞVERENE vermiş olduğu teknik ve idari
          şartnameye uygun şekilde bizzat kendi organize edecek ve yürütecektir.
        </p>
        <p style={P}>
          TAŞERON bu işleri yaparken kullanacağı her türlü malzeme, yazılım, işçilik, araç-gereç ve
          gerekli tüm donanımı kendi temin edecek, bu hususlarla ilgili İŞVERENDEN ek ödeme talep
          etmeyecektir.
        </p>
        {/* ALLRİSK: poliçeyi ana firma yaptırıyor. Eskiden taşeronun temin edeceği
            malzemelerin arasında sayılıyordu — uygulamanın tersi yazılıydı. */}
        {s.allrisk && (
          <p style={P}>
            İşe ait Allrisk (bütün riskler) sigortası İŞVEREN tarafından yaptırılacaktır. Sigorta
            kapsamı dışında kalan zararlar ile TAŞERONUN kusurundan doğan ve sigortadan karşılanmayan
            zararlardan TAŞERON sorumludur.
          </p>
        )}
        {s.tevkifat && (
          <p style={P}>
            İŞVEREN tarafından tamamen veyahut kısmen TAŞERONA yaptırılacak yapım işinde İŞVERENE
            ifa edilen hizmete ait kurumlar vergisi ve katma değer vergisi üzerinden güncel esaslar
            çerçevesinde tevkifat yapılacaktır.
          </p>
        )}
        <p style={P}>
          {`Yapılacak bütün iş ve imalatlar, sözleşmede adı geçen kuruluşların işin yapımı teknik şartnamelerine uygun olarak yapılacaktır. Sözleşmede belirtilmemiş ise 4734 ve 4735 sayılı kanunlar ile bunlara dayalı genel şartnameler${s.teknik_sartname?.trim() ? ` ve ${s.teknik_sartname.trim()} teknik şartnamesi` : ""} esas alınır.`}
        </p>
        <p style={P}>
          İŞVEREN ve TAŞERON arasında yapılan tüm yazışmalar ilgililerin faksına, e-mail adresine
          veyahut PTT ile adresine ulaştığı anda tebliğ edilmiş sayılacaktır.
        </p>
        <p style={P}>
          {`Taraflardan herhangi birisinin adresi, faks numarası veyahut e-mail adresi değişikliği olduğunda en geç ${s.bildirim_gun ?? ""} iş günü içerisinde diğer tarafa tebligat yoluyla haber vermek zorundadır. Aksi takdirde mevcut iletişim bilgileri geçerli sayılacaktır.`}
        </p>
        <p style={P}>
          {`TAŞERON, işlerin yürütülmesi için kullanılan araç, gereç, yakıt vb. tüm sarf giderlerin üçüncü şahıslara karşı ödemelerini yapmak zorundadır. TAŞERONUN herhangi bir borcunun İŞVERENE yansıması durumunda sözleşme fesih edilebilir veyahut ${
            s.borc_yaptirimi === "kesinti"
              ? "TAŞERONA yapılacak olan ödemelerden kesilerek üçüncü şahıslara ödeme yapılabilir."
              : "TAŞERONDAN alınan teminat senedi İŞVEREN lehine gelir kaydedilebilir."}`}
        </p>
        {s.yavas_gidis && (
          <p style={P}>
            İŞVEREN işlerin gereğinden yavaş gitmesi ve lüzum görmesi durumunda gerekli teknik
            personeli, makine ve donanımı işe başlatır ve bu personel ve donanım ödemelerini TAŞERON
            nam ve hesabına yapar.
          </p>
        )}
        {/* DEVİR YASAĞI: belgede hiç yoktu. İşin başka bir alt yükleniciye
            geçmesi hem İDARE karşısında bizi sorumlu bırakıyor hem de işçilik
            sorumluluğunu takip edilemez hâle getiriyordu. */}
        <p style={P}>
          TAŞERON, bu sözleşmeden doğan hak ve yükümlülüklerini İŞVERENİN yazılı izni olmadıkça
          üçüncü kişilere devredemez; yüklenimindeki işleri kısmen veya tamamen bir başka alt
          yükleniciye yaptıramaz.
        </p>
        {/* İDARE İLE DOĞRUDAN TEMAS: metin taşeronun idareyle muhatap olmamasını
            varsayıyordu ama hiçbir yerde yazmıyordu. */}
        <p style={P}>
          TAŞERON, sözleşme konusu işle ilgili olarak İDARE ile doğrudan yazışma yapamaz, taahhütte
          bulunamaz ve işin kabulüne ilişkin işlemleri kendi adına yürütemez. İDARE ile ilişkiler
          İŞVEREN tarafından yürütülür.
        </p>
        {/* İŞE ÖZGÜ ŞARTLAR — örnek belgelerde bu maddenin içinde, serbest paragraflar
            hâlinde duruyor (SGK primi, arazi aracı, şantiye binası, mera komisyonu…).
            Kalıba gömülmüyor: her işte değişiyor. */}
        {sartlar.map((x, i) => <p key={i} style={P}>{x}</p>)}

        {/* YENİ MADDE — İŞÇİLİK / SGK / İSG.
            Belgede tek kelime yoktu. Alt işveren ilişkisinde asıl işveren,
            alt işverenin işçilerine karşı İş Kanunu'ndan doğan yükümlülüklerden
            alt işverenle BİRLİKTE sorumlu; SGK primlerinde de müteselsil
            sorumluluk var. Bu sorumluluk sözleşmeyle kaldırılamıyor — ama
            ödediğimizi hakedişten/teminattan geri alma hakkı yazılabiliyor.
            Yazmazsak ödüyor ve geri alamıyorduk. */}
        {M(NO_ISCILIK, "İŞÇİLİK, SOSYAL GÜVENLİK VE İŞ SAĞLIĞI GÜVENLİĞİ:")}
        <p style={P}>
          TAŞERON, işlerin yürütülmesinde çalıştıracağı işçileri kendi işçisi olarak istihdam eder.
          Bu işçilerin ücret, fazla çalışma, yıllık izin, kıdem ve ihbar tazminatı ile her türlü
          işçilik alacağından ve sosyal güvenlik primlerinden yalnızca TAŞERON sorumludur.
        </p>
        <p style={P}>
          TAŞERON, çalıştırdığı işçilerin işe giriş ve işten çıkış bildirgeleri ile aylık prim ve
          hizmet belgelerini süresinde vermek ve primlerini ödemekle yükümlüdür. İŞVEREN talep
          ettiğinde bu belgeleri ibraz etmek zorundadır; ibraz edilmedikçe hakediş ödemesi yapılmaz.
        </p>
        <p style={P}>
          İŞVERENİN, mevzuat gereği TAŞERONUN işçilerine veya Sosyal Güvenlik Kurumuna ödeme yapmak
          zorunda kalması hâlinde ödediği tutar, gecikme zammı ve ferileriyle birlikte TAŞERONUN
          hakedişinden kesilir; hakedişi yetmediği takdirde teminatından tahsil edilir.
        </p>
        <p style={P}>
          6331 sayılı İş Sağlığı ve Güvenliği Kanunu kapsamındaki tedbirleri almak, işçilerine
          gerekli eğitimleri verdirmek ve kişisel koruyucu donanımı sağlamak TAŞERONA aittir. İş
          kazası ve meslek hastalığından doğan her türlü hukuki, cezai ve mali sorumluluk TAŞERONA
          ait olup, İŞVERENİN bu nedenle ödemek zorunda kaldığı tutarlar için TAŞERONA rücu hakkı
          saklıdır.
        </p>

        {/* KONTROLLÜK VE KABUL */}
        {M(NO_KONTROL, "KONTROLLÜK VE KABUL:")}
        <p style={P}>
          {`TAŞERON işi İDARENİN istediği şekilde ${s.gecici_kesin_kabul ? "geçici ve kesin kabule" : "kabule"} hazır hale getirmek zorundadır. İDARENİN kabul etmediği durumda, TAŞERON eksiklikleri derhal kabule uygun hale getirecektir. TAŞERON eksikliklerin tamamlanmasından dolayı herhangi bir hak talep edemez.`}
        </p>

        {/* HAKEDİŞ maddesi */}
        {M(NO_HAKEDIS, "HAKEDİŞLERİN TANZİMİ VE ÖDEME ŞEKLİ:")}
        {!s.avans && <p style={P}>İŞVEREN tarafından TAŞERONA avans ödemesi yapılmayacaktır.</p>}
        {/* AVANS VARSA: eskiden belgede avansa dair TEK KELİME yazmıyordu —
            yalnız "avans yok" hâli basılıyordu. Tutar girilmemişse yine de
            mahsup kuralı yazılıyor. */}
        {s.avans && (
          <p style={P}>
            {s.avans_tutari !== null && s.avans_tutari !== undefined
              ? `İŞVEREN tarafından TAŞERONA ${tutarVeYazi(s.avans_tutari)} tutarında avans ödenecek olup, bu tutar TAŞERONUN hakedişlerinden mahsup edilecektir.`
              : "İŞVEREN tarafından TAŞERONA ödenecek avans, TAŞERONUN hakedişlerinden mahsup edilecektir."}
          </p>
        )}
        <p style={P}>
          TAŞERON, yapılmış olan ve İDARENİN eksiksiz olarak kabul edeceği tüm imalatları tespit
          edecek, İŞVERENİN projeden sorumlu teknik elamanı ile birlikte hakediş düzenleyecek ve
          İDAREYE verilmek üzere İŞVERENE teslim edecektir.
        </p>
        {s.odeme_gun !== null && s.odeme_gun !== undefined && (
          <p style={P}>
            {`İŞVEREN hakedişini İDAREDEN tahsil ettikten sonra en fazla ${sayiVeYazi(s.odeme_gun)} iş günü içerisinde TAŞERONUN hakedişi yapılacak ve TAŞERONA ödeme yapılacaktır.`}
          </p>
        )}
        {/* İsteğe bağlı ara ödeme planı: Vezirköprü örneğinde vardı, kalıptan
            ÇIKARILDI (kullanıcı isteği). Doldurulmadıkça basılmaz. */}
        {paragraflar(s.odeme_plani).map((x, i) => <p key={i} style={P}>{x}</p>)}
        <p style={P}>
          İŞVEREN tarafından hakediş hazırlanabilmesi için gerekli her türlü bilgi ve belgenin
          tanzimi, düzenlenmesi, yazılı ve elektronik ortamda dokümantasyonun ve arşivinin düzenli,
          eksiksiz ve hatasız olarak yapılması sorumluluğu TAŞERONA aittir. İŞVERENİN TAŞERON
          tarafından hazırlanan bilgi ve belgelere istinaden tanzim edilecek olan ve ödemesi
          İŞVERENE yapılacak hakedişlerde herhangi bir yanlışlık tespit edilmiş ise, bu yanlışlığın
          düzeltilmesine kadar TAŞERONA ödeme yapılmayacaktır. İmalattaki ve projedeki hatalar bilgi
          ve belgeleriyle birlikte düzeltilerek giderildikten ve İDARE tarafından onaylandıktan sonra
          TAŞERONA ödeme gerçekleştirilecektir.
        </p>

        {/* CEZAİ ŞARTLAR maddesi */}
        {M(NO_CEZA, "CEZAİ ŞARTLAR:")}
        <p style={P}>
          TAŞERON, yüklenimi altındaki işlerden tam sorumludur. Kendi kusurundan dolayı İDARENİN
          uygulayacağı cezalar, TAŞERONA yazılı bildirim yapılarak hakedişinden kesilir.
        </p>
        {/* GÜNLÜK CEZA — fesih maddesinin içinde duruyordu; yeri cezai şartlar. */}
        {s.gunluk_ceza !== null && s.gunluk_ceza !== undefined && (
          <p style={P}>
            {`İŞVEREN ve İDARE arasında işin yürütülmesini takip amacı ile iş programı yapılır. Yapılan iş programına uyulmaması durumunda İŞVEREN tarafından TAŞERONA günlük ${tutarVeYazi(s.gunluk_ceza)} tutarında ceza kesilir.`}
          </p>
        )}
        {/* ÜST SINIR: sınırsız cezai şartı hâkim aşırı görüp kendiliğinden
            indirebiliyor; sınır yazmak maddeyi ayakta tutuyor. */}
        {s.ceza_ust_sinir !== null && s.ceza_ust_sinir !== undefined && (
          <p style={P}>
            {`Bu sözleşme uyarınca TAŞERONA uygulanacak cezaların toplamı, TAŞERONA ödenecek toplam iş bedelinin ${oran(s.ceza_ust_sinir)} oranındaki tutarı aşamaz. İDARECE İŞVERENE uygulanan ve TAŞERONUN kusurundan kaynaklanan cezalar ile TAŞERONUN verdiği zararlar bu sınırın dışındadır.`}
          </p>
        )}
        {teminatVar && (
          <p style={P}>
            {`TAŞERON tarafından İŞVERENE işbu sözleşme şartlarının ihlali veyahut adı geçen işle ilgili yine TAŞERON tarafından, İŞVERENE TAŞERONUN taahhüdü altında bulunan işlerden dolayı herhangi bir zarar vermesi durumunda İŞVEREN tarafından paraya çevrilmek (teminat mektubunda gelir kaydedilmek, teminat senedinde takibe konulmak) üzere;${s.teminat_gecici !== null ? ` Geçici kabul tarihine kadar ${tutarVeYazi(s.teminat_gecici)} tutarında` : ""}${s.teminat_kesin !== null ? ` Kesin kabul tarihine kadar ise ${tutarVeYazi(s.teminat_kesin)} tutarında` : ""} teminat mektubu / senedi verilecektir.`}
          </p>
        )}

        {/* FESİH maddesi */}
        {M(NO_FESIH, "SÖZLEŞMENİN FESHİ:")}
        {/* HAKLI SEBEP: eski metin "hiçbir sebep göstermeksizin" fesih yetkisi
            veriyordu. Bu bir eser sözleşmesi; kanun iş sahibine sebepsiz fesih
            hakkını zaten tanıyor AMA yapılan kısmın bedelini ödemek ve
            yüklenicinin BÜTÜN zararlarını gidermek koşuluyla. Sebep yazılmadığı
            için boşluğu kanun dolduruyor ve taşeron kâr kaybı dahil tam tazminat
            isteyebiliyordu. Sebepler sayılınca fesih haklı fesih olur ve tazminat
            doğurmaz. */}
        <p style={P}>
          İŞVEREN, aşağıdaki hâllerden herhangi birinin gerçekleşmesi durumunda, ihtar çekmeye ve
          süre vermeye gerek olmaksızın sözleşmeyi tek taraflı olarak feshetmeye yetkilidir:
        </p>
        <div style={{ margin: "0 0 0.4cm 0", paddingLeft: "1cm" }}>
          {[
            "TAŞERONUN işe süresinde başlamaması veya işi durdurması,",
            "İş programına uymaması, İŞVERENİN yazılı uyarısına rağmen çalışma temposunu artırmaması,",
            "İşleri teknik ve idari şartnameye, projeye veya İŞVERENİN talimatlarına aykırı yapması,",
            "İşçi ücretlerini, sosyal güvenlik primlerini veya üçüncü kişilere olan borçlarını ödememesi ve bu borçların İŞVERENE yansıması,",
            "Yüklenimindeki işleri İŞVERENİN yazılı izni olmadan devretmesi veya bir başka alt yükleniciye yaptırması,",
            "İDARENİN sözleşme konusu işte alt yüklenici çalıştırılmasını kabul etmemesi,",
            "TAŞERONUN iflası, konkordato talebinde bulunması ya da işin yürütülmesini engelleyecek şekilde haciz işlemlerine maruz kalması.",
          ].map((x, i) => (
            <div key={i} style={{ fontSize: "11pt", lineHeight: 1.5, textAlign: "justify" }}>
              {`${bentHarfi(i)}) ${x}`}
            </div>
          ))}
        </div>
        <p style={P}>
          Fesih ihbarı TAŞERONUN faksına, e-mail adresine, kayıtlı elektronik posta (KEP) adresine
          veyahut PTT ile adresine ulaştığı anda geçerli sayılacaktır.
        </p>
        <p style={P}>
          Fesih hâlinde TAŞERON, fesih tarihine kadar yaptığı ve İDARECE kabul edilen işlerin bedeli
          dışında tazminat, kâr kaybı, ceza ve benzeri adlar altında herhangi bir talepte bulunamaz.
          İŞVERENİN fesih nedeniyle uğradığı zararlar ile TAŞERONUN kusurundan doğan cezaları talep
          hakkı saklıdır.
        </p>
        <p style={P}>
          Sözleşmenin imzalanması ile birlikte İŞVEREN ve TAŞERON arasında bu sözleşmenin imzalandığı
          tarihten önce varsa bu sözleşmenin konusu işle aynı eski TAŞERONLUK sözleşmeleri hükümsüz
          sayılacaktır.
        </p>

        {/* EKLER maddesi — ekler ve onlara atıf yapan bent harfleri */}
        {M(NO_EKLER, "SÖZLEŞMENİN EKİ/EKLERİ VE MAHİYETİ:")}
        {ekler.length > 0 && (
          <div style={{ margin: "0 0 0.35cm 0", paddingLeft: "1cm" }}>
            {ekler.map((x, i) => (
              <div key={i} style={{ fontSize: "11pt", lineHeight: 1.5 }}>{`${bentHarfi(i)}) ${x}`}</div>
            ))}
          </div>
        )}
        {/* Bent harfleri listeden türüyor: ek sayısı değişince cümle de değişsin.
            Ek yoksa "… bentlerindeki" cümlesi boş harf listesiyle basılmasın. */}
        {ekler.length > 0 && (
          <p style={P}>
            {`İşbu sözleşmenin ${NO_EKLER}. maddesinin ${ekler.map((_, i) => bentHarfi(i)).join(",")} bentlerindeki bilgi ve belgeler bir bütündür, bu bilgi ve belgelerde yer alan İŞVERENİN İDAREYE karşı olan tüm sorumlulukları aynı zamanda TAŞERONUN da İŞVERENE ve İDAREYE karşı sorumluluğu olarak taraflarca okunup anlaşıldıktan sonra işbu sözleşmenin imzalanmasını müteakip kabul edilmiştir.`}
          </p>
        )}
        <p style={P}>
          {`TAŞERON ile İŞVEREN veya TAŞERON ile İDARE arasında bir anlaşmazlık olması durumunda; TAŞERONUN yüklenimi altındaki işlerin yapımı ve yürütmesi için İŞVEREN namına uyması gereken bilgi ve belgeler, sırası ile işbu sözleşmenin ${NO_EKLER}. maddesinde verilmiştir.`}
        </p>
        {/* GEÇİCİ KABUL: eski cümle karşılıklı ibra kuruyordu. Bu, geçici kabulden
            sonra ortaya çıkan gizli ayıbı, eksik imalatı ve İDARENİN sonradan
            yaptığı kesintileri de kapatıyordu; oysa kesinti bize yansıyor, biz
            taşerona yansıtamıyorduk. Yük tek yöne çevrildi: taşeron bütün
            imalatını geçici kabulden ÖNCE İDAREYE kabul ettirip hakedişe
            sokmakla yükümlü, bizim hakları ise saklı. */}
        <p style={P}>
          TAŞERON, yaptığı bütün imalatı geçici kabulden önce İDAREYE kabul ettirmek ve hakedişe
          girmesini sağlamakla yükümlüdür. Geçici kabul belgesi imzalandıktan sonra TAŞERON,
          hakedişe girmemiş veya İDARECE kabul edilmemiş iş ve imalatlar için İŞVERENDEN herhangi
          bir bedel, fark ya da tazminat talep edemez.
        </p>
        <p style={P}>
          İŞVERENİN; gizli ayıp, eksik ve kusurlu imalat, İDARENİN sonradan yaptığı kesintiler ile
          TAŞERONUN işçilik ve sosyal güvenlik yükümlülüklerinden doğan sorumluluğu nedeniyle
          TAŞERONA rücu etme ve teminata başvurma hakları, geçici kabulden sonra da saklıdır.
        </p>

        {/* YETKİ maddesi */}
        {M(NO_YETKI, "YETKİLİ MAHKEME VE MERCİLER:")}
        {/* HMK m.17: yetki sözleşmesini yalnız tacirler ile kamu tüzel kişileri
            yapabilir. Taraflardan biri tacir değilse kayıt geçersiz olur ve
            genel yetki kuralları uygulanır; bu nedenle tacir kaydı eklendi. */}
        <p style={P}>
          {`Taraflar tacir olduklarını kabul ederek, bu sözleşmeden dolayı doğacak anlaşmazlıkların çözümünde ${s.yetkili_il ?? ""} ${s.merci_sozu ?? "mahkemeleri ve icra daireleri"} yetkilidir.`}
        </p>

        {/* EK MADDELER — kalıpta olmayan maddeler son kalıp maddeden sonra sıralanır. */}
        {ekMaddeler.map((e, i) => (
          <div key={i}>
            {/* Ek maddenin başlığı da seçilen yazımı izliyor; kalıp maddeler
                "3. MADDE - …" basılırken ek madde "MADDE 14- …" basmasın. */}
            {M(ALT_MADDE_SAYISI + 1 + i, `${(e.baslik ?? "").trim().toLocaleUpperCase("tr")}:`)}
            {ekSartlari(e).map((x, k) => (
              <p key={k} style={{ ...P, whiteSpace: "pre-wrap" }}>{x}</p>
            ))}
          </div>
        ))}

        {/* KAPANIŞ — sayfa sayısı ölçülen değer, madde sayısı ekleri de sayar.
            Nüsha sayısı boş bırakılabilir: yeni örnekte o ifade yok. */}
        <p style={{ ...P, marginTop: "0.5cm" }}>
          {`İşbu sözleşme ${sayiVeYazi(sayfa)} sayfa ve ${sayiVeYazi(maddeSayisi)} maddeden ibaret olup, tamamı taraflarca okunup anlaşıldıktan sonra ${tarihNoktali(s.sozlesme_tarihi)} tarihinde ${s.nusha ? `${sayiVeYazi(s.nusha)} nüsha olarak ` : ""}karşılıklı imzalanmıştır.`}
        </p>

        {/* İMZA — ıslak imza/kaşe için boş bırakılır. */}
        <div style={{ display: "flex", justifyContent: "space-around", marginTop: "2.5cm", textAlign: "center", gap: "1cm" }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: "11pt", fontWeight: "bold", marginBottom: "0.4cm" }}>İŞVEREN</div>
            <div style={TARAF}>{firma?.firma_adi ?? ""}</div>
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: "11pt", fontWeight: "bold", marginBottom: "0.4cm" }}>TAŞERON</div>
            <div style={TARAF}>{s.karsi_unvan}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
