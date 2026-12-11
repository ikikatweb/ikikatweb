// YEDEK LASTİK STOĞU KARTI — Ayarlar > Araç Lastikleri ekranının alt bölümü.
//
// NE TUTULUYOR: ölçü, marka, mevsim (zorunlu değil), adet, üretim (DOT) yılı,
// alınma tarihi, NEREDE muhafaza edildiği ve HANGİ ARACIN yedeği olduğu.
//
// ARAÇ ZORUNLU DEĞİL: çoğu yedek "şu ölçüden şu kadar var" diye duruyor, ama
// sökülüp saklanan takımların hangi araçtan çıktığı belli. Boş bırakılan satır
// "belirsiz"dir — ölçü tutuyor diye araca bağlanmaz (sql/lastik_stok_arac.sql).
//
// SATIRLAR SALT OKUNUR, DÜZENLEME AYRI ADIM: önceden hücreler doğrudan yazılabiliyordu
// ve yanlışlıkla girilen kayıt değişiyordu. Artık kalem düğmesine basılan satır
// düzenleme kipine geçer, Kaydet/İptal ile çıkılır. Kayıt başarısızsa satır eski
// hâline döner ve hata gösterilir — ekranda kalıp veritabanında olmaması en kötüsü.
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
import { Plus, Trash2, Package, Pencil, Check, X } from "lucide-react";
import toast from "react-hot-toast";

const BOS = {
  olcu: "", marka: "", mevsim: "", adet: "4", uretim_yili: "", alinma_tarihi: "",
  yer: "", arac_id: "",
};

/** Karta araç listesi dışarıdan verilir; ekran zaten araçları yüklüyor. */
type AracSecenek = { id: string; plaka: string };

/** Mevsim ZORUNLU DEĞİL: boş kalırsa "Belirtilmemiş" yazar, dört mevsim sayılmaz. */
const MEVSIMLER = [
  { deger: "", etiket: "Belirtilmemiş" },
  { deger: "yazlik", etiket: "Yazlık" },
  { deger: "kislik", etiket: "Kışlık" },
  { deger: "dort_mevsim", etiket: "Dört Mevsim" },
] as const;

type Mevsim = LastikStok["mevsim"];

const mevsimYaz = (m: Mevsim) =>
  MEVSIMLER.find((x) => x.deger === (m ?? ""))?.etiket ?? "Belirtilmemiş";

/** Seçim kutusundan gelen metin → kolona yazılacak değer. */
const mevsimOku = (v: string): Mevsim => (v ? (v as Exclude<Mevsim, null>) : null);

/** "" → null; boş alan veritabanına boş metin olarak gitmesin. */
const bosNull = (v: string) => (v.trim() ? v.trim() : null);

const tamSayi = (v: string): number | null => {
  const n = Number(v.replace(/[^0-9]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
};

const hucre = "h-8 bg-white text-[13px]";

export default function LastikStokKarti(
  { yazabilir, araclar = [], onDegisti }:
  { yazabilir: boolean; araclar?: AracSecenek[]; onDegisti?: () => void },
) {
  const [kayitlar, setKayitlar] = useState<LastikStok[]>([]);
  const [loading, setLoading] = useState(true);
  const [yeni, setYeni] = useState({ ...BOS });
  const [ekleniyor, setEkleniyor] = useState(false);
  // Düzenlenen satırın id'si ve o satırın taslağı. Taslak kaydedilene kadar
  // listedeki kayıt DEĞİŞMEZ; İptal'de hiçbir iz kalmaz.
  const [duzenlenen, setDuzenlenen] = useState<string | null>(null);
  const [taslak, setTaslak] = useState({ ...BOS });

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

  // Plaka KOPYALANMAZ, araç kaydından okunur: araç plakası değişirse burada da
  // kendiliğinden güncel görünür.
  const plakaBul = useCallback(
    (aracId: string | null) => (aracId ? araclar.find((a) => a.id === aracId)?.plaka ?? null : null),
    [araclar],
  );

  async function ekle() {
    if (!yeni.olcu.trim()) { toast.error("Lastik ölçüsü yazılmalı (örn. 205/55 R16)."); return; }
    const adet = tamSayi(yeni.adet);
    if (!adet) { toast.error("Adet en az 1 olmalı."); return; }
    const kayit: LastikStokInsert = {
      olcu: yeni.olcu.trim(),
      marka: bosNull(yeni.marka),
      mevsim: mevsimOku(yeni.mevsim),
      adet,
      uretim_yili: yeni.uretim_yili.trim() ? Number(yeni.uretim_yili) : null,
      alinma_tarihi: bosNull(yeni.alinma_tarihi),
      yer: bosNull(yeni.yer),
      arac_id: bosNull(yeni.arac_id),
    };
    setEkleniyor(true);
    try {
      const eklenen = await createLastikStok(kayit);
      setKayitlar((p) => [eklenen, ...p]);
      setYeni({ ...BOS });
      // Üstteki araç tablosunda "stokta" rozetleri de tazelensin.
      onDegisti?.();
      toast.success(`${eklenen.olcu} · ${eklenen.adet} adet eklendi.`);
    } catch (e) {
      toast.error(`Eklenemedi: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setEkleniyor(false);
    }
  }

  /** Satırı düzenleme kipine al — alanlar taslağa kopyalanır, kayıt değişmez. */
  function duzenle(k: LastikStok) {
    setDuzenlenen(k.id);
    setTaslak({
      olcu: k.olcu,
      marka: k.marka ?? "",
      mevsim: k.mevsim ?? "",
      adet: String(k.adet),
      uretim_yili: k.uretim_yili != null ? String(k.uretim_yili) : "",
      alinma_tarihi: k.alinma_tarihi ?? "",
      yer: k.yer ?? "",
      arac_id: k.arac_id ?? "",
    });
  }

  /** Düzenleme kipinden Kaydet — bütün alanlar tek seferde yazılır. */
  async function kaydet(kayit: LastikStok) {
    if (!taslak.olcu.trim()) { toast.error("Lastik ölçüsü boş bırakılamaz."); return; }
    const adet = tamSayi(taslak.adet);
    if (!adet) { toast.error("Adet en az 1 olmalı; stok bittiyse satırı silin."); return; }
    const yama: Partial<LastikStokInsert> = {
      olcu: taslak.olcu.trim(),
      marka: bosNull(taslak.marka),
      mevsim: mevsimOku(taslak.mevsim),
      adet,
      uretim_yili: taslak.uretim_yili.trim() ? Number(taslak.uretim_yili) : null,
      alinma_tarihi: bosNull(taslak.alinma_tarihi),
      yer: bosNull(taslak.yer),
      arac_id: bosNull(taslak.arac_id),
    };
    const onceki = kayitlar;
    setKayitlar((p) => p.map((k) => (k.id === kayit.id ? { ...k, ...yama } : k)));
    setDuzenlenen(null);
    try {
      await updateLastikStok(kayit.id, yama);
      onDegisti?.();
    } catch (e) {
      // KAYDEDİLMEDİYSE EKRAN DA GERİ ALINIR: değişiklik ekranda kalıp
      // veritabanına geçmemiş olmasın.
      setKayitlar(onceki);
      toast.error(`${kayit.olcu} kaydedilemedi: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async function sil(kayit: LastikStok) {
    const plaka = plakaBul(kayit.arac_id);
    const onay = window.confirm(
      `${kayit.olcu}${kayit.marka ? " · " + kayit.marka : ""} · ${mevsimYaz(kayit.mevsim)} · ${kayit.adet} adet${plaka ? " · " + plaka : ""} kaydı silinsin mi?`,
    );
    if (!onay) return;
    const onceki = kayitlar;
    setKayitlar((p) => p.filter((k) => k.id !== kayit.id));
    try {
      await deleteLastikStok(kayit.id);
      onDegisti?.();
    } catch (e) {
      setKayitlar(onceki);
      toast.error(`Silinemedi: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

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
              Mevsim
              <select className={`${hucre} block w-36 rounded-md border border-gray-200 px-2`}
                value={yeni.mevsim}
                onChange={(e) => setYeni((p) => ({ ...p, mevsim: e.target.value }))}>
                {MEVSIMLER.map((m) => <option key={m.deger} value={m.deger}>{m.etiket}</option>)}
              </select>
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
              Araç
              <select className={`${hucre} block w-40 rounded-md border border-gray-200 px-2`}
                value={yeni.arac_id}
                onChange={(e) => setYeni((p) => ({ ...p, arac_id: e.target.value }))}>
                {/* Boş seçenek ilk sırada: hangi aracın olduğu bilinmiyorsa boş kalır */}
                <option value="">Belirsiz</option>
                {araclar.map((a) => <option key={a.id} value={a.id}>{a.plaka}</option>)}
              </select>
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
                  <TableHead>Mevsim</TableHead>
                  <TableHead className="text-right">Adet</TableHead>
                  <TableHead className="hidden md:table-cell">Üretim yılı</TableHead>
                  <TableHead className="hidden md:table-cell">Alınma tarihi</TableHead>
                  <TableHead className="whitespace-nowrap">Araç</TableHead>
                  <TableHead>Nerede duruyor</TableHead>
                  <TableHead className="hidden lg:table-cell whitespace-nowrap">Ekleyen</TableHead>
                  {yazabilir && <TableHead className="w-[120px] text-right">İşlem</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {kayitlar.map((k) => {
                  const kip = duzenlenen === k.id;
                  return (
                    <TableRow key={k.id} className={kip ? "bg-blue-50/50" : "hover:bg-gray-50"}>
                      <TableCell className="font-semibold whitespace-nowrap">
                        {kip ? (
                          <Input className={`${hucre} w-32`} value={taslak.olcu}
                            onChange={(e) => setTaslak((p) => ({ ...p, olcu: e.target.value }))} />
                        ) : k.olcu}
                      </TableCell>
                      <TableCell className="text-[13px] text-gray-700">
                        {kip ? (
                          <Input className={`${hucre} w-28`} value={taslak.marka}
                            onChange={(e) => setTaslak((p) => ({ ...p, marka: e.target.value }))} />
                        ) : (k.marka ?? "—")}
                      </TableCell>
                      <TableCell className="text-[13px]">
                        {kip ? (
                          <select className={`${hucre} w-36 rounded-md border border-gray-200 px-2`}
                            value={taslak.mevsim}
                            onChange={(e) => setTaslak((p) => ({ ...p, mevsim: e.target.value }))}>
                            {MEVSIMLER.map((m) => <option key={m.deger} value={m.deger}>{m.etiket}</option>)}
                          </select>
                        ) : (
                          <span className={k.mevsim ? "text-gray-700" : "text-gray-400"}>
                            {mevsimYaz(k.mevsim)}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {kip ? (
                          <Input className={`${hucre} w-16 text-right`} inputMode="numeric" value={taslak.adet}
                            onChange={(e) => setTaslak((p) => ({ ...p, adet: e.target.value.replace(/[^0-9]/g, "") }))} />
                        ) : k.adet}
                      </TableCell>
                      <TableCell className="hidden md:table-cell text-[13px] text-gray-700">
                        {kip ? (
                          <Input className={`${hucre} w-20 text-right`} inputMode="numeric" value={taslak.uretim_yili}
                            onChange={(e) => setTaslak((p) => ({ ...p, uretim_yili: e.target.value.replace(/[^0-9]/g, "").slice(0, 4) }))} />
                        ) : (k.uretim_yili ?? "—")}
                      </TableCell>
                      <TableCell className="hidden md:table-cell whitespace-nowrap text-[13px] text-gray-700">
                        {kip ? (
                          <Input className={`${hucre} w-36`} type="date" value={taslak.alinma_tarihi}
                            onChange={(e) => setTaslak((p) => ({ ...p, alinma_tarihi: e.target.value }))} />
                        ) : (k.alinma_tarihi ? new Date(k.alinma_tarihi).toLocaleDateString("tr-TR") : "—")}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-[13px]">
                        {kip ? (
                          <select className={`${hucre} w-40 rounded-md border border-gray-200 px-2`}
                            value={taslak.arac_id}
                            onChange={(e) => setTaslak((p) => ({ ...p, arac_id: e.target.value }))}>
                            <option value="">Belirsiz</option>
                            {araclar.map((a) => <option key={a.id} value={a.id}>{a.plaka}</option>)}
                          </select>
                        ) : (
                          plakaBul(k.arac_id)
                            ? <span className="font-medium text-gray-800">{plakaBul(k.arac_id)}</span>
                            // Araca bağlı ama araç listede yok (silinmiş ya da yetki dışı):
                            // "belirsiz" demek yanlış olur, bağ duruyor.
                            : k.arac_id
                              ? <span className="text-amber-600" title="Bağlı araç listede bulunamadı">araç bulunamadı</span>
                              : <span className="text-gray-400">belirsiz</span>
                        )}
                      </TableCell>
                      <TableCell className="text-[13px] text-gray-700">
                        {kip ? (
                          <Input className={`${hucre} w-44`} list="lastik-yerleri" placeholder="Merkez depo"
                            value={taslak.yer}
                            onChange={(e) => setTaslak((p) => ({ ...p, yer: e.target.value }))} />
                        ) : (k.yer ?? <span className="text-gray-400">belirtilmemiş</span>)}
                      </TableCell>
                      <TableCell className="hidden lg:table-cell whitespace-nowrap text-[12px] text-gray-500">
                        {k.ekleyen_ad ?? "—"}
                        {k.created_at ? ` · ${new Date(k.created_at).toLocaleDateString("tr-TR")}` : ""}
                      </TableCell>
                      {yazabilir && (
                        <TableCell>
                          {kip ? (
                            <div className="flex items-center gap-1">
                              <Button type="button" size="sm" className="h-7 px-2 text-[12px]"
                                onClick={() => void kaydet(k)}>
                                <Check size={13} className="mr-1" /> Kaydet
                              </Button>
                              <button type="button" title="Vazgeç" onClick={() => setDuzenlenen(null)}
                                className="rounded p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700">
                                <X size={15} />
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-0.5">
                              <button type="button" title="Düzenle" onClick={() => duzenle(k)}
                                className="rounded p-1.5 text-gray-400 hover:bg-blue-50 hover:text-blue-600">
                                <Pencil size={15} />
                              </button>
                              <button type="button" title="Kaydı sil" onClick={() => void sil(k)}
                                className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600">
                                <Trash2 size={15} />
                              </button>
                            </div>
                          )}
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </div>
  );
}
