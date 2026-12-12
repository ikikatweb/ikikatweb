// Araç Puantaj sayfası - Aylık takvim ile şantiye bazlı araç puantajı
// Bir araç bir günde sadece 1 şantiyede puantajlanabilir, 6 farklı durum desteklenir
"use client";

import { useEffect, useState, useCallback, useMemo, useRef, Fragment } from "react";
import YakitDenetleme from "./YakitDenetleme";
import { getYakitDenetimi } from "@/lib/supabase/queries/yakit-denetleme";
import { getAraclar, updateArac } from "@/lib/supabase/queries/araclar";
import { getAracYakitlarByRange } from "@/lib/supabase/queries/yakit";
import { createClient } from "@/lib/supabase/client";
import { trAramaNormalize } from "@/lib/utils/isim";
import type { AracYakit } from "@/lib/supabase/types";
import { getSantiyelerAll } from "@/lib/supabase/queries/santiyeler";
import SantiyeSelect from "@/components/shared/santiye-select";
import {
  getAracPuantajByAySantiye,
  getAracPuantajByRange,
  getAracPuantajCakisma,
  getAracPuantajKayitlari,
  getDigerSantiyeCakismalari,
  upsertAracPuantaj,
  deleteAracPuantaj,
} from "@/lib/supabase/queries/arac-puantaj";
import {
  getAracKiraBedelleri,
  upsertAracKiraBedeli,
  updateAracKiraBedeli,
  deleteAracKiraBedeli,
  getAracOzetOverridesByRange,
  upsertAracOzetOverride,
} from "@/lib/supabase/queries/arac-ozet";
import { useAuth, useOturumFiltresi, useKaydirmaHafizasi } from "@/hooks";
import type {
  AracWithRelations, AracPuantaj, AracPuantajDurum,
  AracKiraBedeli, AracPuantajOverride,
} from "@/lib/supabase/types";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  ClipboardList, FileDown, FileSpreadsheet, ChevronLeft, ChevronRight,
  ChevronUp, ChevronDown,
  Check, Wrench, UserX, Sun, X as XIcon, Trash2, Plus, Clock3, Plane,
  ArrowRight, ArrowLeft as ArrowLeftIcon, Link2, Link2Off, Lock,
  FileBarChart, Pencil, Fuel, Search, Clock, LogOut,
} from "lucide-react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";
import AracForm from "@/components/shared/arac-form";
import toast from "react-hot-toast";
import { toastSuresi } from "@/lib/utils/toast-sure";
import { tarihIzinliMi, izinGunSayisi } from "@/lib/utils/tarih-izin";
import { filtreliSantiyeler, otomatikSantiyeId } from "@/lib/utils/santiye-filtre";
import { gunEkle, yerelBugun } from "@/lib/utils/tarih";

type SantiyeBasic = { id: string; is_adi: string; durum: string; gecici_kabul_tarihi?: string | null; kesin_kabul_tarihi?: string | null; tasfiye_tarihi?: string | null; devir_tarihi?: string | null };

// Özet Rapor satırları: her araç için, tarih aralığı içindeki her farklı kira tarife
// dönemi ayrı satır olarak döner. Birden fazla tarife varsa araç o kadar satırla gösterilir.
type OzetSatir = {
  key: string;
  arac: AracWithRelations;
  donemBaslangic: string; // YYYY-MM-DD dahil
  donemBitis: string;     // YYYY-MM-DD dahil
  aylikBedel: number | null; // null ise hiç tarife yok
  sayilar: Record<AracPuantajDurum, number>;        // UI'de gösterilen (override varsa override)
  orijinalSayilar: Record<AracPuantajDurum, number>; // Gerçek puantajdan hesaplanan
  override: AracPuantajOverride | null;
  duzenlenebilir: boolean; // Tek ay + tek tarife mi?
  toplamGun: number; // calisti + yarim_gun * 0.5 (override uygulandıktan sonra)
  toplamKira: number;
  // Duruma göre kira katkısı (carpan dahil). Override YOKSA her gün KENDİ ayının gün
  // sayısına bölünerek hesaplanır → tarih aralığından BAĞIMSIZ (Tümü = 1999 = aynı sonuç).
  // Override VARSA dönem başlangıç ayı tarifesi × override sayısı kullanılır.
  // Seçili-durum sarmalayıcısı (ozetSatirlariSecili) toplam kirayı bundan toplar.
  kiraPerDurum: Record<AracPuantajDurum, number>;
  donemSayisi: number; // bu araç için üretilen toplam satır sayısı (ilk satırda rowspan için)
  donemIndex: number;  // 0-based
};

const selectClass = "h-9 rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/50";

const AY_ADLARI = [
  "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
];

const GUN_KISA = ["Pzr", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"];

// Durum -> görünüm bilgileri
// pdfShort: jsPDF helvetica fontunda render olabilir ASCII/Latin-1 karakter
// pdfRGB: PDF'te hücre arka planı için RGB
type DurumBilgi = {
  kod: AracPuantajDurum;
  label: string;
  bgClass: string;
  textClass: string;
  pdfShort: string;
  pdfRGB: [number, number, number];
  aciklamaZorunlu: boolean;
  IconComponent: React.ComponentType<{ size?: number; className?: string }>;
  // Özet rapora SÜTUN AÇMAZ. "Şantiyeden ayrıldı" bir çalışma durumu değil, tek
  // seferlik bir olay işareti; gün/kira hesabına girmez. (Yatay yer de yok: özet
  // PDF'i 7 durum sütunuyla A4 yatayı tam dolduruyor.)
  ozetDisi?: boolean;
};

const DURUM_LISTESI: DurumBilgi[] = [
  { kod: "calisti",      label: "Çalıştı",      bgClass: "bg-emerald-500", textClass: "text-emerald-700", pdfShort: "+",  pdfRGB: [16, 185, 129],  aciklamaZorunlu: false, IconComponent: Check },
  { kod: "yarim_gun",    label: "Yarım Gün",    bgClass: "bg-amber-500",   textClass: "text-amber-700",   pdfShort: "½",  pdfRGB: [245, 158, 11],  aciklamaZorunlu: true,  IconComponent: Clock3 },
  { kod: "calismadi",    label: "Çalışmadı",    bgClass: "bg-red-500",     textClass: "text-red-700",     pdfShort: "-",  pdfRGB: [239, 68, 68],   aciklamaZorunlu: true,  IconComponent: XIcon },
  { kod: "arizali",      label: "Arızalı",      bgClass: "bg-purple-500",  textClass: "text-purple-700",  pdfShort: "A",  pdfRGB: [168, 85, 247],  aciklamaZorunlu: true,  IconComponent: Wrench },
  { kod: "operator_yok", label: "Operatör Yok", bgClass: "bg-slate-500",   textClass: "text-slate-700",   pdfShort: "O",  pdfRGB: [100, 116, 139], aciklamaZorunlu: true,  IconComponent: UserX },
  { kod: "tatil",        label: "Tatil",        bgClass: "bg-cyan-500",    textClass: "text-cyan-700",    pdfShort: "T",  pdfRGB: [6, 182, 212],   aciklamaZorunlu: false, IconComponent: Sun },
  { kod: "dis_gorev",    label: "Dış Görev",    bgClass: "bg-blue-500",    textClass: "text-blue-700",    pdfShort: "D",  pdfRGB: [59, 130, 246],  aciklamaZorunlu: true,  IconComponent: Plane },
  { kod: "santiyeden_ayrildi", label: "Şantiyeden Ayrıldı", bgClass: "bg-rose-600", textClass: "text-rose-700", pdfShort: "Y", pdfRGB: [225, 29, 72], aciklamaZorunlu: true, IconComponent: LogOut, ozetDisi: true },
];

// ÖZET RAPORDA SÜTUNU OLAN DURUMLAR — özet tablosu, özet PDF/Excel ve override
// penceresi bu listeyi kullanır. Puantaj ızgarası, hücre penceresi ve lejant ise
// tam listeyi (DURUM_LISTESI) kullanır.
const OZET_DURUMLARI = DURUM_LISTESI.filter((d) => !d.ozetDisi);

// arac_puantaj_override tablosunda SÜTUNU OLAN durumlar. "santiyeden_ayrildi"
// override edilemez (gün sayısı değil, tek seferlik bir olay işareti).
type OverrideDurum = Exclude<AracPuantajDurum, "santiyeden_ayrildi">;
const OVERRIDE_DURUMLARI: OverrideDurum[] = [
  "calisti", "yarim_gun", "calismadi", "arizali", "operator_yok", "tatil", "dis_gorev",
];

const DURUM_MAP = new Map<AracPuantajDurum, DurumBilgi>(DURUM_LISTESI.map((d) => [d.kod, d]));
const PDF_RGB_MAP = new Map<string, [number, number, number]>(DURUM_LISTESI.map((d) => [d.pdfShort, d.pdfRGB]));

function gunSayisi(yil: number, ay: number): number {
  return new Date(yil, ay, 0).getDate();
}

function tarihStr(yil: number, ay: number, gun: number): string {
  return `${yil}-${String(ay).padStart(2, "0")}-${String(gun).padStart(2, "0")}`;
}

function tr(s: string): string {
  return s.replace(/ğ/g, "g").replace(/Ğ/g, "G").replace(/ü/g, "u").replace(/Ü/g, "U")
    .replace(/ş/g, "s").replace(/Ş/g, "S").replace(/ö/g, "o").replace(/Ö/g, "O")
    .replace(/ç/g, "c").replace(/Ç/g, "C").replace(/ı/g, "i").replace(/İ/g, "I").replace(/—/g, "-");
}

export default function AracPuantajPage() {
  const { kullanici, hasPermission, isYonetici, sadeceKendiKayitlari, loading: yetkiYukleniyor } = useAuth();
  const yEkle = hasPermission("puantaj-arac", "ekle");
  const yDuzenle = hasPermission("puantaj-arac", "duzenle");
  const ySil = hasPermission("puantaj-arac", "sil");

  // URL parametreleri — bildirimden gelen santiye/yil/ay ile başlangıç değerleri
  const bugun = new Date();
  const urlParams = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
  const urlSantiye = urlParams?.get("santiye") ?? "";
  const urlYil = urlParams?.get("yil");
  const urlAy = urlParams?.get("ay");

  const [yil, setYil] = useState(urlYil ? parseInt(urlYil, 10) : bugun.getFullYear());
  const [ay, setAy] = useState(urlAy ? parseInt(urlAy, 10) : bugun.getMonth() + 1); // 1-12

  // Özet Rapor için ayrı tarih aralığı (ayın 1'i - ayın sonu varsayılan)
  // Not: toISOString() UTC'ye çevirdiği için Türkiye saat dilimiyle 1 gün kayması yaşanıyordu,
  // bu yüzden yerel tarih bileşenleriyle string oluşturuyoruz.
  // Özet rapor — firma filtresi (sahibi: özmal firma_adi + kiralık kiralama_firmasi)
  const [ozetFiltreFirma, setOzetFiltreFirma] = useState<string>("tumu");
  // Özet rapor — arama (sondaki boşluk: tam kelime modu — yakıt sayfasındaki gibi)
  const [ozetArama, setOzetArama] = useOturumFiltresi<string>("puantaj-arac:ozetArama", "");
  // Puantaj sekmesi için genel arama (plaka, marka, model, cinsi)
  const [puantajArama, setPuantajArama] = useOturumFiltresi<string>("puantaj-arac:arama", "");
  // Mobil/dokunmatik cihaz tespiti — masaüstünde tek tık ile puantaj,
  // mobilde tek tık not gösterir, çift tık ile puantajlanır.
  const [isTouch, setIsTouch] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mql = window.matchMedia("(hover: none) or (pointer: coarse)");
    setIsTouch(mql.matches);
    const h = (e: MediaQueryListEvent) => setIsTouch(e.matches);
    mql.addEventListener("change", h);
    return () => mql.removeEventListener("change", h);
  }, []);
  const [ozetBaslangic, setOzetBaslangic] = useState(() => {
    const y = bugun.getFullYear();
    const m = bugun.getMonth() + 1;
    return `${y}-${String(m).padStart(2, "0")}-01`;
  });
  const [ozetBitis, setOzetBitis] = useState(() => {
    const y = bugun.getFullYear();
    const m = bugun.getMonth() + 1;
    const son = gunSayisi(y, m);
    return `${y}-${String(m).padStart(2, "0")}-${String(son).padStart(2, "0")}`;
  });

  // Aktif tab - PDF/Excel butonları ve çıkış bu değere göre değişir
  const [aktifTab, setAktifTab] = useOturumFiltresi<"puantaj" | "atama" | "ozet" | "kapasite">("puantaj-arac:tab", "puantaj");

  const [araclar, setAraclar] = useState<AracWithRelations[]>([]);
  const [santiyeler, setSantiyeler] = useState<SantiyeBasic[]>([]);
  // Şantiye seçimi F5'te KORUNUR (sessionStorage). Sayfadan ayrılıp geri gelince varsayılana
  // döner — diğer filtrelerle aynı davranış. URL'de ?santiye= varsa o kazanır (derin bağlantı).
  const [santiyeId, setSantiyeId] = useOturumFiltresi<string>("puantaj-arac:santiye", urlSantiye);
  const urlSantiyeUygulandi = useRef(false);
  useEffect(() => {
    if (!urlSantiyeUygulandi.current && urlSantiye) {
      urlSantiyeUygulandi.current = true;
      setSantiyeId(urlSantiye);
    }
  }, [urlSantiye, setSantiyeId]);
  const [puantajlar, setPuantajlar] = useState<AracPuantaj[]>([]);
  const [aylikYakitlar, setAylikYakitlar] = useState<AracYakit[]>([]);
  const [yakitGoster, setYakitGoster] = useOturumFiltresi("puantaj-arac:yakit", true);
  // YAKIT YETKİSİ: yakıt litreleri YALNIZ YÖNETİCİ rolüne gösterilir.
  // Şantiye admini ve kısıtlı kullanıcı göremez: ne hücrelerdeki litre rozeti, ne
  // "Yakıtı Gizle/Göster" düğmesi; özet rapor ile PDF/Excel çıktılarında da sütun hiç yer almaz.
  const yakitYetkili = isYonetici;
  const yakitGorunur = yakitYetkili && yakitGoster;
  // YAKITSIZ ÇALIŞMA ARALIKLARI — Yakıt Denetleme sekmesindeki tespitin ızgaraya yansıması:
  // arac_id → tek depoyla gidilemeyecek dolum aralıkları. Bir gün bu aralıkların içindeyse
  // hücreye rozet konur. Puantajı bekletmesin diye ayrı ve sessiz yüklenir; gelmezse ızgara
  // eskisi gibi çizilir.
  type YakitsizAralikBilgi = {
    bas: string; bit: string;
    mesafe: number;           // aralıkta sayacın artışı
    kapasite: number | null;  // 1 depo ile gidilebilecek km/saat
    kat: number;              // mesafe ÷ kapasite → kaç depoluk
    birim: "km" | "saat";
  };
  const [yakitsizAralik, setYakitsizAralik] = useState<Map<string, YakitsizAralikBilgi[]>>(new Map());
  // ÇALIŞMA AÇIĞI ARALIKLARI — aynı sekmedeki ikinci tespitin ızgaraya yansıması: puantaja
  // yazılan çalışmanın sayaçta karşılığı olmayan aralıklar. Aynı hücrede ikisi de varsa
  // yakıt (kırmızı) rozeti öncelikli; o daha kesin bir bulgu.
  type AcikAralikBilgi = {
    bas: string; bit: string;
    tamGun: number; yarimGun: number;
    kanit: number;      // sayaç/yakıttan büyüğü — fiilen yapılan iş
    beklenen: number;   // gün × günlük asgari
    gunlukMin: number;  // aracın tam gün eşiği (araç kartından ya da veriden)
    birim: "km" | "saat";
  };
  const [acikAralik, setAcikAralik] = useState<Map<string, AcikAralikBilgi[]>>(new Map());
  useEffect(() => {
    let iptal = false;
    setYakitsizAralik(new Map());
    setAcikAralik(new Map());
    if (!santiyeId) return;
    getYakitDenetimi(santiyeId)
      .then((satirlar) => {
        if (iptal) return;
        const m = new Map<string, YakitsizAralikBilgi[]>();
        const ma = new Map<string, AcikAralikBilgi[]>();
        for (const r of satirlar) {
          if (r.asimlar.length > 0) m.set(r.aracId, r.asimlar.map((x) => ({
            bas: x.basTarih, bit: x.bitTarih, mesafe: x.mesafe,
            kapasite: r.kapasite, kat: x.kat, birim: r.sayacTipi,
          })));
          if (r.aciklar.length > 0) ma.set(r.aracId, r.aciklar.map((x) => ({
            bas: x.basTarih, bit: x.bitTarih, tamGun: x.tamGun, yarimGun: x.yarimGun,
            kanit: x.kanit, beklenen: x.beklenen, gunlukMin: r.gunlukMin, birim: r.sayacTipi,
          })));
        }
        setYakitsizAralik(m);
        setAcikAralik(ma);
      })
      .catch(() => { /* rozet olmasın, puantaj çalışmaya devam etsin */ });
    return () => { iptal = true; };
  }, [santiyeId]);
  // Diğer şantiye çakışmaları: arac_id -> (gün -> { santiye_id, santiye_adi })
  // Yüklenmiş verinin AİT OLDUĞU ay+şantiye. Ay değiştirince state bir render boyunca
  // ESKİ ayın kayıtlarını tutuyor (fetch efekti render'dan SONRA çalışır) ve o kayıtlar yeni
  // ayın sütunlarında çizilip sonra kayboluyordu. Anahtar eşleşmeyen veri hiç kullanılmaz.
  const [veriAnahtari, setVeriAnahtari] = useState<string>("");
  const [digerCakismalar, setDigerCakismalar] = useState<
    Map<string, Map<number, { santiye_id: string; santiye_adi: string }>>
  >(new Map());
  const [loading, setLoading] = useState(true);

  // Hücre tıklama dialog state'i
  const [hucreDialogOpen, setHucreDialogOpen] = useState(false);
  const [seciliArac, setSeciliArac] = useState<AracWithRelations | null>(null);
  const [seciliGun, setSeciliGun] = useState<number | null>(null);
  const [seciliDurum, setSeciliDurum] = useState<AracPuantajDurum | null>(null);
  const [seciliAciklama, setSeciliAciklama] = useState("");
  const [seciliGosterge, setSeciliGosterge] = useState("");
  const [dialogKaydediliyor, setDialogKaydediliyor] = useState(false);
  const aciklamaRef = useRef<HTMLTextAreaElement>(null);

  // Custom tooltip (tüm puantajlı hücreler için - notu olsun/olmasın fark etmez)
  const [tooltip, setTooltip] = useState<{
    x: number;
    y: number;
    yukari: boolean; // true ise hücrenin üstünde gösterilir (alt satırda taşma olmasın diye)
    gosterge?: number | null;          // o günün sayaç okuması (puantajdan ya da o gün alınan yakıttan)
    gostergeBirim?: "km" | "saat";
    gostergeKaynak?: "puantaj" | "yakit";
    // Gün, tek depoyla gidilemeyecek bir dolum aralığının içinde — balonda ayrıntısı gösterilir.
    yakitsiz?: { mesafe: number; kapasite: number | null; kat: number; birim: "km" | "saat"; bas: string; bit: string } | null;
    // Gün, puantajın sayaçta karşılığı olmayan bir aralığın içinde — balonda ayrıntısı gösterilir.
    calismaAcik?: { gun: number; kanit: number; ortalama: number; beklenen: number; gunlukMin: number; birim: "km" | "saat"; bas: string; bit: string } | null;
    plaka: string;
    isleyenAd: string;
    durum: AracPuantajDurum;
    aciklama: string | null;
  } | null>(null);

  // Dokunmatikte not balonu kendiliğinden kapanmıyordu: hover olmadığı için
  // onMouseLeave hiç gelmiyor, balon ekranda asılı kalıyordu. Bir sonraki
  // dokunuşta kapat — çift dokunuşun ikinci dokunuşu da buraya düşer, balon
  // kapanır ve hemen ardından puantaj penceresi açılır.
  useEffect(() => {
    if (!tooltip || !isTouch) return;
    const kapat = () => setTooltip(null);
    // capture: hücrenin kendi onClick'inden ÖNCE çalışsın.
    document.addEventListener("touchstart", kapat, { capture: true, passive: true });
    document.addEventListener("scroll", kapat, { capture: true, passive: true });
    return () => {
      document.removeEventListener("touchstart", kapat, { capture: true } as EventListenerOptions);
      document.removeEventListener("scroll", kapat, { capture: true } as EventListenerOptions);
    };
    // tooltip'in kendisi değil, VARLIĞI önemli — her balonda dinleyici yenilenmesin.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!tooltip, isTouch]);

  // Kiralık araç ekleme dialog
  const [kiralikDialogOpen, setKiralikDialogOpen] = useState(false);

  // Atama sekmesi için: hangi araç üzerinde işlem yapılıyor (loader)
  const [atamaYuklenenId, setAtamaYuklenenId] = useState<string | null>(null);

  // Özet Rapor state'leri
  // Toplam Gün + Toplam Kira hesabına dahil edilecek durumlar.
  // Varsayılan: çalıştı + yarım gün (eski davranış).
  // Kullanıcı tablo başlığındaki ikonlara tıklayarak diğer durumları da dahil edebilir.
  const [seciliDurumlar, setSeciliDurumlar] = useState<Set<AracPuantajDurum>>(
    () => new Set<AracPuantajDurum>(["calisti", "yarim_gun"]),
  );
  const [kiraMap, setKiraMap] = useState<Map<string, AracKiraBedeli[]>>(new Map());
  // Tarih aralığındaki gerçek puantaj kayıtları
  const [ozetRangePuantajlar, setOzetRangePuantajlar] = useState<AracPuantaj[]>([]);
  // Tarih aralığındaki yakıt kayıtları
  const [ozetRangeYakitlar, setOzetRangeYakitlar] = useState<AracYakit[]>([]);
  // Kira düzenleme modal
  const [kiraDialogOpen, setKiraDialogOpen] = useState(false);
  const [kiraDialogArac, setKiraDialogArac] = useState<AracWithRelations | null>(null);
  const [kiraDialogBedel, setKiraDialogBedel] = useState("");
  const [kiraDialogTarih, setKiraDialogTarih] = useState("");
  const [kiraDialogLoading, setKiraDialogLoading] = useState(false);
  // Kira geçmişi açık/kapalı
  const [kiraGecmisAcik, setKiraGecmisAcik] = useState(false);
  // Geçmişte inline düzenleme
  const [kiraEditId, setKiraEditId] = useState<string | null>(null);
  const [kiraEditBedel, setKiraEditBedel] = useState("");
  const [kiraEditTarih, setKiraEditTarih] = useState("");
  // Silme onayı
  const [kiraSilId, setKiraSilId] = useState<string | null>(null);

  // Özet durum sayıları override state
  const [ozetOverridesMap, setOzetOverridesMap] = useState<Map<string, AracPuantajOverride[]>>(new Map());
  const [overrideDialogOpen, setOverrideDialogOpen] = useState(false);
  const [overrideDialogSatir, setOverrideDialogSatir] = useState<OzetSatir | null>(null);
  const [overrideDialogDurum, setOverrideDialogDurum] = useState<AracPuantajDurum | null>(null);
  const [overrideDialogDeger, setOverrideDialogDeger] = useState("");
  const [overrideDialogLoading, setOverrideDialogLoading] = useState(false);

  // Atama işlemleri
  async function handleAta(aracId: string) {
    if (!santiyeId) {
      toast.error("Önce bir şantiye seçin.");
      return;
    }
    setAtamaYuklenenId(aracId);
    try {
      await updateArac(aracId, { santiye_id: santiyeId });
      await loadAraclar();
      toast.success("Araç şantiyeye atandı.");
    } catch {
      toast.error("Atama sırasında hata oluştu.");
    } finally {
      setAtamaYuklenenId(null);
    }
  }

  async function handleCikar(aracId: string) {
    setAtamaYuklenenId(aracId);
    try {
      await updateArac(aracId, { santiye_id: null });
      await loadAraclar();
      toast.success("Araç şantiyeden çıkarıldı.");
    } catch {
      toast.error("Çıkarma sırasında hata oluştu.");
    } finally {
      setAtamaYuklenenId(null);
    }
  }

  // Atama tab için: boştaki ve şantiyedeki araçlar
  // NOT: "trafikten_cekildi" araçlar da atanabilir — sadece "pasif" araçlar hariç tutulur
  const atamaBostakiler = useMemo(() => {
    return araclar
      .filter((a) => (a.durum ?? "aktif") !== "pasif")
      .filter((a) => a.santiye_id !== santiyeId) // null veya başka şantiye
      .sort((a, b) => a.plaka.localeCompare(b.plaka, "tr"));
  }, [araclar, santiyeId]);

  const atamaSantiyedeki = useMemo(() => {
    return araclar
      .filter((a) => (a.durum ?? "aktif") !== "pasif")
      .filter((a) => a.santiye_id === santiyeId && santiyeId)
      .sort((a, b) => a.plaka.localeCompare(b.plaka, "tr"));
  }, [araclar, santiyeId]);

  // Araçları yeniden yükle (yeni kiralık eklendikten sonra)
  const loadAraclar = useCallback(async () => {
    try {
      const aData = await getAraclar();
      setAraclar((aData as AracWithRelations[]) ?? []);
    } catch { /* sessiz */ }
  }, []);

  // İlk yükleme
  useEffect(() => {
    async function init() {
      try {
        const [aData, sData] = await Promise.all([
          getAraclar(),
          getSantiyelerAll(),
        ]);
        setAraclar((aData as AracWithRelations[]) ?? []);
        const sList = ((sData as SantiyeBasic[]) ?? []).filter((s) => s.durum === "aktif");
        setSantiyeler(sList);
        // Kısıtlı kullanıcı tek şantiye atandıysa otomatik seç
        const otoId = otomatikSantiyeId(sList, kullanici);
        // Saklanan/URL seçimi varsa ona dokunma; yalnız boşsa otomatik seç.
        if (otoId) setSantiyeId((onceki) => onceki || otoId);
      } catch { toast.error("Veriler yüklenirken hata oluştu."); }
      finally { setLoading(false); }
    }
    init();
  }, []);

  // Şantiye/ay değişince puantajları yükle + diğer şantiye çakışmalarını yükle
  const loadPuantajlar = useCallback(async () => {
    if (!santiyeId) {
      setPuantajlar([]);
      setAylikYakitlar([]);
      setDigerCakismalar(new Map());
      return;
    }
    // ÖNCE TEMİZLE: ay/şantiye değişince yeni veri gelene kadar ESKİ ayın kayıtları
    // yeni ayın gün sütunlarında çizilmeye devam ediyordu — kısıtlı kullanıcıda bu
    // "görünüp sonra kaybolan" veri sızıntısı oluyordu.
    setPuantajlar([]);
    setAylikYakitlar([]);
    setDigerCakismalar(new Map());
    setVeriAnahtari("");
    try {
      const baslangic = `${yil}-${String(ay).padStart(2, "0")}-01`;
      // Bitiş: ayın SON GÜNÜ (kapsayıcı). Önceden sonraki ayın 1'i kullanılıyordu
      // ama getAracYakitlarByRange .lte ile çalıştığı için sonraki ayın 1'indeki
      // kayıtlar da bu aya dahil ediliyordu (örn. 1 Ağustos'taki yakıt 1 Temmuz'a
      // düşüyordu — gün hesabı tarih.slice(8,10) ile yapıldığı için).
      const ayinSonGunu = new Date(yil, ay, 0).getDate();
      const bitis = `${yil}-${String(ay).padStart(2, "0")}-${String(ayinSonGunu).padStart(2, "0")}`;
      const [data, yakitData] = await Promise.all([
        getAracPuantajByAySantiye(santiyeId, yil, ay),
        getAracYakitlarByRange(null, baslangic, bitis).catch(() => [] as AracYakit[]),
      ]);
      setPuantajlar(data);
      setAylikYakitlar(yakitData);

      // TÜM diğer şantiye çakışmalarını getir (filtresiz).
      // Bu race condition ve stale state sorunlarını engeller -
      // UI'da gösterilen araç listesine bakılmaksızın tüm çakışmalar yüklenir.
      const cakismalar = await getDigerSantiyeCakismalari(null, yil, ay, santiyeId);
      const m = new Map<string, Map<number, { santiye_id: string; santiye_adi: string }>>();
      for (const c of cakismalar) {
        const gun = parseInt(c.tarih.slice(8, 10), 10);
        if (!m.has(c.arac_id)) m.set(c.arac_id, new Map());
        m.get(c.arac_id)!.set(gun, { santiye_id: c.santiye_id, santiye_adi: c.santiye_adi });
      }
      setDigerCakismalar(m);
      setVeriAnahtari(`${yil}-${ay}|${santiyeId}`);   // bu veri BU ay+şantiyeye ait
    } catch { toast.error("Puantaj verileri yüklenirken hata oluştu."); }
  }, [santiyeId, yil, ay]);

  useEffect(() => { loadPuantajlar(); }, [loadPuantajlar]);

  // Ay/yıl/şantiye değişince açık olan hücre dialog'unu kapat
  // (aksi halde eski seciliGun yeni aya taşınabilir — 31. gün yok olan ayda sorun çıkarır)
  useEffect(() => {
    setHucreDialogOpen(false);
    setSeciliArac(null);
    setSeciliGun(null);
  }, [yil, ay, santiyeId]);

  // Özet Rapor verilerini yükle (şantiye + tarih aralığı + araçlar değişince)
  const loadOzet = useCallback(async () => {
    if (!santiyeId) {
      setKiraMap(new Map());
      setOzetRangePuantajlar([]);
      setOzetRangeYakitlar([]);
      return;
    }

    // Tarih aralığındaki gerçek puantajlar + yakıt kayıtlarını ÖNCE yükle
    // (kira bedeli için hangi araçların ilgili olduğunu belirlemek için lazım)
    let rangePuantajlar: AracPuantaj[] = [];
    let rangeYakitlar: AracYakit[] = [];
    try {
      // bitis tarihini "bitis+1" yap çünkü SQL .lt kullanıyor
      const by = parseInt(ozetBitis.slice(0, 4), 10);
      const bm = parseInt(ozetBitis.slice(5, 7), 10);
      const bd = parseInt(ozetBitis.slice(8, 10), 10);
      const ertesiGun = new Date(by, bm - 1, bd + 1);
      const ey = ertesiGun.getFullYear();
      const em = ertesiGun.getMonth() + 1;
      const ed = ertesiGun.getDate();
      const bitisExclusive = `${ey}-${String(em).padStart(2, "0")}-${String(ed).padStart(2, "0")}`;
      rangePuantajlar = await getAracPuantajByRange(santiyeId, ozetBaslangic, bitisExclusive);
      setOzetRangePuantajlar(rangePuantajlar);

      try {
        rangeYakitlar = await getAracYakitlarByRange([santiyeId], ozetBaslangic, ozetBitis);
        setOzetRangeYakitlar(rangeYakitlar);
      } catch (err) {
        const e = err as { message?: string; code?: string; details?: string; hint?: string } | null;
        console.error("getAracYakitlarByRange (ozet) hatası:", { message: e?.message, code: e?.code, details: e?.details, hint: e?.hint, ham: err });
        setOzetRangeYakitlar([]);
      }
    } catch (err) {
      // Boş {} yerine gerçek alanları bas (PostgrestError ham console.error'da {} görünebiliyor).
      const e = err as { message?: string; code?: string; details?: string; hint?: string } | null;
      console.error("getAracPuantajByRange hatası:", { message: e?.message, code: e?.code, details: e?.details, hint: e?.hint, ham: err });
      setOzetRangePuantajlar([]);
      setOzetRangeYakitlar([]);
    }

    // Kira bedeli için araç id listesi:
    // (1) Şu an bu şantiyede atanmış olanlar +
    // (2) Bu tarih aralığında bu şantiyede puantajı olanlar +
    // (3) Bu tarih aralığında bu şantiyede yakıt verilen araçlar
    // (Araç şantiyeden çıkarılsa da geçmiş veriler gözükmeli)
    const idSet = new Set<string>();
    for (const a of araclar) {
      if ((a.durum ?? "aktif") !== "pasif" && a.santiye_id === santiyeId) idSet.add(a.id);
    }
    for (const p of rangePuantajlar) idSet.add(p.arac_id);
    for (const y of rangeYakitlar) idSet.add(y.arac_id);
    const idList = Array.from(idSet);

    try {
      const kira = await getAracKiraBedelleri(idList);
      setKiraMap(kira);
    } catch (err) {
      console.error("getAracKiraBedelleri hatası:", err);
      setKiraMap(new Map());
    }

    // Tarih aralığındaki override'lar
    try {
      const by = parseInt(ozetBaslangic.slice(0, 4), 10);
      const bm = parseInt(ozetBaslangic.slice(5, 7), 10);
      const ey = parseInt(ozetBitis.slice(0, 4), 10);
      const em = parseInt(ozetBitis.slice(5, 7), 10);
      const overridesMap = await getAracOzetOverridesByRange(santiyeId, by, bm, ey, em);
      setOzetOverridesMap(overridesMap);
    } catch (err) {
      console.error("getAracOzetOverridesByRange hatası:", err);
      setOzetOverridesMap(new Map());
    }

  }, [santiyeId, araclar, ozetBaslangic, ozetBitis]);

  useEffect(() => { loadOzet(); }, [loadOzet]);

  const ayinGunSayisi = gunSayisi(yil, ay);
  const gunler = useMemo(() => Array.from({ length: ayinGunSayisi }, (_, i) => i + 1), [ayinGunSayisi]);
  // GÖRÜNTÜLEME SINIRI — Kullanıcı Ayarları > "Puantaj görüntüleme (gün)". Eskiden yalnız işlem
  // (yazma) kontrol ediliyordu; görüntüleme değeri kaydediliyor ama uygulanmıyordu, kısıtlı kullanıcı
  // geçmiş tüm günleri görebiliyordu. Sınır dışındaki günün hücresi artık boş çizilir.
  // Yetki profili HENÜZ YÜKLENMEDİYSE gizle (fail-closed): tarihIzinliMi(null) true döner,
  // bu yüzden ilk render'da tüm günler görünüp profil gelince kayboluyordu.
  const gunGorunur = useCallback(
    (g: number) => !yetkiYukleniyor && tarihIzinliMi(kullanici, tarihStr(yil, ay, g), "puantaj", "goruntuleme"),
    [kullanici, yetkiYukleniyor, yil, ay],
  );
  const gorGunLimit = izinGunSayisi(kullanici, "puantaj", "goruntuleme");

  // Sadece üzerinde aktif araç ataması olan şantiyeler
  // (Atama sekmesinde tüm şantiyeler gösterilir; bu liste sadece puantaj sekmesi için)
  // Kısıtlı kullanıcı: sadece atandığı şantiyeleri görsün
  const santiyelerAtamalı = useMemo(() => {
    const atamaliIds = new Set(
      araclar
        .filter((a) => (a.durum ?? "aktif") !== "pasif" && a.santiye_id)
        .map((a) => a.santiye_id as string)
    );
    const atamali = santiyeler.filter((s) => atamaliIds.has(s.id));
    return filtreliSantiyeler(atamali, kullanici);
  }, [araclar, santiyeler, kullanici]);

  // Dönem dropdown'u için yıl/ay seçenekleri (geçen yıl + bu yıl + gelecek yıl)
  const ayYilSecenekleri = useMemo(() => {
    const liste: { y: number; m: number }[] = [];
    const buYil = bugun.getFullYear();
    for (let y = buYil - 2; y <= buYil + 1; y++) {
      for (let m = 1; m <= 12; m++) {
        liste.push({ y, m });
      }
    }
    // En yeni en üstte
    liste.reverse();
    // Şu anki yıl/ay yoksa (tarihler dışında) ekle
    if (!liste.some((x) => x.y === yil && x.m === ay)) {
      liste.unshift({ y: yil, m: ay });
    }
    return liste;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [yil, ay]);

  // Bu şantiyede gösterilecek araçlar:
  // 1) santiye_id'si bu olan araçlar
  // 2) Bu ay puantajı olan araçlar (isim listesinde değilse bile)
  const goruntulenenAraclar = useMemo(() => {
    // "trafikten_cekildi" araçlar da dahil — sadece "pasif" hariç
    const kullanilabilir = araclar.filter((a) => (a.durum ?? "aktif") !== "pasif");
    const buAyPuantajVerilmis = new Set(puantajlar.map((p) => p.arac_id));
    let liste = kullanilabilir.filter(
      (a) => a.santiye_id === santiyeId || buAyPuantajVerilmis.has(a.id)
    );
    // Genel arama filtresi (Türkçe karakter duyarsız)
    const q = trAramaNormalize(puantajArama);
    if (q) {
      liste = liste.filter((a) => {
        const sahibi = a.tip === "ozmal"
          ? (a.firmalar?.firma_adi ?? "")
          : (a.kiralama_firmasi ?? "");
        const text = trAramaNormalize(
          [a.plaka, a.marka, a.model, a.cinsi, sahibi].filter(Boolean).join(" "),
        );
        return text.includes(q);
      });
    }
    // Önce CİNSE, cins içinde ARAÇ SAHİBİNE, en son plakaya göre sırala — tablo bu iki
    // kırılımla gruplanıyor. Boş cins/sahip kendi seviyesinde en sona düşer. PDF/Excel
    // çıktısı da bu listeden türüyor, dolayısıyla onlar da aynı sırada çıkar.
    const sahipAdi = (x: typeof liste[number]) =>
      (x.tip === "ozmal" ? (x.firmalar?.firma_adi ?? "") : (x.kiralama_firmasi ?? "")).trim();
    return liste.sort((a, b) => {
      const ac = (a.cinsi ?? "").trim();
      const bc = (b.cinsi ?? "").trim();
      if (!ac !== !bc) return ac ? -1 : 1;
      const c = ac.localeCompare(bc, "tr");
      if (c !== 0) return c;
      const as = sahipAdi(a);
      const bs = sahipAdi(b);
      if (!as !== !bs) return as ? -1 : 1;
      const sf = as.localeCompare(bs, "tr");
      if (sf !== 0) return sf;
      return a.plaka.localeCompare(b.plaka, "tr");
    });
  }, [araclar, puantajlar, santiyeId, puantajArama]);

  // Araç cinsi — puantaj tablosunda gruplama anahtarı. Boş/eksik olanlar tek grupta,
  // listenin en sonunda toplanır.
  const CINS_BOS = "Cinsi girilmemiş";
  const aracCinsi = (a: { cinsi?: string | null }) => (a.cinsi ?? "").trim() || CINS_BOS;

  // cins → o cinsteki araç sayısı (grup başlığında gösterilir)
  const cinsAdetMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of goruntulenenAraclar) {
      const c = aracCinsi(a);
      m.set(c, (m.get(c) ?? 0) + 1);
    }
    return m;
  }, [goruntulenenAraclar]);

  // Hızlı erişim için: arac_id -> Map<gün, puantaj>
  // Ekrandaki ay+şantiye ile YÜKLÜ verinin ayı aynı mı? Değilse hiçbir kayıt çizilmez —
  // ay değiştirildiği anki ilk render'da eski ayın puantajları görünüp kayboluyordu.
  // Bu gün rozet alır mı? İki şart birlikte:
  //  1) Gün, aracın "tek depoyla gidilemez" aralıklarından birinin içinde
  //     (aralığın uç günleri dolum günleridir, onlar hariç).
  //  2) O gün FİİLEN ÇALIŞILMIŞ. Aralık 57 gün sürse de sorunlu olan, içindeki
  //     çalışılan günlerdir; tatil ve çalışılmayan günler depoyu boşaltmaz.
  const yakitsizGunAralik = (aracId: string, gun: number, durum?: AracPuantajDurum): YakitsizAralikBilgi | null => {
    if (durum !== "calisti" && durum !== "yarim_gun") return null;
    const araliklar = yakitsizAralik.get(aracId);
    if (!araliklar) return null;
    const tarih = `${yil}-${String(ay).padStart(2, "0")}-${String(gun).padStart(2, "0")}`;
    return araliklar.find((x) => tarih > x.bas && tarih < x.bit) ?? null;
  };
  const yakitsizGunMu = (aracId: string, gun: number, durum?: AracPuantajDurum): boolean =>
    yakitsizGunAralik(aracId, gun, durum) != null;

  // Bu gün ÇALIŞMA AÇIĞI rozeti alır mı? Kural yakıt rozetiyle aynı: gün, açığı olan bir
  // sayaç aralığının İÇİNDE olmalı (uç günler okuma günleridir) ve o gün fiilen çalışılmış olmalı.
  const calismaAcikAralik = (aracId: string, gun: number, durum?: AracPuantajDurum): AcikAralikBilgi | null => {
    if (durum !== "calisti" && durum !== "yarim_gun") return null;
    const araliklar = acikAralik.get(aracId);
    if (!araliklar) return null;
    const tarih = `${yil}-${String(ay).padStart(2, "0")}-${String(gun).padStart(2, "0")}`;
    return araliklar.find((x) => tarih > x.bas && tarih < x.bit) ?? null;
  };
  const calismaAcikGunMu = (aracId: string, gun: number, durum?: AracPuantajDurum): boolean =>
    calismaAcikAralik(aracId, gun, durum) != null;

  const veriHazir = veriAnahtari === `${yil}-${ay}|${santiyeId}`;
  // Izgaranın kaydırma konumu F5'te korunur — veri geldikten sonra geri yüklenir.
  const izgaraRef = useKaydirmaHafizasi<HTMLDivElement>("puantaj-arac:izgara", veriHazir);
  const aracGunMap = useMemo(() => {
    const m = new Map<string, Map<number, AracPuantaj>>();
    if (!veriHazir) return m;
    for (const p of puantajlar) {
      const gun = parseInt(p.tarih.slice(8, 10), 10);
      if (!m.has(p.arac_id)) m.set(p.arac_id, new Map());
      m.get(p.arac_id)!.set(gun, p);
    }
    return m;
  }, [puantajlar, veriHazir]);

  // Hızlı erişim: arac_id -> Map<gün, toplam yakıt lt>
  // Sadece SEÇİLİ ŞANTİYE'de alınan yakıtlar — diğer şantiyelerin yakıtları
  // bu sayfada görünmemeli (kullanıcının bulunduğu şantiyenin verileri).
  const aracGunYakitMap = useMemo(() => {
    const m = new Map<string, Map<number, number>>();
    if (!veriHazir) return m;
    for (const y of aylikYakitlar) {
      if (santiyeId && y.santiye_id !== santiyeId) continue;
      const gun = parseInt(y.tarih.slice(8, 10), 10);
      if (!m.has(y.arac_id)) m.set(y.arac_id, new Map());
      const gMap = m.get(y.arac_id)!;
      gMap.set(gun, (gMap.get(gun) ?? 0) + y.miktar_lt);
    }
    return m;
  }, [aylikYakitlar, santiyeId, veriHazir]);

  // Özet rapor — arac_id + dönem tarih aralığı -> toplam yakıt lt
  function ozetAracYakitToplam(aracId: string, donemBaslangic: string, donemBitis: string): number {
    let toplam = 0;
    for (const y of ozetRangeYakitlar) {
      if (y.arac_id !== aracId) continue;
      if (y.tarih >= donemBaslangic && y.tarih <= donemBitis) toplam += y.miktar_lt;
    }
    return toplam;
  }

  // Bir aracın o ay içindeki toplam çalışma günü (Çalıştı=1, Yarım gün=0.5)
  function aracToplamGun(aracId: string): number {
    const gunMap = aracGunMap.get(aracId);
    if (!gunMap) return 0;
    let toplam = 0;
    for (const p of gunMap.values()) {
      if (p.durum === "calisti") toplam += 1;
      else if (p.durum === "yarim_gun") toplam += 0.5;
    }
    return toplam;
  }

  // ========== ÖZET RAPOR: Tarih aralığı bazlı hesaplamalar ==========

  function formatTL(tutar: number): string {
    return tutar.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " TL";
  }

  // Özet Rapor'da görüntülenecek araçlar:
  // (1) Şu an bu şantiyeye atanmış olanlar +
  // (2) Bu tarih aralığında bu şantiyede puantajı olanlar +
  // (3) Bu tarih aralığında bu şantiyede yakıt verilen araçlar
  // (Araç şantiyeden çıkarılsa bile eskiye dönük kayıtlar görünmeli — kaybolmamalı)
  const ozetAraclari = useMemo(() => {
    const idsInRange = new Set<string>();
    for (const p of ozetRangePuantajlar) idsInRange.add(p.arac_id);
    for (const y of ozetRangeYakitlar) idsInRange.add(y.arac_id);

    // Arama — sondaki boşluk varsa tam kelime modu (örn. "kamyon " sadece kamyonu, kamyoneti getirmez)
    // Türkçe karakter ve büyük/küçük harf duyarlılığı yok (İ/I/ı/i hepsi eşleşir).
    const aramaTrimmedSon = ozetArama.replace(/\s+$/, "");
    const tamKelime = ozetArama.trim().length > 0 && ozetArama !== aramaTrimmedSon;
    const aramaQ = trAramaNormalize(ozetArama.trim());
    let aramaRegex: RegExp | null = null;
    if (tamKelime && aramaQ) {
      const escaped = aramaQ.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      aramaRegex = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i");
    }

    return araclar
      .filter((a) => (a.durum ?? "aktif") !== "pasif"
        && (a.santiye_id === santiyeId || idsInRange.has(a.id)))
      .filter((a) => {
        if (ozetFiltreFirma === "tumu") return true;
        const sahibi = a.tip === "ozmal"
          ? (a.firmalar?.firma_adi ?? "")
          : (a.kiralama_firmasi ?? "");
        return sahibi === ozetFiltreFirma;
      })
      .filter((a) => {
        if (!aramaQ) return true;
        const sahibi = a.tip === "ozmal"
          ? (a.firmalar?.firma_adi ?? "")
          : (a.kiralama_firmasi ?? "");
        const text = trAramaNormalize([a.plaka, a.marka, a.model, a.cinsi, sahibi].filter(Boolean).join(" "));
        if (aramaRegex) return aramaRegex.test(text);
        return text.includes(aramaQ);
      })
      // Puantaj sekmesiyle aynı düzen: önce CİNS, cins içinde ARAÇ SAHİBİ, en son plaka.
      // Cinsi/sahibi girilmemiş olanlar kendi seviyesinde en sona düşer.
      // PDF ve Excel çıktıları da bu listeden türediği için aynı sırayı alır.
      .sort((a, b) => {
        const ac = (a.cinsi ?? "").trim();
        const bc = (b.cinsi ?? "").trim();
        if (!ac !== !bc) return ac ? -1 : 1;
        const c = ac.localeCompare(bc, "tr");
        if (c !== 0) return c;
        const as = (a.tip === "ozmal" ? (a.firmalar?.firma_adi ?? "") : (a.kiralama_firmasi ?? "")).trim();
        const bs = (b.tip === "ozmal" ? (b.firmalar?.firma_adi ?? "") : (b.kiralama_firmasi ?? "")).trim();
        if (!as !== !bs) return as ? -1 : 1;
        const sf = as.localeCompare(bs, "tr");
        if (sf !== 0) return sf;
        return a.plaka.localeCompare(b.plaka, "tr");
      });
  }, [araclar, santiyeId, ozetRangePuantajlar, ozetRangeYakitlar, ozetFiltreFirma, ozetArama]);


  const ozetSatirlari = useMemo<OzetSatir[]>(() => {
    // NOT: eskiden `new Date(t + "T00:00:00")` + `toISOString()` ile hesaplanıyordu;
    // yerel gece yarısı UTC'de önceki güne düştüğü için kira dönemi sınırları bir gün
    // kaymış çıkıyor, bitişik dönemler de birleşmiyordu.
    const tarihEkleGun = gunEkle;

    const rangeStart = ozetBaslangic;
    const rangeEnd = ozetBitis;
    const satirlar: OzetSatir[] = [];

    for (const arac of ozetAraclari) {
      const kiralar = kiraMap.get(arac.id) ?? [];
      // Artan tarihe göre sırala
      const kiralarAsc = [...kiralar].sort((a, b) =>
        a.gecerli_tarih.localeCompare(b.gecerli_tarih)
      );

      // Tarife dönemlerini aralıkla kes (null = kira tarifesi yok)
      type Donem = { baslangic: string; bitis: string; aylikBedel: number | null };
      const donemler: Donem[] = [];

      if (kiralarAsc.length === 0) {
        // Hiç kira tarifesi yok - yine de aracı tabloda göster; gerçek puantajdan sayıları hesapla
        const orijinalSayilar: Record<AracPuantajDurum, number> = {
          calisti: 0, yarim_gun: 0, calismadi: 0,
          arizali: 0, operator_yok: 0, tatil: 0, dis_gorev: 0, santiyeden_ayrildi: 0,
        };
        for (const p of ozetRangePuantajlar) {
          if (p.arac_id !== arac.id) continue;
          if (p.tarih < rangeStart || p.tarih > rangeEnd) continue;
          orijinalSayilar[p.durum]++;
        }
        // Override uygula (rangeStart ay'ından)
        const sayilar: Record<AracPuantajDurum, number> = { ...orijinalSayilar };
        const yilNk = parseInt(rangeStart.slice(0, 4), 10);
        const ayNk = parseInt(rangeStart.slice(5, 7), 10);
        let overrideNk: AracPuantajOverride | null = null;
        const aracOverridesNk = ozetOverridesMap.get(arac.id) ?? [];
        const bulunanNk = aracOverridesNk.find((o) => o.donem_baslangic === rangeStart);
        if (bulunanNk) {
          overrideNk = bulunanNk;
          for (const key of OVERRIDE_DURUMLARI) {
            const v = bulunanNk[key];
            if (v !== null && v !== undefined) sayilar[key] = v;
          }
        }
        const toplamGunNk = sayilar.calisti + sayilar.yarim_gun * 0.5;
        satirlar.push({
          key: `${arac.id}-nokira`,
          arac,
          donemBaslangic: rangeStart,
          donemBitis: rangeEnd,
          aylikBedel: null,
          sayilar,
          orijinalSayilar,
          override: overrideNk,
          duzenlenebilir: true,
          toplamGun: toplamGunNk,
          toplamKira: 0,
          kiraPerDurum: { calisti: 0, yarim_gun: 0, calismadi: 0, arizali: 0, operator_yok: 0, tatil: 0, dis_gorev: 0, santiyeden_ayrildi: 0 },
          donemSayisi: 1,
          donemIndex: 0,
        });
        continue;
      }

      // İlk tarife aralık başlangıcından sonra başlıyorsa, başta kirasız bir boşluk dönemi var.
      // Bu dönem için `aylikBedel: null` ile ayrı bir satır oluşturulur - geriye dönük uygulama YAPMA.
      if (kiralarAsc[0].gecerli_tarih > rangeStart) {
        const ilkBitis = tarihEkleGun(kiralarAsc[0].gecerli_tarih, -1);
        const gapEnd = ilkBitis > rangeEnd ? rangeEnd : ilkBitis;
        if (gapEnd >= rangeStart) {
          donemler.push({
            baslangic: rangeStart,
            bitis: gapEnd,
            aylikBedel: null,
          });
        }
      }

      for (let i = 0; i < kiralarAsc.length; i++) {
        const k = kiralarAsc[i];
        const next = kiralarAsc[i + 1];
        let segStart = k.gecerli_tarih;
        if (segStart < rangeStart) segStart = rangeStart;
        let segEnd = next ? tarihEkleGun(next.gecerli_tarih, -1) : rangeEnd;
        if (segEnd > rangeEnd) segEnd = rangeEnd;
        if (segStart > rangeEnd) continue;
        if (segEnd < rangeStart) continue;
        if (segStart > segEnd) continue;
        donemler.push({ baslangic: segStart, bitis: segEnd, aylikBedel: k.aylik_bedel });
      }

      // Ardışık aynı bedelli dönemleri birleştir (null === null dahil)
      const merged: Donem[] = [];
      for (const d of donemler) {
        const last = merged[merged.length - 1];
        if (last && last.aylikBedel === d.aylikBedel && tarihEkleGun(last.bitis, 1) === d.baslangic) {
          last.bitis = d.bitis;
        } else {
          merged.push({ ...d });
        }
      }

      if (merged.length === 0) {
        // Hiç dönem oluşmadıysa (edge case): boş 1 satır (düzenlenebilir)
        const bosSayilar: Record<AracPuantajDurum, number> = {
          calisti: 0, yarim_gun: 0, calismadi: 0,
          arizali: 0, operator_yok: 0, tatil: 0, dis_gorev: 0, santiyeden_ayrildi: 0,
        };
        satirlar.push({
          key: `${arac.id}-empty`,
          arac,
          donemBaslangic: rangeStart,
          donemBitis: rangeEnd,
          aylikBedel: kiralarAsc[kiralarAsc.length - 1]?.aylik_bedel ?? null,
          sayilar: { ...bosSayilar },
          orijinalSayilar: { ...bosSayilar },
          override: null,
          duzenlenebilir: true,
          toplamGun: 0,
          toplamKira: 0,
          kiraPerDurum: { calisti: 0, yarim_gun: 0, calismadi: 0, arizali: 0, operator_yok: 0, tatil: 0, dis_gorev: 0, santiyeden_ayrildi: 0 },
          donemSayisi: 1,
          donemIndex: 0,
        });
        continue;
      }

      merged.forEach((d, idx) => {
        // Döneme ait puantajları filtrele
        const orijinalSayilar: Record<AracPuantajDurum, number> = {
          calisti: 0, yarim_gun: 0, calismadi: 0,
          arizali: 0, operator_yok: 0, tatil: 0, dis_gorev: 0, santiyeden_ayrildi: 0,
        };
        let kira = 0;
        // KİRA = 30 GÜNLÜK bedel mantığı: günlük kira = aylık bedel ÷ 30 (ayın uzunluğundan
        // BAĞIMSIZ — 31 çeken ayda da, Şubat'ta da gün başı = bedel/30). Çalışılan gün ×
        // (bedel/30). Tüm durumlar için biriktirilir; seçili-durum sarmalayıcısı toplar.
        const gunBasi30 = d.aylikBedel !== null ? d.aylikBedel / 30 : 0;
        const kiraPerDurumOrijinal: Record<AracPuantajDurum, number> = {
          calisti: 0, yarim_gun: 0, calismadi: 0,
          arizali: 0, operator_yok: 0, tatil: 0, dis_gorev: 0, santiyeden_ayrildi: 0,
        };
        for (const p of ozetRangePuantajlar) {
          if (p.arac_id !== arac.id) continue;
          if (p.tarih < d.baslangic || p.tarih > d.bitis) continue;
          orijinalSayilar[p.durum]++;
          if (d.aylikBedel !== null) {
            const carpan = p.durum === "yarim_gun" ? 0.5 : 1;
            kiraPerDurumOrijinal[p.durum] += gunBasi30 * carpan;
            // Kira sadece tarife olan dönemler için hesaplanır (override'dan etkilenmez)
            if (p.durum === "calisti" || p.durum === "yarim_gun") {
              kira += p.durum === "calisti" ? gunBasi30 : gunBasi30 * 0.5;
            }
          }
        }

        // Her satır düzenlenebilir (override donem başlangıç ayına göre saklanır)
        const duzenlenebilir = true;

        // Override varsa uygula (donem başlangıç tarihi bazlı — aynı aracın farklı dönemleri ayrı override)
        let override: AracPuantajOverride | null = null;
        const sayilar: Record<AracPuantajDurum, number> = { ...orijinalSayilar };
        const aracOverrides = ozetOverridesMap.get(arac.id) ?? [];
        const bulunan = aracOverrides.find((o) => o.donem_baslangic === d.baslangic);
        if (bulunan) {
          override = bulunan;
          for (const key of OVERRIDE_DURUMLARI) {
            const v = bulunan[key];
            if (v !== null && v !== undefined) sayilar[key] = v;
          }
        }

        // Yarım gün sütununda 1, 2, 3 gösterilir ama Toplam Gün'de 0.5 olarak sayılır
        const toplamGun = sayilar.calisti + sayilar.yarim_gun * 0.5;

        // Toplam kira: override varsa override sayılarından, yoksa orijinal puantajdan hesapla.
        // Her durumda günlük = aylık bedel ÷ 30 (30 günlük kira mantığı).
        let toplamKira = kira; // varsayılan: orijinal puantajdan hesaplanan
        const kiraPerDurum: Record<AracPuantajDurum, number> = { ...kiraPerDurumOrijinal };
        if (override && d.aylikBedel !== null) {
          // Override sonrası kira'yı yeniden hesapla (günlük = bedel/30 × override sayısı)
          toplamKira = (sayilar.calisti * gunBasi30) + (sayilar.yarim_gun * gunBasi30 * 0.5);
          for (const k of ["calisti", "yarim_gun", "calismadi", "arizali", "operator_yok", "tatil", "dis_gorev"] as AracPuantajDurum[]) {
            const carpan = k === "yarim_gun" ? 0.5 : 1;
            kiraPerDurum[k] = sayilar[k] * gunBasi30 * carpan;
          }
        }

        satirlar.push({
          key: `${arac.id}-${idx}`,
          arac,
          donemBaslangic: d.baslangic,
          donemBitis: d.bitis,
          aylikBedel: d.aylikBedel,
          sayilar,
          orijinalSayilar,
          override,
          duzenlenebilir,
          toplamGun,
          toplamKira,
          kiraPerDurum,
          donemSayisi: merged.length,
          donemIndex: idx,
        });
      });
    }

    // Hiç puantaj işaretlenmemiş VE yakıt almamış araçları gizle
    // (puantaj yoksa bile o dönemde mazot aldıysa özet raporda görünsün)
    return satirlar.filter((s) => {
      const toplamKayit = Object.values(s.sayilar).reduce((t, n) => t + n, 0);
      if (toplamKayit > 0) return true;
      // Puantaj yoksa yakıt kontrolü yap
      const toplamYakit = ozetRangeYakitlar.reduce((acc, y) => {
        if (y.arac_id !== s.arac.id) return acc;
        if (y.tarih < s.donemBaslangic || y.tarih > s.donemBitis) return acc;
        return acc + y.miktar_lt;
      }, 0);
      return toplamYakit > 0;
    });
  }, [ozetAraclari, kiraMap, ozetRangePuantajlar, ozetBaslangic, ozetBitis, ozetOverridesMap, ozetRangeYakitlar]);

  // Seçili durumlara göre toplamGun ve toplamKira yeniden hesaplanır.
  // Tabloda gösterilen ve PDF/Excel çıktısı, GENEL TOPLAM, firma toplamı hep
  // bu wrapper üzerinden gider — kullanıcı tablo başlığındaki ikonlara
  // tıklayarak hangi durumların hesaba dahil edileceğini seçer.
  const ozetSatirlariSecili = useMemo<OzetSatir[]>(() => {
    return ozetSatirlari.map((s) => {
      let toplamGun = 0;
      let toplamKira = 0;
      for (const d of OZET_DURUMLARI) {
        if (!seciliDurumlar.has(d.kod)) continue;
        const cnt = s.sayilar[d.kod] ?? 0;
        const carpan = d.kod === "yarim_gun" ? 0.5 : 1;
        toplamGun += cnt * carpan;
        // Kira: gün-bazlı kiraPerDurum'dan topla (her gün kendi ayına bölünmüş; carpan dahil).
        // Tek-ay gün-başı yerine bu kullanıldığı için Tümü ile geniş tarih aralığı AYNI sonucu verir.
        toplamKira += s.kiraPerDurum[d.kod] ?? 0;
      }
      return { ...s, toplamGun, toplamKira };
    });
  }, [ozetSatirlari, seciliDurumlar]);

  function durumToggle(kod: AracPuantajDurum) {
    setSeciliDurumlar((prev) => {
      const next = new Set(prev);
      if (next.has(kod)) next.delete(kod);
      else next.add(kod);
      return next;
    });
  }

  // Kira bedeli kaydetme
  async function kiraKaydet() {
    if (!kiraDialogArac) return;
    const bedel = parseFloat(kiraDialogBedel.replace(/[^\d.,]/g, "").replace(",", "."));
    if (isNaN(bedel) || bedel < 0) { toast.error("Geçerli bir tutar girin."); return; }
    if (!kiraDialogTarih) { toast.error("Geçerlilik tarihi girin."); return; }
    setKiraDialogLoading(true);
    try {
      await upsertAracKiraBedeli(kiraDialogArac.id, bedel, kiraDialogTarih, kullanici?.id ?? null);
      await loadOzet();
      toast.success("Kira bedeli güncellendi.");
      setKiraDialogOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("Kira bedeli kaydetme hatası:", err);
      // "relation does not exist" -> tablo yok
      if (msg.includes("does not exist") || msg.includes("relation")) {
        toast.error("arac_kira_bedeli tablosu Supabase'de yok. SQL'i çalıştırmanız gerekiyor.", { duration: toastSuresi() });
      } else {
        toast.error(`Kaydetme hatası: ${msg}`, { duration: toastSuresi() });
      }
    }
    finally { setKiraDialogLoading(false); }
  }

  function kiraDialogAc(arac: AracWithRelations) {
    setKiraDialogArac(arac);
    setKiraDialogBedel("");
    setKiraDialogTarih(yerelBugun());
    setKiraEditId(null);
    setKiraGecmisAcik(false);
    setKiraDialogOpen(true);
  }

  // Bir kira kaydını inline düzenlemeye başla
  function kiraEditBasla(k: AracKiraBedeli) {
    setKiraEditId(k.id);
    setKiraEditBedel(String(k.aylik_bedel));
    setKiraEditTarih(k.gecerli_tarih);
  }

  async function kiraEditKaydet() {
    if (!kiraEditId) return;
    const bedel = parseFloat(kiraEditBedel.replace(",", "."));
    if (isNaN(bedel) || bedel < 0) { toast.error("Geçerli bir tutar girin."); return; }
    if (!kiraEditTarih) { toast.error("Tarih girin."); return; }
    try {
      await updateAracKiraBedeli(kiraEditId, bedel, kiraEditTarih);
      await loadOzet();
      toast.success("Kira kaydı güncellendi.");
      setKiraEditId(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(`Güncelleme hatası: ${msg}`);
    }
  }

  async function kiraSilOnayla() {
    if (!kiraSilId) return;
    try {
      await deleteAracKiraBedeli(kiraSilId);
      await loadOzet();
      toast.success("Kira kaydı silindi.");
      setKiraSilId(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(`Silme hatası: ${msg}`);
    }
  }

  // Durum sayıları override dialog - tek bir durum için
  function overrideDialogAc(satir: OzetSatir, durum: AracPuantajDurum) {
    if (!satir.duzenlenebilir) {
      toast.error("Bu satır düzenlenemez: çoklu ay veya kira tarife değişikliği içeriyor.");
      return;
    }
    setOverrideDialogSatir(satir);
    setOverrideDialogDurum(durum);
    setOverrideDialogDeger(String(satir.sayilar[durum]));
    setOverrideDialogOpen(true);
  }

  async function overrideDialogKaydet() {
    if (!overrideDialogSatir || !overrideDialogDurum || !santiyeId) return;
    const yil = parseInt(overrideDialogSatir.donemBaslangic.slice(0, 4), 10);
    const ay = parseInt(overrideDialogSatir.donemBaslangic.slice(5, 7), 10);

    const v = overrideDialogDeger.trim();
    let yeniDeger: number | null;
    if (v === "") {
      yeniDeger = null; // boş = override sıfırla, orijinale dön
    } else {
      const n = parseFloat(v.replace(",", "."));
      if (isNaN(n) || n < 0) {
        toast.error("Geçerli bir sayı girin.");
        return;
      }
      yeniDeger = n;
    }

    // Dönemdeki gün sayısını hesapla
    const donemBas = new Date(overrideDialogSatir.donemBaslangic + "T00:00:00");
    const donemBit = new Date(overrideDialogSatir.donemBitis + "T00:00:00");
    const donemGunSayisi = Math.round((donemBit.getTime() - donemBas.getTime()) / (1000 * 60 * 60 * 24)) + 1;

    // Toplam gün kontrolü: tüm durumların toplamı dönem gün sayısını aşamaz
    const degerToUse = yeniDeger ?? overrideDialogSatir.orijinalSayilar[overrideDialogDurum];
    let tumDurumlarToplami = 0;
    for (const d of OZET_DURUMLARI) {
      if (d.kod === overrideDialogDurum) {
        tumDurumlarToplami += degerToUse;
      } else {
        tumDurumlarToplami += overrideDialogSatir.sayilar[d.kod];
      }
    }
    if (tumDurumlarToplami > donemGunSayisi) {
      toast.error(
        `Toplam gün sayısı (${tumDurumlarToplami}) dönemdeki gün sayısını (${donemGunSayisi}) aşamaz.`,
        { duration: toastSuresi() },
      );
      return;
    }

    // Sadece bu durum alanı gönderilir; upsert diğer alanlara dokunmaz
    const parsed = { [overrideDialogDurum]: yeniDeger };

    setOverrideDialogLoading(true);
    try {
      await upsertAracOzetOverride(
        overrideDialogSatir.arac.id,
        santiyeId,
        yil,
        ay,
        overrideDialogSatir.donemBaslangic,
        parsed,
        kullanici?.id ?? null,
      );
      await loadOzet();
      toast.success("Güncellendi.");
      setOverrideDialogOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("Override kaydetme hatası:", err);
      if (msg.includes("does not exist") || msg.includes("relation")) {
        toast.error("arac_puantaj_override tablosu Supabase'de yok. SQL'i çalıştırmanız gerekiyor.", { duration: toastSuresi() });
      } else {
        toast.error(`Kaydetme hatası: ${msg}`, { duration: toastSuresi() });
      }
    } finally {
      setOverrideDialogLoading(false);
    }
  }

  // Hücreye tıkla -> dialog aç (diğer şantiyede puantajlıysa engelle)
  function hucreTikla(arac: AracWithRelations, gun: number) {
    // MOBİL: ilk dokunuş not balonunu açıyor, ikincisi burayı çağırıyor. Balon
    // kapatılmazsa pencerenin ÜSTÜNDE asılı kalıyordu — önce onu kaldır.
    setTooltip(null);
    if (!santiyeId) return;

    // Geriye dönük gün sınırı kontrolü
    const tarih = tarihStr(yil, ay, gun);
    if (!tarihIzinliMi(kullanici, tarih, "puantaj")) {
      toast.error(
        `Bu tarihe işlem yapamazsınız. Geriye dönük en fazla ${kullanici?.geriye_donus_gun ?? 0} gün izniniz var.`,
      );
      return;
    }

    const mevcut = aracGunMap.get(arac.id)?.get(gun);

    // Yetki: hücre boşsa ekleme yetkisi, doluysa düzenleme yetkisi gerekli
    if (!mevcut && !yEkle) {
      toast.error("Puantaj girme yetkiniz yok.");
      return;
    }
    if (mevcut && !yDuzenle && !ySil) {
      toast.error("Bu kayıtta düzenleme/silme yetkiniz yok.");
      return;
    }

    // Bu gün başka şantiyede puantajlı mı? (Bu şantiyede kayıt yoksa engelle)
    const digerCakisma = digerCakismalar.get(arac.id)?.get(gun);
    if (digerCakisma && !mevcut) {
      toast.error(
        `Bu araç ${gun}/${ay}/${yil} tarihinde "${digerCakisma.santiye_adi}" şantiyesinde puantajlı. Aynı araç aynı gün sadece 1 şantiyede olabilir.`
      );
      return;
    }

    setSeciliArac(arac);
    setSeciliGun(gun);
    setSeciliDurum(mevcut?.durum ?? null);
    setSeciliAciklama(mevcut?.aciklama ?? "");
    // O GÜNÜN göstergesi: önce puantaj kaydına yazılmış değer, yoksa o tarihte alınan yakıtın
    // sayaç okuması. İkisi de yoksa kutu BOŞ açılır — aracın güncel sayacını yazmak yanıltıyordu
    // (hangi güne tıklansa aynı sayı çıkıyor, 8 Eylül'e de 16 Eylül'e de "3603" yazıyordu).
    const gunTarih = tarihStr(yil, ay, gun);
    const yakitOkuma = aylikYakitlar.find((y) => y.arac_id === arac.id && y.tarih === gunTarih && (y.km_saat ?? 0) > 0);
    const gunlukGosterge = mevcut?.gosterge ?? yakitOkuma?.km_saat ?? null;
    setSeciliGosterge(gunlukGosterge != null ? String(gunlukGosterge) : "");
    setHucreDialogOpen(true);
  }

  // Durum butonuna tıklama:
  // - Açıklama zorunlu DEĞİLse: direkt kaydet ve kapat
  // - Açıklama zorunluysa:
  //   - Açıklama doluysa: direkt kaydet ve kapat
  //   - Açıklama boşsa: durumu highlight et, textarea'yı focus et, uyarı ver
  async function durumSec(durum: AracPuantajDurum) {
    if (!seciliArac || seciliGun === null || !santiyeId) return;
    const dBilgi = DURUM_MAP.get(durum)!;

    // Açıklama zorunlu ama boşsa -> uyarı + textarea focus
    // Görsel seçim değiştirilmez, kayıt yapılmaz; kullanıcı açıklama yazıp tekrar tıklamalı
    if (dBilgi.aciklamaZorunlu && !seciliAciklama.trim()) {
      toast.error(`"${dBilgi.label}" için açıklama girmek zorunludur.`);
      // Render sonrası focus için bir tick bekle
      setTimeout(() => aciklamaRef.current?.focus(), 50);
      return;
    }

    // Geçersiz tarih kontrolü — seciliGun ayın gerçek gün sayısından büyük olamaz
    // (ay değiştiğinde dialog açık kalırsa oluşabilecek sorun için defansif)
    const gercekAyinGunSayisi = gunSayisi(yil, ay);
    if (seciliGun > gercekAyinGunSayisi) {
      toast.error(
        `${AY_ADLARI[ay - 1]} ${yil} ayında ${seciliGun}. gün yoktur (bu ay ${gercekAyinGunSayisi} gündür).`,
      );
      setHucreDialogOpen(false);
      return;
    }

    const tarih = tarihStr(yil, ay, seciliGun);
    setDialogKaydediliyor(true);
    try {
      // Çakışma kontrolü
      const cakisma = await getAracPuantajCakisma(seciliArac.id, tarih);
      if (cakisma && cakisma.santiye_id !== santiyeId) {
        const isAdi = (cakisma as { santiyeler?: { is_adi: string } }).santiyeler?.is_adi ?? "başka şantiye";
        toast.error(`Bu araç ${tarih} tarihinde "${isAdi}" şantiyesinde puantajlanmış. Önce oradan kaldırın.`);
        return;
      }
      // Açıklama: kullanıcı yazdıysa kaydet, yoksa null
      const aciklamaToSave = seciliAciklama.trim() || null;
      console.log("[PUANTAJ KAYDET]", { tarih, arac: seciliArac.plaka, santiye: santiyeId, durum });
      const gostergeSayi = (() => {
        const v = parseFloat(seciliGosterge.replace(",", "."));
        return seciliGosterge.trim() === "" ? null : (isNaN(v) || v <= 0 ? null : v);
      })();
      await upsertAracPuantaj(seciliArac.id, santiyeId, tarih, durum, aciklamaToSave, kullanici?.id ?? null, gostergeSayi);

      // DOĞRULAMA — kaydın DB'ye gerçekten yazıldığını kontrol et
      // (RLS veya başka bir nedenle sessizce kaybolma kontrolü)
      const dogrulama = await getAracPuantajKayitlari(seciliArac.id, tarih);
      const savedRec = dogrulama.find((k) => k.santiye_id === santiyeId);
      if (!savedRec) {
        console.error("[PUANTAJ DOĞRULAMA BAŞARISIZ]", { tarih, arac: seciliArac.plaka, santiye: santiyeId, dogrulama });
        toast.error(
          `Kayıt DB'ye yazılamadı! (${tarih} tarihinde ${seciliArac.plaka}). ` +
          "RLS veya bir DB kısıtlaması engelliyor olabilir. Console'u kontrol edin.",
          { duration: toastSuresi() },
        );
        return;
      }
      console.log("[PUANTAJ KAYDET OK]", { tarih, id: savedRec.id });
      // Aracın GÜNCEL sayacı yalnız İLERİ gider. Geçmiş bir güne okuma girildiğinde güncel
      // sayacı geri çekmek yanlış olurdu — o değer artık günün kendi satırında duruyor.
      if (gostergeSayi != null && gostergeSayi > (seciliArac.guncel_gosterge ?? 0)) {
        await updateArac(seciliArac.id, { guncel_gosterge: gostergeSayi });
        setAraclar((prev) => prev.map((a) => a.id === seciliArac.id ? { ...a, guncel_gosterge: gostergeSayi } : a));
      }
      // Lokal state güncelle
      setPuantajlar((prev) => {
        const filtered = prev.filter((x) => !(x.arac_id === seciliArac.id && x.tarih === tarih));
        return [
          ...filtered,
          {
            id: cakisma?.id ?? crypto.randomUUID(),
            arac_id: seciliArac.id,
            santiye_id: santiyeId,
            tarih,
            durum,
            aciklama: aciklamaToSave,
            gosterge: gostergeSayi,
            created_at: new Date().toISOString(),
            created_by: kullanici?.id ?? null,
            created_by_ad: kullanici?.ad_soyad ?? null,
          },
        ];
      });
      // ŞANTİYEDEN AYRILDI: işaret konduğu anda araç şantiye atamasından da düşer.
      // Puantaj kaydı yerinde kaldığı için ızgarada görünmeye devam eder (goruntulenenAraclar
      // "bu ay puantajı olanlar"ı da alır) — ayrılış tarihi böylece kayıtta kalır.
      // Atama düşmezse SESSİZ GEÇİLMEZ: kullanıcı neyin yarım kaldığını görsün.
      if (durum === "santiyeden_ayrildi") {
        if (seciliArac.santiye_id === santiyeId) {
          try {
            await updateArac(seciliArac.id, { santiye_id: null });
            setAraclar((prev) => prev.map((a) => a.id === seciliArac.id ? { ...a, santiye_id: null } : a));
            toast.success(
              `${seciliArac.plaka} ${seciliGun} ${AY_ADLARI[ay - 1]} ${yil} tarihinde şantiyeden ayrıldı olarak işaretlendi ve şantiye atamasından düşürüldü.`,
              { duration: toastSuresi() },
            );
          } catch (err) {
            const msg = err instanceof Error ? err.message : "bilinmeyen hata";
            toast.error(
              `Puantaj kaydedildi ama araç şantiye atamasından DÜŞÜRÜLEMEDİ (${msg}). ` +
              "Araç Atama sekmesinden elle çıkarın.",
              { duration: toastSuresi() },
            );
          }
        } else {
          // Araç zaten bu şantiyeye atalı değil (başka şantiyede ya da boşta).
          // Atamasına dokunulmaz; işaret yine de kaydedilir.
          toast.success(`Ayrılış tarihi işaretlendi. (Araç zaten bu şantiyeye atalı değildi.)`, { duration: toastSuresi() });
        }
      } else {
        toast.success(`${dBilgi.label} olarak işaretlendi.`);
      }
      setHucreDialogOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Bir hata oluştu";
      toast.error(`Kaydedilirken hata: ${msg}`);
    } finally {
      setDialogKaydediliyor(false);
    }
  }

  // Hücreyi kaldır
  async function hucreyiKaldir() {
    if (!seciliArac || seciliGun === null) return;
    const tarih = tarihStr(yil, ay, seciliGun);
    setDialogKaydediliyor(true);
    try {
      await deleteAracPuantaj(seciliArac.id, tarih);
      setPuantajlar((prev) => prev.filter((x) => !(x.arac_id === seciliArac.id && x.tarih === tarih)));
      toast.success("Puantaj kaldırıldı.");
      setHucreDialogOpen(false);
    } catch { toast.error("Kaldırılırken hata oluştu."); }
    finally { setDialogKaydediliyor(false); }
  }

  function oncekiAy() {
    if (ay === 1) { setAy(12); setYil(yil - 1); }
    else setAy(ay - 1);
  }
  function sonrakiAy() {
    if (ay === 12) { setAy(1); setYil(yil + 1); }
    else setAy(ay + 1);
  }

  const seciliSantiye = santiyeler.find((s) => s.id === santiyeId);

  function gunHaftaSonu(gun: number): boolean {
    const d = new Date(yil, ay - 1, gun).getDay();
    return d === 0 || d === 6;
  }
  function gunAdi(gun: number): string {
    return GUN_KISA[new Date(yil, ay - 1, gun).getDay()];
  }

  // Aktif tab'a göre PDF veya Excel export et
  function exportPDF() {
    if (aktifTab === "ozet") return ozetExportPDF();
    return puantajExportPDF();
  }
  function exportExcel() {
    if (aktifTab === "ozet") return ozetExportExcel();
    return puantajExportExcel();
  }

  function puantajExportPDF() {
    if (!seciliSantiye) return;
    // Çıktıya ekranda görünen araçlar girer (arama/süzgeç neyi bıraktıysa o).
    const ciktiAraclar = goruntulenenAraclar;
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const pageWidth = doc.internal.pageSize.getWidth();

    // Sağ üst: oluşturma tarihi/saati (silik küçük)
    const simdi = new Date().toLocaleString("tr-TR", {
      day: "2-digit", month: "2-digit", year: "numeric",
      hour: "2-digit", minute: "2-digit",
    });
    doc.setFontSize(7);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(150, 150, 150);
    doc.text(`Olusturma: ${simdi}`, pageWidth - 14, 8, { align: "right" });
    doc.setTextColor(0, 0, 0);

    // Başlık
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.text(`Arac Puantaj - ${tr(seciliSantiye.is_adi)}`, 14, 12);
    doc.setFontSize(9);
    doc.setFont("helvetica", "normal");
    doc.text(`${tr(AY_ADLARI[ay - 1])} ${yil}`, 14, 17);

    // Lejant - renkli kutular + etiketler (üst kısımda yatay)
    let lejantX = 14;
    const lejantY = 22;
    doc.setFontSize(7);
    for (const d of DURUM_LISTESI) {
      // Renkli kutu
      doc.setFillColor(d.pdfRGB[0], d.pdfRGB[1], d.pdfRGB[2]);
      doc.roundedRect(lejantX, lejantY - 3, 5, 4, 0.5, 0.5, "F");
      // Sembol kutu içinde
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.text(d.pdfShort, lejantX + 2.5, lejantY, { align: "center" });
      // Etiket
      doc.setTextColor(60, 60, 60);
      doc.setFont("helvetica", "normal");
      doc.text(tr(d.label), lejantX + 6.5, lejantY);
      // Sonraki için x pozisyonunu güncelle (etiket genişliği + boşluk)
      lejantX += 6.5 + doc.getTextWidth(tr(d.label)) + 5;
    }
    doc.setTextColor(0, 0, 0);

    // Body: ilk kolon boş bırakılır (didDrawCell ile özel çizilir),
    // gün hücreleri pdfShort, son kolon toplam
    const body = ciktiAraclar.map((a) => {
      const gunMap = aracGunMap.get(a.id);
      return [
        "", // İlk kolon - özel çizim
        ...gunler.map((g) => {
          const p = gunMap?.get(g);
          return p ? DURUM_MAP.get(p.durum)?.pdfShort ?? "" : "";
        }),
        String(aracToplamGun(a.id)),
      ];
    });

    autoTable(doc, {
      startY: 26,
      head: [["Plaka / Marka-Model", ...gunler.map(String), "Toplam"]],
      body,
      styles: { fontSize: 7, cellPadding: 0.8, halign: "center", valign: "middle" },
      headStyles: { fillColor: [30, 58, 95], fontSize: 6, textColor: 255 },
      columnStyles: { 0: { halign: "left", cellWidth: 32, minCellHeight: 9 } },
      // Gün hücrelerini durum rengiyle boyat
      didParseCell: (data) => {
        if (data.section === "body" && data.column.index >= 1 && data.column.index <= gunler.length) {
          const txt = (data.cell.text[0] ?? "").trim();
          const rgb = PDF_RGB_MAP.get(txt);
          if (rgb) {
            data.cell.styles.fillColor = rgb;
            data.cell.styles.textColor = [255, 255, 255];
            data.cell.styles.fontStyle = "bold";
            data.cell.styles.fontSize = 8;
          }
        }
      },
      // İlk kolon: plaka büyük + marka/model küçük yazıyla manuel çiz
      didDrawCell: (data) => {
        if (data.section === "body" && data.column.index === 0) {
          const arac = ciktiAraclar[data.row.index];
          if (!arac) return;
          const x = data.cell.x + 1.5;
          const y = data.cell.y;
          const h = data.cell.height;

          // Plaka - büyük ve kalın
          doc.setFontSize(9);
          doc.setFont("helvetica", "bold");
          doc.setTextColor(20, 20, 30);
          doc.text(tr(arac.plaka), x, y + h * 0.45);

          // Marka / Model - daha küçük ve gri
          const mm = [arac.marka, arac.model].filter(Boolean).join(" ");
          if (mm) {
            doc.setFontSize(5.5);
            doc.setFont("helvetica", "normal");
            doc.setTextColor(110, 110, 120);
            doc.text(tr(mm), x, y + h * 0.85);
          }
          doc.setTextColor(0, 0, 0);
        }
        // Günler arasına dikey siyah ayırıcı çiz — renkli hücreler birbirine yapışmasın
        if (
          (data.section === "body" || data.section === "head") &&
          data.column.index >= 1 && data.column.index <= gunler.length
        ) {
          doc.setLineWidth(0.1);
          doc.setDrawColor(0, 0, 0);
          const xRight = data.cell.x + data.cell.width;
          doc.line(xRight, data.cell.y, xRight, data.cell.y + data.cell.height);
        }
        // Satırlar arasına yatay siyah ayırıcı çiz — her body satırının alt kenarına
        if (data.section === "body") {
          doc.setLineWidth(0.1);
          doc.setDrawColor(0, 0, 0);
          const yBottom = data.cell.y + data.cell.height;
          doc.line(data.cell.x, yBottom, data.cell.x + data.cell.width, yBottom);
        }
      },
    });

    // Açıklamalı puantajları altta listele
    const aciklamalilar: { plaka: string; tarih: string; durum: string; aciklama: string }[] = [];
    for (const a of ciktiAraclar) {
      const gunMap = aracGunMap.get(a.id);
      if (!gunMap) continue;
      for (const [g, p] of gunMap.entries()) {
        if (p.aciklama) {
          aciklamalilar.push({
            plaka: tr(a.plaka),
            tarih: `${g}/${ay}/${yil}`,
            durum: tr(DURUM_MAP.get(p.durum)?.label ?? ""),
            aciklama: tr(p.aciklama),
          });
        }
      }
    }
    if (aciklamalilar.length > 0) {
      const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
      doc.setFontSize(9);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(0, 0, 0);
      doc.text("Aciklamali Puantajlar", 14, finalY);
      autoTable(doc, {
        startY: finalY + 2,
        head: [["Plaka", "Tarih", "Durum", "Aciklama"]],
        body: aciklamalilar.map((x) => [x.plaka, x.tarih, x.durum, x.aciklama]),
        styles: { fontSize: 7, cellPadding: 1 },
        headStyles: { fillColor: [30, 58, 95], fontSize: 7, textColor: 255 },
        columnStyles: { 0: { cellWidth: 25 }, 1: { cellWidth: 22 }, 2: { cellWidth: 30 } },
      });
    }

    doc.save(`arac-puantaj-${seciliSantiye.is_adi.replace(/\s+/g, "-")}-${yil}-${String(ay).padStart(2, "0")}.pdf`);
  }

  function puantajExportExcel() {
    if (!seciliSantiye) return;
    // Çıktıya ekranda görünen araçlar girer (arama/süzgeç neyi bıraktıysa o).
    const ciktiAraclar = goruntulenenAraclar;
    const headers = ["Plaka", "Marka", "Model", ...gunler.map((g) => `${g} (${gunAdi(g)})`), "Toplam"];
    const data = ciktiAraclar.map((a) => {
      const gunMap = aracGunMap.get(a.id);
      return [
        a.plaka,
        a.marka ?? "",
        a.model ?? "",
        ...gunler.map((g) => {
          const p = gunMap?.get(g);
          if (!p) return "";
          const d = DURUM_MAP.get(p.durum);
          return d ? d.label + (p.aciklama ? ` (${p.aciklama})` : "") : "";
        }),
        aracToplamGun(a.id),
      ];
    });
    // Açıklamalı puantajlar — tablonun ALTINA ayrı bölüm olarak (PDF'teki "Açıklamalı Puantajlar" gibi)
    const aciklamaSatirlari: (string | number)[][] = [];
    for (const a of ciktiAraclar) {
      const gunMap = aracGunMap.get(a.id);
      if (!gunMap) continue;
      for (const [g, p] of gunMap.entries()) {
        if (p.aciklama) aciklamaSatirlari.push([a.plaka, `${g}/${ay}/${yil}`, DURUM_MAP.get(p.durum)?.label ?? "", p.aciklama]);
      }
    }
    const altBolum: (string | number)[][] = aciklamaSatirlari.length > 0
      ? [[], ["Açıklamalı Puantajlar"], ["Plaka", "Tarih", "Durum", "Açıklama"], ...aciklamaSatirlari]
      : [];
    const ws = XLSX.utils.aoa_to_sheet([headers, ...data, ...altBolum]);
    ws["!cols"] = headers.map((h, i) => ({
      wch: i < 3 ? Math.max(h.length + 2, 12) : i === headers.length - 1 ? 8 : 14,
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `${AY_ADLARI[ay - 1]}-${yil}`);
    XLSX.writeFile(wb, `arac-puantaj-${seciliSantiye.is_adi.replace(/\s+/g, "-")}-${yil}-${String(ay).padStart(2, "0")}.xlsx`);
  }

  // ========== ÖZET RAPOR EXPORT (tarih aralığı bazlı) ==========
  function formatDateTR(d: string): string {
    return new Date(d).toLocaleDateString("tr-TR");
  }

  function ozetExportPDF() {
    if (!seciliSantiye) return;
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const pageWidth = doc.internal.pageSize.getWidth();

    // Sağ üst: oluşturma tarihi/saati
    const simdi = new Date().toLocaleString("tr-TR", {
      day: "2-digit", month: "2-digit", year: "numeric",
      hour: "2-digit", minute: "2-digit",
    });
    doc.setFontSize(7);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(150, 150, 150);
    doc.text(`Olusturma: ${simdi}`, pageWidth - 14, 8, { align: "right" });
    doc.setTextColor(0, 0, 0);

    // Başlık
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.text(`Arac Ozet Rapor - ${tr(seciliSantiye.is_adi)}`, 14, 12);
    doc.setFontSize(9);
    doc.setFont("helvetica", "normal");
    doc.text(`${formatDateTR(ozetBaslangic)} - ${formatDateTR(ozetBitis)}`, 14, 17);

    // Yakıt sütunu YALNIZ yetkilide. Kaldırılınca sonraki tüm sütun indeksleri 1 kayar →
    // durumBas ile hesaplanır (elle 5 yazılmaz), yoksa renklendirme/genişlikler kayardı.
    const durumBas = yakitYetkili ? 5 : 4;
    const head = [
      "Sahibi", "Plaka", "Marka/Model", "30 Gunluk Kira",
      ...(yakitYetkili ? ["Top.Yakit"] : []),
      ...OZET_DURUMLARI.map((d) => d.pdfShort),
      "Top.Gun", "Toplam Kira",
    ];

    const body = ozetSatirlariSecili.map((s) => {
      const a = s.arac;
      const cokDonem = s.donemSayisi > 1;
      const sahibi = a.tip === "ozmal"
        ? (a.firmalar?.firma_adi ?? "—")
        : (a.kiralama_firmasi ?? "—");
      const aylikKiraText = s.aylikBedel !== null ? formatTL(s.aylikBedel) : "-";
      const toplamYakitLt = ozetAracYakitToplam(a.id, s.donemBaslangic, s.donemBitis);
      const yakitText = toplamYakitLt > 0 ? `${toplamYakitLt.toLocaleString("tr-TR", { maximumFractionDigits: 1 })} lt` : "-";
      return [
        s.donemIndex === 0 ? tr(sahibi) : "",
        s.donemIndex === 0 ? tr(a.plaka) : tr(a.plaka),
        s.donemIndex === 0 ? tr([a.marka, a.model].filter(Boolean).join(" ")) : "",
        aylikKiraText, // tarih didDrawCell ile ayrıca çizilecek
        ...(yakitYetkili ? [yakitText] : []),
        // Durum sayıları: override varsa "yeni (eski)" göster
        ...OZET_DURUMLARI.map((d) => {
          const val = String(s.sayilar[d.kod]);
          if (s.override && s.sayilar[d.kod] !== s.orijinalSayilar[d.kod]) {
            return `${val}\n(${s.orijinalSayilar[d.kod]})`;
          }
          return val;
        }),
        String(s.toplamGun % 1 === 0 ? s.toplamGun : s.toplamGun.toFixed(1)),
        formatTL(s.toplamKira),
      ];
    });

    // Alt satır: toplamlar (GENEL TOPLAM yazısı ve Toplam Kira sağa yaslı)
    const toplamKiraGenel = ozetSatirlariSecili.reduce((acc, s) => acc + s.toplamKira, 0);
    const toplamGunGenel = ozetSatirlariSecili.reduce((acc, s) => acc + s.toplamGun, 0);
    const durumToplamlari: Record<AracPuantajDurum, number> = {
      calisti: 0, yarim_gun: 0, calismadi: 0, arizali: 0, operator_yok: 0, tatil: 0, dis_gorev: 0, santiyeden_ayrildi: 0,
    };
    for (const s of ozetSatirlariSecili) {
      for (const d of OZET_DURUMLARI) durumToplamlari[d.kod] += s.sayilar[d.kod];
    }

    // Kolon boyutları:
    // 0: Sahibi, 1: Plaka, 2: Marka/Model, 3: Aylık Kira, 4: Top.Yakıt,
    // 5..(5+N-1): Durumlar, sonra Top.Gün ve Toplam Kira
    const durumKolonStyle: Record<number, { cellWidth: number; halign: "center"; fontSize: number; fontStyle: "bold" }> = {};
    OZET_DURUMLARI.forEach((_, idx) => {
      durumKolonStyle[durumBas + idx] = { cellWidth: 12, halign: "center", fontSize: 9, fontStyle: "bold" };
    });
    // Top.Yakıt genel toplamı
    const toplamYakitGenel = ozetSatirlariSecili.reduce((acc, s) => acc + ozetAracYakitToplam(s.arac.id, s.donemBaslangic, s.donemBitis), 0);
    // Toplam kolon genişliği hesapla ve tabloyu ortala
    const kolonToplamW = 40 + 28 + 44 + 30 + (yakitYetkili ? 20 : 0) + (12 * OZET_DURUMLARI.length) + 18 + 32;
    const tabloSolMargin = Math.max(10, (pageWidth - kolonToplamW) / 2);

    autoTable(doc, {
      startY: 22,
      margin: { left: tabloSolMargin, right: tabloSolMargin },
      head: [head],
      body,
      foot: [[
        { content: "GENEL TOPLAM", colSpan: 4, styles: { halign: "right" as const } },
        ...(yakitYetkili ? [{
          content: toplamYakitGenel > 0 ? `${toplamYakitGenel.toLocaleString("tr-TR", { maximumFractionDigits: 1 })} lt` : "-",
          styles: { halign: "right" as const },
        }] : []),
        ...OZET_DURUMLARI.map((d) => ({
          content: String(durumToplamlari[d.kod]),
          styles: { halign: "center" as const },
        })),
        {
          content: String(toplamGunGenel % 1 === 0 ? toplamGunGenel : toplamGunGenel.toFixed(1)),
          styles: { halign: "center" as const },
        },
        {
          content: formatTL(toplamKiraGenel),
          styles: { halign: "right" as const },
        },
      ]],
      styles: { fontSize: 8, cellPadding: { top: 1.5, right: 1.5, bottom: 1.5, left: 1.5 }, overflow: "ellipsize", valign: "middle" },
      headStyles: { fillColor: [30, 58, 95], fontSize: 8, textColor: 255, halign: "center" },
      footStyles: { fillColor: [15, 37, 64], textColor: 255, fontStyle: "bold", fontSize: 9 },
      columnStyles: {
        0: { cellWidth: 40, overflow: "ellipsize" },           // Sahibi
        1: { cellWidth: 28 },                                    // Plaka (tam gözüksün)
        2: { cellWidth: 44, overflow: "ellipsize" },           // Marka/Model (genişletildi)
        3: { cellWidth: 30, halign: "right", overflow: "linebreak" }, // Aylık Kira (küçültüldü)
        ...(yakitYetkili ? { 4: { cellWidth: 20, halign: "right" as const, fontSize: 8 } } : {}), // Top.Yakıt
        ...durumKolonStyle,                                       // Durumlar
        [durumBas + OZET_DURUMLARI.length]: { cellWidth: 18, halign: "center", fontSize: 9, fontStyle: "bold" }, // Top.Gün
        [durumBas + OZET_DURUMLARI.length + 1]: { cellWidth: 32, halign: "right", fontSize: 9, fontStyle: "bold" },  // Toplam Kira
      },
      alternateRowStyles: { fillColor: [249, 250, 251] },
      didParseCell: (data) => {
        // Aylık Kira: cokDonem ise satır yüksekliğini artır (tarih için yer aç)
        if (data.section === "body" && data.column.index === 3) {
          const satir = ozetSatirlariSecili[data.row.index];
          if (satir && satir.donemSayisi > 1) {
            data.cell.styles.minCellHeight = 12;
          }
        }
        // Durum kolonlarını hafif renklendir (başlangıç indeksi yakıt sütununun varlığına göre)
        if (data.section === "body" && data.column.index >= durumBas && data.column.index < durumBas + OZET_DURUMLARI.length) {
          const idx = data.column.index - durumBas;
          const d = OZET_DURUMLARI[idx];
          if (d) {
            const [r, g, b] = d.pdfRGB;
            data.cell.styles.fillColor = [
              Math.round(r * 0.15 + 255 * 0.85),
              Math.round(g * 0.15 + 255 * 0.85),
              Math.round(b * 0.15 + 255 * 0.85),
            ] as [number, number, number];
          }
          data.cell.styles.overflow = "linebreak";
        }
      },
      // Kira sütununda tarih metnini küçük puntoda çiz (orijinal body verisinden)
      didDrawCell: (data) => {
        if (data.section === "body" && data.column.index === 3) {
          const satir = ozetSatirlariSecili[data.row.index];
          if (satir && satir.donemSayisi > 1) {
            const tarihText = `${satir.donemBaslangic.slice(8, 10)}.${satir.donemBaslangic.slice(5, 7)}.${satir.donemBaslangic.slice(2, 4)}-${satir.donemBitis.slice(8, 10)}.${satir.donemBitis.slice(5, 7)}.${satir.donemBitis.slice(2, 4)}`;
            const x = data.cell.x + data.cell.width - 1.5;
            const y = data.cell.y + data.cell.height - 1.5;
            doc.setFontSize(5.5);
            doc.setFont("helvetica", "normal");
            doc.setTextColor(120, 120, 120);
            doc.text(tarihText, x, y, { align: "right" });
            doc.setTextColor(0, 0, 0);
          }
        }
      },
    });

    // İkon lejantı — tablonun altında, yan yana sıkı
    const lastY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
    doc.setFontSize(7);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(0, 0, 0);
    doc.text("Ikon Aciklamalari:", 14, lastY);
    doc.setFont("helvetica", "normal");
    // Her öğe dinamik genişlikle dizilir - sabit 52mm değil
    let lejantX = 14;
    const lejantY = lastY + 4;
    OZET_DURUMLARI.forEach((d) => {
      const [r, g, b] = d.pdfRGB;
      // Renkli kutu
      doc.setFillColor(r, g, b);
      doc.rect(lejantX, lejantY - 3, 3.5, 3.5, "F");
      // Sembol kutu içinde (beyaz)
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7);
      doc.text(d.pdfShort, lejantX + 1.75, lejantY, { align: "center" });
      // Etiket
      doc.setTextColor(60, 60, 60);
      doc.setFont("helvetica", "normal");
      doc.text(tr(d.label), lejantX + 5, lejantY);
      // Yana sıkı geçiş
      lejantX += 5 + doc.getTextWidth(tr(d.label)) + 4;
    });
    doc.setTextColor(0, 0, 0);

    // Firma bazlı toplam kira + yakıt özeti
    type FirmaOzet = { kira: number; yakit: number; gun: number };
    const firmaToplamlari = new Map<string, FirmaOzet>();
    for (const s of ozetSatirlariSecili) {
      const a = s.arac;
      const sahibi = a.tip === "ozmal"
        ? (a.firmalar?.firma_adi ?? "Bilinmiyor")
        : (a.kiralama_firmasi ?? "Bilinmiyor");
      const mevcut = firmaToplamlari.get(sahibi) ?? { kira: 0, yakit: 0, gun: 0 };
      mevcut.kira += s.toplamKira;
      mevcut.yakit += ozetAracYakitToplam(a.id, s.donemBaslangic, s.donemBitis);
      // Satırdaki "Toplam Gün" ile aynı değer (çalıştı + yarım gün × 0,5, override uygulanmış).
      mevcut.gun += s.toplamGun;
      firmaToplamlari.set(sahibi, mevcut);
    }
    const firmaList = Array.from(firmaToplamlari.entries()).sort((x, y) => y[1].kira - x[1].kira);
    const firmaYakitGenel = firmaList.reduce((a, [, b]) => a + b.yakit, 0);
    const firmaKiraGenel = firmaList.reduce((a, [, b]) => a + b.kira, 0);
    const firmaGunGenel = firmaList.reduce((a, [, b]) => a + b.gun, 0);
    const gunYaz = (n: number) => (n % 1 === 0 ? String(n) : n.toFixed(1).replace(".", ","));
    const firmaYStart = lastY + 12;
    // Firma tablosu sola yaslanır (web ile tutarlı)
    const firmaFirmaW = 100;
    const firmaYakitW = 35;
    const firmaTutarW = 55;
    const firmaLeftMargin = 14;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text("Firma Bazli Toplam Kira Bedeli", firmaLeftMargin, firmaYStart);
    autoTable(doc, {
      startY: firmaYStart + 2,
      margin: { left: firmaLeftMargin, right: 14 },
      head: [["Firma", "Toplam Gun", ...(yakitYetkili ? ["Toplam Yakit"] : []), "Toplam Kira"]],
      body: firmaList.map(([f, t]) => [
        tr(f),
        t.gun > 0 ? gunYaz(t.gun) : "-",
        ...(yakitYetkili ? [t.yakit > 0 ? `${t.yakit.toLocaleString("tr-TR", { maximumFractionDigits: 1 })} lt` : "-"] : []),
        formatTL(t.kira),
      ]),
      foot: [[
        { content: "GENEL TOPLAM", styles: { halign: "left" as const } },
        { content: firmaGunGenel > 0 ? gunYaz(firmaGunGenel) : "-", styles: { halign: "right" as const } },
        ...(yakitYetkili ? [{ content: firmaYakitGenel > 0 ? `${firmaYakitGenel.toLocaleString("tr-TR", { maximumFractionDigits: 1 })} lt` : "-", styles: { halign: "right" as const } }] : []),
        { content: formatTL(firmaKiraGenel), styles: { halign: "right" as const } },
      ]],
      styles: { fontSize: 9, cellPadding: 2 },
      headStyles: { fillColor: [30, 58, 95], textColor: 255 },
      footStyles: { fillColor: [15, 37, 64], textColor: 255, fontStyle: "bold" },
      columnStyles: yakitYetkili
        ? {
          0: { cellWidth: firmaFirmaW },
          1: { cellWidth: 22, halign: "right" as const },
          2: { cellWidth: firmaYakitW, halign: "right" as const },
          3: { cellWidth: firmaTutarW, halign: "right" as const },
        }
        : {
          0: { cellWidth: firmaFirmaW },
          1: { cellWidth: 22, halign: "right" as const },
          2: { cellWidth: firmaTutarW, halign: "right" as const },
        },
      didParseCell: (data) => {
        if (data.section === "head" && data.column.index >= 1) {
          data.cell.styles.halign = "right";
        }
      },
    });

    doc.save(`arac-ozet-rapor-${seciliSantiye.is_adi.replace(/\s+/g, "-")}-${ozetBaslangic}-${ozetBitis}.pdf`);
  }

  function ozetExportExcel() {
    if (!seciliSantiye) return;
    const headers = [
      "Sahibi", "Plaka", "Marka", "Model",
      "Dönem Başlangıç", "Dönem Bitiş",
      "30 Günlük Kira (TL)",
      ...(yakitYetkili ? ["Toplam Yakıt (lt)"] : []),
      ...OZET_DURUMLARI.map((d) => d.label),
      "Toplam Gün", "Toplam Kira (TL)",
    ];
    const data = ozetSatirlariSecili.map((s) => {
      const a = s.arac;
      const sahibi = a.tip === "ozmal"
        ? (a.firmalar?.firma_adi ?? "")
        : (a.kiralama_firmasi ?? "");
      const toplamYakitLt = ozetAracYakitToplam(a.id, s.donemBaslangic, s.donemBitis);
      return [
        sahibi,
        a.plaka,
        a.marka ?? "",
        a.model ?? "",
        s.donemBaslangic,
        s.donemBitis,
        s.aylikBedel ?? "",
        ...(yakitYetkili ? [toplamYakitLt] : []),
        ...OZET_DURUMLARI.map((d) => s.sayilar[d.kod]),
        s.toplamGun,
        s.toplamKira,
      ];
    });

    // Toplam satırı
    const toplamKiraGenel = ozetSatirlariSecili.reduce((acc, s) => acc + s.toplamKira, 0);
    const toplamGunGenel = ozetSatirlariSecili.reduce((acc, s) => acc + s.toplamGun, 0);
    const toplamYakitGenel = ozetSatirlariSecili.reduce((acc, s) => acc + ozetAracYakitToplam(s.arac.id, s.donemBaslangic, s.donemBitis), 0);
    const durumToplamlari: Record<AracPuantajDurum, number> = {
      calisti: 0, yarim_gun: 0, calismadi: 0, arizali: 0, operator_yok: 0, tatil: 0, dis_gorev: 0, santiyeden_ayrildi: 0,
    };
    for (const s of ozetSatirlariSecili) {
      for (const d of OZET_DURUMLARI) durumToplamlari[d.kod] += s.sayilar[d.kod];
    }
    const toplamSatiri: (string | number)[] = [
      "GENEL TOPLAM", "", "", "", "", "", "",
      ...(yakitYetkili ? [toplamYakitGenel] : []),
      ...OZET_DURUMLARI.map((d) => durumToplamlari[d.kod]),
      toplamGunGenel,
      toplamKiraGenel,
    ];

    const ws = XLSX.utils.aoa_to_sheet([
      [`Özet Rapor: ${seciliSantiye.is_adi}`],
      [`Tarih Aralığı: ${formatDateTR(ozetBaslangic)} - ${formatDateTR(ozetBitis)}`],
      [],
      headers,
      ...data,
      toplamSatiri,
    ]);
    ws["!cols"] = headers.map((h) => ({ wch: Math.max(h.length + 2, 12) }));

    // Firma bazlı özet sayfası — Toplam Yakıt + Toplam Kira
    type FirmaOzet = { kira: number; yakit: number; gun: number };
    const firmaToplamlari = new Map<string, FirmaOzet>();
    for (const s of ozetSatirlariSecili) {
      const a = s.arac;
      const sahibi = a.tip === "ozmal"
        ? (a.firmalar?.firma_adi ?? "Bilinmiyor")
        : (a.kiralama_firmasi ?? "Bilinmiyor");
      const mevcut = firmaToplamlari.get(sahibi) ?? { kira: 0, yakit: 0, gun: 0 };
      mevcut.kira += s.toplamKira;
      mevcut.yakit += ozetAracYakitToplam(a.id, s.donemBaslangic, s.donemBitis);
      // Satırdaki "Toplam Gün" ile aynı değer (çalıştı + yarım gün × 0,5, override uygulanmış).
      mevcut.gun += s.toplamGun;
      firmaToplamlari.set(sahibi, mevcut);
    }
    const firmaList = Array.from(firmaToplamlari.entries()).sort((x, y) => y[1].kira - x[1].kira);
    const firmaSheet = XLSX.utils.aoa_to_sheet([
      ["Firma Bazlı Toplam Kira Bedeli"],
      [`${formatDateTR(ozetBaslangic)} - ${formatDateTR(ozetBitis)}`],
      [],
      ["Firma", "Toplam Gün", ...(yakitYetkili ? ["Toplam Yakıt (lt)"] : []), "Toplam Kira (TL)"],
      ...firmaList.map(([f, t]) => [f, t.gun, ...(yakitYetkili ? [t.yakit] : []), t.kira]),
      [
        "GENEL TOPLAM",
        firmaList.reduce((a, [, b]) => a + b.gun, 0),
        ...(yakitYetkili ? [firmaList.reduce((a, [, b]) => a + b.yakit, 0)] : []),
        firmaList.reduce((a, [, b]) => a + b.kira, 0),
      ],
    ]);
    firmaSheet["!cols"] = yakitYetkili ? [{ wch: 40 }, { wch: 18 }, { wch: 20 }] : [{ wch: 40 }, { wch: 20 }];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Ozet Rapor");
    XLSX.utils.book_append_sheet(wb, firmaSheet, "Firma Toplamlari");
    XLSX.writeFile(wb, `arac-ozet-rapor-${seciliSantiye.is_adi.replace(/\s+/g, "-")}-${ozetBaslangic}-${ozetBitis}.xlsx`);
  }

  const seciliDurumBilgi = seciliDurum ? DURUM_MAP.get(seciliDurum) : null;
  const aciklamaGerekli = seciliDurumBilgi?.aciklamaZorunlu ?? false;

  return (
    <div>
      {/* Başlık */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between mb-4 gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#1E3A5F]">Araç Puantaj</h1>
          <p className="text-xs text-gray-500 mt-0.5">Şantiye bazlı aylık araç çalışma takibi</p>
        </div>
        <div className="flex items-center gap-2">
          {/* Kiralık Araç Ekle: araç puantaj VEYA yönetim/araçlar "ekle" yetkisinden biri yeterli */}
          {(yEkle || hasPermission("yonetim-araclar", "ekle")) && (
            <Button
              className="bg-[#F97316] hover:bg-[#ea580c] text-white"
              size="sm"
              onClick={() => setKiralikDialogOpen(true)}
            >
              <Plus size={16} className="mr-1" /> Kiralık Araç Ekle
            </Button>
          )}
          {/* PDF/Excel butonları - sadece puantaj ve özet tab'larında aktif */}
          {aktifTab !== "atama" && (() => {
            const puantajAktif = aktifTab === "puantaj";
            const veriVarMi = puantajAktif
              ? (santiyeId && goruntulenenAraclar.length > 0)
              : (santiyeId && ozetAraclari.length > 0);
            const label = puantajAktif ? "Puantaj" : "Özet";
            return (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={exportPDF}
                  disabled={!veriVarMi}
                  title={`${label} tablosunu PDF olarak indir`}
                >
                  <FileDown size={16} className="mr-1" /> PDF
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={exportExcel}
                  disabled={!veriVarMi}
                  title={`${label} tablosunu Excel olarak indir`}
                >
                  <FileSpreadsheet size={16} className="mr-1" /> Excel
                </Button>
              </>
            );
          })()}
        </div>
      </div>

      {/* Tab yapısı: Puantaj / Araç Atama / Özet Rapor / Yakıt Denetleme */}
      <Tabs value={aktifTab} onValueChange={(v) => setAktifTab(v as "puantaj" | "atama" | "ozet" | "kapasite")} className="w-full">
        <TabsList className="mb-4">
          <TabsTrigger value="puantaj">
            <ClipboardList size={14} className="mr-1" /> Puantaj
          </TabsTrigger>
          <TabsTrigger value="atama">
            <Link2 size={14} className="mr-1" /> Araç Atama
          </TabsTrigger>
          {/* Özet Rapor — kısıtlı kullanıcı için gizli (yönetici + şantiye admini görür) */}
          {!sadeceKendiKayitlari && (
            <TabsTrigger value="ozet">
              <FileBarChart size={14} className="mr-1" /> Özet Rapor
            </TabsTrigger>
          )}
          {/* Yakıt Denetleme — "bu mesafeyi tek depoyla gidemez" tespiti.
              Özet Rapor gibi kısıtlı kullanıcıdan gizli. */}
          {!sadeceKendiKayitlari && (
            <TabsTrigger value="kapasite">
              <Fuel size={14} className="mr-1" /> Yakıt Denetleme
            </TabsTrigger>
          )}
        </TabsList>

        {/* === PUANTAJ TAB === */}
        <TabsContent value="puantaj">
          {/* Üst kontroller */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-4">
            <div className="space-y-1">
              <Label className="text-[10px] text-gray-400">
                Şantiye <span className="text-gray-300">(sadece araç atanmış olanlar)</span>
              </Label>
              <SantiyeSelect santiyeler={santiyelerAtamalı} value={santiyeId} onChange={setSantiyeId} className={selectClass + " w-full"} />
              {santiyelerAtamalı.length === 0 && (
                <p className="text-[10px] text-amber-600">
                  Henüz araç ataması yapılmamış. &quot;Araç Atama&quot; sekmesinden atama yapabilirsiniz.
                </p>
              )}
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-gray-400">Dönem</Label>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={oncekiAy}
                  className="px-2 h-9 border rounded hover:bg-gray-50 flex items-center"
                  title="Önceki Ay"
                >
                  <ChevronLeft size={16} />
                </button>
                <select
                  value={`${yil}-${ay}`}
                  onChange={(e) => {
                    const [y, m] = e.target.value.split("-").map(Number);
                    setYil(y); setAy(m);
                  }}
                  className={selectClass + " flex-1 font-medium text-center"}
                >
                  {ayYilSecenekleri.map(({ y, m }) => (
                    <option key={`${y}-${m}`} value={`${y}-${m}`}>
                      {AY_ADLARI[m - 1]} {y}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={sonrakiAy}
                  className="px-2 h-9 border rounded hover:bg-gray-50 flex items-center"
                  title="Sonraki Ay"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          </div>

          {/* Genel arama + Yakıt göster/gizle */}
          {santiyeId && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 mb-2">
              <div className="relative flex-1 max-w-md">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                <input
                  type="text"
                  value={puantajArama}
                  onChange={(e) => setPuantajArama(e.target.value)}
                  placeholder="Plaka, marka, model, cinsi, sahibi..."
                  className={selectClass + " w-full pl-8"}
                />
                {puantajArama && (
                  <button
                    type="button"
                    onClick={() => setPuantajArama("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700"
                    title="Aramayı temizle"
                  >
                    <XIcon size={14} />
                  </button>
                )}
              </div>
              {yakitYetkili && goruntulenenAraclar.length > 0 && (
                <button
                  type="button"
                  onClick={() => setYakitGoster((p) => !p)}
                  className={`px-3 h-9 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors sm:ml-auto ${
                    yakitGoster ? "bg-blue-600 text-white border-blue-600" : "bg-white text-gray-600 border-gray-300 hover:bg-gray-50"
                  }`}
                  title={yakitGoster ? "Yakıt değerlerini gizle" : "Yakıt değerlerini göster"}
                >
                  <Fuel size={14} />
                  {yakitGoster ? "Yakıtı Gizle" : "Yakıtı Göster"}
                </button>
              )}
            </div>
          )}

          {/* Tablo */}
      {loading ? (
        <div className="space-y-3">{[...Array(4)].map((_, i) => <div key={i} className="h-[35px] bg-gray-200 rounded animate-pulse" />)}</div>
      ) : !santiyeId ? (
        <div className="text-center py-16 bg-white rounded-lg border border-gray-200">
          <ClipboardList size={48} className="mx-auto text-gray-300 mb-4" />
          <p className="text-gray-500">Lütfen bir şantiye seçin.</p>
        </div>
      ) : goruntulenenAraclar.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-lg border border-gray-200">
          <ClipboardList size={48} className="mx-auto text-gray-300 mb-4" />
          <p className="text-gray-500">Bu şantiyede gösterilecek araç yok.</p>
          <p className="text-xs text-gray-400 mt-1">Aracın bu şantiyeye atanmış olması veya bu ay içinde puantajının olması gerekir.</p>
        </div>
      ) : (
        <div ref={izgaraRef} className="bg-white rounded-lg border border-gray-200 overflow-auto max-h-[calc(100vh-220px)]">
          <Table noWrapper className="text-xs border-separate border-spacing-0">
            <thead className="!z-[50]">
              <tr className="bg-[#64748B]">
                <th
                  className="text-white text-[11px] px-2 h-10 text-left align-middle font-medium whitespace-nowrap bg-[#64748B] min-w-[110px] max-w-[130px] border-b border-gray-200 sticky top-0 left-0 z-[60]"
                >
                  Araç
                </th>
                {gunler.map((g) => (
                  <th
                    key={g}
                    className={`text-white text-[10px] text-center px-0 h-10 align-middle font-medium whitespace-nowrap min-w-[35px] w-[35px] border-b border-gray-200 sticky top-0 z-[50] ${gunHaftaSonu(g) ? "bg-[#2c5278]" : "bg-[#64748B]"} ${gunGorunur(g) ? "" : "opacity-40"}`}
                    title={gunGorunur(g) ? gunAdi(g) : `${gunAdi(g)} — görüntüleme izniniz dışında`}
                  >
                    <div>{g}</div>
                    <div className="text-[8px] opacity-75">{gunAdi(g).slice(0, 1)}</div>
                  </th>
                ))}
                <th
                  className="text-white text-[11px] text-center px-2 h-10 align-middle font-medium whitespace-nowrap min-w-[60px] bg-[#0f2540] border-b border-gray-200 sticky top-0 z-[50]"
                >Toplam</th>
              </tr>
            </thead>
            <TableBody>
              {goruntulenenAraclar.map((a, i) => {
                const gunMap = aracGunMap.get(a.id);
                const toplam = aracToplamGun(a.id);
                // Gruplama YALNIZ cinse göre; araç sahibi sadece grup içindeki sıralama
                // anahtarı (aynı sahibin araçları yan yana düşsün diye), ayrı başlık açmaz.
                const cins = aracCinsi(a);
                const onceki = i > 0 ? goruntulenenAraclar[i - 1] : null;
                const yeniCins = !onceki || aracCinsi(onceki) !== cins;
                return (
                  <Fragment key={a.id}>
                  {yeniCins && (
                    <TableRow className="bg-slate-200">
                      {/* Başlık hücreleri de sola sabit — yatay kaydırınca grup adı kaybolmasın. */}
                      <TableCell className="px-2 py-1 sticky left-0 bg-slate-200 z-[40] border-r border-b border-gray-300 shadow-[2px_0_3px_rgba(0,0,0,0.08)]">
                        <span className="text-[11px] font-bold text-[#1E3A5F] whitespace-nowrap">
                          {cins}
                          <span className="ml-1.5 font-normal text-gray-500">({cinsAdetMap.get(cins) ?? 0})</span>
                        </span>
                      </TableCell>
                      <TableCell colSpan={gunler.length + 1} className="p-0 bg-slate-200 border-b border-gray-300" />
                    </TableRow>
                  )}
                  <TableRow className="group hover:bg-gray-200">
                    {/* Araç kolonu - plaka üstte, marka/model altta küçük punto.
                        group-hover: sola sabit olduğu için kendi zemini var, satır vurgusuna katılsın. */}
                    <TableCell className="px-2 sticky left-0 bg-white group-hover:bg-gray-200 transition-colors z-[40] border-r shadow-[2px_0_3px_rgba(0,0,0,0.08)]">
                      <div className="flex items-center gap-1.5">
                        <div className="min-w-0">
                          <div className="font-bold text-xs leading-tight">{a.plaka}</div>
                          <div className="text-[9px] text-gray-500 leading-tight truncate max-w-[95px]">
                            {[a.marka, a.model].filter(Boolean).join(" ") || "—"}
                          </div>
                          {/* Aracın sahibi — özmalda firma, kiralıkta kiralama firması/kişi.
                              Arama zaten bu alanı da tarıyor; burada görünmesi aramanın
                              sonucunu doğrulamayı kolaylaştırıyor. */}
                          {(() => {
                            const sahibi = a.tip === "ozmal"
                              ? (a.firmalar?.firma_adi ?? "")
                              : (a.kiralama_firmasi ?? "");
                            if (!sahibi.trim()) return null;
                            return (
                              <div className="text-[9px] leading-tight truncate max-w-[95px] text-sky-700" title={sahibi}>
                                {sahibi}
                              </div>
                            );
                          })()}
                        </div>
                      </div>
                    </TableCell>
                    {gunler.map((g) => {
                      const p = gunMap?.get(g);
                      const dBilgi = p ? DURUM_MAP.get(p.durum) : null;
                      const haftaSonu = gunHaftaSonu(g);
                      const notVar = !!p?.aciklama;
                      // Bu gün başka şantiyede puantajlı mı? (Bu şantiyede de kayıt varsa, bu şantiye kazanır)
                      const digerCakisma = !p && veriHazir ? digerCakismalar.get(a.id)?.get(g) : null;
                      const kilitli = !!digerCakisma;

                      // GÖRÜNTÜLEME SINIRI dışındaki gün: veri hiç çizilmez (durum, not, yakıt — hepsi gizli).
                      // "kilitli" dalından ÖNCE gelir ki o dal da başka şantiye bilgisini sızdırmasın.
                      if (!gunGorunur(g)) {
                        return (
                          <TableCell key={g} className={`p-0 text-center min-w-[35px] w-[35px] border-l border-gray-100 bg-gray-50 ${haftaSonu ? "bg-gray-100" : ""}`}>
                            <div
                              className="w-full h-9 flex items-center justify-center text-gray-300 select-none"
                              title={gorGunLimit != null ? `Görüntüleme izniniz son ${gorGunLimit} gün ile sınırlı` : "Görüntüleme izniniz dışında"}
                            >
                              ·
                            </div>
                          </TableCell>
                        );
                      }

                      if (kilitli) {
                        return (
                          <TableCell key={g} className={`p-0 text-center min-w-[35px] w-[35px] border-l border-gray-100 ${haftaSonu ? "bg-gray-50" : ""}`}>
                            <button
                              type="button"
                              onClick={() => hucreTikla(a, g)}
                              className="w-full h-9 flex items-center justify-center bg-gray-100 text-gray-400 cursor-not-allowed hover:bg-gray-150"
                              title={`Bu araç ${digerCakisma!.santiye_adi} şantiyesinde puantajlı. Aynı araç aynı gün sadece 1 şantiyede olabilir.`}
                            >
                              <Lock size={11} />
                            </button>
                          </TableCell>
                        );
                      }

                      return (
                        <TableCell key={g} className={`p-0 text-center min-w-[35px] w-[35px] border-l border-gray-100 ${haftaSonu ? "bg-gray-50" : ""}`}>
                          <button
                            type="button"
                            onClick={(e) => {
                              // MASAÜSTÜ: tek tık → puantajla (hover zaten notu gösteriyor)
                              // MOBİL: tek tık → notu göster (hover yok), çift tık → puantajla
                              if (!isTouch) {
                                hucreTikla(a, g);
                                return;
                              }
                              if (p && dBilgi) {
                                const rect = e.currentTarget.getBoundingClientRect();
                                const tahminiYukseklik = 220;
                                const altBosluk = window.innerHeight - rect.bottom;
                                const yukari = altBosluk < tahminiYukseklik + 16;
                                setTooltip({
                                  x: rect.left + rect.width / 2,
                                  y: yukari ? rect.top - 8 : rect.bottom + 8,
                                  yukari,
                                  plaka: a.plaka,
                                  isleyenAd: p.created_by_ad || (p.created_by ? "Bilinmiyor" : "—"),
                                  durum: p.durum,
                                  ...(() => {
                                    // O GÜNÜN sayacı: önce puantaja yazılmış değer, yoksa o tarihte
                                    // alınan yakıtın okuması. İkisi de yoksa satır hiç gösterilmez.
                                    const gt = tarihStr(yil, ay, g);
                                    const yk = aylikYakitlar.find((y) => y.arac_id === a.id && y.tarih === gt && (y.km_saat ?? 0) > 0);
                                    const deger = p.gosterge ?? yk?.km_saat ?? null;
                                    return deger == null ? {} : {
                                      gosterge: deger,
                                      gostergeBirim: (a.sayac_tipi === "saat" ? "saat" : "km") as "km" | "saat",
                                      gostergeKaynak: (p.gosterge != null ? "puantaj" : "yakit") as "puantaj" | "yakit",
                                    };
                                  })(),
                                  aciklama: p.aciklama ?? null,
                                  yakitsiz: (() => {
                                    const x = yakitsizGunAralik(a.id, g, p.durum);
                                    return x ? { mesafe: x.mesafe, kapasite: x.kapasite, kat: x.kat, birim: x.birim, bas: x.bas, bit: x.bit } : null;
                                  })(),
                                  calismaAcik: (() => {
                                    const x = calismaAcikAralik(a.id, g, p.durum);
                                    if (!x) return null;
                                    const gunSay = x.tamGun + x.yarimGun * 0.5;
                                    return { gun: gunSay, kanit: x.kanit, ortalama: gunSay > 0 ? x.kanit / gunSay : 0,
                                      beklenen: x.beklenen, gunlukMin: x.gunlukMin, birim: x.birim, bas: x.bas, bit: x.bit };
                                  })(),
                                });
                              }
                            }}
                            onDoubleClick={() => { if (isTouch) hucreTikla(a, g); }}
                            onMouseEnter={(e) => {
                              if (p && dBilgi) {
                                const rect = e.currentTarget.getBoundingClientRect();
                                // Tooltip ~200px yükseklikte; ekranın altına yakınsa üstte göster
                                const tahminiYukseklik = 220;
                                const altBosluk = window.innerHeight - rect.bottom;
                                const yukari = altBosluk < tahminiYukseklik + 16;
                                setTooltip({
                                  x: rect.left + rect.width / 2,
                                  y: yukari ? rect.top - 8 : rect.bottom + 8,
                                  yukari,
                                  plaka: a.plaka,
                                  isleyenAd: p.created_by_ad || (p.created_by ? "Bilinmiyor" : "—"),
                                  durum: p.durum,
                                  ...(() => {
                                    // O GÜNÜN sayacı: önce puantaja yazılmış değer, yoksa o tarihte
                                    // alınan yakıtın okuması. İkisi de yoksa satır hiç gösterilmez.
                                    const gt = tarihStr(yil, ay, g);
                                    const yk = aylikYakitlar.find((y) => y.arac_id === a.id && y.tarih === gt && (y.km_saat ?? 0) > 0);
                                    const deger = p.gosterge ?? yk?.km_saat ?? null;
                                    return deger == null ? {} : {
                                      gosterge: deger,
                                      gostergeBirim: (a.sayac_tipi === "saat" ? "saat" : "km") as "km" | "saat",
                                      gostergeKaynak: (p.gosterge != null ? "puantaj" : "yakit") as "puantaj" | "yakit",
                                    };
                                  })(),
                                  aciklama: p.aciklama ?? null,
                                  yakitsiz: (() => {
                                    const x = yakitsizGunAralik(a.id, g, p.durum);
                                    return x ? { mesafe: x.mesafe, kapasite: x.kapasite, kat: x.kat, birim: x.birim, bas: x.bas, bit: x.bit } : null;
                                  })(),
                                  calismaAcik: (() => {
                                    const x = calismaAcikAralik(a.id, g, p.durum);
                                    if (!x) return null;
                                    const gunSay = x.tamGun + x.yarimGun * 0.5;
                                    return { gun: gunSay, kanit: x.kanit, ortalama: gunSay > 0 ? x.kanit / gunSay : 0,
                                      beklenen: x.beklenen, gunlukMin: x.gunlukMin, birim: x.birim, bas: x.bas, bit: x.bit };
                                  })(),
                                });
                              }
                            }}
                            onMouseLeave={() => setTooltip(null)}
                            // select-none + touch-action:manipulation → telefonda çift dokunuş
                            // tarayıcının yakınlaştırmasını ve metin seçme balonunu tetiklemesin.
                            style={{ touchAction: "manipulation", WebkitTouchCallout: "none" }}
                            className={`relative w-full h-[35px] select-none text-xs font-bold transition-colors flex items-center justify-center ${
                              dBilgi
                                ? `${dBilgi.bgClass} text-white hover:opacity-90`
                                : "hover:bg-gray-200 text-gray-300"
                            }${dBilgi && yakitsizGunMu(a.id, g, p?.durum)
                              ? " shadow-[inset_0_0_0_2px_#DC2626] ring-1 ring-inset ring-white/70"
                              : dBilgi && calismaAcikGunMu(a.id, g, p?.durum)
                              ? " shadow-[inset_0_0_0_2px_#DC2626] ring-1 ring-inset ring-white/70"
                              : ""}`}
                            title={
                              !dBilgi
                                ? `${g}.${ay} - Tıklayarak puantajla`
                                : undefined
                            }
                          >
                            {dBilgi ? <dBilgi.IconComponent size={14} className="text-white" /> : ""}
                            {yakitGorunur && (() => {
                              const yakitLt = aracGunYakitMap.get(a.id)?.get(g);
                              if (!yakitLt) return null;
                              return <span className="absolute bottom-0 right-0.5 text-[10px] font-bold text-blue-700 leading-none bg-white/90 rounded px-0.5 py-px">{Math.round(yakitLt)}</span>;
                            })()}
                            {/* YAKITSIZ ÇALIŞMA — bu gün, tek depoyla gidilemeyecek bir dolum
                                aralığının içinde. Sol üst köşe: sağ üst köşeyi "not var" kullanıyor. */}
                            {dBilgi && yakitsizGunMu(a.id, g, p?.durum) ? (
                              <span
                                className="absolute -top-px -left-px h-4 w-4 flex items-center justify-center rounded-br-[6px] bg-red-600 text-white shadow-sm pointer-events-none"
                                aria-label="Yakıtsız çalışma"
                              >
                                <Fuel size={10} strokeWidth={2.75} />
                              </span>
                            ) : dBilgi && calismaAcikGunMu(a.id, g, p?.durum) ? (
                              /* ÇALIŞMA AÇIĞI — SAAT simgesi: bu bulgu yakıtla ilgili değil, "beklenenin
                                 altında çalışma" demek. Yakıt rozeti (depo simgesi) ile aynı renkte ama
                                 simgesi farklı; ikisi bir arada olduğunda yakıt rozeti öncelikli. */
                              <span
                                className="absolute -top-px -left-px h-4 w-4 flex items-center justify-center rounded-br-[6px] bg-red-600 text-white shadow-sm pointer-events-none"
                                aria-label="Beklenenin altında çalışma"
                              >
                                <Clock size={10} strokeWidth={3} />
                              </span>
                            ) : null}
                            {notVar && (
                              <span
                                className="absolute top-0 right-0 w-0 h-0 border-t-[8px] border-t-yellow-300 border-l-[8px] border-l-transparent shadow-sm pointer-events-none"
                                aria-label="Not var"
                              />
                            )}
                          </button>
                        </TableCell>
                      );
                    })}
                    <TableCell className="px-2 text-center font-bold text-[#1E3A5F] bg-blue-50 border-l">
                      {toplam % 1 === 0 ? toplam : toplam.toFixed(1)}
                    </TableCell>
                  </TableRow>
                  </Fragment>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

          {/* Lejant - Durum açıklamaları */}
          {santiyeId && goruntulenenAraclar.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-gray-600">
              {DURUM_LISTESI.map((d) => (
                <span key={d.kod} className="flex items-center gap-1">
                  <span className={`inline-flex items-center justify-center w-4 h-4 rounded ${d.bgClass} text-white`}>
                    <d.IconComponent size={10} className="text-white" />
                  </span>
                  {d.label}
                </span>
              ))}
            </div>
          )}
        </TabsContent>

        {/* === ARAÇ ATAMA TAB === */}
        <TabsContent value="atama">
          <div className="mb-4">
            <Label className="text-[10px] text-gray-400">Şantiye</Label>
            <SantiyeSelect santiyeler={filtreliSantiyeler(santiyeler, kullanici)} value={santiyeId} onChange={setSantiyeId} className={selectClass + " w-full md:w-1/2"} />
            <p className="text-[10px] text-gray-400 mt-1">
              Soldaki &quot;Boştaki Araçlar&quot; tablosundan bir araca tıklayıp seçili şantiyeye ekleyin. Başka şantiyeye atanmış araçlar da burada görünür.
            </p>
          </div>

          {!santiyeId ? (
            <div className="text-center py-16 bg-white rounded-lg border border-gray-200">
              <Link2 size={48} className="mx-auto text-gray-300 mb-4" />
              <p className="text-gray-500">Araç atamak için bir şantiye seçin.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* SOL: Boştaki Araçlar */}
              <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
                <div className="bg-gray-100 border-b px-4 py-2.5 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Link2Off size={16} className="text-gray-500" />
                    <h3 className="font-semibold text-[#1E3A5F] text-sm">Boştaki Araçlar</h3>
                  </div>
                  <Badge variant="secondary">{atamaBostakiler.length}</Badge>
                </div>
                <div className="max-h-[60vh] overflow-y-auto">
                  {atamaBostakiler.length === 0 ? (
                    <div className="text-center py-10 text-sm text-gray-400">
                      Atanacak araç yok.
                    </div>
                  ) : (
                    <ul className="divide-y">
                      {atamaBostakiler.map((a) => {
                        const mevcutSantiye = a.santiyeler?.is_adi;
                        const yukleniyor = atamaYuklenenId === a.id;
                        return (
                          <li key={a.id} className="px-4 py-2.5 hover:bg-gray-50 flex items-center gap-3">
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-xs">{a.plaka}</span>
                                {a.tip === "kiralik" && (
                                  <Badge className="bg-[#F97316] text-[9px] px-1 py-0">Kiralık</Badge>
                                )}
                              </div>
                              <div className="text-[11px] text-gray-500 truncate">
                                {[a.marka, a.model].filter(Boolean).join(" ") || "—"}
                                {a.cinsi ? ` · ${a.cinsi}` : ""}
                              </div>
                              {mevcutSantiye && (
                                <div className="text-[10px] text-amber-600 mt-0.5 flex items-center gap-1">
                                  <Link2 size={10} /> Şu an: {mevcutSantiye}
                                </div>
                              )}
                            </div>
                            {yEkle && (
                              <Button
                                size="sm"
                                className="bg-emerald-600 hover:bg-emerald-700 text-white h-8"
                                onClick={() => handleAta(a.id)}
                                disabled={yukleniyor}
                              >
                                {yukleniyor ? "..." : <>Ata <ArrowRight size={14} className="ml-1" /></>}
                              </Button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>

              {/* SAĞ: Şantiyedeki Araçlar */}
              <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
                <div className="bg-[#64748B]/10 border-b px-4 py-2.5 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Link2 size={16} className="text-[#1E3A5F]" />
                    <h3 className="font-semibold text-[#1E3A5F] text-sm">
                      {santiyeler.find((s) => s.id === santiyeId)?.is_adi ?? "Şantiye"} Araçları
                    </h3>
                  </div>
                  <Badge className="bg-[#64748B]">{atamaSantiyedeki.length}</Badge>
                </div>
                <div className="max-h-[60vh] overflow-y-auto">
                  {atamaSantiyedeki.length === 0 ? (
                    <div className="text-center py-10 text-sm text-gray-400">
                      Bu şantiyede henüz araç yok.
                    </div>
                  ) : (
                    <ul className="divide-y">
                      {atamaSantiyedeki.map((a) => {
                        const yukleniyor = atamaYuklenenId === a.id;
                        return (
                          <li key={a.id} className="px-4 py-2.5 hover:bg-gray-50 flex items-center gap-3">
                            {ySil && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="border-red-200 text-red-600 hover:text-red-700 hover:bg-red-50 h-8"
                                onClick={() => handleCikar(a.id)}
                                disabled={yukleniyor}
                              >
                                {yukleniyor ? "..." : <><ArrowLeftIcon size={14} className="mr-1" /> Çıkar</>}
                              </Button>
                            )}
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-xs">{a.plaka}</span>
                                {a.tip === "kiralik" && (
                                  <Badge className="bg-[#F97316] text-[9px] px-1 py-0">Kiralık</Badge>
                                )}
                              </div>
                              <div className="text-[11px] text-gray-500 truncate">
                                {[a.marka, a.model].filter(Boolean).join(" ") || "—"}
                                {a.cinsi ? ` · ${a.cinsi}` : ""}
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          )}
        </TabsContent>

        {/* === ÖZET RAPOR TAB === */}
        {/* === YAKIT DENETLEME TAB === */}
        <TabsContent value="kapasite">
          <YakitDenetleme santiyeId={santiyeId} santiyeler={santiyelerAtamalı} />
        </TabsContent>

        <TabsContent value="ozet">
          {/* Üst: Şantiye + Tarih Aralığı + Firma */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
            <div className="space-y-1">
              <Label className="text-[10px] text-gray-400">Şantiye</Label>
              <SantiyeSelect santiyeler={santiyelerAtamalı} value={santiyeId} onChange={setSantiyeId} className={selectClass + " w-full"} />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-gray-400">Başlangıç Tarihi</Label>
              <input
                type="date"
                value={ozetBaslangic}
                onChange={(e) => setOzetBaslangic(e.target.value)}
                className={selectClass + " w-full"}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-gray-400">Bitiş Tarihi</Label>
              <input
                type="date"
                value={ozetBitis}
                onChange={(e) => setOzetBitis(e.target.value)}
                className={selectClass + " w-full"}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-gray-400">Firma</Label>
              {(() => {
                // Bu şantiyedeki ve aralıkta puantajı/yakıtı olan araçların firma listesi
                const firmaSet = new Set<string>();
                const idsInRange = new Set<string>();
                for (const p of ozetRangePuantajlar) idsInRange.add(p.arac_id);
                for (const y of ozetRangeYakitlar) idsInRange.add(y.arac_id);
                for (const a of araclar) {
                  if ((a.durum ?? "aktif") === "pasif") continue;
                  if (a.santiye_id !== santiyeId && !idsInRange.has(a.id)) continue;
                  const sahibi = a.tip === "ozmal"
                    ? (a.firmalar?.firma_adi ?? "")
                    : (a.kiralama_firmasi ?? "");
                  if (sahibi) firmaSet.add(sahibi);
                }
                const firmaListesi = Array.from(firmaSet).sort((a, b) => a.localeCompare(b, "tr"));
                return (
                  <select
                    value={ozetFiltreFirma}
                    onChange={(e) => setOzetFiltreFirma(e.target.value)}
                    className={selectClass + " w-full"}
                  >
                    <option value="tumu">Tüm Firmalar ({firmaListesi.length})</option>
                    {firmaListesi.map((f) => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </select>
                );
              })()}
            </div>
          </div>

          {/* Arama — kamyon, plaka, marka model gibi alanlarda. Sondaki boşluk = tam kelime */}
          <div className="mb-3">
            <Label className="text-[10px] text-gray-400">Genel Arama</Label>
            <div className="relative">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
              <input
                type="text"
                value={ozetArama}
                onChange={(e) => setOzetArama(e.target.value)}
                placeholder="Plaka, marka, model, cinsi, firma adı... (sonuna boşluk: tam kelime)"
                className={selectClass + " w-full pl-8"}
              />
              {ozetArama && (
                <button
                  type="button"
                  onClick={() => setOzetArama("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700"
                  title="Aramayı temizle"
                >
                  <XIcon size={14} />
                </button>
              )}
            </div>
          </div>

          {/* Hızlı aralık butonları */}
          <div className="flex flex-wrap gap-2 mb-4 text-[11px]">
            <button
              type="button"
              onClick={() => {
                // Bu Ay: içinde bulunduğumuz ayın 1'i - son günü
                const y = bugun.getFullYear();
                const m = bugun.getMonth() + 1;
                const son = gunSayisi(y, m);
                setOzetBaslangic(`${y}-${String(m).padStart(2, "0")}-01`);
                setOzetBitis(`${y}-${String(m).padStart(2, "0")}-${String(son).padStart(2, "0")}`);
              }}
              className="px-2 py-1 border rounded hover:bg-gray-50"
            >
              Bu Ay
            </button>
            <button
              type="button"
              onClick={() => {
                // Son 3 Ay: 2 ay önceki ayın 1'i - içinde bulunduğumuz ayın son günü
                const baslangicDate = new Date(bugun.getFullYear(), bugun.getMonth() - 2, 1);
                const by = baslangicDate.getFullYear();
                const bm = baslangicDate.getMonth() + 1;
                const sy = bugun.getFullYear();
                const sm = bugun.getMonth() + 1;
                const sson = gunSayisi(sy, sm);
                setOzetBaslangic(`${by}-${String(bm).padStart(2, "0")}-01`);
                setOzetBitis(`${sy}-${String(sm).padStart(2, "0")}-${String(sson).padStart(2, "0")}`);
              }}
              className="px-2 py-1 border rounded hover:bg-gray-50"
            >
              Son 3 Ay
            </button>
            <button
              type="button"
              onClick={() => {
                // Son 6 Ay: 5 ay önceki ayın 1'i - içinde bulunduğumuz ayın son günü
                const baslangicDate = new Date(bugun.getFullYear(), bugun.getMonth() - 5, 1);
                const by = baslangicDate.getFullYear();
                const bm = baslangicDate.getMonth() + 1;
                const sy = bugun.getFullYear();
                const sm = bugun.getMonth() + 1;
                const sson = gunSayisi(sy, sm);
                setOzetBaslangic(`${by}-${String(bm).padStart(2, "0")}-01`);
                setOzetBitis(`${sy}-${String(sm).padStart(2, "0")}-${String(sson).padStart(2, "0")}`);
              }}
              className="px-2 py-1 border rounded hover:bg-gray-50"
            >
              Son 6 Ay
            </button>
            <button
              type="button"
              onClick={() => {
                setOzetBaslangic(`${bugun.getFullYear()}-01-01`);
                setOzetBitis(`${bugun.getFullYear()}-12-31`);
              }}
              className="px-2 py-1 border rounded hover:bg-gray-50"
            >
              Bu Yıl
            </button>
            <button
              type="button"
              onClick={async () => {
                // Başlangıç = en eski puantaj VEYA en eski yakıt tarihinden HANGİSİ ÖNCEYSE.
                // İkisini de DOĞRUDAN veritabanından sorgula (mevcut aralıkla sınırlı state yetmez).
                const supabase = createClient();
                let enEskiPuantaj = "";
                let enEskiYakit = "";
                try {
                  let q = supabase
                    .from("arac_puantaj")
                    .select("tarih")
                    .order("tarih", { ascending: true })
                    .limit(1);
                  if (santiyeId) q = q.eq("santiye_id", santiyeId);
                  const { data } = await q;
                  if (data && data.length > 0) enEskiPuantaj = data[0].tarih;
                } catch { /* sessiz — fallback */ }
                try {
                  let qy = supabase
                    .from("arac_yakit")
                    .select("tarih")
                    .order("tarih", { ascending: true })
                    .limit(1);
                  if (santiyeId) qy = qy.eq("santiye_id", santiyeId);
                  const { data: dy } = await qy;
                  if (dy && dy.length > 0) enEskiYakit = dy[0].tarih;
                } catch { /* sessiz — fallback */ }
                // İki tarihten en erkeni (biri boşsa diğeri). 2000 öncesi tarihler
                // veri giriş hatası sayılır (ör. "0205-06-17" → 2025 yerine) ve yok sayılır;
                // yoksa "Tümü" aralığı yüzlerce yıl geriye giderek bozulurdu.
                const MIN_GECERLI = "2000-01-01";
                let enEski = "";
                for (const t of [enEskiPuantaj, enEskiYakit]) {
                  if (t && t >= MIN_GECERLI && (!enEski || t < enEski)) enEski = t;
                }
                // Fallback: şantiyedeki araçların oluşturma tarihinden tahmin
                if (!enEski) {
                  for (const a of araclar) {
                    if (santiyeId && a.santiye_id !== santiyeId) continue;
                    const t = a.created_at?.slice(0, 10);
                    if (t && (!enEski || t < enEski)) enEski = t;
                  }
                }
                setOzetBaslangic(enEski || "2020-01-01");
                setOzetBitis(yerelBugun());
              }}
              className="px-2 py-1 border rounded hover:bg-gray-50"
            >
              Tümü
            </button>
          </div>

          {!santiyeId ? (
            <div className="text-center py-16 bg-white rounded-lg border border-gray-200">
              <FileBarChart size={48} className="mx-auto text-gray-300 mb-4" />
              <p className="text-gray-500">Lütfen bir şantiye seçin.</p>
            </div>
          ) : ozetAraclari.length === 0 ? (
            <div className="text-center py-16 bg-white rounded-lg border border-gray-200">
              <FileBarChart size={48} className="mx-auto text-gray-300 mb-4" />
              <p className="text-gray-500">Bu şantiyeye atanmış aktif araç yok.</p>
            </div>
          ) : (
            <>
              <div className="bg-white rounded-lg border border-gray-200 overflow-x-auto">
                <Table className="text-xs">
                  <TableHeader className="!z-[50]">
                    <TableRow className="bg-[#64748B] hover:bg-[#64748B]">
                      <TableHead className="text-white text-[11px] px-2 min-w-[120px] sticky top-0 z-[50] bg-[#64748B] hover:bg-[#64748B]">Sahibi</TableHead>
                      <TableHead className="text-white text-[11px] px-2 min-w-[90px] sticky top-0 z-[50] bg-[#64748B] hover:bg-[#64748B]">Plaka</TableHead>
                      <TableHead className="text-white text-[11px] px-2 min-w-[110px] sticky top-0 z-[50] bg-[#64748B] hover:bg-[#64748B]">Marka/Model</TableHead>
                      <TableHead className="text-white text-[11px] px-2 text-right min-w-[140px] sticky top-0 z-[50] bg-[#64748B] hover:bg-[#64748B]">30 Günlük Kira</TableHead>
                      {yakitYetkili && <TableHead className="text-white text-[11px] px-2 text-right min-w-[80px] sticky top-0 z-[50] bg-[#64748B] hover:bg-[#64748B]">Toplam Yakıt</TableHead>}
                      {OZET_DURUMLARI.map((d) => {
                        const secili = seciliDurumlar.has(d.kod);
                        return (
                          <TableHead
                            key={d.kod}
                            className="text-white text-[10px] px-1 text-center min-w-[44px] sticky top-0 z-[50] bg-[#64748B] hover:bg-[#64748B]"
                            title={`${d.label} — tıklayarak toplam gün/kira hesabına ${secili ? "EKLENDİ" : "dahil et"}`}
                          >
                            <button
                              type="button"
                              onClick={() => durumToggle(d.kod)}
                              className={`flex items-center justify-center w-7 h-7 mx-auto rounded transition-all border ${
                                secili
                                  ? `${d.bgClass} border-white ring-1 ring-white/60`
                                  : "bg-[#64748B] border-transparent opacity-50 hover:opacity-80"
                              }`}
                              aria-pressed={secili}
                            >
                              <d.IconComponent size={14} className="text-white" />
                            </button>
                          </TableHead>
                        );
                      })}
                      <TableHead className="text-white text-[11px] px-2 text-center min-w-[70px] sticky top-0 z-[50] bg-[#0f2540] hover:bg-[#0f2540]">Toplam Gün</TableHead>
                      <TableHead className="text-white text-[11px] px-2 text-right min-w-[130px] sticky top-0 z-[50] bg-[#0f2540] hover:bg-[#0f2540]">Toplam Kira</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {ozetSatirlariSecili.map((s, i) => {
                      const a = s.arac;
                      const sahibi = a.tip === "ozmal"
                        ? (a.firmalar?.firma_adi ?? "Firma Belirtilmemiş")
                        : (a.kiralama_firmasi ?? "Firma Belirtilmemiş");
                      const cokDonem = s.donemSayisi > 1;
                      const donemLabel = `${new Date(s.donemBaslangic).toLocaleDateString("tr-TR")} - ${new Date(s.donemBitis).toLocaleDateString("tr-TR")}`;
                      // Liste cins → sahip → plaka sıralı; cins değiştiği yerde grup başlığı açılır.
                      // Aynı aracın birden fazla dönem satırı olabildiği için cins ARAÇTAN okunur.
                      const cins = (a.cinsi ?? "").trim() || "Cinsi girilmemiş";
                      const oncekiArac = i > 0 ? ozetSatirlariSecili[i - 1].arac : null;
                      const yeniCins = !oncekiArac || ((oncekiArac.cinsi ?? "").trim() || "Cinsi girilmemiş") !== cins;
                      const cinsAracSayisi = yeniCins
                        ? new Set(
                            ozetSatirlariSecili
                              .filter((x) => (((x.arac.cinsi ?? "").trim() || "Cinsi girilmemiş") === cins))
                              .map((x) => x.arac.id),
                          ).size
                        : 0;

                      return (
                        <Fragment key={s.key}>
                        {yeniCins && (
                          <TableRow className="bg-slate-200 hover:bg-slate-200">
                            <TableCell colSpan={99} className="px-2 py-1 border-b border-gray-300">
                              <span className="text-[11px] font-bold text-[#1E3A5F] whitespace-nowrap">
                                {cins}
                                <span className="ml-1.5 font-normal text-gray-500">({cinsAracSayisi})</span>
                              </span>
                            </TableCell>
                          </TableRow>
                        )}
                        <TableRow
                          className={`hover:bg-gray-50 align-top ${cokDonem && s.donemIndex > 0 ? "border-t-0" : ""}`}
                        >
                          <TableCell className="px-2 text-gray-700 truncate max-w-[120px]" title={sahibi}>
                            {sahibi}
                          </TableCell>
                          <TableCell className="px-2 font-bold">
                            {a.plaka}
                          </TableCell>
                          <TableCell
                            className="px-2 text-gray-600 truncate max-w-[110px] cursor-help"
                            title={[a.marka, a.model].filter(Boolean).join(" ") || ""}
                          >
                            {[a.marka, a.model].filter(Boolean).join(" ") || "—"}
                          </TableCell>
                          {/* Aylık Kira + Dönem aralığı */}
                          <TableCell className="px-2 text-right">
                            <button
                              type="button"
                              onClick={() => kiraDialogAc(a)}
                              className="inline-flex flex-col items-end gap-0 px-2 py-1 rounded hover:bg-blue-50 text-right"
                              title="Düzenlemek veya geçmişi görmek için tıkla"
                            >
                              <span className="font-semibold flex items-center gap-1">
                                {s.aylikBedel !== null
                                  ? formatTL(s.aylikBedel)
                                  : <span className="text-red-500 text-[10px]">Belirsiz</span>}
                                <Pencil size={10} className="text-gray-400" />
                              </span>
                              {cokDonem && (
                                <span className="text-[9px] text-gray-500 font-normal">{donemLabel}</span>
                              )}
                            </button>
                          </TableCell>
                          {/* Toplam Yakıt - dönem içinde alınan yakıt toplamı (yalnız yönetici/şantiye admini) */}
                          {yakitYetkili && (
                            <TableCell className="px-2 text-right">
                              {(() => {
                                const toplamLt = ozetAracYakitToplam(a.id, s.donemBaslangic, s.donemBitis);
                                return toplamLt > 0 ? (
                                  <span className="font-semibold text-blue-700">{toplamLt.toLocaleString("tr-TR", { maximumFractionDigits: 1 })} lt</span>
                                ) : (
                                  <span className="text-gray-300">—</span>
                                );
                              })()}
                            </TableCell>
                          )}
                          {/* Durum sayıları - dönem bazlı (tıklanabilir override) */}
                          {OZET_DURUMLARI.map((d) => {
                            const degisti = s.override !== null && s.sayilar[d.kod] !== s.orijinalSayilar[d.kod];
                            return (
                              <TableCell key={d.kod} className="px-1 text-center">
                                <button
                                  type="button"
                                  onClick={() => overrideDialogAc(s, d.kod)}
                                  disabled={!s.duzenlenebilir}
                                  className={`w-full py-1 rounded ${s.duzenlenebilir ? "hover:bg-blue-50 cursor-pointer" : "cursor-not-allowed"}`}
                                  title={s.duzenlenebilir ? `${d.label} değerini düzenlemek için tıkla` : "Bu satır düzenlenemez"}
                                >
                                  <div className={`font-semibold text-xs ${degisti ? "text-blue-700" : "text-gray-700"}`}>
                                    {s.sayilar[d.kod]}
                                  </div>
                                  {degisti && (
                                    <div className="text-[9px] text-gray-400 font-normal leading-tight">
                                      ({s.orijinalSayilar[d.kod]})
                                    </div>
                                  )}
                                </button>
                              </TableCell>
                            );
                          })}
                          <TableCell className="px-2 text-center font-bold text-[#1E3A5F] bg-blue-50">
                            {s.toplamGun % 1 === 0 ? s.toplamGun : s.toplamGun.toFixed(1)}
                          </TableCell>
                          <TableCell className="px-2 text-right font-bold text-[#1E3A5F] bg-blue-50">
                            {formatTL(s.toplamKira)}
                          </TableCell>
                        </TableRow>
                        </Fragment>
                      );
                    })}
                    {/* GENEL TOPLAM satırı — toplam yakıt, toplam gün ve toplam kira */}
                    {(() => {
                      const genelYakit = ozetSatirlariSecili.reduce(
                        (acc, s) => acc + ozetAracYakitToplam(s.arac.id, s.donemBaslangic, s.donemBitis),
                        0,
                      );
                      const genelGun = ozetSatirlariSecili.reduce((acc, s) => acc + s.toplamGun, 0);
                      const genelKira = ozetSatirlariSecili.reduce((acc, s) => acc + s.toplamKira, 0);
                      const durumToplam: Record<AracPuantajDurum, number> = {
                        calisti: 0, yarim_gun: 0, calismadi: 0, arizali: 0, operator_yok: 0, tatil: 0, dis_gorev: 0, santiyeden_ayrildi: 0,
                      };
                      for (const s of ozetSatirlariSecili) {
                        for (const d of OZET_DURUMLARI) durumToplam[d.kod] += s.sayilar[d.kod];
                      }
                      return (
                        <TableRow className="bg-[#0f2540] text-white font-bold border-t-2 border-[#1E3A5F]">
                          <TableCell className="px-2 text-white font-bold" colSpan={4}>GENEL TOPLAM</TableCell>
                          {yakitYetkili && (
                            <TableCell className="px-2 text-right text-white font-bold">
                              {genelYakit > 0 ? `${genelYakit.toLocaleString("tr-TR", { maximumFractionDigits: 1 })} lt` : "—"}
                            </TableCell>
                          )}
                          {OZET_DURUMLARI.map((d) => (
                            <TableCell key={d.kod} className="px-1 text-center text-white font-bold">
                              {durumToplam[d.kod]}
                            </TableCell>
                          ))}
                          <TableCell className="px-2 text-center text-white font-bold">
                            {genelGun % 1 === 0 ? genelGun : genelGun.toFixed(1)}
                          </TableCell>
                          <TableCell className="px-2 text-right text-white font-bold">
                            {formatTL(genelKira)}
                          </TableCell>
                        </TableRow>
                      );
                    })()}
                  </TableBody>
                </Table>
              </div>

              {/* İkon lejantı - Durum açıklamaları */}
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-gray-600 bg-gray-50 p-2 rounded border">
                <span className="font-semibold text-gray-700">İkonlar:</span>
                {OZET_DURUMLARI.map((d) => (
                  <span key={d.kod} className="flex items-center gap-1">
                    <span className={`inline-flex items-center justify-center w-4 h-4 rounded ${d.bgClass} text-white`}>
                      <d.IconComponent size={10} className="text-white" />
                    </span>
                    {d.label}
                  </span>
                ))}
              </div>

              {/* Firma bazlı toplam kira özeti */}
              {(() => {
                type FirmaOzet = { kira: number; yakit: number; gun: number };
                const firmaToplamlari = new Map<string, FirmaOzet>();
                for (const s of ozetSatirlariSecili) {
                  const a = s.arac;
                  const sahibi = a.tip === "ozmal"
                    ? (a.firmalar?.firma_adi ?? "Bilinmiyor")
                    : (a.kiralama_firmasi ?? "Bilinmiyor");
                  const mevcut = firmaToplamlari.get(sahibi) ?? { kira: 0, yakit: 0, gun: 0 };
                  mevcut.kira += s.toplamKira;
                  mevcut.yakit += ozetAracYakitToplam(a.id, s.donemBaslangic, s.donemBitis);
                  // Satırdaki "Toplam Gün" ile aynı değer (çalıştı + yarım gün × 0,5).
                  mevcut.gun += s.toplamGun;
                  firmaToplamlari.set(sahibi, mevcut);
                }
                const firmaList = Array.from(firmaToplamlari.entries()).sort((x, y) => y[1].kira - x[1].kira);
                const genelKira = firmaList.reduce((acc, [, t]) => acc + t.kira, 0);
                const genelYakit = firmaList.reduce((acc, [, t]) => acc + t.yakit, 0);
                const genelGun = firmaList.reduce((acc, [, t]) => acc + t.gun, 0);
                // Yarım günler 0,5 geldiği için tam sayı değilse virgüllü yazılır.
                const gunYaz = (n: number) => (n % 1 === 0 ? n.toLocaleString("tr-TR") : n.toFixed(1).replace(".", ","));
                if (firmaList.length === 0) return null;
                return (
                  <div className="mt-4">
                    {/* Tam genişlik: gün sütunu eklenince dar kapta yatay kaydırma çubuğu çıkıyordu.
                        Uzun firma adları da (adi ortaklık unvanları) burada sığıyor. */}
                    <div className="bg-white rounded-lg border border-gray-200 overflow-hidden w-full">
                      <div className="bg-[#64748B] text-white px-4 py-2 text-sm font-semibold">
                        Firma Bazlı Toplam Kira Bedeli
                      </div>
                      {/* containerClassName: Table'ın varsayılan kabı max-h-[75vh] ile sınırlı ve
                          dikey kaydırma çubuğu çıkarıyordu. Firma sayısı az olduğu için sınır
                          kaldırıldı; liste içeriği kadar uzuyor, sayfayla birlikte kayıyor. */}
                      <Table className="text-sm" containerClassName="max-h-none overflow-x-auto">
                        <TableHeader>
                          <TableRow className="bg-gray-100">
                            <TableHead className="px-4 py-2 text-[#1E3A5F] text-xs font-semibold">Firma</TableHead>
                            <TableHead className="px-4 py-2 text-[#1E3A5F] text-xs font-semibold text-right">Toplam Gün</TableHead>
                            {yakitYetkili && <TableHead className="px-4 py-2 text-[#1E3A5F] text-xs font-semibold text-right">Toplam Yakıt</TableHead>}
                            <TableHead className="px-4 py-2 text-[#1E3A5F] text-xs font-semibold text-right">Toplam Kira</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {firmaList.map(([firma, t]) => (
                            <TableRow key={firma} className="hover:bg-gray-50">
                              <TableCell className="px-4 py-2 font-medium text-gray-700">{firma}</TableCell>
                              <TableCell className="px-4 py-2 text-right font-semibold text-[#1E3A5F]">
                                {t.gun > 0 ? gunYaz(t.gun) : <span className="text-gray-300">—</span>}
                              </TableCell>
                              {yakitYetkili && (
                                <TableCell className="px-4 py-2 text-right font-semibold text-blue-700">
                                  {t.yakit > 0
                                    ? `${t.yakit.toLocaleString("tr-TR", { maximumFractionDigits: 1 })} lt`
                                    : <span className="text-gray-300">—</span>}
                                </TableCell>
                              )}
                              <TableCell className="px-4 py-2 text-right font-semibold text-[#1E3A5F]">
                                {formatTL(t.kira)}
                              </TableCell>
                            </TableRow>
                          ))}
                          <TableRow className="bg-[#64748B]/5 border-t-2 border-[#1E3A5F]">
                            <TableCell className="px-4 py-2 font-bold text-[#1E3A5F]">GENEL TOPLAM</TableCell>
                            <TableCell className="px-4 py-2 text-right font-bold text-[#1E3A5F]">
                              {genelGun > 0 ? gunYaz(genelGun) : "—"}
                            </TableCell>
                            {yakitYetkili && (
                              <TableCell className="px-4 py-2 text-right font-bold text-blue-700">
                                {genelYakit > 0
                                  ? `${genelYakit.toLocaleString("tr-TR", { maximumFractionDigits: 1 })} lt`
                                  : "—"}
                              </TableCell>
                            )}
                            <TableCell className="px-4 py-2 text-right font-bold text-[#1E3A5F] text-base">
                              {formatTL(genelKira)}
                            </TableCell>
                          </TableRow>
                        </TableBody>
                      </Table>
                    </div>
                  </div>
                );
              })()}

              {/* Bilgi notu */}
              <div className="mt-3 text-[10px] text-gray-500 space-y-0.5">
                <div>• <strong>30 Günlük Kira</strong>: Günlük kira = bedel ÷ 30; toplam = çalışılan gün × günlük. Kira tutarına tıklayarak mevcut tarifeyi düzenleyebilir, geçmiş tarifeleri görebilir, düzenleyebilir veya silebilirsiniz.</div>
                <div>• <strong>Tarife Dönemleri</strong>: Seçili tarih aralığında bir aracın birden fazla kira tarifesi varsa, her tarife dönemi için ayrı bir satır gösterilir. Durum sayıları ve toplam kira o döneme ait gerçek puantajlardan hesaplanır.</div>
                <div>• <strong>Toplam Kira</strong>: Döneme ait her çalışma günü için o ay için geçerli tarife × (1 ÷ ay gün sayısı) kullanılarak hesaplanır.</div>
              </div>
            </>
          )}
        </TabsContent>
      </Tabs>

      {/* Kira Bedeli Dialog */}
      <Dialog open={kiraDialogOpen} onOpenChange={setKiraDialogOpen}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>30 Günlük Kira Bedeli</DialogTitle>
          </DialogHeader>
          {kiraDialogArac && (() => {
            const tumKiralar = kiraMap.get(kiraDialogArac.id) ?? [];
            const aktifKira = tumKiralar[0];
            const eskiKiralar = tumKiralar.slice(1);
            return (
              <div className="space-y-3 py-2">
                <div className="px-3 py-2 bg-gray-50 rounded border">
                  <div className="font-bold text-sm">{kiraDialogArac.plaka}</div>
                  <div className="text-[11px] text-gray-500">
                    {[kiraDialogArac.marka, kiraDialogArac.model].filter(Boolean).join(" ")}
                  </div>
                </div>

                {/* Mevcut (En Son) Tarife - büyük */}
                {aktifKira ? (
                  <div className="p-3 rounded-lg border-2 border-blue-300 bg-blue-50">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-[10px] text-blue-700 uppercase font-semibold">Mevcut Tarife</div>
                        {kiraEditId === aktifKira.id ? null : (
                          <>
                            <div className="text-xl font-bold text-[#1E3A5F]">
                              {formatTL(aktifKira.aylik_bedel)}
                            </div>
                            <div className="text-[11px] text-gray-600 mt-0.5">
                              {new Date(aktifKira.gecerli_tarih).toLocaleDateString("tr-TR")} tarihinden itibaren
                            </div>
                          </>
                        )}
                      </div>
                      {kiraEditId === aktifKira.id ? null : (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => kiraEditBasla(aktifKira)}
                            className="p-1.5 text-gray-500 hover:text-blue-600 hover:bg-white rounded"
                            title="Düzenle"
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setKiraSilId(aktifKira.id)}
                            className="p-1.5 text-gray-500 hover:text-red-600 hover:bg-white rounded"
                            title="Sil"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      )}
                    </div>
                    {/* Inline düzenleme */}
                    {kiraEditId === aktifKira.id && (
                      <div className="space-y-2 mt-2">
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={kiraEditBedel}
                            onChange={(e) => setKiraEditBedel(e.target.value)}
                            className="h-8 rounded border border-input bg-white px-2 text-sm"
                          />
                          <input
                            type="date"
                            value={kiraEditTarih}
                            onChange={(e) => setKiraEditTarih(e.target.value)}
                            className="h-8 rounded border border-input bg-white px-2 text-sm"
                          />
                        </div>
                        <div className="flex gap-1 justify-end">
                          <Button size="sm" variant="outline" className="h-7" onClick={() => setKiraEditId(null)}>İptal</Button>
                          <Button size="sm" className="bg-green-600 hover:bg-green-700 text-white h-7" onClick={kiraEditKaydet}>Kaydet</Button>
                        </div>
                      </div>
                    )}
                    {/* Geçmiş ok butonu - altta */}
                    {eskiKiralar.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setKiraGecmisAcik(!kiraGecmisAcik)}
                        className="mt-2 w-full flex items-center justify-center gap-1 text-[11px] text-blue-700 hover:bg-blue-100 py-1 rounded"
                      >
                        {kiraGecmisAcik ? (
                          <>Geçmişi Gizle <ChevronUp size={12} /></>
                        ) : (
                          <>Geçmiş Tarifeler ({eskiKiralar.length}) <ChevronDown size={12} /></>
                        )}
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="p-3 rounded-lg border-2 border-gray-200 bg-gray-50 text-center text-sm text-gray-500">
                    Henüz tarife tanımlanmamış
                  </div>
                )}

                {/* Geçmiş tarifeler (accordion) */}
                {kiraGecmisAcik && eskiKiralar.length > 0 && (
                  <div className="space-y-1 max-h-[200px] overflow-y-auto border rounded-lg p-2 bg-gray-50">
                    <Label className="text-[10px] text-gray-500 uppercase font-semibold">Geçmiş Tarifeler</Label>
                    {eskiKiralar.map((k) => {
                      const editing = kiraEditId === k.id;
                      return (
                        <div key={k.id} className="p-2 rounded border bg-white">
                          {editing ? (
                            <div className="space-y-2">
                              <div className="grid grid-cols-2 gap-2">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={kiraEditBedel}
                                  onChange={(e) => setKiraEditBedel(e.target.value)}
                                  className="h-8 rounded border border-input bg-white px-2 text-sm"
                                />
                                <input
                                  type="date"
                                  value={kiraEditTarih}
                                  onChange={(e) => setKiraEditTarih(e.target.value)}
                                  className="h-8 rounded border border-input bg-white px-2 text-sm"
                                />
                              </div>
                              <div className="flex gap-1 justify-end">
                                <Button size="sm" variant="outline" className="h-7" onClick={() => setKiraEditId(null)}>İptal</Button>
                                <Button size="sm" className="bg-green-600 hover:bg-green-700 text-white h-7" onClick={kiraEditKaydet}>Kaydet</Button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between">
                              <div className="flex-1">
                                <span className="font-semibold text-sm">{formatTL(k.aylik_bedel)}</span>
                                <div className="text-[10px] text-gray-500">
                                  {new Date(k.gecerli_tarih).toLocaleDateString("tr-TR")}
                                </div>
                              </div>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => kiraEditBasla(k)}
                                  className="p-1 text-gray-500 hover:text-blue-600"
                                  title="Düzenle"
                                >
                                  <Pencil size={12} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setKiraSilId(k.id)}
                                  className="p-1 text-gray-500 hover:text-red-600"
                                  title="Sil"
                                >
                                  <Trash2 size={12} />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Yeni kayıt ekleme */}
                <div className="space-y-2 p-3 border rounded-lg bg-orange-50/30 border-orange-200">
                  <Label className="text-xs font-semibold text-orange-700">+ Yeni Kira Tarifesi</Label>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label className="text-[10px] text-gray-500">30 Günlük Bedel (TL)</Label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={kiraDialogBedel}
                        onChange={(e) => setKiraDialogBedel(e.target.value)}
                        placeholder="25000"
                        className="w-full h-9 rounded-lg border border-input bg-white px-3 text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[10px] text-gray-500">Geçerlilik Tarihi</Label>
                      <input
                        type="date"
                        value={kiraDialogTarih}
                        onChange={(e) => setKiraDialogTarih(e.target.value)}
                        className="w-full h-9 rounded-lg border border-input bg-white px-3 text-sm"
                      />
                    </div>
                  </div>
                  <Button
                    className="w-full bg-[#F97316] hover:bg-[#ea580c] text-white h-8"
                    onClick={kiraKaydet}
                    disabled={kiraDialogLoading || !kiraDialogBedel || !kiraDialogTarih}
                    size="sm"
                  >
                    {kiraDialogLoading ? "Ekleniyor..." : "Yeni Tarife Ekle"}
                  </Button>
                </div>

                <div className="flex justify-end pt-2">
                  <Button variant="outline" onClick={() => setKiraDialogOpen(false)} disabled={kiraDialogLoading}>Kapat</Button>
                </div>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Durum Sayıları Override Dialog - tek durum */}
      <Dialog open={overrideDialogOpen} onOpenChange={setOverrideDialogOpen}>
        <DialogContent className="max-w-sm">
          {overrideDialogSatir && overrideDialogDurum && (() => {
            const d = OZET_DURUMLARI.find((x) => x.kod === overrideDialogDurum);
            if (!d) return null;
            return (
              <>
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2">
                    <span className={`inline-flex items-center justify-center w-5 h-5 rounded ${d.bgClass} text-white`}>
                      <d.IconComponent size={12} className="text-white" />
                    </span>
                    {d.label} Düzenle
                  </DialogTitle>
                </DialogHeader>
                <div className="space-y-4">
                  <div className="text-xs text-gray-600 bg-gray-50 p-2 rounded border">
                    <div><strong>Araç:</strong> {overrideDialogSatir.arac.plaka} {overrideDialogSatir.arac.marka ?? ""} {overrideDialogSatir.arac.model ?? ""}</div>
                    <div><strong>Dönem:</strong> {new Date(overrideDialogSatir.donemBaslangic).toLocaleDateString("tr-TR")} - {new Date(overrideDialogSatir.donemBitis).toLocaleDateString("tr-TR")}</div>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="override-deger" className="text-xs">Yeni Değer</Label>
                    <input
                      id="override-deger"
                      type="text"
                      inputMode="decimal"
                      value={overrideDialogDeger}
                      onChange={(e) => setOverrideDialogDeger(e.target.value)}
                      disabled={overrideDialogLoading}
                      autoFocus
                      className="w-full h-9 rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/50"
                    />
                    <div className="text-[10px] text-gray-400">
                      Orijinal: {overrideDialogSatir.orijinalSayilar[overrideDialogDurum]} · Boş bırakıp kaydedersen orijinale döner.
                    </div>
                  </div>
                  <div className="flex gap-2 justify-end pt-2">
                    <Button variant="outline" onClick={() => setOverrideDialogOpen(false)} disabled={overrideDialogLoading}>
                      İptal
                    </Button>
                    <Button
                      className="bg-green-600 hover:bg-green-700 text-white"
                      onClick={overrideDialogKaydet}
                      disabled={overrideDialogLoading}
                    >
                      Kaydet
                    </Button>
                  </div>
                </div>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Kira Silme Onay */}
      <Dialog open={!!kiraSilId} onOpenChange={(o) => !o && setKiraSilId(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Kira Kaydını Sil</DialogTitle>
          </DialogHeader>
          <div className="py-2">
            <p className="text-sm text-gray-600">Bu kira kaydı kalıcı olarak silinecek. Emin misiniz?</p>
          </div>
          <div className="flex gap-2 justify-end pt-2">
            <Button variant="outline" onClick={() => setKiraSilId(null)}>İptal</Button>
            <Button className="bg-red-600 hover:bg-red-700 text-white" onClick={kiraSilOnayla}>
              <Trash2 size={14} className="mr-1" /> Sil
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Custom Tooltip - notlu hücreler için */}
      {tooltip && (() => {
        const dBilgi = DURUM_MAP.get(tooltip.durum);
        if (!dBilgi) return null;
        return (
          <div
            className="fixed z-[100] pointer-events-none"
            style={{
              left: tooltip.x,
              top: tooltip.y,
              transform: tooltip.yukari ? "translate(-50%, -100%)" : "translateX(-50%)",
            }}
          >
            <div className="bg-white border-2 rounded-lg shadow-2xl overflow-hidden min-w-[220px] max-w-[340px]"
                 style={{ borderColor: `rgb(${dBilgi.pdfRGB.join(",")})` }}>
              {/* Renkli üst bant */}
              <div className={`${dBilgi.bgClass} text-white px-3 py-2 flex items-center gap-2`}>
                <dBilgi.IconComponent size={18} className="text-white flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-sm leading-tight">{dBilgi.label}</div>
                  <div className="text-[10px] opacity-90 leading-tight">{tooltip.plaka}</div>
                </div>
              </div>
              {/* İşleyen + Açıklama (varsa) */}
              <div className="p-3 space-y-2">
                <div className="text-[11px] text-gray-500 flex items-center gap-1">
                  <span className="font-semibold">İşleyen:</span>
                  <span className="text-gray-700">{tooltip.isleyenAd}</span>
                </div>
                {tooltip.gosterge != null && (
                  <div className="text-[11px] text-gray-500 flex items-center gap-1">
                    <span className="font-semibold">Gösterge:</span>
                    <span className="text-gray-700 font-mono">
                      {tooltip.gosterge.toLocaleString("tr-TR")} {tooltip.gostergeBirim === "saat" ? "saat" : "km"}
                    </span>
                    {tooltip.gostergeKaynak === "yakit" && (
                      <span className="text-[9px] text-gray-400">(yakıt kaydından)</span>
                    )}
                  </div>
                )}
                {!tooltip.yakitsiz && tooltip.calismaAcik && (() => {
                  const c = tooltip.calismaAcik!;
                  const b = c.birim === "saat" ? "saat" : "km";
                  const n = (v: number, h = 1) => v.toLocaleString("tr-TR", { minimumFractionDigits: 0, maximumFractionDigits: h });
                  const t = (d: string) => d.split("-").reverse().join(".");
                  return (
                    <div className="text-[11px] text-orange-700 bg-orange-50 border border-orange-200 rounded px-2 py-1.5 leading-snug">
                      <span className="font-bold">Çalışma açığı.</span>{" "}
                      {t(c.bas)} – {t(c.bit)} arasında <b>{n(c.gun)} gün</b> çalıştı yazılmış.
                      Günlük asgari <b>{n(c.gunlukMin)} {b}</b> olduğuna göre{" "}
                      {n(c.gun)} × {n(c.gunlukMin)} = <b>{n(c.beklenen)} {b}</b> beklenir;
                      sayaç ve yakıt <b>{n(c.kanit)} {b}</b> gösteriyor
                      (günlük ortalama <b>{n(c.ortalama)} {b}</b>).
                    </div>
                  );
                })()}
                {tooltip.yakitsiz && (() => {
                  const y = tooltip.yakitsiz!;
                  const b = y.birim === "saat" ? "saat" : "km";
                  const n = (v: number, h = 0) => v.toLocaleString("tr-TR", { maximumFractionDigits: h });
                  const t = (d: string) => d.split("-").reverse().join(".");
                  return (
                    <div className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded px-2 py-1.5 leading-snug">
                      <span className="font-bold">Yakıtsız çalışma.</span>{" "}
                      {t(y.bas)} – {t(y.bit)} arasındaki iki dolum arasında sayaç <b>{n(y.mesafe)} {b}</b> artmış,
                      {y.kapasite != null ? <> ama bu araç tek depoyla en fazla <b>{n(y.kapasite)} {b}</b> gidebiliyor
                        (<b>{n(y.kat, 1)} depoluk</b> yol).</> : <> ama tek depo bu kadarını götürmez.</>}{" "}
                      Arada kayda geçmemiş bir dolum var ya da sayaç yanlış girilmiş.
                    </div>
                  );
                })()}
                {tooltip.aciklama && (
                  <div>
                    <div className="text-[10px] text-gray-400 uppercase font-semibold mb-0.5">Not</div>
                    <div className="text-sm text-gray-800 leading-relaxed whitespace-pre-wrap">
                      {tooltip.aciklama}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Hücre Puantaj Dialog */}
      <Dialog open={hucreDialogOpen} onOpenChange={setHucreDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {seciliArac && seciliGun !== null ? (
                <div className="flex flex-col gap-0.5">
                  <span className="text-base">{seciliArac.plaka} <span className="text-xs text-gray-500 font-normal">({[seciliArac.marka, seciliArac.model].filter(Boolean).join(" ")})</span></span>
                  <span className="text-xs text-gray-500 font-normal">
                    {seciliGun} {AY_ADLARI[ay - 1]} {yil} ({GUN_KISA[new Date(yil, ay - 1, seciliGun).getDay()]})
                  </span>
                </div>
              ) : "Puantaj"}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* 6 durum butonu - büyük */}
            <div className="grid grid-cols-2 gap-2.5">
              {DURUM_LISTESI.map((d) => {
                const aktif = seciliDurum === d.kod;
                return (
                  <button
                    key={d.kod}
                    type="button"
                    disabled={dialogKaydediliyor}
                    onClick={() => durumSec(d.kod)}
                    className={`flex items-center gap-2.5 px-4 h-[58px] rounded-lg border-2 transition-all text-sm font-semibold disabled:opacity-50 ${
                      aktif
                        ? `${d.bgClass} text-white border-transparent shadow-lg scale-[1.02]`
                        : `border-gray-200 hover:border-gray-400 hover:shadow-md ${d.textClass} bg-white`
                    }`}
                    title={
                      d.kod === "santiyeden_ayrildi"
                        ? "Araç bu tarihte şantiyeyi terk etti — kaydedilince araç şantiye atamasından da düşer (açıklama zorunlu)"
                        : d.aciklamaZorunlu ? "Açıklama zorunlu" : "Tıklayınca direkt kaydedilir"
                    }
                  >
                    <d.IconComponent size={20} className={`shrink-0 ${aktif ? "text-white" : ""}`} />
                    {/* SABİT YÜKSEKLİK: etiket iki satıra düşse de düğme boyu değişmez
                        (h-[58px] en uzun etikete göre ölçüldü) — düğmeler zıplamasın. */}
                    <span className="text-[13px] leading-tight text-left">{d.label}</span>
                    {d.aciklamaZorunlu && (
                      <span className={`ml-auto shrink-0 text-[10px] font-bold ${aktif ? "text-white" : "text-red-500"}`}>
                        *
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Gösterge (km/saat) girişi */}
            {seciliArac?.sayac_tipi && (
              <div className="space-y-1.5 pt-3 border-t">
                <Label className="text-xs flex items-center gap-1">
                  Gösterge ({seciliArac.sayac_tipi === "saat" ? "Saat" : "Km"})
                  <span className="text-[10px] text-gray-400 font-normal">— bu güne ait (opsiyonel)</span>
                </Label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={seciliGosterge}
                  onChange={(e) => setSeciliGosterge(e.target.value)}
                  placeholder={seciliArac.guncel_gosterge != null ? `Son sayaç: ${seciliArac.guncel_gosterge.toLocaleString("tr-TR")}` : "Bu günün sayaç değeri"}
                  className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/50"
                />
              </div>
            )}

            {/* Açıklama alanı - her zaman görünür */}
            <div className="space-y-1.5 pt-3 border-t">
              <Label className="text-xs flex items-center gap-1">
                Açıklama
                {aciklamaGerekli ? (
                  <span className="text-red-500 font-bold">* (zorunlu)</span>
                ) : (
                  <span className="text-[10px] text-gray-400 font-normal">(opsiyonel)</span>
                )}
              </Label>
              <textarea
                ref={aciklamaRef}
                value={seciliAciklama}
                onChange={(e) => setSeciliAciklama(e.target.value)}
                placeholder={
                  aciklamaGerekli
                    ? `${seciliDurumBilgi?.label} nedenini yazın...`
                    : "İstersen not ekleyebilirsin..."
                }
                rows={3}
                className={`w-full rounded-lg border bg-transparent px-3 py-2 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/50 ${
                  aciklamaGerekli && !seciliAciklama.trim()
                    ? "border-red-300 focus:ring-red-200"
                    : "border-input"
                }`}
              />
              {aciklamaGerekli && !seciliAciklama.trim() && (
                <p className="text-[10px] text-red-500">
                  Açıklama girip yukarıdan {seciliDurumBilgi?.label} butonuna tekrar tıklayın.
                </p>
              )}
              {aciklamaGerekli && seciliAciklama.trim() && (
                <p className="text-[10px] text-emerald-600">
                  ✓ Yukarıdan {seciliDurumBilgi?.label} butonuna tekrar tıklayarak kaydedebilirsiniz.
                </p>
              )}
            </div>

            {/* Kaldır butonu - sadece mevcut puantaj varsa */}
            {seciliArac && seciliGun !== null && aracGunMap.get(seciliArac.id)?.has(seciliGun) && ySil && (
              <div className="pt-2 border-t">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={hucreyiKaldir}
                  disabled={dialogKaydediliyor}
                  className="w-full text-red-600 hover:text-red-700 border-red-200 hover:bg-red-50"
                >
                  <Trash2 size={14} className="mr-1" /> Puantajı Kaldır
                </Button>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Kiralık Araç Ekleme Dialog */}
      <Dialog open={kiralikDialogOpen} onOpenChange={setKiralikDialogOpen}>
        <DialogContent className="!max-w-4xl max-h-[95vh] overflow-y-auto pb-0">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Plus size={18} className="text-[#F97316]" /> Yeni Kiralık Araç Ekle
            </DialogTitle>
          </DialogHeader>
          <div className="py-2">
            <AracForm
              tip="kiralik"
              onSuccess={() => {
                setKiralikDialogOpen(false);
                loadAraclar();
              }}
              onCancel={() => setKiralikDialogOpen(false)}
            />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
