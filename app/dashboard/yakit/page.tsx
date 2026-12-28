// Yakıt takip sayfası
// - Araç yakıt dağıtımı, depo alımları, şantiyeler arası virman
// - Tek büyük tablo, tarih/saat sıralı, kümülatif depo stoğu
// - Araç cinsi + sayaç tipi bazlı tüketim limit kontrolü (anlık ortalama)
// - Arama, PDF/Excel export
"use client";

import AracForm from "@/components/shared/arac-form";
import { getKullaniciAdMap } from "@/lib/supabase/queries/kullanici-adlari";
import { useEffect, useState, useCallback, useMemo, useRef, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { getAraclar, updateArac } from "@/lib/supabase/queries/araclar";
import { konumAl, mesafeM, mesafeSupheliMi, yolMesafesi, KonumHatasi, ARAC_KONUM_TAZELIK_DK, type Konum } from "@/lib/utils/konum";
import { getAnlikKonumlarDirect } from "@/lib/supabase/queries/arvento";
import KonumOnayDialog, { konumOnayiVarMi } from "@/components/shared/konum-onay-dialog";
import YakitKonumHaritasi, { type YakitKonumNokta } from "@/components/shared/yakit-konum-haritasi";
import { getTanimlamalar } from "@/lib/supabase/queries/tanimlamalar";
import type { Tanimlama } from "@/lib/supabase/types";
import { getSantiyelerBasic, getSantiyelerAll } from "@/lib/supabase/queries/santiyeler";
import SantiyeSelect from "@/components/shared/santiye-select";
import {
  getAracYakitlarByRange,
  insertAracYakit,
  updateAracYakit,
  deleteAracYakit,
  getYakitAlimlarByRange,
  insertYakitAlim,
  updateYakitAlim,
  deleteYakitAlim,
  getYakitVirmanlarByRange,
  insertYakitVirman,
  updateYakitVirman,
  deleteYakitVirman,
  getAracCinsiYakitLimitler,
  getSonGostergeKaydi,
} from "@/lib/supabase/queries/yakit";
import { useAuth, useOturumFiltresi, useUzunBasma } from "@/hooks";
import { SagTikMenu, SagTikMaddesi } from "@/components/shared/sag-tik-menu";
import type {
  AracWithRelations,
  AracYakit,
  YakitAlim,
  YakitVirman,
  AracCinsiYakitLimit,
} from "@/lib/supabase/types";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  FileDown, FileSpreadsheet, Plus, Trash2, Truck, Download,
  AlertTriangle, ArrowRight, Search, Fuel, RefreshCcw, Pencil, MapPin,
} from "lucide-react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";
import toast from "react-hot-toast";
import { toastSuresi } from "@/lib/utils/toast-sure";
import { tarihIzinliMi, izinGunSayisi } from "@/lib/utils/tarih-izin";
import { filtreliSantiyeler, otomatikSantiyeId } from "@/lib/utils/santiye-filtre";
import { formatBaslik, trAramaNormalize } from "@/lib/utils/isim";
import { formatParaInput, parseParaInput } from "@/lib/utils/para-format";
import { yerelBugun, yerelTarih } from "@/lib/utils/tarih";

type SantiyeBasic = { id: string; is_adi: string; durum: string; gecici_kabul_tarihi?: string | null; kesin_kabul_tarihi?: string | null; tasfiye_tarihi?: string | null; devir_tarihi?: string | null; depo_kapasitesi?: number | null };

const selectClass = "h-9 rounded-lg border border-input bg-white px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/50";

// Birleşik hareket tipi
type Hareket =
  | {
      tip: "arac_yakit";
      id: string;
      tarih: string;
      saat: string;
      santiye_id: string;
      arac_id: string;
      km_saat: number;
      miktar_lt: number;
      depo_full: boolean;
      dis_yakit_oncesi: boolean | null;
      duzeltme: boolean; // düzeltme kaydı mı (km_saat yok, ± litre hisse dağıtımı)
      notu: string | null;
      // ── KONUM KONTROLÜ ── Kaydın girildiği yer ile aracın o andaki yeri
      // arasındaki mesafe. Hesaplanamadıysa boş; sebebi konum_notu'nda.
      arac_mesafe_m?: number | null;
      /** YOLDAN mesafe — listede görünen sayı. */
      arac_yol_m?: number | null;
      arac_yol_dk?: number | null;
      konum_dogruluk_m?: number | null;
      konum_lat?: number | null;
      konum_lng?: number | null;
      /** Aracın o andaki konumu — haritada iki nokta arası rota çizilsin diye. */
      arac_lat?: number | null;
      arac_lng?: number | null;
      konum_notu?: string | null;
      created_by: string | null;
    } & DuzeltmeKonumu
  | ({
      tip: "alim";
      id: string;
      tarih: string;
      saat: string;
      santiye_id: string;
      tedarikci_firma: string;
      miktar_lt: number;
      birim_fiyat: number;
      notu: string | null;
      created_by: string | null;
    } & GirisKonumu & DuzeltmeKonumu)
  | ({
      tip: "virman";
      id: string;
      tarih: string;
      saat: string;
      gonderen_santiye_id: string;
      alan_santiye_id: string;
      miktar_lt: number;
      notu: string | null;
      created_by: string | null;
    } & GirisKonumu & DuzeltmeKonumu);

/** Kaydı girenin konumu — alım ve virmanda karşılaştırılacak araç yok, tek nokta. */
type GirisKonumu = {
  konum_lat?: number | null;
  konum_lng?: number | null;
  konum_dogruluk_m?: number | null;
};
/** Kaydı SON düzenleyenin konumu. İlk giriş konumu değişmez; bu ayrı tutulur. */
type DuzeltmeKonumu = {
  duzeltme_konum_lat?: number | null;
  duzeltme_konum_lng?: number | null;
  duzeltme_konum_dogruluk_m?: number | null;
  duzeltme_konum_at?: string | null;
  duzeltme_by?: string | null;
};

// Hesaplanmış tablo satırı
type TabloSatir = {
  hareket: Hareket;
  fark: number | null;
  anlikOrt: number | null;
  // Anlık ortalamanın hesaplandığı FULL→FULL aralığı (28.11.2026). Tabloda görünen
  // "Fark" bir önceki KAYDA göredir; anlık ortalama ise bir önceki DEPO FULL'a göre.
  // İkisi farklı olabildiği için aralık ayrıca gösteriliyor, yoksa rakam havada kalır.
  aralikLt?: number | null;        // aralıkta verilen toplam litre
  aralikFark?: number | null;      // aralıktaki km/saat farkı
  aralikDolum?: number | null;     // aralıktaki ARA dolum sayısı (full olmayan)
  genelOrt: number | null;
  depoStok: number | null;
  disYakit?: boolean;    // efektif dış-yakıt (otomatik fark>menzil veya manuel) → D rozeti + ortalamadan dışlanır
  disSupheli?: boolean;  // şantiye görünümünde D şüpheli (fark başka şantiyelerden) → "Ş" rozeti
  limitAlt: number | null;
  limitUst: number | null;
  limitIhlali: boolean;
  anlikYon?: "alt" | "ust" | null;        // limit ihlali yönü
  baglantiliAnomali?: boolean;            // ardışık alt+üst → muhtemelen yanlış "depo full"
  birlesikOrt?: number | null;            // bağlantılı dolumların birleşik (normal) ortalaması
  baglantiliBilgi?: string | null;        // bağlı olduğu diğer dolumun tarih/saati (tooltip için)
  birim: "km" | "saat" | null;
  virmanYon: "giden" | "gelen" | null; // virman satırlarında yön
  satirKey: string; // unique render key
};

// Türkçe → ASCII (PDF için)
function tr(s: string): string {
  return s
    .replace(/ğ/g, "g").replace(/Ğ/g, "G")
    .replace(/ü/g, "u").replace(/Ü/g, "U")
    .replace(/ş/g, "s").replace(/Ş/g, "S")
    .replace(/ö/g, "o").replace(/Ö/g, "O")
    .replace(/ç/g, "c").replace(/Ç/g, "C")
    .replace(/ı/g, "i").replace(/İ/g, "I")
    .replace(/—/g, "-");
}

function formatSayi(n: number, digits: number = 2): string {
  return n.toLocaleString("tr-TR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function formatTL(tutar: number): string {
  return formatSayi(tutar) + " TL";
}

function formatLt(n: number): string {
  return formatSayi(n, n % 1 === 0 ? 0 : 2) + " lt";
}

// Akıllı miktar formatı — tamsayıysa ondalık gösterme, küsüratlıysa 2 hane
// "Yuvarlamayalım" — kullanıcının girdiği değer neyse o görünsün
function formatMiktar(n: number | null | undefined): string {
  if (n == null) return "—";
  return formatSayi(n, n % 1 === 0 ? 0 : 2);
}

// Tarih+saat karşılaştırması için tek string
function hareketKey(h: { tarih: string; saat: string }): string {
  return `${h.tarih}T${h.saat}`;
}

// Düzeltme miktarı parse — ± (negatif) olabilir. Boş/geçersiz ise NaN döner
// (parseParaInput 0 döndürdüğü için "boş" ile "0" ayrılamaz; düzeltmede ayırmak gerekir).
function parseDuzMiktar(formatted: string): number {
  const t = (formatted ?? "").trim();
  if (!t || t === "-") return NaN;
  const temiz = t.replace(/\./g, "").replace(",", ".");
  const n = parseFloat(temiz);
  return isNaN(n) ? NaN : n;
}


/**
 * KONUM ROZETİ — yakıt kaydı nerede girildi, araç o anda neredeydi?
 *
 * Üç hâl:
 *   yeşil  → mesafe eşiğin altında; kayıt aracın yanında girilmiş
 *   kırmızı→ mesafe büyük; bakılması gereken kayıt
 *   gri    → hesaplanamadı (araçta cihaz yok / cihazın ölçümü eski)
 *
 * SAPMA PAYI HESABA KATILIR: telefon 800 m yanılıyorsa 600 m'lik fark şüpheli
 * sayılmaz — yoksa bina içinde girilen her kayıt yanlışlıkla işaretlenirdi.
 * Rozete tıklayınca konum haritada açılır: sayı tek başına "nerede" demiyor.
 */
function KonumRozeti({ h, ac }: {
  h: { arac_mesafe_m?: number | null; arac_yol_m?: number | null; arac_yol_dk?: number | null;
       konum_dogruluk_m?: number | null;
       konum_lat?: number | null; konum_lng?: number | null;
       arac_lat?: number | null; arac_lng?: number | null; konum_notu?: string | null };
  /** Panel içi haritayı açar (iki nokta ayrı simgelerle, aralarında yol çizgisi). */
  ac: () => void;
}) {
  const mesafe = h.arac_mesafe_m ?? null;        // kuşbakışı — şüphe eşiği buna bakar
  const yol = h.arac_yol_m ?? null;              // yoldan — EKRANDA GÖRÜNEN sayı
  const dogruluk = h.konum_dogruluk_m ?? null;
  const supheli = mesafeSupheliMi(mesafe, dogruluk);
  const olcu = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1).replace(".", ",")} km` : `${m} m`);
  // YOLDAN MESAFE YAZILIR: "19 km" kuşbakışıydı ve gerçeği olduğundan yakın
  // gösteriyordu; insanın sorduğu "gitmek kaç km". Yol mesafesi yoksa
  // kuşbakışına düşülür ve başına "~" konur — hangi sayı olduğu belli olsun.
  //
  // ARAÇ YANINDAYSA YOL MESAFESİ YAZILMAZ (kullanıcı, 17.11.2026): işlerin çoğu
  // arazide, yol olmayan yerde; insan araca tarladan yürüyerek gidiyor. Rota servisi
  // ise en yakın yola çıkıp dolaşıyor — aracın 2 m yanında girilen kayıtta "754 m"
  // yazdı. Yakın kayıtta (şüphe eşiğinin altı) doğru sayı düz çizgidir; yol mesafesi
  // yalnız uzak kayıtta anlamlı, orada "gitmek kaç km" sorulur.
  const metin = mesafe != null && !supheli ? olcu(mesafe)
    : yol != null ? olcu(yol)
      : mesafe != null ? `~${olcu(mesafe)}`
        : "konum —";
  const varKonum = h.konum_lat != null && h.konum_lng != null;
  const ipucu = [
    mesafe == null ? (h.konum_notu ?? "Araç konumuyla karşılaştırılamadı")
      : !supheli ? `Araç ${olcu(mesafe)} uzakta (düz çizgi) — yürüme mesafesi, yol hesabı yazılmaz`
      : yol != null
        ? `Yoldan ${olcu(yol)}${h.arac_yol_dk ? ` (~${h.arac_yol_dk} dk)` : ""} · kuşbakışı ${olcu(mesafe)}`
        : `Kuşbakışı ${olcu(mesafe)} — yol mesafesi alınamadı`,
    dogruluk != null ? `telefon sapma payı ±${dogruluk} m` : "sapma payı bilinmiyor",
    varKonum ? "haritada görmek için tıklayın" : "konum kaydedilmemiş (eski kayıt)",
  ].join(" · ");
  const sinif = mesafe == null ? "bg-gray-100 text-gray-500"
    : supheli ? "bg-red-100 text-red-700 font-semibold" : "bg-emerald-100 text-emerald-700";
  // TEK ÇİP: önce yanına ayrı ayrı nokta simgeleri konmuştu, gereksizdi —
  // iki nokta zaten haritanın ÜZERİNDE kendi simgeleriyle duruyor.
  return (
    <div>
      <button type="button" disabled={!varKonum} onClick={ac} title={ipucu}
        className={`mt-0.5 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] ${sinif} ${
          varKonum ? "cursor-pointer hover:brightness-95" : "cursor-default"}`}>
        <MapPin size={9} /> {metin}
      </button>
    </div>
  );
}


const duzeltmeKonumu = (k: DuzeltmeKonumu): DuzeltmeKonumu => ({
  duzeltme_konum_lat: k.duzeltme_konum_lat ?? null,
  duzeltme_konum_lng: k.duzeltme_konum_lng ?? null,
  duzeltme_konum_dogruluk_m: k.duzeltme_konum_dogruluk_m ?? null,
  duzeltme_konum_at: k.duzeltme_konum_at ?? null,
  duzeltme_by: k.duzeltme_by ?? null,
});

/**
 * TEK NOKTA ROZETİ — alım/virman kaydının girildiği yer ve her kayıt türünde
 * "düzeltme konumu". Karşılaştırılacak araç olmadığı için mesafe yazmaz; tıklayınca
 * nokta haritada açılır.
 */
function NoktaRozeti({ etiket, sinif, ipucu, ac }: {
  etiket: string; sinif: string; ipucu: string; ac: () => void;
}) {
  return (
    <div>
      <button type="button" onClick={ac} title={ipucu}
        className={`mt-0.5 inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[9px] hover:brightness-95 ${sinif}`}>
        <MapPin size={9} /> {etiket}
      </button>
    </div>
  );
}

export default function YakitPage() {
  return <Suspense fallback={<div className="text-center py-16 text-gray-500">Yükleniyor...</div>}><YakitPageContent /></Suspense>;
}

function YakitPageContent() {
  const yakitSearchParams = useSearchParams();
  const { kullanici, isYonetici, isShantiyeAdmin, sadeceKendiKayitlari, hasPermission } = useAuth();
  const yEkle = hasPermission("yakit", "ekle");
  const yDuzenle = hasPermission("yakit", "duzenle");
  const ySil = hasPermission("yakit", "sil");

  // Veri state'leri
  /** SATIR İŞLEMLERİ TELEFONDA MENÜDEN — Düzenle/Sil düğmeleri tablonun en sağındaki
   *  sütunda; 11 sütunlu tabloda telefonda onlara ulaşmak için sayfayı baştan sona
   *  sağa kaydırmak gerekiyordu (28.12.2026, site geneli karar). Sütun 768 px altında
   *  çizilmiyor, satıra basılı tutunca aynı işlemler menüden geliyor. Bilgisayarda
   *  düğmeler yerinde; orada sağ tık da aynı menüyü açar. */
  const [satirMenu, setSatirMenu] = useState<{ s: TabloSatir; x: number; y: number } | null>(null);
  const uzunBasma = useUzunBasma();
  const [araclar, setAraclar] = useState<AracWithRelations[]>([]);
  const [santiyeler, setSantiyeler] = useState<SantiyeBasic[]>([]);
  const [yakitKayitlari, setYakitKayitlari] = useState<AracYakit[]>([]);
  const [alimlar, setAlimlar] = useState<YakitAlim[]>([]);
  const [virmanlar, setVirmanlar] = useState<YakitVirman[]>([]);
  const [limitler, setLimitler] = useState<AracCinsiYakitLimit[]>([]);
  const [kullaniciMap, setKullaniciMap] = useState<Map<string, string>>(new Map());
  const [loading, setLoading] = useState(true);
  const [yakitKiralikDialogOpen, setYakitKiralikDialogOpen] = useState(false);

  // Filtre state'leri
  const bugun = new Date();
  // Filtreler oturum-içi (F5'te korunur, sayfadan çıkınca sıfırlanır). URL'de santiye varsa (deep link)
  // aşağıdaki effect onu zorlar → URL önceliklidir.
  const [filtreSantiyeId, setFiltreSantiyeId] = useOturumFiltresi<string>("yakit:santiye", yakitSearchParams.get("santiye") ?? "");
  // URL'deki santiye parametresi değişirse filtreyi güncelle (Dashboard'dan navigasyonda) — sessionStorage'ı ezer.
  const urlSantiyeParam = yakitSearchParams.get("santiye");
  useEffect(() => {
    if (urlSantiyeParam) {
      setFiltreSantiyeId(urlSantiyeParam);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlSantiyeParam]);
  const [filtreBaslangic, setFiltreBaslangic] = useOturumFiltresi("yakit:bas", `${bugun.getFullYear()}-${String(bugun.getMonth() + 1).padStart(2, "0")}-01`);
  const [filtreBitis, setFiltreBitis] = useOturumFiltresi("yakit:bit", `${bugun.getFullYear()}-${String(bugun.getMonth() + 1).padStart(2, "0")}-${String(new Date(bugun.getFullYear(), bugun.getMonth() + 1, 0).getDate()).padStart(2, "0")}`);
  const [arama, setArama] = useOturumFiltresi("yakit:arama", "");
  // Sadece limit dışı (anomali) kayıtları göster
  const [sadeceLimitDisi, setSadeceLimitDisi] = useState(false);
  // Mobil performans için sayfalama — ilk 200 satır görünür, "Daha fazla" ile artar
  const SAYFA_BOYUTU = 200;
  const [gosterilenSayi, setGosterilenSayi] = useState(SAYFA_BOYUTU);
  // Filtre değişimi sayfayı sıfırla
  useEffect(() => {
    setGosterilenSayi(SAYFA_BOYUTU);
  }, [filtreSantiyeId, filtreBaslangic, filtreBitis, arama, sadeceLimitDisi]);

  // KONUM AYDINLATMASI: yakıt kaydında konum zorunlu olduğu için, kaydı girecek
  // kişi önce ne toplandığını okuyup onaylıyor (konum_onaylari). Onay yoksa
  // "Yakıt Ver" formu yerine önce aydınlatma penceresi açılır.
  const [konumOnayli, setKonumOnayli] = useState<boolean | null>(null);
  const [onayDialogAcik, setOnayDialogAcik] = useState(false);
  // Konum haritası: kaydın girildiği yer + aracın o andaki yeri, arada yol çizgisi.
  const [haritaKayit, setHaritaKayit] = useState<YakitKonumNokta | null>(null);

  // Dialog: Yakıt Ver
  const [verDialogOpen, setVerDialogOpen] = useState(false);
  const [verEditId, setVerEditId] = useState<string | null>(null);
  const [verDialogSantiyeId, setVerDialogSantiyeId] = useState("");
  const [verDialogAracId, setVerDialogAracId] = useState("");
  const [verDialogTarih, setVerDialogTarih] = useState("");
  const [verDialogSaat, setVerDialogSaat] = useState("");
  const [verDialogKmSaat, setVerDialogKmSaat] = useState("");
  const [verDialogMiktar, setVerDialogMiktar] = useState("");
  const [verDialogNotu, setVerDialogNotu] = useState("");
  const [verDialogDepoFull, setVerDialogDepoFull] = useState(false);
  const [verDialogDisYakit, setVerDialogDisYakit] = useState<boolean | null>(null);
  const [verDialogLoading, setVerDialogLoading] = useState(false);
  // Çift tıklama kilidi — state'ten farklı olarak SENKRON, aynı tick'te etkili.
  const kaydediliyorRef = useRef(false);
  // Aydınlatma onayından sonra HANGİ kayıt ekranı açılacak. Eskiden yalnız "Yakıt Ver"
  // konum istiyordu; artık alım, virman ve stok düzeltmesi de istiyor.
  const onayHedefRef = useRef<"ver" | "al" | "vir" | "duz" | null>(null);
  const [menzilSoru, setMenzilSoru] = useState<{ fark: number; menzil: number; birim: string } | null>(null); // 1 depo menzili aşımı Evet/Hayır sorusu

  // Dialog: Yakıt Düzeltme (SADECE yönetici) — eksik/fazla mazotu araçlara hisse oranında dağıt
  const [duzDialogOpen, setDuzDialogOpen] = useState(false);
  const [duzDialogSantiyeId, setDuzDialogSantiyeId] = useState("");
  const [duzDialogTarih, setDuzDialogTarih] = useState("");
  const [duzDialogSaat, setDuzDialogSaat] = useState(""); // HH:MM — varsayılan şu an, elle değiştirilebilir
  const [duzDialogMiktar, setDuzDialogMiktar] = useState(""); // ± litre (negatif olabilir)
  const [duzDialogNotu, setDuzDialogNotu] = useState("");
  const [duzDialogLoading, setDuzDialogLoading] = useState(false);

  // Dialog: Yakıt Al
  const [alDialogOpen, setAlDialogOpen] = useState(false);
  const [alEditId, setAlEditId] = useState<string | null>(null);
  const [alDialogSantiyeId, setAlDialogSantiyeId] = useState("");
  const [alDialogTarih, setAlDialogTarih] = useState("");
  const [alDialogSaat, setAlDialogSaat] = useState("");
  const [alDialogFirma, setAlDialogFirma] = useState("");
  const [alDialogMiktar, setAlDialogMiktar] = useState("");
  const [alDialogBirimFiyat, setAlDialogBirimFiyat] = useState("");
  const [alDialogToplam, setAlDialogToplam] = useState("");
  const [alDialogNotu, setAlDialogNotu] = useState("");
  const [alDialogLoading, setAlDialogLoading] = useState(false);

  // Dialog: Virman
  const [virDialogOpen, setVirDialogOpen] = useState(false);
  const [virEditId, setVirEditId] = useState<string | null>(null);
  const [virDialogGonderen, setVirDialogGonderen] = useState("");
  const [virDialogAlan, setVirDialogAlan] = useState("");
  const [virDialogTarih, setVirDialogTarih] = useState("");
  const [virDialogSaat, setVirDialogSaat] = useState("");
  const [virDialogMiktar, setVirDialogMiktar] = useState("");
  const [virDialogNotu, setVirDialogNotu] = useState("");
  const [virDialogLoading, setVirDialogLoading] = useState(false);

  // Silme onayı
  const [silOnay, setSilOnay] = useState<{ tip: "arac_yakit" | "alim" | "virman"; id: string } | null>(null);

  // Hızlı araç atama (yakıt dialog içinden)
  const [hizliAtamaOpen, setHizliAtamaOpen] = useState(false);
  const [hizliAtamaArama, setHizliAtamaArama] = useState("");

  // Veri yükleme. sessiz=true ise loading iskeleti gösterilmez (tablo DOM'da kalır) —
  // kayıt/düzenleme sonrası kullanılır ki sayfa başa kaymasın, işlem yapılan satırda kalsın.
  const loadAll = useCallback(async (sessiz = false) => {
    if (!sessiz) setLoading(true);
    try {
      const [aracData, santiyeData, limitData, cinsTanimData] = await Promise.all([
        getAraclar(),
        getSantiyelerAll(),
        getAracCinsiYakitLimitler().catch(() => [] as AracCinsiYakitLimit[]),
        getTanimlamalar("arac_cinsi").catch(() => [] as Tanimlama[]),
      ]);
      // Cins → sayaç tipi map'i (tanımlamalardan güncel değer)
      const cinsSayacMap = new Map<string, "km" | "saat">();
      for (const t of cinsTanimData) {
        if (t.kisa_ad === "km" || t.kisa_ad === "saat") cinsSayacMap.set(t.deger, t.kisa_ad);
      }
      // Araçların sayac_tipi'ni tanımlamadaki cins→sayac bilgisiyle senkronize et
      const araclarFixed = (aracData as AracWithRelations[]).map((a) => {
        if (a.cinsi && cinsSayacMap.has(a.cinsi)) {
          const guncelSayac = cinsSayacMap.get(a.cinsi)!;
          if (a.sayac_tipi !== guncelSayac) {
            // DB'yi de arka planda güncelle (sessiz)
            updateArac(a.id, { sayac_tipi: guncelSayac }).catch(() => {});
            return { ...a, sayac_tipi: guncelSayac };
          }
        }
        return a;
      });
      setAraclar(araclarFixed);
      setSantiyeler(santiyeData as SantiyeBasic[]);
      setLimitler(limitData);

      // Kısıtlı kullanıcı tek şantiye atandıysa otomatik seç
      const otoId = otomatikSantiyeId(santiyeData as SantiyeBasic[], kullanici);
      if (otoId) setFiltreSantiyeId(otoId);

      // Tüm yakıt hareketlerini çok geniş aralıkla çek (kümülatif stok doğruluğu için)
      const genisBaslangic = "2000-01-01";
      const genisBitis = "2099-12-31";
      const [yakitData, alimData, virmanData] = await Promise.all([
        getAracYakitlarByRange(null, genisBaslangic, genisBitis).catch(() => [] as AracYakit[]),
        getYakitAlimlarByRange(null, genisBaslangic, genisBitis).catch(() => [] as YakitAlim[]),
        getYakitVirmanlarByRange(genisBaslangic, genisBitis).catch(() => [] as YakitVirman[]),
      ]);
      setYakitKayitlari(yakitData);
      setAlimlar(alimData);
      setVirmanlar(virmanData);

      // Kullanıcı adlarını çek (created_by gösterimi için)
      // RLS sorunu yaşanmaması için API endpoint kullan (service role key ile çalışır)
      const map = await getKullaniciAdMap();
      if (kullanici) map.set(kullanici.id, kullanici.ad_soyad);
      setKullaniciMap(map);
    } catch (err) {
      console.error("Yakıt verileri yüklenirken hata:", err);
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("does not exist") || msg.includes("relation")) {
        toast.error("Yakıt tabloları Supabase'de yok. SQL'i çalıştırmanız gerekiyor.", { duration: toastSuresi() });
      }
    } finally {
      if (!sessiz) setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kullanici]);

  useEffect(() => { loadAll(); }, [loadAll]);

  // KONUM AYDINLATMA ONAYI: yürürlükteki metin onaylanmış mı? Okunamazsa
  // (tablo kurulmadıysa) ekran kilitlenmez — konumOnayiVarMi true döner.
  useEffect(() => {
    if (!kullanici?.id) return;
    let iptal = false;
    konumOnayiVarMi(kullanici.id).then((v) => { if (!iptal) setKonumOnayli(v); });
    return () => { iptal = true; };
  }, [kullanici?.id]);

  // Araç map (hızlı erişim için)
  const aracMap = useMemo(() => {
    const m = new Map<string, AracWithRelations>();
    for (const a of araclar) m.set(a.id, a);
    return m;
  }, [araclar]);

  const santiyeMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of santiyeler) m.set(s.id, s.is_adi);
    return m;
  }, [santiyeler]);

  // Limit map: arac_cinsi + sayac_tipi → limit
  const limitMap = useMemo(() => {
    const m = new Map<string, AracCinsiYakitLimit>();
    for (const l of limitler) m.set(`${l.arac_cinsi}|${l.sayac_tipi}`, l);
    return m;
  }, [limitler]);

  // Aracın genel kümülatif ortalaması hesaplama
  // (ilk kayıt hariç tüketilen lt) / (son km - ilk km)
  // Filtreler uygulanır: santiye + tarih aralığı (kullanıcı belirli bir kapsam istiyor)
  // FULL→FULL TÜKETİM ARALIKLARI (28.11.2026 düzeltmesi).
  //
  // ÖNCEKİ HESAP YANLIŞTI: anlık ortalama, o dolumun litresi ÷ bir önceki KAYDA olan
  // fark idi. Araya full olmayan dolumlar girdiğinde depo yarı boş başlıyor, yani o
  // litre sadece son aralıkta değil, önceki aralıklarda da yakılmış oluyor. Ölçüm:
  //   34-00-24-7675 · 18.11.2026 → 97 L ÷ 2 s = 48,50 L/s (genelin 6,48 katı, kırmızı)
  //   doğrusu (14+37+97) ÷ 22 s = 6,73 L/s — genel ortalamanın (7,48) ALTINDA.
  //   60-00-10-0011 · 20.10.2026 → 301 ÷ 3 = 100,33 L/s; doğrusu 788 ÷ 38 = 20,74.
  // Yani uyarılar gerçek değildi; sahadaki kişi yok yere yakıt kaçağı arıyordu.
  //
  // Doğru yöntem (full-to-full): iki DEPO FULL dolumu arasında verilen BÜTÜN litreler
  // ÷ o iki full arasındaki km/saat farkı. Depo iki uçta da dolu olduğu için aradaki
  // tüketim tam olarak verilen yakıt kadardır.
  //
  // Önünde full dolum OLMAYAN kayıtta anlık ortalama hesaplanmaz: deponun başlangıç
  // seviyesi bilinmediği için üretilecek her rakam uydurma olur.
  const fullAralikMap = useMemo(() => {
    const m = new Map<string, { toplamLt: number; fark: number; araDolum: number; disVar: boolean }>();
    const byArac = new Map<string, AracYakit[]>();
    for (const y of yakitKayitlari) {
      if (filtreSantiyeId && y.santiye_id !== filtreSantiyeId) continue;
      if ((y.km_saat ?? 0) <= 0) continue;   // sayaç girilmemiş kayıt aralığı bozar
      if (!byArac.has(y.arac_id)) byArac.set(y.arac_id, []);
      byArac.get(y.arac_id)!.push(y);
    }
    for (const [aracId, kayitlar] of byArac) {
      const sirali = [...kayitlar].sort((a, b) => hareketKey(a).localeCompare(hareketKey(b)));
      const menzil = aracMap.get(aracId)?.depo_menzil ?? 0;
      let sonFull = -1;          // en son full dolumun indeksi
      let biriken = 0;           // sonFull'dan beri verilen litre
      let araDolum = 0;          // sonFull'dan beri full OLMAYAN dolum sayısı
      let disVar = false;        // aralıkta dış yakıt var mı
      for (let i = 0; i < sirali.length; i++) {
        const k = sirali[i];
        const oncekiFark = i > 0 ? k.km_saat - sirali[i - 1].km_saat : 0;
        // Dış yakıt: manuel (true/false) öncelikli, null ise otomatik (fark > menzil).
        const dis = k.dis_yakit_oncesi === true ? true
          : k.dis_yakit_oncesi === false ? false
          : (menzil > 0 && oncekiFark > 0 && oncekiFark > menzil);
        if (sonFull >= 0) {
          biriken += k.miktar_lt;
          if (dis) disVar = true;
          if (!k.depo_full) araDolum++;
        }
        if (k.depo_full) {
          if (sonFull >= 0) {
            m.set(k.id, {
              toplamLt: biriken,
              fark: k.km_saat - sirali[sonFull].km_saat,
              araDolum,
              disVar,
            });
          }
          sonFull = i; biriken = 0; araDolum = 0; disVar = false;
        }
      }
    }
    return m;
  }, [yakitKayitlari, aracMap, filtreSantiyeId]);

  const aracGenelOrt = useMemo(() => {
    const m = new Map<string, number>();
    // GENEL/KÜMÜLATİF ortalama: TÜM zaman (tarih filtresi UYGULANMAZ — yoksa "genel" olmaz).
    // ŞANTİYE filtresi UYGULANIR: şantiye seçiliyse o şantiyenin geneli; seçili değilse
    // aracın tüm şantiyelerdeki geneli (= Araçlar sekmesiyle birebir). Veri sayfalamayla
    // tam çekiliyor (1000 satır sınırı yok).
    const byArac = new Map<string, AracYakit[]>();
    for (const y of yakitKayitlari) {
      if (filtreSantiyeId && y.santiye_id !== filtreSantiyeId) continue;
      if (!byArac.has(y.arac_id)) byArac.set(y.arac_id, []);
      byArac.get(y.arac_id)!.push(y);
    }
    for (const [aracId, kayitlar] of byArac.entries()) {
      // km/saat GİRİLMEMİŞ (0 veya negatif) kayıtlar dışlanır — yoksa bir sonraki
      // aralığın farkı (sonraki.km − 0 = kocaman) ortalamayı bozar.
      const sirali = [...kayitlar]
        .filter((y) => (y.km_saat ?? 0) > 0)
        .sort((a, b) => hareketKey(a).localeCompare(hareketKey(b)));
      if (sirali.length < 2) continue;
      const arac = aracMap.get(aracId);
      // Sayaç tipi km ise lt/100km, saat ise lt/saat
      const carpan = arac?.sayac_tipi === "saat" ? 1 : 100;
      const menzil = arac?.depo_menzil ?? 0;
      // Aralık-bazlı toplam: her ardışık (önceki→bu) çift için litre ve mesafe.
      // Efektif dış-yakıt aralığı dışlanır: manuel (true/false) öncelikli; null ise
      // OTOMATİK (mesafe menzili aşıyorsa). Fark görünüme bağlı (şantiye-farkı/araç-farkı).
      let toplamLt = 0;
      let toplamMesafe = 0;
      for (let i = 1; i < sirali.length; i++) {
        const oncekiK = sirali[i - 1];
        const buK = sirali[i];
        const mesafe = buK.km_saat - oncekiK.km_saat;
        if (mesafe <= 0) continue;
        const disYakit = buK.dis_yakit_oncesi === true ? true
          : buK.dis_yakit_oncesi === false ? false
          : (menzil > 0 && mesafe > menzil);
        if (disYakit) continue; // dış-yakıt aralığı ortalamaya katılmaz
        toplamLt += buK.miktar_lt;
        toplamMesafe += mesafe;
      }
      if (toplamMesafe <= 0) continue;
      m.set(aracId, (toplamLt / toplamMesafe) * carpan);
    }
    return m;
  }, [yakitKayitlari, aracMap, filtreSantiyeId]);

  // Aracın önceki kaydını bul (tarih+saat'ten önce)
  // santiyeId verilirse önceki kayıt SADECE o şantiyedeki dolumlar arasından bulunur
  // (şantiye filtresi aktifken fark/anlık ortalama şantiye bazlı hesaplansın).
  function oncekiAracKayit(aracId: string, tarih: string, saat: string, mevcutId?: string, santiyeId?: string): AracYakit | null {
    const key = `${tarih}T${saat}`;
    let en: AracYakit | null = null;
    for (const y of yakitKayitlari) {
      if (y.arac_id !== aracId) continue;
      if (santiyeId && y.santiye_id !== santiyeId) continue;
      if (mevcutId && y.id === mevcutId) continue;
      if ((y.km_saat ?? 0) <= 0) continue; // km/saat girilmemiş kayıt önceki sayılmaz
      if (hareketKey(y) >= key) continue;
      if (!en || hareketKey(y) > hareketKey(en)) en = y;
    }
    return en;
  }

  // Tüm hareketleri birleştir ve kümülatif depo stoğunu hesapla
  const tumHareketler = useMemo<Hareket[]>(() => {
    const hs: Hareket[] = [];
    for (const y of yakitKayitlari) {
      hs.push({
        tip: "arac_yakit",
        id: y.id,
        tarih: y.tarih,
        saat: y.saat,
        santiye_id: y.santiye_id,
        arac_id: y.arac_id,
        km_saat: y.km_saat,
        miktar_lt: y.miktar_lt,
        depo_full: y.depo_full ?? false,
        dis_yakit_oncesi: y.dis_yakit_oncesi ?? null, // null = otomatik (menzile göre)
        duzeltme: y.duzeltme === true,
        notu: y.notu,
        created_by: y.created_by,
        arac_mesafe_m: y.arac_mesafe_m ?? null,
        arac_yol_m: y.arac_yol_m ?? null,
        arac_yol_dk: y.arac_yol_dk ?? null,
        konum_dogruluk_m: y.konum_dogruluk_m ?? null,
        konum_lat: y.konum_lat ?? null,
        konum_lng: y.konum_lng ?? null,
        arac_lat: y.arac_lat ?? null,
        arac_lng: y.arac_lng ?? null,
        konum_notu: y.konum_notu ?? null,
        ...duzeltmeKonumu(y),
      });
    }
    for (const a of alimlar) {
      hs.push({
        tip: "alim",
        id: a.id,
        tarih: a.tarih,
        saat: a.saat,
        santiye_id: a.santiye_id,
        tedarikci_firma: a.tedarikci_firma,
        miktar_lt: a.miktar_lt,
        birim_fiyat: a.birim_fiyat,
        notu: a.notu,
        created_by: a.created_by,
        konum_lat: a.konum_lat ?? null,
        konum_lng: a.konum_lng ?? null,
        konum_dogruluk_m: a.konum_dogruluk_m ?? null,
        ...duzeltmeKonumu(a),
      });
    }
    for (const v of virmanlar) {
      hs.push({
        tip: "virman",
        id: v.id,
        tarih: v.tarih,
        saat: v.saat,
        gonderen_santiye_id: v.gonderen_santiye_id,
        alan_santiye_id: v.alan_santiye_id,
        miktar_lt: v.miktar_lt,
        notu: v.notu,
        created_by: v.created_by,
        konum_lat: v.konum_lat ?? null,
        konum_lng: v.konum_lng ?? null,
        konum_dogruluk_m: v.konum_dogruluk_m ?? null,
        ...duzeltmeKonumu(v),
      });
    }
    return hs;
  }, [yakitKayitlari, alimlar, virmanlar]);

  // Her şantiye için her hareket sonrası stok (kümülatif ASC tarama)
  // Key: `${santiyeId}|${hareketId}` → stok
  const stokMap = useMemo(() => {
    const result = new Map<string, number>();
    const siraliAsc = [...tumHareketler].sort((a, b) =>
      hareketKey(a).localeCompare(hareketKey(b)),
    );
    // Şantiye bazlı kümülatif
    const cum = new Map<string, number>();
    for (const h of siraliAsc) {
      if (h.tip === "arac_yakit") {
        cum.set(h.santiye_id, (cum.get(h.santiye_id) ?? 0) - h.miktar_lt);
        result.set(`${h.santiye_id}|${h.id}`, cum.get(h.santiye_id)!);
      } else if (h.tip === "alim") {
        cum.set(h.santiye_id, (cum.get(h.santiye_id) ?? 0) + h.miktar_lt);
        result.set(`${h.santiye_id}|${h.id}`, cum.get(h.santiye_id)!);
      } else if (h.tip === "virman") {
        cum.set(h.gonderen_santiye_id, (cum.get(h.gonderen_santiye_id) ?? 0) - h.miktar_lt);
        cum.set(h.alan_santiye_id, (cum.get(h.alan_santiye_id) ?? 0) + h.miktar_lt);
        result.set(`${h.gonderen_santiye_id}|${h.id}`, cum.get(h.gonderen_santiye_id)!);
        result.set(`${h.alan_santiye_id}|${h.id}`, cum.get(h.alan_santiye_id)!);
      }
    }
    return result;
  }, [tumHareketler]);

  // Seçili şantiyenin SEÇİLİ TARİH ARALIĞINA kadar olan stoğu
  // (filtre tarih aralığının BİTİŞ tarihine kadar olan tüm hareketler kümülatif toplanır)
  // Bu sayede tarih aralığı geçmişe çekildiğinde "o dönemin sonundaki stok" görülür.
  const mevcutDepoStok = useMemo(() => {
    if (!filtreSantiyeId) return null;
    const siraliAsc = [...tumHareketler].sort((a, b) =>
      hareketKey(a).localeCompare(hareketKey(b)),
    );
    let stok = 0;
    for (const h of siraliAsc) {
      // Sadece bitiş tarihine kadar olan hareketler hesaba katılsın
      if (filtreBitis && h.tarih > filtreBitis) continue;
      if (h.tip === "arac_yakit" && h.santiye_id === filtreSantiyeId) stok -= h.miktar_lt;
      else if (h.tip === "alim" && h.santiye_id === filtreSantiyeId) stok += h.miktar_lt;
      else if (h.tip === "virman" && h.gonderen_santiye_id === filtreSantiyeId) stok -= h.miktar_lt;
      else if (h.tip === "virman" && h.alan_santiye_id === filtreSantiyeId) stok += h.miktar_lt;
    }
    return stok;
  }, [tumHareketler, filtreSantiyeId, filtreBitis]);

  // Filtrelenmiş + sıralanmış tablo satırları
  /** Satırın kendi düzenleme penceresini açar. Üç ayrı kayıt türü var (araç yakıtı,
   *  alım, virman); hangisi olduğu satırdan bilinir. Hem İşlem sütunundaki kalem
   *  düğmesi hem de basılı tutma menüsü BURAYI çağırır — iki kopya olmasın. */
  function satirDuzenleAc(h: Hareket) {
    if (h.tip === "arac_yakit") {
      const y = yakitKayitlari.find((x) => x.id === h.id);
      if (y) verDialogDuzenleAc(y);
    } else if (h.tip === "alim") {
      const a = alimlar.find((x) => x.id === h.id);
      if (a) alDialogDuzenleAc(a);
    } else {
      const v = virmanlar.find((x) => x.id === h.id);
      if (v) virDialogDuzenleAc(v);
    }
  }

  const tabloSatirlari = useMemo<TabloSatir[]>(() => {
    // Arama: "kamyon" → kamyon ve kamyonet ikisini de bulur (substring)
    //        "kamyon " (sondaki boşluk) → SADECE "kamyon" tam kelimesini bulur
    const aramaRaw = trAramaNormalize(arama);
    const tamKelime = aramaRaw.trim().length > 0 && aramaRaw !== aramaRaw.trimEnd();
    const aramaQ = aramaRaw.trim();
    let aramaRegex: RegExp | null = null;
    if (tamKelime && aramaQ) {
      const escaped = aramaQ.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      // Normalize edilmiş metinde Türkçe karakterler ASCII'ye dönüşmüş olur
      aramaRegex = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i");
    }

    // Yönetici dışındaki tüm kullanıcılar (şantiye admin + kısıtlı): atanmamış şantiyelerin
    // hareketlerini göremez.
    const izinliSantiyeler = !isYonetici && kullanici?.santiye_ids
      ? new Set(kullanici.santiye_ids)
      : null;

    // Filter
    const filtrelenmis = tumHareketler.filter((h) => {
      // Düzeltme kayıtları SADECE yöneticiye gösterilir (yönetici dışı tüm kullanıcılar gizler).
      if (h.tip === "arac_yakit" && h.duzeltme && !isYonetici) return false;
      if (izinliSantiyeler) {
        if (h.tip === "arac_yakit" || h.tip === "alim") {
          if (!izinliSantiyeler.has(h.santiye_id)) return false;
        } else if (h.tip === "virman") {
          if (!izinliSantiyeler.has(h.gonderen_santiye_id) && !izinliSantiyeler.has(h.alan_santiye_id)) return false;
        }
      }
      // Kısıtlı kullanıcı: ek olarak sadece kendi kayıtlarını ve izinli tarih aralığını görsün
      if (sadeceKendiKayitlari && kullanici) {
        if (h.created_by !== kullanici.id) return false;
        if (!tarihIzinliMi(kullanici, h.tarih, "yakit", "goruntuleme")) return false;
      }

      // Tarih aralığı (yönetici + şantiye admini için)
      // Boş tarih (geçersiz date input gibi) durumunda filtreyi atla
      if ((isYonetici || isShantiyeAdmin)) {
        if (filtreBaslangic && h.tarih < filtreBaslangic) return false;
        if (filtreBitis && h.tarih > filtreBitis) return false;
      }

      // Şantiye filtresi
      if (filtreSantiyeId) {
        if (h.tip === "arac_yakit" || h.tip === "alim") {
          if (h.santiye_id !== filtreSantiyeId) return false;
        } else if (h.tip === "virman") {
          if (h.gonderen_santiye_id !== filtreSantiyeId && h.alan_santiye_id !== filtreSantiyeId) return false;
        }
      }

      // Arama
      if (aramaQ) {
        let text = "";
        const tarihStr = h.tarih ? h.tarih.split("-").reverse().join(".") : "";
        if (h.tip === "arac_yakit") {
          const arac = aracMap.get(h.arac_id);
          text = trAramaNormalize([
            arac?.plaka, arac?.marka, arac?.model, arac?.cinsi,
            santiyeMap.get(h.santiye_id),
            h.notu, tarihStr,
            h.miktar_lt != null ? String(h.miktar_lt) : null,
            h.created_by ? kullaniciMap.get(h.created_by) : null,
          ].filter(Boolean).join(" "));
        } else if (h.tip === "alim") {
          text = trAramaNormalize([
            h.tedarikci_firma,
            santiyeMap.get(h.santiye_id),
            h.notu, tarihStr,
            h.miktar_lt != null ? String(h.miktar_lt) : null,
            h.birim_fiyat != null ? String(h.birim_fiyat) : null,
            h.created_by ? kullaniciMap.get(h.created_by) : null,
          ].filter(Boolean).join(" "));
        } else {
          text = trAramaNormalize([
            santiyeMap.get(h.gonderen_santiye_id),
            santiyeMap.get(h.alan_santiye_id),
            h.notu, tarihStr,
            h.miktar_lt != null ? String(h.miktar_lt) : null,
            h.created_by ? kullaniciMap.get(h.created_by) : null,
          ].filter(Boolean).join(" "));
        }
        if (aramaRegex) {
          // Tam kelime eşleşmesi (boşluk ile sonlandırılmış arama)
          if (!aramaRegex.test(text)) return false;
        } else {
          // Substring eşleşmesi (varsayılan)
          if (!text.includes(aramaQ)) return false;
        }
      }

      return true;
    });

    // DESC sırala (en yeni üstte)
    filtrelenmis.sort((a, b) => hareketKey(b).localeCompare(hareketKey(a)));

    // Her satır için hesaplamalar — virman iki satıra ayrılır (giden + gelen)
    const sonuc: TabloSatir[] = [];
    for (const h of filtrelenmis) {
      if (h.tip === "virman") {
        // Giden satırı (gönderen şantiye)
        const gidenSantiyeId = h.gonderen_santiye_id;
        // Gelen satırı (alan şantiye)
        const gelenSantiyeId = h.alan_santiye_id;

        // Şantiye filtresi varsa sadece ilgili yönü göster, yoksa ikisini de
        const gidenGoster = !filtreSantiyeId || filtreSantiyeId === gidenSantiyeId;
        const gelenGoster = !filtreSantiyeId || filtreSantiyeId === gelenSantiyeId;

        if (gidenGoster) {
          sonuc.push({
            hareket: h, fark: null, anlikOrt: null, genelOrt: null,
            depoStok: stokMap.get(`${gidenSantiyeId}|${h.id}`) ?? null,
            limitAlt: null, limitUst: null, limitIhlali: false, birim: null,
            virmanYon: "giden", satirKey: `virman-giden-${h.id}`,
          });
        }
        if (gelenGoster) {
          sonuc.push({
            hareket: h, fark: null, anlikOrt: null, genelOrt: null,
            depoStok: stokMap.get(`${gelenSantiyeId}|${h.id}`) ?? null,
            limitAlt: null, limitUst: null, limitIhlali: false, birim: null,
            virmanYon: "gelen", satirKey: `virman-gelen-${h.id}`,
          });
        }
        continue;
      }

      // Araç yakıt ve alım — tek satır
      const satir: TabloSatir = {
        hareket: h,
        fark: null,
        anlikOrt: null,
        genelOrt: null,
        depoStok: null,
        limitAlt: null,
        limitUst: null,
        limitIhlali: false,
        birim: null,
        virmanYon: null,
        satirKey: `${h.tip}-${h.id}`,
      };

      // Depo stoğu
      if (filtreSantiyeId) {
        satir.depoStok = stokMap.get(`${filtreSantiyeId}|${h.id}`) ?? null;
      } else if (h.tip === "arac_yakit" || h.tip === "alim") {
        satir.depoStok = stokMap.get(`${h.santiye_id}|${h.id}`) ?? null;
      }

      // Araç yakıt hesaplamaları
      if (h.tip === "arac_yakit") {
        const arac = aracMap.get(h.arac_id);
        satir.birim = arac?.sayac_tipi ?? null;
        // Şantiye filtresi aktifse fark/anlık ortalama o şantiyedeki önceki doluma göre.
        const onceki = oncekiAracKayit(h.arac_id, h.tarih, h.saat, h.id, filtreSantiyeId || undefined);
        if (onceki) {
          const fark = h.km_saat - onceki.km_saat; // görünüm farkı (şantiye seçiliyse şantiye-farkı)
          satir.fark = fark;
          const menzil = arac?.depo_menzil ?? 0;
          // Efektif dış-yakıt: manuel (true/false) öncelikli; null ise OTOMATİK
          // (fark, 1 depo menzilini aşıyorsa dış yakıt). Ortalamadan dışlanır.
          const disYakit = h.dis_yakit_oncesi === true ? true
            : h.dis_yakit_oncesi === false ? false
            : (menzil > 0 && fark > 0 && fark > menzil);
          satir.disYakit = disYakit;
          // Ş (şüphe): şantiye filtreliyken D var AMA aracın GLOBAL farkı menzili AŞMIYOR
          // → bu şantiye-farkı başka şantiyelerdeki dolumlardan kaynaklı, D yanıltıcı olabilir.
          if (filtreSantiyeId && disYakit && menzil > 0) {
            const oncekiArac = oncekiAracKayit(h.arac_id, h.tarih, h.saat, h.id); // global (şantiyesiz)
            if (oncekiArac) {
              const aracFark = h.km_saat - oncekiArac.km_saat;
              satir.disSupheli = aracFark > 0 && aracFark <= menzil;
            }
          }
          // ANLIK ORTALAMA: bu dolumun litresi ÷ bir önceki kayda fark DEĞİL (öyleydi,
          // yanlıştı — bkz. fullAralikMap). Bir önceki DEPO FULL'dan bu doluma kadar
          // verilen bütün litreler ÷ o aralığın farkı. Aralıkta dış yakıt varsa hiç
          // hesaplanmaz; önünde full dolum yoksa da hesaplanmaz (depo seviyesi bilinmez).
          const aralik = h.depo_full ? fullAralikMap.get(h.id) : undefined;
          if (aralik && aralik.fark > 0 && !aralik.disVar) {
            // Sayaç tipi km ise lt/100km, saat ise lt/saat
            const carpan = arac?.sayac_tipi === "saat" ? 1 : 100;
            satir.anlikOrt = (aralik.toplamLt / aralik.fark) * carpan;
            satir.aralikLt = aralik.toplamLt;
            satir.aralikFark = aralik.fark;
            satir.aralikDolum = aralik.araDolum;
          }
        }
        satir.genelOrt = aracGenelOrt.get(h.arac_id) ?? null;

        // Limit kontrolü — ÇARPAN bazlı (genel ortalamanın katı):
        //   Normal band: [genel × alt, genel × üst]
        //   anlık < genel × alt  → AZ tüketim (yeşil, "Alt limit")
        //   anlık > genel × üst  → ÇOK tüketim (kırmızı, "Üst limit")
        if (arac?.cinsi && arac.sayac_tipi) {
          const limit = limitMap.get(`${arac.cinsi}|${arac.sayac_tipi}`);
          if (limit) {
            satir.limitAlt = limit.alt_sinir;
            satir.limitUst = limit.ust_sinir;
            if (satir.anlikOrt !== null && satir.anlikOrt > 0 && satir.genelOrt !== null && satir.genelOrt > 0) {
              const altDeger = satir.genelOrt * limit.alt_sinir;
              const ustDeger = satir.genelOrt * limit.ust_sinir;
              if (satir.anlikOrt < altDeger) {
                satir.limitIhlali = true;
                satir.anlikYon = "alt";
              } else if (satir.anlikOrt > ustDeger) {
                satir.limitIhlali = true;
                satir.anlikYon = "ust";
              }
            }
          }
        }
      }

      sonuc.push(satir);
    }

    // Bağlantılı anomali tespiti: aynı araçta ARDIŞIK iki tüketim dolumu zıt yönde
    // (biri alt, diğeri üst) ve BİRLEŞİK ortalama normal bandın içindeyse → muhtemelen
    // ortadaki dolum yanlışlıkla "depo full" işaretlenmiş. İkisini de işaretle (hesap değişmez).
    {
      // Araçtaki TÜM dolumları sıraya diz (arada başka dolum varsa "ard arda" sayılmaz).
      const aracSatir = new Map<string, TabloSatir[]>();
      for (const s of sonuc) {
        if (s.hareket.tip === "arac_yakit") {
          const aid = s.hareket.arac_id;
          if (!aracSatir.has(aid)) aracSatir.set(aid, []);
          aracSatir.get(aid)!.push(s);
        }
      }
      const fmtH = (h: Hareket) => { const [yy, mm, dd] = h.tarih.split("-"); return `${dd}.${mm}.${yy}${h.saat ? " " + h.saat.slice(0, 5) : ""}`; };
      // İki ARD ARDA dolum bağ kurabilir mi? Kurarsa birleşik ortalamayı döndür, kuramazsa null.
      // Koşullar: ikisinde de anlık ort var, yön zıt (biri genel altı, biri üstü, limit içi olsa da),
      // ve birleşik ortalama her ikisinden de genel ortalamaya daha yakın.
      const bagKur = (x: TabloSatir, y: TabloSatir): number | null => {
        if (x.anlikOrt == null || x.anlikOrt <= 0 || y.anlikOrt == null || y.anlikOrt <= 0) return null;
        const genel = x.genelOrt ?? y.genelOrt;
        if (!genel) return null;
        const xDir = x.anlikOrt < genel ? "alt" : x.anlikOrt > genel ? "ust" : null;
        const yDir = y.anlikOrt < genel ? "alt" : y.anlikOrt > genel ? "ust" : null;
        if (!((xDir === "alt" && yDir === "ust") || (xDir === "ust" && yDir === "alt"))) return null;
        const toplamFark = (x.fark ?? 0) + (y.fark ?? 0);
        if (toplamFark <= 0) return null;
        const xMik = x.hareket.tip === "arac_yakit" ? x.hareket.miktar_lt : 0;
        const yMik = y.hareket.tip === "arac_yakit" ? y.hareket.miktar_lt : 0;
        const aid = x.hareket.tip === "arac_yakit" ? x.hareket.arac_id : "";
        const carpan = aracMap.get(aid)?.sayac_tipi === "saat" ? 1 : 100;
        const birlesik = ((xMik + yMik) / toplamFark) * carpan;
        const cFark = Math.abs(birlesik - genel);
        if (cFark < Math.abs(x.anlikOrt - genel) && cFark < Math.abs(y.anlikOrt - genel)) return birlesik;
        return null;
      };
      for (const [, list] of aracSatir) {
        list.sort((a, b) => hareketKey(a.hareket).localeCompare(hareketKey(b.hareket)));
        for (let j = 0; j < list.length; j++) {
          const cur = list[j];
          if (cur.anlikOrt == null || cur.anlikOrt <= 0) continue;
          const genel = cur.genelOrt;
          // Hem ÖNCEKİ hem SONRAKİ komşuyu dene; birleşiği genele en yakın olanla bağ kur.
          let enIyiOrt: number | null = null;
          let enIyiPartner: TabloSatir | null = null;
          for (const komsu of [list[j - 1], list[j + 1]]) {
            if (!komsu) continue;
            const b = bagKur(cur, komsu);
            if (b == null) continue;
            if (enIyiOrt == null || (genel != null && Math.abs(b - genel) < Math.abs(enIyiOrt - genel))) {
              enIyiOrt = b; enIyiPartner = komsu;
            }
          }
          if (enIyiPartner && enIyiOrt != null) {
            cur.baglantiliAnomali = true;
            cur.birlesikOrt = enIyiOrt;
            cur.baglantiliBilgi = fmtH(enIyiPartner.hareket);
          }
        }
      }
    }

    // "Sadece limit dışı" filtresi: araç yakıt + limit ihlali olan satırları bırak.
    // Bağlantılı (muhtemelen yanlış full) çiftler gerçek ihlal sayılmaz → gösterilmez.
    if (sadeceLimitDisi) {
      return sonuc.filter((s) => s.hareket.tip === "arac_yakit" && s.limitIhlali && !s.baglantiliAnomali);
    }
    return sonuc;
  }, [
    tumHareketler, filtreSantiyeId, filtreBaslangic, filtreBitis, arama,
    aracMap, santiyeMap, stokMap, limitMap, aracGenelOrt, fullAralikMap, kullaniciMap,
    isYonetici, isShantiyeAdmin, sadeceKendiKayitlari, kullanici, sadeceLimitDisi,
  ]);

  // Dönem özet kartları
  const donemOzet = useMemo(() => {
    let toplamAlim = 0;
    let toplamDagitim = 0;
    let virmanGelen = 0;
    let virmanGiden = 0;
    for (const s of tabloSatirlari) {
      const h = s.hareket;
      // "Düzeltme" alımları depo stok düzeltmesidir, satın alma değil → Dönem Alımı'na katma.
      if (h.tip === "alim") { if (h.tedarikci_firma !== "Düzeltme") toplamAlim += h.miktar_lt; }
      else if (h.tip === "arac_yakit") toplamDagitim += h.miktar_lt;
      else if (h.tip === "virman") {
        if (s.virmanYon === "gelen") virmanGelen += h.miktar_lt;
        else if (s.virmanYon === "giden") virmanGiden += h.miktar_lt;
      }
    }
    return { toplamAlim, toplamDagitim, virmanGelen, virmanGiden, virmanNet: virmanGelen - virmanGiden };
  }, [tabloSatirlari]);

  // ============ KONUM ============

  /**
   * KAYIT/DÜZELTME İÇİN KONUM — ZORUNLU. Alınamazsa null döner ve kayıt YAPILMAZ:
   * konumsuz kayıt kabul edilseydi kural "isteyen vermez" hâline gelirdi. Sebep
   * kullanıcıya söylenir, "Konumu aç" düğmesinin durduğu aydınlatma penceresi açılır
   * (tarayıcının izin balonunu kullanıcılar kendi başına beceremiyor).
   */
  async function kayitKonumuAl(neIcin: string): Promise<Konum | null> {
    try {
      return await konumAl();
    } catch (e) {
      toast.error(e instanceof KonumHatasi ? e.message : `Konum alınamadı — ${neIcin} için konum zorunlu.`,
        { duration: toastSuresi() });
      onayHedefRef.current = null;   // kayıt ekranı zaten açık; onaydan sonra yenisi açılmasın
      setOnayDialogAcik(true);
      return null;
    }
  }

  /** İlk giriş konumu — alım, virman ve stok düzeltmesi kaydına yazılır. */
  const girisKonumAlanlari = (k: Konum) => ({
    konum_lat: k.lat,
    konum_lng: k.lng,
    konum_dogruluk_m: k.dogruluk >= 0 ? k.dogruluk : null,
    konum_at: k.an,
  });

  /**
   * DÜZELTME KONUMU — kayıt sonradan değiştirilirken yazılan İKİNCİ konum. İlk giriş
   * konumuna dokunulmaz (kaydın sahada girildiğinin kanıtı o); bu, değişikliğin
   * nereden ve kim tarafından yapıldığını söyler. Her düzenleme öncekinin üstüne yazar.
   */
  const duzeltmeKonumAlanlari = (k: Konum) => ({
    duzeltme_konum_lat: k.lat,
    duzeltme_konum_lng: k.lng,
    duzeltme_konum_dogruluk_m: k.dogruluk >= 0 ? k.dogruluk : null,
    duzeltme_konum_at: k.an,
    duzeltme_by: kullanici?.id ?? null,
  });

  /** Aydınlatma onayı yoksa önce onu aç; true dönerse kayıt ekranı AÇILMAZ. */
  function onayBekletir(hedef: "ver" | "al" | "vir" | "duz", onayAtla: boolean): boolean {
    if (onayAtla || konumOnayli !== false) return false;
    onayHedefRef.current = hedef;
    setOnayDialogAcik(true);
    return true;
  }

  // ============ DIALOG AÇMA FONKSİYONLARI ============

  /**
   * @param onayAtla Onay penceresinden geliniyorsa true.
   *
   * NİYE BAYRAK: onay verildiğinde setKonumOnayli(true) ile verDialogAc() aynı
   * olay içinde çağrılıyor; durum bir sonraki çizimde güncellendiği için
   * fonksiyonun gördüğü değer HÂLÂ false oluyordu ve onay penceresi kendini
   * yeniden açıyordu — "Okudum, onaylıyorum" basılınca pencere kapanmıyordu.
   */
  function verDialogAc(onayAtla = false) {
    // ONAY YOKSA ÖNCE AYDINLATMA: konum zorunlu olduğu için kişi ne
    // toplandığını okumadan kayıt ekranına girmiyor. Onaylayınca form açılır.
    if (onayBekletir("ver", onayAtla)) return;
    setVerEditId(null);
    setVerDialogSantiyeId(filtreSantiyeId || "");
    setVerDialogAracId("");
    const bugunStr = yerelBugun();
    setVerDialogTarih(bugunStr);
    const simdi = new Date();
    setVerDialogSaat(`${String(simdi.getHours()).padStart(2, "0")}:${String(simdi.getMinutes()).padStart(2, "0")}`);
    setVerDialogKmSaat("");
    setVerDialogMiktar("");
    setVerDialogNotu("");
    setVerDialogDepoFull(true);
    setVerDialogDisYakit(null);
    setVerDialogOpen(true);
  }

  function verDialogDuzenleAc(y: AracYakit) {
    setVerEditId(y.id);
    setVerDialogSantiyeId(y.santiye_id);
    setVerDialogAracId(y.arac_id);
    setVerDialogTarih(y.tarih);
    setVerDialogSaat(y.saat.slice(0, 5));
    // Sayıları Türkçe formatta (virgüllü + binlik ayraçlı) yükle —
    // parseParaInput noktayı binlik ayraç sanar, "202.1" → 2021 olur.
    setVerDialogKmSaat(formatParaInput(String(y.km_saat).replace(".", ",")));
    setVerDialogMiktar(formatParaInput(String(y.miktar_lt).replace(".", ",")));
    setVerDialogNotu(y.notu ?? "");
    setVerDialogDepoFull(y.depo_full ?? false);
    setVerDialogDisYakit(y.dis_yakit_oncesi ?? null);
    setVerDialogOpen(true);
  }

  function duzDialogAc(onayAtla = false) {
    if (onayBekletir("duz", onayAtla)) return;
    setDuzDialogSantiyeId(filtreSantiyeId || "");
    setDuzDialogTarih(yerelBugun());
    const sm = new Date();
    setDuzDialogSaat(`${String(sm.getHours()).padStart(2, "0")}:${String(sm.getMinutes()).padStart(2, "0")}`);
    setDuzDialogMiktar("");
    setDuzDialogNotu("");
    setDuzDialogOpen(true);
  }

  function alDialogAc(onayAtla = false) {
    if (onayBekletir("al", onayAtla)) return;
    setAlEditId(null);
    setAlDialogSantiyeId(filtreSantiyeId || "");
    const bugunStr = yerelBugun();
    setAlDialogTarih(bugunStr);
    const simdi = new Date();
    setAlDialogSaat(`${String(simdi.getHours()).padStart(2, "0")}:${String(simdi.getMinutes()).padStart(2, "0")}`);
    setAlDialogFirma("");
    setAlDialogMiktar("");
    setAlDialogBirimFiyat("");
    setAlDialogToplam("");
    setAlDialogNotu("");
    setAlDialogOpen(true);
  }

  function alDialogDuzenleAc(a: YakitAlim) {
    setAlEditId(a.id);
    setAlDialogSantiyeId(a.santiye_id);
    setAlDialogTarih(a.tarih);
    setAlDialogSaat(a.saat.slice(0, 5));
    setAlDialogFirma(a.tedarikci_firma);
    setAlDialogMiktar(formatParaInput(String(a.miktar_lt).replace(".", ",")));
    setAlDialogBirimFiyat(formatParaInput(a.birim_fiyat.toFixed(6).replace(".", ","), 6));
    setAlDialogToplam(formatParaInput((a.miktar_lt * a.birim_fiyat).toFixed(2).replace(".", ",")));
    setAlDialogNotu(a.notu ?? "");
    setAlDialogOpen(true);
  }

  function virDialogAc(onayAtla = false) {
    if (onayBekletir("vir", onayAtla)) return;
    setVirEditId(null);
    setVirDialogGonderen(filtreSantiyeId || "");
    setVirDialogAlan("");
    const bugunStr = yerelBugun();
    setVirDialogTarih(bugunStr);
    const simdi = new Date();
    setVirDialogSaat(`${String(simdi.getHours()).padStart(2, "0")}:${String(simdi.getMinutes()).padStart(2, "0")}`);
    setVirDialogMiktar("");
    setVirDialogNotu("");
    setVirDialogOpen(true);
  }

  function virDialogDuzenleAc(v: YakitVirman) {
    setVirEditId(v.id);
    setVirDialogGonderen(v.gonderen_santiye_id);
    setVirDialogAlan(v.alan_santiye_id);
    setVirDialogTarih(v.tarih);
    setVirDialogSaat(v.saat.slice(0, 5));
    setVirDialogMiktar(formatParaInput(String(v.miktar_lt).replace(".", ",")));
    setVirDialogNotu(v.notu ?? "");
    setVirDialogOpen(true);
  }

  // ============ KAYDETME FONKSİYONLARI ============

  async function verKaydet() {
    // ANINDA kilit: butonun disabled olması bir sonraki render'da etkili oluyor, arada
    // ikinci tıklama geçebiliyor (10.09.2026'da 60 BP 164'te iki özdeş kayıt oluştu).
    // Ref senkron çalıştığı için o pencereyi kapatır.
    if (kaydediliyorRef.current) return;
    kaydediliyorRef.current = true;
    try {
      await verKaydetIc();
    } finally {
      kaydediliyorRef.current = false;
    }
  }

  async function verKaydetIc() {
    if (verEditId ? !yDuzenle : !yEkle) { toast.error(verEditId ? "Düzenleme yetkiniz yok." : "Ekleme yetkiniz yok."); return; }
    if (!verDialogSantiyeId) { toast.error("Şantiye seçin."); return; }
    if (!verDialogAracId) { toast.error("Araç seçin."); return; }
    if (!verDialogTarih) { toast.error("Tarih girin."); return; }
    if (!tarihIzinliMi(kullanici, verDialogTarih, "yakit")) {
      toast.error(`Bu tarihe işlem yapamazsınız. Geriye dönük en fazla ${kullanici?.geriye_donus_gun ?? 0} gün izniniz var.`);
      return;
    }

    if (!verDialogKmSaat.trim()) { toast.error("KM/Saat değeri girin."); return; }
    // parseParaInput: binlik noktaları atar, virgülü ondalık yapar → "480.640" = 480640 (doğru).
    const km = parseParaInput(verDialogKmSaat);
    if (isNaN(km) || km < 0) { toast.error("Geçerli bir KM/Saat değeri girin."); return; }

    const miktar = parseParaInput(verDialogMiktar);
    if (miktar <= 0) { toast.error("Geçerli bir miktar girin."); return; }

    // KM/Saat validasyonu: son kayıttan küçük olamaz (edit modunda mevcut kayıt hariç)
    // Yönetici için kısıtlama yok — eskiye dönük veri girebilir.
    // Bozuk sayaç senaryosu: ya baştan 0 olur (önceki=0, yeni=0 kabul) ya da bozulduğu
    // değerde kalır (önceki=50000, yeni=50000 kabul). Asla DÜŞMEZ — bu yüzden eşitlik OK,
    // küçülme bloklu.
    if (!isYonetici) {
      const sonKayitlar = yakitKayitlari
        .filter((y) => y.arac_id === verDialogAracId && y.id !== verEditId)
        .sort((a, b) => hareketKey(b).localeCompare(hareketKey(a)));
      const son = sonKayitlar.length > 0 ? sonKayitlar[0] : null;
      if (son && km < son.km_saat) {
        const arac = aracMap.get(verDialogAracId);
        const birim = arac?.sayac_tipi === "saat" ? "saat" : "km";
        toast.error(
          `Girilen ${birim} değeri (${formatSayi(km, 0)}) son kayıttaki değerden (${formatSayi(son.km_saat, 0)}) küçük olamaz.`,
          { duration: toastSuresi() },
        );
        return;
      }
    }

    setVerDialogLoading(true);
    try {
      if (verEditId) {
        // DÜZELTME KONUMU: ilk giriş konumu yerinde kalır, bu ayrıca yazılır.
        const dKonum = await kayitKonumuAl("yakıt kaydını düzeltmek");
        if (!dKonum) return;
        await updateAracYakit(verEditId, {
          ...duzeltmeKonumAlanlari(dKonum),
          arac_id: verDialogAracId,
          santiye_id: verDialogSantiyeId,
          tarih: verDialogTarih,
          km_saat: km,
          miktar_lt: miktar,
          depo_full: verDialogDepoFull,
          dis_yakit_oncesi: verDialogDisYakit,
          notu: verDialogNotu.trim() || null,
        });
      } else {
        // ── KONUM ZORUNLU ──
        // Kaydın NEREDE girildiği, aracın o andaki konumuyla karşılaştırılıyor.
        // İzin verilmezse KAYIT YAPILMAZ: konumsuz kayıt kabul edilseydi kural
        // "isteyen vermez" hâline gelir ve kontrolün anlamı kalmazdı. Sebep
        // kullanıcıya olduğu gibi söyleniyor (AGENTS.md "sessiz hata yok").
        let konum: Konum;
        try {
          konum = await konumAl();
        } catch (e) {
          // TOAST YETMİYOR: tarayıcının izin uyarısını kullanıcılar beceremiyor,
          // balonu da okumadan kapatıyorlar. "Konumu aç" düğmesinin bulunduğu
          // aydınlatma penceresi açılıyor — oradan tek dokunuşla izin veriliyor.
          toast.error(e instanceof KonumHatasi ? e.message : "Konum alınamadı — yakıt kaydı için konum zorunlu.",
            { duration: toastSuresi() });
          onayHedefRef.current = null;
          setOnayDialogAcik(true);
          return;
        }

        // ── ARACIN O ANDAKİ KONUMU ──
        // UYDURMA YOK: araçta cihaz yoksa ya da son ölçüm eskiyse mesafe BOŞ
        // kalır, sebebi kayda yazılır. Eski bir ölçümle "araç 40 km uzaktaydı"
        // demek insanı yok yere suçlamak olur.
        let aracLat: number | null = null, aracLng: number | null = null;
        let aracKonumAt: string | null = null, mesafe: number | null = null;
        let yolM: number | null = null, yolDk: number | null = null, yolKaynak: string | null = null;
        let konumNotu: string | null = null;
        const aracKayit = aracMap.get(verDialogAracId);
        const node = (aracKayit?.arvento_node ?? "").trim();
        if (!node) {
          konumNotu = "Araçta takip cihazı tanımlı değil";
        } else {
          try {
            const anlik = (await getAnlikKonumlarDirect()).find((a) => a.node === node);
            if (!anlik || anlik.lat == null || anlik.lng == null) {
              konumNotu = "Aracın canlı konumu okunamadı";
            } else {
              // ARVENTO'DA İKİ TARİH VAR: `tarih` cihazın ÖLÇÜM anı, `guncelleme`
              // bizim senkron anımız. Tazelik ölçüsü ölçüm anıdır — senkron her
              // dakika dönüyor ama cihaz günlerdir haber vermiyor olabilir.
              const olcum = anlik.tarih ? new Date(anlik.tarih) : null;
              const yas = olcum ? (Date.now() - olcum.getTime()) / 60000 : Infinity;
              aracLat = anlik.lat; aracLng = anlik.lng;
              aracKonumAt = olcum ? olcum.toISOString() : null;
              if (yas > ARAC_KONUM_TAZELIK_DK) {
                konumNotu = `Aracın son konum ölçümü ${Math.round(yas / 60)} saat önce — mesafe hesaplanmadı`;
              } else {
                mesafe = mesafeM(konum, { lat: anlik.lat, lng: anlik.lng });
                // YOLDAN MESAFE: listede görünen sayı bu. Servis cevap
                // vermezse boş kalır, ekran kuşbakışına düşer — uydurulmaz.
                // YALNIZ UZAK KAYITTA SORULUR: araç yanındaysa (şüphe eşiğinin altı)
                // rota servisi yola çıkıp dolaşan bir sayı veriyor (2 m yerine 754 m);
                // arazide insan yürüyerek gidiyor, o sayı yanlış izlenim bırakıyor.
                if (mesafeSupheliMi(mesafe, konum.dogruluk >= 0 ? konum.dogruluk : null)) {
                  const y = await yolMesafesi({ lat: anlik.lat, lng: anlik.lng }, konum);
                  if (y) { yolM = y.m; yolDk = y.dk; yolKaynak = y.kaynak; }
                }
              }
            }
          } catch {
            konumNotu = "Aracın canlı konumu okunamadı";
          }
        }

        const simdi = new Date();
        const saatStr = `${String(simdi.getHours()).padStart(2, "0")}:${String(simdi.getMinutes()).padStart(2, "0")}:${String(simdi.getSeconds()).padStart(2, "0")}`;
        await insertAracYakit({
          arac_id: verDialogAracId,
          santiye_id: verDialogSantiyeId,
          tarih: verDialogTarih,
          saat: saatStr,
          km_saat: km,
          miktar_lt: miktar,
          depo_full: verDialogDepoFull,
          dis_yakit_oncesi: verDialogDisYakit,
          notu: verDialogNotu.trim() || null,
          created_by: kullanici?.id ?? null,
          konum_lat: konum.lat,
          konum_lng: konum.lng,
          konum_dogruluk_m: konum.dogruluk >= 0 ? konum.dogruluk : null,
          konum_at: konum.an,
          arac_lat: aracLat,
          arac_lng: aracLng,
          arac_konum_at: aracKonumAt,
          arac_mesafe_m: mesafe,
          arac_yol_m: yolM,
          arac_yol_dk: yolDk,
          arac_yol_kaynak: yolKaynak,
          konum_notu: konumNotu,
        });
      }
      // Araçın güncel göstergesini güncelle (km > 0 ise)
      // RLS bypass için server-side API route kullanıyoruz — kısıtlı kullanıcı
      // araclar tablosunu doğrudan update edemese de bu route service role ile yazar.
      if (km > 0) {
        try {
          await fetch("/api/arac-gosterge", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ arac_id: verDialogAracId, km }),
          });
        } catch (e) {
          console.warn("Araç göstergesi güncellenemedi:", e);
        }
      }
      await loadAll(true);
      toast.success(verEditId ? "Yakıt kaydı güncellendi." : "Yakıt kaydı eklendi.");
      setVerDialogOpen(false);
    } catch (err) {
      // Supabase hataları Error değil düz nesnedir → message alanını oku ([object Object] olmasın).
      const msg = err instanceof Error
        ? err.message
        : (err && typeof err === "object" && "message" in err)
          ? String((err as { message?: unknown }).message ?? "")
          : String(err);
      console.error(err);
      if (msg.includes("does not exist") || msg.includes("relation")) {
        toast.error("arac_yakit tablosu Supabase'de yok. SQL'i çalıştırmanız gerekiyor.", { duration: toastSuresi() });
      } else {
        toast.error(`Kaydetme hatası: ${msg}`, { duration: toastSuresi() });
      }
    } finally {
      setVerDialogLoading(false);
    }
  }

  async function duzKaydet() {
    // Düzeltme SADECE yöneticiye açık
    if (!isYonetici) { toast.error("Düzeltme yetkiniz yok."); return; }
    if (!duzDialogSantiyeId) { toast.error("Şantiye seçin."); return; }
    if (!duzDialogTarih) { toast.error("Tarih girin."); return; }
    if (!tarihIzinliMi(kullanici, duzDialogTarih, "yakit")) {
      toast.error(`Bu tarihe işlem yapamazsınız. Geriye dönük en fazla ${kullanici?.geriye_donus_gun ?? 0} gün izniniz var.`);
      return;
    }
    const miktar = parseDuzMiktar(duzDialogMiktar);
    if (isNaN(miktar) || miktar === 0) { toast.error("Geçerli bir miktar girin (± olabilir, 0 olamaz)."); return; }

    setDuzDialogLoading(true);
    try {
      // Saat: kullanıcının girdiği (HH:MM) → HH:MM:00; boşsa şu an.
      const simdi = new Date();
      const saatStr = duzDialogSaat
        ? `${duzDialogSaat}:00`
        : `${String(simdi.getHours()).padStart(2, "0")}:${String(simdi.getMinutes()).padStart(2, "0")}:${String(simdi.getSeconds()).padStart(2, "0")}`;
      // Düzeltme = o şantiyenin DEPO mazotuna ± stok girişi. Araçlara dağıtım YOK.
      // yakit_alim kaydı "Düzeltme" firma adıyla yazılır → stokMap'te tip "alim"
      // olarak (stok += miktar_lt) sayılır; ± miktar otomatik doğru stok düzeltmesi yapar.
      const konum = await kayitKonumuAl("stok düzeltmesi");
      if (!konum) return;
      await insertYakitAlim({
        ...girisKonumAlanlari(konum),
        santiye_id: duzDialogSantiyeId,
        tarih: duzDialogTarih,
        saat: saatStr,
        tedarikci_firma: "Düzeltme",
        miktar_lt: miktar, // ± olabilir (negatif = dökülme/eksik)
        birim_fiyat: 0,
        notu: duzDialogNotu.trim() || null,
        created_by: kullanici?.id ?? null,
      });
      await loadAll(true);
      toast.success(miktar < 0 ? "Depo stoğundan düzeltme düşüldü." : "Depo stoğuna düzeltme eklendi.");
      setDuzDialogOpen(false);
    } catch (err) {
      const msg = err instanceof Error
        ? err.message
        : (err && typeof err === "object" && "message" in err)
          ? String((err as { message?: unknown }).message ?? "")
          : String(err);
      console.error(err);
      toast.error(`Kaydetme hatası: ${msg}`, { duration: toastSuresi() });
    } finally {
      setDuzDialogLoading(false);
    }
  }

  async function alKaydet() {
    if (alEditId ? !yDuzenle : !yEkle) { toast.error(alEditId ? "Düzenleme yetkiniz yok." : "Ekleme yetkiniz yok."); return; }
    if (!alDialogSantiyeId) { toast.error("Şantiye seçin."); return; }
    if (!alDialogTarih) { toast.error("Tarih girin."); return; }
    if (!tarihIzinliMi(kullanici, alDialogTarih, "yakit")) {
      toast.error(`Bu tarihe işlem yapamazsınız. Geriye dönük en fazla ${kullanici?.geriye_donus_gun ?? 0} gün izniniz var.`);
      return;
    }
    if (!alDialogSaat) { toast.error("Saat girin."); return; }
    if (!alDialogFirma.trim()) { toast.error("Tedarikçi firma girin."); return; }

    // DÜZELTME KAYDI ± OLABİLİR, ALIM OLAMAZ.
    // Depo düzeltmesi "Düzeltme" firma adıyla yakit_alim satırı olarak yazılıyor
    // (bkz. duzKaydet). Eksi değer onun ta kendisi: "depoda 288 lt eksik çıktı".
    // Düzenleme ekranı bunu "geçersiz miktar" diye geri çeviriyordu; var olan
    // bir düzeltme kaydı artık düzeltilemiyordu (10.11.2026).
    // Gerçek alımda eksi anlamsız — orada kural aynı kalıyor.
    const duzeltmeKaydi = alDialogFirma.trim().toLocaleLowerCase("tr") === "düzeltme";
    const miktar = parseDuzMiktar(alDialogMiktar);
    if (isNaN(miktar) || miktar === 0) {
      toast.error(duzeltmeKaydi ? "Geçerli bir miktar girin (± olabilir, 0 olamaz)." : "Geçerli bir miktar girin.");
      return;
    }
    if (!duzeltmeKaydi && miktar < 0) {
      toast.error("Alım miktarı eksi olamaz. Depo düzeltmesi için firma adı \"Düzeltme\" olmalı.");
      return;
    }

    const birimFiyat = parseParaInput(alDialogBirimFiyat);
    if (birimFiyat < 0) { toast.error("Geçerli bir birim fiyat girin."); return; }

    setAlDialogLoading(true);
    try {
      if (alEditId) {
        const dKonum = await kayitKonumuAl("yakıt alımını düzeltmek");
        if (!dKonum) return;
        await updateYakitAlim(alEditId, {
          ...duzeltmeKonumAlanlari(dKonum),
          santiye_id: alDialogSantiyeId,
          tarih: alDialogTarih,
          saat: `${alDialogSaat}:00`,
          tedarikci_firma: formatBaslik(alDialogFirma.trim()),
          miktar_lt: miktar,
          birim_fiyat: birimFiyat,
          notu: alDialogNotu.trim() || null,
        });
      } else {
        // KONUM ZORUNLU: tanker depoya boşaltılırken kaydı giren neredeydi.
        const konum = await kayitKonumuAl("yakıt alımı");
        if (!konum) return;
        await insertYakitAlim({
          ...girisKonumAlanlari(konum),
          santiye_id: alDialogSantiyeId,
          tarih: alDialogTarih,
          saat: `${alDialogSaat}:00`,
          tedarikci_firma: formatBaslik(alDialogFirma.trim()),
          miktar_lt: miktar,
          birim_fiyat: birimFiyat,
          notu: alDialogNotu.trim() || null,
          created_by: kullanici?.id ?? null,
        });
      }
      await loadAll(true);
      toast.success(alEditId ? "Yakıt alımı güncellendi." : "Yakıt alımı kaydedildi.");
      setAlDialogOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(err);
      if (msg.includes("does not exist") || msg.includes("relation")) {
        toast.error("yakit_alim tablosu Supabase'de yok. SQL'i çalıştırmanız gerekiyor.", { duration: toastSuresi() });
      } else {
        toast.error(`Kaydetme hatası: ${msg}`, { duration: toastSuresi() });
      }
    } finally {
      setAlDialogLoading(false);
    }
  }

  async function virKaydet() {
    if (virEditId ? !yDuzenle : !yEkle) { toast.error(virEditId ? "Düzenleme yetkiniz yok." : "Ekleme yetkiniz yok."); return; }
    if (!virDialogGonderen) { toast.error("Gönderen şantiye seçin."); return; }
    if (!virDialogAlan) { toast.error("Alan şantiye seçin."); return; }
    if (virDialogGonderen === virDialogAlan) { toast.error("Gönderen ve alan şantiye aynı olamaz."); return; }
    if (!virDialogTarih) { toast.error("Tarih girin."); return; }
    if (!tarihIzinliMi(kullanici, virDialogTarih, "yakit")) {
      toast.error(`Bu tarihe işlem yapamazsınız. Geriye dönük en fazla ${kullanici?.geriye_donus_gun ?? 0} gün izniniz var.`);
      return;
    }
    if (!virDialogSaat) { toast.error("Saat girin."); return; }

    const miktar = parseParaInput(virDialogMiktar);
    if (isNaN(miktar) || miktar <= 0) { toast.error("Geçerli bir miktar girin."); return; }

    setVirDialogLoading(true);
    try {
      if (virEditId) {
        const dKonum = await kayitKonumuAl("virmanı düzeltmek");
        if (!dKonum) return;
        await updateYakitVirman(virEditId, {
          ...duzeltmeKonumAlanlari(dKonum),
          gonderen_santiye_id: virDialogGonderen,
          alan_santiye_id: virDialogAlan,
          tarih: virDialogTarih,
          miktar_lt: miktar,
          notu: virDialogNotu.trim() || null,
        });
      } else {
        const simdi = new Date();
        const saatStr = `${String(simdi.getHours()).padStart(2, "0")}:${String(simdi.getMinutes()).padStart(2, "0")}:${String(simdi.getSeconds()).padStart(2, "0")}`;
        // KONUM ZORUNLU: yakıt başka şantiyeye aktarılırken kaydı giren neredeydi.
        const konum = await kayitKonumuAl("virman");
        if (!konum) return;
        await insertYakitVirman({
          ...girisKonumAlanlari(konum),
          gonderen_santiye_id: virDialogGonderen,
          alan_santiye_id: virDialogAlan,
          tarih: virDialogTarih,
          saat: saatStr,
          miktar_lt: miktar,
          notu: virDialogNotu.trim() || null,
          created_by: kullanici?.id ?? null,
        });
      }
      await loadAll(true);
      toast.success(virEditId ? "Virman güncellendi." : "Virman kaydedildi.");
      setVirDialogOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(err);
      if (msg.includes("does not exist") || msg.includes("relation")) {
        toast.error("yakit_virman tablosu Supabase'de yok. SQL'i çalıştırmanız gerekiyor.", { duration: toastSuresi() });
      } else {
        toast.error(`Kaydetme hatası: ${msg}`, { duration: toastSuresi() });
      }
    } finally {
      setVirDialogLoading(false);
    }
  }

  async function silOnayla() {
    if (!silOnay) return;
    if (!ySil) { toast.error("Silme yetkiniz yok."); return; }
    try {
      if (silOnay.tip === "arac_yakit") {
        // Yakıt kaydı eklenirken girilen km/saat araca da yazılıyor (araclar.guncel_gosterge).
        // Kayıt silinince bu değer araçta kalıyordu → yanlış girilen km silinse bile araç yüksek
        // göstergede kalıyor, bakım zamanı gelmiş gibi görünüyordu. Silinen kayıt göstergenin
        // KAYNAĞIYSA (araçtaki değer = silinen kaydın km'si) bir öncekine döndürülür.
        const silinen = yakitKayitlari.find((y) => y.id === silOnay.id);
        const aracId = silinen?.arac_id ?? null;
        const gostergeKaynagiydi =
          !!silinen && silinen.km_saat > 0 && aracMap.get(silinen.arac_id)?.guncel_gosterge === silinen.km_saat;

        await deleteAracYakit(silOnay.id);

        if (aracId && gostergeKaynagiydi) {
          try {
            // Silme SONRASI kalan en son gösterge kaydı (yoksa göstergeyi boşalt)
            const onceki = await getSonGostergeKaydi(aracId);
            await fetch("/api/arac-gosterge", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(onceki ? { arac_id: aracId, km: onceki.km_saat } : { arac_id: aracId, temizle: true }),
            });
          } catch (e) {
            console.warn("Araç göstergesi geri alınamadı:", e);
          }
        }
      }
      else if (silOnay.tip === "alim") await deleteYakitAlim(silOnay.id);
      else await deleteYakitVirman(silOnay.id);
      await loadAll(true);
      toast.success("Kayıt silindi.");
      setSilOnay(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(`Silme hatası: ${msg}`);
    }
  }

  // Yakıt Ver dialogunda: seçili aracın son kaydı (bilgi için, edit modunda düzenlenen kayıt hariç)
  const verDialogSonKayit = useMemo(() => {
    if (!verDialogAracId) return null;
    const kayitlar = yakitKayitlari
      .filter((y) => y.arac_id === verDialogAracId && y.id !== verEditId)
      .sort((a, b) => hareketKey(b).localeCompare(hareketKey(a)));
    return kayitlar[0] ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verDialogAracId, verEditId, yakitKayitlari]);

  // 1 DEPO MENZİLİ AŞIMI (anlık uyarı): girilen km/saat, son (km/saat > 0) kayda göre aracın 1 depoyla
  // katedeceği mesafeden (depo_menzil) fazla artmışsa uyar. depo_menzil tanımsızsa (0) uyarı yok.
  const verMenzilUyari = useMemo(() => {
    if (!verDialogAracId || !verDialogKmSaat.trim()) return null;
    const arac = aracMap.get(verDialogAracId);
    const menzil = arac?.depo_menzil ?? 0;
    if (menzil <= 0) return null;
    const km = parseParaInput(verDialogKmSaat);
    if (isNaN(km) || km <= 0) return null;
    const sonK = yakitKayitlari
      .filter((y) => y.arac_id === verDialogAracId && y.id !== verEditId && (y.km_saat ?? 0) > 0)
      .sort((a, b) => hareketKey(b).localeCompare(hareketKey(a)))[0] ?? null;
    if (!sonK || km <= sonK.km_saat) return null;
    const fark = km - sonK.km_saat;
    if (fark <= menzil) return null;
    return { fark, menzil, birim: arac?.sayac_tipi === "saat" ? "saat" : "km" };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verDialogAracId, verDialogKmSaat, verEditId, yakitKayitlari, aracMap]);

  // Seçili şantiyedeki kullanılabilir araçlar (pasif olmayan — trafikten çekildi dahil)
  // Trafikten çekildi araçlara da yakıt verilebilir, sadece "pasif" olanlar hariç tutulur.
  const verDialogAraclari = useMemo(() => {
    if (!verDialogSantiyeId) return [] as AracWithRelations[];
    return araclar
      .filter((a) => (a.durum ?? "aktif") !== "pasif" && a.santiye_id === verDialogSantiyeId)
      .sort((a, b) => a.plaka.localeCompare(b.plaka, "tr"));
  }, [araclar, verDialogSantiyeId]);

  // ============ EXPORT ============

  function exportPDF() {
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const pageWidth = doc.internal.pageSize.getWidth();
    const simdi = new Date().toLocaleString("tr-TR", {
      day: "2-digit", month: "2-digit", year: "numeric",
      hour: "2-digit", minute: "2-digit",
    });
    doc.setFontSize(7);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(150, 150, 150);
    doc.text(`Olusturma: ${simdi}`, pageWidth - 14, 8, { align: "right" });
    doc.setTextColor(0, 0, 0);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    const santiyeAdi = filtreSantiyeId ? (santiyeMap.get(filtreSantiyeId) ?? "") : "Tum Santiyeler";
    doc.text(`Yakit Raporu - ${tr(santiyeAdi)}`, 14, 12);
    doc.setFontSize(9);
    doc.setFont("helvetica", "normal");
    doc.text(`${filtreBaslangic} - ${filtreBitis}`, 14, 17);

    const head = [[
      "Tarih/Saat", "Santiye", "Arac/Kaynak", "Gosterge", "Fark",
      "Miktar", "Anlik Ort.", "Genel Ort.", "Stok", "Kullanıcı Adı",
    ]];
    const body = tabloSatirlari.map((s) => {
      const h = s.hareket;
      const santiyeText = h.tip === "virman"
        ? `${tr(santiyeMap.get(h.gonderen_santiye_id) ?? "-")} -> ${tr(santiyeMap.get(h.alan_santiye_id) ?? "-")}`
        : tr(santiyeMap.get(h.santiye_id) ?? "-");
      let aracText = "-";
      if (h.tip === "arac_yakit") {
        const arac = aracMap.get(h.arac_id);
        aracText = arac ? `${arac.plaka} ${tr([arac.marka, arac.model].filter(Boolean).join(" "))}` : "-";
      } else if (h.tip === "alim") {
        aracText = tr(h.tedarikci_firma);
      } else {
        aracText = "Virman";
      }
      const kmSaatText = h.tip === "arac_yakit" ? formatSayi(h.km_saat, 0) : "-";
      const farkText = s.fark !== null ? formatSayi(s.fark, 0) : "-";
      let miktarText: string;
      if (h.tip === "arac_yakit") miktarText = "-" + formatSayi(h.miktar_lt, 2);
      else if (h.tip === "alim") miktarText = "+" + formatSayi(h.miktar_lt, 2);
      else miktarText = (s.virmanYon === "giden" ? "-" : "+") + formatSayi(h.miktar_lt, 2);
      const anlikText = s.anlikOrt !== null ? formatSayi(s.anlikOrt, 2) + (s.limitIhlali ? " !" : "") : "-";
      const genelText = s.genelOrt !== null ? formatSayi(s.genelOrt, 2) : "-";
      const stokText = s.depoStok !== null ? formatSayi(s.depoStok, 0) : "-";
      const girenText = h.created_by ? tr(kullaniciMap.get(h.created_by) ?? "-") : "-";
      return [
        `${h.tarih ? h.tarih.split("-").reverse().join(".") : "—"} ${h.saat.slice(0, 5)}`,
        santiyeText,
        aracText,
        kmSaatText,
        farkText,
        miktarText,
        anlikText,
        genelText,
        stokText,
        girenText,
      ];
    });

    autoTable(doc, {
      startY: 22,
      head,
      body,
      styles: { fontSize: 7, cellPadding: 1, overflow: "ellipsize", valign: "middle" },
      headStyles: { fillColor: [30, 58, 95], fontSize: 7, textColor: 255, halign: "center" },
      columnStyles: {
        0: { cellWidth: 24 },
        1: { cellWidth: 36, overflow: "ellipsize" },
        2: { cellWidth: 44, overflow: "ellipsize" },
        3: { cellWidth: 18, halign: "right" },
        4: { cellWidth: 16, halign: "right" },
        5: { cellWidth: 20, halign: "right" },
        6: { cellWidth: 22, halign: "right" },
        7: { cellWidth: 22, halign: "right" },
        8: { cellWidth: 24, halign: "right" },
        9: { cellWidth: 32, overflow: "ellipsize" },
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      didParseCell: (data: any) => {
        if (data.section !== "body") return;
        const s = tabloSatirlari[data.row.index];
        if (!s) return;
        const h = s.hareket;
        // Miktar renklendirmesi (sütun 5)
        if (data.column.index === 5) {
          data.cell.styles.fontStyle = "bold";
          if (h.tip === "arac_yakit") data.cell.styles.textColor = [220, 38, 38]; // kırmızı
          else if (h.tip === "alim") data.cell.styles.textColor = [29, 78, 216]; // mavi
          else data.cell.styles.textColor = [0, 0, 0]; // siyah (virman giden/gelen)
        }
        // Limit ihlali (sütun 6)
        if (data.column.index === 6 && s.limitIhlali) {
          data.cell.styles.textColor = [220, 38, 38];
          data.cell.styles.fontStyle = "bold";
        }
      },
    });

    // Özet
    const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
    doc.setFontSize(9);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(0, 0, 0);
    let y = finalY;
    doc.text(`Toplam Alim: ${formatSayi(donemOzet.toplamAlim, 2)} lt`, 14, y); y += 5;
    doc.text(`Toplam Dagitim: ${formatSayi(donemOzet.toplamDagitim, 2)} lt`, 14, y); y += 5;
    if (filtreSantiyeId) {
      doc.text(`Virman Net: ${formatSayi(donemOzet.virmanNet, 2)} lt`, 14, y); y += 5;
      if (mevcutDepoStok !== null) {
        doc.text(`Mevcut Stok: ${formatSayi(mevcutDepoStok, 2)} lt`, 14, y);
      }
    }

    doc.save(`yakit-raporu-${santiyeAdi.replace(/\s+/g, "-")}-${filtreBaslangic}-${filtreBitis}.pdf`);
  }

  function exportExcel() {
    const headers = [
      "Tarih", "Saat", "Şantiye", "Araç / Kaynak", "Gösterge", "Fark",
      "Miktar (lt)", "Anlık Ort.", "Genel Ort.",
      "Depo Stok", "Kullanıcı Adı", "Not",
    ];
    const data = tabloSatirlari.map((s) => {
      const h = s.hareket;
      const santiyeText = h.tip === "virman"
        ? `${santiyeMap.get(h.gonderen_santiye_id) ?? "-"} → ${santiyeMap.get(h.alan_santiye_id) ?? "-"}`
        : (santiyeMap.get(h.santiye_id) ?? "-");
      let aracText = "";
      if (h.tip === "arac_yakit") {
        const arac = aracMap.get(h.arac_id);
        aracText = arac ? `${arac.plaka} ${[arac.marka, arac.model].filter(Boolean).join(" ")}` : "";
      } else if (h.tip === "alim") {
        aracText = h.tedarikci_firma;
      } else {
        aracText = "Virman";
      }
      return [
        h.tarih ? h.tarih.split("-").reverse().join(".") : "—",
        h.saat.slice(0, 5),
        santiyeText,
        aracText,
        h.tip === "arac_yakit" ? h.km_saat : "",
        s.fark ?? "",
        h.miktar_lt,
        s.anlikOrt !== null ? Number(s.anlikOrt.toFixed(3)) : "",
        s.genelOrt !== null ? Number(s.genelOrt.toFixed(3)) : "",
        s.depoStok !== null ? Number(s.depoStok.toFixed(2)) : "",
        h.created_by ? (kullaniciMap.get(h.created_by) ?? "") : "",
        h.notu ?? "",
      ];
    });
    const ws = XLSX.utils.aoa_to_sheet([headers, ...data]);
    ws["!cols"] = headers.map(() => ({ wch: 16 }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Yakit");
    const santiyeAdi = filtreSantiyeId ? (santiyeMap.get(filtreSantiyeId) ?? "") : "tum";
    XLSX.writeFile(wb, `yakit-raporu-${santiyeAdi.replace(/\s+/g, "-")}-${filtreBaslangic}-${filtreBitis}.xlsx`);
  }

  // ============ RENDER ============

  return (
    <div>
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between mb-4 gap-3">
        <h1 className="text-2xl font-bold text-[#1E3A5F] flex items-center gap-2">
          <Fuel size={24} /> Yakıt
        </h1>
        {(isYonetici || isShantiyeAdmin) && (
          <div className="flex items-center gap-2 flex-wrap">
            {/* Kiralık Araç Ekle: yakıt VEYA yönetim/araçlar "ekle" yetkisinden biri yeterli */}
            {(yEkle || hasPermission("yonetim-araclar", "ekle") || hasPermission("puantaj-arac", "ekle")) && (
              <Button variant="outline" size="sm" onClick={() => setYakitKiralikDialogOpen(true)}>
                <Truck size={14} className="mr-1" /> Kiralık Araç Ekle
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={exportPDF} disabled={tabloSatirlari.length === 0}>
              <FileDown size={14} className="mr-1" /> PDF
            </Button>
            <Button variant="outline" size="sm" onClick={exportExcel} disabled={tabloSatirlari.length === 0}>
              <FileSpreadsheet size={14} className="mr-1" /> Excel
            </Button>
          </div>
        )}
      </div>

      {/* Filtre barı */}
      <div className="bg-white rounded-lg border border-gray-200 p-3 mb-4 space-y-3">
        {(isYonetici || isShantiyeAdmin) && (
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
            <div className="space-y-1">
              <Label className="text-[10px] text-gray-500">Şantiye</Label>
              {(() => {
                // Sadece işlemi olan (alım, dağıtım veya virman) şantiyeleri göster.
                // NOT: Depo kapatılmış olsa bile burada görünür — kullanıcı tarihsel
                // verileri inceleyebilsin. Yalnızca yeni işlem (al/ver/virman) yapılamaz
                // (o dropdown'lar ayrıca depo_kapasitesi > 0 filtreliyor).
                const islemliIds = new Set<string>();
                for (const a of alimlar) islemliIds.add(a.santiye_id);
                for (const d of yakitKayitlari) islemliIds.add(d.santiye_id);
                for (const v of virmanlar) { islemliIds.add(v.gonderen_santiye_id); islemliIds.add(v.alan_santiye_id); }
                const islemliSantiyeler = filtreliSantiyeler(santiyeler, kullanici).filter((s) => islemliIds.has(s.id));
                return <SantiyeSelect santiyeler={islemliSantiyeler} value={filtreSantiyeId} onChange={setFiltreSantiyeId} showAll className={selectClass + " w-full"} />;
              })()}
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-gray-500">Başlangıç</Label>
              <input
                type="date"
                value={filtreBaslangic}
                onChange={(e) => setFiltreBaslangic(e.target.value)}
                className={selectClass + " w-full"}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-gray-500">Bitiş</Label>
              <input
                type="date"
                value={filtreBitis}
                onChange={(e) => setFiltreBitis(e.target.value)}
                className={selectClass + " w-full"}
              />
            </div>
            <div className="flex gap-1 items-end">
              {[{ l: "Bu Ay", a: 1 }, { l: "3 Ay", a: 3 }, { l: "6 Ay", a: 6 }, { l: "1 Yıl", a: 12 }].map((b) => (
                <button key={b.l} type="button" onClick={() => {
                  const bitis = new Date();
                  const baslangic = new Date();
                  if (b.a === 1) {
                    // "Bu Ay" → bu ayın 1'i ile bugün
                    baslangic.setDate(1);
                  } else {
                    // "3 Ay" / "6 Ay" / "1 Yıl" → a ay önceki tarihten bugüne
                    baslangic.setMonth(baslangic.getMonth() - b.a);
                  }
                  setFiltreBaslangic(yerelTarih(baslangic));
                  setFiltreBitis(yerelTarih(bitis));
                }}
                  className="h-9 px-2.5 text-[10px] rounded-lg border bg-gray-50 hover:bg-[#64748B] hover:text-white transition-colors">
                  {b.l}
                </button>
              ))}
              <button type="button" onClick={() => {
                // En eski yakıt hareketi tarihi — şantiye seçiliyse o şantiyeye filtrelenir,
                // değilse tüm şantiyeler kapsanır.
                let enEski = "";
                for (const a of alimlar) {
                  if (filtreSantiyeId && a.santiye_id !== filtreSantiyeId) continue;
                  if (a.tarih && (!enEski || a.tarih < enEski)) enEski = a.tarih;
                }
                for (const v of virmanlar) {
                  if (filtreSantiyeId &&
                      v.gonderen_santiye_id !== filtreSantiyeId &&
                      v.alan_santiye_id !== filtreSantiyeId) continue;
                  if (v.tarih && (!enEski || v.tarih < enEski)) enEski = v.tarih;
                }
                setFiltreBaslangic(enEski || "");
                setFiltreBitis(yerelBugun());
              }}
                className="h-9 px-2.5 text-[10px] rounded-lg border bg-gray-50 hover:bg-[#64748B] hover:text-white transition-colors">
                Tümü
              </button>
            </div>
            <div className="md:col-span-2 space-y-1">
              <Label className="text-[10px] text-gray-500">Arama</Label>
              <div className="relative">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  value={arama}
                  onChange={(e) => setArama(e.target.value)}
                  placeholder="Ara... (sonuna boşluk bırak: tam kelime)"
                  className={selectClass + " w-full pl-8"}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-gray-500">&nbsp;</Label>
              <button
                type="button"
                onClick={() => setSadeceLimitDisi((v) => !v)}
                className={`h-9 px-3 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors w-full justify-center ${
                  sadeceLimitDisi
                    ? "bg-amber-500 border-amber-600 text-white hover:bg-amber-600"
                    : "bg-white border-gray-200 text-gray-600 hover:bg-amber-50 hover:text-amber-700 hover:border-amber-300"
                }`}
                title={sadeceLimitDisi ? "Tüm hareketleri göster" : "Sadece limit dışı (anomali) kayıtları göster"}
              >
                <AlertTriangle size={14} />
                {sadeceLimitDisi ? "Limit Dışı (Aktif)" : "Sadece Limit Dışı"}
              </button>
            </div>
          </div>
        )}

        {/* Kısıtlı kullanıcı (filtre grid'ini görmeyen) için arama — plaka, marka/model, not vb. */}
        {!(isYonetici || isShantiyeAdmin) && (
          <div className="space-y-1">
            <Label className="text-[10px] text-gray-500">Arama</Label>
            <div className="relative">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                value={arama}
                onChange={(e) => setArama(e.target.value)}
                placeholder="Plaka, marka, model, not... (sonuna boşluk: tam kelime)"
                className={selectClass + " w-full pl-8"}
              />
            </div>
          </div>
        )}

        {yEkle && (
          <div className={`grid grid-cols-1 sm:grid-cols-3 ${isYonetici ? "lg:grid-cols-4" : ""} gap-2 w-full sm:w-auto`}>
            <Button className="bg-emerald-600 hover:bg-emerald-700 text-white h-11 text-sm" onClick={() => verDialogAc()}>
              <Plus size={16} className="mr-1.5" /> Yakıt Ver
            </Button>
            <Button className="bg-blue-600 hover:bg-blue-700 text-white h-11 text-sm" onClick={() => alDialogAc()}>
              <Download size={16} className="mr-1.5" /> Yakıt Al (Depo)
            </Button>
            <Button className="bg-purple-600 hover:bg-purple-700 text-white h-11 text-sm" onClick={() => virDialogAc()}>
              <RefreshCcw size={16} className="mr-1.5" /> Şantiye Virmanı
            </Button>
            {/* Düzeltme — SADECE yönetici */}
            {isYonetici && (
              <Button className="bg-indigo-600 hover:bg-indigo-700 text-white h-11 text-sm" onClick={() => duzDialogAc()}>
                <AlertTriangle size={16} className="mr-1.5" /> Düzeltme
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Özet kartları — sadece yönetici */}
      {(isYonetici || isShantiyeAdmin) && <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
        <div className="bg-white rounded-lg border border-gray-200 p-3">
          <div className="text-[10px] text-gray-500 uppercase font-semibold">Mevcut Depo Stoğu</div>
          <div className={`text-xl font-bold ${mevcutDepoStok !== null && mevcutDepoStok < 0 ? "text-red-600" : "text-[#1E3A5F]"}`}>
            {mevcutDepoStok !== null ? formatLt(mevcutDepoStok) : "—"}
          </div>
          <div className="text-[10px] text-gray-400">{filtreSantiyeId ? "Seçili şantiye" : "Şantiye seçin"}</div>
        </div>
        <div className="bg-white rounded-lg border border-gray-200 p-3">
          <div className="text-[10px] text-gray-500 uppercase font-semibold">Dönem Alımı</div>
          <div className="text-xl font-bold text-blue-700">{formatLt(donemOzet.toplamAlim)}</div>
          <div className="text-[10px] text-gray-400">Depoya gelen</div>
        </div>
        <div className="bg-white rounded-lg border border-gray-200 p-3">
          <div className="text-[10px] text-gray-500 uppercase font-semibold">Dönem Dağıtımı</div>
          <div className="text-xl font-bold text-emerald-700">{formatLt(donemOzet.toplamDagitim)}</div>
          <div className="text-[10px] text-gray-400">Araçlara verilen</div>
        </div>
        <div className="bg-white rounded-lg border border-gray-200 p-3">
          <div className="text-[10px] text-gray-500 uppercase font-semibold">Virman</div>
          {/* Mobilde alt alta — sayılar büyüyünce yan yana sığmıyordu */}
          <div className="flex flex-col sm:flex-row sm:items-baseline sm:gap-2">
            <div>
              <span className="text-sm font-bold text-emerald-700">+{formatMiktar(donemOzet.virmanGelen)}</span>
              <span className="text-[9px] text-gray-400 ml-0.5">gelen</span>
            </div>
            <div>
              <span className="text-sm font-bold text-red-600">−{formatMiktar(donemOzet.virmanGiden)}</span>
              <span className="text-[9px] text-gray-400 ml-0.5">giden</span>
            </div>
          </div>
          <div className={`text-lg font-bold ${donemOzet.virmanNet < 0 ? "text-red-600" : "text-purple-700"}`}>
            Net: {formatLt(donemOzet.virmanNet)}
          </div>
        </div>
      </div>}

      {/* Kısıtlı kullanıcı bilgi notu (şantiye admini görmesin) */}
      {sadeceKendiKayitlari && kullanici && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-2 mb-4 text-xs text-amber-800">
          Sadece kendi girdiğiniz kayıtları görebilirsiniz{(() => { const g = izinGunSayisi(kullanici, "yakit", "goruntuleme"); return g != null ? ` (son ${g} gün)` : ""; })()}.
        </div>
      )}

      {/* Ana tablo */}
      {loading ? (
        <div className="text-center py-16 bg-white rounded-lg border border-gray-200 text-gray-500">
          Yükleniyor...
        </div>
      ) : tabloSatirlari.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-lg border border-gray-200">
          <Fuel size={48} className="mx-auto text-gray-300 mb-4" />
          <p className="text-gray-500">Bu kriterlere uygun yakıt kaydı bulunamadı.</p>
          <p className="text-[11px] text-gray-400 mt-1">Filtreleri değiştirin veya yeni kayıt ekleyin.</p>
        </div>
      ) : (
        <div className="bg-white rounded-lg border border-gray-200 overflow-x-auto">
          <Table className="text-xs">
            <TableHeader className="!z-[50]">
              <TableRow className="bg-[#64748B] hover:bg-[#64748B]">
                <TableHead className="text-white text-[11px] px-2 whitespace-nowrap sticky top-0 z-[50] bg-[#64748B]">Tarih/Saat</TableHead>
                <TableHead className="text-white text-[11px] px-2 min-w-[180px] sticky top-0 left-0 z-[60] bg-[#64748B]">Araç / Kaynak</TableHead>
                <TableHead className="text-white text-[11px] px-2 text-right min-w-[80px] sticky top-0 z-[50] bg-[#64748B]">Gösterge</TableHead>
                <TableHead className="text-white text-[11px] px-2 text-right min-w-[70px] sticky top-0 z-[50] bg-[#64748B]">Fark</TableHead>
                <TableHead className="text-white text-[11px] px-2 text-right min-w-[90px] sticky top-0 z-[50] bg-[#64748B]">Miktar</TableHead>
                <TableHead className="text-white text-[11px] px-2 text-right min-w-[90px] sticky top-0 z-[50] bg-[#64748B]">Anlık Ort.</TableHead>
                <TableHead className="text-white text-[11px] px-2 text-right min-w-[90px] sticky top-0 z-[50] bg-[#64748B]">Genel Ort.</TableHead>
                <TableHead className="text-white text-[11px] px-2 text-right min-w-[70px] sticky top-0 z-[50] bg-[#0f2540]">Stok</TableHead>
                <TableHead className="text-white text-[11px] px-2 min-w-[120px] sticky top-0 z-[50] bg-[#64748B]">Kullanıcı Adı</TableHead>
                <TableHead className="text-white text-[11px] px-2 min-w-[120px] sticky top-0 z-[50] bg-[#64748B]">Not</TableHead>
                {/* Dar ekranda bu sütun YOK: işlemler satıra basılı tutunca menüden gelir. */}
                {(yDuzenle || ySil) && <TableHead className="hidden md:table-cell text-white text-[11px] px-2 text-center w-[70px] sticky top-0 z-[50] bg-[#64748B]">İşlem</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {tabloSatirlari.slice(0, gosterilenSayi).map((s) => {
                const h = s.hareket;
                const birimEki = s.birim === "saat" ? " L/s" : s.birim === "km" ? " L/100km" : "";

                let aracKaynakText: React.ReactNode = "—";
                if (h.tip === "arac_yakit") {
                  const arac = aracMap.get(h.arac_id);
                  if (arac) {
                    aracKaynakText = (
                      <div>
                        <div className="font-bold flex items-center gap-1">
                          {arac.plaka}
                          {h.duzeltme && (
                            <span
                              className="text-[9px] bg-indigo-100 text-indigo-700 px-1 rounded font-bold"
                              title="Yakıt düzeltmesi — mazot dökülmesi/yazılmaması nedeniyle hisse oranında dağıtılan ± litre. Gerçek dolum değildir, tüketim ortalamasına katılmaz."
                            >
                              Düzeltme
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-gray-500 truncate max-w-[180px]">
                          {[arac.marka, arac.model, arac.cinsi].filter(Boolean).join(" · ")}
                        </div>
                      </div>
                    );
                  }
                } else if (h.tip === "alim") {
                  const duzeltmeAlim = h.tedarikci_firma === "Düzeltme";
                  aracKaynakText = (
                    <div>
                      <div className={`font-semibold ${duzeltmeAlim ? "text-indigo-700" : "text-gray-700"}`}>{h.tedarikci_firma}</div>
                      <div className="text-[10px] text-gray-500">{duzeltmeAlim ? "Stok düzeltmesi" : "Tedarikçi"}</div>
                    </div>
                  );
                } else if (h.tip === "virman") {
                  if (s.virmanYon === "giden") {
                    aracKaynakText = (
                      <div>
                        <div className="font-semibold text-red-700">→ {santiyeMap.get(h.alan_santiye_id) ?? "—"}</div>
                        <div className="text-[10px] text-gray-500">Giden virman · {santiyeMap.get(h.gonderen_santiye_id) ?? ""}</div>
                      </div>
                    );
                  } else {
                    aracKaynakText = (
                      <div>
                        <div className="font-semibold text-emerald-700">← {santiyeMap.get(h.gonderen_santiye_id) ?? "—"}</div>
                        <div className="text-[10px] text-gray-500">Gelen virman · {santiyeMap.get(h.alan_santiye_id) ?? ""}</div>
                      </div>
                    );
                  }
                }

                const rowRenk =
                  h.tip === "arac_yakit" ? "border-l-4 border-l-emerald-400" :
                  h.tip === "alim" ? "border-l-4 border-l-blue-400" :
                  s.virmanYon === "giden" ? "border-l-4 border-l-red-400" :
                  "border-l-4 border-l-purple-400";
                return (
                  <TableRow
                    key={s.satirKey}
                    className={`group hover:bg-gray-200 ${rowRenk}`}
                    {...uzunBasma((x, y) => setSatirMenu({ s, x, y }), {
                      aktif: yDuzenle || ySil,
                      secimKapali: true,
                      // Bilgisayarda İşlem sütunu duruyor; aynı işleri bir de sağ tıkla sunmaya gerek yok.
                      sagTikYok: true,
                      // Satırdaki kendi düğmeleri (konum rozeti, harita...) kendi işini yapsın.
                      atla: (hedef) => !!hedef?.closest("button, a, input"),
                    })}
                  >
                    <TableCell className="px-2 whitespace-nowrap">
                      <div className="text-[11px] font-semibold">{h.tarih ? h.tarih.split("-").reverse().join(".") : "—"}</div>
                      <div className="text-[10px] text-gray-500">{h.saat.slice(0, 5)}</div>
                    </TableCell>
                    {/* group-hover: sola sabit olduğu için kendi zemini var, satır vurgusuna katılsın. */}
                    <TableCell className="px-2 max-w-[140px] sticky left-0 bg-white group-hover:bg-gray-200 transition-colors">
                      <div className="truncate" style={{ maxWidth: "20ch" }} title={
                        h.tip === "arac_yakit"
                          ? `${aracMap.get(h.arac_id)?.plaka ?? ""} ${[aracMap.get(h.arac_id)?.marka, aracMap.get(h.arac_id)?.model, aracMap.get(h.arac_id)?.cinsi].filter(Boolean).join(" · ")}`
                          : h.tip === "alim" ? h.tedarikci_firma
                          : h.tip === "virman" ? (s.virmanYon === "giden" ? `→ ${santiyeMap.get(h.alan_santiye_id) ?? ""}` : `← ${santiyeMap.get(h.gonderen_santiye_id) ?? ""}`)
                          : ""
                      }>
                        {aracKaynakText}
                      </div>
                    </TableCell>
                    <TableCell className="px-2 text-right">
                      {h.tip === "arac_yakit" ? (
                        <span className="font-semibold">
                          {formatSayi(h.km_saat, 0)}
                          <span className="text-[9px] text-gray-400 ml-0.5">{aracMap.get(h.arac_id)?.sayac_tipi === "saat" ? "s" : "km"}</span>
                        </span>
                      ) : "—"}
                    </TableCell>
                    <TableCell className="px-2 text-right text-gray-600">
                      {s.fark !== null ? `+${formatSayi(s.fark, 0)}` : "—"}
                    </TableCell>
                    <TableCell className="px-2 text-right font-semibold">
                      {h.tip === "arac_yakit" ? (
                        <span className="text-emerald-700">−{formatMiktar(h.miktar_lt)}{h.depo_full && <span className="ml-1 text-[9px] bg-emerald-100 text-emerald-700 px-1 rounded font-bold">F</span>}{s.disYakit && <span className="ml-1 text-[9px] bg-amber-100 text-amber-700 px-1 rounded font-bold" title="Dışarıdan yakıt alındı (fark menzili aştı veya manuel) — bu aralık ortalamaya katılmaz. Kaldırmak için kaydı düzenleyip 'Dışarıdan yakıt alındı'yı kapatın.">D</span>}{s.disSupheli && <span className="ml-1 text-[9px] bg-orange-100 text-orange-700 px-1 rounded font-bold" title="Bu şantiyedeki fark, aracın başka şantiyelerdeki dolumlarından kaynaklanıyor olabilir — aracın gerçek farkı menzili aşmıyor. D'yi gözden geçirin.">Ş</span>}</span>
                      ) : h.tip === "alim" ? (
                        // Düzeltme negatif olabilir → işarete göre göster (+ mavi / − kırmızı), "+-" olmasın
                        <span className={h.miktar_lt < 0 ? "text-rose-600" : "text-blue-700"}>{h.miktar_lt < 0 ? "−" : "+"}{formatMiktar(Math.abs(h.miktar_lt))}</span>
                      ) : (
                        <span className={s.virmanYon === "giden" ? "text-red-600" : "text-emerald-700"}>
                          {s.virmanYon === "giden" ? "−" : "+"}{formatMiktar(h.miktar_lt)}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="px-2 text-right">
                      {s.anlikOrt !== null ? (() => {
                        // Limit ihlali yönü (ÇARPAN bazlı):
                        //  - anlık > genel × üst → ÇOK tüketim → "Üst limit aşıldı" → KIRMIZI
                        //  - anlık < genel × alt → AZ tüketim → "Alt limit aşıldı" → YEŞİL
                        let limitYon: "ust" | "alt" | null = null;
                        let kat: number | null = null; // anlık, genelin kaç katı
                        if (s.limitIhlali && s.genelOrt !== null && s.genelOrt > 0 && s.anlikOrt > 0 && s.limitUst !== null && s.limitAlt !== null) {
                          kat = s.anlikOrt / s.genelOrt;
                          if (s.anlikOrt > s.genelOrt * s.limitUst) limitYon = "ust";       // çok tüketim → kırmızı
                          else if (s.anlikOrt < s.genelOrt * s.limitAlt) limitYon = "alt";  // az tüketim → yeşil
                        }
                        // Bağlantılı (muhtemelen yanlış full) → gerçek ihlal değil: açık turuncu (koyu değil).
                        const renkClass = s.baglantiliAnomali
                          ? "text-orange-400 font-normal"
                          : limitYon === "ust"
                          ? "text-red-600 font-bold"
                          : limitYon === "alt"
                          ? "text-emerald-600 font-bold"
                          : "text-gray-700";
                        const altRenk = limitYon === "ust" ? "text-red-500" : "text-emerald-600";
                        return (
                          <div className="flex flex-col items-end">
                            <span className={renkClass}>
                              {formatSayi(s.anlikOrt, 2)}{birimEki}
                            </span>
                            {/* Araya full OLMAYAN dolum girdiyse anlık ortalama bu satırın
                                litre/farkından ÇIKMAZ: bir önceki depo full'dan beri verilen
                                bütün litreler kullanılır. Hangi aralık olduğu yazılmazsa
                                kullanıcı rakamı satırdaki sayılarla doğrulayamaz. */}
                            {(s.aralikDolum ?? 0) > 0 && s.aralikLt != null && s.aralikFark != null && (
                              <span
                                className="text-[9px] text-gray-400"
                                title={`Bu dolumdan önce depo full YAPILMAMIŞ ${s.aralikDolum} dolum var. Tüketim iki "Depo Full" arası hesaplanır: aradaki bütün yakıt (${formatMiktar(s.aralikLt)} Lt) ÷ o aralığın farkı (${formatSayi(s.aralikFark, 0)}). Sadece bu satırın litresini bu satırın farkına bölmek, depo yarı boş başladığı için gerçekte olmayan bir yükseklik gösterirdi.`}
                              >
                                full→full · {formatMiktar(s.aralikLt)} Lt / {formatSayi(s.aralikFark, 0)}
                              </span>
                            )}
                            {limitYon && kat !== null && !s.baglantiliAnomali && (
                              <span
                                className={`text-[9px] flex items-center gap-0.5 ${altRenk}`}
                                title={`Anlık, genel ortalamanın ${kat.toFixed(2)} katı (Limit çarpanı: alt ${s.limitAlt} – üst ${s.limitUst}).${(s.aralikDolum ?? 0) > 0 ? ` Anlık ortalama iki "Depo Full" arası hesaplandı: ${formatMiktar(s.aralikLt ?? 0)} Lt / ${formatSayi(s.aralikFark ?? 0, 0)} fark, arada ${s.aralikDolum} full olmayan dolum var.` : ""}`}
                              >
                                <AlertTriangle size={8} />
                                {limitYon === "ust" ? "Üst limit aşıldı" : "Alt limit aşıldı"} · {kat.toFixed(2)} kat
                              </span>
                            )}
                            {s.baglantiliAnomali && (
                              <span
                                className="text-[9px] flex items-center gap-0.5 text-orange-400 font-normal"
                                title={`${s.baglantiliBilgi ? `${s.baglantiliBilgi} tarihli dolumla bağlantılı. ` : ""}Muhtemelen biri yanlışlıkla 'Depo Full' işaretlendi. İkisinin BİRLEŞİK ortalaması ${s.birlesikOrt != null ? formatSayi(s.birlesikOrt, 2) : "-"}${birimEki} ve normale daha yakın. Düzeltmek için ilgili dolumun 'Depo Full' işaretini kaldırın.`}
                              >
                                🔗 Bağlantılı{s.baglantiliBilgi ? `: ${s.baglantiliBilgi}` : "?"} · birleşik {s.birlesikOrt != null ? formatSayi(s.birlesikOrt, 2) : "-"}{birimEki}
                              </span>
                            )}
                          </div>
                        );
                      })() : "—"}
                    </TableCell>
                    <TableCell className="px-2 text-right text-gray-700">
                      {s.genelOrt !== null ? formatSayi(s.genelOrt, 2) + birimEki : "—"}
                    </TableCell>
                    <TableCell className="px-2 text-right bg-blue-50 font-bold text-[#1E3A5F]">
                      {s.depoStok !== null ? (
                        <span className={s.depoStok < 0 ? "text-red-600" : ""}>
                          {formatMiktar(s.depoStok)}
                        </span>
                      ) : "—"}
                    </TableCell>
                    <TableCell className="px-2 text-[10px] text-gray-600">
                      {h.created_by ? (kullaniciMap.get(h.created_by) ?? "—") : "—"}
                      {/* KONUM KONTROLÜ: kaydın girildiği yer ile aracın o andaki
                          yeri arasındaki mesafe. Kullanıcı adının altında duruyor —
                          "kim girdi" ile "nereden girdi" aynı soruya ait.
                          SAPMA PAYI HESABA KATILIR: telefon 800 m yanılıyorsa
                          600 m'lik fark şüpheli sayılmaz (mesafeSupheliMi). */}
                      {h.tip === "arac_yakit" ? (
                        <KonumRozeti h={h} ac={() => {
                          if (h.konum_lat == null || h.konum_lng == null) return;
                          setHaritaKayit({
                            konum_lat: h.konum_lat, konum_lng: h.konum_lng,
                            konum_dogruluk_m: h.konum_dogruluk_m ?? null,
                            arac_lat: h.arac_lat ?? null, arac_lng: h.arac_lng ?? null,
                            arac_mesafe_m: h.arac_mesafe_m ?? null,
                            arac_yol_m: h.arac_yol_m ?? null,
                            arac_yol_dk: h.arac_yol_dk ?? null,
                            plaka: aracMap.get(h.arac_id)?.plaka ?? null,
                            baslik: `${h.tarih ? h.tarih.split("-").reverse().join(".") : ""} ${h.saat?.slice(0, 5) ?? ""}`,
                          });
                        }} />
                      ) : h.konum_lat != null && h.konum_lng != null ? (
                        // ALIM / VİRMAN: karşılaştırılacak araç yok, yalnız kaydın
                        // girildiği nokta. Eski kayıtlarda konum yok — rozet çıkmaz.
                        <NoktaRozeti etiket="konum" sinif="bg-sky-100 text-sky-700"
                          ipucu={[
                            "Kaydın girildiği yer",
                            h.konum_dogruluk_m != null ? `telefon sapma payı ±${h.konum_dogruluk_m} m` : "sapma payı bilinmiyor",
                            "haritada görmek için tıklayın",
                          ].join(" · ")}
                          ac={() => setHaritaKayit({
                            konum_lat: h.konum_lat as number, konum_lng: h.konum_lng as number,
                            konum_dogruluk_m: h.konum_dogruluk_m ?? null,
                            pencereBaslik: h.tip === "virman" ? "Virman kaydı konumu" : "Yakıt alımı konumu",
                            baslik: `${h.tarih ? h.tarih.split("-").reverse().join(".") : ""} ${h.saat?.slice(0, 5) ?? ""}`,
                          })} />
                      ) : null}
                      {/* DÜZELTME KONUMU: kayıt sonradan değiştirildiyse İKİNCİ rozet.
                          İlk konum kaydın nerede girildiğini, bu ise son değişikliğin
                          nereden ve kim tarafından yapıldığını söyler. */}
                      {h.duzeltme_konum_lat != null && h.duzeltme_konum_lng != null && (() => {
                        const kim = h.duzeltme_by ? (kullaniciMap.get(h.duzeltme_by) ?? "bilinmiyor") : "bilinmiyor";
                        const ne = h.duzeltme_konum_at
                          ? new Date(h.duzeltme_konum_at).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })
                          : "";
                        return (
                          <NoktaRozeti etiket="düzeltme" sinif="bg-violet-100 text-violet-700"
                            ipucu={[
                              `Son düzeltme: ${kim}${ne ? ` · ${ne}` : ""}`,
                              h.duzeltme_konum_dogruluk_m != null ? `telefon sapma payı ±${h.duzeltme_konum_dogruluk_m} m` : "sapma payı bilinmiyor",
                              "haritada görmek için tıklayın",
                            ].join(" · ")}
                            ac={() => setHaritaKayit({
                              konum_lat: h.duzeltme_konum_lat as number, konum_lng: h.duzeltme_konum_lng as number,
                              konum_dogruluk_m: h.duzeltme_konum_dogruluk_m ?? null,
                              pencereBaslik: "Düzeltme konumu",
                              noktaEtiket: "Düzeltmenin yapıldığı yer",
                              baslik: `${kim}${ne ? ` · ${ne}` : ""}`,
                            })} />
                        );
                      })()}
                    </TableCell>
                    <TableCell className="px-2 text-[10px] text-gray-500 max-w-[120px] truncate" title={h.notu ?? ""}>
                      {h.notu || "—"}
                    </TableCell>
                    {(yDuzenle || ySil) && (
                      <TableCell className="hidden md:table-cell px-2 text-center">
                        <div className="flex items-center justify-center gap-1">
                          {yDuzenle && (
                            <button
                              type="button"
                              onClick={() => satirDuzenleAc(h)}
                              className="p-1 text-gray-400 hover:text-blue-600 rounded"
                              title="Düzenle"
                            >
                              <Pencil size={12} />
                            </button>
                          )}
                          {ySil && (
                            <button
                              type="button"
                              onClick={() => setSilOnay({ tip: h.tip, id: h.id })}
                              className="p-1 text-gray-400 hover:text-red-600 rounded"
                              title="Sil"
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          {/* Pagination — daha fazla satır göster (mobilde performans için) */}
          {tabloSatirlari.length > gosterilenSayi && (
            <div className="flex items-center justify-between gap-3 px-3 py-3 border-t bg-gray-50">
              <span className="text-[11px] text-gray-500">
                {gosterilenSayi} / {tabloSatirlari.length} kayıt görünüyor
              </span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setGosterilenSayi((n) => n + SAYFA_BOYUTU)}
                  className="px-3 py-1.5 text-xs rounded-lg border bg-white hover:bg-gray-100 font-medium"
                >
                  +{SAYFA_BOYUTU} Daha Göster
                </button>
                <button
                  type="button"
                  onClick={() => setGosterilenSayi(tabloSatirlari.length)}
                  className="px-3 py-1.5 text-xs rounded-lg border bg-[#1E3A5F] text-white hover:bg-[#274a76] font-medium"
                >
                  Tümünü Göster ({tabloSatirlari.length})
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ============ DIALOGS ============ */}

      {/* KONUM AYDINLATMASI — yakıt kaydından önce bir kez okunur ve onaylanır.
          "Konumu aç" düğmesi tarayıcı iznini buradan ister: izin uyarısını
          kullanıcılar kendi başına beceremiyordu. */}
      <KonumOnayDialog
        acik={onayDialogAcik}
        kapat={() => setOnayDialogAcik(false)}
        onaylandi={() => {
          setKonumOnayli(true);
          setOnayDialogAcik(false);
          toast.success("Onayınız kaydedildi.");
          // Onaydan sonra kayıt ekranı kendiliğinden açılır: kullanıcı
          // "Yakıt Ver"e ikinci kez basmak zorunda kalmasın.
          // Hangisinden gelindiyse o açılır. Kayıt sırasında (ekran zaten açıkken)
          // gelindiyse hedef boştur — yeni ekran açılmaz, kullanıcı Kaydet'e yeniden basar.
          const hedef = onayHedefRef.current;
          onayHedefRef.current = null;
          if (hedef === "ver") verDialogAc(true);
          else if (hedef === "al") alDialogAc(true);
          else if (hedef === "vir") virDialogAc(true);
          else if (hedef === "duz") duzDialogAc(true);
        }}
      />

      {/* KONUM HARİTASI: mavi damla kaydın yeri, turuncu araç Arvento ölçümü,
          arada yoldan rota çizgisi ve yol mesafesi. */}
      <YakitKonumHaritasi kayit={haritaKayit} acik={Boolean(haritaKayit)} kapat={() => setHaritaKayit(null)} />

      {/* Yakıt Ver Dialog */}
      <Dialog open={verDialogOpen} onOpenChange={(open) => { if (!open && menzilSoru) return; setVerDialogOpen(open); }}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto overflow-x-hidden">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Truck size={18} className="text-emerald-600" />
              {verEditId ? "Yakıt Kaydını Düzenle" : "Araca Yakıt Ver"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2 overflow-hidden">
            <div className="space-y-1">
              <Label className="text-xs">Şantiye</Label>
              <div>
                <SantiyeSelect
                  santiyeler={(() => {
                    // SADECE depo_kapasitesi > 0 olan şantiyeler — depo kapatılmışsa
                    // (kapasite 0) o şantiyeye yeni yakıt verilemez.
                    return filtreliSantiyeler(santiyeler, kullanici).filter(
                      (s) => (s.depo_kapasitesi ?? 0) > 0,
                    );
                  })()}
                  value={verDialogSantiyeId}
                  onChange={(v) => { setVerDialogSantiyeId(v); setVerDialogAracId(""); setHizliAtamaOpen(false); }}
                  className={selectClass + " w-full"} />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Araç</Label>
              <div className="flex gap-1">
                <select
                  value={verDialogAracId}
                  onChange={(e) => setVerDialogAracId(e.target.value)}
                  className={selectClass + " flex-1 min-w-0"}
                  disabled={verDialogLoading || !verDialogSantiyeId}
                >
                  <option value="">
                    {verDialogSantiyeId && verDialogAraclari.length === 0
                      ? "Bu şantiyede araç yok — + ile ekleyin"
                      : "Araç seçiniz"}
                  </option>
                  {verDialogAraclari.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.plaka} - {[a.marka, a.model].filter(Boolean).join(" ")} ({a.sayac_tipi ?? "km"})
                    </option>
                  ))}
                </select>
                {verDialogSantiyeId && (
                  <button
                    type="button"
                    onClick={() => setHizliAtamaOpen(true)}
                    className={
                      verDialogAraclari.length === 0
                        ? "shrink-0 h-9 w-9 rounded-lg bg-[#F97316] text-white flex items-center justify-center text-lg font-bold hover:bg-[#ea6a0f] shadow-sm animate-pulse"
                        : "shrink-0 h-9 w-9 rounded-lg border border-input bg-white flex items-center justify-center text-gray-500 hover:text-[#F97316] hover:border-[#F97316]"
                    }
                    title={
                      verDialogAraclari.length === 0
                        ? "Bu şantiyede henüz araç yok — araç ata"
                        : "Bu şantiyeye araç ata"
                    }
                    disabled={verDialogLoading}
                  >+</button>
                )}
              </div>
              {/* Hızlı Araç Atama — inline panel */}
              {hizliAtamaOpen && verDialogSantiyeId && (
                <div className="border rounded-lg bg-gray-50 p-2 space-y-2 mt-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-semibold text-gray-600">Şantiyeye Araç Ata</span>
                    <button type="button" onClick={() => { setHizliAtamaOpen(false); setHizliAtamaArama(""); }}
                      className="text-gray-400 hover:text-gray-600 text-xs">Kapat</button>
                  </div>
                  <Input
                    value={hizliAtamaArama}
                    onChange={(e) => setHizliAtamaArama(e.target.value)}
                    placeholder="Plaka veya marka ara..."
                    className="h-8 text-xs"
                    autoFocus
                  />
                  <div className="max-h-[150px] overflow-y-auto space-y-0.5">
                    {araclar
                      // Trafikten çekildi araçlara da yakıt verilebilmeli — sadece "pasif" hariç
                      .filter((a) => (a.durum ?? "aktif") !== "pasif" && a.santiye_id !== verDialogSantiyeId)
                      .filter((a) => {
                        if (!hizliAtamaArama.trim()) return true;
                        const q = trAramaNormalize(hizliAtamaArama.trim());
                        return trAramaNormalize([a.plaka, a.marka, a.model, a.cinsi].filter(Boolean).join(" ")).includes(q);
                      })
                      .sort((a, b) => a.plaka.localeCompare(b.plaka, "tr"))
                      .map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={async () => {
                            try {
                              await updateArac(a.id, { santiye_id: verDialogSantiyeId });
                              setAraclar((prev) => prev.map((x) => x.id === a.id ? { ...x, santiye_id: verDialogSantiyeId } : x));
                              setVerDialogAracId(a.id);
                              setHizliAtamaOpen(false);
                              setHizliAtamaArama("");
                              toast.success(`${a.plaka} bu şantiyeye atandı.`);
                            } catch (err) {
                              toast.error(`Atama hatası: ${err instanceof Error ? err.message : String(err)}`);
                            }
                          }}
                          className="w-full flex items-center gap-2 px-2 py-1.5 text-xs text-left rounded hover:bg-blue-50"
                        >
                          <span className="font-bold text-[#1E3A5F]">{a.plaka}</span>
                          <span className="text-gray-500 text-[10px] truncate">{[a.marka, a.model].filter(Boolean).join(" ")}</span>
                        </button>
                      ))}
                  </div>
                </div>
              )}
            </div>
            {verDialogSonKayit && (
              <div className="bg-amber-50 border border-amber-200 rounded p-2 text-xs">
                <div className="font-semibold text-amber-800">Son Kayıt</div>
                <div className="text-amber-700">
                  {verDialogSonKayit.tarih} {verDialogSonKayit.saat.slice(0, 5)} ·{" "}
                  <strong>{formatSayi(verDialogSonKayit.km_saat, 0)}</strong>{" "}
                  {aracMap.get(verDialogSonKayit.arac_id)?.sayac_tipi ?? "km"} ·{" "}
                  {formatLt(verDialogSonKayit.miktar_lt)}
                </div>
                <div className="text-[10px] text-amber-600 mt-0.5">
                  {isYonetici
                    ? "Yönetici olarak eskiye dönük (daha küçük) değer girebilirsiniz."
                    : `Yeni ${aracMap.get(verDialogSonKayit?.arac_id ?? "")?.sayac_tipi === "saat" ? "saat" : "km"} değeri bu değerden küçük olamaz.`}
                </div>
              </div>
            )}
            <div className="space-y-1">
              <Label className="text-xs">Tarih</Label>
              <input
                type="date"
                value={verDialogTarih}
                onChange={(e) => setVerDialogTarih(e.target.value)}
                className={selectClass + " w-full"}
                disabled={verDialogLoading}
              />
              {!verEditId && (
                <div className="text-[10px] text-gray-400">Saat otomatik olarak şu an ({verDialogSaat}) alınacak.</div>
              )}
              {verEditId && (
                <div className="text-[10px] text-gray-400">Kayıt saati: {verDialogSaat} (değişmez)</div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs">{aracMap.get(verDialogAracId)?.sayac_tipi === "saat" ? "Saat" : "KM"}</Label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={verDialogKmSaat}
                  onChange={(e) => setVerDialogKmSaat(formatParaInput(e.target.value))}
                  onBlur={() => { if (verMenzilUyari) setMenzilSoru(verMenzilUyari); }}
                  placeholder={verDialogSonKayit ? String(verDialogSonKayit.km_saat) : "Örn: 125000"}
                  className={selectClass + " w-full"}
                  disabled={verDialogLoading}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Miktar (lt)</Label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={verDialogMiktar}
                  onChange={(e) => setVerDialogMiktar(formatParaInput(e.target.value))}
                  placeholder="Örn: 100"
                  className={selectClass + " w-full"}
                  disabled={verDialogLoading}
                />
              </div>
            </div>
            <div className="flex items-center gap-3 py-1">
              <button
                type="button"
                onClick={() => setVerDialogDepoFull(!verDialogDepoFull)}
                disabled={verDialogLoading}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-lg border-2 text-sm font-semibold transition-all w-full ${
                  verDialogDepoFull
                    ? "bg-emerald-500 text-white border-emerald-500 shadow-md"
                    : "bg-white text-gray-500 border-gray-200 hover:border-gray-400"
                }`}
              >
                <Fuel size={18} />
                {verDialogDepoFull ? "Depo Full" : "Depo Full Değil"}
              </button>
            </div>
            <div className="space-y-1 py-1">
              <Label className="text-xs text-gray-500">Dışarıdan yakıt</Label>
              <div className="grid grid-cols-3 gap-1">
                {([
                  { v: null as boolean | null, t: "Otomatik" },
                  { v: true as boolean | null, t: "Alındı" },
                  { v: false as boolean | null, t: "Alınmadı" },
                ]).map((o) => (
                  <button
                    key={String(o.v)}
                    type="button"
                    onClick={() => setVerDialogDisYakit(o.v)}
                    disabled={verDialogLoading}
                    className={`px-2 py-2 rounded-lg border-2 text-xs font-semibold transition-all ${
                      verDialogDisYakit === o.v
                        ? "bg-amber-500 text-white border-amber-500 shadow"
                        : "bg-white text-gray-500 border-gray-200 hover:border-gray-400"
                    }`}
                  >
                    {o.t}
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-gray-400 leading-snug break-words">
                Otomatik: fark 1 depo menzilini aşarsa dış yakıt sayılır (ortalamaya katılmaz).
                Alındı/Alınmadı: elle sabitler.
              </p>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Not (opsiyonel)</Label>
              <input
                type="text"
                value={verDialogNotu}
                onChange={(e) => setVerDialogNotu(e.target.value)}
                placeholder="Ek bilgi..."
                className={selectClass + " w-full"}
                disabled={verDialogLoading}
              />
            </div>
            <div className="flex gap-2 justify-end pt-2">
              <Button variant="outline" onClick={() => setVerDialogOpen(false)} disabled={verDialogLoading}>İptal</Button>
              <Button
                className="bg-emerald-600 hover:bg-emerald-700 text-white"
                onClick={verKaydet}
                disabled={verDialogLoading}
              >
                {verDialogLoading ? "Kaydediliyor..." : verEditId ? "Güncelle" : "Kaydet"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Yakıt Düzeltme Dialog — SADECE yönetici */}
      <Dialog open={duzDialogOpen} onOpenChange={setDuzDialogOpen}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto overflow-x-hidden">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle size={18} className="text-indigo-600" />
              Yakıt Düzeltme
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2 overflow-hidden">
            <p className="text-[11px] text-gray-500 leading-snug bg-indigo-50 border border-indigo-100 rounded p-2">
              Seçili şantiyenin DEPO mazotuna ± stok düzeltmesi yapar. Pozitif değer depoya ekler,
              negatif değer (dökülme/eksik) depodan düşer. Araçlara dağıtım yapılmaz.
            </p>
            <div className="space-y-1">
              <Label className="text-xs">Şantiye</Label>
              <SantiyeSelect
                santiyeler={filtreliSantiyeler(santiyeler, kullanici).filter((s) => (s.depo_kapasitesi ?? 0) > 0)}
                value={duzDialogSantiyeId}
                onChange={(v) => setDuzDialogSantiyeId(v)}
                className={selectClass + " w-full"} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs">Tarih</Label>
                <input
                  type="date"
                  value={duzDialogTarih}
                  onChange={(e) => setDuzDialogTarih(e.target.value)}
                  className={selectClass + " w-full"}
                  disabled={duzDialogLoading}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Saat</Label>
                <input
                  type="time"
                  value={duzDialogSaat}
                  onChange={(e) => setDuzDialogSaat(e.target.value)}
                  className={selectClass + " w-full"}
                  disabled={duzDialogLoading}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Miktar (lt) — ± girilebilir</Label>
              <input
                type="text"
                inputMode="text"
                value={duzDialogMiktar}
                onChange={(e) => setDuzDialogMiktar(formatParaInput(e.target.value))}
                placeholder="Örn: -250 (eksik) veya 120 (fazla)"
                className={selectClass + " w-full"}
                disabled={duzDialogLoading}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Not (opsiyonel)</Label>
              <input
                type="text"
                value={duzDialogNotu}
                onChange={(e) => setDuzDialogNotu(e.target.value)}
                placeholder="Ör: Mazot dökülmesi düzeltmesi"
                className={selectClass + " w-full"}
                disabled={duzDialogLoading}
              />
            </div>
            <div className="flex gap-2 justify-end pt-2">
              <Button variant="outline" onClick={() => setDuzDialogOpen(false)} disabled={duzDialogLoading}>İptal</Button>
              <Button
                className="bg-indigo-600 hover:bg-indigo-700 text-white"
                onClick={duzKaydet}
                disabled={duzDialogLoading}
              >
                {duzDialogLoading ? "Kaydediliyor..." : "Kaydet"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Yakıt Al Dialog */}
      <Dialog open={alDialogOpen} onOpenChange={setAlDialogOpen}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto overflow-x-hidden">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Download size={18} className="text-blue-600" />
              {alEditId ? "Yakıt Alımını Düzenle" : "Depoya Yakıt Al"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1">
              <Label className="text-xs">Şantiye (Depo)</Label>
              <SantiyeSelect santiyeler={filtreliSantiyeler(santiyeler, kullanici).filter((s) => (s.depo_kapasitesi ?? 0) > 0)} value={alDialogSantiyeId} onChange={setAlDialogSantiyeId} className={selectClass + " w-full"} />
            </div>
            <div className={isYonetici ? "grid grid-cols-2 gap-2" : "space-y-1"}>
              <div className="space-y-1">
                <Label className="text-xs">Tarih</Label>
                <input
                  type="date"
                  value={alDialogTarih}
                  onChange={(e) => setAlDialogTarih(e.target.value)}
                  className={selectClass + " w-full"}
                  disabled={alDialogLoading}
                />
                {/* Yönetici dışı: saat otomatik (şu an / değişmez) */}
                {!isYonetici && !alEditId && (
                  <div className="text-[10px] text-gray-400">Saat otomatik olarak şu an ({alDialogSaat}) alınacak.</div>
                )}
                {!isYonetici && alEditId && (
                  <div className="text-[10px] text-gray-400">Kayıt saati: {alDialogSaat} (değişmez)</div>
                )}
              </div>
              {/* Yönetici: saati elle düzenleyebilir (yeni + düzenleme) */}
              {isYonetici && (
                <div className="space-y-1">
                  <Label className="text-xs">Saat</Label>
                  <input
                    type="time"
                    value={alDialogSaat}
                    onChange={(e) => setAlDialogSaat(e.target.value)}
                    className={selectClass + " w-full"}
                    disabled={alDialogLoading}
                  />
                </div>
              )}
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Tedarikçi Firma</Label>
              <input
                type="text"
                value={alDialogFirma}
                onChange={(e) => setAlDialogFirma(e.target.value)}
                placeholder="Örn: Petrol A.Ş."
                className={selectClass + " w-full"}
                disabled={alDialogLoading}
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <Label className="text-xs">Miktar (lt)</Label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={alDialogMiktar}
                  onChange={(e) => {
                    const yeniMiktar = formatParaInput(e.target.value);
                    setAlDialogMiktar(yeniMiktar);
                    // Eğer birim fiyat doluysa toplam güncellenir, toplam doluysa birim fiyat güncellenir
                    const m = parseParaInput(yeniMiktar);
                    const bf = parseParaInput(alDialogBirimFiyat);
                    if (m > 0 && bf > 0) {
                      setAlDialogToplam(formatParaInput((m * bf).toFixed(2).replace(".", ",")));
                    }
                  }}
                  placeholder="Örn: 5000"
                  className={selectClass + " w-full"}
                  disabled={alDialogLoading}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Birim Fiyat (TL)</Label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={alDialogBirimFiyat}
                  onChange={(e) => {
                    const yeniBF = formatParaInput(e.target.value, 6);
                    setAlDialogBirimFiyat(yeniBF);
                    const m = parseParaInput(alDialogMiktar);
                    const bf = parseParaInput(yeniBF);
                    if (m > 0 && bf > 0) {
                      setAlDialogToplam(formatParaInput((m * bf).toFixed(2).replace(".", ",")));
                    }
                  }}
                  placeholder="Örn: 45,506789"
                  className={selectClass + " w-full"}
                  disabled={alDialogLoading}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Toplam Tutar (TL)</Label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={alDialogToplam}
                  onChange={(e) => {
                    const yeniToplam = formatParaInput(e.target.value);
                    setAlDialogToplam(yeniToplam);
                    // Miktar doluysa birim fiyat otomatik hesaplanır
                    const m = parseParaInput(alDialogMiktar);
                    const t = parseParaInput(yeniToplam);
                    if (m > 0 && t > 0) {
                      setAlDialogBirimFiyat(formatParaInput((t / m).toFixed(6).replace(".", ","), 6));
                    }
                  }}
                  placeholder="Otomatik"
                  className={selectClass + " w-full"}
                  disabled={alDialogLoading}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Not (opsiyonel)</Label>
              <input
                type="text"
                value={alDialogNotu}
                onChange={(e) => setAlDialogNotu(e.target.value)}
                placeholder="Fatura no, ek bilgi..."
                className={selectClass + " w-full"}
                disabled={alDialogLoading}
              />
            </div>
            <div className="flex gap-2 justify-end pt-2">
              <Button variant="outline" onClick={() => setAlDialogOpen(false)} disabled={alDialogLoading}>İptal</Button>
              <Button
                className="bg-blue-600 hover:bg-blue-700 text-white"
                onClick={alKaydet}
                disabled={alDialogLoading}
              >
                {alDialogLoading ? "Kaydediliyor..." : alEditId ? "Güncelle" : "Kaydet"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Virman Dialog */}
      <Dialog open={virDialogOpen} onOpenChange={setVirDialogOpen}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto overflow-x-hidden">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <RefreshCcw size={18} className="text-purple-600" />
              {virEditId ? "Virmanı Düzenle" : "Şantiyeler Arası Virman"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1">
              <Label className="text-xs">Gönderen Şantiye</Label>
              <SantiyeSelect santiyeler={santiyeler.filter((s) => (s.depo_kapasitesi ?? 0) > 0)} value={virDialogGonderen} onChange={setVirDialogGonderen} className={selectClass + " w-full"} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Alan Şantiye</Label>
              <SantiyeSelect santiyeler={santiyeler.filter((s) => s.id !== virDialogGonderen && (s.depo_kapasitesi ?? 0) > 0)} value={virDialogAlan} onChange={setVirDialogAlan} className={selectClass + " w-full"} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Tarih</Label>
              <input
                type="date"
                value={virDialogTarih}
                onChange={(e) => setVirDialogTarih(e.target.value)}
                className={selectClass + " w-full"}
                disabled={virDialogLoading}
              />
              {!virEditId && (
                <div className="text-[10px] text-gray-400">Saat otomatik olarak şu an ({virDialogSaat}) alınacak.</div>
              )}
              {virEditId && (
                <div className="text-[10px] text-gray-400">Kayıt saati: {virDialogSaat} (değişmez)</div>
              )}
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Miktar (lt)</Label>
              <input
                type="text"
                inputMode="decimal"
                value={virDialogMiktar}
                onChange={(e) => setVirDialogMiktar(formatParaInput(e.target.value))}
                placeholder="Örn: 500"
                className={selectClass + " w-full"}
                disabled={virDialogLoading}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Not (opsiyonel)</Label>
              <input
                type="text"
                value={virDialogNotu}
                onChange={(e) => setVirDialogNotu(e.target.value)}
                className={selectClass + " w-full"}
                disabled={virDialogLoading}
              />
            </div>
            <div className="flex gap-2 justify-end pt-2">
              <Button variant="outline" onClick={() => setVirDialogOpen(false)} disabled={virDialogLoading}>İptal</Button>
              <Button
                className="bg-purple-600 hover:bg-purple-700 text-white"
                onClick={virKaydet}
                disabled={virDialogLoading}
              >
                {virDialogLoading ? "Kaydediliyor..." : virEditId ? "Güncelle" : "Kaydet"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* SATIR İŞLEM MENÜSÜ — telefonda basılı tutunca, bilgisayarda sağ tıkla.
          Kutuyu site genelindeki ortak bileşen çiziyor; maddeler İşlem sütunundaki
          düğmelerle aynı işi yapar, yetkiler de aynı. */}
      {satirMenu && (() => {
        const h = satirMenu.s.hareket;
        const tarih = h.tarih ? h.tarih.split("-").reverse().join(".") : "—";
        const kim = h.tip === "arac_yakit"
          ? (aracMap.get(h.arac_id)?.plaka ?? "Araç")
          : h.tip === "alim" ? "Yakıt alımı" : "Virman";
        return (
          <SagTikMenu
            x={satirMenu.x} y={satirMenu.y} onKapat={() => setSatirMenu(null)}
            baslik={`${kim} · ${tarih} ${h.saat.slice(0, 5)}`}
          >
            {yDuzenle && (
              <SagTikMaddesi simge={<Pencil size={15} className="shrink-0 text-blue-600" />}
                onClick={() => { satirDuzenleAc(h); setSatirMenu(null); }}>
                Düzenle
              </SagTikMaddesi>
            )}
            {ySil && (
              <SagTikMaddesi tehlike simge={<Trash2 size={15} className="shrink-0" />}
                onClick={() => { setSilOnay({ tip: h.tip, id: h.id }); setSatirMenu(null); }}>
                Sil
              </SagTikMaddesi>
            )}
          </SagTikMenu>
        );
      })()}

      {/* Silme Onay Dialog */}
      {/* 1 depo menzili aşımı — Evet/Hayır onayı (km/saat alanından çıkınca açılır) */}
      <Dialog open={!!menzilSoru} onOpenChange={(o) => !o && setMenzilSoru(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><span>⚠️</span> Girilen değer fazla</DialogTitle>
          </DialogHeader>
          <div className="py-2 text-sm text-gray-600">
            {menzilSoru && (<>
              Girilen değer son kayda göre <strong>{formatSayi(menzilSoru.fark, 0)} {menzilSoru.birim}</strong> artmış.
              Bu araç 1 depo ile ~<strong>{formatSayi(menzilSoru.menzil, 0)} {menzilSoru.birim}</strong> yol yapar;
              girilen {menzilSoru.birim} değeri <strong>fazla</strong> görünüyor.<br /><br />
              Girilen değer doğru mu?
            </>)}
          </div>
          <div className="flex gap-2 justify-end pt-2">
            <Button variant="outline" onClick={() => { setMenzilSoru(null); setVerDialogKmSaat(""); }}>Hayır, düzelteceğim</Button>
            <Button className="bg-emerald-600 hover:bg-emerald-700 text-white" onClick={() => setMenzilSoru(null)}>Evet, doğru</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!silOnay} onOpenChange={(o) => !o && setSilOnay(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Kaydı Sil</DialogTitle>
          </DialogHeader>
          <div className="py-2 text-sm text-gray-600">
            Bu kayıt kalıcı olarak silinecek. Emin misiniz?
          </div>
          <div className="flex gap-2 justify-end pt-2">
            <Button variant="outline" onClick={() => setSilOnay(null)}>İptal</Button>
            <Button className="bg-red-600 hover:bg-red-700 text-white" onClick={silOnayla}>
              <Trash2 size={14} className="mr-1" /> Sil
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Kiralık Araç Ekleme Dialog */}
      <Dialog open={yakitKiralikDialogOpen} onOpenChange={setYakitKiralikDialogOpen}>
        <DialogContent className="!max-w-4xl max-h-[95vh] overflow-y-auto pb-0">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Plus size={18} className="text-[#F97316]" /> Yeni Kiralık Araç Ekle
            </DialogTitle>
          </DialogHeader>
          <div className="py-2">
            <AracForm
              tip="kiralik"
              onSuccess={() => { setYakitKiralikDialogOpen(false); loadAll(true); }}
              onCancel={() => setYakitKiralikDialogOpen(false)}
            />
          </div>
        </DialogContent>
      </Dialog>
      {/* Hızlı araç atama artık yakıt dialog'u içinde inline olarak gösterilir */}
    </div>
  );
}
