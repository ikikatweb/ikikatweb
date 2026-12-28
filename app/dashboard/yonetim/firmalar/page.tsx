// Firma listesi sayfası - Aktif/pasif filtre, düzenleme, durum toggle
"use client";

import { useEffect, useState, useMemo } from "react";
import { getFirmalar, toggleFirmaDurum, updateFirmaSiraNo } from "@/lib/supabase/queries/firmalar";
import { getAraclar, updateArac, toggleAracDurum } from "@/lib/supabase/queries/araclar";
import type { Firma, AracWithRelations } from "@/lib/supabase/types";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import FirmaForm from "@/components/shared/firma-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Pencil, Building2, Search, Truck, Trash2, Power, FileDown, FileSpreadsheet, ArrowUp, ArrowDown, Plus } from "lucide-react";
import { useAuth, useOturumFiltresi, useUzunBasma } from "@/hooks";
import { SagTikMenu, SagTikMaddesi } from "@/components/shared/sag-tik-menu";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";
import toast from "react-hot-toast";
import { toastSuresi } from "@/lib/utils/toast-sure";
import { trAramaNormalize } from "@/lib/utils/isim";
import { telefonGoster } from "@/lib/utils/telefon";

function tr(s: string): string {
  return s.replace(/ğ/g, "g").replace(/Ğ/g, "G").replace(/ü/g, "u").replace(/Ü/g, "U")
    .replace(/ş/g, "s").replace(/Ş/g, "S").replace(/ö/g, "o").replace(/Ö/g, "O")
    .replace(/ç/g, "c").replace(/Ç/g, "C").replace(/ı/g, "i").replace(/İ/g, "I").replace(/—/g, "-");
}

type Filtre = "tumu" | "aktif" | "pasif";

export default function FirmalarPage() {
  const [firmalar, setFirmalar] = useState<Firma[]>([]);
  /** SATIR İŞLEMLERİ TELEFONDA MENÜDEN — İşlemler sütunu 768 px altında çizilmiyor,
   *  satıra basılı tutunca aynı işlemler menüden geliyor (28.12.2026, site geneli
   *  karar). Bilgisayarda düğmeler yerinde kaldığı için sağ tık BAĞLANMAZ.
   *  Sayfada İKİ tablo var: firmalar ve kiralık araç firmaları; ikisinin de
   *  kendi menüsü var çünkü işlemleri farklı. */
  const [firmaMenu, setFirmaMenu] = useState<{ firma: Firma; x: number; y: number } | null>(null);
  const [kiralikMenu, setKiralikMenu] = useState<{ ad: string; araclar: AracWithRelations[]; x: number; y: number } | null>(null);
  const uzunBasma = useUzunBasma();
  const [araclar, setAraclar] = useState<AracWithRelations[]>([]);
  const [loading, setLoading] = useState(true);
  // Filtreler oturum-içi: F5.te korunur, sayfadan cikip donunce sifirlanir.
  const [filtre, setFiltre] = useOturumFiltresi<Filtre>("yonetim-firmalar:filtre", "tumu");
  const [arama, setArama] = useOturumFiltresi("yonetim-firmalar:arama", "");
  // Firma ekleme/düzenleme penceresi (ekleme: duzenleFirma null; düzenleme: dolu)
  const [duzenleFirma, setDuzenleFirma] = useState<Firma | null>(null);
  const [formAcik, setFormAcik] = useState(false);
  const { hasPermission } = useAuth();
  const yEkle = hasPermission("yonetim-firmalar", "ekle");
  const yDuzenle = hasPermission("yonetim-firmalar", "duzenle");

  async function loadFirmalar() {
    try {
      const [fData, aData] = await Promise.all([
        getFirmalar(),
        getAraclar(),
      ]);
      setFirmalar(fData ?? []);
      setAraclar((aData ?? []) as AracWithRelations[]);
    } catch {
      toast.error("Firmalar yüklenirken bir hata oluştu.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadFirmalar(); }, []);

  // Kiralık firma adı değiştir: o firmaya ait tüm araçlardaki kiralama_firmasi'nı güncelle
  async function handleKiralikFirmaRename(eskiAd: string, yeniAd: string) {
    try {
      const ilgiliAraclar = araclar.filter((a) => a.tip === "kiralik" && a.kiralama_firmasi === eskiAd);
      for (const a of ilgiliAraclar) {
        await updateArac(a.id, { kiralama_firmasi: yeniAd });
      }
      await loadFirmalar();
      toast.success(`"${eskiAd}" → "${yeniAd}" olarak güncellendi (${ilgiliAraclar.length} araç).`);
    } catch {
      toast.error("Firma adı güncellenirken hata oluştu.");
    }
  }

  // Kiralık firma sil: o firmaya ait tüm araçlardaki kiralama_firmasi'nı null yap
  async function handleKiralikFirmaSil(firmaAdi: string, aracListesi: AracWithRelations[]) {
    try {
      for (const a of aracListesi) {
        await updateArac(a.id, { kiralama_firmasi: null });
      }
      await loadFirmalar();
      toast.success(`"${firmaAdi}" firma bilgisi ${aracListesi.length} araçtan kaldırıldı.`);
    } catch {
      toast.error("Firma silinirken hata oluştu.");
    }
  }

  // Kiralık firma araçlarını toplu aktif/pasif yap
  async function handleKiralikFirmaDurumDegistir(aracListesi: AracWithRelations[], yeniDurum: "aktif" | "pasif") {
    try {
      for (const a of aracListesi) {
        await toggleAracDurum(a.id, yeniDurum);
      }
      await loadFirmalar();
      toast.success(`${aracListesi.length} araç ${yeniDurum === "pasif" ? "pasife alındı" : "aktif yapıldı"}.`);
    } catch {
      toast.error("Durum güncellenirken hata oluştu.");
    }
  }

  // Kiralık araç firmalarını grupla: firma adı → araç listesi
  const kiralikFirmalar = useMemo(() => {
    const map = new Map<string, AracWithRelations[]>();
    for (const a of araclar) {
      if (a.tip !== "kiralik" || !a.kiralama_firmasi) continue;
      if (!map.has(a.kiralama_firmasi)) map.set(a.kiralama_firmasi, []);
      map.get(a.kiralama_firmasi)!.push(a);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0], "tr"));
  }, [araclar]);

  async function handleDurumDegistir(id: string, mevcutDurum: "aktif" | "pasif") {
    const yeniDurum = mevcutDurum === "aktif" ? "pasif" : "aktif";
    try {
      await toggleFirmaDurum(id, yeniDurum);
      setFirmalar((prev) => prev.map((f) => f.id === id ? { ...f, durum: yeniDurum } : f));
      toast.success(yeniDurum === "aktif" ? "Firma aktif yapıldı." : "Firma pasife alındı.");
    } catch {
      toast.error("Durum güncellenirken hata oluştu.");
    }
  }

  const filtrelenmis = firmalar.filter((f) => {
    if (filtre !== "tumu" && (f.durum ?? "aktif") !== filtre) return false;
    if (!arama.trim()) return true;
    const q = trAramaNormalize(arama);
    return (
      trAramaNormalize(f.firma_adi).includes(q) ||
      trAramaNormalize(f.kisa_adi).includes(q) ||
      (f.vergi_no?.includes(q) ?? false) ||
      trAramaNormalize(f.adres).includes(q)
    );
  });

  async function handleSiraDegistir(index: number, yon: "yukari" | "asagi") {
    const hedefIndex = yon === "yukari" ? index - 1 : index + 1;
    if (hedefIndex < 0 || hedefIndex >= filtrelenmis.length) return;
    const a = filtrelenmis[index];
    const b = filtrelenmis[hedefIndex];
    try {
      await Promise.all([
        updateFirmaSiraNo(a.id, hedefIndex + 1),
        updateFirmaSiraNo(b.id, index + 1),
      ]);
      await loadFirmalar();
    } catch { toast.error("Sıralama güncellenemedi."); }
  }

  function exportPDF() {
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.text("Firmalar", 14, 12);
    doc.setFontSize(8);
    doc.setFont("helvetica", "normal");
    doc.text(`Toplam: ${filtrelenmis.length} firma`, 14, 17);
    autoTable(doc, {
      startY: 22,
      head: [["Firma Adi", "Kisa Adi", "Vergi No", "Adres", "Durum"]],
      body: filtrelenmis.map((f) => [
        tr(f.firma_adi), tr(f.kisa_adi ?? "—"), f.vergi_no ?? "—",
        tr(f.adres ?? "—"), (f.durum ?? "aktif") === "aktif" ? "Aktif" : "Pasif",
      ]),
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [30, 58, 95], textColor: 255 },
    });
    doc.save("firmalar.pdf");
  }

  function exportExcel() {
    const headers = ["Firma Adı", "Kısa Adı", "Vergi No", "Adres", "Durum"];
    const data = filtrelenmis.map((f) => [
      f.firma_adi, f.kisa_adi ?? "", f.vergi_no ?? "", f.adres ?? "",
      (f.durum ?? "aktif") === "aktif" ? "Aktif" : "Pasif",
    ]);
    const ws = XLSX.utils.aoa_to_sheet([headers, ...data]);
    ws["!cols"] = headers.map(() => ({ wch: 20 }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Firmalar");
    XLSX.writeFile(wb, "firmalar.xlsx");
  }

  return (
    <div>
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-4">
        <h1 className="text-2xl font-bold text-[#1E3A5F]">Firmalar</h1>
        <div className="flex items-center gap-2 flex-wrap">
          {yEkle && (
            <Button className="bg-[#F97316] hover:bg-[#ea580c] text-white"
              onClick={() => { setDuzenleFirma(null); setFormAcik(true); }}>
              <Plus size={16} className="mr-1" /> Yeni Firma Ekle
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={exportPDF} disabled={filtrelenmis.length === 0}>
            <FileDown size={14} className="mr-1" /> PDF
          </Button>
          <Button variant="outline" size="sm" onClick={exportExcel} disabled={filtrelenmis.length === 0}>
            <FileSpreadsheet size={14} className="mr-1" /> Excel
          </Button>
        </div>
      </div>

      {/* Filtre */}
      <div className="flex gap-2 mb-4">
        {([
          { key: "tumu", label: "Tümü" },
          { key: "aktif", label: "Aktif" },
          { key: "pasif", label: "Pasif" },
        ] as { key: Filtre; label: string }[]).map((f) => (
          <Button key={f.key} variant={filtre === f.key ? "default" : "outline"} size="sm"
            onClick={() => setFiltre(f.key)} className={filtre === f.key ? "bg-[#64748B]" : ""}>
            {f.label}
          </Button>
        ))}
      </div>

      {/* Arama */}
      <div className="relative mb-4">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <Input placeholder="Firma adı, kısa adı, vergi no ile ara..." value={arama} onChange={(e) => setArama(e.target.value)} className="pl-9" />
      </div>

      {loading ? (
        <div className="space-y-3">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-12 bg-gray-200 rounded animate-pulse" />
          ))}
        </div>
      ) : firmalar.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-lg border border-gray-200">
          <Building2 size={48} className="mx-auto text-gray-300 mb-4" />
          <p className="text-gray-500 text-lg">Henüz firma eklenmemiş.</p>
        </div>
      ) : (
        <div className="bg-white rounded-lg border border-gray-200 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[60px]">Sıra</TableHead>
                <TableHead>Firma Adı</TableHead>
                <TableHead>Kısa Adı</TableHead>
                <TableHead>Vergi No</TableHead>
                <TableHead className="hidden md:table-cell">Adres</TableHead>
                <TableHead className="text-center">Durum</TableHead>
                <TableHead className="hidden md:table-cell text-right">İşlemler</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtrelenmis.map((firma, idx) => (
                <TableRow
                  key={firma.id}
                  className={(firma.durum ?? "aktif") === "pasif" ? "bg-gray-100 opacity-50" : ""}
                  {...uzunBasma((x, y) => setFirmaMenu({ firma, x, y }), {
                    aktif: yDuzenle, secimKapali: true, sagTikYok: true,
                    atla: (hedef) => !!hedef?.closest("button, a, input"),
                  })}
                >
                  <TableCell className="text-center">
                    <div className="flex items-center gap-0.5">
                      <button onClick={() => handleSiraDegistir(idx, "yukari")} disabled={idx === 0}
                        className="p-0.5 text-gray-400 hover:text-[#1E3A5F] disabled:opacity-20"><ArrowUp size={14} /></button>
                      <button onClick={() => handleSiraDegistir(idx, "asagi")} disabled={idx === filtrelenmis.length - 1}
                        className="p-0.5 text-gray-400 hover:text-[#1E3A5F] disabled:opacity-20"><ArrowDown size={14} /></button>
                    </div>
                  </TableCell>
                  {/* Uzun firma adları (adi ortaklık/iş ortaklığı isimleri) tabloyu genişletip yatay
                      kaydırma çubuğu çıkarıyordu → tek satırda kısaltılır, tamamı üzerine gelince görünür. */}
                  <TableCell className="font-medium max-w-[220px] sm:max-w-[360px] lg:max-w-[560px]">
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="inline-block w-3 h-3 rounded-full border border-gray-300 flex-shrink-0" style={{ backgroundColor: firma.renk ?? "#1E3A5F" }} title="Firma rengi" />
                      <span className="truncate" title={firma.firma_adi}>{firma.firma_adi}</span>
                    </span>
                  </TableCell>
                  <TableCell>{firma.kisa_adi ?? "—"}</TableCell>
                  <TableCell>{firma.vergi_no ?? "—"}</TableCell>
                  <TableCell className="hidden md:table-cell max-w-xs truncate">{firma.adres ?? "—"}</TableCell>
                  <TableCell className="text-center">
                    <button
                      onClick={() => handleDurumDegistir(firma.id, firma.durum ?? "aktif")}
                      className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                        (firma.durum ?? "aktif") === "aktif"
                          ? "bg-green-100 text-green-700 hover:bg-green-200"
                          : "bg-red-100 text-red-700 hover:bg-red-200"
                      }`}
                    >
                      {(firma.durum ?? "aktif") === "aktif" ? "Aktif" : "Pasif"}
                    </button>
                  </TableCell>
                  <TableCell className="hidden md:table-cell text-right">
                    {/* Silme artık Firma Düzenle penceresinde (bağlı-veri kontrollü). Tabloda sadece düzenle. */}
                    <div className="flex items-center justify-end gap-1">
                      {yDuzenle && (
                        <Button variant="ghost" size="sm"
                          onClick={() => { setDuzenleFirma(firma); setFormAcik(true); }}>
                          <Pencil size={16} />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Kiralık Araç Firmaları — aynı tablo mantığında */}
      {!loading && (
        <div className="mt-8">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Truck size={20} className="text-[#F97316]" />
              <h2 className="text-lg font-bold text-[#1E3A5F]">Kiralık Araç Firmaları</h2>
              <Badge className="bg-[#F97316]">{kiralikFirmalar.length}</Badge>
            </div>
          </div>

          {kiralikFirmalar.length === 0 ? (
            <div className="text-center py-10 bg-white rounded-lg border border-gray-200">
              <Truck size={40} className="mx-auto text-gray-300 mb-3" />
              <p className="text-gray-500">Henüz kiralık araç firması yok.</p>
              <p className="text-xs text-gray-400 mt-1">Kiralık araç eklediğinizde firma otomatik görünür.</p>
            </div>
          ) : (
            <div className="bg-white rounded-lg border border-gray-200 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Firma Adı</TableHead>
                    <TableHead className="text-center">Araç Sayısı</TableHead>
                    <TableHead>İletişim</TableHead>
                    <TableHead className="text-center">Durum</TableHead>
                    <TableHead className="hidden md:table-cell text-right">İşlemler</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {kiralikFirmalar.map(([firmaAdi, aracListesi]) => {
                    // Numaralar kullanıcının yazdığı gibi düşüyordu: aynı listede
                    // "+90 (506) 793 06 82" ile "05333598347" yan yanaydı. Gösterim tek
                    // biçime getiriliyor; numaraya benzemeyen metne dokunulmuyor
                    // (bkz. lib/utils/telefon). Veritabanındaki değer DEĞİŞMİYOR.
                    const iletisimHam = aracListesi.find((a) => a.kiralik_iletisim)?.kiralik_iletisim ?? "";
                    const iletisim = telefonGoster(iletisimHam) || "—";
                    return (
                      <TableRow
                        key={firmaAdi}
                        {...uzunBasma((x, y) => setKiralikMenu({ ad: firmaAdi, araclar: aracListesi, x, y }), {
                          secimKapali: true, sagTikYok: true,
                          atla: (hedef) => !!hedef?.closest("button, a, input"),
                        })}
                      >
                        {/* Kiralama firması adı da uzun olabilir → aynı şekilde kısaltılır. */}
                        <TableCell className="font-medium max-w-[220px] sm:max-w-[360px] lg:max-w-[560px]">
                          <span className="block truncate" title={firmaAdi}>{firmaAdi}</span>
                        </TableCell>
                        <TableCell className="text-center">
                          <Badge variant="secondary">{aracListesi.length}</Badge>
                        </TableCell>
                        <TableCell className="text-gray-600 tabular-nums whitespace-nowrap">
                          {/* title: kayıtta ne yazıyorsa o — biçim değişti diye asıl
                              değerin görülemez olması istenmiyor. */}
                          <span title={iletisimHam || undefined}>{iletisim}</span>
                        </TableCell>
                        <TableCell className="text-center">
                          {(() => {
                            const aktifSayisi = aracListesi.filter((a) => (a.durum ?? "aktif") === "aktif").length;
                            const pasifSayisi = aracListesi.length - aktifSayisi;
                            const tumPasif = aktifSayisi === 0 && aracListesi.length > 0;
                            const tumAktif = pasifSayisi === 0;
                            return (
                              <button
                                onClick={() => {
                                  const yeniDurum = tumPasif ? "aktif" : "pasif";
                                  if (confirm(`"${firmaAdi}" firmasına ait ${aracListesi.length} aracı ${yeniDurum === "pasif" ? "pasife almak" : "aktif yapmak"} istediğinize emin misiniz?`)) {
                                    handleKiralikFirmaDurumDegistir(aracListesi, yeniDurum);
                                  }
                                }}
                                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                                  tumPasif
                                    ? "bg-red-100 text-red-700 hover:bg-red-200"
                                    : tumAktif
                                    ? "bg-green-100 text-green-700 hover:bg-green-200"
                                    : "bg-yellow-100 text-yellow-700 hover:bg-yellow-200"
                                }`}
                              >
                                {tumPasif ? "Pasif" : tumAktif ? "Aktif" : `${aktifSayisi}A/${pasifSayisi}P`}
                              </button>
                            );
                          })()}
                        </TableCell>
                        <TableCell className="hidden md:table-cell text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                const yeniAd = prompt("Yeni firma adı:", firmaAdi);
                                if (yeniAd && yeniAd.trim() && yeniAd.trim() !== firmaAdi) {
                                  handleKiralikFirmaRename(firmaAdi, yeniAd.trim());
                                }
                              }}
                              title="Firma adını düzenle"
                            >
                              <Pencil size={14} />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-red-500 hover:text-red-700"
                              onClick={() => {
                                if (aracListesi.length > 0) {
                                  toast.error(`"${firmaAdi}" firmasına ait ${aracListesi.length} araç bulunuyor. Firma silinemez.`, { duration: toastSuresi() });
                                  return;
                                }
                                if (confirm(`"${firmaAdi}" firma bilgisini silmek istediğinize emin misiniz?`)) {
                                  handleKiralikFirmaSil(firmaAdi, aracListesi);
                                }
                              }}
                              title="Sil"
                            >
                              <Trash2 size={14} />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      )}

      {/* Firma ekleme/düzenleme penceresi (ayrı sayfa yerine dialog) */}
      <Dialog open={formAcik} onOpenChange={(o) => { if (!o) { setFormAcik(false); setDuzenleFirma(null); } }}>
        {/* pb-0: Kaydet/İptal şeridi altta; alt iç boşluk kalsaydı şeridin ALTINDA ince
            bir aralık açık kalır ve form içeriği (Kaşe/Antet başlıkları) oradan görünürdü.
            SABİT YÜKSEKLİK (h-[90vh] + grid-rows-[auto_1fr]): sekmeler arasında gezinirken
            pencere büyüyüp küçülmesin. Eskiden yükseklik içeriğe göreydi; Firma Bilgileri
            sekmesi uzun, SMTP sekmesi kısa olduğu için pencere her tıklamada zıplıyordu.
            Kaydırma artık pencerenin değil, sekme içeriğinin işi (bkz. firma-form). */}
        <DialogContent className="w-[95vw] max-w-[95vw] sm:max-w-3xl h-[90vh] grid-rows-[auto_1fr] overflow-hidden p-5 pb-0">
          <DialogHeader>
            {/* Uzun firma adı başlığı genişletip yatay kaydırmaya yol açmasın: string düzeyinde kısalt + truncate.
                pr-8: sağ üstteki × kapat butonuna yer bırak. */}
            <DialogTitle className="truncate pr-8">
              {duzenleFirma
                ? `Firma Düzenle — ${duzenleFirma.firma_adi.length > 55 ? duzenleFirma.firma_adi.slice(0, 55).trimEnd() + "…" : duzenleFirma.firma_adi}`
                : "Yeni Firma Ekle"}
            </DialogTitle>
          </DialogHeader>
          {formAcik && (
            <FirmaForm
              firma={duzenleFirma ?? undefined}
              onSuccess={() => { setFormAcik(false); setDuzenleFirma(null); loadFirmalar(); }}
              onCancel={() => { setFormAcik(false); setDuzenleFirma(null); }}
            />
          )}
        </DialogContent>
      </Dialog>
      {/* SATIR İŞLEM MENÜLERİ — telefonda basılı tutunca. İşlemler sütunuyla aynı işler. */}
      {firmaMenu && (
        <SagTikMenu
          x={firmaMenu.x} y={firmaMenu.y} onKapat={() => setFirmaMenu(null)}
          baslik={firmaMenu.firma.firma_adi}
        >
          <SagTikMaddesi simge={<Pencil size={15} className="shrink-0 text-blue-600" />}
            onClick={() => { setDuzenleFirma(firmaMenu.firma); setFormAcik(true); setFirmaMenu(null); }}>
            Düzenle
          </SagTikMaddesi>
        </SagTikMenu>
      )}
      {kiralikMenu && (
        <SagTikMenu
          x={kiralikMenu.x} y={kiralikMenu.y} onKapat={() => setKiralikMenu(null)}
          baslik={`${kiralikMenu.ad} · ${kiralikMenu.araclar.length} araç`}
        >
          <SagTikMaddesi simge={<Pencil size={15} className="shrink-0 text-blue-600" />}
            onClick={() => {
              const eski = kiralikMenu.ad;
              setKiralikMenu(null);
              const yeniAd = prompt("Yeni firma adı:", eski);
              if (yeniAd && yeniAd.trim() && yeniAd.trim() !== eski) handleKiralikFirmaRename(eski, yeniAd.trim());
            }}>
            Firma adını düzenle
          </SagTikMaddesi>
          <SagTikMaddesi tehlike simge={<Trash2 size={15} className="shrink-0" />}
            onClick={() => {
              const ad = kiralikMenu.ad;
              const liste = kiralikMenu.araclar;
              setKiralikMenu(null);
              // Araç bağlıysa silinmez — düğmedeki kuralın AYNISI, iki yerde farklı davranmasın.
              if (liste.length > 0) {
                toast.error(`"${ad}" firmasına ait ${liste.length} araç bulunuyor. Firma silinemez.`, { duration: toastSuresi() });
                return;
              }
              if (confirm(`"${ad}" firma bilgisini silmek istediğinize emin misiniz?`)) handleKiralikFirmaSil(ad, liste);
            }}>
            Sil
          </SagTikMaddesi>
        </SagTikMenu>
      )}
    </div>
  );
}
