// SÖZLEŞME FORMU — değişken bilgiler girilir, metin otomatik yazılır.
//
// Alanlar örnek belgeden çıkarıldı ("06 FIP 699 Sözleşme iş makinesi ve araç
// sözleşmesi.pdf"). Belgede DEĞİŞKEN olan ne varsa burada bir alan var; sabit
// maddelerin (07-b tebligat, 08 fesih) metni kalıpta duruyor, girilmiyor.
//
// ELLE GİRİLMEYENLER, bilerek:
//   · Sözleşme No   → "<firma kısa adı>-<sıra>", firma seçilince hesaplanır.
//   · Sayfa sayısı  → ön izleme ölçüyor, MADDE 09'a kendi yazıyor.
//   · VKN/V.D./adres→ seçilen firma kaydından gelir.
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  createSozlesme, updateSozlesme, siradakiSira, sozlesmeNoYaz,
  getSozlesmeTaraflar, createSozlesmeTaraf, updateSozlesmeTaraf, hataMetni,
} from "@/lib/supabase/queries/sozlesmeler";
import { createFirma, getFirmalar, updateFirma } from "@/lib/supabase/queries/firmalar";
import type {
  Firma, SozlesmeEkMadde, SozlesmeKalemi, SozlesmeTaraf, SozlesmeTuru, SozlesmeWithRelations,
} from "@/lib/supabase/types";
import OnizlemeSayfa from "@/components/shared/onizleme-sayfa";
import SozlesmeOnIzleme, { KALEM_ADI, kiralamaSozu, maddeSayisi, vdBuyuk } from "@/components/shared/sozlesme-onizleme";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { ALT_SERIT_DOLGU_KAPAT } from "@/lib/utils/form-alt-serit";
import { yerelBugun } from "@/lib/utils/tarih";
import { Plus, Trash2, ChevronUp, ChevronDown, Pencil, Check, AlertTriangle } from "lucide-react";
import toast from "react-hot-toast";

/**
 * MADDE 06 varsayılan maddeleri — örnek sözleşmeden birebir.
 * Varsayılan, kural değil: her sözleşmede değişiyor, kullanıcı siler/ekler/düzenler.
 */
export const VARSAYILAN_OZEL_SARTLAR = [
  "Aracın bakım, onarım ve diğer tüm masrafları kiraya verene aittir.",
  "Aracın şoförü kiralayan tarafından bulunacak ve maaşını da ödeyecektir. Şoförün sigortasını kiralayan yaptıracaktır.",
  "Aracın akaryakıt deposu dolu gelecektir. Dolu gönderilecektir. Depo dolu gelmemesi durumunda arada ki yakıt farkı kira bedelinden düşülecektir. Aracın şantiyeye gidiş yakıtı kiralayana, iş bitimi dönüşü kiraya verene ait olacaktır.",
  "Şoförün konaklama ve barınma ihtiyacını kiralayan taraf karşılayacaktır.",
  "1 ayda aracın 2 günden fazla arıza vs gibi diğer sebeplerden dolayı çalışmaması durumunda kiradan düşülecektir.",
  "Ayda 2 gün izinli sayılacaklar",
];

/**
 * TARAFLARIN BELGEYE BASILAN bilgileri — eksikse sözleşme kaydedilmez.
 *
 * Neden kapı: eksik taraf bilgisiyle basılan sözleşme imzaya gidiyor ve eksiklik
 * ancak karşı taraf itiraz edince anlaşılıyor. Kaydet'e basıldığında eksikler
 * sorulup FİRMA/DEFTER KAYDINA yazılıyor; böylece bir daha sorulmuyor.
 *
 * TELEFON BURADA YOK, bilerek: belgede taraf bloğunda numara geçmiyor
 * (bkz. sql/sozlesme_telefon.sql). Zorunlu yapılsaydı metne girmeyen bir alan
 * yüzünden sözleşme kaydedilemezdi.
 */
const TARAF_ZORUNLU = [
  { anahtar: "vergi_no", etiket: "Vergi No", yer: "MADDE 01, “Vkn -Vd.” satırı" },
  { anahtar: "vergi_dairesi", etiket: "Vergi Dairesi", yer: "MADDE 01, VKN'nin yanında" },
  { anahtar: "adres", etiket: "Adres", yer: "MADDE 01 + MADDE 07-b tebligat adresi" },
] as const;

type TarafAlan = (typeof TARAF_ZORUNLU)[number]["anahtar"];

type TarafBilgi = { vergi_no?: string | null; vergi_dairesi?: string | null; adres?: string | null };

/** Dolu olmayan zorunlu alanların listesi. Kayıt yoksa boş döner (seçim denetimi ayrı). */
function eksikAlanlar(v: TarafBilgi | null | undefined): TarafAlan[] {
  if (!v) return [];
  return TARAF_ZORUNLU.filter((a) => !(v[a.anahtar] ?? "").trim()).map((a) => a.anahtar);
}

const selectClass =
  "h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/50";

/** "120.000" / "120000,5" → 120000 · boş → null. Okunamazsa null (tahmin edilmez). */
function sayi(v: string): number | null {
  const t = v.trim();
  if (!t) return null;
  const n = Number(t.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}
function sayiYaz(n: number | null | undefined): string {
  return n === null || n === undefined ? "" : String(n).replace(".", ",");
}

/**
 * Tutar alanlarının görünen hâli: 120000 → "120.000" (binlik nokta, belgedeki gibi).
 * KURUŞ YOK — kira bedeli tam sayıdır (kullanıcı: "rakam nettir").
 */
function binlikYaz(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "";
  return Math.trunc(n).toLocaleString("tr-TR", { maximumFractionDigits: 0 });
}

/**
 * Kira bedeli girişi — TAM SAYI (kullanıcı: "rakam nettir", kuruş yok).
 *
 * VİRGÜLDEN SONRASI ATILIR, rakam diye sayılmaz. Bu satır şart: önce "rakam
 * dışındaki her şeyi sil" denmişti ve "120.000,50" yazınca kuruş haneleri
 * tutara ekleniyordu — 12.000.050 TL. Tutarı yüz katına çıkaran, hiçbir uyarı
 * vermeyen bir hataydı.
 *
 * `sayi()` de kullanılmıyor: o virgülü ondalık ayracı sayıp 120000,5 kaydederdi.
 */
function tamTutar(ham: string): number | null {
  // Önce ilk virgül/ondalık işaretinde kes, sonra rakam dışını at.
  const tamKisim = ham.split(",")[0] ?? "";
  const rakamlar = tamKisim.replace(/[^0-9]/g, "");
  if (!rakamlar) return null;
  const n = Number(rakamlar);
  return Number.isSafeInteger(n) ? n : null;
}

type Props = {
  tur: SozlesmeTuru;
  sozlesme?: SozlesmeWithRelations;
  onIzleme?: boolean;
  onKaydedildi: () => void;
  onIptal: () => void;
  kullaniciId?: string | null;
  kullaniciAd?: string | null;
};

export default function SozlesmeForm({
  tur, sozlesme, onIzleme, onKaydedildi, onIptal, kullaniciId, kullaniciAd,
}: Props) {
  const [firmalar, setFirmalar] = useState<Firma[]>([]);
  const [taraflar, setTaraflar] = useState<SozlesmeTaraf[]>([]);
  const [loading, setLoading] = useState(false);
  // Yazarken belgenin hâli görünsün — kaydetmeden. Sözleşme uzun ve hemen hepsi
  // değişken; "kaydet, bak, düzelt" döngüsü her denemede bir kayıt bırakırdı.
  const [gorunum, setGorunum] = useState<"form" | "onizleme">("form");
  /** Ön izlemenin ölçtüğü sayfa sayısı — MADDE 09'a o yazıyor, burada yalnız gösteriliyor. */
  const [olculenSayfa, setOlculenSayfa] = useState(1);

  const [tarih, setTarih] = useState(sozlesme?.sozlesme_tarihi ?? yerelBugun());
  const [firmaId, setFirmaId] = useState(sozlesme?.firma_id ?? "");
  const [tarafId, setTarafId] = useState(sozlesme?.taraf_id ?? "");
  const [kiraGun, setKiraGun] = useState(String(sozlesme?.kira_gun ?? 30));
  const [faturaZamani, setFaturaZamani] = useState(sozlesme?.fatura_zamani ?? "Her ayın sonunda");
  const [odemeGun, setOdemeGun] = useState(String(sozlesme?.odeme_gun ?? 45));
  const [kdvFatura, setKdvFatura] = useState(sayiYaz(sozlesme?.kdv_fatura ?? 20));
  const [kdvOdeme, setKdvOdeme] = useState(sayiYaz(sozlesme?.kdv_odeme));
  // MADDE 05 satırları — birden fazla araç/iş makinesi, her birinin kendi kirası.
  const [kalemler, setKalemler] = useState<SozlesmeKalemi[]>(
    sozlesme?.kalemler?.length ? sozlesme.kalemler : [{ tip: "arac", plaka: null, cinsi: null, kira: null }],
  );
  const [sartlar, setSartlar] = useState<string[]>(
    sozlesme?.ozel_sartlar?.length ? sozlesme.ozel_sartlar : VARSAYILAN_OZEL_SARTLAR,
  );
  const [yetkiliIl, setYetkiliIl] = useState(sozlesme?.yetkili_il ?? "");
  // EK MADDELER — kalıpta olmayan maddeler. MADDE 08'den sonra 09'dan başlayarak
  // giriyor, YÜRÜRLÜK maddesi en son numarayı alıyor.
  const [ekMaddeler, setEkMaddeler] = useState<SozlesmeEkMadde[]>(sozlesme?.ek_maddeler ?? []);
  const [notlar, setNotlar] = useState(sozlesme?.notlar ?? "");

  // Sözleşme numarası: yeni kayıtta firma seçilince hesaplanır, düzenlemede donar.
  const [siraNo, setSiraNo] = useState<number | null>(sozlesme?.sira_no ?? null);
  const [noHesaplaniyor, setNoHesaplaniyor] = useState(false);

  // Firma ekleme pencereleri (kiralayan → firmalar, kiraya veren → sozlesme_taraflar)
  const [firmaDialog, setFirmaDialog] = useState(false);
  const [tarafDialog, setTarafDialog] = useState(false);
  // Firmanın vergi dairesi boşsa buradan doldurulup FİRMA KAYDINA yazılır.
  const [vdTaslak, setVdTaslak] = useState("");
  const [vdKaydediliyor, setVdKaydediliyor] = useState(false);
  const [ilKaydediliyor, setIlKaydediliyor] = useState(false);
  /** MADDE 06'da düzenlemeye açık satır — doğrudan yazılmıyor, kalemle açılıyor. */
  const [duzenlenenSart, setDuzenlenenSart] = useState<number | null>(null);
  /** Taraf bilgileri eksikse Kaydet bunu açar; doldurulup kaydedilince sözleşme kaydedilir. */
  const [eksikDialog, setEksikDialog] = useState(false);

  const listeleriYukle = useCallback(async () => {
    // Listeler okunamazsa SESSİZ KALINMAZ: KİRALAYAN/KİRAYA VEREN boş basılmış
    // bir sözleşme, hatası fark edilmeden imzaya gidebilir.
    try { setFirmalar((await getFirmalar()) ?? []); }
    catch { toast.error("Firma listesi yüklenemedi — kiralayan firma seçilemez."); }
    try { setTaraflar(await getSozlesmeTaraflar()); }
    catch { toast.error("Kiraya veren listesi yüklenemedi."); }
  }, []);
  useEffect(() => { listeleriYukle(); }, [listeleriYukle]);

  const secilenFirma = useMemo(
    () => firmalar.find((f) => f.id === firmaId) ?? null, [firmalar, firmaId]);
  const secilenTaraf = useMemo(
    () => taraflar.find((t) => t.id === tarafId) ?? null, [taraflar, tarafId]);

  // Belgeye basılan taraf bilgilerinde eksik var mı — Kaydet buna bakıyor.
  const firmaEksik = useMemo(() => eksikAlanlar(secilenFirma), [secilenFirma]);
  const tarafEksik = useMemo(() => eksikAlanlar(secilenTaraf), [secilenTaraf]);

  // Firma değişince sıradaki numarayı getir (yalnız YENİ kayıtta — düzenlemede
  // numara sabittir, yoksa aynı sözleşme her açılışta numara değiştirirdi).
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

  // YETKİLİ İL firma kaydından gelir. Kullanıcının yazdığının ÜZERİNE YAZMAZ:
  // alan boşken dolduruluyor, elle değiştirilmişse firma değişse de korunuyor
  // (tarafların başka bir il üzerinde anlaştığı sözleşme olabilir).
  useEffect(() => {
    const il = secilenFirma?.yetkili_il?.trim();
    if (il) setYetkiliIl((eski) => (eski.trim() ? eski : il));
  }, [secilenFirma]);

  const sozlesmeNo = useMemo(() => {
    if (sozlesme?.sozlesme_no) return sozlesme.sozlesme_no;
    if (!secilenFirma || siraNo === null) return "";
    return sozlesmeNoYaz(secilenFirma.kisa_adi, secilenFirma.firma_adi, siraNo);
  }, [sozlesme?.sozlesme_no, secilenFirma, siraNo]);

  const soz = useMemo(() => kiralamaSozu(kalemler), [kalemler]);
  const konu = soz.konu;

  /** Ön izlemeye verilen taslak — kaydedilmemiş hali canlı gösterir. */
  const taslak = useMemo(() => ({
    id: sozlesme?.id ?? "taslak",
    tur,
    sozlesme_no: sozlesmeNo || null,
    sira_no: siraNo,
    sozlesme_tarihi: tarih,
    firma_id: firmaId || null,
    kiralayan_vergi_dairesi: sozlesme?.kiralayan_vergi_dairesi ?? null,
    taraf_id: tarafId || null,
    karsi_unvan: secilenTaraf?.unvan ?? sozlesme?.karsi_unvan ?? "",
    karsi_adres: secilenTaraf?.adres ?? sozlesme?.karsi_adres ?? null,
    karsi_vkn: secilenTaraf?.vergi_no ?? sozlesme?.karsi_vkn ?? null,
    karsi_vergi_dairesi: secilenTaraf?.vergi_dairesi ?? sozlesme?.karsi_vergi_dairesi ?? null,
    santiye_id: null,
    konu,
    kalemler,
    kira_gun: Number(kiraGun) || 0,
    fatura_zamani: faturaZamani,
    odeme_gun: Number(odemeGun) || 0,
    kdv_fatura: sayi(kdvFatura),
    kdv_odeme: sayi(kdvOdeme),
    ozel_sartlar: sartlar,
    yetkili_il: yetkiliIl || null,
    ek_maddeler: ekMaddeler,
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
      vergi_no: secilenFirma.vergi_no, vergi_dairesi: secilenFirma.vergi_dairesi ?? null,
      adres: secilenFirma.adres, antet_url: secilenFirma.antet_url, kase_url: secilenFirma.kase_url,
    } : null,
    santiye: null,
  }) as SozlesmeWithRelations, [
    sozlesme, tur, sozlesmeNo, siraNo, tarih, firmaId, tarafId, secilenTaraf, konu, kalemler,
    kiraGun, faturaZamani, odemeGun, kdvFatura, kdvOdeme,
    sartlar, yetkiliIl, ekMaddeler, notlar, secilenFirma,
  ]);

  function kalemEkle() {
    // Yeni satır, bir öncekinin tipiyle açılıyor: arka arkaya üç araç girilecekse
    // her seferinde "Araç"a basmak gerekmesin.
    const sonTip = kalemler[kalemler.length - 1]?.tip ?? "arac";
    setKalemler((p) => [...p, { tip: sonTip, plaka: null, cinsi: null, kira: null }]);
  }
  function kalemSil(i: number) {
    // Son satır silinmiyor: MADDE 05 tamamen boş kalırsa belgede başlık altı boşluk
    // kalır ve kullanıcı neyi doldurması gerektiğini göremez.
    setKalemler((p) => (p.length <= 1 ? p : p.filter((_, x) => x !== i)));
  }
  function kalemYaz(i: number, yama: Partial<SozlesmeKalemi>) {
    setKalemler((p) => p.map((k, j) => (j === i ? { ...k, ...yama } : k)));
  }

  function sartEkle() { setSartlar((p) => [...p, ""]); setDuzenlenenSart(sartlar.length); }
  function sartSil(i: number) {
    setSartlar((p) => p.filter((_, x) => x !== i));
    setDuzenlenenSart(null);
  }
  function sartYaz(i: number, v: string) { setSartlar((p) => p.map((x, j) => (j === i ? v : x))); }
  function sartTasi(i: number, yon: -1 | 1) {
    setSartlar((p) => {
      const h = i + yon;
      if (h < 0 || h >= p.length) return p;
      const k = [...p];
      [k[i], k[h]] = [k[h], k[i]];
      return k;
    });
    setDuzenlenenSart(null);
  }

  function ekMaddeEkle() {
    // MADDE 06'daki gibi kalem simgesiyle açılmıyor: orada hazır gelen metni
    // kazara ezmemek içindi, burada satır boş doğuyor — doğrudan yazılabilir.
    setEkMaddeler((p) => [...p, { baslik: null, metin: "" }]);
  }
  function ekMaddeSil(i: number) {
    setEkMaddeler((p) => p.filter((_, x) => x !== i));
  }
  function ekMaddeYaz(i: number, yama: Partial<SozlesmeEkMadde>) {
    setEkMaddeler((p) => p.map((e, j) => (j === i ? { ...e, ...yama } : e)));
  }
  function ekMaddeTasi(i: number, yon: -1 | 1) {
    setEkMaddeler((p) => {
      const h = i + yon;
      if (h < 0 || h >= p.length) return p;
      const k = [...p];
      [k[i], k[h]] = [k[h], k[i]];
      return k;
    });
  }

  /** Vergi dairesi FİRMA KAYDINA yazılır: bir kez girilsin, her sözleşmede gelsin. */
  async function vergiDairesiKaydet() {
    if (!secilenFirma || !vdTaslak.trim()) return;
    setVdKaydediliyor(true);
    try {
      // BÜYÜK HARF kaydediliyor (kullanıcı isteği): "tokat v.d." → "TOKAT V.D.".
      await updateFirma(secilenFirma.id, { vergi_dairesi: vdBuyuk(vdTaslak.trim()) });
      await listeleriYukle();
      setVdTaslak("");
      toast.success("Vergi dairesi firma kaydına işlendi.");
    } catch (e) {
      toast.error(`Kaydedilemedi: ${hataMetni(e)}`);
    } finally { setVdKaydediliyor(false); }
  }

  /** Yetkili il de FİRMA KAYDINA yazılır: bir kez girilsin, her sözleşmede gelsin. */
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

  /**
   * KAYDET KAPISI — taraf bilgileri eksikse sözleşme KAYDEDİLMEZ.
   *
   * Eksikler pencerede sorulur, firma/defter kaydına yazılır, sonra sözleşme
   * kaydedilir (kullanıcı akışı: "doldurulması gereken veriler karşımıza çıksın,
   * kaydedilip sonra sözleşme kaydedilsin").
   */
  async function kaydet() {
    if (!firmaId) { toast.error("Kiralayan firma seçilmeli."); return; }
    if (!tarafId) { toast.error("Kiraya veren firma seçilmeli."); return; }
    if (!tarih) { toast.error("Sözleşme tarihi zorunludur."); return; }
    if (!sozlesme?.id && siraNo === null) { toast.error("Sözleşme numarası hesaplanamadı — kaydedilmedi."); return; }
    if (firmaEksik.length || tarafEksik.length) {
      setEksikDialog(true);
      toast.error("Taraf bilgilerinde eksik var — sözleşme kaydedilmedi.");
      return;
    }
    await kaydetIsle();
  }

  /**
   * Asıl kayıt. `tarafUst`: eksik bilgi penceresinde defter kaydı az önce
   * güncellendiyse onun GÜNCEL hâli — listeler yenilenmeden kaydedildiğinde
   * belgeye yine eski (eksik) anlık kopya yazılırdı.
   */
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
        konu,
        kalemler: kalemler
          .map((k) => ({ ...k, plaka: k.plaka?.trim() || null, cinsi: k.cinsi?.trim() || null }))
          .filter((k) => k.plaka || k.cinsi || k.kira !== null),
        kira_gun: Number(kiraGun) || 30,
        fatura_zamani: faturaZamani.trim(),
        odeme_gun: Number(odemeGun) || 45,
        kdv_fatura: sayi(kdvFatura),
        kdv_odeme: sayi(kdvOdeme),
        ozel_sartlar: sartlar.map((x) => x.trim()).filter(Boolean),
        yetkili_il: yetkiliIl.trim() || null,
        // Boş ek madde kaydedilmez: belgede numara kaydırıp içi boş bir madde bırakırdı.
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
      // Tekil indeks ihlali = numarayı başkası kaptı. Sessizce geçilmiyor.
      toast.error(/duplicate key|sozlesmeler_firma_sira_uq/i.test(m)
        ? "Bu numara az önce başka bir kullanıcıya verildi. Pencereyi kapatıp yeniden açın."
        : `Kaydedilemedi: ${m}`);
    } finally { setLoading(false); }
  }

  const onizleme = (
    <OnizlemeSayfa>
      <SozlesmeOnIzleme s={taslak} onSayfaSayisi={setOlculenSayfa} />
    </OnizlemeSayfa>
  );

  if (onIzleme) {
    return (
      // min-w-0 ŞART: DialogContent bir grid; ızgara ögesinin varsayılan min-width'i
      // "auto" olduğu için içerideki 210mm sayfa pencereyi kendi genişliğine çeker,
      // pencere yatay kayar ve alt şerit yana taşıp düğme görünmez olur.
      <div className="space-y-4 min-w-0">
        {onizleme}
        <div className={`sticky bottom-0 z-20 -mx-4 flex flex-wrap items-center justify-end gap-2 rounded-b-xl border-t border-gray-200 bg-white px-4 py-3 ${ALT_SERIT_DOLGU_KAPAT}`}>
          <Button type="button" variant="outline" onClick={onIptal}>Kapat</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 min-w-0">
      {/* Form / Ön izleme geçişi + ölçülen sayfa sayısı */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex items-center rounded-lg border border-gray-200 bg-gray-50 p-1">
          {([["form", "Bilgiler"], ["onizleme", "Ön İzleme"]] as const).map(([k, etiket]) => (
            <button key={k} type="button" onClick={() => setGorunum(k)}
              className={`h-8 rounded-md px-3.5 text-sm font-medium transition-colors ${
                gorunum === k ? "bg-[#1E3A5F] text-white shadow-sm" : "text-gray-600 hover:bg-gray-200"
              }`}>
              {etiket}
            </button>
          ))}
        </div>
        {/* Tek şablon dizgisi: JSX, ifade ile metin arasındaki boşluğu yutup
            "2 sayfa— MADDE" yazıyordu. */}
        <span className="text-[12px] text-gray-500">
          {`${olculenSayfa} sayfa — MADDE 09'a bu sayı yazılıyor`}
        </span>
        {sozlesmeNo && (
          <span className="rounded-md bg-slate-100 px-2 py-1 font-mono text-[12px] font-semibold text-[#1E3A5F]">
            {sozlesmeNo}
          </span>
        )}
      </div>

      {/* ÖN İZLEME HEP TAKILI, yalnız yeri değişiyor: sayfa sayısını kendisi ölçüyor
          ve "Bilgiler" sekmesindeyken de doğru görünsün istiyoruz. display:none
          OLMAZ — ölçüm sıfırlanır; bu yüzden ekranın dışına alınıyor. Tek örnek
          olduğu için iki ayrı ölçüm/çakışma riski yok. */}
      <div className={gorunum === "onizleme" ? "min-w-0" : "pointer-events-none absolute -left-[99999px] top-0 w-[820px]"}
        aria-hidden={gorunum !== "onizleme"}>
        {onizleme}
      </div>

      {gorunum === "onizleme" ? null : (
      <>
      {/* ——— Künye ——— */}
      <Bolum baslik="Sözleşme Bilgisi">
        <Alan etiket="Sözleşme No"
          ipucu="Otomatik: firma kısa adı + sıra. Elle değiştirilmez, numaralar çakışmasın.">
          <Input readOnly disabled className="bg-gray-50 font-mono"
            value={noHesaplaniyor ? "hesaplanıyor…" : sozlesmeNo || "— firma seçin —"} />
        </Alan>
        <Alan etiket="Sözleşme Tarihi *" ipucu="MADDE 09'da basılır.">
          <Input type="date" value={tarih} onChange={(e) => setTarih(e.target.value)} />
        </Alan>
      </Bolum>

      {/* ——— MADDE 01-A ——— */}
      <Bolum baslik="MADDE 01 — A) KİRALAYAN (biz)">
        <Alan etiket="Firma *" ipucu="VKN, vergi dairesi ve adres firma kaydından otomatik gelir. Listede yoksa + ile ekleyin." genis>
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
            <div className="mt-1.5 space-y-1 rounded-md bg-gray-50 px-2.5 py-2 text-[12px] leading-5 text-gray-600">
              <div>VKN: {secilenFirma.vergi_no || <Eksik>firma kaydında yok</Eksik>}</div>
              <div>Adres: {secilenFirma.adres || <Eksik>firma kaydında yok</Eksik>}</div>
              <div>Telefon: {secilenFirma.telefon || <Eksik>firma kaydında yok</Eksik>}</div>
              {secilenFirma.vergi_dairesi ? (
                <div>Vergi Dairesi: {vdBuyuk(secilenFirma.vergi_dairesi)}</div>
              ) : (
                // Vergi dairesi firma kaydında yoksa BURADAN doldurulur ve FİRMAYA
                // yazılır — her sözleşmede yeniden yazmak gerekmesin.
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <AlertTriangle size={13} className="text-amber-600" />
                  <span className="text-amber-700">Vergi dairesi firma kaydında yok:</span>
                  <Input className="h-7 w-40 text-[12px]" placeholder="TOKAT V.D."
                    value={vdTaslak} onChange={(e) => setVdTaslak(vdBuyuk(e.target.value))} />
                  <Button type="button" size="sm" variant="outline" className="h-7"
                    disabled={!vdTaslak.trim() || vdKaydediliyor} onClick={vergiDairesiKaydet}>
                    {vdKaydediliyor ? "…" : "Firmaya kaydet"}
                  </Button>
                </div>
              )}
            </div>
          )}
        </Alan>
      </Bolum>

      {/* ——— MADDE 01-B ——— */}
      <Bolum baslik="MADDE 01 — B) KİRAYA VEREN (karşı taraf)">
        <Alan etiket="Firma *" ipucu="Listede yoksa + ile ekleyin; unvan, adres, VKN ve vergi dairesi kaydedilir." genis>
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
            </div>
          )}
        </Alan>
      </Bolum>

      {/* ——— MADDE 02 ———
          Burada SEÇİM YOK, bilerek: aynı sözleşmede hem araç hem iş makinesi
          olabildiği için cins MADDE 05'te satır satır seçiliyor ve konu oradan
          türüyor. İki ayrı yerde seçilseydi biri "Araç", öbürü "İş Makinesi"
          diyebilir ve hangisinin belgeye gittiği belirsiz kalırdı. Bölüm yine de
          duruyor: maddenin ne yazacağı görünsün. */}
      <Bolum baslik="MADDE 02 — Sözleşmenin Konusu">
        <Alan etiket="Konu" ipucu="MADDE 05'teki satırlardan türüyor — cinsi orada seçiyorsunuz." genis>
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2">
            <span className="text-sm font-medium text-[#1E3A5F]">{soz.konu}</span>
            <span className="text-gray-300">·</span>
            {(["arac", "is_makinesi"] as const).map((t) => {
              const secili = kalemler.some((k) => k.tip === t);
              return (
                <span key={t}
                  className={`rounded-md px-2 py-0.5 text-[12px] font-medium ${
                    secili ? "bg-[#1E3A5F] text-white" : "bg-white text-gray-400 ring-1 ring-gray-200"
                  }`}>
                  {KALEM_ADI[t]}
                  {secili ? ` (${kalemler.filter((k) => k.tip === t).length})` : ""}
                </span>
              );
            })}
          </div>
        </Alan>
      </Bolum>

      {/* ——— MADDE 03-04 ——— */}
      <Bolum baslik="MADDE 03-04 — Süre, Faturalandırma ve Ödeme">
        <Alan etiket="Kira bedeli kaç günlük çalışma karşılığı" ipucu="MADDE 03.">
          <Input type="number" min={1} value={kiraGun} onChange={(e) => setKiraGun(e.target.value)} />
        </Alan>
        <Alan etiket="Fatura ne zaman kesilecek" ipucu="Cümlenin başına geçer: &quot;… fatura kesilecek ve …&quot;">
          <Input value={faturaZamani} onChange={(e) => setFaturaZamani(e.target.value)} placeholder="Her ayın sonunda" />
        </Alan>
        <Alan etiket="Ödeme süresi (gün)" ipucu="Fatura tarihinden itibaren.">
          <Input type="number" min={0} value={odemeGun} onChange={(e) => setOdemeGun(e.target.value)} />
        </Alan>
        <Alan etiket="Faturada kesilecek KDV (%)">
          <Input value={kdvFatura} onChange={(e) => setKdvFatura(e.target.value)} placeholder="20" />
        </Alan>
        <Alan etiket="Ödenecek KDV (%)"
          ipucu="Faturadakinden FARKLIYSA doldurun. Boşsa ya da aynıysa parantez içi not basılmaz.">
          <Input value={kdvOdeme} onChange={(e) => setKdvOdeme(e.target.value)} placeholder="10" />
        </Alan>
      </Bolum>

      {/* ——— MADDE 05 — kiralanan araç/iş makineleri ——— */}
      <div className="rounded-lg border border-gray-200 p-3.5">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-gray-800">MADDE 05 — Kiralanan</h3>
          <Button type="button" size="sm" variant="outline" onClick={kalemEkle}>
            <Plus size={14} className="mr-1" /> Satır Ekle
          </Button>
        </div>
        <p className="mb-2.5 text-[12px] leading-4 text-gray-500">
          Bir sözleşmeyle birden fazla araç ve iş makinesi kiralanabilir; karışık da olabilir.
          Kira bedeli her satırın kendisinde. <span className="font-medium">Cinsi buradan seçiliyor:</span>{" "}
          MADDE 02 konusu ve 03, 04, 05 başlıkları bu satırlara göre yazılıyor.
          <br />
          Şu an başlık: <span className="font-medium">{soz.madde5}</span>
        </p>
        <div className="space-y-2">
          {kalemler.map((k, i) => (
            <div key={i} className="rounded-lg border border-gray-200 bg-gray-50/60 p-2.5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex gap-1">
                  {(["arac", "is_makinesi"] as const).map((t) => (
                    <button key={t} type="button" onClick={() => kalemYaz(i, { tip: t })}
                      className={`rounded-md border px-2.5 py-1 text-[12px] font-medium transition-colors ${
                        k.tip === t
                          ? "border-[#1E3A5F] bg-[#1E3A5F] text-white"
                          : "border-gray-300 bg-white text-gray-600 hover:border-gray-400"
                      }`}>
                      {KALEM_ADI[t]}
                    </button>
                  ))}
                </div>
                <button type="button" onClick={() => kalemSil(i)} title="Satırı sil"
                  disabled={kalemler.length === 1}
                  className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30">
                  <Trash2 size={14} />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div>
                  <Label className="mb-1 block text-[12px]">Plaka</Label>
                  <Input className="h-8" value={k.plaka ?? ""} placeholder="06 FIP 699"
                    onChange={(e) => kalemYaz(i, { plaka: e.target.value })} />
                </div>
                <div>
                  <Label className="mb-1 block text-[12px]">Cinsi / Modeli</Label>
                  <Input className="h-8" value={k.cinsi ?? ""} placeholder="FORD KARGO 2530D"
                    onChange={(e) => kalemYaz(i, { cinsi: e.target.value })} />
                </div>
                <div>
                  <Label className="mb-1 block text-[12px]">Aylık Kira (KDV hariç)</Label>
                  <div className="relative">
                    <Input className="h-8 pr-8 text-right" value={binlikYaz(k.kira)} placeholder="120.000"
                      inputMode="numeric"
                      onChange={(e) => kalemYaz(i, { kira: tamTutar(e.target.value) })} />
                    <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[12px] text-gray-500">TL</span>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ——— MADDE 06 ——— */}
      <div className="rounded-lg border border-gray-200 p-3.5">
        <div className="mb-1 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-gray-800">MADDE 06 — Özel Şartlar</h3>
          <Button type="button" size="sm" variant="outline" onClick={sartEkle}>
            <Plus size={14} className="mr-1" /> Madde Ekle
          </Button>
        </div>
        <p className="mb-2.5 text-[12px] text-gray-500">
          Örnek sözleşmedeki maddeler hazır geldi. Değiştirmek için maddenin kalem simgesine
          basın — kazara üzerine yazılmasın diye kapalı duruyor.
        </p>
        <div className="space-y-1">
          {sartlar.map((x, i) => (
            <div key={i} className="group flex items-start gap-1.5 rounded-md px-1 py-1 hover:bg-gray-50">
              <span className="mt-1.5 w-5 shrink-0 text-right text-xs text-gray-400">{i + 1}.</span>
              {duzenlenenSart === i ? (
                <Textarea autoFocus rows={3} value={x} onChange={(e) => sartYaz(i, e.target.value)} className="flex-1" />
              ) : (
                <p className="flex-1 whitespace-pre-wrap py-1 text-[13px] leading-5 text-gray-700">
                  {x || <span className="text-gray-400">(boş madde — kalemle yazın)</span>}
                </p>
              )}
              <div className="flex shrink-0 items-center gap-0.5">
                <button type="button" title={duzenlenenSart === i ? "Bitir" : "Düzenle"}
                  onClick={() => setDuzenlenenSart(duzenlenenSart === i ? null : i)}
                  className={`rounded p-1.5 ${duzenlenenSart === i
                    ? "bg-[#1E3A5F] text-white"
                    : "text-gray-400 hover:bg-gray-200 hover:text-gray-700"}`}>
                  {duzenlenenSart === i ? <Check size={14} /> : <Pencil size={14} />}
                </button>
                <button type="button" onClick={() => sartTasi(i, -1)} disabled={i === 0} title="Yukarı taşı"
                  className="rounded p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700 disabled:opacity-30">
                  <ChevronUp size={14} />
                </button>
                <button type="button" onClick={() => sartTasi(i, 1)} disabled={i === sartlar.length - 1} title="Aşağı taşı"
                  className="rounded p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700 disabled:opacity-30">
                  <ChevronDown size={14} />
                </button>
                <button type="button" onClick={() => sartSil(i)} title="Maddeyi sil"
                  className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600">
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
          {sartlar.length === 0 && (
            <p className="py-2 text-center text-sm text-gray-400">Özel şart yok — MADDE 06 başlığı boş basılır.</p>
          )}
        </div>
      </div>

      {/* ——— MADDE 07 ——— */}
      <Bolum baslik="MADDE 07 — Yetkili Mahkeme">
        <Alan etiket="İl"
          ipucu={secilenFirma?.yetkili_il
            ? `Firma kaydından geldi (${secilenFirma.yetkili_il}). Bu sözleşme için değiştirebilirsiniz.`
            : "“… çekişmelerde X Mahkemeleri ve mercileri yetkilidir.”"}>
          <div className="flex items-center gap-1.5">
            <Input value={yetkiliIl} placeholder="TOKAT"
              onChange={(e) => setYetkiliIl(e.target.value.toLocaleUpperCase("tr"))} />
            {/* Firma kaydında yoksa düğme HEP GÖRÜNÜR (yalnız boşken pasif).
                Önce gizliydi, ancak alana yazınca beliriyordu; kullanıcı düğmeyi
                hiç görmediği için il firmaya işlenmedi ve "otomatik gelmiyor"
                diye geri döndü. */}
            {secilenFirma && !secilenFirma.yetkili_il && (
              <Button type="button" size="sm" variant="outline" className="h-9 shrink-0"
                disabled={ilKaydediliyor || !yetkiliIl.trim()} onClick={yetkiliIlKaydet}>
                {ilKaydediliyor ? "…" : "Firmaya kaydet"}
              </Button>
            )}
          </div>
          {secilenFirma && !secilenFirma.yetkili_il && (
            <p className="mt-1 flex items-center gap-1 text-[11.5px] text-amber-700">
              <AlertTriangle size={12} className="shrink-0" />
              Bu firmanın kaydında yetkili il yok. Yazıp “Firmaya kaydet” derseniz bundan
              sonraki sözleşmelerde kendiliğinden gelir.
            </p>
          )}
        </Alan>
      </Bolum>

      {/* ——— EK MADDELER ———
          Kullanıcı isteği: kalıpta olmayan madde panel notunun üstündeki "+" ile
          eklenir. Numaralar 09'dan başlıyor; YÜRÜRLÜK maddesi arkaya kayıyor ve
          "… N maddeden ibaret" cümlesi ekleri de sayıyor. */}
      <div className="rounded-lg border border-gray-200 p-3.5">
        <div className="mb-1 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-gray-800">Ek Maddeler</h3>
          <Button type="button" size="sm" variant="outline" onClick={ekMaddeEkle}>
            <Plus size={14} className="mr-1" /> Yeni Madde
          </Button>
        </div>
        <p className="mb-2.5 text-[12px] text-gray-500">
          {ekMaddeler.length === 0
            ? "Kalıpta 8 madde + yürürlük maddesi var. Bu sözleşmeye özgü bir madde gerekiyorsa “Yeni Madde” ile ekleyin."
            : `MADDE 08'den sonra basılır; yürürlük maddesi MADDE ${String(maddeSayisi(ekMaddeler)).padStart(2, "0")} olur ve “${maddeSayisi(ekMaddeler)} maddeden ibaret” yazar.`}
        </p>
        <div className="space-y-2">
          {ekMaddeler.map((e, i) => (
            <div key={i} className="rounded-md border border-gray-200 bg-gray-50/60 p-2.5">
              <div className="mb-1.5 flex items-center gap-1.5">
                <span className="shrink-0 rounded bg-white px-1.5 py-0.5 font-mono text-[11.5px] font-semibold text-[#1E3A5F] ring-1 ring-gray-200">
                  {`MADDE ${String(9 + i).padStart(2, "0")}`}
                </span>
                <Input className="h-8 flex-1 bg-white text-[13px]" placeholder="Madde başlığı (belgede büyük harf basılır)"
                  value={e.baslik ?? ""} onChange={(ev) => ekMaddeYaz(i, { baslik: ev.target.value })} />
                <div className="flex shrink-0 items-center gap-0.5">
                  <button type="button" onClick={() => ekMaddeTasi(i, -1)} disabled={i === 0} title="Yukarı taşı"
                    className="rounded p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700 disabled:opacity-30">
                    <ChevronUp size={14} />
                  </button>
                  <button type="button" onClick={() => ekMaddeTasi(i, 1)} disabled={i === ekMaddeler.length - 1} title="Aşağı taşı"
                    className="rounded p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700 disabled:opacity-30">
                    <ChevronDown size={14} />
                  </button>
                  <button type="button" onClick={() => ekMaddeSil(i)} title="Maddeyi sil"
                    className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600">
                    <Trash2 size={14} />
                  </button>
                </div>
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
        <Button type="button" variant="outline" onClick={onIptal} disabled={loading}>İptal</Button>
        <Button type="button" onClick={kaydet} disabled={loading}>
          {loading ? "Kaydediliyor…" : sozlesme?.id ? "Güncelle" : "Kaydet"}
        </Button>
      </div>

      <FirmaEkleDialog
        acik={firmaDialog}
        mevcutAdlar={firmalar.map((f) => f.firma_adi)}
        onKapat={() => setFirmaDialog(false)}
        onEklendi={async (yeni) => {
          setFirmaDialog(false);
          await listeleriYukle();
          setFirmaId(yeni.id);
        }}
      />

      <EksikBilgiDialog
        acik={eksikDialog}
        firma={secilenFirma}
        taraf={secilenTaraf}
        firmaEksik={firmaEksik}
        tarafEksik={tarafEksik}
        onKapat={() => setEksikDialog(false)}
        onTamam={async (guncelTaraf) => {
          setEksikDialog(false);
          await listeleriYukle();
          // Eksikler kaydedildi → sözleşme AYNI AKIŞTA kaydediliyor; kullanıcı
          // ikinci kez Kaydet'e basmak zorunda kalmasın.
          await kaydetIsle(guncelTaraf);
        }}
      />

      <TarafEkleDialog
        acik={tarafDialog}
        onKapat={() => setTarafDialog(false)}
        onEklendi={async (yeni) => {
          setTarafDialog(false);
          await listeleriYukle();
          setTarafId(yeni.id);
        }}
      />
    </div>
  );
}

/**
 * EKSİK TARAF BİLGİSİ PENCERESİ — sözleşme kaydedilmeden önce doldurulur.
 *
 * Eksik olanlar FİRMA/DEFTER KAYDINA yazılıyor, sözleşmeye değil: aynı firma bir
 * daha seçildiğinde bilgiler kendiliğinden gelsin. Kaydedilince pencere kapanır
 * ve sözleşme kaydı aynı akışta devam eder.
 *
 * KAPATILABİLİR ama sözleşmeyi kaydetmez: kullanıcı bilgiyi şimdi bulamıyorsa
 * forma dönüp çalışmasını sürdürebilsin — kayıt yine eksikken yapılamaz.
 */
function EksikBilgiDialog({ acik, firma, taraf, firmaEksik, tarafEksik, onKapat, onTamam }: {
  acik: boolean;
  firma: Firma | null;
  taraf: SozlesmeTaraf | null;
  firmaEksik: TarafAlan[];
  tarafEksik: TarafAlan[];
  onKapat: () => void;
  onTamam: (guncelTaraf: SozlesmeTaraf | null) => void | Promise<void>;
}) {
  const bos = { vergi_no: "", vergi_dairesi: "", adres: "" } as Record<TarafAlan, string>;
  const [fYama, setFYama] = useState<Record<TarafAlan, string>>(bos);
  const [tYama, setTYama] = useState<Record<TarafAlan, string>>(bos);
  const [kaydediliyor, setKaydediliyor] = useState(false);

  useEffect(() => { if (acik) { setFYama(bos); setTYama(bos); } }, [acik]);  // eslint-disable-line react-hooks/exhaustive-deps

  /** Vergi dairesi BÜYÜK HARF kaydedilir (panel geneli kural). */
  function temizle(alan: TarafAlan, v: string): string | null {
    const t = v.trim();
    if (!t) return null;
    return alan === "vergi_dairesi" ? vdBuyuk(t) : t;
  }

  async function kaydet() {
    const eksikKalan = [
      ...firmaEksik.filter((a) => !fYama[a].trim()),
      ...tarafEksik.filter((a) => !tYama[a].trim()),
    ];
    if (eksikKalan.length) {
      toast.error("Tüm alanlar doldurulmalı — sözleşme eksik bilgiyle kaydedilmez.");
      return;
    }
    setKaydediliyor(true);
    try {
      if (firma && firmaEksik.length) {
        const yama: Record<string, string | null> = {};
        firmaEksik.forEach((a) => { yama[a] = temizle(a, fYama[a]); });
        await updateFirma(firma.id, yama as Partial<Firma>);
      }
      let guncel = taraf;
      if (taraf && tarafEksik.length) {
        const yama: Partial<SozlesmeTaraf> = {};
        tarafEksik.forEach((a) => { (yama as Record<string, string | null>)[a] = temizle(a, tYama[a]); });
        await updateSozlesmeTaraf(taraf.id, yama);
        guncel = { ...taraf, ...yama };
      }
      toast.success("Firma bilgileri kaydedildi.");
      await onTamam(guncel);
    } catch (e) {
      // SESSİZ GEÇİLMEZ: bilgiler yazılamadıysa sözleşme de kaydedilmiyor,
      // yoksa belgeye yine eksik taraf bloğu basılırdı.
      toast.error(`Firma bilgileri kaydedilemedi: ${hataMetni(e)}`);
    } finally { setKaydediliyor(false); }
  }

  const grup = (
    baslik: string, ad: string, alanlar: TarafAlan[],
    deger: Record<TarafAlan, string>, yaz: (a: TarafAlan, v: string) => void,
  ) => (
    <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3">
      <div className="mb-0.5 text-[12px] font-semibold uppercase tracking-wide text-amber-800">{baslik}</div>
      <div className="mb-2 text-[13px] font-medium text-gray-800">{ad}</div>
      <div className="space-y-2">
        {alanlar.map((a) => {
          const tanim = TARAF_ZORUNLU.find((x) => x.anahtar === a)!;
          return (
            <div key={a}>
              <Label className="mb-1 block text-[12px]">
                {tanim.etiket} * <span className="font-normal text-gray-500">— {tanim.yer}</span>
              </Label>
              {a === "adres" ? (
                <Textarea rows={2} className="bg-white" value={deger[a]} onChange={(e) => yaz(a, e.target.value)} />
              ) : (
                <Input className="bg-white" value={deger[a]} onChange={(e) => yaz(a, e.target.value)}
                  placeholder={a === "vergi_dairesi" ? "MAMAK V.D." : ""} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <Dialog open={acik} onOpenChange={(a) => { if (!a) onKapat(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Eksik Firma Bilgileri</DialogTitle></DialogHeader>
        <p className="text-[13px] leading-5 text-gray-600">
          Aşağıdaki bilgiler sözleşme metninde basılıyor; eksik olduğu için sözleşme
          kaydedilmedi. Doldurup kaydedin — bilgiler firma kaydına işlenir, sözleşme
          hemen ardından kaydedilir.
        </p>
        <div className="space-y-3">
          {firma && firmaEksik.length > 0 &&
            grup("Kiralayan", firma.firma_adi, firmaEksik, fYama,
              (a, v) => setFYama((p) => ({ ...p, [a]: v })))}
          {taraf && tarafEksik.length > 0 &&
            grup("Kiraya veren", taraf.unvan, tarafEksik, tYama,
              (a, v) => setTYama((p) => ({ ...p, [a]: v })))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onKapat} disabled={kaydediliyor}>Vazgeç</Button>
          <Button onClick={kaydet} disabled={kaydediliyor}>
            {kaydediliyor ? "Kaydediliyor…" : "Kaydet ve Sözleşmeyi Kaydet"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * KİRALAYAN tarafına yeni firma — public.firmalar'a yazar.
 *
 * Burası KENDİ firmalarımızın tablosu: eklenen kayıt panelin her yerindeki firma
 * listelerinde (yazışmalar, araçlar, şantiye, bordro) görünür. Bu yüzden pencere
 * yalnız sözleşmenin ihtiyacı olan alanları alıyor; antet, kaşe, logo ve SMTP
 * ayarları Yönetim > Firmalar'dan yapılır ve burada boş bırakılır.
 *
 * KISA AD ZORUNLU: sözleşme numarası ondan türüyor (KAT-1). Boş geçilirse numara
 * firma adının ilk kelimesine düşer ve iki firma aynı ön eki paylaşabilirdi.
 */
function FirmaEkleDialog({ acik, mevcutAdlar, onKapat, onEklendi }: {
  acik: boolean; mevcutAdlar: string[]; onKapat: () => void; onEklendi: (f: Firma) => void;
}) {
  const [ad, setAd] = useState("");
  const [kisaAd, setKisaAd] = useState("");
  const [adres, setAdres] = useState("");
  const [vkn, setVkn] = useState("");
  const [vd, setVd] = useState("");
  const [il, setIl] = useState("");
  const [tel, setTel] = useState("");
  const [kaydediliyor, setKaydediliyor] = useState(false);

  useEffect(() => {
    if (acik) { setAd(""); setKisaAd(""); setAdres(""); setVkn(""); setVd(""); setIl(""); setTel(""); }
  }, [acik]);

  // firmalar'da ad için tekil indeks YOK; aynı firma ikinci kez eklenirse panelin
  // her yerinde çift görünür ve kimse hata almaz. Kaydetmeden önce uyarılıyor.
  const ayniAdVar = mevcutAdlar.some(
    (x) => x.trim().toLocaleLowerCase("tr") === ad.trim().toLocaleLowerCase("tr") && ad.trim() !== "");

  async function kaydet() {
    if (!ad.trim()) { toast.error("Firma adı zorunludur."); return; }
    if (!kisaAd.trim()) { toast.error("Kısa ad zorunludur — sözleşme numarası ondan üretiliyor."); return; }
    if (ayniAdVar) { toast.error("Bu adda bir firma zaten kayıtlı — listeden seçin."); return; }
    setKaydediliyor(true);
    try {
      const f = await createFirma({
        durum: "aktif",
        firma_adi: ad.trim(),
        kisa_adi: kisaAd.trim().toLocaleUpperCase("tr"),
        vergi_no: vkn.trim() || null,
        vergi_dairesi: vdBuyuk(vd.trim()) || null,
        yetkili_il: il.trim().toLocaleUpperCase("tr") || null,
        telefon: tel.trim() || null,
        adres: adres.trim() || null,
        yetkililer: [],
        renk: "#1E3A5F",
        kase_url: null, antet_url: null,
        smtp_host: null, smtp_port: null, smtp_user: null,
        smtp_password: null, smtp_sender_name: null, smtp_sender_email: null,
        bizim_firma: false,
      });
      toast.success("Firma eklendi.");
      onEklendi(f as Firma);
    } catch (e) {
      toast.error(`Eklenemedi: ${hataMetni(e)}`);
    } finally { setKaydediliyor(false); }
  }

  return (
    <Dialog open={acik} onOpenChange={(a) => { if (!a) onKapat(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Yeni Firma (Kiralayan)</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div>
            <Label className="mb-1 block text-[13px]">Firma Adı *</Label>
            <Input value={ad} onChange={(e) => setAd(e.target.value)} />
            {ayniAdVar && (
              <p className="mt-1 flex items-center gap-1 text-[11.5px] text-amber-700">
                <AlertTriangle size={12} /> Bu adda bir firma zaten kayıtlı.
              </p>
            )}
          </div>
          <div>
            <Label className="mb-1 block text-[13px]">Kısa Ad *</Label>
            <Input value={kisaAd} maxLength={10}
              onChange={(e) => setKisaAd(e.target.value)}
              onBlur={(e) => setKisaAd(e.target.value.toLocaleUpperCase("tr"))} placeholder="KAT" />
            <p className="mt-1 text-[11.5px] leading-4 text-gray-500">
              Sözleşme numarasının ön eki olur: {kisaAd.trim() ? `${kisaAd.trim().toLocaleUpperCase("tr")}-1` : "KAT-1"}
            </p>
          </div>
          <div>
            <Label className="mb-1 block text-[13px]">Adres</Label>
            <Textarea rows={2} value={adres} onChange={(e) => setAdres(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-1 block text-[13px]">Vergi No</Label>
              <Input value={vkn} onChange={(e) => setVkn(e.target.value)} />
            </div>
            <div>
              <Label className="mb-1 block text-[13px]">Vergi Dairesi</Label>
              <Input value={vd} onChange={(e) => setVd(vdBuyuk(e.target.value))} placeholder="TOKAT V.D." />
            </div>
            <div>
              <Label className="mb-1 block text-[13px]">Yetkili Mahkeme İli</Label>
              <Input value={il} placeholder="TOKAT"
                onChange={(e) => setIl(e.target.value)}
                onBlur={(e) => setIl(e.target.value.toLocaleUpperCase("tr"))} />
            </div>
            <div>
              <Label className="mb-1 block text-[13px]">Telefon</Label>
              <Input value={tel} onChange={(e) => setTel(e.target.value)} placeholder="0356 000 00 00" />
            </div>
          </div>
          <p className="rounded-md bg-slate-50 px-2.5 py-2 text-[11.5px] leading-4 text-gray-600">
            Bu firma panelin diğer ekranlarında da görünür. Antet, kaşe, logo ve mail
            ayarları <span className="font-medium">Yönetim &gt; Firmalar</span>&apos;dan yapılır.
            Telefon panelde tutulur, sözleşme metnine basılmaz — örnek belgede taraf
            bloğunda numara yok.
          </p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onKapat} disabled={kaydediliyor}>Vazgeç</Button>
          <Button onClick={kaydet} disabled={kaydediliyor}>{kaydediliyor ? "Kaydediliyor…" : "Kaydet"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Karşı taraf defterine yeni firma. Buradan eklenen firma sonraki sözleşmelerde listede çıkar. */
function TarafEkleDialog({ acik, onKapat, onEklendi }: {
  acik: boolean; onKapat: () => void; onEklendi: (t: SozlesmeTaraf) => void;
}) {
  const [unvan, setUnvan] = useState("");
  const [adres, setAdres] = useState("");
  const [vkn, setVkn] = useState("");
  const [vd, setVd] = useState("");
  const [tel, setTel] = useState("");
  const [kaydediliyor, setKaydediliyor] = useState(false);

  useEffect(() => {
    if (acik) { setUnvan(""); setAdres(""); setVkn(""); setVd(""); setTel(""); }
  }, [acik]);

  async function kaydet() {
    if (!unvan.trim()) { toast.error("Firma unvanı zorunludur."); return; }
    setKaydediliyor(true);
    try {
      const t = await createSozlesmeTaraf({
        unvan: unvan.trim(), adres: adres.trim() || null,
        vergi_no: vkn.trim() || null, vergi_dairesi: vdBuyuk(vd.trim()) || null,
        telefon: tel.trim() || null,
      });
      toast.success("Firma eklendi.");
      onEklendi(t);
    } catch (e) {
      const m = hataMetni(e);
      toast.error(/duplicate key|unvan_uq/i.test(m)
        ? "Bu unvanda bir firma zaten kayıtlı — listeden seçin."
        : `Eklenemedi: ${m}`);
    } finally { setKaydediliyor(false); }
  }

  return (
    <Dialog open={acik} onOpenChange={(a) => { if (!a) onKapat(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Yeni Firma (Kiraya Veren)</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div>
            <Label className="mb-1 block text-[13px]">Firma Unvanı *</Label>
            <Input value={unvan} onChange={(e) => setUnvan(e.target.value)}
              placeholder="Siyakat Grup Danışmanlık Müşavirlik Otomotiv İthalat İhracat San.Tic. AŞ." />
          </div>
          <div>
            <Label className="mb-1 block text-[13px]">Adres</Label>
            <Textarea rows={2} value={adres} onChange={(e) => setAdres(e.target.value)}
              placeholder="Durali Alıç Mah. 979 Sk. Tüzün 1 Sitesi No: 7/9 Mamak /ANKARA" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-1 block text-[13px]">Vergi No</Label>
              <Input value={vkn} onChange={(e) => setVkn(e.target.value)} />
            </div>
            <div>
              <Label className="mb-1 block text-[13px]">Vergi Dairesi</Label>
              <Input value={vd} onChange={(e) => setVd(vdBuyuk(e.target.value))} placeholder="MAMAK V.D." />
            </div>
          </div>
          <div>
            <Label className="mb-1 block text-[13px]">Telefon</Label>
            <Input value={tel} onChange={(e) => setTel(e.target.value)} placeholder="0312 000 00 00" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onKapat} disabled={kaydediliyor}>Vazgeç</Button>
          <Button onClick={kaydet} disabled={kaydediliyor}>{kaydediliyor ? "Kaydediliyor…" : "Kaydet"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Bolum({ baslik, children }: { baslik: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-gray-200 p-3.5">
      <h3 className="mb-2.5 text-sm font-semibold text-gray-800">{baslik}</h3>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{children}</div>
    </div>
  );
}

function Alan({ etiket, ipucu, genis, children }: {
  etiket: string; ipucu?: string; genis?: boolean; children: React.ReactNode;
}) {
  return (
    <div className={genis ? "sm:col-span-2" : undefined}>
      <Label className="mb-1 block text-[13px]">{etiket}</Label>
      {children}
      {ipucu && <p className="mt-1 text-[11.5px] leading-4 text-gray-500">{ipucu}</p>}
    </div>
  );
}

/** Eksik bilgi SESSİZ geçmesin: belgede o satır hiç basılmayacak, kullanıcı görsün. */
function Eksik({ children }: { children: React.ReactNode }) {
  return <span className="text-amber-600">{children}</span>;
}
