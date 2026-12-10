// Banka yazışma form - Otomatik sayı no, çoklu ilgi/ek, kaşe toggle, ön izleme
"use client";

import { getAntetGecmisi } from "@/lib/supabase/queries/antet-gecmisi";
import { antetSec, type AntetGecmisSatiri } from "@/lib/utils/antet-gecmis";
import { useState, useEffect, useRef } from "react";
import RichTextEditor from "@/components/shared/rich-text-editor";
import {
  createBankaYazisma,
  updateBankaYazisma,
  getBankaYazismaSayiNo,
} from "@/lib/supabase/queries/banka-yazismalari";
import { getFirmalar } from "@/lib/supabase/queries/firmalar";
import { getBankaMuhataplarFull, createTanimlama } from "@/lib/supabase/queries/tanimlamalar";
import { useAuth } from "@/hooks";
import type { BankaYazismaWithRelations, Firma } from "@/lib/supabase/types";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Save, Eye, Upload, Plus, ArrowLeft, Trash2, Printer } from "lucide-react";
import { tekSatirMuhatap } from "@/lib/utils/muhatap";
import { formatMuhatap, formatBaslik, trAramaNormalize } from "@/lib/utils/isim";
import BankaYazismaOnIzleme from "@/components/shared/banka-yazisma-onizleme";
// Ölçekleyici olarak OnizlemeSayfa: PreviewScaler TARAYICI genişliğine bakıyor,
// pencere (dialog) dar olduğunda 210mm sayfa taşıyor ve alt şeridi de yanına
// kaydırıp Kaydet'i görünmez yapıyordu. OnizlemeSayfa kendi kapsayıcısını ölçer.
import OnizlemeSayfa from "@/components/shared/onizleme-sayfa";
import { ALT_SERIT_DOLGU_KAPAT } from "@/lib/utils/form-alt-serit";
import { uploadDosya } from "@/lib/supabase/queries/upload";
import toast from "react-hot-toast";
import { muhatapBicimle } from "@/lib/utils/muhatap-bicim";
import KayitGecmisi from "@/components/shared/kayit-gecmisi";
import { yerelBugun, TARIH_GIZLI_GOSTERIM } from "@/lib/utils/tarih";

type Props = {
  yazisma?: BankaYazismaWithRelations;
  onSuccess: () => void;
  onCancel: () => void;
};

type MuhatapItem = { id: string; deger: string; kisa_ad: string | null };

const selectClass = "w-full h-9 rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/50";

export default function BankaYazismaForm({ yazisma, onSuccess, onCancel }: Props) {
  const isEdit = !!yazisma?.id;
  const { kullanici } = useAuth();
  const [loading, setLoading] = useState(false);
  const [onIzleme, setOnIzleme] = useState(false);
  const [kapatOnay, setKapatOnay] = useState(false); // ESC → "kaydedeyim mi?" onay dialog'u

  const [firmalar, setFirmalar] = useState<Firma[]>([]);
  const [muhataplar, setMuhataplar] = useState<MuhatapItem[]>([]);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  // Kullanıcı mevcut PDF'i sildiyse: kaydet'te pdf_url null'a çekilir
  const [pdfRemoved, setPdfRemoved] = useState(false);
  const [yeniMuhatap, setYeniMuhatap] = useState("");
  const [yeniMuhatapKisa, setYeniMuhatapKisa] = useState("");
  const [muhatapDialogOpen, setMuhatapDialogOpen] = useState(false);
  const [muhatapArama, setMuhatapArama] = useState("");
  const [muhatapDropdownAcik, setMuhatapDropdownAcik] = useState(false);

  const [evrakTarihi, setEvrakTarihi] = useState(yazisma?.evrak_tarihi ?? yerelBugun());
  // ÇIKTIDA TARİH GİZLİ — açıkken belgeye tarih değil "..../..../....." basılır,
  // elle doldurulmak üzere. Tarihin KENDİSİ kayıtta kalır: liste sıralaması ve
  // "belgenin kendi tarihindeki antet" seçimi ona bakmaya devam eder.
  const [tarihGizli, setTarihGizli] = useState(!!yazisma?.tarih_gosterim);
  const [firmaId, setFirmaId] = useState(yazisma?.firma_id ?? "");
  const [evrakSayiNo, setEvrakSayiNo] = useState(yazisma?.evrak_sayi_no ?? "");
  const [konu, setKonu] = useState(yazisma?.konu ?? "");
  const [muhatap, setMuhatap] = useState(yazisma?.muhatap ?? "");
  const [muhatapId, setMuhatapId] = useState(yazisma?.muhatap_id ?? "");
  const [ilgiListesi, setIlgiListesi] = useState<string[]>(yazisma?.ilgi_listesi ?? []);
  const [metin, setMetin] = useState(yazisma?.metin ?? "");
  const [ekler, setEkler] = useState<string[]>(yazisma?.ekler ?? []);
  const [ekUploading, setEkUploading] = useState(false);
  const [ekUploadingIdx, setEkUploadingIdx] = useState<number>(-1);
  const [kaseDahil, setKaseDahil] = useState(yazisma?.kase_dahil ?? false);

  // DEĞİŞİKLİK TAKİBİ — giden evrak formuyla AYNI: dokunulmamış formda ESC'ye basınca
  // "kaydedeyim mi?" sorulmaz, pencere kapanır. Baz = açılış hâli; kullanıcı dokunmadan
  // olan otomatik doldurmalar (tek firma seçimi, sayı no üretimi) baza da yazılır.
  const bazRef = useRef({
    evrakTarihi: yazisma?.evrak_tarihi ?? yerelBugun(),
    tarihGizli: !!yazisma?.tarih_gosterim,
    firmaId: yazisma?.firma_id ?? "",
    evrakSayiNo: yazisma?.evrak_sayi_no ?? "",
    konu: yazisma?.konu ?? "",
    muhatap: yazisma?.muhatap ?? "",
    muhatapId: yazisma?.muhatap_id ?? "",
    ilgiListesi: yazisma?.ilgi_listesi ?? [],
    metin: yazisma?.metin ?? "",
    ekler: yazisma?.ekler ?? [],
    kaseDahil: yazisma?.kase_dahil ?? false,
  });

  function degisiklikVarMi(): boolean {
    const b = bazRef.current;
    const metinBos = (h: string) => h.replace(/<[^>]*>/g, "").replace(/&nbsp;|\s/g, "") === "";
    const metinDegisti = metin !== b.metin && !(metinBos(metin) && metinBos(b.metin));
    const dolu = (l: string[]) => l.map((x) => x.trim()).filter(Boolean).join("\u0001");
    return (
      (evrakTarihi ?? "") !== (b.evrakTarihi ?? "") ||
      tarihGizli !== b.tarihGizli ||
      firmaId !== b.firmaId ||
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

  useEffect(() => {
    async function load() {
      try {
        const [fData, mData] = await Promise.all([
          getFirmalar(), getBankaMuhataplarFull(),
        ]);
        // Firma kapsamı: kullanıcının firma_ids tanımlıysa sadece o firmalar görünür
        // (Rol fark etmez. firma_ids boş/null ise tümüne erişir.)
        const izinliFirmaIds = (kullanici?.firma_ids && kullanici.firma_ids.length > 0)
          ? new Set(kullanici.firma_ids) : null;
        const filtreliFirmalar = izinliFirmaIds
          ? (fData ?? []).filter((f) => izinliFirmaIds.has(f.id))
          : (fData ?? []);
        setFirmalar(filtreliFirmalar);
        setMuhataplar(mData);

        // Otomatik default — yeni kayıtta tek izinli firma varsa seç
        if (!isEdit && filtreliFirmalar.length === 1) {
          setFirmaId((prev) => { const v = prev || filtreliFirmalar[0].id; bazRef.current.firmaId = v; return v; });
        }
      } catch { /* sessiz */ }
    }
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kullanici?.id, kullanici?.rol, kullanici?.firma_ids]);

  // Firma veya muhatap değişince sayı no'yu yeniden üret
  // ESC davranışı (giden evrak formuyla AYNI — Base UI Dialog escape-kapatmasını CAPTURE'da yakalayıp durdururuz):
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
    // Kayıttaki firma/muhataba geri dönüldüyse KAYITLI numara geri yazılır; arada
    // yanlış seçimle üretilmiş numara ekranda kalmasın (bkz. giden evrak formu).
    if (isEdit && firmaId === yazisma?.firma_id && muhatapId === (yazisma?.muhatap_id ?? "")) {
      const kayitli = yazisma?.evrak_sayi_no ?? "";
      setEvrakSayiNo(kayitli);
      bazRef.current.evrakSayiNo = kayitli;
      return;
    }
    if (!firmaId) { setEvrakSayiNo(""); bazRef.current.evrakSayiNo = ""; return; }
    let cancelled = false;
    (async () => {
      try {
        const no = await getBankaYazismaSayiNo(firmaId, muhatapId || null);
        if (!cancelled) { setEvrakSayiNo(no); bazRef.current.evrakSayiNo = no; } // otomatik numara değişiklik sayılmaz
      } catch (e) {
        // SESSİZ GEÇME: üretilemezse önceki muhatabın kodu kutuda kalır.
        if (!cancelled) {
          toast.error(`Evrak sayı no üretilemedi: ${e instanceof Error ? e.message : String(e)} — numarayı elle kontrol edin.`);
        }
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firmaId, muhatapId]);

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
    // Yazım birliği — giden evrakla aynı kural (bkz. lib/utils/muhatap-bicim).
    const ad = muhatapBicimle(yeniMuhatap.trim());
    // KISA AD ZORUNLU: boşsa evrak sayı no "GENEL" koduyla üretiliyor.
    if (!yeniMuhatapKisa.trim()) { toast.error("Kısa ad zorunludur — evrak sayı no bu koddan üretiliyor."); return; }
    const kisaAd = yeniMuhatapKisa.trim();
    try {
      const yeni = await createTanimlama({
        kategori: "banka_muhatap",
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

  // Metin değişince ilk paragraf otomatik tab + büyük harf
  function handleMetinChange(val: string) {
    if (val.length === 1 && val !== "\t") {
      setMetin("\t" + val.toUpperCase());
    } else {
      setMetin(val);
    }
  }

  async function handleSubmit() {
    if (!evrakTarihi) { toast.error("Evrak tarihi zorunludur."); return; }
    if (!firmaId) { toast.error("Firma seçimi zorunludur."); return; }
    if (!konu.trim()) { toast.error("Konu zorunludur."); return; }
    if (!isEdit && !muhatap.trim()) { toast.error("Muhatap seçimi zorunludur."); return; }
    // Numara üretilemediyse kaydetme: kutu disabled, kullanıcı elle düzeltemez.
    if (!evrakSayiNo.trim()) {
      toast.error("Evrak sayı no üretilemedi; kaydedilemedi. Firma/muhatap seçimini yenileyip tekrar deneyin.");
      return;
    }

    setLoading(true);
    try {
      let pdfUrl = yazisma?.pdf_url ?? null;
      // Kullanıcı sildiyse pdf_url null'a çekilir (yeni dosya seçmediği sürece)
      if (pdfRemoved) pdfUrl = null;
      if (pdfFile) {
        // uploadDosya: boyut kontrolü + 413/JSON-olmayan yanıtı düzgün ele alır
        pdfUrl = await uploadDosya(pdfFile, "yazismalar", `banka/${firmaId}/${Date.now()}.pdf`);
      }

      const payload = {
        evrak_tarihi: evrakTarihi,
        tarih_gosterim: tarihGizli ? TARIH_GIZLI_GOSTERIM : null,
        firma_id: firmaId,
        evrak_sayi_no: evrakSayiNo,
        konu: formatBaslik(konu),
        muhatap: muhatap?.trim() || null,
        muhatap_id: muhatapId || null,
        ilgi_listesi: ilgiListesi.filter((i) => i.trim()),
        metin: metin || null,
        ekler: ekler.filter((e) => e.trim()),
        kase_dahil: kaseDahil,
        pdf_url: pdfUrl,
      };

      if (isEdit) {
        await updateBankaYazisma(yazisma.id, payload);
        toast.success("Yazışma güncellendi.");
      } else {
        await createBankaYazisma({
          ...payload,
          olusturan_id: kullanici?.id ?? "",
          olusturma_tarihi: new Date().toISOString(),
          silindi: false,
          silme_nedeni: null,
        });
        toast.success("Yazışma kaydedildi.");
      }
      onSuccess();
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
  const ilgiHarfler = ["A", "B", "C", "D", "E", "F", "G", "H"];

  // ==================== ÖN İZLEME ====================
  if (onIzleme) {
    return (
      <div className="space-y-4 min-w-0">
      {/* min-w-0 ŞART: DialogContent bir grid; ızgara ögesinin varsayılan
          min-width'i "auto" olduğu için içerideki 210mm sayfa pencereyi
          kendi genişliğine çekiyor, pencere yatay kayıyor ve -mx-4 ile
          kenara dayanan alt şerit yana taşıp Kaydet görünmez oluyordu. */}
        <div className="flex items-center justify-between print:hidden">
          <Button variant="ghost" size="sm" onClick={() => setOnIzleme(false)} className="text-gray-500">
            <ArrowLeft size={16} className="mr-1" /> Düzenlemeye Dön
          </Button>
        </div>

        <div className="evrak-print-area">
          <OnizlemeSayfa>
            <div className="evrak-preview-page border rounded-lg shadow-sm overflow-hidden" style={{ width: "210mm" }}>
              <BankaYazismaOnIzleme
                firma={seciliFirma}
                evrakTarihi={evrakTarihi}
                tarihGosterim={tarihGizli ? TARIH_GIZLI_GOSTERIM : null}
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

        {/* Alt şerit SABİT (site geneli kural, bkz. lib/utils/form-alt-serit):
            -mx-4 pencerenin kenarına dayar, opak beyaz arkadan sızdırmaz,
            ALT_SERIT_DOLGU_KAPAT da şeridin ALTINDA kalan dolguyu boyar. */}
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
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>Yazı Tarihi <span className="text-red-500">*</span></Label>
          <Input type="date" value={evrakTarihi} onChange={(e) => setEvrakTarihi(e.target.value)} disabled={loading} />
          {/* Yazı SABİT — açık/kapalı diye iki ayrı metin yazılmıyor (kullanıcı isteği).
              Durumu düğmenin kendisi gösteriyor; metin değişseydi satır sayısı da
              değişip pencere zıplayabilirdi. */}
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
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>Evrak Sayı No</Label>
          <Input value={evrakSayiNo} disabled className="bg-gray-100 font-mono text-xs" />
          <p className="text-[10px] text-gray-400">Firma + muhatap seçilince otomatik üretilir</p>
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
          placeholder="Yazışma konusu"
          disabled={loading}
        />
      </div>

      {/* Muhatap - aranabilir dropdown */}
      <div className="space-y-2">
        <Label>Muhatap{!isEdit && <span className="text-red-500"> *</span>}</Label>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <input
              type="text"
              value={muhatapArama || (muhatapId ? tekSatirMuhatap(muhataplar.find((m) => m.id === muhatapId)?.deger ?? "") : "")}
              onChange={(e) => { setMuhatapArama(e.target.value); setMuhatapDropdownAcik(true); }}
              onFocus={() => setMuhatapDropdownAcik(true)}
              onBlur={() => setTimeout(() => setMuhatapDropdownAcik(false), 150)}
              placeholder="Muhatap ara veya seç..."
              disabled={loading}
              className={selectClass}
            />
            {muhatapDropdownAcik && (() => {
              const q = trAramaNormalize(muhatapArama);
              const filtreli = q ? muhataplar.filter((m) =>
                trAramaNormalize(tekSatirMuhatap(m.deger)).includes(q) ||
                trAramaNormalize(m.kisa_ad ?? "").includes(q)
              ) : muhataplar;
              if (filtreli.length === 0) return null;
              return (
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

      {/* Ekler */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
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
                    placeholder="Ek açıklaması"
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
                          // uploadDosya: boyut kontrolü + 413/JSON-olmayan yanıtı düzgün ele alır
                          const yeniUrl = await uploadDosya(dosya, "yazismalar", `banka-ek/${firmaId}/${Date.now()}-${temiz}`);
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
          <p className="text-xs text-gray-400">Henüz ek eklenmedi. &quot;Ek Ekle&quot; ile satır oluşturup yanındaki yükle ikonundan PDF iliştirebilirsiniz.</p>
        )}
      </div>

      {/* PDF — Evrak Taraması */}
      <div className="space-y-2">
        <Label>Evrak Taraması (PDF) - Opsiyonel</Label>
        <div className="flex items-center gap-2 flex-wrap">
          <label className="flex items-center gap-2 px-4 py-2 bg-[#1E3A5F] text-white rounded-md cursor-pointer hover:bg-[#2a4f7a] transition-colors text-sm w-fit">
            <Upload size={16} />
            {pdfFile
              ? pdfFile.name
              : yazisma?.pdf_url && !pdfRemoved
                ? "Mevcut dosya yüklü - Değiştir"
                : "PDF Yükle"}
            <input
              type="file"
              accept=".pdf"
              className="hidden"
              onChange={(e) => {
                setPdfFile(e.target.files?.[0] ?? null);
                setPdfRemoved(false);
              }}
              disabled={loading}
            />
          </label>
          {(pdfFile || (yazisma?.pdf_url && !pdfRemoved)) && (
            <button
              type="button"
              onClick={() => {
                setPdfFile(null);
                setPdfRemoved(true);
                toast.success("PDF kaldırıldı (kaydedince uygulanacak).");
              }}
              className="flex items-center gap-1 px-3 py-2 text-red-600 border border-red-200 bg-red-50 rounded-md hover:bg-red-100 transition-colors text-sm"
              disabled={loading}
              title="PDF'i kaldır"
            >
              <Trash2 size={14} /> Kaldır
            </button>
          )}
          {pdfRemoved && !pdfFile && (
            <span className="text-xs text-amber-600 italic">PDF kaydet&apos;e bastığınızda silinecek</span>
          )}
        </div>
      </div>

      {/* Kaydı kim girdi, kim neyini değiştirdi (sql/kayit_gecmisi.sql). */}
      {isEdit && (
        <div className="mt-6">
          <KayitGecmisi tablo="banka_yazismalari" kayitId={yazisma?.id} olusturma={yazisma?.created_at} />
        </div>
      )}

      <div className={`sticky bottom-0 z-20 -mx-4 flex flex-wrap items-center justify-end gap-2 rounded-b-xl border-t border-gray-200 bg-white px-4 py-3 ${ALT_SERIT_DOLGU_KAPAT}`}>
        <Button variant="outline" onClick={onCancel} disabled={loading}>İptal</Button>
        <Button variant="outline" onClick={() => setOnIzleme(true)} disabled={loading || !firmaId}>
          <Eye size={16} className="mr-1" /> Ön İzleme
        </Button>
        <Button className="bg-[#F97316] hover:bg-[#ea580c] text-white" onClick={handleSubmit} disabled={loading}>
          <Save size={16} className="mr-1" /> {loading ? "Kaydediliyor..." : "Kaydet"}
        </Button>
      </div>

      {/* ESC ile kapatmadan önce "kaydedeyim mi?" onayı (giden evrak formuyla aynı) */}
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

      {/* Yeni Muhatap Ekleme Dialog */}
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
                onBlur={(e) => setYeniMuhatap(muhatapBicimle(e.target.value))}
                onChange={(e) => setYeniMuhatap(e.target.value)}
                placeholder={"T.C.\nDevlet Su İşleri\nGenel Müdürlüğü\nTOKAT"}
                rows={5}
                className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm text-center outline-none focus:border-ring focus:ring-2 focus:ring-ring/50"
                autoFocus
              />
              <p className="text-[10px] text-gray-400">Her satıra bir bilgi yazın. Son satır şehir olmalı.</p>
            </div>
            <div className="space-y-2">
              <Label>Kısa Ad <span className="text-red-500">*</span> <span className="text-gray-400 text-[10px]">(Evrak sayı no için)</span></Label>
              <Input
                value={yeniMuhatapKisa}
                onChange={(e) => setYeniMuhatapKisa(e.target.value)}
                placeholder="Örn: DSİ, İBB, ZRT"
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
