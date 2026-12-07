// SÖZLEŞME ÖN İZLEME — A4, çıktıya birebir giden metin.
//
// Kalıp örnek belgeden alındı: "06 FIP 699 Sözleşme iş makinesi ve araç
// sözleşmesi.pdf" (KİRA SÖZLEŞMESİ, 2 sayfa / 9 madde). Sabit metinler orada
// ne yazıyorsa odur — "düzeltilmedi". Belgedeki ifade bozuklukları (ör. MADDE
// 03'ün MADDE 04'e atıfta bulunması, MADDE 07-b'de nokta olmaması) KASITLI
// korunuyor: ev usulü metin, imzalanmış örnekleriyle aynı kalsın.
"use client";

import type { SozlesmeWithRelations } from "@/lib/supabase/types";

/** Sözleşmede kaç madde var — MADDE 09'daki "… ve 9 maddeden ibaret" cümlesi buradan. */
export const MADDE_SAYISI = 9;

/** "120000" → "120.000" · boşsa null (belgeye "—" yazdırmıyoruz, satır eksik kalsın). */
function tutarYaz(n: number | null | undefined): string | null {
  if (n === null || n === undefined || !Number.isFinite(n)) return null;
  return n.toLocaleString("tr-TR", { maximumFractionDigits: 2 });
}

/** "2026-06-16" → "16/06/2026" (belgedeki biçim eğik çizgili). */
function tarihEgik(t: string | null | undefined): string {
  if (!t) return "";
  const [y, a, g] = t.slice(0, 10).split("-");
  return y && a && g ? `${g}/${a}/${y}` : "";
}

/** Oran: 20 → "%20". Küsurat varsa korunur. */
function oran(n: number | null | undefined): string | null {
  if (n === null || n === undefined || !Number.isFinite(n)) return null;
  return `%${n.toLocaleString("tr-TR", { maximumFractionDigits: 2 })}`;
}

const P: React.CSSProperties = { fontSize: "11pt", lineHeight: 1.5, textAlign: "justify", margin: "0 0 0.45cm 0" };
const BASLIK: React.CSSProperties = { fontSize: "11pt", margin: "0 0 0.35cm 0" };

export default function SozlesmeOnIzleme({ s, sayfaSayisi = 2 }: {
  s: SozlesmeWithRelations;
  /** MADDE 09'da basılan sayfa sayısı. Ölçülemez (çıktı yazıcıya göre değişir), elle verilir. */
  sayfaSayisi?: number;
}) {
  const firma = s.firma;
  const vkn = [s.firma?.vergi_no, s.kiralayan_vergi_dairesi].filter(Boolean).join(" - ");
  const kira = tutarYaz(s.aylik_kira);
  const kdvF = oran(s.kdv_fatura);
  const kdvO = oran(s.kdv_odeme);
  // Parantez içi not YALNIZ iki oran da doluysa ve FARKLIYSA basılır. Aynıysa
  // "%20 kesilecek ama %20 ödenecek" diye saçma bir cümle çıkıyordu.
  const kdvNot = kdvF && kdvO && s.kdv_fatura !== s.kdv_odeme
    ? ` (FATURADA KDV ${kdvF} OLARAK KESİLECEK AMA ${kdvO} OLARAK ÖDENECEKTİR)`
    : "";
  const sartlar = (s.ozel_sartlar ?? []).filter((x) => x?.trim());

  return (
    <div className="evrak-onizleme bg-white mx-auto" style={{
      fontFamily: "Arial, Helvetica, sans-serif", width: "210mm", minHeight: "297mm",
      paddingTop: "2cm", paddingBottom: "1.5cm", paddingLeft: "2.5cm", paddingRight: "2.5cm",
      boxSizing: "border-box", color: "#000",
    }}>
      <div style={{ textAlign: "center", fontSize: "12pt", fontWeight: "bold", textDecoration: "underline", marginBottom: "0.8cm" }}>
        KİRA SÖZLEŞMESİ
      </div>

      {/* MADDE 01 */}
      <div style={BASLIK}>MADDE 01- TARAFLAR</div>
      <div style={{ marginLeft: "1cm", marginBottom: "0.5cm" }}>
        <div style={{ ...BASLIK, marginBottom: "0.1cm" }}>A)&nbsp;&nbsp;KİRALAYAN</div>
        <div style={{ fontSize: "11pt", lineHeight: 1.45 }}>
          <div>Firma : {firma?.firma_adi ?? ""}</div>
          {vkn && <div>Vkn -Vd. : {vkn}</div>}
          {firma?.adres && <div>Adres : {firma.adres}</div>}
        </div>
      </div>
      <div style={{ marginLeft: "1cm", marginBottom: "0.6cm" }}>
        <div style={{ ...BASLIK, marginBottom: "0.1cm" }}>B)&nbsp;&nbsp;KİRAYA VEREN :</div>
        <div style={{ fontSize: "11pt", lineHeight: 1.45 }}>
          <div>&nbsp;{s.karsi_unvan}</div>
          {s.karsi_vkn && <div>Vkn : {s.karsi_vkn}</div>}
          {s.karsi_adres && <div>Adres : {s.karsi_adres}</div>}
        </div>
      </div>

      {/* MADDE 02 */}
      <div style={BASLIK}>MADDE 02-&nbsp;&nbsp;SÖZLEŞMENİN KONUSU İŞ:</div>
      <p style={P}>{s.konu}</p>

      {/* MADDE 03 */}
      <div style={BASLIK}>MADDE 03- İŞİN BEDELİ VE ÖDEME ŞEKLİ:</div>
      <p style={P}>
        Madde 4&apos;deki Makine Kira Bedeli&nbsp; {s.kira_gun} gün çalışma karşılığı için Kdv hariç Tutarı geçerlidir.
      </p>

      {/* MADDE 04 */}
      <div style={BASLIK}>MADDE 04-MAKİNE ÇALIŞMASININ FATURALANDIRILMASI ve ÖDEMESİ</div>
      <p style={P}>
        {s.fatura_zamani} fatura kesilecek ve fatura tarihinden itibaren {s.odeme_gun} gün içinde ödeme yapılacaktır.
      </p>
      {kira && (
        <p style={P}>
          Aylık Kira Bedeli :&nbsp; {kira} + KDV{kdvNot}
        </p>
      )}

      {/* MADDE 05 */}
      <div style={BASLIK}>
        MADDE 05- KİRALANACAK MAKİNA PLAKASI :{s.plaka ?? ""}
        {s.makine_cinsi ? ` (${s.makine_cinsi})` : ""}
      </div>

      {/* MADDE 06 */}
      <div style={{ ...BASLIK, marginTop: "0.45cm" }}>MADDE 06- ÖZEL ŞARTLAR:</div>
      {sartlar.length > 0 && (
        // listStyleType SATIR İÇİNDE veriliyor: Tailwind'in preflight'ı ul/li'nin
        // list-style'ını sıfırlıyor, sınıfla verilse globals.css'in katmansız
        // kuralları da ezebiliyor. Örnek belgede maddeler yuvarlak imli.
        <ul style={{ margin: "0 0 0.5cm 0", paddingLeft: "1.6cm", listStyleType: "disc", listStylePosition: "outside" }}>
          {sartlar.map((x, i) => (
            <li key={i} style={{
              fontSize: "11pt", lineHeight: 1.5, textAlign: "justify",
              marginBottom: "0.1cm", display: "list-item", listStyleType: "disc",
            }}>{x}</li>
          ))}
        </ul>
      )}

      {/* MADDE 07 */}
      <div style={BASLIK}>MADDE 07- YETKİLİ MAHKEME VE MERCİLER İLE GEÇERLİ TEBLİGAT ADRESLERİ :</div>
      <p style={{ ...P, textIndent: "0.8cm" }}>
        a)Bu sözleşmeden doğan çekişmelerde {s.yetkili_il ?? ""} Mahkemeleri ve mercileri yetkilidir.
      </p>
      <p style={{ ...P, textIndent: "0.8cm" }}>
        b)Taraflar bu sözleşmede yazılı adresleri geçerli tebligat adresleridir. Adres değişikliği
        karşı tarafa yazılı olarak bildirilmedikçe adreslere yapılan tebligat geçerli olacaktır
      </p>

      {/* MADDE 08 */}
      <div style={{ ...BASLIK, marginBottom: "0.1cm" }}>MADDE 08- SÖZLEŞMENİN FESHİ :</div>
      <p style={P}>
        Sözleşme şartlarına uyulmadığı takdirde Kiralayan, noterden ihtar çekmeden ve herhangi bir
        gerekçe göstermeden tek taraflı olarak sözleşmeyi feshetmeye yetkilidir. Sözleşmenin
        feshinden dolayı kiraya veren hiçbir hak iddia edemez. Bu fesih ihbarı , kiracı faksına veya
        PTT ile adresine ulaştığı anda geçerli olur.
      </p>

      {/* MADDE 09 */}
      <div style={BASLIK}>MADDE 09 - YÜRÜRLÜK :</div>
      <p style={{ ...P, textIndent: "0.8cm" }}>
        Bu sözleşme {sayfaSayisi} sayfa ve {MADDE_SAYISI} maddeden ibaret olup iki örnek olarak{" "}
        {tarihEgik(s.sozlesme_tarihi)} tarihinde taraflarca karşılıklı imzalanmıştır.
      </p>

      {/* İMZA — ıslak imza/kaşe için boş bırakılır (örnek belgede de öyle). */}
      <div style={{ display: "flex", justifyContent: "space-around", marginTop: "3cm", textAlign: "center", gap: "1cm" }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: "11pt", fontWeight: "bold", marginBottom: "0.4cm" }}>KİRALAYAN</div>
          <div style={{ fontSize: "11pt", lineHeight: 1.45 }}>{firma?.firma_adi ?? ""}</div>
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: "11pt", fontWeight: "bold", marginBottom: "0.4cm" }}>KİRAYA VEREN</div>
          <div style={{ fontSize: "11pt", lineHeight: 1.45 }}>{s.karsi_unvan}</div>
        </div>
      </div>
    </div>
  );
}
