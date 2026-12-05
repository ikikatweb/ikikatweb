"use client";

// Menüdeki MAVİ rozetin sayısı: Bordro Takibi'nde muhasebeye mail atılmayı bekleyen
// giriş/çıkış/transfer adedi — yani ekrandaki "Mail Gönder" düğmesinin üstündeki sayı.
//
// NEDEN MENÜDE DE GÖRÜNÜYOR: kuyruk `bordro_pending_mail` tablosunda birikiyor ve
// kendiliğinden gitmiyor; yalnız 17:00 otomatik gönderimi ya da düğmeye basılması
// boşaltıyor. Kullanıcı sayfadan çıkınca kuyruğu bir daha görmüyordu, bekleyen işlem
// günlerce orada kalabiliyordu. Rozet bunu menüden hatırlatır.
//
// Rozet KIRMIZI DEĞİL MAVİ: kırmızı rozetler (tebligat, icra) "dışarıdan gelen, süreli
// iş" demek; bu ise bizim gönderme sıramız. Ekrandaki düğmenin rozeti de mavi, aynı
// sayı iki yerde aynı renkte görünsün.
import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

/**
 * Kuyruk değişince (ekleme / silme / mail gönderimi) rozet hemen tazelensin.
 *
 * SAYIYI OLAY TAŞIR, sorgu değil: mail gönderiminde satırlar DB'den "ateşle-unut"
 * biçiminde siliniyor (`deletePendingMailler(...).catch(...)`), yani olay atıldığı anda
 * silme henüz sunucuya ulaşmamış olabilir. Yeniden saysaydık rozet eski sayıyı okur ve
 * bir sonraki yenilemeye kadar yanlış kalırdı. Ekran zaten doğru sayıyı biliyor, onu
 * veriyor. Sayı verilmezse (başka bir yerden tetiklenirse) hook kendisi sayar.
 */
export const BORDRO_MAIL_DEGISTI = "bordro-mail-degisti";
export function bordroMailDegisti(sayi?: number) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(BORDRO_MAIL_DEGISTI, { detail: { sayi } }));
}

export function useBekleyenBordroMail(etkin: boolean): number {
  const [sayi, setSayi] = useState(0);

  const say = useCallback(async () => {
    const sb = createClient();
    // head + exact: satırlar indirilmez, yalnız sayı gelir — menü her açılışta ucuz kalsın.
    const { count, error } = await sb
      .from("bordro_pending_mail")
      .select("id", { count: "exact", head: true });
    if (error) {
      // Tablo henüz yoksa (eski kurulum) sessiz kal; başka bir hata varsa konsola düşsün.
      // Sayıyı 0'A ÇEKME: "bekleyen yok" diye okunur, oysa bilmiyoruz.
      if (!/bordro_pending_mail/i.test(error.message)) {
        console.warn("Bekleyen bordro maili sayılamadı:", error.message);
      }
      return;
    }
    setSayi(count ?? 0);
  }, []);

  useEffect(() => {
    if (!etkin) return;   // yetkisi yoksa sorgu da yok; sayı aşağıda 0'lanıyor
    // İlk sayım async IIFE içinde: React Compiler efekt gövdesinde senkron görünen
    // setState çağrısını reddediyor (react-hooks/set-state-in-effect).
    void (async () => { await say(); })();
    const onFocus = () => void say();
    // Olay sayıyı getirdiyse ona güven (yukarıdaki açıklama); getirmediyse say.
    const onDegisti = (e: Event) => {
      const d = (e as CustomEvent<{ sayi?: number }>).detail;
      if (typeof d?.sayi === "number") setSayi(d.sayi);
      else void say();
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener(BORDRO_MAIL_DEGISTI, onDegisti);
    // Kuyruğa başka bir admin de ekleyebilir; sayfa açık bırakılırsa rozet kendiliğinden
    // güncellensin. Bordro ekranı kendi kuyruğunu 30 sn'de bir yeniliyor, menüde o kadar
    // sık sorguya gerek yok.
    const t = setInterval(() => void say(), 5 * 60_000);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener(BORDRO_MAIL_DEGISTI, onDegisti);
      clearInterval(t);
    };
  }, [etkin, say]);

  // Yetki yoksa elde kalmış eski sayı gösterilmesin.
  return etkin ? sayi : 0;
}
