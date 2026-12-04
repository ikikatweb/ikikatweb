// İşçilik Takibi sayfası - Şantiye bazlı prim ve veri takibi, inline düzenleme
"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import Link from "next/link";
import {
  getIscilikTakibi,
  upsertIscilikTakibi,
  ensureAktifSantiyeler,
  deleteIscilikTakibi,
  getSilinenIscilikTakibi,
  restoreIscilikTakibi,
  permanentDeleteIscilikTakibi,
  getTumIscilikAyliklari,
  getSonHakedisMap,
} from "@/lib/supabase/queries/iscilik-takibi";
import { getTanimlamalar } from "@/lib/supabase/queries/tanimlamalar";
import { getFirmalar } from "@/lib/supabase/queries/firmalar";
import type { IscilikTakibiWithSantiye, Tanimlama } from "@/lib/supabase/types";
import { useAuth, useOturumFiltresi } from "@/hooks";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ClipboardList, Search, FileDown, FileSpreadsheet, Trash2, RotateCcw, Trash } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";
import toast from "react-hot-toast";
import { sgkBicimle } from "@/lib/sgk-sicil";
import { toastSuresi } from "@/lib/utils/toast-sure";
import { trAramaNormalize } from "@/lib/utils/isim";
import { NetsimRozet, netsimKaynakli } from "@/components/shared/netsim-rozet";
import { paraIfadeHesapla } from "@/lib/utils/para-format";
import { getManuelGunler, getGunlukUcretler, getAtamaGecmisiTumu, getBordroPersoneller, gunHesaplaAyBazli, type GunlukUcret } from "@/lib/supabase/queries/bordro";
import { getTumPersonelBrutUcretler, brutUcretForAy, aylikBrutTutar } from "@/lib/supabase/queries/personel-brut-ucret";
import type { PersonelAtamaManuelGun, PersonelAtamaGecmisi, Personel, PersonelBrutUcret } from "@/lib/supabase/types";

type EditingCell = { id: string; santiyeId: string; field: string } | null;

function formatPara(n: number | null) {
  if (n == null) return "—";
  return n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function formatTarih(d: string | null) {
  if (!d) return "—";
  const dt = new Date(d + (d.length === 10 ? "T00:00:00" : ""));
  return `${String(dt.getDate()).padStart(2, "0")}.${String(dt.getMonth() + 1).padStart(2, "0")}.${dt.getFullYear()}`;
}
// Sadece ay/yıl (MM.YYYY) — veri girişi ait olduğu ay gösterimi için
function formatAyYil(d: string | null) {
  if (!d) return "—";
  // Zaten "MM.YYYY" formatında ise aynen döndür
  if (/^\d{2}\.\d{4}$/.test(d)) return d;
  // "M.YYYY" ise başına 0 ekle
  const mm = d.match(/^(\d{1,2})\.(\d{4})$/);
  if (mm) return `${mm[1].padStart(2, "0")}.${mm[2]}`;
  // ISO date formatı ("YYYY-MM-DD" veya benzeri)
  const dt = new Date(d + (d.length === 10 ? "T00:00:00" : ""));
  if (isNaN(dt.getTime())) return d; // parse edilemezse orijinali döndür
  return `${String(dt.getMonth() + 1).padStart(2, "0")}.${dt.getFullYear()}`;
}

// Sütun tanımları
type ColDef = {
  key: string;
  label: string;
  editable?: boolean;
  type?: "text" | "para" | "date";
  computed?: boolean;
  fromSantiye?: boolean;
  getValue: (row: IscilikTakibiWithSantiye) => string;
  getRaw: (row: IscilikTakibiWithSantiye) => string | number | null;
};

const COLUMNS: ColDef[] = [
  // Sicil No sütunu tablodan kaldırıldı — iş adının tam görünmesi için
  // { key: "sicil_no", label: "Sicil No", type: "text",
  //   getValue: (r) => r.sicil_no ?? "—", getRaw: (r) => r.sicil_no },
  { key: "is_adi", label: "İşin Adı", fromSantiye: true,
    getValue: (r) => r.santiyeler?.is_adi ?? "—", getRaw: () => null },
  { key: "sozlesme_bedeli", label: "Sözleşme\nBedeli", fromSantiye: true, type: "para",
    getValue: (r) => formatPara(r.santiyeler?.sozlesme_bedeli ?? null), getRaw: () => null },
  { key: "kesif_artisi", label: "Keşif\nArtışı", type: "para",
    getValue: (r) => formatPara(r.kesif_artisi), getRaw: (r) => r.kesif_artisi },
  { key: "fiyat_farki", label: "Fiyat\nFarkı", editable: true, type: "para",
    getValue: (r) => formatPara(r.fiyat_farki), getRaw: (r) => r.fiyat_farki },
  // Kalan keşfin alacağı TAHMİNİ fiyat farkı. Oran Netsim'deki EN SON hakedişten gelir
  // (component state'i) → module seviyesinde hesaplanamaz, gerçek değeri hucreDegeri() üretir.
  // Yatması gereken prime DAHİLDİR: (sözleşme + keşif + fiyat farkı + tahmini FF) × oran / 100.
  { key: "tahmini_fiyat_farki", label: "Tahmini\nFiyat Farkı", computed: true,
    getValue: () => "—", getRaw: () => null },
  // NOT: aşağıdaki üç sütunun buradaki formülü tahmini fiyat farkını İÇERMEZ (o component
  // state'ine bağlı). Tabloda/PDF/Excel'de görünen gerçek değeri hucreDegeri() üretir.
  { key: "yatmasi_gereken_prim", label: "Yatması\nGereken Prim", computed: true,
    getValue: (r) => {
      const bedel = r.santiyeler?.sozlesme_bedeli ?? 0;
      const kesif = r.kesif_artisi ?? 0;
      const ff = r.fiyat_farki ?? 0;
      const oran = r.santiyeler?.asgari_iscilik_orani ?? 0;
      const toplam = (bedel + kesif + ff) * oran / 100;
      return toplam > 0 ? formatPara(toplam) : "—";
    }, getRaw: () => null },
  { key: "yatan_prim", label: "Yatan\nPrim", computed: true,
    getValue: (r) => formatPara(r.yatan_prim), getRaw: () => null },
  // Son veri girisi yapilan aydan SONRAKI aylarin tahmini bordro tutari.
  // Deger component state'ine (atamalar / manuel gun / ucretler) bagli oldugu icin
  // burada hesaplanamaz; gercek degeri hucreDegeri() uretir.
  { key: "tahmini_bordro", label: "Tahmini\nBordro", computed: true,
    getValue: () => "—", getRaw: () => null },
  // Kalan Prim = Yatmasi Gereken - Yatan Prim - Tahmini Bordro.
  // Tahmini bordro component state'inden geldigi icin gercek degeri hucreDegeri() uretir;
  // buradaki formul sadece tahmini bordronun olmadigi durumdaki tabandir.
  { key: "kalan_prim", label: "Kalan\nPrim", computed: true,
    getValue: (r) => {
      const bedel = r.santiyeler?.sozlesme_bedeli ?? 0;
      const kesif = r.kesif_artisi ?? 0;
      const ff = r.fiyat_farki ?? 0;
      const oran = r.santiyeler?.asgari_iscilik_orani ?? 0;
      const yatacak = (bedel + kesif + ff) * oran / 100;
      if (yatacak === 0) return "—";
      return formatPara(yatacak - (r.yatan_prim ?? 0));
    }, getRaw: () => null },
  { key: "yatan_prim_yuzde", label: "Yatan\nPrim %", computed: true,
    getValue: (r) => {
      const bedel = r.santiyeler?.sozlesme_bedeli ?? 0;
      const kesif = r.kesif_artisi ?? 0;
      const ff = r.fiyat_farki ?? 0;
      const oran = r.santiyeler?.asgari_iscilik_orani ?? 0;
      const yatacak = (bedel + kesif + ff) * oran / 100;
      if (yatacak === 0) return "—";
      return `%${(((r.yatan_prim ?? 0) / yatacak) * 100).toFixed(2)}`;
    }, getRaw: () => null },
  { key: "sure_uzatimi", label: "Süre Uzatımlı\nSüresi", fromSantiye: true,
    getValue: (r) => {
      const sureText = r.sure_text ?? "";
      if (!sureText) return r.santiyeler?.sure_uzatimi ? `${r.santiyeler.sure_uzatimi} gün` : "—";
      const toplam = sureText.split("+").reduce((t: number, s: string) => t + (parseInt(s.trim()) || 0), 0);
      return `${toplam} gün`;
    }, getRaw: () => null },
  { key: "is_bitim_tarihi", label: "İşin Bitim\nTarihi", fromSantiye: true,
    getValue: (r) => {
      // Süre uzatımı olan işlerde nihai (uzatımlı) bitiş tarihi öncelikli (bordro ile tutarlı).
      if (r.santiyeler?.sure_uzatimli_tarih) return formatTarih(r.santiyeler.sure_uzatimli_tarih);
      if (r.baslangic_tarihi && r.sure_text) {
        const toplam = r.sure_text.split("+").reduce((t: number, s: string) => t + (parseInt(s.trim()) || 0), 0);
        if (toplam > 0) {
          const d = new Date(r.baslangic_tarihi);
          d.setDate(d.getDate() + toplam - 1);
          return formatTarih(d.toISOString().split("T")[0]);
        }
      }
      return formatTarih(r.santiyeler?.is_bitim_tarihi ?? null);
    }, getRaw: () => null },
  { key: "taseron_veri_isleme_tarihi", label: "Taşeron Son\nVeri Girişi", computed: true,
    getValue: (r) => r.taseron_veri_isleme_tarihi ? formatAyYil(r.taseron_veri_isleme_tarihi) : "—", getRaw: () => null },
  { key: "son_veri_girisi_tarihi", label: "Yüklenici Son\nVeri Girişi", computed: true,
    getValue: (r) => r.son_veri_girisi_tarihi ? formatAyYil(r.son_veri_girisi_tarihi) : "—", getRaw: () => null },
  { key: "toplam_son_veri_tutari", label: "Toplam Son\nVeri Tutarı", computed: true,
    getValue: (r) => formatPara(r.toplam_son_veri_tutari), getRaw: () => null },
];

// Tabloda, PDF ve Excel'de gizlenecek sütunlar
const GIZLI_SUTUNLAR = new Set(["yatan_prim_yuzde", "sure_uzatimi"]);
const VISIBLE_COLUMNS = COLUMNS.filter((c) => !GIZLI_SUTUNLAR.has(c.key));

export default function IscilikTakibiPage() {
  const [rows, setRows] = useState<IscilikTakibiWithSantiye[]>([]);
  const [loading, setLoading] = useState(true);
  const [firmaRenkMap, setFirmaRenkMap] = useState<Map<string, string>>(new Map());
  // Firma sırası — Yönetim > Firmalar sayfasındaki sira_no'ya göre.
  const [firmaSiraMap, setFirmaSiraMap] = useState<Map<string, number>>(new Map());
  const [editing, setEditing] = useState<EditingCell>(null);
  const [editValue, setEditValue] = useState("");
  const [arama, setArama] = useOturumFiltresi("iscilik-takibi:arama", "");
  // Aktif işler için çoklu seçim filtresi — kullanıcı görmek istediği işleri seçer
  // Set boş ise tümü gösterilir (varsayılan davranış); doluysa sadece seçilenler.
  // Günlük ücret tutarı (manuel — sadece rakam, localStorage'da saklanır)
  // Mobilde iş adı sütununu sabitleme (sticky) açık/kapalı toggle
  const [isAdiSabit, setIsAdiSabit] = useState(true);
  const [isGrupSiralama, setIsGrupSiralama] = useState<Map<string, number>>(new Map());
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [sekme, setSekme] = useOturumFiltresi<"aktif" | "gecici-kabul" | "cop">("iscilik-takibi:sekme", "aktif");
  const [silinenler, setSilinenler] = useState<IscilikTakibiWithSantiye[]>([]);
  const [manuelGunler, setManuelGunler] = useState<PersonelAtamaManuelGun[]>([]);
  const [gunlukUcretler, setGunlukUcretler] = useState<GunlukUcret[]>([]);
  const [atamalar, setAtamalar] = useState<PersonelAtamaGecmisi[]>([]);
  const [bordroPersoneller, setBordroPersoneller] = useState<Personel[]>([]);
  const [brutUcretGecmisi, setBrutUcretGecmisi] = useState<PersonelBrutUcret[]>([]);
  // Her iscilik_takibi_id için aylık tabloda en son girilen ay (ait_oldugu_ay)
  const [iscilikSonAyMap, setIscilikSonAyMap] = useState<Map<string, string>>(new Map());
  // Tahmini fiyat farkı sütunu KAPALI mı? Sütun başlığına tıklanarak topluca açılıp kapanır.
  // Bilerek SADECE bu sekmede yaşar, veritabanına yazılmaz: "bu tahminler tutmazsa prim ne olur"
  // sorusuna bakmak için. Sayfa yenilenince sütun yeniden hesaba girer.
  const [tahminiFFKapali, setTahminiFFKapali] = useState(false);
  // Netsim'in yazdığı son hakediş tutarları — santiye_id → { kesif, fark, tarih }.
  // Tahmini fiyat farkı oranı (fark / kesif) buradan gelir.
  const [sonHakedisMap, setSonHakedisMap] = useState<Map<string, { kesif: number; fark: number; tarih: string | null }>>(new Map());
  const [permanentDeleteId, setPermanentDeleteId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const { kullanici, isYonetici, hasPermission, loading: authLoading } = useAuth();
  const yEkle = hasPermission("iscilik-takibi", "ekle");
  const yDuzenle = hasPermission("iscilik-takibi", "duzenle");
  const ySil = hasPermission("iscilik-takibi", "sil");

  const loadData = useCallback(async () => {
    // Auth profili yüklenmeden fetch yapma — yoksa kullanici=null iken
    // isYonetici=true varsayımıyla TÜM şantiyelerin verisi yüklenir, sonra
    // profil gelince yeniden filtrelenir → ekranda flash olur.
    if (authLoading) return;
    try {
      await ensureAktifSantiyeler();
      const [data, tData, ayliklarData, firmalarData, mGunler, ucretler, atamaData, persData, brutData] = await Promise.all([
        getIscilikTakibi(),
        getTanimlamalar("is_grubu"),
        getTumIscilikAyliklari().catch(() => []),
        getFirmalar().catch(() => []),
        getManuelGunler().catch(() => [] as PersonelAtamaManuelGun[]),
        getGunlukUcretler().catch(() => [] as GunlukUcret[]),
        getAtamaGecmisiTumu().catch(() => [] as PersonelAtamaGecmisi[]),
        getBordroPersoneller().catch(() => [] as Personel[]),
        getTumPersonelBrutUcretler().catch(() => [] as PersonelBrutUcret[]),
      ]);
      setManuelGunler(mGunler);
      setGunlukUcretler(ucretler);
      setAtamalar(atamaData);
      setBordroPersoneller(persData);
      setBrutUcretGecmisi(brutData);
      // Firma renk + sıra map'leri
      // (getFirmalar zaten sira_no ASC döner — index = sıra)
      const renkMap = new Map<string, string>();
      const siraMap = new Map<string, number>();
      ((firmalarData as { id: string; renk: string | null }[]) ?? []).forEach((f, i) => {
        if (f.renk) renkMap.set(f.id, f.renk);
        siraMap.set(f.id, i);
      });
      setFirmaRenkMap(renkMap);
      setFirmaSiraMap(siraMap);
      // İş grubu sıralama map'i
      const sMap = new Map<string, number>();
      ((tData as Tanimlama[]) ?? []).forEach((t, i) => sMap.set(t.deger, i));
      setIsGrupSiralama(sMap);

      // "MM.YYYY" veya ISO tarihini karşılaştırılabilir sayıya dönüştür (YYYYMM)
      const ayYilNumerik = (s: string): number => {
        if (!s) return 0;
        const mm = s.match(/^(\d{1,2})\.(\d{4})$/);
        if (mm) return parseInt(mm[2]) * 100 + parseInt(mm[1]);
        const iso = s.match(/^(\d{4})-(\d{2})/);
        if (iso) return parseInt(iso[1]) * 100 + parseInt(iso[2]);
        return 0;
      };

      // Her takibi için aylık bazında en son taşeron/yüklenici aylarını ve toplam son veri tutarını hesapla
      const taseronMap = new Map<string, string>();
      const yukleniciMap = new Map<string, string>();
      // En son aya (en büyük ait_oldugu_ay) ait kayıt referansı
      const enSonAyliklar = new Map<string, { ay: string; alt: number; yuk: number }>();
      for (const a of ayliklarData as { iscilik_takibi_id: string; ait_oldugu_ay: string; alt_yuklenici_tutar: number | null; yuklenici_tutar: number | null }[]) {
        if (a.alt_yuklenici_tutar != null) { // 0 dahil girilen her değer = "veri girildi"
          const mevcut = taseronMap.get(a.iscilik_takibi_id);
          if (!mevcut || ayYilNumerik(a.ait_oldugu_ay) > ayYilNumerik(mevcut)) taseronMap.set(a.iscilik_takibi_id, a.ait_oldugu_ay);
        }
        if (a.yuklenici_tutar != null) {
          const mevcut = yukleniciMap.get(a.iscilik_takibi_id);
          if (!mevcut || ayYilNumerik(a.ait_oldugu_ay) > ayYilNumerik(mevcut)) yukleniciMap.set(a.iscilik_takibi_id, a.ait_oldugu_ay);
        }
        // Toplam son veri tutarı için: en büyük ait_oldugu_ay olan ayın alt+yüklenici toplamı
        const mevcutSon = enSonAyliklar.get(a.iscilik_takibi_id);
        const ayNum = ayYilNumerik(a.ait_oldugu_ay);
        if (!mevcutSon || ayNum > ayYilNumerik(mevcutSon.ay)) {
          enSonAyliklar.set(a.iscilik_takibi_id, {
            ay: a.ait_oldugu_ay,
            alt: a.alt_yuklenici_tutar ?? 0,
            yuk: a.yuklenici_tutar ?? 0,
          });
        }
      }
      // En son ay map'ini state'e taşı (yatan prim altındaki bordro toplamı için)
      const sonAyMap = new Map<string, string>();
      for (const [id, son] of enSonAyliklar) sonAyMap.set(id, son.ay);
      setIscilikSonAyMap(sonAyMap);
      // Tahmini fiyat farkı oranı için son hakediş tutarları (sütunlar yoksa boş döner)
      getSonHakedisMap().then(setSonHakedisMap).catch(() => {});

      // Kısıtlı / Şantiye admini: sadece atandığı şantiyeler görünür.
      // santiyesiz_veri_gor=true → santiye_id NULL kayıtlar da görünür.
      const izinliSantiyeler = !isYonetici && kullanici?.santiye_ids
        ? new Set(kullanici.santiye_ids)
        : null;
      const santiyesizDahil = !!kullanici?.santiyesiz_veri_gor;

      // İş grubu sırasına göre sırala, aynı gruptakiler oluşturulma sırasına göre
      const sorted = ((data as IscilikTakibiWithSantiye[]) ?? [])
        .filter((r) => {
          // İhaleli iş tiki kaldırılmış (açıkça false) işler işçilik takibinde gösterilmez.
          if ((r.santiyeler as { ihaleli?: boolean | null } | null)?.ihaleli === false) return false;
          if (!izinliSantiyeler) return true;
          if (!r.santiye_id) return santiyesizDahil;
          return izinliSantiyeler.has(r.santiye_id);
        })
        .map((r) => {
          const sonAy = enSonAyliklar.get(r.id);
          return {
            ...r,
            taseron_veri_isleme_tarihi: taseronMap.get(r.id) ?? null,
            son_veri_girisi_tarihi: yukleniciMap.get(r.id) ?? null,
            toplam_son_veri_tutari: sonAy ? sonAy.alt + sonAy.yuk : 0,
          };
        })
        .sort((a, b) => {
          // 1. Firma sira_no (Yönetim > Firmalar sayfasındaki sıra)
          const fa = siraMap.get(a.santiyeler?.yuklenici_firma_id ?? "") ?? Number.MAX_SAFE_INTEGER;
          const fb = siraMap.get(b.santiyeler?.yuklenici_firma_id ?? "") ?? Number.MAX_SAFE_INTEGER;
          if (fa !== fb) return fa - fb;
          // 2. İş grubu sırası
          const sa = sMap.get(a.santiyeler?.is_grubu ?? "") ?? 999;
          const sb = sMap.get(b.santiyeler?.is_grubu ?? "") ?? 999;
          if (sa !== sb) return sa - sb;
          // 3. Oluşturulma tarihi
          const da = a.santiyeler?.created_at ?? "";
          const db = b.santiyeler?.created_at ?? "";
          return da.localeCompare(db);
        });
      setRows(sorted);
    } catch {
      toast.error("Veriler yüklenirken hata oluştu.");
    } finally {
      setLoading(false);
    }
  }, [isYonetici, kullanici, authLoading]);

  useEffect(() => { loadData(); }, [loadData]);
  useEffect(() => { if (editing && inputRef.current) inputRef.current.focus(); }, [editing]);


  function handleCellClick(row: IscilikTakibiWithSantiye, col: ColDef) {
    if (!col.editable) return;
    if (!yDuzenle) { toast.error("Düzenleme yetkiniz yok."); return; }
    const raw = col.getRaw(row);
    setEditing({ id: row.id, santiyeId: row.santiye_id, field: col.key });
    if (col.type === "para" && raw != null) {
      setEditValue(formatPara(raw as number));
    } else {
      setEditValue(raw != null ? String(raw) : "");
    }
  }

  async function saveEdit() {
    if (!editing) return;
    if (!yDuzenle) { toast.error("Düzenleme yetkiniz yok."); return; }
    const col = COLUMNS.find((c) => c.key === editing.field);
    if (!col) { setEditing(null); return; }

    let value: string | number | null = editValue || null;
    if (col.type === "para") {
      // "500+100" gibi TOPLAMA/ÇIKARMA ifadesi de kabul edilir → 600 kaydedilir.
      // Önceden "+" karakteri süzülüp atıldığı için "500+100" sessizce 500100 oluyordu.
      if (editValue.trim() === "") {
        value = null;
      } else {
        const hesap = paraIfadeHesapla(editValue);
        if (hesap == null) {
          toast.error("Geçersiz tutar. Örnek: 500 veya 500+100");
          return;   // editing açık kalsın, kullanıcı düzeltsin
        }
        value = hesap;
      }
    }

    try {
      await upsertIscilikTakibi(editing.santiyeId, { [editing.field]: value });
      setRows((prev) => prev.map((r) =>
        r.id === editing.id ? { ...r, [editing.field]: value } : r
      ));
    } catch {
      toast.error("Güncelleme hatası.");
    }
    setEditing(null);
  }

  async function handleDelete() {
    if (!deleteId) return;
    if (!ySil) { toast.error("Silme yetkiniz yok."); return; }
    // Bordro takibinde bu işte aktif atanmış personel varsa silmeyi engelle
    const silinenSatir = rows.find((r) => r.id === deleteId);
    const santiyeId = silinenSatir?.santiye_id;
    if (santiyeId) {
      const aktifPersonelSayisi = atamalar.filter(
        (a) => a.santiye_id === santiyeId && !a.bitis_tarihi,
      ).length;
      if (aktifPersonelSayisi > 0) {
        const isAdi = silinenSatir?.santiyeler?.is_adi ?? "Bu iş";
        toast.error(
          `⚠️ "${isAdi}" silinemiyor: Bordro takibinde aktif ${aktifPersonelSayisi} personel atanmış. ` +
          `Önce bordro takibinden bu personelleri çıkarın veya başka şantiyeye transfer edin.`,
          { duration: toastSuresi() },
        );
        setDeleteId(null);
        return;
      }
    }
    try {
      await deleteIscilikTakibi(deleteId);
      const silinen = rows.find((r) => r.id === deleteId);
      setRows((p) => p.filter((r) => r.id !== deleteId));
      if (silinen) setSilinenler((p) => [silinen, ...p]);
      toast.success("Çöp kutusuna taşındı.");
    } catch { toast.error("Silme hatası."); }
    finally { setDeleteId(null); }
  }

  async function handleRestore(id: string) {
    try {
      await restoreIscilikTakibi(id);
      const restored = silinenler.find((r) => r.id === id);
      setSilinenler((p) => p.filter((r) => r.id !== id));
      if (restored) setRows((p) => [...p, { ...restored, silindi: false }]);
      toast.success("Geri yüklendi.");
    } catch { toast.error("Geri yükleme hatası."); }
  }

  async function handlePermanentDelete() {
    if (!permanentDeleteId) return;
    try {
      await permanentDeleteIscilikTakibi(permanentDeleteId);
      setSilinenler((p) => p.filter((r) => r.id !== permanentDeleteId));
      toast.success("Kalıcı olarak silindi.");
    } catch { toast.error("Silme hatası."); }
    finally { setPermanentDeleteId(null); }
  }

  async function loadSilinenler() {
    try {
      const data = await getSilinenIscilikTakibi();
      const izinliSantiyeler = !isYonetici && kullanici?.santiye_ids
        ? new Set(kullanici.santiye_ids)
        : null;
      const santiyesizDahil = !!kullanici?.santiyesiz_veri_gor;
      const filtreli = ((data as IscilikTakibiWithSantiye[]) ?? [])
        .filter((r) => {
          // İhaleli olmayan (açıkça false) işler çöp sekmesinde de gösterilmez.
          if ((r.santiyeler as { ihaleli?: boolean | null } | null)?.ihaleli === false) return false;
          if (!izinliSantiyeler) return true;
          if (!r.santiye_id) return santiyesizDahil;
          return izinliSantiyeler.has(r.santiye_id);
        });
      setSilinenler(filtreli);
    } catch { /* sessiz */ }
  }

  // Aktif işler: gecici_kabul_tarihi BOŞ olan (kesin kabul/tasfiye/devir de yok)
  const aktifIsler = rows.filter((r) => {
    const s = r.santiyeler;
    const bitmis = !!(s?.gecici_kabul_tarihi || s?.kesin_kabul_tarihi || s?.tasfiye_tarihi || s?.devir_tarihi);
    return !bitmis;
  });

  // Geçici kabulü yapılmış işler: gecici_kabul_tarihi DOLU olan tüm işler
  // (kesin kabul ve diğer bitiş tarihleri olsun ya da olmasın — geçici kabul almışsa burada)
  const geciciKabulYapilmisIsler = rows.filter((r) => {
    const s = r.santiyeler;
    return !!s?.gecici_kabul_tarihi;
  });

  // Hangi sekme aktifse, o sekmenin listesi üzerinden arama yap
  const aktifBazList = sekme === "gecici-kabul" ? geciciKabulYapilmisIsler : aktifIsler;
  const filtrelenmis = aktifBazList.filter((r) => {
    if (!arama.trim()) return true;
    const q = trAramaNormalize(arama);
    const text = trAramaNormalize([
      r.santiyeler?.is_adi, r.sicil_no,
      r.baslangic_tarihi ? formatTarih(r.baslangic_tarihi) : null,
      r.santiyeler?.is_grubu,
    ].filter(Boolean).join(" "));
    return text.includes(q);
  });

  // Türkçe karakter dönüşümü (PDF için)
  function tr(s: string): string {
    return s.replace(/ğ/g,"g").replace(/Ğ/g,"G").replace(/ü/g,"u").replace(/Ü/g,"U")
      .replace(/ş/g,"s").replace(/Ş/g,"S").replace(/ö/g,"o").replace(/Ö/g,"O")
      .replace(/ç/g,"c").replace(/Ç/g,"C").replace(/ı/g,"i").replace(/İ/g,"I").replace(/—/g,"-").replace(/✕/g,"x");
  }

  // yatan_prim altındaki silik gri rakam — tabloda ve PDF'te aynı değer çıkması için tek helper
  // Sonuç: o satırdaki bordro tahmini (manuel + otomatik atama gün × günlük ücret),
  // sonAy (en son veri girilen ay) sonrasındaki ayları kapsar.
  function bordroToplamHesapla(row: IscilikTakibiWithSantiye): number {
    const santiyeId = row.santiye_id;
    if (!santiyeId) return 0;
    let bordroToplam = 0;
    const sonAy = iscilikSonAyMap.get(row.id) ?? null;
    const ayYilNum = (s: string): number => {
      if (!s) return 0;
      const mm = s.match(/^(\d{1,2})\.(\d{4})$/);
      if (mm) return parseInt(mm[2]) * 100 + parseInt(mm[1]);
      const iso = s.match(/^(\d{4})-(\d{2})/);
      if (iso) return parseInt(iso[1]) * 100 + parseInt(iso[2]);
      return 0;
    };
    const sonAyNum = sonAy ? ayYilNum(sonAy) : 0;
    const santiyeAtamalari = atamalar.filter((a) => a.santiye_id === santiyeId);
    const dahilEdilen = new Set<string>();
    const personelUcret = (personelId: string, ayStr: string, yil: number): number => {
      const brut = brutUcretForAy(brutUcretGecmisi, personelId, ayStr);
      if (brut > 0) return brut;
      return gunlukUcretler.find((u) => u.yil === yil)?.ucret ?? 0;
    };
    // 1) Manuel girişler — sonAy'dan sonra (BORDRO KURALI: 30'da tavanla)
    for (const m of manuelGunler) {
      if (m.santiye_id !== santiyeId) continue;
      const mAyNum = ayYilNum(m.ay);
      if (sonAyNum > 0 && mAyNum <= sonAyNum) continue;
      const yil = parseInt(m.ay.split("-")[0], 10);
      const ucret = personelUcret(m.personel_id, m.ay, yil);
      if (ucret > 0) {
        // Ay 31 çekse de 30'da tavanla; Şubat'ta tam ay (28/29) → 30
        let bordroGun = Math.min(m.gun, 30);
        const ayNo = parseInt(m.ay.split("-")[1], 10);
        if (ayNo === 2) {
          const subatGunSayisi = new Date(yil, ayNo, 0).getDate();
          if (m.gun >= subatGunSayisi) bordroGun = 30;
        }
        bordroToplam += aylikBrutTutar(brutUcretGecmisi, m.personel_id, m.ay, bordroGun, gunlukUcretler.find((u) => u.yil === yil)?.ucret ?? 0, atamalar, santiyeId);
        dahilEdilen.add(`${m.personel_id}|${m.ay}`);
      }
    }
    // 2) Doğal hesap (atama tarihlerinden)
    const bugun = new Date();
    const buYilAy = `${bugun.getFullYear()}-${String(bugun.getMonth() + 1).padStart(2, "0")}`;
    const buYilAyNum = ayYilNum(buYilAy);
    if (santiyeAtamalari.length > 0 && buYilAyNum > sonAyNum) {
      const baslangic = sonAyNum > 0 ? sonAyNum + 1 : (() => {
        let enErken = Infinity;
        for (const a of santiyeAtamalari) {
          const aNum = ayYilNum(a.baslangic_tarihi.slice(0, 7));
          if (aNum < enErken) enErken = aNum;
        }
        return enErken === Infinity ? buYilAyNum : enErken;
      })();
      let yil = Math.floor(baslangic / 100);
      let ay = baslangic % 100;
      if (ay === 0) { yil -= 1; ay = 12; }
      while (yil * 100 + ay <= buYilAyNum) {
        const ayStr = `${yil}-${String(ay).padStart(2, "0")}`;
        const ayHesap = gunHesaplaAyBazli(santiyeAtamalari, ayStr);
        for (const [pId, sMap] of ayHesap) {
          const gun = sMap.get(santiyeId) ?? 0;
          if (gun <= 0) continue;
          if (dahilEdilen.has(`${pId}|${ayStr}`)) continue;
          const ucret = personelUcret(pId, ayStr, yil);
          if (ucret > 0) bordroToplam += aylikBrutTutar(brutUcretGecmisi, pId, ayStr, gun, gunlukUcretler.find((u) => u.yil === yil)?.ucret ?? 0, atamalar, santiyeId);
        }
        ay += 1;
        if (ay > 12) { ay = 1; yil += 1; }
      }
    }
    return bordroToplam;
  }

  // Kalan keşfin alacağı TAHMİNİ fiyat farkı.
  //   kalan keşif = (sözleşme bedeli + keşif artışı) − tamamlanan keşif
  //   tahmini FF  = kalan keşif × (son hakediş fiyat farkı ÷ son hakediş bedeli)
  // Oran işin ORTALAMASI değil EN SON hakedişin oranıdır: fiyat farkı Yi-ÜFE ile hakediş
  // hakediş yükseldiğinden ortalama, kalan işi ciddi biçimde eksik tahmin ediyor.
  // Netsim verisi yoksa, son hakedişte fiyat farkı alınmamışsa veya keşif bittiyse → 0.
  // HAM tahmin: hesap dışı bırakılmış olsa bile hesaplanır — hücrede üzeri çizili olarak
  // gösterilebilsin diye. Prime giren değer için tahminiFiyatFarkiHesapla() kullanılır.
  function tahminiFiyatFarkiHam(row: IscilikTakibiWithSantiye): number {
    const sh = row.santiye_id ? sonHakedisMap.get(row.santiye_id) : undefined;
    if (!sh || sh.kesif <= 0 || sh.fark <= 0) return 0;
    const bedel = row.santiyeler?.sozlesme_bedeli ?? 0;
    const kesif = row.kesif_artisi ?? 0;
    const gerceklesen = row.santiyeler?.sozlesme_fiyatlariyla_gerceklesen ?? 0;
    const kalanKesif = bedel + kesif - gerceklesen;
    if (kalanKesif <= 0) return 0;
    return kalanKesif * (sh.fark / sh.kesif);
  }

  // Prime GİREN tahmini fiyat farkı. Sütun başlıktan kapatıldıysa 0.
  function tahminiFiyatFarkiHesapla(row: IscilikTakibiWithSantiye): number {
    if (tahminiFFKapali) return 0;
    return tahminiFiyatFarkiHam(row);
  }

  // Yatması Gereken Prim = (sözleşme bedeli + keşif artışı + fiyat farkı + TAHMİNİ fiyat farkı)
  // × işçilik oranı / 100. Tabloda, PDF'te, Excel'de ve toplam satırında tek kaynak burasıdır.
  function yatacakPrimHesapla(row: IscilikTakibiWithSantiye): number {
    const bedel = row.santiyeler?.sozlesme_bedeli ?? 0;
    const kesif = row.kesif_artisi ?? 0;
    const ff = row.fiyat_farki ?? 0;
    const oran = row.santiyeler?.asgari_iscilik_orani ?? 0;
    return (bedel + kesif + ff + tahminiFiyatFarkiHesapla(row)) * oran / 100;
  }

  // Kalan Prim = Yatması Gereken − Yatan Prim − Tahmini Bordro.
  // Yatması gereken 0 ise (işçilik oranı/sözleşme bedeli tanımsız) hesap anlamsız → null.
  function kalanPrimHesapla(row: IscilikTakibiWithSantiye): number | null {
    const yatacak = yatacakPrimHesapla(row);
    if (yatacak === 0) return null;
    return yatacak - (row.yatan_prim ?? 0) - bordroToplamHesapla(row);
  }

  // Tabloda, PDF'te ve Excel'de AYNI değerin çıkması için tek kapı.
  // tahmini_bordro ve kalan_prim component state'ine (atama/manuel gün/ücret) bağlı
  // olduğundan module-level COLUMNS.getValue ile hesaplanamaz; diğerleri getValue'ya düşer.
  function hucreDegeri(row: IscilikTakibiWithSantiye, col: ColDef): string {
    if (col.key === "tahmini_bordro") {
      const b = bordroToplamHesapla(row);
      return b > 0 ? formatPara(b) : "—";
    }
    if (col.key === "kalan_prim") {
      const k = kalanPrimHesapla(row);
      return k === null ? "—" : formatPara(k);
    }
    if (col.key === "tahmini_fiyat_farki") {
      const ham = tahminiFiyatFarkiHam(row);
      if (ham <= 0) return "—";
      // Sütun kapalıysa rakam yine yazılır ama başına çarpı konur (PDF/Excel'de de görünsün).
      return tahminiFFKapali ? `✕ ${formatPara(ham)}` : formatPara(ham);
    }
    // Aşağıdaki ikisi tahmini fiyat farkını içerdiği için module-level formüle bırakılamaz.
    if (col.key === "yatmasi_gereken_prim") {
      const y = yatacakPrimHesapla(row);
      return y > 0 ? formatPara(y) : "—";
    }
    if (col.key === "yatan_prim_yuzde") {
      const y = yatacakPrimHesapla(row);
      if (y === 0) return "—";
      return `%${(((row.yatan_prim ?? 0) / y) * 100).toFixed(2)}`;
    }
    return col.getValue(row);
  }

  function exportPDF() {
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.text("Iscilik Takibi", 14, 15);
    doc.setFontSize(8);
    doc.setFont("helvetica", "normal");
    doc.text(`Tarih: ${formatTarih(new Date().toISOString().slice(0, 10))}`, 14, 21);

    // PDF'den gizlenecek sütunlar
    const gizle = GIZLI_SUTUNLAR;
    const pdfColumns = COLUMNS.filter((c) => !gizle.has(c.key));

    const headers = pdfColumns.map((c) => tr(c.label.replace(/\n/g, " ")));
    // Body: tahmini bordro ve kalan prim tablodakiyle aynı olsun diye hucreDegeri'nden geçer.
    const body = filtrelenmis.map((r) => pdfColumns.map((c) => tr(hucreDegeri(r, c))));

    // Kalan prim ve iş bitim tarihi sütun index'leri
    const kalanPrimIdx = pdfColumns.findIndex((c) => c.key === "kalan_prim");
    const bitimTarihiIdx = pdfColumns.findIndex((c) => c.key === "is_bitim_tarihi");

    // Toplam satırı için veri hesapla
    let kesifT = 0, fiyatFarkiT = 0, tahminiFFT = 0, yatmasiGerekenT = 0, yatanT = 0, tahminiBordroT = 0, kalanT = 0, toplamSonVeriT = 0;
    for (const row of filtrelenmis) {
      const kesif = row.kesif_artisi ?? 0;
      const ff = row.fiyat_farki ?? 0;
      const yatacak = yatacakPrimHesapla(row);
      const tahminiBordro = bordroToplamHesapla(row);
      kesifT += kesif;
      fiyatFarkiT += ff;
      tahminiFFT += tahminiFiyatFarkiHesapla(row);
      yatmasiGerekenT += yatacak;
      yatanT += (row.yatan_prim ?? 0);
      tahminiBordroT += tahminiBordro;
      kalanT += (yatacak - (row.yatan_prim ?? 0) - tahminiBordro);
      toplamSonVeriT += (row.toplam_son_veri_tutari ?? 0);
    }
    // PDF'te toplam satırı için her sütunun değerini bul
    const toplamMap: Record<string, string> = {
      kesif_artisi: formatPara(kesifT),
      fiyat_farki: formatPara(fiyatFarkiT),
      tahmini_fiyat_farki: formatPara(tahminiFFT),
      yatmasi_gereken_prim: formatPara(yatmasiGerekenT),
      yatan_prim: formatPara(yatanT),
      tahmini_bordro: formatPara(tahminiBordroT),
      kalan_prim: formatPara(kalanT),
      toplam_son_veri_tutari: formatPara(toplamSonVeriT),
    };
    const toplamSatiri = ["", ...pdfColumns.map((c) => {
      if (c.key === "is_adi") return "TOPLAM";
      return toplamMap[c.key] ?? "";
    })];

    // Sütun bazlı hizalama: is_adi sola, para/computed (tarihler hariç) sağa, sicil_no sağa (dolu ise), diğer ortaya
    const columnStyles: Record<number, { halign: "left" | "right" | "center" }> = {};
    columnStyles[0] = { halign: "center" }; // No
    pdfColumns.forEach((c, i) => {
      const idx = i + 1;
      if (c.key === "is_adi") columnStyles[idx] = { halign: "left" };
      else if (c.key === "sicil_no") columnStyles[idx] = { halign: "right" };
      else if (c.key === "son_veri_girisi_tarihi" || c.key === "taseron_veri_isleme_tarihi" || c.key === "is_bitim_tarihi") columnStyles[idx] = { halign: "center" };
      else if (c.type === "para" || c.computed) columnStyles[idx] = { halign: "right" };
      else columnStyles[idx] = { halign: "center" };
    });

    autoTable(doc, {
      startY: 25,
      head: [["No", ...headers]],
      body: body.map((row, i) => [String(i + 1), ...row]),
      foot: [toplamSatiri],
      styles: { fontSize: 5, cellPadding: 1 },
      headStyles: { fillColor: [30, 58, 95], fontSize: 5 },
      footStyles: { fillColor: [226, 232, 240], textColor: [30, 58, 95], fontStyle: "bold", fontSize: 5 },
      alternateRowStyles: { fillColor: [241, 245, 249] },
      columnStyles,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      didParseCell: (data: any) => {
        // HEAD ve FOOT satırlarında da columnStyles hizalamasını zorla uygula
        if (data.section === "head" || data.section === "foot") {
          const colIdx = data.column.index;
          if (colIdx === 0) {
            data.cell.styles.halign = "center";
          } else {
            const c = pdfColumns[colIdx - 1];
            if (c) {
              if (c.key === "is_adi") data.cell.styles.halign = "left";
              else if (c.key === "sicil_no") data.cell.styles.halign = "right";
              else if (c.key === "son_veri_girisi_tarihi" || c.key === "taseron_veri_isleme_tarihi" || c.key === "is_bitim_tarihi") data.cell.styles.halign = "center";
              else if (c.type === "para" || c.computed) data.cell.styles.halign = "right";
              else data.cell.styles.halign = "center";
            }
          }
          return;
        }
        if (data.section !== "body") return;
        const row = filtrelenmis[data.row.index];
        if (!row) return;
        const colIdx = data.column.index - 1; // -1 çünkü ilk sütun "No"

        // Kalan prim renklendirmesi
        if (colIdx === kalanPrimIdx) {
          const kalan = kalanPrimHesapla(row);
          if (kalan !== null && kalan < 0) data.cell.styles.textColor = [220, 38, 38];
          else if (kalan !== null && kalan > 0) { data.cell.styles.textColor = [22, 163, 74]; data.cell.styles.fontStyle = "bold"; }
        }

        // İş bitim tarihi renklendirmesi
        if (colIdx === bitimTarihiIdx) {
          let bitimStr: string | null = null;
          if (row.santiyeler?.sure_uzatimli_tarih) {
            // Süre uzatımı olan işlerde nihai (uzatımlı) bitiş tarihi öncelikli (tablo ile tutarlı).
            bitimStr = row.santiyeler.sure_uzatimli_tarih;
          } else if (row.baslangic_tarihi && row.sure_text) {
            const toplam = row.sure_text.split("+").reduce((t: number, s: string) => t + (parseInt(s.trim()) || 0), 0);
            if (toplam > 0) {
              const d = new Date(row.baslangic_tarihi);
              d.setDate(d.getDate() + toplam - 1);
              bitimStr = d.toISOString().split("T")[0];
            }
          } else {
            bitimStr = row.santiyeler?.is_bitim_tarihi ?? null;
          }
          if (bitimStr) {
            const kalanGun = Math.ceil((new Date(bitimStr).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
            // Süre geçmiş → kırmızı; 30 gün ve altı kalmış → turuncu; fazlası → normal (tablo ile aynı).
            if (kalanGun < 0) data.cell.styles.textColor = [220, 38, 38];
            else if (kalanGun <= 30) data.cell.styles.textColor = [249, 115, 22];
          }
        }
      },
    });
    doc.save("iscilik-takibi.pdf");
  }

  function exportExcel() {
    const gizle = GIZLI_SUTUNLAR;
    const excelColumns = COLUMNS.filter((c) => !gizle.has(c.key));
    const headers = ["No", ...excelColumns.map((c) => c.label.replace(/\n/g, " "))];
    const data = filtrelenmis.map((r, i) => [i + 1, ...excelColumns.map((c) => hucreDegeri(r, c))]);

    // Toplam satırı
    let kesifT = 0, fiyatFarkiT = 0, tahminiFFT = 0, yatmasiGerekenT = 0, yatanT = 0, tahminiBordroT = 0, kalanT = 0, toplamSonVeriT = 0;
    for (const row of filtrelenmis) {
      const kesif = row.kesif_artisi ?? 0;
      const ff = row.fiyat_farki ?? 0;
      const yatacak = yatacakPrimHesapla(row);
      const tahminiBordro = bordroToplamHesapla(row);
      kesifT += kesif;
      fiyatFarkiT += ff;
      tahminiFFT += tahminiFiyatFarkiHesapla(row);
      yatmasiGerekenT += yatacak;
      yatanT += (row.yatan_prim ?? 0);
      tahminiBordroT += tahminiBordro;
      kalanT += (yatacak - (row.yatan_prim ?? 0) - tahminiBordro);
      toplamSonVeriT += (row.toplam_son_veri_tutari ?? 0);
    }
    const toplamMap: Record<string, string> = {
      kesif_artisi: formatPara(kesifT),
      fiyat_farki: formatPara(fiyatFarkiT),
      tahmini_fiyat_farki: formatPara(tahminiFFT),
      yatmasi_gereken_prim: formatPara(yatmasiGerekenT),
      yatan_prim: formatPara(yatanT),
      tahmini_bordro: formatPara(tahminiBordroT),
      kalan_prim: formatPara(kalanT),
      toplam_son_veri_tutari: formatPara(toplamSonVeriT),
    };
    const toplamRow = ["", ...excelColumns.map((c) => {
      if (c.key === "is_adi") return "TOPLAM";
      return toplamMap[c.key] ?? "";
    })];

    const ws = XLSX.utils.aoa_to_sheet([headers, ...data, toplamRow]);
    ws["!cols"] = headers.map((h) => ({ wch: Math.max(h.length + 2, 12) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Iscilik Takibi");
    XLSX.writeFile(wb, "iscilik-takibi.xlsx");
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <ClipboardList size={28} className="text-[#1E3A5F]" />
          <div>
            <h1 className="text-2xl font-bold text-[#1E3A5F]">İşçilik Takibi</h1>
            <p className="text-sm text-gray-500">Şantiye bazlı prim ve veri takibi</p>
        </div>
      </div>
      </div>

      {/* Arama ve Export */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 mb-4">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <Input placeholder="İş adı, sicil no ile ara..." value={arama} onChange={(e) => setArama(e.target.value)} className="pl-9" />
        </div>
        <div className="flex items-center gap-2">
          {/* Mobilde iş adı sabit/kayar toggle — masaüstünde gizli */}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsAdiSabit((v) => !v)}
            className="md:hidden"
            title={isAdiSabit ? "İş adı sütununu serbestçe kaydır" : "İş adı sütununu sabitle"}
          >
            {isAdiSabit ? "🔒 İş Adı Sabit" : "🔓 İş Adı Kayar"}
          </Button>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={exportPDF} disabled={filtrelenmis.length === 0}>
              <FileDown size={16} className="mr-1" /> PDF
            </Button>
            <Button variant="outline" size="sm" onClick={exportExcel} disabled={filtrelenmis.length === 0}>
              <FileSpreadsheet size={16} className="mr-1" /> Excel
            </Button>
          </div>
        </div>
      </div>

      {/* Sekme butonları */}
      <div className="flex gap-2 mb-4">
        <Button variant={sekme === "aktif" ? "default" : "outline"} size="sm"
          onClick={() => setSekme("aktif")} className={sekme === "aktif" ? "bg-[#64748B]" : ""}>
          İşçilik Takibi
        </Button>
        <Button variant={sekme === "gecici-kabul" ? "default" : "outline"} size="sm"
          onClick={() => setSekme("gecici-kabul")}
          className={sekme === "gecici-kabul" ? "bg-[#1E3A5F]" : ""}>
          Geçici Kabulü Yapılmış İşler {geciciKabulYapilmisIsler.length > 0 && `(${geciciKabulYapilmisIsler.length})`}
        </Button>
        <Button variant={sekme === "cop" ? "default" : "outline"} size="sm"
          onClick={() => { setSekme("cop"); loadSilinenler(); }}
          className={sekme === "cop" ? "bg-red-500" : ""}>
          <Trash size={14} className="mr-1" /> Çöp Kutusu {silinenler.length > 0 && `(${silinenler.length})`}
        </Button>
      </div>

      {sekme === "cop" ? (
        /* Çöp Kutusu */
        silinenler.length === 0 ? (
          <div className="text-center py-12 bg-white rounded-lg border border-gray-200">
            <Trash size={40} className="mx-auto text-gray-300 mb-3" />
            <p className="text-gray-500">Çöp kutusu boş.</p>
          </div>
        ) : (
          <div className="bg-white rounded-lg border border-gray-200 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-gray-500">
                  <TableHead className="text-white text-xs px-2">İşin Adı</TableHead>
                  <TableHead className="text-white text-xs px-2">Sicil No</TableHead>
                  <TableHead className="text-white text-xs px-2 text-center">İşlemler</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {silinenler.map((s) => (
                  <TableRow key={s.id} className="text-xs">
                    <TableCell className="px-2 font-medium">{s.santiyeler?.is_adi ?? "—"}</TableCell>
                    <TableCell className="px-2">{sgkBicimle(s.sicil_no) || "—"}</TableCell>
                    <TableCell className="px-2 text-center">
                      <div className="flex items-center justify-center gap-2">
                        <Button variant="outline" size="sm" onClick={() => handleRestore(s.id)} className="text-green-600 border-green-600 hover:bg-green-50">
                          <RotateCcw size={13} className="mr-1" /> Geri Yükle
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => setPermanentDeleteId(s.id)} className="text-red-500 border-red-500 hover:bg-red-50">
                          <Trash2 size={13} className="mr-1" /> Kalıcı Sil
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )
      ) : loading ? (
        <div className="space-y-3">{[...Array(4)].map((_, i) => <div key={i} className="h-10 bg-gray-200 rounded animate-pulse" />)}</div>
      ) : rows.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-lg border border-gray-200">
          <ClipboardList size={48} className="mx-auto text-gray-300 mb-4" />
          <p className="text-gray-500 text-lg">Henüz aktif şantiye yok.</p>
          <p className="text-gray-400 text-sm mt-1">Şantiyeler sekmesinden iş ekleyince burada otomatik görünecek.</p>
        </div>
      ) : (
        <div className="bg-white rounded-lg border border-gray-200 overflow-x-auto">
          {/*
            Önceden rows.length > 16 koşuluyla overflow-y-auto + maxHeight uygulanıyordu.
            Bu, sayfanın main scroll'ı ile birlikte iki dikey scrollbar oluşturuyordu.
            Tek scroll için inner dikey overflow kaldırıldı — sayfa kendiliğinden uzar
            ve dashboard main'in tek scroll'u kullanılır.
          */}
          <Table>
            <TableHeader>
              <TableRow className="bg-[#64748B] hover:bg-[#64748B]">
                <TableHead className="text-white font-semibold text-center text-[10px] px-2 min-w-[32px] max-w-[32px]">No</TableHead>
                {VISIBLE_COLUMNS.map((col) => {
                  const hasTwoLines = col.label.includes("\n");
                  // Sayısal/para sütunları sağa yaslı başlık (body ile aynı eksende)
                  const tarihSutunu = col.key === "is_bitim_tarihi" || col.key === "taseron_veri_isleme_tarihi" || col.key === "son_veri_girisi_tarihi";
                  const sayisal = (col.type === "para" || col.computed) && !tarihSutunu;
                  const basliHizalama = col.key === "is_adi" ? "text-left" : sayisal ? "text-right" : "text-center";
                  const isIsAdi = col.key === "is_adi";
                  const baslikAciklama =
                    col.key === "tahmini_bordro" ? "Son veri girişi yapılan aydan sonraki ayların bordro tahmini (manuel + otomatik atama gün × günlük ücret)"
                    : col.key === "tahmini_fiyat_farki" ? (tahminiFFKapali
                        ? "Tahmini fiyat farkı KAPALI — hiçbir satırda Yatması Gereken Prim'e katılmıyor. Açmak için tıklayın."
                        : "Kalan keşfin alacağı tahmini fiyat farkı: kalan keşif × (Netsim'deki son hakedişin fiyat farkı ÷ hakediş bedeli). Yatması Gereken Prim'e dahildir. Tümünü hesap dışı bırakmak için tıklayın.")
                    : col.key === "yatmasi_gereken_prim" ? "(Sözleşme Bedeli + Keşif Artışı + Fiyat Farkı + Tahmini Fiyat Farkı) × İşçilik Oranı / 100"
                    : col.key === "kalan_prim" ? "Yatması Gereken Prim − Yatan Prim − Tahmini Bordro"
                    : undefined;
                  return (
                    <TableHead key={col.key} title={baslikAciklama}
                      style={isIsAdi && isAdiSabit ? { position: "sticky", left: 0, zIndex: 20, backgroundColor: "#64748B" } : undefined}
                      onClick={col.key === "tahmini_fiyat_farki" ? () => setTahminiFFKapali((v) => !v) : undefined}
                      className={`text-white font-semibold ${basliHizalama} text-[10px] px-1.5 ${hasTwoLines ? "whitespace-pre-line leading-tight" : "whitespace-nowrap"} ${isIsAdi ? `min-w-[180px] max-w-[220px]${isAdiSabit ? " shadow-[2px_0_3px_rgba(0,0,0,0.15)]" : ""}` : "min-w-[52px]"}${
                        // Tahmini FF sütunu başlıktan topluca kapatılır; kapalıyken başlığın
                        // üzeri kırmızı çizili olur, sütunun hesaba girmediği bir bakışta belli olsun.
                        col.key === "tahmini_fiyat_farki" ? ` cursor-pointer select-none hover:bg-[#54627a]${tahminiFFKapali ? " line-through decoration-red-500 decoration-2 text-white/60" : ""}` : ""
                      }`}>
                      {col.label}
                    </TableHead>
                  );
                })}
                <TableHead className="text-white font-semibold text-center text-[10px] px-1 min-w-[30px]"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtrelenmis.map((row, idx) => {
                const gk = row.santiyeler?.gecici_kabul_tarihi;
                const kk = row.santiyeler?.kesin_kabul_tarihi;
                // "Geçici Kabulü Yapılmış İşler" sekmesinde TÜM satırlar pasif sayılır
                // (geçici kabul tarihi formatı 0001-01-01 veya pre-2001 olsa bile).
                // Bu sekmedeyken silik gri stilini her zaman uygula.
                const sekmeGeciciKabul = sekme === "gecici-kabul";
                const isPasif = sekmeGeciciKabul
                  || (!!gk && gk !== "0001-01-01" && new Date(gk).getFullYear() > 2000)
                  || (!!kk && kk !== "0001-01-01" && new Date(kk).getFullYear() > 2000);
                const firmaRengi = row.santiyeler?.yuklenici_firma_id ? firmaRenkMap.get(row.santiyeler.yuklenici_firma_id) : null;
                return (
                <TableRow key={row.id}
                  style={firmaRengi ? { borderLeft: `5px solid ${firmaRengi}` } : undefined}
                  className={`text-xs ${isPasif ? "bg-gray-100 opacity-50" : idx % 2 === 1 ? "bg-slate-100 hover:bg-slate-200" : "hover:bg-gray-50"}`}>
                  <TableCell className="text-center px-2 text-gray-500 min-w-[32px] max-w-[32px]">{idx + 1}</TableCell>
                  {VISIBLE_COLUMNS.map((col) => {
                    const isEditing = editing?.id === row.id && editing?.field === col.key;

                    // Kalan prim renklendirmesi
                    let kalanPrimClass = "";
                    if (col.key === "kalan_prim") {
                      const kalan = kalanPrimHesapla(row);
                      // Kalan prim > 0 → yeşil (yatacak var), < 0 → kırmızı (fazla yatmış).
                      if (kalan !== null && kalan < 0) kalanPrimClass = " text-red-600 font-bold";
                      else if (kalan !== null && kalan > 0) kalanPrimClass = " text-green-600 font-bold";
                    }

                    // İş bitim tarihi renklendirmesi — GÖSTERİLEN tarihe göre (süre uzatımlı tarih öncelikli).
                    let bitimTarihiClass = "";
                    if (col.key === "is_bitim_tarihi") {
                      let bitimStr: string | null = null;
                      if (row.santiyeler?.sure_uzatimli_tarih) {
                        bitimStr = row.santiyeler.sure_uzatimli_tarih;
                      } else if (row.baslangic_tarihi && row.sure_text) {
                        const toplam = row.sure_text.split("+").reduce((t: number, s: string) => t + (parseInt(s.trim()) || 0), 0);
                        if (toplam > 0) {
                          const d = new Date(row.baslangic_tarihi);
                          d.setDate(d.getDate() + toplam - 1);
                          bitimStr = d.toISOString().split("T")[0];
                        }
                      } else {
                        bitimStr = row.santiyeler?.is_bitim_tarihi ?? null;
                      }
                      if (bitimStr) {
                        const kalanGun = Math.ceil((new Date(bitimStr).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
                        // Süre geçmiş → kırmızı; 30 gün ve altı kalmış → turuncu; fazlası → normal.
                        if (kalanGun < 0) bitimTarihiClass = " text-red-600 font-bold";
                        else if (kalanGun <= 30) bitimTarihiClass = " text-orange-500 font-bold";
                      }
                    }

                    // Hizalama önceliği: is_adi → sola, para/computed/sicil_no(doluysa) → sağa, diğer → ortala
                    const sicilNoDolu = col.key === "sicil_no" && !!row.sicil_no;
                    const sagaYasliMi = sicilNoDolu
                      || ((col.type === "para" || col.computed)
                          && col.key !== "son_veri_girisi_tarihi"
                          && col.key !== "taseron_veri_isleme_tarihi"
                          && col.key !== "is_bitim_tarihi");
                    const hizalama = col.key === "is_adi"
                      ? "text-left font-medium max-w-[260px]"
                      : sagaYasliMi
                        ? "text-right tabular-nums"
                        : "text-center";
                    // is_adi için whitespace-normal — iş adı sara sara tam görünsün
                    const wsClass = col.key === "is_adi" ? "whitespace-normal leading-tight" : "whitespace-nowrap";
                    // İş adı sütunu STICKY — yatay kaydırırken sabit kalır (toggle ile kapatılabilir)
                    const isIsAdi = col.key === "is_adi";
                    const stickyStyle = isIsAdi && isAdiSabit ? { position: "sticky" as const, left: 0, zIndex: 5 } : undefined;
                    const stickyCls = isIsAdi && isAdiSabit ? "shadow-[2px_0_3px_rgba(0,0,0,0.15)]" : "";
                    // Sticky hücrenin arka planı satırın rengine göre
                    const stickyBg = isIsAdi && isAdiSabit
                      ? (isPasif ? "bg-gray-100" : idx % 2 === 1 ? "bg-slate-100" : "bg-white")
                      : "";
                    const cellClass = `px-2 ${wsClass} ${stickyCls} ${stickyBg} ${col.editable ? "cursor-pointer hover:bg-blue-50" : ""} ${hizalama}${kalanPrimClass}${bitimTarihiClass}`;

                    if (isEditing) {
                      return (
                        <TableCell key={col.key} style={stickyStyle} className={cellClass}>
                          <Input ref={inputRef}
                            type={col.type === "date" ? "date" : "text"}
                            value={editValue}
                            onChange={(e) => setEditValue(e.target.value)}
                            onBlur={saveEdit}
                            onKeyDown={(e) => { if (e.key === "Enter") saveEdit(); if (e.key === "Escape") setEditing(null); }}
                            title={col.type === "para" ? "Mevcut değerin üzerine ekleyebilirsiniz: 500+100 → 600 (çıkarma için 500-100)" : undefined}
                            className="h-6 text-xs px-1 min-w-[80px]" />
                        </TableCell>
                      );
                    }

                    // İş adına tıklayınca detay sayfasına git. GERÇEK bağlantı (<Link> → <a href>):
                    // böylece sağ tık "Bağlantıyı yeni sekmede aç" diyebiliyor, orta tık / Ctrl+tık da çalışıyor.
                    // prefetch kapalı: tabloda onlarca satır var, hepsinin detayını önden çekmek boşa trafik.
                    if (col.key === "is_adi") {
                      return (
                        <TableCell key={col.key} style={stickyStyle} className={cellClass + " cursor-pointer text-[#1E3A5F] hover:text-[#F97316]"}
                          title={row.santiyeler?.is_adi}>
                          <Link href={`/dashboard/iscilik-takibi/${row.id}`} prefetch={false}
                            className="block w-full text-inherit no-underline">
                            <span className="inline-flex items-start gap-1.5">
                              {firmaRengi && <span className="inline-block w-2 h-2 rounded-full flex-shrink-0 mt-1" style={{ backgroundColor: firmaRengi }} />}
                              <span>{col.getValue(row)}</span>
                            </span>
                          </Link>
                        </TableCell>
                      );
                    }

                    // Fiyat Farkı: Netsim'den geldiyse rakamın YANINA küçük rozet.
                    // (Alt satıra koymak tüm tablonun satır yüksekliğini artırıyordu.)
                    if (col.key === "fiyat_farki" && !isEditing
                        && netsimKaynakli(row.fiyat_farki, row.netsim_fiyat_farki)) {
                      return (
                        <TableCell key={col.key} style={stickyStyle} className={cellClass}
                          onClick={() => col.editable ? handleCellClick(row, col) : undefined}>
                          <span className="relative inline-flex items-center justify-end">
                            {hucreDegeri(row, col)}
                            <NetsimRozet className="absolute -right-3.5" />
                          </span>
                        </TableCell>
                      );
                    }

                    // Sözleşme Bedeli'nin altında küçük gri TAMAMLANAN KEŞİF.
                    // Kesinleşmiş sözleşme tutarıyla karışmasın diye silik ve bir punto küçük.
                    if (col.key === "sozlesme_bedeli") {
                      const gerceklesen = row.santiyeler?.sozlesme_fiyatlariyla_gerceklesen ?? null;
                      return (
                        <TableCell key={col.key} style={stickyStyle} className={cellClass}>
                          {/* Rozet AKIŞIN DIŞINDA (absolute): akış içinde olsaydı alttaki gri
                              rakamı sola itip üstteki sözleşme bedeliyle hizasını bozardı.
                              Hücrenin px-2 dolgusunun dışına birkaç piksel taşar. */}
                          <div className="relative flex flex-col items-end leading-tight">
                            <span>{hucreDegeri(row, col)}</span>
                            {gerceklesen != null && gerceklesen > 0 && (
                              <span className="text-[11px] text-gray-400"
                                title="Tamamlanan keşif (sözleşme fiyatlarıyla gerçekleşen)">
                                {formatPara(gerceklesen)}
                              </span>
                            )}
                            {gerceklesen != null && gerceklesen > 0 && netsimKaynakli(gerceklesen, row.santiyeler?.netsim_gerceklesen) && (
                              <NetsimRozet className="absolute -right-3.5 bottom-0.5" />
                            )}
                          </div>
                        </TableCell>
                      );
                    }

                    // Tahmini Bordro: son veri girişinden sonraki ayların bordro tahmini.
                    // (Önceden Yatan Prim hücresinin altında silik gri yazıyordu — artık kendi sütunu.)
                    // Tahmini fiyat farkı: kesinleşmiş tutar değil → tahmini bordro gibi bir punto
                    // küçük ve silik. Tooltip'te oranın hangi hakedişten geldiği yazar.
                    if (col.key === "tahmini_fiyat_farki") {
                      const sh = row.santiye_id ? sonHakedisMap.get(row.santiye_id) : undefined;
                      const bedel = row.santiyeler?.sozlesme_bedeli ?? 0;
                      const kesifArt = row.kesif_artisi ?? 0;
                      const kalanKesif = bedel + kesifArt - (row.santiyeler?.sozlesme_fiyatlariyla_gerceklesen ?? 0);
                      const ham = tahminiFiyatFarkiHam(row);
                      const ipucu = ham > 0 && sh
                        ? `Kalan keşif: ${formatPara(kalanKesif)}\n`
                          + `Oran: %${((sh.fark / sh.kesif) * 100).toFixed(2)} (${sh.tarih ? formatTarih(sh.tarih) : "—"} tarihli son hakediş)\n`
                          + `Tahmini FF: ${formatPara(ham)}\n`
                          + (tahminiFFKapali
                            ? "SÜTUN KAPALI — yatması gereken prime katılmıyor. Açmak için sütun başlığına tıklayın."
                            : "Hesaba dahil. Sütun başlığına tıklayarak tümünü hesap dışı bırakabilirsiniz.")
                        : "Netsim'de hakediş/fiyat farkı verisi yok ya da keşif tamamlanmış";
                      return (
                        <TableCell key={col.key} style={stickyStyle} title={ipucu}
                          className={cellClass + " text-[11px] "
                            + (tahminiFFKapali ? "text-gray-300 line-through decoration-red-400" : "text-gray-400")}>
                          {hucreDegeri(row, col)}
                        </TableCell>
                      );
                    }
                    if (col.key === "tahmini_bordro") {
                      const sonAy = iscilikSonAyMap.get(row.id) ?? null;
                      return (
                        // Kesinleşmiş tutar değil, tahmin → satırın geri kalanından bir punto
                        // küçük ve silik gri (eski Yatan Prim altındaki gri rakamın devamı).
                        <TableCell key={col.key} style={stickyStyle} className={cellClass + " text-[11px] text-gray-400"}
                          title={`${sonAy ? `${sonAy} sonrası ` : ""}bordro tahmini (manuel + otomatik atama gün × günlük ücret)`}>
                          {hucreDegeri(row, col)}
                        </TableCell>
                      );
                    }

                    return (
                      <TableCell key={col.key} style={stickyStyle} className={cellClass}
                        onClick={() => col.editable ? handleCellClick(row, col) : undefined}>
                        {hucreDegeri(row, col)}
                      </TableCell>
                    );
                  })}
                  {/* Silme butonu — bordroda aktif personel varsa kilit ikonu, tıklanınca uyarı */}
                  <TableCell className="text-center px-1">
                    {ySil && (() => {
                      const aktifPersonel = atamalar.filter(
                        (a) => a.santiye_id === row.santiye_id && !a.bitis_tarihi,
                      ).length;
                      if (aktifPersonel > 0) {
                        return (
                          <button
                            onClick={() => setDeleteId(row.id)}
                            className="text-gray-300 hover:text-amber-500 p-0.5 cursor-help"
                            title={`Bordro takibinde ${aktifPersonel} aktif personel atanmış — silmek için önce çıkarın`}
                          >
                            <Trash2 size={13} />
                          </button>
                        );
                      }
                      return (
                        <button onClick={() => setDeleteId(row.id)} className="text-gray-300 hover:text-red-500 p-0.5" title="Sil">
                          <Trash2 size={13} />
                        </button>
                      );
                    })()}
                  </TableCell>
                </TableRow>
                );
              })}
              {/* Toplam satırı — Sözleşme Bedeli hariç tüm tutarların toplamı */}
              {(() => {
                let kesifT = 0, fiyatFarkiT = 0, tahminiFFT = 0, yatmasiGerekenT = 0, yatanT = 0, tahminiBordroT = 0, kalanT = 0, toplamSonVeriT = 0;
                for (const row of filtrelenmis) {
                  const kesif = row.kesif_artisi ?? 0;
                  const ff = row.fiyat_farki ?? 0;
                  const yatacak = yatacakPrimHesapla(row);
                  const tahminiBordro = bordroToplamHesapla(row);
                  kesifT += kesif;
                  fiyatFarkiT += ff;
                  tahminiFFT += tahminiFiyatFarkiHesapla(row);
                  yatmasiGerekenT += yatacak;
                  yatanT += (row.yatan_prim ?? 0);
                  tahminiBordroT += tahminiBordro;
                  kalanT += (yatacak - (row.yatan_prim ?? 0) - tahminiBordro);
                  toplamSonVeriT += (row.toplam_son_veri_tutari ?? 0);
                }
                // Her VISIBLE_COLUMN için TOPLAM satırı değeri
                const toplamDegerMap: Record<string, { deger: string; hizalama: "left" | "right" | "center" }> = {
                  is_adi: { deger: "TOPLAM", hizalama: "left" },
                  sozlesme_bedeli: { deger: "—", hizalama: "center" },
                  kesif_artisi: { deger: formatPara(kesifT), hizalama: "right" },
                  fiyat_farki: { deger: formatPara(fiyatFarkiT), hizalama: "right" },
                  tahmini_fiyat_farki: { deger: formatPara(tahminiFFT), hizalama: "right" },
                  yatmasi_gereken_prim: { deger: formatPara(yatmasiGerekenT), hizalama: "right" },
                  yatan_prim: { deger: formatPara(yatanT), hizalama: "right" },
                  tahmini_bordro: { deger: formatPara(tahminiBordroT), hizalama: "right" },
                  kalan_prim: { deger: formatPara(kalanT), hizalama: "right" },
                  is_bitim_tarihi: { deger: "", hizalama: "center" },
                  taseron_veri_isleme_tarihi: { deger: "", hizalama: "center" },
                  son_veri_girisi_tarihi: { deger: "", hizalama: "center" },
                  toplam_son_veri_tutari: { deger: formatPara(toplamSonVeriT), hizalama: "right" },
                };
                return (
                  <TableRow
                    style={{ borderLeft: "5px solid transparent" }}
                    className="text-xs bg-[#1E3A5F]/10 border-t-2 border-[#1E3A5F] hover:bg-[#1E3A5F]/10">
                    <TableCell className="text-center px-2 text-[#1E3A5F] whitespace-nowrap min-w-[32px] max-w-[32px]">—</TableCell>
                    {VISIBLE_COLUMNS.map((col) => {
                      const d = toplamDegerMap[col.key] ?? { deger: "", hizalama: "center" as const };
                      const hCls = d.hizalama === "left" ? "text-left font-bold" : d.hizalama === "right" ? "text-right tabular-nums" : "text-center";
                      const textCls = d.deger === "—" ? "text-gray-400" : "text-[#1E3A5F]";
                      const isIsAdi = col.key === "is_adi";
                      const stickyStyle = isIsAdi && isAdiSabit
                        ? { position: "sticky" as const, left: 0, zIndex: 5, backgroundColor: "#dde3ed" }
                        : undefined;
                      const stickyShadow = isIsAdi && isAdiSabit ? " shadow-[2px_0_3px_rgba(0,0,0,0.15)]" : "";
                      return (
                        <TableCell key={col.key} style={stickyStyle} className={`px-2 whitespace-nowrap ${hCls} ${textCls}${stickyShadow}`}>
                          {d.deger}
                        </TableCell>
                      );
                    })}
                    <TableCell className="px-1" />
                  </TableRow>
                );
              })()}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Çöp kutusuna taşıma onayı */}
      <AlertDialog open={!!deleteId} onOpenChange={() => setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Çöp kutusuna taşımak istediğinize emin misiniz?</AlertDialogTitle>
            <AlertDialogDescription>Veriler silinmez, çöp kutusundan geri yükleyebilirsiniz.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>İptal</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-red-500 hover:bg-red-600">Çöp Kutusuna Taşı</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Kalıcı silme onayı */}
      <AlertDialog open={!!permanentDeleteId} onOpenChange={() => setPermanentDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Kalıcı olarak silmek istediğinize emin misiniz?</AlertDialogTitle>
            <AlertDialogDescription>Bu işlem geri alınamaz. Tüm aylık veriler de silinecektir.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>İptal</AlertDialogCancel>
            <AlertDialogAction onClick={handlePermanentDelete} className="bg-red-500 hover:bg-red-600">Kalıcı Sil</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

    </div>
  );
}
