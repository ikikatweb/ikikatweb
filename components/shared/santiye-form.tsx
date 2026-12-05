// Şantiye formu bileşeni - 4 sekmeli: Genel, Sözleşme, Kabul, Depo
"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  createSantiye,
  updateSantiye,
  deleteSantiye,
  kendimeSantiyeAta,
  uploadSantiyeFile,
  saveOrtaklar,
  getOrtaklar,
  getSantiyeler,
} from "@/lib/supabase/queries/santiyeler";
import { aktifIsMi } from "@/lib/utils/santiye-filtre";
import { useAuth } from "@/hooks";
import { getFirmalar } from "@/lib/supabase/queries/firmalar";
import { getSantiyeIsGruplari, saveSantiyeIsGruplari } from "@/lib/supabase/queries/santiyeler";
import { upsertIscilikTakibi } from "@/lib/supabase/queries/iscilik-takibi";
import { getKullanicilar, updateKullanici } from "@/lib/supabase/queries/kullanicilar";
import { getSantiyePrimHesabi } from "@/lib/supabase/queries/prim-hesap";
import { getTeknikPersonelKayitlari } from "@/lib/supabase/queries/personel-teknik";
import {
  getBagsizNetsimIsleri, getNetsimIs, netsimOnerileri, getSorulanEklenmemisIsler,
  netsimNoktayiReddet, ONERI_GUN, type NetsimIs, type NetsimSorulanIs,
} from "@/lib/supabase/queries/netsim";
import { createClient } from "@/lib/supabase/client";
import { formatBaslik } from "@/lib/utils/isim";
import type { Santiye, SantiyeInsert, Firma, Tanimlama, Kullanici } from "@/lib/supabase/types";
import { TR_ILLER } from "@/lib/tr-iller";
import { isAdindanIl } from "@/lib/tr-il-bul";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import KayitGecmisi from "@/components/shared/kayit-gecmisi";
import { NetsimRozet, netsimKaynakli } from "@/components/shared/netsim-rozet";
import BelgeFarkDialog from "@/components/shared/belge-fark-dialog";
import { belgeKarsilastir, uygulanabilir, type BelgeSatir } from "@/lib/belge-karsilastir";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Save, X, Upload, Plus, Trash2, Loader2, Check, AlertTriangle } from "lucide-react";
import { getDegerler, getTanimlamalar } from "@/lib/supabase/queries/tanimlamalar";
import toast from "react-hot-toast";
import { dosyaUrl } from "@/lib/utils/dosya-url";
import { ALT_SERIT_DOLGU_KAPAT } from "@/lib/utils/form-alt-serit";
import { toastSuresi } from "@/lib/utils/toast-sure";
import { gunEkle } from "@/lib/utils/tarih";

// Yeni iş kaydından sonraki "Kullanıcı Atama" dialog'unda EN SON seçilen kullanıcılar (localStorage) →
// bir sonraki yeni işte otomatik ön-seçili gelir (genelde aynı kişiler atanıyor; kullanıcı isterse çıkarır).
const SON_KULLANICI_KEY = "santiye-yeni-is-son-kullanicilar";

// onSuccess/onCancel verilirse: kayıt/iptal sonrası yönlendirme YAPILMAZ, callback çağrılır
// (dialog/pencere içinde kullanım için). Verilmezse eski davranış: santiyeler sayfasına gider.
/**
 * Netsim'deki iş kartından gelen, formla BİREBİR eşleşen alanlar. İş grubu bilerek
 * taşınmıyor: Netsim EKAP kodu veriyor ("A9"), sitedeki liste kategori ("Bina İnşaatı &
 * Onarım") — karşılığı yok.
 *
 * Yüklenici firma senkronda eşleştirilir (ad kümesi birebir tutarsa), tutmazsa null
 * gelir ve kutu boş açılır.
 */
export type NetsimBaslangic = {
  sozlesme_bedeli: number | null;
  ihale_tarihi: string | null;
  ilan_tarihi: string | null;
  ihale_kayit_no: string | null;
  sozlesme_tarihi: string | null;
  isyeri_teslim_tarihi: string | null;
  ortaklik_orani: number | null;
  /** Netsim iş kartındaki asgari işçilik oranı (K_ASGARI_ISCILIK_ORANI). */
  asgari_iscilik_orani: number | null;
  yuklenici_firma_id: string | null;
  ortak_girisim: boolean | null;
  /** Netsim'deki firma adı/adları — eşleşme tutmazsa kullanıcıya gösterilir. */
  firma_adlari: string | null;
};

type SantiyeFormProps = {
  santiye?: Santiye;
  /** Netsim uyarısından gelindiğinde iş adı önceden dolu açılır. */
  baslangicIsAdi?: string;
  /** Netsim işlem noktası — ilk kayıtta bağ kurulsun diye taşınır. */
  baslangicNetsimNo?: number;
  /** Netsim iş kartındaki diğer alanlar — form dolu açılsın diye. */
  baslangicNetsim?: NetsimBaslangic;
  onSuccess?: () => void;
  onCancel?: () => void;
};

// Ortağın oranı da METİN tutulur (bkz. formatOranInput): sayıya bağlı kutuda her tuşta
// parseFloat çalıştığı için virgül yazılamıyor, "33,33" yazmaya çalışan "3333" elde ediyordu.
type OrtakRow = { firma_id: string; oranStr: string; is_pilot: boolean };

// Ortaklık oranı yüzdedir, 100'ü aşamaz. Elle girilirken hata oluyor: iki işte %200
// kaydedilmişti (Kargı Orman Çömlektepe, Tokat İŞKUR Çatı) ve kimse fark etmedi —
// kaydı kimin girdiğini gösteren bir alan da yok. Kutu baştan kabul etmiyor.
const ORAN_UST_SINIR = 100;

// IS_GRUPLARI artık tanımlamalardan çekilecek

const selectClass =
  // min-w-0: uzun seçenekli <select> (ör. uzun firma adı) grid/flex içinde min-content ile track'i şişirip
  // kartı viewport'tan geniş yapıyordu → mobilde her şey sağa taşıp Kaydet butonu ekran dışına kayıyordu.
  "w-full min-w-0 h-9 rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/50 disabled:opacity-50 text-ellipsis overflow-hidden whitespace-nowrap [&>option]:truncate";

// Saat diliminden bağımsız takvim aritmetiği için ortak yardımcıya devredildi.
function addDays(dateStr: string, days: number): string {
  return gunEkle(dateStr, days);
}

function formatParaInput(value: number | null): string {
  if (value == null) return "";
  return value.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function parseParaInput(value: string): number | null {
  const cleaned = value.replace(/\./g, "").replace(",", ".").replace(/[^\d.]/g, "");
  const num = parseFloat(cleaned);
  return isNaN(num) ? null : num;
}

/**
 * ORAN KUTUSU — "9,75" yazılabilsin diye METİN olarak tutulur.
 *
 * Sayıya bağlı (controlled number) bir kutuda ondalık ayracı yazılamıyor: kullanıcı
 * virgüle bastığı anda parseFloat("9,") → 9 oluyor ve ayraç kutudan siliniyordu;
 * "9,75" yazmaya çalışan kişi "975" elde ediyordu. Değer kaydederken bir kez çözülür.
 */
function formatOranInput(value: number | null | undefined): string {
  if (value == null) return "";
  return String(Number(value)).replace(".", ",");
}

function parseOranInput(value: string): number | null {
  const temiz = value.trim().replace(",", ".").replace(/[^\d.]/g, "");
  if (!temiz) return null;
  const n = parseFloat(temiz);
  return Number.isFinite(n) ? n : null;
}

// ISO tarihi (YYYY-MM-DD) → gg.aa.yyyy gösterimi (İş Yeri Teslim Tarihi ile aynı format).
// Salt-okunur alanlarda gösterim için; timezone kaymasını önlemek için saf string dönüşümü.
function formatTarihTR(iso: string | null | undefined): string {
  if (!iso) return "";
  const m = String(iso).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : String(iso);
}

/**
 * Netsim iş kartından forma DOLU gelen alanları sayar. Kullanıcı neyin hazır geldiğini,
 * dolayısıyla neyi kendisi girecek olduğunu görmeden kaydetmesin — Netsim'de de boş olan
 * alan hiç yazılmaz, yoksa liste "— / —" ile dolar.
 */
function netsimDolanlar(o: NetsimSorulanIs): string[] {
  const x: string[] = [];
  if (o.sozlesme_bedeli != null) x.push(`sözleşme bedeli ${formatParaInput(o.sozlesme_bedeli)} ₺`);
  if (o.ihale_kayit_no) x.push(`İKN ${o.ihale_kayit_no}`);
  if (o.ihale_tarihi) x.push(`ihale ${formatTarihTR(o.ihale_tarihi)}`);
  if (o.ilan_tarihi) x.push(`ilan ${formatTarihTR(o.ilan_tarihi)}`);
  if (o.sozlesme_tarihi) x.push(`sözleşme ${formatTarihTR(o.sozlesme_tarihi)}`);
  if (o.isyeri_teslim_tarihi) x.push(`işyeri teslim ${formatTarihTR(o.isyeri_teslim_tarihi)}`);
  if (o.ortaklik_orani != null) x.push(`ortaklık oranı %${o.ortaklik_orani}`);
  if (o.asgari_iscilik_orani != null) x.push(`asgari işçilik oranı %${o.asgari_iscilik_orani}`);
  if (o.yuklenici_firma_id) x.push("yüklenici firma");
  return x;
}

export default function SantiyeForm({
  santiye, baslangicIsAdi, baslangicNetsimNo, baslangicNetsim, onSuccess, onCancel,
}: SantiyeFormProps) {
  const isEdit = !!santiye;
  const router = useRouter();
  const { hasPermission, isYonetici, kullanici } = useAuth();
  const ySil = hasPermission("yonetim-santiyeler", "sil");

  const [loading, setLoading] = useState(false);
  const [firmalar, setFirmalar] = useState<Firma[]>([]);
  // Kullanıcı atama dialogu — yeni iş kaydı sonrası açılır, hangi kullanıcılara atanacak
  const [kullaniciDialogAcik, setKullaniciDialogAcik] = useState(false);
  const [kullaniciListesi, setKullaniciListesi] = useState<Kullanici[]>([]);
  const [seciliKullaniciIds, setSeciliKullaniciIds] = useState<Set<string>>(new Set());
  // Bütün aktif işlere atanmış kullanıcılar — listede rozetle gösterilir, neden seçili
  // geldikleri belli olsun diye.
  const [tamKapsamliIds, setTamKapsamliIds] = useState<Set<string>>(new Set());
  const [yeniKaydedilenSantiyeId, setYeniKaydedilenSantiyeId] = useState<string | null>(null);
  const [kullaniciAtamaYukleniyor, setKullaniciAtamaYukleniyor] = useState(false);
  // Geçici kabul prim onay dialogu — eksik prim varsa yine de onaylasın mı?
  const [primOnayDialog, setPrimOnayDialog] = useState<{
    yatmasiGereken: number;
    yatan: number;
    bordro: number;
    sonuc: number;
    resolve: (cevap: "evet" | "hayir") => void;
  } | null>(null);
  const [ortaklar, setOrtaklar] = useState<OrtakRow[]>([]);
  const [isGruplari, setIsGruplari] = useState<string[]>([]);
  const [isGrupListesi, setIsGrupListesi] = useState<string[]>([]);
  // İş grubu dağılımı (Kabul sekmesinde) — 3 kademeli seçim
  const [isGrupDagilimi, setIsGrupDagilimi] = useState<{ ana: string; alt: string; detay: string; tutar: string }[]>([]);
  const [isGrupAnaList, setIsGrupAnaList] = useState<Tanimlama[]>([]);
  const [isGrupAltList, setIsGrupAltList] = useState<Tanimlama[]>([]);
  const [isGrupDetayList, setIsGrupDetayList] = useState<Tanimlama[]>([]);
  const [isGrupDigerList, setIsGrupDigerList] = useState<Tanimlama[]>([]);
  const [depoVar, setDepoVar] = useState(
    santiye?.depo_kapasitesi != null && santiye.depo_kapasitesi > 0
  );

  // Geçici kabulü yapılmış işler tamamlandı kabul edilir.
  // Sözleşme bedeli, gerçekleşen tutar ve iş grubu dağılımı bu durumda kilitlidir.
  // (Geçici kabul tarihi/PDF, kesin kabul vb. kabul-sonrası alanlar düzenlenebilir kalır.)
  const tutarKilitli = !!santiye?.gecici_kabul_tarihi;

  // Sözleşme bedeli ayrı tutulur (formatlı gösterim). Kaydederken formData değil BU
  // okunuyor (parseParaInput), onun için Netsim'den gelen değer buraya da konur —
  // yalnız formData'ya yazmak kutuyu boş bırakıyordu.
  const [sozlesmeBedeliStr, setSozlesmeBedeliStr] = useState(
    formatParaInput(santiye?.sozlesme_bedeli ?? baslangicNetsim?.sozlesme_bedeli ?? null)
  );

  // "Henüz Sözleşme imzalanmadı": işaretliyse sözleşme tarihi zorunlu değil (boş kaydedilir) ve
  // ana sayfa 7 gün sonra "tarihi girin" hatırlatır. Kalıcı boolean kolonda tutulur (sozlesme_imzalanmadi) —
  // eski/ihalesiz boş-tarihli işler yanlışlıkla uyarıya düşmesin diye null tarihten ÇIKARIM yapılmaz.
  const [sozlesmeImzalanmadi, setSozlesmeImzalanmadi] = useState<boolean>(isEdit ? !!santiye?.sozlesme_imzalanmadi : false);

  // Asgari işçilik oranı — sözleşme bedeli gibi METİN tutulur, kayıtta çözülür.
  const [asgariOranStr, setAsgariOranStr] = useState(
    formatOranInput(santiye?.asgari_iscilik_orani ?? baslangicNetsim?.asgari_iscilik_orani ?? null),
  );
  const asgariOran = parseOranInput(asgariOranStr);

  // Ortaklık oranı — aynı sebeple metin. Kutu sayıya bağlıyken ondalık HİÇ yazılamıyordu:
  // "33,33" da "33.33" da ilk ayraçta parseFloat'a takılıp "33" oluyordu. Kayıtta çözülür.
  const [ortaklikOranStr, setOrtaklikOranStr] = useState(
    formatOranInput(santiye?.ortaklik_orani ?? baslangicNetsim?.ortaklik_orani ?? null),
  );
  const ortaklikOran = parseOranInput(ortaklikOranStr);

  // Çalışılmayan dönem artık zorunlu; dönemi olmayan işler için tik var. Tik kalıcı
  // alanda (calisilmayan_donem_yok) tutuluyor — iki alan da boşken "dönem yok" ile
  // "henüz girilmedi" ayırt edilemiyor. Eski kayıtlarda alan yoksa, dönemi girilmemiş
  // olanlar tik işaretli açılır ki yeni zorunluluk onları kilitlemesin.
  const [calisilmayanYok, setCalisilmayanYok] = useState<boolean>(
    isEdit
      ? (santiye?.calisilmayan_donem_yok ?? (!santiye?.calisilmayan_bas && !santiye?.calisilmayan_bit))
      : false,
  );

  // Kaydette eksik zorunlu alan → o alanın kutusu kırmızıya boyanır ve o alanın sekmesine geçilir.
  const [aktifSekme, setAktifSekme] = useState<string>("genel");
  // Eksik alanların HEPSİ birden işaretlenir. Önce tek alan tutuluyordu ve doğrulama ilk
  // eksikte duruyordu: kullanıcı bir alanı doldurup kaydediyor, bir sonraki eksiği
  // görüyor, böyle tek tek ilerliyordu.
  const [hataliAlanlar, setHataliAlanlar] = useState<string[]>([]);

  // Geçici kabul: "Onay tarihi yok" — bazı kurumlar onay tarihi vermez. İşaretliyse onay tarihi zorunlu değil, boş kaydedilir.
  // Düzenlemede itibar VAR + onay YOK ise → onay bilinçli boş bırakılmış sayılır (tik işaretli gelir).
  // Tik artık KALICI bir alanda (onay_tarihi_yok). Önceden "itibar dolu + onay boş"
  // çıkarımıyla bulunuyordu; ikisi de boş olan kayıtlarda "onay tarihi yok" ile "henüz
  // girilmedi" ayırt edilemiyordu. Eski kayıtlar için çıkarım yedek olarak duruyor.
  const [onayTarihiYok, setOnayTarihiYok] = useState<boolean>(
    isEdit
      ? (santiye?.onay_tarihi_yok ?? (!!santiye?.gecici_kabul_itibar_tarihi && !santiye?.gecici_kabul_tarihi))
      : false,
  );

  // Keşif Artışı — iscilik_takibi tablosunda tutulur, işçilik takibi sayfasıyla ortak veri
  const [kesifArtisiStr, setKesifArtisiStr] = useState("");

  // Yüklenen PDF ile kayıt arasındaki farklar — kaydetmeden SONRA sorulur.
  const [farkListesi, setFarkListesi] = useState<BelgeSatir[]>([]);
  const [farkAcik, setFarkAcik] = useState(false);
  const [farkBelgeAdi, setFarkBelgeAdi] = useState("");
  // Pencere hangi belge alanı için açıldı — vazgeçilince o seçim kaldırılır.
  const farkBelge = useRef<{ alan: string; yol: string; oncekiUrl: string | null } | null>(null);
  // "Düzelt ve Kaydet" formu kendisi kaydeder.
  const formRef = useRef<HTMLFormElement>(null);

  // Belge SEÇİLİR SEÇİLMEZ okunur; Kaydet'e basınca beklemek gerekmesin. Sonuç ref'te
  // birikir, kaydetme akışı oradan okur.
  const [belgeOkuma, setBelgeOkuma] = useState<Record<string, "okunuyor" | "bitti" | "hata">>({});
  const belgeSonuc = useRef<Record<string, {
    alanlar: Record<string, string | number | null | undefined>;
    alinti: Record<string, string>;
  }>>({});

  const [geciciKabulFile, setGeciciKabulFile] = useState<File | null>(null);
  const [kesinKabulFile, setKesinKabulFile] = useState<File | null>(null);
  const [isDeneyimFile, setIsDeneyimFile] = useState<File | null>(null);

  // Teknik personel listesi — yeni form: serbest metin girişi, + tuşuyla çoğaltılabilir.
  // Eski (sayı) verisi varsa: o sayı kadar boş input'la başlangıç.
  const [teknikPersonelList, setTeknikPersonelList] = useState<string[]>(() => {
    if (santiye?.teknik_personeller && santiye.teknik_personeller.length > 0) {
      return [...santiye.teknik_personeller];
    }
    const eskiSayi = santiye?.teknik_personel_sayisi ?? 0;
    if (eskiSayi > 0) {
      // Eski sayım varsa o kadar boş slot
      return Array(eskiSayi).fill("");
    }
    return [""]; // varsayılan: 1 boş input
  });

  // "Bu iş için teknik personel gerekli değil" — DB durumundan başlangıç değeri alınır:
  //   • teknik_personeller = []  (boş dizi)  → "gerek yok" TIKLI (kullanıcı kapatmış)
  //   • teknik_personeller = null/undefined  → TIK KAPALI (tanımsız / eski kayıt)
  //   • teknik_personeller = ["A", "B"]      → TIK KAPALI (isimler var)
  // Eski kod sabit `false` veriyordu, bu yüzden tik düzenleme dialog'unda kayboluyordu.
  const [teknikPersonelGerekliDegil, setTeknikPersonelGerekliDegil] = useState<boolean>(
    Array.isArray(santiye?.teknik_personeller) && santiye!.teknik_personeller!.length === 0,
  );
  // Teknik personel ATAMA SÜRESİ (gün) — işyeri tesliminden sonra atama için tanınan süre.
  // Zorunlu alan: varsayılan 10 (boş bırakılırsa 10 olarak kaydedilir; takip her zaman yapılır).
  const [teknikAtamaGun, setTeknikAtamaGun] = useState<string>(
    santiye?.teknik_atama_gun != null ? String(santiye.teknik_atama_gun) : "10",
  );
  // Bu şantiyede bordroda ATANMIŞ teknik personel kayıtlarının teknik_isim'leri (mükerrer olabilir → DİZİ,
  // Set değil). Her atama listede TEK bir satıra bağlanır → N atama en fazla N satırı yeşil yapar (aşağıda
  // yesilIndexler). Düzenleme modunda çekilir.
  const [atananTeknikList, setAtananTeknikList] = useState<string[]>([]);

  // Netsim önerisi — iş adı yazılıp alandan çıkılınca "bu işin Netsim'deki karşılığı
  // şu mu?" diye sorar. Liste Supabase'deki aynadan gelir (tarayıcı Netsim'in Firebird
  // sunucusuna erişemez; ayna 15 dakikada bir netsim-sync ile tazelenir).
  const [netsimIsler, setNetsimIsler] = useState<NetsimIs[]>([]);
  const [netsimSorulsun, setNetsimSorulsun] = useState(false);
  // Seçili Netsim işinin adı ayrı tutulur: öneri listesi yalnız BAĞSIZ işleri taşır,
  // iş bağlandıktan sonra orada bulunmaz ve şeritte yalnız nokta numarası kalırdı.
  const [netsimSeciliAd, setNetsimSeciliAd] = useState<string | null>(null);
  // "Netsim'de yok" denirse form açık kaldığı sürece bir daha sormaz.
  const [netsimAtlandi, setNetsimAtlandi] = useState(false);
  // Netsim'den ön dolu gelen alanlar — rozetler (NetsimAlanRozeti) buna bakar. Prop'tan
  // başlar (ana ekran uyarısından gelindiyse), formda "Evet, bu iş" seçilirse o işin
  // kartıyla değişir; yoksa rozetler yalnız uyarıdan gelen yolda çıkıyordu.
  const [netsimBilgi, setNetsimBilgi] = useState<NetsimBaslangic | null>(baslangicNetsim ?? null);
  // Şantiyesiz veriyi görme ölçütü — site geneliyle aynı (yönetici ya da santiyesiz_veri_gor).
  const netsimHavuzuGorur = isYonetici || !!kullanici?.santiyesiz_veri_gor;
  // SON 1 AYDA SORULUP EKLENMEMİŞ NETSİM İŞLERİ — yeni iş formu açılırken tekrar sorulur.
  const [eklenmemisOneriler, setEklenmemisOneriler] = useState<NetsimSorulanIs[]>([]);
  const [eklenmemisSorulsun, setEklenmemisSorulsun] = useState(false);
  // "Hayır" yazılırken o satır kilitlenir — çift tıklama iki istek atmasın.
  const [reddediliyor, setReddediliyor] = useState<number | null>(null);

  useEffect(() => {
    let iptal = false;
    getBagsizNetsimIsleri()
      .then((l) => { if (!iptal) setNetsimIsler(l); })
      .catch(() => { /* öneri gelmezse form normal çalışır */ });
    // Düzenlemede: zaten bağlı olan işin adını getir
    if (santiye?.netsim_nokta_no) {
      getNetsimIs(santiye.netsim_nokta_no)
        .then((i) => { if (!iptal && i) setNetsimSeciliAd(i.ad); })
        .catch(() => { /* ad gelmezse nokta numarası gösterilir */ });
    }
    // YENİ iş açılıyorsa: ana ekranda sorulmuş ama eklenmemiş işleri tekrar sor.
    // Ana ekran uyarısından gelindiyse (baslangicNetsimNo) iş zaten seçili, sorulmaz.
    // Şantiyesine kısıtlı kullanıcıya sorulmaz: sitede karşılığı olmayan Netsim işi
    // hiçbir şantiyeye bağlı değil, araçlar/kasko gibi ŞANTİYESİZ veridir. Ana ekran
    // uyarısı da aynı ölçütü kullanıyor (components/shared/netsim-yeni-is-hatirlatma).
    if (!isEdit && baslangicNetsimNo == null && netsimHavuzuGorur) {
      getSorulanEklenmemisIsler()
        .then((l) => {
          if (iptal || l.length === 0) return;
          setEklenmemisOneriler(l);
          setEklenmemisSorulsun(true);
        })
        .catch(() => { /* öneri gelmezse form normal çalışır */ });
    }
    return () => { iptal = true; };
  }, [santiye?.netsim_nokta_no, isEdit, baslangicNetsimNo, netsimHavuzuGorur]);

  const [formData, setFormData] = useState<SantiyeInsert>({
    durum: santiye?.durum ?? "aktif",
    // Netsim'den gelen ad BÜYÜK HARF ve 40 karaktere kırpık olabiliyor; başlık biçimine
    // çevrilir, kullanıcı tamamlar.
    is_adi: santiye?.is_adi ?? (baslangicIsAdi ? formatBaslik(baslangicIsAdi.toLocaleLowerCase("tr")) : ""),
    netsim_nokta_no: santiye?.netsim_nokta_no ?? baslangicNetsimNo ?? null,
    il: santiye?.il ?? null,
    is_grubu: santiye?.is_grubu ?? null,
    ihaleli: santiye?.ihaleli ?? true, // varsayılan: ihaleli (ana sayfa + bordro özetinde görünür)
    benzer_is_grubu: santiye?.benzer_is_grubu ?? null,
    ekap_belge_no: santiye?.ekap_belge_no ?? "",
    ihale_kayit_no: santiye?.ihale_kayit_no ?? baslangicNetsim?.ihale_kayit_no ?? "",
    ilan_tarihi: santiye?.ilan_tarihi ?? baslangicNetsim?.ilan_tarihi ?? null,
    ihale_tarihi: santiye?.ihale_tarihi ?? baslangicNetsim?.ihale_tarihi ?? null,
    yuklenici_firma_id: santiye?.yuklenici_firma_id ?? baslangicNetsim?.yuklenici_firma_id ?? null,
    is_ortak_girisim: santiye?.is_ortak_girisim ?? baslangicNetsim?.ortak_girisim ?? false,
    ortaklik_orani: santiye?.ortaklik_orani ?? baslangicNetsim?.ortaklik_orani ?? null,
    sozlesme_bedeli: santiye?.sozlesme_bedeli ?? baslangicNetsim?.sozlesme_bedeli ?? null,
    // Asgari işçilik oranı: Netsim iş kartından gelir, ihaleli işte zorunlu.
    // İşçilik Durum Raporu bu değeri okur (sql/santiye_asgari_iscilik.sql).
    asgari_iscilik_orani: santiye?.asgari_iscilik_orani ?? baslangicNetsim?.asgari_iscilik_orani ?? null,
    para_birimi: santiye?.para_birimi ?? "TRY",
    ff_hesaplanacak: santiye?.ff_hesaplanacak ?? true,
    teknik_personel_sayisi: santiye?.teknik_personel_sayisi ?? null,
    teknik_personeller: santiye?.teknik_personeller ?? null,
    sozlesme_tarihi: santiye?.sozlesme_tarihi ?? baslangicNetsim?.sozlesme_tarihi ?? null,
    isyeri_teslim_tarihi: santiye?.isyeri_teslim_tarihi ?? baslangicNetsim?.isyeri_teslim_tarihi ?? null,
    is_suresi: santiye?.is_suresi ?? null,
    is_bitim_tarihi: santiye?.is_bitim_tarihi ?? null,
    sure_uzatimlari: santiye?.sure_uzatimlari ?? [],
    sure_uzatimi: santiye?.sure_uzatimi ?? null,
    sure_uzatimli_tarih: santiye?.sure_uzatimli_tarih ?? null,
    ff_dahil_kalan_tutar: santiye?.ff_dahil_kalan_tutar ?? null,
    sozlesme_fiyatlariyla_gerceklesen: santiye?.sozlesme_fiyatlariyla_gerceklesen ?? null,
    tasfiye_tarihi: santiye?.tasfiye_tarihi ?? null,
    devir_tarihi: santiye?.devir_tarihi ?? null,
    gecici_kabul_itibar_tarihi: santiye?.gecici_kabul_itibar_tarihi ?? null,
    gecici_kabul_tarihi: santiye?.gecici_kabul_tarihi ?? null,
    gecici_kabul_url: santiye?.gecici_kabul_url ?? null,
    kesin_kabul_tarihi: santiye?.kesin_kabul_tarihi ?? null,
    kesin_kabul_url: santiye?.kesin_kabul_url ?? null,
    is_deneyim_url: santiye?.is_deneyim_url ?? null,
    calisilmayan_bas: santiye?.calisilmayan_bas ?? null,
    calisilmayan_bit: santiye?.calisilmayan_bit ?? null,
    depo_kapasitesi: santiye?.depo_kapasitesi ?? null,
  });

  /**
   * "Evet, bu iş" — seçilen Netsim işinin iş kartındaki her şeyi forma indirir.
   * Kullanıcı isteği (04.12.2026): "evete basarsam o işin Netsim'deki tüm bilgilerini
   * getir, varsa kalanını da ben girerim."
   *
   * BOŞ alan doldurulur, DOLU alana dokunulmaz: kullanıcı önce elle bir şey yazmış
   * olabilir, Netsim'in değeri onun yazdığını silmemeli. İş grubu bilerek taşınmıyor
   * (Netsim EKAP kodu veriyor, sitedeki liste kategori — karşılığı yok).
   */
  const netsimIsiUygula = (o: NetsimSorulanIs) => {
    setFormData((p) => ({
      ...p,
      netsim_nokta_no: o.nokta_no,
      // Netsim adı BÜYÜK HARF ve 40 karaktere kırpık gelebiliyor; başlık biçimine çevrilir.
      is_adi: p.is_adi?.trim() ? p.is_adi : formatBaslik(o.ad.toLocaleLowerCase("tr")),
      ihale_kayit_no: p.ihale_kayit_no?.trim() ? p.ihale_kayit_no : (o.ihale_kayit_no ?? ""),
      ilan_tarihi: p.ilan_tarihi ?? o.ilan_tarihi,
      ihale_tarihi: p.ihale_tarihi ?? o.ihale_tarihi,
      sozlesme_tarihi: p.sozlesme_tarihi ?? o.sozlesme_tarihi,
      isyeri_teslim_tarihi: p.isyeri_teslim_tarihi ?? o.isyeri_teslim_tarihi,
      ortaklik_orani: p.ortaklik_orani ?? o.ortaklik_orani,
      asgari_iscilik_orani: p.asgari_iscilik_orani ?? o.asgari_iscilik_orani,
      sozlesme_bedeli: p.sozlesme_bedeli ?? o.sozlesme_bedeli,
      yuklenici_firma_id: p.yuklenici_firma_id ?? o.yuklenici_firma_id,
      // Netsim "ortak girişim değil" diyorsa formun varsayılanı (false) zaten doğru;
      // yalnız ortak girişim olduğunu söylediğinde işaretlenir.
      is_ortak_girisim: p.is_ortak_girisim || !!o.ortak_girisim,
    }));
    // Sözleşme bedeli kutusu formData'dan DEĞİL bu dizgiden okunuyor (parseParaInput);
    // yalnız formData'ya yazmak kutuyu boş bırakırdı.
    if (o.sozlesme_bedeli != null) {
      setSozlesmeBedeliStr((d) => (d.trim() ? d : formatParaInput(o.sozlesme_bedeli)));
    }
    // Oran kutuları da metinden okuyor — yalnız formData'ya yazmak kutuyu boş bırakırdı.
    if (o.asgari_iscilik_orani != null) {
      setAsgariOranStr((d) => (d.trim() ? d : formatOranInput(o.asgari_iscilik_orani)));
    }
    if (o.ortaklik_orani != null) {
      setOrtaklikOranStr((d) => (d.trim() ? d : formatOranInput(o.ortaklik_orani)));
    }
    setNetsimBilgi({
      sozlesme_bedeli: o.sozlesme_bedeli,
      ihale_tarihi: o.ihale_tarihi,
      ilan_tarihi: o.ilan_tarihi,
      ihale_kayit_no: o.ihale_kayit_no,
      sozlesme_tarihi: o.sozlesme_tarihi,
      isyeri_teslim_tarihi: o.isyeri_teslim_tarihi,
      ortaklik_orani: o.ortaklik_orani,
      asgari_iscilik_orani: o.asgari_iscilik_orani,
      yuklenici_firma_id: o.yuklenici_firma_id,
      ortak_girisim: o.ortak_girisim,
      firma_adlari: o.firma_adlari,
    });
    setNetsimSeciliAd(o.ad);
    setNetsimSorulsun(false);
    setEklenmemisSorulsun(false);

    // NE GELDİĞİNİ SÖYLE. Sessiz kalınırsa kullanıcı alanları tek tek kontrol etmek
    // zorunda kalıyor; Netsim'de boş olan alanı da kendisi girecek, bunu bilmeli.
    const gelenler = netsimDolanlar(o);
    toast.success(
      gelenler.length > 0
        ? `Netsim'den geldi: ${gelenler.join(" · ")}. Kalan alanları siz tamamlayın.`
        : "Netsim bağı kuruldu ama iş kartında dolu alan yok — bilgileri siz girin.",
      { duration: toastSuresi(12000) },
    );
  };

  /**
   * "Hayır" — bu Netsim noktası bir daha HİÇBİR YERDE sorulmaz (ana ekran da dahil).
   * Kullanıcı isteği (04.12.2026): ana ekrandaki "Hayır" yalnız ana ekranı susturuyor,
   * iş burada ONERI_GUN gün daha öneriliyor; BURADAKİ "Hayır" son söz.
   *
   * Onay ŞART: geri alınamaz. Yazılamazsa (yetki) toast ile SÖYLENİR — sessizce
   * listeden düşürüp "tamam" demek kullanıcıyı aldatırdı, nokta yarın geri gelirdi.
   */
  const netsimIsiReddet = async (o: NetsimSorulanIs) => {
    if (!confirm(`"${o.ad}" işi bir daha sorulmayacak — ne ana ekranda ne de bu ekranda.

Emin misiniz?`)) return;
    setReddediliyor(o.nokta_no);
    try {
      await netsimNoktayiReddet(o.nokta_no, kullanici?.ad_soyad ?? null);
      setEklenmemisOneriler((l) => l.filter((x) => x.nokta_no !== o.nokta_no));
      toast.success("Bu iş bir daha sorulmayacak.", { duration: toastSuresi() });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "İşlenemedi", { duration: toastSuresi() });
    } finally {
      setReddediliyor(null);
    }
  };

  // ── İŞ ADINDAN İL ───────────────────────────────────────────────────────────────────────
  // Yeni işte il kutusu boş açılıyordu; oysa iş adı çoğu kez ili ("Amasya Merzifon…") ya da
  // ilçeyi ("Tokat Niksar…", "Erbaa Myo…") zaten söylüyor. Ad değiştikçe yeniden bakılır.
  // Kullanıcı kutuyu bir kez kendi seçtiyse (ilElleRef) bir daha karışılmaz.
  // Düzenlemede hiç çalışmaz: kayıtlı il kullanıcının kararıdır.
  // Bulunamazsa kutu BOŞ kalır — tahminle doldurmak yanlış ili sessizce yazardı.
  const ilElleRef = useRef(false);
  const ilOnerisi = !isEdit ? isAdindanIl(formData.is_adi ?? "") : null;
  const [ilIcinIslenenAd, setIlIcinIslenenAd] = useState<string | null>(null);
  if (!isEdit && !ilElleRef.current && (formData.is_adi ?? "") !== ilIcinIslenenAd) {
    // React'in "render sırasında düzelt" kalıbı — efekt içinde setState lint kuralına takılıyor.
    setIlIcinIslenenAd(formData.is_adi ?? "");
    if (ilOnerisi && formData.il !== ilOnerisi.il) setFormData((p) => ({ ...p, il: ilOnerisi.il }));
  }

  const loadDropdowns = useCallback(async () => {
    try {
      const [data, gruplar] = await Promise.all([
        getFirmalar(),
        getDegerler("is_tanimlari"),
      ]);
      setFirmalar(data ?? []);
      setIsGruplari(gruplar);
      // İş gruplarını yükle (3-kademeli: ana, alt, detay)
      try {
        const [anaData, altData, detayData, digerData] = await Promise.all([
          getTanimlamalar("is_gruplari_ana").catch(() => []),
          getTanimlamalar("is_gruplari_alt").catch(() => []),
          getTanimlamalar("is_gruplari_detay").catch(() => []),
          getTanimlamalar("is_gruplari_diger").catch(() => []),
        ]);
        setIsGrupAnaList(anaData as Tanimlama[]);
        setIsGrupAltList(altData as Tanimlama[]);
        setIsGrupDetayList(detayData as Tanimlama[]);
        setIsGrupDigerList(digerData as Tanimlama[]);
        // Düz liste de doldur (İş Grubu Benzer İş dropdown'u için)
        setIsGrupListesi((altData as Tanimlama[]).map((t) => `(${t.kisa_ad ?? ""}) ${t.deger}`));
      } catch {
        setIsGrupListesi([]);
      }
      // Düzenleme modunda mevcut iş grubu dağılımını yükle
      if (santiye?.id) {
        try {
          const dagilim = await getSantiyeIsGruplari(santiye.id);
          if (dagilim.length > 0) {
            setIsGrupDagilimi(dagilim.map((d) => {
              // is_grubu formatı: "(A) V. Karayolu İşleri" → parse et
              const match = d.is_grubu.match(/^\(([A-E])\)\s*(.+)$/);
              const ana = match?.[1] ?? "";
              const altDeger = match?.[2]?.trim() ?? d.is_grubu;
              const romMatch = altDeger.match(/^([IVXLCDM]+)\./);
              const detayKey = romMatch ? `${ana}-${romMatch[1]}` : "";
              return { ana, alt: altDeger, detay: "", tutar: String(d.tutar) };
            }));
          }
        } catch { /* sessiz */ }
      }
    } catch { /* sessiz */ }

    if (isEdit && santiye) {
      try {
        const ortakData = await getOrtaklar(santiye.id);
        if (ortakData && ortakData.length > 0) {
          setOrtaklar(ortakData.map((o) => ({
            firma_id: o.firma_id,
            oranStr: formatOranInput(o.oran),
            is_pilot: o.is_pilot,
          })));
        }
      } catch { /* sessiz */ }
    }
  }, [isEdit, santiye]);

  useEffect(() => { loadDropdowns(); }, [loadDropdowns]);

  // Edit modunda iscilik_takibi kaydından kesif_artisi değerini yükle
  useEffect(() => {
    if (!isEdit || !santiye?.id) return;
    (async () => {
      try {
        const supabase = createClient();
        const { data } = await supabase
          .from("iscilik_takibi")
          .select("kesif_artisi")
          .eq("santiye_id", santiye.id)
          .maybeSingle();
        if (data?.kesif_artisi != null) {
          setKesifArtisiStr(formatParaInput(data.kesif_artisi));
        }
      } catch { /* sessiz */ }
    })();
  }, [isEdit, santiye?.id]);

  // Bu şantiyede atanmış teknik personel isimlerini çek → listede eşleşen satır yeşil olur (düzenleme modu).
  useEffect(() => {
    if (!santiye?.id) return;
    let iptal = false;
    (async () => {
      try {
        const kayitlar = await getTeknikPersonelKayitlari();
        if (iptal) return;
        const liste: string[] = [];
        for (const k of kayitlar) {
          if (k.santiye_id === santiye.id && k.is_teknik && k.teknik_isim && k.teknik_isim.trim().length > 0) {
            liste.push(k.teknik_isim.trim());
          }
        }
        setAtananTeknikList(liste);
      } catch { /* atama rozeti opsiyonel */ }
    })();
    return () => { iptal = true; };
  }, [santiye?.id]);

  // YEŞİL olacak liste index'leri: her atamayı (teknik_isim) TEK bir satıra bağla → N atama en fazla N satır.
  // (1) "rol#index" biçimli atamalar → kesin o index'e; (2) düz atamalar → eşleşen ilk BOŞ index'e (greedy).
  // Böylece mükerrer rolde (ör. iki "Saha Elemanı") 3 atama varsa 3 satır yeşil olur, 4.'sü değil.
  const yesilTeknikIndexler = useMemo(() => {
    const claimed = new Set<number>();
    const liste = teknikPersonelList.map((d) => d.trim());
    const kalanDuz: string[] = [];
    for (const a of atananTeknikList) {
      const m = a.match(/^(.*)#(\d+)$/);
      if (m) {
        const rol = m[1].trim(); const idx = parseInt(m[2], 10);
        if (idx >= 0 && idx < liste.length && liste[idx] === rol && !claimed.has(idx)) { claimed.add(idx); continue; }
        kalanDuz.push(rol); // index geçersiz/çakışıyor → düz gibi ele al
      } else {
        kalanDuz.push(a.trim());
      }
    }
    for (const rol of kalanDuz) {
      for (let i = 0; i < liste.length; i++) {
        if (!claimed.has(i) && liste[i] === rol) { claimed.add(i); break; }
      }
    }
    return claimed;
  }, [teknikPersonelList, atananTeknikList]);

  // İş süresi değişince iş bitim tarihini hesapla
  useEffect(() => {
    if (formData.isyeri_teslim_tarihi && formData.is_suresi && formData.is_suresi > 0) {
      const bitim = addDays(formData.isyeri_teslim_tarihi, formData.is_suresi);
      setFormData((prev) => ({ ...prev, is_bitim_tarihi: bitim }));
    }
  }, [formData.isyeri_teslim_tarihi, formData.is_suresi]);

  // Süre uzatımları toplamı değişince süre uzatımlı tarihi ve toplam gün hesapla
  useEffect(() => {
    const toplam = formData.sure_uzatimlari.reduce((a, b) => a + (b || 0), 0);
    if (formData.is_bitim_tarihi && toplam > 0) {
      const uzatimli = addDays(formData.is_bitim_tarihi, toplam);
      setFormData((prev) => ({ ...prev, sure_uzatimi: toplam, sure_uzatimli_tarih: uzatimli }));
    } else if (toplam === 0) {
      setFormData((prev) => ({ ...prev, sure_uzatimi: null, sure_uzatimli_tarih: null }));
    }
  }, [formData.is_bitim_tarihi, formData.sure_uzatimlari]);

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const { name, value } = e.target;
    hatayiTemizle(name); // kullanıcı o alanı düzeltti → yalnız onun kırmızısı kalkar
    // ortaklik_orani ve asgari_iscilik_orani BURADAN GEÇMEZ: ondalıklı yazılabilsin diye
    // kendi metin durumlarını kullanırlar, sınır denetimi kutudan çıkarken yapılır.
    const numericFields = ["depo_kapasitesi", "is_suresi", "sure_uzatimi"];
    const sayisal = value ? parseFloat(value) : null;
    setFormData((prev) => ({
      ...prev,
      [name]: numericFields.includes(name) ? sayisal : value || null,
    }));
  }

  function handleSelectChange(name: string, value: string) {
    hatayiTemizle(name);
    setFormData((prev) => ({ ...prev, [name]: value === "" ? null : value }));
  }

  // İHALELİ TİKİ KALKINCA: çalışılmayan dönem ve teknik personel zorunluluğu ihaleli işlere
  // özgü — ihalesiz işte bu bilgiler istenmez. Tik kalkınca ikisi de "yok / gerekli değil"
  // olarak işaretlenir, kullanıcı aynı alanları ayrıca kapatmak zorunda kalmaz.
  // Tik geri gelirse yalnız BİZİM işaretlediklerimiz geri alınır — kullanıcı kendi eliyle
  // "dönem yok" demişse o tercih korunur.
  const ihalesizIsaretledi = useRef({ calisilmayan: false, teknik: false });
  function ihaleliDegisti(acik: boolean) {
    setFormData((p) => ({ ...p, ihaleli: acik }));
    if (!acik) {
      if (!calisilmayanYok) { ihalesizIsaretledi.current.calisilmayan = true; setCalisilmayanYok(true); }
      if (!teknikPersonelGerekliDegil) { ihalesizIsaretledi.current.teknik = true; setTeknikPersonelGerekliDegil(true); }
      hatayiTemizle("calisilmayan_bas"); hatayiTemizle("calisilmayan_bit"); hatayiTemizle("teknik");
    } else {
      if (ihalesizIsaretledi.current.calisilmayan) { setCalisilmayanYok(false); ihalesizIsaretledi.current.calisilmayan = false; }
      if (ihalesizIsaretledi.current.teknik) { setTeknikPersonelGerekliDegil(false); ihalesizIsaretledi.current.teknik = false; }
    }
  }

  // Çalışılmayan dönem alanı (yıl YOK, her yıl tekrar eder) → "AA-GG" gün-ay metni. Ay VEYA gün seçimi
  // KORUNUR (sıra bağımsız): gün'ü ay'dan önce seçmek günü kaybetmez. İkisi de boşsa alan null.
  function setGunAy(field: "calisilmayan_bas" | "calisilmayan_bit", ay: string, gun: string) {
    const a = ay ? ay.padStart(2, "0") : "";
    const g = gun ? gun.padStart(2, "0") : "";
    setFormData((prev) => ({ ...prev, [field]: a || g ? `${a}-${g}` : null }));
  }

  // Ortak girişim fonksiyonları
  function addOrtak() {
    setOrtaklar((prev) => [...prev, { firma_id: "", oranStr: "", is_pilot: false }]);
  }
  function removeOrtak(index: number) {
    setOrtaklar((prev) => prev.filter((_, i) => i !== index));
  }
  function updateOrtak(index: number, field: keyof OrtakRow, value: string | boolean) {
    setOrtaklar((prev) => prev.map((o, i) => i === index ? { ...o, [field]: value } : o));
  }
  /** Ortak oranı kutusundan çıkınca: yüzde sınırı uygulanır ve yazım düzeltilir.
   *  Sınır her tuşta değil BURADA bakılır — yoksa "100" yazarken "1" → "10" → "100"
   *  arası değerlerde kutuya müdahale edilip ondalık yazmak yine imkânsız olurdu. */
  function ortakOranTamamla(index: number) {
    const n = parseOranInput(ortaklar[index]?.oranStr ?? "");
    let yeni = "";
    if (n != null) {
      if (n > ORAN_UST_SINIR) {
        toast.error(`Ortak oranı %${ORAN_UST_SINIR}'den büyük olamaz.`);
        yeni = formatOranInput(ORAN_UST_SINIR);
      } else {
        yeni = formatOranInput(n);
      }
    }
    setOrtaklar((prev) => prev.map((o, i) => (i === index ? { ...o, oranStr: yeni } : o)));
  }

  // Yüklenmiş PDF'i sil — sadece url alanını NULL yap (storage'da dosya kalır ama bağlı değil).
  // Ya da storage'dan da silmek istersek ekstra adım gerekir; şimdilik hızlı çözüm.
  async function pdfSil(field: "gecici_kabul_url" | "kesin_kabul_url" | "is_deneyim_url") {
    if (!santiye?.id) return;
    // Kabul tarihi doluyken belgeyi silmek "tarih var, belge yok" durumunu geri getirir → engelle.
    // Belge değiştirilecekse doğrudan yeni PDF seçilir (yükleme mevcut kaydın üzerine yazar).
    if (field === "gecici_kabul_url" && (formData.gecici_kabul_itibar_tarihi || formData.gecici_kabul_tarihi)) {
      toast.error("Geçici kabul tarihi dolu olduğu sürece belge silinemez. Değiştirmek için doğrudan yeni PDF yükleyin.");
      return;
    }
    if (field === "kesin_kabul_url" && formData.kesin_kabul_tarihi) {
      toast.error("Kesin kabul tarihi dolu olduğu sürece belge silinemez. Değiştirmek için doğrudan yeni PDF yükleyin.");
      return;
    }
    if (!confirm("Bu PDF'i silmek istediğinize emin misiniz? Yeni bir dosya yükleyebilirsiniz.")) return;
    try {
      await updateSantiye(santiye.id, { [field]: null });
      // Form state'ini de güncelle
      setFormData((prev) => ({ ...prev, [field]: null }));
      // Mevcut santiye objesini de güncellemek için (santiye prop'u mutable değil ama UI'ı yenilemek için)
      if (santiye) {
        // Bu obje read-only — sayfayı yenileyince yeni veri gelir
        (santiye as Record<string, unknown>)[field] = null;
      }
      toast.success("PDF silindi.");
    } catch (err) {
      toast.error(`Silme hatası: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // İşi (şantiyeyi) kalıcı sil — deleteSantiye önce işe bağlı herhangi bir veri (araç/personel
  // ataması, puantaj, işçilik, kasa, yakıt, evrak vb.) var mı diye bakar; varsa engeller.
  async function handleSil() {
    if (!santiye?.id) return;
    if (!confirm(`"${santiye.is_adi}" işini kalıcı olarak silmek istediğinize emin misiniz? Bu işlem geri alınamaz.`)) return;
    setLoading(true);
    try {
      await deleteSantiye(santiye.id);
      toast.success("İş silindi.");
      if (onSuccess) { onSuccess(); return; }
      window.location.href = "/dashboard/yonetim/santiyeler";
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/violates foreign key|referenced|constraint/i.test(msg)) {
        toast.error("Bu işe bağlı kayıtlar bulunuyor. İş silinemez — önce bağlı verileri kaldırın.");
      } else {
        toast.error(msg);
      }
      setLoading(false);
    }
  }

  // Geçici kabul belgesini muhasebeye mail atar (Tanımlamalar > muhasebe_email adreslerine).
  // Kayıt akışını bloklamaz — çağıran void ile çağırır; sonuç toast ile bildirilir.
  async function geciciKabulMailGonder(sId: string, pdfUrl: string, dosyaAdi: string) {
    try {
      const adresler = (await getDegerler("muhasebe_email")).filter(Boolean);
      if (adresler.length === 0) {
        toast.error("Geçici kabul belgesi mail atılamadı: muhasebe e-postası tanımlı değil (Tanımlamalar > muhasebe_email).");
        return;
      }
      const res = await fetch("/api/kabul-mail", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firmaId: formData.yuklenici_firma_id ?? null,
          muhasebeEmail: adresler.join(", "),
          santiyeAdi: formData.is_adi ?? "",
          santiyeId: sId,
          pdfUrl,
          dosyaAdi,
          itibarTarihi: formData.gecici_kabul_itibar_tarihi ?? null,
          onayTarihi: onayTarihiYok ? null : (formData.gecici_kabul_tarihi ?? null),
          gonderenKullaniciAd: kullanici?.ad_soyad ?? undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Mail gönderilemedi");
      toast.success(data.mesaj ?? "Geçici kabul belgesi muhasebeye gönderildi.");
    } catch (err) {
      toast.error(`Geçici kabul belgesi muhasebeye gönderilemedi: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /**
   * Yüklenen belgeyi okutur, kayıttan farklı alanları bulur ve kullanıcıya sorar.
   * Hiçbir şey kendiliğinden yazılmaz — onay penceresinden geçer.
   * Okuma başarısız olursa sessiz geçilir: belge zaten yüklendi, kayıt da kaydedildi.
   */
  /**
   * Seçilen PDF'i yüklemeden önce okutur. Sonuç ref'te saklanır; kaydetmede yeniden
   * okunmaz. Hata olursa sessiz: kaydetme sırasında yüklenen adresten tekrar denenir.
   */
  async function secileniOku(alan: string, dosya: File | null) {
    if (!dosya) {
      delete belgeSonuc.current[alan];
      setBelgeOkuma((d) => { const y = { ...d }; delete y[alan]; return y; });
      return;
    }
    setBelgeOkuma((d) => ({ ...d, [alan]: "okunuyor" }));
    try {
      const b64 = await new Promise<string>((coz, red) => {
        const fr = new FileReader();
        fr.onerror = () => red(new Error("okunamadı"));
        fr.onload = () => coz(String(fr.result).split(",")[1] ?? "");
        fr.readAsDataURL(dosya);
      });
      const firma = firmalar.find((f) => f.id === formData.yuklenici_firma_id);
      const r = await fetch("/api/belge-oku", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ icerik: b64, firma_adi: firma?.firma_adi ?? null }),
      });
      if (!r.ok) throw new Error("okunamadı");
      const { alanlar, alinti } = await r.json();
      belgeSonuc.current[alan] = { alanlar: alanlar ?? {}, alinti: alinti ?? {} };
      setBelgeOkuma((d) => ({ ...d, [alan]: "bitti" }));

      // Karşılaştırma HEMEN gösterilir; kaydetmeye kadar beklenmez. Henüz hiçbir şey
      // yüklenmediği ve yazılmadığı için seçilenler FORMA işlenir, veritabanına değil —
      // vazgeçmek de dosya silmeyi gerektirmez, seçim kaldırılır yeter.
      const satirlar = belgeKarsilastir(
        { ...formData, sozlesme_bedeli: parseParaInput(sozlesmeBedeliStr), onay_tarihi_yok: onayTarihiYok },
        alanlar ?? {}, alinti ?? {},
      );
      if (!satirlar.some(uygulanabilir)) {
        const ayniSayi = satirlar.filter((x) => x.durum === "ayni").length;
        if (ayniSayi > 0) toast.success(`Belge kayıtla uyuşuyor — ${ayniSayi} alan doğrulandı.`);
        return;
      }
      setFarkListesi(satirlar);
      setFarkBelgeAdi(dosya.name);
      farkBelge.current = { alan, yol: "", oncekiUrl: null };
      setFarkAcik(true);
    } catch {
      setBelgeOkuma((d) => ({ ...d, [alan]: "hata" }));
    }
  }

  /** Pencereyi kapatır; belge seçili KALIR, yalnız alanlar yazılmaz. */
  function farkPenceresiniKapat() {
    setFarkAcik(false);
    setFarkListesi([]);
    farkBelge.current = null;
  }

  /** Vazgeç: belge seçimi kaldırılır. Henüz yüklenmediği için silinecek dosya yok. */
  function belgedenVazgec() {
    const b = farkBelge.current;
    setFarkAcik(false);
    setFarkListesi([]);
    farkBelge.current = null;
    if (b) {
      delete belgeSonuc.current[b.alan];
      setBelgeOkuma((d) => { const y = { ...d }; delete y[b.alan]; return y; });
      if (b.alan === "gecici_kabul_url") setGeciciKabulFile(null);
      if (b.alan === "kesin_kabul_url") setKesinKabulFile(null);
      if (b.alan === "is_deneyim_url") setIsDeneyimFile(null);
      toast.success("Belge seçimi kaldırıldı.");
    }
  }

  /** Seçilenleri FORMA işler, sonra formu kaydeder. Veritabanına ayrıca yazılmaz —
   *  belge zaten bu kayıtla birlikte yüklenecek. */
  async function farklariUygula(secilen: BelgeSatir[]) {
    if (secilen.length === 0) { farkPenceresiniKapat(); return; }
    const yama: Record<string, unknown> = {};
    for (const f of secilen) {
      if (f.alan === "onay_tarihi_yok") {
        // Tik ayrı durumda tutuluyor; onu işaretlemek onay tarihini de boşaltır.
        setOnayTarihiYok(true);
        yama.gecici_kabul_tarihi = null;
        continue;
      }
      if (f.alan === "sozlesme_bedeli") {
        // Bu kutu formData'dan değil kendi metin durumundan besleniyor.
        setSozlesmeBedeliStr(formatParaInput(Number(f.deger)));
      }
      if (f.alan === "ortaklik_orani") {
        // Oran kutusu da öyle — yalnız formData'ya yazmak belgeden geleni göstermezdi.
        setOrtaklikOranStr(formatOranInput(Number(f.deger)));
      }
      yama[f.alan] = f.deger;
    }
    setFormData((p) => ({ ...p, ...yama }));
    farkPenceresiniKapat();
    toast.success(`${secilen.length} alan belgeden dolduruldu, kaydediliyor…`);
    // Form state'inin işlenmesini bekle, sonra kaydet.
    setTimeout(() => formRef.current?.requestSubmit(), 50);
  }

  const belgeOkunuyor = Object.values(belgeOkuma).some((d) => d === "okunuyor");

  /**
   * Netsim'den ön doldurulan alanın yanındaki rozet. İş adı ve nokta numarasında zaten
   * vardı; diğer alanlarda yoktu, kullanıcı değerin nereden geldiğini bilemiyordu.
   * Kullanıcı değeri DEĞİŞTİRİRSE rozet kalkar — yoksa yanlış bilgi vermiş olur.
   *
   * Görünüm sitenin geri kalanıyla ortak (components/shared/netsim-rozet.tsx): tek harf "N".
   */
  function NetsimAlanRozeti({ alan }: { alan: keyof NetsimBaslangic }) {
    const gelen = netsimBilgi?.[alan];
    if (gelen == null || gelen === "") return null;
    // Metin tutan kutularda formData'ya bakmak YANLIŞ: kullanıcı değeri değiştirse de
    // formData'daki eski değer Netsim'inkiyle aynı kaldığı için rozet inatla duruyordu.
    const simdiki = alan === "sozlesme_bedeli" ? parseParaInput(sozlesmeBedeliStr)
      : alan === "ortaklik_orani" ? ortaklikOran
      : alan === "asgari_iscilik_orani" ? asgariOran
      : (formData as Record<string, unknown>)[alan];
    const ayni = alan === "sozlesme_bedeli" || alan === "ortaklik_orani" || alan === "asgari_iscilik_orani"
      ? Math.abs(Number(simdiki ?? NaN) - Number(gelen)) < 0.01
      : String(simdiki ?? "") === String(gelen);
    if (!ayni) return null;
    return (
      <NetsimRozet
        className="ml-1 align-middle"
        title="Bu değer Netsim'deki iş kartından geldi. Değiştirirseniz rozet kalkar."
      />
    );
  }

  /** Seçilen belgenin okunma durumu — kullanıcı sessiz beklemesin diye. */
  function BelgeDurumu({ alan }: { alan: string }) {
    const d = belgeOkuma[alan];
    if (!d) return null;
    if (d === "okunuyor") {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-sky-700">
          <Loader2 size={13} className="animate-spin" />
          Belge okunuyor, veriler doğrulanıyor…
        </span>
      );
    }
    if (d === "bitti") {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-emerald-700">
          <Check size={13} /> Belge okundu
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-amber-700">
        <AlertTriangle size={13} /> Belge okunamadı — kaydederken yeniden denenecek
      </span>
    );
  }

  // Doğrulama artık ilk eksikte durmuyor; hepsi toplanıp birlikte gösteriliyor.
  type FormHatasi = { sekme: string; alan: string; mesaj: string };

  /** Toplanan hataları ekrana basar: ilk hatanın sekmesine geçer, alanları kırmızıya boyar. */
  function hatalariGoster(hatalar: FormHatasi[]) {
    setAktifSekme(hatalar[0].sekme);
    setHataliAlanlar(hatalar.map((h) => h.alan));
    if (hatalar.length === 1) {
      toast.error(hatalar[0].mesaj);
    } else {
      const liste = hatalar.map((h) => "• " + h.mesaj).join("\n");
      toast.error(hatalar.length + " alan eksik ya da hatalı:\n" + liste,
        { duration: 8000, style: { maxWidth: "32rem", whiteSpace: "pre-line" } });
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setHataliAlanlar([]); // her denemede sıfırla
    const hatalar: FormHatasi[] = [];
    const hataEkle = (sekme: string, alan: string, mesaj: string) => hatalar.push({ sekme, alan, mesaj });
    if (!formData.is_adi?.trim()) { hataEkle("genel", "is_adi", "İşin adı zorunludur."); }
    if (!isEdit && !formData.il) { hataEkle("genel", "il", "İl seçimi zorunludur."); } // yeni iş deneyim belgesinde il zorunlu
    if (!formData.is_grubu) { hataEkle("genel", "is_grubu", "İş tanımı seçimi zorunludur."); }
    if (!formData.yuklenici_firma_id) { hataEkle("genel", "yuklenici_firma_id", "Yüklenici firma seçimi zorunludur."); }
    if (!calisilmayanYok && (!formData.calisilmayan_bas || !formData.calisilmayan_bit)) {
      hataEkle("genel", "calisilmayan_donem",
        "Çalışılmayan dönem başlangıç ve bitişi zorunludur (yoksa 'Çalışılmayan dönem yok' işaretleyin).");
    }
    // Kutudaki sınırı aşmanın başka yolları da var (yapıştırma, Netsim'den ön dolgu) —
    // kayıtta bir kez daha bakılır.
    if ((ortaklikOran ?? 0) > ORAN_UST_SINIR) {
      hataEkle("genel", "ortaklik_orani", `Ortaklık oranı %${ORAN_UST_SINIR}'den büyük olamaz.`);
    }
    const asanOrtak = ortaklar.findIndex((o) => (parseOranInput(o.oranStr) ?? 0) > ORAN_UST_SINIR);
    if (asanOrtak >= 0) {
      hataEkle("genel", "ortaklik_orani", `${asanOrtak + 1}. ortağın oranı %${ORAN_UST_SINIR}'den büyük olamaz.`);
    }
    // İhaleli işlerde ilan/ihale tarihi + ihale kayıt no + sözleşme bedeli zorunlu; ihaleli tiki kaldırıldıysa değil.
    if (formData.ihaleli !== false) {
      if (!formData.ilan_tarihi) { hataEkle("genel", "ilan_tarihi", "İlan tarihi zorunludur."); }
      if (!formData.ihale_tarihi) { hataEkle("genel", "ihale_tarihi", "İhale tarihi zorunludur."); }
      if (!formData.ihale_kayit_no?.trim()) { hataEkle("genel", "ihale_kayit_no", "İhale kayıt numarası zorunludur."); }
      const bedel = parseParaInput(sozlesmeBedeliStr);
      if (!bedel || bedel <= 0) { hataEkle("sozlesme", "sozlesme_bedeli", "Sözleşme bedeli zorunludur."); }
      // ASGARİ İŞÇİLİK ORANI (kullanıcı kararı, 04.12.2026): ihaleli işte zorunlu.
      // Oran olmadan prim hesabı yapılamıyor — çarpan 0 olunca "yatması gereken prim"
      // sıfır çıkıyor ve iş prim uyarılarının hiçbirine girmiyordu.
      const oran = parseOranInput(asgariOranStr);
      if (oran == null || oran <= 0) {
        hataEkle("sozlesme", "asgari_iscilik_orani",
          "Asgari işçilik oranı zorunludur (ihaleli iş). Netsim'de varsa otomatik gelir, yoksa elle girin.");
      }
    }
    if (formData.ihaleli !== false && !sozlesmeImzalanmadi && !formData.sozlesme_tarihi) { hataEkle("sozlesme", "sozlesme_tarihi", "Sözleşme tarihi zorunludur (veya 'Henüz Sözleşme imzalanmadı' işaretleyin)."); }
    if (formData.ihaleli !== false && (!formData.is_suresi || formData.is_suresi <= 0)) { hataEkle("sozlesme", "is_suresi", "İş süresi (gün) zorunludur."); }
    // Teknik personel listesi — eğer "gerekli değil" tikli ise atlanır, aksi halde en az 1 dolu kayıt zorunlu
    const teknikPersonellerTemiz = teknikPersonelGerekliDegil
      ? []
      : teknikPersonelList.map((s) => s.trim()).filter((s) => s.length > 0);
    if (!teknikPersonelGerekliDegil && teknikPersonellerTemiz.length === 0) {
      hataEkle("sozlesme", "teknik", "En az 1 teknik personel girilmelidir veya 'Teknik personel gerekli değil' işaretlenmelidir.");
    }
    // Geçici kabul: itibar ↔ onay birlikte girilmeli. Onay "yok" işaretliyse onay muaf.
    if (formData.gecici_kabul_tarihi && !formData.gecici_kabul_itibar_tarihi) {
      hataEkle("kabul", "gecici_kabul_itibar_tarihi", "Geçici Kabul Onay Tarihi girildiyse İtibar Tarihi de zorunludur.");
    }
    if (formData.gecici_kabul_itibar_tarihi && !formData.gecici_kabul_tarihi && !onayTarihiYok) {
      hataEkle("kabul", "gecici_kabul_tarihi", "Geçici Kabul İtibar Tarihi girildiyse Onay Tarihi de zorunludur (veya 'Onay tarihi yok' işaretleyin).");
    }
    // Onay, itibar tarihinden ÖNCE olamaz: idare işin bittiği günden önce kabulü onaylamaz.
    // Gümüşhane Aşağıalıçlı işinde onay 03.12.2002 yazılmıştı (doğrusu 2012) ve yıl hatası
    // yıllarca fark edilmedi — tarihler ayrı ayrı bakıldığında makul görünüyor, ancak
    // birbirine göre bakılınca hata ortaya çıkıyor.
    if (formData.gecici_kabul_itibar_tarihi && formData.gecici_kabul_tarihi
        && formData.gecici_kabul_tarihi < formData.gecici_kabul_itibar_tarihi) {
      hataEkle("kabul", "gecici_kabul_tarihi",
        `Geçici Kabul Onay Tarihi (${formatTarihTR(formData.gecici_kabul_tarihi)}), İtibar Tarihinden (${formatTarihTR(formData.gecici_kabul_itibar_tarihi)}) önce olamaz.`);
    }
    // Kesin kabul geçici kabulden sonra gelir.
    if (formData.gecici_kabul_tarihi && formData.kesin_kabul_tarihi
        && formData.kesin_kabul_tarihi < formData.gecici_kabul_tarihi) {
      hataEkle("kabul", "kesin_kabul_tarihi",
        `Kesin Kabul Tarihi (${formatTarihTR(formData.kesin_kabul_tarihi)}), Geçici Kabul Tarihinden (${formatTarihTR(formData.gecici_kabul_tarihi)}) önce olamaz.`);
    }
    // Kabul, sözleşmeden önce olamaz. Sitede onay tarihi 01.01.1990 yazan 12 kayıt var —
    // "tarih bilinmiyor" yerine konmuş bir yer tutucu; yeni kayıtlarda tekrarlanmasın.
    if (formData.sozlesme_tarihi && formData.gecici_kabul_itibar_tarihi
        && formData.gecici_kabul_itibar_tarihi < formData.sozlesme_tarihi) {
      hataEkle("kabul", "gecici_kabul_itibar_tarihi",
        `Geçici Kabul İtibar Tarihi (${formatTarihTR(formData.gecici_kabul_itibar_tarihi)}), Sözleşme Tarihinden (${formatTarihTR(formData.sozlesme_tarihi)}) önce olamaz.`);
    }
    // Kabul tarihi GİRİLDİĞİNDE/DEĞİŞTİĞİNDE belge de zorunlu — tarihi olup belgesi olmayan kabul kalmasın.
    // Yeni seçilen dosya (…File) veya daha önce yüklenmiş URL yeterlidir. Zorunluluk yalnız tarih bu
    // düzenlemede değiştiyse işler: eskiden beri tarihi olup belgesi olmayan işlerde (49 kayıt) alakasız
    // bir alanı düzenlemek kilitlenmesin — belge, tarihe dokunulduğu anda istenir.
    if (geciciKabulTarihDegisti && !geciciKabulFile && !formData.gecici_kabul_url) {
      hataEkle("kabul", "gecici_kabul_pdf", "Geçici kabul tarihi girildiğinde Geçici Kabul Belgesi (PDF) zorunludur.");
    }
    if (kesinKabulTarihDegisti && !kesinKabulFile && !formData.kesin_kabul_url) {
      hataEkle("kabul", "kesin_kabul_pdf", "Kesin kabul tarihi girildiğinde Kesin Kabul Belgesi (PDF) zorunludur.");
    }
    if (hatalar.length > 0) { hatalariGoster(hatalar); return; }

    // Atama süresi zorunlu: teknik personel gerekliyse ve süre boş/geçersizse, 10 gün varsayılacağını onaylat.
    if (!teknikPersonelGerekliDegil) {
      const atamaGunSayi = parseInt(teknikAtamaGun, 10);
      if (!atamaGunSayi || atamaGunSayi <= 0) {
        if (!confirm("Atama süresi (gün) boş bırakıldı. 10 gün olarak hesaplanacaktır. Onaylıyor musunuz?")) return;
      }
    }
    // Sözleşme ve işyeri teslim tarihi ihale tarihinden önce olamaz
    if (formData.ihale_tarihi) {
      if (formData.sozlesme_tarihi && formData.sozlesme_tarihi < formData.ihale_tarihi) {
        toast.error("Sözleşme tarihi ihale tarihinden önce olamaz.");
        return;
      }
      if (formData.isyeri_teslim_tarihi && formData.isyeri_teslim_tarihi < formData.ihale_tarihi) {
        toast.error("İşyeri teslim tarihi ihale tarihinden önce olamaz.");
        return;
      }
    }
    // İşyeri teslim tarihi sözleşme tarihinden önce olamaz
    if (formData.sozlesme_tarihi && formData.isyeri_teslim_tarihi
        && formData.isyeri_teslim_tarihi < formData.sozlesme_tarihi) {
      toast.error("İşyeri teslim tarihi sözleşme tarihinden önce olamaz.");
      return;
    }

    // Geçici Kabul Tarihi YENİ ATANMIŞSA — eksik prim varsa kullanıcıya sor (Evet/Hayır).
    // Evet'e basarsa devam, Hayır'a basarsa iptal. Sadece edit modunda + santiye id varsa.
    if (santiye?.id && formData.gecici_kabul_tarihi
        && formData.gecici_kabul_tarihi !== (santiye.gecici_kabul_tarihi ?? "")) {
      try {
        const prim = await getSantiyePrimHesabi(santiye.id);
        if (prim.sonuc > 0.01) {
          // Sayfa ortasında dialog aç → kullanıcının cevabını bekle
          const cevap = await new Promise<"evet" | "hayir">((resolve) => {
            setPrimOnayDialog({
              yatmasiGereken: prim.yatmasiGereken,
              yatan: prim.yatan,
              bordro: prim.bordroTahmini,
              sonuc: prim.sonuc,
              resolve,
            });
          });
          setPrimOnayDialog(null);
          if (cevap === "hayir") return; // iptal — kayıt yapma
          // "evet" → uyarıya rağmen kayıt yapılır, akış devam eder
        }
      } catch (err) {
        console.warn("Prim hesabı kontrolü başarısız:", err);
      }
    }

    setLoading(true);
    let basarili = false;
    let savedId: string | null = null;

    try {
      const submitData: SantiyeInsert = {
        ...formData,
        is_adi: formatBaslik(formData.is_adi),
        sozlesme_bedeli: parseParaInput(sozlesmeBedeliStr),
        // Kutular metin tutuyor (virgüllü yazım için); değerler burada bir kez çözülür.
        asgari_iscilik_orani: parseOranInput(asgariOranStr),
        ortaklik_orani: parseOranInput(ortaklikOranStr),
        depo_kapasitesi: depoVar ? formData.depo_kapasitesi : null,
        // Teknik personel listesi ve sayım birlikte güncellenir
        teknik_personeller: teknikPersonellerTemiz,
        teknik_personel_sayisi: teknikPersonellerTemiz.length,
        // Atama süresi (gün): "gerekli değil" ise takip yok (null); değilse girilen sayı — boş/geçersiz → 10 (varsayılan)
        teknik_atama_gun: teknikPersonelGerekliDegil ? null : (parseInt(teknikAtamaGun, 10) || 10),
        // Henüz imzalanmadı işaretliyse sözleşme tarihi boş kaydedilir; tik durumu kalıcı kolonda tutulur.
        sozlesme_tarihi: sozlesmeImzalanmadi ? null : formData.sozlesme_tarihi,
        sozlesme_imzalanmadi: sozlesmeImzalanmadi,
        // "Onay tarihi yok" işaretliyse geçici kabul onay tarihi boş kaydedilir.
        gecici_kabul_tarihi: onayTarihiYok ? null : formData.gecici_kabul_tarihi,
        onay_tarihi_yok: onayTarihiYok,
        // "Çalışılmayan dönem yok" işaretliyse iki alan da boş kaydedilir.
        calisilmayan_bas: calisilmayanYok ? null : formData.calisilmayan_bas,
        calisilmayan_bit: calisilmayanYok ? null : formData.calisilmayan_bit,
        calisilmayan_donem_yok: calisilmayanYok,
      };

      if (isEdit) {
        await updateSantiye(santiye.id, submitData);
        savedId = santiye.id;
      } else {
        const created = await createSantiye(submitData);
        savedId = created.id;
      }
      // Local non-null kopyası — try block içinde geri kalan operasyonlar için
      const sId: string = savedId!;

      // Ortakları kaydet
      if (formData.is_ortak_girisim && ortaklar.length > 0) {
        // oranStr yalnız kutunun durumu; tabloya sayı yazılır (ve kolon adı "oran").
        await saveOrtaklar(sId, ortaklar
          .filter((o) => o.firma_id)
          .map((o) => ({ firma_id: o.firma_id, oran: parseOranInput(o.oranStr) ?? 0, is_pilot: o.is_pilot })));
      }

      // İş grubu dağılımını kaydet
      const gecerliDagilim = isGrupDagilimi
        .filter((d) => d.ana && d.tutar && (d.ana.startsWith("DGR-") || d.alt))
        .map((d) => {
          // "Diğer" gruplarda is_grubu = ad, normal gruplarda = "(A) Alt Grup - Detay"
          const isDiger = d.ana.startsWith("DGR-");
          const isGrubu = isDiger
            ? d.ana.replace("DGR-", "")
            : `(${d.ana}) ${d.alt}${d.detay ? " - " + d.detay : ""}`;
          return {
            is_grubu: isGrubu,
            tutar: parseFloat(d.tutar.replace(/\./g, "").replace(",", ".")) || 0,
          };
        })
        .filter((d) => d.tutar > 0);
      try {
        await saveSantiyeIsGruplari(sId, gecerliDagilim);
      } catch { /* tablo yoksa sessiz atla */ }

      // Keşif Artışı + İşyeri Teslim Tarihi + İş Süresi → iscilik_takibi tablosuna sync.
      // Bu alanlar iki sayfada da (Yönetim>Şantiyeler ve İşçilik Durum Raporu) görünür,
      // birinden değiştirildiğinde diğerine yansıması için her iki tabloda da güncellenir.
      try {
        const kesifArtisi = parseParaInput(kesifArtisiStr);
        const sureGun = formData.is_suresi ?? null;
        // SYNC: ana süre + SÜRE UZATIMLARI → iscilik_takibi.sure_text  ("420 + 27" biçiminde)
        // İşçilik Durum Raporu bu alanı "+" ile ayırıp topluyor; ilk sayı ana süre, kalanlar uzatım.
        // Eskiden yalnız is_suresi yazılıyordu → burada girilen süre uzatımı işçilik raporuna hiç
        // yansımıyor, üstelik raporda elle yazılan "+27" bu kayıtta eziliyordu.
        const uzatimlar = (formData.sure_uzatimlari ?? []).filter((g) => (g || 0) > 0);
        const sureText = sureGun != null
          ? [sureGun, ...uzatimlar].join(" + ")
          : (uzatimlar.length > 0 ? uzatimlar.join(" + ") : null);
        await upsertIscilikTakibi(sId, {
          kesif_artisi: kesifArtisi,
          // SYNC: isyeri_teslim_tarihi → iscilik_takibi.baslangic_tarihi
          baslangic_tarihi: formData.isyeri_teslim_tarihi ?? null,
          sure_text: sureText,
        });
      } catch (err) {
        console.warn("İşçilik takibi sync hatası:", err);
      }

      // Dosya yüklemeleri
      // Depo yolu URL'den çıkarılır (".../object/public/santiyeler/<yol>") — vazgeçilirse
      // dosyanın silinebilmesi için gerekli.
      // Netsim uyarısı kapatılır: bu nokta için iş açıldı, ana ekranda bir daha sorulmasın.
      // Önceden bu adım yoktu; "Evet, ekle" yalnız formu açıyordu, iş kaydedilse bile uyarı
      // ana ekranda duruyordu. Hata olursa kaydı bozmaz — uyarı bileşeni bağlı noktaları
      // ayrıca eliyor.
      if (submitData.netsim_nokta_no) {
        try {
          await createClient()
            .from("netsim_yeni_nokta")
            .update({ durum: "eklendi", santiye_id: sId })
            .eq("nokta_no", submitData.netsim_nokta_no);
        } catch { /* sessiz */ }
      }

      // Belge karşılaştırması burada DEĞİL, dosya seçilir seçilmez yapılıyor; buraya
      // gelindiğinde kullanıcı kararını çoktan vermiş oluyor.
      if (geciciKabulFile) {
        const url = await uploadSantiyeFile(geciciKabulFile, sId, "gecici_kabul");
        await updateSantiye(sId, { gecici_kabul_url: url });
        // Her geçici kabul eklenişinde belge MUHASEBEYE mail atılır. Vazgeçen kullanıcıda
        // dosya hiç yüklenmediği için buraya da gelinmiyor; mail yalnız gerçekten
        // kaydedilen belge için gidiyor.
        await geciciKabulMailGonder(sId, url, geciciKabulFile.name);
      }
      if (kesinKabulFile) {
        const url = await uploadSantiyeFile(kesinKabulFile, sId, "kesin_kabul");
        await updateSantiye(sId, { kesin_kabul_url: url });
      }
      if (isDeneyimFile) {
        const url = await uploadSantiyeFile(isDeneyimFile, sId, "is_deneyim");
        await updateSantiye(sId, { is_deneyim_url: url });
      }

      basarili = true;
    } catch {
      toast.error(isEdit ? "İş güncellenirken hata oluştu." : "İş eklenirken hata oluştu.");
      setLoading(false);
    }

    if (basarili && savedId) {
      toast.success(isEdit ? "İş başarıyla güncellendi." : "İş başarıyla eklendi.");
      // Yeni iş eklendiyse: kullanıcı atama dialogu aç, kullanıcı seçimi sonrası yönlendir.
      // Düzenleme ise direkt yönlendir.
      if (!isEdit) {
        // Yönetici DEĞİLSE (kısıtlı/şantiye admini): başkalarını atayamaz; oluşturduğu işi görebilmesi için
        // kendine atanır (server-side). Atama dialog'u yalnız yöneticide açılır.
        if (!isYonetici) {
          try { await kendimeSantiyeAta(savedId); } catch (e) { console.warn("Kendine atama başarısız:", e); }
          if (onSuccess) { onSuccess(); return; }
          window.location.href = "/dashboard/yonetim/santiyeler";
          return;
        }
        try {
          // Kullanıcı listesini çek (sadece santiye_admin + kisitli)
          const tumKullanicilar = await getKullanicilar();
          const filtreli = tumKullanicilar.filter(
            (k) => (k.rol === "santiye_admin" || k.rol === "kisitli") && k.aktif,
          );
          if (filtreli.length === 0) {
            // Hiç atanacak kullanıcı yok → dialog modunda callback, değilse yönlendir
            if (onSuccess) { onSuccess(); return; }
            window.location.href = "/dashboard/yonetim/santiyeler";
            return;
          }
          setKullaniciListesi(filtreli);
          // TÜM İŞLERE ATANMIŞ KULLANICILAR — yeni iş de onların olmalı.
          // "Tüm Şantiyeler" diye GERÇEK bir yetki yok; kullanıcı listesindeki o etiket
          // yalnız sayı karşılaştırması. Bu yüzden yeni iş açılınca kimse eklemiyordu ve
          // kapsamı tam olan kullanıcı yeni işi sessizce GÖRMÜYORDU (04.11.2026: Bilgehan
          // VARDAR 21 aktif işin 4'ünü kaçırmıştı). Burada sayıya değil, ÜYELİĞE bakılır:
          // yeni iş dışındaki bütün aktif işler kullanıcıda varsa kapsamı tamdır.
          let tamKapsamli = new Set<string>();
          try {
            const tumIsler = (await getSantiyeler()) as unknown as Santiye[];
            const digerAktifler = tumIsler.filter((x) => x.id !== savedId && aktifIsMi(x));
            if (digerAktifler.length > 0) {
              tamKapsamli = new Set(
                filtreli
                  .filter((k) => {
                    const sahip = new Set(k.santiye_ids ?? []);
                    return digerAktifler.every((x) => sahip.has(x.id));
                  })
                  .map((k) => k.id),
              );
            }
          } catch (e) {
            // Liste çekilemezse ön-seçim eksik kalır; kullanıcı elle seçer. Sessiz
            // geçmesin diye söylenir — yoksa "otomatik seçili gelir" sanılıp atlanır.
            console.warn("Tam kapsamlı kullanıcılar belirlenemedi:", e);
            toast("İşler okunamadı — tüm işlere atanmış kullanıcılar otomatik seçilemedi, elle seçin.", { icon: "⚠️" });
          }
          setTamKapsamliIds(tamKapsamli);
          // EN SON seçilenler + tam kapsamlılar otomatik seçili gelsin.
          setSeciliKullaniciIds((() => {
            const mevcut = new Set(filtreli.map((k) => k.id));
            let sonSecilenler: string[] = [];
            try { sonSecilenler = JSON.parse(localStorage.getItem(SON_KULLANICI_KEY) ?? "[]"); } catch { /* depo kapalı */ }
            return new Set([...sonSecilenler.filter((id) => mevcut.has(id)), ...tamKapsamli]);
          })());
          setYeniKaydedilenSantiyeId(savedId);
          setKullaniciDialogAcik(true);
          // Loading durumunu bırak — dialog açıldı, kullanıcı seçim yapacak
          setLoading(false);
          return;
        } catch (err) {
          console.warn("Kullanıcı listesi yüklenemedi:", err);
          // Yine de kapat/yönlendir
          if (onSuccess) { onSuccess(); return; }
          window.location.href = "/dashboard/yonetim/santiyeler";
        }
      } else {
        // Düzenleme: dialog içinde açıldıysa (onSuccess varsa) yönlendirme yapma, callback çağır.
        if (onSuccess) { onSuccess(); return; }
        window.location.href = "/dashboard/yonetim/santiyeler";
      }
    }
  }

  // Kullanıcı atama: seçili kullanıcılara bu yeni şantiyeyi ata
  async function kullaniciAtamasiKaydet() {
    if (!yeniKaydedilenSantiyeId) return;
    setKullaniciAtamaYukleniyor(true);
    try {
      let basari = 0;
      for (const kullaniciId of seciliKullaniciIds) {
        try {
          const k = kullaniciListesi.find((x) => x.id === kullaniciId);
          if (!k) continue;
          const yeniSantiyeIds = Array.from(new Set([...(k.santiye_ids ?? []), yeniKaydedilenSantiyeId]));
          await updateKullanici(kullaniciId, { santiye_ids: yeniSantiyeIds });
          basari++;
        } catch (e) {
          console.warn("Kullanıcı atama hatası:", e);
        }
      }
      if (seciliKullaniciIds.size > 0) {
        // Bir sonraki yeni işte ön-seçili gelsin diye bu seçimi hatırla.
        try { localStorage.setItem(SON_KULLANICI_KEY, JSON.stringify([...seciliKullaniciIds])); } catch { /* sessiz */ }
        toast.success(`${basari}/${seciliKullaniciIds.size} kullanıcıya iş atandı.`);
      } else {
        toast("Hiç kullanıcı seçilmedi — atama yapılmadı.", { icon: "ℹ️" });
      }
      setKullaniciDialogAcik(false);
      if (onSuccess) { onSuccess(); return; }
      window.location.href = "/dashboard/yonetim/santiyeler";
    } finally {
      setKullaniciAtamaYukleniyor(false);
    }
  }

  // Eksik zorunlu alanın kutusunu açık kırmızı (kırmızı ring + açık kırmızı zemin) yapar.
  // Dış çerçeve değil, yumuşak kırmızı dolgu: kutu kalabalık formda göze çarpsın ama
  // ekranı alarma çevirmesin.
  //
  // "bg-red-100!" — ünlem ŞART: Input ve select'in kendi sınıfında bg-transparent var ve
  // onu geçmezse açılır kutular (İl, İş Tanımları, Yüklenici Firma) beyaz kalıyordu.
  // Tailwind 4'te önemli işareti sonda.
  const hataCls = (alan: string) => (hataliAlanlar.includes(alan) ? " bg-red-100!" : "");
  /** Kullanıcı o alanı düzeltti → yalnız onun kırmızısı kalkar, diğerleri durur. */
  const hatayiTemizle = (alan: string) => setHataliAlanlar((h) => (h.includes(alan) ? h.filter((x) => x !== alan) : h));
  // Kabul tarihi BU DÜZENLEMEDE girildi/değişti mi? (yeni işte: doldurulduysa) → belge zorunluluğu buna bağlı.
  const geciciKabulTarihDegisti =
    (!!formData.gecici_kabul_itibar_tarihi && formData.gecici_kabul_itibar_tarihi !== (santiye?.gecici_kabul_itibar_tarihi ?? null))
    || (!!formData.gecici_kabul_tarihi && formData.gecici_kabul_tarihi !== (santiye?.gecici_kabul_tarihi ?? null));
  const kesinKabulTarihDegisti =
    !!formData.kesin_kabul_tarihi && formData.kesin_kabul_tarihi !== (santiye?.kesin_kabul_tarihi ?? null);

  return (
    <form ref={formRef} onSubmit={handleSubmit} className="min-w-0 w-full overflow-x-clip">
      {/* SORULMUŞ AMA EKLENMEMİŞ NETSİM İŞLERİ (04.12.2026, kullanıcı isteği).
          Ana ekranda "Hayır" denmiş olsa bile burada TEKRAR sorulur: aynı işi günler
          sonra elle eklemeye gelindiğinde hiçbir yerde önerilmiyordu ve Netsim bağı
          kurulmadığı için hakedişler de akmıyordu. Havuzun kuralı lib/supabase/queries/netsim.ts
          (getSorulanEklenmemisIsler) içinde. "Evet" → işin Netsim'deki bütün bilgileri iner. */}
      {eklenmemisSorulsun && !formData.netsim_nokta_no && eklenmemisOneriler.length > 0 && (
        <div className="mb-4 rounded-xl border border-sky-300 bg-sky-50 px-4 py-3 text-sky-900">
          <div className="flex items-start gap-3">
            <AlertTriangle size={20} className="mt-0.5 shrink-0 text-sky-600" />
            <div className="min-w-0 flex-1">
              <div className="font-semibold">
                Netsim&apos;de son {ONERI_GUN} günde sorulup eklenmemiş {eklenmemisOneriler.length} iş var
              </div>
              <div className="text-xs text-sky-700">
                Eklediğiniz iş bunlardan biri mi? Seçerseniz işin Netsim&apos;deki bütün
                bilgileri forma iner, kalanını siz tamamlarsınız.
              </div>
            </div>
          </div>
          <ul className="mt-2 space-y-2 text-sm">
            {eklenmemisOneriler.map((o) => (
              <li key={o.nokta_no} className="rounded-lg border border-sky-200 bg-white/70 px-3 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[10px] text-sky-600">[{o.nokta_no}]</span>
                  <span className="min-w-0 font-medium" title={o.ad}>{o.ad}</span>
                  {o.kod && (
                    <span className="rounded bg-sky-100 px-1.5 py-0.5 font-mono text-[10px] text-sky-700">{o.kod}</span>
                  )}
                  <span className="flex-1" />
                  <Button
                    type="button"
                    size="sm"
                    className="h-7 bg-emerald-600 px-2.5 text-xs text-white hover:bg-emerald-700"
                    onClick={() => netsimIsiUygula(o)}
                    disabled={loading || reddediliyor === o.nokta_no}
                  >
                    <Check size={13} className="mr-1" /> Evet, bu iş
                  </Button>
                  {/* Buradaki "Hayır" kalıcı: nokta 'reddedildi' olur, ana ekranda da
                      bir daha çıkmaz. Ana ekrandaki "Hayır"dan farkı bu. */}
                  <button
                    type="button"
                    onClick={() => void netsimIsiReddet(o)}
                    disabled={loading || reddediliyor === o.nokta_no}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-red-200 bg-red-100 px-2.5 text-xs text-red-800 hover:bg-red-200 disabled:opacity-60"
                  >
                    <X size={13} /> Hayır
                  </button>
                </div>
                {netsimDolanlar(o).length > 0 && (
                  <div className="mt-1 text-[11px] text-sky-700">
                    Netsim&apos;de dolu: {netsimDolanlar(o).join(" · ")}
                  </div>
                )}
                {/* Kullanıcı daha önce ne demiş — aynı işe neden iki kez sorulduğu
                    anlaşılsın, yanlış işi seçmesin. */}
                <div className="mt-0.5 text-[10px] text-gray-500">
                  {formatTarihTR(o.ilk_gorulme.slice(0, 10))} tarihinde soruldu
                  {o.karar_veren
                    ? ` · ${o.karar_veren} "Hayır" dedi${o.karar_at ? ` (${formatTarihTR(o.karar_at.slice(0, 10))})` : ""}`
                    : " · hâlâ ana ekranda bekliyor"}
                </div>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => setEklenmemisSorulsun(false)}
            disabled={loading}
            className="mt-2 text-xs text-gray-600 underline hover:text-gray-800"
          >
            Şimdilik gizle — bunlardan biri değil, yeni iş giriyorum
          </button>
        </div>
      )}
      <Tabs value={aktifSekme} onValueChange={setAktifSekme} className="w-full min-w-0">
        <TabsList className="mb-4 w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <TabsTrigger value="genel">Genel Bilgiler</TabsTrigger>
          <TabsTrigger value="sozlesme">Sözleşme ve Mali Veri</TabsTrigger>
          <TabsTrigger value="kabul">Kabul</TabsTrigger>
          <TabsTrigger value="depo">Depo</TabsTrigger>
          {/* Yeni iş eklerken geçmiş olmaz — kayıt henüz yok. */}
          {isEdit && <TabsTrigger value="gecmis">Geçmiş</TabsTrigger>}
        </TabsList>

        {/* Sekme 1: Genel Bilgiler */}
        <TabsContent value="genel">
          <Card>
            <CardContent className="pt-6 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="is_adi">İşin Adı <span className="text-red-500">*</span></Label>
                  <Input
                    id="is_adi"
                    name="is_adi"
                    placeholder="Karabük Cevizlidere Merkez"
                    className={`text-ellipsis${hataCls("is_adi")}`}
                    value={formData.is_adi}
                    onChange={handleChange}
                    onBlur={(e) => {
                      setFormData((p) => ({ ...p, is_adi: formatBaslik(e.target.value) }));
                      // İş adından çıkınca Netsim karşılığını sor — henüz seçilmemişse
                      // ve kullanıcı bu formda "yok" dememişse.
                      if (!formData.netsim_nokta_no && !netsimAtlandi) setNetsimSorulsun(true);
                    }}
                    disabled={loading}
                  />

                  {/* Netsim eşleştirme — iş adının hemen altında, sözleşme bilgilerine
                      geçmeden önce. Seçilirse tutarlar (tamamlanan keşif, fiyat farkı)
                      senkronla otomatik gelir. */}
                  {(() => {
                    if (formData.netsim_nokta_no) {
                      const ad = netsimSeciliAd
                        ?? netsimIsler.find((i) => i.nokta_no === formData.netsim_nokta_no)?.ad
                        ?? null;
                      return (
                        <div className="flex items-center gap-2 rounded border border-sky-200 bg-sky-50 px-2 py-1.5 text-[11px] text-sky-800">
                          <span className="shrink-0 font-semibold">Netsim:</span>
                          <span className="min-w-0 flex-1 truncate" title={ad ?? undefined}>
                            {ad ?? "yükleniyor…"}
                          </span>
                          <span className="shrink-0 font-mono text-[10px] text-sky-600">nokta {formData.netsim_nokta_no}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setFormData((p) => ({ ...p, netsim_nokta_no: null }));
                              setNetsimSeciliAd(null);
                              setNetsimSorulsun(true);
                              // Sorulup eklenmemiş iş listesi de geri gelsin — yanlış
                              // işi seçtiyse düzeltecek yer orası.
                              if (eklenmemisOneriler.length > 0) setEklenmemisSorulsun(true);
                            }}
                            className="shrink-0 underline hover:no-underline"
                            disabled={loading}
                          >
                            değiştir
                          </button>
                        </div>
                      );
                    }

                    if (!netsimSorulsun || netsimIsler.length === 0) return null;
                    const oneriler = netsimOnerileri(formData.is_adi ?? "", netsimIsler);
                    if (oneriler.length === 0) return null;

                    return (
                      <div className="rounded border border-sky-200 bg-sky-50/60 p-2 space-y-1.5">
                        <p className="text-[11px] font-semibold text-sky-900">
                          Bu işin Netsim&apos;deki karşılığı hangisi?
                        </p>
                        {oneriler.map((o) => (
                          <button
                            key={o.nokta_no}
                            type="button"
                            onClick={() => {
                              // İş havuzda da varsa (son 1 ayda sorulmuş) bütün bilgileri
                              // insin — iki listeden aynı işi seçmek aynı sonucu vermeli.
                              const havuzda = eklenmemisOneriler.find((x) => x.nokta_no === o.nokta_no);
                              if (havuzda) { netsimIsiUygula(havuzda); return; }
                              setFormData((p) => ({ ...p, netsim_nokta_no: o.nokta_no }));
                              setNetsimSeciliAd(o.ad);
                              setNetsimSorulsun(false);
                            }}
                            disabled={loading}
                            className="flex w-full items-center gap-2 rounded border border-sky-200 bg-white px-2 py-1.5 text-left text-[11px] hover:border-sky-400 hover:bg-sky-50"
                          >
                            <span className="min-w-0 flex-1 truncate" title={o.ad}>{o.ad}</span>
                            <span className="shrink-0 font-mono text-[10px] text-gray-500">
                              {(o.kesif ?? 0).toLocaleString("tr-TR", { maximumFractionDigits: 0 })} TL
                            </span>
                            <span className="shrink-0 rounded bg-sky-100 px-1 py-px font-mono text-[10px] font-semibold text-sky-700">
                              %{Math.round(o.skor * 100)}
                            </span>
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => { setNetsimSorulsun(false); setNetsimAtlandi(true); }}
                          disabled={loading}
                          className="text-[11px] text-gray-500 underline hover:text-gray-700"
                        >
                          Netsim&apos;de yok / sonra bağlarım
                        </button>
                      </div>
                    );
                  })()}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="il">İl <span className="text-red-500">*</span></Label>
                  <select id="il" name="il" value={formData.il ?? ""} onChange={(e) => { ilElleRef.current = true; hatayiTemizle("il"); setFormData((p) => ({ ...p, il: e.target.value || null })); }} disabled={loading} className={`${selectClass}${hataCls("il")}`}>
                    <option value="">Seçiniz</option>
                    {TR_ILLER.map((il) => (<option key={il} value={il}>{il}</option>))}
                  </select>
                  {/* İş adından bulunduysa NEDEN bu il olduğu yazılır — kullanıcı körlemesine
                      kaydetmesin, yanlışsa kutudan değiştirsin. */}
                  {ilOnerisi && formData.il === ilOnerisi.il && !ilElleRef.current && (
                    <p className="text-[11px] text-sky-700">
                      İş adındaki <b>{ilOnerisi.kelime}</b> {ilOnerisi.kaynak === "ilce" ? "ilçesinden" : "ilinden"} bulundu — yanlışsa değiştirin.
                    </p>
                  )}
                </div>
                <div className="space-y-2">
                  <Label>İş Tanımları <span className="text-red-500">*</span></Label>
                  <select name="is_grubu" value={formData.is_grubu ?? ""} onChange={(e) => handleSelectChange("is_grubu", e.target.value)} disabled={loading} className={`${selectClass}${hataCls("is_grubu")}`}>
                    <option value="">Seçiniz</option>
                    {isGruplari.map((g) => (<option key={g} value={g}>{g}</option>))}
                  </select>
                </div>
                {/* İHALELİ İŞ tiki — İş Tanımları'nın sağındaki hücre. Açıklama altında. */}
                <div className="space-y-1.5">
                  <label className="flex cursor-pointer items-center gap-2 pt-7 text-sm font-medium text-gray-700">
                    <input type="checkbox" checked={formData.ihaleli ?? true}
                      onChange={(e) => ihaleliDegisti(e.target.checked)}
                      disabled={loading} className="h-4 w-4 accent-[#1E3A5F]" />
                    İhaleli iş
                  </label>
                  <p className="text-[11px] leading-snug text-gray-400">
                    İşaretliyse bu iş ana sayfadaki <strong>Projelerimiz</strong> ve <strong>Bordro — Şantiye Özeti</strong>
                    tablosunda görünür. İşaret kaldırılırsa bu iki yerde <strong>gösterilmez</strong>; ayrıca
                    <strong> çalışılmayan dönem</strong> ve <strong>teknik personel</strong> bilgileri istenmez
                    (bu alanlar kendiliğinden &quot;yok / gerekli değil&quot; işaretlenir). (Varsayılan: işaretli)
                  </p>
                </div>
                {/* İş Grubu (Benzer İş) genel bilgilerde gösterilmez — kabul sekmesindeki İş Grubu Dağılımı'ndan seçilir */}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Yüklenici Firma <span className="text-red-500">*</span><NetsimAlanRozeti alan="yuklenici_firma_id" /></Label>
                  <select name="yuklenici_firma_id" value={formData.yuklenici_firma_id ?? ""} onChange={(e) => handleSelectChange("yuklenici_firma_id", e.target.value)} disabled={loading} className={`${selectClass}${hataCls("yuklenici_firma_id")}`}>
                    <option value="">Seçiniz</option>
                    {firmalar.map((f) => (<option key={f.id} value={f.id}>{f.firma_adi}</option>))}
                  </select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ortaklik_orani">Ortaklık Oranı (%)<NetsimAlanRozeti alan="ortaklik_orani" /></Label>
                  {/* Kutu METİN tutar: sayıya bağlıyken "33,33" yazılamıyordu (bkz. formatOranInput).
                      Sınır ve biçim kutudan çıkarken uygulanır. */}
                  <Input
                    id="ortaklik_orani"
                    name="ortaklik_orani"
                    type="text"
                    inputMode="decimal"
                    placeholder="Örn: 100 veya 33,33"
                    value={ortaklikOranStr}
                    onChange={(e) => { hatayiTemizle("ortaklik_orani"); setOrtaklikOranStr(e.target.value); }}
                    onBlur={() => {
                      const n = parseOranInput(ortaklikOranStr);
                      if (n == null) { setOrtaklikOranStr(""); return; }
                      if (n > ORAN_UST_SINIR) {
                        toast.error(`Ortaklık oranı %${ORAN_UST_SINIR}'den büyük olamaz.`);
                        setOrtaklikOranStr(formatOranInput(ORAN_UST_SINIR));
                        return;
                      }
                      setOrtaklikOranStr(formatOranInput(n));
                    }}
                    disabled={loading}
                    className={hataCls("ortaklik_orani")}
                  />
                </div>
              </div>

              {/* Ortak Girişim */}
              <div className="flex items-center gap-3 py-2">
                <Switch checked={formData.is_ortak_girisim} onCheckedChange={(checked) => setFormData((prev) => ({ ...prev, is_ortak_girisim: checked }))} disabled={loading} />
                <Label>Ortak Girişim</Label>
              </div>

              {formData.is_ortak_girisim && (
                <div className="space-y-3 p-4 bg-gray-50 rounded-lg border">
                  <div className="flex items-center justify-between">
                    <Label className="font-semibold text-[#1E3A5F]">Ortaklar</Label>
                    <Button type="button" size="sm" variant="outline" onClick={addOrtak} disabled={loading}>
                      <Plus size={14} className="mr-1" /> Ortak Ekle
                    </Button>
                  </div>
                  {ortaklar.map((ortak, i) => (
                    <div key={i} className="grid grid-cols-1 md:grid-cols-[1fr_120px_40px] gap-2 items-end">
                      <div className="space-y-1">
                        <Label className="text-xs">Firma</Label>
                        <select value={ortak.firma_id} onChange={(e) => updateOrtak(i, "firma_id", e.target.value)} disabled={loading} className={selectClass}>
                          <option value="">Firma seçin</option>
                          {firmalar.map((f) => (<option key={f.id} value={f.id}>{f.firma_adi}</option>))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Oran (%)</Label>
                        <Input type="text" inputMode="decimal" placeholder="Örn: 33,33"
                          value={ortak.oranStr}
                          onChange={(e) => updateOrtak(i, "oranStr", e.target.value)}
                          onBlur={() => ortakOranTamamla(i)}
                          disabled={loading} />
                      </div>
                      <Button type="button" variant="ghost" size="sm" className="text-red-500" onClick={() => removeOrtak(i)} disabled={loading}>
                        <Trash2 size={14} />
                      </Button>
                    </div>
                  ))}
                  {ortaklar.length === 0 && (
                    <p className="text-sm text-gray-400">&quot;Ortak Ekle&quot; butonuna tıklayarak ortakları ekleyin.</p>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="ilan_tarihi">İlan Tarihi {formData.ihaleli !== false && <span className="text-red-500">*</span>}<NetsimAlanRozeti alan="ilan_tarihi" /></Label>
                  <Input id="ilan_tarihi" name="ilan_tarihi" type="date" value={formData.ilan_tarihi ?? ""} onChange={handleChange} disabled={loading} className={hataCls("ilan_tarihi")} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ihale_tarihi">İhale Tarihi {formData.ihaleli !== false && <span className="text-red-500">*</span>}<NetsimAlanRozeti alan="ihale_tarihi" /></Label>
                  <Input id="ihale_tarihi" name="ihale_tarihi" type="date" value={formData.ihale_tarihi ?? ""} onChange={handleChange} disabled={loading} className={hataCls("ihale_tarihi")} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ihale_kayit_no">İhale Kayıt Numarası {formData.ihaleli !== false && <span className="text-red-500">*</span>}<NetsimAlanRozeti alan="ihale_kayit_no" /></Label>
                  <Input id="ihale_kayit_no" name="ihale_kayit_no" placeholder="İhale kayıt no" value={formData.ihale_kayit_no ?? ""} onChange={handleChange} disabled={loading} className={hataCls("ihale_kayit_no")} />
                </div>
              </div>

              {/* Çalışılmayan Dönem (opsiyonel, YIL YOK — her yıl tekrar eder) — gün + ay. Bordro'da bu aralıktaki
                  personeller gri+italik gösterilir. */}
              {(() => {
                const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
                const parse = (v: string | null) => { const [a, g] = (v ?? "").split("-"); return { ay: a ?? "", gun: g ?? "" }; };
                const bas = parse(formData.calisilmayan_bas);
                const bit = parse(formData.calisilmayan_bit);
                const gunOpts = Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, "0"));
                // flex-1 min-w-0 → mobilde iki select yan yana KÜÇÜLEREK sığar (yoksa form yatay taşıp
                // "Ay" ile Kaydet/İptal ekran dışına kayıyordu).
                const gunSelect = (val: string, onCh: (v: string) => void) => (
                  <select className={`${selectClass} flex-1 min-w-0`} disabled={loading || calisilmayanYok} value={val} onChange={(e) => onCh(e.target.value)}>
                    <option value="">Gün</option>
                    {gunOpts.map((g) => <option key={g} value={g}>{Number(g)}</option>)}
                  </select>
                );
                const aySelect = (val: string, onCh: (v: string) => void) => (
                  <select className={`${selectClass} flex-1 min-w-0`} disabled={loading || calisilmayanYok} value={val} onChange={(e) => onCh(e.target.value)}>
                    <option value="">Ay</option>
                    {AYLAR.map((a, i) => <option key={a} value={String(i + 1).padStart(2, "0")}>{a}</option>)}
                  </select>
                );
                return (
                  <div className={`grid grid-cols-1 md:grid-cols-3 gap-4 rounded-md${hataCls("calisilmayan_donem")}`}>
                    <div className="space-y-2">
                      <Label>
                        Çalışılmayan Dönem — Başlangıç (gün · ay)
                        {!calisilmayanYok && <span className="text-red-500"> *</span>}
                      </Label>
                      <div className="flex gap-2">
                        {gunSelect(bas.gun, (v) => setGunAy("calisilmayan_bas", bas.ay, v))}
                        {aySelect(bas.ay, (v) => setGunAy("calisilmayan_bas", v, bas.gun))}
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label>
                        Çalışılmayan Dönem — Bitiş (gün · ay)
                        {!calisilmayanYok && <span className="text-red-500"> *</span>}
                      </Label>
                      <div className="flex gap-2">
                        {gunSelect(bit.gun, (v) => setGunAy("calisilmayan_bit", bit.ay, v))}
                        {aySelect(bit.ay, (v) => setGunAy("calisilmayan_bit", v, bit.gun))}
                      </div>
                    </div>
                    <div className="space-y-2">
                      <label className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={calisilmayanYok}
                          onChange={(e) => {
                            setCalisilmayanYok(e.target.checked);
                            // İşaretlenince girilmiş dönem temizlenir — yarım veri kalmasın.
                            if (e.target.checked) setFormData((p) => ({ ...p, calisilmayan_bas: null, calisilmayan_bit: null }));
                            setHataliAlanlar([]);
                          }}
                          disabled={loading}
                        />
                        Çalışılmayan dönem yok
                      </label>
                      <p className="text-xs text-gray-500"><strong>Yıl yok, her yıl tekrar eder</strong>. Bu aralıkta bu şantiyedeki personeller Bordro&apos;da <span className="italic text-gray-400">gri + italik</span> gösterilir.</p>
                    </div>
                  </div>
                );
              })()}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Sekme 2: Sözleşme ve Mali Veri */}
        <TabsContent value="sozlesme">
          <Card>
            <CardContent className="pt-6 space-y-4">
              {/* Sözleşme ve Mali Veri — SOL sütun: sözleşme/para/tarih alanları; SAĞ sütun: Teknik Personel + süre alanları. */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                {/* SOL SÜTUN */}
                <div className="space-y-4">
                {/* Sözleşme Tarihi + "Henüz Sözleşme imzalanmadı" tiki */}
                <div className="space-y-2">
                  <Label htmlFor="sozlesme_tarihi">
                    Sözleşme Tarihi {formData.ihaleli !== false && !sozlesmeImzalanmadi && <span className="text-red-500">*</span>}
                    <NetsimAlanRozeti alan="sozlesme_tarihi" />
                  </Label>
                  <div className="flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <Input
                        id="sozlesme_tarihi"
                        name="sozlesme_tarihi"
                        type="date"
                        value={sozlesmeImzalanmadi ? "" : (formData.sozlesme_tarihi ?? "")}
                        min={formData.ihale_tarihi ?? undefined}
                        onChange={handleChange}
                        disabled={loading || sozlesmeImzalanmadi}
                        className={hataCls("sozlesme_tarihi")}
                      />
                    </div>
                    <label className="flex items-center gap-2 text-xs text-gray-600 cursor-pointer shrink-0 whitespace-nowrap">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-[#1E3A5F]"
                        checked={sozlesmeImzalanmadi}
                        onChange={(e) => {
                          setSozlesmeImzalanmadi(e.target.checked);
                          if (e.target.checked) setFormData((p) => ({ ...p, sozlesme_tarihi: null }));
                        }}
                        disabled={loading}
                      />
                      Henüz Sözleşme imzalanmadı
                    </label>
                  </div>
                  {!sozlesmeImzalanmadi && formData.ihale_tarihi && formData.sozlesme_tarihi && formData.sozlesme_tarihi < formData.ihale_tarihi && (
                    <p className="text-[10px] text-red-600 font-semibold">⚠️ Sözleşme tarihi ihale tarihinden önce olamaz.</p>
                  )}
                  <p className="text-[10px] text-gray-400">
                    &quot;Henüz Sözleşme imzalanmadı&quot;yı işaretlerseniz sözleşme tarihi zorunlu olmaz; iş oluşturulduktan 7 gün sonra tarih hâlâ boşsa ana sayfada hatırlatma çıkar.
                  </p>
                </div>

                {/* Sözleşme Bedeli */}
                <div className="space-y-2">
                  <Label htmlFor="sozlesme_bedeli">Sözleşme Bedeli (KDV ve FF Hariç) {formData.ihaleli !== false && <span className="text-red-500">*</span>}<NetsimAlanRozeti alan="sozlesme_bedeli" /></Label>
                  <div className="flex gap-2">
                    <div className="flex-1">
                      <Input
                        id="sozlesme_bedeli"
                        placeholder="0,00"
                        value={sozlesmeBedeliStr}
                        onChange={(e) => { hatayiTemizle("sozlesme_bedeli"); setSozlesmeBedeliStr(e.target.value); }}
                        onBlur={() => {
                          const val = parseParaInput(sozlesmeBedeliStr);
                          setSozlesmeBedeliStr(val != null ? formatParaInput(val) : "");
                        }}
                        disabled={loading || tutarKilitli}
                        title={tutarKilitli ? "Geçici kabulü yapılmış işin sözleşme bedeli değiştirilemez" : undefined}
                        className={hataCls("sozlesme_bedeli")}
                      />
                    </div>
                    <select
                      value={formData.para_birimi ?? "TRY"}
                      onChange={(e) => setFormData((prev) => ({ ...prev, para_birimi: e.target.value as "TRY" | "USD" | "EUR" }))}
                      disabled={loading || tutarKilitli}
                      className="h-8 px-2 text-sm border border-input rounded-lg bg-white outline-none focus:border-[#1E3A5F] w-20 disabled:opacity-60 disabled:cursor-not-allowed"
                      title={tutarKilitli ? "Kilitli" : "Para birimi"}
                    >
                      <option value="TRY">TL</option>
                      <option value="USD">USD</option>
                      <option value="EUR">EUR</option>
                    </select>
                  </div>
                </div>

                {/* Fiyat Farkı Hesaplaması Toggle */}
                <div className="flex items-center gap-2 bg-blue-50 border border-blue-200 rounded-md px-3 py-2">
                  <input
                    type="checkbox"
                    id="ff_hesaplanacak"
                    checked={formData.ff_hesaplanacak ?? true}
                    onChange={(e) => setFormData((prev) => ({ ...prev, ff_hesaplanacak: e.target.checked }))}
                    disabled={loading}
                    className="w-4 h-4 accent-[#1E3A5F] flex-shrink-0"
                  />
                  <Label htmlFor="ff_hesaplanacak" className="text-sm cursor-pointer flex-1"
                    title={(formData.ff_hesaplanacak ?? true)
                      ? "FF Dahil Kalan Tutar ve Fiyat Farkı sütunlarında Yi-ÜFE hesabı yapılır"
                      : "FF hesaplaması atlanır — sadece sözleşme bedeli baz alınır"}>
                    Fiyat Farkı Hesaplanacaktır
                  </Label>
                </div>

                {/* Keşif Artışı — işçilik takibi sayfasıyla ortak veri */}
                <div className="space-y-2">
                  <Label htmlFor="kesif_artisi">Keşif Artışı</Label>
                  <div className="relative">
                    <Input
                      id="kesif_artisi"
                      placeholder="0,00"
                      value={kesifArtisiStr}
                      onChange={(e) => setKesifArtisiStr(e.target.value)}
                      onBlur={() => {
                        const val = parseParaInput(kesifArtisiStr);
                        setKesifArtisiStr(val != null ? formatParaInput(val) : "");
                      }}
                      disabled={loading}
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">
                      {formData.para_birimi === "USD" ? "$" : formData.para_birimi === "EUR" ? "€" : "₺"}
                    </span>
                  </div>
                  <p className="text-[10px] text-gray-400">
                    İşçilik Takibi sayfasındaki Keşif Artışı ile aynı veridir — biri değişince diğeri de güncellenir.
                    Para birimi sözleşme ile aynı (yukarıdan değiştirilebilir).
                  </p>
                </div>

                {/* İş Yeri Teslim Tarihi */}
                <div className="space-y-2">
                  <Label htmlFor="isyeri_teslim_tarihi">İş Yeri Teslim Tarihi<NetsimAlanRozeti alan="isyeri_teslim_tarihi" /></Label>
                  <Input
                    id="isyeri_teslim_tarihi"
                    name="isyeri_teslim_tarihi"
                    type="date"
                    value={formData.isyeri_teslim_tarihi ?? ""}
                    // Min: hem ihale hem sözleşme tarihinden büyük/eşit olmalı → max'larını al
                    min={(() => {
                      const candidates = [formData.ihale_tarihi, formData.sozlesme_tarihi].filter(Boolean) as string[];
                      if (candidates.length === 0) return undefined;
                      return candidates.reduce((a, b) => (a > b ? a : b));
                    })()}
                    onChange={handleChange}
                    disabled={loading}
                  />
                  {formData.ihale_tarihi && formData.isyeri_teslim_tarihi && formData.isyeri_teslim_tarihi < formData.ihale_tarihi && (
                    <p className="text-[10px] text-red-600 font-semibold">⚠️ İşyeri teslim tarihi ihale tarihinden önce olamaz.</p>
                  )}
                  {formData.sozlesme_tarihi && formData.isyeri_teslim_tarihi && formData.isyeri_teslim_tarihi < formData.sozlesme_tarihi && (
                    <p className="text-[10px] text-red-600 font-semibold">⚠️ İşyeri teslim tarihi sözleşme tarihinden önce olamaz.</p>
                  )}
                </div>

                {/* İş Süresi (Gün) */}
                <div className="space-y-2">
                  <Label htmlFor="is_suresi">İş Süresi (Gün) {formData.ihaleli !== false && <span className="text-red-500">*</span>}</Label>
                  <Input id="is_suresi" name="is_suresi" type="text" inputMode="numeric" placeholder="Örn: 365" value={formData.is_suresi ?? ""} onChange={handleChange} disabled={loading} className={hataCls("is_suresi")} />
                </div>

                {/* İş Bitim Tarihi */}
                <div className="space-y-2">
                  <Label>İş Bitim Tarihi</Label>
                  <Input value={formatTarihTR(formData.is_bitim_tarihi)} disabled className="bg-gray-100" />
                  <p className="text-xs text-gray-400">Teslim tarihi + iş süresinden otomatik hesaplanır</p>
                </div>
                </div>

                {/* SAĞ SÜTUN */}
                <div className="space-y-4">
                {/* Teknik Personel listesi — serbest metin, + ile çoğaltılabilir.
                    "Gerekli değil" tikli ise gizlenir ve zorunluluk kalkar. */}
                <div className="space-y-1">
                  <Label className="text-sm">
                    Teknik Personel {!teknikPersonelGerekliDegil && <span className="text-red-500">*</span>}
                  </Label>
                  {/* "Teknik personel gerekli değil" tiki */}
                  <label className={`flex items-start gap-2 p-2 mb-1.5 rounded border cursor-pointer ${
                    teknikPersonelGerekliDegil ? "bg-amber-50 border-amber-300" : "bg-white border-gray-200 hover:bg-gray-50"
                  }`}>
                    <input
                      type="checkbox"
                      className="h-4 w-4 mt-0.5 accent-amber-600"
                      checked={teknikPersonelGerekliDegil}
                      onChange={(e) => setTeknikPersonelGerekliDegil(e.target.checked)}
                      disabled={loading}
                    />
                    <div className="flex-1">
                      <div className="text-xs font-semibold text-[#1E3A5F]">
                        Bu iş için teknik personel gerekli değil
                      </div>
                      <div className="text-[10px] text-gray-500">
                        İşaretlerseniz teknik personel listesi atlanır ve bu iş için zorunluluk kalkar.
                      </div>
                    </div>
                  </label>
                  {!teknikPersonelGerekliDegil && (
                    <>
                      <div className="space-y-1.5">
                        {teknikPersonelList.map((deger, i) => {
                          // Yeşil = bu satır index'i bir atamaya bağlandıysa (yesilTeknikIndexler, greedy 1-1 eşleme).
                          const atandi = yesilTeknikIndexler.has(i);
                          return (
                          <div key={i} className="flex items-center gap-1.5">
                            <div className="relative flex-1">
                              <Input
                                type="text"
                                placeholder="Örn: Harita Mühendisi 3 Yıl Deneyimli"
                                value={deger}
                                onChange={(e) => {
                                  setHataliAlanlar([]);
                                  const yeni = [...teknikPersonelList];
                                  yeni[i] = e.target.value;
                                  setTeknikPersonelList(yeni);
                                }}
                                disabled={loading}
                                title={atandi ? "Bu role bordroda teknik personel atanmış" : undefined}
                                className={`${atandi ? "border-green-500 bg-green-50 text-green-800 pr-16" : ""}${i === 0 ? hataCls("teknik") : ""}`}
                              />
                              {atandi && (
                                <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-semibold text-green-600">
                                  ✓ atandı
                                </span>
                              )}
                            </div>
                            {teknikPersonelList.length > 1 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setTeknikPersonelList(teknikPersonelList.filter((_, idx) => idx !== i));
                                }}
                                disabled={loading}
                                className="h-9 w-9 flex-shrink-0 rounded-md border border-red-200 text-red-600 hover:bg-red-50 flex items-center justify-center disabled:opacity-50"
                                title="Bu personeli kaldır"
                              >
                                <X size={14} />
                              </button>
                            )}
                          </div>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() => setTeknikPersonelList([...teknikPersonelList, ""])}
                          disabled={loading}
                          className="w-full h-9 rounded-md border-2 border-dashed border-gray-300 text-gray-600 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 text-sm font-semibold transition-colors disabled:opacity-50"
                        >
                          + Teknik personel ekle
                        </button>
                      </div>
                      <p className="text-[10px] text-gray-500 mt-1">
                        Boş bırakılan satırlar kaydedilmez. İsim yerine görev veya açıklama da yazabilirsiniz.
                      </p>
                      {/* Teknik personel ATAMA SÜRESİ (gün) — işyeri tesliminden sonra atama için süre. */}
                      <div className="mt-2 space-y-1">
                        <Label htmlFor="teknik_atama_gun" className="text-sm">Atama süresi (gün) <span className="text-red-500">*</span></Label>
                        <Input
                          id="teknik_atama_gun"
                          type="number"
                          min="0"
                          placeholder="ör. 10"
                          value={teknikAtamaGun}
                          onChange={(e) => setTeknikAtamaGun(e.target.value)}
                          disabled={loading}
                          className="w-32"
                        />
                        <p className="text-[10px] text-gray-500">
                          İşyeri tesliminden sonra teknik personelin bordroda atanması için tanınan süre. Son tarihe 3 gün kala geri sayım, geçince gecikme uyarısı ana sayfada çıkar. Boş bırakılırsa 10 gün olarak hesaplanır.
                        </p>
                      </div>
                    </>
                  )}
                </div>
                {/* Süre Uzatımları (Gün) */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label>Süre Uzatımları (Gün)</Label>
                    <Button type="button" variant="outline" size="sm" disabled={loading}
                      onClick={() => setFormData((p) => ({ ...p, sure_uzatimlari: [...p.sure_uzatimlari, 0] }))}>
                      <Plus size={14} className="mr-1" /> Uzatım Ekle
                    </Button>
                  </div>
                  {formData.sure_uzatimlari.length > 0 ? (
                    <div className="space-y-2">
                      {formData.sure_uzatimlari.map((gun, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                          <span className="text-xs text-gray-500 w-6">{idx + 1}.</span>
                          <Input type="text" inputMode="numeric" placeholder="Gün" value={gun || ""} className="max-w-[120px]"
                            onChange={(e) => {
                              const yeni = [...formData.sure_uzatimlari];
                              yeni[idx] = parseInt(e.target.value) || 0;
                              setFormData((p) => ({ ...p, sure_uzatimlari: yeni }));
                            }} disabled={loading} />
                          <span className="text-xs text-gray-400">gün</span>
                          <button type="button" className="text-red-400 hover:text-red-600"
                            onClick={() => setFormData((p) => ({ ...p, sure_uzatimlari: p.sure_uzatimlari.filter((_, i) => i !== idx) }))}>
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))}
                      <p className="text-xs font-medium text-[#1E3A5F]">
                        Toplam: {formData.sure_uzatimlari.reduce((a, b) => a + (b || 0), 0)} gün
                      </p>
                    </div>
                  ) : (
                    <p className="text-xs text-gray-400">Henüz süre uzatımı eklenmedi.</p>
                  )}
                </div>

                {/* Toplam Uzatım */}
                <div className="space-y-2">
                  <Label>Toplam Uzatım</Label>
                  <Input value={formData.sure_uzatimi ? `${formData.sure_uzatimi} gün` : "—"} disabled className="bg-gray-100" />
                </div>

                {/* Süre Uzatımlı Bitiş Tarihi */}
                <div className="space-y-2">
                  <Label>Süre Uzatımlı Bitiş Tarihi</Label>
                  <Input value={formatTarihTR(formData.sure_uzatimli_tarih)} disabled className="bg-gray-100" />
                  <p className="text-xs text-gray-400">İş bitim tarihi + toplam uzatım günlerinden otomatik hesaplanır</p>
                </div>

                {/* ASGARİ İŞÇİLİK ORANI — prim hesabının çarpanı.
                    Netsim iş kartından otomatik gelir (K_ASGARI_ISCILIK_ORANI); senkron
                    elle değiştirilen orana bir daha dokunmaz. Buradan değiştirilen değer
                    İşçilik Durum Raporu'na ve bütün prim uyarılarına aynı anda yansır —
                    tek kopya (bkz. sql/santiye_asgari_iscilik.sql). */}
                <div className="space-y-2">
                  <Label htmlFor="asgari_iscilik_orani">
                    Asgari İşçilik Oranı (%) {formData.ihaleli !== false && <span className="text-red-500">*</span>}
                    <NetsimAlanRozeti alan="asgari_iscilik_orani" />
                    {/* Düzenleme modunda rozet gölge alanla karşılaştırılır: değer
                        senkronun yazdığıyla aynıysa "kimse elle dokunmadı" demektir. */}
                    {isEdit && netsimKaynakli(asgariOran, santiye?.netsim_asgari_iscilik_orani) && (
                      <NetsimRozet className="ml-1 align-middle"
                        title="Bu oran Netsim'deki iş kartından geldi. Elle değiştirirseniz senkron bir daha dokunmaz." />
                    )}
                  </Label>
                  <div className="relative">
                    <Input
                      id="asgari_iscilik_orani"
                      name="asgari_iscilik_orani"
                      type="text"
                      inputMode="decimal"
                      placeholder="Örn: 9,75"
                      value={asgariOranStr}
                      onChange={(e) => { hatayiTemizle("asgari_iscilik_orani"); setAsgariOranStr(e.target.value); }}
                      onBlur={() => {
                        const n = parseOranInput(asgariOranStr);
                        if (n == null) { setAsgariOranStr(""); return; }
                        if (n > ORAN_UST_SINIR) {
                          toast.error(`Asgari işçilik oranı %${ORAN_UST_SINIR}'den büyük olamaz.`);
                          setAsgariOranStr(formatOranInput(ORAN_UST_SINIR));
                          return;
                        }
                        setAsgariOranStr(formatOranInput(n));
                      }}
                      disabled={loading}
                      className={hataCls("asgari_iscilik_orani")}
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">%</span>
                  </div>
                  {/* NETSİM BAŞKA BİR ORAN SÖYLÜYOR. Sessiz kalınsa iki sistem farklı
                      rakamla çalışır ve kimse fark etmez; fark burada yazılı durur. */}
                  {isEdit && santiye?.netsim_asgari_iscilik_orani != null
                    && asgariOran != null
                    && !netsimKaynakli(asgariOran, santiye.netsim_asgari_iscilik_orani) && (
                    <p className="text-[10px] text-amber-700">
                      ⚠️ Netsim&apos;deki iş kartında bu oran %{santiye.netsim_asgari_iscilik_orani} yazıyor.
                      Buradaki değer elle girildiği için senkron ona dokunmuyor.
                    </p>
                  )}
                  <p className="text-[10px] text-gray-400">
                    SGK prim hesabının çarpanı: (sözleşme bedeli + ek sözleşme + fiyat farkı) × oran / 100.
                    Netsim&apos;in iş kartında varsa otomatik gelir. İşçilik Durum Raporu bu değeri gösterir —
                    orada artık girilmez, değişiklik buradan yapılır.
                  </p>
                </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Sekme 3: Kabul */}
        <TabsContent value="kabul">
          <Card>
            <CardContent className="pt-6 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="tasfiye_tarihi">Tasfiye Tarihi</Label>
                  <Input id="tasfiye_tarihi" name="tasfiye_tarihi" type="date" value={formData.tasfiye_tarihi ?? ""} onChange={handleChange} disabled={loading} />
                  <p className="text-xs text-gray-400">Tasfiye edildiyse tarihi girin.</p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="devir_tarihi">Devir Tarihi</Label>
                  <Input id="devir_tarihi" name="devir_tarihi" type="date" value={formData.devir_tarihi ?? ""} onChange={handleChange} disabled={loading} />
                  <p className="text-xs text-gray-400">Devir edildiyse tarihi girin.</p>
                </div>
              </div>

              <hr className="my-2" />

              <div className="space-y-2">
                <Label htmlFor="ekap_belge_no">Ekap Belge No</Label>
                <Input id="ekap_belge_no" name="ekap_belge_no" placeholder="Ekap belge numarası" value={formData.ekap_belge_no ?? ""} onChange={handleChange} disabled={loading} />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-3">
                  <div className="space-y-2">
                    <Label htmlFor="gecici_kabul_itibar_tarihi">Geçici Kabul İtibar Tarihi</Label>
                    <Input id="gecici_kabul_itibar_tarihi" name="gecici_kabul_itibar_tarihi" type="date" value={formData.gecici_kabul_itibar_tarihi ?? ""} onChange={handleChange} disabled={loading} className={hataCls("gecici_kabul_itibar_tarihi")} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="gecici_kabul_tarihi">Geçici Kabul Onay Tarihi</Label>
                    <div className="flex items-center gap-3">
                      <div className="flex-1 min-w-0">
                        <Input id="gecici_kabul_tarihi" name="gecici_kabul_tarihi" type="date" value={onayTarihiYok ? "" : (formData.gecici_kabul_tarihi ?? "")} onChange={handleChange} disabled={loading || onayTarihiYok} className={hataCls("gecici_kabul_tarihi")} />
                      </div>
                      <label className="flex items-center gap-2 text-xs text-gray-600 cursor-pointer shrink-0 whitespace-nowrap">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-[#1E3A5F]"
                          checked={onayTarihiYok}
                          onChange={(e) => {
                            setOnayTarihiYok(e.target.checked);
                            if (e.target.checked) setFormData((p) => ({ ...p, gecici_kabul_tarihi: null }));
                            setHataliAlanlar([]);
                          }}
                          disabled={loading}
                        />
                        Onay tarihi yok
                      </label>
                    </div>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label className="flex flex-wrap items-center gap-2">
                    Geçici Kabul Belgesi (PDF) {geciciKabulTarihDegisti && <span className="text-red-500">*</span>}
                    <BelgeDurumu alan="gecici_kabul_url" />
                  </Label>
                  <div className={`flex items-center gap-2 flex-wrap rounded-md${hataCls("gecici_kabul_pdf")}`}>
                    <label className="flex items-center gap-2 px-4 py-2 bg-[#1E3A5F] text-white rounded-md cursor-pointer hover:bg-[#2a4f7a] transition-colors text-sm w-fit">
                      <Upload size={16} />
                      {geciciKabulFile ? geciciKabulFile.name : "PDF Yükle"}
                      <input type="file" accept=".pdf" className="hidden" onChange={(e) => { const f = e.target.files?.[0] ?? null; setGeciciKabulFile(f); void secileniOku("gecici_kabul_url", f); }} disabled={loading} />
                    </label>
                    {formData.gecici_kabul_url && !geciciKabulFile && (
                      <>
                        <a href={dosyaUrl(formData.gecici_kabul_url)} target="_blank" rel="noopener noreferrer"
                          className="text-xs text-green-700 underline hover:text-green-800">
                          Mevcut PDF
                        </a>
                        <button type="button" onClick={() => pdfSil("gecici_kabul_url")}
                          disabled={loading}
                          className="text-red-500 hover:text-red-700 p-1 rounded hover:bg-red-50"
                          title="Yüklenmiş PDF'i sil">
                          <Trash2 size={14} />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="kesin_kabul_tarihi">Kesin Kabul Tarihi</Label>
                  <Input id="kesin_kabul_tarihi" name="kesin_kabul_tarihi" type="date" value={formData.kesin_kabul_tarihi ?? ""} onChange={handleChange} disabled={loading} />
                </div>
                <div className="space-y-2">
                  <Label className="flex flex-wrap items-center gap-2">
                    Kesin Kabul Belgesi (PDF) {kesinKabulTarihDegisti && <span className="text-red-500">*</span>}
                    <BelgeDurumu alan="kesin_kabul_url" />
                  </Label>
                  <div className={`flex items-center gap-2 flex-wrap rounded-md${hataCls("kesin_kabul_pdf")}`}>
                    <label className="flex items-center gap-2 px-4 py-2 bg-[#1E3A5F] text-white rounded-md cursor-pointer hover:bg-[#2a4f7a] transition-colors text-sm w-fit">
                      <Upload size={16} />
                      {kesinKabulFile ? kesinKabulFile.name : "PDF Yükle"}
                      <input type="file" accept=".pdf" className="hidden" onChange={(e) => { const f = e.target.files?.[0] ?? null; setKesinKabulFile(f); void secileniOku("kesin_kabul_url", f); }} disabled={loading} />
                    </label>
                    {formData.kesin_kabul_url && !kesinKabulFile && (
                      <>
                        <a href={dosyaUrl(formData.kesin_kabul_url)} target="_blank" rel="noopener noreferrer"
                          className="text-xs text-green-700 underline hover:text-green-800">
                          Mevcut PDF
                        </a>
                        <button type="button" onClick={() => pdfSil("kesin_kabul_url")}
                          disabled={loading}
                          className="text-red-500 hover:text-red-700 p-1 rounded hover:bg-red-50"
                          title="Yüklenmiş PDF'i sil">
                          <Trash2 size={14} />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <Label className="flex flex-wrap items-center gap-2">
                  İş Deneyim Belgesi (PDF)
                  <BelgeDurumu alan="is_deneyim_url" />
                </Label>
                <div className="flex items-center gap-2 flex-wrap">
                  <label className="flex items-center gap-2 px-4 py-2 bg-[#1E3A5F] text-white rounded-md cursor-pointer hover:bg-[#2a4f7a] transition-colors text-sm w-fit">
                    <Upload size={16} />
                    {isDeneyimFile ? isDeneyimFile.name : "PDF Yükle"}
                    <input type="file" accept=".pdf" className="hidden" onChange={(e) => { const f = e.target.files?.[0] ?? null; setIsDeneyimFile(f); void secileniOku("is_deneyim_url", f); }} disabled={loading} />
                  </label>
                  {formData.is_deneyim_url && !isDeneyimFile && (
                    <>
                      <a href={dosyaUrl(formData.is_deneyim_url)} target="_blank" rel="noopener noreferrer"
                        className="text-xs text-green-700 underline hover:text-green-800">
                        Mevcut PDF
                      </a>
                      <button type="button" onClick={() => pdfSil("is_deneyim_url")}
                        disabled={loading}
                        className="text-red-500 hover:text-red-700 p-1 rounded hover:bg-red-50"
                        title="Yüklenmiş PDF'i sil">
                        <Trash2 size={14} />
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* İş Grubu Dağılımı — 3 kademeli seçim */}
              {isGrupAnaList.length > 0 && (
                <div className="space-y-3 p-4 bg-gray-50 rounded-lg border mt-4">
                  <div className="flex items-center justify-between">
                    <Label className="font-semibold text-[#1E3A5F]">İş Grubu Dağılımı</Label>
                    <Button type="button" size="sm" variant="outline" onClick={() => setIsGrupDagilimi((prev) => [...prev, { ana: "", alt: "", detay: "", tutar: "" }])} disabled={loading || tutarKilitli}>
                      <Plus size={14} className="mr-1" /> İş Grubu Ekle
                    </Button>
                  </div>
                  <p className="text-[10px] text-gray-500">
                    {tutarKilitli
                      ? "Geçici kabulü yapılmış işin dağılımı kilitlidir."
                      : "Sözleşme fiyatlarıyla gerçekleşen tutarın iş gruplarına dağılımını girin. Toplamları gerçekleşen tutara eşit olmalıdır."}
                  </p>
                  {isGrupDagilimi.map((d, i) => {
                    const isDigerGrup = d.ana.startsWith("DGR-");
                    const filtreliAlt = isDigerGrup ? [] : isGrupAltList.filter((a) => a.kisa_ad === d.ana);
                    const romMatch = d.alt.match(/^([IVXLCDM]+)\./);
                    const detayKey = romMatch ? `${d.ana}-${romMatch[1]}` : "";
                    const filtreliDetay = isDigerGrup ? [] : isGrupDetayList.filter((dt) => dt.kisa_ad === detayKey);
                    return (
                      <div key={i} className="border rounded-lg p-3 bg-white space-y-2">
                        <div className="grid grid-cols-1 md:grid-cols-[1fr_1fr_1fr_40px] gap-2 items-end">
                          {/* Ana Grup */}
                          <div className="space-y-1">
                            <Label className="text-[10px] text-gray-500">Ana Grup</Label>
                            <select
                              value={d.ana}
                              onChange={(e) => setIsGrupDagilimi((prev) => prev.map((x, j) => j === i ? { ...x, ana: e.target.value, alt: "", detay: "" } : x))}
                              disabled={loading || tutarKilitli}
                              className={selectClass + " text-xs disabled:opacity-60 disabled:cursor-not-allowed"}
                            >
                              <option value="">Seçiniz</option>
                              {isGrupAnaList.map((a) => (
                                <option key={a.id} value={a.kisa_ad ?? ""}>({a.kisa_ad}) {a.deger}</option>
                              ))}
                              {isGrupDigerList.length > 0 && (
                                <optgroup label="Diğer">
                                  {isGrupDigerList.map((d) => (
                                    <option key={d.id} value={`DGR-${d.deger}`}>{d.deger}</option>
                                  ))}
                                </optgroup>
                              )}
                            </select>
                          </div>
                          {/* Alt Grup — Diğer gruplarda gizli */}
                          {!isDigerGrup && (
                            <div className="space-y-1">
                              <Label className="text-[10px] text-gray-500">Alt Grup</Label>
                              <select
                                value={d.alt}
                                onChange={(e) => setIsGrupDagilimi((prev) => prev.map((x, j) => j === i ? { ...x, alt: e.target.value, detay: "" } : x))}
                                disabled={loading || !d.ana || tutarKilitli}
                                className={selectClass + " text-xs disabled:opacity-60 disabled:cursor-not-allowed"}
                              >
                                <option value="">Seçiniz</option>
                                {filtreliAlt.map((a) => (
                                  <option key={a.id} value={a.deger}>{a.deger}</option>
                                ))}
                              </select>
                            </div>
                          )}
                          {/* Detay — Diğer gruplarda gizli */}
                          {!isDigerGrup && (
                            <div className="space-y-1">
                              <Label className="text-[10px] text-gray-500">Detay</Label>
                              <select
                                value={d.detay}
                                onChange={(e) => setIsGrupDagilimi((prev) => prev.map((x, j) => j === i ? { ...x, detay: e.target.value } : x))}
                                disabled={loading || !d.alt || filtreliDetay.length === 0 || tutarKilitli}
                                className={selectClass + " text-xs disabled:opacity-60 disabled:cursor-not-allowed"}
                              >
                                <option value="">{filtreliDetay.length === 0 ? "Detay yok" : "Seçiniz"}</option>
                                {filtreliDetay.map((dt) => (
                                  <option key={dt.id} value={dt.deger}>{dt.deger}</option>
                                ))}
                              </select>
                            </div>
                          )}
                          {/* Sil */}
                          <Button type="button" variant="ghost" size="sm" className="text-red-500"
                            onClick={() => setIsGrupDagilimi((prev) => prev.filter((_, j) => j !== i))} disabled={loading || tutarKilitli}>
                            <Trash2 size={14} />
                          </Button>
                        </div>
                        {/* Tutar */}
                        <div className="space-y-1 max-w-[200px]">
                          <Label className="text-[10px] text-gray-500">Tutar (TL)</Label>
                          <Input
                            type="text"
                            inputMode="decimal"
                            value={d.tutar}
                            onChange={(e) => setIsGrupDagilimi((prev) => prev.map((x, j) => j === i ? { ...x, tutar: e.target.value } : x))}
                            placeholder="0,00"
                            disabled={loading || tutarKilitli}
                            title={tutarKilitli ? "Geçici kabul yapıldı — kilitli" : undefined}
                          />
                        </div>
                      </div>
                    );
                  })}
                  {isGrupDagilimi.length > 0 && (() => {
                    const toplam = isGrupDagilimi.reduce((acc, d) => {
                      const v = parseFloat((d.tutar || "0").replace(/\./g, "").replace(",", "."));
                      return acc + (isNaN(v) ? 0 : v);
                    }, 0);
                    const gerceklesen = formData.sozlesme_fiyatlariyla_gerceklesen ?? 0;
                    const esit = Math.abs(toplam - gerceklesen) < 0.01;
                    return (
                      <div className={`text-xs p-2 rounded ${esit ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>
                        Toplam: {toplam.toLocaleString("tr-TR", { minimumFractionDigits: 2 })} TL
                        {" / "}Gerçekleşen: {gerceklesen.toLocaleString("tr-TR", { minimumFractionDigits: 2 })} TL
                        {esit ? " ✓" : " — Tutarlar eşit değil!"}
                      </div>
                    );
                  })()}
                  {isGrupDagilimi.length === 0 && (
                    <p className="text-xs text-gray-400">Henüz iş grubu dağılımı eklenmemiş.</p>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Sekme 4: Depo */}
        <TabsContent value="depo">
          <Card>
            <CardContent className="pt-6 space-y-4">
              <div className="flex items-center gap-3">
                <Switch checked={depoVar} onCheckedChange={setDepoVar} disabled={loading} />
                <Label>Bu şantiyede yakıt deposu var</Label>
              </div>
              {depoVar && (
                <div className="space-y-2 max-w-sm">
                  <Label htmlFor="depo_kapasitesi">Depo Kapasitesi (Litre)</Label>
                  <Input id="depo_kapasitesi" name="depo_kapasitesi" type="text" inputMode="numeric" placeholder="Örn: 5000" value={formData.depo_kapasitesi ?? ""} onChange={handleChange} disabled={loading} />
                </div>
              )}
              <p className="text-sm text-gray-400">Depo eklediğinizde, Yakıt modülünde bu şantiye otomatik olarak görünecektir.</p>
            </CardContent>
          </Card>
        </TabsContent>

        {isEdit && (
          <TabsContent value="gecmis">
            <Card>
              <CardContent className="pt-6">
                <KayitGecmisi tablo="santiyeler" kayitId={santiye?.id} olusturma={santiye?.created_at} />
              </CardContent>
            </Card>
          </TabsContent>
        )}
      </Tabs>

      {/* Buton çubuğu ALTA YAPIŞIK (sticky) → uzun formda kaydırırken Kaydet/İptal ekranın altında görünür kalır,
          içeriği örtmez (akışta son öğe). Yatay taşma select düzeltmesiyle giderildiği için sağ kenardan da kaçmaz. */}
      {/* Butonlar mobilde ALT ALTA (flex-col-reverse → Kaydet üstte, İptal altta), her biri tam genişlik → uzun
          form yatay taşısa bile butonlar sola dayalı ve GÖRÜNÜR kalır. Masaüstünde yan yana, sağa dayalı. */}
      <BelgeFarkDialog
        acik={farkAcik}
        satirlar={farkListesi}
        belgeAdi={farkBelgeAdi}
        onUygula={farklariUygula}
        onKapat={farkPenceresiniKapat}
        onVazgec={belgedenVazgec}
      />

      <div className={`sticky bottom-0 z-20 mt-6 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 sm:gap-3 border-t bg-white py-3 ${ALT_SERIT_DOLGU_KAPAT}`}>
        {isEdit && ySil && (
          <Button type="button" variant="outline"
            className="w-full sm:w-auto sm:mr-auto border-red-300 text-red-600 hover:bg-red-50 hover:text-red-700"
            onClick={handleSil} disabled={loading}>
            <Trash2 size={16} className="mr-1" /> Sil
          </Button>
        )}
        <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={() => onCancel ? onCancel() : router.push("/dashboard/yonetim/santiyeler")} disabled={loading || belgeOkunuyor}>
          <X size={16} className="mr-1" /> İptal
        </Button>
        {/* Belge okunurken kaydetmek yasak: karşılaştırma gelmeden kaydedilirse kullanıcı
            soruyu hiç görmeden belgeyi yüklemiş oluyor. */}
        <Button type="submit" className="w-full sm:w-auto bg-[#F97316] hover:bg-[#ea580c] text-white" disabled={loading || belgeOkunuyor}>
          {belgeOkunuyor
            ? <><Loader2 size={16} className="mr-1 animate-spin" /> Belge okunuyor…</>
            : <><Save size={16} className="mr-1" /> {loading ? "Kaydediliyor..." : "Kaydet"}</>}
        </Button>
      </div>

      {/* Geçici Kabul Prim Onay Dialogu — eksik prim varsa kullanıcıya sorulur */}
      <Dialog
        open={!!primOnayDialog}
        onOpenChange={(o) => {
          if (!o && primOnayDialog) {
            // Dış tıklama / ESC → "hayır" (iptal) say
            primOnayDialog.resolve("hayir");
            setPrimOnayDialog(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Geçici Kabul Onayı — Eksik Prim Uyarısı</DialogTitle></DialogHeader>
          {primOnayDialog && (() => {
            const fmt = (n: number) => n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            return (
              <div className="space-y-4 py-2">
                <div className="bg-amber-50 border-2 border-amber-300 rounded p-3">
                  <p className="text-sm text-amber-900 leading-relaxed">
                    Asgari işçilik tutarı olan{" "}
                    <span className="font-mono font-bold">
                      {fmt(primOnayDialog.yatmasiGereken)} − {fmt(primOnayDialog.yatan)} − {fmt(primOnayDialog.bordro)} ={" "}
                      <span className="text-red-600">{fmt(primOnayDialog.sonuc)} TL</span>
                    </span>
                    {" "}<strong>yatırılmamıştır</strong>, buna rağmen geçici kabul tarihini onaylıyor musunuz?
                  </p>
                </div>
                <div className="text-[11px] text-gray-500 leading-relaxed border-l-2 border-blue-300 pl-2">
                  <strong>Yatması Gereken</strong>: (sözleşme bedeli + keşif artışı + fiyat farkı + tahmini fiyat farkı) × işçilik oranı / 100<br />
                  <strong>Yatan</strong>: işçilik takibinde girilen yatan prim<br />
                  <strong>Bordro Tahmini</strong>: en son veri girilen aydan sonra ki ayların manuel + atama günleri × günlük ücret
                </div>
                <div className="flex gap-2 justify-end pt-2 border-t flex-wrap">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => { primOnayDialog.resolve("hayir"); setPrimOnayDialog(null); }}
                  >
                    Hayır (İptal)
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="bg-amber-600 hover:bg-amber-700 text-white"
                    onClick={() => { primOnayDialog.resolve("evet"); setPrimOnayDialog(null); }}
                  >
                    Evet (Yine de Onayla)
                  </Button>
                </div>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Kullanıcı Atama Dialogu — yeni iş eklendikten sonra açılır */}
      <Dialog
        open={kullaniciDialogAcik}
        onOpenChange={(o) => {
          // Dialog dışına tıklayarak kapatma — atama yapmadan çık
          if (!o) {
            setKullaniciDialogAcik(false);
            window.location.href = "/dashboard/yonetim/santiyeler";
          }
        }}
      >
        <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Kullanıcı Atama — Yeni İş</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <p className="text-xs text-gray-600">
              Bu işi hangi <strong>şantiye yöneticisi</strong> ve <strong>kısıtlı kullanıcı</strong>lara atamak istiyorsunuz?
              Seçilen kullanıcılar bu işi sayfalarında görüp işlem yapabilir.
              Atama yapmadan da geçebilirsiniz, sonradan kullanıcı düzenleme ekranından atayabilirsiniz.
            </p>

            {kullaniciListesi.length === 0 ? (
              <p className="text-sm text-gray-500 italic text-center py-4">
                Atanacak kullanıcı yok.
              </p>
            ) : (
              <>
                {/* Tümünü Seç */}
                <div className="flex items-center justify-between border-b pb-2 sticky top-0 bg-white z-10">
                  <div className="text-xs font-semibold">
                    Kullanıcılar ({kullaniciListesi.length})
                    {seciliKullaniciIds.size > 0 && (
                      <span className="ml-2 text-blue-600">· {seciliKullaniciIds.size} seçili</span>
                    )}
                  </div>
                  <div className="flex gap-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => setSeciliKullaniciIds(new Set(kullaniciListesi.map((k) => k.id)))}
                    >
                      Tümünü Seç
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => setSeciliKullaniciIds(new Set())}
                    >
                      Temizle
                    </Button>
                  </div>
                </div>

                {/* Liste — rol bazlı gruplandı */}
                <ul className="space-y-1">
                  {kullaniciListesi
                    .slice()
                    .sort((a, b) => {
                      // Şantiye admin önde, kısıtlı arkada; aynı rol içinde isim sırası
                      if (a.rol !== b.rol) return a.rol === "santiye_admin" ? -1 : 1;
                      return a.ad_soyad.localeCompare(b.ad_soyad, "tr");
                    })
                    .map((k) => {
                      const sec = seciliKullaniciIds.has(k.id);
                      const rolEtiket = k.rol === "santiye_admin" ? "Şantiye Yöneticisi" : "Kısıtlı";
                      const rolRenk = k.rol === "santiye_admin" ? "bg-blue-100 text-blue-700" : "bg-gray-100 text-gray-700";
                      return (
                        <li
                          key={k.id}
                          onClick={() => {
                            setSeciliKullaniciIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(k.id)) next.delete(k.id);
                              else next.add(k.id);
                              return next;
                            });
                          }}
                          className={`border rounded px-3 py-2 cursor-pointer transition-colors ${sec ? "bg-blue-50 border-blue-300" : "hover:bg-gray-50"}`}
                        >
                          <div className="flex items-start gap-2">
                            <input
                              type="checkbox"
                              checked={sec}
                              readOnly
                              className="mt-1 w-4 h-4 cursor-pointer accent-blue-600"
                            />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-sm font-semibold text-[#1E3A5F] truncate">{k.ad_soyad}</span>
                                <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold ${rolRenk}`}>
                                  {rolEtiket}
                                </span>
                              </div>
                              <div className="text-[10px] text-gray-500 truncate">
                                {k.kullanici_adi}
                                {k.santiye_ids && k.santiye_ids.length > 0 && (
                                  <> · {k.santiye_ids.length} işe atanmış</>
                                )}
                              </div>
                              {/* Otomatik seçildiyse NEDEN seçildiği yazsın; kullanıcı
                                  isterse işareti kaldırabilir. */}
                              {tamKapsamliIds.has(k.id) && (
                                <div className="text-[10px] font-semibold text-emerald-700">
                                  Bütün aktif işlerde var — yeni iş de otomatik seçildi
                                </div>
                              )}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                </ul>
              </>
            )}

            <div className={`flex flex-wrap gap-2 justify-end pt-3 border-t sticky bottom-0 bg-white ${ALT_SERIT_DOLGU_KAPAT}`}>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setKullaniciDialogAcik(false);
                  window.location.href = "/dashboard/yonetim/santiyeler";
                }}
                disabled={kullaniciAtamaYukleniyor}
              >
                Atama Yapma (Geç)
              </Button>
              <Button
                type="button"
                size="sm"
                className="bg-emerald-600 hover:bg-emerald-700 text-white"
                onClick={kullaniciAtamasiKaydet}
                disabled={kullaniciAtamaYukleniyor}
              >
                {kullaniciAtamaYukleniyor
                  ? "Kaydediliyor..."
                  : seciliKullaniciIds.size > 0
                  ? `Ata (${seciliKullaniciIds.size})`
                  : "Hiçbirine Atama"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </form>
  );
}
