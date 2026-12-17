// TAŞERONLUK SÖZLEŞMESİ FORMU — değişken bilgiler girilir, metin otomatik yazılır.
//
// Alanlar ÜÇ örnek belgeden çıkarıldı (bkz. sozlesme-alt-onizleme.tsx başı).
// İki belge arasında değişen her şey burada bir alan; değişmeyen metin kalıpta.
// Boş bırakılan alanın cümlesi/paragrafı belgeye HİÇ BASILMAZ — sade Vezirköprü
// hâli de, kapsamlı Seyitgazi hâli de aynı formdan çıkıyor.
//
// ELLE GİRİLMEYENLER, bilerek:
//   · Sözleşme No → "<firma kısa adı>-<sıra>", firma seçilince hesaplanır.
//   · Sayfa sayısı → ön izleme ölçüyor, kapanış cümlesine kendisi yazıyor.
//   · İş adı / İKN / ana sözleşme tarihi / idare → seçilen ŞANTİYE kaydından.
//   · VKN, V.D., adres, telefon, e-posta → seçilen FİRMA kayıtlarından.
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createSozlesme, updateSozlesme, siradakiSira, sozlesmeNoYaz,
  getSozlesmeTaraflar, getSozlesmeSantiyeleri, santiyeIdareKaydet, hataMetni,
  type SozlesmeSantiye,
} from "@/lib/supabase/queries/sozlesmeler";
import { getFirmalar, updateFirma } from "@/lib/supabase/queries/firmalar";
import type {
  Firma, SozlesmeEkMadde, SozlesmeIsKalemi, SozlesmeTaraf, SozlesmeTuru, SozlesmeWithRelations,
} from "@/lib/supabase/types";
import OnizlemeSayfa from "@/components/shared/onizleme-sayfa";
import SozlesmeAltOnIzleme, { ALT_MADDE_SAYISI, bentHarfi } from "@/components/shared/sozlesme-alt-onizleme";
import { vdBuyuk } from "@/components/shared/sozlesme-onizleme";
import {
  Alan, Bolum, Eksik, EksikBilgiDialog, FirmaEkleDialog, SonKontrolUyarisi, TASERON_ZORUNLU,
  TarafEkleDialog, eksikAlanlar, selectClass,
} from "@/components/shared/sozlesme-taraf-dialoglar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ALT_SERIT_DOLGU_KAPAT } from "@/lib/utils/form-alt-serit";
import { yerelBugun } from "@/lib/utils/tarih";
import { formatMuhatap } from "@/lib/utils/isim";
import { Plus, Trash2, ChevronUp, ChevronDown, Eye, AlertTriangle } from "lucide-react";
import toast from "react-hot-toast";

/** Sözleşmenin ekleri — üç örnekte de aynı sekiz kalem. */
export const VARSAYILAN_EKLER = [
  "Yapım İşleri Genel Şartnamesi",
  "İdari Şartname",
  "Sözleşme Tasarısı",
  "Birim Fiyat Tarifleri ve Cetveli",
  "Mahal Listesi",
  "Özel Teknik Şartname",
  "Genel Teknik Şartname",
  "Ön / Kesin Projeler",
];

/** MADDE 02'nin kuyruğu — Seyitgazi belgesindeki sade hâli varsayılan. */
const VARSAYILAN_KONU = "Madde.03 a bendindeki tabloda belirtilen iş kalemleridir.";

/**
 * MADDE 06'ya eklenebilecek HAZIR ŞARTLAR — örnek belgelerden alındı.
 * Varsayılan olarak GELMİYOR: her biri işe özgü (Seyitgazi'nin mera komisyonu
 * şartı başka projede yanlış olur). Listeden seçilip eklenir, sonra düzenlenir.
 *
 * Üç örnekte de AYNI yerde duran üç paragraf buradan çıkarıldı ve kalıba
 * alındı: %30/%70 olur ile "iş yavaşlarsa personel/makine" MADDE 06'nın
 * belirli yerlerinde basılıyor, revize/yeni birim fiyat tenzilatı ise MADDE
 * 03'te tablonun altında. Özel şart olarak eklenince üçü de maddenin sonuna
 * düşüyordu, yani örneklerdeki yerinde durmuyordu.
 */
const HAZIR_SARTLAR: { ad: string; metin: string }[] = [
  {
    ad: "Sigorta prim borcu",
    metin: "TAŞERON, sözleşme kapsamındaki sigorta prim borcunu zamanında ödeyecek, aksi takdirde sözleşme İŞVEREN tarafından tek taraflı fesih edilecek ve TAŞERONUN SGK dosyası kapatılacaktır.",
  },
  {
    ad: "SGK priminin bir kısmı taşerona",
    metin: "İşin yapımı süresince Sosyal Sigorta Kurumuna ödenecek olan zorunlu sigorta priminin %75’i TAŞERON tarafından ödenecek olup, TAŞERONUN kendi marifetiyle bu primi dolduramaması durumunda ise İŞVEREN tarafından sözleşme konusu işyerinde çalıştırılacak sigortalı personelin primleri TAŞERON tarafından ödenecektir.",
  },
  {
    ad: "Arazi aracı bulundurma",
    metin: "TAŞERONUN ekibinde bulunan arazi ekibi için arazi koşullarına uygun ve en fazla 3 yaşında olmak üzere 2 adet klimalı arazi aracı, iş süresince (geçici kabul yapılıncaya kadar) her türlü gideri (yakıt, sigorta, vergi vb.) TAŞERONA ait olmak koşuluyla TAŞERON tarafından işyerinde bulundurulacaktır.",
  },
  {
    ad: "Şantiye binası",
    metin: "Mühendislik hizmetlerinin yürütülmesi için TAŞERON tarafından kurulacak olan şantiye binası İDARENİN istediği konumda ve istediği koşullarda olacaktır.",
  },
  // Aşağıdaki dördü arazi toplulaştırma (AT/TİGH) işlerine özgü; Bilecik ve
  // Seyitgazi örneklerinin ikisinde de aynı cümlelerle var, elle yazılmasın.
  {
    ad: "Mahkeme kararlarının düzeltilmesi",
    metin: "Arazi dağıtımları tescilden sonra mahkemelerden gelecek kararlar TAŞERON tarafından düzeltilecektir.",
  },
  {
    ad: "Blok planlarının arazi ile uyumu",
    metin: "Blok planları araziden alınan güncel veriler altlık olarak kullanılarak oluşturulacak, arazi ile blok planlarının uyumlu olması sağlanacaktır. Planlanan yollara duvar, direk, vb. rast gelmemelidir, aksi halde TAŞERON bu durumu yeni ölçümleri almak suretiyle derhal düzeltecektir.",
  },
  {
    ad: "Kırkbirler ve davalı parseller",
    metin: "Kırkbirler öncelikli olarak hızlı şekilde bitirilecektir. Davalı ve hisse hatalı parseller mümkün olduğunca proje dışı bırakılmalıdır.",
  },
  {
    ad: "Mera komisyonu",
    metin: "İDARENİN oluru ile mera komisyonu ile görüşülerek meraların projeye dâhil edilip edilmediği netleştirilecek, eğer projeye dâhil edilecekse kesinti yapılıp yapılmayacağı resmi yazı ile netleştirilecektir.",
  },
];

/** "120.000" / "78,75" → sayı · boş → null. Okunamazsa null (tahmin edilmez). */
function sayi(v: string): number | null {
  const t = v.trim();
  if (!t) return null;
  const n = Number(t.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

/** Tam sayı alanları (gün, nüsha, teminat) — kuruş/ondalık kabul etmez. */
function tamSayi(ham: string): number | null {
  const rakamlar = (ham.split(",")[0] ?? "").replace(/[^0-9]/g, "");
  if (!rakamlar) return null;
  const n = Number(rakamlar);
  return Number.isSafeInteger(n) ? n : null;
}

/** 2000000 → "2.000.000" (binlik nokta, kuruşsuz). */
function binlikYaz(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "";
  return Math.trunc(n).toLocaleString("tr-TR", { maximumFractionDigits: 0 });
}

/** Birim fiyat kutusunun görünen hâli — KURUŞ KORUNUR (78,75). */
function fiyatYaz(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "";
  return n.toLocaleString("tr-TR", { maximumFractionDigits: 2 });
}

/**
 * POZ BİRİM FİYATI — YAZILAN METNİ TEMİZLER (sayıya çevirmez).
 *
 * Alan sayıdan beslenirken virgül YAZILAMIYORDU: "78," anında 78'e çözümlenip
 * geri "78" basılıyor, virgül her tuşta siliniyordu; kuruş hiç girilemiyordu.
 * Bu yüzden satırda fiyat HAM METİN olarak tutuluyor, sayıya yalnız belgeye ve
 * kayda giderken çevriliyor.
 *
 * Kuruş İKİ HANE ile sınırlı: belgede fiyat en çok iki haneyle basılıyor, üçüncü
 * hane girilse kayıt ile belge birbirini tutmazdı.
 */
function fiyatTemizle(ham: string): string {
  const t = ham.replace(/[^0-9.,]/g, "");
  const v = t.indexOf(",");
  if (v < 0) return t;
  return t.slice(0, v + 1) + t.slice(v + 1).replace(/[.,]/g, "").slice(0, 2);
}

/** Formdaki satır: fiyat metin olarak durur (bkz. fiyatTemizle). */
type KalemSatir = { no: string | null; ad: string | null; birim: string | null; fiyatMetin: string };

const BOS_SATIR: KalemSatir = { no: null, ad: null, birim: null, fiyatMetin: "" };

type Props = {
  tur: SozlesmeTuru;
  /**
   * Sayfa iki forma da aynı özellikleri geçiyor; taşeronlukta taraf seçimi YOK
   * (her zaman işverenizdir), bu yüzden alınıp kullanılmıyor.
   */
  bizimRol?: "kiralayan" | "kiraya_veren";
  sozlesme?: SozlesmeWithRelations;
  onIzleme?: boolean;
  onKaydedildi: () => void;
  onIptal: () => void;
  kullaniciId?: string | null;
  kullaniciAd?: string | null;
};

export default function SozlesmeAltForm({
  tur, sozlesme, onIzleme, onKaydedildi, onIptal, kullaniciId, kullaniciAd,
}: Props) {
  const [firmalar, setFirmalar] = useState<Firma[]>([]);
  const [taraflar, setTaraflar] = useState<SozlesmeTaraf[]>([]);
  const [santiyeler, setSantiyeler] = useState<SozlesmeSantiye[]>([]);
  const [loading, setLoading] = useState(false);
  // "onay" = kaydetmeden önceki SON KONTROL ekrani: belge okunur, sonra kaydedilir.
  const [gorunum, setGorunum] = useState<"form" | "onizleme" | "onay">("form");
  const [onayTaraf, setOnayTaraf] = useState<SozlesmeTaraf | null>(null);
  const [olculenSayfa, setOlculenSayfa] = useState(1);
  const kokRef = useRef<HTMLDivElement>(null);

  const [tarih, setTarih] = useState(sozlesme?.sozlesme_tarihi ?? yerelBugun());
  const [nusha, setNusha] = useState(sozlesme?.nusha ? String(sozlesme.nusha) : "");
  const [firmaId, setFirmaId] = useState(sozlesme?.firma_id ?? "");
  const [tarafId, setTarafId] = useState(sozlesme?.taraf_id ?? "");

  // MADDE 02 — iş bilgileri (şantiyeden gelir, düzenlenebilir)
  const [santiyeId, setSantiyeId] = useState(sozlesme?.santiye_id ?? "");
  const [isAdi, setIsAdi] = useState(sozlesme?.is_adi ?? "");
  const [ikn, setIkn] = useState(sozlesme?.ihale_kayit_no ?? "");
  const [anaTarih, setAnaTarih] = useState(sozlesme?.ana_sozlesme_tarihi ?? "");
  const [idare, setIdare] = useState(sozlesme?.idare_adi ?? "");
  const [idareKaydediliyor, setIdareKaydediliyor] = useState(false);
  const [konuMetni, setKonuMetni] = useState(sozlesme?.konu_metni ?? VARSAYILAN_KONU);

  // MADDE 03
  // TABLO BAŞLIKLARI ARTIK SABİT: kısım başlığı, 1. sütun ve fiyat sütunu
  // başlıkları elle yazılabiliyordu; her sözleşmede aynı kaldığı için alanlar
  // kaldırıldı. Başlıklar ön izlemede sabit basılıyor (kisim_adi,
  // kalem_no_basligi, kalem_fiyat_basligi kolonları veritabanında duruyor ama
  // artık ne yazılıyor ne okunuyor).
  const [kalemler, setKalemler] = useState<KalemSatir[]>(
    sozlesme?.is_kalemleri?.length
      ? sozlesme.is_kalemleri.map((k) => ({
        no: k.no, ad: k.ad, birim: k.birim, fiyatMetin: fiyatYaz(k.fiyat),
      }))
      : [BOS_SATIR],
  );
  const [kapsamNotu, setKapsamNotu] = useState(sozlesme?.kapsam_notu ?? "");

  // MADDE 04
  const [fiyatFarki, setFiyatFarki] = useState(sozlesme?.fiyat_farki ?? true);
  const [ffOran, setFfOran] = useState(sozlesme?.fiyat_farki_orani != null ? String(sozlesme.fiyat_farki_orani) : "75");
  const [kdvEklenir, setKdvEklenir] = useState(sozlesme?.kdv_eklenir ?? true);

  // MADDE 05
  const [baslamaGun, setBaslamaGun] = useState(sozlesme?.baslama_gun != null ? String(sozlesme.baslama_gun) : "5");
  const [isyeriTeslimi, setIsyeriTeslimi] = useState(sozlesme?.isyeri_teslimi ?? true);
  const [sureGun, setSureGun] = useState(sozlesme?.sure_gun != null ? String(sozlesme.sure_gun) : "");
  const [sureUzatimi, setSureUzatimi] = useState(sozlesme?.sure_uzatimi_yansir ?? true);
  const [odenekSarti, setOdenekSarti] = useState(sozlesme?.odenek_sarti ?? true);

  // MADDE 06
  const [teknikSartname, setTeknikSartname] = useState(sozlesme?.teknik_sartname ?? "arazi toplulaştırması");
  const [bildirimGun, setBildirimGun] = useState(sozlesme?.bildirim_gun != null ? String(sozlesme.bildirim_gun) : "3");
  const [allrisk, setAllrisk] = useState(sozlesme?.allrisk ?? true);
  const [tevkifat, setTevkifat] = useState(sozlesme?.tevkifat ?? true);
  const [sartlar, setSartlar] = useState<string[]>(sozlesme?.ozel_sartlar ?? []);

  // MADDE 09-11 (araya İŞÇİLİK maddesi girdi)
  const [avans, setAvans] = useState(sozlesme?.avans ?? false);
  const [avansTutari, setAvansTutari] = useState<number | null>(sozlesme?.avans_tutari ?? null);
  const [odemeGun, setOdemeGun] = useState(sozlesme?.odeme_gun != null ? String(sozlesme.odeme_gun) : "5");
  const [odemePlani, setOdemePlani] = useState(sozlesme?.odeme_plani ?? "");
  const [teminatGecici, setTeminatGecici] = useState<number | null>(sozlesme?.teminat_gecici ?? null);
  const [teminatKesin, setTeminatKesin] = useState<number | null>(sozlesme?.teminat_kesin ?? null);
  const [gunlukCeza, setGunlukCeza] = useState<number | null>(sozlesme?.gunluk_ceza ?? null);
  const [cezaUstSiniri, setCezaUstSiniri] = useState(
    sozlesme?.ceza_ust_sinir != null ? String(sozlesme.ceza_ust_sinir) : "");

  // MADDE 12-13
  const [ekler, setEkler] = useState<string[]>(sozlesme?.ekler?.length ? sozlesme.ekler : VARSAYILAN_EKLER);
  const [yetkiliIl, setYetkiliIl] = useState(sozlesme?.yetkili_il ?? "");
  const [merciSozu, setMerciSozu] = useState(sozlesme?.merci_sozu ?? "mahkemeleri ve icra daireleri");
  // ——— Üç örnek karşılaştırılınca ortaya çıkan farklar ———
  const [olurSarti, setOlurSarti] = useState(sozlesme?.olur_sarti ?? true);
  const [yavasGidis, setYavasGidis] = useState(sozlesme?.yavas_gidis ?? true);
  const [namHesabina, setNamHesabina] = useState(sozlesme?.nam_hesabina ?? false);
  const [borcYaptirimi, setBorcYaptirimi] =
    useState<"teminat" | "kesinti">(sozlesme?.borc_yaptirimi ?? "teminat");
  const [tenzilatOrani, setTenzilatOrani] = useState(
    sozlesme?.tenzilat_orani != null ? String(sozlesme.tenzilat_orani) : (sozlesme?.id ? "" : "25"));
  const [ilKaydediliyor, setIlKaydediliyor] = useState(false);
  // KONUNUN DEVAMI okun ardında: her sözleşmede aynı kalıp yazılıyor, nadiren
  // değişiyor. Boş bırakılırsa kayıt durduğu için uyarıda kart kendiliğinden açılır.
  const [konuAcik, setKonuAcik] = useState(false);
  // MADDE 03'ün SON İKİ ALANI okun ardında: tenzilat oranı ile tablo altı
  // açıklama çoğu sözleşmede olduğu gibi geçiyor. Dolu bir kayıt düzenlenirken
  // kart AÇIK başlar, yazılmış metin okun arkasında kalmasın.
  const [ekAcik, setEkAcik] = useState(
    sozlesme?.tenzilat_orani != null || !!sozlesme?.kapsam_notu?.trim());

  const [ekMaddeler, setEkMaddeler] = useState<SozlesmeEkMadde[]>(sozlesme?.ek_maddeler ?? []);
  const [notlar, setNotlar] = useState(sozlesme?.notlar ?? "");

  const [siraNo, setSiraNo] = useState<number | null>(sozlesme?.sira_no ?? null);
  const [noHesaplaniyor, setNoHesaplaniyor] = useState(false);
  const [firmaDialog, setFirmaDialog] = useState(false);
  const [tarafDialog, setTarafDialog] = useState(false);
  const [eksikDialog, setEksikDialog] = useState(false);

  const listeleriYukle = useCallback(async () => {
    // Listeler okunamazsa SESSİZ KALINMAZ: taraf ya da iş bilgisi boş basılmış
    // bir sözleşme, hatası fark edilmeden imzaya gidebilir.
    try { setFirmalar((await getFirmalar()) ?? []); }
    catch { toast.error("Firma listesi yüklenemedi — işveren seçilemez."); }
    try { setTaraflar(await getSozlesmeTaraflar()); }
    catch { toast.error("Taşeron listesi yüklenemedi."); }
    try { setSantiyeler(await getSozlesmeSantiyeleri()); }
    catch { toast.error("İş listesi yüklenemedi — iş bilgileri elle girilmeli."); }
  }, []);
  useEffect(() => { listeleriYukle(); }, [listeleriYukle]);

  const secilenFirma = useMemo(() => firmalar.find((f) => f.id === firmaId) ?? null, [firmalar, firmaId]);
  const secilenTaraf = useMemo(() => taraflar.find((t) => t.id === tarafId) ?? null, [taraflar, tarafId]);
  const secilenSantiye = useMemo(() => santiyeler.find((x) => x.id === santiyeId) ?? null, [santiyeler, santiyeId]);

  // Taşeronluk sözleşmesinde telefon ve e-posta da belgeye basılıyor → zorunlu.
  const firmaEksik = useMemo(() => eksikAlanlar(secilenFirma, TASERON_ZORUNLU), [secilenFirma]);
  const tarafEksik = useMemo(() => eksikAlanlar(secilenTaraf, TASERON_ZORUNLU), [secilenTaraf]);

  // Sıradaki numara (yalnız yeni kayıtta; düzenlemede numara sabittir).
  useEffect(() => {
    if (sozlesme?.id || !firmaId) { if (!sozlesme?.id) setSiraNo(null); return; }
    let iptal = false;
    setNoHesaplaniyor(true);
    siradakiSira(firmaId)
      .then((n) => { if (!iptal) setSiraNo(n); })
      .catch(() => { if (!iptal) { setSiraNo(null); toast.error("Sözleşme numarası hesaplanamadı."); } })
      .finally(() => { if (!iptal) setNoHesaplaniyor(false); });
    return () => { iptal = true; };
  }, [firmaId, sozlesme?.id]);

  /**
   * İŞİN İDARESİ — önce işin kendi kaydı, yoksa aynı İKN'li ihale (sınır değer)
   * kaydından gelen ad. İhaleden gelen ad TAMAMI BÜYÜK yazılı olduğu için
   * panelin kurum yazımına (formatMuhatap) çevriliyor; kullanıcı düzeltebilir.
   */
  const santiyeIdaresi = (x: SozlesmeSantiye | null) =>
    (x?.idare_adi ?? "").trim() || formatMuhatap(x?.idare_ihaleden ?? "").trim();

  // İŞ SEÇİLİNCE iş adı / İKN / ana sözleşme tarihi / idare gelir.
  // ÜZERİNE YAZMAZ: elle değiştirilmiş değer korunur (şantiye kaydı eksik ya da
  // farklı yazılmış olabilir; sözleşmeye giren metin kullanıcınındır).
  useEffect(() => {
    if (!secilenSantiye) return;
    setIsAdi((eski) => (eski.trim() ? eski : secilenSantiye.is_adi ?? ""));
    setIkn((eski) => (eski.trim() ? eski : secilenSantiye.ihale_kayit_no ?? ""));
    setAnaTarih((eski) => (eski ? eski : secilenSantiye.sozlesme_tarihi ?? ""));
    setIdare((eski) => (eski.trim() ? eski : santiyeIdaresi(secilenSantiye)));
  }, [secilenSantiye]);

  // Yetkili il firma kaydından gelir (araç sözleşmesindeki ile aynı davranış).
  useEffect(() => {
    const il = secilenFirma?.yetkili_il?.trim();
    if (il) setYetkiliIl((eski) => (eski.trim() ? eski : il));
  }, [secilenFirma]);

  const sozlesmeNo = useMemo(() => {
    if (sozlesme?.sozlesme_no) return sozlesme.sozlesme_no;
    if (!secilenFirma || siraNo === null) return "";
    return sozlesmeNoYaz(secilenFirma.kisa_adi, secilenFirma.firma_adi, siraNo);
  }, [sozlesme?.sozlesme_no, secilenFirma, siraNo]);

  // BELGEYE VE KAYDA GİDEN HÂL: satırda fiyat metin, burada sayıya çevriliyor.
  const kalemlerSayili = useMemo<SozlesmeIsKalemi[]>(
    () => kalemler.map((k) => ({
      no: k.no, ad: k.ad, birim: k.birim, fiyat: sayi(k.fiyatMetin),
    })),
    [kalemler],
  );

  const taslak = useMemo(() => ({
    id: sozlesme?.id ?? "taslak",
    tur,
    sozlesme_no: sozlesmeNo || null,
    sira_no: siraNo,
    sozlesme_tarihi: tarih,
    firma_id: firmaId || null,
    kiralayan_vergi_dairesi: null,
    taraf_id: tarafId || null,
    karsi_unvan: secilenTaraf?.unvan ?? sozlesme?.karsi_unvan ?? "",
    karsi_adres: secilenTaraf?.adres ?? sozlesme?.karsi_adres ?? null,
    karsi_vkn: secilenTaraf?.vergi_no ?? sozlesme?.karsi_vkn ?? null,
    karsi_vergi_dairesi: secilenTaraf?.vergi_dairesi ?? sozlesme?.karsi_vergi_dairesi ?? null,
    karsi_telefon: secilenTaraf?.telefon ?? sozlesme?.karsi_telefon ?? null,
    karsi_eposta: secilenTaraf?.eposta ?? sozlesme?.karsi_eposta ?? null,
    santiye_id: santiyeId || null,
    konu: isAdi || "Taşeronluk",
    kalemler: [],
    // Bu üçü yalnız ARAÇ sözleşmesinde kullanılıyor; taşeronlukta boş geçiliyor.
    kira_gun: 0, fatura_zamani: "", odeme_gun: tamSayi(odemeGun),
    bedel_ek_satirlar: [], fatura_ek_satirlar: [], teminat_tutari: null,
    avans_tutari: avans ? avansTutari : null,
    kdv_fatura: null, kdv_odeme: null,
    ozel_sartlar: sartlar,
    yetkili_il: yetkiliIl || null,
    ek_maddeler: ekMaddeler,
    idare_adi: idare || null,
    is_adi: isAdi || null,
    ihale_kayit_no: ikn || null,
    ana_sozlesme_tarihi: anaTarih || null,
    konu_metni: konuMetni || null,
    is_kalemleri: kalemlerSayili,
    kapsam_notu: kapsamNotu || null,
    fiyat_farki: fiyatFarki,
    fiyat_farki_orani: sayi(ffOran),
    kdv_eklenir: kdvEklenir,
    baslama_gun: tamSayi(baslamaGun),
    isyeri_teslimi: isyeriTeslimi,
    sure_gun: tamSayi(sureGun),
    sure_uzatimi_yansir: sureUzatimi,
    odenek_sarti: odenekSarti,
    teknik_sartname: teknikSartname || null,
    bildirim_gun: tamSayi(bildirimGun),
    allrisk, tevkifat, avans,
    odeme_plani: odemePlani || null,
    teminat_gecici: teminatGecici,
    teminat_kesin: teminatKesin,
    gunluk_ceza: gunlukCeza,
    ceza_ust_sinir: sayi(cezaUstSiniri),
    ekler,
    merci_sozu: merciSozu || null,
    bizim_rol: "kiralayan" as const,
    sofor_taraf: "kiralayan" as const, // araç sözleşmesine özgü, taşeronlukta kullanılmaz
    olur_sarti: olurSarti,
    yavas_gidis: yavasGidis,
    nam_hesabina: namHesabina,
    borc_yaptirimi: borcYaptirimi,
    tenzilat_orani: sayi(tenzilatOrani),
    nusha: tamSayi(nusha),
    notlar: notlar || null,
    imzali_url: sozlesme?.imzali_url ?? null,
    imzali_ad: sozlesme?.imzali_ad ?? null,
    imzali_tarih: sozlesme?.imzali_tarih ?? null,
    imzali_yukleyen: sozlesme?.imzali_yukleyen ?? null,
    olusturan_id: null, olusturan_ad: null,
    silindi: false, silme_nedeni: null, silen_ad: null, silinme_tarihi: null,
    created_at: "", updated_at: "",
    firma: secilenFirma ? {
      id: secilenFirma.id, firma_adi: secilenFirma.firma_adi, kisa_adi: secilenFirma.kisa_adi,
      vergi_no: secilenFirma.vergi_no, vergi_dairesi: vdBuyuk(secilenFirma.vergi_dairesi) || null,
      adres: secilenFirma.adres, telefon: secilenFirma.telefon ?? null,
      faks: secilenFirma.faks ?? null, eposta: secilenFirma.eposta ?? null,
      antet_url: secilenFirma.antet_url, kase_url: secilenFirma.kase_url,
    } : null,
    santiye: null,
  }) as SozlesmeWithRelations, [
    sozlesme, tur, sozlesmeNo, siraNo, tarih, firmaId, tarafId, secilenTaraf, secilenFirma,
    santiyeId, isAdi, ikn, anaTarih, idare, konuMetni,
    kalemlerSayili, kapsamNotu, fiyatFarki, ffOran, kdvEklenir, baslamaGun, isyeriTeslimi, sureGun,
    sureUzatimi, odenekSarti, teknikSartname, bildirimGun, allrisk, tevkifat, sartlar,
    avans, avansTutari, odemeGun, odemePlani, teminatGecici, teminatKesin,
    gunlukCeza, cezaUstSiniri, ekler,
    yetkiliIl, merciSozu, nusha, ekMaddeler, notlar,
    olurSarti, yavasGidis, namHesabina, borcYaptirimi, tenzilatOrani,
  ]);

  // ——— satır yardımcıları ———
  function kalemEkle() { setKalemler((p) => [...p, BOS_SATIR]); }
  function kalemSil(i: number) { setKalemler((p) => (p.length <= 1 ? p : p.filter((_, x) => x !== i))); }
  function kalemYaz(i: number, yama: Partial<KalemSatir>) {
    setKalemler((p) => p.map((k, j) => (j === i ? { ...k, ...yama } : k)));
  }
  function kalemTasi(i: number, yon: -1 | 1) {
    setKalemler((p) => {
      const h = i + yon;
      if (h < 0 || h >= p.length) return p;
      const k = [...p];
      [k[i], k[h]] = [k[h], k[i]];
      return k;
    });
  }

  function listeTasi(liste: string[], i: number, yon: -1 | 1): string[] {
    const h = i + yon;
    if (h < 0 || h >= liste.length) return liste;
    const k = [...liste];
    [k[i], k[h]] = [k[h], k[i]];
    return k;
  }

  /**
   * İŞ SEÇİLDİĞİNDE iş adı, İKN, ana sözleşme tarihi ve idare o işin kaydından
   * YENİDEN yazılır. Üstteki etki yalnız boş alanı dolduruyor; iş adı artık
   * formda görünmediği için iş değiştirilince önceki işin adı sessizce kalırdı.
   */
  function santiyeSec(id: string) {
    setSantiyeId(id);
    const x = santiyeler.find((v) => v.id === id);
    if (!x) return; // seçim kaldırıldı — eldeki değerler elle düzenlensin diye durur
    setIsAdi(x.is_adi ?? "");
    setIkn(x.ihale_kayit_no ?? "");
    setAnaTarih(x.sozlesme_tarihi ?? "");
    setIdare(santiyeIdaresi(x));
  }

  function ekMaddeEkle() { setEkMaddeler((p) => [...p, { baslik: null, metin: "" }]); }
  function ekMaddeYaz(i: number, yama: Partial<SozlesmeEkMadde>) {
    setEkMaddeler((p) => p.map((e, j) => (j === i ? { ...e, ...yama } : e)));
  }

  /** İdare ŞANTİYE kaydına yazılır: aynı işin sonraki sözleşmelerinde gelsin. */
  async function idareKaydet() {
    if (!santiyeId || !idare.trim()) return;
    setIdareKaydediliyor(true);
    try {
      await santiyeIdareKaydet(santiyeId, idare.trim());
      await listeleriYukle();
      toast.success("İdare, iş kaydına işlendi.");
    } catch (e) {
      toast.error(`Kaydedilemedi: ${hataMetni(e)}`);
    } finally { setIdareKaydediliyor(false); }
  }

  async function yetkiliIlKaydet() {
    if (!secilenFirma || !yetkiliIl.trim()) return;
    setIlKaydediliyor(true);
    try {
      await updateFirma(secilenFirma.id, { yetkili_il: yetkiliIl.trim().toLocaleUpperCase("tr") });
      await listeleriYukle();
      toast.success("Yetkili mahkeme ili firma kaydına işlendi.");
    } catch (e) {
      toast.error(`Kaydedilemedi: ${hataMetni(e)}`);
    } finally { setIlKaydediliyor(false); }
  }

  async function kaydet() {
    if (!firmaId) { toast.error("İşveren firma seçilmeli."); return; }
    if (!tarafId) { toast.error("Taşeron firma seçilmeli."); return; }
    if (!tarih) { toast.error("Sözleşme tarihi zorunludur."); return; }
    if (!santiyeId) { toast.error("İş (şantiye) seçilmeli — iş adı, İKN ve idare oradan geliyor."); return; }
    if (!isAdi.trim()) { toast.error("Seçilen işin kaydında iş adı yok — MADDE 02 boş basılır."); return; }
    if (!konuMetni.trim()) {
      setKonuAcik(true);
      toast.error("Sözleşmenin konusu zorunludur — MADDE 02'de basılıyor, alan açıldı.");
      return;
    }
    if (tamSayi(baslamaGun) === null) { toast.error("İşe başlama süresi zorunludur — boş kalırsa MADDE 05'te gün sayısı basılmıyor."); return; }
    if (tamSayi(sureGun) === null) { toast.error("İşin süresi zorunludur — boş kalırsa MADDE 05'te süre basılmıyor."); return; }
    if (tamSayi(bildirimGun) === null) { toast.error("Bildirim süresi zorunludur — boş kalırsa MADDE 06'daki bildirim cümlesi eksik basılıyor."); return; }
    if (!yetkiliIl.trim()) { toast.error("Yetkili mahkeme ili zorunludur — boş bırakılırsa belgede boşluk basılıyor."); return; }
    if (avans && avansTutari === null) { toast.error("Avans işaretli — avans tutarı girilmeli ya da avans kapatılmalı."); return; }
    if (!sozlesme?.id && siraNo === null) { toast.error("Sözleşme numarası hesaplanamadı — kaydedilmedi."); return; }
    if (firmaEksik.length || tarafEksik.length) {
      setEksikDialog(true);
      toast.error("Taraf bilgilerinde eksik var — sözleşme kaydedilmedi.");
      return;
    }
    // SON KONTROL: doğrulama bitti ama KAYIT YOK. Sözleşme imzaya gidiyor;
    // yanlışı burada görmek, kaydedilmiş belgeyi sonradan düzeltmekten ucuz.
    sonKontroleGec(null);
  }

  /** Doğrulamayı geçti — belgeyi ekrana koy, kaydı kullanıcının onayına bırak. */
  function sonKontroleGec(taraf: SozlesmeTaraf | null) {
    setOnayTaraf(taraf);
    setGorunum("onay");
    // Kullanıcı formun ortasındaydı; belgenin başına çıkar.
    requestAnimationFrame(() => kokRef.current?.scrollIntoView({ block: "start" }));
  }

  /** "Okudum, Kaydet" — onay ekranı dışında kaydetmenin başka yolu yok. */
  async function onaylaVeKaydet() {
    await kaydetIsle(onayTaraf);
  }

  async function kaydetIsle(tarafUst?: SozlesmeTaraf | null) {
    const taraf = tarafUst ?? secilenTaraf;
    setLoading(true);
    try {
      const payload = {
        tur,
        sozlesme_no: sozlesmeNo || null,
        sira_no: siraNo,
        sozlesme_tarihi: tarih,
        firma_id: firmaId,
        taraf_id: tarafId,
        // ANLIK KOPYA: defterdeki firma sonradan düzeltilse de imzalanmış metin değişmesin.
        karsi_unvan: taraf?.unvan ?? "",
        karsi_adres: taraf?.adres ?? null,
        karsi_vkn: taraf?.vergi_no ?? null,
        karsi_vergi_dairesi: taraf?.vergi_dairesi ?? null,
        karsi_telefon: taraf?.telefon ?? null,
        karsi_eposta: taraf?.eposta ?? null,
        santiye_id: santiyeId || null,
        konu: isAdi.trim(),
        idare_adi: idare.trim() || null,
        is_adi: isAdi.trim(),
        ihale_kayit_no: ikn.trim() || null,
        ana_sozlesme_tarihi: anaTarih || null,
        konu_metni: konuMetni.trim() || null,
        is_kalemleri: kalemlerSayili
          .map((k) => ({
            ...k,
            no: k.no?.trim() || null, ad: k.ad?.trim() || null, birim: k.birim?.trim() || null,
          }))
          .filter((k) => k.no || k.ad || k.birim || k.fiyat !== null),
        kapsam_notu: kapsamNotu.trim() || null,
        fiyat_farki: fiyatFarki,
        fiyat_farki_orani: fiyatFarki ? sayi(ffOran) : null,
        kdv_eklenir: kdvEklenir,
        baslama_gun: tamSayi(baslamaGun),
        isyeri_teslimi: isyeriTeslimi,
        sure_gun: tamSayi(sureGun),
        sure_uzatimi_yansir: sureUzatimi,
        odenek_sarti: odenekSarti,
        teknik_sartname: teknikSartname.trim() || null,
        bildirim_gun: tamSayi(bildirimGun),
        allrisk, tevkifat, avans,
        odeme_gun: tamSayi(odemeGun),
        odeme_plani: odemePlani.trim() || null,
        teminat_gecici: teminatGecici,
        teminat_kesin: teminatKesin,
        gunluk_ceza: gunlukCeza,
        ceza_ust_sinir: sayi(cezaUstSiniri),
        avans_tutari: avans ? avansTutari : null,
        ozel_sartlar: sartlar.map((x) => x.trim()).filter(Boolean),
        ekler: ekler.map((x) => x.trim()).filter(Boolean),
        yetkili_il: yetkiliIl.trim() || null,
        merci_sozu: merciSozu.trim() || null,
        olur_sarti: olurSarti,
        yavas_gidis: yavasGidis,
        nam_hesabina: namHesabina,
        borc_yaptirimi: borcYaptirimi,
        tenzilat_orani: sayi(tenzilatOrani),
        nusha: tamSayi(nusha),
        ek_maddeler: ekMaddeler
          .map((e) => ({ baslik: e.baslik?.trim() || null, metin: e.metin?.trim() ?? "" }))
          .filter((e) => e.baslik || e.metin),
        notlar: notlar.trim() || null,
      };
      if (sozlesme?.id) await updateSozlesme(sozlesme.id, payload);
      else await createSozlesme({ ...payload, olusturan_id: kullaniciId ?? null, olusturan_ad: kullaniciAd ?? null });
      toast.success(sozlesme?.id ? "Sözleşme güncellendi." : `Sözleşme kaydedildi (${sozlesmeNo}).`);
      onKaydedildi();
    } catch (e) {
      const m = hataMetni(e);
      toast.error(/duplicate key|sozlesmeler_firma_sira_uq/i.test(m)
        ? "Bu numara az önce başka bir kullanıcıya verildi. Pencereyi kapatıp yeniden açın."
        : `Kaydedilemedi: ${m}`);
    } finally { setLoading(false); }
  }

  const onizleme = (
    <OnizlemeSayfa>
      <SozlesmeAltOnIzleme s={taslak} onSayfaSayisi={setOlculenSayfa} />
    </OnizlemeSayfa>
  );

  if (onIzleme) {
    return (
      <div className="space-y-4 min-w-0">
        {onizleme}
        <div className={`sticky bottom-0 z-20 -mx-4 flex flex-wrap items-center justify-end gap-2 rounded-b-xl border-t border-gray-200 bg-white px-4 py-3 ${ALT_SERIT_DOLGU_KAPAT}`}>
          <Button type="button" variant="outline" onClick={onIptal}>Kapat</Button>
        </div>
      </div>
    );
  }

  /** Küçük onay kutusu — metinde bir cümlenin açılıp kapanması. */
  const Tik = ({ isaretli, degis, etiket, ipucu }: {
    isaretli: boolean; degis: (v: boolean) => void; etiket: string; ipucu?: string;
  }) => (
    <label className="flex cursor-pointer items-start gap-2 rounded-md px-1 py-1 hover:bg-gray-50">
      <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[#1E3A5F]"
        checked={isaretli} onChange={(e) => degis(e.target.checked)} />
      <span className="text-[13px] leading-5 text-gray-700">
        {etiket}
        {ipucu && <span className="block text-[11.5px] leading-4 text-gray-500">{ipucu}</span>}
      </span>
    </label>
  );

  return (
    <div ref={kokRef} className="space-y-5 min-w-0">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-[12px] text-gray-500">
          {`${olculenSayfa} sayfa — kapanış cümlesine bu sayı yazılıyor`}
        </span>
        {/* NUMARA YALNIZ BURADA: hesaplanırken de yazılır, yoksa firma seçilene
            kadar kullanıcı numaranın nereden geleceğini göremezdi. */}
        {(sozlesmeNo || noHesaplaniyor) && (
          <span className="rounded-md bg-slate-100 px-2 py-1 font-mono text-[12px] font-semibold text-[#1E3A5F]">
            {noHesaplaniyor ? "hesaplanıyor…" : sozlesmeNo}
          </span>
        )}
      </div>

      {/* ÖN İZLEME HEP TAKILI: sayfa sayısını kendisi ölçüyor. display:none olmaz
          (ölçüm sıfırlanır), bu yüzden ekranın dışına alınıyor. */}
      {gorunum === "onay" && (
        <SonKontrolUyarisi dugme={sozlesme?.id ? "Okudum, Güncelle" : "Okudum, Kaydet"} />
      )}

      <div className={gorunum === "form" ? "pointer-events-none absolute -left-[99999px] top-0 w-[820px]" : "min-w-0"}
        aria-hidden={gorunum === "form"}>
        {onizleme}
      </div>

      {gorunum !== "form" ? null : (
      <>
      <Bolum baslik="Sözleşme Bilgisi">
        {/* "Sözleşme No" ALANI KALDIRILDI (kullanıcı isteği): numara elle
            girilmiyor, firma seçilince kendiliğinden hesaplanıyor ve başlıktaki
            rozette zaten görünüyor — formda ikinci kez salt okunur kutu gereksizdi. */}
        <Alan etiket="Sözleşme Tarihi *" ipucu="Kapanış cümlesinde basılır.">
          <Input type="date" value={tarih} onChange={(e) => setTarih(e.target.value)} />
        </Alan>
        <Alan etiket="Nüsha sayısı" ipucu="Boş bırakılırsa “… nüsha olarak” ifadesi basılmaz (yeni örnekte yok).">
          <Input inputMode="numeric" value={nusha} placeholder="2"
            onChange={(e) => setNusha(e.target.value.replace(/[^0-9]/g, ""))} />
        </Alan>
      </Bolum>

      {/* ——— MADDE 01 ——— */}
      <Bolum baslik="MADDE 01 — İŞVEREN (biz)">
        <Alan etiket="Firma *" ipucu="VKN, V.D., adres, telefon, faks ve e-posta firma kaydından gelir." genis>
          <div className="flex items-center gap-1.5">
            <select className={selectClass} value={firmaId} onChange={(e) => setFirmaId(e.target.value)}>
              <option value="">— Seçiniz —</option>
              {firmalar.map((f) => <option key={f.id} value={f.id}>{f.firma_adi}</option>)}
            </select>
            <Button type="button" variant="outline" className="h-9 w-9 shrink-0 p-0"
              title="Yeni firma ekle" onClick={() => setFirmaDialog(true)}>
              <Plus size={16} />
            </Button>
          </div>
          {secilenFirma && (
            <div className="mt-1.5 space-y-0.5 rounded-md bg-gray-50 px-2.5 py-2 text-[12px] leading-5 text-gray-600">
              <div>VKN: {secilenFirma.vergi_no || <Eksik>firma kaydında yok</Eksik>}</div>
              <div>Vergi Dairesi: {vdBuyuk(secilenFirma.vergi_dairesi) || <Eksik>firma kaydında yok</Eksik>}</div>
              <div>Adres: {secilenFirma.adres || <Eksik>firma kaydında yok</Eksik>}</div>
              <div>Telefon: {secilenFirma.telefon || <Eksik>firma kaydında yok</Eksik>}</div>
              <div>Faks: {secilenFirma.faks || <span className="text-gray-400">yok (belgeye basılmaz)</span>}</div>
              <div>E-Posta: {secilenFirma.eposta || <Eksik>firma kaydında yok</Eksik>}</div>
            </div>
          )}
        </Alan>
      </Bolum>

      <Bolum baslik="MADDE 01 — TAŞERON (karşı taraf)">
        <Alan etiket="Firma *" ipucu="Listede yoksa + ile ekleyin; unvan, adres, VKN, V.D., telefon ve e-posta kaydedilir." genis>
          <div className="flex items-center gap-1.5">
            <select className={selectClass} value={tarafId} onChange={(e) => setTarafId(e.target.value)}>
              <option value="">— Seçiniz —</option>
              {taraflar.map((t) => <option key={t.id} value={t.id}>{t.unvan}</option>)}
            </select>
            <Button type="button" variant="outline" className="h-9 w-9 shrink-0 p-0"
              title="Yeni firma ekle" onClick={() => setTarafDialog(true)}>
              <Plus size={16} />
            </Button>
          </div>
          {secilenTaraf && (
            <div className="mt-1.5 space-y-0.5 rounded-md bg-gray-50 px-2.5 py-2 text-[12px] leading-5 text-gray-600">
              <div>VKN: {secilenTaraf.vergi_no || <Eksik>kayıtlı değil</Eksik>}</div>
              <div>Vergi Dairesi: {vdBuyuk(secilenTaraf.vergi_dairesi) || <Eksik>kayıtlı değil</Eksik>}</div>
              <div>Adres: {secilenTaraf.adres || <Eksik>kayıtlı değil</Eksik>}</div>
              <div>Telefon: {secilenTaraf.telefon || <Eksik>kayıtlı değil</Eksik>}</div>
              <div>E-Posta: {secilenTaraf.eposta || <Eksik>kayıtlı değil</Eksik>}</div>
            </div>
          )}
        </Alan>
      </Bolum>

      {/* ——— MADDE 02 ——— */}
      {/* KONUNUN DEVAMI dışındaki alanlar hep görünür (özet); o alan okun ardında. */}
      <Bolum baslik="MADDE 02 — İş, İdare ve Sözleşmenin Konusu"
        katlanir acik={konuAcik} degis={() => setKonuAcik((v) => !v)}
        ozet={<>
        <Alan etiket="İş (şantiye) *"
          ipucu="Yalnız SÜREN işler listelenir; kabulü yapılmış, tasfiye ya da devredilmiş işler gelmez. İş adı, İKN, ana sözleşme tarihi ve idare bu seçimden gelir — listede yoksa önce İş Deneyim Belgeleri'nden açılmalı." genis>
          <select className={selectClass} value={santiyeId} onChange={(e) => santiyeSec(e.target.value)}>
            <option value="">— Seçiniz —</option>
            {santiyeler.map((x) => <option key={x.id} value={x.id}>{x.is_adi}</option>)}
            {/* DÜZENLEMEDE: sözleşmenin işi bu arada bitmişse listede yok; seçim
                boş görünüp sessizce kopmasın diye kendi satırı eklenir. */}
            {santiyeId && !santiyeler.some((x) => x.id === santiyeId) && (
              <option value={santiyeId}>
                {`${sozlesme?.santiye?.is_adi ?? isAdi ?? ""} (iş bitmiş)`}
              </option>
            )}
          </select>
        </Alan>
        {/* İŞİN ADI ALANI YOK: ad yukarıdaki iş seçiminden geliyor, iki yerde
            göstermenin anlamı yoktu. Bu yüzden iş seçimi artık ZORUNLU. */}
        <Alan etiket="İhale kayıt no">
          <Input value={ikn} onChange={(e) => setIkn(e.target.value)} placeholder="2023/1554525" />
        </Alan>
        <Alan etiket="İşveren–İdare sözleşme tarihi" ipucu="Bu sözleşmenin değil, ASIL sözleşmenin tarihi.">
          <Input type="date" value={anaTarih} onChange={(e) => setAnaTarih(e.target.value)} />
        </Alan>
        <Alan etiket="İDARE" ipucu="MADDE 01'de “İDARE:” satırına basılır." genis>
          <div className="flex items-center gap-1.5">
            <Input value={idare} onChange={(e) => setIdare(e.target.value)}
              placeholder="Devlet Su İşleri Genel Müdürlüğü 3. Bölge Müdürlüğü / Eskişehir" />
            {santiyeId && !secilenSantiye?.idare_adi?.trim() && (
              <Button type="button" size="sm" variant="outline" className="h-9 shrink-0"
                disabled={idareKaydediliyor || !idare.trim()} onClick={idareKaydet}>
                {idareKaydediliyor ? "…" : "İşe kaydet"}
              </Button>
            )}
          </div>
          {santiyeId && !secilenSantiye?.idare_adi?.trim() && (
            <p className="mt-1 flex items-start gap-1 text-[11.5px] text-amber-700">
              <AlertTriangle size={12} className="mt-0.5 shrink-0" />
              <span>
                {secilenSantiye?.idare_ihaleden
                  ? `İşin kaydında idare yok; bu ad ${secilenSantiye.ihale_kayit_no} İKN'li sınır değer hesabından geldi. Doğruysa “İşe kaydet” deyin, aynı işin sonraki taşeron sözleşmelerinde kendiliğinden gelsin.`
                  : "Bu işin kaydında idare yok. “İşe kaydet” derseniz aynı işin sonraki taşeron sözleşmelerinde kendiliğinden gelir."}
              </span>
            </p>
          )}
        </Alan>
        </>}>
        <Alan etiket="Konunun devamı" genis
          ipucu="Cümle şöyle kuruluyor: “… ihale kayıt numaralı <iş adı> işinin” + buraya yazdığınız metin. Kalıp hazır geliyor; değişmiyorsa dokunmayın.">
          <Textarea rows={2} value={konuMetni} onChange={(e) => setKonuMetni(e.target.value)} />
        </Alan>
      </Bolum>

      {/* ——— MADDE 03 ——— */}
      <div className="rounded-lg border border-gray-200 p-3.5">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-gray-800">MADDE 03 — Taşeronun Yüklenimindeki İşler</h3>
          <Button type="button" size="sm" variant="outline" onClick={kalemEkle}>
            <Plus size={14} className="mr-1" /> Satır Ekle
          </Button>
        </div>
        {/* BAŞLIK ALANLARI YOK: tablo başlıkları ("Sıra No", "İş Kaleminin Adı
            ve Kısa Açıklaması", "Ölçü Birimi", "Taşeron Birim Fiyat (TL)")
            ön izlemede sabit; kısım başlığı satırı da basılmıyor. */}
        <div className="space-y-2">
          {kalemler.map((k, i) => (
            <div key={i} className="rounded-md border border-gray-200 bg-gray-50/60 p-2.5">
              <div className="mb-1.5 flex items-center gap-1.5">
                <Input className="h-8 w-28 bg-white text-[13px]" placeholder="SEYİT-1 / 11"
                  value={k.no ?? ""} onChange={(e) => kalemYaz(i, { no: e.target.value })} />
                <Input className="h-8 w-24 bg-white text-[13px]" placeholder="adet"
                  value={k.birim ?? ""} onChange={(e) => kalemYaz(i, { birim: e.target.value })} />
                <div className="relative w-36">
                  <Input className="h-8 bg-white pr-8 text-right text-[13px]" placeholder="78,75"
                    inputMode="decimal" value={k.fiyatMetin}
                    onChange={(e) => kalemYaz(i, { fiyatMetin: fiyatTemizle(e.target.value) })} />
                  <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[12px] text-gray-500">TL</span>
                </div>
                <div className="ml-auto flex shrink-0 items-center gap-0.5">
                  <button type="button" onClick={() => kalemTasi(i, -1)} disabled={i === 0} title="Yukarı taşı"
                    className="rounded p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700 disabled:opacity-30">
                    <ChevronUp size={14} />
                  </button>
                  <button type="button" onClick={() => kalemTasi(i, 1)} disabled={i === kalemler.length - 1} title="Aşağı taşı"
                    className="rounded p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700 disabled:opacity-30">
                    <ChevronDown size={14} />
                  </button>
                  <button type="button" onClick={() => kalemSil(i)} title="Satırı sil"
                    className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600">
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
              <Textarea rows={2} className="bg-white text-[13px]" placeholder="İş kaleminin adı ve kısa açıklaması"
                value={k.ad ?? ""} onChange={(e) => kalemYaz(i, { ad: e.target.value })} />
            </div>
          ))}
        </div>
        {/* TENZİLAT + TABLO ALTI AÇIKLAMA okun ardında. KAPALIYKEN DE NE
            BASILDIĞI YAZIYOR (sağdaki özet): tenzilat yeni sözleşmede %25
            geliyor, görünmeyen bir alan yüzünden belgeye habersiz paragraf
            girmesin. */}
        <div className="mt-3 border-t border-gray-200 pt-2.5">
          <button type="button" onClick={() => setEkAcik((v) => !v)} aria-expanded={ekAcik}
            className="flex w-full items-center gap-1.5 text-left">
            <ChevronDown size={15}
              className={`shrink-0 text-gray-400 transition-transform ${ekAcik ? "rotate-180" : ""}`} />
            <span className="text-[12.5px] font-medium text-gray-700">
              Revize / yeni birim fiyat tenzilatı ve tablo altı açıklama
            </span>
            {!ekAcik && (
              <span className="ml-auto shrink-0 text-[11.5px] text-gray-500">
                {[
                  tenzilatOrani.trim() ? `tenzilat %${tenzilatOrani.trim()}` : "tenzilat yok",
                  kapsamNotu.trim() ? "açıklama var" : null,
                ].filter(Boolean).join(" · ")}
              </span>
            )}
          </button>
          {ekAcik && (
            <>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <Label className="text-[12px]">Revize / yeni birim fiyat tenzilatı</Label>
                <div className="relative w-24">
                  <Input className="h-8 pr-6 text-right text-[13px]" inputMode="decimal"
                    value={tenzilatOrani} onChange={(e) => setTenzilatOrani(e.target.value)} />
                  <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[12px] text-gray-500">%</span>
                </div>
                <p className="text-[11.5px] leading-4 text-gray-500">
                  Tablonun altına standart tenzilat paragrafı basılır. Boş bırakılırsa hiç basılmaz.
                </p>
              </div>
              <div className="mt-3">
                <Label className="mb-1 block text-[12px]">Tablo altı açıklama</Label>
                <Textarea rows={3} value={kapsamNotu} onChange={(e) => setKapsamNotu(e.target.value)}
                  placeholder="Örn. yer teslim işlerinin kapsamı ya da yeni/revize birim fiyat kuralı. Her satır ayrı paragraf olur." />
              </div>
            </>
          )}
        </div>
      </div>

      {/* ——— MADDE 04 ——— */}
      <Bolum baslik="MADDE 04 — İşin Bedeli">
        <Alan etiket="Fiyat farkı" genis>
          <div className="space-y-1">
            <Tik isaretli={fiyatFarki} degis={setFiyatFarki}
              etiket="Fiyat farkı ödenecek"
              ipucu="Kapalıysa “Fiyat Farkı Ödenmeyecektir.” cümlesi basılır." />
            {fiyatFarki && (
              <div className="flex items-center gap-2 pl-6">
                <Label className="text-[12px]">İşveren hakedişindeki fiyat farkının</Label>
                <div className="relative w-24">
                  <Input className="h-8 pr-6 text-right text-[13px]" inputMode="decimal"
                    value={ffOran} onChange={(e) => setFfOran(e.target.value)} />
                  <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[12px] text-gray-500">%</span>
                </div>
                <span className="text-[12px] text-gray-600">’i eklenir</span>
              </div>
            )}
            <Tik isaretli={kdvEklenir} degis={setKdvEklenir}
              etiket="Bedele yürürlükteki KDV eklenir" />
          </div>
        </Alan>
      </Bolum>

      {/* ——— MADDE 05 ——— */}
      <Bolum baslik="MADDE 05 — İşe Başlanması, Ödenek ve Süre">
        <Alan etiket="İmzadan sonra işe başlama (gün)">
          <Input inputMode="numeric" value={baslamaGun}
            onChange={(e) => setBaslamaGun(e.target.value.replace(/[^0-9]/g, ""))} />
        </Alan>
        <Alan etiket="İşin süresi (gün)" ipucu="Belgeye rakam ve yazıyla basılır: 950 (Dokuz Yüz Elli).">
          <Input inputMode="numeric" value={sureGun}
            onChange={(e) => setSureGun(e.target.value.replace(/[^0-9]/g, ""))} />
        </Alan>
        <Alan etiket="Seçenekler" genis>
          <div className="space-y-0.5">
            <Tik isaretli={isyeriTeslimi} degis={setIsyeriTeslimi}
              etiket="Aynı süre içinde işyeri teslimi de yapılacak" />
            <Tik isaretli={sureUzatimi} degis={setSureUzatimi}
              etiket="İdarece verilen süre uzatımları taşerona yansıtılacak" />
            <Tik isaretli={odenekSarti} degis={setOdenekSarti}
              etiket="Yıllık ödenek kadar iş yapma şartı yazılsın" />
            <Tik isaretli={namHesabina} degis={setNamHesabina}
              etiket="İşler taşeron nam ve hesabına yaptırılabilir (bedel farkı borç/alacak yazılır)"
              ipucu="Üç örnekten yalnız Seyitgazi’de var; bu yüzden hazır gelmiyor." />
          </div>
        </Alan>
      </Bolum>

      {/* ——— MADDE 06 ——— */}
      <div className="rounded-lg border border-gray-200 p-3.5">
        <h3 className="mb-2.5 text-sm font-semibold text-gray-800">MADDE 06 — İşin Yapımı ve Yürütülmesi</h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label className="mb-1 block text-[13px]">Esas alınacak teknik şartname</Label>
            <Input value={teknikSartname} onChange={(e) => setTeknikSartname(e.target.value)}
              placeholder="arazi toplulaştırması" />
            <p className="mt-1 text-[11.5px] leading-4 text-gray-500">
              “… 4734 ve 4735 sayılı şartnameler ve <b>{teknikSartname || "…"}</b> teknik şartnamesi esas alınır.”
              Boşsa o kısım basılmaz.
            </p>
          </div>
          <div>
            <Label className="mb-1 block text-[13px]">İletişim değişikliği bildirimi (iş günü)</Label>
            <Input inputMode="numeric" value={bildirimGun}
              onChange={(e) => setBildirimGun(e.target.value.replace(/[^0-9]/g, ""))} />
          </div>
        </div>
        <div className="mt-2 space-y-0.5">
          <Tik isaretli={allrisk} degis={setAllrisk}
            etiket="Taşeronun temin edecekleri arasına “Allrisk sigortası” girsin" />
          <Tik isaretli={tevkifat} degis={setTevkifat}
            etiket="Kurumlar vergisi / KDV tevkifatı paragrafı basılsın" />
          <Tik isaretli={olurSarti} degis={setOlurSarti}
            etiket="%30 ve %70 tamamlanınca idareden olur alınması (maddenin ilk paragrafı)" />
          <Tik isaretli={yavasGidis} degis={setYavasGidis}
            etiket="İş yavaşlarsa işveren personel/makine başlatır, bedeli taşerona yazılır" />
        </div>
        <div className="mt-2">
          <Label className="mb-1 block text-[12px]">Taşeronun borcu işverene yansırsa</Label>
          <select className={`${selectClass} h-9`} value={borcYaptirimi}
            onChange={(e) => setBorcYaptirimi(e.target.value as "teminat" | "kesinti")}>
            <option value="teminat">Teminat senedi işveren lehine gelir kaydedilebilir</option>
            <option value="kesinti">Taşeronun ödemesinden kesilip üçüncü şahsa ödenebilir</option>
          </select>
          <p className="mt-1 text-[11.5px] leading-4 text-gray-500">
            Örneklerde iki ayrı yaptırım yazılmış; cümlenin sonu buna göre değişiyor.
          </p>
        </div>

        <div className="mt-3 border-t border-gray-200 pt-3">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-[13px] font-semibold text-gray-800">İşe özgü şartlar</h4>
            <div className="flex items-center gap-1.5">
              <select className={`${selectClass} h-8 w-56 text-[12px]`} value=""
                onChange={(e) => {
                  const h = HAZIR_SARTLAR.find((x) => x.ad === e.target.value);
                  if (h) setSartlar((p) => [...p, h.metin]);
                }}>
                <option value="">+ Hazır şart ekle…</option>
                {HAZIR_SARTLAR.map((h) => <option key={h.ad} value={h.ad}>{h.ad}</option>)}
              </select>
              <Button type="button" size="sm" variant="outline" onClick={() => setSartlar((p) => [...p, ""])}>
                <Plus size={14} className="mr-1" /> Boş Şart
              </Button>
            </div>
          </div>
          <p className="mb-2 text-[11.5px] leading-4 text-gray-500">
            MADDE 06’nın sonuna paragraf olarak girer. Hazır gelmiyor: her işte değişiyor
            (SGK primi, arazi aracı, şantiye binası, mera komisyonu…).
          </p>
          <div className="space-y-2">
            {sartlar.map((x, i) => (
              <div key={i} className="flex items-start gap-1.5">
                <span className="mt-2 w-5 shrink-0 text-right text-xs text-gray-400">{i + 1}.</span>
                <Textarea rows={3} value={x} className="flex-1 text-[13px]"
                  onChange={(e) => setSartlar((p) => p.map((y, j) => (j === i ? e.target.value : y)))} />
                <div className="flex shrink-0 flex-col items-center gap-0.5 pt-1">
                  <button type="button" onClick={() => setSartlar((p) => listeTasi(p, i, -1))} disabled={i === 0}
                    title="Yukarı taşı" className="rounded p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700 disabled:opacity-30">
                    <ChevronUp size={14} />
                  </button>
                  <button type="button" onClick={() => setSartlar((p) => listeTasi(p, i, 1))} disabled={i === sartlar.length - 1}
                    title="Aşağı taşı" className="rounded p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700 disabled:opacity-30">
                    <ChevronDown size={14} />
                  </button>
                  <button type="button" onClick={() => setSartlar((p) => p.filter((_, j) => j !== i))}
                    title="Şartı sil" className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600">
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
            {sartlar.length === 0 && (
              <p className="py-1 text-[12px] text-gray-400">İşe özgü şart yok — MADDE 06 yalnız kalıp metinle basılır.</p>
            )}
          </div>
        </div>
      </div>

      {/* MADDE 08 (Kontrollük ve Kabul) FORMDA YOK: tek seçeneği olan "geçici
          ve kesin kabule" tiki kaldırıldı, madde metni her sözleşmede aynı
          basılıyor. */}

      <Bolum baslik="MADDE 09 — Hakedişlerin Tanzimi ve Ödeme Şekli">
        <Alan etiket="Ödeme süresi (iş günü)"
          ipucu="“İŞVEREN hakedişini İDAREDEN tahsil ettikten sonra en fazla N iş günü içerisinde…”. Boşsa bu cümle basılmaz.">
          <Input inputMode="numeric" value={odemeGun}
            onChange={(e) => setOdemeGun(e.target.value.replace(/[^0-9]/g, ""))} />
        </Alan>
        <Alan etiket="Avans">
          <Tik isaretli={avans} degis={setAvans}
            etiket="Avans ödenecek"
            ipucu="Kapalıysa “avans ödemesi yapılmayacaktır” cümlesi basılır." />
        </Alan>
        {/* Avans açıkken tutar zorunlu: eskiden belgede avansa dair tek kelime
            yazmıyordu, yalnız "avans yok" hâli basılıyordu. */}
        {avans && (
          <Alan etiket="Avans tutarı (TL) *"
            ipucu="“… tutarında avans ödenecek olup, hakedişlerinden mahsup edilecektir.”">
            <Input inputMode="numeric" className="text-right" value={binlikYaz(avansTutari)}
              onChange={(e) => setAvansTutari(tamSayi(e.target.value))} placeholder="500.000" />
          </Alan>
        )}
        <Alan etiket="Ara ödeme planı (isteğe bağlı)" genis
          ipucu="Kalıpta YOK. Vezirköprü örneğindeki gibi ara ödemeler varsa buraya yazın; boşsa basılmaz.">
          <Textarea rows={3} value={odemePlani} onChange={(e) => setOdemePlani(e.target.value)} />
        </Alan>
      </Bolum>

      <Bolum baslik="MADDE 10-11 — Cezai Şartlar ve Fesih">
        <Alan etiket="Teminat — geçici kabule kadar (TL)" ipucu="Boşsa teminat paragrafı hiç basılmaz.">
          <Input inputMode="numeric" className="text-right" value={binlikYaz(teminatGecici)}
            onChange={(e) => setTeminatGecici(tamSayi(e.target.value))} placeholder="2.000.000" />
        </Alan>
        <Alan etiket="Teminat — kesin kabule kadar (TL)">
          <Input inputMode="numeric" className="text-right" value={binlikYaz(teminatKesin)}
            onChange={(e) => setTeminatKesin(tamSayi(e.target.value))} placeholder="1.000.000" />
        </Alan>
        <Alan etiket="İş programına uyulmamasının günlük cezası (TL)"
          ipucu="Boşsa ceza paragrafı basılmaz.">
          <Input inputMode="numeric" className="text-right" value={binlikYaz(gunlukCeza)}
            onChange={(e) => setGunlukCeza(tamSayi(e.target.value))} placeholder="1.000" />
        </Alan>
        {/* ÜST SINIR: sınırsız cezai şartı hâkim aşırı görüp indirebiliyor. */}
        <Alan etiket="Ceza üst sınırı (toplam iş bedelinin %'i)"
          ipucu="“… cezaların toplamı, toplam iş bedelinin %N’ini aşamaz.” Boşsa bu cümle basılmaz.">
          <Input inputMode="decimal" className="text-right" value={cezaUstSiniri}
            onChange={(e) => setCezaUstSiniri(e.target.value.replace(/[^0-9,]/g, ""))} placeholder="10" />
        </Alan>
      </Bolum>

      {/* ——— EKLER ——— */}
      <div className="rounded-lg border border-gray-200 p-3.5">
        <div className="mb-1 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-gray-800">MADDE 12 — Sözleşmenin Ekleri</h3>
          <Button type="button" size="sm" variant="outline" onClick={() => setEkler((p) => [...p, ""])}>
            <Plus size={14} className="mr-1" /> Ek Ekle
          </Button>
        </div>
        <p className="mb-2 text-[11.5px] leading-4 text-gray-500">
          Belgedeki a) b) c) … bentleri bu listeden türüyor; maddenin sonundaki “a,b,c…
          bentlerindeki bilgi ve belgeler” cümlesi de buna göre yazılıyor.
        </p>
        <div className="space-y-1">
          {ekler.map((x, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <span className="w-5 shrink-0 text-right text-xs text-gray-400">{bentHarfi(i)})</span>
              <Input className="h-8 flex-1 text-[13px]" value={x}
                onChange={(e) => setEkler((p) => p.map((y, j) => (j === i ? e.target.value : y)))} />
              <button type="button" onClick={() => setEkler((p) => listeTasi(p, i, -1))} disabled={i === 0}
                title="Yukarı taşı" className="rounded p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700 disabled:opacity-30">
                <ChevronUp size={14} />
              </button>
              <button type="button" onClick={() => setEkler((p) => listeTasi(p, i, 1))} disabled={i === ekler.length - 1}
                title="Aşağı taşı" className="rounded p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700 disabled:opacity-30">
                <ChevronDown size={14} />
              </button>
              <button type="button" onClick={() => setEkler((p) => p.filter((_, j) => j !== i))}
                title="Eki sil" className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600">
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* ——— YETKİ ——— */}
      <Bolum baslik="MADDE 13 — Yetkili Mahkeme">
        <Alan etiket="İl"
          ipucu={secilenFirma?.yetkili_il
            ? `Firma kaydından geldi (${secilenFirma.yetkili_il}).`
            : "“… çözümünden X mahkemeleri ve icra daireleri yetkilidir.”"}>
          <div className="flex items-center gap-1.5">
            <Input value={yetkiliIl} placeholder="TOKAT"
              onChange={(e) => setYetkiliIl(e.target.value.toLocaleUpperCase("tr"))} />
            {secilenFirma && !secilenFirma.yetkili_il && (
              <Button type="button" size="sm" variant="outline" className="h-9 shrink-0"
                disabled={ilKaydediliyor || !yetkiliIl.trim()} onClick={yetkiliIlKaydet}>
                {ilKaydediliyor ? "…" : "Firmaya kaydet"}
              </Button>
            )}
          </div>
        </Alan>
        <Alan etiket="Merci ifadesi">
          <select className={selectClass} value={merciSozu} onChange={(e) => setMerciSozu(e.target.value)}>
            <option value="mahkemeleri ve icra daireleri">mahkemeleri ve icra daireleri</option>
            <option value="mahkemeleri ve mercileri">mahkemeleri ve mercileri</option>
          </select>
        </Alan>
      </Bolum>

      {/* ——— EK MADDELER ——— */}
      <div className="rounded-lg border border-gray-200 p-3.5">
        <div className="mb-1 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-gray-800">Ek Maddeler</h3>
          <Button type="button" size="sm" variant="outline" onClick={ekMaddeEkle}>
            <Plus size={14} className="mr-1" /> Yeni Madde
          </Button>
        </div>
        <p className="mb-2.5 text-[12px] text-gray-500">
          {ekMaddeler.length === 0
            ? `Kalıpta ${ALT_MADDE_SAYISI} madde var. Bu sözleşmeye özgü bir madde gerekiyorsa “Yeni Madde” ile ekleyin.`
            : `MADDE ${ALT_MADDE_SAYISI}'ten sonra basılır; sözleşme ${ALT_MADDE_SAYISI + ekMaddeler.length} maddeden ibaret olur.`}
        </p>
        <div className="space-y-2">
          {ekMaddeler.map((e, i) => (
            <div key={i} className="rounded-md border border-gray-200 bg-gray-50/60 p-2.5">
              <div className="mb-1.5 flex items-center gap-1.5">
                <span className="shrink-0 rounded bg-white px-1.5 py-0.5 font-mono text-[11.5px] font-semibold text-[#1E3A5F] ring-1 ring-gray-200">
                  {`MADDE ${String(ALT_MADDE_SAYISI + 1 + i).padStart(2, "0")}`}
                </span>
                <Input className="h-8 flex-1 bg-white text-[13px]" placeholder="Madde başlığı (belgede büyük harf basılır)"
                  value={e.baslik ?? ""} onChange={(ev) => ekMaddeYaz(i, { baslik: ev.target.value })} />
                <button type="button" onClick={() => setEkMaddeler((p) => p.filter((_, j) => j !== i))}
                  title="Maddeyi sil" className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600">
                  <Trash2 size={14} />
                </button>
              </div>
              <Textarea rows={3} className="bg-white" placeholder="Madde metni…"
                value={e.metin} onChange={(ev) => ekMaddeYaz(i, { metin: ev.target.value })} />
            </div>
          ))}
        </div>
      </div>

      <Bolum baslik="Panel Notu (belgeye basılmaz)">
        <Alan etiket="Not" genis>
          <Textarea rows={2} value={notlar} onChange={(e) => setNotlar(e.target.value)} />
        </Alan>
      </Bolum>
      </>
      )}

      <div className={`sticky bottom-0 z-20 -mx-4 flex flex-wrap items-center justify-end gap-2 rounded-b-xl border-t border-gray-200 bg-white px-4 py-3 ${ALT_SERIT_DOLGU_KAPAT}`}>
        {/* ÖN İZLEMEDE İPTAL YOK: belgeyi okurken yanlışlıkla basılıp girilen
            her şey gidiyordu. O ekranda yalnız "Geri Dön" ve "Kaydet" var. */}
        {gorunum === "form" && (
          <Button type="button" variant="outline" onClick={onIptal} disabled={loading}>İptal</Button>
        )}
        {/* Ön izleme geçişi ALT ŞERİTTE: form uzun, kullanıcı yukarı çıkmadan baksın.
            ONAY ekranında bu düğme yok; oradaki dönüş yolu "Düzeltmeye Dön". */}
        {gorunum !== "onay" && (
          <Button type="button" variant="outline" disabled={loading}
            onClick={() => setGorunum((g) => (g === "form" ? "onizleme" : "form"))}>
            <Eye size={15} className="mr-1.5" />
            {gorunum === "onizleme" ? "Geri Dön" : "Ön İzleme"}
          </Button>
        )}
        {gorunum === "onay" ? (
          <>
            <Button type="button" variant="outline" disabled={loading}
              onClick={() => setGorunum("form")}>Düzeltmeye Dön</Button>
            <Button type="button" onClick={onaylaVeKaydet} disabled={loading}>
              {loading ? "Kaydediliyor…" : sozlesme?.id ? "Okudum, Güncelle" : "Okudum, Kaydet"}
            </Button>
          </>
        ) : (
          <Button type="button" onClick={kaydet} disabled={loading}>
            {sozlesme?.id ? "Güncelle" : "Kaydet"}
          </Button>
        )}
      </div>

      <FirmaEkleDialog
        acik={firmaDialog}
        etiket="İşveren"
        mevcutAdlar={firmalar.map((f) => f.firma_adi)}
        onKapat={() => setFirmaDialog(false)}
        onEklendi={async (yeni) => { setFirmaDialog(false); await listeleriYukle(); setFirmaId(yeni.id); }}
      />

      <TarafEkleDialog
        acik={tarafDialog}
        etiket="Taşeron"
        onKapat={() => setTarafDialog(false)}
        onEklendi={async (yeni) => { setTarafDialog(false); await listeleriYukle(); setTarafId(yeni.id); }}
      />

      <EksikBilgiDialog
        acik={eksikDialog}
        firma={secilenFirma}
        taraf={secilenTaraf}
        firmaEksik={firmaEksik}
        tarafEksik={tarafEksik}
        firmaEtiket="İşveren"
        tarafEtiket="Taşeron"
        sonKontrol
        onKapat={() => setEksikDialog(false)}
        onTamam={async (guncelTaraf) => {
          setEksikDialog(false);
          await listeleriYukle();
          // Taraf eksiği düzeldi — doğrudan KAYDA değil, son kontrole gidiyor.
          sonKontroleGec(guncelTaraf);
        }}
      />
    </div>
  );
}
