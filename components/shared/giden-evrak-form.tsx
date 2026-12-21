// Giden evrak form - Otomatik sayı no, çoklu ilgi/ek, kaşe toggle, ön izleme
"use client";

import { getAntetGecmisi } from "@/lib/supabase/queries/antet-gecmisi";
import { antetSec, type AntetGecmisSatiri } from "@/lib/utils/antet-gecmis";
import { useState, useEffect, useRef } from "react";
import RichTextEditor from "@/components/shared/rich-text-editor";
import {
  createGidenEvrak,
  updateGidenEvrak,
  getGidenEvrakSayiNo,
} from "@/lib/supabase/queries/giden-evrak";
import { getFirmalar } from "@/lib/supabase/queries/firmalar";
import { getSantiyelerAll } from "@/lib/supabase/queries/santiyeler";
import SantiyeSelect from "@/components/shared/santiye-select";
import { useAuth } from "@/hooks";
import { secilebilirSantiyeler } from "@/lib/utils/santiye-filtre";
import { geciciKabulDilekcesiMi, geciciKabulKonusuMu } from "@/lib/gecici-kabul-dilekce";
import { santiyeUyumsuzlugu, type EslesmeSonucu } from "@/lib/evrak-santiye-eslesme";
import { getSantiyePrimDurumu, type PrimDurumu } from "@/lib/bordro/prim-durumu";
import { getMuhataplarFull, createTanimlama } from "@/lib/supabase/queries/tanimlamalar";
import type { GidenEvrakWithRelations, Firma } from "@/lib/supabase/types";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Save, Eye, Upload, Plus, Trash2, Printer } from "lucide-react";
import { tekSatirMuhatap } from "@/lib/utils/muhatap";
import { formatMuhatap, formatBaslik, trAramaNormalize } from "@/lib/utils/isim";
import GidenEvrakOnIzleme from "@/components/shared/giden-evrak-onizleme";
import OnizlemeSayfa from "@/components/shared/onizleme-sayfa";
import { uploadDosyaImzali } from "@/lib/supabase/queries/upload";
import toast from "react-hot-toast";
import { muhatapBicimle } from "@/lib/utils/muhatap-bicim";
import KayitGecmisi from "@/components/shared/kayit-gecmisi";
import { ALT_SERIT_DOLGU_KAPAT } from "@/lib/utils/form-alt-serit";
import { yerelBugun, TARIH_GIZLI_GOSTERIM } from "@/lib/utils/tarih";

type Props = {
  evrak?: GidenEvrakWithRelations;
  /**
   * Kaydedilen evrak GERİ VERİLİR. İcra cevap penceresi "yeni yaz" deyip evrakı
   * kaydedince evrak kayıt numarasını ve tarihini buradan alıyor; kullanıcıya
   * aynı bilgiyi ikinci kez elle yazdırmak hata kaynağı olurdu.
   * Eski çağıranlar parametresiz imzayla çalışmaya devam eder.
   */
  onSuccess: (kaydedilen?: GidenEvrakWithRelations) => void;
  onCancel: () => void;
};

type SantiyeBasic = { id: string; is_adi: string; durum: string; yuklenici_firma_id?: string | null };
type MuhatapItem = { id: string; deger: string; kisa_ad: string | null };

const selectClass = "w-full h-9 rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/50";

export default function GidenEvrakForm({ evrak, onSuccess, onCancel }: Props) {
  const isEdit = !!evrak?.id;
  const { kullanici } = useAuth();
  const [loading, setLoading] = useState(false);
  const [onIzleme, setOnIzleme] = useState(false);
  const [kapatOnay, setKapatOnay] = useState(false); // düzenlemede ESC → "kaydedeyim mi?" onay dialog'u
  // Geçici kabul dilekçesi kaydedilmeden ÖNCE: o işin SGK primi tamamlanmadıysa yazan
  // kişiye sorulur. Kabul süreci başladıktan sonra eksik prim fark edilirse geç olur.
  // METİNDEKİ İŞ ≠ SEÇİLİ ŞANTİYE. Kaydet'e basınca kaydetmez, şantiye kutusunu kırmızıya
  // boyar ve metinde adı geçen işi gösterir. 02-03.11.2026'da iki evrak yanlış şantiyeye
  // bağlandığı için geçici kabul dilekçesindeki eksik prim uyarısı hiç çıkmamıştı.
  const [santiyeUyari, setSantiyeUyari] = useState<EslesmeSonucu | null>(null);
  // SAYI NO ≠ MUHATAP. Kutu kapalı olduğu için kullanıcı elle düzeltemez; yanlış
  // numarayla kaydetmesin diye Kaydet durdurulur. Israr ederse (eski kayıtta firma
  // kısa adı sonradan değişmiş olabilir) ikinci basışta geçer.
  const [sayiUyari, setSayiUyari] = useState<string | null>(null);
  const [primOnay, setPrimOnay] = useState<PrimDurumu | null>(null);
  const [primKontrol, setPrimKontrol] = useState(false);   // prim sorgusu sürerken kaydet pasif
  const primOnaylandi = useRef(false);

  const [firmalar, setFirmalar] = useState<Firma[]>([]);
  const [santiyeler, setSantiyeler] = useState<SantiyeBasic[]>([]);
  const [muhataplar, setMuhataplar] = useState<MuhatapItem[]>([]);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  // Kullanıcı mevcut PDF'i sildiyse: kaydet'te pdf_url null'a çekilir
  const [pdfRemoved, setPdfRemoved] = useState(false);
  const [yeniMuhatap, setYeniMuhatap] = useState("");
  const [yeniMuhatapKisa, setYeniMuhatapKisa] = useState("");
  const [muhatapDialogOpen, setMuhatapDialogOpen] = useState(false);
  const [muhatapArama, setMuhatapArama] = useState("");
  const [muhatapDropdownAcik, setMuhatapDropdownAcik] = useState(false);

  const [evrakTarihi, setEvrakTarihi] = useState<string | null>(evrak?.evrak_tarihi ?? yerelBugun());
  // ÇIKTIDA TARİH GİZLİ — banka yazışmasındakiyle aynı düğme. Açıkken belgeye tarih
  // değil "..../..../....." basılır, elle doldurulmak üzere. Tarihin KENDİSİ kayıtta
  // kalır: liste sıralaması ve "belgenin kendi tarihindeki antet" seçimi ona bakar.
  const [tarihGizli, setTarihGizli] = useState(!!evrak?.tarih_gosterim);
  const tarihGosterim = tarihGizli ? TARIH_GIZLI_GOSTERIM : null;
  const [firmaId, setFirmaId] = useState(evrak?.firma_id ?? "");
  const [santiyeId, setSantiyeId] = useState(evrak?.santiye_id ?? "");
  // Şantiye değişince kırmızı uyarı anında kalkar — düzeltildiği görülsün.
  const santiyeSec = (id: string) => { setSantiyeId(id); setSantiyeUyari(null); };
  const [evrakSayiNo, setEvrakSayiNo] = useState(evrak?.evrak_sayi_no ?? "");
  const [konu, setKonu] = useState(evrak?.konu ?? "");
  const [muhatap, setMuhatap] = useState(evrak?.muhatap ?? "");
  const [muhatapId, setMuhatapId] = useState(evrak?.muhatap_id ?? "");
  const [ilgiListesi, setIlgiListesi] = useState<string[]>(evrak?.ilgi_listesi ?? []);
  const [metin, setMetin] = useState(evrak?.metin ?? "");
  const [ekler, setEkler] = useState<string[]>(evrak?.ekler ?? []);
  const [ekUploading, setEkUploading] = useState(false);
  const [ekUploadingIdx, setEkUploadingIdx] = useState<number>(-1);
  const [kaseDahil, setKaseDahil] = useState(evrak?.kase_dahil ?? false);

  // DEĞİŞİKLİK TAKİBİ — ESC'de "Belgeyi kaydedeyim mi?" yalnız GERÇEKTEN bir şey
  // değiştiyse sorulur. Hiçbir şeye dokunulmamış formda soru çıkıyordu; kullanıcı her
  // seferinde "Kaydetmeden Kapat"a basmak zorunda kalıyordu.
  //
  // Baz = formun AÇILIŞ hâli. Kullanıcı dokunmadan olan otomatik doldurmalar
  // (tek firma/şantiye kendiliğinden seçilir, sayı no üretilir) baza DA yazılır;
  // yoksa form açılır açılmaz "değişti" sayılırdı.
  const bazRef = useRef({
    evrakTarihi: evrak?.evrak_tarihi ?? yerelBugun(),
    tarihGizli: !!evrak?.tarih_gosterim,
    firmaId: evrak?.firma_id ?? "",
    santiyeId: evrak?.santiye_id ?? "",
    evrakSayiNo: evrak?.evrak_sayi_no ?? "",
    konu: evrak?.konu ?? "",
    muhatap: evrak?.muhatap ?? "",
    muhatapId: evrak?.muhatap_id ?? "",
    ilgiListesi: evrak?.ilgi_listesi ?? [],
    metin: evrak?.metin ?? "",
    ekler: evrak?.ekler ?? [],
    kaseDahil: evrak?.kase_dahil ?? false,
  });

  function degisiklikVarMi(): boolean {
    const b = bazRef.current;
    // Editör boş metni kimi zaman "<p><br></p>" gibi yazar: iki taraf da gerçekten
    // boşsa fark sayılmaz. İkisi de doluysa HAM metin karşılaştırılır (kalın/italik
    // gibi yalnız biçim değişiklikleri de kaybolmasın).
    const metinBos = (h: string) => h.replace(/<[^>]*>/g, "").replace(/&nbsp;|\s/g, "") === "";
    const metinDegisti = metin !== b.metin && !(metinBos(metin) && metinBos(b.metin));
    // Boş satırlar sayılmaz: "+ Ek Ekle"ye basıp boş bırakmak değişiklik değildir.
    const dolu = (l: string[]) => l.map((x) => x.trim()).filter(Boolean).join("\u0001");
    return (
      (evrakTarihi ?? "") !== (b.evrakTarihi ?? "") ||
      tarihGizli !== b.tarihGizli ||
      firmaId !== b.firmaId ||
      santiyeId !== b.santiyeId ||
      evrakSayiNo !== b.evrakSayiNo ||
      konu !== b.konu ||
      muhatap !== b.muhatap ||
      muhatapId !== b.muhatapId ||
      dolu(ilgiListesi) !== dolu(b.ilgiListesi) ||
      dolu(ekler) !== dolu(b.ekler) ||
      kaseDahil !== b.kaseDahil ||
      metinDegisti ||
      pdfFile !== null ||
      pdfRemoved
    );
  }
  // ESC dinleyicisi useEffect içinde kurulu ve her alan değişiminde yeniden kurulmuyor;
  // doğrudan çağrılsa o render'ın ESKİ değerlerini görürdü. Ref her render'da tazelenir.
  const degisiklikRef = useRef(degisiklikVarMi);
  degisiklikRef.current = degisiklikVarMi;

  // ESC davranışı (Base UI Dialog escape-kapatmasını CAPTURE'da yakalayıp durdururuz):
  //  • Önizlemedeyken → düzenlemeye dön (setOnIzleme(false)).
  //  • Düzenlemedeyken → "Belgeyi kaydedeyim mi?" onay dialog'unu aç (kapatmadan önce sor).
  //  • Alt dialog (muhatap ekle / kaydet-onayı) açıkken karışma → onların kendi escape'i çalışsın.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (muhatapDialogOpen || kapatOnay) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      if (onIzleme) setOnIzleme(false);
      else if (degisiklikRef.current()) setKapatOnay(true);
      else onCancel(); // dokunulmamış form — sormaya gerek yok
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onIzleme, muhatapDialogOpen, kapatOnay]);

  useEffect(() => {
    async function load() {
      try {
        const [fData, sData, mData] = await Promise.all([
          getFirmalar(), getSantiyelerAll(), getMuhataplarFull(),
        ]);
        // Firma kapsamı: kullanıcının firma_ids tanımlıysa sadece o firmalar görünür.
        // (Rol fark etmez — yönetici de kendine firma_ids tanımlayabilir.
        // firma_ids boş/null ise tümüne erişir.)
        const izinliFirmaIds = (kullanici?.firma_ids && kullanici.firma_ids.length > 0)
          ? new Set(kullanici.firma_ids) : null;
        const filtreliFirmalar = izinliFirmaIds
          ? (fData ?? []).filter((f) => izinliFirmaIds.has(f.id))
          : (fData ?? []);
        setFirmalar(filtreliFirmalar);

        // Şantiye filtre — kısıtlı/şantiye_admin sadece atandığı şantiyeleri görür
        const tumSantiyeler = (sData as SantiyeBasic[]) ?? [];
        const filtreliSants = secilebilirSantiyeler(tumSantiyeler, kullanici);
        setSantiyeler(filtreliSants);
        setMuhataplar(mData);

        // Otomatik default seçim — sadece yeni kayıt için, kullanıcının tek izinli
        // firması/şantiyesi varsa onu seç (form daha hızlı doldurulur).
        if (!isEdit) {
          if (filtreliFirmalar.length === 1) {
            setFirmaId((prev) => { const v = prev || filtreliFirmalar[0].id; bazRef.current.firmaId = v; return v; });
          }
          if (filtreliSants.length === 1) {
            setSantiyeId((prev) => { const v = prev || filtreliSants[0].id; bazRef.current.santiyeId = v; return v; });
          }
        }
      } catch { /* sessiz */ }
    }
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kullanici?.id, kullanici?.rol, kullanici?.firma_ids, kullanici?.santiye_ids]);

  // Firma veya muhatap değişince sayı no'yu yeniden üret
  useEffect(() => {
    // KAYITTAKİ FİRMA/MUHATABA GERİ DÖNÜLDÜ → KAYITLI NUMARAYI GERİ YAZ.
    // Eskiden burada yalnız "return" vardı: arada yanlış bir muhatap seçilip numara
    // yeniden üretildiyse, doğru muhataba dönülünce o YANLIŞ numara ekranda kalıyor ve
    // öylece kaydediliyordu. 10.12.2026: TOKİ'ye giden yazı GOPYİTDB koduyla kaydedildi.
    if (isEdit && firmaId === evrak?.firma_id && muhatapId === (evrak?.muhatap_id ?? "") && muhatap === (evrak?.muhatap ?? "")) {
      const kayitli = evrak?.evrak_sayi_no ?? "";
      setEvrakSayiNo(kayitli);
      bazRef.current.evrakSayiNo = kayitli;
      return;
    }
    if (!firmaId) { setEvrakSayiNo(""); bazRef.current.evrakSayiNo = ""; return; }
    let cancelled = false;
    (async () => {
      try {
        // muhatap metni de gönderilir — id yoksa metin ile tanımlamayı bulup kısa adı kullansın
        const no = await getGidenEvrakSayiNo(firmaId, muhatapId || null, muhatap || null);
        // Kendiliğinden üretilen numara değişiklik sayılmaz (firma/muhatap değişimi zaten yakalanıyor).
        if (!cancelled) { setEvrakSayiNo(no); bazRef.current.evrakSayiNo = no; setSayiUyari(null); }
      } catch (e) {
        // SESSİZ GEÇME: numara üretilemezse kutuda ÖNCEKİ muhatabın kodu kalır ve
        // yanlış numarayla kaydedilir. Kullanıcı bunu başka türlü anlamaz.
        if (!cancelled) {
          toast.error(`Evrak sayı no üretilemedi: ${e instanceof Error ? e.message : String(e)} — numarayı elle kontrol edin.`);
        }
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firmaId, muhatapId, muhatap]);

  function selectMuhatapById(id: string) {
    if (!id) {
      setMuhatap("");
      setMuhatapId("");
      return;
    }
    const m = muhataplar.find((x) => x.id === id);
    if (m) {
      setMuhatap(m.deger);
      setMuhatapId(m.id);
    }
  }

  async function handleYeniMuhatap() {
    if (!yeniMuhatap.trim()) { toast.error("Muhatap adı zorunludur."); return; }
    // KISA AD ZORUNLU: boş bırakılırsa bu muhataba yazılan evrakların numarası
    // "GENEL" koduyla üretiliyor ve sonradan düzeltilemiyor.
    if (!yeniMuhatapKisa.trim()) { toast.error("Kısa ad zorunludur — evrak sayı no bu koddan üretiliyor."); return; }
    // YAZIM BİRLİĞİ: kullanıcı tamamını büyük yazsa bile kayda "ilk harfler büyük,
    // gerisi küçük" olarak girer. Kısaltmalar (T.C., A.Ş., CK) ve son satırdaki
    // şehir korunur — bkz. lib/utils/muhatap-bicim.
    const ad = muhatapBicimle(yeniMuhatap.trim());
    const kisaAd = yeniMuhatapKisa.trim();
    try {
      const yeni = await createTanimlama({
        kategori: "muhatap",
        sekme: "yazismalar",
        deger: ad,
        kisa_ad: kisaAd,
        sira: muhataplar.length + 1,
        aktif: true,
      });
      setMuhataplar((p) => [...p, { id: yeni.id, deger: ad, kisa_ad: kisaAd }]);
      setMuhatap(ad);
      setMuhatapId(yeni.id);
      setYeniMuhatap("");
      setYeniMuhatapKisa("");
      setMuhatapDialogOpen(false);
      toast.success("Muhatap eklendi.");
    } catch { toast.error("Muhatap eklenemedi."); }
  }

  function basHarfBuyuk(v: string) { return v.length === 1 ? v.toUpperCase() : v.charAt(0).toUpperCase() + v.slice(1); }
  function addIlgi() { setIlgiListesi((p) => [...p, ""]); }
  function removeIlgi(i: number) { setIlgiListesi((p) => p.filter((_, idx) => idx !== i)); }
  function updateIlgi(i: number, v: string) { setIlgiListesi((p) => p.map((x, idx) => idx === i ? basHarfBuyuk(v) : x)); }

  function addEk() { setEkler((p) => [...p, ""]); }
  function removeEk(i: number) { setEkler((p) => p.filter((_, idx) => idx !== i)); }
  function updateEk(i: number, v: string) { setEkler((p) => p.map((x, idx) => idx === i ? basHarfBuyuk(v) : x)); }

  // Metin değişince ilk harf büyük (tab otomatik eklenmez)
  function handleMetinChange(val: string) {
    if (val.length === 1) {
      setMetin(val.toUpperCase());
    } else {
      setMetin(val);
    }
  }

  async function handleSubmit() {
    // Tarih çıktıda gizlense de ZORUNLU: kayıt sıralaması ve antet seçimi ona bakıyor.
    if (!evrakTarihi) { toast.error("Evrak tarihi zorunludur."); return; }
    if (!firmaId) { toast.error("Firma seçimi zorunludur."); return; }
    if (!konu.trim()) { toast.error("Konu zorunludur."); return; }
    if (!santiyeId && !sahsiEvrak) { toast.error("Şantiye seçimi zorunludur."); return; }

    // SAYI NO DENETİMİ: numara üretilemediyse ya da koddaki kurum seçili muhatapla
    // uyuşmuyorsa kaydetme. Kutu disabled olduğu için kullanıcı yanlışı elle
    // düzeltemez; sessizce kaydedilirse evrak ömrü boyunca yanlış numarayla kalır.
    if (!evrakSayiNo.trim()) {
      toast.error("Evrak sayı no üretilemedi; kaydedilemedi. Firma/muhatap seçimini yenileyip tekrar deneyin.");
      return;
    }
    {
      // Türkçe büyütme ("Toki" → "TOKİ") ve sondaki noktalar denkleştirilir; yoksa
      // aslında doğru olan numaralar boşuna uyarı verir.
      const sadelestir = (v: string) => v.trim().replace(/\.+$/, "").toLocaleUpperCase("tr-TR");
      const beklenen = sadelestir(muhataplar.find((m) => m.id === muhatapId)?.kisa_ad ?? "");
      const mevcut = evrakSayiNo.includes("/")
        ? sadelestir(evrakSayiNo.split("/")[1].replace(/\.\d+$/, ""))
        : "";
      if (beklenen && mevcut && mevcut !== beklenen) {
        const anahtar = `${mevcut}>${beklenen}`;
        if (sayiUyari !== anahtar) {
          setSayiUyari(anahtar);
          toast.error(`Sayı no muhatapla uyuşmuyor: "${mevcut}" yazıyor, "${beklenen}" olmalı. Doğruysa Kaydet'e tekrar basın.`);
          return;
        }
      }
    }

    // ÖNCE ŞANTİYE, SONRA PRİM: prim hesabı seçili şantiyeye göre yapılıyor. Şantiye
    // yanlışsa prim kontrolü de yanlış işin rakamlarına bakar ve eksik primi kaçırır —
    // 03.11.2026'da tam olarak bu oldu.
    if (santiyeId) {
      const uyumsuz = santiyeUyumsuzlugu(konu, metin, santiyeId, santiyeler);
      // İkinci kez Kaydet'e basılırsa kullanıcı görmüş ve seçili şantiyede ısrar ediyordur;
      // kapı tamamen kilitlenmez (eşleştirme yanılırsa evrak hiç kaydedilemezdi).
      if (uyumsuz && (!santiyeUyari || santiyeUyari.metindeki.id !== uyumsuz.metindeki.id)) {
        setSantiyeUyari(uyumsuz);
        // Kutu ekranın dışında kalmış olabilir — uyarıya götür.
        document.getElementById("santiye-alani")?.scrollIntoView({ behavior: "smooth", block: "center" });
        toast.error("Metindeki iş ile seçili şantiye uyuşmuyor.");
        return;
      }
    }

    // GEÇİCİ KABUL DİLEKÇESİ + EKSİK PRİM → önce onay al.
    // Konuda yazmıyorsa METNE de bakılır: kullanıcı konuya "Hakediş" yazıp gövdede
    // "geçici kabulün yapılması"nı isteyebiliyor — dilekçe yine geçici kabul dilekçesi.
    if (santiyeId && geciciKabulDilekcesiMi(konu, metin) && !primOnaylandi.current) {
      setPrimKontrol(true);
      const durum = await getSantiyePrimDurumu(santiyeId);
      setPrimKontrol(false);
      if (durum && durum.eksik >= 1) { setPrimOnay(durum); return; }
    }
    // SEÇİLMEMİŞ ARAMA METNİ = KAYIT YOK (düzenlemede de). Kutuya yazılıp listeden
    // seçilmeyen metin seçim sayılmıyor; sessiz kaydedilirse evrak eski muhatapla
    // ve eski sayı numarasıyla kalıyor — kullanıcı bunu ancak çıktıda fark ediyor.
    if (muhatapArama.trim()) {
      toast.error(`Muhatap seçilmedi: kutuda "${muhatapArama.trim()}" araması duruyor. Listeden seçin ya da kutuyu boşaltın.`);
      return;
    }
    if (!isEdit && !muhatap.trim()) { toast.error("Muhatap seçimi zorunludur."); return; }

    setLoading(true);
    try {
      let pdfUrl = evrak?.pdf_url ?? null;
      // Kullanıcı sildiyse pdf_url null'a çekilir (yeni dosya seçmediği sürece)
      if (pdfRemoved) pdfUrl = null;
      if (pdfFile) {
        // İmzalı doğrudan yükleme (≤50 MB, Vercel baypas)
        pdfUrl = await uploadDosyaImzali(pdfFile, "yazismalar", `giden/${firmaId}/${Date.now()}.pdf`);
      }

      const payload = {
        evrak_tarihi: evrakTarihi,
        tarih_gosterim: tarihGosterim,
        firma_id: firmaId,
        santiye_id: santiyeId || null,
        evrak_sayi_no: evrakSayiNo,
        evrak_kayit_no: evrak?.evrak_kayit_no ?? null,
        konu: formatBaslik(konu),
        // Sadece trim — kullanıcı nasıl yazdıysa öyle kaydedilir
        muhatap: muhatap?.trim() || null,
        muhatap_id: muhatapId || null,
        ilgi_listesi: ilgiListesi.filter((i) => i.trim()),
        metin: metin || null,
        ekler: ekler.filter((e) => e.trim()),
        kase_dahil: kaseDahil,
        pdf_url: pdfUrl,
      };

      let kaydedilen: GidenEvrakWithRelations | undefined;
      if (isEdit) {
        await updateGidenEvrak(evrak.id, payload);
        kaydedilen = { ...evrak, ...payload } as GidenEvrakWithRelations;
        toast.success("Evrak güncellendi.");
      } else {
        kaydedilen = await createGidenEvrak({
          ...payload,
          olusturan_id: kullanici?.id ?? "",
          olusturma_tarihi: new Date().toISOString(),
          silindi: false,
          silme_nedeni: null,
        }) as GidenEvrakWithRelations;
        toast.success("Evrak kaydedildi.");
      }
      // Konusunda "geçici kabul" geçen evrak, işin geçici kabul BAŞVURUSUDUR. Tarihi
      // şantiyeye işlenir; ana ekran bu tarih itibarıyla primi tamamlanmamış işleri uyarır.
      primOnaylandi.current = false;
      setSantiyeUyari(null);
      onSuccess(kaydedilen);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Bir hata oluştu";
      toast.error(`Kaydetme hatası: ${msg}`);
    } finally {
      setLoading(false);
    }
  }

  // ÖN İZLEMEDEKİ ANTET belgenin KENDİ TARİHİNDEKİ antettir: eski bir evrak
  // düzenlenirken firmanın bugünkü anteti değil, o günkü antet görünür — kaydedilmiş
  // listede göreceğiyle aynı olsun (bkz. lib/utils/antet-gecmis.ts).
  const [antetGecmisi, setAntetGecmisi] = useState<AntetGecmisSatiri[]>([]);
  useEffect(() => { getAntetGecmisi().then(setAntetGecmisi).catch(() => setAntetGecmisi([])); }, []);
  const seciliFirmaHam = firmalar.find((f) => f.id === firmaId);
  const seciliFirma = (() => {
    if (!seciliFirmaHam) return seciliFirmaHam;
    const secim = antetSec(firmaId, evrakTarihi, antetGecmisi);
    return secim && secim.antet_url !== seciliFirmaHam.antet_url
      ? { ...seciliFirmaHam, antet_url: secim.antet_url }
      : seciliFirmaHam;
  })();
  // ŞAHSİ DİLEKÇE: kişinin kendi adına yazdığı evrak bir şantiyeye bağlı olmaz →
  // şantiye seçimi ZORUNLU DEĞİL. (Firma kısa kodu SHS; firma adı değişirse burası düzeltilir.)
  const sahsiEvrak = !!seciliFirma && (
    seciliFirma.kisa_adi?.trim().toUpperCase() === "SHS" ||
    seciliFirma.firma_adi.trim().toLocaleLowerCase("tr") === "şahsi"
  );
  const ilgiHarfler = ["A", "B", "C", "D", "E", "F", "G", "H"];

  // ==================== ÖN İZLEME ====================
  if (onIzleme) {
    return (
      <div className="space-y-4 min-w-0">
      {/* min-w-0 ŞART: DialogContent bir grid; ızgara ögesinin varsayılan
          min-width'i "auto" olduğu için içerideki 210mm sayfa pencereyi
          kendi genişliğine çekiyor, pencere yatay kayıyor ve -mx-4 ile
          kenara dayanan alt şerit yana taşıp Kaydet görünmez oluyordu. */}
        {/* ÜSTTEKİ "Düzenlemeye Dön" KALDIRILDI (kullanıcı isteği): aynı işi alttaki
            "Geri Dön" düğmesi yapıyordu, iki ayrı yerde iki geri dönüş vardı. */}

        {/* Print alanı — yazdırıldığında sadece bu görünür.
            OnizlemeSayfa 210mm sayfayı KAPSAYICISININ genişliğine göre küçültür
            (PreviewScaler tarayıcıya bakıyordu, dar pencerede sayfa taşıyordu);
            yazdırma sırasında ölçek sıfırlanır. */}
        <div className="evrak-print-area">
          <OnizlemeSayfa>
            <div className="evrak-preview-page border rounded-lg shadow-sm overflow-hidden" style={{ width: "210mm" }}>
              <GidenEvrakOnIzleme
                firma={seciliFirma}
                evrakTarihi={evrakTarihi}
                tarihGosterim={tarihGosterim}
                evrakSayiNo={evrakSayiNo}
                konu={konu}
                muhatap={muhatap}
                ilgiListesi={ilgiListesi}
                metin={metin}
                ekler={ekler}
                kaseDahil={kaseDahil}
              />
            </div>
          </OnizlemeSayfa>
        </div>

        <div className={`sticky bottom-0 z-20 -mx-4 flex flex-wrap items-center justify-end gap-2 rounded-b-xl border-t border-gray-200 bg-white px-4 py-3 print:hidden ${ALT_SERIT_DOLGU_KAPAT}`}>
          <Button variant="outline" onClick={() => setOnIzleme(false)}>Geri Dön</Button>
          <Button className="bg-[#F97316] hover:bg-[#ea580c] text-white" onClick={handleSubmit} disabled={loading}>
            <Save size={16} className="mr-1" /> {loading ? "Kaydediliyor..." : "Kaydet"}
          </Button>
        </div>
      </div>
    );
  }

  // ==================== FORM ====================
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="space-y-2">
          <Label>Evrak Tarihi <span className="text-red-500">*</span></Label>
          <Input
            type="date"
            value={evrakTarihi ?? ""}
            onChange={(e) => setEvrakTarihi(e.target.value || null)}
            disabled={loading}
          />
          {/* Yazı SABİT — açık/kapalı diye iki ayrı metin yok; durumu düğme gösteriyor. */}
          <div className="flex items-center gap-2 pt-1">
            <Switch checked={tarihGizli} onCheckedChange={setTarihGizli} disabled={loading} />
            <span className="text-sm">Çıktıda tarih yazılmasın</span>
          </div>
        </div>
        <div className="space-y-2">
          <Label>Firma <span className="text-red-500">*</span></Label>
          <select value={firmaId} onChange={(e) => setFirmaId(e.target.value)} disabled={loading} className={selectClass}>
            <option value="">Firma seçin</option>
            {firmalar.filter((f) => (f.durum ?? "aktif") === "aktif").map((f) => (
              <option key={f.id} value={f.id}>{f.firma_adi}</option>
            ))}
          </select>
        </div>
        <div className="space-y-2" id="santiye-alani">
          <Label>
            Şantiye {sahsiEvrak
              ? <span className="font-normal text-[10px] text-gray-400">(şahsi dilekçede zorunlu değil)</span>
              : <span className="text-red-500">*</span>}
          </Label>
          {/* Tüm aktif şantiyeler firma adı altında <optgroup> ile gruplanmış halde gösterilir.
              Firma seçimi şantiye listesini filtrelemez — kullanıcı istediği şantiyeyi seçebilir. */}
          <SantiyeSelect
            santiyeler={santiyeler}
            value={santiyeId}
            onChange={santiyeSec}
            placeholder="Şantiye seçin"
            className={santiyeUyari ? `${selectClass} border-2 border-red-500 bg-red-50` : selectClass}
            firmalar={firmalar}
            // Şahsi dilekçede seçim geri alınabilsin: tek izinli şantiyesi olan kullanıcıda
            // form açılışta otomatik seçiyor, temizleyecek bir satır olmadan boşaltılamıyordu.
            bosSecenek={sahsiEvrak ? "Şantiye yok (şahsi)" : undefined}
          />
        </div>
      </div>
      {/* Uyarı satırın ALTINDA, TAM GENİŞLİKTE: şantiye sütununun içinde kalınca iş adı
          kelime kelime alt alta diziliyor ve okunmuyordu. "Yine de kaydet" diye ayrı bir
          düğme YOK — Kaydet'e tekrar basmak yeter; böylece refleksle geçilmez ama
          eşleştirme yanılırsa evrak kilitlenmez. */}
      {santiyeUyari && (
        <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2.5 text-[13px] text-red-800">
          <div className="font-semibold">Metindeki iş ile seçili şantiye uyuşmuyor.</div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <span>Yazıda geçen iş: <b>{santiyeUyari.metindeki.is_adi}</b></span>
            {/* BELİRSİZSE TEK TIK YOK: aynı puanda başka iş de var (ör. metinde kısım
                numarası yazmıyor, 1. ve 2. kısım ayırt edilemiyor). Seçili iş yine de
                yanlış — uyarı durur, ama doğrusunu kullanıcı listeden seçer. */}
            {santiyeUyari.belirsiz ? (
              <span className="text-[12px] font-semibold text-red-700">
                — benzer adlı başka işler de var, doğrusunu listeden seçin
              </span>
            ) : (
              <button type="button" onClick={() => santiyeSec(santiyeUyari.metindeki.id)}
                className="rounded-md bg-red-600 px-2.5 py-1 text-[12px] font-semibold text-white hover:bg-red-700">
                Metindeki işi seç
              </button>
            )}
          </div>
          <div className="mt-1.5 text-[12px] text-red-700">
            Seçili şantiye doğruysa Kaydet&apos;e tekrar basın.
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>Evrak Sayı No</Label>
          <Input
            value={evrakSayiNo}
            disabled
            className={sayiUyari ? "bg-red-50 border-2 border-red-500 font-mono text-xs" : "bg-gray-100 font-mono text-xs"}
          />
          {sayiUyari ? (
            <p className="text-[10px] text-red-600">
              Numaradaki kurum kodu seçili muhatapla uyuşmuyor ({sayiUyari.replace(">", " → ")}).
              Doğruysa Kaydet&apos;e tekrar basın.
            </p>
          ) : (
            <p className="text-[10px] text-gray-400">Firma/muhatap değişince otomatik üretilir.</p>
          )}
        </div>
        <div className="space-y-2">
          <Label>Kaşe</Label>
          <div className="flex items-center gap-3 h-9">
            <Switch checked={kaseDahil} onCheckedChange={setKaseDahil} disabled={loading} />
            <span className="text-sm">{kaseDahil ? "Kaşe Ekli" : "Kaşe Yok"}</span>
            {seciliFirma?.kase_url ? (
              <span className="text-[10px] text-green-600">(Firma kaşesi mevcut)</span>
            ) : (
              <span className="text-[10px] text-red-500">(Firmada kaşe yok)</span>
            )}
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <Label>Konu <span className="text-red-500">*</span></Label>
        <Input
          value={konu}
          onChange={(e) => setKonu(e.target.value)}
          onBlur={(e) => setKonu(formatBaslik(e.target.value))}
          placeholder="Evrak konusu"
          disabled={loading}
        />
      </div>

      {/* Muhatap - aranabilir dropdown + ekle butonu */}
      <div className="space-y-2">
        <Label>Muhatap{!isEdit && <span className="text-red-500"> *</span>}</Label>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <input
              type="text"
              // Seçim yoksa KAYITLI muhatap metni gösterilir: listede karşılığı olmayan
              // eski evraklarda kutu bomboş görünüyordu.
              value={muhatapArama || (muhatapId ? tekSatirMuhatap(muhataplar.find((m) => m.id === muhatapId)?.deger ?? "") : tekSatirMuhatap(muhatap))}
              onChange={(e) => { setMuhatapArama(e.target.value); setMuhatapDropdownAcik(true); }}
              onFocus={() => setMuhatapDropdownAcik(true)}
              // ARAMA METNİ KUTUDA KALMASIN: seçim yapılmadan odak kaybedilince kutu
              // yazılanı göstermeye devam ediyordu ("dsi 7" yazan kullanıcı seçtiğini
              // sanıyordu), kayıt ise ESKİ muhatapta kalıyordu. 21.12.2026: CBS yazısı
              // DSİ 7. Bölge yerine Gençlik ve Spor İl Müdürlüğü antetiyle çıktı.
              onBlur={() => setTimeout(() => { setMuhatapDropdownAcik(false); setMuhatapArama(""); }, 150)}
              placeholder="Muhatap ara veya seç..."
              disabled={loading}
              className={selectClass}
            />
            {muhatapDropdownAcik && (() => {
              // KELİME KELİME ARAMA: tek parça aranınca "dsi 7" hiçbir şey bulmuyordu —
              // o kaydın tam adında "DSİ" geçmiyor ("…Genel Müdürlüğü 7. Bölge
              // Müdürlüğü'ne SAMSUN"), kısa adı da boşluksuz "DSİ7". Artık her kelime
              // ayrı aranır ve kısa ad ile tam ad birlikte taranır.
              const kelimeler = trAramaNormalize(muhatapArama).split(/\s+/).filter(Boolean);
              const filtreli = kelimeler.length
                ? muhataplar.filter((m) => {
                    const metin = trAramaNormalize(`${tekSatirMuhatap(m.deger)} ${m.kisa_ad ?? ""}`);
                    return kelimeler.every((k) => metin.includes(k));
                  })
                : muhataplar;
              // EŞLEŞME YOKSA LİSTE KAYBOLMAZ: eskiden hiç çizilmiyordu, kullanıcı
              // listeyi kapandı sanıp yazdığını seçilmiş sayıyordu.
              return (
                // onMouseDown preventDefault: dropdown ALANINA (scrollbar dahil) tıklayınca
                // input blur olmasın, dropdown açık kalsın. Buton onClick'leri etkilenmez.
                <div
                  onMouseDown={(e) => e.preventDefault()}
                  className="absolute z-30 left-0 right-0 mt-1 bg-white border rounded-lg shadow-lg max-h-72 overflow-y-auto"
                >
                  {muhatapId && (
                    <button type="button"
                      onClick={() => { selectMuhatapById(""); setMuhatapArama(""); setMuhatapDropdownAcik(false); }}
                      className="w-full text-left px-3 py-2 text-xs text-gray-400 hover:bg-gray-50 border-b">
                      Muhatap kaldır
                    </button>
                  )}
                  {filtreli.length === 0 && (
                    <div className="px-3 py-2 text-sm text-gray-500">
                      Eşleşme yok — yazdığınız muhatap listede kayıtlı değil.
                      Sağdaki <b>Muhatap Ekle</b> ile ekleyebilirsiniz.
                    </div>
                  )}
                  {filtreli.map((m) => (
                    <button key={m.id} type="button"
                      onClick={() => { selectMuhatapById(m.id); setMuhatapArama(""); setMuhatapDropdownAcik(false); }}
                      className={`w-full text-left px-3 py-2 text-sm hover:bg-blue-50 ${muhatapId === m.id ? "bg-blue-50 font-semibold" : ""}`}>
                      {tekSatirMuhatap(m.deger)}{m.kisa_ad ? <span className="text-gray-400 text-xs ml-1">({m.kisa_ad})</span> : ""}
                    </button>
                  ))}
                </div>
              );
            })()}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => { setYeniMuhatap(""); setYeniMuhatapKisa(""); setMuhatapDialogOpen(true); }}
            disabled={loading}
            className="h-9"
          >
            <Plus size={14} className="mr-1" /> Muhatap Ekle
          </Button>
        </div>
        {/* SEÇİLİ MUHATAP HER ZAMAN YAZAR: kutudaki metin arama olabilir, belgeye
            basılan ise burada yazandır. */}
        {muhatapId ? (
          <p className="text-[11px] text-emerald-700">
            Belgeye basılacak muhatap: <b>{tekSatirMuhatap(muhataplar.find((m) => m.id === muhatapId)?.deger ?? muhatap)}</b>
          </p>
        ) : muhatap.trim() ? (
          <p className="text-[11px] text-amber-600">
            Belgeye basılacak muhatap (listede kayıtlı değil): <b>{tekSatirMuhatap(muhatap)}</b>
          </p>
        ) : (
          <p className="text-[11px] text-red-600">Muhatap seçilmedi — listeden seçin.</p>
        )}
      </div>

      {/* İlgi Listesi */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label>İlgi</Label>
          <Button type="button" variant="outline" size="sm" onClick={addIlgi} disabled={loading}>
            <Plus size={14} className="mr-1" /> İlgi Ekle
          </Button>
        </div>
        {ilgiListesi.length > 0 ? (
          <div className="space-y-2">
            {ilgiListesi.map((ilgi, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="text-xs font-medium w-12">İlgi {ilgiHarfler[i] ?? (i + 1)}:</span>
                <Input value={ilgi} onChange={(e) => updateIlgi(i, e.target.value)} placeholder="İlgi metni" className="flex-1" disabled={loading} />
                <button type="button" onClick={() => removeIlgi(i)} className="text-red-400 hover:text-red-600 p-1">
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-gray-400">Henüz ilgi eklenmedi. + butonuyla ekleyebilirsiniz.</p>
        )}
      </div>

      {/* Metin */}
      <div className="space-y-2">
        <Label>Metin</Label>
        <RichTextEditor value={metin} onChange={setMetin} placeholder="Yazınızı yazın..." rows={8} disabled={loading} />
      </div>

      {/* Ekler — her ek için ayrı metin + opsiyonel PDF dosyası.
          Format: "metin" | "metin|url" | "url" — | ayracıyla metin ve dosya birlikte */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <Label>Ekler</Label>
          <Button type="button" variant="outline" size="sm" onClick={addEk} disabled={loading}>
            <Plus size={14} className="mr-1" /> Ek Ekle
          </Button>
        </div>
        {ekler.length > 0 ? (
          <div className="space-y-2">
            {ekler.map((ek, i) => {
              // Format parse: "url" | "metin" | "metin|url"
              const isUrl = /^https?:\/\//i.test(ek);
              let metin = ek;
              let url: string | null = null;
              if (isUrl) {
                url = ek;
                // Ek adı dosya adından ALINMAZ — kullanıcı elle yazar (boş başlar).
                metin = "";
              } else {
                const idx = ek.lastIndexOf("|");
                if (idx > 0 && /^https?:\/\//i.test(ek.slice(idx + 1).trim())) {
                  metin = ek.slice(0, idx); // trim YOK — kullanıcı boşluk bırakabilsin (aksi halde aradaki boşluk silinir)
                  url = ek.slice(idx + 1).trim();
                }
              }
              const uploadingBu = ekUploading && ekUploadingIdx === i;
              return (
                <div key={i} className="flex items-center gap-2">
                  <span className="text-xs font-medium w-12 flex-shrink-0">Ek {i + 1}:</span>
                  <Input
                    value={metin}
                    onChange={(e) => {
                      const yeniMetin = basHarfBuyuk(e.target.value);
                      // URL'i koru — sadece metin değişsin
                      setEkler((p) => p.map((x, idx) => {
                        if (idx !== i) return x;
                        if (url) return yeniMetin ? `${yeniMetin}|${url}` : url;
                        return yeniMetin;
                      }));
                    }}
                    placeholder="Ek açıklaması (örn: 1 Adet Taahhütname)"
                    className="flex-1 min-w-0"
                    disabled={loading || uploadingBu}
                  />
                  {url ? (
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-shrink-0 p-1 text-gray-400 hover:text-green-600"
                      title="Yüklü PDF'i görüntüle"
                    >
                      <Eye size={16} />
                    </a>
                  ) : null}
                  <label
                    className={`flex-shrink-0 p-1 rounded cursor-pointer transition-colors ${
                      uploadingBu || loading
                        ? "text-gray-300 cursor-not-allowed"
                        : url
                          ? "text-blue-500 hover:text-blue-700"
                          : "text-gray-400 hover:text-[#1E3A5F]"
                    }`}
                    title={url ? "PDF'i değiştir" : "Bu ek'e PDF yükle"}
                  >
                    <Upload size={16} />
                    <input
                      type="file"
                      accept=".pdf"
                      className="hidden"
                      disabled={loading || uploadingBu}
                      onChange={async (e) => {
                        const dosya = e.target.files?.[0];
                        e.target.value = "";
                        if (!dosya) return;
                        if (!firmaId) { toast.error("Önce firma seçin."); return; }
                        setEkUploading(true);
                        setEkUploadingIdx(i);
                        try {
                          const harfHaritasi: Record<string, string> = {
                            "ç": "c", "Ç": "C", "ğ": "g", "Ğ": "G", "ı": "i", "İ": "I",
                            "ö": "o", "Ö": "O", "ş": "s", "Ş": "S", "ü": "u", "Ü": "U",
                          };
                          let temiz = dosya.name.replace(/[çÇğĞıİöÖşŞüÜ]/g, (m) => harfHaritasi[m] || m);
                          temiz = temiz.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/_+/g, "_").toLowerCase();
                          // İmzalı doğrudan yükleme (≤50 MB, Vercel baypas)
                          const yeniUrl = await uploadDosyaImzali(dosya, "yazismalar", `giden-ek/${firmaId}/${Date.now()}-${temiz}`);
                          // Metni koru, URL'i ekle/değiştir
                          setEkler((p) => p.map((x, idx) => {
                            if (idx !== i) return x;
                            return metin ? `${metin}|${yeniUrl}` : yeniUrl;
                          }));
                          toast.success(url ? "PDF değiştirildi." : "PDF eklendi.");
                        } catch (err) {
                          const msg = err instanceof Error ? err.message : "Bilinmeyen hata";
                          toast.error(`Yükleme hatası: ${msg}`);
                        } finally {
                          setEkUploading(false);
                          setEkUploadingIdx(-1);
                        }
                      }}
                    />
                  </label>
                  <button type="button" onClick={() => removeEk(i)} className="text-red-400 hover:text-red-600 p-1 flex-shrink-0" disabled={loading} title="Kaldır">
                    <Trash2 size={14} />
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-gray-400">Henüz ek eklenmedi. &quot;Ek Ekle&quot; ile metin satırı oluşturup, yanındaki yükle ikonundan PDF iliştirebilirsiniz.</p>
        )}
      </div>

      {/* Evrak Taraması (PDF) bölümü kaldırıldı — artık her ek için ayrı PDF
          yüklendiğinden bu tek seferlik tarama gereksiz. Mevcut kayıtlardaki
          pdf_url alanı veritabanında dokunulmadan kalır; yeni evraklarda null'dur. */}

      {/* Kaydı kim girdi, kim neyini değiştirdi (sql/kayit_gecmisi.sql). */}
      {isEdit && (
        <div className="mt-6">
          <KayitGecmisi tablo="giden_evrak" kayitId={evrak?.id} olusturma={evrak?.created_at} />
        </div>
      )}

      <div className={`sticky bottom-0 z-20 -mx-4 flex flex-wrap items-center justify-end gap-2 rounded-b-xl border-t border-gray-200 bg-white px-4 py-3 ${ALT_SERIT_DOLGU_KAPAT}`}>
        <Button variant="outline" onClick={onCancel} disabled={loading}>İptal</Button>
        <Button variant="outline" onClick={() => setOnIzleme(true)} disabled={loading || !firmaId}>
          <Eye size={16} className="mr-1" /> Ön İzleme
        </Button>
        {/* Prim sorgusu birkaç saniye sürebiliyor; buton pasif olmazsa kullanıcı ikinci kez basıp
            uyarı açılmadan kaydı başlatabiliyordu. */}
        <Button className="bg-[#F97316] hover:bg-[#ea580c] text-white" onClick={handleSubmit} disabled={loading || primKontrol}>
          <Save size={16} className="mr-1" /> {primKontrol ? "Prim kontrol ediliyor..." : loading ? "Kaydediliyor..." : "Kaydet"}
        </Button>
      </div>

      {/* Geçici kabul dilekçesi + eksik SGK primi uyarısı */}
      <Dialog open={!!primOnay} onOpenChange={(a) => { if (!a) setPrimOnay(null); }}>
        <DialogContent className="w-[95vw] max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-amber-700">SGK primi henüz tamamlanmadı</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 py-1 text-sm text-gray-700">
            <p>
              Bu evrak <b>geçici kabul</b> {geciciKabulKonusuMu(konu) ? "konulu" : "talebi içeriyor"} ve
              seçilen işin SGK primi eksik görünüyor.
            </p>
            {primOnay && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-[13px]">
                <div className="flex justify-between"><span>Yatması gereken</span><span className="font-semibold tabular-nums">{primOnay.gereken.toLocaleString("tr-TR", { maximumFractionDigits: 0 })} ₺</span></div>
                <div className="flex justify-between"><span>Yatan</span><span className="font-semibold tabular-nums">{primOnay.yatan.toLocaleString("tr-TR", { maximumFractionDigits: 0 })} ₺</span></div>
                <div className="flex justify-between"><span>Tahmini bordro</span><span className="font-semibold tabular-nums">{primOnay.tahminiBordro.toLocaleString("tr-TR", { maximumFractionDigits: 0 })} ₺</span></div>
                <div className="mt-1 flex justify-between border-t border-amber-300 pt-1 text-amber-900">
                  <span className="font-semibold">Eksik</span>
                  <span className="font-bold tabular-nums">{primOnay.eksik.toLocaleString("tr-TR", { maximumFractionDigits: 0 })} ₺</span>
                </div>
              </div>
            )}
            {/* Hesap ana ekrandaki "Kalan" sütununun BİREBİR aynısı: yatması gereken (tahmini
                fiyat farkı dâhil) − yatan − tahmini bordro. Tek tanım: lib/bordro/prim-durumu.ts */}
            <p className="text-[12px] text-gray-500">
              Bu rakam ana ekrandaki Bordro Özeti’nin “Kalan” sütunuyla aynı şekilde hesaplandı.
            </p>
            <p className="text-gray-600">Dilekçeyi yine de kaydetmek istiyor musunuz?</p>
          </div>
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setPrimOnay(null)} disabled={loading}>Vazgeç</Button>
            <Button
              className="bg-amber-600 hover:bg-amber-700 text-white"
              onClick={() => { primOnaylandi.current = true; setPrimOnay(null); handleSubmit(); }}
              disabled={loading}
            >
              Eminim, kaydet
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ESC ile kapatmadan önce "kaydedeyim mi?" onayı */}
      <Dialog open={kapatOnay} onOpenChange={setKapatOnay}>
        <DialogContent className="w-[95vw] max-w-md">
          <DialogHeader>
            <DialogTitle>Belgeyi kaydedeyim mi?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-gray-600 py-1">Kapatmadan önce değişiklikleri kaydetmek ister misiniz?</p>
          <div className="flex flex-col-reverse sm:flex-row sm:flex-wrap sm:justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setKapatOnay(false)} disabled={loading}>Vazgeç</Button>
            <Button variant="outline" onClick={() => { setKapatOnay(false); onCancel(); }} disabled={loading}>
              Kaydetmeden Kapat
            </Button>
            <Button className="bg-[#F97316] hover:bg-[#ea580c] text-white" onClick={() => { setKapatOnay(false); handleSubmit(); }} disabled={loading}>
              <Save size={16} className="mr-1" /> Kaydet ve Kapat
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Yeni Muhatap Ekleme Dialog (Tanımlamalardaki ile aynı format) */}
      <Dialog open={muhatapDialogOpen} onOpenChange={setMuhatapDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Yeni Muhatap Ekle</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Muhatap (Çok Satırlı)</Label>
              <textarea
                value={yeniMuhatap}
                onChange={(e) => setYeniMuhatap(e.target.value)}
                onBlur={(e) => setYeniMuhatap(muhatapBicimle(e.target.value))}
                placeholder={"T.C.\nDevlet Su İşleri\nGenel Müdürlüğü\nTOKAT"}
                rows={5}
                className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm text-center outline-none focus:border-ring focus:ring-2 focus:ring-ring/50"
                autoFocus
              />
              <p className="text-[10px] text-gray-400">
                Her satıra bir bilgi yazın. Son satır şehir olmalı. Yazım otomatik
                düzeltilir: ilk harfler büyük, gerisi küçük (T.C., A.Ş. gibi kısaltmalar
                ve şehir satırı korunur).
              </p>
            </div>
            <div className="space-y-2">
              <Label>Kısa Ad <span className="text-red-500">*</span> <span className="text-gray-400 text-[10px]">(Evrak sayı no için)</span></Label>
              <Input
                value={yeniMuhatapKisa}
                onChange={(e) => setYeniMuhatapKisa(e.target.value)}
                placeholder="Örn: DSİ, İBB, TÜGVA"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMuhatapDialogOpen(false)}>İptal</Button>
            <Button className="bg-[#F97316] hover:bg-[#ea580c] text-white" onClick={handleYeniMuhatap}>
              <Plus size={14} className="mr-1" /> Kaydet
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
