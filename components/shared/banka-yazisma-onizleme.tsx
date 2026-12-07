// Banka yazışma ön izleme — Dilekçe Standart Sayfa Formatı
"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { hesaplaSehirOfsetYuzde } from "@/lib/utils/muhatap";
import { dosyaUrlHam } from "@/lib/utils/dosya-url";

type Firma = {
  firma_adi: string;
  kisa_adi: string | null;
  adres: string | null;
  antet_url: string | null;
  kase_url: string | null;
};

/**
 * Tarihin yazılmadığı belgelerde çıktıya basılan kalıp. Elle doldurulsun diye
 * boş bırakılır; gün/ay 4, yıl 5 nokta.
 */
export const TARIH_GIZLI_GOSTERIM = "..../..../.....";

type Props = {
  firma: Firma | null | undefined;
  evrakTarihi: string;
  /**
   * Doluysa tarihin YERİNE bu basılır (bkz. TARIH_GIZLI_GOSTERIM). Kayıttaki
   * evrak_tarihi silinmez — sıralama ve antet seçimi ona bakmaya devam eder.
   */
  tarihGosterim?: string | null;
  evrakSayiNo: string;
  konu: string;
  muhatap: string | null;
  ilgiListesi: string[];
  metin: string | null;
  ekler: string[];
  kaseDahil: boolean;
};

function sanitizeHtml(text: string): string {
  let clean = text
    .replace(/<b\b[^>]*>/gi, "<b>").replace(/<i\b[^>]*>/gi, "<i>").replace(/<u\b[^>]*>/gi, "<u>")
    .replace(/<\/b>/gi, "</b>").replace(/<\/i>/gi, "</i>").replace(/<\/u>/gi, "</u>");
  if (text.match(/<b[^>]*font-style:\s*italic/i)) {
    clean = clean.replace(/<b>/gi, "<b><i>").replace(/<\/b>/gi, "</i></b>");
  }
  clean = clean.replace(/<span[^>]*>/gi, "").replace(/<\/span>/gi, "");
  clean = clean
    // & yalnız ZATEN entity değilse escape edilir (RichTextEditor metni '&'i '&amp;' olarak verdiği için
    // yeniden escape edersek '&amp;amp;' olup ekranda "&amp;" görünüyordu — çift escape düzeltmesi).
    .replace(/&(?!(?:amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-fA-F]+);)/g, "&amp;")
    .replace(/<(?!\/?[biu]>)/g, "&lt;")
    .replace(/(?<![biu])>/g, "&gt;");
  return clean;
}

export default function BankaYazismaOnIzleme({
  firma, evrakTarihi, tarihGosterim, evrakSayiNo, konu, muhatap, ilgiListesi, metin, ekler, kaseDahil,
}: Props) {
  const ilgiHarfler = ["A", "B", "C", "D", "E", "F", "G", "H"];
  const aktifIlgi = (ilgiListesi ?? []).filter((i) => i?.trim());
  const aktifEkler = (ekler ?? []).filter((e) => e?.trim());
  const metinParagraflar = (metin ?? "")
    .replace(/<span[^>]*style="[^"]*white-space:\s*pre[^"]*"[^>]*>[\s\t]*<\/span>/gi, "")
    // <div> attribute'lu veya attributesiz her varyasyonu paragraf ayırıcı olarak ele al
    .replace(/<div\b[^>]*>/gi, "\n").replace(/<\/div>/gi, "")
    // <p> etiketleri de aynı şekilde
    .replace(/<p\b[^>]*>/gi, "\n").replace(/<\/p>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .split("\n").filter((p) => p.trim());

  return (
    <div className="evrak-onizleme bg-white mx-auto" style={{
      fontFamily: "Arial, Helvetica, sans-serif", width: "210mm", minHeight: "297mm",
      paddingTop: "1.25cm", paddingBottom: "0.5cm", paddingLeft: "2.25cm", paddingRight: "2.25cm",
      boxSizing: "border-box", color: "#000",
    }}>
      {/* Logo */}
      <div style={{ marginBottom: "0.3cm" }}>
        {firma?.antet_url ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img src={dosyaUrlHam(firma.antet_url)} alt="Antet" style={{ width: "100%", height: "auto" }} loading="eager" decoding="sync" />
        ) : (
          <div style={{ textAlign: "center" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.png" alt="Logo" style={{ height: "1.5cm", objectFit: "contain" }}
              onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }} />
          </div>
        )}
      </div>

      {/* Çizgi — antet ile tarih arası */}
      <hr style={{ border: "none", borderTop: "0.5px solid #aaa", margin: "0 0 0.4cm 0" }} />

      {/* Tarih */}
      <div style={{ textAlign: "right", fontSize: "10pt", fontWeight: "bold" }}>
        {tarihGosterim
          ? tarihGosterim
          : evrakTarihi
          ? new Date(evrakTarihi).toLocaleDateString("tr-TR")
          : ""}
      </div>
      <div style={{ height: "1em" }} />

      {/* Sayı */}
      {evrakSayiNo && (
        <div style={{ fontSize: "9.5pt", marginBottom: "0.2cm", paddingLeft: "0.5cm" }}>
          <span style={{ fontWeight: "bold" }}>Sayı:</span>&nbsp;&nbsp;{evrakSayiNo}
        </div>
      )}

      {/* Muhatap */}
      {muhatap && <MuhatapPrintBlock muhatap={muhatap} />}
      <div style={{ height: "2em" }} />

      {/* Konu */}
      <div style={{ fontSize: "10.5pt", textAlign: "left", paddingLeft: "0.5cm" }}>
        <span style={{ fontWeight: "bold" }}>Konu:</span>&nbsp;{konu}
      </div>
      <div style={{ height: "1em" }} />

      {/* İlgi */}
      {aktifIlgi.length > 0 && (
        <div style={{ fontSize: "10.5pt", textAlign: "left", paddingLeft: "0.5cm" }}>
          {aktifIlgi.map((satir, i) => (
            <div key={i} style={{ marginBottom: "1pt" }}>
              <span style={{ fontWeight: "bold" }}>
                İlgi {aktifIlgi.length > 1 ? `${ilgiHarfler[i] ?? String(i + 1)}` : ""}:
              </span>&nbsp;{satir}
            </div>
          ))}
        </div>
      )}
      <div style={{ height: "2em" }} />

      {/* Metin */}
      {metinParagraflar.length > 0 && (
        <div style={{ marginLeft: "0.5cm" }}>
          {metinParagraflar.map((p, i) => (
            <div key={i} style={{ fontSize: "10.5pt", lineHeight: "1.5", textAlign: "justify", textIndent: "1.5cm", marginBottom: "3pt" }}
              dangerouslySetInnerHTML={{ __html: sanitizeHtml(p) }} />
          ))}
        </div>
      )}
      <div style={{ height: "4em" }} />

      {/* Ekler (sol) + Kaşe (sağ) yan yana */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", minHeight: "80px" }}>
        <div style={{ fontSize: "9.5pt", flex: 1 }}>
          {aktifEkler.length > 0 && (
            <>
              <div style={{ fontWeight: "bold", paddingLeft: "1.25cm", marginBottom: "2pt" }}>Ek:</div>
              {aktifEkler.map((ek, i) => {
                // Format: "metin", "url", veya "metin|url" — yazdırmada sadece ELLE yazılan
                // metin gözüksün; dosya adı KULLANILMAZ, ad boşsa "Ek N".
                let goster = ek;
                if (/^https?:\/\//i.test(ek)) {
                  goster = `Ek ${i + 1}`; // sadece URL → ad girilmemiş
                } else {
                  const idx = ek.lastIndexOf("|");
                  if (idx > 0 && /^https?:\/\//i.test(ek.slice(idx + 1).trim())) {
                    goster = ek.slice(0, idx).trim() || `Ek ${i + 1}`;
                  }
                }
                return (
                  <div key={i} style={{ paddingLeft: "0.75cm", lineHeight: "1.4", maxWidth: "50ch", wordWrap: "break-word" as const }}>{i + 1}) {goster}</div>
                );
              })}
            </>
          )}
        </div>
        {kaseDahil && firma?.kase_url && (
          <div style={{ flexShrink: 0, marginRight: "1cm", marginTop: "-1cm" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={dosyaUrlHam(firma.kase_url)} alt="Kaşe" style={{ maxHeight: "105px", width: "auto" }} loading="eager" decoding="sync" />
          </div>
        )}
      </div>
    </div>
  );
}

function MuhatapPrintBlock({ muhatap }: { muhatap: string }) {
  const satirlar = muhatap.split("\n").map((s) => s.trim()).filter(Boolean);
  const tekSatir = satirlar.length < 2;
  const sehir = tekSatir ? "" : satirlar[satirlar.length - 1];
  const oncekiSatirlar = tekSatir ? satirlar : satirlar.slice(0, -1);

  if (tekSatir) {
    return <div style={{ textAlign: "center", fontSize: "11pt", fontWeight: "bold", lineHeight: "1.4" }}>{satirlar[0] ?? ""}</div>;
  }

  return (
    <div style={{ textAlign: "center", fontSize: "11pt", fontWeight: "bold", lineHeight: "1.4" }}>
      <div style={{ display: "inline-block" }}>
        {oncekiSatirlar.map((s, i) => (
          <div key={i} style={{ textAlign: "center", whiteSpace: "nowrap" }}>{s}</div>
        ))}
        <div style={{ textAlign: "right", letterSpacing: "0.05em", whiteSpace: "nowrap" }}>{sehir}</div>
      </div>
    </div>
  );
}
