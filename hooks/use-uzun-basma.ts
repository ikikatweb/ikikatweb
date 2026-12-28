// TELEFONDA BASILI TUTMA = BİLGİSAYARDA SAĞ TIK (30.11.2026).
//
// SORUN: sağ tık menüleri yalnız onContextMenu'ye bağlıydı. Masaüstünde çalışıyordu,
// telefonda çalışmıyordu: dokunmatikte sağ tık yok; iOS Safari parmağı basılı tutunca
// contextmenu olayını HİÇ yollamıyor (kendi metin seçme balonunu açıyor), Android ise
// yolluyor ama o da her yerde güvenilir değil. Sonuç: aynı menü bilgisayarda açılıyor,
// telefonda açılmıyordu.
//
// ÇÖZÜM: tek yerden hem sağ tık hem de "parmağı basılı tut" dinlenir. Her menü yerine
// ayrı ayrı yazmak yerine bu kanca kullanılır — bir yerde düzeltilen her yerde geçerli.
//
// ÇİFT AÇILMA: Android uzun basmada hem bizim sayacımız dolar hem contextmenu gelir.
// Hangisinin önce geleceği belli olmaz; ikisi de aynı menüyü açmasın diye son açılış
// anı tutulur, arkasından gelen yok sayılır.
//
// GENEL "SAYFAYI TANI" MENÜSÜ: o menü de parmağı basılı tutmayı kendi sayacıyla dinliyor.
// Üst üste binmesin diye menü açılırken köprüye haber verilir (lib/tanitim/menu-kopru).
"use client";

import { useCallback, useEffect, useRef } from "react";
import type { CSSProperties, MouseEvent as ReactMouseEvent, TouchEvent as ReactTouchEvent } from "react";
import { sayfaMenusuAcildi } from "@/lib/tanitim/menu-kopru";

/** Parmağın menüyü açması için beklenen süre. İşletim sistemlerinin kendi eşiğiyle aynı sırada. */
const BASMA_SURESI_MS = 450;
/** Bu kadar kayma olduysa kullanıcı listeyi kaydırıyordur — menü açılmaz. */
const KAYMA_TOLERANSI_PX = 10;
/** Bir dokunuşta menü açıldıysa hemen ardından gelen contextmenu yok sayılır. */
const TEKRAR_KORUMA_MS = 1000;

export type UzunBasmaSecenek = {
  /** false ise olaylar hiç bağlanmaz: tarayıcının kendi menüsü serbest kalır. */
  aktif?: boolean;
  /** İç içe menülerde olay üstteki öğeye taşınmasın. */
  durdur?: boolean;
  /** SAĞ TIK BAĞLANMASIN — menü yalnız parmakla açılsın.
   *  Satırında Düzenle/Sil düğmeleri DURAN listelerde kullanılır: o düğmeler
   *  telefonda gizlenip menüye taşınıyor, bilgisayarda ise yerlerinde kalıyor.
   *  Orada aynı işleri bir de sağ tık menüsünden sunmak gereksiz (28.12.2026). */
  sagTikYok?: boolean;
  /** Metin seçimi de kapansın (satır / kart gibi yerlerde true). */
  secimKapali?: boolean;
  /** true dönerse o öğede karışılmaz — metin kutularında kopyala/yapıştır menüsü kalsın. */
  atla?: (hedef: HTMLElement | null) => boolean;
};

/**
 * Kancanın "secimKapali" stili. Öğenin KENDİ style'ı varsa bu sabit onun başına
 * konur — yoksa kendi style'ı kancanınkini eziyor, iOS'ta metin seçme balonu geri geliyor.
 */
export const UZUN_BASMA_STIL: CSSProperties = {
  WebkitTouchCallout: "none",
  WebkitUserSelect: "none",
  userSelect: "none",
};

export type UzunBasmaProps = {
  onContextMenu: (e: ReactMouseEvent) => void;
  onTouchStart: (e: ReactTouchEvent) => void;
  onTouchMove: (e: ReactTouchEvent) => void;
  onTouchEnd: () => void;
  onTouchCancel: () => void;
  style: CSSProperties;
};

/**
 * Sağ tık + uzun basma olaylarını üreten kanca.
 *
 * Bileşende BİR kez çağrılır, dönen üreteç her satır/kart için ayrı ayrı kullanılır
 * (kanca döngü içinde çağrılamaz, üreteç çağrılabilir):
 *
 *   const uzunBasma = useUzunBasma();
 *   ...
 *   <tr {...uzunBasma((x, y) => menuAc(kayit, x, y), { aktif: !!kayit.arac_id })}>
 *
 * Öğenin KENDİ style'ı varsa birleştirilir, yoksa iOS balonunu kapatan ayar kaybolur:
 *
 *   const basma = uzunBasma(...);
 *   <button {...basma} style={{ ...basma.style, ...kendiStili }}>
 */
export function useUzunBasma(sure: number = BASMA_SURESI_MS) {
  const zamanRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noktaRef = useRef<{ x: number; y: number } | null>(null);
  const sonAcilisRef = useRef(0);

  const iptal = useCallback(() => {
    if (zamanRef.current) clearTimeout(zamanRef.current);
    zamanRef.current = null;
    noktaRef.current = null;
  }, []);

  // Bileşen kalkarken bekleyen sayaç kalmasın: parmak basılıyken sayfa değişirse
  // olmayan bir satır için menü açılmaya çalışılırdı.
  useEffect(() => iptal, [iptal]);

  return useCallback(
    (ac: (x: number, y: number) => void, sec: UzunBasmaSecenek = {}): Partial<UzunBasmaProps> => {
      if (sec.aktif === false) return {};

      const menuyuAc = (x: number, y: number) => {
        sonAcilisRef.current = Date.now();
        sayfaMenusuAcildi();
        ac(x, y);
      };

      return {
        ...(sec.sagTikYok ? {} : {
          onContextMenu: (e: ReactMouseEvent) => {
            if (sec.atla?.(e.target as HTMLElement | null)) return;
            e.preventDefault();
            if (sec.durdur) e.stopPropagation();
            iptal();
            if (Date.now() - sonAcilisRef.current < TEKRAR_KORUMA_MS) return;
            menuyuAc(e.clientX, e.clientY);
          },
        }),
        onTouchStart: (e: ReactTouchEvent) => {
          if (sec.atla?.(e.target as HTMLElement | null)) return;
          if (sec.durdur) e.stopPropagation();
          const d = e.touches[0];
          if (!d) return;
          iptal();
          const x = d.clientX, y = d.clientY;
          noktaRef.current = { x, y };
          zamanRef.current = setTimeout(() => {
            zamanRef.current = null;
            noktaRef.current = null;
            menuyuAc(x, y);
          }, sure);
        },
        onTouchMove: (e: ReactTouchEvent) => {
          const b = noktaRef.current;
          if (!b) return;
          const d = e.touches[0];
          if (!d) return;
          if (Math.abs(d.clientX - b.x) > KAYMA_TOLERANSI_PX || Math.abs(d.clientY - b.y) > KAYMA_TOLERANSI_PX) iptal();
        },
        onTouchEnd: iptal,
        onTouchCancel: iptal,
        // iOS parmak basılı tutunca kendi metin seçme balonunu açıyor; menüyle çakışıyor.
        style: sec.secimKapali
          ? { WebkitTouchCallout: "none", WebkitUserSelect: "none", userSelect: "none" }
          : { WebkitTouchCallout: "none" },
      };
    },
    [iptal, sure],
  );
}
