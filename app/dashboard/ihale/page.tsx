// İhale — Sınır Değer Hesaplama
// 4734 Sayılı KİK bazlı rekabet analizi otomasyonu
"use client";

import { useEffect, useState, useCallback, useMemo, useRef, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useAuth, useOturumFiltresi, useUzunBasma } from "@/hooks";
import { SagTikMenu, SagTikMaddesi } from "@/components/shared/sag-tik-menu";
import { getFirmalar } from "@/lib/supabase/queries/firmalar";
import { getDegerler } from "@/lib/supabase/queries/tanimlamalar";
import { trAramaNormalize } from "@/lib/utils/isim";
import {
  getTumTanimlamalar,
  createTanimlama,
  updateTanimlama,
  deleteTanimlama,
} from "@/lib/supabase/queries/tanimlamalar";
import {
  getIhaleler,
  getKatilimcilar,
  insertIhale,
  updateIhale,
  deleteIhale,
  insertKatilimcilar,
  deleteKatilimcilar,
} from "@/lib/supabase/queries/ihale";
import type { Ihale, IhaleKatilimci, Firma } from "@/lib/supabase/types";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Tabs, TabsContent, TabsList, TabsTrigger,
} from "@/components/ui/tabs";
import {
  Calculator, FileDown, FileSpreadsheet, Plus, Trash2, Search,
  Upload, Eye, Share2, Pencil, AlertTriangle, CheckCircle2,
  UserPlus,
} from "lucide-react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";
import toast from "react-hot-toast";
import { toastSuresi } from "@/lib/utils/toast-sure";
import { formatParaInput, parseParaInput } from "@/lib/utils/para-format";
import { yerelBugun } from "@/lib/utils/tarih";

const selectClass = "h-9 rounded-lg border border-input bg-white px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/50";

// Türkçe karakter temizleme (PDF için)
function tr(s: string): string {
  return s.replace(/ğ/g,"g").replace(/Ğ/g,"G").replace(/ü/g,"u").replace(/Ü/g,"U")
    .replace(/ş/g,"s").replace(/Ş/g,"S").replace(/ö/g,"o").replace(/Ö/g,"O")
    .replace(/ç/g,"c").replace(/Ç/g,"C").replace(/ı/g,"i").replace(/İ/g,"I").replace(/—/g,"-");
}

function formatSayi(n: number, digits = 2): string {
  return n.toLocaleString("tr-TR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
function formatTL(n: number): string { return formatSayi(n) + " TL"; }
function round2(n: number): number { return Math.round(n * 100) / 100; }
function round3(n: number): number { return Math.round(n * 1000) / 1000; }

// Firma adı kısaltma — Türkçe büyük/küçük harf uyumlu
function kisaltFirmaAdi(ad: string): string {
  // Türkçe küçük harfe çevir (JS toLowerCase Türkçe İ/I'yı doğru çevirmez)
  function trLower(s: string): string {
    return s.replace(/İ/g, "i").replace(/I/g, "ı").replace(/Ü/g, "ü")
      .replace(/Ö/g, "ö").replace(/Ş/g, "ş").replace(/Ç/g, "ç")
      .replace(/Ğ/g, "ğ").toLowerCase();
  }

  // Çok kelimeli kısaltmalar (önce bunlar uygulanır)
  const cokKelimeli: [string[], string][] = [
    [["anonim şirketi"], "A.Ş."],
    [["limited şirketi"], "LTD. ŞTİ."],
  ];

  // Tek kelime kısaltmaları: [normalleştirilmiş_halller[], kısaltma]
  const tekKelime: [string[], string][] = [
    [["mühendisliği", "mühendislik"], "MÜH."],
    [["müteahhitliği", "müteahhitlik"], "MÜT."],
    [["müşavirliği", "müşavirlik"], "MÜŞ."],
    [["danışmanlığı", "danışmanlık"], "DAN."],
    [["inşaatı", "inşaat"], "İNŞ."],
    [["ticareti", "ticaret"], "TİC."],
    [["sanayii", "sanayi"], "SAN."],
    [["taahhüdü", "taahhüt"], "TAAH."],
    [["hayvancılığı", "hayvancılık"], "HAYV."],
    [["madenciliği", "madencilik"], "MAD."],
    [["nakliyatı", "nakliyat", "nakliye"], "NAK."],
    [["otomotiv"], "OTO."],
    [["pazarlama"], "PAZ."],
    [["peyzaj"], "PEY."],
    [["yapımcılık"], "YAPIMC."],
    [["elektronik"], "ELKT."],
    [["elektrik"], "ELK."],
    [["mimarlığı", "mimarlık"], "MİM."],
    [["organizasyon"], "ORG."],
    [["tekstil"], "TKST."],
    [["lojistik"], "LOJ."],
    [["turizm"], "TUR."],
    [["kadastro"], "KAD."],
    [["temizliği", "temizlik"], "TEM."],
    [["reklam"], "REK."],
    [["film"], "FLM."],
    [["gıda"], "GIDA"],
    [["harita"], "HRT."],
    [["imar"], "İMAR"],
    [["proje"], "PRJ."],
    [["yapı"], "YAP."],
    [["limited"], "LTD."],
    [["şirketi"], "ŞTİ."],
    [["ithalat"], "İTH."],
    [["ihracat"], "İHR."],
    [["kontrollük"], "KONT."],
    [["taşımacılık", "taşımacılığı"], "TAŞ."],
    [["maden"], "MAD."],
    [["enerji"], "ENR."],
    [["dış"], "DIŞ"],
  ];
  let result = ad;

  // Çok kelimeli kısaltmaları uygula
  for (const [variants, abbr] of cokKelimeli) {
    for (const v of variants) {
      const words = v.split(" ");
      // Orijinal metindeki her kelimenin trLower'ını kontrol et
      const tokens = result.split(/\s+/);
      for (let i = 0; i <= tokens.length - words.length; i++) {
        const slice = tokens.slice(i, i + words.length);
        if (slice.map((t) => trLower(t)).join(" ") === v) {
          tokens.splice(i, words.length, abbr);
          result = tokens.join(" ");
          break;
        }
      }
    }
  }

  // Tek kelime kısaltmaları uygula
  const tokens = result.split(/\s+/);
  const out: string[] = [];
  for (const token of tokens) {
    const lower = trLower(token);
    let replaced = false;
    for (const [variants, abbr] of tekKelime) {
      if (variants.includes(lower)) {
        out.push(abbr);
        replaced = true;
        break;
      }
    }
    if (!replaced) out.push(token);
  }

  return out.join(" ").replace(/\s{2,}/g, " ").trim();
}

// Kendi firması mı kontrol
// Yönetim/Firmalar listesindeki tüm firmalar "bizim" sayılır.
// normalize: Türkçe karakterler ASCII'ye çevrilir, ünvan ekleri (LTD, ŞTİ, İNŞ vb.) temizlenir.
// (JavaScript regex \b Türkçe karakterleri tanımadığı için token-bazlı temizleme yapıyoruz.)
const UNVAN_EKLERI = new Set([
  "ins", "insaat", "taah", "taahhut", "tic", "san", "ltd", "sti", "as",
  "muh", "muhendislik", "mad", "nak", "enr", "enrj", "enerji",
  "gida", "tarim", "elek", "elektrik", "otom", "otomasyon",
  "nakliye", "turz", "turizm", "sirketi", "ve",
  "anonim", "limited", "sirket", "kollektif", "komandit",
]);
function normalizeUnvan(s: string): string {
  // 1) Türkçe karakterleri ASCII'ye çevir (önce — regex sonra çalışsın diye)
  const ascii = s
    .toLocaleLowerCase("tr-TR")
    // Birleşik "i + üst nokta" karakterini sadeleştir
    .replace(/i̇/g, "i")
    .replace(/[ığüşöç]/g, (c) => ({ "ı": "i", "ğ": "g", "ü": "u", "ş": "s", "ö": "o", "ç": "c" }[c] ?? c))
    .replace(/[.,]/g, " ")
    // Tüm tire türleri (- – —) ve fazla boşlukları tek boşluğa indir.
    // Bu sayede "KAD-TEM", "kad–tem", "KAD TEM" hepsi aynı norm forma gelir: "kad tem"
    .replace(/[-–—_]+/g, " ");
  // 2) Token'lara ayır, ünvan eklerini at, geri birleştir
  const tokens = ascii.split(/\s+/).filter((t) => t.length > 0 && !UNVAN_EKLERI.has(t));
  return tokens.join(" ");
}
// Firma adının ÜNVAN EKLERİ'nden ÖNCEKİ ayırt edici kısmını al.
// Örn: "Kad-Tem Müh. Müt. İnş. Oto..." → "kad tem" (ilk ünvan eki "müh"den önce)
//      "İkikat İnş. Taah." → "ikikat"
//      "Kenan Tugay İkikat İnş." → "kenan tugay ikikat"
function ayirtEdiciKisim(firmaAdi: string): string {
  const ascii = firmaAdi
    .toLocaleLowerCase("tr-TR")
    .replace(/i̇/g, "i")
    .replace(/[ığüşöç]/g, (c) => ({ "ı": "i", "ğ": "g", "ü": "u", "ş": "s", "ö": "o", "ç": "c" }[c] ?? c))
    .replace(/[.,]/g, " ")
    .replace(/[-–—_]+/g, " ");
  const tokens = ascii.split(/\s+/).filter(Boolean);
  const distinctive: string[] = [];
  for (const t of tokens) {
    if (UNVAN_EKLERI.has(t)) break; // ilk ünvan ekinde dur
    distinctive.push(t);
  }
  return distinctive.join(" ");
}

function isOwnCompany(firmaAdi: string, firmalar: Firma[]): boolean {
  // Bizim firma adımızın AYIRT EDİCİ kısmı (ünvan eklerinden önce)
  // rakibin normalize edilmiş metninde substring olarak geçiyor mu?
  // - Bizim "Kad-Tem Müh. Müt..." → ayırt edici "kad tem"
  // - Rakip "KAD-TEM MÜH. MÜT..." → norm "kad tem mut otomotiv..." → "kad tem" var → ✅
  // - Bizim "İkikat İnş..." → ayırt edici "ikikat"
  // - Rakip "İkikat-Mafer Ortak..." → norm "ikikat mafer ortak..." → "ikikat" var → ✅
  // - Rakip "Mafer..." → norm "mafer..." → "ikikat" YOK → ❌
  if (firmalar.length === 0) return false;
  const adNorm = normalizeUnvan(firmaAdi);
  if (!adNorm) return false;
  return firmalar.some((f) => {
    const ayirt = ayirtEdiciKisim(f.firma_adi);
    if (!ayirt || ayirt.length < 3) return false;
    return adNorm.includes(ayirt);
  });
}

// Geçersizlik kontrol
function checkGecersizlik(metin: string): string | null {
  const lower = metin.toLowerCase();
  if (lower.includes("yasaklı")) return "Yasaklı";
  if (lower.includes("geçersiz")) return "Geçersiz";
  if (lower.includes("elendi")) return "Elendi";
  if (lower.includes("vergi borcu")) return "Vergi borcu var";
  if (lower.includes("sgk borcu")) return "SGK borcu var";
  return null;
}

// Sınır Değer Hesaplama Fonksiyonu
type HesapSonuc = {
  ortalama1: number;   // YM × 0.40 — ön filtre alt sınırı
  ortalama2: number;   // YM × 1.20 — ön filtre üst sınırı
  t1: number;          // Nihai veri setinin aritmetik ortalaması
  standartSapma: number; // Örneklem standart sapması (σ)
  stdSapmaAlt: number; // T1 - σ
  stdSapmaUst: number; // T1 + σ
  t2: number;          // [T1-σ, T1+σ] aralığındaki tekliflerin ortalaması
  c: number;           // T2 / YM (3 hane)
  k: number;           // Ampirik katsayı (3 hane)
  sinirDeger: number;  // (T2 × K) / (C × N) — 2 hane
  gecerliSayi: number; // Nihai veri setindeki teklif sayısı
  makulSayi: number;   // [T1-σ, T1+σ] aralığındaki teklif sayısı
};

function hesaplaSinirDeger(
  teklifler: number[],
  yaklasikMaliyet: number,
  nKatsayisi: number
): HesapSonuc | null {
  if (teklifler.length === 0 || yaklasikMaliyet <= 0) return null;

  // AŞAMA 1: Ön filtre — YM×%40 altı ve YM×%120 üstü dikkate alınmaz
  const ort1 = yaklasikMaliyet * 0.40;
  const ort2 = yaklasikMaliyet * 1.20;
  const gecerli = teklifler.filter((t) => t >= ort1 && t <= ort2);

  if (gecerli.length === 0) {
    return {
      ortalama1: round2(ort1), ortalama2: round2(ort2),
      t1: 0, standartSapma: 0, stdSapmaAlt: 0, stdSapmaUst: 0,
      t2: 0, c: 0, k: 0,
      sinirDeger: round2(ort1),
      gecerliSayi: 0, makulSayi: 0,
    };
  }

  const n = gecerli.length;

  // Tort1 = ΣTn / n  — geçerli tekliflerin aritmetik ortalaması (parasal → 2 hane)
  const t1 = round2(gecerli.reduce((a, b) => a + b, 0) / n);

  // σ = √(Σ(Tn - Tort1)² / (n-1)) — örneklem standart sapması (KİK Tebliği Madde 45.1.1)
  const sigma = round2(
    n > 1
      ? Math.sqrt(gecerli.reduce((sum, t) => sum + (t - t1) ** 2, 0) / (n - 1))
      : 0
  );

  // Tort1 - σ  ve  Tort1 + σ  aralığı (parasal → 2 hane)
  const sapmaAlt = round2(t1 - sigma);
  const sapmaUst = round2(t1 + sigma);

  // Tort2 — [Tort1-σ, Tort1+σ] aralığındaki tekliflerin ortalaması (parasal → 2 hane)
  // Ti: { Ti: (Tort1 - σ ≤ Ti ≤ Tort1 + σ) }
  const makulTeklifler = gecerli.filter((t) => t >= sapmaAlt && t <= sapmaUst);
  const t2 = round2(
    makulTeklifler.length > 0
      ? makulTeklifler.reduce((a, b) => a + b, 0) / makulTeklifler.length
      : t1
  );

  // C = Tort2 / YM  (katsayı → 3 hane)
  const c = round3(t2 / yaklasikMaliyet);

  // K değeri — KİK Tebliği Madde 45.1.1 (katsayı → 3 hane)
  let k: number;
  if (c < 0.60) {
    k = round3(c); // C < 0.60 → K = C
  } else if (c <= 1.00) {
    k = round3((3.2 * c - c * c - 0.60) / (c + 1));
  } else {
    k = round3((c * c - 0.8 * c + 1.4) / (c + 1));
  }

  // SD = (K × Tort2) / (C × N)  (parasal → 2 hane)
  let sinirDeger = round2((k * t2) / (c * nKatsayisi));
  if (sinirDeger < round2(ort1)) sinirDeger = round2(ort1);

  return {
    ortalama1: round2(ort1),
    ortalama2: round2(ort2),
    t1, standartSapma: sigma, stdSapmaAlt: sapmaAlt, stdSapmaUst: sapmaUst,
    t2, c, k, sinirDeger,
    gecerliSayi: gecerli.length,
    makulSayi: makulTeklifler.length,
  };
}

// docx parse (mammoth import dinamik)
type ParsedKatilimci = {
  firmaAdi: string;
  teklif: number;
  yasaklilik: string;
  teminat: string;
  vergiBorcu: string;
  sgkBorcu: string;
  gecersizNedeni: string | null;
  uyarilar: string[];
};

type ParsedData = {
  idareAdi: string;
  isAdi: string;
  ihaleTarihi: string;
  ihaleSaati: string;
  teklifAcmaTarihi: string;
  ihaleKayitNo: string;
  yaklasikMaliyet: number;
  katilimcilar: ParsedKatilimci[];
  // Multi-grup tutanak ise alt grup listesi (≥2 gerçek grup tespit edildiyse dolu olur)
  // Tek grup ise undefined (mevcut akış değişmez)
  altGruplar?: { baslik: string; yaklasikMaliyet: number; katilimcilar: ParsedKatilimci[] }[];
  // Kısmi teklifli ihalede bu kaydın kaçıncı kısım olduğu (1 tabanlı) ve toplam kısım sayısı
  kisimNo?: number;
  kisimToplam?: number;
};

// Hücre metnini temizle
function cleanCell(html: string): string {
  return html.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
}

// Tutar parse: "1.234.567,89" → 1234567.89
function parseTutar(text: string): number {
  const match = text.match(/(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?)/);
  if (!match) return 0;
  return parseFloat(match[1].replace(/\./g, "").replace(",", ".")) || 0;
}

// Olumsuz durum tespiti (hücre değeri)
// İhale tutanaklarında genelde:
//   Olumlu: "Yasaklı değildir", "Borcu yoktur", "Uygundur", "Yoktur", "Teyit edilmiştir"
//   Olumsuz: "Yasaklıdır", "Borcu vardır", "Uygun değildir", "Var", "Geçersiz"
// Boş hücre = olumlu kabul edilir
function isOlumsuz(val: string): boolean {
  if (!val || !val.trim()) return false;
  const lower = trLowerUtil(val); // Türkçe-safe lowercase

  // Önce olumlu ifadeleri kontrol et — bunlar varsa olumsuz DEĞİLDİR
  const olumluIfadeler = [
    "değildir", "değil", "yoktur", "yok", "uygundur", "uygun",
    "teyit", "onaylanmıştır", "bulunmamaktadır", "bulunmamakta",
    "borcu yoktur", "borcu yok", "yasaklı değildir", "yasaklı değil",
  ];
  for (const olumlu of olumluIfadeler) {
    if (lower.includes(olumlu)) return false;
  }

  // Olumsuz ifadeler
  const olumsuzIfadeler = [
    "yasaklıdır", "yasaklı", "vardır", "var",
    "borcu var", "uygun değildir", "uygun değil",
    "geçersiz", "elendi", "reddedildi",
  ];
  for (const olumsuz of olumsuzIfadeler) {
    if (lower.includes(olumsuz)) return true;
  }

  return false;
}

// Geçersizlik nedeni — SADECE yasaklı ve teminat sorunlu firmalar geçersiz olur
function belirleGecersizlik(yasaklilik: string, teminat: string): string | null {
  const nedenler: string[] = [];
  if (isOlumsuz(yasaklilik)) nedenler.push("Yasaklı");
  if (isOlumsuz(teminat)) nedenler.push("Teminat uygun değil");
  return nedenler.length > 0 ? nedenler.join(", ") : null;
}

// VERGİ / SGK BORCU HÜCRESİ → "var" | "yok" | "bilinmiyor"
//
// Bu sütunlar için isOlumsuz() YETMİYOR. EKAP tutanağında borç şöyle yazılıyor:
//   "5.000 TL tutarını aşan borç bulunmaktadır"   → BORÇ VAR
//   "Yoktur"                                      → borç yok
//   "Kontrol Edilmektedir"                        → idare henüz sorgulamamış
// isOlumsuz() "vardır"/"var" arıyor; "borç bulunmaktadır" cümlesinde o kelime
// geçmediği için borç HİÇ yakalanmıyordu — uyarı ne ekranda ne Excel'de ne PDF'te
// çıkıyordu (01.12.2026, 14 istekliden 4'ünde SGK borcu vardı, hiçbiri görünmedi).
//
// SIRA ÖNEMLİ: önce olumsuzlama aranır. "bulunmamaktadır" içinde "bulunmakta" yok
// ama "yoktur" kontrolü önce gelsin ki idare "borç yoktur" yazdığında şaşmasın.
function borcDurumu(val: string): "var" | "yok" | "bilinmiyor" {
  if (!val || !val.trim()) return "bilinmiyor";
  const l = trLowerUtil(val);
  if (/bulunmamakta|bulunmuyor|yoktur|yok|borçsuz/.test(l)) return "yok";
  if (/bulunmakta|borç bulun|vardır|var|mevcut|borçlu/.test(l)) return "var";
  return "bilinmiyor"; // "Kontrol Edilmektedir", "Sorgulanmaktadır", boş vb.
}

// Uyarılar — vergi/SGK borcu hesabı etkilemez (sınır değere girer), sadece
// isteklinin durumunu bildirir. Yalnız BORCU OLAN yazılır; "kontrol edilmektedir"
// 14 isteklinin 14'ünde de çıkabiliyor, uyarı olsa gürültüden okunmaz olurdu.
function belirleUyarilar(vergiBorcu: string, sgkBorcu: string): string[] {
  const uyarilar: string[] = [];
  if (borcDurumu(vergiBorcu) === "var") uyarilar.push("Vergi Borcu Var");
  if (borcDurumu(sgkBorcu) === "var") uyarilar.push("SGK Borcu Var");
  return uyarilar;
}

// HTML tablosundan satırları ve hücreleri çıkar
function extractTableRows(tableHtml: string): string[][] {
  const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  const rows = [...tableHtml.matchAll(rowRegex)];
  return rows.map((r) => {
    const cellRegex = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
    return [...r[1].matchAll(cellRegex)].map((m) => cleanCell(m[1]));
  });
}

// Türkçe-safe lowercase (İ→i, I→ı, Ş→ş, vs.)
function trLowerUtil(s: string): string {
  return s.replace(/İ/g, "i").replace(/I/g, "ı").replace(/Ü/g, "ü")
    .replace(/Ö/g, "ö").replace(/Ş/g, "ş").replace(/Ç/g, "ç")
    .replace(/Ğ/g, "ğ").toLowerCase();
}

// İhale bilgi tablosundan anahtar-değer çiftlerini çıkar
function parseIhaleBilgiTablosu(rows: string[][]): { idareAdi: string; isAdi: string; ihaleKayitNo: string; ihaleTarihi: string; ihaleSaati: string; teklifAcmaTarihi: string; yaklasikMaliyet: number } {
  let idareAdi = "", isAdi = "", ihaleKayitNo = "", ihaleTarihi = "", ihaleSaati = "", teklifAcmaTarihi = "";
  let yaklasikMaliyet = 0;

  for (const cells of rows) {
    for (let ci = 0; ci < cells.length; ci++) {
      const label = trLowerUtil(cells[ci]);
      const val = cells[ci + 1] ?? "";

      // İdare adı
      if ((label.includes("idare") && label.includes("ad")) || label.includes("ihaleyi yapan")) {
        if (val) idareAdi = val.trim().replace(/^[:\s]+/, "");
      }
      // İhale konusu / iş adı
      if (label.includes("ihale") && (label.includes("konusu") || label.includes("adı"))) {
        if (val) isAdi = val.trim().replace(/^[:\s]+/, "");
      }
      // İKN
      if (label.includes("ikn") || label.includes("ihale kayıt") || label.includes("kayıt no") || label.includes("kayıt numarası")) {
        const iknVal = val || cells[ci];
        const iknMatch = iknVal.match(/([\d]{4}\s*\/\s*[\d]+|[\d\/\-]{5,})/);
        if (iknMatch) ihaleKayitNo = iknMatch[1].trim();
      }
      // İhale tarihi — "İhale Tarih ve Saati", "İhale Tarihi"
      if (label.includes("ihale") && label.includes("tarih") && !label.includes("teklif") && !label.includes("açıl")) {
        const tarihStr = val || cells[ci];
        const tarihMatch = tarihStr.match(/(\d{1,2})[\.\/\-](\d{1,2})[\.\/\-](\d{2,4})/);
        if (tarihMatch) {
          const [, g, a, y] = tarihMatch;
          ihaleTarihi = `${y.length === 4 ? y : "20" + y}-${a.padStart(2, "0")}-${g.padStart(2, "0")}`;
        }
        // Saat bilgisi
        const saatMatch = tarihStr.match(/(\d{1,2}:\d{2}(?::\d{2})?)/);
        if (saatMatch) ihaleSaati = saatMatch[1];
      }
      // Tekliflerin açıldığı tarih ve saat
      if (label.includes("teklif") && (label.includes("açıl") || label.includes("açma"))) {
        const tarihStr = val || cells[ci];
        const tarihMatch = tarihStr.match(/(\d{1,2})[\.\/\-](\d{1,2})[\.\/\-](\d{2,4})/);
        const saatMatch = tarihStr.match(/(\d{1,2}:\d{2}(?::\d{2})?)/);
        if (tarihMatch) {
          const [, g, a, y] = tarihMatch;
          teklifAcmaTarihi = `${g.padStart(2, "0")}.${a.padStart(2, "0")}.${y.length === 4 ? y : "20" + y}`;
          if (saatMatch) teklifAcmaTarihi += " " + saatMatch[1];
        }
      }
      // Yaklaşık maliyet
      if (label.includes("yaklaşık") && (label.includes("maliyet") || label.includes("bedel"))) {
        const ymStr = val || cells[ci];
        const ym = parseTutar(ymStr);
        if (ym > 0) yaklasikMaliyet = ym;
      }
    }
    // Hücrelerde satır içi arama (label ve değer aynı hücrede olabilir)
    for (const cell of cells) {
      const cellLower = trLowerUtil(cell);
      if (!yaklasikMaliyet && cellLower.includes("yaklaşık") && cellLower.includes("maliyet")) {
        const ym = parseTutar(cell);
        if (ym > 0) yaklasikMaliyet = ym;
      }
      if (!ihaleKayitNo) {
        const iknMatch = cell.match(/(20\d{2}\s*\/\s*\d{3,})/);
        if (iknMatch) ihaleKayitNo = iknMatch[1].trim();
      }
    }
  }

  return { idareAdi, isAdi, ihaleKayitNo, ihaleTarihi, ihaleSaati, teklifAcmaTarihi, yaklasikMaliyet };
}

// Katılımcı tablosunu parse et — yaklaşık maliyet ayrı döndürülür
function parseKatilimciTablosu(rows: string[][]): { katilimcilar: ParsedKatilimci[]; yaklasikMaliyet: number } {
  const katilimcilar: ParsedKatilimci[] = [];
  let yaklasikMaliyet = 0;
  if (rows.length < 2) return { katilimcilar, yaklasikMaliyet };

  // Başlık satırını bul: "istekli", "firma", "teklif" gibi kelimeler aranır
  let headerIdx = -1;
  let firmaCol = -1, teklifCol = -1, yasaklilikCol = -1, teminatCol = -1, vergiCol = -1, sgkCol = -1;

  for (let ri = 0; ri < Math.min(rows.length, 3); ri++) {
    const headerCells = rows[ri].map((c) => trLowerUtil(c));
    const hasFirma = headerCells.findIndex((c) => c.includes("istekli") || c.includes("firma") || (c.includes("ad") && c.includes("soyad")));
    const hasTeklif = headerCells.findIndex((c) => c.includes("teklif") || c.includes("tutar") || c.includes("bedel") || c.includes("fiyat"));

    if (hasFirma >= 0 && hasTeklif >= 0) {
      headerIdx = ri;
      firmaCol = hasFirma;
      teklifCol = hasTeklif;
      // Durum sütunlarını bul
      yasaklilikCol = headerCells.findIndex((c) => c.includes("yasaklı") || c.includes("yasaklılık"));
      teminatCol = headerCells.findIndex((c) => c.includes("teminat"));
      vergiCol = headerCells.findIndex((c) => c.includes("vergi"));
      sgkCol = headerCells.findIndex((c) => c.includes("sgk") || c.includes("sosyal güvenlik") || c.includes("sigorta"));
      break;
    }
  }

  // Başlık bulunamadıysa varsayılan sütun sırası kullan
  if (headerIdx === -1) {
    headerIdx = 0;
    // İlk satır başlık gibi görünüyorsa atla
    const firstRow = trLowerUtil(rows[0].join(" "));
    if (firstRow.includes("no") || firstRow.includes("sıra") || firstRow.includes("istekli")) {
      headerIdx = 0;
    }
    // Varsayılan: sıra | firma | teklif | yasaklılık | teminat | vergi | sgk
    const colCount = rows[0]?.length ?? 0;
    if (colCount >= 2) {
      firmaCol = colCount >= 3 ? 1 : 0; // İlk sütun sıra no ise 1, değilse 0
      teklifCol = firmaCol + 1;
      if (colCount >= 4) yasaklilikCol = teklifCol + 1;
      if (colCount >= 5) teminatCol = teklifCol + 2;
      if (colCount >= 6) vergiCol = teklifCol + 3;
      if (colCount >= 7) sgkCol = teklifCol + 4;
    }
  }

  // Debug: sütun eşleştirme sonuçları
  console.log("=== KATILIMCI TABLO DEBUG ===");
  console.log("Satır sayısı:", rows.length, "| Sütun sayısı:", rows[0]?.length);
  console.log("Başlık satırı:", headerIdx, "| Başlık hücreleri:", rows[headerIdx]?.join(" | "));
  console.log("Sütun eşleştirme → firma:", firmaCol, "teklif:", teklifCol, "yasaklılık:", yasaklilikCol, "teminat:", teminatCol, "vergi:", vergiCol, "sgk:", sgkCol);
  if (rows.length > headerIdx + 1) {
    console.log("İlk veri satırı hücreleri:", rows[headerIdx + 1]?.join(" | "));
  }

  // Veri satırlarını oku
  for (let ri = headerIdx + 1; ri < rows.length; ri++) {
    const cells = rows[ri];
    if (cells.length < 2) continue;

    const firmaAdi = (cells[firmaCol] ?? "").trim();
    if (!firmaAdi || firmaAdi.length < 2) continue;
    // Sıra numarasıysa atla
    if (/^\d+$/.test(firmaAdi)) continue;
    // İhale bilgi satırlarını atla (yaklaşık maliyet, toplam vs.)
    // Türkçe İ/I sorunu: JS toLowerCase() Türkçe harfleri doğru çevirmez, trLower kullan
    const rowTextLower = cells.join(" ").replace(/İ/g, "i").replace(/I/g, "ı").replace(/Ü/g, "ü")
      .replace(/Ö/g, "ö").replace(/Ş/g, "ş").replace(/Ç/g, "ç").replace(/Ğ/g, "ğ").toLowerCase();
    if (rowTextLower.includes("yaklaşık maliyet") || rowTextLower.includes("yaklaşık bedel")
      || rowTextLower.includes("yaklasık maliyet") || rowTextLower.includes("yaklasik maliyet")) {
      continue;
    }
    if (rowTextLower.includes("toplam") || rowTextLower.includes("ihale komisyon")) continue;

    const teklif = parseTutar(cells[teklifCol] ?? "");
    if (teklif <= 0) continue;

    // Durum sütunlarını oku — sütun indeksi varsa kullan, yoksa tüm hücreleri tara
    let yasaklilik = "", teminat = "", vergiBorcu = "", sgkBorcu = "";

    if (yasaklilikCol >= 0 && yasaklilikCol < cells.length) yasaklilik = cells[yasaklilikCol] ?? "";
    if (teminatCol >= 0 && teminatCol < cells.length) teminat = cells[teminatCol] ?? "";
    if (vergiCol >= 0 && vergiCol < cells.length) vergiBorcu = cells[vergiCol] ?? "";
    if (sgkCol >= 0 && sgkCol < cells.length) sgkBorcu = cells[sgkCol] ?? "";

    // Sütun indeksleri veri satırında yoksa (colspan/merged cells durumu)
    // Firma ve teklif dışındaki TÜM hücreleri tara
    if (!yasaklilik && !teminat && !vergiBorcu && !sgkBorcu && cells.length > 2) {
      for (let ci = 0; ci < cells.length; ci++) {
        if (ci === firmaCol || ci === teklifCol) continue;
        const cellLower = trLowerUtil(cells[ci]);
        if (cellLower.includes("yasaklı") && !yasaklilik) yasaklilik = cells[ci];
        else if (cellLower.includes("teminat") && !teminat) teminat = cells[ci];
        else if (cellLower.includes("vergi") && !vergiBorcu) vergiBorcu = cells[ci];
        else if ((cellLower.includes("sgk") || cellLower.includes("sigorta") || cellLower.includes("sosyal")) && !sgkBorcu) sgkBorcu = cells[ci];
        else if (isOlumsuz(cells[ci])) {
          // Hangi sütun olduğu belli değilse genel kontrol
          if (!vergiBorcu && cellLower.includes("borcu")) vergiBorcu = cells[ci];
        }
      }
    }

    const gecersizNedeni = belirleGecersizlik(yasaklilik, teminat);
    const uyarilar = belirleUyarilar(vergiBorcu, sgkBorcu);

    katilimcilar.push({
      firmaAdi: firmaAdi.replace(/^\d+[\.\)\-\s]+/, "").trim(),
      teklif,
      yasaklilik,
      teminat,
      vergiBorcu,
      sgkBorcu,
      gecersizNedeni,
      uyarilar,
    });
  }

  return { katilimcilar, yaklasikMaliyet };
}

// MULTI-GRUP parser: Bir ihale içinde birden fazla "alt grup" (alt iş) varsa
// her birinin kendi YAKLAŞIK MALİYET satırı ve katılımcı listesi olur.
// Tablo yapısı:
//   - Grup başlık satırı: tek hücrede uppercase metin (örn. "MODÜLER YÖNLENDİRME...")
//   - Bidder satırları: firma + teklif tutarı + durum sütunları
//   - YM satırı: "YAKLAŞIK MALİYET" + tutar
// Her grup: { baslik, ym, katilimcilar }
type ParsedGrup = { baslik: string; yaklasikMaliyet: number; katilimcilar: ParsedKatilimci[] };
function parseKatilimciTablosuMultiGrup(rows: string[][]): ParsedGrup[] {
  const gruplar: ParsedGrup[] = [];
  if (rows.length < 2) return gruplar;

  // Sütunları belirle (tek-grup parser'la aynı mantık)
  let headerIdx = -1;
  let firmaCol = -1, teklifCol = -1, yasaklilikCol = -1, teminatCol = -1, vergiCol = -1, sgkCol = -1;
  for (let ri = 0; ri < Math.min(rows.length, 3); ri++) {
    const headerCells = rows[ri].map((c) => trLowerUtil(c));
    const hasFirma = headerCells.findIndex((c) => c.includes("istekli") || c.includes("firma") || (c.includes("ad") && c.includes("soyad")));
    const hasTeklif = headerCells.findIndex((c) => c.includes("teklif") || c.includes("tutar") || c.includes("bedel") || c.includes("fiyat"));
    if (hasFirma >= 0 && hasTeklif >= 0) {
      headerIdx = ri;
      firmaCol = hasFirma;
      teklifCol = hasTeklif;
      yasaklilikCol = headerCells.findIndex((c) => c.includes("yasaklı"));
      teminatCol = headerCells.findIndex((c) => c.includes("teminat"));
      vergiCol = headerCells.findIndex((c) => c.includes("vergi"));
      sgkCol = headerCells.findIndex((c) => c.includes("sgk") || c.includes("sosyal güvenlik") || c.includes("sigorta"));
      break;
    }
  }
  if (headerIdx === -1) return gruplar;

  let aktifGrup: ParsedGrup | null = null;
  for (let ri = headerIdx + 1; ri < rows.length; ri++) {
    const cells = rows[ri];
    if (!cells || cells.length === 0) continue;
    const allText = cells.join(" ").trim();
    if (!allText) continue;

    const lowerText = trLowerUtil(allText);
    const isYmRow = lowerText.includes("yaklaşık maliyet") || lowerText.includes("yaklasık maliyet") || lowerText.includes("yaklasik maliyet");

    // YAKLAŞIK MALİYET satırı → aktif grubun YM'sini ayarla
    if (isYmRow) {
      const ymTutar = parseTutar(allText);
      if (aktifGrup && ymTutar > 0) aktifGrup.yaklasikMaliyet = ymTutar;
      continue;
    }

    // Grup (kısım) başlığı satırı tespiti:
    // - Tek hücrede metin var (diğerleri boş)
    // - Tutar yok
    // - Tarih yok
    // - BÜYÜK HARFLE yazılmış YA DA satırın tamamını kaplayan tek hücre
    const doluHucreSayisi = cells.filter((c) => c && c.trim()).length;
    const teklifTutar = parseTutar(cells[teklifCol] ?? "");
    const tarihRx = /\d{1,2}[.\/-]\d{1,2}[.\/-]\d{4}/;
    const hasDate = tarihRx.test(allText);
    const grupBaslik = cells[firmaCol]?.trim() ?? "";
    const isUppercase = grupBaslik.length > 5 && grupBaslik === grupBaslik.toLocaleUpperCase("tr-TR");

    // KISIM BAŞLIĞI. İki biçim de kabul edilir:
    //   a) BÜYÜK HARFLE yazılmış başlık (eski tutanaklar)
    //   b) Satırın tamamını kaplayan TEK hücre — EKAP tutanağında kısım adları
    //      "Tokat Ağız Ve Diş Sağlığı Merkezi Hastane Dönüşüm Ve Onarım İşi" gibi
    //      Başlık Biçiminde geliyor. 10.12.2026'ya kadar yalnız uppercase arandığı
    //      için 3 kısımlı 2026/2267290 nolu ihale TEK ihale sanıldı: üç kısmın
    //      teklifleri tek listede toplandı, sınır değer ortak YM ile hesaplandı.
    const tekHucreSatiri = doluHucreSayisi === 1;
    if (doluHucreSayisi <= 2 && teklifTutar === 0 && !hasDate
      && grupBaslik.length > 5 && grupBaslik.length <= 200
      && (isUppercase || tekHucreSatiri)) {
      aktifGrup = { baslik: grupBaslik, yaklasikMaliyet: 0, katilimcilar: [] };
      gruplar.push(aktifGrup);
      continue;
    }

    // Normal bidder satırı
    if (teklifTutar > 0 && grupBaslik.length >= 3 && !/^\d+$/.test(grupBaslik)) {
      // Henüz hiç grup yoksa, ilk grup default başlıkla aç
      if (!aktifGrup) {
        aktifGrup = { baslik: "", yaklasikMaliyet: 0, katilimcilar: [] };
        gruplar.push(aktifGrup);
      }
      const yasaklilik = yasaklilikCol >= 0 ? (cells[yasaklilikCol] ?? "") : "";
      const teminat = teminatCol >= 0 ? (cells[teminatCol] ?? "") : "";
      const vergiBorcu = vergiCol >= 0 ? (cells[vergiCol] ?? "") : "";
      const sgkBorcu = sgkCol >= 0 ? (cells[sgkCol] ?? "") : "";
      aktifGrup.katilimcilar.push({
        firmaAdi: grupBaslik.replace(/^\d+[\.\)\-\s]+/, "").trim(),
        teklif: teklifTutar,
        yasaklilik, teminat, vergiBorcu, sgkBorcu,
        gecersizNedeni: belirleGecersizlik(yasaklilik, teminat),
        uyarilar: belirleUyarilar(vergiBorcu, sgkBorcu),
      });
    }
  }

  // En az 2 gerçek grup (her birinde başlık + ≥1 katılımcı) varsa multi-grup say
  return gruplar.filter((g) => g.katilimcilar.length > 0);
}

async function parseDocx(file: File): Promise<ParsedData> {
  const mammoth = await import("mammoth");
  const arrayBuffer = await file.arrayBuffer();

  // Hem raw text (yedek) hem HTML (tablolar için) al
  const [textResult, htmlResult] = await Promise.all([
    mammoth.extractRawText({ arrayBuffer }),
    mammoth.convertToHtml({ arrayBuffer }),
  ]);
  const text = textResult.value;
  const html = htmlResult.value;

  // HTML'den tüm tabloları çıkar
  const tableRegex = /<table[^>]*>([\s\S]*?)<\/table>/gi;
  const tableMatches = [...html.matchAll(tableRegex)];
  const allTables = tableMatches.map((m) => extractTableRows(m[1]));

  let idareAdi = "", isAdi = "", ihaleKayitNo = "", ihaleTarihi = "", ihaleSaati = "", teklifAcmaTarihi = "";
  let yaklasikMaliyet = 0;
  let katilimcilar: ParsedKatilimci[] = [];

  // Multi-grup denemesi (≥2 alt grup varsa dolu döner)
  let altGruplarTespit: ParsedGrup[] | undefined;

  if (allTables.length >= 2) {
    // İlk tablo: İhale bilgileri
    const bilgi = parseIhaleBilgiTablosu(allTables[0]);
    idareAdi = bilgi.idareAdi;
    isAdi = bilgi.isAdi;
    ihaleKayitNo = bilgi.ihaleKayitNo;
    ihaleTarihi = bilgi.ihaleTarihi;
    ihaleSaati = bilgi.ihaleSaati;
    teklifAcmaTarihi = bilgi.teklifAcmaTarihi;
    yaklasikMaliyet = bilgi.yaklasikMaliyet;

    // Multi-grup parser çalıştır → ≥2 grup varsa altGruplarTespit dolar
    const muhtemelGruplar = parseKatilimciTablosuMultiGrup(allTables[1]);
    if (muhtemelGruplar.length >= 2) {
      altGruplarTespit = muhtemelGruplar;
    }

    // İkinci tablo: Katılımcılar (en alttaki yaklaşık maliyet satırı ayrı çekilir)
    const parsed2 = parseKatilimciTablosu(allTables[1]);
    katilimcilar = parsed2.katilimcilar;
    // Katılımcı tablosundaki yaklaşık maliyet, bilgi tablosundan gelemediyse kullan
    if (!yaklasikMaliyet && parsed2.yaklasikMaliyet > 0) yaklasikMaliyet = parsed2.yaklasikMaliyet;
    // Bilgi tablosu yaklaşık maliyeti yoksa katılımcı tablosundakini al
    if (yaklasikMaliyet === 0 && parsed2.yaklasikMaliyet > 0) yaklasikMaliyet = parsed2.yaklasikMaliyet;

    // İkinci tabloda bulunamadıysa sonraki tabloları dene
    if (katilimcilar.length === 0) {
      for (let ti = 2; ti < allTables.length; ti++) {
        const parsedN = parseKatilimciTablosu(allTables[ti]);
        katilimcilar = parsedN.katilimcilar;
        if (!yaklasikMaliyet && parsedN.yaklasikMaliyet > 0) yaklasikMaliyet = parsedN.yaklasikMaliyet;
        if (katilimcilar.length > 0) break;
      }
    }
  } else if (allTables.length === 1) {
    // Tek tablo varsa: katılımcı tablosu olarak dene
    const parsed1 = parseKatilimciTablosu(allTables[0]);
    katilimcilar = parsed1.katilimcilar;
    if (parsed1.yaklasikMaliyet > 0) yaklasikMaliyet = parsed1.yaklasikMaliyet;
  }

  // Tablolardan ihale bilgileri gelemediyse raw text'ten dene
  if (!idareAdi) {
    const m = text.match(/(?:İdare(?:\s*(?:Adı|ad[ıi]))?|İhaleyi\s*Yapan\s*İdare)\s*[:\-]?\s*(.+)/i);
    idareAdi = (m?.[1]?.trim().split("\n")[0] ?? "").replace(/^[:\s]+/, "");
  }
  if (!isAdi) {
    const m = text.match(/(?:İhale\s*Konusu|İşin\s*Adı)\s*[:\-]?\s*(.+)/i);
    isAdi = (m?.[1]?.trim().split("\n")[0] ?? "").replace(/^[:\s]+/, "");
  }
  if (!ihaleKayitNo) {
    const m = text.match(/(?:İKN|İhale\s*Kayıt\s*(?:No|Numarası))\s*[:\-]?\s*([\d\/\-\s]+)/i);
    ihaleKayitNo = m?.[1]?.trim() ?? "";
  }
  if (!ihaleTarihi) {
    const m = text.match(/İhale\s*Tarihi\s*[:\-]?\s*([\d\.\/\-]+)/i);
    if (m?.[1]) {
      const parts = m[1].split(/[\.\/\-]/);
      if (parts.length === 3) {
        const [g, a, y] = parts;
        ihaleTarihi = `${y.length === 4 ? y : "20" + y}-${a.padStart(2, "0")}-${g.padStart(2, "0")}`;
      }
    }
  }
  if (!yaklasikMaliyet) {
    const m = text.match(/Yaklaşık\s*Maliyet\s*[:\-]?\s*([\d\.\s,]+)/i);
    if (m?.[1]) {
      yaklasikMaliyet = parseFloat(m[1].replace(/\s/g, "").replace(/\./g, "").replace(",", ".")) || 0;
    }
  }

  // Hiçbir tablodan katılımcı bulunamadıysa raw text fallback
  if (katilimcilar.length === 0) {
    const tutarRx = /(\d{1,3}(?:\.\d{3})*(?:,\d{1,2}))/g;
    for (const line of text.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const matches = [...trimmed.matchAll(tutarRx)];
      if (matches.length > 0) {
        const last = matches[matches.length - 1][1];
        const val = parseFloat(last.replace(/\./g, "").replace(",", "."));
        if (val >= 10000 && val <= 100000000000) {
          const idx = trimmed.lastIndexOf(last);
          const fa = trimmed.substring(0, idx).replace(/^\d+[\.\)\-\s]+/, "").replace(/[\-\|\t:]+$/, "").trim();
          if (fa.length >= 3) {
            katilimcilar.push({
              firmaAdi: fa, teklif: val,
              uyarilar: [], yasaklilik: "", teminat: "", vergiBorcu: "", sgkBorcu: "",
              gecersizNedeni: checkGecersizlik(trimmed),
            });
          }
        }
      }
    }
  }

  return { idareAdi, isAdi, ihaleTarihi, ihaleSaati, teklifAcmaTarihi, ihaleKayitNo, yaklasikMaliyet, katilimcilar, altGruplar: altGruplarTespit };
}

// İş Grubu tipi
type IsGrubu = { id: string; deger: string; kisa_ad: string | null; sira: number; aktif: boolean };

// PDF önizleme gövdesi — pdf.js ile HER SAYFA ayrı canvas'a çizilir (gömülü <iframe> mobil
// WebKit'te yalnız İLK sayfayı gösteriyordu). Canvas'lar kapsayıcı GENİŞLİĞİNE ölçeklenir
// (width:100%) → yatay kaydırma çıkmaz; sayfalar alt alta dikey kaydırılır.
function PdfOnizlemeSayfalar({ data }: { data: ArrayBuffer }) {
  const kapRef = useRef<HTMLDivElement>(null);
  const [durum, setDurum] = useState<"yukleniyor" | "hata" | "hazir">("yukleniyor");
  useEffect(() => {
    let iptal = false;
    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
        // wasmUrl ŞART: pdf.js 6'da JBIG2 / JPEG2000 çözücüleri WebAssembly'de.
        // Verilmezse taranmış belge (çok işlevli yazıcı çıktısı) BOŞ BEYAZ çiziliyor,
        // konsolda uyarı kalıyor. Dosyalar public/pdfjs/wasm altında.
        // pdf.js buffer'ı devralıp boşaltıyor (transfer) → KOPYA ver (strict-mode/yeniden açılış bozulmasın)
        const doc = await pdfjs.getDocument({
          data: new Uint8Array(data.slice(0)),
          wasmUrl: "/pdfjs/wasm/",
        }).promise;
        if (iptal) return;
        const kap = kapRef.current;
        if (!kap) return;
        kap.innerHTML = "";
        const genislik = Math.max(1, kap.clientWidth || window.innerWidth - 16);
        const dpr = Math.min(3, window.devicePixelRatio || 1); // netlik için cihaz pikseline çiz
        for (let i = 1; i <= doc.numPages; i++) {
          const sayfa = await doc.getPage(i);
          const v1 = sayfa.getViewport({ scale: 1 });
          const vp = sayfa.getViewport({ scale: (genislik / v1.width) * dpr });
          const canvas = document.createElement("canvas");
          canvas.width = Math.floor(vp.width);
          canvas.height = Math.floor(vp.height);
          canvas.style.cssText = "width:100%;height:auto;display:block;background:#fff;border-radius:4px;margin-bottom:8px;box-shadow:0 1px 4px rgba(0,0,0,.25)";
          await sayfa.render({ canvas, viewport: vp }).promise;
          if (iptal) return;
          kap.appendChild(canvas);
        }
        if (!iptal) setDurum("hazir");
      } catch (err) {
        console.error("PDF önizleme render hatası:", err);
        if (!iptal) setDurum("hata");
      }
    })();
    return () => { iptal = true; };
  }, [data]);
  return (
    <div className="flex-1 overflow-y-auto overscroll-contain p-2" style={{ touchAction: "pan-y" }}>
      {durum === "yukleniyor" && <p className="text-center text-white/90 text-sm py-6">PDF hazırlanıyor…</p>}
      {durum === "hata" && <p className="text-center text-white/90 text-sm py-6">Önizleme oluşturulamadı — üstteki İndir düğmesini kullanın.</p>}
      <div ref={kapRef} className="max-w-3xl mx-auto" />
    </div>
  );
}

// useSearchParams() Suspense gerektirir — wrap edip içerideki component'i çağırıyoruz.
export default function IhalePage() {
  return (
    <Suspense fallback={<div className="text-center py-16 text-gray-500">Yükleniyor...</div>}>
      <IhalePageContent />
    </Suspense>
  );
}

function IhalePageContent() {
  const { kullanici, isYonetici, hasPermission } = useAuth();
  const yEkle = hasPermission("ihale", "ekle");
  const yDuzenle = hasPermission("ihale", "duzenle");
  const ySil = hasPermission("ihale", "sil");

  // Bildirimden gelen deep link parametrelerini takip
  // (?ihale=<id>&pdf=1 → o ihaleyi yükleyip PDF'i otomatik aç)
  const searchParams = useSearchParams();
  const otoYukleRef = useRef<string>("");
  const otoPdfRef = useRef<string>("");
  // Bildirimden gelişte PDF, uygulama İÇİNDE tam ekran önizlenir (indirme/gezinme YOK) —
  // mobilde harici PDF görüntüleyici kapatılınca boş ekran kalıyordu; modalda ✕ → ihale sayfası altında.
  // İçerik ArrayBuffer olarak tutulur; pdf.js sayfaları canvas'a çizer (iframe WebKit'te tek sayfa gösteriyordu).
  const [pdfOnizleme, setPdfOnizleme] = useState<{ data: ArrayBuffer; ad: string } | null>(null);

  const [loading, setLoading] = useState(true);
  const [firmalar, setFirmalar] = useState<Firma[]>([]);
  const [isGruplari, setIsGruplari] = useState<IsGrubu[]>([]);
  const [gecmisIhaleler, setGecmisIhaleler] = useState<Ihale[]>([]);
  /** SATIR İŞLEMLERİ TELEFONDA MENÜDEN — İşlem sütunu 768 px altında çizilmiyor,
   *  satıra basılı tutunca aynı işlemler menüden geliyor (28.12.2026, site geneli
   *  karar). Bilgisayarda düğmeler yerinde kaldığı için sağ tık BAĞLANMAZ. */
  const [satirMenu, setSatirMenu] = useState<{ i: Ihale; x: number; y: number } | null>(null);
  const uzunBasma = useUzunBasma();

  // Ana sekme
  const [aktifTab, setAktifTab] = useOturumFiltresi<"hesaplama" | "gecmis">("ihale:tab", "hesaplama");

  // Hesaplama state
  const [seciliIsGrubu, setSeciliIsGrubu] = useState("");
  const [nKatsayisi, setNKatsayisi] = useState("1,00");
  const [dosya, setDosya] = useState<File | null>(null);
  const [analyzing, setAnalyzing] = useState(false);

  // Analiz sonucu
  const [currentIhaleId, setCurrentIhaleId] = useState<string | null>(null);
  // Mevcut kaydın orijinal mi düzenlenmiş mi olduğunu takip eder.
  // true → orijinal (düzenleme yapılırsa YENİ kayıt oluşur)
  // false → düzenlenmiş veya boş (aynı kayıt üzerine yazılır)
  const [currentIhaleIsOriginal, setCurrentIhaleIsOriginal] = useState<boolean>(false);
  const [idareAdi, setIdareAdi] = useState("");
  const [isAdi, setIsAdi] = useState("");
  const [ihaleKayitNo, setIhaleKayitNo] = useState("");
  const [ihaleTarihi, setIhaleTarihi] = useState("");
  const [ihaleSaati, setIhaleSaati] = useState("");
  const [teklifAcmaTarihi, setTeklifAcmaTarihi] = useState("");
  const [yaklasikMaliyet, setYaklasikMaliyet] = useState("");
  const [katilimcilar, setKatilimcilar] = useState<{
    firmaAdi: string;
    teklif: number;
    durum: "gecerli" | "gecersiz" | "sinir_alti";
    gecersizNedeni: string | null;
    uyarilar: string[];
    yasaklilik: string;
    teminat: string;
    vergiBorcu: string;
    sgkBorcu: string;
    isOwn: boolean;
    isManual: boolean;
    isEdited: boolean;
    eskiTutar: number | null;
  }[]>([]);
  const [hasManualEdits, setHasManualEdits] = useState(false);
  const [analizYapildi, setAnalizYapildi] = useState(false);

  // İnline edit
  const [editIdx, setEditIdx] = useState<number | null>(null);
  const [editTutar, setEditTutar] = useState("");

  // Yeni katılımcı dialog
  const [yeniKatOpen, setYeniKatOpen] = useState(false);
  const [yeniKatFirma, setYeniKatFirma] = useState("");
  const [yeniKatTutar, setYeniKatTutar] = useState("");

  // İş grubu dialog
  const [igDialogOpen, setIgDialogOpen] = useState(false);
  const [igEditId, setIgEditId] = useState<string | null>(null);
  const [igAd, setIgAd] = useState("");
  const [igN, setIgN] = useState("1,00");
  const [igSilOnay, setIgSilOnay] = useState<string | null>(null);

  // Geçmiş filtre
  const [gecmisArama, setGecmisArama] = useOturumFiltresi("ihale:arama", "");
  // Çoklu iş grubu seçimi — boşken filtre yok, dolduğunda sadece seçilenler gösterilir
  const [isGrubuFiltre, setIsGrubuFiltre] = useState<Set<string>>(new Set());
  const [hesapDetayAcik, setHesapDetayAcik] = useState(false);

  // Silme onayı
  const [silOnay, setSilOnay] = useState<string | null>(null);

  // Geçmiş tablo inline edit (İhale Tarihi, Hesaplanan YM)
  const [gecmisEditId, setGecmisEditId] = useState<string | null>(null);
  const [gecmisEditField, setGecmisEditField] = useState<"ihale_tarihi" | "hesaplanan_ym" | null>(null);
  const [gecmisEditValue, setGecmisEditValue] = useState("");

  // Geçmiş tablo çoklu sıralama (Shift+tıklama → ek sütun ekler)
  type SortField = "created_at" | "ihale_tarihi" | "ihale_kayit_no" | "idare_adi" | "is_adi"
    | "hesaplanan_yaklasik_maliyet" | "yaklasik_maliyet" | "muhtemel_kazanan_tutar"
    | "katilimci_sayisi" | "muhtemel_kazanan";
  type SortItem = { field: SortField; dir: "asc" | "desc" };
  const [sortConfig, setSortConfig] = useOturumFiltresi<SortItem[]>("ihale:sort", []);

  function toggleSort(field: SortField, shiftKey: boolean) {
    setSortConfig((prev) => {
      const idx = prev.findIndex((s) => s.field === field);
      if (idx >= 0) {
        const cur = prev[idx];
        // asc → desc → kaldır (shift yoksa diğer sortları temizle)
        if (cur.dir === "asc") {
          const next = [...prev];
          next[idx] = { ...cur, dir: "desc" };
          return shiftKey ? next : [next[idx]];
        }
        // desc → kaldır
        const filtered = prev.filter((_, i) => i !== idx);
        return shiftKey ? filtered : [];
      }
      const newItem: SortItem = { field, dir: "asc" };
      return shiftKey ? [...prev, newItem] : [newItem];
    });
  }

  // Veri yükleme
  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [fData, tData, iData] = await Promise.all([
        getFirmalar().catch(() => []),
        getTumTanimlamalar().catch(() => []),
        getIhaleler().catch(() => []),
      ]);
      setFirmalar(fData as Firma[]);
      // İş grupları ARTIK "is_tanimlari" listesinden gelir — İş Deneyim Belgesi ile ORTAK liste.
      // (Önce "ihale_is_grubu" diye ayrı bir liste vardı; iki listede aynı grup farklı adlarla
      //  tutulunca kayıtlar eşleşmiyordu. Tek listeye indirildi.)
      const igList = (tData as { id: string; kategori: string; deger: string; kisa_ad: string | null; sira: number; aktif: boolean }[])
        .filter((t) => t.kategori === "is_tanimlari")
        .map((t) => ({ id: t.id, deger: t.deger, kisa_ad: t.kisa_ad, sira: t.sira, aktif: t.aktif }));
      setIsGruplari(igList);
      setGecmisIhaleler(iData);
    } catch (err) {
      console.error(err);
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("does not exist") || msg.includes("relation")) {
        toast.error("ihale tablosu Supabase'de yok. SQL'i çalıştırmanız gerekiyor.", { duration: toastSuresi() });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadAll(); }, [loadAll]);

  // Bildirimden gelen deep link: ?ihale=<id>&pdf=1
  // Geçmiş ihaleler yüklendikten sonra ilgili kaydı forma yükle.
  useEffect(() => {
    const urlIhaleId = searchParams.get("ihale");
    if (!urlIhaleId || gecmisIhaleler.length === 0) return;
    if (otoYukleRef.current === urlIhaleId) return;
    const target = gecmisIhaleler.find((i) => i.id === urlIhaleId);
    if (!target) return;
    otoYukleRef.current = urlIhaleId;
    gecmisYukle(target).catch((err) => console.error("Deep link yükleme:", err));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, gecmisIhaleler]);

  // Düzenleme yapıldığında otomatik kaydet (debounce 1.5s)
  useEffect(() => {
    if (!hasManualEdits || !analizYapildi) return;
    const timer = setTimeout(() => {
      autoSave(null, katilimcilar).catch((err) => console.error("Otomatik kayıt hatası:", err));
    }, 1500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasManualEdits, idareAdi, isAdi, ihaleKayitNo, ihaleTarihi, yaklasikMaliyet, seciliIsGrubu, nKatsayisi, katilimcilar]);

  // Firmalar listesi async yüklendiğinde mevcut katilimcilarda isOwn'u yeniden hesapla.
  // Aksi halde firmalar gelmeden önce hesaplanan isOwn=false olarak kalıyor → renklenme yok.
  useEffect(() => {
    if (firmalar.length === 0) return;
    setKatilimcilar((prev) => {
      if (prev.length === 0) return prev;
      let degisti = false;
      const yeni = prev.map((k) => {
        const yeniIsOwn = isOwnCompany(k.firmaAdi, firmalar);
        if (yeniIsOwn !== k.isOwn) degisti = true;
        return yeniIsOwn === k.isOwn ? k : { ...k, isOwn: yeniIsOwn };
      });
      return degisti ? yeni : prev;
    });
  }, [firmalar]);

  // Hesap sonucu (otomatik yeniden hesapla)
  const ym = parseParaInput(yaklasikMaliyet);
  const nVal = parseFloat(nKatsayisi.replace(",", ".")) || 1;

  const hesap = useMemo(() => {
    const gecerliTeklifler = katilimcilar
      .filter((k) => k.durum === "gecerli")
      .map((k) => k.teklif);
    const sonuc = hesaplaSinirDeger(gecerliTeklifler, ym, nVal);
    // Debug: konsola detaylı bilgi yaz
    if (sonuc) {
      const ort1 = ym * 0.40;
      const ort2 = ym * 1.20;
      const aralikta = gecerliTeklifler.filter((t) => t >= ort1 && t <= ort2);
      console.log("=== SINIR DEĞER DEBUG ===");
      console.log("Toplam geçerli teklif:", gecerliTeklifler.length);
      console.log("YM:", ym, "| Ort1 (40%):", ort1, "| Ort2 (120%):", ort2);
      console.log("[40%-120%] aralığındaki teklifler (" + aralikta.length + "):", aralikta.sort((a, b) => a - b).map((t) => t.toLocaleString("tr-TR")));
      console.log("T1:", sonuc.t1, "| σ:", sonuc.standartSapma, "| T2:", sonuc.t2);
      console.log("SapmaAlt:", sonuc.stdSapmaAlt, "| SapmaÜst:", sonuc.stdSapmaUst);
      console.log("C:", sonuc.c, "| K:", sonuc.k, "| SD:", sonuc.sinirDeger);
    }
    return sonuc;
  }, [katilimcilar, ym, nVal]);

  // Sınır altı otomatik işaretle + sırala (immutable)
  const siraliKatilimcilar = useMemo(() => {
    const sorted = [...katilimcilar]
      .map((k) => ({ ...k })) // deep copy — orijinal state'i mutate etme
      .sort((a, b) => a.teklif - b.teklif);
    if (hesap) {
      for (const k of sorted) {
        if (k.durum === "gecerli" && k.teklif < hesap.sinirDeger) {
          k.durum = "sinir_alti";
        } else if (k.durum === "sinir_alti" && k.teklif >= hesap.sinirDeger) {
          k.durum = "gecerli";
        }
      }
    }
    return sorted;
  }, [katilimcilar, hesap]);

  // Muhtemel kazanan: sınır değerin hemen üstündeki geçerli teklif
  const muhtemelKazanan = useMemo(() => {
    if (!hesap) return null;
    const gecerliler = siraliKatilimcilar.filter((k) => k.durum === "gecerli" && k.teklif >= hesap.sinirDeger);
    return gecerliler.length > 0 ? gecerliler[0] : null;
  }, [hesap, siraliKatilimcilar]);

  // Tenzilat hesapla
  function tenzilat(teklif: number): number {
    if (ym <= 0) return 0;
    return round2(((ym - teklif) / ym) * 100);
  }

  // Auto-PDF: bildirimden geldiyse (?ihale=<id>&pdf=1), yükleme tamamlanıp hesap hazır olunca PDF üret
  useEffect(() => {
    const urlIhaleId = searchParams.get("ihale");
    const pdfFlag = searchParams.get("pdf");
    if (pdfFlag !== "1" || !urlIhaleId) return;
    if (currentIhaleId !== urlIhaleId) return;
    if (!analizYapildi || !hesap) return;
    if (otoPdfRef.current === urlIhaleId) return;
    otoPdfRef.current = urlIhaleId;
    // pdf=1 bayrağını URL'den HEMEN düş: sayfa yenilenince PDF her defasında yeniden inmesin
    // (ref sayfa yenilenince sıfırlanıyor; kalıcı koruma URL temizliği). ?ihale=<id> kalır —
    // yenilemede aynı ihale forma yüklenmeye devam eder, yalnız indirme tekrarlanmaz.
    try {
      const u = new URL(window.location.href);
      u.searchParams.delete("pdf");
      window.history.replaceState(null, "", u.toString());
    } catch { /* URL temizlenemezse eski davranış */ }
    // PDF'i uygulama İÇİNDE tam ekran AÇ (indirme/harici görüntüleyici değil): masaüstünde ve
    // mobilde aynı — ✕ ile kapatınca ihale sınır değer sayfası altında hazır durur (gezinme
    // olmadığı için mobildeki "boş ekran" durumu imkânsız). Bir tick bekle ki UI render bitsin.
    setTimeout(() => {
      try { exportPDF("onizleme"); } catch (err) { console.error("Auto PDF hatası:", err); }
    }, 300);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, currentIhaleId, analizYapildi, hesap]);

  // İş grubu seçilince N otomatik dol
  function isGrubuSec(val: string) {
    setSeciliIsGrubu(val);
    const ig = isGruplari.find((g) => g.deger === val);
    if (ig?.kisa_ad) {
      setNKatsayisi(ig.kisa_ad.replace(".", ","));
    }
  }

  // Dosya analiz et
  async function analizEtWithFile(file: File) {
    if (!file) return;
    setAnalyzing(true);
    try {
      const parsed = await parseDocx(file);

      // KISMİ TEKLİFLİ TUTANAK: aynı İhale Kayıt Numarası altında ≥2 kısım var.
      // Her kısmın KENDİ yaklaşık maliyeti, KENDİ istekli listesi ve KENDİ sınır
      // değeri olur; hepsi tek kayıtta toplanırsa hesap anlamsız çıkar.
      // Bu yüzden her kısım ayrı ihale kaydı olur.
      //
      // Hangi kısımlar kaydedilir? Yalnız TEKLİF VERDİĞİMİZ kısımlar — geçmiş
      // listesinde aynı İKN, girdiğimiz kısım sayısı kadar satır görünür.
      // Hiçbir kısımda kendi firmamız görünmüyorsa (ör. takip için yüklenen
      // tutanak) ayıklama yapılmaz, bütün kısımlar kaydedilir.
      if (parsed.altGruplar && parsed.altGruplar.length >= 2) {
        const toplamKisim = parsed.altGruplar.length;
        const tumKisimlar = parsed.altGruplar.map((g, i) => ({ g, no: i + 1 }));
        const bizimKisimlar = tumKisimlar.filter(({ g }) =>
          g.katilimcilar.some((k) => isOwnCompany(k.firmaAdi, firmalar)),
        );
        const kaydedilecek = bizimKisimlar.length > 0 ? bizimKisimlar : tumKisimlar;
        const kisimAdiVer = (g: { baslik: string }, no: number) =>
          g.baslik || `${parsed.isAdi || "İhale"} - ${no}. Kısım`;

        let basariliKayit = 0;
        const basarisizlar: string[] = [];
        for (const { g, no } of kaydedilecek) {
          const grupKat = g.katilimcilar.map((k) => ({
            firmaAdi: kisaltFirmaAdi(k.firmaAdi),
            teklif: k.teklif,
            durum: k.gecersizNedeni ? "gecersiz" as const : "gecerli" as const,
            gecersizNedeni: k.gecersizNedeni,
            uyarilar: k.uyarilar,
            yasaklilik: k.yasaklilik,
            teminat: k.teminat,
            vergiBorcu: k.vergiBorcu,
            sgkBorcu: k.sgkBorcu,
            isOwn: isOwnCompany(k.firmaAdi, firmalar),
            isManual: false,
            isEdited: false,
            eskiTutar: null,
          }));
          // Her kısım için ayrı parsed objesi: idare ve İKN aynı, iş adı kısmın
          // kendi adı, yaklaşık maliyet kısmın kendi YM'si.
          const grupParsed: ParsedData = {
            ...parsed,
            isAdi: kisimAdiVer(g, no),
            yaklasikMaliyet: g.yaklasikMaliyet,
            katilimcilar: g.katilimcilar,
            altGruplar: undefined, // alt-kayıt değil, normal ihale gibi sakla
            kisimNo: no,
            kisimToplam: toplamKisim,
          };
          // Doğrudan kaydet (mevcut state'i bozmadan) — her kısım yeni kayıt
          const ok = await autoSave(grupParsed, grupKat, true);
          if (ok) basariliKayit++;
          else basarisizlar.push(`${no}. Kısım`);
        }
        // Kaydedilen son kısmı ekrana yükle (kullanıcı bir tanesini görsün,
        // geçmiş listesinde hepsi ayrı satır olur)
        const son = kaydedilecek[kaydedilecek.length - 1];
        const sonGrup = son.g;
        setIdareAdi(parsed.idareAdi);
        setIsAdi(kisimAdiVer(sonGrup, son.no));
        setIhaleKayitNo(parsed.ihaleKayitNo);
        setIhaleTarihi(parsed.ihaleTarihi);
        setIhaleSaati(parsed.ihaleSaati);
        setTeklifAcmaTarihi(parsed.teklifAcmaTarihi);
        setYaklasikMaliyet(formatParaInput(sonGrup.yaklasikMaliyet.toFixed(2).replace(".", ",")));
        setKatilimcilar(sonGrup.katilimcilar.map((k) => ({
          firmaAdi: kisaltFirmaAdi(k.firmaAdi),
          teklif: k.teklif,
          durum: k.gecersizNedeni ? "gecersiz" as const : "gecerli" as const,
          gecersizNedeni: k.gecersizNedeni,
          uyarilar: k.uyarilar,
          yasaklilik: k.yasaklilik,
          teminat: k.teminat,
          vergiBorcu: k.vergiBorcu,
          sgkBorcu: k.sgkBorcu,
          isOwn: isOwnCompany(k.firmaAdi, firmalar),
          isManual: false, isEdited: false, eskiTutar: null,
        })));
        setHasManualEdits(false);
        setAnalizYapildi(true);
        setCurrentIhaleId(null);
        setCurrentIhaleIsOriginal(true);
        const atlanan = toplamKisim - kaydedilecek.length;
        const ozet = bizimKisimlar.length > 0
          ? `Kısmi teklif: ${toplamKisim} kısım bulundu, teklif verdiğimiz ${kaydedilecek.length} kısmın ${basariliKayit} tanesi ayrı ihale olarak kaydedildi${atlanan > 0 ? ` (teklif vermediğimiz ${atlanan} kısım atlandı)` : ""}.`
          : `Kısmi teklif: ${toplamKisim} kısım bulundu, hiçbirinde kendi firmamız görünmedi; ${basariliKayit} kısım ayrı ihale olarak kaydedildi.`;
        if (basarisizlar.length > 0) {
          // SESSİZ HATA YOK: kaydedilemeyen kısım varsa kullanıcı bilsin, yoksa
          // geçmiş listesinde eksik kısım olduğunu fark etmesinin yolu yok.
          toast.error(
            `${ozet} ANCAK ${basarisizlar.join(", ")} kaydedilemedi — tutanağı tekrar yükleyin.`,
            { duration: toastSuresi() },
          );
        } else {
          toast.success(
            `${ozet} Her kısmı Geçmiş sekmesinden açıp kendi sınır değerini görebilirsin.`,
            { duration: toastSuresi() },
          );
        }
        // Geçmiş listesini yenile (yeni kayıtlar görünsün)
        try {
          const fresh = await getIhaleler();
          setGecmisIhaleler(fresh);
        } catch (err) {
          toast.error(`Geçmiş listesi yenilenemedi: ${err instanceof Error ? err.message : String(err)} — sayfayı yenileyin.`);
        }
        return;
      }

      // TEK GRUP (mevcut akış — bozulmadı)
      setIdareAdi(parsed.idareAdi);
      setIsAdi(parsed.isAdi);
      setIhaleKayitNo(parsed.ihaleKayitNo);
      setIhaleTarihi(parsed.ihaleTarihi);
      setIhaleSaati(parsed.ihaleSaati);
      setTeklifAcmaTarihi(parsed.teklifAcmaTarihi);
      if (parsed.yaklasikMaliyet > 0) {
        setYaklasikMaliyet(formatParaInput(parsed.yaklasikMaliyet.toFixed(2).replace(".", ",")));
      } else {
        setYaklasikMaliyet("");
      }

      const yeniKat = parsed.katilimcilar.map((k) => ({
        firmaAdi: kisaltFirmaAdi(k.firmaAdi),
        teklif: k.teklif,
        durum: k.gecersizNedeni ? "gecersiz" as const : "gecerli" as const,
        gecersizNedeni: k.gecersizNedeni,
        uyarilar: k.uyarilar,
        yasaklilik: k.yasaklilik,
        teminat: k.teminat,
        vergiBorcu: k.vergiBorcu,
        sgkBorcu: k.sgkBorcu,
        isOwn: isOwnCompany(k.firmaAdi, firmalar),
        isManual: false,
        isEdited: false,
        eskiTutar: null,
      }));
      setKatilimcilar(yeniKat);
      setHasManualEdits(false);
      setAnalizYapildi(true);
      setCurrentIhaleId(null);
      setCurrentIhaleIsOriginal(true); // Dosyadan okunan kayıt orijinaldir

      toast.success(`${yeniKat.length} firma bulundu.`);

      // Otomatik kaydet — yeni dosya = yeni kayıt (üzerine yazma yok)
      await autoSave(parsed, yeniKat, true);
    } catch (err) {
      console.error(err);
      toast.error(`Dosya okunamadı: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setAnalyzing(false);
    }
  }

  // Otomatik kaydet
  async function autoSave(
    parsed: ParsedData | null,
    kat: typeof katilimcilar,
    // forceNew=true: önceki ihale üzerine yazmaz, yeni satır oluşturur.
    // Yeni dosya yükleme akışında setCurrentIhaleId(null) henüz state'e yansımadığı
    // için autoSave eski ID'yi okuyup üzerine yazıyordu. Bu flag onu önler.
    forceNew = false,
  ): Promise<boolean> {
    try {
      // Yeni dosya yüklemesinde aynı İKN + iş_adı kombinasyonu zaten kayıtlıysa
      // tekrar kayıt yapma. (Multi-grup ihalelerde her alt grup farklı iş_adı'yla
      // kaydedildiği için aynı İKN'ye sahip birden çok kayıt olabilir.)
      if (forceNew && parsed?.ihaleKayitNo) {
        const yeniIsAdi = parsed.isAdi || null;
        const mevcut = gecmisIhaleler.find(
          (g) => g.ihale_kayit_no === parsed.ihaleKayitNo && (g.is_adi ?? null) === yeniIsAdi
        );
        if (mevcut) {
          toast.error(
            `Bu ihale zaten kayıtlı (İKN: ${mevcut.ihale_kayit_no}). Düzenlemek için Geçmiş İhaleler sekmesinden açın.`,
            { duration: toastSuresi() }
          );
          return false;
        }
      }
      const ymVal = parsed ? parsed.yaklasikMaliyet : parseParaInput(yaklasikMaliyet);
      const gecerliTeklifler = kat.filter((k) => k.durum === "gecerli").map((k) => k.teklif);
      const h = hesaplaSinirDeger(gecerliTeklifler, ymVal, nVal);
      const mkInfo = (() => {
        if (!h) return { firma: null as string | null, tutar: null as number | null };
        const sorted = [...kat].sort((a, b) => a.teklif - b.teklif);
        const g = sorted.filter((k) => k.durum === "gecerli" && k.teklif >= h.sinirDeger);
        const ilk = g[0];
        return { firma: ilk?.firmaAdi ?? null, tutar: ilk?.teklif ?? null };
      })();

      const ihaleData = {
        idare_adi: parsed?.idareAdi ?? idareAdi,
        is_adi: (parsed?.isAdi ?? isAdi) || null,
        ihale_kayit_no: parsed?.ihaleKayitNo ?? ihaleKayitNo,
        ihale_tarihi: (parsed?.ihaleTarihi ?? ihaleTarihi) || null,
        ihale_saati: (parsed?.ihaleSaati ?? ihaleSaati) || null,
        yaklasik_maliyet: ymVal || null,
        // hesaplanan_yaklasik_maliyet alanı buradan yazılmaz — yalnızca geçmiş tablodan
        // inline edit ile güncellenir, otomatik save'in bu alanı sıfırlamasını önlemek için.
        is_grubu: seciliIsGrubu || null,
        n_katsayisi: nVal,
        sinir_deger: h?.sinirDeger ?? null,
        t1: h?.t1 ?? null,
        t2: h?.t2 ?? null,
        c_degeri: h?.c ?? null,
        k_degeri: h?.k ?? null,
        standart_sapma: h?.standartSapma ?? null,
        muhtemel_kazanan: mkInfo.firma,
        muhtemel_kazanan_tutar: mkInfo.tutar,
        has_manual_edits: hasManualEdits,
        created_by: kullanici?.id ?? null,
        // Kısım bilgisi YALNIZ tutanak yüklemesinde yazılır. Inline düzenlemede
        // (parsed === null) alanlar hiç gönderilmez, yoksa kayıtlı kısım numarası
        // ilk tutar düzeltmesinde sessizce silinirdi.
        ...(parsed ? { kisim_no: parsed.kisimNo ?? null, kisim_toplam: parsed.kisimToplam ?? null } : {}),
      };

      let ihaleId = forceNew ? null : currentIhaleId;
      // Orijinal bir kayıt üzerinde ilk kez düzenleme yapılıyorsa,
      // orijinali koru ve düzenlemeyi YENİ kayıt olarak oluştur.
      if (ihaleId && hasManualEdits && currentIhaleIsOriginal) {
        ihaleId = null;
      }
      if (ihaleId) {
        await updateIhale(ihaleId, ihaleData);
      } else {
        const saved = await insertIhale(ihaleData);
        ihaleId = saved.id;
        setCurrentIhaleId(saved.id);
        // Yeni oluşturulan kayıt düzenlenmişse bu artık "düzenlenmiş" kayıttır,
        // sonraki düzenlemeler aynı kaydı günceller.
        setCurrentIhaleIsOriginal(!hasManualEdits);
      }

      // Katılımcıları kaydet
      await deleteKatilimcilar(ihaleId);
      const katRows = kat.map((k, i) => ({
        firma_adi: k.firmaAdi,
        teklif_tutari: k.teklif,
        durum: k.durum,
        gecersizlik_nedeni: k.gecersizNedeni,
        tenzilat: ymVal > 0 ? round2(((ymVal - k.teklif) / ymVal) * 100) : null,
        is_own_company: k.isOwn,
        is_manual: k.isManual,
        sira: i + 1,
        // Tutanaktaki ham metin saklanır: kayıt tekrar açıldığında borç uyarısı
        // (ekran + Excel + PDF) yeniden üretilebilsin. Eskiden saklanmadığı için
        // kaydedilmiş bir ihalede uyarı kayboluyordu.
        vergi_borcu: k.vergiBorcu || null,
        sgk_borcu: k.sgkBorcu || null,
      }));
      await insertKatilimcilar(ihaleId, katRows);
      // Geçmiş listeyi güncelle
      const fresh = await getIhaleler().catch(() => []);
      setGecmisIhaleler(fresh);
      return true;
    } catch (err) {
      // SESSİZ HATA YOK: eskiden yalnız console'a yazılıyordu; kullanıcı kaydın
      // oluşmadığını ancak geçmiş listesine bakıp fark edebiliyordu.
      console.error("Otomatik kaydetme hatası:", err);
      toast.error(`Kaydedilemedi: ${err instanceof Error ? err.message : String(err)}`, { duration: toastSuresi() });
      return false;
    }
  }

  // Inline tutar düzenleme
  function startEdit(idx: number) {
    if (!yDuzenle) { toast.error("Düzenleme yetkiniz yok."); return; }
    setEditIdx(idx);
    setEditTutar(formatParaInput(String(Math.round(siraliKatilimcilar[idx].teklif))));
  }
  function saveEdit() {
    if (editIdx === null) return;
    if (!yDuzenle) { toast.error("Düzenleme yetkiniz yok."); return; }
    const val = parseParaInput(editTutar);
    if (val <= 0) { toast.error("Geçerli tutar girin."); return; }
    const target = siraliKatilimcilar[editIdx];
    // Orijinal katılımcılar listesinde bul
    const updated = katilimcilar.map((k) => {
      if (k.firmaAdi === target.firmaAdi && Math.abs(k.teklif - target.teklif) < 0.01) {
        return {
          ...k,
          eskiTutar: k.isEdited ? k.eskiTutar : k.teklif,
          teklif: val,
          isEdited: true,
        };
      }
      return k;
    });
    setKatilimcilar(updated);
    setHasManualEdits(true);
    setEditIdx(null);
    setTimeout(() => autoSave(null, updated), 500);
  }

  // Katılımcı sil
  function katilimciSil(idx: number) {
    const target = siraliKatilimcilar[idx];
    const updated = katilimcilar.filter((k) => !(k.firmaAdi === target.firmaAdi && k.teklif === target.teklif));
    setKatilimcilar(updated);
    setHasManualEdits(true);
    setTimeout(() => autoSave(null, updated), 500);
  }

  // Yeni katılımcı ekle
  function yeniKatilimciEkle() {
    if (!yeniKatFirma.trim()) { toast.error("Firma adı girin."); return; }
    const tutar = parseParaInput(yeniKatTutar);
    if (tutar <= 0) { toast.error("Geçerli tutar girin."); return; }
    const updated = [...katilimcilar, {
      firmaAdi: kisaltFirmaAdi(yeniKatFirma.trim()),
      teklif: tutar,
      durum: "gecerli" as const,
      gecersizNedeni: null,
      uyarilar: [], yasaklilik: "", teminat: "", vergiBorcu: "", sgkBorcu: "",
      isOwn: isOwnCompany(yeniKatFirma.trim(), firmalar),
      isManual: true,
      isEdited: false,
      eskiTutar: null,
    }];
    setKatilimcilar(updated);
    setHasManualEdits(true);
    setAnalizYapildi(true);
    setYeniKatOpen(false);
    setYeniKatFirma("");
    setYeniKatTutar("");
    setTimeout(() => autoSave(null, updated), 500);
  }

  // Geçmiş tablo inline edit — başlat
  function gecmisEditStart(ihale: Ihale, field: "ihale_tarihi" | "hesaplanan_ym") {
    setGecmisEditId(ihale.id);
    setGecmisEditField(field);
    if (field === "ihale_tarihi") {
      setGecmisEditValue(ihale.ihale_tarihi ?? "");
    } else {
      setGecmisEditValue(
        ihale.hesaplanan_yaklasik_maliyet
          ? formatParaInput(ihale.hesaplanan_yaklasik_maliyet.toFixed(2).replace(".", ","))
          : ""
      );
    }
  }

  // Geçmiş tablo inline edit — iptal
  function gecmisEditIptal() {
    setGecmisEditId(null);
    setGecmisEditField(null);
    setGecmisEditValue("");
  }

  // Geçmiş tablo inline edit — kaydet
  async function gecmisEditKaydet() {
    if (!gecmisEditId || !gecmisEditField) return;
    try {
      if (gecmisEditField === "ihale_tarihi") {
        await updateIhale(gecmisEditId, { ihale_tarihi: gecmisEditValue || null });
      } else {
        const val = parseParaInput(gecmisEditValue) || null;
        await updateIhale(gecmisEditId, { hesaplanan_yaklasik_maliyet: val });
      }
      gecmisEditIptal();
      const fresh = await getIhaleler().catch(() => []);
      setGecmisIhaleler(fresh);
      toast.success("Güncellendi.");
    } catch (err) {
      toast.error(`Hata: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Geçmiş ihaleyi yükle
  async function gecmisYukle(ihale: Ihale) {
    try {
      const kat = await getKatilimcilar(ihale.id);
      // Zaten düzenlenmiş bir kayıt ise aynı kaydın üzerine yazılır (yeni düzenlenmiş kopya oluşmaz).
      // Orijinal kayıt ise düzenlendiğinde YENİ bir düzenlenmiş kayıt oluşur, orijinal korunur.
      const zatenDuzenlendi = ihale.has_manual_edits ?? false;
      setCurrentIhaleId(ihale.id);
      setCurrentIhaleIsOriginal(!zatenDuzenlendi);
      setIdareAdi(ihale.idare_adi ?? "");
      setIsAdi(ihale.is_adi ?? "");
      setIhaleKayitNo(ihale.ihale_kayit_no ?? "");
      setIhaleTarihi(ihale.ihale_tarihi ?? "");
      setIhaleSaati(ihale.ihale_saati ?? "");
      setTeklifAcmaTarihi("");
      if (ihale.yaklasik_maliyet) {
        setYaklasikMaliyet(formatParaInput(ihale.yaklasik_maliyet.toFixed(2).replace(".", ",")));
      } else {
        setYaklasikMaliyet("");
      }
      setSeciliIsGrubu(ihale.is_grubu ?? "");
      setNKatsayisi(String(ihale.n_katsayisi).replace(".", ","));
      setHasManualEdits(zatenDuzenlendi);
      setKatilimcilar(kat.map((k) => ({
        firmaAdi: k.firma_adi,
        teklif: k.teklif_tutari,
        durum: k.durum,
        gecersizNedeni: k.gecersizlik_nedeni,
        // Borç uyarısı kayıttan geri üretilir (tutanak yeniden yüklenmeden de görünsün).
        // Eski kayıtlarda sütunlar boş: o zaman uyarı yok, eski davranış sürer.
        vergiBorcu: k.vergi_borcu ?? "",
        sgkBorcu: k.sgk_borcu ?? "",
        uyarilar: belirleUyarilar(k.vergi_borcu ?? "", k.sgk_borcu ?? ""),
        yasaklilik: "", teminat: "",
        // Eski kayıtlarda is_own_company yanlış hesaplanmış olabilir.
        // Her yüklemede güncel firmalar listesine + güncel mantığa göre yeniden hesapla.
        isOwn: isOwnCompany(k.firma_adi, firmalar),
        isManual: k.is_manual,
        isEdited: false,
        eskiTutar: null,
      })));
      setAnalizYapildi(true);
      setAktifTab("hesaplama");
      toast.success(zatenDuzenlendi
        ? "Düzenlenmiş ihale yüklendi. Değişiklikler aynı kayıt üzerine yazılır."
        : "İhale yüklendi. Değişiklik yaparsanız yeni kayıt olarak kaydedilir.");
    } catch (err) {
      toast.error(`Yükleme hatası: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Geçmiş ihale sil
  async function gecmisSil() {
    if (!silOnay) return;
    try {
      await deleteIhale(silOnay);
      if (currentIhaleId === silOnay) {
        setCurrentIhaleId(null);
        setAnalizYapildi(false);
        setKatilimcilar([]);
      }
      const fresh = await getIhaleler().catch(() => []);
      setGecmisIhaleler(fresh);
      toast.success("İhale silindi.");
      setSilOnay(null);
    } catch (err) {
      toast.error(`Silme hatası: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // İş grubu kaydet
  async function igKaydet() {
    if (!igAd.trim()) { toast.error("İş grubu adı girin."); return; }
    try {
      const nStr = igN.replace(",", ".");
      let guncellenenIhale = 0;
      if (igEditId) {
        // Ad değişirse bu grubu kullanan ihale kayıtları da yeni ada çevrilir.
        guncellenenIhale = await updateTanimlama(igEditId, { deger: igAd.trim(), kisa_ad: nStr });
      } else {
        const maxSira = isGruplari.length > 0 ? Math.max(...isGruplari.map((g) => g.sira)) + 1 : 1;
        await createTanimlama({
          kategori: "is_tanimlari",
          sekme: null,
          deger: igAd.trim(),
          kisa_ad: nStr,
          sira: maxSira,
          aktif: true,
        });
      }
      await loadAll();
      toast.success(igEditId
        ? (guncellenenIhale > 0 ? `İş grubu güncellendi — ${guncellenenIhale} ihale kaydı yeni ada çevrildi.` : "İş grubu güncellendi.")
        : "İş grubu eklendi.");
      setIgDialogOpen(false);
    } catch (err) {
      toast.error(`Hata: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // İş grubu sil
  async function igSil() {
    if (!igSilOnay) return;
    try {
      await deleteTanimlama(igSilOnay);
      await loadAll();
      toast.success("İş grubu silindi.");
      setIgSilOnay(null);
    } catch (err) {
      toast.error(`Silme hatası: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // PDF Export — hedef "indir": dosya olarak kaydet (buton). "onizleme": uygulama içi tam ekran
  // modalda göster (bildirimden geliş — indirme/pencere açma yok, ✕ ile ihale sayfasına dönülür).
  function exportPDF(hedef: "indir" | "onizleme" = "indir") {
    if (!hesap) return;
    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

    // Üst bilgi tablosu — 4 sütunlu düzen
    const ihaleTarihStr = ihaleTarihi ? ihaleTarihi.split("-").reverse().join(".") : "-";
    const duzenlendi = hasManualEdits ? "DUZENLENDI" : "";

    autoTable(doc, {
      startY: 10,
      head: [[
        { content: "", styles: {} },
        { content: "", styles: {} },
        { content: "", styles: {} },
        { content: duzenlendi, styles: { halign: "right" } },
      ]],
      body: [
        // İşin Adı — tek satır, 4 sütun birleşik
        [{ content: tr("Isin Adi:  ") + tr(isAdi || "-"), colSpan: 4, styles: { fontStyle: "bold", fontSize: 10 } }],
        // Yan yana 2'li satırlar
        [{ content: tr("Idare Adi"), styles: { fontStyle: "bold" } }, tr(idareAdi || "-"), { content: "IKN", styles: { fontStyle: "bold" } }, tr(ihaleKayitNo || "-")],
        [{ content: tr("Ihale Tarihi"), styles: { fontStyle: "bold" } }, `${ihaleTarihStr}${ihaleSaati ? " " + ihaleSaati : ""}`, { content: tr("Is Grubu"), styles: { fontStyle: "bold" } }, tr(seciliIsGrubu || "-")],
        [{ content: tr("Yaklasik Maliyet"), styles: { fontStyle: "bold" } }, formatTL(ym), { content: tr("Sinir Deger"), styles: { fontStyle: "bold" } }, formatTL(hesap.sinirDeger)],
        [{ content: "N Katsayisi", styles: { fontStyle: "bold" } }, nVal.toFixed(2), "", ""],
        // Muhtemel Kazanan — tek satır
        [{ content: tr("Muhtemel Kazanan:  ") + tr(muhtemelKazanan?.firmaAdi ?? "-") + (muhtemelKazanan ? "  (" + formatTL(muhtemelKazanan.teklif) + ")" : ""), colSpan: 4, styles: { fontStyle: "bold", fillColor: [255, 237, 213] } }],
      ],
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [30, 58, 95], textColor: 255, fontSize: 8 },
      columnStyles: {
        0: { fontStyle: "bold", cellWidth: 35 },
        2: { fontStyle: "bold", cellWidth: 35 },
      },
      theme: "grid",
    });

    const bilgiEndY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 5;

    // Teklif listesi başlığı
    doc.setFont("helvetica", "bold"); doc.setFontSize(11);
    doc.text("Teklif Listesi", 14, bilgiEndY);
    doc.setFont("helvetica", "normal");

    const body = siraliKatilimcilar.map((k, i) => {
      const isMK = muhtemelKazanan?.firmaAdi === k.firmaAdi && muhtemelKazanan?.teklif === k.teklif;
      let durumText = "";
      if (isMK) durumText = "MUHTEMEL KAZANAN";
      else if (k.durum === "gecersiz") durumText = tr(k.gecersizNedeni ?? "Gecersiz");
      // TEK "Durum" SUTUNU. Bir ara borc ayri sutundaydi; sutun sayisi arttikca
      // firma adina yer kalmiyordu. Simdi hepsi tek sutunda ALT ALTA: ustte borc,
      // altinda muhtemel kazanan / gecersizlik nedeni.
      //
      // RENK: bir tablo hucresi TEK renk alabiliyor. Kazananin borcu da varsa
      // hucre KIRMIZI olur (yesil degil) — uyari one cikmali, kutlama degil.
      //
      // "Sinir Alti" YAZILMIYOR: o satirin TAMAMI italik basiliyor (asagida) ve
      // tablonun altinda italigin ne demek oldugu yaziyor. Sinir altinda kalanlar
      // cogunluk olabiliyor; her satira ayni yaziyi koymak sutunu dolduruyor, asil
      // dikkat cekmesi gereken (kazanan, gecersizlik, borc) arada kayboluyordu.
      // SIRA: once BORC, altinda muhtemel kazanan / gecersizlik nedeni. Yan yana
      // degil ALT ALTA. Borc bir uyari; kazanan olsa bile once o okunmali.
      const durumSatirlari = [...k.uyarilar.map((u) => tr(u)), durumText].filter(Boolean);
      return [
        String(i + 1),
        tr(k.firmaAdi),
        formatSayi(k.teklif, 2),
        "%" + tenzilat(k.teklif).toFixed(2),
        durumSatirlari.length > 0 ? durumSatirlari.join("\n") : "-",
      ];
    });

    autoTable(doc, {
      startY: bilgiEndY + 3,
      head: [["No", "Firma Adi", "Teklif Tutari (TL)", "Tenzilat", "Durum"]],
      body,
      styles: { fontSize: 7, cellPadding: 1.5 },
      headStyles: { fillColor: [30, 58, 95], textColor: 255 },
      columnStyles: {
        0: { cellWidth: 8, halign: "center" },
        2: { cellWidth: 26, halign: "right" },
        3: { cellWidth: 15, halign: "right" },
        4: { cellWidth: 34 },
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      didParseCell: (data: any) => {
        if (data.section === "body") {
          const k = siraliKatilimcilar[data.row.index];
          if (!k) return;
          const isMK = muhtemelKazanan?.firmaAdi === k.firmaAdi && muhtemelKazanan?.teklif === k.teklif;
          if (isMK) {
            data.cell.styles.fillColor = [255, 237, 213];
          } else if (k.isOwn) {
            data.cell.styles.fillColor = [220, 252, 231];
          } else if (k.durum === "gecersiz") {
            data.cell.styles.fillColor = [243, 244, 246];
            data.cell.styles.textColor = [156, 163, 175];
          }
          // SINIR ALTI: satirin TAMAMI italik. Durum sutununa "Sinir Alti" yazmak
          // yerine bicimle gosteriliyor; tablonun altinda da acikca yaziyor.
          const sinirAlti = k.durum === "sinir_alti";
          if (sinirAlti) data.cell.styles.fontStyle = "italic";
          // "MUHTEMEL KAZANAN" yazisi KOYU YESIL. Satirin turuncu zemini zaten vardi
          // ama yazi normal renkteydi; raporda goz once bu satiri bulsun.
          // Sutunlar: 0 No | 1 Firma | 2 Teklif | 3 Tenzilat | 4 Durum
          if (isMK && data.column.index === 4) {
            data.cell.styles.textColor = [21, 128, 61];
            data.cell.styles.fontStyle = sinirAlti ? "bolditalic" : "bold";
          }
          // Borc varsa Durum sutunu (index 4) KIRMIZI — ekrandaki rozetle ayni vurgu.
          // EN SONDA duruyor: hem "gecersiz" satirinin gri rengini hem de yukaridaki
          // yesili ezsin. Kazananin borcu varsa uyari one cikmali, kutlama degil.
          if (k.uyarilar.length > 0 && data.column.index === 4) {
            data.cell.styles.textColor = [220, 38, 38];
            data.cell.styles.fontStyle = sinirAlti ? "bolditalic" : "bold";
          }
        }
      },
    });

    // İtalik bir biçim; ne anlama geldiği yazmazsa raporu okuyan anlayamaz.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const tabloSonY = (doc as any).lastAutoTable?.finalY as number | undefined;
    if (tabloSonY) {
      doc.setFontSize(7);
      doc.setFont("helvetica", "italic");
      doc.setTextColor(100);
      doc.text("Italik satirlar: teklifi sinir degerin ALTINDA kalan istekliler.", 14, tabloSonY + 4);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(0);
    }

    const pdfAdi = (isAdi || ihaleKayitNo || "sinir-deger-rapor").replace(/[^a-zA-Z0-9ğüşıöçĞÜŞİÖÇ\s-]/g, "").replace(/\s+/g, "-").slice(0, 100);
    if (hedef === "onizleme") {
      setPdfOnizleme({ data: doc.output("arraybuffer") as ArrayBuffer, ad: pdfAdi });
      return;
    }
    doc.save(`${pdfAdi}.pdf`);
  }

  // Excel Export
  function exportExcel() {
    // PDF İLE AYNI DÜZEN: tek "Durum" sütunu, içinde ÜSTTE borç, altında muhtemel
    // kazanan / geçersizlik nedeni. Ayrı "Vergi / SGK Borcu" sütunu kaldırıldı.
    //
    // İKİ FARK VAR, ikisi de kütüphaneden: kullanılan xlsx sürümü (SheetJS CE)
    // hücreye BİÇİM yazamıyor — ölçüldü, verilen `wrapText` dosyaya hiç girmiyor.
    //   · Renk yok: borç kırmızı olamıyor, başına "!" konuyor.
    //   · "Sınır Altı" hiçbir çıktıda YAZILMIYOR; Excel'de italik de yazılamadığı
    //     için orada biçim ipucu da yok. Bilgi yine de elde: üstteki bilgi bloğunda
    //     "Sınır Değer" duruyor, Teklif Tutarı sütunuyla karşılaştırılabiliyor.
    // Satır sonu hücrede duruyor ama Excel'in "Metni Kaydır"ı açık değilse tek
    // satır görünür; bu yüzden ayrıca " · " ile de ayrılıyor.
    const headers = ["Sıra", "Firma Adı", "Teklif Tutarı", "Tenzilat (%)", "Durum"];
    const data = siraliKatilimcilar.map((k, i) => {
      const isMK = muhtemelKazanan?.firmaAdi === k.firmaAdi && muhtemelKazanan?.teklif === k.teklif;
      // "Sınır Altı" Excel'de de YAZILMIYOR (PDF ile aynı). Bilgi kaybolmuyor:
      // üstteki bilgi bloğunda "Sınır Değer" var, Teklif Tutarı sütunuyla
      // karşılaştırılınca hangi teklifin altta kaldığı görülüyor — üstelik
      // Excel'de süzülüp sıralanabiliyor.
      const durumText = k.durum === "gecerli" ? (isMK ? "Muhtemel Kazanan" : "Geçerli")
        : k.durum === "sinir_alti" ? ""
        : k.gecersizNedeni ?? "Geçersiz";
      // Önce borç, altında durum — PDF'teki sırayla aynı.
      const satirlar = [...k.uyarilar.map((u) => "! " + u), durumText].filter(Boolean);
      return [
        i + 1,
        k.firmaAdi,
        k.teklif,
        tenzilat(k.teklif),
        satirlar.join("\n"),
      ];
    });
    // Üst bilgiler
    const ws = XLSX.utils.aoa_to_sheet([
      ["İdare", idareAdi],
      ["İşin Adı", isAdi],
      ["İKN", ihaleKayitNo],
      ["Tarih", ihaleTarihi],
      ["Yaklaşık Maliyet", ym],
      ["Sınır Değer", hesap?.sinirDeger ?? ""],
      ["T1", hesap?.t1 ?? ""], ["T2", hesap?.t2 ?? ""],
      ["C", hesap?.c ?? ""], ["K", hesap?.k ?? ""], ["N", nVal],
      [],
      headers,
      ...data,
    ]);
    ws["!cols"] = [{ wch: 6 }, { wch: 40 }, { wch: 18 }, { wch: 12 }, { wch: 42 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Sınır Değer");
    XLSX.writeFile(wb, `sinir-deger-${ihaleKayitNo || "rapor"}.xlsx`);
  }

  // WhatsApp paylaşım
  function whatsappPaylas() {
    if (!hesap) return;
    const tarihStr = ihaleTarihi ? ihaleTarihi.split("-").reverse().join(".") : "-";
    const metin = [
      `*İhale:* ${idareAdi}`,
      isAdi ? `*İşin Adı:* ${isAdi}` : "",
      `*İKN:* ${ihaleKayitNo}`,
      `*Tarih:* ${tarihStr}${ihaleSaati ? " " + ihaleSaati : ""}`,
      `*Y.M.:* ${formatTL(ym)}`,
      `*Sınır Değer:* ${formatTL(hesap.sinirDeger)}`,
      muhtemelKazanan ? `*Muhtemel Kazanan:* ${muhtemelKazanan.firmaAdi} (${formatTL(muhtemelKazanan.teklif)})` : "",
    ].filter(Boolean).join("\n");
    const encoded = encodeURIComponent(metin);
    window.open(`https://web.whatsapp.com/send?text=${encoded}`, "_blank");
    navigator.clipboard.writeText(metin).catch(() => {});
    toast.success("WhatsApp açıldı. Kişi seçip gönderin.");
  }

  // Geçmiş filtre — Türkçe-safe arama (İ/I, Ş/ş vs.) + tüm katılımcı firma adları
  // "nisa harita" yazınca, Nisa Harita'nın katıldığı tüm ihaleler süzülür.
  // Çoklu sıralama: sortConfig dolu ise sırayla uygulanır (öncelik: ilk öğe).
  const filtreliGecmis = useMemo(() => {
    const q = trAramaNormalize(gecmisArama);
    let filtered = !q ? gecmisIhaleler : gecmisIhaleler.filter((i) => {
      const firmaList = (i as Ihale & { firma_adlari?: string[] }).firma_adlari ?? [];
      const haystack = trAramaNormalize([
        i.idare_adi, i.is_adi, i.ihale_kayit_no, i.muhtemel_kazanan,
        String(i.yaklasik_maliyet ?? ""),
        ...firmaList,
      ].filter(Boolean).join(" "));
      return haystack.includes(q);
    });

    // İş grubu çoklu filtre: seçim varsa sadece seçili gruplara ait kayıtları tut
    if (isGrubuFiltre.size > 0) {
      filtered = filtered.filter((i) => i.is_grubu != null && isGrubuFiltre.has(i.is_grubu));
    }

    if (sortConfig.length === 0) return filtered;

    function getVal(i: Ihale & { katilimci_sayisi?: number }, field: SortField): number | string | null {
      switch (field) {
        case "created_at": return i.created_at ? new Date(i.created_at).getTime() : null;
        case "ihale_tarihi": return i.ihale_tarihi ? new Date(i.ihale_tarihi + "T00:00:00").getTime() : null;
        case "ihale_kayit_no": return i.ihale_kayit_no ?? null;
        case "idare_adi": return i.idare_adi ?? null;
        case "is_adi": return i.is_adi ?? null;
        case "hesaplanan_yaklasik_maliyet": return i.hesaplanan_yaklasik_maliyet ?? null;
        case "yaklasik_maliyet": return i.yaklasik_maliyet ?? null;
        case "muhtemel_kazanan_tutar": return i.muhtemel_kazanan_tutar ?? null;
        case "katilimci_sayisi": return i.katilimci_sayisi ?? 0;
        case "muhtemel_kazanan": return i.muhtemel_kazanan ?? null;
      }
    }

    return [...filtered].sort((a, b) => {
      for (const s of sortConfig) {
        const av = getVal(a, s.field);
        const bv = getVal(b, s.field);
        let cmp = 0;
        if (av == null && bv == null) cmp = 0;
        else if (av == null) cmp = 1;       // null'lar sona
        else if (bv == null) cmp = -1;
        else if (typeof av === "number" && typeof bv === "number") cmp = av - bv;
        else cmp = String(av).localeCompare(String(bv), "tr-TR", { sensitivity: "base" });
        if (cmp !== 0) return s.dir === "asc" ? cmp : -cmp;
      }
      return 0;
    });
  }, [gecmisIhaleler, gecmisArama, sortConfig, isGrubuFiltre]);

  // Geçmiş İhaleler — Excel indir (filtreli + sıralı liste)
  function gecmisExportExcel() {
    if (filtreliGecmis.length === 0) { toast.error("İndirilecek kayıt yok."); return; }
    const headers = [
      "Sıra", "Analiz Tarihi", "İhale Tarihi", "İKN", "İdare", "İşin Adı",
      "Hesaplanan Y. Maliyet", "Y. Maliyet", "Kazanan Tutar",
      "Firma Sayısı", "Muhtemel Kazanan", "İş Grubu",
    ];
    const data = filtreliGecmis.map((i, ix) => [
      ix + 1,
      i.created_at ? new Date(i.created_at).toLocaleDateString("tr-TR") : "",
      i.ihale_tarihi ? new Date(i.ihale_tarihi + "T00:00:00").toLocaleDateString("tr-TR") : "",
      i.ihale_kayit_no ?? "",
      i.idare_adi ?? "",
      i.is_adi ?? "",
      i.hesaplanan_yaklasik_maliyet ?? "",
      i.yaklasik_maliyet ?? "",
      i.muhtemel_kazanan_tutar ?? "",
      (i as Ihale & { katilimci_sayisi?: number }).katilimci_sayisi ?? 0,
      i.muhtemel_kazanan ?? "",
      i.is_grubu ?? "",
    ]);
    const ws = XLSX.utils.aoa_to_sheet([headers, ...data]);
    ws["!cols"] = [
      { wch: 6 }, { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 30 }, { wch: 35 },
      { wch: 18 }, { wch: 18 }, { wch: 18 },
      { wch: 8 }, { wch: 30 }, { wch: 14 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Geçmiş İhaleler");
    XLSX.writeFile(wb, `gecmis-ihaleler-${yerelBugun()}.xlsx`);
  }

  // Geçmiş İhaleler — PDF indir (filtreli + sıralı liste)
  function gecmisExportPDF() {
    if (filtreliGecmis.length === 0) { toast.error("İndirilecek kayıt yok."); return; }
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    doc.setFont("helvetica", "bold"); doc.setFontSize(12);
    doc.text(tr("Gecmis Ihaleler"), 14, 15);
    doc.setFont("helvetica", "normal"); doc.setFontSize(8);
    doc.text(`Tarih: ${new Date().toLocaleDateString("tr-TR")}  |  Toplam: ${filtreliGecmis.length} ihale`, 14, 21);
    autoTable(doc, {
      startY: 25,
      head: [["Sira", "Analiz", "Ihale Tar.", "IKN", "Idare", "Isin Adi", "Hes. Y.M.", "Y. Maliyet", "Kazanan", "Firma", "Muh. Kazanan"]],
      body: filtreliGecmis.map((i, ix) => [
        String(ix + 1),
        i.created_at ? new Date(i.created_at).toLocaleDateString("tr-TR") : "",
        i.ihale_tarihi ? new Date(i.ihale_tarihi + "T00:00:00").toLocaleDateString("tr-TR") : "",
        i.ihale_kayit_no ?? "",
        tr((i.idare_adi ?? "").slice(0, 30)),
        tr((i.is_adi ?? "").slice(0, 35)),
        i.hesaplanan_yaklasik_maliyet ? i.hesaplanan_yaklasik_maliyet.toLocaleString("tr-TR", { minimumFractionDigits: 2 }) : "",
        i.yaklasik_maliyet ? i.yaklasik_maliyet.toLocaleString("tr-TR", { minimumFractionDigits: 2 }) : "",
        i.muhtemel_kazanan_tutar ? i.muhtemel_kazanan_tutar.toLocaleString("tr-TR", { minimumFractionDigits: 2 }) : "",
        String((i as Ihale & { katilimci_sayisi?: number }).katilimci_sayisi ?? 0),
        tr((i.muhtemel_kazanan ?? "").slice(0, 30)),
      ]),
      styles: { fontSize: 7, cellPadding: 1.5 },
      headStyles: { fillColor: [30, 58, 95] },
      alternateRowStyles: { fillColor: [241, 245, 249] },
    });
    doc.save(`gecmis-ihaleler-${yerelBugun()}.pdf`);
  }

  // Sıfırla
  function sifirla() {
    setCurrentIhaleId(null);
    setCurrentIhaleIsOriginal(false);
    setIdareAdi(""); setIsAdi(""); setIhaleKayitNo(""); setIhaleTarihi(""); setIhaleSaati(""); setTeklifAcmaTarihi(""); setYaklasikMaliyet("");
    setKatilimcilar([]); setHasManualEdits(false); setAnalizYapildi(false);
    setDosya(null);
  }

  if (loading) {
    return <div className="text-center py-16 text-gray-500">Yükleniyor...</div>;
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-2xl font-bold text-[#1E3A5F] flex items-center gap-2">
          <Calculator size={24} /> İhale — Sınır Değer
        </h1>
      </div>

      <Tabs value={aktifTab} onValueChange={(v) => setAktifTab(v as typeof aktifTab)} className="w-full">
        <TabsList className="mb-4">
          <TabsTrigger value="hesaplama">Sınır Değer Hesaplama</TabsTrigger>
          <TabsTrigger value="gecmis">Geçmiş İhaleler ({gecmisIhaleler.length})</TabsTrigger>
        </TabsList>

        {/* ======================== SEKME 1: HESAPLAMA ======================== */}
        <TabsContent value="hesaplama">
          {/* Üst: Dosya Yükleme (sol) + İhale Bilgileri (sağ) yan yana */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
            {/* Dosya Yükleme Kartı */}
            <div className="bg-white rounded-lg border p-5">
              <h3 className="font-bold text-base text-[#1E3A5F] mb-4">Dosya Yükleme</h3>
              <div className="space-y-4">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">İş Grubu</Label>
                  <select value={seciliIsGrubu} onChange={(e) => isGrubuSec(e.target.value)} className={selectClass + " w-full"}>
                    <option value="">Seçiniz</option>
                    {isGruplari.filter((g) => g.aktif).map((g) => <option key={g.id} value={g.deger}>{g.deger}</option>)}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">N Katsayısı</Label>
                  <select value={nKatsayisi} onChange={(e) => setNKatsayisi(e.target.value)} className={selectClass + " w-full"}>
                    <option value="1,00">N = 1,00 (Yapım)</option>
                    <option value="1,20">N = 1,20 (Genel)</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <Label className={`text-xs font-semibold ${!seciliIsGrubu ? "text-gray-400" : ""}`}>İhale Tutanağı (.docx)</Label>
                  <input type="file" accept=".docx" disabled={!seciliIsGrubu || analyzing}
                    onChange={(e) => {
                      const f = e.target.files?.[0] ?? null;
                      if (f) { setDosya(f); analizEtWithFile(f); }
                    }}
                    className={`w-full text-sm text-gray-500 file:mr-3 file:py-1.5 file:px-3 file:rounded file:border-0 file:text-sm file:bg-[#64748B] file:text-white hover:file:bg-[#2a4f7a] ${!seciliIsGrubu ? "opacity-50 cursor-not-allowed" : ""}`} />
                  {!seciliIsGrubu && <p className="text-[10px] text-amber-600">Önce iş grubu seçin</p>}
                </div>
                {analyzing && (
                  <div className="text-center text-sm text-gray-500 py-2">Analiz ediliyor...</div>
                )}
              </div>
            </div>

            {/* İhale Bilgileri Kartı */}
            <div className="bg-white rounded-lg border p-5">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-bold text-base text-[#1E3A5F]">İhale Bilgileri</h3>
                {hasManualEdits && <span className="text-red-500 text-[10px] bg-red-50 px-2 py-0.5 rounded border border-red-200">DÜZENLENDİ</span>}
              </div>
              {analizYapildi ? (
                <table className="w-full text-sm">
                  <tbody>
                    <tr className="border-b border-gray-100">
                      <td className="text-gray-500 py-2 pr-3 whitespace-nowrap w-28">İdare Adı</td>
                      <td className="py-2">
                        <input type="text" value={idareAdi} onChange={(e) => { setIdareAdi(e.target.value); setHasManualEdits(true); }}
                          placeholder="—" className="w-full font-semibold text-gray-800 bg-transparent border-0 outline-none" />
                      </td>
                    </tr>
                    <tr className="border-b border-gray-100">
                      <td className="text-gray-500 py-2 pr-3 whitespace-nowrap w-28">İşin Adı</td>
                      <td className="py-2">
                        <input type="text" value={isAdi} onChange={(e) => { setIsAdi(e.target.value); setHasManualEdits(true); }}
                          placeholder="—" className="w-full font-semibold text-gray-800 bg-transparent border-0 outline-none" />
                      </td>
                    </tr>
                    <tr className="border-b border-gray-100">
                      <td className="text-gray-500 py-2 pr-3 whitespace-nowrap">İKN</td>
                      <td className="py-2">
                        <input type="text" value={ihaleKayitNo} onChange={(e) => { setIhaleKayitNo(e.target.value); setHasManualEdits(true); }}
                          placeholder="—" className="w-full font-semibold bg-transparent border-0 outline-none" />
                      </td>
                    </tr>
                    {teklifAcmaTarihi && (
                      <tr className="border-b border-gray-100">
                        <td className="text-gray-500 py-2 pr-3 whitespace-nowrap">Teklif Açma</td>
                        <td className="py-2 font-semibold">{teklifAcmaTarihi}</td>
                      </tr>
                    )}
                    <tr>
                      <td className="text-gray-500 py-2 pr-3 whitespace-nowrap">Yaklaşık Maliyet</td>
                      <td className="py-2">
                        <input type="text" inputMode="decimal" value={yaklasikMaliyet}
                          onChange={(e) => { setYaklasikMaliyet(formatParaInput(e.target.value)); setHasManualEdits(true); }}
                          className="w-full text-lg font-bold text-emerald-700 bg-transparent border-0 outline-none" />
                      </td>
                    </tr>
                  </tbody>
                </table>
              ) : (
                <div className="flex items-center justify-center h-32 text-gray-400 text-sm">
                  Dosya yüklendikten sonra bilgiler burada görünecek
                </div>
              )}
            </div>
          </div>

          {/* Teklif Listesi ve Sınır Değer Analizi Barı */}
          {analizYapildi && siraliKatilimcilar.length > 0 && (
            <>
              <div className="bg-white rounded-lg border p-4 mb-0">
                <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
                  <div className="flex items-center gap-3 flex-wrap">
                    <h3 className="font-bold text-sm text-[#1E3A5F]">Teklif Listesi ve Sınır Değer Analizi</h3>
                    <Button variant="outline" size="sm" className="h-7 text-xs" onClick={exportExcel} disabled={!hesap}>
                      <FileSpreadsheet size={12} className="mr-1" /> Excel
                    </Button>
                    <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => exportPDF()} disabled={!hesap}>
                      <FileDown size={12} className="mr-1" /> PDF
                    </Button>
                    <Button variant="outline" size="sm" className="h-7 text-xs" onClick={whatsappPaylas} disabled={!hesap}>
                      <Share2 size={12} className="mr-1" /> Paylaş / WhatsApp
                    </Button>
                  </div>
                  {hesap && (
                    <div className="bg-[#64748B] text-white px-4 py-1.5 rounded-lg text-sm font-bold">
                      Sınır Değer: {formatTL(hesap.sinirDeger)}
                    </div>
                  )}
                </div>

                {/* Hesaplama Detay Toggle */}
                {hesap && (
                  <>
                    {muhtemelKazanan && (
                      <div className="text-sm font-bold text-emerald-700 mb-2">
                        Muhtemel Kazanan: {muhtemelKazanan.firmaAdi}
                      </div>
                    )}
                    <div className="flex items-center gap-2 mb-2">
                      <button type="button" onClick={() => setHesapDetayAcik(!hesapDetayAcik)}
                        className="text-xs text-[#1E3A5F] hover:text-blue-700 underline flex items-center gap-1">
                        {hesapDetayAcik ? "Hesaplama Detaylarını Gizle" : "Hesaplama Detaylarını Göster"}
                      </button>
                    </div>
                    {hesapDetayAcik && (
                      <div className="bg-gray-50 border border-gray-200 rounded-lg p-3 mb-3">
                        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-x-6 gap-y-2 text-xs mb-3">
                          <div><span className="text-gray-500">Yaklaşık Maliyet:</span><br/><span className="font-semibold">{formatSayi(ym)}</span></div>
                          <div><span className="text-gray-500">Ortalama-1:</span><br/><span className="font-semibold">{formatSayi(hesap.ortalama1)}</span></div>
                          <div><span className="text-gray-500">Ortalama-2:</span><br/><span className="font-semibold">{formatSayi(hesap.ortalama2)}</span></div>
                          <div><span className="text-gray-500">Alt Sınır (T1):</span><br/><span className="font-semibold">{formatSayi(hesap.t1)}</span></div>
                          <div><span className="text-gray-500">Üst Sınır (T2):</span><br/><span className="font-semibold">{formatSayi(hesap.t2)}</span></div>
                          <div><span className="text-gray-500">Sapma (σ):</span><br/><span className="font-semibold">{formatSayi(hesap.standartSapma)}</span></div>
                          <div><span className="text-gray-500">Std. Sapma Alt:</span><br/><span className="font-semibold">{formatSayi(hesap.stdSapmaAlt)}</span></div>
                        </div>
                        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-x-6 gap-y-2 text-xs mb-3">
                          <div><span className="text-gray-500">Std. Sapma Üst:</span><br/><span className="font-semibold">{formatSayi(hesap.stdSapmaUst)}</span></div>
                          <div><span className="text-gray-500">C Değeri:</span><br/><span className="font-semibold">{hesap.c.toFixed(3)}</span></div>
                          <div><span className="text-gray-500">K Değeri:</span><br/><span className="font-semibold">{hesap.k.toFixed(3)}</span></div>
                          <div><span className="text-gray-500">N Kats.:</span><br/><span className="font-semibold">{nVal.toFixed(2)}</span></div>
                        </div>
                        <div className="bg-blue-50 border border-blue-200 rounded px-3 py-1.5 text-xs text-blue-800">
                          Toplam teklif: {katilimcilar.filter((k) => k.durum === "gecerli").length} geçerli
                          {" | "}[%40-%120] aralığında hesaba dahil: <strong>{hesap.gecerliSayi}</strong> firma
                          {" | "}[T1±σ] makul aralıkta: <strong>{hesap.makulSayi}</strong> firma
                        </div>
                      </div>
                    )}
                    <div className="text-[11px] text-gray-400 mb-2">Teklifler düşük fiyattan yükseğe doğru sıralanmıştır.</div>
                  </>
                )}

                {/* Teklif Listesi Tablosu */}
                <Table className="text-xs">
                  <TableHeader className="sticky top-0 z-10 bg-white shadow-[0_2px_4px_-2px_rgba(0,0,0,0.1)]">
                    <TableRow className="border-b-2 border-gray-200 bg-white">
                      <TableHead className="text-[11px] px-2 w-10 font-semibold text-gray-700 bg-white">No</TableHead>
                      <TableHead className="text-[11px] px-2 font-semibold text-gray-700 bg-white">Firma / İstekli Adı</TableHead>
                      <TableHead className="text-[11px] px-2 text-right whitespace-nowrap w-[120px] font-semibold text-gray-700 bg-white">Teklif Tutarı</TableHead>
                      <TableHead className="text-[11px] px-2 text-center whitespace-nowrap w-[70px] font-semibold text-gray-700 bg-white">Tenzilat</TableHead>
                      <TableHead className="text-[11px] px-2 text-center whitespace-nowrap w-[110px] font-semibold text-gray-700 bg-white">Durum</TableHead>
                      <TableHead className="text-[11px] px-2 text-center w-[40px] font-semibold text-gray-700 bg-white">Sil</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {siraliKatilimcilar.map((k, i) => {
                      const isMK = muhtemelKazanan?.firmaAdi === k.firmaAdi && muhtemelKazanan?.teklif === k.teklif;
                      const tenzilatVal = tenzilat(k.teklif);
                      // FARE HANGİ SATIRDAYSA O SATIR BELİRGİN OLSUN. Tablo bileşeninin
                      // kendi hover'ı (bg-muted/50) neredeyse beyaz, uzun listede hangi
                      // satırda olduğun anlaşılmıyordu; renkli satırlarda ise satırın
                      // kendi rengini siliyordu. Her satır KENDİ renginin bir tonu
                      // koyusuna geçiyor: kimliği (kazanan / bizim firma / geçersiz)
                      // kaybolmuyor ama fare nerede belli oluyor.
                      const rowClass = isMK
                        ? "bg-orange-50 hover:bg-orange-200 border-l-4 border-l-orange-400"
                        : k.isOwn
                        ? "bg-emerald-50 hover:bg-emerald-200 border-l-4 border-l-emerald-500"
                        : k.durum === "gecersiz"
                        ? "bg-gray-50 hover:bg-gray-200"
                        : "hover:bg-slate-200";
                      // Firma adı + tarih ayrımı (tarih varsa firma adı sonundan ayıkla)
                      let firmaAd = k.firmaAdi;
                      let tarihSaat = "";
                      const tarihMatch = firmaAd.match(/^(.+?)\s*[-·]\s*(\d{2}\.\d{2}\.\d{4}(?:\s+\d{2}:\d{2})?)\s*$/);
                      if (tarihMatch) {
                        firmaAd = tarihMatch[1].trim();
                        tarihSaat = tarihMatch[2].trim();
                      }
                      const firmaKisa = firmaAd.length > 60 ? firmaAd.slice(0, 60) + "…" : firmaAd;
                      return (
                        <TableRow key={`${k.firmaAdi}-${k.teklif}-${i}`} className={rowClass}>
                          <TableCell className="px-2 text-center text-gray-400">{i + 1}</TableCell>
                          <TableCell className="px-2 max-w-0">
                            <div className="truncate" title={firmaAd}>
                              <span className={`uppercase font-medium text-gray-900 ${k.isOwn ? "text-emerald-800 font-bold" : ""}`}>
                                {firmaKisa}
                              </span>
                              {tarihSaat && <span className="text-gray-500 ml-1">· {tarihSaat}</span>}
                            </div>
                            {(k.gecersizNedeni || k.isEdited) && (
                              <div className="mt-0.5 flex flex-wrap gap-1">
                                {k.isEdited && (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] text-blue-700 bg-blue-50 border border-blue-200 rounded px-1.5 py-0.5">
                                    <Pencil size={8} /> Düzenlendi {k.eskiTutar != null ? `(Eski: ${formatSayi(k.eskiTutar)} TL)` : ""}
                                  </span>
                                )}
                                {k.gecersizNedeni && k.gecersizNedeni.split(", ").map((neden) => (
                                  <span key={neden} className="inline-flex items-center gap-0.5 text-[10px] text-red-600 bg-red-50 border border-red-200 rounded px-1.5 py-0.5">
                                    <AlertTriangle size={9} /> {neden}
                                  </span>
                                ))}
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="px-2 text-right font-mono">
                            {editIdx === i ? (
                              <div className="flex items-center gap-1 justify-end">
                                <input type="text" inputMode="decimal" value={editTutar}
                                  onChange={(e) => setEditTutar(formatParaInput(e.target.value))}
                                  onKeyDown={(e) => { if (e.key === "Enter") saveEdit(); if (e.key === "Escape") setEditIdx(null); }}
                                  className="w-28 h-7 text-right text-xs border rounded px-1" autoFocus />
                                <button type="button" onClick={saveEdit} className="text-emerald-600"><CheckCircle2 size={14} /></button>
                              </div>
                            ) : (
                              <button type="button" onClick={() => startEdit(i)}
                                className="hover:underline cursor-pointer" title="Tıklayarak düzenle">
                                {formatSayi(k.teklif, 2)} TL
                              </button>
                            )}
                          </TableCell>
                          <TableCell className="px-2 text-center">
                            <span className={`font-bold ${tenzilatVal > 0 ? "text-emerald-600" : "text-red-600"}`}>
                              %{tenzilatVal > 0 ? "" : ""}{tenzilatVal.toFixed(2)}
                            </span>
                          </TableCell>
                          <TableCell className="px-2 text-center">
                            {/* Durum + vergi/SGK borcu uyarıları. Borç hesabı etkilemez
                                (sınır değere girer), sadece isteklinin durumunu bildirir. */}
                            <div className="flex flex-col items-center gap-0.5">
                              {isMK ? (
                                <span className="inline-flex items-center gap-1 text-[10px] bg-orange-100 text-orange-700 px-2 py-0.5 rounded-full font-bold border border-orange-300">
                                  <AlertTriangle size={10} /> İlk Makul Teklif
                                </span>
                              ) : k.durum === "sinir_alti" ? (
                                <span className="text-amber-600 text-[10px]">Sınır Altı</span>
                              ) : k.durum === "gecersiz" ? (
                                <span className="text-red-500 text-[10px]">Geçersiz</span>
                              ) : k.uyarilar.length === 0 ? (
                                <span className="text-gray-400 text-[10px]">—</span>
                              ) : null}
                              {k.uyarilar.map((uyari) => (
                                // Vergi/SGK borcu KIRMIZI — hesabi etkilemese de gozden kacmasin.
                                // Uzerine gelince tutanaktaki cumlenin AYNISI gosterilir: "borc var"
                                // demek yetmiyor, idarenin ne yazdigi (esik tutar vb.) onemli.
                                <span key={uyari}
                                  title={`Tutanak — ${uyari.startsWith("Vergi") ? "Vergi Borcu" : "SGK Borcu"}: ${
                                    (uyari.startsWith("Vergi") ? k.vergiBorcu : k.sgkBorcu) || "—"}`}
                                  className="inline-flex items-center gap-0.5 whitespace-nowrap rounded border border-red-300 bg-red-50 px-1 py-px text-[9px] font-semibold leading-tight text-red-600">
                                  <AlertTriangle size={8} /> {uyari}
                                </span>
                              ))}
                            </div>
                          </TableCell>
                          <TableCell className="px-2 text-center">
                            <button type="button" onClick={() => katilimciSil(i)} className="p-1 text-red-300 hover:text-red-600">
                              <Trash2 size={14} />
                            </button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                    {/* Satır içi yeni firma ekleme */}
                    <TableRow className="bg-gray-50/50">
                      <TableCell className="px-2 text-center text-gray-300">{siraliKatilimcilar.length + 1}</TableCell>
                      <TableCell className="px-2">
                        <input type="text" value={yeniKatFirma} onChange={(e) => setYeniKatFirma(e.target.value)}
                          placeholder="Firma adı girin..." className="w-full h-7 text-xs border border-dashed border-gray-300 rounded px-2 bg-white outline-none focus:border-[#1E3A5F]" />
                      </TableCell>
                      <TableCell className="px-2 text-right">
                        <input type="text" inputMode="decimal" value={yeniKatTutar}
                          onChange={(e) => setYeniKatTutar(formatParaInput(e.target.value))}
                          placeholder="Tutar" className="w-28 h-7 text-xs text-right border border-dashed border-gray-300 rounded px-2 bg-white outline-none focus:border-[#1E3A5F]" />
                      </TableCell>
                      <TableCell className="px-2 text-center" colSpan={2}>
                        <Button size="sm" className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                          onClick={yeniKatilimciEkle} disabled={!yeniKatFirma.trim() || !yeniKatTutar}>
                          <Plus size={12} className="mr-1" /> Ekle
                        </Button>
                      </TableCell>
                      <TableCell className="px-2"></TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </div>
            </>
          )}

          {!analizYapildi && (
            <div className="text-center py-16 bg-white rounded-lg border">
              <Upload size={48} className="mx-auto text-gray-300 mb-4" />
              <p className="text-gray-500">İş grubunu seçin ve ihale tutanağını (.docx) yükleyin.</p>
              <p className="text-gray-400 text-sm mt-1">Dosya yüklenir yüklenmez otomatik analiz başlar.</p>
            </div>
          )}
        </TabsContent>

        {/* ======================== SEKME 2: GEÇMİŞ İHALELER ======================== */}
        <TabsContent value="gecmis">
          <div className="bg-white rounded-lg border p-3 mb-4 space-y-3">
            <div className="flex items-center gap-3 flex-wrap">
              <div className="relative max-w-sm flex-1 min-w-[240px]">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                <input type="text" value={gecmisArama} onChange={(e) => setGecmisArama(e.target.value)}
                  placeholder="İKN, idare, firma ara..." className={selectClass + " w-full pl-8"} />
              </div>
              <span className="text-[10px] text-gray-400 flex items-center gap-1 select-none">
                <span className="bg-gray-100 border border-gray-300 rounded px-1.5 py-0.5 font-mono text-[9px]">Shift</span>
                + tıkla → çoklu sıralama
              </span>
              {sortConfig.length > 0 && (
                <button type="button" onClick={() => setSortConfig([])}
                  className="text-[11px] px-2 py-1 rounded border border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100">
                  Sırayı temizle ({sortConfig.length})
                </button>
              )}
              <div className="ml-auto flex items-center gap-2">
                <span className="text-[11px] text-gray-400">{filtreliGecmis.length} kayıt</span>
                <Button variant="outline" size="sm" className="h-8 text-xs gap-1" onClick={gecmisExportPDF} disabled={filtreliGecmis.length === 0}>
                  <FileDown size={13} /> PDF
                </Button>
                <Button variant="outline" size="sm" className="h-8 text-xs gap-1" onClick={gecmisExportExcel} disabled={filtreliGecmis.length === 0}>
                  <FileSpreadsheet size={13} /> Excel
                </Button>
              </div>
            </div>

            {/* İş grubu çoklu filtre */}
            {isGruplari.filter((g) => g.aktif).length > 0 && (() => {
              // Her iş grubunda kaç ihale var (filtreden bağımsız, tüm geçmiş üzerinden)
              const sayiMap = new Map<string, number>();
              let isGrubusuzSayi = 0;
              for (const i of gecmisIhaleler) {
                if (i.is_grubu) sayiMap.set(i.is_grubu, (sayiMap.get(i.is_grubu) ?? 0) + 1);
                else isGrubusuzSayi++;
              }
              return (
                <div className="flex items-center gap-2 flex-wrap pt-1 border-t border-gray-100">
                  <span className="text-[11px] font-semibold text-gray-500 mr-1">
                    İş Grubu <span className="text-gray-400 font-normal">(toplam {gecmisIhaleler.length}):</span>
                  </span>
                  {isGruplari.filter((g) => g.aktif).map((g) => {
                    const aktif = isGrubuFiltre.has(g.deger);
                    const sayi = sayiMap.get(g.deger) ?? 0;
                    return (
                      <button key={g.id} type="button"
                        onClick={() => {
                          setIsGrubuFiltre((prev) => {
                            const next = new Set(prev);
                            if (next.has(g.deger)) next.delete(g.deger);
                            else next.add(g.deger);
                            return next;
                          });
                        }}
                        className={`text-[11px] px-2 py-1 rounded-full border transition-colors inline-flex items-center gap-1.5 ${
                          aktif
                            ? "bg-[#1E3A5F] border-[#1E3A5F] text-white"
                            : "bg-white border-gray-300 text-gray-600 hover:border-[#1E3A5F] hover:text-[#1E3A5F]"
                        }`}>
                        {g.deger}
                        <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold ${
                          aktif ? "bg-white/20 text-white" : "bg-gray-100 text-gray-500"
                        }`}>
                          {sayi}
                        </span>
                      </button>
                    );
                  })}
                  {isGrubusuzSayi > 0 && (
                    <span className="text-[10px] text-gray-400 italic">
                      grupsuz: {isGrubusuzSayi}
                    </span>
                  )}
                  {isGrubuFiltre.size > 0 && (
                    <button type="button" onClick={() => setIsGrubuFiltre(new Set())}
                      className="text-[10px] px-2 py-1 rounded border border-gray-300 text-gray-500 hover:bg-gray-50 ml-1">
                      Temizle
                    </button>
                  )}
                </div>
              );
            })()}
          </div>

          {filtreliGecmis.length === 0 ? (
            <div className="text-center py-16 bg-white rounded-lg border">
              <Calculator size={48} className="mx-auto text-gray-300 mb-4" />
              <p className="text-gray-500">Henüz kaydedilmiş ihale bulunmuyor.</p>
            </div>
          ) : (
            <div className="bg-white rounded-lg border">
              <Table className="text-[11px]" noWrapper>
                <TableHeader className="!z-[50] [&_th]:sticky [&_th]:top-0 [&_th]:z-[50]">
                  <TableRow style={{ backgroundColor: "#64748B" }}>
                    {/* # — desktop'ta sticky-left de var, mobilde sadece sticky-top */}
                    <TableHead
                      style={{ backgroundColor: "#64748B", width: 28, minWidth: 28 }}
                      className="text-white text-[10px] px-1 text-center whitespace-nowrap top-0 md:left-0 md:z-[31]">
                      #
                    </TableHead>
                    {/* İhale Tarihi — desktop'ta sticky-left, mobilde sadece sticky-top */}
                    {(() => {
                      const sortIdx = sortConfig.findIndex((s) => s.field === "ihale_tarihi");
                      const sortItem = sortIdx >= 0 ? sortConfig[sortIdx] : null;
                      return (
                        <TableHead
                          onClick={(e) => toggleSort("ihale_tarihi", e.shiftKey)}
                          title="Tıkla: sırala. Shift+tıkla: çoklu sıralama."
                          style={{ backgroundColor: "#64748B", minWidth: 92 }}
                          className="text-white text-[10px] px-1.5 whitespace-nowrap cursor-pointer select-none hover:brightness-110 top-0 md:left-7 md:z-[31]">
                          <span className="inline-flex items-center gap-1">
                            İhale Tarihi
                            {sortItem && (
                              <span className="inline-flex items-center text-[8px] text-amber-300 font-semibold">
                                {sortItem.dir === "asc" ? "▲" : "▼"}
                                {sortConfig.length > 1 && <span className="ml-0.5">{sortIdx + 1}</span>}
                              </span>
                            )}
                          </span>
                        </TableHead>
                      );
                    })()}
                    {/* İşin Adı — HER ZAMAN sticky-left + her zaman sticky-top */}
                    {(() => {
                      const sortIdx = sortConfig.findIndex((s) => s.field === "is_adi");
                      const sortItem = sortIdx >= 0 ? sortConfig[sortIdx] : null;
                      return (
                        <TableHead
                          onClick={(e) => toggleSort("is_adi", e.shiftKey)}
                          title="Tıkla: sırala. Shift+tıkla: çoklu sıralama."
                          style={{ backgroundColor: "#64748B", minWidth: 160, maxWidth: 200 }}
                          className="text-white text-[10px] px-1.5 whitespace-nowrap cursor-pointer select-none hover:brightness-110 top-0 left-0 md:left-[120px] z-[31] shadow-[2px_0_3px_rgba(0,0,0,0.2)]">
                          <span className="inline-flex items-center gap-1">
                            İşin Adı
                            {sortItem && (
                              <span className="inline-flex items-center text-[8px] text-amber-300 font-semibold">
                                {sortItem.dir === "asc" ? "▲" : "▼"}
                                {sortConfig.length > 1 && <span className="ml-0.5">{sortIdx + 1}</span>}
                              </span>
                            )}
                          </span>
                        </TableHead>
                      );
                    })()}
                    {/* KAYDIRILABİLİR kolonlar */}
                    {([
                      { f: "ihale_kayit_no" as SortField, label: "İKN", align: "left" },
                      { f: "idare_adi" as SortField, label: "İdare", align: "left" },
                      { f: "hesaplanan_yaklasik_maliyet" as SortField, label: "Hesaplanan Y. Maliyet", align: "right" },
                      { f: "yaklasik_maliyet" as SortField, label: "Y. Maliyet", align: "right" },
                      { f: "muhtemel_kazanan_tutar" as SortField, label: "Kazanan Tutar", align: "right" },
                      { f: "katilimci_sayisi" as SortField, label: "Firma", align: "center" },
                      { f: "muhtemel_kazanan" as SortField, label: "Muhtemel Kazanan", align: "left" },
                    ] as { f: SortField; label: string; align: "left" | "right" | "center" }[]).map((col) => {
                      const sortIdx = sortConfig.findIndex((s) => s.field === col.f);
                      const sortItem = sortIdx >= 0 ? sortConfig[sortIdx] : null;
                      return (
                        <TableHead key={col.f}
                          onClick={(e) => toggleSort(col.f, e.shiftKey)}
                          title="Tıkla: sırala. Shift+tıkla: çoklu sıralama. Tekrar tıkla: yön/iptal."
                          style={{ backgroundColor: "#64748B" }}
                          className={`text-white text-[10px] px-1.5 whitespace-nowrap cursor-pointer select-none hover:brightness-110 ${col.align === "right" ? "text-right" : col.align === "center" ? "text-center" : ""}`}>
                          <span className="inline-flex items-center gap-1">
                            {col.label}
                            {sortItem && (
                              <span className="inline-flex items-center text-[8px] text-amber-300 font-semibold">
                                {sortItem.dir === "asc" ? "▲" : "▼"}
                                {sortConfig.length > 1 && <span className="ml-0.5">{sortIdx + 1}</span>}
                              </span>
                            )}
                          </span>
                        </TableHead>
                      );
                    })}
                    <TableHead style={{ backgroundColor: "#64748B" }} className="text-white text-[10px] px-1.5 text-center whitespace-nowrap">Durum</TableHead>
                    {/* Dar ekranda bu sütun YOK: işlemler satıra basılı tutunca menüden gelir. */}
                <TableHead style={{ backgroundColor: "#64748B" }} className="hidden md:table-cell text-white text-[10px] px-1.5 text-center w-[64px]">İşlem</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtreliGecmis.map((i, ix) => {
                    // İşin adını 24 karakterde kes (… ile)
                    const isAdiKisa = i.is_adi
                      ? (i.is_adi.length > 24 ? i.is_adi.slice(0, 24) + "…" : i.is_adi)
                      : "—";
                    // Muhtemel kazanan'ın gömülü "FIRMA - DD.MM.YYYY HH:MM" suffix'i:
                    // bu firmanın TEKLİF SUNMA tarih/saati (ihale açma saati değil).
                    // Muhtemel kazanan sütununda gösterilir.
                    let mkAdHam = i.muhtemel_kazanan ?? "";
                    let mkTeklifTarihStr = "";
                    const mEmbed = mkAdHam.match(/^(.+?)\s*[-·]\s*(\d{2}\.\d{2}\.\d{4}(?:\s+\d{2}:\d{2})?)\s*$/);
                    if (mEmbed) {
                      mkAdHam = mEmbed[1].trim();
                      mkTeklifTarihStr = mEmbed[2].trim();
                    }
                    // İhale Tarihi sütununda gösterilecek RESMİ ihale açma saati — DB'den.
                    const ihaleAcmaSaati = (i as Ihale & { ihale_saati?: string | null }).ihale_saati ?? "";
                    const mkKisa = mkAdHam.length > 20 ? mkAdHam.slice(0, 20) + "…" : mkAdHam;
                    // İdare adından "Devlet Su İşleri Genel Müdürlüğü" / "DSİ" prefix'lerini çıkar.
                    // JS'in /i bayrağı Türkçe büyük "İ"yi her zaman "i" ile eşleştirmediği için,
                    // önce string'i ASCII'ye normalleştirip indexOf ile bulup orijinalden slice alıyoruz.
                    const idareAdiTam = i.idare_adi ?? "";
                    const trAscii = (s: string) => s
                      .replace(/[İIıi]/g, "i")
                      .replace(/[şŞ]/g, "s")
                      .replace(/[ğĞ]/g, "g")
                      .replace(/[üÜ]/g, "u")
                      .replace(/[öÖ]/g, "o")
                      .replace(/[çÇ]/g, "c")
                      .toLowerCase();
                    const idareAscii = trAscii(idareAdiTam);
                    // Olası prefix varyantları (uzundan kısaya — uzun olan önce eşleşmeli)
                    const prefixAdaylari = [
                      "devlet su isleri genel mudurlugu",
                      "dsi genel mudurlugu",
                    ];
                    let idareTemiz = idareAdiTam;
                    for (const pref of prefixAdaylari) {
                      const ix = idareAscii.indexOf(pref);
                      if (ix >= 0) {
                        idareTemiz = idareAdiTam.slice(0, ix) + idareAdiTam.slice(ix + pref.length);
                        break;
                      }
                    }
                    idareTemiz = idareTemiz.replace(/^[\s\-–—,:.]+|[\s\-–—,:.]+$/g, "").trim();
                    const idareKisa = idareTemiz
                      ? (idareTemiz.length > 18 ? idareTemiz.slice(0, 18) + "…" : idareTemiz)
                      : "—";
                    const katSayisi = (i as Ihale & { katilimci_sayisi?: number }).katilimci_sayisi ?? 0;
                    return (
                    <TableRow
                      key={i.id}
                      className="hover:bg-gray-50 group"
                      {...uzunBasma((x, y) => setSatirMenu({ i, x, y }), {
                        secimKapali: true, sagTikYok: true,
                        // Satır içi düzenleme kutuları ve kendi düğmeleri kendi işini yapsın.
                        atla: (hedef) => !!hedef?.closest("button, a, input, select, textarea"),
                      })}
                    >
                      {/* # — desktop'ta sticky, mobilde scroll */}
                      <TableCell
                        style={{ width: 28, minWidth: 28 }}
                        className="px-1 text-center text-gray-400 font-mono md:sticky md:left-0 md:z-10 md:bg-white md:group-hover:!bg-gray-50">
                        {ix + 1}
                      </TableCell>
                      {/* İhale Tarihi — desktop'ta sticky (left:28), mobilde scroll */}
                      <TableCell
                        style={{ minWidth: 92 }}
                        className="px-1.5 whitespace-nowrap md:sticky md:left-7 md:z-10 md:bg-white md:group-hover:!bg-gray-50">
                        {gecmisEditId === i.id && gecmisEditField === "ihale_tarihi" ? (
                          <input
                            type="date"
                            value={gecmisEditValue}
                            autoFocus
                            onChange={(e) => setGecmisEditValue(e.target.value)}
                            onBlur={gecmisEditKaydet}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") gecmisEditKaydet();
                              if (e.key === "Escape") gecmisEditIptal();
                            }}
                            className="h-6 text-[10px] border border-blue-400 rounded px-1 outline-none focus:ring-2 focus:ring-blue-200"
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); gecmisEditStart(i, "ihale_tarihi"); }}
                            title="Düzenlemek için tıklayın"
                            className="hover:bg-blue-50 rounded px-1 py-0.5 cursor-pointer transition-colors"
                          >
                            {i.ihale_tarihi ? new Date(i.ihale_tarihi + "T00:00:00").toLocaleDateString("tr-TR") : "—"}
                            {ihaleAcmaSaati && <span className="ml-1 text-gray-500">{ihaleAcmaSaati}</span>}
                          </button>
                        )}
                      </TableCell>
                      {/* İşin Adı — HER ZAMAN sticky (mobilde left:0, desktopta left:120) */}
                      <TableCell
                        style={{ minWidth: 160, maxWidth: 200 }}
                        className="px-1.5 truncate sticky left-0 md:left-[120px] z-10 bg-white group-hover:!bg-gray-50 shadow-[2px_0_3px_rgba(0,0,0,0.15)]"
                        title={i.is_adi ?? ""}>
                        {isAdiKisa}
                      </TableCell>
                      {/* KAYDIRILABİLİR */}
                      <TableCell className="px-1.5 font-mono whitespace-nowrap">
                        {i.ihale_kayit_no ?? "—"}
                        {/* KISMİ TEKLİF: aynı İKN birden çok satırda görünür; bu rozet
                            satırın hangi kısım olduğunu söyler (ör. 2/3). */}
                        {i.kisim_no && i.kisim_toplam ? (
                          <span
                            className="ml-1 inline-block rounded bg-indigo-100 px-1 text-[9px] font-semibold text-indigo-700 align-middle"
                            title={`Kısmi teklif — ${i.kisim_toplam} kısımdan ${i.kisim_no}. kısım`}
                          >
                            {i.kisim_no}/{i.kisim_toplam}. Kısım
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell className="px-1.5 truncate max-w-[140px]" title={i.idare_adi ?? ""}>{idareKisa}</TableCell>
                      {/* Hesaplanan YM — tıklayınca inline para input açılır */}
                      <TableCell className="px-1.5 text-right whitespace-nowrap text-blue-700">
                        {gecmisEditId === i.id && gecmisEditField === "hesaplanan_ym" ? (
                          <input
                            type="text"
                            inputMode="decimal"
                            value={gecmisEditValue}
                            autoFocus
                            onChange={(e) => setGecmisEditValue(formatParaInput(e.target.value))}
                            onBlur={gecmisEditKaydet}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") gecmisEditKaydet();
                              if (e.key === "Escape") gecmisEditIptal();
                            }}
                            placeholder="0,00"
                            className="h-6 text-[10px] text-right border border-blue-400 rounded px-1 outline-none focus:ring-2 focus:ring-blue-200 w-28"
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); gecmisEditStart(i, "hesaplanan_ym"); }}
                            title="Düzenlemek için tıklayın"
                            className="hover:bg-blue-50 rounded px-1 py-0.5 cursor-pointer transition-colors text-blue-700"
                          >
                            {i.hesaplanan_yaklasik_maliyet ? formatTL(i.hesaplanan_yaklasik_maliyet) : "—"}
                          </button>
                        )}
                      </TableCell>
                      <TableCell className="px-1.5 text-right whitespace-nowrap">{i.yaklasik_maliyet ? formatTL(i.yaklasik_maliyet) : "—"}</TableCell>
                      <TableCell className="px-1.5 text-right font-bold text-[#1E3A5F] whitespace-nowrap">{i.muhtemel_kazanan_tutar ? formatTL(i.muhtemel_kazanan_tutar) : "—"}</TableCell>
                      <TableCell className="px-1.5 text-center whitespace-nowrap">{katSayisi}</TableCell>
                      <TableCell className="px-1.5 truncate max-w-[230px]" title={i.muhtemel_kazanan ?? ""}>
                        {mkKisa || "—"}
                        {mkTeklifTarihStr && <span className="text-gray-500 ml-1">· {mkTeklifTarihStr}</span>}
                      </TableCell>
                      <TableCell className="px-1.5 text-center whitespace-nowrap">
                        {i.has_manual_edits && <span className="text-[8px] bg-red-100 text-red-600 px-1 py-0.5 rounded font-semibold">DÜZ.</span>}
                      </TableCell>
                      <TableCell className="hidden md:table-cell px-1 text-center">
                        <div className="flex items-center justify-center gap-0.5">
                          <button type="button" onClick={() => gecmisYukle(i)} className="p-0.5 text-gray-400 hover:text-blue-600" title="Görüntüle">
                            <Eye size={12} />
                          </button>
                          {ySil && (
                            <button type="button" onClick={() => setSilOnay(i.id)} className="p-0.5 text-gray-400 hover:text-red-600" title="Sil">
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        {/* İş Grupları sekmesi kaldırıldı — tanımlamalar sayfasından yönetiliyor */}
      </Tabs>

      {/* ====================== DİALOGLAR ====================== */}

      {/* Yeni Katılımcı Dialog */}
      <Dialog open={yeniKatOpen} onOpenChange={setYeniKatOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Yeni Katılımcı Ekle</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1">
              <Label className="text-xs">Firma Adı <span className="text-red-500">*</span></Label>
              <input type="text" value={yeniKatFirma} onChange={(e) => setYeniKatFirma(e.target.value)}
                placeholder="Firma adı" className={selectClass + " w-full"} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Teklif Tutarı (TL) <span className="text-red-500">*</span></Label>
              <input type="text" inputMode="decimal" value={yeniKatTutar}
                onChange={(e) => setYeniKatTutar(formatParaInput(e.target.value))}
                placeholder="0,00" className={selectClass + " w-full"} />
            </div>
            <div className="flex gap-2 justify-end pt-2">
              <Button variant="outline" onClick={() => setYeniKatOpen(false)}>İptal</Button>
              <Button className="bg-emerald-600 hover:bg-emerald-700 text-white" onClick={yeniKatilimciEkle}>Ekle</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* İş Grubu Dialog */}
      <Dialog open={igDialogOpen} onOpenChange={setIgDialogOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>{igEditId ? "İş Grubu Düzenle" : "Yeni İş Grubu"}</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1">
              <Label className="text-xs">İş Grubu Adı <span className="text-red-500">*</span></Label>
              <input type="text" value={igAd} onChange={(e) => setIgAd(e.target.value)}
                placeholder="Örn: Yapım İşleri" className={selectClass + " w-full"} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">N Katsayısı <span className="text-red-500">*</span></Label>
              <select value={igN} onChange={(e) => setIgN(e.target.value)} className={selectClass + " w-full"}>
                <option value="1,00">N = 1,00 (Yapım)</option>
                <option value="1,20">N = 1,20 (Genel)</option>
              </select>
            </div>
            <div className="flex gap-2 justify-end pt-2">
              <Button variant="outline" onClick={() => setIgDialogOpen(false)}>İptal</Button>
              <Button className="bg-emerald-600 hover:bg-emerald-700 text-white" onClick={igKaydet}>
                {igEditId ? "Güncelle" : "Ekle"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* İş Grubu Silme Onayı */}
      <Dialog open={!!igSilOnay} onOpenChange={(o) => !o && setIgSilOnay(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>İş Grubunu Sil</DialogTitle></DialogHeader>
          <p className="text-sm text-gray-600 py-2">Bu iş grubunu silmek istediğinize emin misiniz?</p>
          <div className="flex gap-2 justify-end">
            <Button variant="outline" onClick={() => setIgSilOnay(null)}>İptal</Button>
            <Button variant="destructive" onClick={igSil}>Sil</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* İhale Silme Onayı */}
      {/* SATIR İŞLEM MENÜSÜ — telefonda basılı tutunca. İşlem sütunuyla aynı işler. */}
      {satirMenu && (
        <SagTikMenu
          x={satirMenu.x} y={satirMenu.y} onKapat={() => setSatirMenu(null)}
          baslik={satirMenu.i.is_adi ?? satirMenu.i.idare_adi ?? "İhale"}
        >
          <SagTikMaddesi simge={<Eye size={15} className="shrink-0 text-emerald-600" />}
            onClick={() => { gecmisYukle(satirMenu.i); setSatirMenu(null); }}>
            Görüntüle
          </SagTikMaddesi>
          {ySil && (
            <SagTikMaddesi tehlike simge={<Trash2 size={15} className="shrink-0" />}
              onClick={() => { setSilOnay(satirMenu.i.id); setSatirMenu(null); }}>
              Sil
            </SagTikMaddesi>
          )}
        </SagTikMenu>
      )}

      <Dialog open={!!silOnay} onOpenChange={(o) => !o && setSilOnay(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>İhaleyi Sil</DialogTitle></DialogHeader>
          <p className="text-sm text-gray-600 py-2">Bu ihale ve tüm katılımcı verileri silinecek. Emin misiniz?</p>
          <div className="flex gap-2 justify-end">
            <Button variant="outline" onClick={() => setSilOnay(null)}>İptal</Button>
            <Button variant="destructive" onClick={gecmisSil}>Sil</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Bildirimden gelişte PDF ÖNİZLEME — uygulama içi tam ekran (yeni pencere/gezinme YOK).
          ✕ → modal kapanır, ihale sınır değer sayfası altında hazır. İndir → dosya olarak kaydeder. */}
      {pdfOnizleme && (
        <div className="fixed inset-0 z-[1200] bg-black/70 flex flex-col">
          <div className="flex items-center justify-between gap-2 px-3 py-2 bg-white border-b shrink-0">
            <span className="text-sm font-semibold text-[#1E3A5F] truncate">Sınır Değer Analizi — PDF</span>
            <div className="flex items-center gap-2 shrink-0">
              <button type="button" onClick={() => { try { exportPDF(); } catch { /* sessiz */ } }}
                className="h-9 px-3 text-xs rounded-lg border border-gray-300 hover:bg-gray-50 flex items-center gap-1.5">
                <FileDown size={14} /> İndir
              </button>
              <button type="button"
                onClick={() => setPdfOnizleme(null)}
                className="h-9 w-9 rounded-lg border border-gray-300 hover:bg-gray-50 flex items-center justify-center text-gray-600 font-bold"
                title="Kapat — ihale sayfasına dön" aria-label="Kapat">✕</button>
            </div>
          </div>
          <PdfOnizlemeSayfalar data={pdfOnizleme.data} />
        </div>
      )}
    </div>
  );
}
