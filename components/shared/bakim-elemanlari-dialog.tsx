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
}: {
  acik: boolean;
  onKapat: () => void;
  plaka: string;
  /** Marka + model, varsa. Başlıkta plakanın altında görünür. */
  aracAdi?: string | null;
  elemanlar: BakimElemani[];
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
              <span>Bakım Elemanları — {plaka}</span>
              {aracAdi && <span className="text-xs font-normal text-gray-500">{aracAdi}</span>}
            </span>
          </DialogTitle>
        </DialogHeader>

        {dolu.length === 0 ? (
          <p className="py-4 text-center text-sm text-gray-500">
            Bu araç için eleman girilmemiş.
            <br />
            <span className="text-xs text-gray-400">
              Yönetim &gt; Araçlar &gt; {plaka} &gt; Bakım sekmesinden yazılabilir.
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
          Bu bilgiler araç kartından gelir; bakım kaydı açılırken de görünür.
        </p>
      </DialogContent>
    </Dialog>
  );
}
