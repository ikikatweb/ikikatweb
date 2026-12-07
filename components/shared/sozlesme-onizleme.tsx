// SÖZLEŞME ÖN İZLEME — A4, çıktıya birebir giden metin.
//
// Kalıp örnek belgeden alındı: "06 FIP 699 Sözleşme iş makinesi ve araç
// sözleşmesi.pdf" (KİRA SÖZLEŞMESİ, 9 madde). Sabit metinler orada ne yazıyorsa
// odur — "düzeltilmedi". Belgedeki ifade bozuklukları (ör. MADDE 07-b'de nokta
// olmaması) KASITLI korunuyor: ev usulü metin, imzalanmış örnekleriyle aynı kalsın.
//
// DEĞİŞENLER, kullanıcı isteğiyle:
//   · Kira bedeli MADDE 04'ten MADDE 05'e taşındı; MADDE 03'ün atfı da
//     "Madde 4'deki" yerine "Madde 5'deki" oldu.
//   · MADDE 03/04/05'teki "MAKİNE" kelimesi kiralananın cinsine göre yazılıyor:
//     Araç / İş Makinesi / Araç ve İş Makinesi.
"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { KiralamaTipi, SozlesmeEkMadde, SozlesmeKalemi, SozlesmeWithRelations } from "@/lib/supabase/types";

/** 9 → "09" (belgede maddeler iki haneli yazılıyor). */
function maddeNo(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Sözleşmedeki madde sayısı — YÜRÜRLÜK maddesinin numarası da bu.
 * Ekler MADDE 08'den sonra 09, 10 … diye giriyor, yürürlük en sonda kalıyor.
 */
export function maddeSayisi(ekler: SozlesmeEkMadde[] | null | undefined): number {
  return 8 + (ekler?.length ?? 0) + 1;
}

const MM = 3.7795275591; // 1mm ≈ 3.78px (96dpi)

// A4 ve BASKI KENAR BOŞLUKLARI — app/globals.css'teki @page kuralıyla BİREBİR aynı
// olmak zorunda (üst 1.25cm, sağ 2.25cm, alt 2.5cm, sol 2.25cm). Baskıda
// .evrak-onizleme'nin kendi dolgusu sıfırlanıp yerine @page geçiyor; ekrandaki
// dolgu aynı değerlerde olmazsa satırlar farklı sarar ve ÖLÇÜLEN SAYFA SAYISI
// ÇIKTIDAKİNDEN FARKLI OLUR — MADDE 09 yanlış sayı yazardı.
const UST_MM = 12.5, ALT_MM = 25, YAN_MM = 22.5;
/** Bir sayfaya sığan içerik yüksekliği (A4 297mm − üst − alt). */
const SAYFA_ICERIK_PX = (297 - UST_MM - ALT_MM) * MM;

/**
 * 120000 → "120.000" (binlik nokta). KURUŞ BASILMAZ: kira bedeli tam sayıdır.
 * Boşsa null — belgeye "—" yazdırmıyoruz, satır eksik kalsın.
 */
function tutarYaz(n: number | null | undefined): string | null {
  if (n === null || n === undefined || !Number.isFinite(n)) return null;
  return Math.trunc(n).toLocaleString("tr-TR", { maximumFractionDigits: 0 });
}

/** "2026-06-16" → "16/06/2026" (belgedeki biçim eğik çizgili). */
function tarihEgik(t: string | null | undefined): string {
  if (!t) return "";
  const [y, a, g] = t.slice(0, 10).split("-");
  return y && a && g ? `${g}/${a}/${y}` : "";
}

/**
 * Vergi dairesi BÜYÜK HARF basılır (kullanıcı isteği). Türkçe yerele göre:
 * düz toUpperCase() "izmir"i "IZMIR" yapar, doğrusu "İZMİR".
 * Kayıt da büyük harfle tutuluyor; bu, elle girilmiş eski kayıtlar için ağ.
 */
export function vdBuyuk(v: string | null | undefined): string {
  return (v ?? "").toLocaleUpperCase("tr");
}

/** Oran: 20 → "%20". Küsurat varsa korunur. */
function oran(n: number | null | undefined): string | null {
  if (n === null || n === undefined || !Number.isFinite(n)) return null;
  return `%${n.toLocaleString("tr-TR", { maximumFractionDigits: 2 })}`;
}

/** Tek bir kalemin cinsi — form düğmelerinde ve başlık türetmede kullanılır. */
export const KALEM_ADI: Record<KiralamaTipi, string> = {
  arac: "Araç",
  is_makinesi: "İş Makinesi",
};

/**
 * MADDE 02 konusu ve MADDE 05 başlığı KALEMLERİN TİPLERİNDEN türetilir.
 * Aynı sözleşmeyle hem araç hem iş makinesi kiralanabiliyor; o zaman ikisi de yazılır.
 * Hiç kalem yoksa "Araç"a düşülüyor (boş belge basılmasın diye değil — başlık
 * cümlesi eksik kalmasın diye; kalem yoksa MADDE 05 listesi zaten boş görünür).
 */
export function kiralamaSozu(kalemler: SozlesmeKalemi[] | null | undefined): {
  ad: string; adBuyuk: string; konu: string; madde5: string;
} {
  const tipler = new Set((kalemler ?? []).map((k) => k.tip));
  const arac = tipler.has("arac");
  const isMak = tipler.has("is_makinesi");
  const ad = arac && isMak ? "Araç ve İş Makinesi"
    : isMak ? "İş Makinesi"
    : "Araç";
  const adBuyuk = ad.toLocaleUpperCase("tr");
  return {
    ad,
    adBuyuk,
    konu: `${ad} Kiralama`,
    madde5: `KİRALANACAK ${adBuyuk} PLAKASI VE KİRA BEDELİ`,
  };
}

const P: React.CSSProperties = { fontSize: "11pt", lineHeight: 1.5, textAlign: "justify", margin: "0 0 0.45cm 0" };
const BASLIK: React.CSSProperties = { fontSize: "11pt", margin: "0 0 0.35cm 0" };

export default function SozlesmeOnIzleme({ s, onSayfaSayisi }: {
  s: SozlesmeWithRelations;
  /** Ölçülen sayfa sayısı dışarıya bildirilir (form "2 sayfa" rozetini gösteriyor). */
  onSayfaSayisi?: (n: number) => void;
}) {
  // SAYFA SAYISI ÖLÇÜLÜYOR, elle girilmiyor: içerik yüksekliği / bir sayfanın
  // baskı alanı. İlk çizimde 1 varsayılıp ölçümle düzeltiliyor; sayı metnin
  // içinde olduğu için ölçüm ikinci kez çalışır ve orada durur (1 hane, satır
  // sayısını değiştirmez). Değişmedikçe state'e yazılmıyor — sonsuz döngü olmaz.
  const icerikRef = useRef<HTMLDivElement>(null);
  const [sayfa, setSayfa] = useState(1);

  useLayoutEffect(() => {
    const olc = () => {
      const h = icerikRef.current?.offsetHeight ?? 0;
      if (h <= 0) return; // henüz yerleşmemiş
      const n = Math.max(1, Math.ceil(h / SAYFA_ICERIK_PX));
      setSayfa((eski) => (eski === n ? eski : n));
    };
    olc();
    const ro = new ResizeObserver(olc);
    if (icerikRef.current) ro.observe(icerikRef.current);
    // Yazı tipleri geç yüklenirse yükseklik değişir; bir kez daha ölç.
    const t = setTimeout(olc, 250);
    return () => { clearTimeout(t); ro.disconnect(); };
    // Bağımlılık YOK, bilerek: gözlemci içerik yüksekliği değiştikçe zaten
    // tetikleniyor. Her render'da yeniden kurmak gereksiz iş olurdu.
  }, []);

  useEffect(() => { onSayfaSayisi?.(sayfa); }, [sayfa, onSayfaSayisi]);

  const firma = s.firma;
  // Vergi dairesi artık FİRMA kaydında. Eski sözleşmelerde kendi sütununda
  // kalmış olabilir; o kayıtlar basılırken kendi değerini kullansın.
  const vd = vdBuyuk(firma?.vergi_dairesi || s.kiralayan_vergi_dairesi);
  const vkn = [firma?.vergi_no, vd].filter(Boolean).join(" - ");
  const kalemler = (s.kalemler ?? []).filter((k) => k.plaka?.trim() || k.cinsi?.trim() || k.kira !== null);
  const soz = kiralamaSozu(kalemler);
  const kdvF = oran(s.kdv_fatura);
  const kdvO = oran(s.kdv_odeme);
  // Parantez içi not YALNIZ iki oran da doluysa ve FARKLIYSA basılır. Aynıysa
  // "%20 kesilecek ama %20 ödenecek" diye saçma bir cümle çıkıyordu.
  // Kira bedelleri MADDE 05'e taşındığı için bu not artık kendi cümlesi.
  const kdvNot = kdvF && kdvO && s.kdv_fatura !== s.kdv_odeme
    ? `FATURADA KDV ${kdvF} OLARAK KESİLECEK AMA ${kdvO} OLARAK ÖDENECEKTİR.`
    : "";
  const sartlar = (s.ozel_sartlar ?? []).filter((x) => x?.trim());
  // EK MADDELER — boş satır belgeye girmez (başlıksız/metinsiz madde numara kaydırırdı).
  const ekler = (s.ek_maddeler ?? []).filter((e) => e?.baslik?.trim() || e?.metin?.trim());
  // Yürürlük maddesinin numarası = toplam madde sayısı. İkisi aynı sayı,
  // bilerek: "Bu sözleşme … N maddeden ibaret" cümlesi son maddenin içinde.
  const yururlukNo = maddeSayisi(ekler);
  const karsiVd = [s.karsi_vkn, vdBuyuk(s.karsi_vergi_dairesi) || null].filter(Boolean).join(" - ");

  return (
    <div className="evrak-onizleme bg-white mx-auto" style={{
      fontFamily: "Arial, Helvetica, sans-serif", width: "210mm", minHeight: "297mm",
      paddingTop: `${UST_MM}mm`, paddingBottom: `${ALT_MM}mm`,
      paddingLeft: `${YAN_MM}mm`, paddingRight: `${YAN_MM}mm`,
      boxSizing: "border-box", color: "#000",
    }}>
      {/* Ölçülen kutu: dolgusuz, yalnız içerik. Sayfa sayısı buradan çıkıyor. */}
      <div ref={icerikRef}>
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
            {karsiVd && <div>Vkn -Vd. : {karsiVd}</div>}
            {s.karsi_adres && <div>Adres : {s.karsi_adres}</div>}
          </div>
        </div>

        {/* MADDE 02 */}
        <div style={BASLIK}>MADDE 02-&nbsp;&nbsp;SÖZLEŞMENİN KONUSU İŞ:</div>
        <p style={P}>{s.konu || soz.konu}</p>

        {/* MADDE 03 */}
        <div style={BASLIK}>MADDE 03- İŞİN BEDELİ VE ÖDEME ŞEKLİ:</div>
        <p style={P}>
          Madde 5&apos;deki {soz.ad} Kira Bedeli&nbsp; {s.kira_gun} gün çalışma karşılığı için Kdv hariç Tutarı geçerlidir.
        </p>

        {/* MADDE 04 */}
        <div style={BASLIK}>MADDE 04-{soz.adBuyuk} ÇALIŞMASININ FATURALANDIRILMASI ve ÖDEMESİ</div>
        <p style={P}>
          {s.fatura_zamani} fatura kesilecek ve fatura tarihinden itibaren {s.odeme_gun} gün içinde ödeme yapılacaktır.
        </p>
        {kdvNot && <p style={P}>{kdvNot}</p>}

        {/* MADDE 05 — kiralanan her araç/iş makinesi ve KENDİ kira bedeli.
            Başlıktaki kelime satırların tiplerinden türüyor. */}
        <div style={{ ...BASLIK, marginBottom: kalemler.length ? "0.2cm" : undefined }}>
          MADDE 05- {soz.madde5} :
        </div>
        {kalemler.length > 0 && (
          <div style={{ margin: "0 0 0.5cm 0", paddingLeft: "1cm" }}>
            {kalemler.map((k, i) => {
              const tutar = tutarYaz(k.kira);
              return (
                <div key={i} style={{ fontSize: "11pt", lineHeight: 1.5, marginBottom: "0.1cm" }}>
                  {kalemler.length > 1 ? `${i + 1}) ` : ""}
                  {k.plaka ?? ""}{k.cinsi ? ` (${k.cinsi})` : ""}
                  {tutar ? ` — Aylık Kira Bedeli: ${tutar} TL + KDV` : ""}
                </div>
              );
            })}
          </div>
        )}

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

        {/* EK MADDELER — kalıpta olmayan, bu sözleşmeye özgü maddeler. MADDE 08'den
            sonra 09'dan başlayarak giriyor; YÜRÜRLÜK en son numarayı alıyor.
            Başlık girilmezse yalnız "MADDE 09 :" basılır, uydurma başlık yazılmaz. */}
        {ekler.map((e, i) => (
          <div key={i}>
            <div style={BASLIK}>
              {`MADDE ${maddeNo(9 + i)}- ${(e.baslik ?? "").trim().toLocaleUpperCase("tr")} :`}
            </div>
            {e.metin?.trim() && (
              <p style={{ ...P, whiteSpace: "pre-wrap" }}>{e.metin.trim()}</p>
            )}
          </div>
        ))}

        {/* YÜRÜRLÜK — sözleşmeyi kapatan madde. Sayfa sayısı ÖLÇÜLEN değer,
            madde sayısı ekleri de sayar. */}
        <div style={BASLIK}>{`MADDE ${maddeNo(yururlukNo)} - YÜRÜRLÜK :`}</div>
        <p style={{ ...P, textIndent: "0.8cm" }}>
          Bu sözleşme {sayfa} sayfa ve {yururlukNo} maddeden ibaret olup iki örnek olarak{" "}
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
    </div>
  );
}
