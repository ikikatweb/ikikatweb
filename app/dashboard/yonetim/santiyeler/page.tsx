// Şantiye listesi - Inline düzenleme (sadece gerçekleşen tutar), Yi-ÜFE hesaplamaları
"use client";

import { useEffect, useState, useCallback, useRef, useMemo } from "react";
import {
  getSantiyeler,
  toggleSantiyeDurum,
  updateSantiye,
  getTumOrtaklar,
  getTumSantiyeIsGruplari,
} from "@/lib/supabase/queries/santiyeler";
import type { SantiyeOrtagi, SantiyeIsGrubu } from "@/lib/supabase/types";
import { getYiUfeVerileri } from "@/lib/supabase/queries/yi-ufe";
import { getKesifArtisMap } from "@/lib/supabase/queries/iscilik-takibi";
import { getTanimlamalar, getDegerler } from "@/lib/supabase/queries/tanimlamalar";
import type { Tanimlama } from "@/lib/supabase/types";
import type { SantiyeWithRelations, YiUfe, SantiyeUpdate } from "@/lib/supabase/types";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import SantiyeForm from "@/components/shared/santiye-form";
import { NetsimRozet, netsimKaynakli } from "@/components/shared/netsim-rozet";
import { Plus, HardHat, Pencil, ArrowUp, ArrowDown, Download, Search, FileDown, FileSpreadsheet } from "lucide-react";
import { useAuth, useOturumFiltresi } from "@/hooks";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
// xlsx-js-style: standart xlsx hücre stilini (renk dolgusu) desteklemez —
// Excel çıktısı ekrandaki renklerle birebir olsun diye stilli sürüm kullanılır.
import * as XLSXStyle from "xlsx-js-style";
import { paletGetBg } from "@/lib/utils/renk-palet";
import toast from "react-hot-toast";
import { trAramaNormalize } from "@/lib/utils/isim";
import { dosyaUrl } from "@/lib/utils/dosya-url";
import { yerelBugun } from "@/lib/utils/tarih";

type Filtre = "tumu" | "aktif" | "tamamlandi" | "tasfiye" | "devir";
type SortDir = "asc" | "desc";
type SortConfig = { key: string; dir: SortDir };
type EditingCell = { id: string; field: string } | null;

function tr(s: string): string {
  return s.replace(/ğ/g, "g").replace(/Ğ/g, "G").replace(/ü/g, "u").replace(/Ü/g, "U")
    .replace(/ş/g, "s").replace(/Ş/g, "S").replace(/ö/g, "o").replace(/Ö/g, "O")
    .replace(/ç/g, "c").replace(/Ç/g, "C").replace(/ı/g, "i").replace(/İ/g, "I").replace(/—/g, "-");
}
function formatTarih(d: string | null) {
  if (!d) return "—";
  const dt = new Date(d + (d.length === 10 ? "T00:00:00" : ""));
  return `${String(dt.getDate()).padStart(2, "0")}.${String(dt.getMonth() + 1).padStart(2, "0")}.${dt.getFullYear()}`;
}
// Para birimi sembolü
function paraBirimiSembol(pb: string | null | undefined): string {
  if (pb === "USD") return "$";
  if (pb === "EUR") return "€";
  return "₺";
}
// Para formatla + sembol ile birlikte göster (sadece TRY değilse sembol ekler)
function formatParaIle(n: number | null, pb: string | null | undefined): string {
  if (n == null) return "—";
  const sembol = paraBirimiSembol(pb);
  const sayi = n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // TRY'de zaten satıra ₺ konmuyor, USD/EUR için sembol baş tarafa eklensin
  return pb && pb !== "TRY" ? `${sembol}${sayi}` : sayi;
}
function formatPara(n: number | null) {
  if (n == null) return "—";
  return n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function getYiUfeAyindaki(yiUfeData: YiUfe[], tarih: string | null): number | null {
  if (!tarih || yiUfeData.length === 0) return null;
  const d = new Date(tarih);
  return yiUfeData.find((v) => v.yil === d.getFullYear() && v.ay === d.getMonth() + 1)?.endeks ?? null;
}
// İhale/ilan tarihinden BİR ÖNCEKİ ayın Yi-ÜFE'si (sözleşme Yi-ÜFE'si)
function getYiUfeOncekiAy(yiUfeData: YiUfe[], tarih: string | null): number | null {
  if (!tarih || yiUfeData.length === 0) return null;
  const d = new Date(tarih);
  let yil = d.getFullYear();
  let ay = d.getMonth(); // getMonth() 0-based → Ocak=0, bu da 1-based'da bir önceki ay
  if (ay < 1) { ay = 12; yil -= 1; } // Ocak ise → önceki yılın Aralık'ı
  return yiUfeData.find((v) => v.yil === yil && v.ay === ay)?.endeks ?? null;
}
// Temel endeks: ilan tarihinden BİR SONRAKI ayın Yi-ÜFE'si
function getYiUfeSonrakiAy(yiUfeData: YiUfe[], tarih: string | null): number | null {
  if (!tarih || yiUfeData.length === 0) return null;
  const d = new Date(tarih);
  let yil = d.getFullYear();
  let ay = d.getMonth() + 2; // getMonth() 0-based + 2 = sonraki ay (1-based)
  if (ay > 12) { ay = 1; yil += 1; }
  return yiUfeData.find((v) => v.yil === yil && v.ay === ay)?.endeks ?? null;
}
function getGuncelYiUfe(yiUfeData: YiUfe[]): number | null {
  if (yiUfeData.length === 0) return null;
  return yiUfeData.reduce((max, v) => v.yil > max.yil || (v.yil === max.yil && v.ay > max.ay) ? v : max).endeks;
}

// Durum belirleme: geçici kabul tarihi varsa → kesin kabul bekliyor, tasfiye tarihi varsa → tasfiye
function getDurum(s: SantiyeWithRelations): string {
  if (s.devir_tarihi) return "Devir";
  if (s.tasfiye_tarihi) return "Tasfiye";
  if (s.kesin_kabul_tarihi) return "Tamamlandı";
  if (s.gecici_kabul_tarihi) return "Kesin Kabul Bekleniyor";
  return "Devam Ediyor";
}
function isDimmed(s: SantiyeWithRelations): boolean {
  return !!s.gecici_kabul_tarihi || !!s.kesin_kabul_tarihi || !!s.tasfiye_tarihi || !!s.devir_tarihi;
}

// Bir hex rengi belirli oran kadar koyulaştır (0-1 arası; 0.2 = %20 daha koyu)
function koyulastir(hex: string, oran: number = 0.2): string {
  const m = hex.match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return hex;
  const r = Math.max(0, Math.round(parseInt(m[1], 16) * (1 - oran)));
  const g = Math.max(0, Math.round(parseInt(m[2], 16) * (1 - oran)));
  const b = Math.max(0, Math.round(parseInt(m[3], 16) * (1 - oran)));
  const p = (n: number) => n.toString(16).padStart(2, "0");
  return `#${p(r)}${p(g)}${p(b)}`;
}

// Bir hex rengi belirli oran kadar açıklaştır (beyaza doğru karıştır)
function aciklastir(hex: string, oran: number = 0.2): string {
  const m = hex.match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return hex;
  const r = Math.round(parseInt(m[1], 16) * (1 - oran) + 255 * oran);
  const g = Math.round(parseInt(m[2], 16) * (1 - oran) + 255 * oran);
  const b = Math.round(parseInt(m[3], 16) * (1 - oran) + 255 * oran);
  const p = (n: number) => n.toString(16).padStart(2, "0");
  return `#${p(r)}${p(g)}${p(b)}`;
}

// Arka plan rengine göre uygun yazı rengi (beyaz/siyah) döner
function yaziRengi(hex: string): string {
  const m = hex.match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return "#000000";
  const r = parseInt(m[1], 16);
  const g = parseInt(m[2], 16);
  const b = parseInt(m[3], 16);
  // Göreceli parlaklık hesabı (ITU-R BT.601)
  const parlaklik = (r * 299 + g * 587 + b * 114) / 1000;
  return parlaklik > 155 ? "#000000" : "#FFFFFF";
}

// Dar tutulan sütunlar: değerin soldan N karakteri gösterilir, tamamı hücrenin title'ında durur.
const IS_GRUBU_KARAKTER = 15;
const EKAP_KARAKTER = 10;
function kisalt(deger: string, n: number): string {
  return deger.length > n ? deger.slice(0, n) + "…" : deger;
}

// Sütun başlıkları
const HEADER_LABELS: { key: string; label: string; twoLine?: boolean }[] = [
  { key: "sira_no", label: "Sıra No" },
  { key: "is_grubu", label: "İş Tanımları" },
  { key: "ekap_belge_no", label: "Ekap Belge No" },
  { key: "is_adi", label: "İşin Adı" },
  { key: "ihale_kayit_no", label: "İhale Kayıt No" },
  { key: "sozlesme_tarihi", label: "Sözleşme Tarihi" },
  { key: "ff_dahil_kalan", label: "F.F. Dahil\nKalan Tutar", twoLine: true },
  { key: "gerceklesen", label: "Sözl. Fiy.\nGerçekleşen", twoLine: true },
  { key: "gecici_kabul", label: "Geçici Kabul" },
  { key: "kesin_kabul", label: "Kesin Kabul" },
  { key: "is_deneyim", label: "İş Deneyim" },
  { key: "guncel_deneyim", label: "Güncel İş\nDeneyim Tutarı", twoLine: true },
  { key: "ff_yuzde", label: "Fiyat Farkı" },
];

type RowCalc = {
  sozYiUfe: number | null;
  ffBazYiUfe: number | null;
  enSonYiUfe: number | null;
  ffYuzde: number | null;
  ffDahilKalan: number | null;
  yiufeOrani: number | null; // güncelYiÜFE / sözleşmeYiÜFE
  guncelDeneyim: number | null;
};

export default function SantiyelerPage() {
  const { hasPermission } = useAuth();
  const yEkle = hasPermission("yonetim-santiyeler", "ekle");
  const yDuzenle = hasPermission("yonetim-santiyeler", "duzenle");
  const ySil = hasPermission("yonetim-santiyeler", "sil");
  const [santiyeler, setSantiyeler] = useState<SantiyeWithRelations[]>([]);
  const [ortaklarData, setOrtaklarData] = useState<(SantiyeOrtagi & { firmalar?: { firma_adi: string } })[]>([]);
  const [isGrupDagilimData, setIsGrupDagilimData] = useState<SantiyeIsGrubu[]>([]);
  const [ffKatsayi, setFfKatsayi] = useState<number>(1); // Fiyat farkı katsayı oranı (tanımlamalardan)
  const [yiUfeData, setYiUfeData] = useState<YiUfe[]>([]);
  // Şantiye id → keşif artışı tutarı (sözleşme bedeline eklenir)
  const [kesifArtisMap, setKesifArtisMap] = useState<Map<string, number>>(new Map());
  const [isGrupSiralama, setIsGrupSiralama] = useState<Map<string, number>>(new Map());
  const [isGruplari, setIsGruplari] = useState<string[]>([]);
  const [isGrubuRenkMap, setIsGrubuRenkMap] = useState<Map<string, string>>(new Map());
  const [loading, setLoading] = useState(true);
  // Filtreler oturum-içi: F5.te korunur, sayfadan cikip donunce sifirlanir.
  const [filtre, setFiltre] = useOturumFiltresi<Filtre>("yonetim-santiyeler:filtre", "aktif");
  const [isGrupFiltre, setIsGrupFiltre] = useOturumFiltresi<string>("yonetim-santiyeler:isgrup", "tumu");
  const [firmaFiltre, setFirmaFiltre] = useOturumFiltresi<string>("yonetim-santiyeler:firma", "tumu");
  const [arama, setArama] = useOturumFiltresi("yonetim-santiyeler:arama", "");
  const [sorts, setSorts] = useOturumFiltresi<SortConfig[]>("yonetim-santiyeler:sort", []);
  const [editing, setEditing] = useState<EditingCell>(null);
  const [editValue, setEditValue] = useState("");
  const [tasfiyeDialog, setTasfiyeDialog] = useState<string | null>(null);
  // İş düzenleme — kalem ikonuna tıklayınca dialog (pencere) olarak açılır
  const [duzenleSantiye, setDuzenleSantiye] = useState<SantiyeWithRelations | null>(null);
  // İş ekleme/düzenleme penceresi (ekleme: duzenleSantiye null; düzenleme: dolu)
  const [formAcik, setFormAcik] = useState(false);
  const [tasfiyeTarihi, setTasfiyeTarihi] = useState(yerelBugun());
  // Yi-ÜFE katsayı override: "" = en son otomatik, "yil-ay" = seçilen ay
  const [katsayiSeciliAy, setKatsayiSeciliAy] = useState<string>("");
  const inputRef = useRef<HTMLInputElement>(null);

  const loadData = useCallback(async () => {
    try {
      const [sData, yData, tData, oData, igData, ffKatData, kesifMap] = await Promise.all([
        getSantiyeler(), getYiUfeVerileri(), getTanimlamalar("is_tanimlari"),
        getTumOrtaklar().catch(() => []),
        getTumSantiyeIsGruplari().catch(() => []),
        getDegerler("fiyat_farki_katsayi_orani").catch(() => []),
        getKesifArtisMap().catch(() => new Map<string, number>()),
      ]);
      setKesifArtisMap(kesifMap);
      setSantiyeler((sData as SantiyeWithRelations[]) ?? []);
      setOrtaklarData(oData);
      setIsGrupDagilimData(igData);
      // Fiyat farkı katsayısını al (ilk değer, sayıya çevir)
      const katDeger = (ffKatData as string[]).find((v) => v !== "(boş)" && v.trim());
      if (katDeger) {
        const parsed = parseFloat(katDeger.replace(",", "."));
        if (!isNaN(parsed) && parsed > 0) setFfKatsayi(parsed);
      }
      setYiUfeData(yData ?? []);
      // İş grubu sıralama map'i ve liste
      const tItems = (tData as Tanimlama[]) ?? [];
      const sMap = new Map<string, number>();
      const rMap = new Map<string, string>();
      tItems.forEach((t, i) => {
        sMap.set(t.deger, i);
        if (t.renk) rMap.set(t.deger, t.renk);
      });
      setIsGrupSiralama(sMap);
      setIsGrubuRenkMap(rMap);
      setIsGruplari(tItems.map((t) => t.deger));
    } catch { toast.error("Veriler yüklenirken hata oluştu."); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);
  useEffect(() => { if (editing && inputRef.current) inputRef.current.focus(); }, [editing]);

  const otomatikYiUfe = getGuncelYiUfe(yiUfeData);
  // En son Yi-ÜFE ayını bul
  const enSonYiUfeAy = yiUfeData.length > 0
    ? yiUfeData.reduce((max, v) => v.yil > max.yil || (v.yil === max.yil && v.ay > max.ay) ? v : max)
    : null;
  // Yi-ÜFE ay seçenekleri (tarihe göre sıralı, en yeni üstte)
  // + en son açıklanan aydan bir sonraki ayı da ekle (son veriye ulaşmak için)
  const yiUfeAySecenekleri = useMemo(() => {
    const sirali = [...yiUfeData].sort((a, b) =>
      b.yil !== a.yil ? b.yil - a.yil : b.ay - a.ay,
    );
    // En son aydan bir sonraki ayı başa ekle
    if (enSonYiUfeAy) {
      let sonrakiYil = enSonYiUfeAy.yil;
      let sonrakiAy = enSonYiUfeAy.ay + 1;
      if (sonrakiAy > 12) { sonrakiAy = 1; sonrakiYil += 1; }
      // Zaten listede yoksa ekle (sanal ay — endeksi yok ama seçilince önceki ay = en son veri)
      if (!sirali.some((v) => v.yil === sonrakiYil && v.ay === sonrakiAy)) {
        sirali.unshift({ id: "sonraki-ay", yil: sonrakiYil, ay: sonrakiAy, endeks: 0, created_at: "" });
      }
    }
    return sirali;
  }, [yiUfeData, enSonYiUfeAy]);
  // Seçili ay: varsayılan = en son verinin bir sonraki ayı (böylece en son veri otomatik gelir)
  const varsayilanAyKey = enSonYiUfeAy
    ? (() => { let y = enSonYiUfeAy.yil; let a = enSonYiUfeAy.ay + 1; if (a > 12) { a = 1; y += 1; } return `${y}-${a}`; })()
    : "";
  const seciliAyKey = katsayiSeciliAy || varsayilanAyKey;
  // Bir önceki ayı hesapla
  const seciliParts = seciliAyKey.split("-").map(Number);
  let oncekiYil = seciliParts[0] ?? 0;
  let oncekiAy = (seciliParts[1] ?? 1) - 1;
  if (oncekiAy < 1) { oncekiAy = 12; oncekiYil -= 1; }
  const oncekiAyVeri = yiUfeData.find((v) => v.yil === oncekiYil && v.ay === oncekiAy);
  const guncelYiUfe = oncekiAyVeri?.endeks ?? otomatikYiUfe;

  // ortakOrani: null ise şantiyenin kendi ortaklik_orani kullanılır
  function calc(s: SantiyeWithRelations, ortakOrani?: number | null): RowCalc {
    // Güncel Deneyim için: ihale tarihinden BİR ÖNCEKİ ayın endeksi
    const sozYiUfe = getYiUfeOncekiAy(yiUfeData, s.ihale_tarihi);
    // Fiyat Farkı için: ihale tarihinin BULUNDUĞU ayın endeksi
    const ffBazYiUfe = getYiUfeAyindaki(yiUfeData, s.ihale_tarihi);

    // En son Yi-ÜFE (Fiyat Farkı için): aktifse en son açıklanan, tasfiye varsa o tarihteki
    let enSonYiUfe: number | null = null;
    if (s.tasfiye_tarihi) {
      enSonYiUfe = getYiUfeAyindaki(yiUfeData, s.tasfiye_tarihi) ?? guncelYiUfe;
    } else if (!s.gecici_kabul_tarihi && !s.kesin_kabul_tarihi) {
      enSonYiUfe = guncelYiUfe;
    }

    // FF hesaplanmıyorsa (kullanıcı işaretlemedi) → fiyat farkı uygulanmaz
    const ffUygula = (s.ff_hesaplanacak ?? true);

    // Fiyat Farkı = ((enSonYiUfe / ihale ayı Yi-ÜFE) - 1) × fiyatFarkıKatsayı
    // (FF kapalıysa null → "—" göster)
    const ffYuzde = ffUygula && enSonYiUfe && ffBazYiUfe ? ((enSonYiUfe / ffBazYiUfe) - 1) * ffKatsayi * 100 : null;

    // FF Dahil Kalan sadece devam eden işlerde gösterilir
    // Geçici kabul, kesin kabul, devir veya tasfiye tarihi varsa null
    // Efektif sözleşme bedeli = sözleşme + keşif artışı (varsa)
    const devamEdiyor = !s.gecici_kabul_tarihi && !s.kesin_kabul_tarihi && !s.devir_tarihi && !s.tasfiye_tarihi;
    const kesifArtisi = kesifArtisMap.get(s.id) ?? 0;
    const efektifSozlesme = s.sozlesme_bedeli != null ? s.sozlesme_bedeli + kesifArtisi : null;
    const kalan = devamEdiyor && efektifSozlesme != null && s.sozlesme_fiyatlariyla_gerceklesen != null
      ? efektifSozlesme - s.sozlesme_fiyatlariyla_gerceklesen : null;
    // FF açıksa: kalan × (1 + FF%/100). FF kapalıysa: sadece kalan (sözleşme + keşif − gerçekleşen)
    const ffDahilKalan = kalan != null
      ? (ffYuzde != null ? kalan * (ffYuzde / 100) + kalan : kalan)
      : null;

    // Yi-ÜFE oranı (güncel / sözleşme) — İş Deneyim hesabı için her zaman güncel Yi-ÜFE kullanılır
    const yiufeOrani = guncelYiUfe && sozYiUfe ? guncelYiUfe / sozYiUfe : null;

    // Güncel İş Deneyim — ortakOrani parametresi öncelikli, yoksa şantiyenin kendi oranı
    const oran = ortakOrani ?? s.ortaklik_orani;
    const guncelDeneyim = yiufeOrani && s.sozlesme_fiyatlariyla_gerceklesen && oran
      ? yiufeOrani * s.sozlesme_fiyatlariyla_gerceklesen * oran / 100 : null;

    return { sozYiUfe, ffBazYiUfe, enSonYiUfe, ffYuzde, ffDahilKalan, yiufeOrani, guncelDeneyim };
  }

  // Sıralama
  function handleSort(key: string) {
    setSorts((prev) => {
      const idx = prev.findIndex((s) => s.key === key);
      if (idx === prev.length - 1 && idx >= 0) {
        const n = [...prev]; n[idx] = { key, dir: prev[idx].dir === "asc" ? "desc" : "asc" }; return n;
      }
      if (idx >= 0) return [...prev.filter((s) => s.key !== key), { key, dir: "asc" }];
      return [...(prev.length >= 2 ? [prev[prev.length - 1]] : prev), { key, dir: "asc" }];
    });
  }

  function sortData(data: SantiyeWithRelations[]) {
    return [...data].sort((a, b) => {
      // Kullanıcı sıralaması varsa uygula
      if (sorts.length > 0) {
        for (const sort of sorts) {
          const va = getSortVal(a, sort.key);
          const vb = getSortVal(b, sort.key);
          const cmp = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb), "tr");
          if (cmp !== 0) return sort.dir === "asc" ? cmp : -cmp;
        }
        return 0;
      }

      // Varsayılan sıralama: iş grubu sırası → sözleşme tarihi (en eski üstte, en yeni altta)
      const sa = isGrupSiralama.get(a.is_grubu ?? "") ?? 999;
      const sb = isGrupSiralama.get(b.is_grubu ?? "") ?? 999;
      if (sa !== sb) return sa - sb;
      // Aynı iş grubunda: sözleşme tarihine göre artan (en eski üstte)
      const ta = a.sozlesme_tarihi ?? "";
      const tb = b.sozlesme_tarihi ?? "";
      // Tarihi boş olanlar en sonda
      if (!ta && tb) return 1;
      if (ta && !tb) return -1;
      if (ta !== tb) return ta.localeCompare(tb);
      return 0;
    });
  }

  function getSortVal(s: SantiyeWithRelations, key: string): string | number {
    const c = calc(s);
    const map: Record<string, string | number> = {
      sira_no: s.sira_no, is_grubu: s.is_grubu ?? "", ekap_belge_no: s.ekap_belge_no ?? "",
      is_adi: s.is_adi, ihale_kayit_no: s.ihale_kayit_no ?? "", sozlesme_tarihi: s.sozlesme_tarihi ?? "",
      ff_dahil_kalan: c.ffDahilKalan ?? 0, gerceklesen: s.sozlesme_fiyatlariyla_gerceklesen ?? 0,
      gecici_kabul: s.gecici_kabul_tarihi ?? "", kesin_kabul: s.kesin_kabul_tarihi ?? "",
      is_deneyim: s.is_deneyim_url ? 1 : 0, durum: s.durum,
      guncel_deneyim: c.guncelDeneyim ?? 0, ff_yuzde: c.ffYuzde ?? 0,
    };
    return map[key] ?? "";
  }

  // Inline düzenleme (sadece gerçekleşen tutar)
  // Geçici kabul yapılmış işler tamamlandı kabul edilir; tutar değişikliğine sessizce kapalıdır.
  function handleGerceklesenClick(id: string, raw: number | null, kilitli: boolean) {
    if (!yDuzenle) { toast.error("Düzenleme yetkiniz yok."); return; }
    if (kilitli) return; // Geçici kabul yapıldı — sessizce yoksay
    setEditing({ id, field: "sozlesme_fiyatlariyla_gerceklesen" });
    setEditValue(raw != null ? formatPara(raw) : "");
  }

  async function saveEdit() {
    if (!editing) return;
    if (!yDuzenle) { toast.error("Düzenleme yetkiniz yok."); return; }
    // editKey formatı: "santiyeId-oran" veya "santiyeId-ana"
    const santiyeId = editing.id.replace(/-[^-]+$/, "");
    const cleaned = editValue.replace(/\./g, "").replace(",", ".").replace(/[^\d.-]/g, "");
    const value = cleaned ? parseFloat(cleaned) : null;
    try {
      await updateSantiye(santiyeId, { sozlesme_fiyatlariyla_gerceklesen: value } as SantiyeUpdate);
      // Aynı şantiye tüm firma gruplarında gösterilir — hepsinde güncellenir
      setSantiyeler((prev) => prev.map((s) => s.id === santiyeId ? { ...s, sozlesme_fiyatlariyla_gerceklesen: value } : s));
    } catch { toast.error("Güncelleme hatası."); }
    setEditing(null);
  }

  function santiyeExportPDF() {
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const pageW = doc.internal.pageSize.getWidth();

    // Sol üst: başlık
    doc.setFont("helvetica", "bold"); doc.setFontSize(12);
    doc.text("Santiyeler", 14, 12);

    // Sağ üst: Yi-ÜFE bilgisi — ekrandaki seçili ay + bir önceki ayın değeri
    const ayAdlariFull = ["Ocak","Subat","Mart","Nisan","Mayis","Haziran","Temmuz","Agustos","Eylul","Ekim","Kasim","Aralik"];
    const seciliAyNum = seciliParts[1] ?? 1;
    const seciliYilNum = seciliParts[0] ?? 0;
    const seciliAyAdi = `${ayAdlariFull[(seciliAyNum - 1)] ?? ""} ${seciliYilNum}`;
    const yiUfeStr = guncelYiUfe != null ? guncelYiUfe.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "-";
    doc.setFontSize(9); doc.setFont("helvetica", "bold");
    doc.text(`Yi-UFE Orani: ${seciliAyAdi} ${yiUfeStr}`, pageW - 14, 11, { align: "right" });
    doc.setFont("helvetica", "normal");

    // Kolon sırası EKRANDAKİ tabloyla birebir (önceden Durum 4. sıradaydı, sayfada 12.)
    const head = [[
      tr("Sira No"), tr("Is Tanimlari"), "Ekap Belge No", tr("Isin Adi"),
      tr("Ihale Kayit No"), tr("Sozlesme Tarihi"),
      "F.F. Dahil\nKalan Tutar", tr("Sozl. Fiy.\nGerceklesen"),
      tr("Gecici Kabul"), "Kesin Kabul", tr("Is Deneyim"), "Durum",
      tr("Guncel Is\nDeneyim Tutari"), tr("Fiyat Farki"),
    ]];

    // hex → [r,g,b] (jsPDF renkleri için)
    const rgb = (hex: string | null | undefined, varsayilan: [number, number, number]): [number, number, number] => {
      const m = (hex ?? "").match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
      if (!m) return varsayilan;
      return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
    };
    // PDF fontu ₺/€ basamıyor — para gösterimini ASCII'ye indir (sayfadaki sayıyla aynı)
    const paraPdf = (n: number | null, pb: string | null | undefined) =>
      n == null ? "—" : `${pb === "USD" ? "$" : pb === "EUR" ? "EUR " : ""}${formatPara(n)}`;

    let startY = 20;

    for (const grup of firmaGruplari) {
      // Firma başlığı — sayfadaki gibi FİRMA RENGİNDE, siyah yazı, ortalı
      const firmaRgb = rgb(grup.firmaRenk, [21, 45, 74]);
      doc.setFillColor(firmaRgb[0], firmaRgb[1], firmaRgb[2]);
      doc.rect(14, startY, pageW - 28, 6, "F");
      doc.setFont("helvetica", "bold"); doc.setFontSize(8); doc.setTextColor(0, 0, 0);
      doc.text(tr(grup.firmaAdi), pageW / 2, startY + 4, { align: "center" });
      doc.setFont("helvetica", "normal");

      // Satır zemin renkleri (iş grubu) + durum rozet renkleri — didParseCell'de uygulanır
      const satirZemin: ([number, number, number] | null)[] = [];
      const durumZemin: [number, number, number][] = [];

      const body: string[][] = [];
      for (let si = 0; si < grup.satirlar.length; si++) {
        const satir = grup.satirlar[si];
        const s = satir.santiye;
        const c = calc(s, satir.ortakOrani);
        const isGrubuRengi = isGrubuRenkMap.get(s.is_grubu ?? "");
        satirZemin.push(isGrubuRengi ? rgb(isGrubuRengi, [255, 255, 255]) : null);
        durumZemin.push(
          s.devir_tarihi ? [168, 85, 247] : s.tasfiye_tarihi ? [239, 68, 68]
            : s.kesin_kabul_tarihi ? [107, 114, 128] : s.gecici_kabul_tarihi ? [202, 138, 4] : [22, 163, 74],
        );
        body.push([
          String(si + 1),
          tr(s.is_grubu ?? "—"),
          s.ekap_belge_no ?? "—",
          tr(s.is_adi),
          s.ihale_kayit_no ?? "—",
          formatTarih(s.sozlesme_tarihi),
          paraPdf(c.ffDahilKalan, s.para_birimi),
          paraPdf(s.sozlesme_fiyatlariyla_gerceklesen, s.para_birimi),
          formatTarih(s.gecici_kabul_tarihi),
          formatTarih(s.kesin_kabul_tarihi),
          s.tasfiye_tarihi ? "—" : s.is_deneyim_url ? "Var" : "Yok",
          tr(getDurum(s)),
          paraPdf(c.guncelDeneyim, s.para_birimi),
          c.ffYuzde != null ? `%${c.ffYuzde.toFixed(2)}` : "—",
        ]);
      }

      // Tablo başlığı — sayfadaki gibi firma renginin AÇIKLAŞTIRILMIŞI, siyah yazı
      const baslikRgb = rgb(aciklastir(grup.firmaRenk ?? "#152d4a", 0.25), [200, 214, 229]);

      autoTable(doc, {
        startY: startY + 7, head, body,
        styles: { fontSize: 5.5, cellPadding: 1, halign: "center", textColor: [0, 0, 0] },
        headStyles: { fillColor: baslikRgb, textColor: [0, 0, 0], fontSize: 5.5, halign: "center" },
        columnStyles: {
          0: { cellWidth: 8 },                  // Sıra No (sayfada en dar)
          3: { cellWidth: 34, halign: "left" }, // İşin Adı (sayfada en geniş)
          6: { halign: "right" },               // F.F. Dahil Kalan
          7: { halign: "right" },               // Sözl. Fiy. Gerçekleşen
          12: { halign: "right" },              // Güncel İş Deneyim
        },
        // Satır zemini = iş grubu rengi; Durum ve İş Deneyim = sayfadaki rozet renkleri
        didParseCell: (data) => {
          if (data.section !== "body") return;
          const zemin = satirZemin[data.row.index];
          if (zemin) data.cell.styles.fillColor = zemin;
          if (data.column.index === 11) {
            data.cell.styles.fillColor = durumZemin[data.row.index];
            data.cell.styles.textColor = [255, 255, 255];
            data.cell.styles.fontStyle = "bold";
          }
          if (data.column.index === 10) {
            const v = (data.cell.text[0] ?? "").trim();
            if (v === "Var") { data.cell.styles.fillColor = [22, 163, 74]; data.cell.styles.textColor = [255, 255, 255]; data.cell.styles.fontStyle = "bold"; }
            else if (v === "Yok") { data.cell.styles.fillColor = [241, 245, 249]; data.cell.styles.textColor = [15, 23, 42]; }
          }
        },
      });

      startY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 5;

      // Sayfa taşarsa yeni sayfa
      if (startY > doc.internal.pageSize.getHeight() - 15) {
        doc.addPage();
        startY = 15;
      }
    }
    doc.save("santiyeler.pdf");
  }

  // Excel: EKRANDAKİ tabloyla birebir — aynı 14 kolon/sıra, firma renkli başlık,
  // açıklaştırılmış tablo başlığı, iş grubu renkli satırlar, durum/iş deneyim rozet renkleri.
  // Kolon genişlikleri sayfadaki px oranlarına göre (İşin Adı en geniş, Sıra No en dar).
  function santiyeExportExcel() {
    // Sayfadaki min/max-w px değerlerinin karakter birimine oranlı karşılığı
    const KOLONLAR: { label: string; wch: number }[] = [
      { label: "Sıra No", wch: 6 },
      { label: "İş Tanımları", wch: 13 },
      { label: "Ekap Belge No", wch: 13 },
      { label: "İşin Adı", wch: 20 },
      { label: "İhale Kayıt No", wch: 13 },
      { label: "Sözleşme Tarihi", wch: 13 },
      { label: "F.F. Dahil\nKalan Tutar", wch: 15 },
      { label: "Sözl. Fiy.\nGerçekleşen", wch: 15 },
      { label: "Geçici Kabul", wch: 13 },
      { label: "Kesin Kabul", wch: 13 },
      { label: "İş Deneyim", wch: 11 },
      { label: "Durum", wch: 13 },
      { label: "Güncel İş\nDeneyim Tutarı", wch: 16 },
      { label: "Fiyat Farkı", wch: 11 },
    ];
    const N = KOLONLAR.length;
    const hx = (h: string | null | undefined, varsayilan: string) =>
      (h ?? varsayilan).replace("#", "").toUpperCase();
    // Para hücresi: SAYI olarak yazılır (toplanabilir) ama sayfadaki gibi görünür.
    // TRY sembolsüz, USD/EUR sembol önde — formatParaIle ile aynı gösterim.
    const paraFmt = (pb: string | null | undefined) =>
      pb === "USD" ? '"$"#,##0.00' : pb === "EUR" ? '"€"#,##0.00' : "#,##0.00";
    const kenar = {
      top: { style: "thin", color: { rgb: "D1D5DB" } },
      bottom: { style: "thin", color: { rgb: "D1D5DB" } },
      left: { style: "thin", color: { rgb: "D1D5DB" } },
      right: { style: "thin", color: { rgb: "D1D5DB" } },
    } as const;

    type Hucre = { v: string | number; t: "s" | "n"; z?: string; s?: Record<string, unknown> };
    const satirlar: Hucre[][] = [];
    const merges: { s: { r: number; c: number }; e: { r: number; c: number } }[] = [];

    for (const grup of firmaGruplari) {
      const firmaHex = hx(grup.firmaRenk, "#152d4a");
      const baslikHex = hx(aciklastir(grup.firmaRenk ?? "#152d4a", 0.25), "#152d4a");

      // 1) Firma başlığı — tüm kolonlar boyunca birleştirilmiş, firma renginde (sayfadaki gibi siyah yazı)
      merges.push({ s: { r: satirlar.length, c: 0 }, e: { r: satirlar.length, c: N - 1 } });
      satirlar.push([
        {
          v: grup.firmaAdi, t: "s",
          s: {
            fill: { patternType: "solid", fgColor: { rgb: firmaHex } },
            font: { bold: true, sz: 12, color: { rgb: "000000" } },
            alignment: { horizontal: "center", vertical: "center" },
            border: kenar,
          },
        },
        ...Array.from({ length: N - 1 }, () => ({
          v: "", t: "s" as const,
          s: { fill: { patternType: "solid", fgColor: { rgb: firmaHex } }, border: kenar },
        })),
      ]);

      // 2) Tablo başlığı — firma renginin açıklaştırılmışı (sayfadaki gibi her grupta tekrarlanır)
      satirlar.push(
        KOLONLAR.map((k) => ({
          // \n korunur — wrapText ile Excel'de sayfadaki gibi iki satıra bölünür
          v: k.label, t: "s" as const,
          s: {
            fill: { patternType: "solid", fgColor: { rgb: baslikHex } },
            font: { bold: true, sz: 10, color: { rgb: "000000" } },
            alignment: { horizontal: "center", vertical: "center", wrapText: true },
            border: kenar,
          },
        })),
      );

      // 3) Veri satırları — arka plan İŞ GRUBU rengi (sayfadaki satır rengiyle aynı), yazı siyah
      for (let i = 0; i < grup.satirlar.length; i++) {
        const satir = grup.satirlar[i];
        const s = satir.santiye;
        const c = calc(s, satir.ortakOrani);
        const isGrubuRengi = isGrubuRenkMap.get(s.is_grubu ?? "");
        const zeminHex = isGrubuRengi ? hx(isGrubuRengi, "#FFFFFF") : "FFFFFF";
        const zemin = { patternType: "solid", fgColor: { rgb: zeminHex } };
        const ortak = { fill: zemin, font: { sz: 10, color: { rgb: "000000" } }, border: kenar };
        const metin = (v: string, hiza: "left" | "center" | "right" = "center", kalin = false): Hucre => ({
          v, t: "s",
          s: { ...ortak, font: { ...ortak.font, bold: kalin }, alignment: { horizontal: hiza, vertical: "center" } },
        });
        const para = (n: number | null): Hucre =>
          n == null
            ? metin("—", "right")
            : { v: n, t: "n", z: paraFmt(s.para_birimi), s: { ...ortak, alignment: { horizontal: "right", vertical: "center" } } };
        // Rozet hücresi — sayfadaki Badge renkleriyle aynı (beyaz yazı)
        const rozet = (v: string, hex: string, yazi = "FFFFFF"): Hucre => ({
          v, t: "s",
          s: {
            fill: { patternType: "solid", fgColor: { rgb: hex } },
            font: { bold: true, sz: 10, color: { rgb: yazi } },
            alignment: { horizontal: "center", vertical: "center" },
            border: kenar,
          },
        });
        // Durum rengi — sayfadaki durumColor ile birebir
        const durumHex = s.devir_tarihi ? "A855F7" : s.tasfiye_tarihi ? "EF4444"
          : s.kesin_kabul_tarihi ? "6B7280" : s.gecici_kabul_tarihi ? "CA8A04" : "16A34A";

        satirlar.push([
          metin(String(i + 1)),
          metin(s.is_grubu ?? "—", "center", true),
          metin(s.ekap_belge_no ?? "—"),
          metin(s.is_adi, "left"),
          metin(s.ihale_kayit_no ?? "—"),
          metin(formatTarih(s.sozlesme_tarihi)),
          para(c.ffDahilKalan),
          para(s.sozlesme_fiyatlariyla_gerceklesen),
          metin(formatTarih(s.gecici_kabul_tarihi)),
          metin(formatTarih(s.kesin_kabul_tarihi)),
          // İş Deneyim: tasfiyede "—", varsa yeşil "Var", yoksa gri "Yok" (sayfadaki Badge'ler)
          s.tasfiye_tarihi ? metin("—") : s.is_deneyim_url ? rozet("Var", "16A34A") : rozet("Yok", "F1F5F9", "0F172A"),
          rozet(getDurum(s), durumHex),
          para(c.guncelDeneyim),
          metin(c.ffYuzde != null ? `%${c.ffYuzde.toFixed(2)}` : "—"),
        ]);
      }

      // Gruplar arasında boş ayırıcı satır (sayfadaki kart aralığı gibi)
      satirlar.push(Array.from({ length: N }, () => ({ v: "", t: "s" as const })));
    }

    const ws = XLSXStyle.utils.aoa_to_sheet(satirlar.map((r) => r.map((h) => h.v)));
    // Stilleri ve sayı formatlarını hücrelere uygula
    for (let r = 0; r < satirlar.length; r++) {
      for (let c = 0; c < satirlar[r].length; c++) {
        const kaynak = satirlar[r][c];
        const ref = XLSXStyle.utils.encode_cell({ r, c });
        if (!ws[ref]) ws[ref] = { v: kaynak.v, t: kaynak.t };
        ws[ref].t = kaynak.t;
        if (kaynak.z) ws[ref].z = kaynak.z;
        if (kaynak.s) ws[ref].s = kaynak.s;
      }
    }
    ws["!cols"] = KOLONLAR.map((k) => ({ wch: k.wch }));
    ws["!merges"] = merges;
    // Firma başlığı ve tablo başlığı satırlarını biraz yüksek tut (sayfadaki gibi)
    ws["!rows"] = satirlar.map((_, r) => {
      const firmaBaslik = merges.some((m) => m.s.r === r);
      return { hpt: firmaBaslik ? 22 : r > 0 && merges.some((m) => m.s.r === r - 1) ? 28 : 16 };
    });

    const wb = XLSXStyle.utils.book_new();
    XLSXStyle.utils.book_append_sheet(wb, ws, "Is Deneyim Belgeleri");
    XLSXStyle.writeFile(wb, "is-deneyim-belgeleri.xlsx");
  }

  // Durum: sadece düzenle butonu, dropdown kaldırıldı
  // Geçici kabul tarihi girilince otomatik durum değişir
  // Tasfiye sadece düzenle sayfasından veya tasfiye dialog ile

  async function handleTasfiyeOnayla() {
    if (!tasfiyeDialog) return;
    try {
      await toggleSantiyeDurum(tasfiyeDialog, "tasfiye");
      await updateSantiye(tasfiyeDialog, { tasfiye_tarihi: tasfiyeTarihi });
      setSantiyeler((prev) => prev.map((s) => s.id === tasfiyeDialog ? { ...s, durum: "tasfiye" as const, tasfiye_tarihi: tasfiyeTarihi } : s));
      toast.success("İş tasfiye olarak güncellendi.");
    } catch { toast.error("Hata oluştu."); }
    setTasfiyeDialog(null);
  }

  // Firma listesi (benzersiz)
  const firmaListesi = useMemo(() => {
    const set = new Set<string>();
    for (const s of santiyeler) if (s.firmalar?.firma_adi) set.add(s.firmalar.firma_adi);
    return Array.from(set).sort((a, b) => a.localeCompare(b, "tr"));
  }, [santiyeler]);

  // Filtre + Arama + İş Tanımları
  const filtrelenmis = sortData(santiyeler.filter((s) => {
    // Durum filtresi
    if (filtre === "aktif" && (s.gecici_kabul_tarihi || s.kesin_kabul_tarihi || s.tasfiye_tarihi || s.devir_tarihi)) return false;
    if (filtre === "tamamlandi" && (!(s.gecici_kabul_tarihi || s.kesin_kabul_tarihi) || s.tasfiye_tarihi || s.devir_tarihi)) return false;
    if (filtre === "tasfiye" && !s.tasfiye_tarihi) return false;
    if (filtre === "devir" && !s.devir_tarihi) return false;
    // İş grubu filtresi
    if (isGrupFiltre !== "tumu" && s.is_grubu !== isGrupFiltre) return false;
    // Firma filtresi
    if (firmaFiltre !== "tumu" && (s.firmalar?.firma_adi ?? "") !== firmaFiltre) return false;
    // Arama
    if (arama.trim()) {
      const q = trAramaNormalize(arama);
      const text = trAramaNormalize([
        s.is_adi, s.is_grubu, s.ihale_kayit_no, s.ekap_belge_no,
        s.firmalar?.firma_adi,
        formatTarih(s.sozlesme_tarihi),
        formatTarih(s.gecici_kabul_tarihi),
        formatTarih(s.kesin_kabul_tarihi),
        s.sozlesme_bedeli != null ? s.sozlesme_bedeli.toLocaleString("tr-TR") : null,
      ].filter(Boolean).join(" "));
      return text.includes(q);
    }
    return true;
  }));

  // Ortaklar map: santiye_id → ortaklar listesi
  const ortaklarMap = useMemo(() => {
    const m = new Map<string, (SantiyeOrtagi & { firmalar?: { firma_adi: string } })[]>();
    for (const o of ortaklarData) {
      if (!m.has(o.santiye_id)) m.set(o.santiye_id, []);
      m.get(o.santiye_id)!.push(o);
    }
    return m;
  }, [ortaklarData]);

  // İş grubu dağılım map: santiye_id → SantiyeIsGrubu[]
  const isGrupDagilimMap = useMemo(() => {
    const m = new Map<string, SantiyeIsGrubu[]>();
    for (const ig of isGrupDagilimData) {
      if (!m.has(ig.santiye_id)) m.set(ig.santiye_id, []);
      m.get(ig.santiye_id)!.push(ig);
    }
    return m;
  }, [isGrupDagilimData]);

  // Firmaya göre grupla — ortak girişim olan işler her ortak firma için ayrı satır
  type TabloSatir = { santiye: SantiyeWithRelations; ortakOrani: number | null; ortakFirmaAdi: string | null };
  const firmaGruplari: { firmaAdi: string; firmaRenk: string | null; satirlar: TabloSatir[] }[] = [];
  const firmaGrupMap = new Map<string, { satirlar: TabloSatir[]; renk: string | null }>();

  for (const s of filtrelenmis) {
    const anaFirma = s.firmalar?.firma_adi ?? "Firma Belirtilmemiş";
    const anaFirmaRenk = s.firmalar?.renk ?? null;
    const ortaklar = ortaklarMap.get(s.id) ?? [];

    // Ana firma satırı (kendi ortaklık oranı ile)
    const anaKey = anaFirma;
    if (!firmaGrupMap.has(anaKey)) firmaGrupMap.set(anaKey, { satirlar: [], renk: anaFirmaRenk });
    firmaGrupMap.get(anaKey)!.satirlar.push({ santiye: s, ortakOrani: s.ortaklik_orani, ortakFirmaAdi: null });

    // Ortak girişim varsa: her ortak firma için de ayrı satır
    if (s.is_ortak_girisim && ortaklar.length > 0) {
      for (const o of ortaklar) {
        const ortakFirma = o.firmalar?.firma_adi ?? "Ortak Firma";
        const ortakFirmaRenk = (o.firmalar as { renk?: string | null })?.renk ?? null;
        if (!firmaGrupMap.has(ortakFirma)) firmaGrupMap.set(ortakFirma, { satirlar: [], renk: ortakFirmaRenk });
        firmaGrupMap.get(ortakFirma)!.satirlar.push({ santiye: s, ortakOrani: o.oran, ortakFirmaAdi: ortakFirma });
      }
    }
  }
  // Firma sıralaması: firmalar tablosundaki sira_no'ya göre
  for (const [firmaAdi, grupData] of Array.from(firmaGrupMap.entries()).sort(([, a], [, b]) => {
    const siraA = a.satirlar[0]?.santiye?.firmalar?.sira_no ?? 999;
    const siraB = b.satirlar[0]?.santiye?.firmalar?.sira_no ?? 999;
    if (siraA !== siraB) return siraA - siraB;
    return a.satirlar[0]?.santiye?.firmalar?.firma_adi?.localeCompare(b.satirlar[0]?.santiye?.firmalar?.firma_adi ?? "", "tr") ?? 0;
  })) {
    grupData.satirlar.sort((a, b) => {
      const sa = isGrupSiralama.get(a.santiye.is_grubu ?? "") ?? 999;
      const sb = isGrupSiralama.get(b.santiye.is_grubu ?? "") ?? 999;
      return sa - sb;
    });
    firmaGruplari.push({ firmaAdi, firmaRenk: grupData.renk, satirlar: grupData.satirlar });
  }

  return (
    <div>
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between mb-4 gap-3">
        <h1 className="text-2xl font-bold text-[#1E3A5F]">İş Deneyim Belgeleri</h1>
        <div className="flex items-center gap-3 flex-wrap">
          {/* İhale İlan Daveti Tarihi — ay seçilir, bir önceki ayın Yi-ÜFE'si kullanılır */}
          <div className="flex items-center gap-2 bg-white border border-gray-200 rounded-lg px-3 py-1.5">
            <div className="text-[10px] text-gray-500 leading-tight">
              <div className="font-semibold text-[#1E3A5F]">İhale İlan Daveti Tarihi</div>
            </div>
            <select
              value={seciliAyKey}
              onChange={(e) => setKatsayiSeciliAy(e.target.value)}
              className="h-8 rounded border border-input bg-white px-2 text-xs outline-none focus:border-ring focus:ring-2 focus:ring-ring/50"
            >
              {yiUfeAySecenekleri.map((v) => {
                const ayAdi = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"][v.ay - 1];
                return (
                  <option key={`${v.yil}-${v.ay}`} value={`${v.yil}-${v.ay}`}>
                    {ayAdi} {v.yil}
                  </option>
                );
              })}
            </select>
            <div className="text-right">
              <div className="text-sm font-bold text-[#1E3A5F]">
                {guncelYiUfe !== null ? guncelYiUfe.toLocaleString("tr-TR", { maximumFractionDigits: 2 }) : "—"}
              </div>
              <div className="text-[9px] text-gray-400">
                {oncekiAyVeri ? `${["Oca","Şub","Mar","Nis","May","Haz","Tem","Ağu","Eyl","Eki","Kas","Ara"][oncekiAy - 1]} ${oncekiYil}` : "—"} Yi-ÜFE
              </div>
            </div>
            {katsayiSeciliAy && katsayiSeciliAy !== varsayilanAyKey && (
              <button
                type="button"
                onClick={() => setKatsayiSeciliAy("")}
                className="text-[10px] text-red-500 hover:text-red-700 font-semibold"
                title="En son aya dön"
              >
                Sıfırla
              </button>
            )}
          </div>
          <Button variant="outline" size="sm" onClick={santiyeExportPDF} disabled={filtrelenmis.length === 0}>
            <FileDown size={14} className="mr-1" /> PDF
          </Button>
          <Button variant="outline" size="sm" onClick={santiyeExportExcel} disabled={filtrelenmis.length === 0}>
            <FileSpreadsheet size={14} className="mr-1" /> Excel
          </Button>
          {yEkle && (
            <Button className="bg-[#F97316] hover:bg-[#ea580c] text-white"
              onClick={() => { setDuzenleSantiye(null); setFormAcik(true); }}>
              <Plus size={16} className="mr-1" /> Yeni İş Ekle
            </Button>
          )}
        </div>
      </div>

      <div className="flex gap-2 mb-4 flex-wrap">
        {([
          { key: "tumu", label: "Tümü" }, { key: "aktif", label: "Aktif" },
          { key: "tamamlandi", label: "Tamamlandı" }, { key: "tasfiye", label: "Tasfiye" }, { key: "devir", label: "Devir" },
        ] as { key: Filtre; label: string }[]).map((f) => (
          <Button key={f.key} variant={filtre === f.key ? "default" : "outline"} size="sm"
            onClick={() => setFiltre(f.key)} className={filtre === f.key ? "bg-[#64748B]" : ""}>
            {f.label}
          </Button>
        ))}
        {sorts.length > 0 && (
          <Button variant="ghost" size="sm" onClick={() => setSorts([])} className="text-red-500 text-xs">Sıralamayı Temizle</Button>
        )}
      </div>

      {/* Arama + İş Tanımları Filtresi */}
      <div className="flex flex-col sm:flex-row gap-2 mb-4">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <Input placeholder="İş adı, ihale kayıt no, firma ile ara..." value={arama} onChange={(e) => setArama(e.target.value)} className="pl-9" />
        </div>
        <select value={isGrupFiltre} onChange={(e) => setIsGrupFiltre(e.target.value)}
          className="h-9 rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/50 min-w-[160px]">
          <option value="tumu">Tüm İş Grupları</option>
          {isGruplari.map((g) => <option key={g} value={g}>{g}</option>)}
        </select>
        <select value={firmaFiltre} onChange={(e) => setFirmaFiltre(e.target.value)}
          className="h-9 rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/50 min-w-[160px]">
          <option value="tumu">Tüm Firmalar</option>
          {firmaListesi.map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
      </div>

      {loading ? (
        <div className="space-y-3">{[...Array(4)].map((_, i) => <div key={i} className="h-10 bg-gray-200 rounded animate-pulse" />)}</div>
      ) : santiyeler.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-lg border border-gray-200">
          <HardHat size={48} className="mx-auto text-gray-300 mb-4" />
          <p className="text-gray-500 text-lg">Henüz iş eklenmemiş.</p>
        </div>
      ) : (
        <div className="space-y-6">
          {firmaGruplari.map((grup) => (
            <div key={grup.firmaAdi} className="bg-white rounded-lg border border-gray-200 overflow-hidden">
              {/* Firma başlığı — overflow konteyneri dışında, yatay kaydırırken sabit kalır */}
              <div className="px-4 py-2 sticky left-0 z-10" style={{ backgroundColor: grup.firmaRenk ?? "#152d4a" }}>
                <h2 className="text-base font-bold text-black text-center">{grup.firmaAdi}</h2>
              </div>
              {/* Sadece tablo yatay kayar, firma başlığı sabit.
                  Scrollbar görsel olarak gizlenir (kullanıcı talebi) ama yatay
                  kaydırma işlevi korunur — touch/swipe ile ya da shift+wheel ile çalışır. */}
              <div className="overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <Table>
                <TableHeader>
                  <TableRow style={{ backgroundColor: aciklastir(grup.firmaRenk ?? "#152d4a", 0.25) }}>
                    {HEADER_LABELS.map((h) => {
                      const si = sorts.findIndex((s) => s.key === h.key);
                      const sc = si >= 0 ? sorts[si] : null;
                      const isIsAdi = h.key === "is_adi";
                      const isIsGrubu = h.key === "is_grubu";
                      const isEkap = h.key === "ekap_belge_no";
                      const solaYasli = isIsGrubu || isEkap;
                      return (
                        <TableHead key={h.key} onClick={() => handleSort(h.key)}
                          style={isIsAdi ? { position: "sticky", left: 0, zIndex: 20, backgroundColor: aciklastir(grup.firmaRenk ?? "#152d4a", 0.25) } : undefined}
                          className={`text-black font-semibold text-[10px] px-1.5 cursor-pointer hover:brightness-110 select-none ${solaYasli ? "text-left" : "text-center"} ${h.key === "sira_no" ? "min-w-[30px] max-w-[30px]" : isIsAdi ? "min-w-[240px] max-w-[240px] shadow-[2px_0_3px_rgba(0,0,0,0.15)]" : isIsGrubu ? "min-w-[16ch] max-w-[16ch]" : isEkap ? "min-w-[11ch] max-w-[11ch]" : h.twoLine ? "min-w-[70px] max-w-[78px]" : "min-w-[62px] max-w-[78px]"} ${h.twoLine ? "whitespace-pre-line leading-tight" : "whitespace-nowrap"}`}>
                          <div className={`flex items-center gap-0.5 ${solaYasli ? "justify-start" : "justify-center"}`}>
                            <span>{h.label}</span>
                            {sc && <span className="flex items-center">
                              {sorts.length > 1 && <span className="text-[8px] text-orange-700">{si + 1}</span>}
                              {sc.dir === "asc" ? <ArrowUp size={10} className="text-orange-700" /> : <ArrowDown size={10} className="text-orange-700" />}
                            </span>}
                          </div>
                        </TableHead>
                      );
                    })}
                    <TableHead className="text-black font-semibold text-center text-[10px] px-1 min-w-[40px] max-w-[40px]">İşlem</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {grup.satirlar.map((satir, siraIdx) => {
                const s = satir.santiye;
                const c = calc(s, satir.ortakOrani);
                const dim = isDimmed(s);
                const editKey = `${s.id}-${satir.ortakOrani ?? "ana"}`;
                const isEditingThis = editing?.id === editKey;

                const isGrubuRengi = isGrubuRenkMap.get(s.is_grubu ?? "");
                // Tüm satırlar (aktif/pasif) — yazı rengi her zaman siyah
                const satirStyle: React.CSSProperties = isGrubuRengi
                  ? { backgroundColor: isGrubuRengi, color: "#000000" }
                  : { color: "#000000" };
                return (
                  <TableRow
                    key={`${s.id}-${satir.ortakOrani ?? "ana"}`}
                    className="text-xs hover:brightness-95"
                    style={satirStyle}
                  >
                    {/* Sıra No - firma içinde 1'den başlar */}
                    <TableCell className="text-center px-2">{siraIdx + 1}</TableCell>
                    {/* İş Tanımları */}
                    <TableCell className="text-left px-1.5 whitespace-nowrap font-semibold overflow-hidden text-ellipsis" title={s.is_grubu ?? undefined}>{s.is_grubu ? kisalt(s.is_grubu, IS_GRUBU_KARAKTER) : "—"}</TableCell>
                    {/* Ekap Belge No */}
                    <TableCell className="text-left px-1.5 whitespace-nowrap overflow-hidden text-ellipsis" title={s.ekap_belge_no ?? undefined}>{s.ekap_belge_no ? kisalt(s.ekap_belge_no, EKAP_KARAKTER) : "—"}</TableCell>
                    {/* İşin Adı - sticky (yatay kaydırırken sabit), hover'da tam gösterim.
                        Genişlik 240px: Durum sütunu kalkıp İş Tanımları/Ekap daraldığı için
                        iş adına daha çok yer ayrıldı (tablo zaten yatay kayıyor). */}
                    <TableCell
                      style={{ position: "sticky", left: 0, backgroundColor: isGrubuRengi ?? "#ffffff" }}
                      className="px-1.5 font-medium max-w-[240px] truncate shadow-[2px_0_3px_rgba(0,0,0,0.15)]"
                      title={s.is_adi}
                    >{s.is_adi}</TableCell>
                    {/* İhale Kayıt No */}
                    <TableCell className="text-center px-1.5 whitespace-nowrap">{s.ihale_kayit_no ?? "—"}</TableCell>
                    {/* Sözleşme Tarihi */}
                    <TableCell className="text-center px-1.5 whitespace-nowrap">{formatTarih(s.sozlesme_tarihi)}</TableCell>
                    {/* FF Dahil Kalan - otomatik (FF kapalıysa kalan tutar gösterilir) */}
                    <TableCell className="text-right px-1.5 tabular-nums whitespace-nowrap">{c.ffDahilKalan != null ? formatParaIle(c.ffDahilKalan, s.para_birimi) : "—"}</TableCell>
                    {/* Sözl. Fiy. Gerçekleşen - tıklanabilir (geçici kabul yapıldıysa sessizce kapalı, görsel olarak diğer sütunlar gibi) */}
                    <TableCell
                      className={`text-right px-1.5 tabular-nums whitespace-nowrap ${
                        s.gecici_kabul_tarihi ? "" : "cursor-pointer hover:bg-blue-50"
                      }`}
                      onClick={() => !isEditingThis && handleGerceklesenClick(editKey, s.sozlesme_fiyatlariyla_gerceklesen, !!s.gecici_kabul_tarihi)}>
                      {isEditingThis ? (
                        <Input ref={inputRef} value={editValue}
                          inputMode="decimal"
                          onChange={(e) => setEditValue(e.target.value)}
                          onBlur={saveEdit}
                          onKeyDown={(e) => { if (e.key === "Enter") saveEdit(); if (e.key === "Escape") setEditing(null); }}
                          // iOS auto-zoom'u önlemek için font-size 16px (style ile inline)
                          // Tailwind text-xs (12px) iOS'ta input focus'unda zoom tetikler ve geri dönmez
                          style={{ fontSize: "16px" }}
                          className="h-7 px-1 min-w-[100px] text-right" />
                      ) : (
                        <span className="inline-flex items-center justify-end gap-1">
                          {formatParaIle(s.sozlesme_fiyatlariyla_gerceklesen, s.para_birimi)}
                          {/* Tutar Netsim'den geldiyse rozet; elle değiştirilince kalkar */}
                          {netsimKaynakli(s.sozlesme_fiyatlariyla_gerceklesen, s.netsim_gerceklesen) && <NetsimRozet />}
                        </span>
                      )}
                    </TableCell>
                    {/* Geçici Kabul */}
                    <TableCell className="text-center px-1.5 whitespace-nowrap">
                      {s.gecici_kabul_tarihi ? (
                        <div className="flex items-center gap-1 justify-center">
                          <span>{formatTarih(s.gecici_kabul_tarihi)}</span>
                          {s.gecici_kabul_url && <a href={dosyaUrl(s.gecici_kabul_url)} target="_blank" rel="noopener noreferrer" className="text-[#1E3A5F] hover:text-[#F97316]"><Download size={13} /></a>}
                        </div>
                      ) : "—"}
                    </TableCell>
                    {/* Kesin Kabul */}
                    <TableCell className="text-center px-1.5 whitespace-nowrap">
                      {s.kesin_kabul_tarihi ? (
                        <div className="flex items-center gap-1 justify-center">
                          <span>{formatTarih(s.kesin_kabul_tarihi)}</span>
                          {s.kesin_kabul_url && <a href={dosyaUrl(s.kesin_kabul_url)} target="_blank" rel="noopener noreferrer" className="text-[#1E3A5F] hover:text-[#F97316]"><Download size={13} /></a>}
                        </div>
                      ) : "—"}
                    </TableCell>
                    {/* İş Deneyim - tasfiye ise gösterme */}
                    <TableCell className="text-center px-2">
                      {s.tasfiye_tarihi ? (
                        <span className="text-gray-400 text-[10px]">—</span>
                      ) : s.is_deneyim_url ? (
                        <div className="flex items-center gap-1 justify-center">
                          <Badge className="bg-green-600">Var</Badge>
                          <a href={dosyaUrl(s.is_deneyim_url)} target="_blank" rel="noopener noreferrer" className="text-[#1E3A5F] hover:text-[#F97316]"><Download size={13} /></a>
                        </div>
                      ) : <Badge variant="secondary">Yok</Badge>}
                    </TableCell>
                    {/* Güncel İş Deneyim - tıklayınca iş grubu dağılımı gösterilir */}
                    <TableCell className="text-right px-1.5 tabular-nums whitespace-nowrap">
                      {(() => {
                        const dagilim = isGrupDagilimMap.get(s.id);
                        const varDagilim = dagilim && dagilim.length > 0 && c.sozYiUfe && guncelYiUfe && c.guncelDeneyim != null;
                        if (!varDagilim) return c.guncelDeneyim != null ? formatParaIle(c.guncelDeneyim, s.para_birimi) : "—";
                        // ORANTI BAZLI DAĞILIM:
                        // Toplam güncel iş deneyim (c.guncelDeneyim) zaten doğru hesaplanmış durumda.
                        // İş grupları arasında bu toplamı, her grubun girilmiş tutarının payına
                        // göre paylaştır. Bu sayede kullanıcı dağılımı yanlış girse bile
                        // (sum ≠ gerçekleşen) tooltip toplam = display toplam olarak kalır.
                        const dagilimToplam = dagilim!.reduce((a, d) => a + (d.tutar ?? 0), 0);
                        if (dagilimToplam <= 0) {
                          return c.guncelDeneyim != null ? formatParaIle(c.guncelDeneyim, s.para_birimi) : "—";
                        }
                        const guncelToplam = c.guncelDeneyim!;
                        const satirlar = dagilim!.map((d) => ({
                          grup: d.is_grubu,
                          tutar: guncelToplam * (d.tutar / dagilimToplam),
                        }));
                        const tooltipText = satirlar.map((r) =>
                          `${r.grup}: ${formatParaIle(r.tutar, s.para_birimi)}`
                        ).join("\n") + (satirlar.length > 1
                          ? `\n─────────────\nToplam: ${formatParaIle(satirlar.reduce((a, r) => a + r.tutar, 0), s.para_birimi)}`
                          : "");
                        return (
                          <span
                            className="cursor-help border-b border-dashed border-[#1E3A5F]"
                            title={tooltipText}
                          >
                            {formatParaIle(guncelToplam, s.para_birimi)}
                          </span>
                        );
                      })()}
                    </TableCell>
                    {/* Fiyat Farkı - sadece devam eden işlerde */}
                    <TableCell className="text-center px-1.5 tabular-nums">{c.ffYuzde != null ? `%${c.ffYuzde.toFixed(2)}` : "—"}</TableCell>
                    {/* İşlem - sadece düzenle (silme işlem düzenleme penceresinde) */}
                    <TableCell className="text-center px-2">
                      {yDuzenle && (
                      <Button variant="ghost" size="sm" title="Düzenle"
                        onClick={() => { setDuzenleSantiye(s); setFormAcik(true); }}>
                        <Pencil size={14} />
                      </Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
                </TableBody>
              </Table>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Tasfiye tarihi dialog */}
      <Dialog open={!!tasfiyeDialog} onOpenChange={() => setTasfiyeDialog(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Tasfiye Tarihi</DialogTitle></DialogHeader>
          <div className="space-y-2 py-4">
            <Label>Tasfiye tarihini girin</Label>
            <Input type="date" value={tasfiyeTarihi} onChange={(e) => setTasfiyeTarihi(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTasfiyeDialog(null)}>İptal</Button>
            <Button className="bg-[#F97316] hover:bg-[#ea580c] text-white" onClick={handleTasfiyeOnayla} disabled={!tasfiyeTarihi}>Tasfiye Et</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* İş ekleme/düzenleme penceresi (ayrı sayfa yerine dialog) */}
      <Dialog open={formAcik} onOpenChange={(o) => { if (!o) { setFormAcik(false); setDuzenleSantiye(null); } }}>
        {/* SABİT yükseklik (h-[92vh]) → sekme değişince pencere zıplamaz, en yüksek sekmeye göre sabit.
            Başlık üstte sabit; SADECE içerik alanı (flex-1) taşınca kayar → boşken scrollbar çıkmaz,
            veri (ör. çok teknik personel) eklenince scroll görünür. */}
        <DialogContent className="w-[95vw] max-w-[95vw] sm:max-w-5xl h-[92vh] flex flex-col overflow-hidden">
          <DialogHeader className="shrink-0">
            {/* İş adı uzunsa string düzeyinde kısalt (…) → başlık dialog'u genişletip Kaydet'i taşımasın.
                truncate da kalsın (dar ekran). pr-8: sağ üstteki × kapat butonuna yer bırak. */}
            <DialogTitle className="truncate pr-8">
              {duzenleSantiye
                ? `İş Düzenle — ${duzenleSantiye.is_adi.length > 55 ? duzenleSantiye.is_adi.slice(0, 55).trimEnd() + "…" : duzenleSantiye.is_adi}`
                : "Yeni İş Ekle"}
            </DialogTitle>
          </DialogHeader>
          {formAcik && (
            <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden">
              <SantiyeForm
                santiye={duzenleSantiye ?? undefined}
                onSuccess={() => { setFormAcik(false); setDuzenleSantiye(null); loadData(); }}
                onCancel={() => { setFormAcik(false); setDuzenleSantiye(null); }}
              />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
