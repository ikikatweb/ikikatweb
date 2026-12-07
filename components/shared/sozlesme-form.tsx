// SÖZLEŞME FORMU — değişken bilgiler girilir, metin otomatik yazılır.
//
// Alanların hepsi örnek belgeden çıkarıldı ("06 FIP 699 Sözleşme iş makinesi ve
// araç sözleşmesi.pdf"). Belgede DEĞİŞKEN olan ne varsa burada bir alan var;
// sabit maddelerin (08 fesih, 07-b tebligat) metni kalıpta duruyor, girilmiyor.
"use client";

import { useEffect, useMemo, useState } from "react";
import { createSozlesme, updateSozlesme } from "@/lib/supabase/queries/sozlesmeler";
import { getFirmalar } from "@/lib/supabase/queries/firmalar";
import type { Firma, SozlesmeTuru, SozlesmeWithRelations } from "@/lib/supabase/types";
import OnizlemeSayfa from "@/components/shared/onizleme-sayfa";
import SozlesmeOnIzleme from "@/components/shared/sozlesme-onizleme";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ALT_SERIT_DOLGU_KAPAT } from "@/lib/utils/form-alt-serit";
import { yerelBugun } from "@/lib/utils/tarih";
import { Plus, Trash2, ChevronUp, ChevronDown } from "lucide-react";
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
  const [loading, setLoading] = useState(false);
  // Yazarken belgenin hâli görünsün — kaydetmeden. Sözleşme uzun ve hemen hepsi
  // değişken; "kaydet, bak, düzelt" döngüsü her denemede bir kayıt bırakırdı.
  const [gorunum, setGorunum] = useState<"form" | "onizleme">("form");

  const [sozlesmeNo, setSozlesmeNo] = useState(sozlesme?.sozlesme_no ?? "");
  const [tarih, setTarih] = useState(sozlesme?.sozlesme_tarihi ?? yerelBugun());
  const [firmaId, setFirmaId] = useState(sozlesme?.firma_id ?? "");
  const [vergiDairesi, setVergiDairesi] = useState(sozlesme?.kiralayan_vergi_dairesi ?? "");
  const [karsiUnvan, setKarsiUnvan] = useState(sozlesme?.karsi_unvan ?? "");
  const [karsiAdres, setKarsiAdres] = useState(sozlesme?.karsi_adres ?? "");
  const [karsiVkn, setKarsiVkn] = useState(sozlesme?.karsi_vkn ?? "");
  const [konu, setKonu] = useState(sozlesme?.konu ?? "Araç Kiralama");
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
  const [sayfaSayisi, setSayfaSayisi] = useState(String(sozlesme?.sayfa_sayisi ?? 2));
  const [notlar, setNotlar] = useState(sozlesme?.notlar ?? "");

  useEffect(() => {
    // Firma listesi okunamazsa SESSİZ KALINMAZ: KİRALAYAN bloğu boş basılmış
    // bir sözleşme, hatası fark edilmeden imzaya gidebilir.
    getFirmalar()
      .then((f) => setFirmalar(f ?? []))
      .catch(() => toast.error("Firma listesi yüklenemedi — kiralayan firma seçilemez."));
  }, []);

  const secinenFirma = useMemo(
    () => firmalar.find((f) => f.id === firmaId) ?? null,
    [firmalar, firmaId],
  );

  /** Ön izlemeye verilen taslak — kaydedilmemiş hali canlı gösterir. */
  const taslak = useMemo(() => ({
    id: sozlesme?.id ?? "taslak",
    tur,
    sozlesme_no: sozlesmeNo || null,
    sozlesme_tarihi: tarih,
    firma_id: firmaId || null,
    kiralayan_vergi_dairesi: vergiDairesi || null,
    karsi_unvan: karsiUnvan,
    karsi_adres: karsiAdres || null,
    karsi_vkn: karsiVkn || null,
    santiye_id: null,
    konu,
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
    sayfa_sayisi: Number(sayfaSayisi) || 2,
    notlar: notlar || null,
    olusturan_id: null, olusturan_ad: null,
    silindi: false, silme_nedeni: null, silen_ad: null, silinme_tarihi: null,
    created_at: "", updated_at: "",
    firma: secinenFirma ? {
      id: secinenFirma.id, firma_adi: secinenFirma.firma_adi, kisa_adi: secinenFirma.kisa_adi,
      vergi_no: secinenFirma.vergi_no, adres: secinenFirma.adres,
      antet_url: secinenFirma.antet_url, kase_url: secinenFirma.kase_url,
    } : null,
    santiye: null,
  }) as SozlesmeWithRelations, [
    sozlesme?.id, tur, sozlesmeNo, tarih, firmaId, vergiDairesi, karsiUnvan, karsiAdres, karsiVkn,
    konu, kiraGun, faturaZamani, odemeGun, aylikKira, kdvFatura, kdvOdeme, plaka, makineCinsi,
    sartlar, yetkiliIl, sayfaSayisi, notlar, secinenFirma,
  ]);

  function sartEkle() { setSartlar((p) => [...p, ""]); }
  function sartSil(i: number) { setSartlar((p) => p.filter((_, x) => x !== i)); }
  function sartYaz(i: number, v: string) { setSartlar((p) => p.map((x, j) => (j === i ? v : x))); }
  function sartTasi(i: number, yon: -1 | 1) {
    setSartlar((p) => {
      const h = i + yon;
      if (h < 0 || h >= p.length) return p;
      const k = [...p];
      [k[i], k[h]] = [k[h], k[i]];
      return k;
    });
  }

  async function kaydet() {
    if (!firmaId) { toast.error("Kiralayan firma seçilmeli."); return; }
    if (!karsiUnvan.trim()) { toast.error("Kiraya veren unvanı zorunludur."); return; }
    if (!tarih) { toast.error("Sözleşme tarihi zorunludur."); return; }
    setLoading(true);
    try {
      const payload = {
        tur,
        sozlesme_no: sozlesmeNo.trim() || null,
        sozlesme_tarihi: tarih,
        firma_id: firmaId,
        kiralayan_vergi_dairesi: vergiDairesi.trim() || null,
        karsi_unvan: karsiUnvan.trim(),
        karsi_adres: karsiAdres.trim() || null,
        karsi_vkn: karsiVkn.trim() || null,
        konu: konu.trim(),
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
        sayfa_sayisi: Number(sayfaSayisi) || 2,
        notlar: notlar.trim() || null,
      };
      if (sozlesme?.id) await updateSozlesme(sozlesme.id, payload);
      else await createSozlesme({ ...payload, olusturan_id: kullaniciId ?? null, olusturan_ad: kullaniciAd ?? null });
      toast.success(sozlesme?.id ? "Sözleşme güncellendi." : "Sözleşme kaydedildi.");
      onKaydedildi();
    } catch (e) {
      toast.error(`Kaydedilemedi: ${e instanceof Error ? e.message : "bilinmeyen hata"}`);
    } finally { setLoading(false); }
  }

  if (onIzleme) {
    return (
      // min-w-0 ŞART: DialogContent bir grid; ızgara ögesinin varsayılan min-width'i
      // "auto" olduğu için içerideki 210mm sayfa pencereyi kendi genişliğine çeker,
      // pencere yatay kayar ve alt şerit yana taşıp Kaydet görünmez olur.
      <div className="space-y-4 min-w-0">
        <OnizlemeSayfa>
          <SozlesmeOnIzleme s={taslak} sayfaSayisi={Number(sayfaSayisi) || 2} />
        </OnizlemeSayfa>
        <div className={`sticky bottom-0 z-20 -mx-4 flex flex-wrap items-center justify-end gap-2 rounded-b-xl border-t border-gray-200 bg-white px-4 py-3 ${ALT_SERIT_DOLGU_KAPAT}`}>
          <Button type="button" variant="outline" onClick={onIptal}>Kapat</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 min-w-0">
      {/* Form / Ön izleme geçişi */}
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

      {gorunum === "onizleme" ? (
        <OnizlemeSayfa>
          <SozlesmeOnIzleme s={taslak} sayfaSayisi={Number(sayfaSayisi) || 2} />
        </OnizlemeSayfa>
      ) : (
      <>
      {/* ——— Sözleşme künyesi ——— */}
      <Bolum baslik="Sözleşme Bilgisi">
        <Alan etiket="Sözleşme No" ipucu="Dosya/klasör adında kullandığınız no. Boş bırakılabilir.">
          <Input value={sozlesmeNo} onChange={(e) => setSozlesmeNo(e.target.value)} placeholder="06 FIP 699" />
        </Alan>
        <Alan etiket="Sözleşme Tarihi *" ipucu="MADDE 09'da basılır.">
          <Input type="date" value={tarih} onChange={(e) => setTarih(e.target.value)} />
        </Alan>
        <Alan etiket="Sayfa Sayısı" ipucu="MADDE 09'daki &quot;… sayfa ve 9 maddeden ibaret&quot; cümlesi. Çıktı alıp sayın.">
          <Input type="number" min={1} value={sayfaSayisi} onChange={(e) => setSayfaSayisi(e.target.value)} />
        </Alan>
      </Bolum>

      {/* ——— MADDE 01 ——— */}
      <Bolum baslik="MADDE 01 — A) KİRALAYAN (biz)">
        <Alan etiket="Firma *" ipucu="Ad, VKN ve adres firma kaydından otomatik gelir." genis>
          <select className={selectClass} value={firmaId} onChange={(e) => setFirmaId(e.target.value)}>
            <option value="">— Seçiniz —</option>
            {firmalar.map((f) => <option key={f.id} value={f.id}>{f.firma_adi}</option>)}
          </select>
          {secinenFirma && (
            <div className="mt-1.5 rounded-md bg-gray-50 px-2.5 py-1.5 text-[12px] leading-5 text-gray-600">
              <div>VKN: {secinenFirma.vergi_no || <span className="text-amber-600">firma kaydında yok</span>}</div>
              <div>Adres: {secinenFirma.adres || <span className="text-amber-600">firma kaydında yok</span>}</div>
            </div>
          )}
        </Alan>
        <Alan etiket="Vergi Dairesi" ipucu="Firma kaydında bu alan YOK; belgede yazdığı için burada giriliyor.">
          <Input value={vergiDairesi} onChange={(e) => setVergiDairesi(e.target.value)} placeholder="Tokat V.D." />
        </Alan>
      </Bolum>

      <Bolum baslik="MADDE 01 — B) KİRAYA VEREN (karşı taraf)">
        <Alan etiket="Unvan *" genis>
          <Input value={karsiUnvan} onChange={(e) => setKarsiUnvan(e.target.value)}
            placeholder="Siyakat Grup Danışmanlık Müşavirlik Otomotiv İthalat İhracat San.Tic. AŞ." />
        </Alan>
        <Alan etiket="Adres" genis>
          <Textarea rows={2} value={karsiAdres} onChange={(e) => setKarsiAdres(e.target.value)}
            placeholder="Durali Alıç Mah. 979 Sk. Tüzün 1 Sitesi No: 7/9 Mamak /ANKARA" />
        </Alan>
        <Alan etiket="VKN" ipucu="Örnek belgede yok. Boşsa satır hiç basılmaz.">
          <Input value={karsiVkn} onChange={(e) => setKarsiVkn(e.target.value)} />
        </Alan>
      </Bolum>

      {/* ——— MADDE 02 ——— */}
      <Bolum baslik="MADDE 02 — Sözleşmenin Konusu İş">
        <Alan etiket="Konu" genis>
          <Input value={konu} onChange={(e) => setKonu(e.target.value)} placeholder="Araç Kiralama" />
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
      <Bolum baslik="MADDE 05 — Kiralanacak Makine">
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
          Örnek sözleşmedeki maddeler hazır geldi. Her sözleşmede değiştiği için serbest bırakıldı —
          silin, ekleyin, sırasını değiştirin. İçindeki sayıları (2 gün arıza, 2 gün izin) doğrudan
          metinde düzenleyin.
        </p>
        <div className="space-y-2">
          {sartlar.map((x, i) => (
            <div key={i} className="flex items-start gap-1.5">
              <span className="mt-2 w-5 shrink-0 text-right text-xs text-gray-400">{i + 1}.</span>
              <Textarea rows={2} value={x} onChange={(e) => sartYaz(i, e.target.value)} className="flex-1" />
              <div className="flex shrink-0 flex-col gap-0.5">
                <button type="button" onClick={() => sartTasi(i, -1)} disabled={i === 0}
                  title="Yukarı taşı" className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-30">
                  <ChevronUp size={14} />
                </button>
                <button type="button" onClick={() => sartTasi(i, 1)} disabled={i === sartlar.length - 1}
                  title="Aşağı taşı" className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-30">
                  <ChevronDown size={14} />
                </button>
              </div>
              <button type="button" onClick={() => sartSil(i)} title="Maddeyi sil"
                className="mt-1 shrink-0 rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600">
                <Trash2 size={14} />
              </button>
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
    </div>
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
