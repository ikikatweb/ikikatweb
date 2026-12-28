// Araç Bakım & Tamirat sayfası
"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import { useRouter } from "next/navigation";
import { getAracBakimlar, deleteAracBakim } from "@/lib/supabase/queries/arac-bakim";
import { getAraclar } from "@/lib/supabase/queries/araclar";
import { getPersoneller } from "@/lib/supabase/queries/personel";
import { useAuth, useOturumFiltresi, useUzunBasma } from "@/hooks";
import BakimFormDialog, { type BakimFormAcilis } from "@/components/shared/bakim-form-dialog";
import BakimDetayGovde, { BakimDetayBaslik } from "@/components/shared/bakim-detay-govde";
import BelgeGoruntule from "@/components/shared/belge-goruntule";
import type { AracBakimWithArac, AracBakimTipi, AracWithRelations } from "@/lib/supabase/types";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Wrench, Plus, Pencil, Trash2, Search, FileDown, FileSpreadsheet, Eye, Share2, MessageSquare, Copy, Paperclip } from "lucide-react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";
import { formatParaInput } from "@/lib/utils/para-format";
import { trAramaNormalize } from "@/lib/utils/isim";
import toast from "react-hot-toast";
import { toastSuresi } from "@/lib/utils/toast-sure";
import { dosyaUrlHam } from "@/lib/utils/dosya-url";
import { yerelBugun } from "@/lib/utils/tarih";

const selectClass = "h-9 rounded-lg border border-input bg-white px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/50";

function formatTarih(d: string | null) {
  if (!d) return "—";
  const dt = new Date(d + "T00:00:00");
  return `${String(dt.getDate()).padStart(2, "0")}.${String(dt.getMonth() + 1).padStart(2, "0")}.${dt.getFullYear()}`;
}

function formatSayi(n: number | null): string {
  if (n == null) return "—";
  return n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function tr(s: string): string {
  return s.replace(/ğ/g, "g").replace(/Ğ/g, "G").replace(/ü/g, "u").replace(/Ü/g, "U")
    .replace(/ş/g, "s").replace(/Ş/g, "S").replace(/ö/g, "o").replace(/Ö/g, "O")
    .replace(/ç/g, "c").replace(/Ç/g, "C").replace(/ı/g, "i").replace(/İ/g, "I").replace(/—/g, "-");
}


// Supabase/PostgREST hata nesnesini okunabilir stringe çevir
function hataMesaji(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  if (err && typeof err === "object") {
    const e = err as { message?: string; details?: string; hint?: string; code?: string };
    const parts = [e.message, e.details, e.hint, e.code ? `(${e.code})` : ""].filter(Boolean);
    if (parts.length > 0) return parts.join(" — ");
    try { return JSON.stringify(err); } catch { return "Bilinmeyen hata"; }
  }
  return String(err);
}

// Bakım tipi etiketi
function tipEtiket(tip: string | null | undefined): string {
  return tip === "tamirat" ? "Tamirat" : tip === "yedek_parca" ? "Yedek Parça" : "Bakım";
}


// Kaydın tek parça, düz metin özeti — WhatsApp/SMS ile paylaşılan şey budur.
// Emoji ve markdown YOK: SMS'te bozuk görünüyor, WhatsApp'ta yıldızlar kalın yapıyor.
// DOSYALAR BU METNE GİRMEZ: fatura/foto bağlantıları oturum isteyen imzalı geçitten
// geçiyor (kovalar özel), karşı tarafta açılmaz. Eksik gitmesin diye pencerede
// bunu açıkça yazıyoruz — sessizce atlanmıyor.
// Takılan parçanın cinsi (sql/arac_bakim_parca_secimleri.sql). "degismedi" de
// kayıtlı bir cevaptır: o bakımda o eleman değişmemiş demektir, boş değil.
const PARCA_ETIKET: Record<string, string> = {
  orijinal: "Orijinal",
  yan_sanayi: "Yan sanayi",
  degismedi: "Değişmedi",
};

function paylasimMetni(b: AracBakimWithArac, kart?: { motor_no?: string | null; sase_no?: string | null } | null): string {
  const birim = b.araclar?.sayac_tipi === "saat" ? "sa" : "km";
  const arac = [b.araclar?.marka, b.araclar?.model].filter(Boolean).join(" ");
  const satirlar: string[] = [];
  satirlar.push(`${b.araclar?.plaka ?? "Araç"}${arac ? " - " + arac : ""}`);
  // Motor ve şase aracın hemen altında — servisten parça sorulurken ilk istenen bunlar.
  // Kayıtlı değilse satır hiç yazılmaz, boş "Motor No:" göndermek yanlış izlenim verir.
  if (kart?.motor_no) satirlar.push(`Motor No: ${kart.motor_no}`);
  if (kart?.sase_no) satirlar.push(`Şase No: ${kart.sase_no}`);
  satirlar.push(`${tipEtiket(b.tip)} - ${formatTarih(b.bakim_tarihi)}`);
  satirlar.push("");
  if (b.km != null) satirlar.push(`Km/Saat: ${b.km.toLocaleString("tr-TR")} ${birim}`);
  if (b.yaptiran_ad) satirlar.push(`Yaptıran: ${b.yaptiran_ad}`);
  if (b.servis_tamirci) satirlar.push(`Servis/Tamirci: ${b.servis_tamirci}`);
  if (b.detay) satirlar.push(`Yapılan iş: ${b.detay}`);
  // TAKILAN PARÇALAR paylaşıma da girer: servise "geçen sefer ne takmıştık"
  // diye soran da, teklif alan da bu satırı istiyor.
  const parcalar = (b.parca_secimleri ?? []).filter((x) => x?.ad);
  if (parcalar.length > 0) {
    satirlar.push("Takılan parçalar:");
    // Yan sanayi markası paylaşıma da girer: servise sorarken ilk istenen bu.
    for (const x of parcalar) satirlar.push(`  - ${x.ad}: ${PARCA_ETIKET[x.secim] ?? x.secim}${x.marka ? ` (${x.marka})` : ""}`);
  }
  satirlar.push(b.tutar == null ? "Tutar: belli degil"
    : b.tutar === 0 ? "Tutar: ucretsiz"
    : `Tutar: ${formatSayi(b.tutar)} TL`);
  // Ucretsiz iste odeme satiri hic yazilmaz.
  if (b.tutar !== 0) satirlar.push(`Ödeme: ${b.odeme_yapildi ? (b.odeyen_adi ? b.odeyen_adi + " ödedi" : "Ödendi") : "Ödenmedi"}`);
  const sonraki = [
    b.sonraki_bakim_km != null ? `${b.sonraki_bakim_km.toLocaleString("tr-TR")} ${birim}` : null,
    b.sonraki_bakim_tarihi ? formatTarih(b.sonraki_bakim_tarihi) : null,
  ].filter(Boolean).join(" / ");
  if (sonraki) satirlar.push(`Sonraki bakım: ${sonraki}`);
  if (b.isleme_giren_ad) satirlar.push(`Kaydı giren: ${b.isleme_giren_ad}`);
  return satirlar.join("\n");
}

// Dosya URL'inden kısa isim çıkar (ör: .../abc-123-fatura.pdf → fatura.pdf)
function dosyaAd(url: string): string {
  try {
    const last = url.split("/").pop() ?? url;
    // suffix-safeName.ext formatında → ilk iki tireden sonrasını al
    const m = last.match(/^[a-z0-9]+-[a-z0-9]+-(.+)$/i);
    return m ? m[1] : last;
  } catch { return url; }
}

type AdKayit = { id: string; ad_soyad: string; durum?: "aktif" | "pasif" };

export default function AracBakimPage() {
  const { kullanici, isYonetici, hasPermission } = useAuth();
  const yEkle = hasPermission("arac-bakim", "ekle");
  const yDuzenle = hasPermission("arac-bakim", "duzenle");
  const ySil = hasPermission("arac-bakim", "sil");
  const [loading, setLoading] = useState(true);
  const [bakimlar, setBakimlar] = useState<AracBakimWithArac[]>([]);
  const [araclar, setAraclar] = useState<AracWithRelations[]>([]);
  const [personeller, setPersoneller] = useState<AdKayit[]>([]);

  // URL parametresi — bildirimden gelen arac_id ile başlangıç
  const urlAracParam = typeof window !== "undefined"
    ? new URLSearchParams(window.location.search).get("arac") ?? ""
    : "";

  // Filtreler oturum-içi (F5'te korunur, sayfadan çıkınca sıfırlanır). filtreArac deep-link'ten (?arac)
  // gelirse taze gelişte URL değeri, F5'te sessionStorage kullanılır (URL zaten temizleniyor).
  const [arama, setArama] = useOturumFiltresi("arac-bakim:arama", "");
  const [filtreArac, setFiltreArac] = useOturumFiltresi("arac-bakim:arac", urlAracParam);
  const [filtreTip, setFiltreTip] = useOturumFiltresi<"" | AracBakimTipi>("arac-bakim:tip", "");
  const [filtreBaslangic, setFiltreBaslangic] = useOturumFiltresi("arac-bakim:bas", "");
  const [filtreBitis, setFiltreBitis] = useOturumFiltresi("arac-bakim:bit", "");

  // Dialog
  const [dialogOpen, setDialogOpen] = useState(false);
  // Kasa defterinden gelindiyse: kaydedince/kapatınca kasaya geri dön (?geri=1)
  const [kasayaDon, setKasayaDon] = useState(false);
  const router = useRouter();
  // Form artık ortak bileşende (components/shared/bakim-form-dialog): sayfa yalnız
  // "hangi kayıt düzenleniyor" / "yeni kayıt neyle açılıyor" bilgisini tutar.
  const [duzenleKayit, setDuzenleKayit] = useState<AracBakimWithArac | null>(null);
  const [formAcilis, setFormAcilis] = useState<BakimFormAcilis | undefined>(undefined);

  // Silme onayı
  const [silOnay, setSilOnay] = useState<string | null>(null);


  // Motor ve şase numarası bakım sorgusunun araclar join'inde YOK; sayfanın
  // zaten çektiği araç listesinden bakıyoruz — her bakım satırına iki metin daha
  // indirmek yerine (liste 500 satır) tek seferlik listeden okunuyor.
  const aracKarti = useMemo(() => new Map(araclar.map((a) => [a.id, a])), [araclar]);

  // Görüntüle penceresi — tek kaydın tam dökümü + paylaşım
  const [detayKayit, setDetayKayit] = useState<AracBakimWithArac | null>(null);
  /** TELEFONDA SATIR İŞLEMLERİ — Görüntüle/Düzenle/Sil düğmeleri 12 sütunluk tablonun
   *  EN SAĞINDA kalıyordu; telefonda onlara ulaşmak için tabloyu baştan sona sağa
   *  kaydırmak gerekiyordu (28.12.2026). Artık o sütun dar ekranda hiç çizilmiyor,
   *  satıra basılı tutunca aynı işlemler alttan açılan şeritte geliyor.
   *  `dar` menü AÇILIRKEN ölçülür: dar ekranda alt şerit, geniş ekranda parmağın/
   *  imlecin olduğu yerde küçük menü. */
  const [altMenu, setAltMenu] = useState<{ kayit: AracBakimWithArac; x: number; y: number; dar: boolean } | null>(null);
  const uzunBasma = useUzunBasma();
  // Kayıtta ek varsa paylaşmadan önce "dosyalar da gitsin mi?" diye soruyoruz;
  // burada hangi hedef için sorulduğu duruyor (null = soru yok).
  const [dosyaOnay, setDosyaOnay] = useState<"whatsapp" | "sms" | "native" | null>(null);
  const [dosyaMesgul, setDosyaMesgul] = useState(false);
  // Pencere kapanınca/kayıt değişince soru ekranı açık kalmasın
  useEffect(() => { setDosyaOnay(null); setDosyaMesgul(false); }, [detayKayit]);
  // navigator.share yalnız telefonda/https'te var; masaüstünde düğmeyi hiç göstermiyoruz
  // ki basınca sessizce bir şey olmasın.
  const [paylasimVar, setPaylasimVar] = useState(false);
  useEffect(() => { setPaylasimVar(typeof navigator !== "undefined" && typeof navigator.share === "function"); }, []);

  // Açık belge (fatura / iş fotoğrafı). Zoom-pan işini BelgeGoruntule yapıyor.
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [bData, aData, pData] = await Promise.all([
        getAracBakimlar(),
        getAraclar(),
        getPersoneller(),
      ]);
      setBakimlar(bData);
      setAraclar((aData as AracWithRelations[]) ?? []);
      setPersoneller(((pData ?? []) as AdKayit[]));

      // BİLDİRİMDEN GELİNDİYSE (?bakim=<id>): o kaydın detay penceresi doğrudan
      // açılır. Bildirime basan "ne girilmiş" diye bakıyor; listede kaydı tek tek
      // aramak zorunda kalmasın. Kayıt bulunamazsa SESSİZ GEÇİLMEZ: silinmiş ya da
      // başka bir şey olmuş, kullanıcı boş sayfaya bakıp kalmasın.
      if (typeof window !== "undefined") {
        const sp = new URLSearchParams(window.location.search);
        const istenen = sp.get("bakim");
        if (istenen) {
          const kayit = bData.find((b) => b.id === istenen);
          if (kayit) setDetayKayit(kayit);
          else toast.error("Bildirimdeki kayıt bulunamadı — silinmiş olabilir.", { duration: toastSuresi() });
          // Adres temizlenir: sayfa yenilenince pencere tekrar açılmasın.
          const temiz = new URL(window.location.href);
          temiz.searchParams.delete("bakim");
          window.history.replaceState({}, "", temiz.pathname + temiz.search);
        }
      }
    } catch (err) {
      console.error("Bakım yükleme hatası:", err);
      const msg = hataMesaji(err);
      if (msg.includes("does not exist") || msg.includes("relation")) {
        toast.error("arac_bakim tablosu Supabase'de yok. SQL migrasyonunu çalıştırın.", { duration: toastSuresi() });
      } else {
        toast.error(`Yükleme hatası: ${msg}`, { duration: toastSuresi() });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadAll(); }, [loadAll]);


  // Kasa defterinden gelindiyse (?yeni=bakim|tamirat|yedek_parca&tutar&tarih&detay&arac&km):
  // ilgili pencereyi ÖNCEDEN DOLDURARAK aç. Ödeme kasa üzerinden yapıldığı için
  // "ödemesi yapıldı" otomatik işaretli + ödeyen = giriş yapan kullanıcı.
  // ARAÇ VE SAYAÇ da dolu gelir: kasa defteri "bu bakım zaten girilmiş mi" diye
  // sorabilmek için ikisini zaten soruyor, burada ikinci kez sorulmasının tek
  // sonucu ayrı bir rakam girilmesi olurdu.
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const yeni = sp.get("yeni");
    if (yeni !== "bakim" && yeni !== "tamirat" && yeni !== "yedek_parca") return;
    const t = sp.get("tutar") ? parseFloat(sp.get("tutar")!) : NaN;
    setDuzenleKayit(null);
    setFormAcilis({
      tip: yeni,
      aracId: sp.get("arac") || undefined,
      km: sp.get("km") || undefined,
      tarih: sp.get("tarih") || yerelBugun(),
      tutar: !isNaN(t) ? formatParaInput(t.toFixed(2).replace(".", ",")) : "",
      detay: sp.get("detay") || "",
      kasaId: sp.get("kasaId") || null,
      faturaUrl: sp.get("fatura"),
      odemeYapildi: true,
    });
    setKasayaDon(sp.get("geri") === "1");
    setDialogOpen(true);
    // URL'i temizle — sayfa yenilenince pencere tekrar açılmasın
    window.history.replaceState(null, "", "/dashboard/arac-bakim");
  }, []);


  // Daha önce girilmiş servis/tamirci adlarını topla (autocomplete için)
  const servisTamirciOnerileri = useMemo(() => {
    const set = new Set<string>();
    for (const b of bakimlar) {
      const s = (b.servis_tamirci ?? "").trim();
      if (s) set.add(s);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "tr"));
  }, [bakimlar]);

  // Sadece öz mal araçlar, plakaya göre sıralı — DİALOG için (araç ekleme/düzenleme)
  const ozMalAraclar = useMemo(() => {
    return araclar
      .filter((a) => a.tip === "ozmal")
      .slice()
      .sort((a, b) => (a.plaka ?? "").localeCompare(b.plaka ?? "", "tr"));
  }, [araclar]);

  // FİLTRE için: sadece daha önce bakım/tamirat kaydı girilmiş araçlar
  const bakimYapilmisAraclar = useMemo(() => {
    const ids = new Set(bakimlar.map((b) => b.arac_id));
    return ozMalAraclar.filter((a) => ids.has(a.id));
  }, [ozMalAraclar, bakimlar]);


  // Filtrelenmiş liste
  // Kısıtlı/şantiye admin için izinli araç id seti:
  //  - Varsayılan: sadece atanmış şantiyelerdeki araçlar
  //  - santiyesiz_veri_gor=true → ayrıca şantiye atanmamış (NULL) araçlar da dahil
  const izinliAracIds = useMemo(() => {
    if (isYonetici || !kullanici?.santiye_ids) return null;
    const izinliS = new Set(kullanici.santiye_ids);
    const santiyesizDahil = !!kullanici.santiyesiz_veri_gor;
    return new Set(
      araclar
        .filter((a) => {
          if (a.santiye_id) return izinliS.has(a.santiye_id);
          return santiyesizDahil; // santiye_id null → yetki varsa görünür
        })
        .map((a) => a.id),
    );
  }, [araclar, isYonetici, kullanici]);

  const filtrelenmis = useMemo(() => {
    const q = trAramaNormalize(arama.trim());
    return bakimlar.filter((b) => {
      // Atanmamış şantiyelerin araç bakımlarını gizle
      if (izinliAracIds && !izinliAracIds.has(b.arac_id)) return false;
      if (filtreArac && b.arac_id !== filtreArac) return false;
      if (filtreTip && (b.tip ?? "bakim") !== filtreTip) return false;
      if (filtreBaslangic && b.bakim_tarihi < filtreBaslangic) return false;
      if (filtreBitis && b.bakim_tarihi > filtreBitis) return false;
      if (q) {
        const text = trAramaNormalize([
          b.araclar?.plaka,
          b.araclar?.marka,
          b.araclar?.model,
          b.yaptiran_ad,
          b.servis_tamirci,
          b.detay,
          b.tutar != null ? String(b.tutar) : null,
        ].filter(Boolean).join(" "));
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [bakimlar, filtreArac, filtreTip, filtreBaslangic, filtreBitis, arama, izinliAracIds]);

  // Özet
  const ozet = useMemo(() => {
    const toplamTutar = filtrelenmis.reduce((s, b) => s + (b.tutar ?? 0), 0);
    const odenenTutar = filtrelenmis.reduce((s, b) => s + (b.odeme_yapildi ? (b.tutar ?? 0) : 0), 0);
    const odenmeyenTutar = toplamTutar - odenenTutar;
    return { sayi: filtrelenmis.length, toplamTutar, odenenTutar, odenmeyenTutar };
  }, [filtrelenmis]);

  function dialogAc(tip: AracBakimTipi = "bakim", aracId = "") {
    setDuzenleKayit(null);
    setFormAcilis({ tip, aracId });
    setDialogOpen(true);
  }

  function dialogDuzenleAc(b: AracBakimWithArac) {
    setFormAcilis(undefined);
    setDuzenleKayit(b);
    setDialogOpen(true);
  }


  async function kayitSil() {
    if (!silOnay) return;
    if (!ySil) { toast.error("Silme yetkiniz yok."); return; }
    try {
      await deleteAracBakim(silOnay);
      setSilOnay(null);
      await loadAll();
      toast.success("Silindi.");
    } catch (err) {
      console.error("Silme hatası:", err);
      toast.error(`Hata: ${hataMesaji(err)}`, { duration: toastSuresi() });
    }
  }

  function exportPDF() {
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    doc.setFont("helvetica", "bold"); doc.setFontSize(12);
    doc.text(
      filtreTip === "bakim" ? "Arac Bakim Listesi" :
      filtreTip === "tamirat" ? "Arac Tamirat Listesi" :
      filtreTip === "yedek_parca" ? "Arac Yedek Parca Listesi" :
      "Arac Bakim, Tamirat & Yedek Parca Listesi",
      14, 15,
    );
    doc.setFontSize(8); doc.setFont("helvetica", "normal");
    doc.text(`Tarih: ${new Date().toLocaleDateString("tr-TR")} | Toplam: ${filtrelenmis.length} kayit | Toplam tutar: ${formatSayi(ozet.toplamTutar)} TL`, 14, 21);
    autoTable(doc, {
      startY: 25,
      head: [["Tarih", "Tip", "Plaka", "Marka/Model", "Yaptiran", "Islemi Giren", "Km", "Servis/Tamirci", "Detay", "Tutar (TL)", "Bakim Yapilacak"]],
      body: filtrelenmis.map((b) => [
        tr(formatTarih(b.bakim_tarihi)),
        tr(tipEtiket(b.tip)),
        tr(b.araclar?.plaka ?? ""),
        tr([b.araclar?.marka, b.araclar?.model].filter(Boolean).join(" ")),
        tr(b.yaptiran_ad ?? ""),
        tr(b.isleme_giren_ad ?? ""),
        b.km != null ? b.km.toLocaleString("tr-TR") : "",
        tr(b.servis_tamirci ?? ""),
        tr(b.detay ?? "").slice(0, 60),
        b.tutar == null ? "Belli degil" : b.tutar === 0 ? "Ucretsiz" : formatSayi(b.tutar),
        [
          b.sonraki_bakim_km != null ? `${b.sonraki_bakim_km.toLocaleString("tr-TR")} km` : "",
          tr(formatTarih(b.sonraki_bakim_tarihi)),
        ].filter(Boolean).join(" / "),
      ]),
      styles: { fontSize: 7, cellPadding: 1.5 },
      headStyles: { fillColor: [30, 58, 95] },
      alternateRowStyles: { fillColor: [241, 245, 249] },
    });
    doc.save("arac-bakim-listesi.pdf");
  }

  function exportExcel() {
    const headers = ["Tarih", "Tip", "Plaka", "Marka", "Model", "Yaptıran", "İşlemi Giren", "Km/Saat", "Servis/Tamirci", "Detay", "Tutar (TL)", "Ödemeyi Yapan", "Bakım Yapılacak Km", "Bakım Yapılacak Tarih", "Fatura URL'leri", "İş Foto/PDF URL'leri"];
    const data = filtrelenmis.map((b) => {
      const faturaDosyalar = Array.isArray(b.fatura_urls) && b.fatura_urls.length > 0
        ? b.fatura_urls
        : (b.fatura_url ? [b.fatura_url] : []);
      const isFotoDosyalar = Array.isArray(b.is_foto_urls) ? b.is_foto_urls : [];
      return [
        formatTarih(b.bakim_tarihi),
        tipEtiket(b.tip),
        b.araclar?.plaka ?? "",
        b.araclar?.marka ?? "",
        b.araclar?.model ?? "",
        b.yaptiran_ad ?? "",
        b.isleme_giren_ad ?? "",
        b.km ?? "",
        b.servis_tamirci ?? "",
        b.detay ?? "",
        b.tutar ?? "Belli değil",
        b.tutar === 0 ? "Ücretsiz" : b.odeme_yapildi ? (b.odeyen_adi || "Ödendi") : "",
        b.sonraki_bakim_km ?? "",
        formatTarih(b.sonraki_bakim_tarihi),
        faturaDosyalar.join(" | "),
        isFotoDosyalar.join(" | "),
      ];
    });
    const ws = XLSX.utils.aoa_to_sheet([headers, ...data]);
    ws["!cols"] = [{ wch: 12 }, { wch: 10 }, { wch: 12 }, { wch: 15 }, { wch: 15 }, { wch: 20 }, { wch: 20 }, { wch: 12 }, { wch: 20 }, { wch: 40 }, { wch: 14 }, { wch: 18 }, { wch: 14 }, { wch: 16 }, { wch: 50 }, { wch: 50 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Araç Bakım");
    XLSX.writeFile(wb, "arac-bakim-listesi.xlsx");
  }

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
        <h1 className="text-2xl font-bold text-[#1E3A5F] flex items-center gap-2">
          <Wrench size={24} /> Araç Bakım, Tamirat &amp; Yedek Parça
        </h1>
        {/* Mobilde 2 satır (PDF/Excel üstte, Yeni Bakım/Tamirat altta), masaüstünde tek satır */}
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={exportPDF} disabled={filtrelenmis.length === 0} className="flex-1 sm:flex-none">
              <FileDown size={14} className="mr-1" /> PDF
            </Button>
            <Button variant="outline" size="sm" onClick={exportExcel} disabled={filtrelenmis.length === 0} className="flex-1 sm:flex-none">
              <FileSpreadsheet size={14} className="mr-1" /> Excel
            </Button>
          </div>
          {yEkle && (
          <div className="flex gap-2 flex-wrap">
            <Button size="sm" className="bg-emerald-600 hover:bg-emerald-700 text-white flex-1 sm:flex-none" onClick={() => dialogAc("bakim")}>
              <Plus size={14} className="mr-1" /> Yeni Bakım
            </Button>
            <Button size="sm" className="bg-orange-600 hover:bg-orange-700 text-white flex-1 sm:flex-none" onClick={() => dialogAc("tamirat")}>
              <Plus size={14} className="mr-1" /> Yeni Tamirat
            </Button>
            <Button size="sm" className="bg-purple-600 hover:bg-purple-700 text-white flex-1 sm:flex-none" onClick={() => dialogAc("yedek_parca")}>
              <Plus size={14} className="mr-1" /> Yedek Parça
            </Button>
          </div>
          )}
        </div>
      </div>

      {/* Filtreler */}
      <div className="bg-white rounded-lg border p-3 mb-4 flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label className="text-[10px] text-gray-500">Arama</Label>
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <Input value={arama} onChange={(e) => setArama(e.target.value)} placeholder="Plaka, yaptıran, servis, detay..." className="pl-8 h-9 w-56" />
          </div>
        </div>
        <div className="space-y-1">
          <Label className="text-[10px] text-gray-500">Araç</Label>
          <select value={filtreArac} onChange={(e) => setFiltreArac(e.target.value)} className={selectClass}>
            <option value="">Tümü</option>
            {bakimYapilmisAraclar.map((a) => (
              <option key={a.id} value={a.id}>{a.plaka} {a.marka || ""}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <Label className="text-[10px] text-gray-500">Tip</Label>
          <select value={filtreTip} onChange={(e) => setFiltreTip(e.target.value as "" | AracBakimTipi)} className={selectClass}>
            <option value="">Tümü</option>
            <option value="bakim">Bakım</option>
            <option value="tamirat">Tamirat</option>
            <option value="yedek_parca">Yedek Parça</option>
          </select>
        </div>
        <div className="space-y-1">
          <Label className="text-[10px] text-gray-500">Başlangıç</Label>
          <input type="date" value={filtreBaslangic} onChange={(e) => setFiltreBaslangic(e.target.value)} className={selectClass} />
        </div>
        <div className="space-y-1">
          <Label className="text-[10px] text-gray-500">Bitiş</Label>
          <input type="date" value={filtreBitis} onChange={(e) => setFiltreBitis(e.target.value)} className={selectClass} />
        </div>
        <div className="ml-auto text-xs text-gray-600 text-right">
          <div>Kayıt: <strong>{ozet.sayi}</strong></div>
          <div>Toplam: <strong className="text-[#1E3A5F]">{formatSayi(ozet.toplamTutar)} TL</strong></div>
          <div>Ödenen: <strong className="text-emerald-700">{formatSayi(ozet.odenenTutar)} TL</strong></div>
          <div>Ödenmeyen: <strong className="text-red-600">{formatSayi(ozet.odenmeyenTutar)} TL</strong></div>
        </div>
      </div>

      {/* Tablo */}
      {loading ? (
        <div className="text-center py-16 bg-white rounded-lg border text-gray-500">Yükleniyor...</div>
      ) : filtrelenmis.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-lg border">
          <Wrench size={48} className="mx-auto text-gray-300 mb-4" />
          <p className="text-gray-500">Henüz bakım kaydı yok. Yeni Bakım butonu ile ekleyebilirsiniz.</p>
        </div>
      ) : (
        <div className="bg-white rounded-lg border overflow-auto max-h-[75vh]">
          <Table noWrapper>
            <TableHeader className="sticky top-0 z-10 bg-white shadow-sm">
              <TableRow className="bg-[#64748B] hover:bg-[#64748B]">
                {/* ARAÇ EN BAŞTA VE SABİT — 12 sütunlu tablo telefonda sağa kayınca
                    hangi aracın kaydına baktığın kayboluyordu. Başlık satırı zaten
                    sticky top; bu hücre hem üstte hem solda kaldığı için z-index
                    ötekilerden yüksek, yoksa köşede alta düşüyor. */}
                <TableHead
                  style={{ position: "sticky", left: 0, zIndex: 21, backgroundColor: "#64748B" }}
                  className="text-white text-[11px] px-2 shadow-[2px_0_3px_rgba(0,0,0,0.15)]"
                >Araç</TableHead>
                <TableHead className="text-white text-[11px] px-2">Tarih</TableHead>
                <TableHead className="text-white text-[11px] px-2 text-center">Tip</TableHead>
                <TableHead className="text-white text-[11px] px-2">Yaptıran</TableHead>
                <TableHead className="text-white text-[11px] px-2 text-right">Km/Saat</TableHead>
                <TableHead className="text-white text-[11px] px-2">Servis/Tamirci</TableHead>
                <TableHead className="text-white text-[11px] px-2">Detay</TableHead>
                <TableHead className="text-white text-[11px] px-2 text-right">Tutar</TableHead>
                <TableHead className="text-white text-[11px] px-2">Ödemesi Yapıldı</TableHead>
                <TableHead className="text-white text-[11px] px-2 text-center">Bakım Yapılacak</TableHead>
                <TableHead className="text-white text-[11px] px-2 text-center">Dosyalar</TableHead>
                {/* Dar ekranda bu sütun YOK: işlemler satıra basılı tutunca alt şeritten gelir. */}
                <TableHead className="hidden md:table-cell text-white text-[11px] px-2 text-center w-[90px]">İşlem</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {/* Ucretsiz kayitta (tutar 0) da odenecek bir sey yok: odenmis satirlar gibi solgun gosterilir. */}
              {filtrelenmis.map((b) => (
                <TableRow
                  key={b.id}
                  className={`text-xs hover:bg-gray-50 ${b.tutar === 0 || b.odeme_yapildi ? "italic opacity-60" : ""}`}
                  {...uzunBasma(
                    (x, y) => {
                      const dar = window.matchMedia("(max-width: 767px)").matches;
                      // Geniş ekranda menü sağ kenardan taşmasın; dar ekranda zaten tam genişlik.
                      setAltMenu({ kayit: b, x: dar ? x : Math.min(x, window.innerWidth - 236), y, dar });
                    },
                    {
                      secimKapali: true,
                      // Dosya rozetleri (F1, 1…) ve bağlantılar kendi işini yapsın:
                      // onlara basınca menü değil, belge penceresi açılmalı.
                      atla: (hedef) => !!hedef?.closest("button, a, input"),
                    },
                  )}
                >
                  <TableCell
                    style={{ position: "sticky", left: 0, backgroundColor: "white" }}
                    className="px-2 max-w-[150px] shadow-[2px_0_3px_rgba(0,0,0,0.15)]"
                  >
                    <div className="font-bold text-[#1E3A5F] whitespace-nowrap">{b.araclar?.plaka ?? "—"}</div>
                    <div className="text-[10px] text-gray-500 truncate">{[b.araclar?.marka, b.araclar?.model].filter(Boolean).join(" ") || ""}</div>
                  </TableCell>
                  <TableCell className="px-2 whitespace-nowrap">{formatTarih(b.bakim_tarihi)}</TableCell>
                  <TableCell className="px-2 text-center">
                    {(b.tip ?? "bakim") === "tamirat" ? (
                      <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold bg-orange-100 text-orange-700 border border-orange-200">Tamirat</span>
                    ) : (b.tip === "yedek_parca") ? (
                      <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold bg-purple-100 text-purple-700 border border-purple-200">Yedek Parça</span>
                    ) : (
                      <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-700 border border-emerald-200">Bakım</span>
                    )}
                  </TableCell>
                  <TableCell className="px-2 max-w-[130px]">
                    <div className="truncate">{b.yaptiran_ad ?? "—"}</div>
                    {b.isleme_giren_ad && <div className="text-[10px] text-gray-400 truncate">İşleyen: {b.isleme_giren_ad}</div>}
                  </TableCell>
                  <TableCell className="px-2 text-right tabular-nums">{b.km != null ? b.km.toLocaleString("tr-TR") : "—"}</TableCell>
                  <TableCell className="px-2 truncate max-w-[120px]" title={b.servis_tamirci ?? ""}>{b.servis_tamirci ?? "—"}</TableCell>
                  <TableCell className="px-2 truncate max-w-[180px]" title={b.detay ?? ""}>{b.detay ?? "—"}</TableCell>
                  {/* Tutarı belli olmayan kayıt "—" ile geçilmez: kasadan ödeme
                      bekleyen kayıt olduğu listede görünsün. */}
                  <TableCell className="px-2 text-right font-semibold">
                    {b.tutar == null
                      ? <span className="text-[10px] font-medium text-amber-700">Belli değil</span>
                      : b.tutar === 0
                        ? <span className="text-[10px] font-medium text-emerald-700">Ücretsiz</span>
                        : formatSayi(b.tutar)}
                  </TableCell>
                  <TableCell className="px-2 whitespace-nowrap text-emerald-700">
                    {b.tutar === 0
                      ? <span className="text-gray-300">—</span>
                      : b.odeme_yapildi
                        ? (b.odeyen_adi || "✓ Ödendi")
                        : <span className="text-gray-300">—</span>}
                  </TableCell>
                  {/* Sayaç ÜSTTE ve büyük, tarihi ALTTA küçük — ana ekrandaki kutuyla aynı
                      düzen. İkisi aynı puntodayken hangisinin asıl hedef olduğu okunmuyordu;
                      bakım km/saatle gelir, tarih yedek ölçüttür. */}
                  <TableCell className="px-2 text-center whitespace-nowrap">
                    {b.sonraki_bakim_km != null && (
                      <div className="text-[11px] font-semibold tabular-nums">
                        {b.sonraki_bakim_km.toLocaleString("tr-TR")} {b.araclar?.sayac_tipi === "saat" ? "sa" : "km"}
                      </div>
                    )}
                    {b.sonraki_bakim_tarihi && <div className="text-[9px] text-gray-400">{formatTarih(b.sonraki_bakim_tarihi)}</div>}
                    {b.sonraki_bakim_km == null && !b.sonraki_bakim_tarihi && <span className="text-[10px] text-gray-300">—</span>}
                  </TableCell>
                  <TableCell className="px-2 text-center">
                    {(() => {
                      const faturalar = Array.isArray(b.fatura_urls) && b.fatura_urls.length > 0
                        ? b.fatura_urls
                        : (b.fatura_url ? [b.fatura_url] : []);
                      const fotolar = Array.isArray(b.is_foto_urls) ? b.is_foto_urls : [];
                      if (faturalar.length === 0 && fotolar.length === 0) return <span className="text-gray-300">—</span>;
                      return (
                        <div className="flex items-center justify-center flex-wrap gap-1">
                          {faturalar.map((u, i) => (
                            <button
                              type="button"
                              key={`fat-${i}`}
                              onClick={() => setLightboxUrl(u)}
                              className="inline-flex items-center justify-center w-5 h-5 rounded bg-blue-100 text-blue-700 hover:bg-blue-200 text-[10px] font-semibold cursor-pointer"
                              title={`Fatura: ${dosyaAd(u)}`}
                            >
                              F{i + 1}
                            </button>
                          ))}
                          {fotolar.map((u, i) => (
                            <button
                              type="button"
                              key={`isf-${i}`}
                              onClick={() => setLightboxUrl(u)}
                              className="inline-flex items-center justify-center w-5 h-5 rounded bg-amber-100 text-amber-700 hover:bg-amber-200 text-[10px] font-semibold cursor-pointer"
                              title={`Foto: ${dosyaAd(u)}`}
                            >
                              {i + 1}
                            </button>
                          ))}
                        </div>
                      );
                    })()}
                  </TableCell>
                  <TableCell className="hidden md:table-cell px-2 text-center">
                    <div className="flex items-center justify-center gap-0.5">
                      {/* GÖRÜNTÜLE: satır 12 sütun, Detay ve Servis kırpılıyor. Kaydın
                          tamamını okumak ve paylaşmak için tek yer. Yetki istemiyor —
                          listeyi görebilen zaten bu satırı görüyor. */}
                      <button
                        type="button"
                        onClick={() => setDetayKayit(b)}
                        className="p-1 text-gray-400 hover:text-emerald-600"
                        title="Görüntüle"
                      ><Eye size={13} /></button>
                      {yDuzenle && (
                        <button type="button" onClick={() => dialogDuzenleAc(b)} className="p-1 text-gray-400 hover:text-blue-600"><Pencil size={13} /></button>
                      )}
                      {ySil && (
                        <button type="button" onClick={() => setSilOnay(b.id)} className="p-1 text-gray-400 hover:text-red-600"><Trash2 size={13} /></button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* SATIR İŞLEM MENÜSÜ — basılı tutunca (telefon) / sağ tıklayınca (bilgisayar).
          Dar ekranda alttan açılan şerit, geniş ekranda imlecin yanında küçük menü.
          İçeriği sütundaki üç düğmeyle BİREBİR aynı; yetkiler de aynı. */}
      {altMenu && (() => {
        const k = altMenu.kayit;
        const tipAd = (k.tip ?? "bakim") === "tamirat" ? "Tamirat" : k.tip === "yedek_parca" ? "Yedek Parça" : "Bakım";
        const madde = "flex w-full items-center gap-3 px-4 text-left text-[#1E3A5F] hover:bg-slate-100 active:bg-slate-200";
        // Dokunma hedefi telefonda en az 44 px olmalı; masaüstünde bu kadar yer israf.
        const maddeBoy = altMenu.dar ? " py-3.5 text-[15px]" : " py-2 text-sm";
        return (
          <>
            <div
              className="fixed inset-0 z-[190] bg-black/20"
              onClick={() => setAltMenu(null)}
              onContextMenu={(e) => { e.preventDefault(); setAltMenu(null); }}
            />
            <div
              className={altMenu.dar
                ? "fixed inset-x-0 bottom-0 z-[200] rounded-t-2xl border-t border-gray-200 bg-white shadow-2xl"
                : "fixed z-[200] rounded-lg border border-gray-200 bg-white py-1 shadow-xl"}
              style={altMenu.dar
                // iPhone'un alt çubuğu menünün son maddesini yutmasın.
                ? { paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 0.5rem)" }
                : { left: altMenu.x, top: altMenu.y, minWidth: 220 }}
            >
              {altMenu.dar && <div className="mx-auto mt-2 mb-1 h-1 w-10 rounded-full bg-gray-300" />}
              {/* Hangi satıra bastığı görünsün: tabloda satır menünün altında kalıyor. */}
              <div className="px-4 pb-2 pt-1 border-b border-gray-100">
                <div className="font-bold text-[#1E3A5F] text-sm">{k.araclar?.plaka ?? "—"}</div>
                <div className="text-[11px] text-gray-500">
                  {tipAd} · {formatTarih(k.bakim_tarihi)}
                  {k.tutar != null && k.tutar > 0 ? ` · ${formatSayi(k.tutar)} TL` : ""}
                </div>
              </div>
              <button type="button" className={madde + maddeBoy}
                onClick={() => { setDetayKayit(k); setAltMenu(null); }}>
                <Eye size={18} className="shrink-0 text-emerald-600" /> Görüntüle
              </button>
              {yDuzenle && (
                <button type="button" className={madde + maddeBoy}
                  onClick={() => { dialogDuzenleAc(k); setAltMenu(null); }}>
                  <Pencil size={18} className="shrink-0 text-blue-600" /> Düzenle
                </button>
              )}
              {ySil && (
                <button type="button" className={madde + maddeBoy + " text-red-600"}
                  onClick={() => { setSilOnay(k.id); setAltMenu(null); }}>
                  <Trash2 size={18} className="shrink-0" /> Sil
                </button>
              )}
              {altMenu.dar && (
                <button type="button" onClick={() => setAltMenu(null)}
                  className="mt-1 w-full border-t border-gray-100 py-3 text-center text-[15px] font-medium text-gray-500 active:bg-slate-100">
                  Kapat
                </button>
              )}
            </div>
          </>
        );
      })()}

      {/* GÖRÜNTÜLE PENCERESİ — tek kaydın tam dökümü, kırpılmadan.
          En üstte aracın tam marka/modeli, altında yapılan işin bilgileri.
          Paylaş düğmeleri bu metni WhatsApp/SMS'e taşır. */}
      <Dialog open={!!detayKayit} onOpenChange={(o) => { if (!o) setDetayKayit(null); }}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
          {detayKayit && (() => {
            const d = detayKayit;
            const aracAdi = [d.araclar?.marka, d.araclar?.model].filter(Boolean).join(" ");
            // Motor/şase araç KARTINDAN gelir (bakım sorgusunda yok). Kart bulunamazsa
            // uydurmuyoruz, satır hiç çıkmıyor — yanlış numara hiç numara yoktan kötü.
            const kart = aracKarti.get(d.arac_id);
            const faturalar = Array.isArray(d.fatura_urls) && d.fatura_urls.length > 0
              ? d.fatura_urls
              : (d.fatura_url ? [d.fatura_url] : []);
            const fotolar = Array.isArray(d.is_foto_urls) ? d.is_foto_urls : [];
            const metin = paylasimMetni(d, kart);
            const kopyala = async () => {
              // navigator.clipboard güvenli bağlam + izin ister; bazı tarayıcı/ortamlarda
              // reddediliyor. Dahası, pencere odakta değilse Chrome sözü hiç SONUÇLANDIRMIYOR
              // — o zaman ne başarı ne hata görünüyor, kullanıcı kopyalandı sanıyor.
              // Bu yüzden süre sınırı koyup eski yönteme (gizli textarea + execCommand) düşüyoruz.
              try {
                await Promise.race([
                  navigator.clipboard.writeText(metin),
                  new Promise((_, red) => setTimeout(() => red(new Error("pano yanıt vermedi")), 1200)),
                ]);
                toast.success("Metin kopyalandı", { duration: toastSuresi(3000) });
                return;
              } catch { /* aşağıda yedek yöntem denenir */ }
              try {
                const ta = document.createElement("textarea");
                ta.value = metin;
                ta.setAttribute("readonly", "");
                ta.style.position = "fixed";
                ta.style.opacity = "0";
                document.body.appendChild(ta);
                ta.select();
                const oldu = document.execCommand("copy");
                document.body.removeChild(ta);
                if (!oldu) throw new Error("execCommand reddetti");
                toast.success("Metin kopyalandı", { duration: toastSuresi(3000) });
              } catch {
                // Pano izni yoksa sessiz kalmıyoruz: kullanıcı kopyalandı sanıp yapıştıramaz.
                toast.error("Kopyalanamadı — WhatsApp düğmesini kullanın ya da metni elle seçin", { duration: toastSuresi(6000) });
              }
            };
            // Kayda bağlı TÜM ekler (fatura + iş fotoğrafı) — paylaşımda birlikte giderler.
            const dosyalar = [...faturalar, ...fotolar];
            // Web Share Level 2 yalnız telefonda/https'te DOSYA taşıyor. Masaüstü Chrome'da
            // canShare VAR ama dosyaya "hayır" der — o yüzden sahte bir dosyayla gerçekten
            // sorup öğreniyoruz, yoksa kullanıcıya yanlış söz vermiş oluyoruz.
            const paylasilabilirDosya = (() => {
              if (typeof navigator === "undefined") return false;
              if (typeof navigator.share !== "function" || typeof navigator.canShare !== "function") return false;
              try {
                return navigator.canShare({ files: [new File([""], "deneme.txt", { type: "text/plain" })] });
              } catch { return false; }
            })();

            const metinGonder = (hedef: "whatsapp" | "sms" | "native") => {
              if (hedef === "whatsapp") {
                window.open(`https://wa.me/?text=${encodeURIComponent(metin)}`, "_blank", "noopener,noreferrer");
              } else if (hedef === "sms") {
                window.location.href = `sms:?body=${encodeURIComponent(metin)}`;
              } else {
                void paylas();
              }
            };

            // Ek yoksa doğrudan gönder; varsa önce "dosyalar da gitsin mi?" diye sor.
            const basla = (hedef: "whatsapp" | "sms" | "native") => {
              if (dosyalar.length === 0) { metinGonder(hedef); return; }
              setDosyaOnay(hedef);
            };

            // Dosyalar ÖZEL kovada; ham geçitten (?ham=1) baytları aynı kökenden iner.
            // Kayıtlı adrese doğrudan fetch YAPILMAZ — 400 döner (bkz. AGENTS.md).
            const dosyalariGetir = async (): Promise<File[]> => {
              const liste: File[] = [];
              for (const u of dosyalar) {
                const r = await fetch(dosyaUrlHam(u));
                if (!r.ok) throw new Error(`${dosyaAd(u)} (${r.status})`);
                const blob = await r.blob();
                liste.push(new File([blob], dosyaAd(u), { type: blob.type || "application/octet-stream" }));
              }
              return liste;
            };

            const dosyalarlaGonder = async () => {
              const hedef = dosyaOnay;
              if (!hedef) return;
              setDosyaMesgul(true);
              try {
                const kutuk = await dosyalariGetir();
                // Telefon: metin + dosyalar tek seferde paylaşım kağıdına gider.
                if (paylasilabilirDosya && navigator.canShare({ files: kutuk })) {
                  try {
                    await navigator.share({ text: metin, files: kutuk });
                  } catch (e) {
                    if (e instanceof Error && e.name === "AbortError") { setDosyaOnay(null); return; }
                    throw e;
                  }
                  setDosyaOnay(null);
                  return;
                }
                // Masaüstü: bağlantıya dosya iliştirmenin yolu yok. Dosyaları indirip
                // metni açıyoruz ve "ekleri siz iliştirin" diye AÇIKÇA söylüyoruz —
                // sessizce metin gönderip ek gitti sanılmasın.
                for (const f of kutuk) {
                  const adres = URL.createObjectURL(f);
                  const a = document.createElement("a");
                  a.href = adres;
                  a.download = f.name;
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  setTimeout(() => URL.revokeObjectURL(adres), 10000);
                }
                toast.success(
                  `${kutuk.length} dosya indirildi — açılan pencerede metnin yanına ekleyin`,
                  { duration: toastSuresi(8000) },
                );
                setDosyaOnay(null);
                metinGonder(hedef);
              } catch (e) {
                // Ek inmediyse paylaşımı HİÇ başlatmıyoruz: eksik gönderilen teklif
                // maili bu yüzden fark edilmemişti (bkz. AGENTS.md "Sessiz hata yok").
                toast.error(
                  `Ekler alınamadı, paylaşım yapılmadı: ${hataMesaji(e)}`,
                  { duration: toastSuresi(8000) },
                );
              } finally {
                setDosyaMesgul(false);
              }
            };

            const paylas = async () => {
              try {
                await navigator.share({ title: `${d.araclar?.plaka ?? "Araç"} - ${tipEtiket(d.tip)}`, text: metin });
              } catch (e) {
                // Kullanıcı paylaşım kağıdını kapattıysa hata değil; gerçek hatayı söylüyoruz.
                if (e instanceof Error && e.name === "AbortError") return;
                toast.error(`Paylaşılamadı: ${hataMesaji(e)}`, { duration: toastSuresi(6000) });
              }
            };
            return (
              <>
                <DialogHeader>
                  {/* BAŞLIK VE GÖVDE ORTAK BİLEŞENDE (components/shared/bakim-detay-govde):
                      kasa defterinin "Harcamaya ilişkin bakım kaydı bu mu?" penceresi de
                      aynısını kullanıyor, iki görünüm birbirinden ayrı düşmesin. */}
                  <DialogTitle className="sr-only">{aracAdi || "Araç"} — {tipEtiket(d.tip)}</DialogTitle>
                  <BakimDetayBaslik kayit={d} motorNo={kart?.motor_no} saseNo={kart?.sase_no} />
                </DialogHeader>

                <BakimDetayGovde
                  kayit={d}
                  dosyalar={(faturalar.length === 0 && fotolar.length === 0) ? "—" : (
                    <div className="flex flex-wrap items-center gap-1">
                      {faturalar.map((u, i) => (
                        <button
                          key={`dfat-${i}`}
                          type="button"
                          onClick={() => setLightboxUrl(u)}
                          className="inline-flex h-6 items-center gap-1 rounded bg-blue-100 px-2 text-[11px] font-semibold text-blue-700 hover:bg-blue-200"
                          title={`Fatura: ${dosyaAd(u)}`}
                        >F{i + 1}</button>
                      ))}
                      {fotolar.map((u, i) => (
                        <button
                          key={`dfot-${i}`}
                          type="button"
                          onClick={() => setLightboxUrl(u)}
                          className="inline-flex h-6 items-center gap-1 rounded bg-amber-100 px-2 text-[11px] font-semibold text-amber-700 hover:bg-amber-200"
                          title={`Foto: ${dosyaAd(u)}`}
                        >{i + 1}</button>
                      ))}
                    </div>
                  )}
                />

                {/* PAYLAŞ ŞERİDİ. Beyaz gölge pencerenin p-4 dolgusunu kapatır,
                    yoksa şeridin altından metin kayarken görünüyor. */}
                <div className="sticky bottom-0 -mx-4 -mb-4 mt-4 border-t border-gray-200 bg-white px-4 pb-4 pt-3 shadow-[0_2rem_0_0_#fff]">
                  {dosyaOnay ? (
                    /* EKLER DE GİTSİN Mİ? Kayıtta fatura/foto varken paylaşmadan önce
                       bu soru çıkar. Metni tek başına göndermek de geçerli bir cevap,
                       o yüzden iki düğme de eşit. */
                    <div className="rounded-md border border-amber-200 bg-amber-50 p-3">
                      <p className="text-xs font-medium text-amber-900">
                        Bu kayıtta {dosyalar.length} ek var. Dosyalar da paylaşılsın mı?
                      </p>
                      <p className="mt-1 text-[10px] leading-snug text-amber-800">
                        {paylasilabilirDosya
                          ? "Evet derseniz dosyalar metinle birlikte paylaşım listesine eklenir."
                          : "Bu cihazda bağlantıya dosya iliştirilemiyor: dosyalar indirilir, açılan pencerede metnin yanına siz eklersiniz."}
                      </p>
                      <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
                        <Button variant="outline" size="sm" disabled={dosyaMesgul} onClick={() => setDosyaOnay(null)}>Vazgeç</Button>
                        <Button variant="outline" size="sm" disabled={dosyaMesgul} onClick={() => { const h = dosyaOnay; setDosyaOnay(null); metinGonder(h); }}>
                          Hayır, sadece metin
                        </Button>
                        <Button
                          size="sm"
                          className="bg-amber-600 text-white hover:bg-amber-700"
                          disabled={dosyaMesgul}
                          onClick={dosyalarlaGonder}
                        >
                          <Paperclip size={14} className="mr-1" />
                          {dosyaMesgul ? "Dosyalar hazırlanıyor..." : "Evet, dosyalarla"}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <Button variant="outline" size="sm" onClick={() => setDetayKayit(null)}>Kapat</Button>
                        <Button variant="outline" size="sm" onClick={kopyala} title="Metni panoya kopyala">
                          <Copy size={14} className="mr-1" /> Kopyala
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => basla("sms")} title="Telefonun mesaj uygulamasında açar">
                          <MessageSquare size={14} className="mr-1" /> Mesaj
                        </Button>
                        <Button
                          size="sm"
                          className="bg-emerald-600 text-white hover:bg-emerald-700"
                          onClick={() => basla("whatsapp")}
                          title="WhatsApp'ta kişi seçip gönder"
                        >
                          <Share2 size={14} className="mr-1" /> WhatsApp
                        </Button>
                        {paylasimVar && (
                          <Button
                            size="sm"
                            className="bg-[#1E3A5F] text-white hover:bg-[#16304f]"
                            onClick={() => basla("native")}
                            title="Telefonun paylaşım listesi (WhatsApp, mesaj, mail...)"
                          >
                            <Share2 size={14} className="mr-1" /> Paylaş
                          </Button>
                        )}
                      </div>
                      {dosyalar.length > 0 && (
                        <p className="mt-2 flex items-center justify-end gap-1 text-right text-[10px] leading-snug text-gray-500">
                          <Paperclip size={11} /> {dosyalar.length} ek var — paylaşırken sorulacak.
                        </p>
                      )}
                    </>
                  )}
                </div>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* BELGE GÖRÜNTÜLEYİCİ — Kasa Defteri'ndeki "Slip Görüntüle" penceresinin
          aynısı (ortak bileşen). Eskiden burada tam ekran siyah bir önizleme
          vardı; aynı işin iki sayfada iki ayrı aracı olması şaşırtıyordu. */}
      <BelgeGoruntule url={lightboxUrl} onKapat={() => setLightboxUrl(null)} />

      {/* Silme onayı */}
      <Dialog open={!!silOnay} onOpenChange={(o) => !o && setSilOnay(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Kaydı Sil</DialogTitle></DialogHeader>
          <p className="text-sm text-gray-600 py-2">Bu bakım kaydını silmek istediğinize emin misiniz?</p>
          <div className="flex gap-2 justify-end">
            <Button variant="outline" onClick={() => setSilOnay(null)}>İptal</Button>
            <Button variant="destructive" onClick={kayitSil}>Sil</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* FORM ORTAK BİLEŞENDE: ana ekrandaki "Yaklaşan Araç Bakımları" kutusu da aynı
          pencereyi açıyor. Kopya form tutulmuyor — burada düzeltilen orada da geçerli. */}
      <BakimFormDialog
        acik={dialogOpen}
        onKapat={() => {
          setDialogOpen(false);
          // Kasa defterinden gelinip pencere kapatılırsa (iptal/dışına tıklama) kasaya dön
          if (kasayaDon) { setKasayaDon(false); router.push("/dashboard/kasa-defteri"); }
        }}
        onKaydedildi={async () => {
          await loadAll();
          if (kasayaDon) { setKasayaDon(false); router.push("/dashboard/kasa-defteri"); }
        }}
        araclar={araclar}
        personeller={personeller}
        servisOnerileri={servisTamirciOnerileri}
        duzenle={duzenleKayit}
        acilis={formAcilis}
        yEkle={yEkle}
        yDuzenle={yDuzenle}
      />
    </div>
  );
}
