// SÖZLEŞME TARAF PENCERELERİ ve ORTAK FORM PARÇALARI.
//
// İki sözleşme türü de (araç kiralama / taşeronluk) aynı iki tarafı seçiyor:
// bizim firmamız (public.firmalar) ve karşı taraf (public.sozlesme_taraflar).
// Firma ekleme, eksik bilgi kapısı ve küçük yerleşim parçaları burada ortak
// tutuluyor; iki formda iki kopya olsaydı biri düzeltilip öteki unutulurdu.
//
// TARAFLARIN ZORUNLU ALANLARI TÜRE GÖRE DEĞİŞİR, bilerek: araç sözleşmesinin
// taraf bloğunda telefon/e-posta geçmiyor, taşeronluk sözleşmesinde geçiyor ve
// MADDE 06'ya göre tebligat adresi sayılıyor. Zorunlu küme çağıran formdan gelir.
"use client";

import { useEffect, useState } from "react";
import { createSozlesmeTaraf, updateSozlesmeTaraf, hataMetni } from "@/lib/supabase/queries/sozlesmeler";
import { createFirma, updateFirma } from "@/lib/supabase/queries/firmalar";
import type { Firma, SozlesmeTaraf } from "@/lib/supabase/types";
import { vdBuyuk } from "@/components/shared/sozlesme-onizleme";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { AlertTriangle, ChevronDown } from "lucide-react";
import toast from "react-hot-toast";

/** Belgeye basılabilen taraf bilgileri. Hangisinin zorunlu olduğu türe göre. */
export type TarafAlan = "vergi_no" | "vergi_dairesi" | "adres" | "telefon" | "eposta";

export const TARAF_ALANLAR: Record<TarafAlan, { etiket: string; yer: string }> = {
  vergi_no: { etiket: "Vergi No", yer: "taraflar bölümünde VKN satırı" },
  vergi_dairesi: { etiket: "Vergi Dairesi", yer: "taraflar bölümünde VKN'nin yanında" },
  adres: { etiket: "Adres", yer: "taraflar bölümü + tebligat adresi" },
  telefon: { etiket: "Telefon", yer: "MADDE 01, “Tel:” satırı" },
  eposta: { etiket: "E-Posta", yer: "MADDE 01, “E-Mail:” satırı" },
};

/** ARAÇ KİRALAMA: belgede yalnız unvan, VKN-V.D. ve adres geçiyor. */
export const ARAC_ZORUNLU: TarafAlan[] = ["vergi_no", "vergi_dairesi", "adres"];
/** TAŞERONLUK: telefon ve e-posta da basılıyor, tebligat oraya yapılıyor. */
export const TASERON_ZORUNLU: TarafAlan[] = ["vergi_no", "vergi_dairesi", "adres", "telefon", "eposta"];

export type TarafBilgi = {
  vergi_no?: string | null; vergi_dairesi?: string | null; adres?: string | null;
  telefon?: string | null; eposta?: string | null;
};

/** Dolu olmayan zorunlu alanlar. Kayıt yoksa boş döner (seçim denetimi ayrı). */
export function eksikAlanlar(v: TarafBilgi | null | undefined, zorunlu: TarafAlan[]): TarafAlan[] {
  if (!v) return [];
  return zorunlu.filter((a) => !(v[a] ?? "").trim());
}

/**
 * SON KONTROL ŞERİDİ — kaydetmeden önce belgenin üstünde durur.
 *
 * İki sözleşme formu da aynı cümleyi gösteriyor: metin tek yerde dursun ki
 * biri değişince öteki eskimesin.
 */
export function SonKontrolUyarisi({ dugme }: { dugme: string }) {
  return (
    <div className="flex items-start gap-2.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-3">
      <AlertTriangle size={17} className="mt-0.5 shrink-0 text-amber-600" />
      <div className="text-[13px] leading-5 text-amber-900">
        {`Sözleşme henüz kaydedilmedi. Belgeyi baştan sona okuyun ve maddeleri kontrol edin: bilgiler doğru mu, eksik ya da fazla madde var mı? Yanlış varsa “Düzeltmeye Dön” ile forma geçin; kayıt ancak “${dugme}” dediğinizde yapılır.`}
      </div>
    </div>
  );
}

/**
 * EKSİK TARAF BİLGİSİ PENCERESİ — sözleşme kaydedilmeden önce doldurulur.
 *
 * Eksikler FİRMA/DEFTER KAYDINA yazılıyor, sözleşmeye değil: aynı firma bir daha
 * seçildiğinde bilgiler kendiliğinden gelsin. Kaydedilince pencere kapanır ve
 * sözleşme kaydı aynı akışta devam eder.
 *
 * Kapatılabilir ama sözleşmeyi kaydetmez: bilgi şimdi bulunamıyorsa kullanıcı
 * forma dönüp çalışmasını sürdürebilsin — kayıt yine eksikken yapılamaz.
 */
export function EksikBilgiDialog({
  acik, firma, taraf, firmaEksik, tarafEksik, firmaEtiket, tarafEtiket, sonKontrol, onKapat, onTamam,
}: {
  acik: boolean;
  firma: Firma | null;
  taraf: SozlesmeTaraf | null;
  firmaEksik: TarafAlan[];
  tarafEksik: TarafAlan[];
  /** Belgedeki taraf adı: "Kiralayan" / "İşveren". */
  firmaEtiket: string;
  /** "Kiraya veren" / "Taşeron". */
  tarafEtiket: string;
  /** Formda kaydetmeden önce SON KONTROL ekranı varsa: metin "kaydedilir" demesin. */
  sonKontrol?: boolean;
  onKapat: () => void;
  onTamam: (guncelTaraf: SozlesmeTaraf | null) => void | Promise<void>;
}) {
  const [fYama, setFYama] = useState<Partial<Record<TarafAlan, string>>>({});
  const [tYama, setTYama] = useState<Partial<Record<TarafAlan, string>>>({});
  const [kaydediliyor, setKaydediliyor] = useState(false);

  useEffect(() => { if (acik) { setFYama({}); setTYama({}); } }, [acik]);

  /** Vergi dairesi BÜYÜK HARF kaydedilir (panel geneli kural). */
  function temizle(alan: TarafAlan, v: string | undefined): string | null {
    const t = (v ?? "").trim();
    if (!t) return null;
    return alan === "vergi_dairesi" ? vdBuyuk(t) : t;
  }

  async function kaydet() {
    const eksikKalan = [
      ...firmaEksik.filter((a) => !(fYama[a] ?? "").trim()),
      ...tarafEksik.filter((a) => !(tYama[a] ?? "").trim()),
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
        const yama: Record<string, string | null> = {};
        tarafEksik.forEach((a) => { yama[a] = temizle(a, tYama[a]); });
        await updateSozlesmeTaraf(taraf.id, yama as Partial<SozlesmeTaraf>);
        guncel = { ...taraf, ...(yama as Partial<SozlesmeTaraf>) };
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
    deger: Partial<Record<TarafAlan, string>>, yaz: (a: TarafAlan, v: string) => void,
  ) => (
    <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3">
      <div className="mb-0.5 text-[12px] font-semibold uppercase tracking-wide text-amber-800">{baslik}</div>
      <div className="mb-2 text-[13px] font-medium text-gray-800">{ad}</div>
      <div className="space-y-2">
        {alanlar.map((a) => (
          <div key={a}>
            <Label className="mb-1 block text-[12px]">
              {TARAF_ALANLAR[a].etiket} * <span className="font-normal text-gray-500">— {TARAF_ALANLAR[a].yer}</span>
            </Label>
            {a === "adres" ? (
              <Textarea rows={2} className="bg-white" value={deger[a] ?? ""} onChange={(e) => yaz(a, e.target.value)} />
            ) : (
              <Input className="bg-white" value={deger[a] ?? ""} onChange={(e) => yaz(a, e.target.value)}
                placeholder={a === "vergi_dairesi" ? "MAMAK V.D." : a === "telefon" ? "0312 000 00 00" : ""} />
            )}
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <Dialog open={acik} onOpenChange={(a) => { if (!a) onKapat(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Eksik Firma Bilgileri</DialogTitle></DialogHeader>
        <p className="text-[13px] leading-5 text-gray-600">
          {`Aşağıdaki bilgiler sözleşme metninde basılıyor; eksik olduğu için sözleşme
          kaydedilmedi. Doldurup kaydedin — bilgiler firma kaydına işlenir, ${sonKontrol
            ? "ardından sözleşme son kontrol için önünüze gelir."
            : "sözleşme hemen ardından kaydedilir."}`}
        </p>
        <div className="max-h-[55vh] space-y-3 overflow-y-auto">
          {firma && firmaEksik.length > 0 &&
            grup(firmaEtiket, firma.firma_adi, firmaEksik, fYama,
              (a, v) => setFYama((p) => ({ ...p, [a]: v })))}
          {taraf && tarafEksik.length > 0 &&
            grup(tarafEtiket, taraf.unvan, tarafEksik, tYama,
              (a, v) => setTYama((p) => ({ ...p, [a]: v })))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onKapat} disabled={kaydediliyor}>Vazgeç</Button>
          <Button onClick={kaydet} disabled={kaydediliyor}>
            {kaydediliyor ? "Kaydediliyor…" : sonKontrol ? "Kaydet ve Son Kontrole Geç" : "Kaydet ve Sözleşmeyi Kaydet"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * BİZİM tarafımıza yeni firma — public.firmalar'a yazar.
 *
 * Burası KENDİ firmalarımızın tablosu: eklenen kayıt panelin her yerindeki firma
 * listelerinde (yazışmalar, araçlar, şantiye, bordro) görünür. Bu yüzden pencere
 * yalnız sözleşmenin ihtiyacı olan alanları alıyor; antet, kaşe, logo ve SMTP
 * ayarları Yönetim > Firmalar'dan yapılır ve burada boş bırakılır.
 *
 * KISA AD ZORUNLU: sözleşme numarası ondan türüyor (KAT-1). Boş geçilirse numara
 * firma adının ilk kelimesine düşer ve iki firma aynı ön eki paylaşabilirdi.
 */
export function FirmaEkleDialog({ acik, etiket, mevcutAdlar, onKapat, onEklendi }: {
  acik: boolean;
  /** Pencere başlığındaki taraf adı: "Kiralayan" / "İşveren". */
  etiket: string;
  mevcutAdlar: string[];
  onKapat: () => void;
  onEklendi: (f: Firma) => void;
}) {
  const [ad, setAd] = useState("");
  const [kisaAd, setKisaAd] = useState("");
  const [adres, setAdres] = useState("");
  const [vkn, setVkn] = useState("");
  const [vd, setVd] = useState("");
  const [il, setIl] = useState("");
  const [tel, setTel] = useState("");
  const [faks, setFaks] = useState("");
  const [eposta, setEposta] = useState("");
  const [kaydediliyor, setKaydediliyor] = useState(false);

  useEffect(() => {
    if (acik) {
      setAd(""); setKisaAd(""); setAdres(""); setVkn(""); setVd("");
      setIl(""); setTel(""); setFaks(""); setEposta("");
    }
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
        faks: faks.trim() || null,
        eposta: eposta.trim() || null,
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
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>{`Yeni Firma (${etiket})`}</DialogTitle></DialogHeader>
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
            <div>
              <Label className="mb-1 block text-[13px]">Faks</Label>
              <Input value={faks} onChange={(e) => setFaks(e.target.value)} placeholder="0356 000 00 00" />
            </div>
            <div>
              <Label className="mb-1 block text-[13px]">E-Posta</Label>
              <Input value={eposta} onChange={(e) => setEposta(e.target.value)} placeholder="info@firma.com.tr" />
            </div>
          </div>
          <p className="rounded-md bg-slate-50 px-2.5 py-2 text-[11.5px] leading-4 text-gray-600">
            Bu firma panelin diğer ekranlarında da görünür. Antet, kaşe, logo ve mail
            ayarları <span className="font-medium">Yönetim &gt; Firmalar</span>&apos;dan yapılır.
            Telefon, faks ve e-posta araç kiralama sözleşmesine basılmaz; taşeronluk
            sözleşmesinde MADDE 01’de basılır.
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
export function TarafEkleDialog({ acik, etiket, onKapat, onEklendi }: {
  acik: boolean;
  /** Pencere başlığındaki taraf adı: "Kiraya Veren" / "Taşeron". */
  etiket: string;
  onKapat: () => void;
  onEklendi: (t: SozlesmeTaraf) => void;
}) {
  const [unvan, setUnvan] = useState("");
  const [adres, setAdres] = useState("");
  const [vkn, setVkn] = useState("");
  const [vd, setVd] = useState("");
  const [tel, setTel] = useState("");
  const [eposta, setEposta] = useState("");
  const [kaydediliyor, setKaydediliyor] = useState(false);

  useEffect(() => {
    if (acik) { setUnvan(""); setAdres(""); setVkn(""); setVd(""); setTel(""); setEposta(""); }
  }, [acik]);

  async function kaydet() {
    if (!unvan.trim()) { toast.error("Firma unvanı zorunludur."); return; }
    setKaydediliyor(true);
    try {
      const t = await createSozlesmeTaraf({
        unvan: unvan.trim(), adres: adres.trim() || null,
        vergi_no: vkn.trim() || null, vergi_dairesi: vdBuyuk(vd.trim()) || null,
        telefon: tel.trim() || null, eposta: eposta.trim() || null,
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
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>{`Yeni Firma (${etiket})`}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div>
            <Label className="mb-1 block text-[13px]">Firma Unvanı *</Label>
            <Input value={unvan} onChange={(e) => setUnvan(e.target.value)} />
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
              <Input value={vd} onChange={(e) => setVd(vdBuyuk(e.target.value))} placeholder="MAMAK V.D." />
            </div>
            <div>
              <Label className="mb-1 block text-[13px]">Telefon</Label>
              <Input value={tel} onChange={(e) => setTel(e.target.value)} placeholder="0312 000 00 00" />
            </div>
            <div>
              <Label className="mb-1 block text-[13px]">E-Posta</Label>
              <Input value={eposta} onChange={(e) => setEposta(e.target.value)} placeholder="firma@firma.com" />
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

// ——— Ortak yerleşim parçaları ———

export function Bolum({ baslik, eylem, duz, katlanir, acik, degis, ozet, children }: {
  /** Başlığın sağına düğme koymak için (ör. "araya madde ekle"). */
  baslik: string; eylem?: React.ReactNode; children: React.ReactNode;
  /** İçerik iki sütunlu ızgaraya girmesin (kendi düzeni olan kartlar için). */
  duz?: boolean;
  /** Başlık tıklanabilir olsun, gövde ok ile açılıp kapansın. */
  katlanir?: boolean;
  /** Katlanır kartın açık olup olmadığı — durum DIŞARIDA tutulur, çünkü
      kaydet denetimi eksik alanın kartını kendiliğinden açabilmeli. */
  acik?: boolean;
  degis?: () => void;
  /** Kart KAPALIYKEN DE görünen alanlar. Her sözleşmede doldurulan bir iki
      alan maddenin kalanı için ok açmayı gerektirmesin diye. */
  ozet?: React.ReactNode;
}) {
  const sar = (x: React.ReactNode) =>
    duz ? x : <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{x}</div>;
  if (!katlanir) {
    return (
      <div className="rounded-lg border border-gray-200 p-3.5">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-gray-800">{baslik}</h3>
          {eylem}
        </div>
        {ozet && sar(ozet)}
        <div className={ozet ? "mt-3" : undefined}>{sar(children)}</div>
      </div>
    );
  }
  return (
    <div className="rounded-lg border border-gray-200 p-3.5">
      <div className={`flex flex-wrap items-center justify-between gap-2 ${acik || ozet ? "mb-2.5" : ""}`}>
        <button type="button" onClick={degis} aria-expanded={acik}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
          <ChevronDown size={15}
            className={`shrink-0 text-gray-400 transition-transform ${acik ? "rotate-180" : ""}`} />
          <h3 className="text-sm font-semibold text-gray-800">{baslik}</h3>
        </button>
        {acik && eylem}
      </div>
      {ozet && sar(ozet)}
      {acik && <div className={ozet ? "mt-3" : undefined}>{sar(children)}</div>}
    </div>
  );
}

export function Alan({ etiket, ipucu, genis, children }: {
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
export function Eksik({ children }: { children: React.ReactNode }) {
  return <span className="text-amber-600">{children}</span>;
}

/** İki formda da kullanılan açılır liste biçimi. */
export const selectClass =
  "h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/50";
