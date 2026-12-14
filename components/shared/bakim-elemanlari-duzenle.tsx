"use client";

/**
 * ÖNERİLEN BAKIM ELEMANLARI — araç kartındaki serbest liste.
 *
 * Neden sabit alan değil: araç çeşidi beş kutuya sığmıyor. Greyderde şanzıman
 * filtresi, kamyonda hava kurutucu, jeneratörde antifriz var; binek olmayanın
 * çoğunda polen filtresi hiç yok. Kullanıcı kendi elemanını ekleyip gereksizini
 * kaldırabilsin diye liste yapıldı (sql/arac_bakim_elemanlari_liste.sql).
 *
 * Ad da değer de SERBEST METİN: parça numarası markaya göre biçim değiştiriyor
 * (Mann C 30 850, Hyundai 97133 CG900, Donaldson P77-9409). Biçim dayatmak kaydı
 * engeller.
 */

import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Plus, X } from "lucide-react";
import type { BakimElemani } from "@/lib/supabase/types";

// Tek tıkla eklensin diye sık kullanılanlar. Liste KAPALI DEĞİL: "Eleman Ekle" ile
// adı ne olursa olsun yeni satır açılır.
const SIK_KULLANILAN = [
  "Hava filtresi",
  "Yağ filtresi",
  "Yakıt filtresi",
  "Polen filtresi",
  "Motor yağı",
  "Şanzıman filtresi",
  "Hidrolik filtresi",
  "Antifriz",
];

export function BakimElemanlariDuzenle({
  elemanlar,
  onChange,
  disabled,
}: {
  elemanlar: BakimElemani[];
  onChange: (liste: BakimElemani[]) => void;
  disabled?: boolean;
}) {
  const mevcutAdlar = new Set(elemanlar.map((x) => x.ad.trim().toLocaleLowerCase("tr-TR")));
  const oneriler = SIK_KULLANILAN.filter((ad) => !mevcutAdlar.has(ad.toLocaleLowerCase("tr-TR")));

  function degistir(i: number, alan: keyof BakimElemani, deger: string) {
    onChange(elemanlar.map((x, j) => (j === i ? { ...x, [alan]: deger } : x)));
  }

  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold text-[#1E3A5F]">Önerilen Bakım Elemanları</p>
      <p className="text-[10px] text-gray-400 leading-snug">
        Buraya yazılanlar bakım kaydı açılırken öneri olarak görünür. Parça numarasını
        olduğu gibi yazın. Değeri boş bırakılan satır bakımda gösterilmez.
      </p>

      {elemanlar.length > 0 && (
        <div className="space-y-1.5">
          {elemanlar.map((eleman, i) => (
            <div key={i} className="flex items-center gap-2">
              <Input
                type="text"
                aria-label={`${i + 1}. elemanın adı`}
                placeholder="Eleman adı"
                value={eleman.ad}
                onChange={(e) => degistir(i, "ad", e.target.value)}
                disabled={disabled}
                className="w-[40%] min-w-0"
              />
              <Input
                type="text"
                aria-label={`${eleman.ad || (i + 1) + ". eleman"} parça numarası`}
                placeholder="Parça no / marka model"
                value={eleman.deger}
                onChange={(e) => degistir(i, "deger", e.target.value)}
                disabled={disabled}
                className="flex-1 min-w-0"
              />
              {/* Kaldırma ONAY SORMAZ: yanlışlıkla silinse bile kaydetmeden çıkınca
                  geri gelir, kaydedilse bile yeniden yazmak iki kutu. Onay penceresi
                  burada engel. */}
              <button
                type="button"
                onClick={() => onChange(elemanlar.filter((_, j) => j !== i))}
                disabled={disabled}
                title={`${eleman.ad || "Bu eleman"} satırını kaldır`}
                className="shrink-0 rounded-md p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
              >
                <X className="h-4 w-4" />
                <span className="sr-only">Kaldır</span>
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={() => onChange([...elemanlar, { ad: "", deger: "" }])}
          className="h-7 gap-1 text-xs"
        >
          <Plus className="h-3 w-3" />
          Eleman Ekle
        </Button>
        {oneriler.map((ad) => (
          <button
            key={ad}
            type="button"
            disabled={disabled}
            onClick={() => onChange([...elemanlar, { ad, deger: "" }])}
            title={`"${ad}" satırı ekle`}
            className="inline-flex items-center gap-1 rounded-full border border-dashed border-input bg-white px-2 py-0.5 text-[11px] text-gray-500 hover:border-[#1E3A5F]/40 hover:text-[#1E3A5F] disabled:opacity-50"
          >
            <Plus className="h-2.5 w-2.5" />
            {ad}
          </button>
        ))}
      </div>
    </div>
  );
}
