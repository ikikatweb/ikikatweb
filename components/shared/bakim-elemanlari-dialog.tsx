"use client";

/**
 * ÖNERİLEN BAKIM ELEMANLARI — görüntüleme penceresi.
 *
 * Yaklaşan bakım satırına sağ tıklayıp "Bakım elemanları" denince açılır. Amaç:
 * bakım kaydı açmadan, parçacıyı ararken ya da servise giderken hangi filtrenin
 * takılacağına bakabilmek.
 *
 * SALT OKUNUR. Elemanlar araç kartından yazılır (Yönetim > Araçlar > Bakım);
 * burada değiştirilmez, yoksa aynı veriyi iki yerden düzenleme çıkar.
 */

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Wrench } from "lucide-react";
import type { BakimElemani } from "@/lib/supabase/types";

export function BakimElemanlariDialog({
  acik,
  onKapat,
  plaka,
  aracAdi,
  elemanlar,
  bakimAraligi,
  bakimAraligiGun,
  sayacTipi,
}: {
  acik: boolean;
  onKapat: () => void;
  plaka: string;
  /** Marka + model, varsa. Başlıkta plakanın altında görünür. */
  aracAdi?: string | null;
  elemanlar: BakimElemani[];
  /** Araç kartındaki periyodik bakım aralığı: iş makinesinde saat, araçta km. */
  bakimAraligi?: number | null;
  /** Bakım aralığının gün karşılığı. Boşsa 365 sayılır (bakım formuyla aynı kural). */
  bakimAraligiGun?: number | null;
  sayacTipi?: string | null;
}) {
  // Değeri boş satır gösterilmez: "Polen filtresi —" kullanıcıya bir şey söylemiyor.
  const dolu = (elemanlar ?? []).filter((x) => x && x.deger && String(x.deger).trim());

  return (
    <Dialog open={acik} onOpenChange={(a) => { if (!a) onKapat(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Wrench size={17} className="shrink-0 text-emerald-600" />
            <span className="flex flex-col">
              <span>Önerilen Bakım Elemanları — {plaka}</span>
              {aracAdi && <span className="text-xs font-normal text-gray-500">{aracAdi}</span>}
            </span>
          </DialogTitle>
        </DialogHeader>

        {/* ARALIK VE SÜRE EN ÜSTTE: elemanları okumadan önce "bu araca kaç km'de
            bir bakım yapılıyor" sorusunun cevabı. Araç kartından gelir, burada
            değiştirilmez. */}
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-lg border bg-gray-50 px-3 py-2">
            <p className="text-[11px] text-gray-500">
              Önerilen bakım aralığı
            </p>
            {bakimAraligi != null ? (
              <p className="text-sm font-semibold text-[#1E3A5F]">
                {bakimAraligi.toLocaleString("tr-TR")}{" "}
                <span className="text-xs font-normal text-gray-500">
                  {sayacTipi === "saat" ? "saat" : "km"}
                </span>
              </p>
            ) : (
              <p className="text-sm text-gray-400">Girilmemiş</p>
            )}
          </div>
          <div className="rounded-lg border bg-gray-50 px-3 py-2">
            <p className="text-[11px] text-gray-500">Bakım süresi</p>
            <p className="text-sm font-semibold text-[#1E3A5F]">
              {(bakimAraligiGun ?? 365).toLocaleString("tr-TR")}{" "}
              <span className="text-xs font-normal text-gray-500">gün</span>
              {bakimAraligiGun == null && (
                <span className="ml-1 text-[10px] font-normal text-gray-400">(varsayılan)</span>
              )}
            </p>
          </div>
        </div>

        {dolu.length === 0 ? (
          <p className="py-4 text-center text-sm text-gray-500">
            Bu araç için eleman girilmemiş.
            <br />
            <span className="text-xs text-gray-400">
              Yönetim &gt; Araçlar &gt; {plaka}{" "}&gt; Bakım sekmesinden yazılabilir.
            </span>
          </p>
        ) : (
          <div className="divide-y rounded-lg border">
            {dolu.map((x, i) => (
              <div key={i} className="flex items-baseline justify-between gap-3 px-3 py-2">
                <span className="text-sm text-gray-600">{x.ad || "Eleman"}</span>
                {/* SEÇİLEBİLİR DURSUN: parça numarası çoğu zaman kopyalanıp
                    parçacıya yazılıyor; select-all ile tek tıkta alınır. */}
                <span className="select-all text-right text-sm font-semibold text-[#1E3A5F]">{x.deger}</span>
              </div>
            ))}
          </div>
        )}

        <p className="text-[11px] text-gray-400">
          Hepsi araç kartından gelir (Yönetim &gt; Araçlar &gt; {plaka}{" "}&gt; Bakım);
          bakım kaydı açılırken de görünür.
        </p>
      </DialogContent>
    </Dialog>
  );
}
