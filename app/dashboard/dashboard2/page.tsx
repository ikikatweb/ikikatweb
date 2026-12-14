// Dashboard — DENEME TASARIMI B: tek akis listesi.
//
// A (dashboard1) kartlari koruyup ustlerine aciliyet seridi koymustu. B bir adim
// oteye gidiyor: son tarihi olan her is, KAYNAGI FARK ETMEKSIZIN tek listeye
// iniyor ve tarihe gore siralaniyor (components/shared/ana-ekran-akis).
// Kartlar silinmedi, KATLANDI — listedeki "Ac" dugmesi ilgili karti acip satira
// goturuyor; is yine kartinda yapiliyor.
//
// Canli ana sayfa (/dashboard) ve A (/dashboard/dashboard1) dokunulmadan duruyor.
// Geri alma: app/dashboard/dashboard2 klasorunu silmek yeterli.
"use client";

import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { WIDGET_MODULLERI, IZIN_AKSIYONLARI } from "@/lib/permissions";
import { useAuth, useUzunBasma } from "@/hooks";
import { getKasaHareketleriByRange, getKasaDevirBakiyeleri } from "@/lib/supabase/queries/kasa";
import { updateArac, getTeklifGonderimler, insertTeklifGonderim, insertAracPolice, uploadPolice, insertSigortaTeklif, updateSigortaTeklif, deleteSigortaTeklif, secSigortaTeklif, linkSigortaTekliflerToPolice, getSigortaVazgecler, addSigortaVazgec, removeSigortaVazgec } from "@/lib/supabase/queries/araclar";
import {
  getAnaEkranSantiyeler, getAnaEkranAcikTeklifler, getAnaEkranEvraklar,
  getAnaEkranManuelGunler, getAnaEkranAtamalar, getAnaEkranAraclar,
  getAnaEkranPersoneller, getAnaEkranIscilikTakibi, getAnaEkranPoliceler, getAnaEkranYiUfe,
  type AnaEkranArac, type AnaEkranPersonel, type AnaEkranPolice,
  type AnaEkranIscilik, type AnaEkranAtama, type AnaEkranManuelGun, type AnaEkranEvrak,
} from "@/lib/supabase/queries/ana-ekran";
import { getAracBakimlar } from "@/lib/supabase/queries/arac-bakim";
import { getKullaniciAdMap } from "@/lib/supabase/queries/kullanici-adlari";
import type { TeklifGonderim, AracBakimWithArac, SigortaTeklif } from "@/lib/supabase/types";
import { policeTalepKonu, policeTalepGovde, policeTalepSablonCoz, type PoliceTalepSablon } from "@/lib/police-talep-metin";
import { createPortal } from "react-dom";
import { getYakitDepoOzet, getSonYakitAlimlari, updateYakitAlim, type YakitDepoOzet } from "@/lib/supabase/queries/yakit";
import BakimFormDialog from "@/components/shared/bakim-form-dialog";
import type { TahminiGosterge } from "@/lib/arac/tahmini-gosterge";
import { ertelemeAktif, ertelemeDurumu, bugunTR } from "@/lib/arac/bakim-erteleme";
import BakimErteleDialog, { type ErteleHedef } from "@/components/shared/bakim-ertele-dialog";
import SayfayiTaniMaddesi from "@/components/shared/sayfayi-tani-maddesi";
import { getGunlukUcretler, type GunlukUcret } from "@/lib/supabase/queries/bordro";
import { getTumIscilikAyliklari, getSonHakedisMap } from "@/lib/supabase/queries/iscilik-takibi";
import { getTumPersonelBrutUcretler, brutUcretForAy } from "@/lib/supabase/queries/personel-brut-ucret";
import { ayYilNum, yerelBugun, tahminiBordroHesapla } from "@/lib/bordro/tahmini-bordro";
import type { PersonelBrutUcret } from "@/lib/supabase/types";
import { updateGidenEvrak } from "@/lib/supabase/queries/giden-evrak";
import { getFirmalar } from "@/lib/supabase/queries/firmalar";
import { getDegerler, getTumTanimlamalar, unpackAcenteKisaAd } from "@/lib/supabase/queries/tanimlamalar";
import { createClient } from "@/lib/supabase/client";
import type { KasaHareketi } from "@/lib/supabase/types";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  TrendingUp, Wallet, Shield, Fuel, NotebookPen, AlertTriangle, CheckCircle2, Wrench, Pencil, Eye, MapPin, Calendar, User, ChevronUp, ChevronDown, FileDown, X, CalendarClock, LayoutGrid,
} from "lucide-react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle,
  AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import YedekHatirlatma from "@/components/shared/yedek-hatirlatma";
import BordroHatirlatma from "@/components/shared/bordro-hatirlatma";
import CalisilmayanDonemHatirlatma from "@/components/shared/calisilmayan-donem-hatirlatma";
import IcraSureHatirlatma from "@/components/shared/icra-sure-hatirlatma";
import AvukatTakipHatirlatma from "@/components/shared/avukat-takip-hatirlatma";
import MuhasebeHatirlatma from "@/components/shared/muhasebe-hatirlatma";
import BildirgeHatirlatma from "@/components/shared/bildirge-hatirlatma";
import IscilikBilgiHatirlatma from "@/components/shared/iscilik-bilgi-hatirlatma";
import PrimDengesiHatirlatma from "@/components/shared/prim-dengesi-hatirlatma";
import PoliceUyariHatirlatma from "@/components/shared/police-uyari-hatirlatma";
import NetsimYeniIsHatirlatma from "@/components/shared/netsim-yeni-is-hatirlatma";
import GeciciKabulPrimHatirlatma from "@/components/shared/gecici-kabul-prim-hatirlatma";
import { getGeciciKabulDilekceleri, type GeciciKabulDilekce } from "@/lib/supabase/queries/gecici-kabul-prim";
import { isBitimHesapla } from "@/lib/bordro/is-bitim";
import TeknikAtamaHatirlatma from "@/components/shared/teknik-atama-hatirlatma";
import SozlesmeTarihiHatirlatma from "@/components/shared/sozlesme-tarihi-hatirlatma";
import TebligatHatirlatma from "@/components/shared/tebligat-hatirlatma";
import KetsisHatirlatma from "@/components/shared/ketsis-hatirlatma";
import IcraDashboard from "@/components/shared/icra-dashboard";
import OdemeEmriDashboard from "@/components/shared/odeme-emri-dashboard";
import AnaEkranAkis, { type AkisSatir } from "@/components/shared/ana-ekran-akis";
import type { AkisDisKayit } from "@/lib/dashboard/akis";
import jsPDF from "jspdf";
import toast from "react-hot-toast";
import { toastSuresi } from "@/lib/utils/toast-sure";
import { MuayeneRandevuHucresi, randevuMetni } from "@/components/shared/muayene-randevu";
import { dosyaUrl } from "@/lib/utils/dosya-url";
import { formatParaInput, parseParaInput } from "@/lib/utils/para-format";
import { sonGonderimHaritasi, acenteKilidi as acenteKilidiOrtak, gonderimZamani, TEKLIF_BEKLEME_GUN } from "@/lib/utils/teklif-kilit";
import ArventoWidget from "@/components/shared/arvento-widget";
import { acenteRengi } from "@/lib/utils/acente-renk";
import { yerelTarih } from "@/lib/utils/tarih";

type SantiyeBasic = { id: string; is_adi: string; durum: string; il?: string | null; depo_kapasitesi?: number | null; yuklenici_firma_id?: string | null; is_grubu?: string | null; created_at?: string | null; ihaleli?: boolean | null };
type FirmaBasic = { id: string; firma_adi: string; renk: string | null; sira_no?: number | null };
type YiUfe = { id: string; yil: number; ay: number; endeks: number; created_at: string };
type YakitAlim = { id: string; santiye_id: string; tarih: string; saat: string; tedarikci_firma: string | null; miktar_lt: number; birim_fiyat: number; notu: string | null };
type DefterOzet = { santiye_id: string; santiye_adi: string; tarih: string; kayit_sayisi: number };
type DefterDetay = {
  santiye_id: string;
  santiye_adi: string;
  gunler: { tarih: string; hava: string; sayfaNo: number; kayitlar: { yazan: string; icerik: string }[] }[];
};

const AY_ADLARI = ["Ocak","Şubat","Mart","Nisan","Mayıs","Haziran","Temmuz","Ağustos","Eylül","Ekim","Kasım","Aralık"];

function tr(s: string): string {
  return s.replace(/ğ/g,"g").replace(/Ğ/g,"G").replace(/ü/g,"u").replace(/Ü/g,"U")
    .replace(/ş/g,"s").replace(/Ş/g,"S").replace(/ö/g,"o").replace(/Ö/g,"O")
    .replace(/ç/g,"c").replace(/Ç/g,"C").replace(/ı/g,"i").replace(/İ/g,"I").replace(/—/g,"-");
}

function formatSayi(n: number, d = 2): string {
  return n.toLocaleString("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d });
}

function formatTarih(t: string | null): string {
  if (!t) return "—";
  const d = new Date(t + "T00:00:00");
  return `${String(d.getDate()).padStart(2,"0")}.${String(d.getMonth()+1).padStart(2,"0")}.${d.getFullYear()}`;
}

// DENEME SAYFASI (dashboard1) — ANA SAYFADAN TEK FARK: kartlarin gorsel agirligi.
// Veri, sorgu ve hesap canli sayfayla birebir ayni; yalniz cerceve ve sira degisti.
//
// ACILIYET RENKLERI tek yerde: kirmizi = gecti/bugun, turuncu = 7 gune kadar,
// amber = 30 gune kadar, yesil = o turde is yok. Her kart kendi rengini secmesin.
const VURGU: Record<string, { serit: string; yazi: string; rozet: string }> = {
  kirmizi: { serit: "bg-rose-50 border-rose-200",     yazi: "text-rose-700",   rozet: "bg-rose-600" },
  turuncu: { serit: "bg-orange-50 border-orange-200", yazi: "text-orange-700", rozet: "bg-orange-600" },
  amber:   { serit: "bg-amber-50 border-amber-200",   yazi: "text-amber-800",  rozet: "bg-amber-600" },
  temiz:   { serit: "bg-emerald-50 border-emerald-200", yazi: "text-emerald-700", rozet: "bg-emerald-600" },
};

/**
 * vurgu verilirse baslik, kartin kenarlarina kadar uzanan renkli bir seride doner
 * (negatif kenar boslugu p-4'u gogusler). sayi=0 ise serit yesile doner: "baktim,
 * bu turde is yok" bilgisi de bilgidir, kart sessizce bos durmaz.
 */
/**
 * Aciliyet seridindeki rozete tiklaninca ilgili kart ekranin ortasina gelir ve
 * bir an icin cerceveyle isaretlenir (hangi karta inildigi kaybolmasin).
 *
 * behavior:"smooth" BURADA CALISMIYOR — kaydirma pencerede degil, ana icerik
 * kutusunda (layout'taki overflow-auto) yapiliyor ve yumusak kaydirma istegi
 * sessizce yok sayiliyor; kutu hic kaymiyordu (14.12.2026'da olculdu).
 * Ani kaydirma her durumda calisiyor, "smooth" diye geri ekleme.
 */
function kaydir(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ block: "center" });
  el.classList.add("ring-2", "ring-indigo-400", "rounded-xl");
  window.setTimeout(() => el.classList.remove("ring-2", "ring-indigo-400", "rounded-xl"), 1300);
}

function CardHeader({ icon: Icon, title, color = "text-[#1E3A5F]", sayi, vurgu, sag }: {
  icon: typeof TrendingUp; title: string; color?: string;
  sayi?: number; vurgu?: "kirmizi" | "turuncu" | "amber"; sag?: React.ReactNode;
}) {
  if (!vurgu) {
    return (
      <div className="flex items-center gap-2 mb-3 pb-2 border-b">
        <Icon size={18} className={color} />
        <h3 className={`font-bold text-sm ${color}`}>{title}</h3>
        {sag && <span className="ml-auto shrink-0">{sag}</span>}
      </div>
    );
  }
  const s = VURGU[sayi === 0 ? "temiz" : vurgu];
  return (
    <div className={`-mx-4 -mt-4 mb-3 flex items-center gap-2 rounded-t-[10px] border-b px-4 pt-3 pb-2 ${s.serit}`}>
      <Icon size={18} className={`shrink-0 ${s.yazi}`} />
      <h3 className={`font-bold text-sm ${s.yazi}`}>{title}</h3>
      {sayi != null && sayi > 0 && (
        <span className={`ml-auto shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold text-white ${s.rozet}`}>{sayi}</span>
      )}
      {sayi === 0 && <CheckCircle2 size={15} className="ml-auto shrink-0 text-emerald-600" />}
      {sag && <span className="shrink-0">{sag}</span>}
    </div>
  );
}

/** Bolum basligi — "Sureli isler" / "Bilgi" ayrimini goz tek bakista gorsun. */
// KATLANABILIR BOLUM BASLIGI (deneme B). Kartlar varsayilan kapali duruyor;
// baslik hem ayirac hem de acma dugmesi. Icerik KOSULLU CIZILMIYOR, yalnizca
// "hidden" ile gizleniyor — gerekcesi kartlarin yaninda yazili.
function BolumKapak({ icon: Icon, baslik, ipucu, sakin, sayi, acik, degis }: {
  icon: typeof TrendingUp; baslik: string; ipucu?: string; sakin?: boolean;
  sayi?: number; acik: boolean; degis: () => void;
}) {
  return (
    <button type="button" onClick={degis}
      className="mt-1 mb-3 flex w-full items-center gap-2 border-b pb-1.5 text-left hover:bg-slate-50">
      <Icon size={16} className={sakin ? "text-gray-400" : "text-[#1E3A5F]"} />
      <h2 className={`text-sm font-bold ${sakin ? "text-gray-500" : "text-[#1E3A5F]"}`}>{baslik}</h2>
      {sayi != null && sayi > 0 && (
        <span className="rounded-full bg-slate-200 px-1.5 text-[10px] font-bold tabular-nums text-slate-700">{sayi}</span>
      )}
      {ipucu && <span className="hidden text-[11px] text-gray-400 sm:inline">{ipucu}</span>}
      <span className="ml-auto flex items-center gap-1 text-[11px] font-medium text-blue-600">
        {acik ? "gizle" : "göster"}
        <ChevronDown size={14} className={acik ? "rotate-180 transition" : "transition"} />
      </span>
    </button>
  );
}

/**
 * Tam ekran katmanları (sağ tık menüsü, onay penceresi, resim) doğrudan body'ye çizer.
 *
 * NEDEN: Diyalog kutusunda ortalamak için `-translate-x-1/2 -translate-y-1/2` var.
 * Dönüşüm uygulanmış bir öğe, içindeki `position: fixed` çocuklar için yeni bir referans
 * oluşturuyor — katmanlar ekrana değil KUTUYA göre konumlanıyor, ekran koordinatıyla
 * açılan menü görünmeyen bir yere düşüyordu. Portal ile bu bağ kopuyor.
 */
/**
 * Mail metnindeki gömülü resim işaretlerini at: imzadaki logolar metne
 * "[cid:3bea32eb-...]" olarak düşüyor ve okunacak yazının arasını dolduruyor.
 */
function mailTemiz(govde: string | null | undefined): string {
  return String(govde ?? "")
    .replace(/\[cid:[^\]]*\]/gi, "")
    .replace(/<image\d+\.(png|jpe?g|gif)>/gi, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}


// ANA SAYFA YERLEŞİMİ — kapalı widget'ın yeri BOŞ KALMASIN.
//
// Izgara lg'de 4 sütun ve her kartın genişliği sabit yazılıydı: tam takımı olan
// yöneticide satırlar doluyor, bir kartı kapalı olan kullanıcıda (ör. Arvento ve
// İcra'sı olmayan) satırın sağı boş kalıyordu — ekran dağınık görünüyordu.
// Artık her satırın sütunları O SATIRDA AÇIK olan kartlara paylaştırılıyor.
//
// taban[i]: kartın tam takımdaki genişliği (0 = kapalı). Artan sütun, tabanı en
// geniş olana (tablo taşıyan kart) gider; eşitse sırayla dağıtılır ki iki küçük
// kart 1+3 değil 2+2 olsun.
function sutunPaylastir(taban: number[], toplam = 4): number[] {
  const pay = [...taban];
  const acik = taban.map((t, i) => (t > 0 ? i : -1)).filter((i) => i >= 0);
  if (acik.length === 0) return pay;
  let kalan = toplam - acik.reduce((t, i) => t + taban[i], 0);
  while (kalan > 0) {
    const hedef = [...acik].sort(
      (a, b) => taban[b] - taban[a] || (pay[a] - taban[a]) - (pay[b] - taban[b]),
    )[0];
    pay[hedef]++;
    kalan--;
  }
  return pay;
}
// Tailwind sınıfları derleme anında taranır — `xl:col-span-${n}` yazılamaz.
// TABLET: ana ızgara 1024'te DEĞİL 1280'de dörde çıkar. 1024'te yan menü (256 px) açılıyor,
// geriye ~720 px kalıyordu; dört sütun 170 pikselik kartlar demekti — başlıklar üç satıra
// bölünüyor, rakamlar kesiliyordu (30.11.2026, tablet şikâyeti). 1024-1279 arası iki sütun.
const SPAN = ["", "xl:col-span-1", "xl:col-span-2", "xl:col-span-3", "md:col-span-2 xl:col-span-4"];
const ICKOL = ["", "xl:grid-cols-1", "md:grid-cols-2 xl:grid-cols-2", "md:grid-cols-2 xl:grid-cols-3"];

function Katman({ children }: { children: React.ReactNode }) {
  if (typeof document === "undefined") return null;
  return createPortal(children, document.body);
}

export default function DashboardPage() {
  const router = useRouter();
  const { kullanici, isYonetici, isShantiyeAdmin, loading: authLoading, hasPermission } = useAuth();
  const yakitDuzenle = hasPermission("yakit", "duzenle");
  const [loading, setLoading] = useState(true);
  const [defterLoading, setDefterLoading] = useState(true);
  // Kasa Defteri widget'ı için bağımsız yükleme — ana loadAll'dan önce tamamlanırsa
  // widget hızlıca görünür (diğer 13 sorgunun bitmesini beklemez)
  const [kasaLoading, setKasaLoading] = useState(true);

  const [yiUfeData, setYiUfeData] = useState<YiUfe[]>([]);
  const [kasaData, setKasaData] = useState<KasaHareketi[]>([]);
  const [devirBakiye, setDevirBakiye] = useState<Map<string, number>>(new Map());
  const [personeller, setPersoneller] = useState<AnaEkranPersonel[]>([]);
  const [araclar, setAraclar] = useState<AnaEkranArac[]>([]);
  const [policeler, setPoliceler] = useState<AnaEkranPolice[]>([]);
  const [teklifGonderimler, setTeklifGonderimler] = useState<TeklifGonderim[]>([]);
  const [aracBakimlar, setAracBakimlar] = useState<AracBakimWithArac[]>([]);
  // Depo stoğu: şantiye başına toplamlar veritabanında hesaplanır (sql/yakit_depo_ozet.sql).
  // Eskiden alım + dağıtım + virman tablolarının TAMAMI indirilip burada toplanıyordu.
  const [depoOzetVeri, setDepoOzetVeri] = useState<YakitDepoOzet[]>([]);
  // "Son yakıt alımları" listesi — sorguda sıralanıp sınırlanır, tüm zaman indirilmez.
  const [sonAlimVeri, setSonAlimVeri] = useState<YakitAlim[]>([]);
  // Araç id → tahmini gösterge (son gerçek okuma + Arvento). Yaklaşan bakım kutusu bunu
  // kullanır; aksi hâlde donmuş göstergeyle "yaklaşan bakım yok" diyordu.
  const [tahminiGosterge, setTahminiGosterge] = useState<Record<string, TahminiGosterge>>({});
  // Yaklaşan bakım satırında sağ tık menüsü ("Yeni bakım kaydı").
  // Sağ tık menüsü + "Bakımı ertele" penceresinin hedefi (menü açılırken hazırlanır:
  // pencere kendi sorgusunu yapmaz, ana ekran zaten elindeki satırdan dolduruyor).
  const [bakimMenu, setBakimMenu] = useState<{ x: number; y: number; aracId: string; plaka: string; hedef: ErteleHedef | null } | null>(null);
  const [erteleHedef, setErteleHedef] = useState<ErteleHedef | null>(null);
  // Dolu ise bakım formu ana ekranda AÇIK (o araç seçili). Sayfa değişmez.
  const [bakimFormArac, setBakimFormArac] = useState<string | null>(null);
  const [gidenEvraklar, setGidenEvraklar] = useState<AnaEkranEvrak[]>([]);
  const [kullaniciAdlari, setKullaniciAdlari] = useState<Map<string, string>>(new Map());
  const [santiyeler, setSantiyeler] = useState<SantiyeBasic[]>([]);
  // Firma listesi — bordro widget'ında renk + sıra için kullanılır
  const [firmalar, setFirmalar] = useState<FirmaBasic[]>([]);
  const [defterOzetler, setDefterOzetler] = useState<DefterOzet[]>([]);
  const [defterDetaylar, setDefterDetaylar] = useState<DefterDetay[]>([]);
  // Şantiye defteri ön izleme — sayfa içi modal (mobilde yeni sekme açılmasın)
  const [defterPdfBaslik, setDefterPdfBaslik] = useState<string>("");
  const [defterPdfDoc, setDefterPdfDoc] = useState<jsPDF | null>(null);
  // Modalda satır kaydıran okunabilir görünüm için yapısal veri
  const [defterPdfData, setDefterPdfData] = useState<{ santiyeAdi: string; gun: DefterDetay["gunler"][0]; gunAdi: string; tarihStr: string } | null>(null);
  // Bordro Takibi widget'ı
  const [bordroAtamalar, setBordroAtamalar] = useState<AnaEkranAtama[]>([]);
  const [bordroManuelGunler, setBordroManuelGunler] = useState<AnaEkranManuelGun[]>([]);
  // Geçici kabul dilekçesi verilmiş işler — "Sgk Primi Girilmemiş İşler" bunları eler.
  const [bordroDilekceler, setBordroDilekceler] = useState<GeciciKabulDilekce[]>([]);
  const [bordroGunlukUcretler, setBordroGunlukUcretler] = useState<GunlukUcret[]>([]);
  const [bordroIscilikTakibi, setBordroIscilikTakibi] = useState<AnaEkranIscilik[]>([]);
  // Tahmini fiyat farkı için son hakediş oranı (İşçilik Takibi ile aynı kaynak).
  const [bordroSonHakedis, setBordroSonHakedis] = useState<Map<string, { kesif: number; fark: number; tarih: string | null }>>(new Map());
  // Tahmini FF'yi hesaba katmayı aç/kapat — başlıktaki satıra tıklanarak değişir.
  const [tahminiFFKapali, setTahminiFFKapali] = useState(false);
  const [bordroAyliklar, setBordroAyliklar] = useState<{ iscilik_takibi_id: string; ait_oldugu_ay: string; yuklenici_tutar?: number | null; alt_yuklenici_tutar?: number | null }[]>([]);
  const [bordroBrutUcretler, setBordroBrutUcretler] = useState<PersonelBrutUcret[]>([]);
  const [bordroLoading, setBordroLoading] = useState(true);
  const [yaklasirGun, setYaklasirGun] = useState(30);
  const [kaskoYaklasirGun, setKaskoYaklasirGun] = useState(30); // kasko ayrı eşik; boşsa trafik değerine düşer
  // MUAYENE DE AYRI EŞİK (28.11.2026). Eskiden muayene trafik sigortasıyla aynı eşiği
  // kullanıyordu; Tanımlamalar'da muayene için 30 gün girilmesi hiçbir şeyi değiştirmiyor,
  // araç yine trafik eşiğinde (14 gün) ana sayfaya düşüyordu. Boşsa trafik değerine düşer.
  const [muayeneYaklasirGun, setMuayeneYaklasirGun] = useState(30);
  const [editEvrakId, setEditEvrakId] = useState<string | null>(null);
  const [eksikEvrakKisiFiltre, setEksikEvrakKisiFiltre] = useState<string | null>(null);
  const [editSigortaKey, setEditSigortaKey] = useState<string | null>(null);

  // Poliçe dialog
  const [sigortaFirmalari, setSigortaFirmalari] = useState<string[]>([]);
  const [sigortaAcenteler, setSigortaAcenteler] = useState<string[]>([]);
  const [policeDialogOpen, setPoliceDialogOpen] = useState(false);
  const [policeAracId, setPoliceAracId] = useState("");
  const [pTip, setPTip] = useState<"kasko" | "trafik">("trafik");
  // Sigorta takibinden vazgeçilen araç+tip'ler (dashboard'dan gizlenir) + onay diyaloğu
  const [sigortaVazgecler, setSigortaVazgecler] = useState<{ arac_id: string; police_tipi: "kasko" | "trafik" }[]>([]);
  const [vazgecOnayAcik, setVazgecOnayAcik] = useState(false);
  const [pTutar, setPTutar] = useState("");
  const [pFirma, setPFirma] = useState("");
  const [pAcente, setPAcente] = useState("");
  const [pIslemTarih, setPIslemTarih] = useState(() => yerelBugun());
  const [pBaslangicTarih, setPBaslangicTarih] = useState("");
  const [pBitisTarih, setPBitisTarih] = useState("");
  const [pPoliceNo, setPPoliceNo] = useState("");
  const [pDosya, setPDosya] = useState<File | null>(null);
  const [policeSaving, setPoliceSaving] = useState(false);

  // Gelen sigorta teklifleri (firma+tutar karşılaştırma)
  const [sigortaTeklifler, setSigortaTeklifler] = useState<SigortaTeklif[]>([]);
  const [teklifKarsilastirArac, setTeklifKarsilastirArac] = useState<{ aracId: string; plaka: string; tip: string; firmaId: string | null } | null>(null);
  // Resim olarak gelen teklifin ekini satırın altında açar (yeni sekmeye gitmeden, telefonda da rahat).
  const [acikTeklifEk, setAcikTeklifEk] = useState<string | null>(null);
  // Teklif listesinde ACENTE SÜZGECİ: "hangi acente hangi firmaları göndermiş" sorusu
  // tek tıkla cevaplanır. null = hepsi görünür.
  const [teklifAcenteSuz, setTeklifAcenteSuz] = useState<string | null>(null);
  // Teklifin geldiği mailin tam metni. Acente rakamın yanına şart yazıyor
  // ("2 taksit vade farksız tanzim edilebilir" gibi); seçim yapmadan önce okunmalı.
  const [acikTeklifMail, setAcikTeklifMail] = useState<SigortaTeklif | null>(null);
  // POLİÇELEŞTİRME: teklife sağ tıklanınca çıkan menü, sonra onay penceresi.
  // İki adım bilerek ayrı: menü yanlışlıkla açılabilir, mail ancak metin okunup
  // "Eminim" denince gidiyor.
  const [teklifMenu, setTeklifMenu] = useState<{ t: SigortaTeklif; x: number; y: number } | null>(null);
  const [policeTalep, setPoliceTalep] = useState<SigortaTeklif | null>(null);
  // Mail metni tanımlamalardan okunur; pencere ancak okunduktan sonra açılır (policeTalepAc).
  const [policeSablon, setPoliceSablon] = useState<PoliceTalepSablon | null>(null);
  const [policeTalepGonderiliyor, setPoliceTalepGonderiliyor] = useState(false);
  // TELEFONDA MENÜ: sağ tık yok, çift dokunuş da güvenilir değil (tarayıcı yakınlaştırma
  // sayıyor). Parmağı basılı tutmak menüyü açar — telefonda alışılmış davranış budur.
  // Süre ölçmek, kaydırınca iptal etmek, çift açılmayı önlemek ortak kancada
  // (hooks/use-uzun-basma): sağ tık menüsü olan her yer aynı davranışı alsın.
  const uzunBasma = useUzunBasma();
  // Acentenin tablosunda kırmızı ünlemli (yapılamaz) ve mavi i (şartlı) teklifler
  // listede GÖRÜNMEZ — bunlara poliçe kestirilemiyor, yer kaplıyorlardı. Üstteki
  // "Tümünü göster" ile geri gelirler.
  const [gizliTeklifleriGoster, setGizliTeklifleriGoster] = useState(false);
  // Teklif listesi VARSAYILAN olarak her acentenin yalnız en uygun teklifini gösterir —
  // tek bir acente (Akın Ulusu) 12-19 satır gönderebiliyor, liste okunmuyordu.
  // "Tümünü göster" hepsini açar.
  const [teklifHepsiGoster, setTeklifHepsiGoster] = useState(false);
  // Teklif tabloları uzun (1600x3300 gibi); varsayılan ekrana sığdırılmış hâli, tıklayınca
  // gerçek boyutuna açılıp kaydırılabiliyor.
  const [resimTamBoy, setResimTamBoy] = useState(false);

  // ESC: yalnız EN ÜSTTEKİ katmanı kapatır.
  // Katmanlar body'ye çizildiği için tuş olayı diyaloğa ulaşıyor ve Esc bütün teklif
  // penceresini kapatıyordu. Yakalama evresinde durdurulup sıra bize geliyor.
  useEffect(() => {
    if (!acikTeklifEk && !policeTalep && !acikTeklifMail && !teklifMenu) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      if (acikTeklifEk) { setAcikTeklifEk(null); setResimTamBoy(false); }
      else if (policeTalep) { if (!policeTalepGonderiliyor) setPoliceTalep(null); }
      else if (acikTeklifMail) setAcikTeklifMail(null);
      else setTeklifMenu(null);
    };
    document.addEventListener("keydown", esc, true);
    return () => document.removeEventListener("keydown", esc, true);
  }, [acikTeklifEk, policeTalep, acikTeklifMail, teklifMenu, policeTalepGonderiliyor]);
  // Acente bazlı giriş: her mail gönderilen acente bir satır → firma seçimi + tutar + açıklama (acente → değer).
  const [teklifFirma, setTeklifFirma] = useState<Record<string, string>>({});
  const [teklifTutar, setTeklifTutar] = useState<Record<string, string>>({});
  const [teklifNot, setTeklifNot] = useState<Record<string, string>>({});

  // Teklif İste dialog
  const [teklifDialogOpen, setTeklifDialogOpen] = useState(false);
  const [teklifArac, setTeklifArac] = useState<{ aracId: string; plaka: string; tip: string; firmaId: string | null; ruhsatUrl: string | null } | null>(null);
  const [acenteListesi, setAcenteListesi] = useState<{ id: string; ad: string; eposta: string }[]>([]);
  const [seciliAcenteler, setSeciliAcenteler] = useState<Set<string>>(new Set());
  const [teklifEkBilgi, setTeklifEkBilgi] = useState("");
  const [teklifGonderiliyor, setTeklifGonderiliyor] = useState(false);
  const [editEvrakNo, setEditEvrakNo] = useState("");

  // Yakıt alım düzenleme
  const [editAlim, setEditAlim] = useState<YakitAlim | null>(null);
  const [eaTarih, setEaTarih] = useState("");
  const [eaTedarikci, setEaTedarikci] = useState("");
  const [eaSantiye, setEaSantiye] = useState("");
  const [eaMiktar, setEaMiktar] = useState("");
  const [eaBirimFiyat, setEaBirimFiyat] = useState("");
  const [eaToplam, setEaToplam] = useState("");
  const [eaNotu, setEaNotu] = useState("");
  const [eaSaving, setEaSaving] = useState(false);
  const azKaldiGun = Math.round(yaklasirGun / 3);
  // "Az Kaldı" rozeti de satırın TÜRÜNE göre hesaplanır: eşik türe göre değişiyorsa
  // üçte biri de değişir. Eskiden hepsi trafik eşiğinden türetiliyordu.
  const azKaldiEsigi = (field: string) => Math.round(
    (field === "kasko_bitis" ? kaskoYaklasirGun : field === "muayene_bitis" ? muayeneYaklasirGun : yaklasirGun) / 3,
  );

  const bugun = new Date();
  const ayBaslangic = `${bugun.getFullYear()}-${String(bugun.getMonth()+1).padStart(2,"0")}-01`;
  const ayBitis = `${bugun.getFullYear()}-${String(bugun.getMonth()+1).padStart(2,"0")}-${String(new Date(bugun.getFullYear(), bugun.getMonth()+1, 0).getDate()).padStart(2,"0")}`;
  const tumZamanBaslangic = (() => { const d = new Date(); d.setMonth(d.getMonth() - 1); return yerelTarih(d); })();
  // Önceki ayın son günü (devir bakiyesi için)
  const oncekiAySonGun = (() => {
    const d = new Date(bugun.getFullYear(), bugun.getMonth(), 0);
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
  })();

  // WIDGET GÖRÜNÜR MÜ — hem çizimde hem VERİ ÇEKMEDE kullanılır.
  // Eskiden yalnız çizimde bakılıyordu: kapalı widget'ın verisi yine de indiriliyordu.
  // Ana sayfa açılışta ~2 MB / 19 sorgu çekiyordu; telefonda asıl gecikme buydu.
  const widgetGorunur = useCallback((key: string) => {
    const liste = kullanici?.dashboard_widgets;
    const listede = isYonetici
      ? !liste || liste.length === 0 || liste.includes(key)
      : !!liste && liste.length > 0 && liste.includes(key);   // kısıtlı: liste boşsa hiçbiri
    if (!listede) return false;
    // İZİN DE ŞART. Widget listesi ile izin matrisi ayrı yerler; listede açık ama
    // modül izni olmayan widget'lar vardı. Okuma izne bağlandıktan sonra böyle bir
    // widget BOŞ kutu olarak kalırdı (RLS hata vermez, satırı süzer) ve "veri yok"
    // gibi okunurdu. İzin yoksa hiç çizilmesin, verisi de hiç çekilmesin.
    const moduller = WIDGET_MODULLERI[key];
    if (!moduller || moduller.length === 0) return true;
    return moduller.some((m) => IZIN_AKSIYONLARI.some((a) => hasPermission(m, a)));
  }, [kullanici, isYonetici, hasPermission]);

  // UYANIŞTA TAZELEME — telefonda sekme dondurulup geri dönüldüğünde.
  // Mobil tarayıcı arka plandaki sayfayı donduruyor; dönüşte eldeki veri bayat, hatta
  // donma anında yarıda kalmış olabiliyor. Sayfa yeniden GÖRÜNÜR olunca (2 dakikadan
  // uzun gizli kaldıysa) veriler yeniden çekilir. Kısa geçişlerde (bildirim, başka
  // uygulamaya bakıp dönme) boşuna yük olmasın diye eşik var.
  const [tazeleSayaci, setTazeleSayaci] = useState(0);
  const gizlenmeAniRef = useRef<number | null>(null);
  useEffect(() => {
    const TAZELE_ESIGI_MS = 2 * 60 * 1000;
    const onGorunurluk = () => {
      if (document.visibilityState === "hidden") { gizlenmeAniRef.current = Date.now(); return; }
      const t = gizlenmeAniRef.current;
      gizlenmeAniRef.current = null;
      if (t != null && Date.now() - t >= TAZELE_ESIGI_MS) setTazeleSayaci((n) => n + 1);
    };
    document.addEventListener("visibilitychange", onGorunurluk);
    return () => document.removeEventListener("visibilitychange", onGorunurluk);
  }, []);

  const loadAll = useCallback(async () => {
    void tazeleSayaci;   // uyanışta yeniden çekmek için bağımlılık
    setLoading(true);
    setKasaLoading(true);

    // YENİ STRATEJİ: Tüm sorgular bağımsız Promise olarak başlatılır.
    // Her sorgu kendi state'ini set eder. Sayfa kritik veriler gelir gelmez render olur.
    // Diğer widget'lar verisi gelene kadar boş/yükleniyor durumunda kalır.

    // KRİTİK BATCH (kasa widget) — sayfa açılışı bunu bekler
    const kasaVar = widgetGorunur("kasa_ozet");

    // Kullanıcı adları hem kasa hem şantiye defteri bölümünde lazım — bir kez istenir.
    // (State'e yazılıyor ama bu fonksiyonun kapanışı eski state'i gördüğü için
    //  değeri doğrudan bu sözden okumak gerekiyor.)
    const adlarPromise: Promise<Map<string, string>> = getKullaniciAdMap();

    // İSKELET YALNIZ KÜÇÜK İKİ SORGUYU BEKLER: kullanıcı adları + şantiyeler.
    // Eskiden 440 KB'lık kasa hareketleri sorgusu da bu bekleyişin içindeydi; telefonda
    // yavaş bağlantıda bütün sayfa onun yüzünden gri kutularda kalıyordu. Kasa verisi
    // ayrı yürüyor, o widget zaten kendi "Yükleniyor..." yazısını gösteriyor.
    const kritikPromise = (async () => {
      try {
        const [kAdlar, sant] = await Promise.all([
          adlarPromise,
          getAnaEkranSantiyeler().catch(() => []),
        ]);
        setKullaniciAdlari(kAdlar);
        setSantiyeler(sant as SantiyeBasic[]);
        return sant as SantiyeBasic[];
      } catch {
        return [] as SantiyeBasic[];
      }
    })();

    // KASA WIDGET'I — en ağır sorgu, sayfanın açılmasını bekletmez.
    // Kasa widget'ı kapalıysa hareketler hiç çekilmez.
    (async () => {
      if (!kasaVar) { setKasaLoading(false); return; }
      try {
        const [kasaErken, devirErken] = await Promise.all([
          getKasaHareketleriByRange(ayBaslangic, ayBitis).catch(() => [] as KasaHareketi[]),
          getKasaDevirBakiyeleri(oncekiAySonGun).catch(() => new Map<string, number>()),
        ]);
        setKasaData(kasaErken as KasaHareketi[]);
        setDevirBakiye(devirErken);
      } finally {
        setKasaLoading(false);
      }
    })();

    // BACKGROUND BATCH 1: Sigorta widget verileri (araclar, polisler, tanımlar, bakım)
    (async () => {
      try {
        // Sigorta ve bakım verileri yalnız ilgili widget açıkken çekilir.
        const sigortaVar = widgetGorunur("sigorta_muayene");
        const bakimVar = widgetGorunur("yaklasan_bakim");
        const bos = <T,>(): Promise<T[]> => Promise.resolve([] as T[]);
        const [arac, pol, tekGon, sfData, acData, bakimData, yakGun, kaskoGun, muayeneGun, sigTek, sigVaz] = await Promise.all([
          getAnaEkranAraclar().catch(() => []),                // araç adları başka widget'larda da lazım
          sigortaVar ? getAnaEkranPoliceler().catch(() => []) : bos(),
          sigortaVar ? getTeklifGonderimler().catch(() => []) : bos(),
          sigortaVar ? getDegerler("sigorta_firmasi").catch(() => []) : bos(),
          sigortaVar ? getDegerler("sigorta_acente").catch(() => []) : bos(),
          bakimVar ? getAracBakimlar().catch(() => []) : bos(),
          sigortaVar ? getDegerler("sigorta_yaklasir_gun").catch(() => []) : bos(),
          sigortaVar ? getDegerler("kasko_yaklasir_gun").catch(() => []) : bos(),
          sigortaVar ? getDegerler("muayene_yaklasir_gun").catch(() => []) : bos(),
          sigortaVar ? getAnaEkranAcikTeklifler().catch(() => []) : bos(),
          sigortaVar ? getSigortaVazgecler().catch(() => []) : bos(),
        ]);
        setAraclar(arac as AnaEkranArac[]);
        setPoliceler(pol as AnaEkranPolice[]);
        setTeklifGonderimler(tekGon as TeklifGonderim[]);
        setSigortaFirmalari(sfData as string[]);
        setSigortaAcenteler(acData as string[]);
        setAracBakimlar(bakimData as AracBakimWithArac[]);
        setSigortaTeklifler(sigTek as SigortaTeklif[]);
        setSigortaVazgecler(sigVaz as { arac_id: string; police_tipi: "kasko" | "trafik" }[]);
        const trafikGunVal = yakGun.length > 0 ? (parseInt(String(yakGun[0])) || 30) : 30;
        setYaklasirGun(trafikGunVal);
        setKaskoYaklasirGun(kaskoGun.length > 0 ? (parseInt(String(kaskoGun[0])) || trafikGunVal) : trafikGunVal);
        setMuayeneYaklasirGun(muayeneGun.length > 0 ? (parseInt(String(muayeneGun[0])) || trafikGunVal) : trafikGunVal);
      } catch { /* sessiz */ }
    })();

    // Yaklaşan bakım kutusu için tahmini gösterge — AYRI istek: batch 1'in sorgularını
    // beklemesin (oradaki tek yavaş sorgu bunu da geciktiriyordu).
    // Alınamazsa kutu eski davranışına (kart değerine) döner; hata konsola yazılır.
    (async () => {
      if (!widgetGorunur("yaklasan_bakim")) return;
      try {
        const y = await fetch("/api/arac/tahmini-gosterge");
        if (!y.ok) throw new Error(`sunucu ${y.status}`);
        setTahminiGosterge((await y.json()) as Record<string, TahminiGosterge>);
      } catch (e) {
        console.error("Tahmini gösterge alınamadı, yaklaşan bakım kart değerine göre hesaplanacak:", e);
      }
    })();

    // BACKGROUND BATCH 2: Yakıt + Evrak + Personel + Yi-ÜFE
    (async () => {
      try {
        const evrakVar = widgetGorunur("eksik_evrak");
        const yiufeVar = widgetGorunur("yiufe");
        // Yakıt alım/dağıtım sorguları buradan KALKTI: çekilen veri hiçbir yerde
        // okunmuyordu (depo widget'ı artık kendi özet sorgusunu kullanıyor).
        const [evrak, pers, yi] = await Promise.all([
          evrakVar ? getAnaEkranEvraklar().catch(() => []) : Promise.resolve([]),
          getAnaEkranPersoneller().catch(() => []),
          yiufeVar ? getAnaEkranYiUfe().catch(() => []) : Promise.resolve([]),
        ]);
        setGidenEvraklar(evrak as AnaEkranEvrak[]);
        setPersoneller(pers as AnaEkranPersonel[]);
        setYiUfeData(yi as YiUfe[]);
      } catch { /* sessiz */ }
    })();

    // BACKGROUND BATCH 3: Bordro takibi widget verileri + firma renkleri
    (async () => {
      // Bordro widget'ı kapalıysa sekiz sorgunun hiçbiri gerekmiyor.
      if (!widgetGorunur("bordro_ozet")) { setBordroLoading(false); return; }
      setBordroLoading(true);
      try {
        // NOT: getBordroPersoneller() buradan KALKTI — personel tablosunun tamamını ikinci kez
        // çekiyordu (ölçüm: 101 KB) ve sonucu hiçbir yerde okunmuyordu. Personel listesi zaten
        // BACKGROUND BATCH 2'de getPersoneller() ile geliyor.
        const [atamaData, manuelData, ucretData, iscilikData, ayliklarData, brutData, firmaData, sonHakData, dilekceData] = await Promise.all([
          getAnaEkranAtamalar().catch(() => [] as AnaEkranAtama[]),
          getAnaEkranManuelGunler().catch(() => [] as AnaEkranManuelGun[]),
          getGunlukUcretler().catch(() => [] as GunlukUcret[]),
          getAnaEkranIscilikTakibi().catch(() => [] as AnaEkranIscilik[]),
          getTumIscilikAyliklari().catch(() => [] as { iscilik_takibi_id: string; ait_oldugu_ay: string; yuklenici_tutar?: number | null; alt_yuklenici_tutar?: number | null }[]),
          getTumPersonelBrutUcretler().catch(() => [] as PersonelBrutUcret[]),
          // Firmalar bordro widget'ında renk + sıralama için.
          // getFirmalar() varsayılan olarak sira_no ASC döner.
          getFirmalar().catch(() => [] as FirmaBasic[]),
          // Tahmini fiyat farkı için son hakediş oranı.
          getSonHakedisMap().catch(() => new Map<string, { kesif: number; fark: number; tarih: string | null }>()),
          // Okunamazsa boş döner → hiçbir iş elenmez, uyarılar olduğu gibi görünür (güvenli taraf).
          getGeciciKabulDilekceleri(),
        ]);
        setBordroDilekceler(dilekceData);
        setBordroAtamalar(atamaData as AnaEkranAtama[]);
        setBordroManuelGunler(manuelData as AnaEkranManuelGun[]);
        setBordroGunlukUcretler(ucretData as GunlukUcret[]);
        setBordroIscilikTakibi(iscilikData as AnaEkranIscilik[]);
        setBordroAyliklar(ayliklarData as { iscilik_takibi_id: string; ait_oldugu_ay: string; yuklenici_tutar?: number | null; alt_yuklenici_tutar?: number | null }[]);
        setBordroBrutUcretler(brutData as PersonelBrutUcret[]);
        setFirmalar(firmaData as FirmaBasic[]);
        setBordroSonHakedis(sonHakData as Map<string, { kesif: number; fark: number; tarih: string | null }>);
      } catch { /* sessiz */ }
      finally {
        setBordroLoading(false);
      }
    })();

    try {
      const sant = await kritikPromise;

      // Sayfa render olabilir (kritik veriler hazır)
      setLoading(false);

      // Depo stoğu + son alımlar. Kümülatif stok için tüm zaman gerekiyor AMA satırlar değil:
      // toplamlar veritabanında alınır, liste de sorguda sıralanıp 50 ile sınırlanır.
      // Ölçüm: eskiden 7 istek / 2.731 satır, şimdi 2 istek / ~600 bayt + 50 satır.
      (async () => {
        if (!widgetGorunur("depo_yakit")) return;   // stok widget'ı kapalıysa gereksiz
        const kisitliSantiyeler = isYonetici ? null : (kullanici?.santiye_ids ?? []);
        const [ozet, sonlar] = await Promise.all([
          getYakitDepoOzet().catch((e) => { console.error("Depo stok özeti alınamadı:", e); return null; }),
          getSonYakitAlimlari(50, kisitliSantiyeler).catch((e) => { console.error("Son yakıt alımları alınamadı:", e); return null; }),
        ]);
        // Hata hâlinde eski veri ekranda kalır; boş listeyle "stok yok" gibi görünmesin.
        if (ozet) setDepoOzetVeri(ozet);
        if (sonlar) setSonAlimVeri(sonlar);
      })();

      // Şantiye defteri özetleri + son 5 gün detay (arka planda)
      // Widget kapalıysa iki ağır sorgu (defter + kayıtlar) hiç yapılmaz.
      if (!widgetGorunur("santiye_defteri")) return;
      try {
        const supabase = createClient();
        const santMapLocal = new Map<string, string>();
        for (const s of sant as SantiyeBasic[]) santMapLocal.set(s.id, s.is_adi);
        const kulMap = await adlarPromise;   // aynı sözden, ikinci istek yok

        // Kısıtlı kullanıcı sadece kendi atandığı şantiyelerin defterlerini görsün
        let defterQuery = supabase
          .from("santiye_defteri")
          .select("id, santiye_id, tarih, sayfa_no, hava_durumu, sicaklik")
          .order("tarih", { ascending: false })
          .limit(200);
        if (!isYonetici && kullanici?.santiye_ids && kullanici.santiye_ids.length > 0) {
          defterQuery = defterQuery.in("santiye_id", kullanici.santiye_ids);
        } else if (!isYonetici && (!kullanici?.santiye_ids || kullanici.santiye_ids.length === 0)) {
          // Kısıtlı kullanıcı ama hiçbir şantiyeye atanmamış → hiçbir defter görmesin
          defterQuery = defterQuery.eq("santiye_id", "00000000-0000-0000-0000-000000000000");
        }
        const { data } = await defterQuery;
        if (data) {
          // Özet
          const gruplar = new Map<string, DefterOzet>();
          for (const d of data as { santiye_id: string; tarih: string }[]) {
            if (!gruplar.has(d.santiye_id)) gruplar.set(d.santiye_id, { santiye_id: d.santiye_id, santiye_adi: santMapLocal.get(d.santiye_id) ?? "—", tarih: d.tarih, kayit_sayisi: 0 });
            gruplar.get(d.santiye_id)!.kayit_sayisi++;
          }
          setDefterOzetler(Array.from(gruplar.values()).sort((a, b) => b.tarih.localeCompare(a.tarih)));

          // Detay — şantiye bazlı son 5 gün
          type RawDefter = { id: string; santiye_id: string; tarih: string; sayfa_no: number; hava_durumu: string | null; sicaklik: string | null };
          const santiyeGruplu = new Map<string, RawDefter[]>();
          for (const d of data as RawDefter[]) {
            if (!santiyeGruplu.has(d.santiye_id)) santiyeGruplu.set(d.santiye_id, []);
            santiyeGruplu.get(d.santiye_id)!.push(d);
          }

          // Tüm defter ID'lerini topla ve tek sorguda kayıtları çek
          const tumDefterIds: string[] = [];
          for (const defterler of santiyeGruplu.values()) {
            for (const df of defterler.slice(0, 5)) tumDefterIds.push(df.id);
          }

          // Tek sorgu ile tüm kayıtları çek
          // Kısıtlı kullanıcı: sadece kendi yazdığı kayıtları görsün
          // Şantiye admini + Yönetici: tüm kullanıcıların kayıtlarını görür
          const kayitMap = new Map<string, { yazan_id: string; icerik: string }[]>();
          if (tumDefterIds.length > 0) {
            let kayitQuery = supabase
              .from("santiye_defteri_kayit")
              .select("defter_id, yazan_id, icerik, sira")
              .in("defter_id", tumDefterIds)
              .order("sira", { ascending: true });
            // Sadece "kısıtlı" kullanıcı için yazan filtresi (santiye admini için değil)
            const isShantiyeAdmin = kullanici?.rol === "santiye_admin";
            const sadeceKendiKayitlari = !isYonetici && !isShantiyeAdmin;
            if (sadeceKendiKayitlari && kullanici?.id) {
              kayitQuery = kayitQuery.eq("yazan_id", kullanici.id);
            }
            const { data: tumKayitlar } = await kayitQuery;
            if (tumKayitlar) {
              for (const k of tumKayitlar as { defter_id: string; yazan_id: string; icerik: string }[]) {
                if (!kayitMap.has(k.defter_id)) kayitMap.set(k.defter_id, []);
                const arr = kayitMap.get(k.defter_id)!;
                if (arr.length < 5) arr.push(k);
              }
            }
          }

          const detaylar: DefterDetay[] = [];
          for (const [sid, defterler] of santiyeGruplu) {
            const son5 = defterler.slice(0, 5);
            const gunler: DefterDetay["gunler"] = [];
            for (const df of son5) {
              const hava = [df.sicaklik, df.hava_durumu].filter(Boolean).join("/");
              gunler.push({
                tarih: df.tarih,
                hava,
                sayfaNo: df.sayfa_no ?? 0,
                kayitlar: (kayitMap.get(df.id) ?? []).map((k) => ({
                  yazan: kulMap.get(k.yazan_id) ?? "—",
                  icerik: k.icerik,
                })),
              });
            }
            detaylar.push({ santiye_id: sid, santiye_adi: santMapLocal.get(sid) ?? "—", gunler });
          }
          setDefterDetaylar(detaylar.sort((a, b) => a.santiye_adi.localeCompare(b.santiye_adi, "tr")));
        }
      } catch { /* sessiz */ }
      setDefterLoading(false);
    } catch (err) {
      console.error(err);
      setLoading(false);
      setDefterLoading(false);
    }
  }, [ayBitis, tumZamanBaslangic, isYonetici, kullanici, widgetGorunur, ayBaslangic, oncekiAySonGun, tazeleSayaci]);

  // YETKİ ÇÖZÜLMEDEN ÇEKME. loadAll'un kimliği kullanici/isYonetici/widgetGorunur'a bağlı;
  // profil gelince kimlik değişip BÜTÜN sorgular ikinci kez koşuyordu. Üstelik ilk tur
  // kullanici=null ile koştuğu için widget süzgeci yanlış (her şey "görünür") çalışıyor ve
  // sonucu zaten çöpe gidiyordu. Ölçümde ana sayfa trafiğinin ~yarısı bu boşa turdu.
  useEffect(() => { if (authLoading) return; loadAll(); }, [loadAll, authLoading]);

  // Personel map
  const persMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of personeller) m.set(p.id, p.ad_soyad);
    return m;
  }, [personeller]);
  const santMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of santiyeler) m.set(s.id, s.is_adi);
    return m;
  }, [santiyeler]);

  // Widget 1: Yi-ÜFE — son 4 ay (iki kart: son 2 ay + ondan önceki 2 ay)
  const yiUfeSon = useMemo(() => {
    const sorted = [...yiUfeData].sort((a, b) => b.yil !== a.yil ? b.yil - a.yil : b.ay - a.ay);
    return {
      son: sorted[0] ?? null,
      onceki: sorted[1] ?? null,
      oncekiOncesi: sorted[2] ?? null,
      ucOncesi: sorted[3] ?? null,
    };
  }, [yiUfeData]);

  // Widget 2: Kasa kullanıcı özeti — devir bakiyesi (önceki ay sonu) + bu ay hareketleri
  //  - Yönetici: herkesi görür
  //  - Şantiye admini: izinli şantiyelerindeki hareketlerin yapan kullanıcılarını görür
  //  - Tam kısıtlı: sadece kendi kayıtlarını görür
  const kasaOzet = useMemo(() => {
    // İzinli şantiye seti (sadece şantiye admini için)
    const izinliSantiyeler = isShantiyeAdmin && kullanici?.santiye_ids
      ? new Set(kullanici.santiye_ids)
      : null;
    const sadeceKendiKayitlari = !isYonetici && !isShantiyeAdmin;

    // ══ RAKAM HERKESTE AYNI, KİMİN GÖRÜNECEĞİ AYRI SORU ══
    // Eskiden şantiye admininde hem bu ay hareketleri izinli şantiyelerle
    // süzülüyor hem de devir sıfır alınıyordu. Sonuç: aynı kişi için ekranda
    // iki farklı rakam (10.11.2026: Erkan YİĞİT yöneticide 30.000, şantiye
    // yöneticisinde 22.356) ve ekranda bunu söyleyen hiçbir şey yok.
    //
    // Kasa bakiyesi KİŞİYE aittir, şantiyeye değil: kişi bir şantiyede avans
    // alıp başka şantiyede harcayabiliyor. Şantiyeye bölünmüş rakam bakiye
    // değil, yarım bir toplam — ve hangi yarım olduğu ekrandan anlaşılmıyor.
    // Artık TOPLAM herkese aynı; şantiye izni yalnız LİSTEDE KİMİN ÇIKACAĞINI
    // belirliyor (ayrıntıya kasa defterinden bakılıyor, orada izin sürüyor).
    const aylik = kasaData.filter((h) => h.tarih >= ayBaslangic && h.tarih <= ayBitis);
    const map = new Map<string, { gelir: number; giderNakit: number; giderKart: number }>();
    const izinliPersonelIds = new Set<string>();  // Şantiye admin için hangi kullanıcılar görünsün
    for (const h of aylik) {
      if (!kullaniciAdlari.has(h.personel_id)) continue;
      // Tam kısıtlı kullanıcı sadece kendi kayıtlarını görsün
      if (sadeceKendiKayitlari && kullanici && h.personel_id !== kullanici.id) continue;
      // Şantiye admini: kendi şantiyesinde işlem yapmış kişiyi listede görür.
      // (Rakam süzülmüyor — yalnız kimin satırının çıkacağı buradan belirleniyor.)
      if (!izinliSantiyeler || izinliSantiyeler.has(h.santiye_id)) izinliPersonelIds.add(h.personel_id);
      if (!map.has(h.personel_id)) map.set(h.personel_id, { gelir: 0, giderNakit: 0, giderKart: 0 });
      const e = map.get(h.personel_id)!;
      if (h.tip === "gelir") e.gelir += h.tutar;
      else if (h.odeme_yontemi === "nakit") e.giderNakit += h.tutar;
      else e.giderKart += h.tutar;
    }

    // Hem bu ay işlemi olan hem de devirden bakiyesi olan kullanıcıları dahil et
    const tumIds = new Set<string>([...map.keys(), ...devirBakiye.keys()].filter((id) => {
      if (!kullaniciAdlari.has(id)) return false;
      // Tam kısıtlı kullanıcı sadece kendini görsün
      if (sadeceKendiKayitlari && kullanici && id !== kullanici.id) return false;
      // Şantiye admini: sadece izinli şantiyelerinde işlem yapmış kullanıcılar görünsün
      // (devirden gelen ama bu izinli şantiyelerde işlem yapmamış kullanıcıları gizle)
      if (izinliSantiyeler && !izinliPersonelIds.has(id)) return false;
      return true;
    }));
    return Array.from(tumIds).map((pid) => {
      const v = map.get(pid) ?? { gelir: 0, giderNakit: 0, giderKart: 0 };
      // DEVİR HERKESE DAHİL — şantiye yöneticisine de (yukarıdaki nota bakın).
      const devir = devirBakiye.get(pid) ?? 0;
      // Bakiye = devir (önceki ay sonu) + bu ay nakit gelir - bu ay nakit gider
      const nakitBakiye = devir + v.gelir - v.giderNakit;
      return {
        personelId: pid,
        personel: kullaniciAdlari.get(pid) ?? "—",
        nakitBakiye,
        nakitHarcama: v.giderNakit,
        kartHarcama: v.giderKart,
      };
    })
    .filter((r) => r.nakitBakiye !== 0 || r.nakitHarcama !== 0 || r.kartHarcama !== 0)
    .sort((a, b) => a.personel.localeCompare(b.personel, "tr"));
  }, [kasaData, devirBakiye, ayBaslangic, ayBitis, kullaniciAdlari, isYonetici, isShantiyeAdmin, kullanici]);

  // Widget 3: Yaklaşan sigorta/muayene + acente bilgisi
  const yaklasanlar = useMemo(() => {
    const result: { aracId: string; plaka: string; tip: string; field: string; bitis: string; kalanGun: number; acente: string; firmaId: string | null; ruhsatUrl: string | null; ruhsatSeriNo: string | null; randevu: string | null; sehir: string | null; teklifIstendi: boolean; teklifGeldi: number }[] = [];
    const bugunMs = new Date().setHours(0,0,0,0);
    // Araç bazlı en güncel poliçe (bitiş tarihi en ileri olan) — acente + tarih
    const policeMap = new Map<string, { kasko: { bitis: string; acente: string } | null; trafik: { bitis: string; acente: string } | null }>();
    for (const p of policeler) {
      if (!policeMap.has(p.arac_id)) policeMap.set(p.arac_id, { kasko: null, trafik: null });
      const entry = policeMap.get(p.arac_id)!;
      if (p.police_tipi === "kasko") {
        if (!entry.kasko || (p.bitis_tarihi ?? "") > (entry.kasko.bitis ?? "")) {
          entry.kasko = { bitis: p.bitis_tarihi ?? "", acente: p.acente ?? "" };
        }
      }
      if (p.police_tipi === "trafik") {
        if (!entry.trafik || (p.bitis_tarihi ?? "") > (entry.trafik.bitis ?? "")) {
          entry.trafik = { bitis: p.bitis_tarihi ?? "", acente: p.acente ?? "" };
        }
      }
    }
    // Kısıtlı/şantiye admin: sadece izinli şantiyelerdeki araçlar görünür.
    // santiyesiz_veri_gor=true → şantiye atanmamış (NULL) araçlar da görünür.
    const izinliSantiyeler = !isYonetici && kullanici?.santiye_ids
      ? new Set(kullanici.santiye_ids)
      : null;
    const santiyesizDahil = !!kullanici?.santiyesiz_veri_gor;
    // Sigorta takibinden vazgeçilen araç+tip'ler (dashboard'dan gizle) — "aracId|kasko"/"aracId|trafik"
    const vazgecSet = new Set(sigortaVazgecler.map((v) => `${v.arac_id}|${v.police_tipi}`));
    // Muayene randevusunda şehir ön seçimi için: aracın çalıştığı şantiyenin ili.
    // Bilinmiyorsa boş gider, eklenti de şehre dokunmaz (yanlış il seçmektense boş kalsın).
    const santiyeIlMap = new Map(santiyeler.map((k) => [k.id, k.il ?? null]));

    // TEKLİF İSTEĞİ ESKİRSE BEKLEYEN SAYILMAZ.
    // teklif_gonderim kayıtları poliçe girilene kadar duruyor; poliçe başka yoldan
    // girildiyse hiç silinmiyor. Nisan'da istenmiş bir teklif Eylül'de hâlâ "bekliyor"
    // görünüyordu ve ana sayfaya ilgisiz araçlar doluyordu. Acenteye tekrar sorulabilir
    // hâle gelen bir istek (TEKLIF_BEKLEME_GUN dolmuş) artık bekleyen değildir.
    const istekGecerli = (aracId: string, tipKey: "kasko" | "trafik") => {
      const sonIso = teklifGonderimler
        .filter((g) => g.arac_id === aracId && g.police_tipi === tipKey)
        .map((g) => g.created_at)
        .sort()
        .pop();
      if (!sonIso) return false;
      const gun = (bugunMs - new Date(sonIso).getTime()) / 86400000;
      return gun <= TEKLIF_BEKLEME_GUN;
    };
    // Poliçeye bağlanmamış teklif = güncel dönemin cevabı. Kaç acente cevap vermiş?
    const cevapSayisi = (aracId: string, tipKey: "kasko" | "trafik") => new Set(
      sigortaTeklifler
        .filter((t) => t.arac_id === aracId && t.police_tipi === tipKey && !t.police_id)
        .map((t) => t.acente_adi),
    ).size;
    for (const a of araclar) {
      if (a.tip !== "ozmal") continue;
      if (a.durum === "trafikten_cekildi") continue;
      // Atanmamış şantiyelerle alakalı araçları gizle
      if (izinliSantiyeler) {
        if (!a.santiye_id) {
          if (!santiyesizDahil) continue;
        } else if (!izinliSantiyeler.has(a.santiye_id)) {
          continue;
        }
      }
      const pc = policeMap.get(a.id);
      // Trafik/Kasko: sadece poliçeden gelen bitiş tarihi (araç alanına fallback YOK — stale data'yı gösterme)
      const trafikBitis = pc?.trafik?.bitis || null;
      const kaskoBitis = pc?.kasko?.bitis || null;
      const fields: [string, string, string | null, string][] = [
        ["Trafik Sigorta", "trafik_sigorta_bitis", trafikBitis, pc?.trafik?.acente ?? ""],
        ["Kasko", "kasko_bitis", kaskoBitis, pc?.kasko?.acente ?? ""],
        ["Muayene", "muayene_bitis", a.muayene_bitis, ""],
        ["Taşıt Kartı", "tasit_karti_bitis", a.tasit_karti_bitis, ""],
      ];
      for (const [tip, field, tarih, acente] of fields) {
        if (!tarih) {
          // POLİÇESİ HİÇ OLMAYAN ARAÇ (yeni alınmış): satır bitiş tarihinden doğduğu için
          // listede hiç görünmüyordu. Teklif istenmişse ya da teklif geldiyse yine göster —
          // yoksa süreç başlatılmış ama kimse göremiyor.
          const vt = field === "kasko_bitis" ? "kasko" : field === "trafik_sigorta_bitis" ? "trafik" : null;
          if (!vt || vazgecSet.has(`${a.id}|${vt}`)) continue;
          const istendi = istekGecerli(a.id, vt);
          const geldi = cevapSayisi(a.id, vt);
          if (!istendi && geldi === 0) continue;
          result.push({
            aracId: a.id, plaka: a.plaka, tip, field, bitis: "", kalanGun: 9999,
            acente, firmaId: a.firma_id, ruhsatUrl: a.ruhsat_url,
            ruhsatSeriNo: a.ruhsat_seri_no ?? null, randevu: a.muayene_randevu ?? null,
            sehir: a.santiye_id ? santiyeIlMap.get(a.santiye_id) ?? null : null,
            teklifIstendi: istendi, teklifGeldi: geldi,
          });
          continue;
        }
        // Kasko/trafik takibinden vazgeçildiyse o satırı dashboard'da gösterme.
        const vazgecTip = field === "kasko_bitis" ? "kasko" : field === "trafik_sigorta_bitis" ? "trafik" : null;
        if (vazgecTip && vazgecSet.has(`${a.id}|${vazgecTip}`)) continue;
        const kalan = Math.ceil((new Date(tarih + "T00:00:00").getTime() - bugunMs) / 86400000);
        // Kasko ve muayene AYRI eşik kullanır; taşıt kartı trafik eşiğinde kalır.
        const esik = field === "kasko_bitis" ? kaskoYaklasirGun : field === "muayene_bitis" ? muayeneYaklasirGun : yaklasirGun;
        // TEKLİF SÜRECİ OLAN ARAÇ, bitişine çok olsa da burada görünür.
        // Araç Listesi'nden teklif istendiğinde ve cevaplar mailden geldiğinde, araç henüz
        // "yaklaşan" sayılmıyorsa gelen teklifler hiçbir yerde görünmüyordu — ana sayfaya
        // bakan kişi teklif geldiğinden habersiz kalıyordu.
        const teklifIstendi = vazgecTip != null && istekGecerli(a.id, vazgecTip);
        const teklifGeldi = vazgecTip == null ? 0 : cevapSayisi(a.id, vazgecTip);
        if (kalan <= esik || teklifIstendi || teklifGeldi > 0) {
          result.push({
            aracId: a.id, plaka: a.plaka, tip, field, bitis: tarih, kalanGun: kalan, acente,
            firmaId: a.firma_id, ruhsatUrl: a.ruhsat_url,
            ruhsatSeriNo: a.ruhsat_seri_no ?? null, randevu: a.muayene_randevu ?? null,
            sehir: a.santiye_id ? santiyeIlMap.get(a.santiye_id) ?? null : null,
            teklifIstendi, teklifGeldi,
          });
        }
      }
    }
    // Sıra aciliyete göre; ama teklif süreci olan satırlar 15'lik kesmeye takılıp
    // düşmesin — onlar zaten bakılması gereken kayıtlar.
    const sirali = result.sort((a, b) => a.kalanGun - b.kalanGun);
    const ilk = sirali.slice(0, 15);
    const teklifliler = sirali.slice(15).filter((r) => r.teklifIstendi || r.teklifGeldi > 0);
    return [...ilk, ...teklifliler];
  }, [araclar, policeler, santiyeler, yaklasirGun, kaskoYaklasirGun, muayeneYaklasirGun, sigortaVazgecler, isYonetici, kullanici, teklifGonderimler, sigortaTeklifler]);

  // KIRMIZI ŞERİT — sayfanın en üstü. İki grup birden:
  //   • SON GÜN: bugün ya da yarın bitecek olanlar (kalanGun 0 veya 1) — hâlâ önlem alınabilir.
  //   • SÜRESİ GEÇMİŞ: kalanGun < 0 — araç trafiğe çıkamaz.
  // Eskiden yalnız süresi geçmişler vardı; uyarı ancak iş işten geçtikten sonra çıkıyordu.
  // yaklasanlar 15 kayıtla sınırlı ama kalanGun'a göre sıralı olduğundan bu iki grup her
  // zaman listenin başında yer alır.
  const suresiGecmisler = useMemo(
    () => yaklasanlar.filter((y) => y.kalanGun < 0),
    [yaklasanlar],
  );
  const sonGunKalanlar = useMemo(
    () => yaklasanlar.filter((y) => y.kalanGun >= 0 && y.kalanGun <= 1),
    [yaklasanlar],
  );
  // DENEME: Icra ve odeme emri kartlari kendi verilerini kendileri cekiyor. Akis
  // listesinin o isleri de gosterebilmesi icin kartlar buldukları satirlari yukari
  // bildiriyor (onAkis — istege bagli prop; canli Dashboard gecmiyor, kartlarin
  // davranisi degismiyor). IKINCI SORGU ACILMADI: ayni veri iki yerde gosteriliyor.
  const [icraAkis, setIcraAkis] = useState<AkisDisKayit[]>([]);
  const [odemeAkis, setOdemeAkis] = useState<AkisDisKayit[]>([]);
  // Kart bolgeleri varsayilan KAPALI: akis zaten "neye bakmaliyim" sorusunu
  // cevapliyor, kartlar istenince aciliyor. Tercih tarayicida saklanir — bu bir
  // gorunum tercihi, kisiye ait bir kayit degil (isaretler sunucuda, bkz. akis).
  const [sureliAcik, setSureliAcik] = useState(false);
  const [bilgiAcik, setBilgiAcik] = useState(false);

  const seritKayitlari = useMemo(
    () => [...sonGunKalanlar, ...suresiGecmisler],   // önce "süresi dolmak üzere", sonra "süresi geçmiş"
    [sonGunKalanlar, suresiGecmisler],
  );
  // Ne yapılacağı TÜRE göre değişir. Eskiden hepsine "poliçe girebilir veya teklif
  // isteyebilirsiniz" yazıyordu; muayenede poliçe de teklif de yok, araç muayene
  // istasyonuna götürülür. Yanlış yönlendirme oluyordu.
  const seritSigortaVar = useMemo(
    () => seritKayitlari.some((y) => y.tip === "Trafik Sigorta" || y.tip === "Kasko"),
    [seritKayitlari],
  );
  const seritMuayeneVar = useMemo(
    () => seritKayitlari.some((y) => y.tip === "Muayene"),
    [seritKayitlari],
  );
  // Şerit başlığı NE bittiğini yazsın: "sigorta / muayene" gibi genel ifade yerine
  // "1 Kasko, 2 Trafik Sigorta". Çok olan tür başta.
  const tipOzeti = (liste: { tip: string }[]) => {
    const m = new Map<string, number>();
    for (const y of liste) m.set(y.tip, (m.get(y.tip) ?? 0) + 1);
    return [...m.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "tr"))
      .map(([tip, adet]) => `${adet} ${tip}`)
      .join(", ");
  };

  // Widget: Yaklaşan araç bakımları (her araç için en son bakım — tamirat hariç)
  const yaklasanBakimlar = useMemo(() => {
    // Kısıtlı/şantiye admin: sadece izinli şantiyelerdeki araçların bakımları.
    // santiyesiz_veri_gor=true → şantiye atanmamış (NULL) araçların bakımları da görünür.
    const izinliSantiyeler = !isYonetici && kullanici?.santiye_ids
      ? new Set(kullanici.santiye_ids)
      : null;
    const santiyesizDahil = !!kullanici?.santiyesiz_veri_gor;
    const aracSantiyeMap = new Map<string, string | null>();
    for (const a of araclar) aracSantiyeMap.set(a.id, a.santiye_id);

    const sonBakim = new Map<string, AracBakimWithArac>();
    for (const b of aracBakimlar) {
      if ((b.tip ?? "bakim") !== "bakim") continue;
      // Şantiye filtresi
      if (izinliSantiyeler) {
        const sid = aracSantiyeMap.get(b.arac_id);
        if (!sid) {
          if (!santiyesizDahil) continue;
        } else if (!izinliSantiyeler.has(sid)) {
          continue;
        }
      }
      const mevcut = sonBakim.get(b.arac_id);
      if (!mevcut || b.bakim_tarihi > mevcut.bakim_tarihi) sonBakim.set(b.arac_id, b);
    }
    const bugunMs = new Date().setHours(0,0,0,0);
    const bugunStr = bugunTR();
    const liste: (AracBakimWithArac & { kalanGun?: number; kmFark?: number; aracYakin?: boolean })[] = [];
    for (const b of sonBakim.values()) {
      // Elle girilen gösterge donmuş olabilir; Araç Listesi ve bakım bildirimiyle AYNI
      // tahmini değer kullanılır (lib/arac/tahmini-gosterge) — üç yerde üç ayrı sayı olmasın.
      const tahmin = tahminiGosterge[b.arac_id];
      const guncelKm = tahmin ? tahmin.tahmini : b.araclar?.guncel_gosterge ?? null;
      let kmFark: number | undefined;
      let kalanGun: number | undefined;
      if (b.sonraki_bakim_km != null && guncelKm != null) kmFark = b.sonraki_bakim_km - guncelKm;
      if (b.sonraki_bakim_tarihi) {
        kalanGun = Math.ceil((new Date(b.sonraki_bakim_tarihi + "T00:00:00").getTime() - bugunMs) / 86400000);
      }
      // ERTELENMİŞ BAKIM BU KUTUYA GİRMEZ: sezon dışı parka çekilen makine aylarca burada
      // durup gerçekten bakım bekleyenleri gölgeliyordu. Erteleme süresi dolduğunda ya da
      // araç yeniden çalışmaya başladığında kendiliğinden geri gelir
      // (lib/arac/bakim-erteleme). Araç Bakım > Araç Listesi'nde yine kırmızı görünür.
      if (ertelemeAktif(b, {
        saatMi: b.araclar?.sayac_tipi === "saat",
        gosterge: guncelKm,
        bugun: bugunStr,
      })) continue;
      const yaklasikEsik = b.araclar?.sayac_tipi === "saat" ? 50 : 500; // saat→50, km→500
      const kmYaklasti = kmFark != null && kmFark <= yaklasikEsik;
      const tarihYaklasti = kalanGun != null && kalanGun <= 30;
      if (kmYaklasti || tarihYaklasti) liste.push({ ...b, kalanGun, kmFark });
    }
    return liste.sort((x, y) => {
      const xKey = Math.min(x.kalanGun ?? 1e9, x.kmFark ?? 1e9);
      const yKey = Math.min(y.kalanGun ?? 1e9, y.kmFark ?? 1e9);
      return xKey - yKey;
    });
  }, [aracBakimlar, araclar, isYonetici, kullanici, tahminiGosterge]);

  // Widget 4: Depo yakıt durumu — depo kapasitesi olan tüm şantiyeler
  // TÜM ZAMAN verileri kullanılır (son 30 gün değil) + virman hareketleri dahil edilir
  const depoOzet = useMemo(() => {
    // Toplamlar veritabanından hazır gelir (sql/yakit_depo_ozet.sql); burada yalnız haritalanır.
    const alimMap = new Map<string, number>();
    const dagitimMap = new Map<string, number>();
    const gelenVirmanMap = new Map<string, number>();
    const gidenVirmanMap = new Map<string, number>();
    for (const o of depoOzetVeri) {
      alimMap.set(o.santiye_id, o.alim);
      dagitimMap.set(o.santiye_id, o.dagitim);
      gelenVirmanMap.set(o.santiye_id, o.gelen_virman);
      gidenVirmanMap.set(o.santiye_id, o.giden_virman);
    }
    const result: { santiyeId: string; santiye: string; alim: number; dagitim: number; stok: number; depoKapasitesi: number }[] = [];
    // Şantiye id → depo kapasitesi haritası
    const depoKapMap = new Map<string, number>();
    for (const s of santiyeler) depoKapMap.set(s.id, s.depo_kapasitesi ?? 0);
    // Depo kapasitesi olan tüm şantiyeleri dahil et (alım olmasa bile)
    const depoluSantiyeler = new Set<string>();
    for (const s of santiyeler) {
      if ((s.depo_kapasitesi ?? 0) > 0) depoluSantiyeler.add(s.id);
    }
    // Hem depolu hem hareketi olan tüm şantiyeler
    let tumIds = new Set<string>([
      ...depoluSantiyeler,
      ...alimMap.keys(),
      ...dagitimMap.keys(),
      ...gelenVirmanMap.keys(),
      ...gidenVirmanMap.keys(),
    ]);
    if (kullanici && !isYonetici) {
      const izinli = new Set(kullanici.santiye_ids ?? []);
      tumIds = new Set([...tumIds].filter((id) => izinli.has(id)));
    }
    for (const sid of tumIds) {
      const depoKap = depoKapMap.get(sid) ?? 0;
      // Depo kapalı (kapasite 0) ise dashboard widget'ta gösterme.
      // Geçmiş veriler korunur — yakıt sayfasındaki ana filtreden tarihsel inceleme yapılır.
      if (depoKap === 0) continue;
      const alim = alimMap.get(sid) ?? 0;
      const dagitim = dagitimMap.get(sid) ?? 0;
      const gelen = gelenVirmanMap.get(sid) ?? 0;
      const giden = gidenVirmanMap.get(sid) ?? 0;
      // Stok = alım + gelen virman - giden virman - dağıtım
      const stok = alim + gelen - giden - dagitim;
      result.push({
        santiyeId: sid,
        santiye: santMap.get(sid) ?? "—",
        alim, dagitim, stok,
        depoKapasitesi: depoKap,
      });
    }
    return result.sort((a, b) => a.santiye.localeCompare(b.santiye, "tr"));
  }, [depoOzetVeri, santMap, santiyeler, kullanici, isYonetici]);

  // Widget 5: Son yakıt alımları — tüm zaman içinde en yeni 50 kayıt
  // (kullanıcı 4'erli paginating ile gezecek)
  // Kısıtlı kullanıcı: sadece kendi atandığı şantiyelerin alımları görünür
  // Süzgeç, sıralama ve 50 sınırı SORGUDA uygulanıyor (getSonYakitAlimlari); burada
  // yalnız güvenlik ağı olarak yetki süzgeci tekrarlanır — veri taze gelmezse bile
  // kısıtlı kullanıcıya başka şantiyenin kaydı sızmasın.
  const sonAlimlar = useMemo(() => {
    if (isYonetici) return sonAlimVeri;
    const izinli = new Set(kullanici?.santiye_ids ?? []);
    return sonAlimVeri.filter((a) => izinli.has(a.santiye_id));
  }, [sonAlimVeri, isYonetici, kullanici]);
  // Görünen kayıt sayısı — varsayılan 4, "v" tuşuyla 4'er artar
  const [sonAlimGoster, setSonAlimGoster] = useState(4);

  // Widget 6: Eksik evrak numaraları
  const eksikEvraklar = useMemo(() => {
    let kaynak = gidenEvraklar;
    // Tam kısıtlı kullanıcı: sadece kendi oluşturduğu evraklardaki eksik numaralar görünür
    if (!isYonetici && !isShantiyeAdmin && kullanici?.id) {
      kaynak = gidenEvraklar.filter((e) => e.olusturan_id === kullanici.id);
    }
    // Şantiye admin/kısıtlı: SADECE atandığı şantiyelerin evrakları.
    // Şantiyesiz (NULL) evraklar dahil DEĞİL — kullanıcının görmemesi gerek.
    if (!isYonetici) {
      const izinli = kullanici?.santiye_ids ? new Set(kullanici.santiye_ids) : new Set<string>();
      kaynak = kaynak.filter((e) => e.santiye_id && izinli.has(e.santiye_id));
    }
    return kaynak.filter((e) => !e.evrak_kayit_no || e.evrak_kayit_no.trim() === "").slice(0, 15);
  }, [gidenEvraklar, isYonetici, isShantiyeAdmin, kullanici]);

  // Widget: Bordro Takibi — BordroTakibi sayfasıyla AYNI hesap mantığı (birebir)
  // - Yatması gereken: (sözleşme + keşif + ff) × oran / 100 (aynı şantiye birden fazla kayıt → topla)
  // - Tahmini bordro: son ödenen prim ayından (sonAy) sonra her ay için
  //   • Manuel gün varsa onu kullanır, yoksa atama tarihlerinden gerçek günü hesaplar
  //   • Personel brüt ücreti varsa onu kullanır, yoksa yıl bazlı default ücret
  const bordroOzet = useMemo(() => {
    if (bordroLoading) return null;

    // Kısıtlı/şantiye admin: sadece izinli şantiyelerin bordro bilgileri görünür
    const izinliSantiyeler = !isYonetici && kullanici?.santiye_ids
      ? new Set(kullanici.santiye_ids)
      : null;

    const buYil = bugun.getFullYear();
    const buAy = bugun.getMonth() + 1;
    const buYilAyNum = buYil * 100 + buAy;

    const personelUcret = (personelId: string, ayStr: string, yil: number): number => {
      const brut = brutUcretForAy(bordroBrutUcretler, personelId, ayStr);
      if (brut > 0) return brut;
      return bordroGunlukUcretler.find((u) => u.yil === yil)?.ucret ?? 0;
    };

    // iscilik_takibi_id → en son ait_oldugu_ay
    const sonAyByTakibi = new Map<string, string>();
    for (const ay of bordroAyliklar) {
      const mevcut = sonAyByTakibi.get(ay.iscilik_takibi_id);
      if (!mevcut || ayYilNum(ay.ait_oldugu_ay) > ayYilNum(mevcut)) {
        sonAyByTakibi.set(ay.iscilik_takibi_id, ay.ait_oldugu_ay);
      }
    }

    // primInfo: aynı şantiyenin birden fazla iscilik_takibi kaydı toplanır
    type PrimInfo = {
      yatmasiGereken: number;        // tahmini fiyat farkı DÂHİL
      yatmasiGerekenTahminsiz: number;
      tahminiFF: number;
      yatan: number;
      sonAyNum: number;
      sonAy: string | null;
      sozlesmeBedeli: number;
      iscilikOrani: number;
      kesifVeFiyatFarki: number;
    };
    const primInfo = new Map<string, PrimInfo>();
    for (const r of bordroIscilikTakibi) {
      const sant = r.santiyeler;
      const bitmis = !!(sant && (
        sant.gecici_kabul_tarihi || sant.kesin_kabul_tarihi ||
        sant.tasfiye_tarihi || sant.devir_tarihi
      ));
      if (bitmis || !r.santiye_id) continue;
      // Atanmamış şantiyeleri gizle (kısıtlı/şantiye admin için)
      if (izinliSantiyeler && !izinliSantiyeler.has(r.santiye_id)) continue;

      const bedel = sant?.sozlesme_bedeli ?? 0;
      const kesif = r.kesif_artisi ?? 0;
      const ff = r.fiyat_farki ?? 0;
      const oran = sant?.asgari_iscilik_orani ?? 0;
      // Kalan keşfin alacağı TAHMİNİ fiyat farkı — İşçilik Takibi'ndeki formülün aynısı,
      // iki ekran aynı rakamı göstersin diye:
      //   kalan keşif = (sözleşme + keşif artışı) − tamamlanan keşif
      //   tahmini FF  = kalan keşif × (son hakediş fiyat farkı ÷ son hakediş bedeli)
      const gerceklesen = sant?.sozlesme_fiyatlariyla_gerceklesen ?? 0;
      const sh = bordroSonHakedis.get(r.santiye_id);
      const kalanKesif = bedel + kesif - gerceklesen;
      const tahminiFF = sh && sh.kesif > 0 && sh.fark > 0 && kalanKesif > 0
        ? kalanKesif * (sh.fark / sh.kesif)
        : 0;
      const yatacak = (bedel + kesif + ff + tahminiFF) * oran / 100;
      // Tahminsiz karşılığı AYNI döngüde hesaplanır: aynı şantiyenin farklı oranlı birden
      // fazla takibi kaydı olabiliyor, toplamdan geri hesaplamak birebir tutmazdı.
      const yatacakTahminsiz = (bedel + kesif + ff) * oran / 100;
      const yatan = r.yatan_prim ?? 0;
      const sonAy = sonAyByTakibi.get(r.id) ?? null;
      const sonAyN = sonAy ? ayYilNum(sonAy) : 0;

      const mevcut = primInfo.get(r.santiye_id);
      if (mevcut) {
        mevcut.yatmasiGereken += yatacak;
        mevcut.yatmasiGerekenTahminsiz += yatacakTahminsiz;
        mevcut.tahminiFF += tahminiFF;
        mevcut.yatan += yatan;
        mevcut.kesifVeFiyatFarki += kesif + ff;
        if (sonAyN > mevcut.sonAyNum) {
          mevcut.sonAyNum = sonAyN;
          mevcut.sonAy = sonAy;
        }
      } else {
        primInfo.set(r.santiye_id, {
          yatmasiGereken: yatacak,
          yatmasiGerekenTahminsiz: yatacakTahminsiz,
          tahminiFF,
          yatan,
          sonAyNum: sonAyN,
          sonAy,
          sozlesmeBedeli: bedel,
          iscilikOrani: oran,
          kesifVeFiyatFarki: kesif + ff,
        });
      }
    }

    // Şantiye bazlı bordro tahmini — hesap lib/bordro/tahmini-bordro.ts'de TEK tanım.
    // Giden evrak kaydedilirken çıkan "prim eksik" uyarısı da aynı fonksiyonu çağırıyor;
    // iki ekranın farklı rakam göstermesi böyle imkânsız.
    function bordroTahmini(santiyeId: string): { toplam: number; buAy: number; onceki: number } {
      return tahminiBordroHesapla({
        santiyeId,
        sonAyNum: primInfo.get(santiyeId)?.sonAyNum ?? 0,
        buYilAyNum,
        manuelGunler: bordroManuelGunler,
        atamalar: bordroAtamalar,
        ucret: personelUcret,
      });
    }

    // Bu ay aktif kişi sayısı + atama günleri (sadece bilgi sütunu için)
    const buAyStr = `${buYil}-${String(buAy).padStart(2, "0")}`;
    const buAyBaslangic = `${buAyStr}-01`;
    const buAySonGun = new Date(buYil, buAy, 0).getDate();
    const buAyBitis = `${buAyStr}-${String(buAySonGun).padStart(2, "0")}`;
    const today = yerelBugun();
    const aktifSanal = today >= buAyBaslangic && today <= buAyBitis ? today : buAyBitis;

    const buAyGunMap = new Map<string, Map<string, number>>();
    const buAyPersonelKumeleri = new Map<string, Set<string>>();
    for (const at of bordroAtamalar) {
      // Atanmamış şantiyeleri gizle
      if (izinliSantiyeler && !izinliSantiyeler.has(at.santiye_id)) continue;
      const bH = at.bitis_tarihi ?? aktifSanal;
      if (at.baslangic_tarihi > buAyBitis) continue;
      if (bH < buAyBaslangic) continue;
      const cb = at.baslangic_tarihi > buAyBaslangic ? at.baslangic_tarihi : buAyBaslangic;
      const cbt = bH < buAyBitis ? bH : buAyBitis;
      const ta = new Date(cb + "T00:00:00").getTime();
      const tb = new Date(cbt + "T00:00:00").getTime();
      const gun = Math.max(0, Math.round((tb - ta) / 86400000) + 1);
      if (gun <= 0) continue;
      if (!buAyGunMap.has(at.santiye_id)) buAyGunMap.set(at.santiye_id, new Map());
      const inner = buAyGunMap.get(at.santiye_id)!;
      inner.set(at.personel_id, (inner.get(at.personel_id) ?? 0) + gun);
      if (!buAyPersonelKumeleri.has(at.santiye_id)) buAyPersonelKumeleri.set(at.santiye_id, new Set());
      buAyPersonelKumeleri.get(at.santiye_id)!.add(at.personel_id);
    }
    for (const m of bordroManuelGunler) {
      if (m.ay !== buAyStr) continue;
      if (m.gun <= 0) continue;
      // Atanmamış şantiyeleri gizle
      if (izinliSantiyeler && !izinliSantiyeler.has(m.santiye_id)) continue;
      if (!buAyGunMap.has(m.santiye_id)) buAyGunMap.set(m.santiye_id, new Map());
      buAyGunMap.get(m.santiye_id)!.set(m.personel_id, m.gun);
      if (!buAyPersonelKumeleri.has(m.santiye_id)) buAyPersonelKumeleri.set(m.santiye_id, new Set());
      buAyPersonelKumeleri.get(m.santiye_id)!.add(m.personel_id);
    }

    function buAyGun(santiyeId: string): number {
      const personelGun = buAyGunMap.get(santiyeId);
      if (!personelGun) return 0;
      let toplam = 0;
      for (const [, gun] of personelGun) toplam += gun;
      return toplam;
    }

    // Firma renk + sıra map'leri (İşçilik Durum Raporu ile aynı pattern)
    const firmaRenkMap = new Map<string, string>();
    const firmaSiraMap = new Map<string, number>();
    firmalar.forEach((f, i) => {
      if (f.renk) firmaRenkMap.set(f.id, f.renk);
      firmaSiraMap.set(f.id, i);
    });

    // Şantiye satırları
    type SantiyeSatir = {
      santiyeId: string;
      santiyeAd: string;
      kisi: number;
      gun: number;
      tahminiBordro: number;
      tahminiBuAy: number;    // tahmininin bu ayki kısmı (tooltip)
      tahminiOnceki: number;  // önceki ay(lar)dan kalan kısım (tooltip)
      yatmasiGereken: number;
      yatmasiGerekenTahminsiz: number;
      tahminiFF: number;
      yatanPrim: number;
      iscilikOrani: number;
      sozlesmeBedeli: number;
      // Yeni: firma rengi + sıralama için meta
      firmaRengi: string | null;
      firmaId: string | null;
      isGrubu: string | null;
      santiyeCreatedAt: string;
    };
    const satirlar: SantiyeSatir[] = [];
    const tumIds = new Set<string>([...primInfo.keys(), ...buAyPersonelKumeleri.keys()]);
    for (const sid of tumIds) {
      const info = primInfo.get(sid);
      // info yoksa (yani aktif iscilik_takibi kaydı yoksa) şantiyeyi atla
      if (!info) continue;
      const sant = santiyeler.find((s) => s.id === sid);
      if (!sant) continue;
      if (sant.ihaleli === false) continue; // ihaleli olmayan iş → Şantiye Özeti'nde gösterilmez
      const kisi = buAyPersonelKumeleri.get(sid)?.size ?? 0;
      const firmaId = sant.yuklenici_firma_id ?? null;
      const firmaRengi = firmaId ? (firmaRenkMap.get(firmaId) ?? null) : null;
      const tb = bordroTahmini(sid);
      satirlar.push({
        santiyeId: sid,
        santiyeAd: sant.is_adi,
        kisi,
        gun: buAyGun(sid),
        tahminiBordro: tb.toplam,
        tahminiBuAy: tb.buAy,
        tahminiOnceki: tb.onceki,
        yatmasiGereken: info.yatmasiGereken,
        yatmasiGerekenTahminsiz: info.yatmasiGerekenTahminsiz,
        tahminiFF: info.tahminiFF,
        yatanPrim: info.yatan,
        iscilikOrani: info.iscilikOrani,
        sozlesmeBedeli: info.sozlesmeBedeli,
        firmaRengi,
        firmaId,
        isGrubu: sant.is_grubu ?? null,
        santiyeCreatedAt: sant.created_at ?? "",
      });
    }
    // Sıralama — İşçilik Durum Raporu ile aynı:
    //   1. Firma sira_no (Yönetim > Firmalar sayfasındaki sıra)
    //   2. İş grubu (alfabetik)
    //   3. Şantiye created_at (oluşturulma sırası)
    satirlar.sort((a, b) => {
      const fa = firmaSiraMap.get(a.firmaId ?? "") ?? Number.MAX_SAFE_INTEGER;
      const fb = firmaSiraMap.get(b.firmaId ?? "") ?? Number.MAX_SAFE_INTEGER;
      if (fa !== fb) return fa - fb;
      const ga = a.isGrubu ?? "";
      const gb = b.isGrubu ?? "";
      const grupKarsi = ga.localeCompare(gb, "tr");
      if (grupKarsi !== 0) return grupKarsi;
      return a.santiyeCreatedAt.localeCompare(b.santiyeCreatedAt);
    });

    const toplamKisiSet = new Set<string>();
    for (const [, kume] of buAyPersonelKumeleri) {
      for (const p of kume) toplamKisiSet.add(p);
    }
    const toplamKisi = toplamKisiSet.size;
    const toplamBordro = satirlar.reduce((s, r) => s + r.tahminiBordro, 0);
    const toplamYatmasiGereken = satirlar.reduce((s, r) => s + r.yatmasiGereken, 0);
    const toplamYatmasiGerekenTahminsiz = satirlar.reduce((s, r) => s + r.yatmasiGerekenTahminsiz, 0);
    const toplamTahminiFF = satirlar.reduce((s, r) => s + r.tahminiFF, 0);
    const toplamYatan = satirlar.reduce((s, r) => s + r.yatanPrim, 0);
    // Default yıllık günlük ücret (alt nota gösteriyoruz)
    const defaultGunlukUcret = bordroGunlukUcretler.find((u) => u.yil === buYil)?.ucret ?? 0;

    return {
      satirlar,
      toplamKisi,
      toplamBordro,
      toplamYatmasiGereken,
      toplamYatmasiGerekenTahminsiz,
      toplamTahminiFF,
      toplamYatan,
      gunlukUcret: defaultGunlukUcret,
      ayLabel: `${AY_ADLARI[bugun.getMonth()]} ${bugun.getFullYear()}`,
    };
  }, [bordroLoading, bordroAtamalar, bordroManuelGunler, bordroGunlukUcretler, bordroIscilikTakibi, bordroSonHakedis, bordroAyliklar, bordroBrutUcretler, santiyeler, firmalar, bugun, isYonetici, kullanici]);

  // Prime giren "yatması gereken": tahmini FF kapalıysa tahminsiz karşılığı kullanılır.
  // Toplamlar ve satırlar hep bu fonksiyondan okunur, yoksa başlıktaki anahtar bazı
  // sütunlara işler bazılarına işlemez.
  const yatmasiGerekenFor = (r: { yatmasiGereken: number; yatmasiGerekenTahminsiz: number }) =>
    tahminiFFKapali ? r.yatmasiGerekenTahminsiz : r.yatmasiGereken;

  // ============================================================
  // EKSİK YÜKLENİCİ VERİ GİRİŞİ (widget: "eksik_veri_girisi")
  // ============================================================
  // Mantık: Bulunduğumuz ayın bir öncesindeki ay için yüklenici verisi
  // (iscilik_aylik.yuklenici_tutar IS NULL = girilmemiş; 0 dahil girilen değer = girildi) aktif işleri listeler.
  //   - Mayıs'tayken Nisan verisi yapılmadıysa görünür.
  //   - Haziran'a geçildiğinde otomatik olarak Mayıs verisini sorgular.
  //   - O ay için yüklenici verisi DB'ye girildiğinde sonraki refresh'te
  //     liste otomatik temizlenir (canlı veriden hesaplanır).
  // Tamamlanmış / tasfiye / devir / kabul gören şantiyeler dahil değildir.
  const eksikVeriGirisleri = useMemo(() => {
    if (bordroLoading) return null;

    // ait_oldugu_ay formatı tutarsız: bazı kayıtlar "MM.YYYY" ("04.2026"),
    // bazıları "YYYY-MM" ("2026-04"). String karşılaştırma yanıltıcı — sayısal
    // YYYYMM'a çevirip karşılaştırırız (iş durum raporundaki ayYilNumerik ile aynı).
    const ayYilNumerik = (s: string | null | undefined): number => {
      if (!s) return 0;
      const mm = s.match(/^(\d{1,2})\.(\d{4})$/);
      if (mm) return parseInt(mm[2], 10) * 100 + parseInt(mm[1], 10);
      const iso = s.match(/^(\d{4})-(\d{2})/);
      if (iso) return parseInt(iso[1], 10) * 100 + parseInt(iso[2], 10);
      return 0;
    };

    // Geçen ay — bugün - 1 ay. Ay sınırını aşarsak yıl geriler.
    const today = new Date(bugun);
    const prev = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const prevYil = prev.getFullYear();
    const prevAy = prev.getMonth() + 1;
    const prevAyNum = prevYil * 100 + prevAy;
    const prevLabel = `${String(prevAy).padStart(2, "0")}.${prevYil}`;

    // iscilik_takibi_id → yüklenici verisi GİRİLMİŞ en son ait_oldugu_ay (orijinal string).
    // null = girilmedi; 0 dahil girilen her değer "girildi" sayılır (bilerek 0 → iş listeden kalkar).
    const sonYukleniciAy = new Map<string, string>();
    for (const a of bordroAyliklar) {
      if (a.yuklenici_tutar == null) continue;
      const mevcut = sonYukleniciAy.get(a.iscilik_takibi_id);
      if (!mevcut || ayYilNumerik(a.ait_oldugu_ay) > ayYilNumerik(mevcut)) {
        sonYukleniciAy.set(a.iscilik_takibi_id, a.ait_oldugu_ay);
      }
    }

    // Kısıtlı/şantiye admin: sadece atanmış şantiyeler
    const izinli = !isYonetici && kullanici?.santiye_ids
      ? new Set(kullanici.santiye_ids)
      : null;

    // ŞANTİYE BAZLI TOPLA — bir şantiyenin birden fazla iscilik_takibi kaydı
    // olabilir (revize sürümler vb.). bordroOzet widget'ı da aynı şekilde
    // santiye_id bazında topluyor. Hangisinde olursa olsun en yeni veri ayını
    // o şantiyenin son veri girişi say.
    const sonAyBySantiye = new Map<string, string | null>();
    const santiyeAdMap = new Map<string, string>();

    for (const r of bordroIscilikTakibi) {
      const sant = r.santiyeler;
      if (!sant || !r.santiye_id) continue;
      // Tamamlanmış işler dışarda (gecici/kesin kabul, tasfiye, devir)
      const bitmis = !!(sant.gecici_kabul_tarihi || sant.kesin_kabul_tarihi
        || sant.tasfiye_tarihi || sant.devir_tarihi);
      if (bitmis) continue;
      // İhaleli olmayan işler bu uyarıda görünmez (şantiye formundaki "İhaleli iş"
      // tiki kaldırılmışsa). null/undefined = işaretli sayılır — projedeki diğer
      // ihaleli süzgeçleriyle aynı kural (bkz. iscilik-takibi.ts).
      if (sant.ihaleli === false) continue;
      if (izinli && !izinli.has(r.santiye_id)) continue;

      santiyeAdMap.set(r.santiye_id, sant.is_adi);
      const sonAy = sonYukleniciAy.get(r.id) ?? null;
      const mevcut = sonAyBySantiye.get(r.santiye_id);
      if (mevcut === undefined) {
        // İlk kayıt — null bile olsa yaz (sonra başka bir iscilik_takibi'de
        // daha yeni ay bulunursa override edilir)
        sonAyBySantiye.set(r.santiye_id, sonAy);
      } else if (sonAy !== null && (mevcut === null || ayYilNumerik(sonAy) > ayYilNumerik(mevcut))) {
        // Daha yeni bir veri ayı bulundu → bunu kullan
        sonAyBySantiye.set(r.santiye_id, sonAy);
      }
    }

    const liste: {
      santiyeId: string;
      santiyeAd: string;
      sonAy: string | null;
      sonAyLabel: string;
    }[] = [];

    // Etiket formatlama: hem "04.2026" hem "2026-04" hem de boş girişleri kapsar.
    const formatAyLabel = (s: string | null): string => {
      if (!s) return "Hiç girilmemiş";
      const mm = s.match(/^(\d{1,2})\.(\d{4})$/);
      if (mm) return `${mm[1].padStart(2, "0")}.${mm[2]}`;
      const iso = s.match(/^(\d{4})-(\d{2})/);
      if (iso) return `${iso[2]}.${iso[1]}`;
      return s;
    };

    // FİİLEN BİTMİŞ İŞLER UYARI VERMEZ.
    // Geçici kabul dilekçesi verilmiş ama idare kabulü henüz yapmamışsa iş kâğıt üzerinde
    // "devam ediyor" görünür. Dilekçe verilmiş VE primi girilmemiş dönemde sigortalı personel
    // hiç çalışmamışsa girilecek prim de yoktur; bu işler listeyi kalabalıklaştırıp gerçekten
    // prim bekleyen işi gözden kaçırtıyordu.
    // Personel penceresi "son girilen aydan sonrası"dır, yalnız geçen ay değil: dilekçeden
    // sonra bile olsa primi girilmemiş bir ayda çalışan varsa o prim gerçekten eksiktir.
    const dilekceTarihi = new Map(bordroDilekceler.map((d) => [d.santiye_id, d.dilekceTarihi]));
    const bugunStr = yerelBugun();
    const personelVar = (santiyeId: string, sonAyNum: number): boolean => {
      // Girilmemiş dönemin ilk günü; hiç veri yoksa baştan beri.
      let y = Math.floor(sonAyNum / 100), m = (sonAyNum % 100) + 1;
      if (m > 12) { m = 1; y += 1; }
      const pencereBasi = sonAyNum === 0 ? "" : `${y}-${String(m).padStart(2, "0")}-01`;
      for (const at of bordroAtamalar) {
        if (at.santiye_id !== santiyeId) continue;
        if (at.baslangic_tarihi > bugunStr) continue;
        if ((at.bitis_tarihi ?? bugunStr) >= pencereBasi) return true;
      }
      for (const mg of bordroManuelGunler) {
        if (mg.santiye_id !== santiyeId || mg.gun <= 0) continue;
        if (ayYilNumerik(mg.ay) > sonAyNum) return true;
      }
      return false;
    };
    // İkinci ölçü: BORDRODA PASİFE GEÇMİŞ iş — sözleşme süresi dolmuş ve üstünde kimse yok.
    // Bitim tarihi Bordro kartıyla aynı fonksiyondan (lib/bordro/is-bitim) gelir.
    const bitimTarihi = new Map<string, string>();
    // Üçüncü ölçü: HENÜZ BAŞLAMAMIŞ iş — yer teslimi/başlangıç tarihi girilmiş mi?
    // Bir şantiyenin birden çok iscilik_takibi kaydı olabilir; herhangi birinde tarih varsa başlamıştır.
    const baslangicVar = new Set<string>();
    for (const r of bordroIscilikTakibi as unknown as {
      santiye_id: string | null; baslangic_tarihi?: string | null; sure_text?: string | null;
      santiyeler?: { sure_uzatimli_tarih?: string | null; is_bitim_tarihi?: string | null; isyeri_teslim_tarihi?: string | null; is_suresi?: number | null } | null;
    }[]) {
      if (r.santiye_id && (r.baslangic_tarihi || r.santiyeler?.isyeri_teslim_tarihi)) baslangicVar.add(r.santiye_id);
      if (!r.santiye_id || bitimTarihi.has(r.santiye_id)) continue;
      const b = isBitimHesapla({
        sureUzatimliTarih: r.santiyeler?.sure_uzatimli_tarih,
        isBitimTarihi: r.santiyeler?.is_bitim_tarihi,
        baslangicTarihi: r.baslangic_tarihi,
        sureText: r.sure_text,
        isyeriTeslimTarihi: r.santiyeler?.isyeri_teslim_tarihi,
        isSuresi: r.santiyeler?.is_suresi,
      });
      if (b) bitimTarihi.set(r.santiye_id, b);
    }
    const gizlenen: { santiyeAd: string; neden: string; tur: "bitmis" | "baslamamis" }[] = [];

    for (const [santiyeId, sonAy] of sonAyBySantiye) {
      // Eksik kriteri: sayısal karşılaştırma (YYYYMM).
      // sonAy null → veri hiç girilmemiş → eksik
      // sonAy < prevAyNum → son veri ayı, geçen aydan eski → eksik
      const sonAyNum = sonAy === null ? 0 : ayYilNumerik(sonAy);
      if (sonAy === null || sonAyNum < prevAyNum) {
        const dt = dilekceTarihi.get(santiyeId);
        const bt = bitimTarihi.get(santiyeId);
        const suresiDoldu = !!bt && bt < bugunStr;
        if ((dt || suresiDoldu) && !personelVar(santiyeId, sonAyNum)) {
          gizlenen.push({
            santiyeAd: santiyeAdMap.get(santiyeId) ?? "—",
            neden: dt ? `geçici kabul dilekçesi ${formatTarih(dt)}` : `süresi ${formatTarih(bt!)} tarihinde doldu`,
            tur: "bitmis",
          });
          continue;
        }
        // HENÜZ BAŞLAMAMIŞ: yer teslimi/başlangıç tarihi yok, bugüne kadar hiç prim girilmemiş
        // ve hiç personel atanmamış. Üçünden biri değişince (tarih girilir, ilk kişi atanır)
        // iş kendiliğinden listeye döner.
        if (sonAy === null && !baslangicVar.has(santiyeId) && !personelVar(santiyeId, 0)) {
          gizlenen.push({ santiyeAd: santiyeAdMap.get(santiyeId) ?? "—", neden: "henüz başlamadı (yer teslim tarihi yok)", tur: "baslamamis" });
          continue;
        }
        liste.push({
          santiyeId,
          santiyeAd: santiyeAdMap.get(santiyeId) ?? "—",
          sonAy,
          sonAyLabel: formatAyLabel(sonAy),
        });
      }
    }

    // En kötü → en az: hiç girilmemiş üstte, sonra ay sırasına göre eski → yeni
    liste.sort((a, b) => {
      const aNum = a.sonAy === null ? 0 : ayYilNumerik(a.sonAy);
      const bNum = b.sonAy === null ? 0 : ayYilNumerik(b.sonAy);
      if (aNum !== bNum) return aNum - bNum;
      return a.santiyeAd.localeCompare(b.santiyeAd, "tr");
    });

    gizlenen.sort((a, b) => a.santiyeAd.localeCompare(b.santiyeAd, "tr"));
    return { prevAyNum, prevLabel, liste, gizlenen };
  }, [bordroLoading, bordroAyliklar, bordroIscilikTakibi, bordroAtamalar, bordroManuelGunler, bordroDilekceler, isYonetici, kullanici, bugun]);

  function alimDuzenleAc(a: YakitAlim) {
    setEditAlim(a);
    setEaTarih(a.tarih);
    setEaTedarikci(a.tedarikci_firma ?? "");
    setEaSantiye(a.santiye_id);
    setEaMiktar(String(a.miktar_lt));
    setEaBirimFiyat(formatParaInput(a.birim_fiyat.toFixed(6).replace(".", ",")));
    setEaToplam(formatParaInput((a.miktar_lt * a.birim_fiyat).toFixed(2).replace(".", ",")));
    setEaNotu(a.notu ?? "");
  }

  async function alimDuzenleKaydet() {
    if (!editAlim) return;
    setEaSaving(true);
    try {
      await updateYakitAlim(editAlim.id, {
        santiye_id: eaSantiye,
        tarih: eaTarih,
        tedarikci_firma: eaTedarikci,
        miktar_lt: parseParaInput(eaMiktar) || 0,
        birim_fiyat: parseParaInput(eaBirimFiyat) || 0,
        notu: eaNotu || null,
      });
      setEditAlim(null);
      await loadAll();
      toast.success("Yakıt alımı güncellendi.");
    } catch (err) {
      toast.error(`Hata: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setEaSaving(false);
    }
  }

  // Şantiye defteri PDF ön izleme
  function defterPdfOnizle(santiyeAdi: string, gun: DefterDetay["gunler"][0]) {
    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const pw = doc.internal.pageSize.getWidth();
    const ph = doc.internal.pageSize.getHeight();
    const mx = 15;
    const contentW = pw - mx * 2;

    // Başlık
    doc.setFont("helvetica", "bold"); doc.setFontSize(14);
    doc.text(tr("SANTIYE GUNLUK DEFTERI"), pw / 2, 18, { align: "center" });
    // Şantiye adı — başlık altında
    doc.setFontSize(9); doc.setFont("helvetica", "normal");
    doc.text(tr(santiyeAdi), pw / 2, 23, { align: "center" });
    doc.setLineWidth(0.5); doc.line(mx, 26, pw - mx, 26);

    // Üst bilgi
    const infoY = 29;
    doc.setFont("helvetica", "bold"); doc.setFontSize(9);
    doc.rect(mx, infoY, contentW, 8);
    doc.line(mx + 40, infoY, mx + 40, infoY + 8);
    doc.line(mx + contentW * 0.65, infoY, mx + contentW * 0.65, infoY + 8);
    doc.text(tr("TARIH ve GUN"), mx + 3, infoY + 5.5);
    doc.setFont("helvetica", "normal");
    const d = new Date(gun.tarih + "T00:00:00");
    const gunAdi = ["Pazar","Pazartesi","Sali","Carsamba","Persembe","Cuma","Cumartesi"][d.getDay()];
    doc.text(`${String(d.getDate()).padStart(2,"0")}.${String(d.getMonth()+1).padStart(2,"0")}.${d.getFullYear()} ${gunAdi}`, mx + 43, infoY + 5.5);
    doc.setFont("helvetica", "bold");
    doc.text(`SAYFA NO : ${gun.sayfaNo || "-"}`, mx + contentW * 0.65 + 3, infoY + 5.5);

    doc.rect(mx, infoY + 8, contentW, 8);
    doc.line(mx + 40, infoY + 8, mx + 40, infoY + 16);
    doc.text("HAVA DURUMU", mx + 3, infoY + 13.5);
    doc.setFont("helvetica", "normal");
    doc.text(tr(gun.hava || "-"), mx + 43, infoY + 13.5);

    // İçerik alanı
    const icerikY = infoY + 19;
    const icerikH = ph - icerikY - 35;
    doc.rect(mx, icerikY, contentW, icerikH);
    const satirH = 6;
    const satirSayisi = Math.floor(icerikH / satirH);
    for (let i = 1; i < satirSayisi; i++) {
      doc.setDrawColor(200, 200, 200); doc.setLineWidth(0.2);
      doc.line(mx + 2, icerikY + i * satirH, pw - mx - 2, icerikY + i * satirH);
    }
    doc.setDrawColor(0, 0, 0);

    // Kayıtlar
    doc.setFont("helvetica", "normal"); doc.setFontSize(8);
    let cl = 0;
    for (const kayit of gun.kayitlar) {
      const lines = doc.splitTextToSize(`• ${tr(kayit.icerik)}`, contentW - 8) as string[];
      for (const line of lines) {
        if (cl >= satirSayisi - 1) break;
        doc.text(line, mx + 4, icerikY + (cl + 1) * satirH - 1.5); cl++;
      }
      if (cl < satirSayisi - 1 && kayit.yazan) {
        doc.setFont("helvetica", "italic");
        doc.text(`- ${tr(kayit.yazan)}`, pw - mx - 4, icerikY + (cl + 1) * satirH - 1.5, { align: "right" });
        doc.setFont("helvetica", "normal"); cl++;
      }
    }

    // İmza kutuları
    const imzaY = ph - 30; doc.setLineWidth(0.5);
    const bw = contentW / 3;
    doc.rect(mx, imzaY, bw, 20); doc.rect(mx + bw, imzaY, bw, 20); doc.rect(mx + bw * 2, imzaY, bw, 20);
    doc.setFont("helvetica", "bold"); doc.setFontSize(8);
    doc.text(tr("SANTIYE SEFI"), mx + bw / 2, imzaY + 4, { align: "center" });
    doc.text(tr("MUTEAHHIT"), mx + bw + bw / 2, imzaY + 4, { align: "center" });
    doc.text(tr("KONTROL MUHENDISI"), mx + bw * 2 + bw / 2, imzaY + 4, { align: "center" });

    // Sayfa içi modal'da göster (mobilde yeni sekme açılıp kapanınca sayfa başa dönmesin)
    const tarihStr = `${String(d.getDate()).padStart(2,"0")}.${String(d.getMonth()+1).padStart(2,"0")}.${d.getFullYear()}`;
    const gunAdiTr = ["Pazar","Pazartesi","Salı","Çarşamba","Perşembe","Cuma","Cumartesi"][d.getDay()];
    setDefterPdfBaslik(`${santiyeAdi} · ${tarihStr}`);
    setDefterPdfDoc(doc);
    setDefterPdfData({ santiyeAdi, gun, gunAdi: gunAdiTr, tarihStr });
  }

  function defterPdfKapat() {
    setDefterPdfBaslik("");
    setDefterPdfDoc(null);
    setDefterPdfData(null);
  }

  // Kırmızı "Vazgeç" → onaylanınca araç+tip'i takipten çıkar (dashboard'dan kalksın).
  async function vazgecOnayla() {
    if (!policeAracId) return;
    try {
      await addSigortaVazgec(policeAracId, pTip);
      setVazgecOnayAcik(false);
      setPoliceDialogOpen(false);
      await loadAll();
      toast.success("Bu araç için kasko istenmiyor olarak işaretlendi — dashboard kasko uyarısından kaldırıldı.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/does not exist|relation/i.test(msg)) toast.error("‘sigorta_vazgec’ tablosu yok — migrasyon SQL'ini çalıştırın.", { duration: toastSuresi() });
      else toast.error("İşlem başarısız: " + msg);
    }
  }

  function policeDialogAc(aracId: string, tip: string) {
    setPoliceAracId(aracId);
    setPTip(tip === "Kasko" ? "kasko" : "trafik");
    setPTutar(""); setPFirma(""); setPAcente("");
    setPIslemTarih(yerelBugun());
    setPBaslangicTarih(""); setPBitisTarih(""); setPPoliceNo(""); setPDosya(null);
    setPoliceDialogOpen(true);
  }

  async function policeKaydet() {
    if (!policeAracId) return;
    if (!pBitisTarih) { toast.error("Bitiş tarihi girin."); return; }
    if (!pPoliceNo.trim()) { toast.error("Poliçe numarası zorunludur."); return; }
    if (!pDosya) { toast.error("Poliçe PDF dosyası zorunludur."); return; }
    setPoliceSaving(true);
    try {
      const result = await insertAracPolice({
        arac_id: policeAracId,
        police_tipi: pTip,
        tutar: parseParaInput(pTutar) || null,
        sigorta_firmasi: pFirma || null,
        acente: pAcente || null,
        islem_tarihi: pIslemTarih || null,
        baslangic_tarihi: pBaslangicTarih || null,
        bitis_tarihi: pBitisTarih,
        police_no: pPoliceNo || null,
        police_url: null,
        created_by: kullanici?.id ?? null,
      });

      if (pDosya && result.id) {
        const url = await uploadPolice(pDosya, result.id);
        const supabase = createClient();
        await supabase.from("arac_police").update({ police_url: url }).eq("id", result.id);
      }

      const updateField = pTip === "kasko" ? "kasko_bitis" : "trafik_sigorta_bitis";
      await updateArac(policeAracId, { [updateField]: pBitisTarih });

      // Teklif İSTEĞİ kayıtları artık SİLİNMİYOR: "biz ne zaman teklif istemiştik"
      // sorusunun tek cevabı o kayıttı ve poliçe girilir girilmez yok oluyordu
      // (Belgeler > Gelen Teklifler'de tarih gösterilemiyordu). Kayıtları tutmak bir
      // sonraki dönemi bozmuyor: hem ana sayfadaki "teklif bekleniyor" hem acente
      // kilidi tarihe bakıyor (TEKLIF_BEKLEME_GUN), eski kayıt kendiliğinden düşüyor.
      // Gelen TEKLİFLER de silinmez; yeni poliçeye BAĞLANIR → Belgeler'den görülür.
      if (result?.id) await linkSigortaTekliflerToPolice(policeAracId, pTip, result.id).catch(() => { /* sessiz */ });
      await removeSigortaVazgec(policeAracId, pTip).catch(() => { /* sessiz — vazgeçilmişse takibe geri al */ });

      await loadAll();
      setPoliceDialogOpen(false);
      toast.success("Poliçe kaydedildi.");
    } catch (err) {
      toast.error(`Hata: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setPoliceSaving(false);
    }
  }

  // ===== Gelen teklif karşılaştırma (firma+tutar) =====
  async function teklifleriYenile() {
    try { setSigortaTeklifler(await getAnaEkranAcikTeklifler()); } catch { /* sessiz */ }
  }
  // firmaId: poliçeleştirme maili aracın firmasının SMTP hesabından gidiyor.
  function teklifKarsilastirAc(y: { aracId: string; plaka: string; tip: string; firmaId?: string | null }) {
    // Açılışta mevcut teklifleri acente bazlı input'lara doldur (firma + tutar).
    const tip = y.tip === "Kasko" ? "kasko" : "trafik";
    const grup = sigortaTeklifler.filter((t) => t.arac_id === y.aracId && t.police_tipi === tip && !t.police_id);
    const fMap: Record<string, string> = {}, tMap: Record<string, string> = {}, nMap: Record<string, string> = {};
    for (const t of grup) {
      fMap[t.acente_adi] = t.sigorta_firmasi ?? "";
      tMap[t.acente_adi] = formatParaInput(t.teklif_tutari.toFixed(2).replace(".", ","));
      nMap[t.acente_adi] = t.notlar ?? "";
    }
    setTeklifFirma(fMap); setTeklifTutar(tMap); setTeklifNot(nMap);
    setTeklifKarsilastirArac({ aracId: y.aracId, plaka: y.plaka, tip: y.tip, firmaId: y.firmaId ?? null });
  }
  // Poliçeleştirme talebini gönder: acenteye mail + teklifi seçili işaretle.
  // Mailin metni lib/police-talep-metin.ts'te; onay penceresinde gösterilen metinle
  // sunucunun gönderdiği metin aynı yerden geliyor ki onaylanan şey ile giden şey ayrışmasın.
  // Onay penceresini aç. Mail metni Tanımlamalar'dan geldiği için ÖNCE okunur: okunamazsa
  // pencere AÇILMAZ — yoksa varsayılan metin onaylanır, acenteye tanımlamalardaki metin gider.
  async function policeTalepAc(t: SigortaTeklif) {
    try {
      const tum = await getTumTanimlamalar();
      setPoliceSablon(policeTalepSablonCoz(tum as { kategori: string; deger: string | null }[]));
    } catch {
      toast.error("Mail metni okunamadı — poliçeleştirme penceresi açılmadı. Tekrar deneyin.");
      return;
    }
    setPoliceTalep(t);
  }

  async function policeTalebiGonder(t: SigortaTeklif) {
    if (!teklifKarsilastirArac) return;
    setPoliceTalepGonderiliyor(true);
    try {
      const res = await fetch("/api/police-talep-mail", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          teklifId: t.id,
          firmaId: teklifKarsilastirArac.firmaId,
          gonderenKullanici: kullanici?.ad_soyad ?? null,
        }),
      });
      const veri = await res.json();
      if (!res.ok) { toast.error(veri.error ?? "Mail gönderilemedi."); return; }
      // Mail gittiyse teklif seçilmiş sayılır — ayrıca seçmeye gerek kalmasın.
      try { await secSigortaTeklif(t.id, t.arac_id, teklifKarsilastirArac.tip === "Kasko" ? "kasko" : "trafik"); } catch { /* seçim yazılamazsa mail yine de gitti */ }
      await teklifleriYenile();
      toast.success(veri.mesaj ?? "Poliçeleştirme talebi gönderildi.");
      setPoliceTalep(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Mail gönderilemedi.");
    } finally {
      setPoliceTalepGonderiliyor(false);
    }
  }

  // Bir acente satırını kaydet: firma + tutar. Tutar boşsa varsa siler; firma seçilmemişse bekler (kaydetmez).
  // firmaVal/tutarVal verilirse onları kullanır (onChange'de state henüz güncellenmemiş olabilir → stale okumayı önler).
  async function teklifSatirKaydet(acente: string, firmaVal?: string, tutarVal?: string) {
    if (!teklifKarsilastirArac) return;
    const tip = teklifKarsilastirArac.tip === "Kasko" ? "kasko" : "trafik";
    const mevcut = sigortaTeklifler.find((t) => t.arac_id === teklifKarsilastirArac.aracId && t.police_tipi === tip && t.acente_adi === acente && !t.police_id);
    const firma = (firmaVal ?? teklifFirma[acente] ?? "").trim();
    const tutarStr = tutarVal ?? teklifTutar[acente] ?? "";
    const tutar = parseParaInput(tutarStr);
    const not = (teklifNot[acente] ?? "").trim() || null;
    try {
      if (!tutarStr.trim() || isNaN(tutar) || tutar <= 0) {
        if (mevcut) { await deleteSigortaTeklif(mevcut.id); await teklifleriYenile(); } // tutar boşaltıldı → sil
        return;
      }
      if (!firma) return; // firma seçilene kadar kaydetme (geçersiz teklif)
      if (mevcut) {
        if (mevcut.teklif_tutari !== tutar || (mevcut.sigorta_firmasi ?? "") !== firma || (mevcut.notlar ?? "") !== (not ?? "")) {
          await updateSigortaTeklif(mevcut.id, { sigorta_firmasi: firma, teklif_tutari: tutar, notlar: not });
          await teklifleriYenile();
        }
      } else {
        await insertSigortaTeklif({
          arac_id: teklifKarsilastirArac.aracId, police_tipi: tip, acente_adi: acente,
          sigorta_firmasi: firma, teklif_tutari: tutar, teklif_tarihi: yerelBugun(), notlar: not,
        });
        await teklifleriYenile();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/does not exist|relation|column/i.test(msg)) toast.error("‘sigorta_teklif’ tablosu/kolonu yok — migrasyon SQL'ini çalıştırın.", { duration: toastSuresi() });
      else toast.error("Kaydedilemedi: " + msg);
    }
  }

  async function teklifDialogAc(y: { aracId: string; plaka: string; tip: string; firmaId: string | null; ruhsatUrl: string | null }) {
    setTeklifArac(y);
    setSeciliAcenteler(new Set());
    setTeklifEkBilgi("");
    // Acente listesini yükle — SADECE aktif olanlar
    try {
      const tum = await getTumTanimlamalar();
      const acenteler = tum
        .filter((t) => t.kategori === "sigorta_acente" && t.aktif)
        .map((t) => {
          const info = unpackAcenteKisaAd(t.kisa_ad);
          return { id: t.id, ad: t.deger, eposta: info.eposta };
        })
        .filter((a) => a.eposta);
      setAcenteListesi(acenteler);
    } catch { setAcenteListesi([]); }
    setTeklifDialogOpen(true);
  }

  // Aynı acenteye tekrar teklif isteme kilidi — kural lib/utils/teklif-kilit.ts'te,
  // Araç Listesi ekranındaki teklif akışıyla ortak.
  const acenteSonGonderim = useMemo(
    () => sonGonderimHaritasi(
      teklifGonderimler,
      teklifArac?.aracId,
      teklifArac?.tip === "Kasko" ? "kasko" : "trafik",
    ),
    [teklifGonderimler, teklifArac],
  );
  const acenteKilidi = (ad: string) => acenteKilidiOrtak(acenteSonGonderim, ad);

  function acenteToggle(id: string) {
    // Yakın zamanda teklif istenmiş acente UYARIR ama ENGELLEMEZ — ilerde tekrar
    // göndermek gerekebilir. Uyarı yalnız seçerken çıkar, seçim kaldırılırken değil.
    const ad = acenteListesi.find((a) => a.id === id)?.ad ?? "";
    const kilit = acenteKilidi(ad);
    if (kilit && !seciliAcenteler.has(id)) {
      toast(`${ad} için ${gonderimZamani(kilit.gonderim)} tarihinde zaten teklif istenmişti.`,
        { icon: "⚠️", duration: toastSuresi() });
    }
    setSeciliAcenteler((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  async function teklifGonder() {
    if (!teklifArac || seciliAcenteler.size === 0) return;
    if (!teklifArac.firmaId) { toast.error("Aracın firma kaydı yok. Araç düzenleme sayfasından firma atayın."); return; }
    setTeklifGonderiliyor(true);
    try {
      const emails = acenteListesi.filter((a) => seciliAcenteler.has(a.id)).map((a) => a.eposta);
      const policeTipi = teklifArac.tip === "Kasko" ? "kasko" : "trafik";
      const res = await fetch("/api/teklif-mail", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          acenteEmails: emails,
          plaka: teklifArac.plaka,
          policeTipi,
          ruhsatUrl: teklifArac.ruhsatUrl,
          ekBilgi: teklifEkBilgi,
          firmaId: teklifArac.firmaId,
          gonderenKullanici: kullanici?.ad_soyad ?? null,
        }),
      });
      const data = await res.json();
      console.log("Teklif mail sonucu:", JSON.stringify(data, null, 2));
      if (res.ok) {
        if (data.sonuclar) {
          for (const s of data.sonuclar) {
            if (s.basarili) {
              toast.success(`${s.email} → Gönderildi\nSMTP: ${s.hata ?? "OK"}`, { duration: toastSuresi() });
            } else {
              toast.error(`${s.email} → HATA: ${s.hata}`, { duration: toastSuresi() });
            }
          }
        } else {
          toast.success(data.mesaj, { duration: toastSuresi() });
        }
        // Ruhsat eki yoksa sessiz geçme: acente ruhsatsız teklif veremiyor.
        if (data.uyari) toast(data.uyari, { icon: "⚠️", duration: toastSuresi() });
        // Gönderim kaydını veritabanına yaz
        try {
          const seciliAdlar = acenteListesi.filter((a) => seciliAcenteler.has(a.id)).map((a) => a.ad);
          await insertTeklifGonderim({
            arac_id: teklifArac.aracId ?? "",
            police_tipi: policeTipi as "kasko" | "trafik",
            acente_adlari: seciliAdlar.join(", "),
            acente_emailleri: emails.join(", "),
            // Cevap mailden gelince bildirim isteyen kişiye de gitsin (yöneticilere zaten gidiyor).
            isteyen_id: kullanici?.id ?? null,
          });
          const fresh = await getTeklifGonderimler().catch(() => []);
          setTeklifGonderimler(fresh as TeklifGonderim[]);
        } catch { /* sessiz */ }
        setTeklifDialogOpen(false);
      } else {
        toast.error(data.error || "Mail gönderilemedi", { duration: toastSuresi() });
        console.error("Teklif mail hatası:", data);
      }
    } catch (err) {
      toast.error(`Hata: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setTeklifGonderiliyor(false);
    }
  }

  async function sigortaTarihKaydet(aracId: string, field: string, value: string) {
    try {
      await updateArac(aracId, { [field]: value || null });
      setEditSigortaKey(null);
      await loadAll();
      toast.success("Tarih güncellendi.");
    } catch (err) {
      toast.error(`Hata: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function evrakNoKaydet(evrakId: string, no: string) {
    try {
      await updateGidenEvrak(evrakId, { evrak_kayit_no: no || null });
      setEditEvrakId(null);
      // Listeyi güncelle
      setGidenEvraklar((prev) => prev.map((e) => e.id === evrakId ? { ...e, evrak_kayit_no: no || null } : e));
      toast.success("Evrak kayıt numarası güncellendi.");
    } catch (err) {
      toast.error(`Hata: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // ============== YAPILACAKLAR AKISI (deneme B) ==============
  // Alti ayri defterden gelen SURELI isler tek listeye iner. Burada yeni hicbir
  // sey hesaplanmaz: her satir kartin kendi hesabindan gelir (yaklasanlar,
  // yaklasanBakimlar, eksikVeriGirisleri, icra/odeme kartlarinin bildirdikleri).
  // Ikinci bir formul yazilsaydi akista baska, kartta baska tarih gorunurdu.
  //
  // ERKEN DONUSTEN ONCE: asagida "authLoading || loading" iskeleti var; hook'lar
  // onun ustunde kalmali.
  const akisSatirlari = useMemo<AkisSatir[]>(() => {
    const liste: AkisSatir[] = [];

    if (widgetGorunur("sigorta_muayene")) {
      for (const y of yaklasanlar) {
        // POLICESI HIC OLMAYAN ARAC: bitis tarihi yok (kalanGun 9999 ile geliyor).
        // Uydurma bir gune yazilmaz — "tarihi belli degil" kovasina duser, ama
        // listeden de dusmez: teklif sureci baslamis bir is gorunmek zorunda.
        const tarihsiz = !y.bitis;
        liste.push({
          anahtar: `sig:${y.aracId}:${y.field}`,
          kaynak: "sigorta",
          etiket: y.tip,
          konu: y.plaka,
          alt: y.acente ? `Acente: ${y.acente}` : undefined,
          olcu: y.teklifGeldi > 0 ? `${y.teklifGeldi} teklif geldi`
            : y.teklifIstendi ? "teklif istendi" : undefined,
          tarih: tarihsiz ? null : y.bitis,
          kalanGun: tarihsiz ? null : y.kalanGun,
          imza: y.bitis || "tarihsiz",
          hedef: "kart-sigorta",
        });
      }
    }

    if (widgetGorunur("yaklasan_bakim")) {
      for (const b of yaklasanBakimlar) {
        const birim = b.araclar?.sayac_tipi === "saat" ? "sa" : "km";
        // Olcu sayac uzerinden: bakimin cogu tarihe degil km/saate bagli.
        const olcu = b.kmFark == null ? undefined
          : b.kmFark < 0 ? `${formatSayi(Math.abs(b.kmFark), 0)} ${birim} geçti`
          : `${formatSayi(b.kmFark, 0)} ${birim} kaldı`;
        liste.push({
          anahtar: `bak:${b.id}`,
          kaynak: "bakim",
          etiket: "Bakım",
          konu: b.araclar?.plaka ?? "—",
          alt: [b.araclar?.marka, b.araclar?.model].filter(Boolean).join(" ") || undefined,
          olcu,
          tarih: b.sonraki_bakim_tarihi ?? null,
          kalanGun: b.kalanGun ?? null,
          // Imza: hem tarih hem sayac hedefi. Bakim yapilip bir sonraki hedef
          // ileri alinirsa "gordum" isareti duser ve is yeniden gorunur.
          imza: `${b.sonraki_bakim_tarihi ?? ""}|${b.sonraki_bakim_km ?? ""}`,
          hedef: "kart-bakim",
        });
      }
    }

    if (widgetGorunur("eksik_veri_girisi") && eksikVeriGirisleri) {
      for (const r of eksikVeriGirisleri.liste) {
        liste.push({
          anahtar: `sgk:${r.santiyeId}`,
          kaynak: "sgk",
          etiket: "SGK primi",
          konu: r.santiyeAd,
          alt: `${eksikVeriGirisleri.prevLabel} dönemi girilmemiş`,
          olcu: `son giriş: ${r.sonAyLabel}`,
          // SON GUN UYDURULMAZ: bu kart panele veri girilmesini istiyor, kanuni
          // bir son gunu yok. Tarihsiz kovasinda, listenin dibinde durur.
          tarih: null,
          kalanGun: null,
          imza: `${eksikVeriGirisleri.prevLabel}|${r.sonAy ?? ""}`,
          hedef: "kart-sgk",
        });
      }
    }

    if (widgetGorunur("icra_ozet")) {
      for (const k of icraAkis) liste.push({ ...k, hedef: "kart-icra" });
    }
    if (widgetGorunur("odeme_emri")) {
      for (const k of odemeAkis) liste.push({ ...k, hedef: "kart-odeme" });
    }

    return liste;
  }, [widgetGorunur, yaklasanlar, yaklasanBakimlar, eksikVeriGirisleri, icraAkis, odemeAkis]);

  // Auth profili veya dashboard verisi yüklenene kadar iskelet göster
  if (authLoading || loading) return (
    <div>
      <h1 className="text-2xl font-bold text-[#1E3A5F] mb-4">Dashboard</h1>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {[...Array(8)].map((_, i) => (
          <div key={i} className={`bg-white rounded-xl border p-4 ${i >= 4 ? "md:col-span-2 xl:col-span-4" : ""}`}>
            <div className="flex items-center gap-2 mb-3">
              <div className="w-4 h-4 bg-gray-200 rounded animate-pulse" />
              <div className="h-4 w-32 bg-gray-200 rounded animate-pulse" />
            </div>
            <div className="space-y-2">
              <div className="h-8 w-24 bg-gray-100 rounded animate-pulse" />
              <div className="h-3 w-full bg-gray-100 rounded animate-pulse" />
              <div className="h-3 w-3/4 bg-gray-100 rounded animate-pulse" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  // Widget görünürlük kontrolü:
  // - Yönetici: null/boş → tüm widget'lar görünür (yetkilidir, kısıtlama yok)
  // - Kısıtlı / Şantiye yöneticisi: null veya boş → HİÇBİR widget görünmez
  //   (yönetici hangi widget'ları açtıysa sadece onları görür)
  const wg = widgetGorunur;   // çizim ile veri çekme aynı kuralı kullansın

  // Satır satır sütun paylaşımı (bkz. sutunPaylastir).
  //   Üst satır : Arvento (1) + Yi-ÜFE (1) + Yaklaşan Sigorta (2)
  //   Orta satır: Eksik Veri Girişi (2) + Yaklaşan Bakım (2)
  //   İcra satırı : Cevap Bekleyen + Şirkete Açılan Takipler
  //   Kasa satırı : Kasa + Eksik Evrak — her satır açık kart sayısı kadar sütun
  // DENEME: ızgara ikiye bolundu, sutunlar da bolge bazinda paylastiriliyor.
  // SURELI bolge: Sigorta + Bakim yan yana, SGK alt satirda tam genislik.
  const [sigortaSpan, bakimSpan] = sutunPaylastir([
    wg("sigorta_muayene") ? 2 : 0, wg("yaklasan_bakim") ? 2 : 0,
  ]);
  const [eksikVeriSpan] = sutunPaylastir([wg("eksik_veri_girisi") ? 2 : 0]);
  // BILGI bolge: Arac Takip + Yi-UFE yan yana.
  const [arvSpan, yiufeSpan] = sutunPaylastir([
    wg("arvento") ? 1 : 0, wg("yiufe") ? 1 : 0,
  ]);

  // AKISTAKI "Ac" dugmesi: ilgili kart bolgesini acar ve karta goturur.
  // Bolge kapaliyken dogrudan kaydirmak ise yaramiyor (element gizli), once
  // acilip bir cizim beklenir — bu yuzden setTimeout. Sure 60ms degil 0 olursa
  // tarayici henuz yerlestirmemis oluyor ve kaydirma yanlis yere gidiyor.
  function akistanAc(hedef: string) {
    setSureliAcik(true);
    window.setTimeout(() => kaydir(hedef), 60);
  }

  const sureliVar = wg("sigorta_muayene") || wg("yaklasan_bakim") || wg("eksik_veri_girisi")
    || wg("icra_ozet") || wg("odeme_emri");
  // İki ayrı satır: icra kartları (Cevap Bekleyen + Şirkete Açılan Takipler) ve
  // Kasa + Eksik Evrak. Her satır kendi açık kart sayısı kadar sütuna bölünür.
  const icraSayi = [wg("icra_ozet"), wg("odeme_emri")].filter(Boolean).length;
  const ucluSayi = [wg("kasa_ozet"), wg("eksik_evrak")].filter(Boolean).length;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold text-[#1E3A5F]">Dashboard</h1>
        <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700">
          deneme tasarımı B — tek liste
        </span>
        <Link href="/dashboard" prefetch={false} className="text-[12px] text-blue-600 hover:underline">
          ← normal Dashboard
        </Link>
        <Link href="/dashboard/dashboard1" prefetch={false} className="text-[12px] text-blue-600 hover:underline">
          A tasarımı
        </Link>
      </div>

      {/* YAPILACAKLAR AKISI — B'nin tamami bu listede. Kaynak fark etmeksizin
          son tarihi olan her is burada, tarihe gore. */}
      <AnaEkranAkis satirlar={akisSatirlari} onAc={akistanAc} />

      {/* SÜRESİ GEÇMİŞ sigorta / muayene / kasko — en üstte, kırmızı.
          Sigorta widget'ını görme yetkisi olmayana gösterilmez. */}
      {wg("sigorta_muayene") && seritKayitlari.length > 0 && (
        <div id="serit-gecmis" className="mb-4 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-red-900 shadow-sm">
          <div className="flex items-center gap-3">
            <AlertTriangle size={22} className="shrink-0 text-red-600" />
            <div className="flex-1">
              <div className="font-semibold">
                ⚠️{" "}
                {sonGunKalanlar.length > 0 && (
                  <>{tipOzeti(sonGunKalanlar)} <b>süresi dolmak üzere</b></>
                )}
                {sonGunKalanlar.length > 0 && suresiGecmisler.length > 0 && " · "}
                {suresiGecmisler.length > 0 && (
                  <>{tipOzeti(suresiGecmisler)} <b>süresi geçmiş</b></>
                )}
              </div>
              <div className="text-xs text-red-700">
                {suresiGecmisler.length > 0
                  ? "Süresi geçmiş araçlar trafiğe çıkamaz. "
                  : "Son gün — bugün işlem yapılmazsa araç trafiğe çıkamaz. "}
                {seritSigortaVar && (
                  <>
                    {seritMuayeneVar && <b>Sigorta/kasko için: </b>}
                    Aşağıdaki &quot;Yaklaşan Sigorta &amp; Muayene&quot; bölümünden poliçe girebilir veya teklif isteyebilirsiniz.{" "}
                  </>
                )}
                {seritMuayeneVar && (
                  <>
                    {seritSigortaVar && <b>Muayene için: </b>}
                    Aracın yetkili muayene istasyonuna götürülmesi gerekir; işlem bitince yeni muayene tarihini araç kartına işleyin.
                  </>
                )}
              </div>
            </div>
          </div>
          <ul className="mt-2 space-y-1 pl-9 text-sm">
            {seritKayitlari.map((y) => (
              <li key={`${y.aracId}-${y.field}`} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold">{y.plaka}</span>
                <span className="text-red-800">{y.tip}</span>
                <span className="text-red-700">·</span>
                <span className="text-red-800">{formatTarih(y.bitis)}</span>
                {y.kalanGun < 0 ? (
                  <span className="rounded bg-red-200 px-1.5 py-0.5 text-[11px] font-semibold text-red-800">
                    {Math.abs(y.kalanGun)} gün geçti
                  </span>
                ) : (
                  <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900">
                    {y.kalanGun === 0 ? "bugün son gün" : "yarın bitiyor"}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* EN ÜSTTE: e-tebligatta süre, kimse bakmasa bile işler (7201 s. K. 7/a —
          ulaşmayı izleyen 5. günün sonunda tebliğ sayılır). Diğer hatırlatmaların
          hepsi beklerse gün kaybı olur; bu beklerse hak kaybı olur. */}
      <TebligatHatirlatma />
      {/* Vergi dairesi tebligatı (GİB · KETSİS) AYRI uyarı: o sistemde tebligat panelden
          açılamıyor (alıcı tarafı için API yok), tek yapılacak iş Dijital Vergi
          Dairesi'ne girmek. Mail hiç gelmese de haftada bir hatırlatır — bilgilendirme
          maili hukuken tebligatın parçası değil, gelmemesi süreyi durdurmaz. */}
      {/* İCRA SÜRESİ — tebligat hatırlatmalarının hemen ardında, çünkü ikisi de
          kaçırılınca geri dönüşü olmayan süreleri anlatıyor. Son günden bir gün önce
          çıkar; o gün hafta sonuna denk gelirse cumadan (bkz. lib/utils/icra-sure). */}
      <IcraSureHatirlatma />
      {/* AVUKATTAKİ DOSYALAR: süresi dolanlar için "aradınız mı" sorusu. */}
      <AvukatTakipHatirlatma />
      {/* MUHASEBE AŞAMASINDA TIKANANLAR: gönderilmemiş dosya + cevabı daralan süre. */}
      <MuhasebeHatirlatma />
      <KetsisHatirlatma />
      <YedekHatirlatma />
      <BordroHatirlatma />
      {/* Çalışılmayan dönemi bugün başlayan/süren işler — yalnız yönetici ve şantiye yöneticisi görür. */}
      <CalisilmayanDonemHatirlatma />
      <BildirgeHatirlatma />
      <IscilikBilgiHatirlatma />
      {/* SGK prim dengesi: bitime kadar dolmayacak işler + primi dolduğu hâlde
          sigortalı taşıyan işler. Kişi ekle/çıkar sayısıyla birlikte. */}
      <PrimDengesiHatirlatma />
      {/* Uyarı, Bordro Özeti'nin hesapladığı satırları kullanır — "Kalan" rakamı
          tablodakiyle birebir aynı olsun diye ikinci bir hesap yazılmadı. */}
      <GeciciKabulPrimHatirlatma
        satirlar={(bordroOzet?.satirlar ?? []).map((r) => ({
          santiyeId: r.santiyeId, santiyeAd: r.santiyeAd,
          yatmasiGereken: r.yatmasiGereken, yatmasiGerekenTahminsiz: r.yatmasiGerekenTahminsiz,
          yatanPrim: r.yatanPrim, tahminiBordro: r.tahminiBordro,
        }))}
        tahminiFFKapali={tahminiFFKapali}
      />
      <PoliceUyariHatirlatma />
      <NetsimYeniIsHatirlatma />
      <TeknikAtamaHatirlatma />
      <SozlesmeTarihiHatirlatma />

      {/* Sezon Maliyeti özeti KALDIRILDI (27.10.2026): ana sayfa açılışını yavaşlatıyordu.
          Widget yıl bazlı maliyet raporunun TAMAMINI tarayıcıda hesaplıyordu — kasa, atama,
          puantaj, yakıt, kira, bakım tablolarını 1000'erlik sayfalarla baştan sona çekip
          topluyordu. Dashboard'ın kendi sorgularıyla aynı anda koşunca havuzu tıkıyordu.
          Rapor duruyor: Sezon Maliyeti sayfası (/dashboard/maliyet-raporu) açıldığında hesaplanır. */}
      {/* Kartlar satırdaki en uzun karta göre UZAR (ızgaranın varsayılanı, items-start YOK):
          kutular birbirine simetrik dursun. 02.11.2026'da items-start denendi — kısa kartın
          içindeki boşluk gitti ama kartlar farklı yerlerde bittiği için ana sayfa tırtıklı
          göründü; 03.11.2026'da geri alındı. Tercih SİMETRİ yönünde, tekrar denemeyin. */}
      {/* ===================== SÜRELİ İŞLER =====================
          Tarihi olan, geciktikçe gün ya da hak kaybı doğuran kartlar.
          Başlık şeritleri renkli; işi olmayan kart yeşile döner. */}
      {sureliVar && (
        <BolumKapak icon={CalendarClock} baslik="Süreli işlerin kartları"
          ipucu="İş burada yapılır — akıştaki “Aç” düğmesi de buraya getirir"
          sayi={akisSatirlari.length}
          acik={sureliAcik} degis={() => setSureliAcik((v) => !v)} />
      )}
      {/* KARTLAR GİZLENİR, SÖKÜLMEZ: icra ve ödeme emri kartları kendi verilerini
          kendileri çekiyor ve akış satırlarını onlar bildiriyor (onAkis). Bölge
          koşullu çizilseydi kapalıyken o iki defterin işleri akışta HİÇ görünmezdi
          — sessizce eksik bir liste, en kötüsü. */}
      <div className={sureliAcik ? "" : "hidden"}>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 mb-7">
        {/* Widget 3: Yaklaşan Sigorta/Muayene (üst sıra sağ) */}
        {wg("sigorta_muayene") ? <div id="kart-sigorta" className={`bg-white rounded-lg border p-4 ${SPAN[sigortaSpan]}`}>
          <CardHeader icon={Shield} title="Yaklaşan Sigorta & Muayene" vurgu="amber" sayi={yaklasanlar.length} />
          {yaklasanlar.length === 0 ? <p className="text-sm text-gray-400">Yaklaşan bitiş yok</p> : (
            <div className="max-h-[200px] overflow-auto">
              <Table className="text-xs" noWrapper>
                <TableHeader><TableRow className="bg-white">
                  <TableHead className="px-2 text-[10px] sticky left-0 z-30 bg-white">Plaka</TableHead>
                  <TableHead className="px-2 text-[10px]">Tip</TableHead>
                  <TableHead className="px-2 text-[10px]">Mevcut Acente</TableHead>
                  <TableHead className="px-2 text-[10px] text-center">Bitiş</TableHead>
                  <TableHead className="px-2 text-[10px] text-center">Durum</TableHead>
                  <TableHead className="px-2 text-[10px] text-center"></TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {yaklasanlar.map((y, i) => (
                    // group: sola sabit plaka hücresi satır vurgusuna katılsın (bkz. aşağıdaki hücre).
                    <TableRow key={`${y.plaka}-${y.tip}-${i}`} className="group hover:bg-gray-200">
                      {/* Plaka sütunu yatay kaydırmada sabit kalır. z-index VERİLMEZ — bkz.
                          components/ui/table.tsx: pozitif z'li gövde hücresi sticky başlığı örtüyor. */}
                      <TableCell className="px-2 sticky left-0 bg-white group-hover:bg-gray-200 transition-colors shadow-[2px_0_3px_rgba(0,0,0,0.08)]">
                        <div className="font-bold text-[#1E3A5F]">{y.plaka}</div>
                      </TableCell>
                      <TableCell className="px-2">{y.tip}</TableCell>
                      <TableCell className="px-2 text-gray-500 text-[10px]">{y.acente || "—"}</TableCell>
                      <TableCell className="px-2 text-center">
                        {(() => {
                          const key = `${y.aracId}-${y.field}`;
                          const isPolice = y.tip === "Kasko" || y.tip === "Trafik Sigorta";
                          // Kasko ve Trafik Sigorta: sadece Poliçe Gir ile girilir, tıklanarak düzenlenmez
                          if (isPolice) {
                            return <span className="text-xs">{y.bitis ? formatTarih(y.bitis) : "—"}</span>;
                          }
                          // Muayene ve Taşıt Kartı: elle tarih girişi
                          if (editSigortaKey === key) {
                            return (
                              <div className="flex items-center gap-1">
                                <input type="date" defaultValue={y.bitis} autoFocus
                                  data-sigorta-edit={key}
                                  onKeyDown={(ev) => {
                                    if (ev.key === "Enter") sigortaTarihKaydet(y.aracId, y.field, (ev.target as HTMLInputElement).value);
                                    if (ev.key === "Escape") setEditSigortaKey(null);
                                  }}
                                  onBlur={() => setEditSigortaKey(null)}
                                  className="h-6 text-[10px] border rounded px-1" />
                                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => {
                                  const el = document.querySelector(`[data-sigorta-edit="${key}"]`) as HTMLInputElement | null;
                                  if (el) sigortaTarihKaydet(y.aracId, y.field, el.value);
                                }} className="text-emerald-600"><CheckCircle2 size={12} /></button>
                              </div>
                            );
                          }
                          return (
                            <button type="button" onClick={() => setEditSigortaKey(key)}
                              className="text-xs hover:underline cursor-pointer hover:text-blue-600">
                              {formatTarih(y.bitis)}
                            </button>
                          );
                        })()}
                      </TableCell>
                      <TableCell className="px-2 text-center">
                        <div className="flex flex-col items-center gap-0.5">
                          {!y.bitis ? (
                            <span className="text-[10px] bg-gray-100 text-gray-600 px-1.5 py-0.5 rounded">Poliçe yok</span>
                          ) : y.kalanGun < 0 ? (
                            <span className="text-[10px] bg-red-100 text-red-700 px-1.5 py-0.5 rounded">Süresi Geçmiş</span>
                          ) : y.kalanGun <= azKaldiEsigi(y.field) ? (
                            <span className="text-[10px] bg-orange-100 text-orange-700 px-1.5 py-0.5 rounded">Az Kaldı ({y.kalanGun}g)</span>
                          ) : (
                            <span className="text-[10px] bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded">Yaklaşıyor ({y.kalanGun}g)</span>
                          )}
                          {/* Cevap gelmişse ayrı rozet YOK: sağdaki "Teklifler (3)" düğmesi
                              zaten sayıyı gösteriyor, ikisi aynı bilgiyi tekrarlıyordu.
                              Yalnız henüz cevap yokken bilgi verilir. */}
                          {y.teklifGeldi === 0 && y.teklifIstendi ? (
                            <span className="text-[10px] bg-gray-100 text-gray-600 px-1.5 py-0.5 rounded">Teklif bekleniyor</span>
                          ) : null}
                          {/* RANDEVU ALINDIYSA uyarının yanında görünür: "yaklaşıyor" rozeti
                              kalkmaz (muayene hâlâ yapılmadı) ama iş takibe alınmış olur. */}
                          {y.tip === "Muayene" && y.randevu ? (
                            <span className="text-[10px] bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded whitespace-nowrap"
                              title={`TÜVTÜRK randevusu: ${randevuMetni(y.randevu)}`}>
                              Randevu {randevuMetni(y.randevu)}
                            </span>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell className="px-2 text-center">
                        {/* MUAYENE: randevu TÜVTÜRK'ten alınır (otomatikleştirilemiyor —
                            ilk adımda resimli güvenlik kodu var). Ortak parça: Araçlar >
                            Sigorta & Muayene sayfasındaki düğme de aynısı. */}
                        {y.tip === "Muayene" && (
                          <MuayeneRandevuHucresi
                            aracId={y.aracId} plaka={y.plaka} ruhsatSeriNo={y.ruhsatSeriNo}
                            sehir={y.sehir} randevu={y.randevu} etiket="duzenle"
                            onKaydedildi={loadAll} />
                        )}
                        {(y.tip === "Trafik Sigorta" || y.tip === "Kasko") && (
                          /* Düğmeler işin SIRASIYLA dizili: önce teklif istenir, sonra gelen
                             teklifler karşılaştırılır, en son poliçe girilir. */
                          <div className="flex items-center gap-1 justify-center">
                            <button type="button"
                              onClick={() => teklifDialogAc(y)}
                              className="inline-flex items-center gap-0.5 text-[9px] text-blue-700 bg-blue-50 border border-blue-200 rounded px-1.5 py-0.5 hover:bg-blue-100">
                              Teklif İste
                            </button>
                            {(() => {
                              const tipKey = y.tip === "Kasko" ? "kasko" : "trafik";
                              const grup = sigortaTeklifler.filter((t) => t.arac_id === y.aracId && t.police_tipi === tipKey && !t.police_id);
                              // Rakam TEKLİF sayısı değil, CEVAP VEREN ACENTE sayısı: bir acente tek
                              // mailde 14 firma gönderebiliyor, "(15)" yazınca "15 yerden teklif geldi"
                              // sanılıyordu. Asıl merak edilen kaç acentenin cevap verdiği.
                              const acenteSayisi = new Set(grup.map((t) => t.acente_adi)).size;
                              const enUcuz = grup.length ? Math.min(...grup.map((t) => t.teklif_tutari)) : null;
                              return (
                                <button type="button"
                                  onClick={() => teklifKarsilastirAc(y)}
                                  title={acenteSayisi
                                    ? `${acenteSayisi} acente cevap verdi · ${grup.length} teklif${enUcuz != null ? ` · en uygun ${enUcuz.toLocaleString("tr-TR")} ₺` : ""}`
                                    : "Gelen teklifleri gir/karşılaştır"}
                                  className="inline-flex items-center gap-0.5 text-[9px] text-purple-700 bg-purple-50 border border-purple-200 rounded px-1.5 py-0.5 hover:bg-purple-100">
                                  Teklifler{acenteSayisi ? ` (${acenteSayisi})` : ""}
                                </button>
                              );
                            })()}
                            <button type="button"
                              onClick={() => policeDialogAc(y.aracId, y.tip)}
                              className="inline-flex items-center gap-0.5 text-[9px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5 hover:bg-emerald-100">
                              Poliçe Gir
                            </button>
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div> : null}

        {/* Widget: Yaklaşan Araç Bakımları */}
        {wg("yaklasan_bakim") ? <div id="kart-bakim" className={`bg-white rounded-lg border p-4 ${SPAN[bakimSpan]}`}>
          {/* Baglanti baslik seridinin icine alindi: serit kartin kenarlarina kadar
              uzandigi icin disarida duran link seritten tasiyordu. */}
          <CardHeader icon={AlertTriangle} title="Yaklaşan Araç Bakımları"
            vurgu="turuncu" sayi={yaklasanBakimlar.length}
            sag={
              /* Gerçek <a>: sağ tık "yeni sekmede aç" ve orta tık çalışsın. */
              <Link href="/dashboard/arac-bakim" prefetch={false}
                className="text-[11px] text-orange-700 hover:underline whitespace-nowrap">
                Araç Bakım →
              </Link>
            } />
          {yaklasanBakimlar.length === 0 ? <p className="text-sm text-gray-400">Yaklaşan bakım yok</p> : (
            <div className="max-h-[220px] overflow-y-auto">
              <Table noWrapper className="text-xs">
                <TableHeader>
                  <TableRow className="bg-white">
                    {/* PLAKA SÜTUNU SOLA SABİT: kutu yatay kayıyor, kaydırınca hangi satıra
                        baktığın kayboluyordu. z-30 — sabit başlık (thead z-20) ile sabit sütun
                        kesişiminde plaka başlığı en üstte kalmalı. */}
                    <TableHead className="px-2 text-[10px] sticky left-0 z-30 bg-white">Plaka</TableHead>
                    <TableHead className="px-2 text-[10px]">Marka/Model</TableHead>
                    {/* İKİ SÜTUN DA İKİ SATIR: üstte sayaç (büyük), altında tarihi (küçük).
                        Tarihler ayrı sütunda dururken "hangi tarih neyin tarihi" karışıyordu;
                        yan yana gelince "şu sayaçta / şu tarihte" tek bakışta okunuyor. */}
                    <TableHead className="px-2 text-[10px] text-right">Son Bakım</TableHead>
                    <TableHead className="px-2 text-[10px] text-right">Yapılacak</TableHead>
                    <TableHead className="px-2 text-[10px] text-right">Güncel Km/Sa</TableHead>
                    <TableHead className="px-2 text-[10px] text-center">Durum</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {yaklasanBakimlar.map((b) => {
                    // Durum sütunu tahmini değerden hesaplandığı için gösterilen sayı da o
                    // olmalı; yoksa "11.138 km geçti" yazarken yanında eski rakam durur.
                    const tahmin = tahminiGosterge[b.arac_id];
                    const guncelKm = tahmin ? tahmin.tahmini : b.araclar?.guncel_gosterge ?? null;
                    const birim = b.araclar?.sayac_tipi === "saat" ? "sa" : "km"; // iş makinesi → saat, araç → km
                    const kmGecti = b.kmFark != null && b.kmFark < 0;
                    const tarihGecti = b.kalanGun != null && b.kalanGun < 0;
                    const kritik = kmGecti || tarihGecti;
                    // SOL TIK YOK: tablo okunurken istemeden tıklanıp Araç Bakım sayfasına
                    // gidiliyordu. SAĞ TIK ise işe yarar: o araç için "Yeni bakım kaydı".
                    return (
                      <TableRow
                        key={b.id}
                        // group: sola sabit plaka hücresi satırın vurgusunu alsın (aşağıdaki hücre).
                        className={`group ${kritik ? "bg-red-50" : ""}`}
                        // Sağ tık VE telefonda basılı tutma (hooks/use-uzun-basma): aracı
                        // olmayan satırda hiç bağlanmaz, tarayıcının kendi menüsü kalır.
                        {...uzunBasma((mx, my) => {
                          if (!b.arac_id) return;
                          setBakimMenu({
                            // Menü iki satırlı: alt kenara yapışmasın diye 110px pay bırakılır.
                            x: Math.max(8, Math.min(mx, window.innerWidth - 220)),
                            y: Math.max(8, Math.min(my, window.innerHeight - 110)),
                            aracId: b.arac_id,
                            plaka: b.araclar?.plaka ?? "",
                            // Ertelemek için gereken her şey burada hazırlanır — ekran değişmez.
                            hedef: {
                              bakimId: b.id,
                              plaka: b.araclar?.plaka ?? "",
                              birim,
                              gosterge: guncelKm,
                              arventoMu: !!tahmin,
                              sonrakiKm: b.sonraki_bakim_km,
                              sonrakiTarih: b.sonraki_bakim_tarihi,
                              // Kutuda ertelenmiş araç görünmez; buraya ancak ertelemesi
                              // DÜŞMÜŞ bir araç geri dönebilir — o zaman mevcut dolu gelir.
                              mevcut: ertelemeDurumu(b, { saatMi: birim === "sa", gosterge: guncelKm }),
                            },
                          });
                        }, { aktif: !!b.arac_id, secimKapali: true })}
                      >
                        {/* Sabit hücrenin ZEMİNİ SATIRIN ZEMİNİYLE AYNI olmalı: saydam kalırsa
                            altından kayan sütunlar görünür. Kritik satır kırmızı, diğeri beyaz.
                            z-index VERİLMEZ — bkz. components/ui/table.tsx: pozitif z'li gövde
                            hücresi sabit başlığı örtüyor. */}
                        <TableCell className={`px-2 font-bold text-[#1E3A5F] whitespace-nowrap sticky left-0 transition-colors shadow-[2px_0_3px_rgba(0,0,0,0.08)] ${kritik ? "bg-red-50 group-hover:bg-red-100" : "bg-white group-hover:bg-muted/50"}`}>{b.araclar?.plaka ?? "—"}</TableCell>
                        <TableCell className="px-2 truncate max-w-[140px] text-[11px]">
                          {[b.araclar?.marka, b.araclar?.model].filter(Boolean).join(" ") || "—"}
                        </TableCell>
                        {/* SON BAKIM: bu satırın dayandığı kayıt — o gün okunan sayaç ve tarihi.
                            "Yapılacak" değerinin nereden çıktığı (okunan + aralık) buradan görünür. */}
                        <TableCell className="px-2 text-right tabular-nums whitespace-nowrap">
                          <div className="text-[11px] font-semibold text-[#1E3A5F]">
                            {b.km != null ? b.km.toLocaleString("tr-TR") : "—"}
                          </div>
                          <div className="text-[9px] text-gray-400">{formatTarih(b.bakim_tarihi)}</div>
                        </TableCell>
                        <TableCell className="px-2 text-right tabular-nums whitespace-nowrap">
                          <div className="text-[11px] font-semibold">
                            {b.sonraki_bakim_km != null ? b.sonraki_bakim_km.toLocaleString("tr-TR") : "—"}
                          </div>
                          <div className="text-[9px] text-gray-400">
                            {b.sonraki_bakim_tarihi ? formatTarih(b.sonraki_bakim_tarihi) : "—"}
                          </div>
                        </TableCell>
                        <TableCell className="px-2 text-right tabular-nums text-[11px]">
                          {guncelKm == null ? "—" : tahmin ? (
                            <span className="text-[#C2410C]" title={`Tahmini: ${formatTarih(tahmin.tabanTarih)} okumasındaki ${tahmin.taban.toLocaleString("tr-TR")} ${birim} + Arvento'dan ${tahmin.eklenen.toLocaleString("tr-TR")} ${birim}`}>
                              ~{guncelKm.toLocaleString("tr-TR")}
                            </span>
                          ) : guncelKm.toLocaleString("tr-TR")}
                        </TableCell>
                        <TableCell className="px-2 text-center">
                          <div className="flex flex-col items-center gap-0.5">
                            {b.kmFark != null && (
                              <span className={`text-[10px] font-semibold ${b.kmFark < 0 ? "text-red-600" : b.kmFark <= (birim === "sa" ? 10 : 100) ? "text-red-500" : "text-amber-700"}`}>
                                {b.kmFark < 0 ? `${Math.abs(b.kmFark).toLocaleString("tr-TR")} ${birim} geçti` : `${b.kmFark.toLocaleString("tr-TR")} ${birim} kaldı`}
                              </span>
                            )}
                            {b.kalanGun != null && (
                              <span className={`text-[10px] font-semibold ${b.kalanGun < 0 ? "text-red-600" : b.kalanGun <= 7 ? "text-red-500" : "text-amber-700"}`}>
                                {b.kalanGun < 0 ? `${Math.abs(b.kalanGun)} gün geçti` : `${b.kalanGun} gün kaldı`}
                              </span>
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
        </div> : null}

        {/* Widget: Eksik Yüklenici Veri Girişi — Kasa Defteri'nin hemen altında.
            Sadece bilgi amaçlı: İş Adı / Son Veri Girişi / Eksik Dönem. Buton yok, link yok.
            Kasa Defteri ve Yi-ÜFE ile aynı boyut (yarım kart — xl:col-span-2).
            Şantiye bazlı, canlı hesap: veri girildiğinde otomatik kaybolur. */}
        {wg("eksik_veri_girisi") ? <div id="kart-sgk" className={`bg-white rounded-lg border p-4 ${SPAN[eksikVeriSpan]}`}>
          <div className={`-mx-4 -mt-4 mb-3 flex items-center gap-2 rounded-t-[10px] border-b px-4 pt-3 pb-2 ${(eksikVeriGirisleri?.liste.length ?? 0) === 0 ? "bg-emerald-50 border-emerald-200" : "bg-amber-50 border-amber-200"}`}>
            <AlertTriangle size={16} className="text-amber-700" />
            <h3 className="font-bold text-sm text-[#1E3A5F]">Sgk Primi Girilmemiş İşler</h3>
            {eksikVeriGirisleri && (
              <span className={`ml-auto text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                eksikVeriGirisleri.liste.length === 0
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-red-50 text-red-700"
              }`}>
                {eksikVeriGirisleri.prevLabel} · {eksikVeriGirisleri.liste.length}
              </span>
            )}
          </div>

          {bordroLoading ? (
            <p className="text-sm text-gray-400 animate-pulse">Yükleniyor...</p>
          ) : !eksikVeriGirisleri ? (
            <p className="text-sm text-gray-400">Veri yok.</p>
          ) : eksikVeriGirisleri.liste.length === 0 ? (
            <div className="flex items-center gap-2 py-2 text-emerald-700">
              <CheckCircle2 size={14} className="flex-shrink-0" />
              <p className="text-xs">
                {eksikVeriGirisleri.prevLabel} dönemi için tüm işler güncel.
              </p>
            </div>
          ) : (
            <div className="max-h-[200px] overflow-y-auto">
              <Table noWrapper className="text-xs">
                <TableHeader>
                  <TableRow className="bg-white">
                    <TableHead className="px-2 text-[10px] text-gray-700">İş Adı</TableHead>
                    <TableHead className="px-1 text-[10px] text-gray-700 text-center w-[80px]">
                      Son Veri
                    </TableHead>
                    <TableHead className="px-1 text-[10px] text-gray-700 text-center w-[80px]">
                      Eksik
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {eksikVeriGirisleri.liste.map((row) => (
                    <TableRow key={row.santiyeId}>
                      <TableCell className="px-2 font-medium text-[#1E3A5F] max-w-0 truncate" title={row.santiyeAd}>
                        {row.santiyeAd}
                      </TableCell>
                      <TableCell className="px-1 text-center">
                        {row.sonAy === null ? (
                          <span className="text-[9px] italic text-red-600 font-semibold whitespace-nowrap">
                            Hiç yok
                          </span>
                        ) : (
                          <span className="text-[10px] text-gray-600 tabular-nums whitespace-nowrap">
                            {row.sonAyLabel}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="px-1 text-center">
                        <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold bg-red-100 text-red-700 tabular-nums whitespace-nowrap">
                          {eksikVeriGirisleri.prevLabel}
                        </span>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          {/* Elenen işler sessizce kaybolmasın: kaç iş, neden gösterilmiyor — üstüne gelince adları. */}
          {eksikVeriGirisleri && eksikVeriGirisleri.gizlenen.length > 0 && (
            <p
              className="mt-2 pt-2 border-t text-[10px] text-gray-500 cursor-help"
              title={eksikVeriGirisleri.gizlenen
                .map((g) => `${g.santiyeAd} — ${g.neden}`)
                .join("\n")}
            >
              {(() => {
                const bitmis = eksikVeriGirisleri.gizlenen.filter((g) => g.tur === "bitmis").length;
                const baslamamis = eksikVeriGirisleri.gizlenen.length - bitmis;
                return [
                  bitmis > 0 ? `${bitmis} iş fiilen bitmiş` : null,
                  baslamamis > 0 ? `${baslamamis} iş henüz başlamamış` : null,
                ].filter(Boolean).join(", ") + " — gösterilmiyor.";
              })()}
            </p>
          )}
        </div> : null}

        {/* ▼ İKİ İCRA KARTI YAN YANA — Cevap Bekleyen + Şirkete Açılan Takipler.
            AYRI SATIR, ÇÜNKÜ ÖNCE TAM GENİŞLİK DENENDİ VE ÇOK GENİŞ OLDU: sütunlar
            birbirinden kopuyor, satırın ortası boş kalıyordu. Üçlü satıra dördüncü
            kart olarak sokmak da olmadı — o zaman Kasa ve Eksik Evrak da daralıyordu.
            İkisi birbirinin eşi: biri borçlu bir BAŞKASI olan dosyalar, diğeri borçlu
            ŞİRKETİN KENDİSİ olanlar. Yan yana durmaları konu olarak da doğru. */}
        <div className={`md:col-span-2 xl:col-span-4 ${icraSayi === 0 ? "hidden" : ""}`}>
          <div className={`grid grid-cols-1 gap-4 ${ICKOL[icraSayi]}`}>
            {/* Her kartin kendi id'si: akistaki satir dogru karta gotursun.
                A'da ikisi tek id paylasiyordu, iki ayri defter icin yeterli degil. */}
            {wg("icra_ozet") ? <div id="kart-icra" className="min-w-0"><IcraDashboard onAkis={setIcraAkis} /></div> : null}
            {wg("odeme_emri") ? <div id="kart-odeme" className="min-w-0"><OdemeEmriDashboard onAkis={setOdemeAkis} /></div> : null}
          </div>
        </div>

      </div>
      </div>

      {/* ===================== BİLGİ =====================
          Durum panelleri: okunur, acil değildir. Süreli değiller, bu yüzden
          akışta hiç görünmezler — bu bölüm tamamen istek üzerine açılır. */}
      <BolumKapak icon={LayoutGrid} baslik="Bilgi" sakin
        ipucu="Araç takip, Yİ-ÜFE, kasa, yakıt, bordro, şantiye defteri"
        acik={bilgiAcik} degis={() => setBilgiAcik((v) => !v)} />
      <div className={bilgiAcik ? "" : "hidden"}>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Kasa özeti → aşağıda İcra + Eksik Evrak ile YAN YANA 3'lü satırda gösteriliyor. */}
        {/* Widget 8: Arvento Araç Çalışma — son rapor özeti */}
        {wg("arvento") ? <div className={`md:col-span-1 ${SPAN[arvSpan]}`}>
          <ArventoWidget />
        </div> : null}

        {/* Widget 1: Yi-ÜFE Endeksler (sol üst) — iki kart yan yana */}
        {wg("yiufe") ? <div className={`bg-white rounded-xl border p-4 ${SPAN[yiufeSpan]}`}>
          <div className="flex items-center gap-2 mb-3">
            <TrendingUp size={16} className="text-[#1E3A5F]" />
            <h3 className="font-bold text-xs text-[#1E3A5F]">Yi-ÜFE Endeksler</h3>
          </div>
          {!yiUfeSon.son ? (
            <p className="text-sm text-gray-400">Veri yok</p>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {/* Kart 1: Son ay + bir önceki ay */}
              <div className="bg-gray-50 rounded-lg p-3 border">
                <div className="text-xs text-gray-400 mb-1">{AY_ADLARI[(yiUfeSon.son.ay - 1)] ?? ""} {yiUfeSon.son.yil}</div>
                <div className="text-lg font-bold text-[#1E3A5F] mb-1.5">{formatSayi(yiUfeSon.son.endeks)}</div>
                {yiUfeSon.onceki && (
                  <>
                    <div className="border-t pt-2">
                      <div className="text-xs text-gray-400 mb-1">{AY_ADLARI[(yiUfeSon.onceki.ay - 1)] ?? ""} {yiUfeSon.onceki.yil}</div>
                      <div className="text-sm font-semibold text-gray-600 mb-1">{formatSayi(yiUfeSon.onceki.endeks)}</div>
                    </div>
                    {(() => {
                      const degisim = ((yiUfeSon.son.endeks - yiUfeSon.onceki.endeks) / yiUfeSon.onceki.endeks) * 100;
                      return (
                        <div className={`text-center py-1 rounded-md text-[11px] font-bold ${degisim >= 0 ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>
                          {degisim >= 0 ? "+" : ""}%{formatSayi(degisim)}
                        </div>
                      );
                    })()}
                  </>
                )}
              </div>

              {/* Kart 2: Bir önceki ay + ondan önceki ay */}
              {yiUfeSon.onceki && yiUfeSon.oncekiOncesi ? (
                <div className="bg-gray-50 rounded-lg p-3 border">
                  <div className="text-xs text-gray-400 mb-1">{AY_ADLARI[(yiUfeSon.onceki.ay - 1)] ?? ""} {yiUfeSon.onceki.yil}</div>
                  <div className="text-lg font-bold text-[#1E3A5F] mb-1.5">{formatSayi(yiUfeSon.onceki.endeks)}</div>
                  <div className="border-t pt-2">
                    <div className="text-xs text-gray-400 mb-1">{AY_ADLARI[(yiUfeSon.oncekiOncesi.ay - 1)] ?? ""} {yiUfeSon.oncekiOncesi.yil}</div>
                    <div className="text-sm font-semibold text-gray-600 mb-1">{formatSayi(yiUfeSon.oncekiOncesi.endeks)}</div>
                  </div>
                  {(() => {
                    const degisim = ((yiUfeSon.onceki.endeks - yiUfeSon.oncekiOncesi.endeks) / yiUfeSon.oncekiOncesi.endeks) * 100;
                    return (
                      <div className={`text-center py-1 rounded-md text-[11px] font-bold ${degisim >= 0 ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>
                        {degisim >= 0 ? "+" : ""}%{formatSayi(degisim)}
                      </div>
                    );
                  })()}
                </div>
              ) : (
                <div className="bg-gray-50 rounded-lg p-3 border flex items-center justify-center text-xs text-gray-400">
                  Geçmiş dönem verisi yok
                </div>
              )}
            </div>
          )}
        </div> : null}

        {/* ▼ Kasa + Eksik Evrak — YAN YANA */}
        <div className={`md:col-span-2 xl:col-span-4 ${ucluSayi === 0 ? "hidden" : ""}`}>
          {/* items-start YOK: kartlar aynı boyda bitsin (yukarıdaki nota bakın). */}
          <div className={`grid grid-cols-1 gap-4 ${ICKOL[ucluSayi]}`}>
            {/* Kasa — Kullanıcı Özeti */}
            {wg("kasa_ozet") ? <div className="bg-white rounded-lg border p-3">
              <div className="flex items-center gap-2 mb-2">
                <Wallet size={16} className="text-[#1E3A5F]" />
                <h3 className="font-bold text-xs text-[#1E3A5F]">Kasa — Kullanıcı Özeti</h3>
              </div>
              {kasaLoading ? <p className="text-sm text-gray-400 animate-pulse">Yükleniyor...</p>
              : kasaOzet.length === 0 ? <p className="text-sm text-gray-400">Bu ay işlem yok</p> : (
                <div>
                  <Table className="text-xs">
                    <TableHeader><TableRow>
                      <TableHead className="px-2 text-[10px]">Personel</TableHead>
                      <TableHead className="px-2 text-[10px] text-right">Nakit Bakiye</TableHead>
                    </TableRow></TableHeader>
                    <TableBody>
                      {kasaOzet.map((k) => (
                        <TableRow key={k.personel} className="cursor-pointer hover:bg-blue-50"
                          onClick={() => { window.location.href = `/dashboard/kasa-defteri?personel=${k.personelId}`; }}>
                          <TableCell className="px-2">
                            <div className="font-medium text-[#1E3A5F]">{k.personel}</div>
                            <div className="text-[9px] text-gray-400 mt-0.5">Nakit: {formatSayi(k.nakitHarcama)} | Kart: {formatSayi(k.kartHarcama)}</div>
                          </TableCell>
                          <TableCell className={`px-2 text-right font-bold ${k.nakitBakiye < 0 ? "text-red-600" : "text-[#1E3A5F]"}`}>{formatSayi(k.nakitBakiye)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div> : null}
            {/* Eksik Evrak Numaraları */}
            {wg("eksik_evrak") ? <div className="bg-white rounded-lg border p-4">
          <div className="flex items-center gap-2 mb-3 pb-2 border-b">
            <AlertTriangle size={18} className="text-red-600" />
            <div>
              <h3 className="font-bold text-sm text-red-600">Eksik Evrak Numaraları</h3>
              <p className="text-[10px] text-gray-400">Evrak kayıt numarası eksik — tıklayarak girin</p>
            </div>
          </div>
          {eksikEvraklar.length === 0 ? (<p className="text-sm text-gray-400">Eksik evrak yok</p>) : (
            <div>
            {/* Kişi bazlı özet */}
            <div className="flex flex-wrap gap-2 mb-3 items-center">
              {(() => {
                const kisiSayac = new Map<string, number>();
                for (const e of eksikEvraklar) {
                  const ad = (e.olusturan_id && kullaniciAdlari.get(e.olusturan_id)) || "Bilinmiyor";
                  kisiSayac.set(ad, (kisiSayac.get(ad) ?? 0) + 1);
                }
                return Array.from(kisiSayac.entries())
                  .sort((a, b) => b[1] - a[1])
                  .map(([ad, sayi]) => {
                    const aktif = eksikEvrakKisiFiltre === ad;
                    return (
                      <button
                        key={ad}
                        type="button"
                        onClick={() => setEksikEvrakKisiFiltre(aktif ? null : ad)}
                        title={aktif ? "Filtreyi kaldır" : `Sadece ${ad} listele`}
                        className={`inline-flex items-center gap-1 text-[11px] rounded-full px-2.5 py-0.5 border transition cursor-pointer ${
                          aktif
                            ? "bg-red-600 text-white border-red-700 hover:bg-red-700"
                            : "bg-red-50 text-red-700 border-red-200 hover:bg-red-100"
                        }`}
                      >
                        <User size={12} /> {ad} <span className="font-bold">{sayi} adet</span>
                      </button>
                    );
                  });
              })()}
              {eksikEvrakKisiFiltre && (
                <button
                  type="button"
                  onClick={() => setEksikEvrakKisiFiltre(null)}
                  className="text-[10px] text-gray-500 hover:text-red-600 underline"
                >
                  Filtreyi temizle
                </button>
              )}
            </div>
            <div className="max-h-[200px] overflow-y-auto">
              {/* Firma sütunu kaldırıldı — Tarih sütununun solunda renk şeridi şeklinde gösterilir. */}
              <Table noWrapper className="text-xs">
                <TableHeader><TableRow className="bg-white">
                  <TableHead className="px-2 text-[10px]">Tarih</TableHead>
                  <TableHead className="px-2 text-[10px]">Konu / Muhatap</TableHead>
                  <TableHead className="px-2 text-[10px] text-center">Kayıt No</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {(() => {
                    // Firma id → renk map'i (firmalar state'inden)
                    const ekFirmaRenkMap = new Map<string, string>();
                    for (const f of firmalar) {
                      if (f.renk) ekFirmaRenkMap.set(f.id, f.renk);
                    }
                    return eksikEvraklar
                      .filter((e) => {
                        if (!eksikEvrakKisiFiltre) return true;
                        const ad = (e.olusturan_id && kullaniciAdlari.get(e.olusturan_id)) || "Bilinmiyor";
                        return ad === eksikEvrakKisiFiltre;
                      })
                      .map((e) => {
                        const firmaRengi = e.firma_id ? (ekFirmaRenkMap.get(e.firma_id) ?? null) : null;
                        return (
                    <TableRow key={e.id}>
                      <TableCell className="px-2 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span
                            className="inline-block w-1 self-stretch rounded-full flex-shrink-0"
                            style={{ backgroundColor: firmaRengi ?? "#e5e7eb", minHeight: "1.5rem" }}
                            title={firmaRengi ? `Firma rengi (${e.firmalar?.firma_adi ?? "—"})` : "Firma rengi tanımlı değil"}
                          />
                          {formatTarih(e.evrak_tarihi)}
                        </div>
                      </TableCell>
                      <TableCell className="px-2">
                        <div className="truncate max-w-[150px]" title={e.konu ?? ""}>{e.konu ?? "—"}</div>
                        {e.muhatap && <div className="text-[9px] text-gray-400 truncate max-w-[150px]" title={e.muhatap}>{e.muhatap}</div>}
                      </TableCell>
                      <TableCell className="px-2 text-center">
                        {editEvrakId === e.id ? (
                          <div className="flex items-center gap-1">
                            <input type="text" defaultValue={editEvrakNo} autoFocus
                              data-evrak-edit={e.id}
                              onKeyDown={(ev) => { if (ev.key === "Enter") { const val = (ev.target as HTMLInputElement).value; evrakNoKaydet(e.id, val); } if (ev.key === "Escape") setEditEvrakId(null); }}
                              className="h-6 w-20 text-[10px] border rounded px-1 text-center" />
                            <button type="button" onClick={() => {
                              const el = document.querySelector(`[data-evrak-edit="${e.id}"]`) as HTMLInputElement | null;
                              if (el) evrakNoKaydet(e.id, el.value);
                            }} className="text-emerald-600"><CheckCircle2 size={14} /></button>
                          </div>
                        ) : (
                          <button type="button" onClick={() => { setEditEvrakId(e.id); setEditEvrakNo(""); }}
                            className="text-[10px] text-red-500 bg-red-50 border border-red-200 rounded px-2 py-0.5 hover:bg-red-100">
                            Numara Gir
                          </button>
                        )}
                      </TableCell>
                    </TableRow>
                        );
                      });
                  })()}
                </TableBody>
              </Table>
            </div>
            </div>
          )}
        </div> : null}
          </div>
        </div>

        {/* Widget 4: Depo Yakıt Durumu — kart tabanlı */}
        {wg("depo_yakit") ? <div className="bg-white rounded-lg border p-4 md:col-span-2 xl:col-span-4">
          <CardHeader icon={Fuel} title="Şantiye Yakıt Stokları" />
          {depoOzet.length === 0 ? <p className="text-sm text-gray-400">Depo verisi yok</p> : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
              {depoOzet.map((d) => {
                // Yüzde = anlık stok / depo kapasitesi (kapasite yoksa 0)
                const yuzde = d.depoKapasitesi > 0 ? Math.round((d.stok / d.depoKapasitesi) * 100) : 0;
                const barColor = yuzde > 60 ? "bg-emerald-500" : yuzde > 30 ? "bg-blue-500" : yuzde > 10 ? "bg-amber-500" : "bg-red-500";
                const badgeColor = yuzde > 60 ? "bg-emerald-600" : yuzde > 30 ? "bg-blue-600" : yuzde > 10 ? "bg-amber-600" : "bg-red-600";
                return (
                  <div key={d.santiye} className="bg-gray-50 rounded-lg border p-3 cursor-pointer hover:bg-blue-50 transition-colors"
                    onClick={() => router.push(`/dashboard/yakit?santiye=${d.santiyeId}`)}>
                    <div className="flex items-start gap-3">
                      <div className={`${badgeColor} text-white text-xs font-bold rounded-lg w-12 h-12 flex items-center justify-center flex-shrink-0`}>
                        {yuzde}%
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-semibold text-[#1E3A5F] truncate" title={d.santiye}>{d.santiye}</div>
                        <div className="text-[10px] text-gray-400 mt-0.5">
                          {formatSayi(d.stok, 0)} Lt / {d.depoKapasitesi > 0 ? `${formatSayi(d.depoKapasitesi, 0)} Lt` : "kapasite yok"}
                        </div>
                        <div className="flex items-center gap-2 mt-1.5">
                          <div className="flex-1 h-2 bg-gray-200 rounded-full overflow-hidden">
                            <div className={`h-full ${barColor} rounded-full transition-all`} style={{ width: `${Math.min(yuzde, 100)}%` }} />
                          </div>
                          <span className="text-[9px] text-gray-400">{yuzde}%</span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div> : null}

        {/* Widget 5: Son Yakıt Alımları */}
        {wg("son_yakit") ? <div className="bg-white rounded-lg border p-4 md:col-span-2 xl:col-span-4">
          <CardHeader icon={Fuel} title="Son Yakıt Alımları" color="text-emerald-700" />
          {sonAlimlar.length === 0 ? <p className="text-sm text-gray-400">Alım verisi yok</p> : (
            <>
              <Table className="text-xs">
                <TableHeader><TableRow>
                  <TableHead className="px-2 text-[10px]">Tarih</TableHead>
                  <TableHead className="px-2 text-[10px]">Tedarikçi</TableHead>
                  <TableHead className="px-2 text-[10px]">Şantiye</TableHead>
                  <TableHead className="px-2 text-[10px] text-right">Miktar</TableHead>
                  <TableHead className="px-2 text-[10px] text-right">B.Fiyat</TableHead>
                  <TableHead className="px-2 text-[10px] text-right">Toplam</TableHead>
                  <TableHead className="px-2 text-[10px] text-center w-[40px]"></TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {sonAlimlar.slice(0, sonAlimGoster).map((a) => (
                    <TableRow key={a.id}>
                      <TableCell className="px-2 whitespace-nowrap">{formatTarih(a.tarih)}</TableCell>
                      <TableCell className="px-2 truncate max-w-[100px]">{a.tedarikci_firma ?? "—"}</TableCell>
                      <TableCell className="px-2 truncate max-w-[100px]">{santMap.get(a.santiye_id) ?? "—"}</TableCell>
                      <TableCell className="px-2 text-right">{formatSayi(a.miktar_lt, 0)}</TableCell>
                      <TableCell className="px-2 text-right tabular-nums">{formatSayi(a.birim_fiyat, 2)}</TableCell>
                      <TableCell className="px-2 text-right font-semibold">{formatSayi(a.miktar_lt * a.birim_fiyat)}</TableCell>
                      <TableCell className="px-2 text-center">
                        {yakitDuzenle && (
                          <button type="button" onClick={() => alimDuzenleAc(a)} className="p-1 text-gray-400 hover:text-blue-600"><Pencil size={12} /></button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {/* Pagination — 4'erli aç/kapa */}
              {sonAlimlar.length > 4 && (
                <div className="flex items-center justify-center gap-2 mt-2 pt-2 border-t">
                  {sonAlimGoster > 4 && (
                    <button
                      type="button"
                      onClick={() => setSonAlimGoster((g) => Math.max(4, g - 4))}
                      className="inline-flex items-center gap-1 text-[11px] text-gray-500 hover:text-[#1E3A5F] hover:bg-gray-50 rounded-full px-2.5 py-1 transition"
                      title="4 kayıt gizle"
                    >
                      <ChevronUp size={14} />
                      Daha az
                    </button>
                  )}
                  {sonAlimGoster < sonAlimlar.length && (
                    <button
                      type="button"
                      onClick={() => setSonAlimGoster((g) => Math.min(sonAlimlar.length, g + 4))}
                      className="inline-flex items-center gap-1 text-[11px] text-[#1E3A5F] hover:bg-blue-50 rounded-full px-2.5 py-1 font-medium transition"
                      title="4 kayıt daha göster"
                    >
                      <ChevronDown size={14} />
                      4 kayıt daha ({sonAlimGoster}/{sonAlimlar.length})
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div> : null}

        {/* Widget: Bordro Takibi — Şantiye bazlı mali tablo */}
        {wg("bordro_ozet") ? <div className="bg-white rounded-lg border p-4 md:col-span-2 xl:col-span-4">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2 flex-wrap">
              <MapPin size={16} className="text-[#1E3A5F]" />
              <h3 className="font-bold text-sm text-[#1E3A5F]">Bordro Takibi — Şantiye Özeti</h3>
              <span className="text-xs text-gray-400">{bordroOzet?.ayLabel ?? "—"}</span>
              {bordroOzet && (
                <>
                  <span className="text-[10px] text-gray-300">•</span>
                  <span className="text-[10px] text-gray-500">
                    <span className="font-semibold text-[#1E3A5F]">{bordroOzet.satirlar.length}</span> şantiye
                  </span>
                  <span className="text-[10px] text-gray-300">•</span>
                  <span className="text-[10px] text-gray-500">
                    <span className="font-semibold text-[#1E3A5F]">{bordroOzet.toplamKisi}</span> kişi
                  </span>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => router.push("/dashboard/iscilik-takibi")}
              className="text-[10px] text-[#1E3A5F] hover:text-[#F97316] underline whitespace-nowrap"
            >
              Detay sayfası →
            </button>
          </div>

          {bordroLoading ? (
            <p className="text-sm text-gray-400 animate-pulse">Yükleniyor...</p>
          ) : !bordroOzet || bordroOzet.satirlar.length === 0 ? (
            <p className="text-sm text-gray-400 py-4 text-center">Bu ay aktif şantiye yok.</p>
          ) : (
            <div>
              {/* containerClassName: shadcn Table varsayılanı "overflow-auto max-h-[75vh]" —
                  bu iç dikey scrollbar üretiyordu. max-h-none ile yükseklik sınırı kalkar
                  (tablo kaç iş varsa o kadar uzar, iç dikey scrollbar olmaz). Masaüstünde
                  (md+) overflow-visible → kapsayıcı scroll bağlamı oluşturmaz, böylece
                  thead'in sticky top-0'ı sayfa scroll'una (#dashboard-main) sabitlenir.
                  Mobilde overflow-auto kalır (geniş tablo için yatay kaydırma). */}
              {/* max-h-none: iç dikey scrollbar yok (tablo tam uzar). md:overflow-visible:
                  masaüstünde yatay scrollbar da olmaz. Başlık SABİTLENMİYOR (static) —
                  dashboard bir bütün olarak kaydığı için sticky başlık satırların üzerinde
                  uçuşup "saçmalıyordu"; düz başlık tabloyla birlikte kayar, kaymaz/uçuşmaz. */}
              <Table className="text-xs" containerClassName="max-h-none md:overflow-visible">
                {/* Inline style ile KESİN static — shadcn TableHeader varsayılan "sticky top-0"i
                    ezilir. Dashboard widget'ında başlık sabitlenmez, tabloyla birlikte kayar. */}
                <TableHeader className="static" style={{ position: "static" }}>
                  <TableRow className="bg-gray-50 hover:bg-gray-50">
                    {/* Şantiye sütunu mobilde yatay kaydırmada solda sabit (sticky left-0). */}
                    <TableHead className="px-2 text-[10px] text-gray-600 sticky left-0 z-10 bg-gray-50">Şantiye</TableHead>
                    <TableHead className="px-2 text-[10px] text-gray-600 text-center">Kişi</TableHead>
                    <TableHead className="px-2 text-[10px] text-gray-600 text-center">Bu Ay Gün</TableHead>
                    <TableHead className="px-2 text-[10px] text-gray-600 text-right">
                      Yatması Gereken<br/>
                      {/* "(işçilik primi)" alt yazısının yerine tahmini FF anahtarı kondu.
                          Tutar YAZILMIYOR: tüm şantiyelerin tahmini farkının toplamı tek
                          başına anlamsız bir rakam (yüz milyonlar) ve başlıkta kafa
                          karıştırıyordu. Tıklanınca üstü çizilir, hesap onsuz yapılır. */}
                      {bordroOzet.toplamTahminiFF > 0 ? (
                        <button
                          type="button"
                          onClick={() => setTahminiFFKapali((v) => !v)}
                          title={tahminiFFKapali
                            ? "Tahmini fiyat farkı hesap DIŞI. Dâhil etmek için tıklayın."
                            : "Tahmini fiyat farkı hesaba DÂHİL. Çıkarmak için tıklayın."}
                          className={`block w-full text-right text-[8px] font-normal ${
                            tahminiFFKapali
                              ? "text-gray-300 line-through decoration-red-400"
                              : "text-purple-500 hover:text-purple-700"
                          }`}
                        >
                          tahmini fiyat farkı
                        </button>
                      ) : (
                        <span className="text-[8px] text-gray-400 font-normal">(işçilik primi)</span>
                      )}
                    </TableHead>
                    <TableHead className="px-2 text-[10px] text-gray-600 text-right">Yatan Prim</TableHead>
                    <TableHead className="px-2 text-[10px] text-gray-600 text-right">Tahmini Bordro<br/><span className="text-[8px] text-gray-300 font-normal">(bu ay ödenecek)</span></TableHead>
                    <TableHead className="px-2 text-[10px] text-gray-600 text-right">Kalan<br/><span className="text-[8px] text-gray-400 font-normal">(gereken − yatan − tahmin)</span></TableHead>
                    <TableHead className="px-2 text-[10px] text-gray-600 text-center">Durum</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {bordroOzet.satirlar.map((row) => {
                    // Kalan: Yatması gereken'den hem yatan'ı hem tahmini bordro'yu düş
                    // Tahmini FF anahtarı TÜM sütunları etkiler: kalan, oran, durum, gösterim.
                    const gereken = yatmasiGerekenFor(row);
                    const kalan = gereken - row.yatanPrim - row.tahminiBordro;
                    // Durum oranı: KALAN'a göre hesaplanır (tahmini bordro dahil).
                    //   Tamamlanma = (Yatması Gereken − Kalan) / Yatması Gereken × 100
                    //              = (Yatan + Tahmini Bordro) / Yatması Gereken × 100
                    const odenmisOran = gereken > 0
                      ? Math.max(0, ((gereken - kalan) / gereken) * 100)
                      : 0;
                    const oranKap = Math.min(odenmisOran, 100);
                    // Renk eşikleri:
                    //   %100+   "Tamamlandı"          → kırmızı
                    //   %80-99  "Tamamlanmak üzere"   → kırmızı
                    //   %40-79  "Yarı yolda"          → amber
                    //   %1-39   "Başlangıç"           → yeşil
                    //   %0      "Hiç yatmamış"        → yeşil
                    const barRenk =
                      gereken === 0 ? "bg-gray-300" :
                      odenmisOran >= 80 ? "bg-red-500" :
                      odenmisOran >= 40 ? "bg-amber-500" : "bg-emerald-500";
                    const etiket =
                      gereken === 0 ? "Tanımsız" :
                      odenmisOran >= 100 ? "Tamamlandı" :
                      odenmisOran >= 80 ? "Tamamlanmak üzere" :
                      odenmisOran >= 40 ? "Yarı yolda" :
                      odenmisOran > 0 ? "Başlangıç" : "Hiç yatmamış";
                    // Mobil için 22 karakter kısaltma. Masaüstünde tam ad gösterilir.
                    // CSS responsive ile iki ayrı span — md breakpoint'i kullanır (≥768px masaüstü).
                    const santiyeKisa = row.santiyeAd.length > 22
                      ? row.santiyeAd.slice(0, 22) + "..."
                      : row.santiyeAd;
                    return (
                      // group: sola SABİT şantiye hücresinin kendi beyaz zemini var, satır
                      // grileşirken o hücre beyaz kalıyordu — iş adı vurgunun dışında duruyordu.
                      // Hücre artık group-hover ile satırla aynı griye dönüyor.
                      <TableRow key={row.santiyeId} className="group hover:bg-gray-200">
                        {/* Şantiye sütunu sticky — sağa-sola scroll'da solda sabit kalır.
                            Mobile'da diğer sütunlara kayarken şantiye adı her zaman görünür. */}
                        <TableCell className="px-2 py-1.5 sticky left-0 bg-white group-hover:bg-gray-200 transition-colors">
                          {/* Şantiye adının solunda firma rengi şeridi (İşçilik Durum Raporu pattern'i). */}
                          <div className="flex items-center gap-2">
                            <span
                              className="inline-block w-1 self-stretch rounded-full flex-shrink-0"
                              style={{ backgroundColor: row.firmaRengi ?? "#e5e7eb", minHeight: "1.5rem" }}
                              title={row.firmaRengi ? "Firma rengi" : "Firma rengi tanımlı değil"}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="font-medium text-[#1E3A5F]" title={row.santiyeAd}>
                                {/* Mobil (<768px): 22 karakter kısaltma. Masaüstü (≥768px): tam ad */}
                                <span className="md:hidden">{santiyeKisa}</span>
                                <span className="hidden md:inline">{row.santiyeAd}</span>
                              </div>
                              {row.iscilikOrani > 0 && (() => {
                                // Şantiye adı altındaki ufak silik bilgi satırı.
                                // Mobil (<768px): sadece son kelime "sözleşme" → "sözl" olarak kısaltılır,
                                // diğer kısımlar (% işçilik, tutar) olduğu gibi görünür.
                                // Masaüstü (≥768px): tam metin gösterilir.
                                const altBilgi = `%${formatSayi(row.iscilikOrani, 1)} işçilik · ${formatSayi(row.sozlesmeBedeli, 0)} ₺ sözleşme`;
                                const altBilgiKisa = altBilgi.replace(/sözleşme$/, "sözl");
                                return (
                                  <div className="text-[9px] text-gray-400" title={altBilgi}>
                                    <span className="md:hidden">{altBilgiKisa}</span>
                                    <span className="hidden md:inline">{altBilgi}</span>
                                  </div>
                                );
                              })()}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="px-2 py-1.5 text-center font-semibold tabular-nums text-[#1E3A5F]">
                          {row.kisi}
                        </TableCell>
                        <TableCell className="px-2 py-1.5 text-center tabular-nums text-emerald-700 font-semibold">
                          {formatSayi(row.gun, 0)}
                        </TableCell>
                        <TableCell className="px-2 py-1.5 text-right tabular-nums">
                          {gereken > 0 ? (
                            <span className="text-[#1E3A5F] font-semibold">{formatSayi(gereken, 0)} ₺</span>
                          ) : (
                            <span className="text-gray-300 italic text-[10px]">tanımsız</span>
                          )}
                        </TableCell>
                        <TableCell className="px-2 py-1.5 text-right tabular-nums">
                          <span className="text-emerald-700">{formatSayi(row.yatanPrim, 0)} ₺</span>
                        </TableCell>
                        <TableCell
                          className="px-2 py-1.5 text-right tabular-nums"
                          title={row.tahminiBordro > 0
                            ? (row.tahminiOnceki > 0
                                ? `Bu ay: ${formatSayi(row.tahminiBuAy, 0)} ₺ + Önceki aylardan: ${formatSayi(row.tahminiOnceki, 0)} ₺ = ${formatSayi(row.tahminiBordro, 0)} ₺`
                                : `Bu ay: ${formatSayi(row.tahminiBuAy, 0)} ₺`)
                            : (bordroOzet.gunlukUcret > 0 ? "Tahmini bordro: 0 ₺" : "Günlük ücret tanımlı değil")}
                        >
                          {row.tahminiBordro > 0 ? (
                            <span className="text-gray-400">{formatSayi(row.tahminiBordro, 0)} ₺</span>
                          ) : (
                            <span className="text-gray-300 italic text-[10px]">—</span>
                          )}
                        </TableCell>
                        <TableCell
                          className="px-2 py-1.5 text-right tabular-nums font-semibold"
                          title={gereken > 0
                            ? `${formatSayi(gereken, 0)} − ${formatSayi(row.yatanPrim, 0)} − ${formatSayi(row.tahminiBordro, 0)} = ${formatSayi(kalan, 0)} ₺`
                            : undefined}
                        >
                          {gereken > 0 ? (
                            // Renkler tersine: eksik (kalan>0) → YEŞİL, fazla yatım (kalan<0) → KIRMIZI
                            <span className={kalan > 0 ? "text-emerald-700" : "text-red-600"}>
                              {kalan > 0 ? formatSayi(kalan, 0) : `-${formatSayi(-kalan, 0)}`} ₺
                            </span>
                          ) : (
                            <span className="text-gray-300 italic text-[10px]">—</span>
                          )}
                        </TableCell>
                        <TableCell className="px-2 py-1.5">
                          {gereken === 0 ? (
                            <div className="text-[9px] text-gray-400 italic text-center">tanımsız</div>
                          ) : (
                            <div className="min-w-[110px]">
                              <div className="flex items-center justify-between text-[9px] mb-0.5">
                                <span className={
                                  odenmisOran >= 80 ? "text-red-700 font-semibold" :
                                  odenmisOran >= 40 ? "text-amber-700" : "text-emerald-700"
                                }>{etiket}</span>
                                <span className="text-gray-500 tabular-nums">%{formatSayi(odenmisOran, 0)}</span>
                              </div>
                              <div className="h-1.5 w-full bg-gray-200 rounded-full overflow-hidden">
                                <div
                                  className={`h-full ${barRenk} transition-all`}
                                  style={{ width: `${oranKap}%` }}
                                />
                              </div>
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
                {/* Toplam satırı */}
                <tfoot className="bg-gray-50 border-t-2 border-gray-200">
                  <tr className="font-bold">
                    <td className="px-2 py-2 text-[11px] text-[#1E3A5F] sticky left-0 z-10 bg-gray-50">
                      TOPLAM
                      <span className="text-[9px] text-gray-400 font-normal ml-1">({bordroOzet.satirlar.length} şantiye)</span>
                    </td>
                    <td className="px-2 py-2 text-center text-[11px] text-[#1E3A5F] tabular-nums">
                      {bordroOzet.toplamKisi}
                    </td>
                    <td className="px-2 py-2 text-center text-[11px] text-emerald-700 tabular-nums">
                      {formatSayi(bordroOzet.satirlar.reduce((s, r) => s + r.gun, 0), 0)}
                    </td>
                    <td className="px-2 py-2 text-right text-[11px] text-[#1E3A5F] tabular-nums">
                      {formatSayi(yatmasiGerekenFor({ yatmasiGereken: bordroOzet.toplamYatmasiGereken, yatmasiGerekenTahminsiz: bordroOzet.toplamYatmasiGerekenTahminsiz }), 0)} ₺
                    </td>
                    <td className="px-2 py-2 text-right text-[11px] text-emerald-700 tabular-nums">
                      {formatSayi(bordroOzet.toplamYatan, 0)} ₺
                    </td>
                    <td className="px-2 py-2 text-right text-[11px] tabular-nums">
                      {bordroOzet.toplamBordro > 0 ? (
                        <span className="text-gray-500">{formatSayi(bordroOzet.toplamBordro, 0)} ₺</span>
                      ) : (
                        <span className="text-gray-300 italic text-[10px]">—</span>
                      )}
                    </td>
                    <td className="px-2 py-2 text-right text-[11px] tabular-nums">
                      {(() => {
                        // Kalan = Yatması gereken - Yatan - Tahmini bordro
                        const tk = yatmasiGerekenFor({ yatmasiGereken: bordroOzet.toplamYatmasiGereken, yatmasiGerekenTahminsiz: bordroOzet.toplamYatmasiGerekenTahminsiz }) - bordroOzet.toplamYatan - bordroOzet.toplamBordro;
                        return (
                          // Renkler tersine: eksik (tk>0) → yeşil, fazla yatım (tk<0) → kırmızı
                          <span className={tk > 0 ? "text-emerald-700" : "text-red-600"}>
                            {tk > 0 ? formatSayi(tk, 0) : `-${formatSayi(-tk, 0)}`} ₺
                          </span>
                        );
                      })()}
                    </td>
                    <td className="px-2 py-2">
                      {bordroOzet.toplamYatmasiGereken > 0 && (() => {
                        // Kalan = gereken - yatan - tahmini bordro → tamamlanma = (yatan + tahmin) / gereken
                        const tg = yatmasiGerekenFor({ yatmasiGereken: bordroOzet.toplamYatmasiGereken, yatmasiGerekenTahminsiz: bordroOzet.toplamYatmasiGerekenTahminsiz });
                        const tk = tg - bordroOzet.toplamYatan - bordroOzet.toplamBordro;
                        const oran = Math.max(0, ((tg - tk) / tg) * 100);
                        const oranKap = Math.min(oran, 100);
                        const barRenk =
                          oran >= 80 ? "bg-red-500" :
                          oran >= 40 ? "bg-amber-500" : "bg-emerald-500";
                        return (
                          <div className="min-w-[110px]">
                            <div className="text-[9px] text-gray-500 text-right tabular-nums mb-0.5">
                              %{formatSayi(oran, 0)} tamamlandı
                            </div>
                            <div className="h-1.5 w-full bg-gray-200 rounded-full overflow-hidden">
                              <div className={`h-full ${barRenk}`} style={{ width: `${oranKap}%` }} />
                            </div>
                          </div>
                        );
                      })()}
                    </td>
                  </tr>
                </tfoot>
              </Table>
              <div className="text-[9px] text-gray-400 text-right mt-1.5 px-2">
                Tahmini bordro: son ödenen aydan sonraki tüm aylar (Bordro Takibi sayfasıyla aynı hesap).
                Personel brüt ücreti varsa onu, yoksa yıllık günlük ücreti kullanır
                {bordroOzet.gunlukUcret > 0 && <> ({bugun.getFullYear()}: <span className="font-semibold">{formatSayi(bordroOzet.gunlukUcret, 0)} ₺/gün</span>)</>}
                .
              </div>
            </div>
          )}
        </div> : null}

        {/* Widget 7: Şantiye Günlük Defteri — Son 5 Gün */}
        {wg("santiye_defteri") ? <div className="md:col-span-2 xl:col-span-4">
          <div className="flex items-center gap-2 mb-3">
            <NotebookPen size={18} className="text-[#1E3A5F]" />
            <h3 className="font-bold text-sm text-[#1E3A5F]">Şantiye Günlük Defteri (Son 5 Gün)</h3>
          </div>
          {defterLoading ? (
            <div className="bg-white rounded-lg border p-6">
              <div className="space-y-3">
                {[...Array(3)].map((_, i) => (
                  <div key={i} className="flex gap-3">
                    <div className="h-4 w-20 bg-gray-200 rounded animate-pulse" />
                    <div className="h-4 flex-1 bg-gray-100 rounded animate-pulse" />
                  </div>
                ))}
              </div>
            </div>
          ) : defterDetaylar.length === 0 ? (
            <div className="bg-white rounded-lg border p-8 text-center text-gray-400 text-sm">Defter verisi yok</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {defterDetaylar.map((det) => (
                <div key={det.santiye_id} className="bg-white rounded-lg border">
                  {/* Şantiye başlığı */}
                  <div className="px-4 py-2 border-b bg-gray-50 rounded-t-lg">
                    <div className="flex items-center gap-2">
                      <MapPin size={14} className="text-blue-600" />
                      <span className="text-xs font-bold text-[#1E3A5F]">{det.santiye_adi}</span>
                    </div>
                  </div>
                  {/* Günler — 5 gün scrollbar olmadan tam görünsün */}
                  <div className="divide-y">
                    {det.gunler.map((gun) => {
                      const d = new Date(gun.tarih + "T00:00:00");
                      const gunAdi = ["Pazar","Pazartesi","Salı","Çarşamba","Perşembe","Cuma","Cumartesi"][d.getDay()];
                      const tarihStr = `${String(d.getDate()).padStart(2,"0")} ${AY_ADLARI[d.getMonth()]} ${d.getFullYear()}`;
                      return (
                        <div key={gun.tarih} className="px-4 py-2.5">
                          <div className="flex items-center justify-between mb-1">
                            <div className="flex items-center gap-2">
                              <Calendar size={12} className="text-blue-500" />
                              <span className="text-xs font-semibold text-gray-700">{tarihStr}</span>
                            </div>
                            <button type="button" onClick={() => defterPdfOnizle(det.santiye_adi, gun)}
                              className="text-gray-300 hover:text-blue-600" title="PDF Ön İzleme"><Eye size={14} /></button>
                          </div>
                          {gun.hava && <div className="text-[10px] text-emerald-600 mb-1">{gun.hava}</div>}
                          {gun.kayitlar.map((k, ki) => (
                            <div key={ki} className="flex items-start gap-1 mt-1">
                              <User size={10} className="text-orange-500 mt-0.5 flex-shrink-0" />
                              <div className="text-[10px]">
                                <span className="font-semibold text-orange-600">{k.yazan}</span>
                                <span className="text-gray-500"> — {k.icerik.length > 80 ? k.icerik.substring(0, 80) + "..." : k.icerik}</span>
                              </div>
                            </div>
                          ))}
                          {gun.kayitlar.length === 0 && <div className="text-[10px] text-gray-300 italic">Kayıt yok</div>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div> : null}

      </div>
      </div>

      {/* Şantiye Defteri Ön İzleme — sayfa içi modal (mobilde satır kaydıran okunabilir görünüm) */}
      {defterPdfData && (
        <div className="fixed inset-0 z-[100] bg-black/80 flex flex-col" onClick={defterPdfKapat}>
          <div className="bg-[#1E3A5F] text-white px-4 py-2 flex items-center justify-between gap-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <Eye size={18} className="flex-shrink-0" />
              <span className="text-sm font-medium truncate">{defterPdfBaslik}</span>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              <button
                type="button"
                onClick={() => { if (defterPdfDoc) defterPdfDoc.save(`santiye-defteri-${defterPdfBaslik.replace(/[^\w]+/g, "-")}.pdf`); }}
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 rounded text-xs font-medium flex items-center gap-1.5"
                title="PDF İndir"
              >
                <FileDown size={14} /> PDF
              </button>
              <button type="button" onClick={defterPdfKapat} className="p-1.5 hover:bg-white/10 rounded" title="Kapat">
                <X size={18} />
              </button>
            </div>
          </div>
          {/* İçerik — ekran genişliğine göre satır kaydırır, yatay scroll yok */}
          <div className="flex-1 overflow-y-auto bg-gray-100 p-3" onClick={(e) => e.stopPropagation()}>
            <div className="mx-auto max-w-2xl bg-white rounded-lg shadow border">
              <div className="text-center border-b py-3 px-4">
                <h2 className="font-bold text-sm text-[#1E3A5F] tracking-wide">ŞANTİYE GÜNLÜK DEFTERİ</h2>
                <p className="text-xs text-gray-500 mt-0.5">{defterPdfData.santiyeAdi}</p>
              </div>
              <div className="grid grid-cols-2 text-xs border-b">
                <div className="px-3 py-2 border-r">
                  <span className="block text-[10px] font-bold text-gray-500">TARİH ve GÜN</span>
                  <span className="font-semibold">{defterPdfData.tarihStr} {defterPdfData.gunAdi}</span>
                </div>
                <div className="px-3 py-2">
                  <span className="block text-[10px] font-bold text-gray-500">SAYFA NO</span>
                  <span className="font-semibold text-[#1E3A5F]">{defterPdfData.gun.sayfaNo || "—"}</span>
                </div>
              </div>
              <div className="px-3 py-2 border-b text-xs">
                <span className="text-[10px] font-bold text-gray-500">HAVA DURUMU: </span>
                <span className="font-semibold">{defterPdfData.gun.hava || "—"}</span>
              </div>
              <div className="px-4 py-3 space-y-2 min-h-[200px]">
                {defterPdfData.gun.kayitlar.length === 0 ? (
                  <p className="text-sm text-gray-400 italic text-center py-6">Bu güne ait kayıt yok.</p>
                ) : (
                  defterPdfData.gun.kayitlar.map((k, i) => (
                    <div key={i} className="text-sm text-gray-800 leading-relaxed border-b border-gray-100 pb-2 last:border-0">
                      <span className="text-gray-400 mr-1">•</span>
                      <span className="break-words">{k.icerik}</span>
                      {k.yazan && <span className="text-[11px] text-gray-400 italic"> — {k.yazan}</span>}
                    </div>
                  ))
                )}
              </div>
              <div className="grid grid-cols-3 text-[10px] font-bold text-gray-500 text-center border-t">
                <div className="border-r py-3">ŞANTİYE ŞEFİ</div>
                <div className="border-r py-3">MÜTEAHHİT</div>
                <div className="py-3">KONTROL MÜHENDİSİ</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Yakıt Alım Düzenleme Dialog */}
      <Dialog open={!!editAlim} onOpenChange={(o) => !o && setEditAlim(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Yakıt Alımı Düzenle</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1">
              <Label className="text-xs">Tarih</Label>
              <input type="date" value={eaTarih} onChange={(e) => setEaTarih(e.target.value)}
                className="h-9 w-full rounded-lg border border-input bg-white px-3 text-sm outline-none" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Tedarikçi Firma</Label>
              <input type="text" value={eaTedarikci} onChange={(e) => setEaTedarikci(e.target.value)}
                className="h-9 w-full rounded-lg border border-input bg-white px-3 text-sm outline-none" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Şantiye</Label>
              <select value={eaSantiye} onChange={(e) => setEaSantiye(e.target.value)}
                className="h-9 w-full rounded-lg border border-input bg-white px-3 text-sm outline-none">
                <option value="">Seçiniz</option>
                {santiyeler.map((s) => <option key={s.id} value={s.id}>{s.is_adi}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Miktar (Lt)</Label>
                <input type="text" inputMode="decimal" value={eaMiktar}
                  onChange={(e) => {
                    const v = formatParaInput(e.target.value);
                    setEaMiktar(v);
                    const m = parseParaInput(v);
                    const bf = parseParaInput(eaBirimFiyat);
                    if (m > 0 && bf > 0) setEaToplam(formatParaInput((m * bf).toFixed(2).replace(".", ",")));
                  }}
                  className="h-9 w-full rounded-lg border border-input bg-white px-3 text-sm outline-none" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Birim Fiyat (TL)</Label>
                <input type="text" inputMode="decimal" value={eaBirimFiyat}
                  onChange={(e) => {
                    const v = formatParaInput(e.target.value, 6);
                    setEaBirimFiyat(v);
                    const m = parseParaInput(eaMiktar);
                    const bf = parseParaInput(v);
                    if (m > 0 && bf > 0) setEaToplam(formatParaInput((m * bf).toFixed(2).replace(".", ",")));
                  }}
                  className="h-9 w-full rounded-lg border border-input bg-white px-3 text-sm outline-none" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Toplam Tutar (TL)</Label>
                <input type="text" inputMode="decimal" value={eaToplam}
                  onChange={(e) => {
                    const v = formatParaInput(e.target.value);
                    setEaToplam(v);
                    const m = parseParaInput(eaMiktar);
                    const t = parseParaInput(v);
                    if (m > 0 && t > 0) setEaBirimFiyat(formatParaInput((t / m).toFixed(6).replace(".", ","), 6));
                  }}
                  className="h-9 w-full rounded-lg border border-input bg-white px-3 text-sm outline-none" />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Not</Label>
              <input type="text" value={eaNotu} onChange={(e) => setEaNotu(e.target.value)}
                className="h-9 w-full rounded-lg border border-input bg-white px-3 text-sm outline-none" />
            </div>
            <div className="flex gap-2 justify-end pt-2">
              <Button variant="outline" onClick={() => setEditAlim(null)}>İptal</Button>
              <Button className="bg-emerald-600 hover:bg-emerald-700 text-white" onClick={alimDuzenleKaydet} disabled={eaSaving}>
                {eaSaving ? "Kaydediliyor..." : "Güncelle"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Vazgeç onayı — araç+tip'i sigorta takibinden çıkar (dashboard'dan kalksın) */}
      <AlertDialog open={vazgecOnayAcik} onOpenChange={setVazgecOnayAcik}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Emin misiniz?</AlertDialogTitle>
            <AlertDialogDescription>
              <b>{araclar.find((a) => a.id === policeAracId)?.plaka ?? "Bu araç"}</b> için{" "}
              <b>kasko istemiyorum</b> olarak işaretlenecek. Bu araç, dashboard&apos;daki yaklaşan <b>kasko</b>
              {" "}uyarısından kaldırılacak (trafik/muayene etkilenmez). İstediğinizde kasko poliçesi girerek tekrar takibe alabilirsiniz.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Hayır</AlertDialogCancel>
            <AlertDialogAction onClick={vazgecOnayla} className="bg-red-600 hover:bg-red-700">Evet, kasko istemiyorum</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Poliçe Ekle Dialog */}
      <Dialog open={policeDialogOpen} onOpenChange={setPoliceDialogOpen}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Poliçe Ekle</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1">
              <Label className="text-xs">Poliçe Tipi <span className="text-red-500">*</span></Label>
              <select value={pTip} onChange={(e) => setPTip(e.target.value as "kasko" | "trafik")} className="w-full h-8 text-xs border rounded px-2 outline-none focus:border-[#1E3A5F]">
                <option value="trafik">Trafik Sigortası</option>
                <option value="kasko">Kasko</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Tutar (TL)</Label>
              <input type="text" inputMode="decimal" value={pTutar} onChange={(e) => setPTutar(formatParaInput(e.target.value))}
                placeholder="0,00" className="w-full h-8 text-xs border rounded px-2 outline-none focus:border-[#1E3A5F]" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Sigorta Firması</Label>
              <select value={pFirma} onChange={(e) => setPFirma(e.target.value)} className="w-full h-8 text-xs border rounded px-2 outline-none focus:border-[#1E3A5F]">
                <option value="">Seçiniz</option>
                {sigortaFirmalari.map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Acente</Label>
              <select value={pAcente} onChange={(e) => setPAcente(e.target.value)} className="w-full h-8 text-xs border rounded px-2 outline-none focus:border-[#1E3A5F]">
                <option value="">Seçiniz</option>
                {sigortaAcenteler.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">İşlem Tarihi (Veri giriş tarihi)</Label>
              <input type="date" value={pIslemTarih} onChange={(e) => setPIslemTarih(e.target.value)} className="w-full h-8 text-xs border rounded px-2 outline-none focus:border-[#1E3A5F]" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Başlangıç Tarihi <span className="text-red-500">*</span></Label>
                <input type="date" value={pBaslangicTarih} onChange={(e) => setPBaslangicTarih(e.target.value)} className="w-full h-8 text-xs border rounded px-2 outline-none focus:border-[#1E3A5F]" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Bitiş Tarihi <span className="text-red-500">*</span></Label>
                <input type="date" value={pBitisTarih} onChange={(e) => setPBitisTarih(e.target.value)} className="w-full h-8 text-xs border rounded px-2 outline-none focus:border-[#1E3A5F]" />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Poliçe Numarası <span className="text-red-500">*</span></Label>
              <input type="text" value={pPoliceNo} onChange={(e) => setPPoliceNo(e.target.value)} placeholder="Poliçe No"
                className="w-full h-8 text-xs border rounded px-2 outline-none focus:border-[#1E3A5F]" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Poliçe PDF <span className="text-red-500">*</span></Label>
              <input type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => setPDosya(e.target.files?.[0] ?? null)}
                className="w-full text-sm text-gray-500 file:mr-3 file:py-1 file:px-3 file:rounded file:border-0 file:text-sm file:bg-[#64748B] file:text-white" />
            </div>
            <div className="flex gap-2 justify-end pt-2">
              {pTip === "kasko" && (
                <Button variant="outline" onClick={() => setVazgecOnayAcik(true)}
                  title="Bu araç için kasko istemiyorum — dashboard'daki kasko uyarısından kalksın"
                  className="mr-auto text-red-600 border-red-300 hover:bg-red-50 hover:text-red-700">
                  Kasko İstemiyorum
                </Button>
              )}
              <Button variant="outline" onClick={() => setPoliceDialogOpen(false)}>İptal</Button>
              <Button className="bg-emerald-600 hover:bg-emerald-700 text-white" onClick={policeKaydet} disabled={policeSaving}>
                {policeSaving ? "Kaydediliyor..." : "Kaydet"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Gelen Teklif Karşılaştırma Dialog — firma+tutar gir, en ucuz "en uygun" vurgulanır */}
      <Dialog open={!!teklifKarsilastirArac} onOpenChange={(o) => { if (!o) { setTeklifKarsilastirArac(null); setTeklifHepsiGoster(false); setTeklifAcenteSuz(null); } }}>
        {/* Teklif listesi — GELEN HER TEKLİF AYRI SATIR, ucuzdan pahalıya.
            Önce matris denendi (firma satır / acente sütun) ama sütunlar dar kaldığı ve
            çoğu hücre boş olduğu için okunmuyordu. Liste her satırda firmayı, acenteyi,
            tutarı ve notu tam yazıyor; satıra dokunmak o teklifi seçiyor. */}
        <DialogContent className="w-[96vw] max-w-[96vw] sm:max-w-2xl lg:max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Teklifler — {teklifKarsilastirArac?.plaka} {teklifKarsilastirArac?.tip}</DialogTitle>
          </DialogHeader>
          {teklifKarsilastirArac && (() => {
            const tipKey = teklifKarsilastirArac.tip === "Kasko" ? "kasko" : "trafik";
            // Mail gönderilen (teklif İstenen) acenteler — cevap vermeyenler aşağıda elle girilir.
            const istenenAcenteler = Array.from(new Set(
              teklifGonderimler
                .filter((g) => g.arac_id === teklifKarsilastirArac.aracId && g.police_tipi === tipKey)
                .flatMap((g) => g.acente_adlari.split(",").map((s) => s.trim()))
                .filter(Boolean),
            ));
            // Bu araç + tip için gelen TÜM teklifler; bir acente birden çok firma göndermişse hepsi ayrı satır.
            const ham = sigortaTeklifler
              .filter((t) => t.arac_id === teklifKarsilastirArac.aracId && t.police_tipi === tipKey && !t.police_id);
            // AYNI TEKLİF İKİ KEZ GÖRÜNMESİN: aynı acente + aynı firma + aynı tutar tek satır.
            // Elle girilen bir teklif sonradan mailden de okunabiliyor; ikisi aynı şey.
            // Seçili olan, yoksa kaynağı belli olan (mail/PDF/resim) kayıt kalır.
            const teklifPuan = (t: SigortaTeklif) => (t.police_talep_tarihi ? 4 : 0) + (t.ek_url ? 2 : 0) + (t.kaynak ? 1 : 0);
            const benzersiz = new Map<string, SigortaTeklif>();
            for (const t of ham) {
              const k = `${t.acente_adi}|${t.sigorta_firmasi ?? ""}|${Math.round(t.teklif_tutari)}`;
              const o = benzersiz.get(k);
              if (!o || teklifPuan(t) > teklifPuan(o)) benzersiz.set(k, t);
            }
            const tumu = [...benzersiz.values()];
            // Yapılamaz/şartlı olanlar ayrılır; ekranda yalnız gerçekten yaptırılabilecekler durur.
            const gizlenen = tumu.filter((t) => t.onay_durumu === "uyari" || t.onay_durumu === "bilgi");
            const hepsi = gizliTeklifleriGoster ? tumu : tumu.filter((t) => !gizlenen.includes(t));
            const cevapVerenler = Array.from(new Set(hepsi.map((t) => t.acente_adi)));
            // "Cevap gelmeyen" listesi GİZLENENLER dahil hesaplanır: teklifi sadece yapılamaz
            // çıktı diye acenteyi hiç cevap vermemiş gibi göstermek yanlış olurdu.
            const cevapsizlar = istenenAcenteler.filter((a) => !tumu.some((t) => t.acente_adi === a));
            // Sıra: rakamı olanlar ucuzdan pahalıya, tutarı okunamayanlar (resim) en altta.
            const deger = (t: SigortaTeklif) => (!t.elle_bekliyor && t.teklif_tutari > 0 ? t.teklif_tutari : Infinity);
            const sirali = [...hepsi].sort((a, b) => deger(a) - deger(b) || a.acente_adi.localeCompare(b.acente_adi, "tr"));
            const gecerliler = sirali.filter((t) => deger(t) !== Infinity);
            // ONAY İŞARETİ: acentenin tablosunda her firmanın yanında bir işaret var —
            // kırmızı ünlemli firmaya poliçe KESTİRİLEMİYOR. O yüzden "en ucuz" vurgusu,
            // gerçekten yaptırılabilecek teklifler arasından seçilir; ucuz ama yapılamayan
            // teklifi yeşille işaretlemek yanıltıcı olurdu.
            const yapilabilir = gecerliler.filter((t) => t.onay_durumu !== "uyari");
            const enUcuzTutar = (yapilabilir[0] ?? gecerliler[0])?.teklif_tutari ?? null;
            const enUcuzTeklif = yapilabilir[0] ?? gecerliler[0] ?? null;
            // Her acentenin kendi en ucuzu — "bu acente en iyi ne verdi" tek bakışta görünsün.
            const acenteEnUcuz = new Map<string, number>();
            for (const t of yapilabilir) {
              const o = acenteEnUcuz.get(t.acente_adi);
              if (o == null || t.teklif_tutari < o) acenteEnUcuz.set(t.acente_adi, t.teklif_tutari);
            }
            // Poliçeleştirme talebi gönderilmiş teklif — mavi vurgu ve üst şerit bunu gösterir.
            const talepGonderilen = tumu.find((t) => t.police_talep_tarihi) ?? null;
            // ── KISA LİSTE: her acentenin EN UYGUN teklifi ──
            // Liste ucuzdan pahalıya sıralı olduğu için her acentenin İLK satırı onun en uygunu.
            const acenteAdet = new Map<string, number>();
            for (const t of sirali) acenteAdet.set(t.acente_adi, (acenteAdet.get(t.acente_adi) ?? 0) + 1);
            const acenteEnIyiler: SigortaTeklif[] = [];
            const gorulenAcente = new Set<string>();
            for (const t of sirali) {
              if (gorulenAcente.has(t.acente_adi)) continue;
              gorulenAcente.add(t.acente_adi);
              acenteEnIyiler.push(t);
            }
            // Poliçeleştirme istenen teklif, acentesinin en ucuzu olmasa bile kısa listede DURUR —
            // yoksa "hangisini istedik" satırı yalnız "tümünü göster"de görünürdü.
            const talepli = sirali.find((t) => t.police_talep_tarihi) ?? null;
            const kisaListe = talepli && !acenteEnIyiler.some((t) => t.id === talepli.id)
              ? [...acenteEnIyiler, talepli].sort((a, b) => deger(a) - deger(b))
              : acenteEnIyiler;
            // Acente süzgeci seçiliyse o acentenin TÜM teklifleri görünür: zaten tek acenteye
            // bakılıyor, orada kısaltmanın anlamı yok.
            const kisaMod = !teklifAcenteSuz && !teklifHepsiGoster;
            const gosterilen = teklifAcenteSuz
              ? sirali.filter((t) => t.acente_adi === teklifAcenteSuz)
              : (teklifHepsiGoster ? sirali : kisaListe);
            const para = (v: number) => v.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            const kaynakAd = (k?: string | null) => k === "pdf" ? "PDF ekinden" : k === "mail" ? "mail metninden" : k === "resim" ? "tablo resminden" : "elle girildi";
            const tarihKisa = (iso?: string | null) => iso ? new Date(iso).toLocaleDateString("tr-TR", { day: "2-digit", month: "2-digit" }) : null;
            // Acente tablosundaki onay sütununun karşılığı — hangisine yaptırabiliriz?
            const onayBilgi = (d?: string | null) =>
              d === "onayli" ? { im: "✓", yazi: "yapılabilir", sinif: "bg-emerald-100 text-emerald-800 border-emerald-300", ipucu: "Acentenin tablosunda yeşil tik — bu şirkete poliçe kestirilebilir" }
              : d === "uyari" ? { im: "!", yazi: "yapılamaz", sinif: "bg-red-100 text-red-700 border-red-300", ipucu: "Acentenin tablosunda kırmızı ünlem — bu şirkete poliçe kestirilemiyor" }
              : d === "bilgi" ? { im: "i", yazi: "şartlı", sinif: "bg-blue-100 text-blue-700 border-blue-300", ipucu: "Acentenin tablosunda mavi bilgi işareti — şartlı, acenteye sorun" }
              : null;
            // Satıra dokunmak MENÜYÜ açar. Eskiden teklifi "seçiyordu" ama seçmenin bir
            // karşılığı yoktu; asıl iş (poliçeleştirme talebi) menüden yapılıyor.
            const menuAc = (t: SigortaTeklif, x: number, y: number) => setTeklifMenu({ t, x, y });
            return (
              <div className="space-y-3 py-1">
                {istenenAcenteler.length === 0 && hepsi.length === 0 ? (
                  <p className="text-xs text-gray-400 text-center py-6">
                    Bu araç için henüz <b>&ldquo;Teklif İste&rdquo;</b> yapılmamış.<br />Önce teklif isteyin; gelen cevaplar burada listelenir.
                  </p>
                ) : (
                  <>
                    {/* ── ÖZET ── */}
                    <div className="flex flex-wrap items-center gap-2 text-[13px]">
                      <span className="text-gray-500">
                        {hepsi.length} teklif · {new Set(hepsi.map((t) => t.sigorta_firmasi)).size} firma · {cevapVerenler.length} acente
                      </span>
                      {enUcuzTeklif && (
                        <span className="rounded-full bg-emerald-50 border border-emerald-300 px-2.5 py-0.5 font-semibold text-emerald-800">
                          En uygun {para(enUcuzTeklif.teklif_tutari)} ₺ — {enUcuzTeklif.sigorta_firmasi} · {enUcuzTeklif.acente_adi}
                        </span>
                      )}
                      {talepGonderilen && (
                        <span className="rounded-full bg-blue-50 border border-blue-300 px-2.5 py-0.5 font-semibold text-blue-800">
                          Poliçeleştirme istendi: {talepGonderilen.sigorta_firmasi} · {para(talepGonderilen.teklif_tutari)} ₺
                        </span>
                      )}
                    </div>

                    {/* ── ACENTE SÜZGECİ ── hangi acente kaç teklif göndermiş; tek tıkla yalnız onunkiler */}
                    {(cevapVerenler.length > 1 || gizlenen.length > 0 || sirali.length > kisaListe.length) && (
                      <div className="flex flex-wrap gap-1.5">
                        {/* Her acentenin en uygunu / tüm teklifler. Acente süzgeci açıkken
                            anlamsız olduğu için gizlenir. */}
                        {!teklifAcenteSuz && sirali.length > kisaListe.length && (
                          <button type="button" onClick={() => setTeklifHepsiGoster((v) => !v)}
                            className={`rounded-full border px-3 py-1 text-[13px] font-semibold ${teklifHepsiGoster ? "bg-[#1E3A5F] text-white border-[#1E3A5F]" : "bg-white text-gray-600 border-gray-300 hover:border-gray-500"}`}>
                            {teklifHepsiGoster ? `Yalnız en uygunlar (${kisaListe.length})` : `Tümünü göster (${sirali.length})`}
                          </button>
                        )}
                        {/* Gizlenen yapılamaz/şartlı teklifler buradan geri gelir.
                            "Tümünü göster" adı yukarıdaki düğmeye ait; burası NE olduğunu yazar. */}
                        {gizlenen.length > 0 && (
                          <button type="button" onClick={() => setGizliTeklifleriGoster((v) => !v)}
                            className={`rounded-full border px-3 py-1 text-[13px] font-medium ${gizliTeklifleriGoster ? "bg-amber-500 text-white border-amber-500" : "bg-white text-amber-700 border-amber-400 hover:bg-amber-50"}`}>
                            {gizliTeklifleriGoster ? "Yalnız yapılabilenler" : `Yapılamazları da göster (+${gizlenen.length})`}
                          </button>
                        )}
                        {cevapVerenler.length > 1 && (
                        <button type="button" onClick={() => setTeklifAcenteSuz(null)}
                          className={`rounded-full border px-3 py-1 text-[13px] font-medium ${!teklifAcenteSuz ? "bg-[#1E3A5F] text-white border-[#1E3A5F]" : "bg-white text-gray-600 border-gray-300 hover:border-gray-500"}`}>
                          Tümü ({sirali.length})
                        </button>
                        )}
                        {cevapVerenler.length > 1 && cevapVerenler.map((a) => {
                          const adet = sirali.filter((t) => t.acente_adi === a).length;
                          const ucuz = acenteEnUcuz.get(a);
                          return (
                            <button key={a} type="button" onClick={() => setTeklifAcenteSuz(teklifAcenteSuz === a ? null : a)}
                              title={ucuz != null ? `En uygun teklifi: ${para(ucuz)} ₺` : undefined}
                              className={`rounded-full border px-3 py-1 text-[13px] font-semibold ${teklifAcenteSuz === a ? "ring-2 ring-offset-1 ring-[#1E3A5F] " + acenteRengi(a) : acenteRengi(a)}`}>
                              {a} ({adet})
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* ── LİSTE ── */}
                    {gosterilen.length === 0 ? (
                      <p className="text-xs text-gray-400 text-center py-4">Henüz teklif gelmedi.</p>
                    ) : (
                      <div className="space-y-1.5">
                        {gosterilen.map((t, i) => {
                          const tutarli = deger(t) !== Infinity;
                          const enUcuz = tutarli && t.teklif_tutari === enUcuzTutar;
                          const acentenin = tutarli && t.teklif_tutari === acenteEnUcuz.get(t.acente_adi);
                          // Satırda mailin ilk cümleleri görünür; tamamı "maili oku" ile açılır.
                          const mailVar = !!(t.mail_govde ?? "").trim();
                          const onizleme = mailVar
                            ? mailTemiz(t.mail_govde).replace(/\s+/g, " ").trim()
                            : (t.notlar ?? t.mail_konu ?? "");
                          const aciklama = onizleme.length > 150 ? onizleme.slice(0, 150) + "…" : onizleme;
                          const onay = onayBilgi(t.onay_durumu);
                          // POLİÇELEŞTİRME İSTENDİKTEN SONRA diğer teklifler artık geçerli değil.
                          // Satır soldurulur (grayscale içerideki bütün rozetleri de soldurur, ayrı ayrı
                          // renk geçmeye gerek kalmaz). Üstüne gelince gerçek renkleriyle okunabilir.
                          const pasif = !!talepGonderilen && !t.police_talep_tarihi;
                          return (
                            <div key={t.id}
                              {...uzunBasma((mx, my) => menuAc(t, mx, my), { secimKapali: true })}
                              className={`select-none rounded-lg border px-3 py-3 flex items-start gap-3 transition ${
                                pasif ? "grayscale opacity-60 hover:grayscale-0 hover:opacity-100 " : ""}${
                                t.police_talep_tarihi ? "border-blue-400 bg-blue-50"
                                : enUcuz ? "border-emerald-400 bg-emerald-50/70"
                                : t.onay_durumu === "uyari" ? "border-red-200 bg-red-50/40 hover:border-red-400"
                                : "border-gray-200 bg-white hover:border-gray-400 hover:bg-gray-50"}`}>
                              <span className="w-5 pt-1 text-center text-[12px] font-bold text-gray-400 tabular-nums shrink-0">{i + 1}</span>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-[17px] font-semibold text-[#1E3A5F] leading-tight">
                                    {t.sigorta_firmasi ?? "Firma belirtilmemiş"}
                                  </span>
                                  {pasif && (
                                    <span title={`Poliçeleştirme ${talepGonderilen?.sigorta_firmasi ?? "başka teklif"} için istendi — bu teklif artık geçerli değil`}
                                      className="rounded border border-gray-300 bg-gray-100 text-gray-500 text-[10px] font-bold px-1.5 py-0.5">
                                      pasif
                                    </span>
                                  )}
                                  {onay && (
                                    <span title={onay.ipucu} className={`rounded border text-[10px] font-bold px-1.5 py-0.5 ${onay.sinif}`}>
                                      {onay.im} {onay.yazi}
                                    </span>
                                  )}
                                  {enUcuz && <span className="rounded bg-emerald-600 text-white text-[10px] font-bold px-1.5 py-0.5">EN UYGUN</span>}
                                  {/* Kısa modda ZATEN her satır acentesinin en uygunu — rozet gürültü olur. */}
                                  {!enUcuz && acentenin && !kisaMod && <span className="rounded bg-emerald-100 text-emerald-700 text-[10px] font-bold px-1.5 py-0.5">acentenin en uygunu</span>}
                                </div>
                                <div className="text-[12px] text-gray-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                                  <span className={`rounded border px-1.5 py-0.5 text-[12px] font-semibold ${acenteRengi(t.acente_adi)}`}>
                                    {t.acente_adi}
                                  </span>
                                  <span>{kaynakAd(t.kaynak)}{tarihKisa(t.mail_tarih) ? ` · ${tarihKisa(t.mail_tarih)}` : ""}</span>
                                  {/* Kaç teklifi gizlendi — "tümünü göster"in neyi açacağı belli olsun. */}
                                  {kisaMod && (acenteAdet.get(t.acente_adi) ?? 1) > 1 && (
                                    <span className="text-[11.5px] text-gray-400">bu acentenin {(acenteAdet.get(t.acente_adi) ?? 1) - 1} teklifi daha var</span>
                                  )}
                                </div>
                                {aciklama && (
                                  <div className="text-[12.5px] text-gray-700 mt-1 break-words leading-snug">{aciklama}</div>
                                )}
                                {t.police_talep_tarihi && (
                                  <div className="mt-1.5 text-[12.5px] text-emerald-800 font-semibold">
                                    {t.police_talep_eden ? `${t.police_talep_eden} tarafından ` : ""}Poliçeleştirme İstendi
                                    {" · "}
                                    {new Date(t.police_talep_tarihi).toLocaleString("tr-TR", {
                                      day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
                                    })}
                                  </div>
                                )}
                              </div>
                              <div className="text-right shrink-0">
                                {tutarli ? (
                                  <div className={`text-[19px] font-bold tabular-nums leading-tight ${enUcuz ? "text-emerald-700" : "text-gray-800"}`}>
                                    {para(t.teklif_tutari)} <span className="text-xs font-semibold">₺</span>
                                  </div>
                                ) : (
                                  <div className="text-[12px] text-amber-700 font-medium">tutar okunamadı</div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    <p className="text-[11px] text-gray-400 px-0.5">
                      Sağ tık (telefonda basılı tutun) → Poliçeleştir / Maili oku / Resmi aç
                      <br />Yeşil en uygun, mavi poliçeleştirme istenen
                      <br />Onay işareti acentenin tablosundan gelir: <b className="text-emerald-700">✓ yapılabilir</b> · <b className="text-blue-700">i şartlı</b> · <b className="text-red-700">! yaptırılamaz</b>
                    </p>

                    {/* SAĞ TIK MENÜSÜ */}
                    {teklifMenu && (
                      <Katman>
                        <div className="fixed inset-0 z-[85]" onClick={() => setTeklifMenu(null)} onContextMenu={(e) => { e.preventDefault(); setTeklifMenu(null); }} />
                        <div className="fixed z-[90] w-56 rounded-lg border border-gray-200 bg-white py-1 shadow-xl"
                          style={{
                            left: Math.min(teklifMenu.x, (typeof window !== "undefined" ? window.innerWidth : 400) - 232),
                            top: Math.min(teklifMenu.y, (typeof window !== "undefined" ? window.innerHeight : 800) - 130),
                          }}>
                          <div className="px-3 py-1.5 text-[11px] text-gray-400 border-b border-gray-100">
                            {teklifMenu.t.sigorta_firmasi} · {para(teklifMenu.t.teklif_tutari)} ₺
                          </div>
                          <button type="button"
                            onClick={() => { const t = teklifMenu.t; setTeklifMenu(null); void policeTalepAc(t); }}
                            className="w-full text-left px-3 py-2 text-sm text-[#1E3A5F] hover:bg-gray-50">
                            Poliçeleştir
                          </button>
                          {(teklifMenu.t.mail_govde ?? "").trim() && (
                            <button type="button"
                              onClick={() => { setAcikTeklifMail(teklifMenu.t); setTeklifMenu(null); }}
                              className="w-full text-left px-3 py-2 text-sm text-gray-700 hover:bg-gray-50">
                              Maili oku
                            </button>
                          )}
                          {teklifMenu.t.ek_url && (
                            <button type="button"
                              onClick={() => { setAcikTeklifEk(teklifMenu.t.ek_url ?? null); setTeklifMenu(null); }}
                              className="w-full text-left px-3 py-2 text-sm text-gray-700 hover:bg-gray-50">
                              Resmi aç
                            </button>
                          )}
                          {/* Genel menü bu sayfada açılmıyor; tanıtım buradan izlenir. */}
                          <SayfayiTaniMaddesi onSecildi={() => setTeklifMenu(null)} />
                        </div>
                      </Katman>
                    )}

                    {/* POLİÇELEŞTİRME ONAYI — giden mailin TAMAMI burada okunur, sonra gönderilir */}
                    {policeTalep && policeSablon && (
                      <Katman><div className="fixed inset-0 z-[90] bg-black/60 flex items-center justify-center p-3" onClick={() => !policeTalepGonderiliyor && setPoliceTalep(null)}>
                        <div className="w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-xl bg-white p-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
                          <div className="text-base font-semibold text-[#1E3A5F]">Poliçeleştirme talebi gönderilsin mi?</div>
                          <p className="mt-1 text-xs text-gray-600">
                            <b>{policeTalep.acente_adi}</b>{" "}acentesine aşağıdaki mail gidecek ve bu teklif &ldquo;poliçeleştirme istendi&rdquo; olarak işaretlenecek.
                          </p>
                          {policeTalep.onay_durumu === "uyari" && (
                            <p className="mt-2 rounded-md border border-red-300 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-700">
                              Dikkat: acentenin tablosunda bu firma <b>kırmızı ünlemli</b> — poliçe kestirilemeyebilir.
                            </p>
                          )}
                          <div className="mt-3 rounded-lg border border-gray-200 bg-gray-50 p-3">
                            <div className="text-[11px] text-gray-500">Konu</div>
                            <div className="text-xs font-medium text-gray-800">
                              {policeTalepKonu(teklifKarsilastirArac.plaka, tipKey)}
                            </div>

                            <div className="mt-3 border-t border-gray-300 pt-2">
                              <div className="text-[11px] text-gray-500">Mail metni</div>
                              {/* Antet, aracın firmasının SMTP hesabından gittiği için o firmanın anteti olur. */}
                              <div className="text-[11px] text-gray-400">
                                Üstte {firmalar.find((f) => f.id === teklifKarsilastirArac.firmaId)?.firma_adi ?? "firmanın"} anteti yer alır
                              </div>
                            </div>
                            <div className="mt-2 whitespace-pre-wrap text-[13px] leading-relaxed text-gray-800">
                              {policeTalepGovde({
                                plaka: teklifKarsilastirArac.plaka,
                                acenteAdi: policeTalep.acente_adi,
                                sigortaFirmasi: policeTalep.sigorta_firmasi ?? "",
                                tutar: policeTalep.teklif_tutari,
                                tip: tipKey,
                                gonderen: kullanici?.ad_soyad ?? null,
                              }, policeSablon)}
                            </div>
                            {/* Bilgi notu mailde de gövdeden küçük gider; önizleme onunla aynı
                                görünsün ki onaylanan ile giden ayrışmasın. */}
                            {policeSablon.not.trim() && (
                              <div className="mt-3 text-[11.5px] leading-relaxed text-gray-500">
                                Not: {policeSablon.not.trim()}
                              </div>
                            )}
                          </div>
                          <div className="mt-3 flex gap-2">
                            <button type="button" disabled={policeTalepGonderiliyor}
                              onClick={() => setPoliceTalep(null)}
                              className="flex-1 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-100">
                              Vazgeç
                            </button>
                            <button type="button" disabled={policeTalepGonderiliyor}
                              onClick={() => policeTalebiGonder(policeTalep)}
                              className="flex-1 rounded-md bg-emerald-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-60">
                              {policeTalepGonderiliyor ? "Gönderiliyor…" : "Eminim, gönder"}
                            </button>
                          </div>
                        </div>
                      </div></Katman>
                    )}

                    {/* MAİLİ OKU — acentenin yazdığı şartlar (taksit, vade, kapsam) burada okunur */}
                    {acikTeklifMail && (
                      <Katman><div className="fixed inset-0 z-[80] bg-black/60 flex items-center justify-center p-3" onClick={() => setAcikTeklifMail(null)}>
                        {/* DÜĞMELER ALTTA SABİT: mail metni uzun olunca (alıntılanan yazışma
                            dipte sürüyor) "Poliçeleştir"e ulaşmak için sayfalarca kaydırmak
                            gerekiyordu. Kart flex sütun; YALNIZ GÖVDE kayar. */}
                        <div className="flex max-h-[80vh] w-full max-w-lg flex-col overflow-hidden rounded-xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
                          <div className="shrink-0 px-4 pt-4">
                          <div className="text-sm font-semibold text-[#1E3A5F]">
                            {acikTeklifMail.sigorta_firmasi ?? "Firma belirtilmemiş"}
                            {acikTeklifMail.teklif_tutari > 0 && ` — ${para(acikTeklifMail.teklif_tutari)} ₺`}
                          </div>
                          <div className="text-[11px] text-gray-500 mt-1 flex items-center gap-1.5 flex-wrap">
                            <span className={`rounded border px-1.5 py-0.5 font-semibold ${acenteRengi(acikTeklifMail.acente_adi)}`}>
                              {acikTeklifMail.acente_adi}
                            </span>
                            {acikTeklifMail.mail_tarih && (
                              <span>{new Date(acikTeklifMail.mail_tarih).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}</span>
                            )}
                          </div>
                          {acikTeklifMail.mail_konu && (
                            <div className="text-xs font-medium text-gray-700 mt-2">{acikTeklifMail.mail_konu}</div>
                          )}
                          </div>
                          {/* Kayan tek bölüm: mailin gövdesi. */}
                          <div className="mt-2 flex-1 overflow-y-auto border-t border-gray-100 px-4 pt-2 pb-3 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-gray-800">
                            {mailTemiz(acikTeklifMail.mail_govde)}
                          </div>
                          <div className="shrink-0 flex gap-2 border-t border-gray-200 bg-white p-3">
                            <button type="button"
                              onClick={() => { const t = acikTeklifMail; setAcikTeklifMail(null); void policeTalepAc(t); }}
                              className="flex-1 rounded-md bg-emerald-600 px-3 py-2 text-xs font-medium text-white">
                              Poliçeleştir
                            </button>
                            {acikTeklifMail.ek_url && (
                              <button type="button" onClick={() => { setAcikTeklifEk(acikTeklifMail.ek_url ?? null); setAcikTeklifMail(null); }}
                                className="rounded-md border border-gray-300 px-3 py-2 text-xs">Resim</button>
                            )}
                            <button type="button" onClick={() => setAcikTeklifMail(null)}
                              className="rounded-md border border-gray-300 px-3 py-2 text-xs">Kapat</button>
                          </div>
                        </div>
                      </div></Katman>
                    )}

                    {/* Resim olarak gelen teklif — tam ekran katmanda açılır, listeyi aşağı itmez */}
                    {acikTeklifEk && (
                      <Katman><div className="fixed inset-0 z-[80] bg-black/80 flex flex-col items-center justify-center p-3"
                        onClick={() => { setAcikTeklifEk(null); setResimTamBoy(false); }}>
                        <div className={`${resimTamBoy ? "max-h-[85vh] max-w-full overflow-auto" : ""}`} onClick={(e) => e.stopPropagation()}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          {/* Geçitten geçer: bucket özel, kayıtlı adres doğrudan 400 dönüyor (lib/utils/dosya-url). */}
                          <img src={dosyaUrl(acikTeklifEk)} alt="Teklif görseli"
                            onClick={() => setResimTamBoy((v) => !v)}
                            title={resimTamBoy ? "Küçültmek için tıklayın" : "Büyütmek için tıklayın"}
                            className={`rounded-lg bg-white ${
                              resimTamBoy ? "cursor-zoom-out max-w-none" : "cursor-zoom-in max-h-[82vh] max-w-[92vw] object-contain"}`} />
                        </div>
                        <div className="mt-2 flex gap-2" onClick={(e) => e.stopPropagation()}>
                          <button type="button" onClick={() => setResimTamBoy((v) => !v)}
                            className="text-xs bg-white/90 px-3 py-1 rounded">{resimTamBoy ? "Ekrana sığdır" : "Gerçek boyut"}</button>
                          <button type="button" onClick={() => { setAcikTeklifEk(null); setResimTamBoy(false); }}
                            className="text-xs bg-white/90 px-3 py-1 rounded">Kapat</button>
                        </div>
                      </div></Katman>
                    )}

                    {/* ── CEVAP VERMEYENLER — telefonla gelen teklifi elle gir ── */}
                    {cevapsizlar.length > 0 && (
                      <details className="rounded-lg border border-dashed border-gray-300 px-2.5 py-1.5">
                        <summary className="text-[11px] text-gray-500 cursor-pointer select-none">
                          Cevap gelmeyen {cevapsizlar.length} acente — telefonla bildirdiyse buradan girin
                        </summary>
                        <div className="space-y-2 pt-2">
                        {cevapsizlar.map((acente) => {
                          const firmaSecili = !!(teklifFirma[acente] ?? "").trim();
                          return (
                            <div key={acente} className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_130px] gap-2 items-end">
                              <span className="text-xs font-medium text-gray-700 sm:pb-2">{acente}</span>
                              <select value={teklifFirma[acente] ?? ""} style={{ fontSize: "16px" }}
                                className="h-10 sm:h-9 w-full rounded-md border border-input bg-white px-2 text-sm outline-none focus:border-ring"
                                onChange={(e) => { const v = e.target.value; setTeklifFirma((p) => ({ ...p, [acente]: v })); teklifSatirKaydet(acente, v); }}>
                                <option value="">Firma seçin…</option>
                                {sigortaFirmalari.map((f) => <option key={f} value={f}>{f}</option>)}
                              </select>
                              <input inputMode="decimal" value={teklifTutar[acente] ?? ""} disabled={!firmaSecili}
                                onChange={(e) => setTeklifTutar((p) => ({ ...p, [acente]: formatParaInput(e.target.value) }))}
                                onBlur={() => teklifSatirKaydet(acente)}
                                onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                                placeholder={firmaSecili ? "tutar" : "önce firma"} style={{ fontSize: "16px" }}
                                className="h-10 sm:h-9 w-full text-right rounded-md border border-input bg-transparent px-2 text-sm tabular-nums outline-none focus:border-ring disabled:bg-gray-50 disabled:text-gray-300" />
                            </div>
                          );
                        })}
                        </div>
                      </details>
                    )}
                  </>
                )}
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Teklif İste Dialog */}
      <Dialog open={teklifDialogOpen} onOpenChange={setTeklifDialogOpen}>
        <DialogContent className="max-w-md max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Teklif İste — {teklifArac?.plaka} {teklifArac?.tip}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {/* Acente Listesi */}
            <div>
              <Label className="text-xs font-semibold mb-2 block">
                Acente Listesi <span className="text-red-500">*</span>
                <span className="text-gray-400 font-normal ml-2">{seciliAcenteler.size} seçili</span>
              </Label>
              {acenteListesi.length === 0 ? (
                <p className="text-sm text-gray-400">E-posta adresi olan acente bulunamadı. Tanımlamalardan acente ekleyin.</p>
              ) : (
                <div className="space-y-1 max-h-[200px] overflow-y-auto border rounded-lg p-2">
                  {acenteListesi.map((a) => {
                    // Bu acenteye bu araç+tip için yakın zamanda teklif istendiyse pasif.
                    const kilit = acenteKilidi(a.ad);
                    const sonIso = acenteSonGonderim.get(a.ad);
                    return (
                      <label key={a.id}
                        title={kilit ? `${gonderimZamani(kilit.gonderim)} tarihinde teklif istendi — ${kilit.kalanGun} gün sonra tekrar istenebilir` : undefined}
                        className={`flex items-center gap-3 px-2 py-1.5 rounded cursor-pointer ${
                          kilit ? "bg-gray-50 opacity-60 hover:opacity-100" : "hover:bg-gray-50"
                        }`}>
                        <input type="checkbox" checked={seciliAcenteler.has(a.id)}
                          onChange={() => acenteToggle(a.id)}
                          className="rounded border-gray-300" />
                        <div className="flex-1 min-w-0">
                          <div className={`text-xs font-semibold ${kilit ? "text-gray-400" : ""}`}>{a.ad}</div>
                          {/* Gönderim zamanı her zaman yazılır; kilitliyse kalan gün de eklenir. */}
                          {sonIso && (
                            <div className={`text-[9px] leading-tight ${kilit ? "text-red-500" : "text-gray-400"}`}>
                              {gonderimZamani(new Date(sonIso))} tarihinde istendi
                            </div>
                          )}
                        </div>
                        <span className="text-[10px] text-gray-400 flex-shrink-0">{a.eposta}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Ek Bilgi */}
            <div>
              <Label className="text-xs font-semibold mb-1 block">Ek Bilgi / Not (Opsiyonel)</Label>
              <textarea value={teklifEkBilgi} onChange={(e) => setTeklifEkBilgi(e.target.value)}
                placeholder="Mail içeriğine eklemek istediğiniz notu buraya yazabilirsiniz..."
                rows={3} className="w-full text-sm border rounded-lg px-3 py-2 outline-none focus:border-[#1E3A5F]" />
              <p className="text-[9px] text-gray-400 mt-1">* Yazacağınız not &quot;teklif çalışmasının yapılmasını rica ederiz.&quot; cümlesinin altına eklenecektir.</p>
            </div>

            {/* Butonlar */}
            <div className="flex gap-2 justify-end pt-2">
              <Button variant="outline" onClick={() => setTeklifDialogOpen(false)}>Vazgeç</Button>
              <Button className="bg-blue-600 hover:bg-blue-700 text-white" onClick={teklifGonder}
                disabled={teklifGonderiliyor || seciliAcenteler.size === 0}>
                {teklifGonderiliyor ? "Gönderiliyor..." : `Seçili Acentelere Gönder (${seciliAcenteler.size})`}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* YAKLAŞAN BAKIM — satır sağ tık menüsü. Sol tık bilerek yok (istemeden tıklanıp
          sayfa değişiyordu); sağ tık o araç için doğrudan yeni bakım formunu açar. */}
      {bakimMenu && (
        <>
          {/* Dışarı tıklayınca/kaydırınca kapansın */}
          <div className="fixed inset-0 z-[190]" onClick={() => setBakimMenu(null)} onContextMenu={(e) => { e.preventDefault(); setBakimMenu(null); }} />
          <div
            className="fixed z-[200] rounded-lg border border-gray-200 bg-white py-1 shadow-xl"
            style={{ left: bakimMenu.x, top: bakimMenu.y, minWidth: 200 }}
          >
            <button
              type="button"
              onClick={() => {
                // Sayfa DEĞİŞMEZ: form ortak bileşen (components/shared/bakim-form-dialog),
                // burada da açılıyor. Kayıt sonrası bakım listesi tazelenir.
                setBakimFormArac(bakimMenu.aracId);
                setBakimMenu(null);
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[#1E3A5F] hover:bg-slate-100"
            >
              <Wrench size={15} className="shrink-0 text-emerald-600" />
              <span className="flex flex-col">
                <span className="font-medium">Yeni bakım kaydı</span>
                {bakimMenu.plaka && <span className="text-[11px] text-gray-500">{bakimMenu.plaka}</span>}
              </span>
            </button>
            {/* ERTELE — sezon dışı parka çekilen makine. Sayfa DEĞİŞMEZ: küçük pencere
                açılır (components/shared/bakim-ertele-dialog), Araç Listesi'ndekiyle aynı. */}
            {bakimMenu.hedef && hasPermission("arac-bakim", "duzenle") && (
              <button
                type="button"
                onClick={() => { setErteleHedef(bakimMenu.hedef); setBakimMenu(null); }}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[#1E3A5F] hover:bg-slate-100"
              >
                <CalendarClock size={15} className="shrink-0 text-slate-500" />
                <span className="flex flex-col">
                  <span className="font-medium">Bakımı ertele</span>
                  <span className="text-[11px] text-gray-500">Sezon başına al, bu kutudan düşsün</span>
                </span>
              </button>
            )}
            {/* Genel "Sayfayı Tanı" menüsü bu sayfada açılmıyor (iki menü üst üste
                biniyordu); tanıtım menünün en altından izlenir. */}
            <SayfayiTaniMaddesi onSecildi={() => setBakimMenu(null)} />
          </div>
        </>
      )}

      {/* Bakım formu — Araç Bakım sayfasındakiyle AYNI bileşen. Sağ tık → "Yeni bakım
          kaydı" burada açar; kullanıcı ana ekrandan ayrılmaz. */}
      <BakimFormDialog
        acik={!!bakimFormArac}
        onKapat={() => setBakimFormArac(null)}
        onKaydedildi={async () => {
          // Liste ve tahminler tazelensin: kaydedilen bakım "yaklaşan" kutusundan düşer.
          try {
            setAracBakimlar(await getAracBakimlar());
          } catch (e) {
            console.error("Bakım listesi tazelenemedi:", e);
          }
        }}
        araclar={araclar}
        personeller={personeller}
        acilis={bakimFormArac ? { tip: "bakim", aracId: bakimFormArac } : undefined}
        yEkle={hasPermission("arac-bakim", "ekle")}
        yDuzenle={hasPermission("arac-bakim", "duzenle")}
      />

      {/* Bakımı ertele — Araç Listesi'ndekiyle AYNI bileşen. Kaydedilince satır bu
          kutudan düşer; ana ekrandan çıkılmaz. */}
      <BakimErteleDialog
        hedef={erteleHedef}
        onKapat={() => setErteleHedef(null)}
        onKaydedildi={(row) => {
          setAracBakimlar((prev) => prev.map((b) => (b.id === row.id
            ? { ...b,
                erteleme_bitis: row.erteleme_bitis, erteleme_an: row.erteleme_an,
                erteleme_gosterge: row.erteleme_gosterge, erteleme_by: row.erteleme_by,
                erteleme_ad: row.erteleme_ad, erteleme_not: row.erteleme_not }
            : b)));
        }}
      />
    </div>
  );
}
