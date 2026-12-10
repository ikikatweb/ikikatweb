// YEDEK LASTİK STOĞU KARTI — Ayarlar > Araç Lastikleri ekranının alt bölümü.
//
// NE TUTULUYOR: ölçü, marka, adet, üretim (DOT) yılı, alınma tarihi ve NEREDE
// muhafaza edildiği. Araçla bağ yok: "şu ölçüden şu kadar var, şurada duruyor".
//
// SATIRLAR YERİNDE DÜZENLENİR: ayrı bir pencere açılmıyor, hücreden çıkınca
// (blur) değişen alan kaydediliyor. Kayıt başarısızsa eski değer geri yazılır ve
// hata gösterilir — ekranda kalıp veritabanında olmaması en kötüsü.
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  getLastikStok, createLastikStok, updateLastikStok, deleteLastikStok,
} from "@/lib/supabase/queries/lastik-stok";
import type { LastikStok, LastikStokInsert } from "@/lib/supabase/types";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Plus, Trash2, Package } from "lucide-react";
import toast from "react-hot-toast";

const BOS = { olcu: "", marka: "", adet: "4", uretim_yili: "", alinma_tarihi: "", yer: "" };

/** "" → null; boş alan veritabanına boş metin olarak gitmesin. */
const bosNull = (v: string) => (v.trim() ? v.trim() : null);

const tamSayi = (v: string): number | null => {
  const n = Number(v.replace(/[^0-9]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
};

export default function LastikStokKarti({ yazabilir }: { yazabilir: boolean }) {
  const [kayitlar, setKayitlar] = useState<LastikStok[]>([]);
  const [loading, setLoading] = useState(true);
  const [yeni, setYeni] = useState({ ...BOS });
  const [ekleniyor, setEkleniyor] = useState(false);

  const yukle = useCallback(async () => {
    try {
      setKayitlar(await getLastikStok());
    } catch (e) {
      // SESSİZ GEÇME: boş liste "stok yok" diye okunur.
      toast.error(`Lastik stoğu okunamadı: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void yukle(); }, [yukle]);

  const toplam = kayitlar.reduce((t, k) => t + (k.adet ?? 0), 0);
  const olcuSayisi = new Set(kayitlar.map((k) => k.olcu)).size;
  // Daha önce yazılmış yerler öneri olarak çıksın; her seferinde yeniden yazılmasın.
  const yerler = useMemo(
    () => [...new Set(kayitlar.map((k) => k.yer).filter((x): x is string => !!x))].sort(
      (a, b) => a.localeCompare(b, "tr"),
    ),
    [kayitlar],
  );

  async function ekle() {
    if (!yeni.olcu.trim()) { toast.error("Lastik ölçüsü yazılmalı (örn. 205/55 R16)."); return; }
    const adet = tamSayi(yeni.adet);
    if (!adet) { toast.error("Adet en az 1 olmalı."); return; }
    const kayit: LastikStokInsert = {
      olcu: yeni.olcu.trim(),
      marka: bosNull(yeni.marka),
      adet,
      uretim_yili: yeni.uretim_yili.trim() ? Number(yeni.uretim_yili) : null,
      alinma_tarihi: bosNull(yeni.alinma_tarihi),
      yer: bosNull(yeni.yer),
    };
    setEkleniyor(true);
    try {
      const eklenen = await createLastikStok(kayit);
      setKayitlar((p) => [eklenen, ...p]);
      setYeni({ ...BOS });
      toast.success(`${eklenen.olcu} · ${eklenen.adet} adet eklendi.`);
    } catch (e) {
      toast.error(`Eklenemedi: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setEkleniyor(false);
    }
  }

  /** Hücreden çıkınca kaydet; başarısızsa satırı eski hâline döndür. */
  async function yaz(kayit: LastikStok, yama: Partial<LastikStokInsert>) {
    const anahtar = Object.keys(yama)[0] as keyof LastikStok;
    if (String(kayit[anahtar] ?? "") === String(Object.values(yama)[0] ?? "")) return;
    const onceki = kayitlar;
    setKayitlar((p) => p.map((k) => (k.id === kayit.id ? { ...k, ...yama } : k)));
    try {
      await updateLastikStok(kayit.id, yama);
    } catch (e) {
      setKayitlar(onceki);
      toast.error(`${kayit.olcu} kaydedilemedi: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async function sil(kayit: LastikStok) {
    const onay = window.confirm(
      `${kayit.olcu}${kayit.marka ? " · " + kayit.marka : ""} · ${kayit.adet} adet kaydı silinsin mi?`,
    );
    if (!onay) return;
    const onceki = kayitlar;
    setKayitlar((p) => p.filter((k) => k.id !== kayit.id));
    try {
      await deleteLastikStok(kayit.id);
    } catch (e) {
      setKayitlar(onceki);
      toast.error(`Silinemedi: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  const hucre = "h-8 bg-white text-[13px]";

  return (
    <div className="mt-6">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-[15px] font-semibold text-[#1E3A5F]">
          <Package size={17} /> Yedek Lastik Stoğu
        </h2>
        <span className="text-[12.5px] text-gray-600">
          {kayitlar.length > 0
            ? `${toplam} lastik · ${olcuSayisi} ayrı ölçü`
            : "Kayıt yok"}
        </span>
      </div>

      <div className="rounded-lg border border-gray-200 bg-white">
        {yazabilir && (
          <div className="flex flex-wrap items-end gap-2 border-b border-gray-200 p-3">
            <label className="text-[12px] text-gray-600">
              Ölçü *
              <Input className={`${hucre} w-36`} placeholder="205/55 R16" value={yeni.olcu}
                onChange={(e) => setYeni((p) => ({ ...p, olcu: e.target.value }))} />
            </label>
            <label className="text-[12px] text-gray-600">
              Marka
              <Input className={`${hucre} w-32`} placeholder="Lassa" value={yeni.marka}
                onChange={(e) => setYeni((p) => ({ ...p, marka: e.target.value }))} />
            </label>
            <label className="text-[12px] text-gray-600">
              Adet *
              <Input className={`${hucre} w-16 text-right`} inputMode="numeric" value={yeni.adet}
                onChange={(e) => setYeni((p) => ({ ...p, adet: e.target.value.replace(/[^0-9]/g, "") }))} />
            </label>
            <label className="text-[12px] text-gray-600">
              Üretim yılı
              <Input className={`${hucre} w-20 text-right`} inputMode="numeric" placeholder="2024"
                value={yeni.uretim_yili}
                onChange={(e) => setYeni((p) => ({ ...p, uretim_yili: e.target.value.replace(/[^0-9]/g, "").slice(0, 4) }))} />
            </label>
            <label className="text-[12px] text-gray-600">
              Alınma tarihi
              <Input className={`${hucre} w-36`} type="date" value={yeni.alinma_tarihi}
                onChange={(e) => setYeni((p) => ({ ...p, alinma_tarihi: e.target.value }))} />
            </label>
            <label className="text-[12px] text-gray-600">
              Nerede duruyor
              <Input className={`${hucre} w-44`} list="lastik-yerleri" placeholder="Merkez depo"
                value={yeni.yer}
                onChange={(e) => setYeni((p) => ({ ...p, yer: e.target.value }))} />
            </label>
            <Button type="button" size="sm" className="h-8" disabled={ekleniyor} onClick={() => void ekle()}>
              <Plus size={14} className="mr-1" /> {ekleniyor ? "Ekleniyor…" : "Ekle"}
            </Button>
          </div>
        )}

        <datalist id="lastik-yerleri">
          {yerler.map((y) => <option key={y} value={y} />)}
        </datalist>

        {loading ? (
          <div className="space-y-2 p-3">
            {[...Array(3)].map((_, i) => <div key={i} className="h-9 animate-pulse rounded bg-gray-200" />)}
          </div>
        ) : kayitlar.length === 0 ? (
          <p className="px-3 py-8 text-center text-[13px] text-gray-500">
            Henüz yedek lastik kaydı yok.{yazabilir ? " Yukarıdaki satırdan ekleyebilirsiniz." : ""}
          </p>
        ) : (
          <div className="max-h-[50vh] overflow-auto">
            <Table noWrapper>
              <TableHeader className="sticky top-0 z-10 bg-white shadow-sm">
                <TableRow>
                  <TableHead>Ölçü</TableHead>
                  <TableHead>Marka</TableHead>
                  <TableHead className="text-right">Adet</TableHead>
                  <TableHead className="hidden md:table-cell">Üretim yılı</TableHead>
                  <TableHead className="hidden md:table-cell">Alınma tarihi</TableHead>
                  <TableHead>Nerede duruyor</TableHead>
                  <TableHead className="hidden lg:table-cell whitespace-nowrap">Ekleyen</TableHead>
                  {yazabilir && <TableHead className="w-[44px]" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {kayitlar.map((k) => (
                  <TableRow key={k.id} className="hover:bg-gray-50">
                    <TableCell>
                      <Input className={`${hucre} w-32 font-semibold`} defaultValue={k.olcu} disabled={!yazabilir}
                        onBlur={(e) => {
                          if (!e.target.value.trim()) { e.target.value = k.olcu; return; }
                          void yaz(k, { olcu: e.target.value.trim() });
                        }} />
                    </TableCell>
                    <TableCell>
                      <Input className={`${hucre} w-28`} defaultValue={k.marka ?? ""} disabled={!yazabilir}
                        onBlur={(e) => void yaz(k, { marka: bosNull(e.target.value) })} />
                    </TableCell>
                    <TableCell className="text-right">
                      <Input className={`${hucre} w-16 text-right`} inputMode="numeric"
                        defaultValue={String(k.adet)} disabled={!yazabilir}
                        onBlur={(e) => {
                          const n = tamSayi(e.target.value);
                          // 0 ya da boş: adet sıfırsa satır silinmeli, sessizce 0 yazılmaz.
                          if (!n) { e.target.value = String(k.adet); toast.error("Adet en az 1 olmalı; stok bittiyse satırı silin."); return; }
                          void yaz(k, { adet: n });
                        }} />
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      <Input className={`${hucre} w-20 text-right`} inputMode="numeric"
                        defaultValue={k.uretim_yili != null ? String(k.uretim_yili) : ""} disabled={!yazabilir}
                        onBlur={(e) => {
                          const ham = e.target.value.replace(/[^0-9]/g, "").slice(0, 4);
                          void yaz(k, { uretim_yili: ham ? Number(ham) : null });
                        }} />
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      <Input className={`${hucre} w-36`} type="date"
                        defaultValue={k.alinma_tarihi ?? ""} disabled={!yazabilir}
                        onBlur={(e) => void yaz(k, { alinma_tarihi: bosNull(e.target.value) })} />
                    </TableCell>
                    <TableCell>
                      <Input className={`${hucre} w-44`} list="lastik-yerleri"
                        defaultValue={k.yer ?? ""} disabled={!yazabilir}
                        placeholder={yazabilir ? "Merkez depo" : "—"}
                        onBlur={(e) => void yaz(k, { yer: bosNull(e.target.value) })} />
                    </TableCell>
                    <TableCell className="hidden lg:table-cell whitespace-nowrap text-[12px] text-gray-500">
                      {k.ekleyen_ad ?? "—"}
                      {k.created_at ? ` · ${new Date(k.created_at).toLocaleDateString("tr-TR")}` : ""}
                    </TableCell>
                    {yazabilir && (
                      <TableCell>
                        <button type="button" title="Kaydı sil" onClick={() => void sil(k)}
                          className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600">
                          <Trash2 size={15} />
                        </button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </div>
  );
}
