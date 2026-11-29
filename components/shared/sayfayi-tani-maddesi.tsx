// SAYFANIN KENDİ MENÜSÜNE EKLENEN "SAYFAYI TANI" MADDESİ.
//
// Telefonda uzun basınca iki menü üst üste biniyordu: sayfanın kendi menüsü ve genel
// "Sayfayı Tanı" menüsü. Artık sayfanın menüsü açılınca genel menü açılmıyor
// (lib/tanitim/menu-kopru) — tanıtıma erişim kaybolmasın diye bu madde o menünün EN ALTINA
// konuyor. Bulunulan ekranın tanıtımı yoksa hiç görünmez, boş madde bırakmaz.
"use client";

import { usePathname } from "next/navigation";
import { Clapperboard } from "lucide-react";
import { sayfaBul } from "@/lib/tanitim/sayfalar";
import { tanitimiAc } from "@/lib/tanitim/menu-kopru";

export default function SayfayiTaniMaddesi({
  onSecildi,
  ayrac = true,
}: {
  /** Menüyü kapatan geri çağrı — madde seçilince önce menü kapanır. */
  onSecildi?: () => void;
  /** Üstünde ince ayraç çizgisi (menüde başka madde varsa true). */
  ayrac?: boolean;
}) {
  const pathname = usePathname();
  const sayfa = sayfaBul(pathname ?? "");
  if (!sayfa) return null;

  return (
    <>
      {ayrac && <div className="my-1 border-t border-gray-100" />}
      <button
        type="button"
        onClick={() => { onSecildi?.(); tanitimiAc(); }}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[#1E3A5F] hover:bg-slate-100"
      >
        <Clapperboard size={15} className="shrink-0 text-[#F97316]" />
        <span className="flex flex-col">
          <span className="font-medium">Sayfayı Tanı</span>
          <span className="text-[11px] text-gray-500">{sayfa.baslik} tanıtım videosu</span>
        </span>
      </button>
    </>
  );
}
