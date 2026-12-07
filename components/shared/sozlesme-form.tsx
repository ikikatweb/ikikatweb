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
  getSozlesmeTaraflar, createSozlesmeTaraf,
} from "@/lib/supabase/queries/sozlesmeler";
import { getFirmalar, updateFirma } from "@/lib/supabase/queries/firmalar";
import type {
  Firma, KiralamaTipi, SozlesmeTaraf, SozlesmeTuru, SozlesmeWithRelations,
} from "@/lib/supabase/types";
import OnizlemeSayfa from "@/components/shared/onizleme-sayfa";
import SozlesmeOnIzleme, { KIRALAMA_SOZU } from "@/components/shared/sozlesme-onizleme";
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
  const [kiralamaTipi, setKiralamaTipi] = useState<KiralamaTipi>(sozlesme?.kiralama_tipi ?? "arac");
  const [kiraGun, setKiraGun] = useState(String(sozlesme?.kira_gun ?? 30));
  const [faturaZamani, setFaturaZamani] = useState(sozlesme?.fatura_zamani ?? "Her ayın sonunda");
  const [odemeGun, setOdemeGun] = useState(String(sozlesme?.odeme_gun ?? 45));
  const [aylikKira, setAylikKira] = useState(sayiYaz(sozlesme?.aylik_kira));
  const [kdvFatura, setKdvFatura] = useState(sayiYaz(sozlesme?.kdv_fatura ?? 20));
  const [kdvOdeme, setKdvOdeme] = useState(sayiYaz(sozlesme?.kdv_odeme));
  const [plaka, setPlaka] = useState(sozlesme?.plaka ?? "");
  const [makineCinsi, setMakineCinsi] = useState(sozlesme?.makine_cinsi ?? "");
  const [sartlar, setSartlar] = useState<string[]>(
    sozlesme?.ozel_sartlar?.length ? sozlesme.ozel_sartlar : VARSAYILAN_OZEL_SARTLAR,
  );
  const [yetkiliIl, setYetkiliIl] = useState(sozlesme?.yetkili_il ?? "");
  const [notlar, setNotlar] = useState(sozlesme?.notlar ?? "");

  // Sözleşme numarası: yeni kayıtta firma seçilince hesaplanır, düzenlemede donar.
  const [siraNo, setSiraNo] = useState<number | null>(sozlesme?.sira_no ?? null);
  const [noHesaplaniyor, setNoHesaplaniyor] = useState(false);

  // Karşı taraf ekleme penceresi
  const [tarafDialog, setTarafDialog] = useState(false);
  // Firmanın vergi dairesi boşsa buradan doldurulup FİRMA KAYDINA yazılır.
  const [vdTaslak, setVdTaslak] = useState("");
  const [vdKaydediliyor, setVdKaydediliyor] = useState(false);
  /** MADDE 06'da düzenlemeye açık satır — doğrudan yazılmıyor, kalemle açılıyor. */
  const [duzenlenenSart, setDuzenlenenSart] = useState<number | null>(null);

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

  const sozlesmeNo = useMemo(() => {
    if (sozlesme?.sozlesme_no) return sozlesme.sozlesme_no;
    if (!secilenFirma || siraNo === null) return "";
    return sozlesmeNoYaz(secilenFirma.kisa_adi, secilenFirma.firma_adi, siraNo);
  }, [sozlesme?.sozlesme_no, secilenFirma, siraNo]);

  const konu = KIRALAMA_SOZU[kiralamaTipi].konu;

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
    kiralama_tipi: kiralamaTipi,
    kira_gun: Number(kiraGun) || 0,
    fatura_zamani: faturaZamani,
    odeme_gun: Number(odemeGun) || 0,
    aylik_kira: sayi(aylikKira),
    kdv_fatura: sayi(kdvFatura),
    kdv_odeme: sayi(kdvOdeme),
    plaka: plaka || null,
    makine_cinsi: makineCinsi || null,
    ozel_sartlar: sartlar,
    yetkili_il: yetkiliIl || null,
    notlar: notlar || null,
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
    sozlesme, tur, sozlesmeNo, siraNo, tarih, firmaId, tarafId, secilenTaraf, konu, kiralamaTipi,
    kiraGun, faturaZamani, odemeGun, aylikKira, kdvFatura, kdvOdeme, plaka, makineCinsi,
    sartlar, yetkiliIl, notlar, secilenFirma,
  ]);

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

  /** Vergi dairesi FİRMA KAYDINA yazılır: bir kez girilsin, her sözleşmede gelsin. */
  async function vergiDairesiKaydet() {
    if (!secilenFirma || !vdTaslak.trim()) return;
    setVdKaydediliyor(true);
    try {
      await updateFirma(secilenFirma.id, { vergi_dairesi: vdTaslak.trim() });
      await listeleriYukle();
      setVdTaslak("");
      toast.success("Vergi dairesi firma kaydına işlendi.");
    } catch (e) {
      toast.error(`Kaydedilemedi: ${e instanceof Error ? e.message : "bilinmeyen hata"}`);
    } finally { setVdKaydediliyor(false); }
  }

  async function kaydet() {
    if (!firmaId) { toast.error("Kiralayan firma seçilmeli."); return; }
    if (!tarafId) { toast.error("Kiraya veren firma seçilmeli."); return; }
    if (!tarih) { toast.error("Sözleşme tarihi zorunludur."); return; }
    if (!sozlesme?.id && siraNo === null) { toast.error("Sözleşme numarası hesaplanamadı — kaydedilmedi."); return; }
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
        karsi_unvan: secilenTaraf?.unvan ?? "",
        karsi_adres: secilenTaraf?.adres ?? null,
        karsi_vkn: secilenTaraf?.vergi_no ?? null,
        karsi_vergi_dairesi: secilenTaraf?.vergi_dairesi ?? null,
        konu,
        kiralama_tipi: kiralamaTipi,
        kira_gun: Number(kiraGun) || 30,
        fatura_zamani: faturaZamani.trim(),
        odeme_gun: Number(odemeGun) || 45,
        aylik_kira: sayi(aylikKira),
        kdv_fatura: sayi(kdvFatura),
        kdv_odeme: sayi(kdvOdeme),
        plaka: plaka.trim() || null,
        makine_cinsi: makineCinsi.trim() || null,
        ozel_sartlar: sartlar.map((x) => x.trim()).filter(Boolean),
        yetkili_il: yetkiliIl.trim() || null,
        notlar: notlar.trim() || null,
      };
      if (sozlesme?.id) await updateSozlesme(sozlesme.id, payload);
      else await createSozlesme({ ...payload, olusturan_id: kullaniciId ?? null, olusturan_ad: kullaniciAd ?? null });
      toast.success(sozlesme?.id ? "Sözleşme güncellendi." : `Sözleşme kaydedildi (${sozlesmeNo}).`);
      onKaydedildi();
    } catch (e) {
      const m = e instanceof Error ? e.message : "bilinmeyen hata";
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
        <Alan etiket="Firma *" ipucu="VKN, vergi dairesi ve adres firma kaydından otomatik gelir." genis>
          <select className={selectClass} value={firmaId} onChange={(e) => setFirmaId(e.target.value)}>
            <option value="">— Seçiniz —</option>
            {firmalar.map((f) => <option key={f.id} value={f.id}>{f.firma_adi}</option>)}
          </select>
          {secilenFirma && (
            <div className="mt-1.5 space-y-1 rounded-md bg-gray-50 px-2.5 py-2 text-[12px] leading-5 text-gray-600">
              <div>VKN: {secilenFirma.vergi_no || <Eksik>firma kaydında yok</Eksik>}</div>
              <div>Adres: {secilenFirma.adres || <Eksik>firma kaydında yok</Eksik>}</div>
              {secilenFirma.vergi_dairesi ? (
                <div>Vergi Dairesi: {secilenFirma.vergi_dairesi}</div>
              ) : (
                // Vergi dairesi firma kaydında yoksa BURADAN doldurulur ve FİRMAYA
                // yazılır — her sözleşmede yeniden yazmak gerekmesin.
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <AlertTriangle size={13} className="text-amber-600" />
                  <span className="text-amber-700">Vergi dairesi firma kaydında yok:</span>
                  <Input className="h-7 w-40 text-[12px]" placeholder="Tokat V.D."
                    value={vdTaslak} onChange={(e) => setVdTaslak(e.target.value)} />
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
              <div>Vergi Dairesi: {secilenTaraf.vergi_dairesi || <Eksik>kayıtlı değil</Eksik>}</div>
              <div>Adres: {secilenTaraf.adres || <Eksik>kayıtlı değil</Eksik>}</div>
            </div>
          )}
        </Alan>
      </Bolum>

      {/* ——— MADDE 02 / 05 ——— */}
      <Bolum baslik="MADDE 02 — Sözleşmenin Konusu">
        <Alan etiket="Kiralanan *" ipucu="MADDE 02 konusunu ve MADDE 05 başlığını belirler." genis>
          <div className="flex gap-2">
            {(["arac", "is_makinesi"] as const).map((k) => (
              <button key={k} type="button" onClick={() => setKiralamaTipi(k)}
                className={`flex-1 rounded-lg border-2 px-3 py-2 text-sm font-medium transition-colors ${
                  kiralamaTipi === k
                    ? "border-[#1E3A5F] bg-slate-50 text-[#1E3A5F]"
                    : "border-gray-200 text-gray-600 hover:border-gray-300"
                }`}>
                {KIRALAMA_SOZU[k].konu}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-[11.5px] leading-4 text-gray-500">
            MADDE 05 başlığı: <span className="font-medium">{KIRALAMA_SOZU[kiralamaTipi].madde5}</span>
          </p>
        </Alan>
      </Bolum>

      {/* ——— MADDE 03-04 ——— */}
      <Bolum baslik="MADDE 03-04 — Bedel, Faturalandırma ve Ödeme">
        <Alan etiket="Kira bedeli kaç günlük çalışma karşılığı" ipucu="MADDE 03.">
          <Input type="number" min={1} value={kiraGun} onChange={(e) => setKiraGun(e.target.value)} />
        </Alan>
        <Alan etiket="Fatura ne zaman kesilecek" ipucu="Cümlenin başına geçer: &quot;… fatura kesilecek ve …&quot;">
          <Input value={faturaZamani} onChange={(e) => setFaturaZamani(e.target.value)} placeholder="Her ayın sonunda" />
        </Alan>
        <Alan etiket="Ödeme süresi (gün)" ipucu="Fatura tarihinden itibaren.">
          <Input type="number" min={0} value={odemeGun} onChange={(e) => setOdemeGun(e.target.value)} />
        </Alan>
        <Alan etiket="Aylık Kira Bedeli (KDV hariç)">
          <Input value={aylikKira} onChange={(e) => setAylikKira(e.target.value)} placeholder="120000" />
        </Alan>
        <Alan etiket="Faturada kesilecek KDV (%)">
          <Input value={kdvFatura} onChange={(e) => setKdvFatura(e.target.value)} placeholder="20" />
        </Alan>
        <Alan etiket="Ödenecek KDV (%)"
          ipucu="Faturadakinden FARKLIYSA doldurun. Boşsa ya da aynıysa parantez içi not basılmaz.">
          <Input value={kdvOdeme} onChange={(e) => setKdvOdeme(e.target.value)} placeholder="10" />
        </Alan>
      </Bolum>

      {/* ——— MADDE 05 ——— */}
      <Bolum baslik={`MADDE 05 — ${KIRALAMA_SOZU[kiralamaTipi].madde5}`}>
        <Alan etiket="Plaka"><Input value={plaka} onChange={(e) => setPlaka(e.target.value)} placeholder="06 FIP 699" /></Alan>
        <Alan etiket="Cinsi / Modeli" ipucu="Plakanın yanına parantez içinde basılır.">
          <Input value={makineCinsi} onChange={(e) => setMakineCinsi(e.target.value)} placeholder="FORD KARGO 2530D" />
        </Alan>
      </Bolum>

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
        <Alan etiket="İl" ipucu="&quot;… çekişmelerde X Mahkemeleri ve mercileri yetkilidir.&quot;">
          <Input value={yetkiliIl} onChange={(e) => setYetkiliIl(e.target.value.toLocaleUpperCase("tr"))} placeholder="TOKAT" />
        </Alan>
      </Bolum>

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

/** Karşı taraf defterine yeni firma. Buradan eklenen firma sonraki sözleşmelerde listede çıkar. */
function TarafEkleDialog({ acik, onKapat, onEklendi }: {
  acik: boolean; onKapat: () => void; onEklendi: (t: SozlesmeTaraf) => void;
}) {
  const [unvan, setUnvan] = useState("");
  const [adres, setAdres] = useState("");
  const [vkn, setVkn] = useState("");
  const [vd, setVd] = useState("");
  const [kaydediliyor, setKaydediliyor] = useState(false);

  useEffect(() => {
    if (acik) { setUnvan(""); setAdres(""); setVkn(""); setVd(""); }
  }, [acik]);

  async function kaydet() {
    if (!unvan.trim()) { toast.error("Firma unvanı zorunludur."); return; }
    setKaydediliyor(true);
    try {
      const t = await createSozlesmeTaraf({
        unvan: unvan.trim(), adres: adres.trim() || null,
        vergi_no: vkn.trim() || null, vergi_dairesi: vd.trim() || null,
      });
      toast.success("Firma eklendi.");
      onEklendi(t);
    } catch (e) {
      const m = e instanceof Error ? e.message : "bilinmeyen hata";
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
              <Input value={vd} onChange={(e) => setVd(e.target.value)} placeholder="Mamak V.D." />
            </div>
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
