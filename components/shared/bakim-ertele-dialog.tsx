// BAKIMI ERTELE PENCERESİ — ortak bileşen (30.11.2026).
//
// İki yerden açılır ve İKİSİ DE sayfa değiştirmez:
//   • Araç Bakım > Araç Listesi — satırdaki "Ertele" bağlantısı,
//   • Ana sayfa > Yaklaşan Araç Bakımları — satıra SAĞ TIK menüsü.
// Kopya form tutulmuyor: burada düzeltilen her iki ekranda da geçerli.
//
// Kural lib/arac/bakim-erteleme.ts'te: erteleme ana sayfadaki kutuyu ve push bildirimini
// susturur, Araç Listesi'nde satır kırmızı kalır. Süre dolunca ya da araç yeniden
// çalışmaya başlayınca (5 sa / 50 km) kendiliğinden düşer.
"use client";

import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import toast from "react-hot-toast";
import { toastSuresi } from "@/lib/utils/toast-sure";
import { hataMetni } from "@/lib/utils/hata-metni";
import { aracBakimErtele } from "@/lib/supabase/queries/arac-bakim";
import { sezonBasiOneri, bugunTR, ERTELEME_ESIK_SAAT, ERTELEME_ESIK_KM, type ErtelemeDurumu } from "@/lib/arac/bakim-erteleme";
import type { AracBakim } from "@/lib/supabase/types";

/** Ertelenecek bakım — açan ekran bu özeti verir, pencere başka sorgu yapmaz. */
export type ErteleHedef = {
  /** Sıradaki bakımı tanımlayan SON bakım kaydının id'si. */
  bakimId: string;
  plaka: string;
  birim: "km" | "sa";
  /** Aracın GÜNCEL göstergesi — ekranda görünen değerin aynısı (Arvento ile yürütülmüşse o). */
  gosterge: number | null;
  arventoMu?: boolean;
  sonrakiKm: number | null;
  sonrakiTarih: string | null;
  /** Zaten ertelenmişse mevcut durum (tarih/not kutuları bununla dolar). */
  mevcut: ErtelemeDurumu | null;
};

function formatTarih(d: string | null | undefined): string {
  if (!d) return "—";
  const dt = new Date(d + "T00:00:00");
  return `${String(dt.getDate()).padStart(2, "0")}.${String(dt.getMonth() + 1).padStart(2, "0")}.${dt.getFullYear()}`;
}

function formatGosterge(n: number | null | undefined): string {
  if (n == null) return "—";
  return n.toLocaleString("tr-TR", { maximumFractionDigits: 1 });
}

export default function BakimErteleDialog({
  hedef,
  onKapat,
  onKaydedildi,
}: {
  /** null → pencere kapalı. */
  hedef: ErteleHedef | null;
  onKapat: () => void;
  /** Veritabanından dönen güncel satır — açan ekran yerel listesini bununla tazeler. */
  onKaydedildi: (satir: AracBakim) => void;
}) {
  const bugun = bugunTR();
  const [tarih, setTarih] = useState("");
  const [not, setNot] = useState("");
  const [kaydediliyor, setKaydediliyor] = useState(false);

  // Pencere her açılışta hedefe göre dolar: önceki aracın tarihi/notu kalmasın.
  useEffect(() => {
    if (!hedef) return;
    setTarih(hedef.mevcut?.bitis ?? sezonBasiOneri(bugun));
    setNot(hedef.mevcut?.not ?? "");
  }, [hedef, bugun]);

  const esikMetni = hedef?.birim === "sa" ? `${ERTELEME_ESIK_SAAT} saat` : `${ERTELEME_ESIK_KM} km`;

  async function kaydet(kaldir: boolean) {
    if (!hedef) return;
    if (!kaldir && !tarih) { toast.error("Erteleme tarihi seçilmedi."); return; }
    if (!kaldir && tarih <= bugun) {
      toast.error("Erteleme tarihi bugünden sonra olmalı — yoksa erteleme anında düşer.");
      return;
    }
    setKaydediliyor(true);
    try {
      const satir = await aracBakimErtele(hedef.bakimId, {
        bitis: kaldir ? null : tarih,
        gosterge: hedef.gosterge,
        not,
      });
      onKaydedildi(satir);
      toast.success(
        kaldir
          ? `${hedef.plaka} — erteleme kaldırıldı, hatırlatma yeniden geliyor.`
          : `${hedef.plaka} — bakım ${formatTarih(tarih)} tarihine ertelendi. Araç çalışmaya başlarsa (${esikMetni} üstü) hatırlatma kendiliğinden geri gelir.`,
        { duration: toastSuresi(8000) },
      );
      onKapat();
    } catch (e) {
      // SESSİZ GEÇME: yazılamadıysa kullanıcı bunu bilmeli, yoksa "erteledim" sanıp
      // uyarıyı görmeye devam eder ya da tersi.
      toast.error(`Erteleme kaydedilemedi: ${hataMetni(e)}`, { duration: toastSuresi(8000) });
    } finally {
      setKaydediliyor(false);
    }
  }

  return (
    <Dialog open={!!hedef} onOpenChange={(o) => { if (!o) onKapat(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">
            Bakımı Ertele {hedef ? `— ${hedef.plaka}` : ""}
          </DialogTitle>
        </DialogHeader>
        {hedef && (
          <div className="space-y-3">
            <div className="rounded-lg border bg-gray-50 p-2 text-[11px] text-gray-600">
              Sıradaki bakım:{" "}
              <strong>
                {[
                  hedef.sonrakiKm != null ? `${formatGosterge(hedef.sonrakiKm)} ${hedef.birim}` : null,
                  hedef.sonrakiTarih ? formatTarih(hedef.sonrakiTarih) : null,
                ].filter(Boolean).join(" · ") || "—"}
              </strong>
              <span className="block mt-0.5">
                Mevcut: {formatGosterge(hedef.gosterge)} {hedef.birim}{hedef.arventoMu ? " (Arvento)" : ""}
              </span>
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-gray-500">Şu tarihe kadar ertele</Label>
              <Input type="date" value={tarih} min={bugun} onChange={(e) => setTarih(e.target.value)} className="h-9" />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-gray-500">Gerekçe (isteğe bağlı)</Label>
              <Input value={not} onChange={(e) => setNot(e.target.value)} placeholder="Sezon bitti, parka çekildi" className="h-9" />
            </div>
            <p className="text-[11px] text-gray-500 leading-snug">
              Bu tarihe kadar <strong>ana sayfadaki yaklaşan bakım kutusunda ve bildirimde</strong> görünmez.
              Araç Listesi&apos;nde satır kırmızı kalır, yanına &quot;Ertelendi&quot; yazar.
              Araç bu arada çalışmaya başlarsa (erteleme anındaki göstergenin üstüne {esikMetni} eklenirse)
              erteleme kendiliğinden düşer ve hatırlatma geri gelir.
            </p>
            <div className="flex gap-2 justify-end pt-1">
              {hedef.mevcut && (
                <Button variant="outline" size="sm" disabled={kaydediliyor}
                  onClick={() => void kaydet(true)} className="text-xs text-red-600">
                  Ertelemeyi kaldır
                </Button>
              )}
              <Button variant="outline" size="sm" disabled={kaydediliyor} onClick={onKapat} className="text-xs">
                Vazgeç
              </Button>
              <Button size="sm" disabled={kaydediliyor} onClick={() => void kaydet(false)} className="text-xs">
                {kaydediliyor ? "Kaydediliyor..." : "Ertele"}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
