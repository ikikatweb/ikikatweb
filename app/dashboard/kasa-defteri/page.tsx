// Kasa Defteri — personel harcama takibi
// Nakit gelir/gider bakiyeyi etkiler, kart harcamaları sadece kayıt olarak görünür
"use client";

import { useEffect, useState, useCallback, useMemo, useRef, Suspense } from "react";
import { getKullaniciAdMap, getKullaniciListesi } from "@/lib/supabase/queries/kullanici-adlari";
import { useSearchParams, useRouter } from "next/navigation";
// Artık personel yerine kullanıcılar gösteriliyor
import { getSantiyelerBasic, getSantiyelerAll } from "@/lib/supabase/queries/santiyeler";
import SantiyeSelect from "@/components/shared/santiye-select";
import { getDegerler } from "@/lib/supabase/queries/tanimlamalar";
import {
  getKasaHareketleri,
  insertKasaHareketi,
  updateKasaHareketi,
  deleteKasaHareketi,
  uploadSlip,
  getKasaHareketLimit,
} from "@/lib/supabase/queries/kasa";
import { aracBakimGuncelleByKasa, aracBakimVarByKasa, getAracBakimlariByArac, getOdenmemisAracBakimlar, aracBakimOdemeIsaretle } from "@/lib/supabase/queries/arac-bakim";
import { getOzMalAraclarKisa } from "@/lib/supabase/queries/araclar";
import { bakimEslesmeleri, eslesmeOzeti, ESLESME_ESIK } from "@/lib/arac/bakim-eslestir";
import BakimDetayGovde, { BakimDetayBaslik } from "@/components/shared/bakim-detay-govde";

/** Hata nesnesinden okunabilir mesaj — ekranda "bir şeyler ters gitti" yazmamak için. */
function hataMetni(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === "object" && "message" in err) return String((err as { message: unknown }).message);
  return String(err);
}
import type { AracBakimWithArac, AracBakimTipi } from "@/lib/supabase/types";
import { getGoruntulemeLimit, ngunOnce } from "@/lib/supabase/queries/goruntuleme-limit";
import { useAuth, useOturumFiltresi, useUzunBasma } from "@/hooks";
import { SagTikMenu, SagTikMaddesi } from "@/components/shared/sag-tik-menu";
import type { KasaHareketi } from "@/lib/supabase/types";
type KasaKullanici = { id: string; ad_soyad: string; aktif?: boolean };
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, sadeceDugmeyleKapan,
} from "@/components/ui/dialog";
import BelgeGoruntule from "@/components/shared/belge-goruntule";
import {
  Wallet, FileDown, FileSpreadsheet, Plus, Trash2, Search, Pencil,
  ArrowUpCircle, ArrowDownCircle, CreditCard, Banknote, ImageIcon,
} from "lucide-react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";
import toast from "react-hot-toast";
import { toastSuresi } from "@/lib/utils/toast-sure";
import { tarihIzinliMi } from "@/lib/utils/tarih-izin";
import { formatParaInput, parseParaInput } from "@/lib/utils/para-format";
import { filtreliSantiyeler, otomatikSantiyeId } from "@/lib/utils/santiye-filtre";
import { trAramaNormalize } from "@/lib/utils/isim";
import { dosyaUrl } from "@/lib/utils/dosya-url";
import { yerelBugun, yerelTarih } from "@/lib/utils/tarih";

type SantiyeBasic = { id: string; is_adi: string; durum: string; gecici_kabul_tarihi?: string | null; kesin_kabul_tarihi?: string | null; tasfiye_tarihi?: string | null; devir_tarihi?: string | null };
const selectClass = "h-9 rounded-lg border border-input bg-white px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/50";
/* ZORUNLU ALAN — başlığındaki yıldız gözden kaçıyordu, kutunun kendisi pembe.
   Boş bırakılan alan Kaydet'te hata veriyor; hangisi olduğu formu okumadan
   görünsün. Dolu/boş ayrımı YAPILMAZ: renk "bu alan zorunlu" demek, "bunu
   unuttun" değil — doldurunca kaybolsa işaret de kaybolurdu. */
const zorunluClass = "h-9 rounded-lg border border-pink-300 bg-pink-50 px-3 text-sm outline-none focus:border-pink-400 focus:ring-2 focus:ring-pink-200";
const zorunluAlanClass = "rounded-lg border border-pink-300 bg-pink-50 px-3 py-2 text-sm outline-none focus:border-pink-400 focus:ring-2 focus:ring-pink-200";

const AY_ADLARI = ["Ocak","Şubat","Mart","Nisan","Mayıs","Haziran","Temmuz","Ağustos","Eylül","Ekim","Kasım","Aralık"];

function otomatikGelirAciklama(tarih: string): string {
  const d = new Date(tarih + "T00:00:00");
  const ay = AY_ADLARI[d.getMonth()] ?? "";
  return `${ay} Ayı Şantiye Harcaması İçin Verilen`;
}

function formatSayi(n: number, digits = 2): string {
  return n.toLocaleString("tr-TR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
function formatTL(n: number): string { return formatSayi(n) + " TL"; }
function tr(s: string): string {
  return s.replace(/ğ/g,"g").replace(/Ğ/g,"G").replace(/ü/g,"u").replace(/Ü/g,"U")
    .replace(/ş/g,"s").replace(/Ş/g,"S").replace(/ö/g,"o").replace(/Ö/g,"O")
    .replace(/ç/g,"c").replace(/Ç/g,"C").replace(/ı/g,"i").replace(/İ/g,"I").replace(/—/g,"-");
}

export default function KasamuDefPage() {
  return <Suspense fallback={<div className="text-center py-16 text-gray-500">Yükleniyor...</div>}>
    <KasaDefContentWithKey />
  </Suspense>;
}

// "personel" URL parametresine göre key — Dashboard'dan farklı kullanıcılara üst üste
// tıklandığında Next.js Router Cache aynı component instance'ı yeniden kullansa da
// key değişikliği React'i remount etmeye zorlar. Diğer filtre değişiklikleri URL'i
// değiştirmez, bu yüzden state kaybolmaz (sadece personel için remount olur).
function KasaDefContentWithKey() {
  const searchParams = useSearchParams();
  const personel = searchParams.get("personel") ?? "_yok_";
  return <KasaDefContent key={`p-${personel}`} />;
}

function KasaDefContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { kullanici, isYonetici, isShantiyeAdmin, sadeceKendiKayitlari, hasPermission } = useAuth();
  // Yetkiler — yönetici tam yetkili; diğerleri için izin matrisinden gelir
  const yEkle = hasPermission("kasa-defteri", "ekle");
  const yDuzenle = hasPermission("kasa-defteri", "duzenle");
  const ySil = hasPermission("kasa-defteri", "sil");

  const [loading, setLoading] = useState(true);
  const [personeller, setPersoneller] = useState<KasaKullanici[]>([]);
  const [santiyeler, setSantiyeler] = useState<SantiyeBasic[]>([]);
  const [kategoriler, setKategoriler] = useState<string[]>([]);
  const [hareketler, setHareketler] = useState<KasaHareketi[]>([]);
  const [kullaniciMap, setKullaniciMap] = useState<Map<string, string>>(new Map());
  // Kasa hareket üst limitleri — tanımlamalardan gelir (nakit ve kart ayrı)
  const [kasaUstLimitNakit, setKasaUstLimitNakit] = useState<number>(0);
  const [kasaUstLimitKart, setKasaUstLimitKart] = useState<number>(0);
  // Kısıtlı kullanıcılar için görüntüleme gün limiti (tanımlamalardan)
  const [kasaGoruntulemeGun, setKasaGoruntulemeGun] = useState<number>(30);

  // Filtreler
  const bugun = new Date();
  // Filtreler oturum-içi (F5'te korunur, sayfadan çıkınca sıfırlanır). filtrePersonel HARİÇ — o
  // deep-link/key-remount mekanizmasıyla URL'den init olur (aşağıda), sessionStorage'a alınmaz.
  const [filtreSantiye, setFiltreSantiye] = useOturumFiltresi("kasa-defteri:santiye", "");
  // filtrePersonel — useState ile URL'den init. Dashboard'dan farklı kişilere
  // tıklandığında: KasaDefContentWithKey wrapper key remount yapar, useState
  // tekrar URL'den init olur, doğru kişi gelir. Dropdown değişimi sadece state'i
  // günceller (URL'i değiştirmez) → diğer filtreler kaybolmaz.
  const [filtrePersonel, setFiltrePersonel] = useState(() => searchParams.get("personel") ?? "");
  // Varsayılan ödeme filtresi:
  //  - Yönetici: "nakit" (çoğunlukla nakit takibi yapar, isterse Kart/Tümü seçer)
  //  - Kısıtlı kullanıcı: "" (Tümü) — kendi tüm hareketlerini hem nakit hem kart görsün
  const [filtreOdeme, setFiltreOdeme] = useOturumFiltresi<"" | "nakit" | "kart">("kasa-defteri:odeme", isYonetici ? "nakit" : "");
  const [filtreBaslangic, setFiltreBaslangic] = useOturumFiltresi("kasa-defteri:bas", `${bugun.getFullYear()}-${String(bugun.getMonth() + 1).padStart(2, "0")}-01`);
  const [filtreBitis, setFiltreBitis] = useOturumFiltresi("kasa-defteri:bit", `${bugun.getFullYear()}-${String(bugun.getMonth() + 1).padStart(2, "0")}-${String(new Date(bugun.getFullYear(), bugun.getMonth() + 1, 0).getDate()).padStart(2, "0")}`);
  const [arama, setArama] = useOturumFiltresi("kasa-defteri:arama", "");

  // Dialog
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [dPersonel, setDPersonel] = useState("");
  const [dSantiye, setDSantiye] = useState("");
  const [dTarih, setDTarih] = useState("");
  const [dTip, setDTip] = useState<"gelir" | "gider">("gider");
  const [dOdeme, setDOdeme] = useState<"nakit" | "kart">("nakit");
  const [dKategori, setDKategori] = useState("");
  // ARAÇ BAKIM KATEGORİLİ GİDER — aynı bakım iki kez girilmesin (lib/arac/bakim-eslestir).
  // Araç ve sayaç burada sorulur: o araçta aynı sayaçta kayıt varsa ikinci bir bakım
  // kaydı açılmadan ödeme mevcut kayda işlenir.
  const [bakimAraclar, setBakimAraclar] = useState<{
    id: string; plaka: string; marka: string | null; model: string | null;
    cinsi: string | null; durum: string | null;
    sayac_tipi: "km" | "saat" | null; guncel_gosterge: number | null;
  }[]>([]);
  const [dBakimAracId, setDBakimAracId] = useState("");
  const [dBakimKm, setDBakimKm] = useState("");
  // Seçilen araçtaki aynı tipteki kayıtlar — eşleşme bunların içinden aranır.
  const [bakimSecenekleri, setBakimSecenekleri] = useState<AracBakimWithArac[]>([]);
  const [bakimYukleniyor, setBakimYukleniyor] = useState(false);
  // Kayıtlar okunamadıysa sessiz geçilmez: eşleşme kontrolü yapılamadığı ekranda yazar.
  const [bakimListeHata, setBakimListeHata] = useState<string | null>(null);
  const [dBakimKaydiId, setDBakimKaydiId] = useState("");
  // "BU MU EKLEDİĞİNİZ HARCAMA?" — sayaç girilince, yakın kayıt varsa açılan pencere.
  // Satır içi uyarı kayıt açan kişi tarafından görülmeyebiliyor; soru ekrana gelsin.
  const [bakimSoruAcik, setBakimSoruAcik] = useState(false);
  // Hangi araç + sayaç için soruldu — aynı değer için pencere ikinci kez açılmasın.
  const bakimSorulanRef = useRef("");
  // Pencerede "yeni kayıt açılsın" dendi: kaydederken aynı soru bir daha sorulmaz.
  const [bakimYeniOnayli, setBakimYeniOnayli] = useState(false);
  // Pencerede birden çok eşleşme varsa hangisine bakılıyor ("" = en yakın olan).
  const [bakimSoruSecili, setBakimSoruSecili] = useState("");
  const [dTutar, setDTutar] = useState("");
  const [dAciklama, setDAciklama] = useState("");
  const [dSlipFile, setDSlipFile] = useState<File | null>(null);
  const [dialogLoading, setDialogLoading] = useState(false);

  // Silme onayı
  const [silOnay, setSilOnay] = useState<string | null>(null);
  /** SATIR İŞLEMLERİ TELEFONDA MENÜDEN — Düzenle/Sil düğmeleri tablonun en sağındaki
   *  sütunda; telefonda onlara ulaşmak için tabloyu baştan sona sağa kaydırmak
   *  gerekiyordu (28.12.2026, site geneli karar). Sütun 768 px altında çizilmiyor,
   *  satıra basılı tutunca aynı işlemler menüden geliyor. Bilgisayarda düğmeler
   *  yerinde kaldığı için sağ tık BAĞLANMAZ. */
  const [satirMenu, setSatirMenu] = useState<{ h: KasaHareketi; x: number; y: number } | null>(null);
  const uzunBasma = useUzunBasma();

  // Slip görüntüleme
  const [slipGoster, setSlipGoster] = useState<string | null>(null);

  // sessiz=true ise loading iskeleti gösterilmez (tablo DOM'da kalır) — kayıt/güncelleme
  // sonrası kullanılır ki sayfa başa kaymasın, işlem yapılan satırda kalsın.
  const loadAll = useCallback(async (sessiz = false) => {
    if (!sessiz) setLoading(true);
    try {
      const [sData, katData, hData, kResp, limitData, gorLimit] = await Promise.all([
        getSantiyelerAll(),
        getDegerler("kasa_harcama_kategori").catch(() => []),
        getKasaHareketleri().catch(() => []),
        getKullaniciListesi(),
        getKasaHareketLimit().catch(() => null),
        getGoruntulemeLimit().catch(() => null),
      ]);
      const kullaniciListesi = (kResp ?? [])
        .map((k) => ({ id: k.id, ad_soyad: k.ad_soyad, aktif: k.aktif !== false }));
      setPersoneller(kullaniciListesi);
      setSantiyeler((sData as SantiyeBasic[]) ?? []);
      setKategoriler(katData);
      setHareketler(hData);
      setKasaUstLimitNakit(limitData?.ust_sinir_nakit ?? 0);
      setKasaUstLimitKart(limitData?.ust_sinir_kart ?? 0);

      // Otomatik şantiye seçimi
      const otoId = otomatikSantiyeId(sData as SantiyeBasic[], kullanici);
      if (otoId) setFiltreSantiye(otoId);

      // Kullanıcı adları
      const map = await getKullaniciAdMap();
      if (kullanici) map.set(kullanici.id, kullanici.ad_soyad);
      setKullaniciMap(map);
    } catch (err) {
      console.error(err);
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("does not exist") || msg.includes("relation")) {
        toast.error("kasa_hareketi tablosu Supabase'de yok. SQL'i çalıştırmanız gerekiyor.", { duration: toastSuresi() });
      }
    } finally {
      if (!sessiz) setLoading(false);
    }
  }, [kullanici]);

  useEffect(() => { loadAll(); }, [loadAll]);

  // Kategori araç bakım/tamirat/yedek parça mı? (gider + yeni kayıt için)
  const seciliBakimTip = useMemo<AracBakimTipi | null>(() => {
    if (dTip !== "gider") return null;
    const k = trAramaNormalize(dKategori);
    return k.includes("yedek") ? "yedek_parca" : k.includes("tamirat") ? "tamirat" : k.includes("bakim") ? "bakim" : null;
  }, [dKategori, dTip]);

  // ÇİFT KAYIT KONTROLÜ YALNIZ "BAKIM" TİPİNDE. Tamiratta ve yedek parçada aynı gün
  // aynı kilometrede birden çok meşru kalem oluyor (34 GF 3763, 21.05.2026: ön tampon +
  // boya işçiliği + kaporta işçiliği, üçü ayrı fatura); orada eski akış sürer —
  // ödenmemiş kayıt listesi, araç ve sayaç sorulmaz.
  const bakimEslestirmeAcik = seciliBakimTip === "bakim";

  // Bakım kategorisi seçilince öz mal araçlar yüklenir (bir kez).
  useEffect(() => {
    if (!bakimEslestirmeAcik || editId || bakimAraclar.length > 0) return;
    let iptal = false;
    getOzMalAraclarKisa()
      .then((list) => { if (!iptal) setBakimAraclar(list); })
      .catch((e) => { if (!iptal) { setBakimAraclar([]); setBakimListeHata(hataMetni(e)); } });
    return () => { iptal = true; };
  }, [bakimEslestirmeAcik, editId, bakimAraclar.length]);

  // Seçenek listesi: BAKIMDA o aracın kayıtları (ödeme durumuna BAKILMAZ — 60 AAG 486'da
  // ikinci kayda sebep olan eski kayıt zaten "ödendi" işaretliydi, ödenmemişleri
  // listelemek onu hiç göstermiyordu), diğer tiplerde eskisi gibi ödenmemişler.
  useEffect(() => {
    if (!seciliBakimTip || editId) {
      setBakimSecenekleri([]); setDBakimKaydiId(""); setBakimListeHata(null); return;
    }
    if (bakimEslestirmeAcik && !dBakimAracId) {
      setBakimSecenekleri([]); setDBakimKaydiId(""); setBakimListeHata(null); return;
    }
    let iptal = false;
    setBakimYukleniyor(true); setBakimListeHata(null);
    const istek = bakimEslestirmeAcik
      ? getAracBakimlariByArac(dBakimAracId, seciliBakimTip)
      : getOdenmemisAracBakimlar(seciliBakimTip);
    istek
      .then((list) => { if (!iptal) setBakimSecenekleri(list); })
      .catch((e) => {
        if (iptal) return;
        setBakimSecenekleri([]);
        setBakimListeHata(hataMetni(e));
      })
      .finally(() => { if (!iptal) setBakimYukleniyor(false); });
    return () => { iptal = true; };
  }, [seciliBakimTip, bakimEslestirmeAcik, editId, dBakimAracId]);

  /** Seçili aracın sayaç birimi — eşleşme eşiği buna göre (km 500 / saat 20). */
  const bakimSayacTipi = useMemo<"km" | "saat">(() => {
    const a = bakimAraclar.find((x) => x.id === dBakimAracId);
    return (a?.sayac_tipi ?? "km") === "saat" ? "saat" : "km";
  }, [bakimAraclar, dBakimAracId]);

  /** Aynı iş olabilecek kayıtlar — en yakın sayaçlı başta. */
  const bakimEslesen = useMemo(() => {
    if (!bakimEslestirmeAcik || !dBakimAracId) return [];
    const km = dBakimKm.trim() ? parseInt(dBakimKm.replace(/\D/g, ""), 10) : null;
    const tutar = dTutar ? parseParaInput(dTutar) : null;
    return bakimEslesmeleri(bakimSecenekleri, {
      km: km != null && !Number.isNaN(km) ? km : null,
      tutar,
      sayacTipi: bakimSayacTipi,
    });
  }, [bakimEslestirmeAcik, dBakimAracId, dBakimKm, dTutar, bakimSecenekleri, bakimSayacTipi]);

  /** Eşleşme varken kullanıcı yine de "yeni kayıt" diyorsa uyarılır. */
  const bakimEslesenVar = bakimEslesen.length > 0 && !dBakimKaydiId;

  /** Soru penceresinde gösterilen kayıt — seçilmediyse sayacı en yakın olan. */
  const bakimSoruKayit = useMemo(() => {
    if (bakimEslesen.length === 0) return null;
    return (bakimSoruSecili ? bakimEslesen.find((e) => e.kayit.id === bakimSoruSecili) : null)?.kayit
      ?? bakimEslesen[0].kayit;
  }, [bakimEslesen, bakimSoruSecili]);

  /** Seçili aracın plakası — soru penceresinde ve onay metinlerinde kullanılır. */
  const bakimAracPlaka = useMemo(
    () => bakimAraclar.find((a) => a.id === dBakimAracId)?.plaka ?? "",
    [bakimAraclar, dBakimAracId],
  );

  /**
   * SAYAÇ GİRİLİNCE SOR — yakın kayıt varsa pencere açılır.
   *
   * İKİ TETİKLEYİCİ: kutudan çıkınca (blur) VE yazma durunca (yarım saniye).
   * Yalnız blur yetmiyordu — kullanıcı rakamı yazıp kutuda bekliyor ya da doğrudan
   * Kaydet'e gidiyor, pencere hiç görünmeden kayıt açılıyordu. Her tuşta değil:
   * yarım rakamla ("32515") eşleşme zaten çıkmaz, bekleme de onu eler.
   */
  const bakimSorusunuAc = useCallback(() => {
    if (!bakimEslestirmeAcik || !dialogOpen || !dBakimAracId || !dBakimKm.trim()) return;
    if (dBakimKaydiId || bakimYeniOnayli || bakimEslesen.length === 0) return;
    const anahtar = `${dBakimAracId}|${dBakimKm}`;
    if (bakimSorulanRef.current === anahtar) return;
    bakimSorulanRef.current = anahtar;
    setBakimSoruAcik(true);
  }, [bakimEslestirmeAcik, dialogOpen, dBakimAracId, dBakimKm, dBakimKaydiId, bakimYeniOnayli, bakimEslesen.length]);

  useEffect(() => {
    const zaman = setTimeout(bakimSorusunuAc, 500);
    return () => clearTimeout(zaman);
  }, [bakimSorusunuAc]);

  // Auth yüklendiğinde varsayılan ödeme filtresini role göre ayarla
  // (useState ilk render'da çalışır, isYonetici henüz hazır değil olabilir)
  const odemeInitRef = useRef(false);
  useEffect(() => {
    if (!kullanici || odemeInitRef.current) return;
    odemeInitRef.current = true;
    // URL'den ?personel parametresi geldiyse zaten "" olur (notify endpoint), o durumu bozma
    if (!searchParams.get("personel")) {
      setFiltreOdeme(isYonetici ? "nakit" : "");
    }
  }, [kullanici, isYonetici, searchParams]);

  // URL parametresi (?personel=xxx) değiştiğinde ödeme filtresini sıfırla.
  // filtrePersonel zaten URL'den hesaplanıyor (state değil), o yüzden sync gerekmiyor.
  const searchParamsStr = searchParams.toString();
  useEffect(() => {
    if (searchParams.get("personel")) {
      setFiltreOdeme("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParamsStr]);


  // Map'ler
  const personelMap = useMemo(() => {
    const m = new Map<string, KasaKullanici>();
    for (const p of personeller) m.set(p.id, p);
    return m;
  }, [personeller]);
  const santiyeMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of santiyeler) m.set(s.id, s.is_adi);
    return m;
  }, [santiyeler]);

  // Kümülatif bakiye (personel bazlı, sadece nakit)
  const bakiyeMap = useMemo(() => {
    const result = new Map<string, number>();
    const sorted = [...hareketler].sort((a, b) => `${a.tarih}${a.created_at}`.localeCompare(`${b.tarih}${b.created_at}`));
    const cum = new Map<string, number>();
    for (const h of sorted) {
      if (h.odeme_yontemi === "nakit") {
        const prev = cum.get(h.personel_id) ?? 0;
        const yeni = h.tip === "gelir" ? prev + h.tutar : prev - h.tutar;
        cum.set(h.personel_id, yeni);
      }
      result.set(`${h.personel_id}|${h.id}`, cum.get(h.personel_id) ?? 0);
    }
    return result;
  }, [hareketler]);

  // Filtrelenmiş satırlar — şantiye veya personel seçilmeden boş göster
  const filtrelenmis = useMemo(() => {
    // Yönetici/Şantiye Admin: şantiye veya personel seçilmeden veri gösterme
    if ((isYonetici || isShantiyeAdmin) && !filtreSantiye && !filtrePersonel) return [];

    // Şantiye admini: atanmış olmayan şantiyeler hariç
    const izinliSantiyeler = isShantiyeAdmin && kullanici?.santiye_ids
      ? new Set(kullanici.santiye_ids)
      : null;

    const q = trAramaNormalize(arama.trim());
    return hareketler.filter((h) => {
      // Şantiye admini: sadece atandığı şantiyeler
      if (izinliSantiyeler && !izinliSantiyeler.has(h.santiye_id)) return false;
      // Kısıtlı kullanıcı (yalnızca kendi kayıtları)
      if (sadeceKendiKayitlari && kullanici) {
        if (h.personel_id !== kullanici.id) return false;
        // Görüntüleme sınırı — kullanıcının kasa_goruntuleme_gun değerine göre filtrele
        if (!tarihIzinliMi(kullanici, h.tarih, "kasa", "goruntuleme")) return false;
      }
      // Tarih (yönetici + şantiye admini için tarih aralığı uygulanır)
      if ((isYonetici || isShantiyeAdmin) && (h.tarih < filtreBaslangic || h.tarih > filtreBitis)) return false;
      // Şantiye
      if (filtreSantiye && h.santiye_id !== filtreSantiye) return false;
      // Personel
      if (filtrePersonel && h.personel_id !== filtrePersonel) return false;
      // Ödeme
      if (filtreOdeme && h.odeme_yontemi !== filtreOdeme) return false;
      // Arama
      if (q) {
        const text = trAramaNormalize([
          personelMap.get(h.personel_id)?.ad_soyad,
          santiyeMap.get(h.santiye_id),
          h.kategori, h.aciklama,
          String(h.tutar),
          formatSayi(h.tutar),
          h.tarih ? h.tarih.split("-").reverse().join(".") : null,
          h.tip === "gelir" ? "gelir" : "gider",
          h.odeme_yontemi,
          h.created_by ? kullaniciMap.get(h.created_by) : null,
        ].filter(Boolean).join(" "));
        if (!text.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => `${b.tarih}${b.created_at}`.localeCompare(`${a.tarih}${a.created_at}`));
  }, [hareketler, filtreSantiye, filtrePersonel, filtreOdeme, filtreBaslangic, filtreBitis, arama, isYonetici, isShantiyeAdmin, sadeceKendiKayitlari, kullanici, personelMap, santiyeMap, kullaniciMap]);

  // Filtre dropdown'u için — sadece en az bir kasa hareketi girmiş kullanıcılar
  const veriGirenPersoneller = useMemo(() => {
    const ids = new Set<string>();
    // Şantiye admini için sadece izinli şantiyelerdeki hareketlerden topla
    const izinli = isShantiyeAdmin && kullanici?.santiye_ids
      ? new Set(kullanici.santiye_ids)
      : null;
    for (const h of hareketler) {
      if (izinli && !izinli.has(h.santiye_id)) continue;
      if (h.personel_id) ids.add(h.personel_id);
    }
    return personeller
      .filter((p) => ids.has(p.id))
      .slice()
      .sort((a, b) => (a.ad_soyad ?? "").localeCompare(b.ad_soyad ?? "", "tr"));
  }, [hareketler, personeller, isShantiyeAdmin, kullanici]);

  // Özet
  const ozet = useMemo(() => {
    let toplamGelir = 0, toplamGiderNakit = 0, toplamGiderKart = 0;
    for (const h of filtrelenmis) {
      if (h.tip === "gelir") toplamGelir += h.tutar;
      else if (h.odeme_yontemi === "nakit") toplamGiderNakit += h.tutar;
      else toplamGiderKart += h.tutar;
    }
    return { toplamGelir, toplamGiderNakit, toplamGiderKart, nakitBakiye: toplamGelir - toplamGiderNakit };
  }, [filtrelenmis]);

  // Devreden bakiye — dönem başlangıcından önceki nakit hareketlerin toplamı
  const devredenBakiye = useMemo(() => {
    // DEVİR ŞANTİYE İZNİNE GÖRE KIRPILMAZ — ana sayfadaki kasa özetiyle aynı
    // gerekçe: bakiye KİŞİYE aittir, şantiyeye değil; kişi bir şantiyede avans
    // alıp başkasında harcayabiliyor. Eskiden şantiye yöneticisinde devir
    // kendi şantiyeleriyle sınırlanıyordu ve aynı kişi için ekranda iki ayrı
    // rakam çıkıyordu (10.11.2026: Erkan YİĞİT 30.000 / 22.356). Satır satır
    // kümülatif bakiye sütunu zaten bütün hareketlerden hesaplanıyordu; devir
    // de artık onunla aynı temelde.
    // Kullanıcının KENDİ seçtiği şantiye/personel süzgeçleri uygulanmaya devam
    // ediyor — onlar ekranda görünüyor, gizli bir kırpma değil.
    let bakiye = 0;
    for (const h of hareketler) {
      if (h.odeme_yontemi !== "nakit") continue;
      if (h.tarih >= filtreBaslangic) continue;
      // Kısıtlı kullanıcı sadece KENDİ kayıtlarının devir bakiyesini görsün
      if (sadeceKendiKayitlari && kullanici && h.personel_id !== kullanici.id) continue;
      // Şantiye filtresi
      if (filtreSantiye && h.santiye_id !== filtreSantiye) continue;
      // Personel filtresi
      if (filtrePersonel && h.personel_id !== filtrePersonel) continue;
      bakiye += h.tip === "gelir" ? h.tutar : -h.tutar;
    }
    return bakiye;
  }, [hareketler, filtreBaslangic, filtreSantiye, filtrePersonel, sadeceKendiKayitlari, kullanici]);

  // Özet tutarları YALNIZCA şantiye veya kullanıcı seçiliyken gösterilir. "Tümü/Tümü" iken tüm şantiye ve
  // kullanıcıların birikmiş nakiti karışıp anlamsız/yanıltıcı olduğu için tutarlar gizlenir (— gösterilir).
  const ozetTutarGoster = !!(filtreSantiye || filtrePersonel);

  // Dialog açma
  function dialogAc() {
    setEditId(null);
    // Varsayılan kullanıcı seçimi:
    //  - Tam kısıtlı: kendi (zaten zorunlu, değiştiremez)
    //  - Şantiye admini: kendi (default — istediği gibi değiştirebilir)
    //  - Yönetici: filtre seçimi (yoksa boş)
    const varsayilanPersonel = (sadeceKendiKayitlari || isShantiyeAdmin) && kullanici
      ? kullanici.id
      : (filtrePersonel || "");
    setDPersonel(varsayilanPersonel);
    setDSantiye(filtreSantiye || "");
    const bugunStr = yerelBugun();
    setDTarih(bugunStr);
    setDTip("gider"); setDOdeme("nakit");
    setDKategori(""); setDTutar(""); setDAciklama(""); setDSlipFile(null);
    setDBakimKaydiId(""); setDBakimAracId(""); setDBakimKm("");
    setBakimSoruAcik(false); setBakimYeniOnayli(false); setBakimSoruSecili("");
    bakimSorulanRef.current = "";
    setBakimSecenekleri([]); setBakimListeHata(null);
    setDialogOpen(true);
  }
  function dialogDuzenleAc(h: KasaHareketi) {
    setEditId(h.id);
    setDPersonel(h.personel_id); setDSantiye(h.santiye_id);
    setDTarih(h.tarih); setDTip(h.tip); setDOdeme(h.odeme_yontemi);
    setDKategori(h.kategori ?? ""); setDTutar(String(h.tutar));
    setDAciklama(h.aciklama ?? ""); setDSlipFile(null);
    setDialogOpen(true);
  }

  async function kaydet() {
    // Yetki kontrolü
    if (editId ? !yDuzenle : !yEkle) {
      toast.error(editId ? "Düzenleme yetkiniz yok." : "Ekleme yetkiniz yok.");
      return;
    }
    if (!dPersonel) { toast.error("Kullanıcı seçin."); return; }
    if (!dSantiye) { toast.error("Şantiye seçin."); return; }
    if (!dTarih) { toast.error("Tarih girin."); return; }
    // İşlem sınırı — kullanıcının kasa_islem_gun değerine göre
    if (!tarihIzinliMi(kullanici, dTarih, "kasa", "islem")) {
      toast.error(`Bu tarihe işlem yapamazsınız. Geriye dönük en fazla ${kullanici?.geriye_donus_gun ?? 0} gün.`);
      return;
    }
    const tutar = parseParaInput(dTutar);
    // Gelir: negatif tutar girilebilir (devir/eksi bakiye için)
    // Gider: sadece pozitif tutar
    if (tutar === 0) { toast.error("Geçerli tutar girin."); return; }
    if (dTip === "gider" && tutar < 0) { toast.error("Gider tutarı negatif olamaz."); return; }

    // Üst limit uyarısı — ödeme yöntemine göre ilgili limit (bloklamaz, sadece uyarır)
    {
      // Nihai ödeme yöntemi (gelir için otomatik nakit)
      const nihaiOdeme = dTip === "gelir" ? "nakit" : dOdeme;
      const ilgiliLimit = nihaiOdeme === "nakit" ? kasaUstLimitNakit : kasaUstLimitKart;
      const tip = nihaiOdeme === "nakit" ? "Nakit" : "Kredi kartı";
      if (ilgiliLimit > 0 && Math.abs(tutar) > ilgiliLimit) {
        toast(`Dikkat: ${tip} üst limiti (${ilgiliLimit.toLocaleString("tr-TR", { maximumFractionDigits: 2 })} TL) aşıldı.`, {
          icon: "⚠️", duration: toastSuresi(),
          style: { background: "#FEF3C7", color: "#92400E", fontWeight: "bold" },
        });
      }
    }

    // Gider ise tüm alanlar zorunlu
    if (dTip === "gider") {
      if (!dKategori) { toast.error("Kategori seçin."); return; }
      if (!dAciklama.trim()) { toast.error("Açıklama girin."); return; }
    }

    // Gelir ise: ödeme otomatik nakit, kategori ve açıklama otomatik
    const finalOdeme = dTip === "gelir" ? "nakit" : dOdeme;
    const finalKategori = dTip === "gelir" ? "Tahsilat" : (dKategori || null);
    const finalAciklama = dTip === "gelir"
      ? (dAciklama.trim() ? `${otomatikGelirAciklama(dTarih)} — ${dAciklama.trim()}` : otomatikGelirAciklama(dTarih))
      : (dAciklama.trim() || null);

    // Araç bakım/tamirat/yedek parça kategorili YENİ gider mi? → araç bakım penceresini aç.
    const katNorm = trAramaNormalize(dKategori);
    const bakimTip = (!editId && dTip === "gider")
      ? (katNorm.includes("yedek") ? "yedek_parca" : katNorm.includes("tamirat") ? "tamirat" : katNorm.includes("bakim") ? "bakim" : null)
      : null;

    // ARAÇ VE SAYAÇ ZORUNLU: ikisi olmadan "bu bakım zaten girilmiş mi" sorusu
    // sorulamaz, kayıt da eskisi gibi körlemesine ikinci kez açılır.
    if (bakimTip === "bakim") {
      if (!dBakimAracId) { toast.error("Araç seçin — aynı bakımın ikinci kez girilmemesi için gerekli."); return; }
      if (!dBakimKm.trim()) {
        toast.error(`${bakimSayacTipi === "saat" ? "Saat" : "Km"} girin — aynı bakımın ikinci kez girilmemesi için gerekli.`);
        return;
      }
      // KARAR VERİLMEDEN KAYDEDİLMEZ. Eşleşme var ama ne "evet, bu bakım kaydı"
      // (dBakimKaydiId dolu) ne "hayır, yeni kayıt aç" (bakimYeniOnayli) denmişse
      // kayıt durur ve soru penceresi açılır — tarayıcının kendi onay kutusu
      // yerine kaydın tamamının göründüğü pencere.
      if (bakimEslesenVar && !bakimYeniOnayli && !dBakimKaydiId) {
        setBakimSoruAcik(true);
        toast("Önce bu harcamanın hangi bakıma ait olduğunu belirtin.", {
          icon: "❔", duration: toastSuresi(),
        });
        return;
      }
    }

    setDialogLoading(true);
    try {
      let slipUrl: string | null = null;
      let yeniKasaId: string | null = editId;
      if (editId) {
        await updateKasaHareketi(editId, {
          personel_id: dPersonel, santiye_id: dSantiye, tarih: dTarih,
          tip: dTip, odeme_yontemi: finalOdeme, kategori: finalKategori,
          tutar, aciklama: finalAciklama, slip_url: null,
        });
        if (dSlipFile) {
          slipUrl = await uploadSlip(dSlipFile, editId);
          await updateKasaHareketi(editId, {
            personel_id: dPersonel, santiye_id: dSantiye, tarih: dTarih,
            tip: dTip, odeme_yontemi: finalOdeme, kategori: finalKategori,
            tutar, aciklama: finalAciklama, slip_url: slipUrl,
          });
        }
        // Bu kasa hareketine bağlı araç bakım/onarım kaydı varsa, oradaki tutarı da
        // güncellemek için KULLANICIYA SOR. Onaylanırsa güncelle.
        if (dTip === "gider") {
          let bagliVar = false;
          try { bagliVar = await aracBakimVarByKasa(editId); } catch { /* sessiz */ }
          if (bagliVar && typeof window !== "undefined" &&
              window.confirm("Bu kasa işlemine bağlı bir araç bakım/onarım kaydı var.\n\nOradaki tutar da güncellensin mi?")) {
            try { await aracBakimGuncelleByKasa(editId, { tutar }); } catch { /* sessiz */ }
          }
        }
      } else {
        const result = await insertKasaHareketi({
          personel_id: dPersonel, santiye_id: dSantiye, tarih: dTarih,
          tip: dTip, odeme_yontemi: finalOdeme, kategori: finalKategori,
          tutar, aciklama: finalAciklama, slip_url: null,
          created_by: kullanici?.id ?? null,
        });
        yeniKasaId = result.id;
        if (dSlipFile && result.id) {
          slipUrl = await uploadSlip(dSlipFile, result.id);
          await updateKasaHareketi(result.id, {
            personel_id: dPersonel, santiye_id: dSantiye, tarih: dTarih,
            tip: dTip, odeme_yontemi: finalOdeme, kategori: finalKategori,
            tutar, aciklama: finalAciklama, slip_url: slipUrl,
          });
        }
      }
      await loadAll(true);
      toast.success(editId ? "İşlem güncellendi." : "İşlem eklendi.");
      setDialogOpen(false);
      if (bakimTip && dBakimKaydiId) {
        // TERS YÖN: mevcut ödenmemiş araç bakım kaydı seçildi → "ödendi" işaretle (kasada kal).
        // Tutarlar farklıysa, araç bakım tutarı da kasa ödemesine göre güncellensin mi diye SOR.
        const seciliKayit = bakimSecenekleri.find((b) => b.id === dBakimKaydiId);
        const bakimTutar = seciliKayit?.tutar ?? null;
        let yeniTutar: number | undefined = undefined;
        // TUTARI BELLİ DEĞİL (NULL) İSE SORULMAZ, DOĞRUDAN YAZILIR: bakımı giren
        // kişi "ücreti belli değil" diyerek zaten bu rakamı bekliyor. Soru sormak
        // kaydı tutarsız bırakma riski taşır.
        if (bakimTutar == null) {
          yeniTutar = tutar;
        } else if (Math.abs(bakimTutar - tutar) > 0.001 && typeof window !== "undefined") {
          if (window.confirm(
            `Araç bakım kaydının tutarı ${bakimTutar.toLocaleString("tr-TR")} ₺, girdiğiniz ödeme ${tutar.toLocaleString("tr-TR")} ₺.\n\n` +
            `Araç bakım tutarı da ${tutar.toLocaleString("tr-TR")} ₺ olarak güncellensin mi?`,
          )) {
            yeniTutar = tutar;
          }
        }
        try {
          await aracBakimOdemeIsaretle(dBakimKaydiId, {
            odeyen_id: kullanici?.id ?? null,
            odeyen_adi: kullanici?.ad_soyad ?? null,
            kaynak_kasa_id: yeniKasaId,
            tutar: yeniTutar,
          });
          toast.success(
            bakimTutar == null && yeniTutar !== undefined
              ? `Bakım kaydının tutarı belli değildi, ${tutar.toLocaleString("tr-TR")} ₺ olarak yazıldı ve 'ödendi' işaretlendi.`
              : yeniTutar !== undefined
                ? "Araç bakım kaydı 'ödendi' işaretlendi ve tutarı güncellendi."
                : "İlgili araç bakım kaydı 'ödendi' olarak işaretlendi.",
            { duration: toastSuresi(7000) },
          );
        } catch { toast.error("Araç bakım kaydı işaretlenemedi.", { duration: toastSuresi() }); }
      } else if (bakimTip) {
        // İLERİ YÖN: yeni araç bakım kaydı oluştur (AYNI SEKMEDE aç, geri=1 → kaydedince kasaya döner).
        const params = new URLSearchParams({
          yeni: bakimTip,
          tutar: String(tutar),
          tarih: dTarih,
          detay: dAciklama.trim(),
          geri: "1",
        });
        // Araç ve sayaç burada zaten soruldu — bakım penceresinde ikinci kez
        // sorulmasın, elle yazılırken ayrı bir rakam girilme ihtimali de kalmasın.
        if (dBakimAracId) params.set("arac", dBakimAracId);
        if (dBakimKm.trim()) params.set("km", dBakimKm.replace(/\D/g, ""));
        if (yeniKasaId) params.set("kasaId", yeniKasaId);
        if (slipUrl) params.set("fatura", slipUrl);
        router.push(`/dashboard/arac-bakim?${params.toString()}`);
      }
    } catch (err) {
      console.error("Kasa kaydetme hatası:", err);
      // Supabase hatası veya diğer hata objelerinden mesajı çek
      let msg = "Bilinmeyen hata";
      if (err instanceof Error) msg = err.message;
      else if (typeof err === "string") msg = err;
      else if (err && typeof err === "object") {
        const e = err as { message?: string; details?: string; hint?: string; code?: string };
        msg = e.message || e.details || e.hint || e.code || JSON.stringify(err);
      }
      if (msg.includes("does not exist")) {
        toast.error("kasa_hareketi tablosu yok. SQL çalıştırın.", { duration: toastSuresi() });
      } else if (msg.includes("foreign key") || msg.includes("violates")) {
        toast.error("Seçilen kullanıcı/şantiye geçersiz. Muhtemelen kullanıcı silinmiş veya şantiye pasif.", { duration: toastSuresi() });
      } else {
        toast.error(`Hata: ${msg}`, { duration: toastSuresi() });
      }
    } finally { setDialogLoading(false); }
  }

  async function silOnayla() {
    if (!silOnay) return;
    if (!ySil) { toast.error("Silme yetkiniz yok."); return; }
    try {
      await deleteKasaHareketi(silOnay);
      await loadAll(true);
      toast.success("İşlem silindi.");
      setSilOnay(null);
    } catch (err) {
      toast.error(`Silme hatası: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Export
  function exportPDF() {
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    doc.setFont("helvetica", "bold"); doc.setFontSize(12);
    doc.text("Kasa", 14, 12);
    doc.setFontSize(9); doc.setFont("helvetica", "normal");
    const pdfPersonel = filtrePersonel ? tr(personelMap.get(filtrePersonel)?.ad_soyad ?? "") : "Tum Kullanicilar";
    const pdfSantiye = filtreSantiye ? tr(santiyeMap.get(filtreSantiye) ?? "") : "Tum Santiyeler";
    doc.text(`${pdfPersonel} | ${pdfSantiye} | ${filtreBaslangic} - ${filtreBitis}`, 14, 17);
    let pdfStartY = 22;
    // Devreden bakiye varsa PDF'e yaz
    if (devredenBakiye !== 0) {
      doc.setFont("helvetica", "bold"); doc.setFontSize(9);
      doc.text(`Onceki Donem Devreden Bakiye (Nakit): ${tr(formatTL(devredenBakiye))}`, 14, 22);
      doc.setFont("helvetica", "normal");
      pdfStartY = 27;
    }
    // Kişi bazlı gruplama + her kişinin altında toplam
    const kisiGrup = new Map<string, KasaHareketi[]>();
    for (const h of filtrelenmis) {
      const ad = personelMap.get(h.personel_id)?.ad_soyad ?? "Bilinmiyor";
      if (!kisiGrup.has(ad)) kisiGrup.set(ad, []);
      kisiGrup.get(ad)!.push(h);
    }

    const pdfBody: (string | { content: string; colSpan?: number; styles?: Record<string, unknown> })[][] = [];
    for (const [kisiAd, kayitlar] of Array.from(kisiGrup.entries()).sort(([a], [b]) => a.localeCompare(b, "tr"))) {
      let kisiGelir = 0, kisiGider = 0, sonBakiye: number | null = null;
      for (const h of kayitlar) {
        const isAvans = (h.kategori ?? "").toLowerCase().includes("avans");
        // Avans ise sarı arka plan + koyu renk
        const rowStyle = isAvans
          ? { fillColor: [254, 243, 199] as unknown as string, fontStyle: "bold" as const, textColor: [146, 64, 14] as unknown as string }
          : undefined;
        const wrap = (v: string) => rowStyle ? { content: v, styles: rowStyle } : v;
        pdfBody.push([
          wrap(h.tarih ? h.tarih.split("-").reverse().join(".") : "—"),
          wrap(tr(kisiAd)),
          wrap(tr(santiyeMap.get(h.santiye_id) ?? "—")),
          wrap((isAvans ? "[AVANS] " : "") + tr(h.aciklama ?? "—")),
          wrap(h.tip === "gelir" ? "Gelir" : "Gider"),
          wrap(h.odeme_yontemi === "nakit" ? "Nakit" : "Kart"),
          wrap(tr(h.kategori ?? "—")),
          wrap(h.tip === "gelir" ? "+" + formatSayi(h.tutar) : ""),
          wrap(h.tip === "gider" ? "-" + formatSayi(h.tutar) : ""),
          wrap(h.odeme_yontemi === "nakit" ? formatSayi(bakiyeMap.get(`${h.personel_id}|${h.id}`) ?? 0) : "-"),
        ]);
        if (h.tip === "gelir") kisiGelir += h.tutar;
        else kisiGider += h.tutar;
        // En güncel kümülatif bakiyeyi al (liste newest-first, ilk bulunan en güncel)
        if (sonBakiye === null && h.odeme_yontemi === "nakit") {
          sonBakiye = bakiyeMap.get(`${h.personel_id}|${h.id}`) ?? 0;
        }
      }
      // Kişi toplam satırı — bakiye: kümülatif son bakiye
      pdfBody.push([
        { content: "TOPLAM", colSpan: 7, styles: { halign: "right" as const, fontStyle: "bold" as const, fillColor: [230, 240, 250] as unknown as string } },
        { content: "+" + formatSayi(kisiGelir), styles: { fontStyle: "bold" as const, fillColor: [230, 240, 250] as unknown as string } },
        { content: "-" + formatSayi(kisiGider), styles: { fontStyle: "bold" as const, fillColor: [230, 240, 250] as unknown as string } },
        { content: formatSayi(sonBakiye ?? 0), styles: { fontStyle: "bold" as const, fillColor: [230, 240, 250] as unknown as string } },
      ]);
    }

    autoTable(doc, {
      startY: pdfStartY,
      head: [["Tarih", "Kullanici", "Santiye", "Aciklama", "Tip", "Odeme", "Kategori",
        { content: "Gelir", styles: { halign: "right" as const } },
        { content: "Gider", styles: { halign: "right" as const } },
        { content: "Bakiye", styles: { halign: "right" as const } },
      ]],
      body: pdfBody as string[][],
      styles: { fontSize: 7, cellPadding: 1.5 },
      headStyles: { fillColor: [30, 58, 95], textColor: 255 },
      columnStyles: {
        7: { halign: "right" },
        8: { halign: "right" },
        9: { halign: "right" },
      },
    });

    // Şantiye Bakiye Özet tablosu — seçili filtrelerle uyumlu
    const santiyeOzet = new Map<string, { devreden: number; gelir: number; gider: number }>();
    for (const h of hareketler) {
      if (h.odeme_yontemi !== "nakit") continue;
      // Personel filtresi — seçiliyse sadece o kullanıcının kayıtları
      if (filtrePersonel && h.personel_id !== filtrePersonel) continue;
      // Şantiye filtresi — seçiliyse sadece o şantiye
      if (filtreSantiye && h.santiye_id !== filtreSantiye) continue;
      // Şantiye admini: sadece atandığı şantiyeler
      if (isShantiyeAdmin && kullanici?.santiye_ids && !kullanici.santiye_ids.includes(h.santiye_id)) continue;
      // Kısıtlı kullanıcı: sadece kendi kayıtları
      if (sadeceKendiKayitlari && kullanici && h.personel_id !== kullanici.id) continue;

      const santiyeAdi = tr(santiyeMap.get(h.santiye_id) ?? "Diger");
      if (!santiyeOzet.has(santiyeAdi)) santiyeOzet.set(santiyeAdi, { devreden: 0, gelir: 0, gider: 0 });
      const item = santiyeOzet.get(santiyeAdi)!;
      if (h.tarih < filtreBaslangic) {
        // Devreden
        item.devreden += h.tip === "gelir" ? h.tutar : -h.tutar;
      } else if (h.tarih <= filtreBitis) {
        // Dönem
        if (h.tip === "gelir") item.gelir += h.tutar;
        else item.gider += h.tutar;
      }
    }

    const ozetSatirlar = Array.from(santiyeOzet.entries())
      .filter(([, v]) => v.devreden !== 0 || v.gelir !== 0 || v.gider !== 0)
      .sort(([a], [b]) => a.localeCompare(b, "tr"));

    if (ozetSatirlar.length > 0) {
      const ozetY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;
      doc.setFont("helvetica", "bold"); doc.setFontSize(10);
      doc.text("Santiye Bakiye Ozet", 14, ozetY);

      let genelDevreden = 0, genelGelir = 0, genelGider = 0;
      const ozetBody = ozetSatirlar.map(([santiye, v]) => {
        const sonBakiye = v.devreden + v.gelir - v.gider;
        genelDevreden += v.devreden;
        genelGelir += v.gelir;
        genelGider += v.gider;
        return [
          santiye,
          formatSayi(v.devreden),
          "+" + formatSayi(v.gelir),
          "-" + formatSayi(v.gider),
          formatSayi(sonBakiye),
        ];
      });
      const genelSon = genelDevreden + genelGelir - genelGider;

      autoTable(doc, {
        startY: ozetY + 3,
        head: [[
          "Santiye",
          { content: "Devreden", styles: { halign: "right" as const } },
          { content: "Donem Gelir", styles: { halign: "right" as const } },
          { content: "Donem Gider", styles: { halign: "right" as const } },
          { content: "Son Bakiye", styles: { halign: "right" as const } },
        ]],
        body: ozetBody,
        foot: [[
          { content: "GENEL TOPLAM", styles: { halign: "right" as const } },
          { content: formatSayi(genelDevreden), styles: { halign: "right" as const } },
          { content: "+" + formatSayi(genelGelir), styles: { halign: "right" as const } },
          { content: "-" + formatSayi(genelGider), styles: { halign: "right" as const } },
          { content: formatSayi(genelSon), styles: { halign: "right" as const } },
        ]],
        styles: { fontSize: 8, cellPadding: 2 },
        headStyles: { fillColor: [30, 58, 95], textColor: 255 },
        footStyles: { fillColor: [15, 37, 64], textColor: 255, fontStyle: "bold" },
        columnStyles: {
          1: { halign: "right" },
          2: { halign: "right" },
          3: { halign: "right" },
          4: { halign: "right", fontStyle: "bold" },
        },
      });
    }

    // İmza alanları
    const lastY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable?.finalY ?? doc.internal.pageSize.getHeight() - 60;
    const pageH = doc.internal.pageSize.getHeight();
    const pageW = doc.internal.pageSize.getWidth();
    let imzaY = lastY + 20;
    // Sayfa taşarsa yeni sayfa aç
    if (imzaY + 35 > pageH) {
      doc.addPage();
      imzaY = 30;
    }
    const boxW = 80;
    const boxH = 25;
    const leftX = pageW / 2 - boxW - 15;
    const rightX = pageW / 2 + 15;

    doc.setFont("helvetica", "bold"); doc.setFontSize(10);
    doc.text("Harcama Yapan", leftX + boxW / 2, imzaY, { align: "center" });
    doc.text("Harcama Yetkilisi", rightX + boxW / 2, imzaY, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.rect(leftX, imzaY + 3, boxW, boxH);
    doc.rect(rightX, imzaY + 3, boxW, boxH);

    doc.save("kasa-defteri.pdf");
  }
  function exportExcel() {
    const headers = ["Tarih", "Kullanıcı", "Şantiye", "Açıklama", "Tip", "Ödeme", "Kategori", "Gelir (+)", "Gider (−)", "Bakiye"];
    const data = filtrelenmis.map((h) => [
      h.tarih ? h.tarih.split("-").reverse().join(".") : "—",
      personelMap.get(h.personel_id)?.ad_soyad ?? "",
      santiyeMap.get(h.santiye_id) ?? "",
      h.aciklama ?? "",
      h.tip === "gelir" ? "Gelir" : "Gider",
      h.odeme_yontemi === "nakit" ? "Nakit" : "Kart",
      h.kategori ?? "",
      h.tip === "gelir" ? h.tutar : "",
      h.tip === "gider" ? h.tutar : "",
      h.odeme_yontemi === "nakit" ? (bakiyeMap.get(`${h.personel_id}|${h.id}`) ?? 0) : "",
    ]);
    const ws = XLSX.utils.aoa_to_sheet([headers, ...data]);
    ws["!cols"] = headers.map(() => ({ wch: 16 }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Kasa");
    XLSX.writeFile(wb, "kasa-defteri.xlsx");
  }

  const gosterilenSantiyeler = filtreliSantiyeler(santiyeler, kullanici);
  // Filtre için: sadece kasa hareketi olan şantiyeler
  const filtreSantiyeleri = (() => {
    const islemliIds = new Set<string>();
    for (const h of hareketler) {
      // Kullanıcı seçiliyse SADECE o kullanıcının işlem yaptığı şantiyeler listelensin.
      if (filtrePersonel && h.personel_id !== filtrePersonel) continue;
      islemliIds.add(h.santiye_id);
    }
    return gosterilenSantiyeler.filter((s) => islemliIds.has(s.id));
  })();

  return (
    <div>
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between mb-4 gap-3">
        <h1 className="text-2xl font-bold text-[#1E3A5F] flex items-center gap-2">
          <Wallet size={24} /> Kasa
        </h1>
        {(isYonetici || isShantiyeAdmin) && (
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={exportPDF} disabled={filtrelenmis.length === 0}>
              <FileDown size={14} className="mr-1" /> PDF
            </Button>
            <Button variant="outline" size="sm" onClick={exportExcel} disabled={filtrelenmis.length === 0}>
              <FileSpreadsheet size={14} className="mr-1" /> Excel
            </Button>
          </div>
        )}
      </div>

      {/* Filtre barı */}
      <div className="bg-white rounded-lg border border-gray-200 p-3 mb-4 space-y-3">
        {(isYonetici || isShantiyeAdmin) && (
          <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
            <div className="space-y-1">
              <Label className="text-[10px] text-gray-500">Şantiye</Label>
              <SantiyeSelect santiyeler={filtreSantiyeleri} value={filtreSantiye} onChange={setFiltreSantiye} showAll className={selectClass + " w-full"} />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-gray-500">Kullanıcı</Label>
              <select value={filtrePersonel} onChange={(e) => { setFiltrePersonel(e.target.value); setFiltreSantiye(""); }} className={selectClass + " w-full"}>
                <option value="">Tümü</option>
                {veriGirenPersoneller.map((p) => <option key={p.id} value={p.id}>{p.ad_soyad}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-gray-500">Ödeme</Label>
              <select value={filtreOdeme} onChange={(e) => setFiltreOdeme(e.target.value as "" | "nakit" | "kart")} className={selectClass + " w-full"}>
                <option value="">Tümü</option>
                <option value="nakit">Nakit</option>
                <option value="kart">Kart</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-gray-500">Başlangıç</Label>
              <input type="date" value={filtreBaslangic} onChange={(e) => setFiltreBaslangic(e.target.value)} className={selectClass + " w-full"} />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-gray-500">Bitiş</Label>
              <input type="date" value={filtreBitis} onChange={(e) => setFiltreBitis(e.target.value)} className={selectClass + " w-full"} />
            </div>
            <div className="flex gap-1 items-end">
              {[{ l: "Bu Ay", a: 1 }, { l: "3 Ay", a: 3 }, { l: "6 Ay", a: 6 }, { l: "1 Yıl", a: 12 }].map((b) => (
                <button key={b.l} type="button" onClick={() => {
                  const bitis = new Date();
                  const baslangic = new Date();
                  if (b.a === 1) {
                    baslangic.setDate(1);
                  } else {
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
                // En eski kasa hareketi tarihi — şantiye/personel/ödeme filtreleri uygulanır
                let enEski = "";
                for (const h of hareketler) {
                  if (filtreSantiye && h.santiye_id !== filtreSantiye) continue;
                  if (filtrePersonel && h.personel_id !== filtrePersonel) continue;
                  if (filtreOdeme && h.odeme_yontemi !== filtreOdeme) continue;
                  if (h.tarih && (!enEski || h.tarih < enEski)) enEski = h.tarih;
                }
                setFiltreBaslangic(enEski || "");
                setFiltreBitis(yerelBugun());
              }}
                className="h-9 px-2.5 text-[10px] rounded-lg border bg-gray-50 hover:bg-[#64748B] hover:text-white transition-colors">
                Tümü
              </button>
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-gray-500">Arama</Label>
              <div className="relative">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                <input type="text" value={arama} onChange={(e) => setArama(e.target.value)} placeholder="Kullanıcı, şantiye, açıklama..." className={selectClass + " w-full pl-8"} />
              </div>
            </div>
          </div>
        )}
        {yEkle && (
          <Button size="sm" className="bg-emerald-600 hover:bg-emerald-700 text-white" onClick={dialogAc}>
            <Plus size={14} className="mr-1" /> İşlem Ekle
          </Button>
        )}
      </div>

      {/* Özet kartları */}
      {(isYonetici || isShantiyeAdmin) && (
        <div
          className={`grid gap-3 mb-4 ${
            filtreOdeme === "kart"
              ? "grid-cols-1 md:grid-cols-1 max-w-xs"
              : "grid-cols-2 md:grid-cols-3"
          }`}
        >
          {filtreOdeme !== "kart" && (
            <>
              <div className="bg-white rounded-lg border p-3">
                <div className="text-[10px] text-gray-500 uppercase font-semibold">Nakit Bakiye</div>
                {/* Son bakiye = dönem içi nakit bakiye + önceki dönemden devreden. Yalnız şantiye/kullanıcı seçiliyken. */}
                {ozetTutarGoster
                  ? <div className={`text-xl font-bold ${(devredenBakiye + ozet.nakitBakiye) < 0 ? "text-red-600" : "text-[#1E3A5F]"}`}>{formatTL(devredenBakiye + ozet.nakitBakiye)}</div>
                  : <div className="text-xs text-gray-400 pt-1.5">Şantiye veya kullanıcı seçin</div>}
              </div>
              <div className="bg-white rounded-lg border p-3">
                <div className="text-[10px] text-gray-500 uppercase font-semibold">Toplam Gelir</div>
                <div className="text-xl font-bold text-emerald-700">{ozetTutarGoster ? formatTL(ozet.toplamGelir) : "—"}</div>
              </div>
              <div className="bg-white rounded-lg border p-3">
                <div className="text-[10px] text-gray-500 uppercase font-semibold">Gider (Nakit)</div>
                <div className="text-xl font-bold text-red-600">{ozetTutarGoster ? formatTL(ozet.toplamGiderNakit) : "—"}</div>
              </div>
            </>
          )}
          {filtreOdeme === "kart" && (
            <div className="bg-white rounded-lg border p-3">
              <div className="text-[10px] text-gray-500 uppercase font-semibold">Toplam Gider (Kart)</div>
              <div className="text-xl font-bold text-purple-700">{ozetTutarGoster ? formatTL(ozet.toplamGiderKart) : "—"}</div>
              <div className="text-[10px] text-gray-400">{ozetTutarGoster ? "Bakiyeyi etkilemez" : "Şantiye veya kullanıcı seçin"}</div>
            </div>
          )}
        </div>
      )}

      {/* Kısıtlı kullanıcı notu */}
      {!isYonetici && kullanici && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-2 mb-4 text-xs text-amber-800">
          Sadece kendi girdiğiniz kayıtları görebilirsiniz
          {kullanici.kasa_goruntuleme_gun != null ? ` (son ${kullanici.kasa_goruntuleme_gun} gün)` : ""}.
          {kullanici.kasa_islem_gun != null && ` İşlem yapılabilecek en eski tarih: son ${kullanici.kasa_islem_gun} gün.`}
        </div>
      )}

      {/* Tablo */}
      {loading ? (
        <div className="text-center py-16 bg-white rounded-lg border text-gray-500">Yükleniyor...</div>
      ) : filtrelenmis.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-lg border">
          <Wallet size={48} className="mx-auto text-gray-300 mb-4" />
          <p className="text-gray-500">{!filtreSantiye && !filtrePersonel ? "Şantiye veya kullanıcı seçin." : "Kayıt bulunamadı."}</p>
        </div>
      ) : (
        <div className="bg-white rounded-lg border overflow-x-auto">
          <Table className="text-xs">
            <TableHeader>
              <TableRow className="bg-[#64748B] hover:bg-[#64748B]">
                <TableHead className="text-white text-[11px] px-2 min-w-[80px]">Tarih</TableHead>
                <TableHead
                  style={{ position: "sticky", left: 0, zIndex: 20, backgroundColor: "#64748B" }}
                  className="text-white text-[11px] px-2 min-w-[150px] max-w-[180px] shadow-[2px_0_3px_rgba(0,0,0,0.15)]"
                >Açıklama</TableHead>
                <TableHead className="text-white text-[11px] px-2 text-center">Tip</TableHead>
                <TableHead className="text-white text-[11px] px-2 text-center">Ödeme</TableHead>
                <TableHead className="text-white text-[11px] px-2">Kategori</TableHead>
                <TableHead className="text-white text-[11px] px-2 text-right min-w-[90px] bg-emerald-800">Gelir</TableHead>
                <TableHead className="text-white text-[11px] px-2 text-right min-w-[90px] bg-red-800">Gider</TableHead>
                <TableHead className="text-white text-[11px] px-2 text-right min-w-[90px] bg-[#0f2540]">Bakiye</TableHead>
                <TableHead className="text-white text-[11px] px-2 text-center">Slip</TableHead>
                {/* Dar ekranda bu sütun YOK: işlemler satıra basılı tutunca menüden gelir. */}
                {(yDuzenle || ySil) && <TableHead className="hidden md:table-cell text-white text-[11px] px-2 text-center w-[70px]">İşlem</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtrelenmis.map((h) => {
                const isAvans = (h.kategori ?? "").toLowerCase().includes("avans");
                const rowBorder = isAvans
                  ? "border-l-4 border-l-amber-500"
                  : h.tip === "gelir" ? "border-l-4 border-l-emerald-400" : h.odeme_yontemi === "kart" ? "border-l-4 border-l-purple-400" : "border-l-4 border-l-red-400";
                const rowBg = isAvans ? "bg-amber-50 hover:bg-amber-100" : "hover:bg-gray-50";
                const bakiye = bakiyeMap.get(`${h.personel_id}|${h.id}`);
                // Sticky açıklama hücresinin arka planı satır rengiyle eşleşmeli
                const stickyBg = isAvans ? "bg-amber-50" : "bg-white";
                return (
                  <TableRow
                    key={h.id}
                    className={`${rowBg} ${rowBorder}`}
                    {...uzunBasma((x, y) => setSatirMenu({ h, x, y }), {
                      aktif: yDuzenle || ySil, secimKapali: true, sagTikYok: true,
                      atla: (hedef) => !!hedef?.closest("button, a, input"),
                    })}
                  >
                    <TableCell className="px-2 whitespace-nowrap min-w-[80px]">
                      <div>{h.tarih ? h.tarih.split("-").reverse().join(".") : "—"}</div>
                      {h.created_at && (
                        <div className="text-[9px] text-gray-400 leading-tight">
                          {new Date(h.created_at).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}
                        </div>
                      )}
                    </TableCell>
                    <TableCell
                      style={{ position: "sticky", left: 0 }}
                      className={`px-2 text-gray-700 truncate min-w-[150px] max-w-[180px] shadow-[2px_0_3px_rgba(0,0,0,0.15)] ${stickyBg}`}
                      title={h.aciklama ?? ""}
                    >
                      {isAvans && <span className="inline-block text-[9px] font-bold bg-amber-500 text-white rounded px-1 mr-1">AVANS</span>}
                      {h.aciklama ?? "—"}
                    </TableCell>
                    <TableCell className="px-2 text-center">
                      {h.tip === "gelir"
                        ? <span className="inline-flex items-center gap-0.5 text-emerald-700"><ArrowUpCircle size={12} /> Gelir</span>
                        : <span className="inline-flex items-center gap-0.5 text-red-600"><ArrowDownCircle size={12} /> Gider</span>}
                    </TableCell>
                    <TableCell className="px-2 text-center">
                      {h.odeme_yontemi === "nakit"
                        ? <span className="inline-flex items-center gap-0.5 text-gray-700"><Banknote size={12} /> Nakit</span>
                        : <span className="inline-flex items-center gap-0.5 text-purple-700"><CreditCard size={12} /> Kart</span>}
                    </TableCell>
                    <TableCell className={`px-2 ${isAvans ? "text-amber-700 font-bold" : "text-gray-600"}`}>{h.kategori ?? "—"}</TableCell>
                    <TableCell className="px-2 text-right font-semibold text-emerald-700 bg-emerald-50">
                      {h.tip === "gelir" ? `+${formatSayi(h.tutar)}` : ""}
                    </TableCell>
                    <TableCell className="px-2 text-right font-semibold bg-red-50">
                      {h.tip === "gider" ? (
                        <span className={h.odeme_yontemi === "kart" ? "text-purple-700" : "text-red-600"}>
                          −{formatSayi(h.tutar)}
                        </span>
                      ) : ""}
                    </TableCell>
                    <TableCell className="px-2 text-right bg-blue-50 font-bold text-[#1E3A5F]">
                      {h.odeme_yontemi === "nakit" ? (
                        <span className={bakiye != null && bakiye < 0 ? "text-red-600" : ""}>{bakiye != null ? formatSayi(bakiye) : "—"}</span>
                      ) : "—"}
                    </TableCell>
                    <TableCell className="px-2 text-center">
                      {h.slip_url ? (
                        <button type="button" onClick={() => setSlipGoster(h.slip_url)} className="text-blue-600 hover:text-blue-800" title="Slip görüntüle">
                          <ImageIcon size={14} />
                        </button>
                      ) : "—"}
                    </TableCell>
                    {(yDuzenle || ySil) && (
                      <TableCell className="hidden md:table-cell px-2 text-center">
                        <div className="flex items-center justify-center gap-1">
                          {yDuzenle && (
                            <button type="button" onClick={() => dialogDuzenleAc(h)} className="p-1 text-gray-400 hover:text-blue-600"><Pencil size={12} /></button>
                          )}
                          {ySil && (
                            <button type="button" onClick={() => setSilOnay(h.id)} className="p-1 text-gray-400 hover:text-red-600"><Trash2 size={12} /></button>
                          )}
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Devreden Bakiye + Bakiye Toplamı */}
      {filtrelenmis.length > 0 && (
        <div className="mt-3 space-y-2">
          {ozetTutarGoster && devredenBakiye !== 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-2 flex items-center justify-between">
              <span className="text-amber-800 font-semibold text-sm">Önceki Dönem Devreden Bakiye (Nakit)</span>
              <span className={`text-lg font-bold ${devredenBakiye < 0 ? "text-red-600" : "text-[#1E3A5F]"}`}>{formatTL(devredenBakiye)}</span>
            </div>
          )}
          {/* Mobilde dikey grid (2x2), masaüstünde tek satır - yatay scroll yapmaz */}
          <div className="bg-[#64748B] rounded-lg px-3 py-2.5 sm:px-4 sm:py-3">
            <div className="text-white font-semibold text-xs sm:text-sm mb-2 sm:mb-0 sm:inline-block">Dönem Toplamı</div>
            <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-end sm:gap-6 gap-2">
              <div className="text-left sm:text-right">
                <div className="text-[10px] text-white/60">Gelir</div>
                <div className="text-emerald-300 font-bold text-sm sm:text-base">{ozetTutarGoster ? `+${formatSayi(ozet.toplamGelir)}` : "—"}</div>
              </div>
              <div className="text-left sm:text-right">
                <div className="text-[10px] text-white/60">Gider (Nakit)</div>
                <div className="text-red-300 font-bold text-sm sm:text-base">{ozetTutarGoster ? `−${formatSayi(ozet.toplamGiderNakit)}` : "—"}</div>
              </div>
              <div className="text-left sm:text-right">
                <div className="text-[10px] text-white/60">Gider (Kart)</div>
                <div className="text-purple-300 font-bold text-sm sm:text-base">{ozetTutarGoster ? `−${formatSayi(ozet.toplamGiderKart)}` : "—"}</div>
              </div>
              <div className="text-left sm:text-right sm:border-l sm:border-white/30 sm:pl-6">
                <div className="text-[10px] text-white/60">Güncel Nakit Bakiye</div>
                <div className={`text-base sm:text-lg font-bold ${(devredenBakiye + ozet.nakitBakiye) < 0 ? "text-red-300" : "text-white"}`}>
                  {ozetTutarGoster ? formatTL(devredenBakiye + ozet.nakitBakiye) : "—"}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* İşlem Dialog */}
      {/* BOŞLUĞA TIKLAYINCA KAPANMAZ (15.12.2026): form uzun, bir tıklamayla
          doldurulan her şey gidiyordu. Yalnız Kaydet / İptal / × kapatır. */}
      <Dialog open={dialogOpen} onOpenChange={sadeceDugmeyleKapan(setDialogOpen)}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto overflow-x-hidden">
          <DialogHeader className="min-w-0">
            <DialogTitle className="truncate">{editId ? "İşlemi Düzenle" : "Yeni İşlem Ekle"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2 min-w-0">
            <div className="space-y-1">
              <Label className="text-xs">Kullanıcı <span className="text-red-500">*</span></Label>
              <select
                value={dPersonel}
                onChange={(e) => setDPersonel(e.target.value)}
                className={zorunluClass + " w-full"}
                // Sadece TAM kısıtlı kullanıcılar için kilitli (sadeceKendiKayitlari).
                // Yönetici ve Şantiye admini istediği kullanıcıyı seçebilir.
                disabled={dialogLoading || sadeceKendiKayitlari}
              >
                <option value="">Kullanıcı seçiniz</option>
                {(() => {
                  // Tam kısıtlı: sadece kendisi
                  if (sadeceKendiKayitlari && kullanici) {
                    return personeller.filter((p) => p.id === kullanici.id);
                  }
                  // Şantiye admini: kendi şantiyelerinde geçmişte işlem yapmış kullanıcılar + kendisi
                  if (isShantiyeAdmin && kullanici?.santiye_ids && kullanici.santiye_ids.length > 0) {
                    const izinli = new Set(kullanici.santiye_ids);
                    const islemYapanIds = new Set<string>();
                    for (const h of hareketler) {
                      if (izinli.has(h.santiye_id)) islemYapanIds.add(h.personel_id);
                    }
                    // Kullanıcının kendisi her zaman ekli
                    islemYapanIds.add(kullanici.id);
                    return personeller.filter((p) => p.aktif !== false && islemYapanIds.has(p.id));
                  }
                  // Yönetici: tüm aktif personeller
                  return personeller.filter((p) => p.aktif !== false);
                })().map((p) => <option key={p.id} value={p.id}>{p.ad_soyad}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Şantiye <span className="text-red-500">*</span></Label>
              <SantiyeSelect santiyeler={gosterilenSantiyeler} value={dSantiye} onChange={setDSantiye} className={zorunluClass + " w-full"} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Tarih <span className="text-red-500">*</span></Label>
              <input type="date" value={dTarih} onChange={(e) => setDTarih(e.target.value)} className={zorunluClass + " w-full"} disabled={dialogLoading} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Tip <span className="text-red-500">*</span></Label>
              <select value={dTip} onChange={(e) => setDTip(e.target.value as "gelir" | "gider")} className={zorunluClass + " w-full"} disabled={dialogLoading}>
                <option value="gelir">Gelir</option>
                <option value="gider">Gider</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Tutar (TL) <span className="text-red-500">*</span></Label>
              <input type="text" inputMode="decimal" value={dTutar} onChange={(e) => setDTutar(formatParaInput(e.target.value))} placeholder="0,00" className={zorunluClass + " w-full"} disabled={dialogLoading} />
            </div>
            {dTip === "gelir" && (
              <>
                <div className="text-[10px] text-emerald-700 bg-emerald-50 px-2 py-1 rounded">
                  Gelir kaydı: Nakit olarak işlenir. Açıklama otomatik oluşur: &quot;{otomatikGelirAciklama(dTarih || yerelBugun())}&quot;
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Not / Açıklama</Label>
                  <textarea value={dAciklama} onChange={(e) => setDAciklama(e.target.value)} placeholder="Opsiyonel not ekleyebilirsiniz..." rows={2}
                    className="w-full rounded-lg border border-input bg-white px-3 py-2 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/50" disabled={dialogLoading} />
                </div>
              </>
            )}
            {dTip === "gider" && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Ödeme Yöntemi <span className="text-red-500">*</span></Label>
                    <select value={dOdeme} onChange={(e) => setDOdeme(e.target.value as "nakit" | "kart")} className={zorunluClass + " w-full"} disabled={dialogLoading}>
                      <option value="nakit">Nakit</option>
                      <option value="kart">Kredi Kartı</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Kategori <span className="text-red-500">*</span></Label>
                    <select value={dKategori} onChange={(e) => setDKategori(e.target.value)} className={zorunluClass + " w-full"} disabled={dialogLoading}>
                      <option value="">Seçiniz</option>
                      {kategoriler.map((k) => <option key={k} value={k}>{k}</option>)}
                    </select>
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Açıklama <span className="text-red-500">*</span></Label>
                  <textarea value={dAciklama} onChange={(e) => setDAciklama(e.target.value)} placeholder="Harcama detayı..." rows={2}
                    className={zorunluAlanClass + " w-full"} disabled={dialogLoading} />
                </div>
                {/* ARAÇ BAKIM KATEGORİSİ — AYNI BAKIM İKİ KEZ GİRİLMESİN.
                    Bakımı yaptıran kişi Araç Bakım ekranından, ödemeyi yapan kişi buradan
                    giriyordu ve bu ekran ikinci bir bakım kaydı açıyordu (60 AAG 486:
                    aynı 325.177 km'de iki kayıt). Artık önce ARAÇ ve SAYAÇ soruluyor,
                    o araçta yakın sayaçlı bir kayıt varsa yenisi açılmadan ödeme ona işlenir. */}
                {seciliBakimTip && !editId && (
                  <div className="space-y-2 bg-purple-50/40 border border-purple-200 rounded-lg p-2">
                    {/* Araç ve sayaç YALNIZ BAKIMDA sorulur — çift kayıt kontrolü orada çalışıyor. */}
                    {bakimEslestirmeAcik && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label className="text-xs">Araç <span className="text-red-500">*</span></Label>
                        <select
                          value={dBakimAracId}
                          onChange={(e) => {
                            setDBakimAracId(e.target.value); setDBakimKaydiId("");
                            bakimSorulanRef.current = ""; setBakimYeniOnayli(false);
                            setBakimSoruSecili("");
                          }}
                          className={zorunluClass + " w-full"}
                          disabled={dialogLoading}
                        >
                          <option value="">Seçiniz</option>
                          {bakimAraclar.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.plaka}{a.marka ? ` ${a.marka}` : ""}{a.durum && a.durum !== "aktif" ? " (pasif)" : ""}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                          <Label className="text-xs">
                            {bakimSayacTipi === "saat" ? "Saat" : "Km"} <span className="text-red-500">*</span>
                          </Label>
                          <input
                            type="text" inputMode="numeric"
                            value={dBakimKm ? Number(dBakimKm).toLocaleString("tr-TR") : ""}
                            onChange={(e) => {
                              setDBakimKm(e.target.value.replace(/\D/g, "")); setDBakimKaydiId("");
                              setBakimYeniOnayli(false); setBakimSoruSecili("");
                            }}
                            onBlur={bakimSorusunuAc}
                            placeholder={(() => {
                              const a = bakimAraclar.find((x) => x.id === dBakimAracId);
                              return a?.guncel_gosterge != null ? `Örn: ${a.guncel_gosterge.toLocaleString("tr-TR")}` : "Örn: 120000";
                            })()}
                            className={zorunluClass + " w-full"}
                            disabled={dialogLoading || !dBakimAracId}
                          />
                      </div>
                    </div>
                    )}

                    {bakimYukleniyor && <p className="text-[10px] text-gray-500">Kayıtlar okunuyor…</p>}

                    {/* Kontrol yapılamadıysa SESSİZ GEÇİLMEZ. */}
                    {bakimListeHata && (
                      <p className="text-[10px] text-amber-700">
                        {bakimEslestirmeAcik
                          ? `Aracın kayıtları okunamadı, "bu bakım zaten girilmiş mi" kontrolü yapılamıyor (${bakimListeHata}).`
                          : `Mevcut kayıtlar okunamadı, listeden seçim yapılamıyor (${bakimListeHata}).`}
                      </p>
                    )}

                    {/* BAKIMDA SEÇİM LİSTESİ YOK (15.12.2026): seçim "Bu mu eklediğiniz
                        harcama?" penceresinden yapılıyor, altta ikinci bir açılır liste
                        tutmak aynı soruyu iki yerde sormak oluyordu. Burada yalnız sonucu
                        gösteriyoruz — ve pencereyi yeniden açmanın yolunu. */}
                    {bakimEslestirmeAcik && bakimEslesen.length > 0 && (
                      <div className={"rounded-lg border px-2 py-1.5 space-y-1 " + (
                        bakimEslesenVar && bakimYeniOnayli ? "border-gray-300 bg-gray-50"
                          : bakimEslesenVar ? "border-red-300 bg-red-50"
                          : "border-emerald-300 bg-emerald-50")}>
                        {bakimEslesenVar && bakimYeniOnayli ? (
                          <>
                            <p className="text-[10px] font-medium text-gray-700">
                              Yeni bakım kaydı açılacak — bu harcama ayrı bir iş olarak işaretlendi.
                            </p>
                            <button
                              type="button"
                              onClick={() => setBakimSoruAcik(true)}
                              className="text-[10px] underline text-gray-700"
                            >
                              Yine de mevcut kayıtları göster
                            </button>
                          </>
                        ) : bakimEslesenVar ? (
                          <>
                            <p className="text-[10px] font-medium text-red-700">
                              ⚠ Bu araçta aynı bakım zaten girilmiş olabilir ({bakimEslesen.length} kayıt). Yenisini açmayın — ödemeyi mevcut kayda işleyin.
                            </p>
                            <button
                              type="button"
                              onClick={() => setBakimSoruAcik(true)}
                              className="text-[10px] underline text-red-700"
                            >
                              Kayıtları göster
                            </button>
                          </>
                        ) : (
                          <>
                            <p className="text-[10px] font-medium text-emerald-700">
                              ✓ Ödeme şu kayda işlenecek, yeni kayıt açılmayacak:
                            </p>
                            <p className="text-[11px] text-emerald-800">
                              {(() => {
                                const se = bakimEslesen.find((e) => e.kayit.id === dBakimKaydiId);
                                return se ? eslesmeOzeti(se, bakimSayacTipi) : "";
                              })()}
                            </p>
                            <button
                              type="button"
                              onClick={() => { setDBakimKaydiId(""); setBakimYeniOnayli(false); bakimSorulanRef.current = ""; }}
                              className="text-[10px] underline text-emerald-700"
                            >
                              Vazgeç — yeni kayıt açılsın
                            </button>
                          </>
                        )}
                      </div>
                    )}

                    {/* Tamirat ve yedek parçada pencere yok; orada mevcut kayda bağlamanın
                        tek yolu bu liste, duruyor. */}
                    {!bakimEslestirmeAcik && (
                    <div className="space-y-1">
                      <Label className="text-xs">İlgili araç bakım kaydı</Label>
                      <select
                        value={dBakimKaydiId}
                        onChange={(e) => setDBakimKaydiId(e.target.value)}
                        className={selectClass + " w-full" + (bakimEslesenVar ? " border-red-500" : "")}
                        disabled={dialogLoading || (bakimEslestirmeAcik && !dBakimAracId)}
                      >
                        <option value="">➕ Yeni kayıt oluştur</option>
                        {bakimSecenekleri.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.araclar?.plaka ? `${b.araclar.plaka} · ` : ""}
                            {b.bakim_tarihi.split("-").reverse().join(".")}
                            {b.km != null ? ` · ${b.km.toLocaleString("tr-TR")} ${(b.araclar?.sayac_tipi ?? "km") === "saat" ? "saat" : "km"}` : ""}
                            {b.tutar != null ? ` · ${b.tutar.toLocaleString("tr-TR")} ₺` : ""}
                            {b.detay ? ` · ${b.detay.slice(0, 30)}` : ""}
                          </option>
                        ))}
                      </select>
                      <p className="text-[10px] text-gray-500">
                        Mevcut bir kayıt seçerseniz <strong>kaydedince o kayıt &quot;ödendi&quot; işaretlenir</strong> (ödeyen: siz). Boş bırakırsanız yeni bakım penceresi açılır.
                      </p>
                    </div>
                    )}
                  </div>
                )}
                <div className="space-y-1">
                  <Label className="text-xs">
                    {dOdeme === "kart" ? "Slip Fotoğrafı / PDF" : "Fiş / Fotoğraf / PDF"}
                  </Label>
                  <div className="flex gap-2 items-center">
                    <label
                      htmlFor="slip-dosya-input"
                      className="px-3 py-1.5 bg-[#64748B] hover:bg-[#2a4f7a] text-white text-xs rounded cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      📁 Dosya Seç
                    </label>
                    <input
                      id="slip-dosya-input"
                      type="file"
                      accept="image/*,application/pdf"
                      onChange={(e) => setDSlipFile(e.target.files?.[0] ?? null)}
                      disabled={dialogLoading}
                      className="hidden"
                    />
                  </div>
                  {dSlipFile && (
                    <p className="text-[10px] text-emerald-700 truncate">
                      Seçilen: {dSlipFile.name} ({(dSlipFile.size / 1024).toFixed(0)} KB)
                    </p>
                  )}
                </div>
                {dOdeme === "kart" && (
                  <div className="text-[10px] text-purple-600 bg-purple-50 px-2 py-1 rounded">
                    Kart ile yapılan harcamalar nakit bakiyeyi etkilemez.
                  </div>
                )}
              </>
            )}
            <div className="flex gap-2 justify-end pt-2">
              <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={dialogLoading}>İptal</Button>
              <Button className="bg-emerald-600 hover:bg-emerald-700 text-white" onClick={kaydet} disabled={dialogLoading}>
                {dialogLoading ? "Kaydediliyor..." : editId ? "Güncelle" : "Kaydet"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Silme Onay */}
      {/* SATIR İŞLEM MENÜSÜ — telefonda basılı tutunca. İşlem sütunuyla aynı işler. */}
      {satirMenu && (
        <SagTikMenu
          x={satirMenu.x} y={satirMenu.y} onKapat={() => setSatirMenu(null)}
          baslik={`${satirMenu.h.tarih ? satirMenu.h.tarih.split("-").reverse().join(".") : "—"} · ${satirMenu.h.aciklama ?? "—"}`}
        >
          {yDuzenle && (
            <SagTikMaddesi simge={<Pencil size={15} className="shrink-0 text-blue-600" />}
              onClick={() => { dialogDuzenleAc(satirMenu.h); setSatirMenu(null); }}>
              Düzenle
            </SagTikMaddesi>
          )}
          {ySil && (
            <SagTikMaddesi tehlike simge={<Trash2 size={15} className="shrink-0" />}
              onClick={() => { setSilOnay(satirMenu.h.id); setSatirMenu(null); }}>
              Sil
            </SagTikMaddesi>
          )}
        </SagTikMenu>
      )}

      <Dialog open={!!silOnay} onOpenChange={(o) => !o && setSilOnay(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>İşlemi Sil</DialogTitle></DialogHeader>
          <p className="text-sm text-gray-600 py-2">Bu işlem kalıcı olarak silinecek. Emin misiniz?</p>
          <div className="flex gap-2 justify-end">
            <Button variant="outline" onClick={() => setSilOnay(null)}>İptal</Button>
            <Button className="bg-red-600 hover:bg-red-700 text-white" onClick={silOnayla}><Trash2 size={14} className="mr-1" /> Sil</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Slip görüntüleyici ORTAK BİLEŞENDE — Araç Bakım'daki fatura/foto
          penceresiyle birebir aynı davranış. İki ayrı kopya tutulurken biri
          düzelip öteki eski kalıyordu. */}
      <BelgeGoruntule url={slipGoster} onKapat={() => setSlipGoster(null)} baslik="Slip Görüntüle" />

      {/* "HARCAMAYA İLİŞKİN BAKIM KAYDI BU MU?" — sayaç girilir girilmez önüne gelir.
          Satır içi kırmızı uyarı yeterli değildi: kasa defterine gideri giren kişi
          onu görmeden "Kaydet"e basıp ikinci bir bakım kaydı açabiliyordu.
          Kayıt, Araç Bakım listesindeki göz ikonunun açtığı pencereyle AYNI
          görünümde (components/shared/bakim-detay-govde) — oraya bakan kişi
          burada da aynı şeyi görsün. */}
      <Dialog open={bakimSoruAcik} onOpenChange={setBakimSoruAcik}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base">Harcamaya ilişkin bakım kaydı bu mu?</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <p className="text-xs text-gray-600">
              <strong>{bakimAracPlaka}</strong> aracında{" "}
              <strong>{dBakimKm ? Number(dBakimKm).toLocaleString("tr-TR") : ""} {bakimSayacTipi === "saat" ? "saat" : "km"}</strong>{" "}
              civarında (±{ESLESME_ESIK[bakimSayacTipi].toLocaleString("tr-TR")}) kayıtlı bakım.
              Aynı iş ise <strong>yeni kayıt açılmaz</strong>, ödeme bu kayda işlenir.
            </p>

            {/* Birden çok eşleşme varsa önce hangisi olduğu seçilir; tek kayıtta
                seçim zaten belli, doğrudan görünür. */}
            {bakimEslesen.length > 1 && (
              <div className="flex flex-wrap gap-1">
                {bakimEslesen.map((e, i) => (
                  <button
                    key={e.kayit.id}
                    type="button"
                    onClick={() => setBakimSoruSecili(e.kayit.id)}
                    className={"rounded-full border px-2 py-0.5 text-[11px] " + (
                      (bakimSoruSecili || bakimEslesen[0]?.kayit.id) === e.kayit.id
                        ? "border-[#1E3A5F] bg-[#1E3A5F] text-white"
                        : "border-gray-300 bg-white text-gray-600 hover:bg-gray-50")}
                  >
                    {i + 1}. {e.kayit.bakim_tarihi.split("-").reverse().join(".")}
                  </button>
                ))}
              </div>
            )}

            {bakimSoruKayit && (
              <div className="rounded-lg border border-gray-200 p-3">
                <BakimDetayBaslik kayit={bakimSoruKayit} />
                <BakimDetayGovde kayit={bakimSoruKayit} />
              </div>
            )}

            {/* DÜĞME YERLERİ (15.12.2026): solda "Hayır, yeni bakım kaydı aç",
                sağda "Evet, bu bakım kaydı". Telefonda alt alta — uzun metin 375
                piksele yan yana sığmıyor, düğme pencerenin dışına taşıyordu. */}
            <div className="flex flex-col-reverse sm:flex-row sm:justify-between gap-2 pt-1">
              <Button
                variant="outline"
                onClick={() => {
                  setDBakimKaydiId("");
                  setBakimYeniOnayli(true);
                  setBakimSoruAcik(false);
                }}
                className="w-full sm:w-auto"
              >
                Hayır, yeni bakım kaydı aç
              </Button>
              <Button
                onClick={() => {
                  if (bakimSoruKayit) setDBakimKaydiId(bakimSoruKayit.id);
                  setBakimYeniOnayli(false);
                  setBakimSoruAcik(false);
                }}
                className="w-full sm:w-auto"
              >
                Evet, bu bakım kaydı
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}