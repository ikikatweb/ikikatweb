// Araç Bakım → Araç Listesi
// Her aracın bakım durumunu TEK satırda gösterir: son bakım, mevcut km/saat, sıradaki bakım.
// Sıralama: FİRMA (firmalar.sira_no) → firma içinde CİNS (Tanımlamalar > arac_cinsi sırası) → plaka.
// Kapsam: ÖZ MAL araçlar — bakım kaydı yalnız bu araçlara giriliyor (bkz. arac-bakim/page.tsx).
"use client";

import { useEffect, useState, useMemo, useCallback, Fragment } from "react";
import { getAraclar } from "@/lib/supabase/queries/araclar";
import { getAracBakimlar } from "@/lib/supabase/queries/arac-bakim";
import { getTanimlamalar } from "@/lib/supabase/queries/tanimlamalar";
import { useAuth, useOturumFiltresi } from "@/hooks";
import type { AracBakim, AracBakimWithArac, AracWithRelations, Tanimlama } from "@/lib/supabase/types";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ListChecks, Search, FileDown, FileSpreadsheet, CalendarClock } from "lucide-react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";
import { trAramaNormalize } from "@/lib/utils/isim";
import type { TahminiGosterge } from "@/lib/arac/tahmini-gosterge";
import { ertelemeDurumu, bugunTR, type ErtelemeDurumu } from "@/lib/arac/bakim-erteleme";
import BakimErteleDialog, { type ErteleHedef } from "@/components/shared/bakim-ertele-dialog";
import { GostergeHucresi, type SonOkuma } from "@/components/shared/gosterge-hucresi";

const selectClass = "h-9 rounded-lg border border-input bg-white px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/50";

// Yaklaşan bakım eşikleri — cron/yaklasan-bildirim ile BİREBİR aynı olsun ki liste ile bildirim çelişmesin.
const ESIK_KM = 500;      // normal araç: son 500 km
const ESIK_SAAT = 50;     // iş makinesi: son 50 saat
const ESIK_GUN = 30;      // tarih bazlı: son 30 gün

function formatTarih(d: string | null | undefined) {
  if (!d) return "—";
  const dt = new Date(d + "T00:00:00");
  return `${String(dt.getDate()).padStart(2, "0")}.${String(dt.getMonth() + 1).padStart(2, "0")}.${dt.getFullYear()}`;
}

// Tarih + saat (Türkiye) — "30.11.2026 14:05". Erteleme ipucunda kullanılır.
function formatAn(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("tr-TR", {
    timeZone: "Europe/Istanbul",
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

function formatGosterge(n: number | null | undefined): string {
  if (n == null) return "—";
  return n.toLocaleString("tr-TR", { maximumFractionDigits: 1 });
}

// PDF (jsPDF helvetica) Türkçe karakterleri basamaz → sadeleştir.
function tr(s: string): string {
  return s.replace(/ğ/g, "g").replace(/Ğ/g, "G").replace(/ü/g, "u").replace(/Ü/g, "U")
    .replace(/ş/g, "s").replace(/Ş/g, "S").replace(/ö/g, "o").replace(/Ö/g, "O")
    .replace(/ç/g, "c").replace(/Ç/g, "C").replace(/ı/g, "i").replace(/İ/g, "I").replace(/—/g, "-");
}

type Satir = {
  arac: AracWithRelations;
  birim: "km" | "sa";
  /** Sütunda gösterilecek gösterge: tahmin varsa o, yoksa araç kaydındaki gerçek değer. */
  gosterge: number | null;
  /** Dolu ise değer TAHMİNİDİR (son gerçek okuma + Arvento). Rozetle gösterilir. */
  tahmin: TahminiGosterge | null;
  /** Son gerçek okuma kaydı — ilerleme olmasa da dolu. Yalnız ipucu için. */
  okumaKaydi: TahminiGosterge | null;
  aracAdi: string;
  firmaAdi: string;
  sonBakimTarihi: string | null;
  sonBakimGosterge: number | null;
  sonrakiKm: number | null;
  sonrakiTarih: string | null;
  kalanGosterge: number | null;   // sonraki km/saat − mevcut  (negatif = geçti)
  kalanGun: number | null;        // sonraki tarih − bugün      (negatif = geçti)
  durum: "gecti" | "yaklasti" | "normal" | "yok";
  /** Erteleme buraya yazılır: sıradaki bakımı tanımlayan SON bakım kaydı. */
  sonBakimId: string | null;
  /** Dolu ise bu bakım ertelenmiş(ti). aktif=false → erteleme düştü (süre/çalışma). */
  erteleme: ErtelemeDurumu | null;
};

export default function AracBakimListesiPage() {
  // Yetki Ayarları'da "Araç Bakım > Araç Listesi" satırı bu anahtarı yönetir.
  // Liste salt-okunur, tek istisna gösterge hücresi: sayaca elle değer yazmak "duzenle" ister.
  const { hasPermission } = useAuth();
  const yGoruntule = hasPermission("arac-bakim-arac-listesi", "goruntule");
  // Sayaç değeri elle girilebilsin: aynı sayfanın düzenleme yetkisi (ortak hücre).
  const yDuzenle = hasPermission("arac-bakim-arac-listesi", "duzenle");

  const [loading, setLoading] = useState(true);
  const [araclar, setAraclar] = useState<AracWithRelations[]>([]);
  const [bakimlar, setBakimlar] = useState<AracBakimWithArac[]>([]);
  // arac_id → son gerçek okuma + Arvento'dan eklenen. Yalnız ilerleme varsa dolu gelir.
  const [tahminiler, setTahminiler] = useState<Record<string, TahminiGosterge>>({});
  const [cinsSiralama, setCinsSiralama] = useState<Map<string, number>>(new Map());
  // Filtreler oturum-içi: F5'te korunur, sayfadan çıkıp dönünce sıfırlanır.
  const [arama, setArama] = useOturumFiltresi("bakim-arac-listesi:arama", "");
  const [durumFiltre, setDurumFiltre] = useOturumFiltresi<"tumu" | "aktif" | "pasif">("bakim-arac-listesi:durum", "aktif");
  const [bakimDurumFiltre, setBakimDurumFiltre] = useOturumFiltresi<"tumu" | "gecti" | "yaklasti" | "yok" | "ertelendi">("bakim-arac-listesi:bakim-durum", "tumu");
  // Erteleme penceresi (ortak bileşen) — null ise kapalı.
  const [erteleHedef, setErteleHedef] = useState<ErteleHedef | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [aData, bData, cinsData, tahminiData] = await Promise.all([
        getAraclar(),
        getAracBakimlar().catch(() => [] as AracBakimWithArac[]),
        getTanimlamalar("arac_cinsi").catch(() => [] as Tanimlama[]),
        // Yakıt almayan araçta gösterge aylarca donuyordu; son gerçek okumanın üstüne
        // Arvento mesafesi/saati eklenir (bkz. app/api/arac/tahmini-gosterge).
        // Alınamazsa sütun GERÇEK değeri gösterir — tahmin yokken uydurma yapılmaz.
        fetch("/api/arac/tahmini-gosterge")
          .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`sunucu ${r.status}`))))
          .catch((e) => { console.error("Tahmini gösterge alınamadı:", e); return {} as Record<string, TahminiGosterge>; }),
      ]);
      setAraclar((aData as AracWithRelations[]) ?? []);
      setBakimlar(bData ?? []);
      setTahminiler((tahminiData ?? {}) as Record<string, TahminiGosterge>);
      const sMap = new Map<string, number>();
      ((cinsData as Tanimlama[]) ?? []).forEach((t, i) => sMap.set(t.deger, i));
      setCinsSiralama(sMap);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadData(); }, [loadData]);

  // Elle okuma kaydedildi: kart değeri yenilenir, tahmin DÜŞER (girilen değer artık o günün
  // gerçek okuması; Arvento ertesi günden ekler). "Bakıma kalan" da bu değerden hesaplanır.
  const gostergeKaydedildi = useCallback((aracId: string, deger: number, okuma: SonOkuma) => {
    // Okuma da yerelde tazelenir: ipucu "kim, ne zaman yazdı" bilgisini sayfa yenilenmeden
    // gösterebilsin diye (yazanı veritabanı tetikleyicisi damgalıyor, dönen satırdan geliyor).
    setAraclar((prev) => prev.map((a) => a.id === aracId
      ? { ...a, guncel_gosterge: deger, son_okuma_deger: okuma.deger, son_okuma_tarihi: okuma.tarih, son_okuma_ad: okuma.ad }
      : a));
    setTahminiler((prev) => {
      if (!(aracId in prev)) return prev;
      const yeni = { ...prev };
      delete yeni[aracId];
      return yeni;
    });
  }, []);

  // Araç → SON BAKIM kaydı. Yalnız tip="bakim" (periyodik bakım) sayılır; tamirat/yedek parça
  // "son bakım" değildir — yaklaşan bakım bildirimi de aynı kuralı kullanır.
  const sonBakimMap = useMemo(() => {
    const m = new Map<string, AracBakimWithArac>();
    for (const b of bakimlar) {
      if (b.tip !== "bakim") continue;
      const mevcut = m.get(b.arac_id);
      if (!mevcut || (b.bakim_tarihi ?? "") > (mevcut.bakim_tarihi ?? "")) m.set(b.arac_id, b);
    }
    return m;
  }, [bakimlar]);

  const bugunMs = useMemo(() => {
    const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime();
  }, []);
  const bugun = useMemo(() => bugunTR(), []);

  const satirlar = useMemo<Satir[]>(() => {
    return araclar
      .filter((a) => a.tip === "ozmal")
      // PERİYODİK BAKIM GEREKMEYEN ARAÇ BU LİSTEYE GİRMEZ (dorse, römork).
      // Yalnız AÇIKÇA false olan elenir: alanı hiç seçilmemiş (null) araç, forma
      // uğramadan eklendiği için sessizce bakım takibinden düşmesin.
      .filter((a) => a.periyodik_bakim !== false)
      .map((a) => {
        const b = sonBakimMap.get(a.id);
        const saatMi = a.sayac_tipi === "saat";
        const birim: "km" | "sa" = saatMi ? "sa" : "km";
        const sonrakiKm = b?.sonraki_bakim_km ?? null;
        const sonrakiTarih = b?.sonraki_bakim_tarihi ?? null;
        // Gösterge: tahmin varsa o kullanılır. "Bakıma ne kadar kaldı" hesabı da bundan
        // beslenir — asıl mesele oydu: donmuş değerle kalan km olduğundan fazla görünüyordu.
        // ilerleme=false kayıt yalnız TABANI taşır (son gerçek okuma); gösterge olmaz.
        const okumaKaydi = tahminiler[a.id] ?? null;
        const tahmin = okumaKaydi?.ilerleme ? okumaKaydi : null;
        const gosterge = tahmin ? tahmin.tahmini : a.guncel_gosterge ?? null;
        const kalanGosterge = sonrakiKm != null && gosterge != null ? sonrakiKm - gosterge : null;
        const kalanGun = sonrakiTarih
          ? Math.ceil((new Date(sonrakiTarih + "T00:00:00").getTime() - bugunMs) / 86400000)
          : null;
        const esik = saatMi ? ESIK_SAAT : ESIK_KM;
        let durum: Satir["durum"] = "yok";
        if (sonrakiKm != null || sonrakiTarih != null) {
          const gecti = (kalanGosterge != null && kalanGosterge < 0) || (kalanGun != null && kalanGun < 0);
          const yaklasti = (kalanGosterge != null && kalanGosterge <= esik) || (kalanGun != null && kalanGun <= ESIK_GUN);
          durum = gecti ? "gecti" : yaklasti ? "yaklasti" : "normal";
        }
        return {
          arac: a,
          birim,
          gosterge,
          tahmin,
          okumaKaydi,
          aracAdi: [a.marka, a.model].filter(Boolean).join(" ") || "—",
          firmaAdi: a.firmalar?.firma_adi ?? "Firma atanmamış",
          sonBakimTarihi: b?.bakim_tarihi ?? null,
          sonBakimGosterge: b?.km ?? null,
          sonrakiKm, sonrakiTarih, kalanGosterge, kalanGun, durum,
          sonBakimId: b?.id ?? null,
          // Erteleme DURUMU sayfada gizlenmez: satır kırmızı kalır, rozetle yazılır.
          // Susturulan yer ana sayfa kutusu ve push bildirimi (lib/arac/bakim-erteleme).
          erteleme: ertelemeDurumu(b, { saatMi, gosterge, bugun }),
        };
      });
  }, [araclar, sonBakimMap, bugunMs, bugun, tahminiler]);

  // FİRMA (sira_no) → CİNS (tanımlama sırası) → PLAKA. Sıra numarası olmayan firma/cins en sona.
  const filtrelenmis = useMemo(() => {
    const q = trAramaNormalize(arama.trim());
    return satirlar
      .filter((s) => {
        if (durumFiltre === "aktif" && s.arac.durum !== "aktif") return false;
        if (durumFiltre === "pasif" && s.arac.durum === "aktif") return false;
        if (bakimDurumFiltre === "gecti" && s.durum !== "gecti") return false;
        if (bakimDurumFiltre === "yaklasti" && s.durum !== "yaklasti") return false;
        if (bakimDurumFiltre === "yok" && s.durum !== "yok") return false;
        // "Ertelenmiş": yalnız ertelemesi HÂLÂ geçerli olanlar — düşenler zaten uyarıya döndü.
        if (bakimDurumFiltre === "ertelendi" && !s.erteleme?.aktif) return false;
        if (q) {
          const metin = trAramaNormalize([s.arac.plaka, s.aracAdi, s.arac.cinsi ?? "", s.firmaAdi].join(" "));
          if (!metin.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const fa = a.arac.firmalar?.sira_no ?? 9999, fb = b.arac.firmalar?.sira_no ?? 9999;
        if (fa !== fb) return fa - fb;
        const fad = a.firmaAdi.localeCompare(b.firmaAdi, "tr");   // aynı sıra no → ada göre
        if (fad !== 0) return fad;
        const ca = cinsSiralama.get(a.arac.cinsi ?? "") ?? 999, cb = cinsSiralama.get(b.arac.cinsi ?? "") ?? 999;
        if (ca !== cb) return ca - cb;
        return (a.arac.plaka ?? "").localeCompare(b.arac.plaka ?? "", "tr");
      });
  }, [satirlar, arama, durumFiltre, bakimDurumFiltre, cinsSiralama]);

  // Firma değişiminde araya başlık satırı koy → uzun listede hangi firmada olduğun kaybolmasın.
  const firmaBaslikIdx = useMemo(() => {
    const s = new Set<number>();
    let onceki: string | null = null;
    filtrelenmis.forEach((r, i) => { if (r.firmaAdi !== onceki) { s.add(i); onceki = r.firmaAdi; } });
    return s;
  }, [filtrelenmis]);

  // Erteleme penceresi ORTAK BİLEŞENDE (components/shared/bakim-ertele-dialog): ana
  // sayfadaki "Yaklaşan Araç Bakımları" kutusu da sağ tıkla aynı pencereyi açıyor.
  const erteleAc = useCallback((s: Satir) => {
    if (!s.sonBakimId) return;
    setErteleHedef({
      bakimId: s.sonBakimId,
      plaka: s.arac.plaka,
      birim: s.birim,
      // Erteleme anındaki gösterge: ekranda görünen değerin AYNISI (Arvento ile
      // yürütülmüşse o). Üstüne eklenen çalışma ertelemeyi düşürür.
      gosterge: s.gosterge,
      arventoMu: !!s.tahmin,
      sonrakiKm: s.sonrakiKm,
      sonrakiTarih: s.sonrakiTarih,
      mevcut: s.erteleme,
    });
  }, []);

  // Dönen satır yerel listeye işlenir: sayfa yenilemeden rozet ve ipucu doğru görünsün.
  const ertelemeIsle = useCallback((row: AracBakim) => {
    setBakimlar((prev) => prev.map((b) => (b.id === row.id
      ? { ...b,
          erteleme_bitis: row.erteleme_bitis, erteleme_an: row.erteleme_an,
          erteleme_gosterge: row.erteleme_gosterge, erteleme_by: row.erteleme_by,
          erteleme_ad: row.erteleme_ad, erteleme_not: row.erteleme_not }
      : b)));
  }, []);

  // ERTELEME ROZETİ — satırın rengini DEĞİŞTİRMEZ. Kullanıcı "araç bakım sayfasında yine
  // kırmızı görünsün ama ertelendiği de bilinsin" dedi: kırmızı durum rozeti yerinde kalır,
  // altına bu şerit düşer. Erteleme düştüyse (süre bitti / araç çalışmaya başladı) bunu da
  // yazar — sessizce kaybolup "ben bunu ertelemiştim" dedirtmesin.
  const ertelemeRozet = (s: Satir) => {
    const e = s.erteleme;
    if (!e) return null;
    const kim = e.ad ?? "erteleyen kayıtlı değil";
    const an = e.an ? formatAn(e.an) : "zamanı kayıtlı değil";
    const calismaMetni = e.calisma == null
      ? `Erteleme anından beri yapılan çalışma ÖLÇÜLEMİYOR (Arvento kaydı yok) — bu erteleme yalnız süreyle düşer.`
      : `Erteleme anından beri ${formatGosterge(e.calisma)} ${s.birim} çalışma eklendi (eşik ${e.esik} ${s.birim}).`;
    const ipucu = [
      `${kim}, ${an} tarihinde ${formatTarih(e.bitis)} tarihine erteledi.`,
      e.not ? `Not: ${e.not}` : "",
      e.gosterge != null ? `Erteleme anındaki gösterge: ${formatGosterge(e.gosterge)} ${s.birim}.` : "",
      calismaMetni,
      e.dusme === "sure" ? "Erteleme SÜRESİ DOLDU: hatırlatma yeniden geliyor."
        : e.dusme === "calisma" ? "Araç yeniden ÇALIŞMAYA BAŞLADI: erteleme düştü, hatırlatma yeniden geliyor."
        : "Ana sayfadaki yaklaşan bakım kutusunda ve bildirimde bu tarihe kadar görünmez.",
    ].filter(Boolean).join(" ");
    const cls = e.aktif
      ? "bg-slate-100 text-slate-600 border-slate-200"
      : "bg-orange-100 text-orange-700 border-orange-200";
    const metin = e.aktif
      ? `Ertelendi · ${formatTarih(e.bitis)}`
      : e.dusme === "sure"
        ? `Erteleme bitti · ${formatTarih(e.bitis)}`
        : `Erteleme düştü · çalışmaya başladı`;
    return (
      <span title={ipucu} className={`mt-1 inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] ${cls}`}>
        <CalendarClock size={10} className="shrink-0" /> {metin}
      </span>
    );
  };

  const durumRozet = (s: Satir) => {
    if (s.durum === "yok") return <span className="text-gray-400">—</span>;
    const cls = s.durum === "gecti" ? "bg-red-100 text-red-700 border-red-200"
      : s.durum === "yaklasti" ? "bg-amber-100 text-amber-700 border-amber-200"
      : "bg-emerald-50 text-emerald-700 border-emerald-200";
    const parcalar: string[] = [];
    if (s.sonrakiKm != null) parcalar.push(`${formatGosterge(s.sonrakiKm)} ${s.birim}`);
    if (s.sonrakiTarih) parcalar.push(formatTarih(s.sonrakiTarih));
    const notlar: string[] = [];
    if (s.kalanGosterge != null) notlar.push(s.kalanGosterge < 0 ? `${formatGosterge(-s.kalanGosterge)} ${s.birim} geçti` : `${formatGosterge(s.kalanGosterge)} ${s.birim} kaldı`);
    if (s.kalanGun != null) notlar.push(s.kalanGun < 0 ? `${-s.kalanGun} gün geçti` : `${s.kalanGun} gün kaldı`);
    return (
      <div className={`inline-block text-center px-1.5 py-1 rounded border text-[11px] ${cls}`}>
        {parcalar.join(" · ")}
        {notlar.length > 0 && <span className="block text-[9px] opacity-80">{notlar.join(" · ")}</span>}
      </div>
    );
  };

  function exportPDF() {
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    doc.setFont("helvetica", "bold"); doc.setFontSize(12);
    doc.text("Arac Bakim Listesi", 14, 15);
    doc.setFont("helvetica", "normal"); doc.setFontSize(8);
    doc.text(`Tarih: ${new Date().toLocaleDateString("tr-TR")}  |  Toplam: ${filtrelenmis.length} arac`, 14, 21);
    autoTable(doc, {
      startY: 25,
      head: [["No", "Firma", "Cinsi", "Plaka", "Arac Adi", "Son Bakim", "Mevcut Km/Saat", "Siradaki Bakim"]],
      body: filtrelenmis.map((s, i) => [
        String(i + 1), tr(s.firmaAdi), tr(s.arac.cinsi ?? "-"), s.arac.plaka, tr(s.aracAdi),
        tr(`${formatTarih(s.sonBakimTarihi)}${s.sonBakimGosterge != null ? ` (${formatGosterge(s.sonBakimGosterge)} ${s.birim})` : ""}`),
        // Arvento ile yürütülmüşse kâğıtta da yazar — eline listeyi alan, rakamın
        // sayaçtan mı okunduğunu yoksa takipten mi geldiğini bilsin.
        tr(`${formatGosterge(s.gosterge)} ${s.birim}${s.tahmin ? " (Arvento)" : ""}`),
        // Ertelenmişse kâğıtta da yazar: listeye bakan, kırmızı satırın niye bekletildiğini bilsin.
        tr([
          [s.sonrakiKm != null ? `${formatGosterge(s.sonrakiKm)} ${s.birim}` : null, s.sonrakiTarih ? formatTarih(s.sonrakiTarih) : null].filter(Boolean).join(" / ") || "-",
          s.erteleme?.aktif ? `(Ertelendi: ${formatTarih(s.erteleme.bitis)})` : null,
        ].filter(Boolean).join(" ")),
      ]),
      styles: { fontSize: 7, cellPadding: 1.5 },
      headStyles: { fillColor: [30, 58, 95] },
      alternateRowStyles: { fillColor: [241, 245, 249] },
    });
    doc.save("arac-bakim-listesi.pdf");
  }

  function exportExcel() {
    // "Değer Türü" sütunu bilerek ayrı: Excel'de sayıyı metne çevirip işaret eklemek hücreyi
    // hesaplanamaz hâle getirirdi. Sayı sayı kalır, kaynağı yanında yazar.
    const headers = ["No", "Firma", "Cinsi", "Plaka", "Araç Adı", "Son Bakım", "Son Bakım Km/Saat", "Mevcut Km/Saat", "Değer Türü", "Sıradaki Bakım Km/Saat", "Sıradaki Bakım Tarihi", "Durum", "Erteleme"];
    const durumAd = { gecti: "Geçti", yaklasti: "Yaklaştı", normal: "Normal", yok: "Kayıt yok" } as const;
    const data = filtrelenmis.map((s, i) => [
      i + 1, s.firmaAdi, s.arac.cinsi ?? "", s.arac.plaka, s.aracAdi,
      formatTarih(s.sonBakimTarihi), s.sonBakimGosterge ?? "", s.gosterge ?? "",
      s.tahmin
        ? `Arvento (${formatTarih(s.tahmin.tabanTarih)}${s.tahmin.tabanSaat ? " " + s.tahmin.tabanSaat : ""} okuması`
          + `${s.tahmin.tabanKim ? " · " + s.tahmin.tabanKim : ""} + ${formatGosterge(s.tahmin.eklenen)} ${s.birim})`
        : "Girilen",
      s.sonrakiKm ?? "", s.sonrakiTarih ? formatTarih(s.sonrakiTarih) : "", durumAd[s.durum],
      s.erteleme
        ? (s.erteleme.aktif
            ? `${formatTarih(s.erteleme.bitis)} tarihine ertelendi${s.erteleme.ad ? " · " + s.erteleme.ad : ""}${s.erteleme.not ? " · " + s.erteleme.not : ""}`
            : s.erteleme.dusme === "sure"
              ? `Erteleme bitti (${formatTarih(s.erteleme.bitis)})`
              : "Erteleme düştü — araç çalışmaya başladı")
        : "",
    ]);
    const ws = XLSX.utils.aoa_to_sheet([headers, ...data]);
    ws["!cols"] = headers.map((h) => ({ wch: Math.max(h.length + 2, 14) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Arac Bakim Listesi");
    XLSX.writeFile(wb, "arac-bakim-listesi.xlsx");
  }

  if (!yGoruntule) return <div className="text-center py-16 text-gray-500">Bu sayfayı görüntüleme yetkiniz yok.</div>;
  if (loading) return <div className="text-center py-16 text-gray-500">Yükleniyor...</div>;

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-2xl font-bold text-[#1E3A5F] flex items-center gap-2">
          <ListChecks size={24} /> Araç Listesi
        </h1>
      </div>

      {/* Filtreler */}
      <div className="bg-white rounded-lg border p-3 mb-4 flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label className="text-[10px] text-gray-500">Arama</Label>
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <Input value={arama} onChange={(e) => setArama(e.target.value)} placeholder="Plaka, araç, cins, firma..." className="pl-8 h-9 w-52" />
          </div>
        </div>
        <div className="space-y-1">
          <Label className="text-[10px] text-gray-500">Araç Durumu</Label>
          <select value={durumFiltre} onChange={(e) => setDurumFiltre(e.target.value as typeof durumFiltre)} className={selectClass}>
            <option value="aktif">Aktif</option>
            <option value="pasif">Pasif</option>
            <option value="tumu">Tümü</option>
          </select>
        </div>
        <div className="space-y-1">
          <Label className="text-[10px] text-gray-500">Bakım Durumu</Label>
          <select value={bakimDurumFiltre} onChange={(e) => setBakimDurumFiltre(e.target.value as typeof bakimDurumFiltre)} className={selectClass}>
            <option value="tumu">Tümü</option>
            <option value="gecti">Bakım zamanı geçti</option>
            <option value="yaklasti">Bakımı yaklaştı</option>
            <option value="yok">Sıradaki bakım girilmemiş</option>
            <option value="ertelendi">Ertelenmiş (parkta)</option>
          </select>
        </div>
        <div className="flex gap-1 items-end ml-auto">
          <span className="text-xs text-gray-400 mr-2">{filtrelenmis.length} öz mal araç</span>
          <Button variant="outline" size="sm" onClick={exportPDF} className="h-9 gap-1 text-xs">
            <FileDown size={14} /> PDF
          </Button>
          <Button variant="outline" size="sm" onClick={exportExcel} className="h-9 gap-1 text-xs">
            <FileSpreadsheet size={14} /> Excel
          </Button>
        </div>
      </div>

      {filtrelenmis.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-lg border">
          <ListChecks size={48} className="mx-auto text-gray-300 mb-4" />
          <p className="text-gray-500">Bu filtrelerle araç bulunamadı.</p>
        </div>
      ) : (
        <div className="bg-white rounded-lg border overflow-x-auto">
          <Table className="text-xs">
            <TableHeader>
              <TableRow className="bg-[#64748B] hover:bg-[#64748B]">
                <TableHead className="text-white text-[11px] px-2 w-10">No</TableHead>
                <TableHead
                  style={{ position: "sticky", left: 0, zIndex: 21, backgroundColor: "#64748B" }}
                  className="text-white text-[11px] px-2 shadow-[2px_0_3px_rgba(0,0,0,0.15)]"
                >Plaka</TableHead>
                <TableHead className="text-white text-[11px] px-2">Araç Adı</TableHead>
                <TableHead className="text-white text-[11px] px-2">Cinsi</TableHead>
                <TableHead className="text-white text-[11px] px-2 text-center min-w-[120px]">Son Bakım</TableHead>
                <TableHead className="text-white text-[11px] px-2 text-right min-w-[110px]">Mevcut Km/Saat</TableHead>
                <TableHead className="text-white text-[11px] px-2 text-center min-w-[150px]">Sıradaki Bakım</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtrelenmis.map((s, i) => (
                <Fragment key={s.arac.id}>
                  {firmaBaslikIdx.has(i) && (
                    <TableRow className="bg-[#EEF2F7] hover:bg-[#EEF2F7]">
                      <TableCell colSpan={7} className="px-2 py-1.5 font-semibold text-[#1E3A5F] text-[11px]">
                        {s.firmaAdi}
                      </TableCell>
                    </TableRow>
                  )}
                  <TableRow className="hover:bg-gray-50">
                    <TableCell className="px-2 text-center text-gray-400">{i + 1}</TableCell>
                    <TableCell
                      style={{ position: "sticky", left: 0, backgroundColor: "white" }}
                      className="px-2 font-bold text-[#1E3A5F] shadow-[2px_0_3px_rgba(0,0,0,0.15)]"
                    >{s.arac.plaka}</TableCell>
                    <TableCell className="px-2">{s.aracAdi}</TableCell>
                    <TableCell className="px-2 text-gray-500">{s.arac.cinsi ?? "—"}</TableCell>
                    {/* SAYAÇ ÜSTTE, TARİH ALTTA (15.12.2026) — ana ekrandaki "Yaklaşan Araç
                        Bakımları" kutusu zaten böyle duruyordu; burada ters sıradaydı ve iki ekran
                        yan yana okunurken üstteki rakam bir yerde tarih, diğerinde km oluyordu.
                        Sayacı olmayan kayıtta tarih tek başına üstte kalır. */}
                    <TableCell className="px-2 text-center">
                      {s.sonBakimTarihi ? (
                        s.sonBakimGosterge != null ? (
                          <>
                            <span className="tabular-nums">{formatGosterge(s.sonBakimGosterge)} {s.birim}</span>
                            <span className="block text-[9px] text-gray-400">{formatTarih(s.sonBakimTarihi)}</span>
                          </>
                        ) : formatTarih(s.sonBakimTarihi)
                      ) : <span className="text-gray-400">—</span>}
                    </TableCell>
                    {/* ARVENTO ROZETİ ile işaretli değer ve TIKLANINCA sayaçtaki değer girilir
                        — hücrenin tamamı ortak bileşende (components/shared/gosterge-hucresi),
                        aynısı Sigorta & Muayene ekranında da kullanılıyor. */}
                    <TableCell className="px-2 text-right tabular-nums">
                      <GostergeHucresi
                        aracId={s.arac.id} sayacTipi={s.arac.sayac_tipi}
                        guncelGosterge={s.arac.guncel_gosterge}
                        arventoGosterge={s.arac.arvento_gosterge ?? null}
                        tahmin={s.tahmin} okumaKaydi={s.okumaKaydi} duzenlenebilir={yDuzenle}
                        sonOkuma={{ deger: s.arac.son_okuma_deger ?? null, tarih: s.arac.son_okuma_tarihi ?? null, ad: s.arac.son_okuma_ad ?? null }}
                        onKaydedildi={gostergeKaydedildi}
                      />
                    </TableCell>
                    <TableCell className="px-2 text-center">
                      <div className="flex flex-col items-center">
                        {durumRozet(s)}
                        {ertelemeRozet(s)}
                        {/* Ertele: yalnız sıradaki bakımı tanımlayan kayıt varsa ve düzenleme
                            yetkisi varsa. Sezon dışı parka çekilen makine için. */}
                        {yDuzenle && s.sonBakimId && (s.durum === "gecti" || s.durum === "yaklasti" || s.erteleme) && (
                          <button
                            type="button"
                            onClick={() => erteleAc(s)}
                            className="mt-1 text-[10px] text-[#1E3A5F] underline decoration-dotted hover:text-[#0F766E]"
                          >
                            {s.erteleme?.aktif ? "Ertelemeyi değiştir" : "Ertele"}
                          </button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                </Fragment>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* ERTELEME PENCERESİ — ana sayfadaki kutuyla AYNI bileşen (sağ tık → Bakımı ertele). */}
      <BakimErteleDialog
        hedef={erteleHedef}
        onKapat={() => setErteleHedef(null)}
        onKaydedildi={ertelemeIsle}
      />
    </div>
  );
}
