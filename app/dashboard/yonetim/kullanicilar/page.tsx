// Kullanıcı yönetimi sayfası - Kullanıcı listesi, ekleme, düzenleme, aktif/pasif
"use client";

import { useEffect, useState } from "react";
import { useOturumFiltresi, useUzunBasma } from "@/hooks";
import { SagTikMenu, SagTikMaddesi } from "@/components/shared/sag-tik-menu";
import {
  getKullanicilar,
  updateKullanici,
  deleteKullanici,
} from "@/lib/supabase/queries/kullanicilar";
import { getSantiyeler } from "@/lib/supabase/queries/santiyeler";
import { getKonumOnaylari, konumDurumu, type KonumOnayOzet } from "@/lib/supabase/queries/konum-onay";
import type { Kullanici, SantiyeWithRelations } from "@/lib/supabase/types";
import KullaniciForm from "@/components/shared/kullanici-form";
import { rolEtiketi, yakitPersoneliMi } from "@/lib/permissions";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Plus, Pencil, Trash2, Users, Search, FileDown, FileSpreadsheet, MapPin, MapPinOff } from "lucide-react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";
import toast from "react-hot-toast";
import { toastSuresi } from "@/lib/utils/toast-sure";
import { trAramaNormalize } from "@/lib/utils/isim";
import { aktifIsMi } from "@/lib/utils/santiye-filtre";

function tr(s: string): string {
  return s.replace(/ğ/g, "g").replace(/Ğ/g, "G").replace(/ü/g, "u").replace(/Ü/g, "U")
    .replace(/ş/g, "s").replace(/Ş/g, "S").replace(/ö/g, "o").replace(/Ö/g, "O")
    .replace(/ç/g, "c").replace(/Ç/g, "C").replace(/ı/g, "i").replace(/İ/g, "I").replace(/—/g, "-");
}

/** Konum onayı işaretinin ipucu: ne zaman, hangi metin, hangi cihaz, izin verdi mi. */
function konumOnayIpucu(o: KonumOnayOzet): string {
  const ne = new Date(o.onay_at).toLocaleString("tr-TR", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
  const satir = [`Konum aydınlatmasını onayladı — ${ne}`, `Metin sürümü: ${o.metin_surum}`];
  // İZİN AYRI BİR ŞEY: "okudum" beyanı ile tarayıcı izni aynı değil.
  satir.push(o.konum_izni === true
    ? "Onay anında konum izni verilmişti"
    : "Onay anında konum izni alınamamıştı");
  if (o.cihaz) satir.push(`Cihaz: ${o.cihaz}`);
  return satir.join("\n");
}

/** Reddedilen izin: ne zaman, sebep ve KİME NE SÖYLENMELİ. */
function konumRetIpucu(o: KonumOnayOzet): string {
  const ne = o.ret_at
    ? new Date(o.ret_at).toLocaleString("tr-TR", {
      day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
    })
    : "—";
  const satir = [`Konum izni reddedildi — ${ne}`];
  if (o.ret_sebep) satir.push(o.ret_sebep);
  // KAYNAK = YAPILACAK İŞ: telefon ayarı mı, site izni mi kapalı.
  if (o.ret_kaynak === "site") satir.push("Site izni kapalı — tarayıcı ayarından bu siteye konum izni verilmeli.");
  else if (o.ret_kaynak === "cihaz") satir.push("Telefonun konum servisi kapalı — Ayarlar'dan açılmalı.");
  if (o.cihaz) satir.push(`Cihaz: ${o.cihaz}`);
  return satir.join("\n");
}

export default function KullanicilarPage() {
  const [kullanicilar, setKullanicilar] = useState<Kullanici[]>([]);
  /** SATIR İŞLEMLERİ TELEFONDA MENÜDEN — İşlem sütunu 768 px altında çizilmiyor,
   *  satıra basılı tutunca aynı işlemler menüden geliyor (28.12.2026, site geneli
   *  karar). Bilgisayarda düğmeler yerinde kaldığı için sağ tık BAĞLANMAZ. */
  const [satirMenu, setSatirMenu] = useState<{ k: Kullanici; x: number; y: number } | null>(null);
  const uzunBasma = useUzunBasma();
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editKullanici, setEditKullanici] = useState<Kullanici | undefined>();
  // ÇOĞALTMA: kaynak kullanıcının yetkileriyle YENİ kullanıcı açma kipi.
  // editKullanici ile aynı anda dolu olmaz — biri düzenleme, biri yeni kayıt.
  const [cogaltilacak, setCogaltilacak] = useState<Kullanici | undefined>();
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [arama, setArama] = useOturumFiltresi("yonetim-kullanicilar:arama", "");
  // Aktif / Pasif sekmesi — aktif ve pasif kullanıcılar ayrı tablolarda gösterilir
  const [aktifSekme, setAktifSekme] = useOturumFiltresi<"aktif" | "pasif">("yonetim-kullanicilar:sekme", "aktif");
  const [santiyeMap, setSantiyeMap] = useState<Record<string, string>>({});
  // AKTİF İŞLERİN KİMLİKLERİ — "Tüm Şantiyeler" etiketi SAYIYA değil ÜYELİĞE bakar.
  // Eskiden "atanmış sayısı >= aktif iş sayısı" yeterliydi; sayı kapanmış işlerle
  // dolduğunda kullanıcı aktif işlerden eksik olsa bile "Tüm Şantiyeler" yazıyordu
  // (04.11.2026: Bilgehan VARDAR 26 kayıtla "Tüm Şantiyeler" görünürken 21 aktif işin
  // 4'ünü görmüyordu). Artık etiket gerçekten hepsi varsa çıkar.
  const [aktifSantiyeIds, setAktifSantiyeIds] = useState<Set<string>>(new Set());
  // KONUM AYDINLATMA ONAYLARI — kullanıcı kimliğine göre.
  // null = henüz okunmadı / okunamadı; o durumda işaret HİÇ çizilmez ki
  // "onay yok" sanılmasın (bkz. onayHatasi).
  const [konumOnaylari, setKonumOnaylari] = useState<Record<string, KonumOnayOzet> | null>(null);
  const [onayHatasi, setOnayHatasi] = useState<string | null>(null);
  // Doğrulama maili gönderilen kullanıcı (düğme iki kez basılmasın).
  const [dogrulamaGiden, setDogrulamaGiden] = useState<string | null>(null);

  async function loadKullanicilar() {
    try {
      const [kData, sData] = await Promise.all([getKullanicilar(), getSantiyeler()]);
      // Ad soyada göre alfabetik sırala (Türkçe locale)
      const siralanmis = [...kData].sort((a, b) =>
        (a.ad_soyad ?? "").localeCompare(b.ad_soyad ?? "", "tr"),
      );
      setKullanicilar(siralanmis);
      const all = (sData as SantiyeWithRelations[]) ?? [];
      const map: Record<string, string> = {};
      all.forEach((s) => { map[s.id] = s.is_adi; });
      setSantiyeMap(map);
      setAktifSantiyeIds(new Set(all.filter(aktifIsMi).map((s) => s.id)));
    } catch {
      toast.error("Kullanıcılar yüklenirken hata oluştu.");
    } finally {
      setLoading(false);
    }

    // ONAYLAR AYRI OKUNUYOR: bu tablo okunamasa bile kullanıcı listesi açılsın.
    // Ama sessizce geçilmez — işaret yoksa sebebi başlıkta yazar.
    try {
      setKonumOnaylari(await getKonumOnaylari());
      setOnayHatasi(null);
    } catch (err) {
      setKonumOnaylari(null);
      setOnayHatasi(err instanceof Error ? err.message : "bilinmeyen hata");
    }
  }

  useEffect(() => { loadKullanicilar(); }, []);

  // DOĞRULAMA MAİLİ — sonucu sessizce yutma: gitmediyse sebebi ekranda yazsın.
  async function dogrulamaMailiGonder(k: Kullanici) {
    if (!k.eposta) { toast.error("Bu kullanıcının e-posta adresi tanımlı değil."); return; }
    setDogrulamaGiden(k.id);
    try {
      const r = await fetch(`/api/kullanicilar/${k.id}/dogrulama-maili`, { method: "POST" });
      const c = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(c.error ?? "Mail gönderilemedi.");
      toast.success(`Doğrulama maili gönderildi: ${k.eposta}`, { duration: toastSuresi(6000) });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Mail gönderilemedi.", { duration: toastSuresi(9000) });
    } finally {
      setDogrulamaGiden(null);
    }
  }

  function handleAdd() {
    setEditKullanici(undefined);
    setCogaltilacak(undefined);
    setDialogOpen(true);
  }

  function handleEdit(k: Kullanici) {
    setEditKullanici(k);
    setCogaltilacak(undefined);
    setDialogOpen(true);
  }

  async function handleToggleAktif(k: Kullanici) {
    try {
      await updateKullanici(k.id, { aktif: !k.aktif });
      setKullanicilar((prev) =>
        prev.map((u) => u.id === k.id ? { ...u, aktif: !k.aktif } : u)
      );
      toast.success(k.aktif ? "Kullanıcı pasife alındı." : "Kullanıcı aktif yapıldı.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Hata oluştu";
      toast.error(msg);
    }
  }

  async function handleDelete() {
    if (!deleteId) return;
    try {
      await deleteKullanici(deleteId);
      setKullanicilar((prev) => prev.filter((u) => u.id !== deleteId));
      toast.success("Kullanıcı silindi.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Hata oluştu";
      // İşlem bağlı silme engeli mesajı uzun olabilir — daha uzun göster.
      toast.error(msg, { duration: toastSuresi(7000) });
    } finally {
      setDeleteId(null);
    }
  }

  function exportPDF() {
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    doc.setFont("helvetica", "bold"); doc.setFontSize(12);
    doc.text("Kullanicilar", 14, 12);
    autoTable(doc, {
      startY: 18,
      head: [["Ad Soyad", "Kullanici Adi", "Rol", "Durum"]],
      body: kullanicilar.map((k) => [
        tr(k.ad_soyad), k.kullanici_adi,
        k.rol === "yonetici" ? "Yonetici" : k.rol === "santiye_admin" ? "Santiye Yoneticisi" : "Kisitli",
        k.aktif ? "Aktif" : "Pasif",
      ]),
      styles: { fontSize: 9, cellPadding: 2 },
      headStyles: { fillColor: [30, 58, 95], textColor: 255 },
    });
    doc.save("kullanicilar.pdf");
  }

  function exportExcel() {
    const headers = ["Ad Soyad", "Kullanıcı Adı", "Rol", "Durum"];
    const data = kullanicilar.map((k) => [
      k.ad_soyad, k.kullanici_adi,
      rolEtiketi(k.rol, k.izinler),
      k.aktif ? "Aktif" : "Pasif",
    ]);
    const ws = XLSX.utils.aoa_to_sheet([headers, ...data]);
    ws["!cols"] = headers.map(() => ({ wch: 20 }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Kullanicilar");
    XLSX.writeFile(wb, "kullanicilar.xlsx");
  }

  return (
    <div>
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-6">
        <h1 className="text-2xl font-bold text-[#1E3A5F]">Kullanıcılar</h1>
        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="outline" size="sm" onClick={exportPDF} disabled={kullanicilar.length === 0}>
            <FileDown size={14} className="mr-1" /> PDF
          </Button>
          <Button variant="outline" size="sm" onClick={exportExcel} disabled={kullanicilar.length === 0}>
            <FileSpreadsheet size={14} className="mr-1" /> Excel
          </Button>
          <Button className="bg-[#F97316] hover:bg-[#ea580c] text-white" onClick={handleAdd}>
            <Plus size={16} className="mr-1" /> Kullanıcı Ekle
          </Button>
        </div>
      </div>

      {/* Arama */}
      <div className="relative mb-4">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <Input placeholder="Ad, kullanıcı adı ile ara..." value={arama} onChange={(e) => setArama(e.target.value)} className="pl-9" />
      </div>

      {/* Aktif / Pasif sekmeleri */}
      <div className="flex gap-2 mb-4 border-b">
        {([
          { key: "aktif" as const, label: "Aktif", sayi: kullanicilar.filter((k) => k.aktif).length },
          { key: "pasif" as const, label: "Pasif", sayi: kullanicilar.filter((k) => !k.aktif).length },
        ]).map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={() => setAktifSekme(s.key)}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
              aktifSekme === s.key
                ? "border-[#F97316] text-[#1E3A5F]"
                : "border-transparent text-gray-500 hover:text-gray-700"
            }`}
          >
            {s.label} <span className="text-xs text-gray-400">({s.sayi})</span>
          </button>
        ))}
      </div>

      {/* ONAYLAR OKUNAMADIYSA SÖYLE: işaretin yokluğu "onay vermemiş" diye
          okunmasın (AGENTS.md — sessiz hata yok). */}
      {onayHatasi && (
        <div className="mb-3 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Konum onayları okunamadı, bu yüzden <MapPin size={12} className="inline -mt-0.5" /> işareti
          hiçbir satırda görünmüyor. Sebep: {onayHatasi}
        </div>
      )}

      {loading ? (
        <div className="space-y-3">{[...Array(3)].map((_, i) => (
          <div key={i} className="h-12 bg-gray-200 rounded animate-pulse" />
        ))}</div>
      ) : kullanicilar.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-lg border border-gray-200">
          <Users size={48} className="mx-auto text-gray-300 mb-4" />
          <p className="text-gray-500 text-lg">Henüz kullanıcı eklenmemiş.</p>
        </div>
      ) : (
        <div className="bg-white rounded-lg border border-gray-200 overflow-auto max-h-[75vh]">
          <Table noWrapper>
            <TableHeader className="sticky top-0 z-30 bg-white shadow-sm">
              <TableRow>
                <TableHead className="w-10 text-center text-gray-400">#</TableHead>
                <TableHead
                  style={{ position: "sticky", left: 0, zIndex: 35, backgroundColor: "white" }}
                  className="shadow-[2px_0_3px_rgba(0,0,0,0.15)]"
                >Ad Soyad</TableHead>
                <TableHead>Kullanıcı Adı</TableHead>
                <TableHead>E-posta</TableHead>
                {/* KONUM: aydınlatma onayı tek sütunda alt alta okunsun —
                    "kim vermiş, kim vermemiş" satır satır aranmasın. */}
                <TableHead className="text-center whitespace-nowrap">Konum</TableHead>
                <TableHead className="text-center">Rol</TableHead>
                <TableHead className="hidden md:table-cell">Şantiyeler</TableHead>
                <TableHead className="text-center">Durum</TableHead>
                <TableHead className="text-center whitespace-nowrap">Son Giriş</TableHead>
                {/* Dar ekranda bu sütun YOK: işlemler satıra basılı tutunca menüden gelir. */}
                <TableHead className="hidden md:table-cell text-right">İşlemler</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(() => {
                const liste = kullanicilar.filter((k) => {
                  // Sekme: aktif sekmesinde aktifler, pasif sekmesinde pasifler
                  if (k.aktif !== (aktifSekme === "aktif")) return false;
                  if (!arama.trim()) return true;
                  const q = trAramaNormalize(arama);
                  return trAramaNormalize(k.ad_soyad).includes(q) || trAramaNormalize(k.kullanici_adi).includes(q);
                });
                if (liste.length === 0) {
                  return (
                    <TableRow>
                      <TableCell colSpan={10} className="text-center py-10 text-gray-400 text-sm">
                        {aktifSekme === "pasif"
                          ? "Pasif kullanıcı yok."
                          : (arama.trim() ? "Eşleşen aktif kullanıcı yok." : "Aktif kullanıcı yok.")}
                      </TableCell>
                    </TableRow>
                  );
                }
                return liste.map((k, sira) => (
                <TableRow
                  key={k.id}
                  className={!k.aktif ? "bg-gray-100 opacity-50" : ""}
                  {...uzunBasma((x, y) => setSatirMenu({ k, x, y }), {
                    secimKapali: true, sagTikYok: true,
                    atla: (hedef) => !!hedef?.closest("button, a, input"),
                  })}
                >
                  <TableCell className="text-center text-gray-400 tabular-nums text-xs">{sira + 1}</TableCell>
                  <TableCell
                    style={{ position: "sticky", left: 0 }}
                    className={`font-medium shadow-[2px_0_3px_rgba(0,0,0,0.15)] ${!k.aktif ? "bg-gray-100" : "bg-white"}`}
                  >{k.ad_soyad}</TableCell>
                  <TableCell>{k.kullanici_adi}</TableCell>
                  {/* E-POSTA — şifre yenileme bağlantısı buraya gider; tanımsızsa kullanıcı
                      "şifremi unuttum" diyemez, o yüzden eksikliği göze çarpsın. */}
                  <TableCell className="text-sm whitespace-nowrap">
                    {k.eposta
                      ? <span className="inline-flex items-center gap-1">
                          {k.eposta}
                          {k.eposta_dogrulandi
                            ? <span className="text-[10px] text-emerald-600" title="Adres doğrulandı">✓</span>
                            : (
                              /* DOĞRULAMA MAİLİ YÖNETİCİDEN DE GİDEBİLSİN: adresi yönetici
                                 girdiyse kullanıcıya doğrulama bağlantısı hiç gitmiyordu ve
                                 kayıt sonsuza kadar "bekliyor"da kalıyordu. */
                              <button
                                type="button"
                                disabled={dogrulamaGiden === k.id}
                                onClick={() => dogrulamaMailiGonder(k)}
                                title={`Doğrulama maili gönder — ${k.eposta}`}
                                className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 hover:bg-amber-100 disabled:opacity-50"
                              >
                                {dogrulamaGiden === k.id ? "gönderiliyor…" : "bekliyor · gönder"}
                              </button>
                            )}
                        </span>
                      : <span className="text-xs text-amber-600">tanımsız</span>}
                  </TableCell>
                  {/* KONUM — ÜÇ DURUM:
                      YEŞİL  onayladı, izin açık
                      KIRMIZI ekrana girdi ama izin çıkmadı → YARDIM İSTEYEN KİŞİ
                      GRİ     hiç bakmamış; eksiklik sayılmaz (konum yalnız yakıt
                              kaydı girecek kişi için gerekiyor)
                      Onaylar okunamadıysa hiçbiri çizilmez — yanlış bilgi vermektense
                      hiç gösterme (üstteki uyarı sebebini yazar). */}
                  <TableCell className="text-center">
                    {konumOnaylari && (() => {
                      const o = konumOnaylari[k.id];
                      const d = konumDurumu(o);
                      if (d === "onayli") return (
                        <span title={konumOnayIpucu(o)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                          <MapPin size={13} strokeWidth={2.5} /> verdi
                        </span>
                      );
                      if (d === "reddetti") return (
                        <span title={konumRetIpucu(o)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600">
                          <MapPinOff size={13} strokeWidth={2.5} /> reddetti
                        </span>
                      );
                      return (
                        <span title={"Konum ekranına hiç girmemiş.\n"
                          + "Yakıt kaydı girmek isterse onay ekranı kendiliğinden çıkar."}
                          className="inline-flex items-center gap-1 text-[11px] text-gray-400">
                          <MapPinOff size={13} strokeWidth={2.5} /> —
                        </span>
                      );
                    })()}
                  </TableCell>
                  <TableCell className="text-center">
                    <Badge className={
                      k.rol === "yonetici" ? "bg-[#F97316]"
                      : k.rol === "santiye_admin" ? "bg-blue-600"
                      : yakitPersoneliMi(k.rol, k.izinler) ? "bg-emerald-600"
                      : "bg-gray-500"
                    }>
                      {rolEtiketi(k.rol, k.izinler)}
                    </Badge>
                  </TableCell>
                  <TableCell className="hidden md:table-cell max-w-[200px]">
                    {k.santiye_ids && k.santiye_ids.length > 0
                      ? (() => {
                        const sahip = new Set(k.santiye_ids);
                        const eksikler = [...aktifSantiyeIds].filter((id) => !sahip.has(id));
                        if (aktifSantiyeIds.size > 0 && eksikler.length === 0) {
                          return (
                            <span className="text-xs text-emerald-700 font-semibold"
                              title={`Yürüyen ${aktifSantiyeIds.size} işin hepsine atanmış`}>
                              Tüm Şantiyeler
                            </span>
                          );
                        }
                        // Kapanmış işlerle birlikte liste uzun olabiliyor; o zaman tek tek
                        // yazmak yerine sayı + EKSİK bilgisi. Asıl soru "neyi görmüyor".
                        if (k.santiye_ids.length > 6) {
                          return (
                            <div className="text-xs">
                              <span className="text-gray-600">{k.santiye_ids.length} işe atanmış</span>
                              {eksikler.length > 0 && (
                                <div className="text-[11px] font-semibold text-amber-700"
                                  title={eksikler.map((id) => santiyeMap[id] || id).join("\n")}>
                                  {eksikler.length} yürüyen işte YOK
                                </div>
                              )}
                            </div>
                          );
                        }
                        return (
                          <div className="flex flex-wrap gap-1">{k.santiye_ids.map((sid) => {
                            const ad = santiyeMap[sid] || sid;
                            const kisa = ad.length > 20 ? ad.slice(0, 18) + "…" : ad;
                            return <span key={sid} className="inline-block text-[10px] bg-gray-100 rounded px-1.5 py-0.5 truncate max-w-[180px]" title={ad}>{kisa}</span>;
                          })}</div>
                        );
                      })()
                      : k.rol === "yonetici" ? "Tümü" : "—"}
                  </TableCell>
                  <TableCell className="text-center">
                    <button
                      onClick={() => handleToggleAktif(k)}
                      className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                        k.aktif
                          ? "bg-green-100 text-green-700 hover:bg-green-200"
                          : "bg-red-100 text-red-700 hover:bg-red-200"
                      }`}
                    >
                      {k.aktif ? "Aktif" : "Pasif"}
                    </button>
                  </TableCell>
                  <TableCell className="text-center whitespace-nowrap text-xs text-gray-600">
                    {k.son_giris
                      ? new Date(k.son_giris).toLocaleString("tr-TR", {
                          day: "2-digit", month: "2-digit", year: "numeric",
                          hour: "2-digit", minute: "2-digit",
                        })
                      : <span className="text-gray-300">—</span>}
                  </TableCell>
                  <TableCell className="hidden md:table-cell text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Button variant="ghost" size="sm" onClick={() => handleEdit(k)}>
                        <Pencil size={16} />
                      </Button>
                      <Button variant="ghost" size="sm" className="text-red-500 hover:text-red-700"
                        onClick={() => setDeleteId(k.id)}>
                        <Trash2 size={16} />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
                ));
              })()}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Kullanıcı Ekle/Düzenle Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        {/* pb-0: Kaydet/İptal şeridi pencerenin alt kenarına YAPIŞIK dursun. Alt iç boşluk
            kalsaydı şeridin altında bir şerit açık kalır, içerik oradan görünürdü. */}
        <DialogContent className="w-[95vw] max-w-[95vw] sm:max-w-3xl max-h-[90vh] overflow-y-auto p-5 pb-0">
          <DialogHeader>
            <DialogTitle>
              {cogaltilacak ? `Kullanıcı Çoğalt — ${cogaltilacak.ad_soyad}`
                : editKullanici ? "Kullanıcı Düzenle" : "Yeni Kullanıcı Ekle"}
            </DialogTitle>
          </DialogHeader>
          <KullaniciForm
            key={cogaltilacak ? `cogalt-${cogaltilacak.id}` : (editKullanici?.id ?? "yeni")}
            kullanici={editKullanici}
            cogaltilacak={cogaltilacak}
            izleyenler={editKullanici ? kullanicilar.filter((k) => k.yetki_kaynak_id === editKullanici.id) : []}
            kaynakAdi={editKullanici?.yetki_kaynak_id
              ? (kullanicilar.find((k) => k.id === editKullanici.yetki_kaynak_id)?.ad_soyad ?? null)
              : null}
            onCogalt={(k) => { setEditKullanici(undefined); setCogaltilacak(k); }}
            onSuccess={() => { setDialogOpen(false); setCogaltilacak(undefined); loadKullanicilar(); }}
            onCancel={() => { setDialogOpen(false); setCogaltilacak(undefined); }}
          />
        </DialogContent>
      </Dialog>

      {/* SATIR İŞLEM MENÜSÜ — telefonda basılı tutunca. İşlemler sütunuyla aynı işler. */}
      {satirMenu && (
        <SagTikMenu
          x={satirMenu.x} y={satirMenu.y} onKapat={() => setSatirMenu(null)}
          baslik={satirMenu.k.ad_soyad || satirMenu.k.kullanici_adi || "Kullanıcı"}
        >
          <SagTikMaddesi simge={<Pencil size={15} className="shrink-0 text-blue-600" />}
            onClick={() => { handleEdit(satirMenu.k); setSatirMenu(null); }}>
            Düzenle
          </SagTikMaddesi>
          <SagTikMaddesi tehlike simge={<Trash2 size={15} className="shrink-0" />}
            onClick={() => { setDeleteId(satirMenu.k.id); setSatirMenu(null); }}>
            Sil
          </SagTikMaddesi>
        </SagTikMenu>
      )}

      {/* Silme Onay */}
      <AlertDialog open={!!deleteId} onOpenChange={() => setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Kullanıcıyı silmek istediğinize emin misiniz?</AlertDialogTitle>
            <AlertDialogDescription>Bu işlem geri alınamaz. Kullanıcı tamamen silinecektir.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>İptal</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-red-500 hover:bg-red-600">Sil</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
