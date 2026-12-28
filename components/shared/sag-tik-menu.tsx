// SAĞ TIK / BASILI TUTMA MENÜSÜ — SİTE GENELİNDE TEK GÖRÜNÜŞ.
//
// Aynı hareketin (bilgisayarda sağ tık, telefonda basılı tutma) her ekranda aynı
// kutuyu açması istendi (28.12.2026). Ölçü Bordro Takibi'ndeki kart menüsü: 280 px
// genişlik, gri başlık satırı, px-3 py-2 maddeler, ince ayraç çizgileri, shadow-xl.
// Daha önce her sayfa kendi kutusunu çiziyordu; genişlik, yazı boyu ve gölge
// birbirini tutmuyordu.
//
// MADDE SIRASI KURALI: önce GÖRÜNTÜLEME, sonra DÜZENLEME, en sonda ötekiler
// (silme, gönderme, yeni kayıt...). Kullanıcı kararı — parmağın ilk değdiği yerde
// geri dönüşü olmayan bir madde durmasın.
//
// KONUM: kutu açıldığı noktaya konur, sonra ÖLÇÜLÜP ekrana sığdırılır. Ölçüm
// boyamadan önce (useLayoutEffect) yapılır, kutu zıplamaz. Madde sayısına göre
// tahmin yürütmek yerine gerçek yükseklik okunur: yetkiye göre madde eksilince
// tahmin tutmuyordu.
"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

/** Kutunun ekran kenarına bırakacağı en küçük boşluk. Alttaki pay daha büyük:
 *  telefonun kendi ev çubuğu orayı yiyor, son maddeye basmak zorlaşıyor. */
const KENAR_PAY = 8;
const ALT_PAY = 24;

export function SagTikMenu({
  x, y, onKapat, baslik, baslikIpucu, katman = 200, children,
}: {
  x: number;
  y: number;
  onKapat: () => void;
  /** Üstteki küçük gri satır — hangi kayda basıldığı. Menü satırı kapattığı için gerekir. */
  baslik?: ReactNode;
  baslikIpucu?: string;
  /** Harita gibi yüksek katmanlı ekranlarda yükseltilir; perde bunun 1 altına konur. */
  katman?: number;
  children: ReactNode;
}) {
  const kutuRef = useRef<HTMLDivElement>(null);
  const [konum, setKonum] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const k = kutuRef.current;
    if (!k) return;
    const { width, height } = k.getBoundingClientRect();
    setKonum({
      left: Math.max(KENAR_PAY, Math.min(x, window.innerWidth - width - KENAR_PAY)),
      top: Math.max(KENAR_PAY, Math.min(y, window.innerHeight - height - ALT_PAY)),
    });
  }, [x, y, children]);

  return (
    <>
      {/* Dışarı tıklayınca/sağ tıklayınca kapanır. Perde boyasız: kutu küçük, arkayı
          karartmak gereksiz (Bordro Takibi'nde de böyle). */}
      <div
        className="fixed inset-0"
        style={{ zIndex: katman - 1 }}
        onClick={onKapat}
        onContextMenu={(e) => { e.preventDefault(); onKapat(); }}
      />
      <div
        ref={kutuRef}
        className="fixed w-[280px] max-w-[92vw] rounded-lg border border-gray-200 bg-white py-1 shadow-xl"
        style={{ left: konum.left, top: konum.top, zIndex: katman }}
      >
        {baslik != null && (
          <div className="px-3 pb-1.5 pt-1 text-[11px] font-semibold text-gray-400 truncate" title={baslikIpucu}>
            {baslik}
          </div>
        )}
        {children}
      </div>
    </>
  );
}

export function SagTikMaddesi({
  simge, onClick, tehlike, pasif, ipucu, altYazi, children,
}: {
  /** lucide simgesi, size={15}. Rengini çağıran verir. */
  simge?: ReactNode;
  onClick: () => void;
  /** Silme gibi geri dönüşü olmayan madde — kırmızı. */
  tehlike?: boolean;
  pasif?: boolean;
  ipucu?: string;
  /** İkinci satır (küçük gri açıklama). */
  altYazi?: ReactNode;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={pasif}
      title={ipucu}
      onClick={onClick}
      className={`w-full flex items-center gap-2 text-left px-3 py-2 text-sm border-t border-gray-100 ${
        pasif
          ? "text-gray-300 cursor-not-allowed"
          : tehlike
            ? "text-red-600 hover:bg-gray-50"
            : "text-[#1E3A5F] hover:bg-gray-50"
      }`}
    >
      {simge}
      {altYazi != null ? (
        <span className="flex flex-col min-w-0">
          <span className="truncate">{children}</span>
          <span className="text-[11px] text-gray-500 truncate">{altYazi}</span>
        </span>
      ) : (
        children
      )}
    </button>
  );
}
