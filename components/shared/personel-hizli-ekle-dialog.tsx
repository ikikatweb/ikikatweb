// Hızlı personel ekleme penceresi — iki tip için tek bileşen (02.12.2026, kullanıcı isteği).
//
//   tip="taseron" → maaş/puantaj YOK, kayıt yalnızca sigorta girişi için açılır.
//   tip="kadro"   → maaş ve görev sorulur, kişi puantaj listesine de eklenir.
//
// NEDEN AYRI BİR PENCERE: Normal Personel formu brüt ücret geçmişi, izin hakkı, kayıt
// geçmişi gibi bölümlerle dolu; şantiyeye adam eklerken işi yavaşlatıyor. Taşeronda
// ayrıca maaş zorunlu olduğu için kullanıcılar "1 TL" yazmak zorunda kalıyordu.
//
// KAYIT YOLU her iki tipte de bordro akışının aynısıdır:
//   1) insertBordroPersonel  → tip işaretlenir, şantiye ataması
//      personel_atama_gecmisi'ne yazılır.
//      Taşeronda personel_santiye (puantaj listesi) BİLEREK yazılmaz; kadroda yazılır.
//   2) insertPendingMail     → işe giriş bildirgesi mail kuyruğuna girer.
// İkinci adım bu kaydın VAROLUŞ SEBEBİ: sigorta girişi. Kuyruğa eklenemezse işlem
// sessizce "başarılı" sayılmaz, kullanıcıya ne yapması gerektiği söylenir (AGENTS.md).
"use client";

import { useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import SantiyeSelect from "@/components/shared/santiye-select";
import { useAuth } from "@/hooks";
import { getAtamaGecmisi, iseGeriAl, insertBordroPersonel } from "@/lib/supabase/queries/bordro";
import { addPersonelSantiye } from "@/lib/supabase/queries/personel-santiye";
import { getPersonelByTc, setPersonelAktif } from "@/lib/supabase/queries/personel";
import { insertPendingMail } from "@/lib/supabase/queries/bordro-pending";
import { getSantiyelerAll } from "@/lib/supabase/queries/santiyeler";
import { getTanimlamalar } from "@/lib/supabase/queries/tanimlamalar";
import { OGRENIM_DURUMLARI, type Personel, type Tanimlama } from "@/lib/supabase/types";
import { formatBaslik, formatKisiAdi } from "@/lib/utils/isim";
import { formatParaInput, parseParaInput } from "@/lib/utils/para-format";
import { tcGecerliMi } from "@/lib/utils/tc-kimlik";
import { toastSuresi } from "@/lib/utils/toast-sure";

type SantiyeItem = {
  id: string;
  is_adi: string;
  durum?: string;
  yuklenici_firma_id?: string | null;
};

type Props = {
  acik: boolean;
  onOpenChange: (acik: boolean) => void;
  /** Kayıt açıldıktan sonra çağrılır — liste tazelensin diye. */
  onEklendi?: () => void;
  /** "taseron" (varsayılan): maaş yok. "kadro": maaş + görev sorulur, puantaja eklenir. */
  tip?: "kadro" | "taseron";
  /** Şantiye önceden seçili gelsin (bordro ekranından açılırken o şantiye). */
  varsayilanSantiyeId?: string;
};

// Telefon formatlama: 0535 535 35 35 — personel-form ve BordroTakibi'ndekiyle aynı.
function formatTelefon(val: string): string {
  const digits = val.replace(/\D/g, "").slice(0, 11);
  if (digits.length <= 4) return digits;
  if (digits.length <= 7) return `${digits.slice(0, 4)} ${digits.slice(4)}`;
  if (digits.length <= 9) return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
  return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7, 9)} ${digits.slice(9)}`;
}

function yerelBugun(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const selectClass =
  "w-full h-9 rounded-lg border border-input bg-white px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/50 disabled:opacity-50";

export default function PersonelHizliEkleDialog({
  acik, onOpenChange, onEklendi, tip = "taseron", varsayilanSantiyeId,
}: Props) {
  const kadroMu = tip === "kadro";
  const { kullanici, isYonetici } = useAuth();
  const [santiyeler, setSantiyeler] = useState<SantiyeItem[]>([]);
  const [meslekler, setMeslekler] = useState<string[]>([]);
  const [gorevler, setGorevler] = useState<string[]>([]);
  const [kaydediliyor, setKaydediliyor] = useState(false);
  // TC sistemde kayıtlıysa yeni kayıt AÇILMAZ; daha önce çalışmış kişi geri alınır.
  // (Eskiden "bu TC zaten kayıtlı" hatası verip bırakıyordu — kullanıcı pencereyi
  //  kapatıp Bordro kanbanında kişiyi aramak zorunda kalıyordu. 02.12.2026)
  const [mevcut, setMevcut] = useState<Personel | null>(null);
  const [mevcutAcikSantiyeler, setMevcutAcikSantiyeler] = useState<string[]>([]);
  const [tcAraniyor, setTcAraniyor] = useState(false);

  const [ad, setAd] = useState("");
  const [tc, setTc] = useState("");
  const [cep, setCep] = useState("");
  const [meslek, setMeslek] = useState("");
  const [gorev, setGorev] = useState("");
  const [evTel, setEvTel] = useState("");
  const [izinHakki, setIzinHakki] = useState("");
  const [mesaiUcreti, setMesaiUcreti] = useState(false);
  const [maasInput, setMaasInput] = useState("");
  const [ogrenim, setOgrenim] = useState("");
  const [santiyeId, setSantiyeId] = useState(varsayilanSantiyeId ?? "");
  const [tarih, setTarih] = useState(yerelBugun());

  useEffect(() => {
    if (!acik) return;
    let iptal = false;
    (async () => {
      const [sData, mData, gData] = await Promise.all([
        getSantiyelerAll().catch(() => []),
        getTanimlamalar("personel_meslek").catch(() => []),
        getTanimlamalar("personel_gorev").catch(() => []),
      ]);
      if (iptal) return;
      const tumu = (sData as SantiyeItem[]) ?? [];
      // Kısıtlı kullanıcı yalnız atandığı şantiyeleri görür (Personel formuyla aynı kural).
      const izinli = !isYonetici && kullanici?.santiye_ids ? new Set(kullanici.santiye_ids) : null;
      setSantiyeler(izinli ? tumu.filter((s) => izinli.has(s.id)) : tumu);
      setMeslekler((mData as Tanimlama[]).map((t) => t.deger));
      setGorevler((gData as Tanimlama[]).map((t) => t.deger));
      if (varsayilanSantiyeId) setSantiyeId(varsayilanSantiyeId);
    })();
    return () => { iptal = true; };
  }, [acik, isYonetici, kullanici, varsayilanSantiyeId]);

  function temizle() {
    setAd(""); setTc(""); setCep(""); setMeslek(""); setOgrenim("");
    setGorev(""); setMaasInput(""); setEvTel(""); setIzinHakki(""); setMesaiUcreti(false);
    setMevcut(null); setMevcutAcikSantiyeler([]);
    setSantiyeId(varsayilanSantiyeId ?? ""); setTarih(yerelBugun());
  }

  // TC 11 haneye gelince sistemde var mı diye bak. Hata yutulmaz: arama
  // başarısız olursa kullanıcı uyarılır, aksi hâlde "yeni kayıt" sanıp
  // kaydete basınca tekillik hatası alırdı.
  async function tcDegisti(ham: string) {
    const temiz = ham.replace(/\D/g, "").slice(0, 11);
    setTc(temiz);
    if (temiz.length !== 11) { setMevcut(null); setMevcutAcikSantiyeler([]); return; }
    setTcAraniyor(true);
    try {
      const kisi = await getPersonelByTc(temiz);
      setMevcut(kisi);
      if (kisi) {
        const gecmis = await getAtamaGecmisi(kisi.id);
        setMevcutAcikSantiyeler(
          gecmis.filter((g) => !g.bitis_tarihi)
            .map((g) => santiyeler.find((s) => s.id === g.santiye_id)?.is_adi ?? "Bilinmeyen şantiye"),
        );
      } else {
        setMevcutAcikSantiyeler([]);
      }
    } catch (err) {
      setMevcut(null); setMevcutAcikSantiyeler([]);
      toast.error(
        `TC sorgulanamadı: ${err instanceof Error ? err.message : String(err)}. ` +
        `Kişi sistemde kayıtlıysa kaydetme adımında hata alırsınız.`,
        { duration: toastSuresi() },
      );
    } finally {
      setTcAraniyor(false);
    }
  }

  // Daha önce çalışmış kişiyi aynı akıştan geri al: yeni atama + (gerekiyorsa)
  // kartı aktife çek + işe giriş maili. Yeni personel kaydı AÇILMAZ.
  async function geriAl() {
    if (!mevcut) return;
    if (!santiyeId) { toast.error("Şantiye seçimi zorunludur."); return; }
    const kullanilanTarih = isYonetici && tarih ? tarih : yerelBugun();
    setKaydediliyor(true);
    try {
      const girisTarihi = await iseGeriAl(mevcut.id, santiyeId, kullanilanTarih);
      if (mevcut.durum === "pasif") {
        try {
          await setPersonelAktif(mevcut.id);
        } catch (aktifErr) {
          toast.error(
            `${mevcut.ad_soyad} işe geri alındı ama personel kartı PASİF kaldı: ` +
            `${aktifErr instanceof Error ? aktifErr.message : String(aktifErr)}. ` +
            `Personeller ekranından kartı aktife çekin.`,
            { duration: toastSuresi(12000) },
          );
        }
      }
      const santiye = santiyeler.find((s) => s.id === santiyeId);
      const kuyruk = await insertPendingMail({
        tip: "giris",
        personel_ad: mevcut.ad_soyad,
        personel_tc: mevcut.tc_kimlik_no,
        personel_gorev: null,
        personel_meslek: mevcut.meslek ?? null,
        personel_ogrenim: mevcut.ogrenim_durumu ?? null,
        santiye_ad: santiye?.is_adi ?? null,
        once_santiye_ad: null,
        tarih: girisTarihi,
        cikis_tarihi: null,
        firma_id: santiye?.yuklenici_firma_id ?? null,
        created_by: kullanici?.id ?? null,
        created_by_ad: kullanici?.ad_soyad ?? null,
      });
      if (kuyruk) {
        toast.success(`${mevcut.ad_soyad} işe geri alındı (${girisTarihi}), giriş maili kuyruğa alındı.`);
      } else {
        toast.error(
          `${mevcut.ad_soyad} işe geri alındı ama İŞE GİRİŞ MAİLİ KUYRUĞA EKLENEMEDİ. ` +
          `Sigorta girişi yapılmamış sayılır: Bordro Takibi'nden maili elle kuyruğa alın.`,
          { duration: toastSuresi(12000) },
        );
      }
      temizle();
      onOpenChange(false);
      onEklendi?.();
    } catch (err) {
      toast.error(`İşe geri alınamadı: ${err instanceof Error ? err.message : String(err)}`,
        { duration: toastSuresi() });
    } finally {
      setKaydediliyor(false);
    }
  }

  // Pencere yuksekligi en uzun kipe (yeni kayit formu) gore sabitlenir; TC eslesince zıplamasin.
  const govdeRef = useRef<HTMLDivElement>(null);
  const [tabanYukseklik, setTabanYukseklik] = useState<number | null>(null);
  useEffect(() => {
    if (!acik) { setTabanYukseklik(null); return; }
    if (mevcut) return;
    const h = govdeRef.current?.scrollHeight;
    if (h) setTabanYukseklik((onceki) => (onceki && onceki > h ? onceki : h));
  }, [acik, mevcut, kadroMu, isYonetici, meslekler.length, gorevler.length, santiyeler.length]);

  async function kaydet() {
    // Aynı TC sistemde varsa yeni kayıt açılmaz; kullanıcı "İşe Geri Al" yoluna yönlendirilir.
    if (mevcut) {
      toast.error(
        `${mevcut.ad_soyad} bu TC ile sistemde kayıtlı. Yeni kayıt açılmaz; ` +
        (mevcutAcikSantiyeler.length > 0
          ? "kişinin açık ataması var, şantiye değişikliği için Transfer kullanın."
          : "şantiyeyi seçip İşe Geri Al düğmesine basın."),
        { duration: toastSuresi(10000) },
      );
      return;
    }
    if (!ad.trim()) { toast.error("Ad soyad zorunludur."); return; }
    if (tc.length !== 11 || !/^\d{11}$/.test(tc)) { toast.error("TC Kimlik No 11 haneli olmalıdır."); return; }
    if (!tcGecerliMi(tc)) { toast.error("Girilen TC kimlik numarası geçersiz. Haneleri kontrol edin."); return; }
    if (!cep.trim()) { toast.error("Cep telefonu zorunludur."); return; }
    if (!meslek.trim()) { toast.error("Meslek seçimi zorunludur."); return; }
    if (!ogrenim.trim()) { toast.error("Öğrenim durumu zorunludur."); return; }
    if (!santiyeId) { toast.error("Şantiye seçimi zorunludur."); return; }
    const maas = kadroMu ? parseParaInput(maasInput) : null;
    if (kadroMu) {
      if (!gorev.trim()) { toast.error("Görev seçimi zorunludur."); return; }
      if (!maas || maas <= 0) { toast.error("Kadrolu personelde maaş zorunludur."); return; }
    }

    // Geriye dönük tarih yalnız yöneticide; diğerleri için her zaman bugün.
    const kullanilanTarih = isYonetici && tarih ? tarih : yerelBugun();
    setKaydediliyor(true);
    try {
      const yeni = await insertBordroPersonel({
        ad_soyad: formatKisiAdi(ad),
        tc_kimlik_no: tc.trim(),
        gorev: kadroMu ? gorev : null,
        meslek: meslek || null,
        ogrenim_durumu: ogrenim || null,
        santiye_id: santiyeId,      // insertBordroPersonel bunu atama geçmişine yazar
        maas,                       // taşeronda null — "1 TL" yazma alışkanlığının sebebi buydu
        izin_hakki: izinHakki.trim() ? Number(izinHakki.replace(",", ".")) : null,
        mesai_ucreti_var: mesaiUcreti,
        ise_giris_tarihi: kullanilanTarih,
        ev_telefon: evTel.trim() || null,
        cep_telefon: cep.trim() || null,
        durum: "aktif",
        pasif_tarihi: null,
      }, { tip, santiyeyiKartaYaz: kadroMu });

      // Kadrolu personel puantaj listesine de girer (taşeronda BİLEREK girmez).
      if (kadroMu) {
        try {
          await addPersonelSantiye(yeni.id, santiyeId);
        } catch (atErr) {
          toast.error(
            `${yeni.ad_soyad} eklendi ama PUANTAJ LİSTESİNE eklenemedi: ` +
            `${atErr instanceof Error ? atErr.message : String(atErr)}. ` +
            `Puantaj ekranından şantiyeye elle atayın.`,
            { duration: toastSuresi(12000) },
          );
        }
      }

      const santiye = santiyeler.find((s) => s.id === santiyeId);
      const kuyruk = await insertPendingMail({
        tip: "giris",
        personel_ad: yeni.ad_soyad,
        personel_tc: yeni.tc_kimlik_no,
        personel_gorev: null,       // bordro mailinde görev kullanılmıyor, meslek yeterli (iki tipte de)
        personel_meslek: yeni.meslek ?? null,
        personel_ogrenim: yeni.ogrenim_durumu ?? null,
        santiye_ad: santiye?.is_adi ?? null,
        once_santiye_ad: null,
        tarih: kullanilanTarih,
        cikis_tarihi: null,
        firma_id: santiye?.yuklenici_firma_id ?? null,
        created_by: kullanici?.id ?? null,
        created_by_ad: kullanici?.ad_soyad ?? null,
      });

      if (kuyruk) {
        toast.success(
          `${kadroMu ? "Kadrolu personel" : "Taşeron çalışanı"} eklendi, işe giriş maili kuyruğa alındı.`,
        );
      } else {
        // Kayıt açıldı ama sigorta girişi kuyruğa girmedi — sessiz geçilmez.
        toast.error(
          `${yeni.ad_soyad} eklendi, ancak İŞE GİRİŞ MAİLİ KUYRUĞA EKLENEMEDİ. ` +
          `Sigorta girişi yapılmamış sayılır: Bordro Takibi ekranından bu kişiyi ` +
          `şantiyeye yeniden atayıp maili elle kuyruğa alın.`,
          { duration: toastSuresi(12000) },
        );
      }
      temizle();
      onOpenChange(false);
      onEklendi?.();
    } catch (err) {
      toast.error(`Eklenemedi: ${err instanceof Error ? err.message : String(err)}`,
        { duration: toastSuresi() });
    } finally {
      setKaydediliyor(false);
    }
  }

  // Kisi halen bir iste calisiyorsa bu pencereden hicbir sey yapilmaz.
  const engelli = !!mevcut && mevcutAcikSantiyeler.length > 0;

  return (
    <Dialog open={acik} onOpenChange={(o) => { if (!o) temizle(); onOpenChange(o); }}>
      <DialogContent className="sm:max-w-md max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{kadroMu ? "Kadrolu Personel Ekle" : "Taşeron Çalışanı Ekle"}</DialogTitle>
        </DialogHeader>
        <p className="text-[11px] text-gray-500 -mt-2">
          {mevcut ? (
            <>Bu TC sistemde zaten kayıtlı. Aşağıdaki kutu kişinin durumunu gösterir;
            yeni kayıt açılmaz.</>
          ) : kadroMu ? (
            <>Bu kayıt <span className="font-semibold text-[#1E3A5F]">kadrolu personel</span> olarak
            açılır: maaşı belirlenir, puantajı tutulur. Kaydın ardından işe giriş maili kuyruğa alınır.</>
          ) : (
            <>Bu kayıt <span className="font-semibold text-amber-700">taşeron</span> olarak işaretlenir:
            maaş ve puantaj tutulmaz, yalnızca sigorta girişi yapılır. Kaydın ardından işe giriş
            maili kuyruğa alınır.</>
          )}
        </p>

        <div ref={govdeRef} className="space-y-3 py-1 flex flex-col"
          style={tabanYukseklik ? { minHeight: tabanYukseklik } : undefined}>
          {!mevcut && <div>
            <Label className="text-xs">Ad Soyad <span className="text-red-500">*</span></Label>
            <Input value={ad} onChange={(e) => setAd(e.target.value)}
              onBlur={() => setAd(formatKisiAdi(ad))} placeholder="Ahmet ÇELİK" disabled={kaydediliyor} />
            <p className="text-[10px] text-gray-400 mt-0.5">
              Adın baş harfi büyük, soyadı tamamı büyük olarak otomatik düzeltilir.
            </p>
          </div>}

          <div>
            <Label className="text-xs">TC Kimlik No <span className="text-red-500">*</span></Label>
            <Input value={tc} onChange={(e) => tcDegisti(e.target.value)}
              placeholder="11 haneli TC" inputMode="numeric" disabled={kaydediliyor} />
            {tcAraniyor && <p className="text-[10px] text-gray-400 mt-0.5">Sistemde aranıyor...</p>}
            {mevcut && (
              <div className={`mt-1.5 rounded border p-2 text-[11px] leading-relaxed ${
                mevcutAcikSantiyeler.length > 0
                  ? "bg-red-50 border-red-200 text-red-800"
                  : "bg-blue-50 border-blue-200 text-blue-900"
              }`}>
                Bu TC <span className="font-semibold">{mevcut.ad_soyad}</span> adıyla kayıtlı
                {mevcut.personel_tipi === "taseron" ? " (taşeron)" : " (kadro)"}
                {mevcut.durum === "pasif" ? ", kartı pasif." : "."}
                {mevcutAcikSantiyeler.length > 0 ? (
                  <> Şu an <span className="font-semibold">{mevcutAcikSantiyeler.join(", ")}</span> işinde
                  çalışıyor. Yeni kayıt açılmaz — şantiye değişikliği için Bordro Takibi&apos;nde
                  <span className="font-semibold"> Transfer</span> kullanın.</>
                ) : (
                  <> Daha önce çalışmış, şu an hiçbir işte açık ataması yok. Yeni kayıt açmak
                  yerine aşağıdan şantiyeyi seçip <span className="font-semibold">İşe Geri Al</span>&apos;a basın;
                  geçmişi korunur.</>
                )}
              </div>
            )}
          </div>

          {!mevcut && <div>
            <Label className="text-xs">Cep Telefonu <span className="text-red-500">*</span></Label>
            <Input type="tel" value={cep} onChange={(e) => setCep(formatTelefon(e.target.value))}
              placeholder="0535 535 35 35" disabled={kaydediliyor} />
          </div>}

          {!mevcut && <div>
            <Label className="text-xs">Ev Telefonu</Label>
            <Input type="tel" value={evTel} onChange={(e) => setEvTel(formatTelefon(e.target.value))}
              placeholder="0356 214 35 35" disabled={kaydediliyor} />
          </div>}

          {!mevcut && <div>
            <Label className="text-xs">Meslek <span className="text-red-500">*</span></Label>
            <div className="flex gap-1">
              <select className={selectClass} value={meslek} onChange={(e) => setMeslek(e.target.value)}
                disabled={kaydediliyor}>
                <option value="">Seçiniz</option>
                {meslekler.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
              {/* Listede olmayan meslek — tam formdaki "+" ile aynı davranış. */}
              <button type="button" title="Yeni meslek ekle" disabled={kaydediliyor}
                className="shrink-0 h-9 w-9 rounded-lg border border-input bg-white flex items-center justify-center text-gray-500 hover:text-[#F97316] hover:border-[#F97316]"
                onClick={async () => {
                  const yeni = prompt("Yeni meslek adı:");
                  if (!yeni?.trim()) return;
                  const deger = formatBaslik(yeni.trim());
                  try {
                    const { createTanimlama } = await import("@/lib/supabase/queries/tanimlamalar");
                    await createTanimlama({ kategori: "personel_meslek", deger, sekme: "genel", sira: meslekler.length + 1, aktif: true });
                    setMeslekler((prev) => [...prev, deger]);
                    setMeslek(deger);
                    toast.success("Meslek eklendi.");
                  } catch { toast.error("Meslek eklenemedi."); }
                }}
              >+</button>
            </div>
            {meslekler.length === 0 && (
              <p className="text-[10px] text-amber-600 mt-1">
                Meslek listesi boş. Tanımlamalar &gt; <code>personel_meslek</code> kategorisinden ekleyin.
              </p>
            )}
          </div>}

          {kadroMu && !mevcut && (
            <div>
              <Label className="text-xs">Görev <span className="text-red-500">*</span></Label>
              <div className="flex gap-1">
                <select className={selectClass} value={gorev} onChange={(e) => setGorev(e.target.value)}
                  disabled={kaydediliyor}>
                  <option value="">Seçiniz</option>
                  {gorevler.map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
                <button type="button" title="Yeni görev ekle" disabled={kaydediliyor}
                  className="shrink-0 h-9 w-9 rounded-lg border border-input bg-white flex items-center justify-center text-gray-500 hover:text-[#F97316] hover:border-[#F97316]"
                  onClick={async () => {
                    const yeni = prompt("Yeni görev adı:");
                    if (!yeni?.trim()) return;
                    const deger = formatBaslik(yeni.trim());
                    try {
                      const { createTanimlama } = await import("@/lib/supabase/queries/tanimlamalar");
                      await createTanimlama({ kategori: "personel_gorev", deger, sekme: "genel", sira: gorevler.length + 1, aktif: true });
                      setGorevler((prev) => [...prev, deger]);
                      setGorev(deger);
                      toast.success("Görev eklendi.");
                    } catch { toast.error("Görev eklenemedi."); }
                  }}
                >+</button>
              </div>
            </div>
          )}

          {kadroMu && !mevcut && (
            <div>
              <Label className="text-xs">Maaş (₺) <span className="text-red-500">*</span></Label>
              <Input inputMode="decimal" placeholder="0,00" value={maasInput}
                onChange={(e) => setMaasInput(formatParaInput(e.target.value))}
                disabled={kaydediliyor} />
              <p className="text-[10px] text-gray-400 mt-0.5">
                Brüt ücret, kayıttan sonra Personeller &gt; düzenleme ekranından girilir.
              </p>
            </div>
          )}

          {kadroMu && !mevcut && (
            <div>
              <Label className="text-xs">Aylık İzin Hakkı (Gün)</Label>
              <Input inputMode="numeric" placeholder="3" value={izinHakki}
                onChange={(e) => setIzinHakki(e.target.value.replace(/[^0-9,.]/g, ""))}
                disabled={kaydediliyor} />
            </div>
          )}

          {kadroMu && !mevcut && (
            <div className="flex items-center gap-3 pt-1">
              <Switch checked={mesaiUcreti} onCheckedChange={setMesaiUcreti} disabled={kaydediliyor} />
              <Label className="text-xs">Mesai Ücreti Alsın</Label>
            </div>
          )}

          {!mevcut && <div>
            <Label className="text-xs">Öğrenim Durumu <span className="text-red-500">*</span></Label>
            <select className={selectClass} value={ogrenim} onChange={(e) => setOgrenim(e.target.value)}
              disabled={kaydediliyor}>
              <option value="">Seçiniz</option>
              {OGRENIM_DURUMLARI.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          </div>}

          {/* Acik atamasi olan kiside santiye/tarih sorulmaz; yapilacak is Transfer. */}
          {!engelli && <div>
            <Label className="text-xs">Şantiye <span className="text-red-500">*</span></Label>
            <SantiyeSelect santiyeler={santiyeler} value={santiyeId} onChange={setSantiyeId}
              className={selectClass} />
            <p className="text-[10px] text-gray-400 mt-0.5">
              {mevcut
                ? "İşe geri alınacağı şantiye. Yeni bir atama satırı açılır, eski geçmiş silinmez."
                : kadroMu
                  ? "Atama bordro takibine yazılır, kişi puantaj listesine de eklenir."
                  : "Atama bordro takibine yazılır; puantaja otomatik düşmez."}
            </p>
          </div>}

          {isYonetici && !engelli && (
            <div>
              <Label className="text-xs">{mevcut ? "İşe Geri Alma Tarihi" : "İşe Başlama Tarihi"} <span className="text-gray-400">(admin)</span></Label>
              <Input type="date" value={tarih} onChange={(e) => setTarih(e.target.value)} disabled={kaydediliyor} />
              <p className="text-[10px] text-gray-400 mt-0.5">Boş bırakılırsa bugün kullanılır.</p>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1 !mt-auto">
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={kaydediliyor}>
              İptal
            </Button>
            {mevcut ? (
              <Button
                className="bg-emerald-600 hover:bg-emerald-700 text-white"
                onClick={geriAl}
                disabled={kaydediliyor || engelli}
                title={engelli
                  ? "Kişinin açık ataması var; şantiye değişikliği için Transfer kullanın."
                  : undefined}>
                {kaydediliyor ? "İşleniyor..." : "İşe Geri Al + Mail Kuyruğa"}
              </Button>
            ) : (
              <Button
                className={kadroMu
                  ? "bg-[#1E3A5F] hover:bg-[#162c47] text-white"
                  : "bg-amber-600 hover:bg-amber-700 text-white"}
                onClick={kaydet} disabled={kaydediliyor || tcAraniyor}>
                {kaydediliyor ? "Kaydediliyor..." : "Ekle + Mail Kuyruğa"}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
