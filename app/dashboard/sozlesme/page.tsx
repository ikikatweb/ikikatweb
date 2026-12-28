// SÖZLEŞME — Büro Yönetimi. Kiralanan iş makinesi/araç ve alt yüklenici
// sözleşmeleri panelden üretilir: değişken bilgiler girilir, metin otomatik yazılır.
//
// Kalıp örnek belgeden alındı: "06 FIP 699 Sözleşme iş makinesi ve araç
// sözleşmesi.pdf" (KİRA SÖZLEŞMESİ, 2 sayfa / 9 madde).
//
// İKİ TÜR: araç/iş makinesi kiralama ve taşeronluk (alt yüklenici). Kalıpları
// ayrı belgelerden çıkarıldı, formları da ayrı — ortak olan yalnız taraflar,
// numara, imzalı tarama ve silme akışı (bkz. components/shared/sozlesme-*).
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { getSozlesmeler, softDeleteSozlesme, updateSozlesme, hataMetni } from "@/lib/supabase/queries/sozlesmeler";
import { uploadDosyaImzali } from "@/lib/supabase/queries/upload";
import { dosyaUrl } from "@/lib/utils/dosya-url";
import type { SozlesmeTuru, SozlesmeWithRelations } from "@/lib/supabase/types";
import { useAuth, useOturumFiltresi, useUzunBasma } from "@/hooks";
import { SagTikMenu, SagTikMaddesi } from "@/components/shared/sag-tik-menu";
import { aramaEslesir } from "@/lib/utils/isim";
import { evrakYazdir } from "@/lib/utils/evrak-yazdir";
import SozlesmeForm from "@/components/shared/sozlesme-form";
import SozlesmeAltForm from "@/components/shared/sozlesme-alt-form";
import SozlesmeOnIzleme from "@/components/shared/sozlesme-onizleme";
import SozlesmeAltOnIzleme, { ALT_MADDE_SAYISI } from "@/components/shared/sozlesme-alt-onizleme";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Plus, Printer, Eye, Pencil, Trash2, Truck, HardHat, KeyRound, Upload, FileCheck2 } from "lucide-react";
import toast from "react-hot-toast";

function formatTarih(d: string | null) {
  if (!d) return "—";
  const dt = new Date(d + (d.length === 10 ? "T00:00:00" : ""));
  return `${String(dt.getDate()).padStart(2, "0")}.${String(dt.getMonth() + 1).padStart(2, "0")}.${dt.getFullYear()}`;
}
/** Listedeki tutar. Kuruş yok — kira bedeli tam sayıdır. */
function tutar(n: number | null) {
  return n === null || n === undefined
    ? "—"
    : `${Math.trunc(n).toLocaleString("tr-TR", { maximumFractionDigits: 0 })} TL`;
}

/**
 * Listedeki "Makine" sütunu. Birden fazla kalem olabildiği için ilki yazılır,
 * kalanı "+N" ile sayılır — satır tek satırda kalsın.
 */
function kalemOzet(s: SozlesmeWithRelations): React.ReactNode {
  // TAŞERONLUK sözleşmesinde kiralanan bir şey yok; satırda işin adı anlamlı.
  if (s.tur === "alt_yuklenici") {
    const ad = s.is_adi ?? s.santiye?.is_adi ?? "";
    if (!ad) return "—";
    return <span className="line-clamp-2 max-w-[22rem] text-[12.5px] leading-4">{ad}</span>;
  }
  const k = s.kalemler ?? [];
  if (k.length === 0) return "—";
  const ilk = [k[0].plaka, k[0].cinsi ? `(${k[0].cinsi})` : null].filter(Boolean).join(" ") || "—";
  return (
    <span className="whitespace-nowrap">
      {ilk}
      {k.length > 1 && <span className="ml-1 text-gray-500">+{k.length - 1}</span>}
    </span>
  );
}

/** Kalemlerin aylık kira toplamı. Hiçbirinde tutar yoksa null — "0" yazmak yanıltırdı. */
/** Taşeronluk sözleşmesinde aylık kira yok; sütunda iş kalemi sayısı gösteriliyor. */
function bedelOzet(s: SozlesmeWithRelations): React.ReactNode {
  if (s.tur === "alt_yuklenici") {
    const n = (s.is_kalemleri ?? []).length;
    return <span className="text-[12.5px] text-gray-600">{n ? `${n} iş kalemi` : "—"}</span>;
  }
  return tutar(kiraToplami(s));
}

function kiraToplami(s: SozlesmeWithRelations): number | null {
  const dolu = (s.kalemler ?? []).map((k) => k.kira).filter((x): x is number => typeof x === "number");
  return dolu.length ? dolu.reduce((a, b) => a + b, 0) : null;
}

/**
 * İMZALI TARAMA HÜCRESİ — karşılıklı imzalanmış nüshanın taraması.
 *
 * Panelden basılan metin TASARI; geçerli olan ıslak imzalı nüsha. Tarama
 * listede kira bedelinin sağında duruyor (kullanıcı isteği): hangi sözleşmenin
 * imzalı nüshası geldi, bir bakışta görünsün.
 *
 * KOVA ÖZEL: dosya "sozlesmeler" kovasına iniyor, bağlantı dosyaUrl() ile
 * oturumlu geçitten geçiyor — kayıtlı adrese doğrudan gidilirse 400 döner.
 * Yükleme imzalı URL ile DOĞRUDAN Storage'a: taramalar 4 MB'ı aşabiliyor.
 */
function TaramaHucresi({ s, yetki, yukleyenAd, onDegisti }: {
  s: SozlesmeWithRelations;
  yetki: boolean;
  yukleyenAd: string | null;
  onDegisti: () => void;
}) {
  const [yukleniyor, setYukleniyor] = useState(false);
  const girdi = useRef<HTMLInputElement>(null);

  async function dosyaSecildi(f: File | null) {
    if (!f) return;
    setYukleniyor(true);
    try {
      // Dosya adı yoldan temizlenir: Türkçe harf/boşluk Storage yolunda sorun çıkarıyor.
      const guvenliAd = f.name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80);
      const url = await uploadDosyaImzali(f, "sozlesmeler", `${s.id}/${Date.now()}-${guvenliAd}`);
      await updateSozlesme(s.id, {
        imzali_url: url,
        imzali_ad: f.name,
        imzali_tarih: new Date().toISOString(),
        imzali_yukleyen: yukleyenAd,
      });
      toast.success("İmzalı tarama eklendi.");
      onDegisti();
    } catch (e) {
      // SESSİZ GEÇİLMEZ: yüklenmediği söylenmezse kullanıcı imzalı nüsha
      // panelde duruyor sanır (proje kuralı: sessiz hata yok).
      toast.error(`Tarama yüklenemedi: ${hataMetni(e)}`);
    } finally {
      setYukleniyor(false);
      // Aynı dosya tekrar seçilebilsin (değer kalırsa onChange tetiklenmez).
      if (girdi.current) girdi.current.value = "";
    }
  }

  const sec = () => girdi.current?.click();

  return (
    <div className="flex items-center justify-center gap-1">
      {yetki && (
        <input ref={girdi} type="file" className="hidden" accept="application/pdf,image/*"
          onChange={(e) => dosyaSecildi(e.target.files?.[0] ?? null)} />
      )}
      {yukleniyor ? (
        <span className="text-[12px] text-gray-500">yükleniyor…</span>
      ) : s.imzali_url ? (
        <>
          <a href={dosyaUrl(s.imzali_url)} target="_blank" rel="noopener noreferrer"
            title={`${s.imzali_ad ?? "Tarama"}${s.imzali_tarih ? ` — ${formatTarih(s.imzali_tarih)}` : ""}`}
            className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[12px] font-medium text-emerald-700 hover:bg-emerald-50">
            <FileCheck2 size={15} /> İmzalı
          </a>
          {yetki && (
            <button type="button" title="Taramayı değiştir" onClick={sec}
              className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700">
              <Upload size={13} />
            </button>
          )}
        </>
      ) : yetki ? (
        <button type="button" onClick={sec} title="İmzalı nüshanın taramasını yükle (PDF veya görsel)"
          className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[12px] text-gray-500 hover:bg-gray-100 hover:text-gray-800">
          <Upload size={14} /> Ekle
        </button>
      ) : (
        <span className="text-gray-400">—</span>
      )}
    </div>
  );
}

const TUR_ETIKET: Record<SozlesmeTuru, string> = {
  arac: "İş Makinesi / Araç",
  alt_yuklenici: "Alt Yüklenici",
};

export default function SozlesmePage() {
  const { kullanici, isYonetici, hasPermission, loading: authLoading } = useAuth();
  const gor = isYonetici || hasPermission("sozlesme", "goruntule");
  const yEkle = isYonetici || hasPermission("sozlesme", "ekle");
  const yDuzenle = isYonetici || hasPermission("sozlesme", "duzenle");
  const ySil = isYonetici || hasPermission("sozlesme", "sil");

  const [liste, setListe] = useState<SozlesmeWithRelations[]>([]);
  const [loading, setLoading] = useState(true);
  const [fArama, setFArama] = useOturumFiltresi("sozlesme:arama", "");

  // Yeni sözleşme: önce TÜR seçilir, sonra form açılır.
  const [turSecim, setTurSecim] = useState(false);
  // Araç sözleşmesinde tür seçtikten sonra ikinci adım: hangi taraftayız?
  // Pencere ADIM DEĞİŞTİRİRKEN ZIPLAMASIN diye iki adımın yerleşimi birebir
  // aynı (iki kart, aynı yükseklik) ve kaplayıcıda sabit yükseklik var.
  const [rolSecim, setRolSecim] = useState(false);
  const [bizimRol, setBizimRol] = useState<"kiralayan" | "kiraya_veren">("kiralayan");
  const [formTur, setFormTur] = useState<SozlesmeTuru | null>(null);
  const [duzenlenen, setDuzenlenen] = useState<SozlesmeWithRelations | undefined>();
  const [onizlenen, setOnizlenen] = useState<SozlesmeWithRelations | null>(null);
  /** SATIR İŞLEMLERİ TELEFONDA MENÜDEN — İşlem sütunu 768 px altında çizilmiyor,
   *  satıra basılı tutunca aynı işlemler menüden geliyor (28.12.2026, site geneli
   *  karar). Bilgisayarda düğmeler yerinde kaldığı için sağ tık BAĞLANMAZ.
   *  SIRA: görüntüleme → düzenleme → ötekiler, silme en sonda. */
  const [satirMenu, setSatirMenu] = useState<{ s: SozlesmeWithRelations; x: number; y: number } | null>(null);
  const uzunBasma = useUzunBasma();
  const [silDialog, setSilDialog] = useState<SozlesmeWithRelations | null>(null);
  const [silmeNedeni, setSilmeNedeni] = useState("");
  const [printRef, setPrintRef] = useState<SozlesmeWithRelations | null>(null);

  const yukle = useCallback(async () => {
    try { setListe(await getSozlesmeler()); }
    catch (e) { toast.error(`Sözleşmeler yüklenemedi: ${hataMetni(e)}`); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { yukle(); }, [yukle]);

  const filtrelenmis = liste.filter((s) =>
    !fArama.trim() || [
      s.sozlesme_no, s.karsi_unvan, s.konu, s.firma?.firma_adi, s.is_adi, s.ihale_kayit_no,
      ...(s.kalemler ?? []).flatMap((k) => [k.plaka, k.cinsi]),
    ].some((x) => x && aramaEslesir(x, fArama)));

  function yazdir(s: SozlesmeWithRelations) {
    // iOS Safari kullanıcı jestini koruması için senkron render
    flushSync(() => setPrintRef(s));
    // sayfaNumarasi: iPhone'da PDF'e numarayı biz basarız; yazıcı yolunda bunu
    // globals.css'teki @page sozlesme kuralı yapıyor (iki çıktı aynı görünsün).
    evrakYazdir(`${s.sozlesme_no ?? ""} Sozlesme`.trim(), { sayfaNumarasi: true })
      .finally(() => setTimeout(() => setPrintRef(null), 500));
  }

  async function sil() {
    if (!silDialog) return;
    if (!silmeNedeni.trim()) { toast.error("Silme nedeni zorunludur."); return; }
    try {
      await softDeleteSozlesme(silDialog.id, silmeNedeni.trim(), kullanici?.ad_soyad ?? null);
      toast.success("Sözleşme silindi.");
      setSilDialog(null); setSilmeNedeni(""); yukle();
    } catch (e) {
      toast.error(`Silinemedi: ${hataMetni(e)}`);
    }
  }

  if (authLoading) return <div className="py-16 text-center text-gray-500">Yükleniyor...</div>;
  if (!gor) return <div className="py-16 text-center text-gray-500">Bu sayfayı görüntüleme yetkiniz yok.</div>;

  return (
    <div>
      <div className="mb-4 flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
        <h1 className="text-2xl font-bold text-[#1E3A5F]">Sözleşmeler</h1>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <Input className="h-9 w-full sm:w-64" placeholder="Ara: no, firma, plaka, konu…"
            value={fArama} onChange={(e) => setFArama(e.target.value)} />
          {yEkle && (
            <Button onClick={() => setTurSecim(true)}>
              <Plus size={16} className="mr-1.5" /> Yeni Sözleşme
            </Button>
          )}
        </div>
      </div>

      <div className="rounded-xl border border-gray-200 bg-white">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Tarih</TableHead>
              <TableHead>No</TableHead>
              <TableHead>Tür</TableHead>
              <TableHead>Bizim Taraf</TableHead>
              <TableHead>Karşı Taraf</TableHead>
              <TableHead>Konu</TableHead>
              <TableHead className="text-right">Bedel / Kalem</TableHead>
              <TableHead className="text-center">İmzalı Tarama</TableHead>
              {/* Dar ekranda bu sütun YOK: işlemler satıra basılı tutunca menüden gelir. */}
              <TableHead className="hidden md:table-cell text-right">İşlem</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow><TableCell colSpan={9} className="py-10 text-center text-gray-500">Yükleniyor…</TableCell></TableRow>
            ) : filtrelenmis.length === 0 ? (
              <TableRow><TableCell colSpan={9} className="py-10 text-center text-gray-500">
                {liste.length === 0 ? "Henüz sözleşme yok. “Yeni Sözleşme” ile başlayın." : "Aramaya uyan sözleşme yok."}
              </TableCell></TableRow>
            ) : filtrelenmis.map((s) => (
              <TableRow
                key={s.id}
                {...uzunBasma((x, y) => setSatirMenu({ s, x, y }), {
                  secimKapali: true, sagTikYok: true,
                  atla: (hedef) => !!hedef?.closest("button, a, input"),
                })}
              >
                <TableCell className="whitespace-nowrap">{formatTarih(s.sozlesme_tarihi)}</TableCell>
                <TableCell>{s.sozlesme_no ?? "—"}</TableCell>
                <TableCell className="whitespace-nowrap text-sm text-gray-600">{TUR_ETIKET[s.tur]}</TableCell>
                <TableCell>{s.firma?.kisa_adi ?? s.firma?.firma_adi ?? "—"}</TableCell>
                <TableCell>{s.karsi_unvan}</TableCell>
                <TableCell className="text-[13px]">{kalemOzet(s)}</TableCell>
                <TableCell className="whitespace-nowrap text-right">{bedelOzet(s)}</TableCell>
                <TableCell className="whitespace-nowrap">
                  <TaramaHucresi s={s} yetki={yDuzenle} yukleyenAd={kullanici?.ad_soyad ?? null}
                    onDegisti={yukle} />
                </TableCell>
                <TableCell className="hidden md:table-cell">
                  <div className="flex items-center justify-end gap-1">
                    <button type="button" title="Ön izleme" onClick={() => setOnizlenen(s)}
                      className="rounded p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-800"><Eye size={15} /></button>
                    <button type="button" title="Yazdır" onClick={() => yazdir(s)}
                      className="rounded p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-800"><Printer size={15} /></button>
                    {yDuzenle && (
                      <button type="button" title="Düzenle" onClick={() => { setDuzenlenen(s); setFormTur(s.tur); }}
                        className="rounded p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-800"><Pencil size={15} /></button>
                    )}
                    {ySil && (
                      <button type="button" title="Sil" onClick={() => { setSilDialog(s); setSilmeNedeni(""); }}
                        className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600"><Trash2 size={15} /></button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {/* ——— TÜR SEÇİMİ ——— */}
      <Dialog open={turSecim} onOpenChange={(a) => { setTurSecim(a); if (!a) setRolSecim(false); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{rolSecim ? "Bu sözleşmede biz hangi taraftayız?" : "Hangi sözleşme?"}</DialogTitle>
          </DialogHeader>
          {/* Sabit yükseklik: iki adım arasında pencere zıplamasın. */}
          {/* Kart yüksekliği de SABİT: tür adları iki satıra sarıyor, rol adları bir
              satır — ölçülen en uzun kip 144 piksel. */}
          <div className="grid grid-cols-1 content-start gap-3 sm:grid-cols-2 [&>button]:min-h-[144px]">
            {rolSecim ? (
              <>
                <button type="button"
                  onClick={() => { setTurSecim(false); setRolSecim(false); setBizimRol("kiralayan"); setDuzenlenen(undefined); setFormTur("arac"); }}
                  className="flex flex-col items-center gap-2 rounded-xl border-2 border-gray-200 p-5 text-center transition-colors hover:border-[#1E3A5F] hover:bg-slate-50">
                  <Truck size={28} className="text-[#1E3A5F]" />
                  <span className="font-semibold text-gray-800">Biz kiralıyoruz</span>
                  <span className="text-[12px] leading-4 text-gray-500">KİRALAYAN biziz — aracı tutan taraf</span>
                </button>
                <button type="button"
                  onClick={() => { setTurSecim(false); setRolSecim(false); setBizimRol("kiraya_veren"); setDuzenlenen(undefined); setFormTur("arac"); }}
                  className="flex flex-col items-center gap-2 rounded-xl border-2 border-gray-200 p-5 text-center transition-colors hover:border-[#1E3A5F] hover:bg-slate-50">
                  <KeyRound size={28} className="text-[#1E3A5F]" />
                  <span className="font-semibold text-gray-800">Biz kiraya veriyoruz</span>
                  <span className="text-[12px] leading-4 text-gray-500">KİRAYA VEREN biziz — aracın sahibi</span>
                </button>
              </>
            ) : (
              <>
                <button type="button" onClick={() => setRolSecim(true)}
                  className="flex flex-col items-center gap-2 rounded-xl border-2 border-gray-200 p-5 text-center transition-colors hover:border-[#1E3A5F] hover:bg-slate-50">
                  <Truck size={28} className="text-[#1E3A5F]" />
                  <span className="font-semibold text-gray-800">İş Makinesi ve Araç Sözleşmesi</span>
                  <span className="text-[12px] leading-4 text-gray-500">Kira sözleşmesi — 9 madde</span>
                </button>
                <button type="button"
                  onClick={() => { setTurSecim(false); setDuzenlenen(undefined); setFormTur("alt_yuklenici"); }}
                  className="flex flex-col items-center gap-2 rounded-xl border-2 border-gray-200 p-5 text-center transition-colors hover:border-[#1E3A5F] hover:bg-slate-50">
                  <HardHat size={28} className="text-[#1E3A5F]" />
                  <span className="font-semibold text-gray-800">Alt Yüklenici Sözleşmesi</span>
                  <span className="text-[12px] leading-4 text-gray-500">{`Taşeronluk sözleşmesi — ${ALT_MADDE_SAYISI} madde`}</span>
                </button>
              </>
            )}
          </div>
          {/* Geri bağlantısının yeri İKİ ADIMDA DA ayrılıyor; yoksa ikinci adımda
              pencere 32 piksel uzuyordu (site kuralı: pencere seçimle zıplamaz). */}
          <div className="flex h-8 items-center">
            {rolSecim && (
              <button type="button" onClick={() => setRolSecim(false)}
                className="text-[12.5px] font-medium text-[#1E3A5F] hover:underline">
                ← Sözleşme türüne dön
              </button>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* ——— FORM ——— */}
      <Dialog open={formTur !== null} onOpenChange={(a) => { if (!a) { setFormTur(null); setDuzenlenen(undefined); } }}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              {duzenlenen ? "Sözleşmeyi Düzenle" : "Yeni Sözleşme"}
              {formTur ? ` — ${TUR_ETIKET[formTur]}` : ""}
            </DialogTitle>
          </DialogHeader>
          {formTur && (() => {
            // Her türün KENDİ formu var: alanların çoğu ortak değil (biri plaka ve
            // aylık kira soruyor, öteki iş kalemi tablosu ve hakediş şartları).
            const F = formTur === "alt_yuklenici" ? SozlesmeAltForm : SozlesmeForm;
            return (
              <F
                tur={formTur}
                bizimRol={bizimRol}
                sozlesme={duzenlenen}
                kullaniciId={kullanici?.id}
                kullaniciAd={kullanici?.ad_soyad}
                onKaydedildi={() => { setFormTur(null); setDuzenlenen(undefined); yukle(); }}
                onIptal={() => { setFormTur(null); setDuzenlenen(undefined); }}
              />
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* ——— ÖN İZLEME ——— */}
      <Dialog open={onizlenen !== null} onOpenChange={(a) => { if (!a) setOnizlenen(null); }}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader><DialogTitle>Sözleşme Ön İzleme</DialogTitle></DialogHeader>
          {onizlenen && (() => {
            const F = onizlenen.tur === "alt_yuklenici" ? SozlesmeAltForm : SozlesmeForm;
            return (
              <F tur={onizlenen.tur} sozlesme={onizlenen} onIzleme
                onKaydedildi={() => setOnizlenen(null)} onIptal={() => setOnizlenen(null)} />
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* ——— SİLME ——— */}
      {/* SATIR İŞLEM MENÜSÜ — telefonda basılı tutunca. İşlem sütunuyla aynı işler,
          aynı sırada: önce okuma, sonra düzenleme, en sonda silme. */}
      {satirMenu && (
        <SagTikMenu
          x={satirMenu.x} y={satirMenu.y} onKapat={() => setSatirMenu(null)}
          baslik={`${TUR_ETIKET[satirMenu.s.tur]} · ${satirMenu.s.karsi_unvan}`}
        >
          <SagTikMaddesi simge={<Eye size={15} className="shrink-0 text-emerald-600" />}
            onClick={() => { setOnizlenen(satirMenu.s); setSatirMenu(null); }}>
            Ön izleme
          </SagTikMaddesi>
          {yDuzenle && (
            <SagTikMaddesi simge={<Pencil size={15} className="shrink-0 text-blue-600" />}
              onClick={() => { setDuzenlenen(satirMenu.s); setFormTur(satirMenu.s.tur); setSatirMenu(null); }}>
              Düzenle
            </SagTikMaddesi>
          )}
          <SagTikMaddesi simge={<Printer size={15} className="shrink-0 text-slate-500" />}
            onClick={() => { yazdir(satirMenu.s); setSatirMenu(null); }}>
            Yazdır
          </SagTikMaddesi>
          {ySil && (
            <SagTikMaddesi tehlike simge={<Trash2 size={15} className="shrink-0" />}
              onClick={() => { setSilDialog(satirMenu.s); setSilmeNedeni(""); setSatirMenu(null); }}>
              Sil
            </SagTikMaddesi>
          )}
        </SagTikMenu>
      )}

      <Dialog open={silDialog !== null} onOpenChange={(a) => { if (!a) setSilDialog(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Sözleşmeyi Sil</DialogTitle></DialogHeader>
          <p className="text-sm text-gray-600">
            <strong>{silDialog?.karsi_unvan}</strong> sözleşmesi listeden kaldırılacak. Kayıt
            silinmez, geri alınabilir; kimin hangi gerekçeyle sildiği yazılı kalır.
          </p>
          <div>
            <Label className="mb-1 block text-[13px]">Silme nedeni *</Label>
            <Textarea rows={2} value={silmeNedeni} onChange={(e) => setSilmeNedeni(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSilDialog(null)}>Vazgeç</Button>
            <Button variant="destructive" onClick={sil}>Sil</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Yazdırma — body'nin doğrudan çocuğu olmalı (CSS body > .evrak-print-area). */}
      {printRef && typeof document !== "undefined" && createPortal(
        <div className="evrak-print-portal evrak-print-area">
          {/* Sayfa sayısı bileşenin kendisi ölçüyor — kapanış maddesine o yazıyor. */}
          {printRef.tur === "alt_yuklenici"
            ? <SozlesmeAltOnIzleme s={printRef} />
            : <SozlesmeOnIzleme s={printRef} />}
        </div>,
        document.body,
      )}
    </div>
  );
}
