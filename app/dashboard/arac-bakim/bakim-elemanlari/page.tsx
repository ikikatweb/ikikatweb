// Araç Bakım → Bakım Elemanları
// Her aracın kartına yazılmış önerilen bakım elemanlarını TEK listede gösterir:
// hangi araçta hangi filtre numarası kayıtlı, hangisi hiç doldurulmamış.
//
// Sıralama: FİRMA (firmalar.sira_no) → firma içinde CİNS (Tanımlamalar > arac_cinsi
// sırası) → plaka. Araç Listesi sayfasıyla birebir aynı kural — iki liste yan yana
// açıldığında araçlar aynı yerde dursun.
//
// HÜCREYE TIKLAYINCA YAZILIR ("duzenle" yetkisi olanlar için). Filtre numaraları
// yetkili servisten toplu geliyor; 50 araç için araç kartını tek tek açmak yerine
// listede sırayla yazılıyor. Yazılan yer aracın kendi kartıdır (araclar.bakim_elemanlari),
// yani Yönetim > Araçlar > Bakım sekmesi ile AYNI veri — iki kopya yok.
//
// Kapsam: ÖZ MAL araçlar — bakım kaydı yalnız bu araçlara giriliyor
// (bkz. arac-bakim/page.tsx ve arac-listesi/page.tsx aynı kapsamı kullanıyor).
"use client";

import { useEffect, useState, useMemo, useCallback, useSyncExternalStore } from "react";
import { getAraclar, updateArac } from "@/lib/supabase/queries/araclar";
import { getTanimlamalar } from "@/lib/supabase/queries/tanimlamalar";
import { useAuth, useOturumFiltresi } from "@/hooks";
import type { AracWithRelations, BakimElemani, Tanimlama } from "@/lib/supabase/types";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, sadeceDugmeyleKapan } from "@/components/ui/dialog";
import { Wrench, Search, FileDown, FileSpreadsheet } from "lucide-react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";
import { trAramaNormalize } from "@/lib/utils/isim";
import toast from "react-hot-toast";
import { toastSuresi } from "@/lib/utils/toast-sure";

// Bu uzunluğu aşan değer hücrede kısaltılır (üç nokta) ve tıklanınca açılır.
// Parça numaraları 10-15 karakter; yağ şartnamesi 60-100 karakter oluyor.
const UZUN_ESIK = 30;

const selectClass = "h-9 rounded-lg border border-input bg-white px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/50";

type Satir = {
  arac: AracWithRelations;
  aracAdi: string;
  firmaAdi: string;
  elemanlar: BakimElemani[];
};

// PDF gövdesi helvetica: Türkçe harfler bozuk çıkıyor, karşılıklarına çevriliyor
// (kardeş sayfalarla aynı yöntem).
function tr(s: string): string {
  return s
    .replace(/ğ/g, "g").replace(/Ğ/g, "G").replace(/ü/g, "u").replace(/Ü/g, "U")
    .replace(/ş/g, "s").replace(/Ş/g, "S").replace(/ı/g, "i").replace(/İ/g, "I")
    .replace(/ö/g, "o").replace(/Ö/g, "O").replace(/ç/g, "c").replace(/Ç/g, "C");
}

// Dar ekran mı? useSyncExternalStore: efekt içinde setState yok (lint kuralı),
// sunucuda masaüstü kabul edilir. Telefonda hücre kutusu, yanda sabit duran plaka
// sütununun altına giriyor ve yazılanın ilk harfleri görünmüyordu; orada yazma
// penceresi açılıyor.
function useDarEkran(): boolean {
  return useSyncExternalStore(
    (degisti) => {
      const m = window.matchMedia("(max-width: 639px)");
      m.addEventListener("change", degisti);
      return () => m.removeEventListener("change", degisti);
    },
    () => window.matchMedia("(max-width: 639px)").matches,
    () => false,
  );
}

export default function BakimElemanlariPage() {
  const darEkran = useDarEkran();
  // Yetki Ayarları'da "Araç Bakım > Bakım Elemanları" satırı bu anahtarı yönetir.
  const { hasPermission } = useAuth();
  const yGoruntule = hasPermission("arac-bakim-bakim-elemanlari", "goruntule");
  // Hücreye yazma ayrı yetki: liste herkese açık olabilir, yazma olmayabilir.
  const yDuzenle = hasPermission("arac-bakim-bakim-elemanlari", "duzenle");

  const [loading, setLoading] = useState(true);
  const [araclar, setAraclar] = useState<AracWithRelations[]>([]);
  // Filtreler oturum-içi: F5'te korunur, sayfadan çıkıp dönünce sıfırlanır.
  const [arama, setArama] = useOturumFiltresi("bakim-elemanlari:arama", "");
  const [durumFiltre, setDurumFiltre] = useOturumFiltresi<"tumu" | "aktif" | "pasif">("bakim-elemanlari:durum", "aktif");
  const [elemanFiltre, setElemanFiltre] = useOturumFiltresi<"tumu" | "dolu" | "bos">("bakim-elemanlari:eleman", "tumu");
  // Kısaltılmış hücrelerden AÇIK olanı: "aracId:sütunAnahtarı". Uzun değer (motor yağı
  // şartnamesi) sütunu şişiriyordu; kısaltılıp tıklanınca açılıyor. Masaüstünde fare
  // ile üstünde durmak da yeter (title), telefonda dokunmak/basılı tutmak açar.
  const [acikHucre, setAcikHucre] = useState<string | null>(null);
  // Yazılmakta olan hücre: hangi araç, hangi sütun + o anki metin.
  const [duzenlenen, setDuzenlenen] = useState<{ anahtar: string; arac: AracWithRelations; sutunAd: string } | null>(null);
  const [taslak, setTaslak] = useState("");
  const [kaydediyor, setKaydediyor] = useState(false);

  // Cins sırası Tanımlamalar'dan gelir, alfabetik değil: kullanıcı kamyonu greyderden
  // önce görmek istediğinde oradan sıralıyor. Tanımlama okunamazsa sıralama çökmesin,
  // cinsler en sona düşer (999) ve liste plakaya göre dizilir.
  const [cinsSiralama, setCinsSiralama] = useState<Map<string, number>>(new Map());

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [ar, cinsler] = await Promise.all([
        getAraclar(),
        getTanimlamalar("arac_cinsi").catch(() => [] as Tanimlama[]),
      ]);
      setAraclar((ar as AracWithRelations[]) ?? []);
      setCinsSiralama(new Map((cinsler ?? []).map((t, i) => [t.deger, t.sira_no ?? i])));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadData(); }, [loadData]);

  const satirlar = useMemo<Satir[]>(() => {
    return araclar
      .filter((a) => a.tip === "ozmal")
      // PERİYODİK BAKIM GEREKMEYEN ARAÇ BU LİSTEYE GİRMEZ (dorse, römork).
      // Yalnız AÇIKÇA false olan elenir: alanı hiç seçilmemiş (null) araç, forma
      // uğramadan eklendiği için sessizce bakım takibinden düşmesin.
      .filter((a) => a.periyodik_bakim !== false)
      .map((a) => ({
        arac: a,
        aracAdi: [a.marka, a.model].filter(Boolean).join(" "),
        firmaAdi: a.firmalar?.firma_adi ?? "Firma atanmamış",
        // Değeri boş satır listelenmez: "Polen filtresi —" kullanıcıya bir şey söylemiyor.
        elemanlar: (a.bakim_elemanlari ?? []).filter((x) => x && x.deger && String(x.deger).trim()),
      }))
      // Sıra numarası olmayan firma/cins en sona. Aynı sıra numaralı iki firma olursa
      // ada göre ayrılır, yoksa sıra her yüklemede değişebilirdi.
      .sort((x, y) => {
        const fx = x.arac.firmalar?.sira_no ?? 9999, fy = y.arac.firmalar?.sira_no ?? 9999;
        if (fx !== fy) return fx - fy;
        const fad = x.firmaAdi.localeCompare(y.firmaAdi, "tr");
        if (fad !== 0) return fad;
        const cx = cinsSiralama.get(x.arac.cinsi ?? "") ?? 999, cy = cinsSiralama.get(y.arac.cinsi ?? "") ?? 999;
        if (cx !== cy) return cx - cy;
        return x.arac.plaka.localeCompare(y.arac.plaka, "tr");
      });
  }, [araclar, cinsSiralama]);

  const filtrelenmis = useMemo(() => {
    const q = trAramaNormalize(arama.trim());
    return satirlar.filter((s) => {
      if (durumFiltre !== "tumu") {
        const aktif = (s.arac.durum ?? "aktif") === "aktif";
        if (durumFiltre === "aktif" && !aktif) return false;
        if (durumFiltre === "pasif" && aktif) return false;
      }
      if (elemanFiltre === "dolu" && s.elemanlar.length === 0) return false;
      if (elemanFiltre === "bos" && s.elemanlar.length > 0) return false;
      if (!q) return true;
      // Parça numarasından da aranabilsin: elinde numara olan "bu hangi araçta?" diye sorar.
      const havuz = [
        s.arac.plaka, s.aracAdi, s.arac.cinsi ?? "", s.firmaAdi,
        ...s.elemanlar.flatMap((x) => [x.ad, x.deger]),
      ].join(" ");
      return trAramaNormalize(havuz).includes(q);
    });
  }, [satirlar, arama, durumFiltre, elemanFiltre]);

  // SÜTUNLAR VERİDEN TÜRETİLİR. Eleman adları serbest metin olduğu için sabit sütun
  // yazılamaz: bir araçta şanzıman filtresi, ötekinde hava kurutucu olabiliyor.
  // Sıra: alışılmış beşli önde, kullanıcının eklediği diğerleri arkada (alfabetik).
  // TÜM araçlardan hesaplanır, süzülmüşlerden değil — süzgeç değişince sütunlar
  // yer değiştirmesin.
  const ONDE = ["hava filtresi", "yag filtresi", "yakit filtresi", "polen filtresi", "motor yagi"];
  const sutunlar = useMemo(() => {
    // Aynı eleman "Yağ filtresi" ve "yag filtresi" diye iki sütun açmasın: anahtar
    // normalize edilir, başlıkta ilk görülen yazım kullanılır.
    const bulunan = new Map<string, string>();
    for (const s of satirlar) {
      for (const x of s.elemanlar) {
        const ad = (x.ad || "Eleman").trim();
        const anahtar = trAramaNormalize(ad);
        if (!bulunan.has(anahtar)) bulunan.set(anahtar, ad);
      }
    }
    return [...bulunan.entries()]
      .map(([anahtar, ad]) => ({ anahtar, ad }))
      .sort((a, z) => {
        const ia = ONDE.indexOf(a.anahtar), iz = ONDE.indexOf(z.anahtar);
        if (ia !== -1 || iz !== -1) return (ia === -1 ? 99 : ia) - (iz === -1 ? 99 : iz);
        return a.ad.localeCompare(z.ad, "tr");
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [satirlar]);

  // Satırdaki elemanı sütun anahtarına göre bulur.
  const hucre = (s: Satir, anahtar: string) =>
    s.elemanlar.find((x) => trAramaNormalize((x.ad || "Eleman").trim()) === anahtar)?.deger ?? null;

  // HÜCRE YAZMA — araç kartındaki bakim_elemanlari dizisini günceller.
  // Boş bırakılırsa o eleman diziden ÇIKARILIR: "ad var, değer boş" kaydı listede
  // zaten görünmüyor, veride de durmasın.
  async function hucreKaydet(arac: AracWithRelations, sutunAd: string, anahtar: string, metin: string) {
    const temiz = metin.trim();
    const mevcut = (arac.bakim_elemanlari ?? []).filter((x): x is BakimElemani => !!x && typeof x.ad === "string");
    const i = mevcut.findIndex((x) => trAramaNormalize((x.ad || "Eleman").trim()) === anahtar);
    const eski = (i >= 0 ? mevcut[i].deger ?? "" : "").trim();
    if (temiz === eski) { setDuzenlenen(null); return; }

    let yeni: BakimElemani[];
    if (i >= 0) {
      yeni = temiz
        ? mevcut.map((x, j) => (j === i ? { ...x, deger: temiz } : x))
        : mevcut.filter((_, j) => j !== i);
    } else {
      if (!temiz) { setDuzenlenen(null); return; }
      // Sütun başlığındaki yazım kullanılır: aynı eleman iki ayrı sütun açmasın.
      yeni = [...mevcut, { ad: sutunAd, deger: temiz }];
    }

    setKaydediyor(true);
    try {
      const sonuc = await updateArac(arac.id, { bakim_elemanlari: yeni });
      // SESSİZ YAZMA YOK: updateArac bilinmeyen kolonu payload'dan atıp tekrar
      // deniyor; kolon yoksa yazma sessizce boşa giderdi. Dönen satır okunur.
      const kayitli = ((sonuc as unknown as { bakim_elemanlari?: BakimElemani[] | null })?.bakim_elemanlari ?? []);
      const kayitliDeger = (kayitli.find((x) => trAramaNormalize((x?.ad || "Eleman").trim()) === anahtar)?.deger ?? "").trim();
      if (kayitliDeger !== temiz) {
        toast.error(
          `${arac.plaka} · ${sutunAd} KAYDEDİLMEDİ — veritabanı eski değeri döndürdü. Kutu açık bırakıldı, yazdığınız kaybolmadı.`,
          { duration: toastSuresi(12000) },
        );
        return;
      }
      setAraclar((o) => o.map((a) => (a.id === arac.id ? { ...a, bakim_elemanlari: kayitli } : a)));
      toast.success(
        temiz ? `${arac.plaka} · ${sutunAd}: ${temiz}` : `${arac.plaka} · ${sutunAd} silindi.`,
        { duration: toastSuresi(2500) },
      );
      setDuzenlenen(null);
    } catch (e) {
      // Kutu AÇIK kalır: hata görülüp düzeltilsin, yazılan metin kaybolmasın.
      toast.error(
        `${arac.plaka} · ${sutunAd} kaydedilemedi: ${e instanceof Error ? e.message : String(e)}`,
        { duration: toastSuresi(12000) },
      );
    } finally {
      setKaydediyor(false);
    }
  }

  const toplamEleman = useMemo(
    () => filtrelenmis.reduce((t, s) => t + s.elemanlar.length, 0),
    [filtrelenmis],
  );


  function exportPDF() {
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    doc.setFont("helvetica", "bold"); doc.setFontSize(12);
    doc.text("Onerilen Bakim Elemanlari", 14, 15);
    doc.setFont("helvetica", "normal"); doc.setFontSize(8);
    doc.text(
      `Tarih: ${new Date().toLocaleDateString("tr-TR")}  |  ${filtrelenmis.length} arac, ${toplamEleman} eleman`,
      14, 21,
    );
    autoTable(doc, {
      startY: 25,
      head: [["No", "Firma", "Plaka", "Marka / Model", ...sutunlar.map((c) => tr(c.ad))]],
      body: filtrelenmis.map((s, i) => [
        String(i + 1), tr(s.firmaAdi), s.arac.plaka, tr(s.aracAdi || "-"),
        ...sutunlar.map((c) => tr(hucre(s, c.anahtar) ?? "-")),
      ]),
      columnStyles: { 0: { cellWidth: 8 }, 1: { cellWidth: 32 }, 2: { cellWidth: 22 }, 3: { cellWidth: 36 } },
      styles: { fontSize: 7, cellPadding: 1.5 },
      headStyles: { fillColor: [30, 58, 95] },
      alternateRowStyles: { fillColor: [241, 245, 249] },
    });
    doc.save("bakim-elemanlari.pdf");
  }

  function exportExcel() {
    const ws = XLSX.utils.json_to_sheet(filtrelenmis.map((s, i) => {
      const satir: Record<string, string | number> = {
        "No": i + 1,
        "Firma": s.firmaAdi,
        "Plaka": s.arac.plaka,
        "Marka / Model": s.aracAdi || "",
      };
      for (const c of sutunlar) satir[c.ad] = hucre(s, c.anahtar) ?? "";
      return satir;
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Onerilen Bakim Elemanlari");
    XLSX.writeFile(wb, "bakim-elemanlari.xlsx");
  }

  if (!yGoruntule) return <div className="text-center py-16 text-gray-500">Bu sayfayı görüntüleme yetkiniz yok.</div>;
  if (loading) return <div className="text-center py-16 text-gray-500">Yükleniyor...</div>;

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-2xl font-bold text-[#1E3A5F] flex items-center gap-2">
          <Wrench size={24} /> Önerilen Bakım Elemanları
        </h1>
      </div>

      {/* Filtreler */}
      <div className="bg-white rounded-lg border p-3 mb-4 flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label className="text-[10px] text-gray-500">Arama</Label>
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <Input
              value={arama}
              onChange={(e) => setArama(e.target.value)}
              placeholder="Plaka, araç, parça no..."
              className="pl-8 h-9 w-56"
            />
          </div>
        </div>
        <div className="space-y-1">
          <Label className="text-[10px] text-gray-500">Araç Durumu</Label>
          <select value={durumFiltre} onChange={(e) => setDurumFiltre(e.target.value as typeof durumFiltre)} className={selectClass}>
            <option value="aktif">Aktif</option>
            <option value="pasif">Pasif</option>
            <option value="tumu">Tümü</option>
          </select>
        </div>
        <div className="space-y-1">
          <Label className="text-[10px] text-gray-500">Eleman</Label>
          <select value={elemanFiltre} onChange={(e) => setElemanFiltre(e.target.value as typeof elemanFiltre)} className={selectClass}>
            <option value="tumu">Tümü</option>
            <option value="dolu">Elemanı girilmiş</option>
            <option value="bos">Elemanı girilmemiş</option>
          </select>
        </div>
        <div className="flex gap-1 items-end ml-auto">
          <span className="text-xs text-gray-400 mr-2">{filtrelenmis.length} araç · {toplamEleman} eleman</span>
          <Button variant="outline" size="sm" onClick={exportPDF} className="h-9 gap-1 text-xs">
            <FileDown size={14} /> PDF
          </Button>
          <Button variant="outline" size="sm" onClick={exportExcel} className="h-9 gap-1 text-xs">
            <FileSpreadsheet size={14} /> Excel
          </Button>
        </div>
      </div>

      {filtrelenmis.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-lg border">
          <Wrench size={48} className="mx-auto text-gray-300 mb-4" />
          <p className="text-gray-500">Bu filtrelerle araç bulunamadı.</p>
        </div>
      ) : (
        <div className="bg-white rounded-lg border overflow-x-auto">
          <Table className="text-xs">
            <TableHeader>
              <TableRow className="bg-[#64748B] hover:bg-[#64748B]">
                <TableHead className="text-white text-[11px] px-2 w-10">No</TableHead>
                {/* PLAKA SABİT — telefonda tablo sağa sola kayarken plaka ekranda kalsın,
                    yoksa hangi aracın filtresine baktığın kayboluyor. Kardeş sayfalarla
                    (Araç Listesi, Sigorta-Muayene, Acente Takip) aynı yöntem. */}
                <TableHead
                  style={{ position: "sticky", left: 0, zIndex: 21, backgroundColor: "#64748B" }}
                  className="text-white text-[11px] px-2 min-w-[90px] shadow-[2px_0_3px_rgba(0,0,0,0.15)]"
                >Plaka</TableHead>
                <TableHead className="text-white text-[11px] px-2 min-w-[150px]">Marka / Model</TableHead>
                {sutunlar.map((c) => (
                  <TableHead key={c.anahtar} className="text-white text-[11px] px-2 min-w-[130px]">{c.ad}</TableHead>
                ))}
                {sutunlar.length === 0 && (
                  <TableHead className="text-white text-[11px] px-2">Bakım Elemanları</TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtrelenmis.map((s, i) => (
                <TableRow key={s.arac.id} className="hover:bg-muted/50">
                  <TableCell className="px-2 text-gray-400">{i + 1}</TableCell>
                  <TableCell
                    style={{ position: "sticky", left: 0, backgroundColor: "white" }}
                    className="px-2 font-semibold text-[#1E3A5F] shadow-[2px_0_3px_rgba(0,0,0,0.15)]"
                  >
                    {/* Firma rengi şeridi — Yönetim > Araçlar sayfasındaki ile aynı biçim,
                        site genelinde tek bir firma rengi dili olsun. Firma adı ipucunda. */}
                    <div className="flex items-center gap-2">
                      <span
                        className="inline-block w-1 self-stretch shrink-0 rounded-full"
                        style={{ backgroundColor: s.arac.firmalar?.renk ?? "#e5e7eb", minHeight: "1.25rem" }}
                        title={s.arac.firmalar?.firma_adi ?? "Firma yok"}
                      />
                      <span>{s.arac.plaka}</span>
                    </div>
                  </TableCell>
                  <TableCell className="px-2 text-gray-600">{s.aracAdi || "—"}</TableCell>
                  {sutunlar.map((c) => {
                    const deger = hucre(s, c.anahtar);
                    // Parça numarası kısa, sığıyor. Uzun olan yalnız yağ şartnamesi gibi
                    // cümlelik değerler; sütunu şişirmesin diye onlar kısaltılıyor.
                    const uzun = !!deger && deger.length > UZUN_ESIK;
                    const anahtar = `${s.arac.id}:${c.anahtar}`;
                    const acik = acikHucre === anahtar;
                    // Telefonda satır içinde değil, pencerede yazılır.
                    const duzenleniyor = !darEkran && duzenlenen?.anahtar === anahtar;
                    return (
                      <TableCell key={c.anahtar} className="px-2 py-1.5 align-top">
                        {duzenleniyor ? (
                          // YAZMA KUTUSU. Enter kaydeder, Shift+Enter alt satıra geçer
                          // (yağ şartnamesi birkaç satır), Esc vazgeçer, başka yere
                          // tıklamak da kaydeder — elektronik tablo gibi.
                          <div className="min-w-[150px]">
                            <textarea
                              autoFocus
                              rows={taslak.length > UZUN_ESIK ? 3 : 1}
                              value={taslak}
                              disabled={kaydediyor}
                              onFocus={(e) => {
                                e.currentTarget.select();
                                // Geniş ekranda da tablo yana kayabiliyor: açılan kutu
                                // görünür yere çekilir (zaten görünüyorsa hiçbir şey olmaz).
                                e.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
                              }}
                              onChange={(e) => setTaslak(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Escape") { e.preventDefault(); setDuzenlenen(null); return; }
                                if (e.key === "Enter" && !e.shiftKey) {
                                  e.preventDefault();
                                  void hucreKaydet(s.arac, c.ad, c.anahtar, taslak);
                                }
                              }}
                              onBlur={() => { if (!kaydediyor) void hucreKaydet(s.arac, c.ad, c.anahtar, taslak); }}
                              className="w-full resize-y rounded border border-blue-400 bg-white px-1.5 py-1 text-xs font-medium text-[#1E3A5F] outline-none focus:ring-2 focus:ring-blue-200 disabled:opacity-60"
                            />
                            <p className="mt-0.5 text-[9px] text-gray-400">
                              {kaydediyor ? "Kaydediliyor..." : "Enter kaydeder · Esc vazgeçer"}
                            </p>
                          </div>
                        ) : yDuzenle ? (
                          // TIKLAYINCA YAZILIR. Boş hücre de tıklanabilir: bu sayfanın
                          // asıl işi boşları doldurmak. Kutu açılınca metin seçili
                          // geliyor, Ctrl+C ile kopyalamak da tek tık kalıyor.
                          <button
                            type="button"
                            title={deger ?? "Yazmak için tıklayın"}
                            onClick={() => { setTaslak(deger ?? ""); setDuzenlenen({ anahtar, arac: s.arac, sutunAd: c.ad }); }}
                            className="block w-full rounded px-1 py-0.5 text-left hover:ring-2 hover:ring-blue-300"
                          >
                            {deger == null ? (
                              <span className="text-gray-300">—</span>
                            ) : (
                              <span className={"block font-medium text-[#1E3A5F] " + (uzun ? "max-w-[190px] truncate" : "")}>
                                {deger}
                              </span>
                            )}
                          </button>
                        ) : deger == null ? (
                          // BOŞ HÜCRE GİZLENMİYOR: bu sayfanın işe yaradığı yer tam olarak
                          // "hangi araca hangi eleman girilmemiş" sorusu.
                          <span className="text-gray-300">—</span>
                        ) : !uzun ? (
                          // Parça numarası çoğu zaman kopyalanıp parçacıya yazılıyor:
                          // select-all ile tek tıkta alınır.
                          <span className="select-all font-medium text-[#1E3A5F]">{deger}</span>
                        ) : (
                          // DÜĞME, çünkü telefonda title ipucu görünmüyor: dokunmak açar,
                          // tekrar dokunmak kapatır. Masaüstünde fareyle üstünde durmak
                          // da yeter. Klavyeyle de gezilebilsin diye gerçek <button>.
                          <button
                            type="button"
                            title={deger}
                            aria-expanded={acik}
                            onClick={() => setAcikHucre(acik ? null : anahtar)}
                            className={
                              "block max-w-[190px] text-left font-medium text-[#1E3A5F] underline-offset-2 hover:underline "
                              // pre-line: değerin içindeki satır sonları korunur (yağ
                              // seçenekleri alt alta). Kapalıyken truncate zaten tek
                              // satıra indiriyor, ilk satır da şartnamenin kendisi.
                              + (acik ? "whitespace-pre-line" : "truncate")
                            }
                          >
                            {deger}
                          </button>
                        )}
                      </TableCell>
                    );
                  })}
                  {sutunlar.length === 0 && (
                    <TableCell className="px-2 py-1.5 text-gray-400">Girilmemiş</TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* TELEFONDA YAZMA PENCERESİ. Satır içi kutu dar ekranda sabit duran plaka
          sütununun altına giriyordu: yazılan değerin ilk harfleri görünmüyordu.
          Pencere tam genişlikte, boşluğa dokununca kapanmaz (yazılan kaybolmasın). */}
      <Dialog
        open={darEkran && duzenlenen !== null}
        onOpenChange={sadeceDugmeyleKapan((o) => { if (!o) setDuzenlenen(null); })}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-base">
              {duzenlenen?.arac.plaka} — {duzenlenen?.sutunAd}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <textarea
              autoFocus
              rows={3}
              value={taslak}
              disabled={kaydediyor}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setTaslak(e.target.value)}
              placeholder="Parça numarası ya da şartname"
              className="w-full resize-y rounded-lg border border-blue-400 bg-white px-3 py-2 text-sm font-medium text-[#1E3A5F] outline-none focus:ring-2 focus:ring-blue-200 disabled:opacity-60"
            />
            <p className="text-[10px] text-gray-500">
              Boş bırakıp kaydederseniz bu eleman araç kartından silinir.
            </p>
          </div>
          <div className="flex justify-between gap-2 pt-1">
            <Button variant="outline" onClick={() => setDuzenlenen(null)} disabled={kaydediyor}>
              Vazgeç
            </Button>
            <Button
              className="bg-[#1E3A5F] hover:bg-[#162c47] text-white"
              disabled={kaydediyor}
              onClick={() => {
                if (duzenlenen) void hucreKaydet(duzenlenen.arac, duzenlenen.sutunAd, duzenlenen.anahtar, taslak);
              }}
            >
              {kaydediyor ? "Kaydediliyor..." : "Kaydet"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <p className="mt-3 text-[11px] text-gray-400">
        {yDuzenle
          ? "Hücreye tıklayıp yazabilirsiniz; yazılan değer aracın kartına işlenir (Yönetim > Araçlar > aracı düzenle > Bakım sekmesi ile aynı veri). Kutuyu boşaltıp kaydederseniz o eleman silinir."
          : "Elemanlar araç kartından yazılır: Yönetim > Araçlar > aracı düzenle > Bakım sekmesi. Bu sayfa size salt okunur açık."}
      </p>
    </div>
  );
}
