// Araç formu bileşeni - Özmal ve kiralık araç ekleme/düzenleme
"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  createArac,
  updateArac,
  uploadRuhsat,
  getAracPoliceler,
  getAracPuantajSantiyeleri,
} from "@/lib/supabase/queries/araclar";
import { getFirmalar } from "@/lib/supabase/queries/firmalar";
import { getAraclar } from "@/lib/supabase/queries/araclar";
import { getSantiyeler } from "@/lib/supabase/queries/santiyeler";
import type { Arac, AracInsert, Firma, Santiye } from "@/lib/supabase/types";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { BakimElemanlariDuzenle } from "@/components/shared/bakim-elemanlari-duzenle";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Save, X, Upload, Download, FileCheck } from "lucide-react";
import { getDegerler, getTanimlamalar } from "@/lib/supabase/queries/tanimlamalar";
import type { Tanimlama } from "@/lib/supabase/types";
import { formatBaslik, formatPlaka, trAramaNormalize } from "@/lib/utils/isim";
import toast from "react-hot-toast";
import { toastSuresi } from "@/lib/utils/toast-sure";
import KayitGecmisi from "@/components/shared/kayit-gecmisi";
import { dosyaIndirUrl } from "@/lib/utils/dosya-url";
import { ruhsatDosyaAdi } from "@/lib/arac/ruhsat-dosya-adi";

/** Araç kartı sekmeleri — alanlar konuya göre ayrıldı (30.11.2026). */
type Sekme = "kunye" | "calisma" | "bakim" | "belge" | "gecmis";

type AracFormProps = {
  arac?: Arac;
  tip: "ozmal" | "kiralik";
  // Eğer verilirse: kayıt başarılı olunca yönlendirme yapmaz, callback çağırır
  onSuccess?: () => void;
  onCancel?: () => void;
};

const selectClass =
  "w-full h-9 rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/50 disabled:opacity-50";

// Türkçe duyarlı case-insensitive arama için normalize fonksiyonu
// "İkikat" == "ikikat" == "IKIKAT" == "ıkıkat" hepsi eşleşir.
// İ/I/ı/i tek karaktere indirilir + tüm diğer Türkçe harfler ASCII'ye çevrilir.
function normalizeArama(s: string): string {
  return trAramaNormalize(s);
}

/** YYYY-MM-DD → 23.01.2027 */
function formatTarih(d: string | null | undefined): string {
  if (!d) return "";
  const [y, a2, g] = d.slice(0, 10).split("-");
  return g && a2 && y ? `${g}.${a2}.${y}` : d;
}

export default function AracForm({ arac, tip, onSuccess, onCancel }: AracFormProps) {
  const isEdit = !!arac;
  const formTip = arac?.tip ?? tip;
  const router = useRouter();

  const [loading, setLoading] = useState(false);
  const [firmalar, setFirmalar] = useState<Firma[]>([]);
  const [kiralamaFirmalari, setKiralamaFirmalari] = useState<string[]>([]);
  const [santiyeler, setSantiyeler] = useState<Santiye[]>([]);
  const [ruhsatFile, setRuhsatFile] = useState<File | null>(null);
  const [aracCinsleri, setAracCinsleri] = useState<string[]>([]);
  // arac_cinsi tanımlamaları: deger → kisa_ad (km/saat) map'i
  const [cinsSayacMap, setCinsSayacMap] = useState<Map<string, string>>(new Map());
  const [hgsBankalari, setHgsBankalari] = useState<string[]>([]);
  const [yakitTipleri, setYakitTipleri] = useState<string[]>([]);
  const [sekme, setSekme] = useState<Sekme>("kunye");
  // Poliçe bitişleri YALNIZ GÖSTERİM için: Sigorta & Muayene ekranıyla aynı ölçü
  // (en güncel poliçe, yoksa karttaki tarih). Kart bu tarihleri YAZMAZ.
  const [policeBitis, setPoliceBitis] = useState<{ trafik: string | null; kasko: string | null }>({ trafik: null, kasko: null });
  // Aracın puantajda geçtiği şantiyeler (son 1 yıl) — yalnız gösterim.
  const [puantajSantiyeleri, setPuantajSantiyeleri] = useState<{ santiye_id: string; sonTarih: string; gun: number }[]>([]);

  // Kiralama firması autocomplete state'leri
  const [kiralamaOneriAcik, setKiralamaOneriAcik] = useState(false);
  const [kiralamaSeciliIndex, setKiralamaSeciliIndex] = useState(-1);

  const [formData, setFormData] = useState<AracInsert>({
    tip: formTip,
    durum: arac?.durum ?? "aktif",
    plaka: arac?.plaka ?? "",
    marka: arac?.marka ?? "",
    model: arac?.model ?? "",
    cinsi: arac?.cinsi ?? "",
    yili: arac?.yili ?? null,
    arac_degeri: arac?.arac_degeri ?? null,
    arac_degeri_updated_at: arac?.arac_degeri_updated_at ?? null,
    sayac_tipi: arac?.sayac_tipi ?? "km",
    guncel_gosterge: arac?.guncel_gosterge ?? null,
    depo_menzil: arac?.depo_menzil ?? null,
    // YENİ araçta null: kullanıcı açıkça seçsin. Düzenlemede kayıtlı değer gelir.
    periyodik_bakim: arac?.periyodik_bakim ?? null,
    bakim_araligi: arac?.bakim_araligi ?? null,
    bakim_araligi_gun: arac?.bakim_araligi_gun ?? null,
    bakim_elemanlari: arac?.bakim_elemanlari ?? [],
    gunluk_min_calisma: arac?.gunluk_min_calisma ?? null,
    santiye_id: arac?.santiye_id ?? null,
    firma_id: arac?.firma_id ?? null,
    hgs_saglayici: arac?.hgs_saglayici ?? null,
    motor_no: arac?.motor_no ?? "",
    sase_no: arac?.sase_no ?? "",
    yakit_tipi: arac?.yakit_tipi ?? null,
    son_muayene_tarihi: arac?.son_muayene_tarihi ?? null,
    trafik_sigorta_bitis: arac?.trafik_sigorta_bitis ?? null,
    kasko_bitis: arac?.kasko_bitis ?? null,
    muayene_bitis: arac?.muayene_bitis ?? null,
    tasit_karti_bitis: arac?.tasit_karti_bitis ?? null,
    ruhsat_url: arac?.ruhsat_url ?? null,
    ruhsat_seri_no: arac?.ruhsat_seri_no ?? "",
    kiralama_firmasi: arac?.kiralama_firmasi ?? "",
    kiralik_iletisim: arac?.kiralik_iletisim ?? "",
    // LASTİK ALANLARI BURADA YOK: yazlık/kışlık/dört mevsim yalnız
    // Ayarlar → Araç Lastikleri ekranından işaretleniyor. Kart bu kolonlara
    // hiç dokunmadığı için oradaki kayıt kartı kaydedince bozulmaz.
  });

  // BELGE TARİHLERİ (gösterim): trafik/kasko bitişi poliçeden okunur — Sigorta & Muayene
  // ekranı da aynı ölçüyü kullanıyor (en güncel poliçe, yoksa karttaki tarih). İki ekranda
  // iki farklı tarih görünmesin diye kart kendi başına hesap yapmıyor.
  useEffect(() => {
    if (!arac?.id) return;
    let iptal = false;
    (async () => {
      try {
        const liste = await getAracPoliceler(arac.id);
        if (iptal) return;
        const enGec = (tip: "trafik" | "kasko") => liste
          .filter((p) => p.police_tipi === tip && p.bitis_tarihi)
          .map((p) => p.bitis_tarihi as string)
          .sort()
          .pop() ?? null;
        setPoliceBitis({ trafik: enGec("trafik"), kasko: enGec("kasko") });
      } catch (e) {
        // Poliçe okunamadı: kartın kendi tarihleri gösterilir, uydurma yapılmaz.
        console.warn("Poliçe bitişleri okunamadı:", e);
      }
      try {
        const sant = await getAracPuantajSantiyeleri(arac.id);
        if (!iptal) setPuantajSantiyeleri(sant);
      } catch (e) {
        // Okunamazsa yalnız atanmış şantiye görünür; "hiç çalışmamış" denmez.
        console.warn("Aracın puantaj şantiyeleri okunamadı:", e);
      }
    })();
    return () => { iptal = true; };
  }, [arac?.id]);

  useEffect(() => {
    async function loadDropdowns() {
      try {
        const [firmaData, santiyeData, cinsler, cinsTanimData, hgsler, yakitlar, aracData] = await Promise.all([
          getFirmalar(),
          getSantiyeler(),
          getDegerler("arac_cinsi"),
          getTanimlamalar("arac_cinsi").catch(() => []),
          getDegerler("hgs_saglayici"),
          getDegerler("yakit_tipi"),
          getAraclar().catch(() => []),
        ]);
        setFirmalar(firmaData ?? []);
        // Mevcut araçlardan benzersiz kiralama firma isimlerini çek
        const kiraSet = new Set<string>();
        for (const a of (aracData ?? []) as { kiralama_firmasi?: string | null }[]) {
          if (a.kiralama_firmasi?.trim()) kiraSet.add(a.kiralama_firmasi.trim());
        }
        setKiralamaFirmalari(Array.from(kiraSet).sort((a, b) => a.localeCompare(b, "tr")));
        setSantiyeler(santiyeData ?? []);
        setAracCinsleri(cinsler);
        // cins → sayaç tipi map'i (kisa_ad'dan)
        const sMap = new Map<string, string>();
        for (const t of (cinsTanimData as Tanimlama[])) {
          if (t.kisa_ad) sMap.set(t.deger, t.kisa_ad);
        }
        setCinsSayacMap(sMap);
        setHgsBankalari(hgsler);
        setYakitTipleri(yakitlar);
      } catch { /* sessiz */ }
    }
    loadDropdowns();
  }, []);

  function handleChange(e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]:
        name === "yili" || name === "guncel_gosterge" || name === "depo_menzil" || name === "gunluk_min_calisma"
        || name === "bakim_araligi" || name === "bakim_araligi_gun"
          ? value ? parseInt(value) : null
          : value || null,
    }));
  }

  // Kiralık araçta belge alanı yok, yeni kayıtta geçmiş yok — sekme de görünmez.
  const sekmeler: { anahtar: Sekme; ad: string }[] = [
    { anahtar: "kunye", ad: "Künye" },
    { anahtar: "calisma", ad: "Çalışma" },
    { anahtar: "bakim", ad: "Bakım" },
    ...(formTip === "ozmal" ? [{ anahtar: "belge" as Sekme, ad: "Belgeler" }] : []),
    ...(isEdit ? [{ anahtar: "gecmis" as Sekme, ad: "Geçmiş" }] : []),
  ];

  /**
   * Eksik alan uyarısı SEKMEYİ DE AÇAR. Sekmeli formda "Plaka zorunludur" diyip
   * kullanıcıyı başka sekmede bırakmak, alanı aratır — uyarı nereye bakacağını söylesin.
   */
  function uyar(hedef: Sekme, mesaj: string) {
    setSekme(hedef);
    toast.error(mesaj);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    if (!formData.plaka?.trim()) {
      uyar("kunye", "Plaka zorunludur.");
      return;
    }
    if (formData.yakit_tipi?.toUpperCase() === "LPG") {
      uyar("kunye", "LPG tek başına yakıt tipi olamaz. Benzin+LPG olarak seçiniz.");
      return;
    }

    // ZORUNLU ALANLAR — eksik araç kartı sonradan aramada/raporda boşluk yaratıyor
    // (ör. sahibi girilmemiş araç, sahibine göre aramada bulunamıyordu).
    // Kiralama bilgileri yalnız KİRALIK araçlarda sorulur; özmal araçta bu alanlar yok.
    if (formTip === "kiralik") {
      if (!formData.kiralama_firmasi?.trim()) {
        uyar("kunye", "Kiralama firması zorunludur.");
        return;
      }
      if (!formData.kiralik_iletisim?.trim()) {
        uyar("kunye", "İletişim numarası zorunludur.");
        return;
      }
    }
    if (!formData.marka?.trim()) { uyar("kunye", "Marka zorunludur."); return; }
    if (!formData.model?.trim()) { uyar("kunye", "Model zorunludur."); return; }
    if (!formData.cinsi?.trim()) { uyar("kunye", "Cinsi zorunludur."); return; }
    if (formData.yili == null || String(formData.yili).trim() === "") {
      uyar("kunye", "Model yılı zorunludur.");
      return;
    }
    // GÜNCEL GÖSTERGE ARTIK BU FORMDA YOK (14.12.2026): sayaç değeri Araç Listesi'ndeki
    // gösterge hücresinden ya da yakıt/bakım/puantaj kaydından giriliyor ve "ne zaman
    // okundu" bilgisiyle birlikte saklanıyor. Burada tarihsiz yazılınca tahmin yanlış
    // tabana oturuyordu. Değer formData'da KALIYOR: kaydederken silinmesin.
    // Depo menzili SAYIDIR: 0 geçerli bir değer, o yüzden boşluk kontrolü null üzerinden
    // yapılır — "0 girilmiş" ile "hiç girilmemiş" karıştırılmamalı.
    if (formData.depo_menzil == null) {
      uyar("calisma", "1 depo ile gidebileceği KM zorunludur.");
      return;
    }

    // PERİYODİK BAKIM SEÇİMİ ZORUNLU. Boş geçilirse araç "gerekir" sayılıp bakım
    // listelerinde kalıyor ve kimse farkına varmıyordu; dorse/römork yıllarca
    // "bakım bilgisi yok" diye duruyor. Seçim açıkça yapılsın.
    if (formData.periyodik_bakim == null) {
      uyar("bakim", "Periyodik bakım gerekir mi, seçiniz.");
      return;
    }

    setLoading(true);

    let basarili = false;

    try {
      // Önce ruhsat dosyasını yükle (varsa)
      let ruhsatUrl = formData.ruhsat_url;
      if (ruhsatFile) {
        try {
          const uploadId = isEdit ? arac.id : crypto.randomUUID();
          ruhsatUrl = await uploadRuhsat(ruhsatFile, uploadId);
        } catch (uploadErr) {
          const msg = uploadErr instanceof Error ? uploadErr.message : String(uploadErr);
          console.error("RUHSAT YÜKLEME HATASI:", msg);
          toast.error(`Ruhsat yükleme hatası: ${msg}`, { duration: toastSuresi() });
        }
      }

      // GÖSTERGE DEĞİŞTİYSE OKUMA TARİHİ DE YAZILIR: tarihsiz kart değeri tahmini yanlış
      // tabana oturtur — tahmin, tarihli okumayı taban alıp Arvento'yu ondan SONRA ekliyor
      // (lib/arac/tahmini-gosterge). Formda girilen değer "şu an sayaçta bu yazıyor" demek.
      const gostergeDegisti = !isEdit || formData.guncel_gosterge !== (arac?.guncel_gosterge ?? null);
      const okuma = gostergeDegisti && formData.guncel_gosterge != null
        ? { son_okuma_deger: formData.guncel_gosterge, son_okuma_tarihi: new Date().toISOString() }
        : {};

      // ÖNERİLEN BAKIM ELEMANLARI: adı boş satır atılır (değeri olsa da neyin numarası
      // olduğu belli değil), kalanların başı sonu kırpılır. Boş satır kullanıcı "Eleman
      // Ekle"ye basıp vazgeçince kalıyor; kaydedilirse listede yer kaplar.
      const temizElemanlar = (formData.bakim_elemanlari ?? [])
        .map((x) => ({ ad: x.ad.trim(), deger: x.deger.trim() }))
        .filter((x) => x.ad !== "");

      // Format uygula: plaka BÜYÜK, marka/model/kiralama_firmasi title case
      const submitData = {
        ...formData,
        bakim_elemanlari: temizElemanlar,
        ...okuma,
        ruhsat_url: ruhsatUrl,
        // Boş kutu "" değil null yazılsın: "ruhsat seri/no girilmemiş" ile "boş metin"
        // aynı şey, iki ayrı değer tutmak sorguları yanıltıyor.
        ruhsat_seri_no: (formData.ruhsat_seri_no ?? "").trim() || null,
        plaka: formatPlaka(formData.plaka),
        marka: formData.marka ? formatBaslik(formData.marka) : formData.marka,
        model: formData.model ? formatBaslik(formData.model) : formData.model,
        kiralama_firmasi: formData.kiralama_firmasi ? formatBaslik(formData.kiralama_firmasi) : formData.kiralama_firmasi,
      };

      if (isEdit) {
        await updateArac(arac.id, submitData);
      } else {
        await createArac(submitData);
      }
      // Not: Geçmiş kayıtlar için ayrı bir bulk-işaretleme yapılmaz; dış-yakıt
      // tespiti yakıt listesinde menzile göre CANLI (görünüme bağlı) hesaplanır.

      basarili = true;
    } catch (saveErr) {
      // Supabase hataları Error değil düz nesnedir → message alanını oku ([object Object] olmasın).
      const msg = saveErr instanceof Error
        ? saveErr.message
        : (saveErr && typeof saveErr === "object" && "message" in saveErr)
          ? String((saveErr as { message?: unknown }).message ?? "")
          : String(saveErr);
      console.error("ARAÇ KAYDETME HATASI:", msg);
      toast.error(
        isEdit
          ? `Araç güncellenirken hata: ${msg}`
          : `Araç eklenirken hata: ${msg}`
      );
      setLoading(false);
    }

    if (basarili) {
      toast.success(isEdit ? "Araç başarıyla güncellendi." : "Araç başarıyla eklendi.");
      if (onSuccess) {
        onSuccess();
        setLoading(false);
      } else {
        window.location.href = "/dashboard/yonetim/araclar";
      }
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <Card>
        <CardContent className="pt-5">
          {/* SEKMELER — araç kartı tek sayfada 20 alana çıkmıştı, konu konu ayrıldı. */}
          <div role="tablist" aria-label="Araç kartı bölümleri" className="flex flex-wrap gap-1 border-b mb-4">
            {sekmeler.map((s) => (
              <button
                key={s.anahtar}
                type="button"
                role="tab"
                id={`sekme-${s.anahtar}`}
                aria-selected={sekme === s.anahtar}
                aria-controls={`panel-${s.anahtar}`}
                tabIndex={sekme === s.anahtar ? 0 : -1}
                onClick={() => setSekme(s.anahtar)}
                onKeyDown={(e) => {
                  // Ok tuşlarıyla sekme gezinme (klavyeyle doldurma alışkanlığı bozulmasın).
                  if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
                  e.preventDefault();
                  const i = sekmeler.findIndex((x) => x.anahtar === sekme);
                  const y = (i + (e.key === "ArrowRight" ? 1 : sekmeler.length - 1)) % sekmeler.length;
                  setSekme(sekmeler[y].anahtar);
                  document.getElementById(`sekme-${sekmeler[y].anahtar}`)?.focus();
                }}
                className={
                  "-mb-px rounded-t-lg border-b-2 px-3 py-2 text-sm transition-colors " +
                  (sekme === s.anahtar
                    ? "border-[#1E3A5F] font-semibold text-[#1E3A5F]"
                    : "border-transparent text-gray-500 hover:text-gray-800")
                }
              >
                {s.ad}
              </button>
            ))}
          </div>

          {/* PANELLER AYNI HÜCREDE ÜST ÜSTE: yükseklik en uzun panele göre sabit kalır,
              sekme değiştirince pencere zıplamaz (site geneli kural). Pasif panel
              görünmez olur — içindeki alanlar klavye sırasına da girmez. */}
          <div className="grid">
            <div
              role="tabpanel" id="panel-kunye" aria-labelledby="sekme-kunye"
              aria-hidden={sekme !== "kunye"}
              style={{ gridArea: "1 / 1" }}
              className={sekme === "kunye" ? "" : "invisible pointer-events-none"}
            >
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="plaka">
                    Plaka <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    id="plaka"
                    name="plaka"
                    placeholder="60 ADR 790"
                    value={formData.plaka}
                    onChange={(e) =>
                      setFormData((prev) => ({
                        ...prev,
                        plaka: e.target.value.toLocaleUpperCase("tr-TR"),
                      }))
                    }
                    onBlur={(e) => setFormData((p) => ({ ...p, plaka: formatPlaka(e.target.value) }))}
                    disabled={loading}
                    style={{ textTransform: "uppercase" }}
                  />
                </div>

                {formTip === "kiralik" && (
                  <>
                    <div className="space-y-2 relative">
                      <Label htmlFor="kiralama_firmasi">Kiralama Firması <span className="text-red-500">*</span></Label>
                      <Input
                        id="kiralama_firmasi"
                        name="kiralama_firmasi"
                        placeholder="Firma adını yazın... (örn: ikikat, kad)"
                        value={formData.kiralama_firmasi ?? ""}
                        onChange={(e) => {
                          handleChange(e);
                          setKiralamaOneriAcik(true);
                          setKiralamaSeciliIndex(-1);
                        }}
                        onFocus={() => setKiralamaOneriAcik(true)}
                        onBlur={(e) => {
                          // Dropdown tıklamasına fırsat ver
                          setTimeout(() => setKiralamaOneriAcik(false), 150);
                          setFormData((p) => ({ ...p, kiralama_firmasi: formatBaslik(e.target.value) }));
                        }}
                        onKeyDown={(e) => {
                          const q = normalizeArama(formData.kiralama_firmasi ?? "");
                          if (!q) return;
                          const firmaOneriler2 = firmalar.filter((f) =>
                            normalizeArama(f.firma_adi).includes(q) || (f.kisa_adi && normalizeArama(f.kisa_adi).includes(q))
                          ).map((f) => f.firma_adi);
                          const firmaAdlari2 = new Set(firmaOneriler2);
                          const kiraOneriler2 = kiralamaFirmalari.filter((k) => normalizeArama(k).includes(q) && !firmaAdlari2.has(k));
                          const tumOneriler2 = [...firmaOneriler2, ...kiraOneriler2].slice(0, 8);
                          if (tumOneriler2.length === 0) return;
                          if (e.key === "ArrowDown") {
                            e.preventDefault();
                            setKiralamaSeciliIndex((i) => Math.min(i + 1, tumOneriler2.length - 1));
                          } else if (e.key === "ArrowUp") {
                            e.preventDefault();
                            setKiralamaSeciliIndex((i) => Math.max(i - 1, 0));
                          } else if (e.key === "Enter" && kiralamaSeciliIndex >= 0) {
                            e.preventDefault();
                            const secili = tumOneriler2[kiralamaSeciliIndex];
                            setFormData((p) => ({ ...p, kiralama_firmasi: secili }));
                            setKiralamaOneriAcik(false);
                            setKiralamaSeciliIndex(-1);
                          } else if (e.key === "Escape") {
                            setKiralamaOneriAcik(false);
                          }
                        }}
                        disabled={loading}
                        autoComplete="off"
                      />
                      {/* Autocomplete öneri dropdown'u */}
                      {kiralamaOneriAcik && (formData.kiralama_firmasi ?? "").trim().length >= 1 && (() => {
                        const q = normalizeArama(formData.kiralama_firmasi ?? "");
                        // Firmalar tablosundan
                        const firmaOneriler = firmalar.filter((f) =>
                          normalizeArama(f.firma_adi).includes(q) || (f.kisa_adi && normalizeArama(f.kisa_adi).includes(q))
                        ).map((f) => f.firma_adi);
                        // Mevcut kiralama firmalarından (firmalar tablosunda olmayanlar)
                        const firmaAdlari = new Set(firmaOneriler);
                        const kiraOneriler = kiralamaFirmalari.filter((k) => normalizeArama(k).includes(q) && !firmaAdlari.has(k));
                        const tumOneriler = [...firmaOneriler, ...kiraOneriler].slice(0, 8);

                        if (tumOneriler.length === 0) return null;
                        if (tumOneriler.length === 1 && normalizeArama(tumOneriler[0]) === q) return null;

                        return (
                          <div className="absolute z-20 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-64 overflow-y-auto">
                            <div className="px-3 py-1.5 text-[10px] text-gray-400 uppercase font-semibold border-b bg-gray-50">
                              Firmalar
                            </div>
                            {tumOneriler.map((ad, idx) => {
                              const aktifMi = idx === kiralamaSeciliIndex;
                              return (
                                <button
                                  key={ad}
                                  type="button"
                                  onMouseDown={(e) => e.preventDefault()}
                                  onClick={() => {
                                    setFormData((p) => ({ ...p, kiralama_firmasi: ad }));
                                    setKiralamaOneriAcik(false);
                                    setKiralamaSeciliIndex(-1);
                                  }}
                                  onMouseEnter={() => setKiralamaSeciliIndex(idx)}
                                  className={`w-full text-left px-3 py-2 text-sm border-b last:border-b-0 transition-colors ${
                                    aktifMi ? "bg-blue-50" : "hover:bg-gray-50"
                                  }`}
                                >
                                  <div className="font-medium text-gray-800">{ad}</div>
                                </button>
                              );
                            })}
                            <div className="px-3 py-1.5 text-[9px] text-gray-400 bg-gray-50 border-t">
                              ↑↓ ile gez, Enter ile seç, ya da yeni firma adı yazmaya devam edin
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="kiralik_iletisim">İletişim Numarası <span className="text-red-500">*</span></Label>
                      <Input
                        id="kiralik_iletisim"
                        name="kiralik_iletisim"
                        placeholder="0(5xx) xxx xx xx"
                        value={formData.kiralik_iletisim ?? ""}
                        onChange={handleChange}
                        disabled={loading}
                      />
                    </div>
                  </>
                )}

                {formTip === "ozmal" && (
                  <div className="space-y-2">
                    <Label htmlFor="firma_id">Firma</Label>
                    <div className="flex items-center gap-2">
                      {formData.firma_id && (() => {
                        const f = firmalar.find((x) => x.id === formData.firma_id);
                        return f?.renk ? (
                          <span className="inline-block w-5 h-5 rounded-full border border-gray-300 flex-shrink-0" style={{ backgroundColor: f.renk }} title={`${f.firma_adi} rengi`} />
                        ) : null;
                      })()}
                      <select
                        id="firma_id"
                        name="firma_id"
                        value={formData.firma_id ?? ""}
                        onChange={handleChange}
                        disabled={loading}
                        className={selectClass + " flex-1"}
                      >
                        <option value="">Seçiniz</option>
                        {firmalar.map((f) => (
                          <option key={f.id} value={f.id}>{f.firma_adi}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="marka">Marka <span className="text-red-500">*</span></Label>
                  <Input
                    id="marka"
                    name="marka"
                    placeholder="Ford"
                    value={formData.marka ?? ""}
                    onChange={handleChange}
                    onBlur={(e) => setFormData((p) => ({ ...p, marka: formatBaslik(e.target.value) }))}
                    disabled={loading}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="model">Model <span className="text-red-500">*</span></Label>
                  <Input
                    id="model"
                    name="model"
                    placeholder="Transit"
                    value={formData.model ?? ""}
                    onChange={handleChange}
                    onBlur={(e) => setFormData((p) => ({ ...p, model: formatBaslik(e.target.value) }))}
                    disabled={loading}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="cinsi">Cinsi <span className="text-red-500">*</span></Label>
                  <select
                    id="cinsi"
                    name="cinsi"
                    value={formData.cinsi ?? ""}
                    onChange={(e) => {
                      const val = e.target.value || null;
                      const sayac = (val ? (cinsSayacMap.get(val) ?? "km") : formData.sayac_tipi) as "km" | "saat" | null;
                      setFormData((prev) => ({ ...prev, cinsi: val, sayac_tipi: sayac }));
                    }}
                    disabled={loading}
                    className={selectClass}
                  >
                    <option value="">Seçiniz</option>
                    {aracCinsleri.map((c) => (
                      <option key={c} value={c}>{c} ({cinsSayacMap.get(c) ?? "km"})</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="yili">Model Yılı <span className="text-red-500">*</span></Label>
                  <select
                    id="yili"
                    name="yili"
                    value={formData.yili ?? ""}
                    onChange={handleChange}
                    disabled={loading}
                    className={selectClass}
                  >
                    <option value="">Seçiniz</option>
                    {/* Model yılı: bu yıldan 1960'a kadar (eski iş makineleri için 1990 sınırı yetmiyordu) */}
                    {Array.from({ length: new Date().getFullYear() - 1959 }, (_, i) => new Date().getFullYear() - i).map((y) => (
                      <option key={y} value={y}>{y}</option>
                    ))}
                  </select>
                </div>

                {formTip === "ozmal" && (
                  <>
                <div className="space-y-2">
                  <Label htmlFor="motor_no">Motor No</Label>
                  <Input
                    id="motor_no"
                    name="motor_no"
                    placeholder="Motor numarası"
                    value={formData.motor_no ?? ""}
                    onChange={handleChange}
                    disabled={loading}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="sase_no">Şase No</Label>
                  <Input
                    id="sase_no"
                    name="sase_no"
                    placeholder="Şase numarası"
                    value={formData.sase_no ?? ""}
                    onChange={handleChange}
                    disabled={loading}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="yakit_tipi">Yakıt Tipi</Label>
                  <select
                    id="yakit_tipi"
                    name="yakit_tipi"
                    value={formData.yakit_tipi ?? ""}
                    onChange={handleChange}
                    disabled={loading}
                    className={selectClass}
                  >
                    <option value="">Seçiniz</option>
                    {yakitTipleri.filter((y) => y.toUpperCase() !== "LPG").map((y) => (
                      <option key={y} value={y}>{y}</option>
                    ))}
                  </select>
                </div>
                  </>
                )}

              </div>
            </div>

            <div
              role="tabpanel" id="panel-calisma" aria-labelledby="sekme-calisma"
              aria-hidden={sekme !== "calisma"}
              style={{ gridArea: "1 / 1" }}
              className={sekme === "calisma" ? "" : "invisible pointer-events-none"}
            >
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {/* Sayaç tipi araç cinsinden otomatik belirlenir — gizli alan */}
                <input type="hidden" name="sayac_tipi" value={formData.sayac_tipi ?? "km"} />


                <div className="space-y-2">
                  {/* ŞANTİYE BURADAN DEĞİŞTİRİLMEZ — düz bilgi.
                      Atama/çıkarma Puantaj > Araç ekranında yapılıyor (handleAta/handleCikar).
                      TEK ŞANTİYE YETMİYOR: atama tek değer tutuyor ama araç dönem dönem
                      birkaç şantiyede çalışıyor (60 AFA 401: Samsun Vezirköprü, Aydın
                      Nazilli, Tokat Zile). Asıl kayıt puantaj; son 1 yılda puantajı geçen
                      şantiyeler en yeniden eskiye sıralanır, atanmış olan işaretlenir.
                      Yer kaplamasın diye en çok 3 tanesi, kısaltılmış adla; tamamı ipucunda.
                      Değer formData'da KALIYOR: kaydederken silinmesin. */}
                  <Label>Çalıştığı Şantiye</Label>
                  <div className="flex min-h-9 flex-wrap items-center gap-1 rounded-lg border border-dashed border-input bg-gray-50 px-2 py-1.5">
                    {(() => {
                      const ad = (id: string) => santiyeler.find((x) => x.id === id)?.is_adi ?? "Bilinmeyen şantiye";
                      const atanan = formData.santiye_id ?? null;
                      const sira = [
                        ...(atanan ? [{ santiye_id: atanan, sonTarih: "", gun: 0, atanmis: true }] : []),
                        ...puantajSantiyeleri
                          .filter((x) => x.santiye_id !== atanan)
                          .map((x) => ({ ...x, atanmis: false })),
                      ];
                      if (sira.length === 0) return <span className="text-sm text-gray-400">Atanmamış</span>;
                      const gorunen = sira.slice(0, 3);
                      return (
                        <>
                          {gorunen.map((x) => (
                            <span
                              key={x.santiye_id}
                              title={ad(x.santiye_id)
                                + (x.atanmis ? " · Puantajda bu şantiyeye atanmış" : "")
                                + (x.sonTarih ? ` · son puantaj ${formatTarih(x.sonTarih)} · ${x.gun} gün` : "")}
                              className={
                                "inline-flex max-w-[180px] items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] "
                                + (x.atanmis
                                  ? "border-[#1E3A5F]/30 bg-[#1E3A5F]/10 text-[#1E3A5F]"
                                  : "border-gray-200 bg-white text-gray-600")
                              }
                            >
                              <span className="truncate">{ad(x.santiye_id)}</span>
                              {x.atanmis && <span className="shrink-0 text-[9px] font-semibold uppercase">atanmış</span>}
                            </span>
                          ))}
                          {sira.length > gorunen.length && (
                            <span
                              title={sira.slice(3).map((x) => ad(x.santiye_id)).join(" · ")}
                              className="text-[11px] text-gray-500"
                            >
                              +{sira.length - gorunen.length}
                            </span>
                          )}
                        </>
                      );
                    })()}
                  </div>
                  <p className="text-[10px] text-gray-400 leading-snug">
                    Puantaj &gt; Araç ekranından atanır; buradan değiştirilmez. Liste son 1 yılın
                    puantajından gelir, en son çalışılan başta.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="depo_menzil">
                    {formData.sayac_tipi === "saat"
                      ? "1 Depo ile Çalışabileceği Saat"
                      : "1 Depo ile Gidebileceği KM"} <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    id="depo_menzil"
                    name="depo_menzil"
                    type="text" inputMode="numeric"
                    placeholder={formData.sayac_tipi === "saat" ? "Örn: 10" : "Örn: 450"}
                    value={formData.depo_menzil ?? ""}
                    onChange={handleChange}
                    disabled={loading}
                  />
                  <p className="text-[10px] text-gray-400 leading-snug">
                    Yakıt verirken iki dolum arası fark bu değeri aşarsa &quot;dışarıdan yakıt alındı&quot; otomatik işaretlenir. Boş bırakılırsa otomatik kontrol yapılmaz.
                  </p>
                </div>

                {/* Günlük asgari çalışma — puantaj denetiminin eşiği (Yakıt Denetleme sekmesi). */}
                <div className="space-y-2">
                  <Label htmlFor="gunluk_min_calisma">
                    {formData.sayac_tipi === "saat"
                      ? "Tam Gün Sayılması İçin Asgari Saat"
                      : "Tam Gün Sayılması İçin Asgari KM"}
                  </Label>
                  <Input
                    id="gunluk_min_calisma"
                    name="gunluk_min_calisma"
                    type="text" inputMode="numeric"
                    placeholder={formData.sayac_tipi === "saat" ? "Varsayılan: 8" : "Varsayılan: 10"}
                    value={formData.gunluk_min_calisma ?? ""}
                    onChange={handleChange}
                    disabled={loading}
                  />
                  <p className="text-[10px] text-gray-400 leading-snug">
                    Puantaja &quot;tam gün çalıştı&quot; yazılabilmesi için aracın o gün yapması gereken en az iş.
                    Yakıt Denetleme sekmesindeki çalışma açığı hesabı bunu kullanır; yarım gün bunun
                    {formData.sayac_tipi === "saat" ? " öğleye kadarki vardiya" : " yarısı"} oranında sayılır.
                    Boş bırakılırsa varsayılan ({formData.sayac_tipi === "saat" ? "8 saat" : "10 km"}) geçerlidir.
                  </p>
                </div>

              </div>
            </div>

            <div
              role="tabpanel" id="panel-bakim" aria-labelledby="sekme-bakim"
              aria-hidden={sekme !== "bakim"}
              style={{ gridArea: "1 / 1" }}
              className={sekme === "bakim" ? "" : "invisible pointer-events-none"}
            >
              {/* GEREKİR / GEREKMEZ — seçim zorunlu, aşağısı buna bağlı.
                  Dorse ve römorkta periyodik bakım kavramı yok; bunlar listelerde
                  sürekli "bakım bilgisi yok" diye duruyordu. */}
              <div className="mb-4 rounded-md border border-slate-200 bg-slate-50 p-3">
                <Label className="mb-2 block">Periyodik Bakım <span className="text-red-500">*</span></Label>
                <div className="flex flex-wrap gap-2">
                  {([
                    { deger: true, ad: "Gerekir", ipucu: "Bakım aralığı ve önerilen elemanlar girilir" },
                    { deger: false, ad: "Gerekmez", ipucu: "Dorse, römork gibi — bakım listelerinde görünmez" },
                  ] as const).map((s2) => {
                    const secili = formData.periyodik_bakim === s2.deger;
                    return (
                      <button
                        key={String(s2.deger)}
                        type="button"
                        title={s2.ipucu}
                        aria-pressed={secili}
                        disabled={loading}
                        onClick={() => setFormData((prev) => ({ ...prev, periyodik_bakim: s2.deger }))}
                        className={
                          "rounded-md border px-4 py-1.5 text-sm font-medium transition-colors disabled:opacity-50 "
                          + (secili
                            ? (s2.deger ? "border-[#1E3A5F] bg-[#1E3A5F] text-white" : "border-slate-500 bg-slate-500 text-white")
                            : "border-slate-300 bg-white text-slate-600 hover:bg-slate-100")
                        }
                      >
                        {s2.ad}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 text-[10px] leading-snug text-gray-500">
                  {formData.periyodik_bakim === false
                    ? "Bu araç Araç Bakım > Araç Listesi ve Bakım Elemanları sayfalarında görünmeyecek. Tamirat ve yedek parça kaydı yine girilebilir."
                    : formData.periyodik_bakim === true
                      ? "Bakım aralığı ve önerilen elemanlar aşağıda girilir."
                      : "Seçim zorunlu. Gerekmez denilen araç bakım listelerine hiç girmez."}
                </p>
              </div>

              {/* GEREKMEZ seçiliyken aşağısı GİZLENİR: girilmeyecek bilgi sorulmasın.
                  Değerler formData'da kalır — yanlışlıkla "gerekmez" seçip geri
                  dönen kullanıcı girdiği aralığı kaybetmesin.

                  KALDIRILMIYOR, GÖRÜNMEZ YAPILIYOR (sekme panelleriyle aynı yöntem):
                  DOM'dan çıkarınca pencere 567 px'den 507 px'e düşüyor, kullanıcı
                  düğmeye her bastığında diyalog zıplıyordu. Site kuralı: pencere
                  yüksekliği en uzun kipe göre sabit kalır. */}
              <div
                aria-hidden={formData.periyodik_bakim === false}
                className={
                  "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
                  + (formData.periyodik_bakim === false ? " invisible pointer-events-none" : "")
                }
              >
                {/* PERİYODİK BAKIM ARALIĞI — bakım formundaki "sıradaki bakım" bundan hesaplanır.
                    Eskiden hedef sayı her kayıtta elle yazılıyordu, aralık kayıt kayıt oynuyordu
                    (aynı araçta 10.000 km ve 13.816 km; bir makinede 234 sa, ötekinde 295 sa). */}
                <div className="space-y-2">
                  <Label htmlFor="bakim_araligi">
                    {formData.sayac_tipi === "saat" ? "Bakım Aralığı (Saat)" : "Bakım Aralığı (KM)"}
                  </Label>
                  {/* BİNLİK AYRAÇLI: "15000" okunmuyor, "15.000" okunuyor. Değer sayı
                      olarak tutulur, yalnız gösterimde noktalanır; yazarken rakam dışı
                      her şey atıldığı için yapıştırılan "15.000 km" de doğru okunur. */}
                  <Input
                    id="bakim_araligi"
                    name="bakim_araligi"
                    type="text" inputMode="numeric"
                    placeholder={formData.sayac_tipi === "saat" ? "Örn: 250" : "Örn: 10.000"}
                    value={formData.bakim_araligi != null ? formData.bakim_araligi.toLocaleString("tr-TR") : ""}
                    onChange={(e) => {
                      const rakam = e.target.value.replace(/\D/g, "");
                      setFormData((prev) => ({ ...prev, bakim_araligi: rakam ? parseInt(rakam) : null }));
                    }}
                    disabled={loading}
                  />
                  <p className="text-[10px] text-gray-400 leading-snug">
                    Bakım kaydedilirken &quot;sıradaki bakım&quot; buna göre kendiliğinden yazılır:
                    o bakımda okunan {formData.sayac_tipi === "saat" ? "saat" : "km"} + bu aralık.
                    Gerekirse kayıtta elle değiştirilebilir. Boş bırakılırsa öneri yapılmaz.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="bakim_araligi_gun">Bakım Aralığı (Gün)</Label>
                  <Input
                    id="bakim_araligi_gun"
                    name="bakim_araligi_gun"
                    type="text" inputMode="numeric"
                    placeholder="Varsayılan: 365"
                    value={formData.bakim_araligi_gun ?? ""}
                    onChange={handleChange}
                    disabled={loading}
                  />
                  <p className="text-[10px] text-gray-400 leading-snug">
                    Sıradaki bakım tarihi = bakım tarihi + bu gün sayısı. Boş bırakılırsa 1 yıl sayılır.
                  </p>
                </div>

                {/* ÖNERİLEN BAKIM ELEMANLARI — buraya BakimElemanlariDuzenle giriyor. */}
                <div className="md:col-span-2 lg:col-span-3 mt-2 border-t pt-3">
                  <BakimElemanlariDuzenle
                    elemanlar={formData.bakim_elemanlari ?? []}
                    onChange={(liste) => setFormData((prev) => ({ ...prev, bakim_elemanlari: liste }))}
                    disabled={loading}
                  />
                </div>
              </div>
            </div>

            <div
              role="tabpanel" id="panel-belge" aria-labelledby="sekme-belge"
              aria-hidden={sekme !== "belge"}
              style={{ gridArea: "1 / 1" }}
              className={sekme === "belge" ? "" : "invisible pointer-events-none"}
            >
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="hgs_saglayici">HGS Sağlayıcı</Label>
                  <select
                    id="hgs_saglayici"
                    name="hgs_saglayici"
                    value={formData.hgs_saglayici ?? ""}
                    onChange={handleChange}
                    disabled={loading}
                    className={selectClass}
                  >
                    <option value="">Yok / Seçiniz</option>
                    {hgsBankalari.map((b) => (
                      <option key={b} value={b}>{b}</option>
                    ))}
                  </select>
                </div>

                {/* BELGE TARİHLERİ BURADAN DEĞİŞTİRİLMEZ — düz bilgi.
                    Karttaki eski "Son Muayene Tarihi" kutusunu 50 araçtan yalnız 1'inde
                    dolduran olmuş; gerçek takip BİTİŞ tarihleri üzerinden yürüyor ve
                    Kasko & Sigorta > Araç Listesi'nde tutuluyor. Trafik/kasko bitişi en
                    güncel poliçeden, yoksa karttaki tarihten okunur — o ekranla aynı ölçü.
                    son_muayene_tarihi alanı formData'da KALIYOR: dolu olan tek araçta
                    kaydedilirken silinmesin. */}
                <div className="space-y-2 md:col-span-2 lg:col-span-3">
                  <Label>Belge Tarihleri</Label>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg border border-dashed border-input bg-gray-50 px-3 py-2.5 sm:grid-cols-4">
                    {([
                      ["Trafik Sigorta Bitişi", policeBitis.trafik ?? arac?.trafik_sigorta_bitis ?? null],
                      ["Kasko Bitişi", policeBitis.kasko ?? arac?.kasko_bitis ?? null],
                      ["Muayene Bitişi", arac?.muayene_bitis ?? null],
                      ["Taşıt Kartı Bitişi", arac?.tasit_karti_bitis ?? null],
                    ] as [string, string | null][]).map(([etiket, tarih]) => (
                      <div key={etiket}>
                        <div className="text-[10px] uppercase tracking-wide text-gray-400">{etiket}</div>
                        <div className={`text-sm tabular-nums ${tarih ? "text-gray-800" : "text-gray-400"}`}>
                          {tarih ? formatTarih(tarih) : "—"}
                        </div>
                      </div>
                    ))}
                  </div>
                  <p className="text-[10px] text-gray-400 leading-snug">
                    Kasko &amp; Sigorta &gt; Araç Listesi&apos;nden girilir; buradan değiştirilmez.
                  </p>
                </div>

                {/* RUHSAT SERİ / NO: TÜVTÜRK randevu ekranı plakadan sonra bunu istiyor.
                    Bir kez yazılınca "Randevu Al" düğmesi plakayla birlikte panoya
                    kopyalıyor; her randevuda ruhsatı açıp okumaya gerek kalmıyor. */}
                <div className="space-y-2">
                  <Label>Ruhsat Seri / No</Label>
                  <Input
                    value={formData.ruhsat_seri_no ?? ""}
                    onChange={(e) => setFormData({ ...formData, ruhsat_seri_no: e.target.value.toLocaleUpperCase("tr-TR") })}
                    placeholder="Örn: AA 123456"
                  />
                  <p className="text-[10px] text-gray-400 leading-snug">
                    Ruhsatın üstündeki seri ve numara. Muayene randevusu alırken gerekiyor.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label>Ruhsat Fotokopisi (PDF)</Label>
                  {arac?.ruhsat_url && !ruhsatFile ? (
                    <div className="flex items-center gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 px-3 py-1.5 bg-green-50 border border-green-200 rounded-md">
                        <FileCheck size={16} className="text-green-600" />
                        <span className="text-sm text-green-700 font-medium">Ruhsat yüklü</span>
                      </div>
                      <a
                        href={dosyaIndirUrl(arac.ruhsat_url, ruhsatDosyaAdi(arac))}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1 px-3 py-1.5 bg-[#1E3A5F] text-white rounded-md hover:bg-[#2a4f7a] transition-colors text-sm"
                      >
                        <Download size={14} />
                        İndir
                      </a>
                      <label className="flex items-center gap-1 px-3 py-1.5 border border-gray-300 rounded-md cursor-pointer hover:bg-gray-50 transition-colors text-sm text-gray-600">
                        <Upload size={14} />
                        Değiştir
                        <input
                          type="file"
                          accept=".pdf"
                          className="hidden"
                          onChange={(e) => setRuhsatFile(e.target.files?.[0] ?? null)}
                          disabled={loading}
                        />
                      </label>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <label className="flex items-center gap-2 px-4 py-2 bg-[#1E3A5F] text-white rounded-md cursor-pointer hover:bg-[#2a4f7a] transition-colors text-sm">
                        <Upload size={16} />
                        {ruhsatFile ? ruhsatFile.name : "PDF Yükle"}
                        <input
                          type="file"
                          accept=".pdf"
                          className="hidden"
                          onChange={(e) => setRuhsatFile(e.target.files?.[0] ?? null)}
                          disabled={loading}
                        />
                      </label>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div
              role="tabpanel" id="panel-gecmis" aria-labelledby="sekme-gecmis"
              aria-hidden={sekme !== "gecmis"}
              style={{ gridArea: "1 / 1" }}
              className={sekme === "gecmis" ? "" : "invisible pointer-events-none"}
            >
              {/* Uzun geçmiş pencereyi büyütmesin: kendi içinde kayar. */}
              <div className="max-h-[320px] overflow-y-auto">
                <KayitGecmisi tablo="araclar" kayitId={arac?.id} olusturma={arac?.created_at} />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* KAYDET ŞERİDİ — kaydırınca kaybolmaz, hep altta durur.
          ZEMİN OPAK: yarı saydam bırakılırsa altından kayan yazılar düğmelerin içinden
          görünüyor (daha önce defalarca yaşandı).
          ŞERİDİN ALTINDA BOŞLUK KALMASIN: yapışkan öğe kendi kapsayıcısının (form) dışına
          taşamaz, negatif margin işe yaramaz. Bu formu açan pencerelerin alt dolgusu bu
          yüzden "pb-0" — yoksa o dolgu kadar şerit altında metin kayarken görünüyordu.
          Beyaz gölge (0 2rem 0 0 #fff) o boşluğu ayrıca boyar: yeni bir pencere "pb-0"
          koymayı unutsa da sızıntı olmaz. bkz. lib/utils/form-alt-serit.ts */}
      <div className="sticky bottom-0 z-20 mt-4 border-t bg-white pb-3 pt-3 shadow-[0_2rem_0_0_#fff]">
        <div className="flex items-center justify-end gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={(e) => { e.preventDefault(); e.stopPropagation(); onCancel ? onCancel() : router.push("/dashboard/yonetim/araclar"); }}
            disabled={loading}
          >
            <X size={16} className="mr-1" />
            İptal
          </Button>
          <Button
            type="submit"
            className="bg-[#F97316] hover:bg-[#ea580c] text-white"
            disabled={loading}
          >
            <Save size={16} className="mr-1" />
            {loading ? "Kaydediliyor..." : "Kaydet"}
          </Button>
        </div>
      </div>
    </form>
  );
}
