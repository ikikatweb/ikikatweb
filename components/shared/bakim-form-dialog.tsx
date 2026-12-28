// BAKIM / TAMİRAT / YEDEK PARÇA FORMU — ortak pencere.
//
// NEDEN AYRI BİLEŞEN: Form Araç Bakım sayfasının içindeydi; ana ekrandaki "Yaklaşan Araç
// Bakımları" kutusundan kayıt açmak için sayfayı DEĞİŞTİRMEK gerekiyordu. Artık iki yer de
// AYNI formu kullanıyor — kopya yok, bir yerde düzeltilen her şey ikisinde de geçerli.
//
// Veri DIŞARIDAN gelir (araçlar, personeller): iki sayfa da bunları zaten yüklüyor,
// bileşen aynı sorguları ikinci kez yapmasın.
//
// Kaydedildikten sonra çağıran taraf kendi listesini tazeler (onKaydedildi).
"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  insertAracBakim, updateAracBakim, uploadBakimDosyalar, getSayacTabani,
} from "@/lib/supabase/queries/arac-bakim";
import type { SayacTabani } from "@/lib/supabase/queries/arac-bakim";
import { updateArac } from "@/lib/supabase/queries/araclar";
import { useAuth } from "@/hooks";
import type { AracBakimWithArac, AracBakimTipi, ParcaSecimi, ParcaSecimTipi } from "@/lib/supabase/types";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, sadeceDugmeyleKapan } from "@/components/ui/dialog";
import { ChevronDown, Download, Lock, Search } from "lucide-react";
import { formatParaInput, parseParaInput } from "@/lib/utils/para-format";
import { trAramaNormalize } from "@/lib/utils/isim";
import toast from "react-hot-toast";
import { toastSuresi } from "@/lib/utils/toast-sure";
import { dosyaUrl } from "@/lib/utils/dosya-url";
import { gunEkle, yerelBugun } from "@/lib/utils/tarih";

/** Bakım aralığının gün karşılığı tanımlı değilse varsayılan (1 yıl). */
const VARSAYILAN_ARALIK_GUN = 365;

const selectClass = "h-9 rounded-lg border border-input bg-white px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/50";

export function tipEtiket(tip: string | null | undefined): string {
  return tip === "tamirat" ? "Tamirat" : tip === "yedek_parca" ? "Yedek Parça" : "Bakım";
}

function dosyaAd(url: string): string {
  try {
    const ad = decodeURIComponent(url.split("/").pop() ?? "");
    return ad.replace(/^\d+-/, "") || "dosya";
  } catch { return "dosya"; }
}

/**
 * Verilen tarihten N gün sonrası — sonraki bakım tarihinin varsayılanı.
 *
 * Eskiden `new Date(tarih + "T00:00:00")` + `toISOString()` kullanıyordu: yerel gece
 * yarısı UTC'de önceki günün 21:00'ı olduğu için sonuç HER ZAMAN bir gün erkendi.
 */
function gunSonra(tarih: string, gun: number): string {
  return gunEkle(tarih, gun);
}

function hataMesaji(err: unknown): string {
  if (err && typeof err === "object" && "message" in err) return String((err as { message: unknown }).message);
  return String(err);
}

/** Yeni kayıt açılırken önden doldurulacaklar (kasa defteri bağlantısı, ana ekran sağ tık…). */
export type BakimFormAcilis = {
  tip?: AracBakimTipi;
  aracId?: string;
  /** Kasa defterinde sorulan sayaç — burada tekrar sorulmaz, oradaki değerle gelir. */
  km?: string;
  tarih?: string;
  tutar?: string;
  detay?: string;
  kasaId?: string | null;
  faturaUrl?: string | null;
  odemeYapildi?: boolean;
};

type Props = {
  acik: boolean;
  onKapat: () => void;
  /** Kaydedildikten sonra çağıranın listesini tazelemesi için. */
  onKaydedildi: () => void | Promise<void>;
  // YAPISAL ASGARİ: bileşen aracın yalnız bu alanlarını okuyor. Tam AracWithRelations
  // istenirse ana ekran gibi dar sorgu kullanan çağıranlar bağlanamıyor.
  araclar: {
    id: string; tip: string; plaka: string;
    marka?: string | null; model?: string | null; cinsi?: string | null; durum?: string | null;
    sayac_tipi?: string | null; guncel_gosterge?: number | null;
    bakim_araligi?: number | null; bakim_araligi_gun?: number | null;
    // Önerilen bakım elemanları — çağıran sorgusunda yoksa kutu "girilmemiş" der.
    bakim_elemanlari?: { ad: string; deger: string }[] | null;
  }[];
  personeller: { id: string; ad_soyad: string; durum?: string | null }[];
  /** Servis/tamirci adı önerileri (geçmiş kayıtlardan). */
  servisOnerileri?: string[];
  /** Dolu ise DÜZENLEME; boşsa yeni kayıt. */
  duzenle?: AracBakimWithArac | null;
  /** Yeni kayıtta önden doldurulacaklar. */
  acilis?: BakimFormAcilis;
  yEkle: boolean;
  yDuzenle: boolean;
};

// TAKILAN PARÇA CİNSİ — üç seçenek, biri seçili. "Değişmedi" de bir cevaptır:
// o bakımda o filtre hiç değişmemiş olabilir; boş bırakmakla aynı şey değil,
// o yüzden seçim zorunlu ve "boş" diye bir durum yok.
const PARCA_SECENEK: { deger: ParcaSecimTipi; etiket: string; secili: string }[] = [
  { deger: "orijinal",   etiket: "Orijinal",   secili: "border-emerald-500 bg-emerald-50 text-emerald-700" },
  { deger: "yan_sanayi", etiket: "Yan sanayi", secili: "border-amber-500 bg-amber-50 text-amber-700" },
  { deger: "degismedi",  etiket: "Değişmedi",  secili: "border-gray-400 bg-gray-100 text-gray-700" },
];

// SORULAN ÜÇ FİLTRE. Yalnız bunlar: soru "orijinal mi takıldı" sorusu ve bu üçü
// her bakımda elden geçiyor. ARAÇ KARTINDAKİ ELEMAN LİSTESİ BURAYA KARIŞMAZ —
// motor yağı, şanzıman filtresi, kurutucu orada bilgi olarak durur, seçim istemez.
// Kartta yazmasalar da sorulur: 50 öz mal aracın 25'inde kart boş, filtre numaraları
// yetkili servisten toplanmayı bekliyor; kart boş diye soru sorulmazsa o araçlarda
// "ne takıldı" hiç kayıt altına alınmıyor demektir.
const SABIT_PARCALAR = ["Yağ filtresi", "Yakıt filtresi", "Hava filtresi"];

// ADIMLAR — YALNIZ DAR EKRANDA. Form telefonda tek sayfa olarak çok uzundu;
// kullanıcı kaydırırken hangi alanı doldurduğunu kaybediyordu. Geniş ekranda
// hepsi eskisi gibi tek sayfa durur: orada kaydırma zaten sorun değil ve
// alanları adım adım aramak işi yavaşlatır.
const ADIM_BASLIK = ["Araç ve tarih", "Kim ve tutar", "Yapılan iş", "Dosya ve sonraki bakım"];
const SON_ADIM = ADIM_BASLIK.length;

// Dar ekran mı? useSyncExternalStore: efekt içinde setState yok (lint kuralı),
// sunucuda masaüstü kabul edilir — ilk çizimde form bölünmüş görünmesin.
function useDarEkran(): boolean {
  return useSyncExternalStore(
    (degisti) => {
      const m = window.matchMedia("(max-width: 639px)");
      m.addEventListener("change", degisti);
      return () => m.removeEventListener("change", degisti);
    },
    () => window.matchMedia("(max-width: 639px)").matches,
    () => false,
  );
}

export default function BakimFormDialog({
  acik, onKapat, onKaydedildi, araclar, personeller, servisOnerileri = [],
  duzenle = null, acilis, yEkle, yDuzenle,
}: Props) {
  const { kullanici } = useAuth();

  const [editId, setEditId] = useState<string | null>(null);
  const [dTip, setDTip] = useState<AracBakimTipi>("bakim");
  const [dAracId, setDAracId] = useState("");
  const [dTarih, setDTarih] = useState("");
  const [dYaptiranId, setDYaptiranId] = useState("");
  const [dServisTamirci, setDServisTamirci] = useState("");
  const [dTutar, setDTutar] = useState("");
  /* TUTAR DURUMU. "belirsiz" = fatura gelmedi, rakam henüz bilinmiyor; kayıtta
     tutar NULL kalır ve kasa defterinden ödeme girilince oradaki rakam buraya
     yazılır. "ucretsiz" = garanti / bedelsiz iş, tutar 0. Bu ikisi yokken
     83 kaydın 28'ine "bilmiyorum" yerine 1 TL yazılmıştı; o 1 TL'ler
     toplamlara da giriyordu. */
  // "" = HENUZ SECILMEDI. Acilista hicbiri secili gelmez: kullanici ucretin
  // belli olup olmadigina kendi karar versin. Onceden "tutar" secili geliyordu,
  // bu yuzden rakami bilmeyen kullanici kutuya 1 TL yazip gecistiriyordu.
  const [dTutarDurum, setDTutarDurum] = useState<"" | "tutar" | "ucretsiz" | "belirsiz">("");
  // Secmeden Kaydet'e basilinca true olur: uc dugme KIRMIZIYA doner. Acilista
  // hicbir uyari yok, kullanici once formu doldursun.
  const [tutarUyari, setTutarUyari] = useState(false);
  const [dOdemeYapildi, setDOdemeYapildi] = useState(false);
  const [dOdeyenId, setDOdeyenId] = useState("");
  const [dOdeyenAdi, setDOdeyenAdi] = useState("");
  const [dKaynakKasaId, setDKaynakKasaId] = useState<string | null>(null);
  const [dKm, setDKm] = useState("");
  const [dDetay, setDDetay] = useState("");
  const [dSonrakiKm, setDSonrakiKm] = useState("");
  const [dSonrakiTarih, setDSonrakiTarih] = useState("");
  // Kullanıcı sonraki bakım alanlarına ELLE dokundu mu? Dokunduysa araç kartındaki
  // aralıktan gelen otomatik değer onun yazdığını EZMEZ (istisna her zaman olur).
  const [dSonrakiKmElle, setDSonrakiKmElle] = useState(false);
  const [dSonrakiTarihElle, setDSonrakiTarihElle] = useState(false);
  // ESKİ KAYITTA HEDEF ARALIKLA TUTMUYOR: araç kartındaki aralık o kayıttan sonra
  // değişmiş olabilir. Alan yine KİLİTLİ gelir ama kayıtlı değer korunur ve farkı
  // söyleriz — bir tutarı düzeltmek için açılan kayıtta hedef sessizce değişmesin.
  const [dSonrakiKmKayitli, setDSonrakiKmKayitli] = useState(false);
  const [dSonrakiTarihKayitli, setDSonrakiTarihKayitli] = useState(false);
  const [dFaturaYeni, setDFaturaYeni] = useState<File[]>([]);
  const [dFaturaMevcut, setDFaturaMevcut] = useState<string[]>([]);
  const [dIsFotoYeni, setDIsFotoYeni] = useState<File[]>([]);
  const [dIsFotoMevcut, setDIsFotoMevcut] = useState<string[]>([]);
  const [dialogLoading, setDialogLoading] = useState(false);
  const [dAracAra, setDAracAra] = useState("");
  const [dAracAcik, setDAracAcik] = useState(false);
  // Takılan parça cinsi: eleman adı -> seçim. Araç kartındaki eleman adı anahtar;
  // kaydederken ad da birlikte yazılır, araç kartı sonradan değişse bile geçmiş bozulmaz.
  const [dParca, setDParca] = useState<Record<string, ParcaSecimTipi>>({});
  // Yan sanayide takılan markanın adı (parça adı -> marka). Yalnız "Yan sanayi"
  // seçiliyken anlamlı; başka seçeneğe geçilince temizlenir.
  const [dParcaMarka, setDParcaMarka] = useState<Record<string, string>>({});
  // Marka soran küçük pencere: hangi parça için açık + o anki yazı.
  const [markaParca, setMarkaParca] = useState<string | null>(null);
  const [markaMetin, setMarkaMetin] = useState("");
  // Bakım elemanları kutusu KAPALI açılır: her kayıtta okunan bir liste değil,
  // lazım olunca açılıp bakılan bir bilgi. Parça SEÇİMİ bu kutunun içinde değil.
  const [dElemanAcik, setDElemanAcik] = useState(false);
  const [dAdim, setDAdim] = useState(1);
  // Kasa defterinden ARAÇ VE SAYAÇ dolu geldiğinde, aşağıdaki "araç değişince sayaç
  // kutusu boşalır" kuralı o sayacı hemen siliyordu. Açılışta kurulan araç için kural
  // BİR KEZ atlanır.
  const acilisAracRef = useRef("");
  // SAYAÇ GERİ GİDEMEZ. O araçta, o tarihte sayacın en az kaç olduğu
  // (lib/supabase/queries/arac-bakim → getSayacTabani); kutuya bundan düşük
  // bir değer yazılırsa kayıt durur.
  const [dTaban, setDTaban] = useState<SayacTabani | null>(null);
  // Taban OKUNAMADIYSA sessizce geçilmez: kontrolün yapılamadığı ekranda yazar.
  const [dTabanHata, setDTabanHata] = useState<string | null>(null);
  // Tek meşru istisna: sayaç değişmiş / sıfırlanmış olabilir (saat makinesinde motor
  // değişimi, kilometre saati değişimi). Elle işaretlenir, kendiliğinden gelmez.
  const [dSayacDegisti, setDSayacDegisti] = useState(false);
  const darEkran = useDarEkran();

  // PENCERE AÇILDIĞINDA alanları kur: düzenleme kaydı varsa ondan, yoksa açılış
  // değerlerinden. Kapalıyken dokunulmaz ki kapanış sırasında alanlar boşalmasın.
  useEffect(() => {
    if (!acik) return;
    setDAracAra(""); setDAracAcik(false); setDialogLoading(false);
    if (duzenle) {
      setEditId(duzenle.id);
      setDTip((duzenle.tip ?? "bakim") as AracBakimTipi);
      setDAracId(duzenle.arac_id);
      setDTarih(duzenle.bakim_tarihi);
      setDYaptiranId(duzenle.yaptiran_id ?? "");
      setDServisTamirci(duzenle.servis_tamirci ?? "");
      setDTutar(duzenle.tutar != null && duzenle.tutar !== 0 ? formatParaInput(duzenle.tutar.toFixed(2).replace(".", ",")) : "");
      setDTutarDurum(duzenle.tutar == null ? "belirsiz" : duzenle.tutar === 0 ? "ucretsiz" : "tutar");
      setDOdemeYapildi(!!duzenle.odeme_yapildi || !!duzenle.odeyen_id || !!duzenle.odeyen_adi);
      setDOdeyenId(duzenle.odeyen_id ?? "");
      setDOdeyenAdi(duzenle.odeyen_adi ?? "");
      setDKaynakKasaId(duzenle.kaynak_kasa_id ?? null);
      setDKm(duzenle.km != null ? String(duzenle.km) : "");
      setDDetay(duzenle.detay ?? "");
      setDSonrakiKm(duzenle.sonraki_bakim_km != null ? String(duzenle.sonraki_bakim_km) : "");
      setDSonrakiTarih(duzenle.sonraki_bakim_tarihi ?? "");
      // DÜZENLEMEDE DE KİLİTLİ AÇILIR. Kayıtlı değer aralıktan çıkanla tutmuyorsa yine
      // kilitli gelir ama KAYITLI DEĞER KORUNUR (aşağıda farkı yazıyoruz): aralık sonradan
      // değişmiş olabilir, eski kaydı açıp kapatmak geçmişi sessizce değiştirmesin.
      {
        const arac = araclar.find((a) => a.id === duzenle.arac_id);
        const aralik = arac?.bakim_araligi ?? null;
        const aralikGun = arac?.bakim_araligi_gun ?? null;
        const kmHesap = aralik != null && duzenle.km != null ? Math.round(duzenle.km + aralik) : null;
        const tarihHesap = duzenle.bakim_tarihi ? gunSonra(duzenle.bakim_tarihi, aralikGun ?? VARSAYILAN_ARALIK_GUN) : null;
        setDSonrakiKmElle(false);
        setDSonrakiTarihElle(false);
        setDSonrakiKmKayitli(kmHesap != null && duzenle.sonraki_bakim_km != null && duzenle.sonraki_bakim_km !== kmHesap);
        setDSonrakiTarihKayitli(tarihHesap != null && !!duzenle.sonraki_bakim_tarihi && duzenle.sonraki_bakim_tarihi !== tarihHesap);
      }
      setDFaturaYeni([]);
      const mevcutFatura: string[] = Array.isArray(duzenle.fatura_urls) && duzenle.fatura_urls.length > 0
        ? duzenle.fatura_urls
        : (duzenle.fatura_url ? [duzenle.fatura_url] : []);
      setDFaturaMevcut(mevcutFatura);
      setDIsFotoYeni([]);
      setDIsFotoMevcut(Array.isArray(duzenle.is_foto_urls) ? duzenle.is_foto_urls : []);
      {
        const kayitli: Record<string, ParcaSecimTipi> = {};
        const markalar: Record<string, string> = {};
        for (const x of (duzenle.parca_secimleri ?? [])) {
          if (!x?.ad) continue;
          kayitli[x.ad] = x.secim;
          if (x.marka) markalar[x.ad] = x.marka;
        }
        setDParca(kayitli);
        setDParcaMarka(markalar);
      }
      setMarkaParca(null); setMarkaMetin("");
      setDElemanAcik(false);
      setDAdim(1);
      return;
    }
    setEditId(null);
    setDTip(acilis?.tip ?? "bakim");
    setDAracId(acilis?.aracId ?? "");
    acilisAracRef.current = acilis?.aracId && acilis?.km ? acilis.aracId : "";
    setDTarih(acilis?.tarih || yerelBugun());
    setDYaptiranId("");
    setDServisTamirci("");
    setDTutar(acilis?.tutar ?? "");
    setDTutarDurum("");
    setTutarUyari(false);
    setDKm(acilis?.km ?? "");
    setDDetay(acilis?.detay ?? "");
    setDOdemeYapildi(!!acilis?.odemeYapildi);
    setDOdeyenId(acilis?.odemeYapildi ? (kullanici?.id ?? "") : "");
    setDOdeyenAdi(acilis?.odemeYapildi ? (kullanici?.ad_soyad ?? "") : "");
    setDKaynakKasaId(acilis?.kasaId ?? null);
    setDSonrakiKm(""); setDSonrakiTarih("");
    setDSonrakiKmElle(false); setDSonrakiTarihElle(false);
    setDSonrakiKmKayitli(false); setDSonrakiTarihKayitli(false);
    setDFaturaYeni([]); setDFaturaMevcut(acilis?.faturaUrl ? [acilis.faturaUrl] : []);
    setDIsFotoYeni([]); setDIsFotoMevcut([]);
    setDParca({}); setDParcaMarka({}); setDElemanAcik(false); setDAdim(1);
    setDTaban(null); setDTabanHata(null); setDSayacDegisti(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [acik]);

  const seciliArac = useMemo(() => araclar.find((x) => x.id === dAracId) ?? null, [dAracId, araclar]);
  const seciliAracSayacTipi = useMemo(() => (seciliArac?.sayac_tipi ?? "km") as "km" | "saat", [seciliArac]);
  const seciliAracGuncelKm = seciliArac?.guncel_gosterge ?? null;
  const ozMalAraclar = useMemo(() => araclar.filter((a) => a.tip === "ozmal"), [araclar]);

  // Kartta YAZILI olanlar — tamirat / yedek parçada yalnız bilgi olarak gösterilir.
  const kartElemanlari = useMemo(
    () => (seciliArac?.bakim_elemanlari ?? []).filter((x) => x && x.deger && String(x.deger).trim()),
    [seciliArac],
  );
  // Seçim yalnız BAKIM kaydında zorunlu. Tamiratta ve yedek parçada araç kartındaki
  // filtre listesiyle ilgisi olmayan iş yapılıyor olabilir; orada liste bilgi amaçlı durur.
  const parcaGerekli = dTip === "bakim" && !!seciliArac;
  const parcaEksik = useMemo(
    () => (parcaGerekli ? SABIT_PARCALAR.filter((ad) => !dParca[ad]).length : 0),
    [parcaGerekli, dParca],
  );
  const servisTamirciOnerileri = servisOnerileri;

  // BAKIM ARALIĞI ARAÇ KARTINDAN (sql/arac_bakim_araligi.sql): iş makinesinde saat,
  // araçta km. Tanımlı değilse öneri YAPILMAZ — eskiden yalnız iş makinesine koda gömülü
  // 250 saat öneriliyordu, km'li araçta hiçbir şey yoktu ve hedef her kayıtta elle
  // yazıldığı için aralık kayıttan kayda oynuyordu.
  const bakimAraligi = seciliArac?.bakim_araligi ?? null;
  const bakimAraligiGun = seciliArac?.bakim_araligi_gun ?? null;

  // ARAÇ DEĞİŞİNCE SAYAÇ KUTUSU BOŞALIR. Eskiden aracın bugünkü göstergesi kutuya
  // YAZILIYORDU; kullanıcı dokununca rakam seçili geliyor, üstüne yazmak için önce onu
  // silmek gerekiyordu ve yazılı duran değer "ben girdim" sanılıyordu. Artık değer
  // kutuya değil ÖRNEK olarak (placeholder) konuyor — Servis/Tamirci alanındaki gibi.
  // Boş bırakılamaz: kaydederken "Mevcut km / saat zorunludur" uyarısı çıkar.
  useEffect(() => {
    if (!editId && seciliArac) {
      if (acilisAracRef.current && acilisAracRef.current === dAracId) {
        acilisAracRef.current = "";
        return;
      }
      setDKm("");
      // Araç değişti: "elle yazdım" bayrağı da düşer, yoksa önceki araçta hedefe
      // dokunan kişi yeni araçta hiç öneri alamazdı.
      setDSonrakiKmElle(false);
    }
  }, [dAracId, editId]); // eslint-disable-line react-hooks/exhaustive-deps

  // SAYAÇ TABANI — araç ya da tarih değişince yeniden sorulur. Taban tarihe bağlı
  // olduğu için "bugünkü gösterge" ile karşılaştırmak YETMEZ: kayıtların dörtte biri
  // geriye dönük giriliyor, bugünkü rakam o girişleri haksız yere engellerdi.
  useEffect(() => {
    if (!acik || dTip === "yedek_parca" || !dAracId || !dTarih) {
      setDTaban(null); setDTabanHata(null);
      return;
    }
    let iptal = false;
    setDTabanHata(null);
    getSayacTabani(dAracId, dTarih, editId)
      .then((t) => { if (!iptal) setDTaban(t); })
      .catch((e) => {
        // SESSİZ GEÇİLMEZ: kontrol yapılamadıysa kullanıcı bunu ekranda görmeli,
        // yoksa "kontrol var" sanıp hatalı rakamı kaydeder.
        if (iptal) return;
        setDTaban(null);
        setDTabanHata(hataMesaji(e));
      });
    return () => { iptal = true; };
  }, [acik, dAracId, dTarih, dTip, editId]);

  // Araç ya da tarih değişti: "sayaç değişti" işareti düşer — bir araçta verilen
  // istisna diğerine taşınmasın.
  useEffect(() => { setDSayacDegisti(false); }, [dAracId, dTarih]);

  /** Kutuya yazılan sayaç değeri (rakam dizisinden sayıya). */
  const girilenKm = useMemo(() => {
    if (!dKm.trim()) return null;
    const n = parseInt(dKm.replace(/\D/g, ""), 10);
    return Number.isNaN(n) ? null : n;
  }, [dKm]);

  // Girilen değer tabandan DÜŞÜK mü? "Sayaç değişti" işaretliyse istisna geçerli.
  const sayacGeride = dTip !== "yedek_parca" && girilenKm != null
    && dTaban != null && girilenKm < dTaban.deger;
  const kmEngeli = sayacGeride && !dSayacDegisti;

  /** Tabandan düşük giriş için tek cümlelik uyarı — toast ve kutu altı aynı metni kullanır. */
  const kmHataMetni = useMemo(() => {
    if (!dTaban) return null;
    const birim = seciliAracSayacTipi === "saat" ? "saat" : "km";
    const deger = `${dTaban.deger.toLocaleString("tr-TR")} ${birim}`;
    if (!dTaban.tarih) return `Sayaç geri gidemez: araç kartında yazan son değer ${deger}.`;
    const gun = dTaban.tarih.split("-").reverse().join(".");
    return `Sayaç geri gidemez: bu araç ${gun} tarihinde zaten ${deger} idi (${dTaban.kaynak}).`;
  }, [dTaban, seciliAracSayacTipi]);

  // SIRADAKİ BAKIM = BU BAKIMDA OKUNAN DEĞER + ARALIK.
  // Taban güncel gösterge değil, FORMA YAZILAN km/saat: bakım dünkü sayaçla yapılmış
  // olabilir, hedef de ona göre kurulmalı. Kullanıcı alana elle dokunduysa karışılmaz.
  useEffect(() => {
    if (dSonrakiKmElle || dSonrakiKmKayitli) return;
    if (dTip !== "bakim" || bakimAraligi == null) return;
    const okunan = dKm ? parseInt(dKm.replace(/\D/g, ""), 10) : null;
    if (okunan == null || Number.isNaN(okunan)) return;
    setDSonrakiKm(String(Math.round(okunan + bakimAraligi)));
  }, [dKm, dTip, bakimAraligi, dSonrakiKmElle, dSonrakiKmKayitli]);

  // Sonraki bakım durumu: geçti / yaklaştı / normal (yalnızca bakım). Eşik birime göre: saat→50, km→500.
  const sonrakiKmDurum = useMemo(() => {
    if (dTip !== "bakim") return "normal" as const;
    const sonraki = dSonrakiKm ? parseInt(dSonrakiKm.replace(/\D/g, ""), 10) : null;
    const guncel = seciliAracGuncelKm;
    if (sonraki == null || guncel == null) return "normal" as const;
    if (guncel >= sonraki) return "gecti" as const;
    const yaklasikEsik = seciliAracSayacTipi === "saat" ? 50 : 500;
    if (sonraki - guncel <= yaklasikEsik) return "yaklasti" as const;
    return "normal" as const;
  }, [dTip, dSonrakiKm, seciliAracGuncelKm, seciliAracSayacTipi]);

  // HEDEF ELLE YAZILMAZ (30.11.2026): araç kartındaki bakım aralığından hesaplanır, alan
  // kilitli durur. Kilit DÜZENLEMEDE DE geçerli (30.11.2026): eski bir kaydı açınca alan
  // serbest geliyordu, oysa hedef orada da aralıktan gelmeli. Kayıtlı değer aralıktan
  // çıkanla tutmuyorsa alan açık açılır (yukarıdaki yükleme bloğu), bilerek konmuş bir
  // değer sessizce ezilmesin. Km'de kilit aralık tanımlıysa var — tanımlı değilse
  // hesaplanacak bir şey yok, elle yazılır.
  const sonrakiKmKilitli = dTip === "bakim" && bakimAraligi != null && !dSonrakiKmElle;
  const sonrakiTarihKilitli = dTip === "bakim" && !dSonrakiTarihElle;

  // Kayıtlı değer korunurken "bugünkü aralıkla hesaplansa ne olurdu" — farkı görünür kılar.
  const aralikHesapKm = useMemo(() => {
    if (bakimAraligi == null || !dKm) return null;
    const okunan = parseInt(dKm.replace(/\D/g, ""), 10);
    return Number.isNaN(okunan) ? null : Math.round(okunan + bakimAraligi);
  }, [dKm, bakimAraligi]);

  // Km kutusunun rengi: kilitliyken de aynı uyarı renkleri geçerli (geçti / yaklaştı).
  const sonrakiKmRenk =
    sonrakiKmDurum === "gecti"
      ? "border-red-500 bg-red-50 text-red-700 font-semibold"
      : sonrakiKmDurum === "yaklasti"
        ? "border-amber-500 bg-amber-50 text-amber-800"
        : "border-gray-200 bg-gray-50 text-gray-700";

  // Sonraki bakım TARİHİ: düzenlemede dokunulmaz; bakımda "bakım tarihi + araç kartındaki
  // gün" (tanımlı değilse 365) olarak yeniden hesaplanır; tamirat/yedek parçada temizlenir.
  // Elle dokunulduysa ezilmez.
  useEffect(() => {
    if (dTip !== "bakim") {
      if (dSonrakiTarih) setDSonrakiTarih("");
      return;
    }
    if (!dTarih || dSonrakiTarihElle || dSonrakiTarihKayitli) return;
    setDSonrakiTarih(gunSonra(dTarih, bakimAraligiGun ?? VARSAYILAN_ARALIK_GUN));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dTarih, dTip, bakimAraligiGun, dSonrakiTarihElle, dSonrakiTarihKayitli]);

  // ADIM DOĞRULAMASI — "İleri" dendiğinde o adımın alanlarına bakar. Eksik alan
  // kaydet'e kadar saklanmasın: kullanıcı dört adım sonra geri dönmek zorunda kalıyor.
  // Metinler kaydet() ile birebir aynı; iki ayrı doğruluk olmasın diye tek kaynak.
  function adimHatasi(adim: number): string | null {
    if (adim === 1) {
      if (!dAracId) return "Araç seçin.";
      if (!dTarih) return "Tarih girin.";
      return null;
    }
    if (adim === 2) {
      if ((dTip === "bakim" || dTip === "tamirat") && !dYaptiranId) return "Yaptıran kişi zorunludur.";
      if ((dTip === "bakim" || dTip === "tamirat") && !dKm.trim()) return "Mevcut km / saat zorunludur.";
      if (kmEngeli && kmHataMetni) return kmHataMetni;
      if (!dTutarDurum) { setTutarUyari(true); return "Tutar için \"Tutar gir\", \"Ücretsiz\" ya da \"Ücreti belli değil\" seçin."; }
      if (dTutarDurum === "tutar") {
        const t = dTutar ? parseParaInput(dTutar) : null;
        if (t == null || t <= 0) return "Tutar zorunludur — bilinmiyorsa \"Ücreti belli değil\" seçin.";
      }
      if (!dServisTamirci.trim()) return dTip === "yedek_parca" ? "Yedek parçacı zorunludur." : "Servis / Tamirci zorunludur.";
      return null;
    }
    if (adim === 3) {
      if (!dDetay.trim()) return dTip === "yedek_parca" ? "Alınan yedek parça zorunludur." : "Yapılan işin detayı zorunludur.";
      if (parcaGerekli && parcaEksik > 0) return `${parcaEksik} parça için orijinal / yan sanayi / değişmedi seçilmedi.`;
      return null;
    }
    if (adim === 4) {
      if (dTip === "bakim" && !dSonrakiKm.trim()) return "Bakım yapılacak km / saat zorunludur.";
      return null;
    }
    return null;
  }

  function ileri() {
    const hata = adimHatasi(dAdim);
    if (hata) { toast.error(hata); return; }
    setDAdim((a) => Math.min(SON_ADIM, a + 1));
  }

  // Kaydedilecek parça listesi: ARAÇ KARTININ O ANKİ KOPYASI. Araç kartından bir
  // eleman sonradan silinse bile bu bakımda ne takıldığı kayıtta kalır.
  function parcaPayload(): ParcaSecimi[] {
    if (!parcaGerekli) return [];
    return SABIT_PARCALAR.map((ad) => ({
      ad,
      secim: dParca[ad],
      // Marka YALNIZ yan sanayide kaydedilir; orijinale dönülmüşse eski marka
      // kayda sızmasın.
      marka: dParca[ad] === "yan_sanayi" ? (dParcaMarka[ad]?.trim() || null) : null,
    }));
  }

  // Dar ekranda yalnız o anki adım görünür; geniş ekranda hepsi (eski tek sayfa).
  // GİZLEME, SÖKME DEĞİL: alanlar DOM'da kalır, adımlar arasında gidip gelirken
  // yazılan hiçbir şey kaybolmaz ve araç arama kutusu sıfırlanmaz.
  const adimSinif = (n: number) => (darEkran && dAdim !== n ? "hidden" : "space-y-2");

  /** Yüklenmiş ekler artık kayıtta duruyor — "kaydedince yüklenecek" listesinden
   *  düşürülür. Düşürülmezse tekrar denemede AYNI dosya ikinci kez yükleniyor;
   *  28.12.2026'da tek bir bakımın altında aynı faturanın sekiz kopyası birikmişti. */
  function yuklenenleriDusur(fatura: string[], isFoto: string[]) {
    setDFaturaMevcut(fatura); setDFaturaYeni([]);
    setDIsFotoMevcut(isFoto); setDIsFotoYeni([]);
  }

  async function kaydet() {
    if (editId ? !yDuzenle : !yEkle) { toast.error(editId ? "Düzenleme yetkiniz yok." : "Ekleme yetkiniz yok."); return; }
    if (!dAracId) { toast.error("Araç seçin."); return; }
    if (!dTarih) { toast.error("Tarih girin."); return; }
    if (!dDetay.trim()) { toast.error(dTip === "yedek_parca" ? "Alınan yedek parça zorunludur." : "Yapılan işin detayı zorunludur."); return; }
    // "belirsiz" NULL gider (kasa sonradan doldurur), "ucretsiz" 0 gider.
    const tutar = dTutarDurum === "belirsiz" ? null
      : dTutarDurum === "ucretsiz" ? 0
      : (dTutar ? parseParaInput(dTutar) : null);
    const km = dTip === "yedek_parca" ? null : (dKm ? parseInt(dKm.replace(/\D/g, ""), 10) : null);
    const sonrakiKm = dTip === "bakim" && dSonrakiKm ? parseInt(dSonrakiKm.replace(/\D/g, ""), 10) : null;
    const sonrakiTarih = dTip === "bakim" ? (dSonrakiTarih || null) : null;
    if (!dTutarDurum) {
      setTutarUyari(true);
      toast.error("Tutar için \"Tutar gir\", \"Ücretsiz\" ya da \"Ücreti belli değil\" seçin.");
      return;
    }
    if (dTutarDurum === "tutar" && (tutar == null || tutar <= 0)) {
      toast.error("Tutar zorunludur — bilinmiyorsa \"Ücreti belli değil\" seçin.");
      return;
    }
    if (!dServisTamirci.trim()) {
      toast.error(dTip === "yedek_parca" ? "Yedek parçacı zorunludur." : "Servis / Tamirci zorunludur.");
      return;
    }
    if (dTip === "bakim" || dTip === "tamirat") {
      if (!dYaptiranId) { toast.error("Yaptıran kişi zorunludur."); return; }
      if (!dKm.trim()) { toast.error("Mevcut km / saat zorunludur."); return; }
      // SAYAÇ GERİ GİDEMEZ — kutuya tabandan düşük yazılmışsa kayıt durur. Dar
      // ekranda alanın bulunduğu adıma götürüyoruz, kullanıcı uyarıyı görüp
      // "nerede" diye aramasın.
      if (kmEngeli && kmHataMetni) {
        setDAdim(2);
        toast.error(kmHataMetni, { duration: toastSuresi(8000) });
        return;
      }
    }
    if (dTip === "bakim" && !dSonrakiKm.trim()) {
      toast.error("Bakım yapılacak km / saat zorunludur.");
      return;
    }
    // PARÇA SEÇİMİ ZORUNLU. Dar ekranda seçimin bulunduğu adıma götürüyoruz;
    // uyarıyı görüp "nerede" diye aramasın.
    if (parcaGerekli && parcaEksik > 0) {
      setDAdim(3);
      toast.error(`${parcaEksik} parça için orijinal / yan sanayi / değişmedi seçilmedi.`);
      return;
    }
    const odemeYapildi = dOdemeYapildi;
    const odeyenId = dOdemeYapildi ? (dOdeyenId || kullanici?.id || null) : null;
    const odeyenAdi = dOdemeYapildi ? (dOdeyenAdi || kullanici?.ad_soyad || null) : null;
    const etiket = tipEtiket(dTip);

    setDialogLoading(true);
    try {
      if (editId) {
        await updateAracBakim(editId, {
          arac_id: dAracId, tip: dTip, bakim_tarihi: dTarih,
          yaptiran_id: dYaptiranId || null, yaptiran_adi: null,
          servis_tamirci: dServisTamirci.trim() || null,
          tutar, odeme_yapildi: odemeYapildi, odeyen_id: odeyenId, odeyen_adi: odeyenAdi,
          km, detay: dDetay.trim() || null,
          sonraki_bakim_km: sonrakiKm, sonraki_bakim_tarihi: sonrakiTarih,
          parca_secimleri: parcaPayload(),
        });
        const faturaYeniUrl = dFaturaYeni.length > 0 ? await uploadBakimDosyalar(dFaturaYeni, editId, "fatura") : [];
        const tumFatura = [...dFaturaMevcut, ...faturaYeniUrl];
        const isFotoYeniUrl = dIsFotoYeni.length > 0 ? await uploadBakimDosyalar(dIsFotoYeni, editId, "is-foto") : [];
        const tumIsFoto = [...dIsFotoMevcut, ...isFotoYeniUrl];
        await updateAracBakim(editId, {
          fatura_urls: tumFatura, fatura_url: tumFatura[0] ?? null, is_foto_urls: tumIsFoto,
        });
        yuklenenleriDusur(tumFatura, tumIsFoto);
        toast.success(`${etiket} kaydı güncellendi.`);
      } else {
        const result = await insertAracBakim({
          arac_id: dAracId, tip: dTip, bakim_tarihi: dTarih,
          yaptiran_id: dYaptiranId || null, yaptiran_adi: null,
          servis_tamirci: dServisTamirci.trim() || null,
          tutar, odeme_yapildi: odemeYapildi, odeyen_id: odeyenId, odeyen_adi: odeyenAdi,
          km, detay: dDetay.trim() || null,
          sonraki_bakim_km: sonrakiKm, sonraki_bakim_tarihi: sonrakiTarih,
          parca_secimleri: parcaPayload(),
          fatura_url: dFaturaMevcut[0] ?? null,
          fatura_urls: dFaturaMevcut,
          is_foto_urls: dIsFotoMevcut,
          kaynak_kasa_id: dKaynakKasaId || null,
          created_by: kullanici?.id ?? null,
        });
        // KAYIT AÇILDI. Bundan sonrası (ek yükleme) patlarsa pencere açık kalıyor;
        // kullanıcı Kaydet'e tekrar bastığında İKİNCİ bir kayıt açılmasın, aynı kayıt
        // güncellensin. 28.12.2026'da 4,1 MB'lık fotoğraf yüklenemeyince aynı bakım
        // arka arkaya DÖRT kez kaydedildi; kullanıcı hatayı görüyor ama kaydın çoktan
        // açıldığını göremiyordu.
        if (result.id) setEditId(result.id);
        if (result.id && (dFaturaYeni.length > 0 || dIsFotoYeni.length > 0)) {
          const faturaUrls = dFaturaYeni.length > 0 ? await uploadBakimDosyalar(dFaturaYeni, result.id, "fatura") : [];
          const isFotoUrls = dIsFotoYeni.length > 0 ? await uploadBakimDosyalar(dIsFotoYeni, result.id, "is-foto") : [];
          const tumFatura = [...dFaturaMevcut, ...faturaUrls];
          const tumIsFoto = [...dIsFotoMevcut, ...isFotoUrls];
          await updateAracBakim(result.id, {
            fatura_urls: tumFatura, fatura_url: tumFatura[0] ?? null, is_foto_urls: tumIsFoto,
          });
          yuklenenleriDusur(tumFatura, tumIsFoto);
        }
        toast.success(
          dKaynakKasaId
            ? `${etiket} kaydı eklendi. ✓ Kasa hareketine bağlandı (kasada tutar güncellenince burası da güncellenir).`
            : `${etiket} kaydı eklendi.`,
          { duration: toastSuresi(dKaynakKasaId ? 6000 : undefined) },
        );
      }
      // Aracın güncel göstergesi: yalnız girilen km mevcuttan BÜYÜKSE ilerletilir.
      // Geçmiş kayıt düzenlemek göstergeyi geri çekmesin.
      if (km != null && km > 0) {
        const aracObj = araclar.find((a) => a.id === dAracId);
        const mevcut = aracObj?.guncel_gosterge ?? 0;
        if (km > mevcut) {
          // SESSİZ YUTMA YOK: kayıt girildi ama aracın göstergesi eski kaldıysa
          // kullanıcı bunu başka yerden anlayamaz — yaklaşan bakım hesabı o değere bakıyor.
          try {
            await updateArac(dAracId, { guncel_gosterge: km });
          } catch (e) {
            console.error("Araç göstergesi güncellenemedi:", e);
            toast.error(
              `Kayıt eklendi ama aracın güncel Km / Saat değeri ${km.toLocaleString("tr-TR")} olarak güncellenemedi. Araç kartından elle düzeltin.`,
              { duration: toastSuresi(8000) },
            );
          }
        }
      }
      await onKaydedildi();
      onKapat();
    } catch (err) {
      console.error("Bakım kaydet hatası:", err);
      const msg = hataMesaji(err);
      if (dTip === "yedek_parca" && (msg.includes("tip_check") || msg.includes("23514") || msg.includes("check constraint"))) {
        toast.error("Yedek parça için veritabanı güncellemesi gerekiyor. Lütfen SQL migrasyonunu çalıştırın (arac_bakim_tip_check).", { duration: toastSuresi(8000) });
      } else {
        toast.error(`Hata: ${msg}`, { duration: toastSuresi() });
      }
    } finally {
      setDialogLoading(false);
    }
  }

  // VAZGEÇ / × : marka yazılmadan çıkıldıysa "Yan sanayi" seçimi de geri alınır —
  // markasız yan sanayi yarım bilgi, kullanıcı seçimi bilerek yapmamış sayılır.
  // Daha önce kayıtlı marka varsa (rozetten düzenlemeye girilmişse) ona dokunulmaz.
  function markaIptal() {
    const ad = markaParca;
    if (ad && !dParcaMarka[ad]?.trim()) {
      setDParca((o) => { const y = { ...o }; delete y[ad]; return y; });
    }
    setMarkaParca(null);
    setMarkaMetin("");
  }

  function markaKaydet() {
    if (!markaParca) return;
    const ad = markaParca;
    const temiz = markaMetin.trim();
    setDParcaMarka((o) => {
      const y = { ...o };
      if (temiz) y[ad] = temiz; else delete y[ad];
      return y;
    });
    setMarkaParca(null);
    setMarkaMetin("");
  }

  return (
    <>
      <Dialog open={acik} onOpenChange={(o) => { if (!o) onKapat(); }}>
        {/* GENİŞLİK "sm:" ÖNEKİYLE: pencere bileşeninin kendi sm:max-w-sm kuralı
            öneksiz max-w-xl'i eziyordu — geniş ekranda form 384 px'e sıkışıyor,
            yan yana duran alanlar üst üste biniyordu. */}
        <DialogContent className="sm:max-w-xl max-h-[96vh] overflow-y-auto overflow-x-hidden max-sm:flex max-sm:h-[80vh] max-sm:flex-col max-sm:overflow-hidden">
          <DialogHeader>
            <DialogTitle>
              {editId
                ? `${tipEtiket(dTip)} Kaydını Düzenle`
                : `Yeni ${tipEtiket(dTip)} Kaydı`}
            </DialogTitle>
          </DialogHeader>
          {/* ADIM ÇUBUĞU — yalnız dar ekranda. Kaç adım kaldığını göstermezsek
              kullanıcı "İleri"ye basmaya devam edip sonunu kestiremiyor. */}
          {darEkran && (
            <div className="-mt-1">
              <div className="flex items-center justify-between text-[11px] text-gray-500">
                <span>Adım {dAdim}/{SON_ADIM}</span>
                <span className="font-semibold text-[#1E3A5F]">{ADIM_BASLIK[dAdim - 1]}</span>
              </div>
              <div className="mt-1 flex gap-1">
                {ADIM_BASLIK.map((x, i) => (
                  <span key={x} className={`h-1 flex-1 rounded-full ${i < dAdim ? "bg-emerald-500" : "bg-gray-200"}`} />
                ))}
              </div>
            </div>
          )}
          {/* min-w-0: pencere bir ızgara (grid); içindeki kutunun en küçük genişliği
              varsayılan olarak "içeriği sarmadan sığdır" demek. Kırpılan (nowrap) tek bir
              metin bile — yağ şartnamesi gibi — tüm formu yana taşırıyor, pencere
              max-w-xl olsa bile alanlar sağdan kesiliyordu. */}
          {/* TELEFONDA GÖVDE SABİT YÜKSEKLİKTE: adımların içeriği farklı uzunlukta,
              her "İleri"de pencere büyüyüp küçülüyordu — düğmeler parmağın altından
              kayıyor, göz her adımda yeniden yer arıyordu. Sabit yükseklik + kendi
              içinde kaydırma: pencere sabit kalır, uzun adım içeride kayar.
              Geniş ekranda form tek sayfa; orada yükseklik içeriğe göredir. */}
          <div className="min-w-0 space-y-2 pt-1 pb-3 max-sm:min-h-0 max-sm:flex-1 max-sm:overflow-y-auto">
            {/* YAPILAN İŞ — bu kaydın kendisi. Aşağıdaki "sonraki bakım" kutusundan
                ayrı dursun diye kendi çerçevesinde; hangi alanın neye ait olduğu karışmasın. */}
            <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/60 p-2.5">
              {/* Dar ekranda başlık ADIM ÇUBUĞUNDA yazıyor, burada tekrar etmesin. */}
              <p className="hidden text-xs font-bold text-slate-700 sm:block">Yapılan iş</p>

              <div className={adimSinif(1)}>
              {/* DAR EKRANDA ALT ALTA: 375 px'te iki sütun kalınca araç kutusunun
                  yazısı iki satıra kırılıyor, tarih alanı daralıyordu. */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs">Araç <span className="text-red-500">*</span></Label>
                  {(() => {
                    // Trafikten çekildi araçlara da bakım/tamirat girilebilmeli — sadece "pasif" hariç
                    const aktifAraclar = ozMalAraclar.filter((a) => (a.durum ?? "aktif") !== "pasif");
                    const q = trAramaNormalize(dAracAra.trim());
                    const filtrelenmisAraclar = q
                      ? aktifAraclar.filter((a) => {
                          const t = trAramaNormalize([a.plaka, a.marka, a.model, a.cinsi].filter(Boolean).join(" "));
                          return t.includes(q);
                        })
                      : aktifAraclar;
                    const seciliArac = aktifAraclar.find((a) => a.id === dAracId);
                    return (
                      <div className="relative">
                        {/* Kapalı durumda görünen buton — seçili aracı gösterir, tıklayınca açılır */}
                        <button
                          type="button"
                          onClick={() => setDAracAcik((v) => !v)}
                          className="h-9 w-full rounded-lg border border-input bg-white px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/50 flex items-center justify-between gap-2 text-left"
                        >
                          <span className={seciliArac ? "text-gray-900 truncate" : "text-gray-400"}>
                            {seciliArac
                              ? `${seciliArac.plaka} ${[seciliArac.marka, seciliArac.model].filter(Boolean).join(" ")}`
                              : "Araç seçiniz veya arayın..."}
                          </span>
                          <span className="text-gray-400 text-xs flex-shrink-0">{dAracAcik ? "▲" : "▼"}</span>
                        </button>

                        {/* Açıldığında backdrop + popover */}
                        {dAracAcik && (
                          <>
                            {/* Dışarı tıklayınca kapat */}
                            <div
                              className="fixed inset-0 z-[60]"
                              onClick={() => { setDAracAcik(false); setDAracAra(""); }}
                            />
                            <div className="absolute left-0 right-0 top-full mt-1 z-[61] bg-white border border-input rounded-lg shadow-lg">
                              <div className="relative p-2 border-b">
                                <Search size={12} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
                                <input
                                  type="text"
                                  autoFocus
                                  value={dAracAra}
                                  onChange={(e) => setDAracAra(e.target.value)}
                                  placeholder="Plaka, marka veya cins ile ara..."
                                  className="h-8 w-full rounded border border-gray-200 bg-white pl-7 pr-8 text-sm outline-none focus:border-ring focus:ring-1 focus:ring-ring/50"
                                />
                                {dAracAra && (
                                  <button
                                    type="button"
                                    onClick={() => setDAracAra("")}
                                    className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 text-xs"
                                  >✕</button>
                                )}
                              </div>
                              <div className="max-h-48 overflow-y-auto">
                                {filtrelenmisAraclar.length === 0 ? (
                                  <div className="px-3 py-3 text-xs text-gray-400 text-center">Eşleşen araç yok</div>
                                ) : (
                                  filtrelenmisAraclar.map((a) => (
                                    <button
                                      type="button"
                                      key={a.id}
                                      onClick={() => {
                                        setDAracId(a.id);
                                        setDAracAcik(false);
                                        setDAracAra("");
                                      }}
                                      className={`w-full text-left px-3 py-1.5 text-xs border-b last:border-b-0 hover:bg-blue-50 ${
                                        dAracId === a.id ? "bg-blue-100 font-semibold text-blue-900" : ""
                                      }`}
                                    >
                                      <span className="font-bold text-[#1E3A5F]">{a.plaka}</span>
                                      {" "}
                                      <span className="text-gray-600">{[a.marka, a.model].filter(Boolean).join(" ")}</span>
                                      {a.cinsi && <span className="text-gray-400 text-[10px] ml-1">({a.cinsi})</span>}
                                    </button>
                                  ))
                                )}
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })()}
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">{tipEtiket(dTip)} Tarihi <span className="text-red-500">*</span></Label>
                  <input type="date" value={dTarih} onChange={(e) => { setDSonrakiTarihKayitli(false); setDTarih(e.target.value); }} className={selectClass + " w-full"} />
                </div>
              </div>

              </div>

              <div className={adimSinif(2)}>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs">
                    {dTip === "yedek_parca" ? "Parçayı Alan (Personel)" : "Yaptıran (Personel)"}
                    {(dTip === "bakim" || dTip === "tamirat") && <span className="text-red-500"> *</span>}
                  </Label>
                  <select value={dYaptiranId} onChange={(e) => setDYaptiranId(e.target.value)} className={selectClass + " w-full"}>
                    <option value="">Seçiniz</option>
                    {personeller
                      .filter((p) => (p.durum ?? "aktif") === "aktif")
                      .slice()
                      .sort((a, b) => (a.ad_soyad ?? "").localeCompare(b.ad_soyad ?? "", "tr"))
                      .map((p) => (
                        <option key={p.id} value={p.id}>{p.ad_soyad}</option>
                      ))}
                  </select>
                  <p className="text-[9px] text-gray-400 truncate">İşi yaptıran personel · kaydı giren: <strong>{kullanici?.ad_soyad ?? "—"}</strong></p>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Tutar (TL) <span className="text-red-500">*</span></Label>
                  {/* ÜCRETSİZ / ÜCRETİ BELLİ DEĞİL. Rakam bilinmediğinde kutuya
                      1 TL yazılıyordu (83 kaydın 28'i) ve bu rakam toplamlara
                      giriyordu. Artık kayıt tutarsız (NULL) kaydedilebiliyor;
                      kasa defterinden aynı bakıma ödeme girilince oradaki tutar
                      buraya yazılıyor. */}
                  <div className="flex gap-1">
                    {([
                      ["tutar", "Tutar gir"],
                      ["ucretsiz", "Ücretsiz"],
                      ["belirsiz", "Ücreti belli değil"],
                    ] as const).map(([deger, etiket]) => (
                      <button
                        key={deger}
                        type="button"
                        onClick={() => {
                          setDTutarDurum(deger);
                          setTutarUyari(false);
                          if (deger !== "tutar") setDTutar("");
                          // Ücretsiz işte ödeme diye bir şey yok: daha önce
                          // işaretlenmişse temizlenir, yoksa gizli alan "ödendi"
                          // olarak kaydedilip kayıtta ödeyen kişi görünürdü.
                          if (deger === "ucretsiz") { setDOdemeYapildi(false); setDOdeyenId(""); setDOdeyenAdi(""); }
                        }}
                        className={"flex-1 rounded-md border px-1.5 py-1 text-[10px] font-medium leading-tight " + (
                          dTutarDurum === deger
                            ? deger === "ucretsiz" ? "border-emerald-400 bg-emerald-50 text-emerald-700"
                              : deger === "belirsiz" ? "border-amber-400 bg-amber-50 text-amber-800"
                              : "border-[#1E3A5F] bg-[#1E3A5F] text-white"
                            : tutarUyari
                              ? "border-red-400 bg-red-50 text-red-600 hover:bg-red-100"
                              : "border-gray-300 bg-white text-gray-500 hover:bg-gray-50")}
                      >
                        {etiket}
                      </button>
                    ))}
                  </div>
                  {/* Ücretsiz / belli değil seçiliyken yazma kutusu HİÇ ÇIKMAZ —
                      kilitli kutu "neden yazamıyorum" sorusu doğuruyordu. Yerine
                      aynı yükseklikte açıklama şeridi geliyor: üç seçenekte de
                      pencerenin boyu aynı kalsın, seçim yapınca zıplamasın. */}
                  {dTutarDurum === "" ? (
                    /* Secim yapilmadan metin YOK: bos ama ayni yukseklikte yer
                       tutar, pencere zıplamasın. Kaydet'e secmeden basilmissa
                       kirmizi uyari cikar. */
                    <p className={"flex h-9 items-center rounded-lg px-3 text-[10px] leading-tight " + (
                      tutarUyari ? "border border-red-400 bg-red-50 text-red-600" : "")}>
                      {tutarUyari ? "Üç seçenekten birini seçin." : ""}
                    </p>
                  ) : dTutarDurum === "tutar" ? (
                    <input
                      type="text" inputMode="decimal"
                      value={dTutar}
                      onChange={(e) => setDTutar(formatParaInput(e.target.value))}
                      placeholder="0,00"
                      className={selectClass + " w-full"}
                    />
                  ) : (
                    <p className={"flex h-9 items-center rounded-lg border px-3 text-[10px] leading-tight " + (
                      dTutarDurum === "ucretsiz"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : "border-amber-200 bg-amber-50 text-amber-800")}>
                      {dTutarDurum === "ucretsiz"
                        ? "Ücret ödenmedi — tutar 0 kaydedilir."
                        : "Tutar boş kaydedilir; kasadan ödeme girilince buraya yazılır."}
                    </p>
                  )}
                  {/* Tutarın altında ödeme durumu: tik işaretlenince ödemeyi yapan OTOMATİK
                      olarak işaretleyen (giriş yapan) kullanıcı olarak kaydedilir.
                      ÜCRETSİZ İŞTE HİÇ ÇIKMAZ — ödenecek bir şey yok. Yerine aynı
                      yükseklikte soluk bir not kalır, seçim yapınca pencere zıplamasın.
                      "Ücreti belli değil"de kutu DURUR: ödeme yapılmış ama rakamı
                      henüz bilinmiyor olabilir. */}
                  {dTutarDurum !== "tutar" && dTutarDurum !== "belirsiz" ? (
                  <p className="mt-1.5 flex h-[18px] items-center text-[11px] text-gray-400">
                    {dTutarDurum === "ucretsiz" ? "Ücretsiz işte ödeme bilgisi istenmiyor." : ""}
                  </p>
                  ) : (
                  <label className="flex items-center gap-2 cursor-pointer mt-1.5">
                    <input type="checkbox" checked={dOdemeYapildi}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setDOdemeYapildi(true);
                          // Daha önce kayıtlı ödeyen yoksa, işaretleyen kullanıcı olarak ata.
                          if (!dOdeyenAdi) { setDOdeyenId(kullanici?.id ?? ""); setDOdeyenAdi(kullanici?.ad_soyad ?? ""); }
                        } else {
                          setDOdemeYapildi(false); setDOdeyenId(""); setDOdeyenAdi("");
                        }
                      }}
                      className="w-4 h-4 accent-emerald-600" />
                    <span className="text-[11px] font-semibold text-emerald-700">💵 Ödemesi yapıldı</span>
                  </label>
                  )}
                  {(dTutarDurum === "tutar" || dTutarDurum === "belirsiz") && dOdemeYapildi && (
                    <p className="text-[10px] text-gray-500 mt-0.5">
                      Ödemeyi yapan: <strong className="text-emerald-700">{dOdeyenAdi || kullanici?.ad_soyad || "—"}</strong>
                    </p>
                  )}
                </div>
              </div>

              {/* Yedek parçada km/saat alanına gerek yok.
                  Not: "Bakım yapılacak km/saat" ve "tarih" buradan ALINDI — formun en altında,
                  kendi başlığı altında duruyor. Üstteki alanların hepsi BU SEFER yapılan işle
                  ilgili; o ikisi bir sonraki adım, karışmasın. */}
              {/* Sayaç ve servis YAN YANA: ikisi de kısa alan, alt alta durunca pencere
                  boşuna uzayıp kaydırma çıkarıyordu. Yedek parçada sayaç alanı yok. */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* KUTULAR BİNLİK AYRAÇLI: 122279 okunmuyor, 122.279 okunuyor.
                    Durum rakam dizisi olarak tutulur (kayıt yolu değişmedi), yalnız
                    gösterimde noktalanır; yazarken rakam dışı her şey atıldığı için
                    yapıştırılan "122.279 km" de doğru okunur. */}
                {dTip !== "yedek_parca" && (
                <div className="space-y-1">
                  <Label className="text-xs">Mevcut Km / Saat <span className="text-red-500">*</span></Label>
                  {/* Kutu BOŞ gelir, aracın bugünkü sayacı yalnız örnek olarak görünür:
                      dokununca doğrudan yeni değer yazılır, önce seçili rakamı silmek
                      gerekmez. Örnek = aracın bilinen son değeri, uydurma bir sayı değil. */}
                  <input
                    type="text" inputMode="numeric"
                    value={dKm ? Number(dKm).toLocaleString("tr-TR") : ""}
                    onChange={(e) => { setDSonrakiKmKayitli(false); setDKm(e.target.value.replace(/\D/g, "")); }}
                    placeholder={seciliAracGuncelKm != null ? `Örn: ${seciliAracGuncelKm.toLocaleString("tr-TR")}` : "Örn: 120000"}
                    className={selectClass + " w-full" + (kmEngeli ? " border-red-500 ring-2 ring-red-200 focus:border-red-500 focus:ring-red-200" : "")}
                  />
                  {/* Alanın NE OLDUĞU yazsın: buraya bakımın yapıldığı gündeki sayaç girilir,
                      bugünkü değil. Birim ve aracın bildiğimiz son değeri yanında durur. */}
                  <p className="text-[9px] text-gray-400">
                    Aracın bakımının yapıldığı tarihteki Km / Saat
                    {seciliAracGuncelKm != null && (
                      <> — araç güncel: <strong>{seciliAracGuncelKm.toLocaleString("tr-TR")}</strong></>
                    )}
                  </p>
                  {/* SAYAC GERİ GİTMEZ (15.12.2026). Yanlış rakam yazılmış olabilir — o zaman
                      düzeltilir; gerçekten sayaç değiştiyse işaret kutusuyla geçilir. Kutu
                      kendiliğinden işaretlenmez: istisna görünerek kullanılsın. */}
                  {sayacGeride && kmHataMetni && (
                    <div className={"rounded-lg border px-2 py-1.5 space-y-1 " + (kmEngeli ? "border-red-300 bg-red-50" : "border-amber-300 bg-amber-50")}>
                      <p className={"text-[10px] " + (kmEngeli ? "text-red-700" : "text-amber-700")}>
                        {kmEngeli ? "⚠ " : ""}{kmHataMetni}
                      </p>
                      <label className="flex items-start gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={dSayacDegisti}
                          onChange={(e) => setDSayacDegisti(e.target.checked)}
                          className="mt-0.5"
                        />
                        <span className="text-[9px] text-gray-600">
                          Sayaç değişti / sıfırlandı — girdiğim değer doğru
                        </span>
                      </label>
                    </div>
                  )}
                  {/* Kontrolün yapılamadığı sessizce geçilmez. */}
                  {dTabanHata && (
                    <p className="text-[9px] text-amber-700">
                      Aracın önceki sayacı okunamadı, düşük değer kontrolü yapılamıyor ({dTabanHata}). Girdiğiniz değeri kendiniz doğrulayın.
                    </p>
                  )}
                </div>
                )}
              <div className="space-y-1">
                <Label className="text-xs">{dTip === "yedek_parca" ? "Yedek Parçacı" : "Servis / Tamirci"} <span className="text-red-500">*</span></Label>
                <input
                  type="text"
                  list="servis-tamirci-oneri"
                  value={dServisTamirci}
                  onChange={(e) => setDServisTamirci(e.target.value)}
                  placeholder="Örn: Oto Yunus, Özkan Lastik, Kamil Usta..."
                  className={selectClass + " w-full"}
                />
                <datalist id="servis-tamirci-oneri">
                  {servisTamirciOnerileri.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </div>
              </div>

              </div>

              <div className={adimSinif(3)}>

              {/* BAKIM ELEMANLARI — araç kartından (Araç Düzenle > Bakım) gelen
                  filtre / yağ bilgisi. SALT OKUNUR, yalnız bakmak için: hangi numara
                  takılacağını her bakımda yeniden aratmamak için duruyor.
                  KAPALI AÇILIR: her kayıtta okunan bir liste değil, lazım olunca açılır.
                  Seçim BURADA DEĞİL — aşağıda, açıkta duruyor. */}
              <div className="rounded-lg border border-dashed border-input bg-gray-50 px-3 py-2">
                <button
                  type="button"
                  onClick={() => setDElemanAcik((v) => !v)}
                  className="flex w-full items-center gap-2 text-left"
                >
                  <span className="text-[11px] font-semibold text-[#1E3A5F]">Önerilen Bakım Elemanları</span>
                  {kartElemanlari.length > 0 && (
                    <span className="rounded-full bg-gray-200 px-2 py-0.5 text-[10px] font-medium text-gray-600">
                      {kartElemanlari.length} eleman
                    </span>
                  )}
                  <ChevronDown
                    size={14}
                    className={`ml-auto shrink-0 text-gray-400 transition-transform ${dElemanAcik ? "rotate-180" : ""}`}
                  />
                </button>

                {dElemanAcik && (
                  <div className="mt-2">
                    {!seciliArac ? (
                      <p className="text-[10px] text-gray-400">
                        Araç seçilince bu araç için kayıtlı filtre ve yağ bilgileri burada görünür.
                      </p>
                    ) : kartElemanlari.length === 0 ? (
                      <p className="text-[10px] text-gray-400">
                        Bu araç için eleman girilmemiş. Yönetim &gt; Araçlar &gt; {seciliArac.plaka}{" "}&gt; Bakım sekmesinden yazılabilir.
                      </p>
                    ) : (
                      <div className="space-y-1">
                        {kartElemanlari.map((x) => (
                          <div key={x.ad} className="rounded-md border border-gray-200 bg-white px-2 py-1">
                            <p className="text-[10px] font-medium text-gray-500">{x.ad || "Eleman"}</p>
                            {/* Yağ şartnamesi çok satırlı olabiliyor — olduğu gibi gösterilir. */}
                            <p className="whitespace-pre-line text-[11px] font-semibold break-words text-gray-900">{x.deger}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* TAKILAN PARÇA CİNSİ — AÇIKTA, kapalı bir kutunun içinde değil.
                  Zorunlu bir alanın açılır kutu arkasında durması, kullanıcıya kaydet
                  anında "neyi seçeceğim" diye aratıyordu.
                  NEDEN TUTULUYOR: kart yalnız "ne takılacağını" söylüyor; hangi bakımda
                  orijinal, hangisinde yan sanayi parça takıldığı sonradan sorulduğunda
                  cevap yoktu. Liste = sabit filtreler + araç kartındaki elemanlar. */}
              {parcaGerekli && (
                <div className="rounded-lg border border-input bg-white px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold text-[#1E3A5F]">Takılan Parçalar</span>
                    {parcaEksik > 0 ? (
                      <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-700">
                        {parcaEksik} seçilmedi
                      </span>
                    ) : (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                        Tamam
                      </span>
                    )}
                  </div>

                  <div className="mt-2 space-y-1.5">
                    {/* İKİ YERLEŞİM, TEK LİSTE:
                        - Telefonda ad üstte, altında üç geniş düğme (36 px) — parmakla
                          rahat bassın diye.
                        - Geniş ekranda ad solda, seçenekler sağda küçük haplar hâlinde:
                          aynı tasarım burada kocaman duruyor, formun yarısını kaplıyordu.
                        Açılır liste YOK: üç seçeneği de görmek tek dokunuş, açılır liste
                        telefonda iki dokunuş + kaydırma demek. */}
                    {SABIT_PARCALAR.map((ad) => (
                      <div key={ad} className="sm:flex sm:items-center sm:justify-between sm:gap-3">
                        <div className="flex items-center gap-1.5">
                          <p className="text-[11px] font-medium text-gray-700">{ad}</p>
                          {/* Yan sanayi seçiliyken marka burada görünür; üstüne
                              basınca yeniden sorulur. Marka yazılmamışsa kırmızı
                              "Marka yaz" çağrısı durur, boş geçildiği fark edilsin. */}
                          {dParca[ad] === "yan_sanayi" && (
                            <button
                              type="button"
                              onClick={() => { setMarkaMetin(dParcaMarka[ad] ?? ""); setMarkaParca(ad); }}
                              className={"rounded-full border px-2 py-0.5 text-[10px] font-semibold " + (
                                dParcaMarka[ad]?.trim()
                                  ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                                  : "border-red-300 bg-red-50 text-red-600 hover:bg-red-100")}
                            >
                              {dParcaMarka[ad]?.trim() || "Marka yaz"}
                            </button>
                          )}
                        </div>
                        <div className="mt-0.5 grid grid-cols-3 gap-1 sm:mt-0 sm:flex sm:shrink-0">
                          {PARCA_SECENEK.map((sec) => {
                            const secili = dParca[ad] === sec.deger;
                            return (
                              <button
                                key={sec.deger}
                                type="button"
                                onClick={() => {
                                  setDParca((o) => ({ ...o, [ad]: sec.deger }));
                                  if (sec.deger === "yan_sanayi") {
                                    // Marka penceresi HEMEN açılır: "yan sanayi" tek
                                    // başına hangi marka takıldığını söylemiyor.
                                    setMarkaMetin(dParcaMarka[ad] ?? "");
                                    setMarkaParca(ad);
                                  } else {
                                    setDParcaMarka((o) => { const y = { ...o }; delete y[ad]; return y; });
                                  }
                                }}
                                className={`h-9 rounded-md border text-[11px] font-medium transition sm:h-6 sm:rounded-full sm:px-3 sm:text-[10px] ${
                                  secili ? sec.secili : "border-gray-200 bg-white text-gray-500 hover:bg-gray-50"
                                }`}
                              >
                                {sec.etiket}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                    {parcaEksik > 0 && (
                      <p className="text-[10px] font-medium text-red-600">
                        Her eleman için bir seçim zorunlu. Değişmediyse &quot;Değişmedi&quot; işaretleyin.
                      </p>
                    )}
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <Label className="text-xs">{dTip === "yedek_parca" ? "Alınan Yedek Parça" : "Yapılan İşin Detayı"} <span className="text-red-500">*</span></Label>
                <Textarea
                  value={dDetay}
                  onChange={(e) => setDDetay(e.target.value)}
                  placeholder={dTip === "yedek_parca"
                    ? "Filtre, ampül, lastik, balata, conta, far, akü..."
                    : "Yağ değişimi, balata, lastik rotasyonu, fren kontrolü..."}
                  rows={2}
                  className="text-sm"
                />
              </div>

              </div>

              <div className={adimSinif(4)}>
              {/* DOSYA KUTULARI YAN YANA: ikisi de "bu sefer yapılan iş" belgesi.
                  Alt alta dururken form gereksiz uzuyor, Kaydet'e kadar kaydırmak gerekiyordu.
                  Dar ekranda (sm altı) yine alt alta düşer. */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {/* FATURA dosyaları */}
                <div className="space-y-1 bg-blue-50/30 border border-blue-200 rounded-lg p-2">
                  <Label className="text-[11px] font-semibold text-blue-800">📄 Fatura / Makbuz</Label>
                  <div className="flex gap-2 items-center">
                    <label htmlFor="fatura-dosya-input" className="px-2 py-1 bg-blue-600 hover:bg-blue-700 text-white text-[11px] rounded cursor-pointer inline-flex items-center gap-1 whitespace-nowrap">
                      📁 Dosya Seç
                    </label>
                    <input
                      id="fatura-dosya-input"
                      type="file"
                      multiple
                      accept="image/*,application/pdf"
                      onChange={(e) => {
                        const liste = e.target.files ? Array.from(e.target.files) : [];
                        setDFaturaYeni((prev) => [...prev, ...liste]);
                        e.target.value = "";
                      }}
                      className="hidden"
                    />
                  </div>

                  {dFaturaMevcut.length > 0 && (
                    <div className="mt-2 space-y-1">
                      <p className="text-[10px] text-gray-500 font-semibold">Mevcut ({dFaturaMevcut.length})</p>
                      {dFaturaMevcut.map((u, i) => (
                        <div key={`fat-mev-${i}`} className="flex items-center justify-between gap-2 min-w-0 bg-white border border-gray-200 rounded px-2 py-1">
                          <a href={dosyaUrl(u)} target="_blank" rel="noopener noreferrer" className="text-[11px] text-blue-600 hover:underline flex items-center gap-1 truncate min-w-0 flex-1" title={dosyaAd(u)}>
                            <Download size={11} className="flex-shrink-0" /> <span className="truncate">{dosyaAd(u)}</span>
                          </a>
                          <button type="button" onClick={() => setDFaturaMevcut((arr) => arr.filter((_, idx) => idx !== i))} className="text-red-500 hover:text-red-700 text-[10px] px-1 flex-shrink-0">✕</button>
                        </div>
                      ))}
                    </div>
                  )}

                  {dFaturaYeni.length > 0 && (
                    <div className="mt-2 space-y-1">
                      <p className="text-[10px] text-emerald-700 font-semibold">Kaydedince yüklenecek ({dFaturaYeni.length})</p>
                      {dFaturaYeni.map((f, i) => (
                        <div key={`fat-yeni-${i}`} className="flex items-center justify-between gap-2 min-w-0 bg-emerald-50 border border-emerald-200 rounded px-2 py-1">
                          <span className="text-[11px] text-emerald-800 truncate min-w-0 flex-1" title={f.name}>+ {f.name} <span className="text-gray-500">({(f.size / 1024).toFixed(0)} KB)</span></span>
                          <button type="button" onClick={() => setDFaturaYeni((arr) => arr.filter((_, idx) => idx !== i))} className="text-red-500 hover:text-red-700 text-[10px] px-1 flex-shrink-0">✕</button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* YAPILAN İŞ — foto / PDF */}
                <div className="space-y-1 bg-amber-50/30 border border-amber-200 rounded-lg p-2">
                  <Label className="text-[11px] font-semibold text-amber-800">{dTip === "yedek_parca" ? "📷 Yedek Parça Fotoğrafı" : "🔧 Yapılan İş Foto / PDF"}</Label>
                  <div className="flex gap-2 items-center">
                    <label htmlFor="isfoto-dosya-input" className="px-2 py-1 bg-amber-600 hover:bg-amber-700 text-white text-[11px] rounded cursor-pointer inline-flex items-center gap-1 whitespace-nowrap">
                      📁 Dosya Seç
                    </label>
                    <input
                      id="isfoto-dosya-input"
                      type="file"
                      multiple
                      accept="image/*,application/pdf"
                      onChange={(e) => {
                        const liste = e.target.files ? Array.from(e.target.files) : [];
                        setDIsFotoYeni((prev) => [...prev, ...liste]);
                        e.target.value = "";
                      }}
                      className="hidden"
                    />
                  </div>

                  {dIsFotoMevcut.length > 0 && (
                    <div className="mt-2 space-y-1">
                      <p className="text-[10px] text-gray-500 font-semibold">Mevcut ({dIsFotoMevcut.length})</p>
                      {dIsFotoMevcut.map((u, i) => (
                        <div key={`isf-mev-${i}`} className="flex items-center justify-between gap-2 min-w-0 bg-white border border-gray-200 rounded px-2 py-1">
                          <a href={dosyaUrl(u)} target="_blank" rel="noopener noreferrer" className="text-[11px] text-amber-700 hover:underline flex items-center gap-1 truncate min-w-0 flex-1" title={dosyaAd(u)}>
                            <Download size={11} className="flex-shrink-0" /> <span className="truncate">{dosyaAd(u)}</span>
                          </a>
                          <button type="button" onClick={() => setDIsFotoMevcut((arr) => arr.filter((_, idx) => idx !== i))} className="text-red-500 hover:text-red-700 text-[10px] px-1 flex-shrink-0">✕</button>
                        </div>
                      ))}
                    </div>
                  )}

                  {dIsFotoYeni.length > 0 && (
                    <div className="mt-2 space-y-1">
                      <p className="text-[10px] text-emerald-700 font-semibold">Kaydedince yüklenecek ({dIsFotoYeni.length})</p>
                      {dIsFotoYeni.map((f, i) => (
                        <div key={`isf-yeni-${i}`} className="flex items-center justify-between gap-2 min-w-0 bg-emerald-50 border border-emerald-200 rounded px-2 py-1">
                          <span className="text-[11px] text-emerald-800 truncate min-w-0 flex-1" title={f.name}>+ {f.name} <span className="text-gray-500">({(f.size / 1024).toFixed(0)} KB)</span></span>
                          <button type="button" onClick={() => setDIsFotoYeni((arr) => arr.filter((_, idx) => idx !== i))} className="text-red-500 hover:text-red-700 text-[10px] px-1 flex-shrink-0">✕</button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              </div>
            </div>

            {/* SONRAKİ BAKIM — formun en altında, kendi başlığı altında.
                Yukarıdaki alanların hepsi BU SEFER yapılan işi anlatıyor; buradaki iki alan
                ise bir sonraki adımı planlıyor. Ayrı durunca hangisinin ne olduğu karışmıyor. */}
            {dTip === "bakim" && (
              <div className={`${adimSinif(4)} rounded-lg border-2 border-emerald-400 bg-emerald-50 p-2.5 shadow-sm`}>
                <p className="text-xs font-bold text-emerald-900">⏭ Sonraki bakım planı <span className="font-normal text-emerald-800/70">— bir sonraki adım</span></p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs">Bakım Yapılacak Km / Saat <span className="text-red-500">*</span></Label>
                  {sonrakiKmKilitli ? (
                    <div className={"flex h-9 w-full items-center justify-between gap-2 rounded-lg border px-3 text-sm " + sonrakiKmRenk}>
                      <span>{dSonrakiKm ? Number(dSonrakiKm).toLocaleString("tr-TR") : "—"}</span>
                      <Lock size={12} className="shrink-0 opacity-50" />
                    </div>
                  ) : (
                  <input
                    type="text" inputMode="numeric"
                    value={dSonrakiKm ? Number(dSonrakiKm).toLocaleString("tr-TR") : ""}
                    onChange={(e) => { setDSonrakiKmElle(true); setDSonrakiKm(e.target.value.replace(/\D/g, "")); }}
                    placeholder="Örn: 130000"
                    className={
                      "h-9 rounded-lg border px-3 text-sm outline-none focus:ring-2 w-full " +
                      (sonrakiKmDurum === "gecti"
                        ? "border-red-500 bg-red-50 text-red-700 font-semibold focus:ring-red-300"
                        : sonrakiKmDurum === "yaklasti"
                        ? "border-amber-500 bg-amber-50 text-amber-800 focus:ring-amber-300"
                        : "border-input bg-white focus:border-ring focus:ring-ring/50")
                    }
                  />
                  )}
                  {/* Altta: solda ne girileceği / değerin nereden geldiği, sağda kilit düğmesi.
                      Düğme etiketin yanında değil burada — yanında olunca etiket üç satıra
                      bölünüyor, iki sütunun boyu tutmuyordu. Uyarı çıktığında (geçti/yaklaştı)
                      ipucunun yerini uyarı alır; iki satır üst üste binmesin. */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      {sonrakiKmDurum !== "gecti" && sonrakiKmDurum !== "yaklasti" && (
                        // NEREDEN GELDİĞİ YAZAR: rakam kendiliğinden dolduğunda "bunu kim koydu"
                        // sorusu kalmasın. Araçta aralık tanımlı değilse uydurulmaz, söylenir.
                        <p className="text-[9px] text-gray-400">
                          {dSonrakiKmKayitli && sonrakiKmKilitli
                            // Aralık sonradan değişmiş: kayıtlı hedefi koruyoruz, farkı söylüyoruz.
                            ? `Kayıtlı değer korunuyor. Bugünkü aralıkla hesaplansa ${aralikHesapKm != null ? aralikHesapKm.toLocaleString("tr-TR") : "—"} olurdu.`
                            : sonrakiKmKilitli && !dKm
                            // Hedef "—" duruyorsa NEDEN boş olduğu yazsın: taban, yukarıdaki sayaç.
                            ? `Üstteki Mevcut ${seciliAracSayacTipi === "saat" ? "Saat" : "Km"} girilince kendiliğinden yazılır (aralık: ${bakimAraligi!.toLocaleString("tr-TR")}).`
                            : sonrakiKmKilitli
                            ? `Araç kartındaki bakım aralığından: okunan ${seciliAracSayacTipi === "saat" ? "saat" : "km"} + ${bakimAraligi!.toLocaleString("tr-TR")}.`
                            : bakimAraligi != null
                              ? `Elle giriliyor — araç kartındaki ${bakimAraligi.toLocaleString("tr-TR")} ${seciliAracSayacTipi === "saat" ? "saat" : "km"} aralığı uygulanmıyor.`
                              : seciliArac
                                ? "Bu araçta bakım aralığı tanımlı değil (Araçlar > araç kartı) — elle yazın."
                                : "Bir sonraki bakımın yapılacağı Km / Saat"}
                        </p>
                      )}
                      {sonrakiKmDurum === "gecti" && seciliAracGuncelKm != null && (
                        <p className="text-[10px] text-red-600 font-semibold">
                          ⚠ Bakım tarihi GEÇTİ — araç {(seciliAracGuncelKm - parseInt(dSonrakiKm.replace(/\D/g, ""), 10)).toLocaleString("tr-TR")} {seciliAracSayacTipi === "saat" ? "saat" : "km"} daha gitmiş
                        </p>
                      )}
                      {sonrakiKmDurum === "yaklasti" && seciliAracGuncelKm != null && (
                        <p className="text-[10px] text-amber-700 font-semibold">
                          ⚠ Bakıma yaklaştı — sadece {(parseInt(dSonrakiKm.replace(/\D/g, ""), 10) - seciliAracGuncelKm).toLocaleString("tr-TR")} {seciliAracSayacTipi === "saat" ? "saat" : "km"} kaldı
                        </p>
                      )}
                    </div>
                    {/* İstisna kapısı: alan kilitli ama kapalı değil. Açmak BİLEREK yapılır,
                        kazara tuşa basınca hedef kaymaz. Açıkken geri dönüş de aynı yerde. */}
                    {bakimAraligi != null && (
                      <button
                        type="button"
                        onClick={() => {
                          // Kayıtlı değer korunuyorsa ilk tık onu bırakıp aralıktan hesaplar.
                          if (dSonrakiKmKayitli) { setDSonrakiKmKayitli(false); setDSonrakiKmElle(false); return; }
                          setDSonrakiKmElle((v) => !v);
                        }}
                        className="shrink-0 whitespace-nowrap text-[10px] font-medium text-emerald-800 underline underline-offset-2 hover:text-emerald-900"
                      >
                        {dSonrakiKmElle || dSonrakiKmKayitli ? "↺ Aralıktan hesapla" : "Elle değiştir"}
                      </button>
                    )}
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Bakım Yapılacak Tarih</Label>
                  {/* Tarihte input readOnly yetmez: takvim simgesi tarayıcıda yine değer
                      değiştirebiliyor. Kilitliyken alan hiç input değil, düz metin. */}
                  {sonrakiTarihKilitli ? (
                    <div className="flex h-9 w-full items-center justify-between gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 text-sm text-gray-700">
                      <span>{dSonrakiTarih ? dSonrakiTarih.split("-").reverse().join(".") : "—"}</span>
                      <Lock size={12} className="shrink-0 opacity-50" />
                    </div>
                  ) : (
                    <input type="date" value={dSonrakiTarih}
                      onChange={(e) => { setDSonrakiTarihElle(true); setDSonrakiTarih(e.target.value); }}
                      className={selectClass + " w-full"} />
                  )}
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 flex-1 text-[9px] text-gray-400">
                      {dSonrakiTarihKayitli && sonrakiTarihKilitli
                        ? "Kayıtlı tarih korunuyor — bugünkü aralıkla hesaplanandan farklı."
                        : sonrakiTarihKilitli
                        ? `Bakım tarihinin ${bakimAraligiGun != null ? `${bakimAraligiGun} gün` : "1 yıl"} sonrası; km dolmazsa bu tarihte yapılır.`
                        : "Elle giriliyor — bakım tarihinden otomatik hesap uygulanmıyor."}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        if (dSonrakiTarihKayitli) { setDSonrakiTarihKayitli(false); setDSonrakiTarihElle(false); return; }
                        setDSonrakiTarihElle((v) => !v);
                      }}
                      className="shrink-0 whitespace-nowrap text-[10px] font-medium text-emerald-800 underline underline-offset-2 hover:text-emerald-900"
                    >
                      {dSonrakiTarihElle || dSonrakiTarihKayitli ? "↺ Aralıktan hesapla" : "Elle değiştir"}
                    </button>
                  </div>
                </div>
                </div>
              </div>
            )}

          </div>

          {/* DÜĞMELER ALTTA SABİT: form uzun, pencere kendi içinde kayıyor. Eskiden
              Kaydet'e ulaşmak için en alta kadar inmek gerekiyordu. sticky + pencerenin
              p-4 dolgusunu kenarlara taşıran negatif marj → çubuk kenardan kenara oturur.
              ŞERİDİN ALTINDAN SAYFA GÖRÜNMESİN: yapışkan öğe kabın DOLGU kutusuna
              yaslanır, DialogContent'in p-4'ü kadar (1rem) altta boşluk kalır ve form
              satırları oradan kayarken görünür — "-mb-4" akıştaki yeri çeker, bu boşluğu
              kapatmaz. İkinci gölge (0 2rem 0 0 #fff) o şeridi altta beyazla boyar;
              yerleşimi ve kaydırma yüksekliğini değiştirmez.
              bkz. lib/utils/form-alt-serit.ts — ALT_SERIT_DOLGU_KAPAT
              TELEFONDA KAYAN ALANIN DIŞINDA: pencere sabit yükseklikte, şerit en altta
              çakılı durur. İçeride kalsaydı kısa adımlarda içerikle birlikte yukarı
              kayıyor, altında boş bir alan bırakıyordu. */}
          <div className="sticky bottom-0 -mx-4 -mb-4 mt-3 flex gap-2 justify-end max-sm:mt-0 max-sm:shrink-0 border-t border-gray-200 bg-white px-4 py-3 shadow-[0_-6px_10px_-8px_rgba(0,0,0,0.25),0_2rem_0_0_#fff]">
            {/* DAR EKRAN: Geri / İleri. SON ADIMDA Kaydet. Geniş ekranda form tek
                sayfa olduğu için eskisi gibi İptal + Kaydet. Kaydet yalnız son adımda
                çıkar — kullanıcı daha doldurmadığı adımları atlayıp kaydetmesin. */}
            {darEkran ? (
              <>
                <Button
                  variant="outline"
                  onClick={() => (dAdim === 1 ? onKapat() : setDAdim((a) => a - 1))}
                  disabled={dialogLoading}
                >
                  {dAdim === 1 ? "İptal" : "Geri"}
                </Button>
                {dAdim < SON_ADIM ? (
                  <Button
                    className="bg-[#1E3A5F] text-white hover:bg-[#16304f]"
                    onClick={ileri}
                    disabled={dialogLoading}
                  >
                    İleri
                  </Button>
                ) : (
                  <Button
                    className={dTip === "tamirat" ? "bg-orange-600 hover:bg-orange-700 text-white" : dTip === "yedek_parca" ? "bg-purple-600 hover:bg-purple-700 text-white" : "bg-emerald-600 hover:bg-emerald-700 text-white"}
                    onClick={kaydet}
                    disabled={dialogLoading}
                  >
                    {dialogLoading ? "Kaydediliyor..." : "Kaydet"}
                  </Button>
                )}
              </>
            ) : (
              <>
                <Button variant="outline" onClick={onKapat} disabled={dialogLoading}>İptal</Button>
                <Button
                  className={dTip === "tamirat" ? "bg-orange-600 hover:bg-orange-700 text-white" : dTip === "yedek_parca" ? "bg-purple-600 hover:bg-purple-700 text-white" : "bg-emerald-600 hover:bg-emerald-700 text-white"}
                  onClick={kaydet}
                  disabled={dialogLoading}
                >
                  {dialogLoading ? "Kaydediliyor..." : "Kaydet"}
                </Button>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* MARKA PENCERESİ — "Yan sanayi" seçilince açılır. Tek soru, tek kutu:
          form penceresinin içine üç ayrı marka kutusu koymak formu uzatıyordu ve
          orijinal seçildiğinde boş boş duruyordu. Boşluğa tıklayınca kapanmaz
          (arkadaki form da kapanabiliyordu); Enter kaydeder. */}
      <Dialog open={markaParca !== null} onOpenChange={sadeceDugmeyleKapan((o) => { if (!o) markaIptal(); })}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-base">{markaParca} — hangi marka?</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <input
              autoFocus
              type="text"
              value={markaMetin}
              onChange={(e) => setMarkaMetin(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); markaKaydet(); } }}
              placeholder="Örn: Bosch, Mann, Filtron..."
              className="h-10 w-full rounded-lg border border-amber-300 bg-amber-50 px-3 text-sm outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-200"
            />
            <p className="text-[10px] text-gray-500">
              Yan sanayi parçanın markası kayda yazılır; bir dahaki bakımda
              &quot;geçen sefer ne takmıştık&quot; sorusunun cevabı budur.
            </p>
          </div>
          <div className="flex justify-between gap-2 pt-1">
            <Button variant="outline" onClick={markaIptal}>
              Vazgeç
            </Button>
            <Button className="bg-amber-600 hover:bg-amber-700 text-white" onClick={markaKaydet}>
              Tamam
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
