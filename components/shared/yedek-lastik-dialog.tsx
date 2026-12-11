// YEDEK LASTİK EKLE / DÜZENLE — Araç Lastikleri ekranından açılır.
//
// TEK PENCERE, İKİ İŞ: yeni yedek eklemek ve var olan kaydı düzeltmek aynı
// alanları ister. Araç satırındaki "+" ile açılırsa araç hazır seçili gelir,
// havuzdan ("aracı belli olmayan") açılırsa araç boş gelir.
//
// ARAÇ ZORUNLU DEĞİL: hangi araca ait olduğu bilinmeyen lastik havuzda durur.
// Boş bırakılan "belirsiz"dir — ölçü tutuyor diye bir araca bağlanmaz.
//
// PENCERE YÜKSEKLİĞİ SABİT: alanlar her kipte aynı, seçimle zıplamaz.
"use client";

import { useEffect, useState } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { createLastikStok, updateLastikStok } from "@/lib/supabase/queries/lastik-stok";
import type { LastikStok, LastikStokInsert } from "@/lib/supabase/types";
import toast from "react-hot-toast";

export type AracSecenek = { id: string; plaka: string };

/** Mevsim ZORUNLU DEĞİL: boş kalırsa "Belirtilmemiş" — dört mevsim sayılmaz. */
export const MEVSIMLER = [
  { deger: "", etiket: "Belirtilmemiş" },
  { deger: "yazlik", etiket: "Yazlık" },
  { deger: "kislik", etiket: "Kışlık" },
  { deger: "dort_mevsim", etiket: "Dört Mevsim" },
] as const;

type Mevsim = LastikStok["mevsim"];

export const mevsimYaz = (m: Mevsim) =>
  MEVSIMLER.find((x) => x.deger === (m ?? ""))?.etiket ?? "Belirtilmemiş";

const mevsimOku = (v: string): Mevsim => (v ? (v as Exclude<Mevsim, null>) : null);
const bosNull = (v: string) => (v.trim() ? v.trim() : null);

const BOS = {
  olcu: "", marka: "", mevsim: "", adet: "4",
  uretim_yili: "", alinma_tarihi: "", yer: "", arac_id: "",
};

const alan = "h-9 bg-white text-[13px]";
const etiket = "block text-[12px] font-medium text-gray-600";
const secim = `${alan} w-full rounded-md border border-gray-200 px-2`;

export default function YedekLastikDialog({
  acik, kapat, kayit, aracId, araclar, olcuOnerileri, yerOnerileri, onKaydedildi,
}: {
  acik: boolean;
  kapat: () => void;
  /** Dolu ise düzenleme, boş ise yeni kayıt. */
  kayit?: LastikStok | null;
  /** Yeni kayıtta hazır seçili gelecek araç. */
  aracId?: string | null;
  araclar: AracSecenek[];
  olcuOnerileri: string[];
  yerOnerileri: string[];
  onKaydedildi: () => void;
}) {
  const [form, setForm] = useState({ ...BOS });
  const [kaydediliyor, setKaydediliyor] = useState(false);

  // Pencere her açılışta doldurulur: önceki kaydın değerleri yenisine sızmasın.
  useEffect(() => {
    if (!acik) return;
    if (kayit) {
      setForm({
        olcu: kayit.olcu,
        marka: kayit.marka ?? "",
        mevsim: kayit.mevsim ?? "",
        adet: String(kayit.adet),
        uretim_yili: kayit.uretim_yili != null ? String(kayit.uretim_yili) : "",
        alinma_tarihi: kayit.alinma_tarihi ?? "",
        yer: kayit.yer ?? "",
        arac_id: kayit.arac_id ?? "",
      });
    } else {
      setForm({ ...BOS, arac_id: aracId ?? "" });
    }
  }, [acik, kayit, aracId]);

  async function kaydet() {
    if (!form.olcu.trim()) { toast.error("Lastik ölçüsü yazılmalı (örn. 215/65 R16)."); return; }
    const adet = Number(form.adet.replace(/[^0-9]/g, ""));
    if (!Number.isFinite(adet) || adet < 1) {
      toast.error("Adet en az 1 olmalı; stok bittiyse kaydı silin.");
      return;
    }
    const veri: LastikStokInsert = {
      olcu: form.olcu.trim(),
      marka: bosNull(form.marka),
      mevsim: mevsimOku(form.mevsim),
      adet,
      uretim_yili: form.uretim_yili.trim() ? Number(form.uretim_yili) : null,
      alinma_tarihi: bosNull(form.alinma_tarihi),
      yer: bosNull(form.yer),
      arac_id: bosNull(form.arac_id),
    };
    setKaydediliyor(true);
    try {
      if (kayit) await updateLastikStok(kayit.id, veri);
      else await createLastikStok(veri);
      const plaka = araclar.find((a) => a.id === veri.arac_id)?.plaka;
      toast.success(
        `${veri.olcu} · ${adet} adet ${kayit ? "güncellendi" : "eklendi"}${plaka ? " · " + plaka : ""}.`,
      );
      onKaydedildi();
      kapat();
    } catch (e) {
      // SESSİZ GEÇME: pencere kapanıp kayıt oluşmazsa kullanıcı eklendi sanır.
      toast.error(`Kaydedilemedi: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setKaydediliyor(false);
    }
  }

  return (
    <Dialog open={acik} onOpenChange={(o) => { if (!o) kapat(); }}>
      {/* sm: öneki ŞART: öneksiz max-w sınıfı bileşenin kendi sm:max-w-sm'ini ezemez. */}
      <DialogContent className="max-w-lg sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-[15px]">
            {kayit ? "Yedek Lastiği Düzenle" : "Yedek Lastik Ekle"}
          </DialogTitle>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-3">
          <label className="col-span-2">
            <span className={etiket}>Ölçü <span className="text-red-500">*</span></span>
            <Input className={alan} list="yedek-olculeri" placeholder="215/65 R16"
              value={form.olcu} autoFocus
              onChange={(e) => setForm((p) => ({ ...p, olcu: e.target.value }))} />
          </label>

          <label>
            <span className={etiket}>Mevsim</span>
            <select className={secim} value={form.mevsim}
              onChange={(e) => setForm((p) => ({ ...p, mevsim: e.target.value }))}>
              {MEVSIMLER.map((m) => <option key={m.deger} value={m.deger}>{m.etiket}</option>)}
            </select>
          </label>

          <label>
            <span className={etiket}>Adet <span className="text-red-500">*</span></span>
            <Input className={`${alan} text-right`} inputMode="numeric" value={form.adet}
              onChange={(e) => setForm((p) => ({ ...p, adet: e.target.value.replace(/[^0-9]/g, "") }))} />
          </label>

          <label>
            <span className={etiket}>Marka</span>
            <Input className={alan} placeholder="Goodyear" value={form.marka}
              onChange={(e) => setForm((p) => ({ ...p, marka: e.target.value }))} />
          </label>

          <label>
            <span className={etiket}>Üretim (DOT) yılı</span>
            <Input className={`${alan} text-right`} inputMode="numeric" placeholder="2024"
              value={form.uretim_yili}
              onChange={(e) => setForm((p) => ({ ...p, uretim_yili: e.target.value.replace(/[^0-9]/g, "").slice(0, 4) }))} />
          </label>

          <label>
            <span className={etiket}>Hangi aracın yedeği</span>
            <select className={secim} value={form.arac_id}
              onChange={(e) => setForm((p) => ({ ...p, arac_id: e.target.value }))}>
              {/* Boş ilk sırada: bilinmiyorsa boş kalır, tahmin edilmez. */}
              <option value="">Belirsiz (havuzda dursun)</option>
              {araclar.map((a) => <option key={a.id} value={a.id}>{a.plaka}</option>)}
            </select>
          </label>

          <label>
            <span className={etiket}>Nerede duruyor</span>
            <Input className={alan} list="yedek-yerleri" placeholder="Merkez depo"
              value={form.yer}
              onChange={(e) => setForm((p) => ({ ...p, yer: e.target.value }))} />
          </label>

          <label className="col-span-2">
            <span className={etiket}>Alınma tarihi</span>
            <Input className={`${alan} w-full`} type="date" value={form.alinma_tarihi}
              onChange={(e) => setForm((p) => ({ ...p, alinma_tarihi: e.target.value }))} />
          </label>
        </div>

        <datalist id="yedek-olculeri">
          {olcuOnerileri.map((o) => <option key={o} value={o} />)}
        </datalist>
        <datalist id="yedek-yerleri">
          {yerOnerileri.map((y) => <option key={y} value={y} />)}
        </datalist>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={kapat}>Vazgeç</Button>
          <Button type="button" disabled={kaydediliyor} onClick={() => void kaydet()}>
            {kaydediliyor ? "Kaydediliyor…" : kayit ? "Güncelle" : "Ekle"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
