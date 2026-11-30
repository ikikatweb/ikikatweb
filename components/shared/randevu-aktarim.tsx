"use client";

// TÜVTÜRK'TEN GELEN RANDEVUYU PANELE ALMA
//
// Randevu onaylandığında TÜVTÜRK "Randevunuz Başarıyla Alınmıştır" ekranını gösterir; orada
// plaka, randevu tarihi ve istasyon+saat yazar. İkikat eklentisi (tuvturk-eklenti/) o ekranı
// okuyup köşeye bir "İkikat'a Yaz" bağlantısı koyar. Bağlantı bu sayfayı şu adresle açar:
//
//   /dashboard/araclar/sigorta-muayene#randevu=<encodeURIComponent(JSON)>
//   JSON: { plaka, tarih: "12.12.2026", saat: "11:15", istasyon?: "Turhal" }
//
// Burası o adresi okur, aracı plakadan bulur ve KULLANICIYA SORAR. Kendiliğinden kaydetmez:
// adresteki bilgi dışarıdan gelme bir veri, plaka eşleşmesi de yanlış araca yazma riski taşır.
// Eşleşme kesin değilse kaydetmez, durumu söyler.

import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { CalendarCheck } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { updateArac } from "@/lib/supabase/queries/araclar";

const ANAHTAR = "#randevu=";

/** "60 AAG 665", "60AAG665", "34-00-24-2834" → karşılaştırılabilir tek biçim. */
function plakaAnahtari(p: string): string {
  return (p || "").toLocaleUpperCase("tr-TR").replace(/[^0-9A-ZÇĞİÖŞÜ]/g, "");
}

/** "12.12.2026" + "11:15" → yerel saat Date. Biçim tutmazsa null (tahmin yok). */
function tarihSaatCoz(tarih: string, saat: string): Date | null {
  const t = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec((tarih || "").trim());
  const s = /^(\d{1,2}):(\d{2})$/.exec((saat || "").trim());
  if (!t || !s) return null;
  const d = new Date(Number(t[3]), Number(t[2]) - 1, Number(t[1]), Number(s[1]), Number(s[2]), 0, 0);
  if (Number.isNaN(d.getTime())) return null;
  // Gerçekten var olan bir gün mü (31.02 gibi bir şey kaymasın)
  if (d.getDate() !== Number(t[1]) || d.getMonth() !== Number(t[2]) - 1) return null;
  return d;
}

type Gelen = { plaka: string; tarih: string; saat: string; istasyon?: string };

type Props = {
  /** Sayfadaki araçlar — plaka eşleştirmesi için. */
  araclar: { id: string; plaka: string }[];
  /** Kayıttan sonra listeyi tazelemek için. */
  onKaydedildi: () => void | Promise<void>;
};

export function RandevuAktarim({ araclar, onKaydedildi }: Props) {
  const [gelen, setGelen] = useState<Gelen | null>(null);
  const [kaydediliyor, setKaydediliyor] = useState(false);

  // Adres çubuğunu temizle: sayfa yenilenince ikinci kez sormasın, geçmişe/yer imine düşmesin.
  const adresiTemizle = useCallback(() => {
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }, []);

  useEffect(() => {
    const h = window.location.hash;
    if (!h.startsWith(ANAHTAR)) return;
    try {
      const v = JSON.parse(decodeURIComponent(h.slice(ANAHTAR.length))) as Gelen;
      if (v?.plaka && v?.tarih && v?.saat) setGelen(v);
      else toast.error("TÜVTÜRK randevu bilgisi eksik geldi — tarihi elle girin.");
    } catch {
      toast.error("TÜVTÜRK randevu bilgisi okunamadı — tarihi elle girin.");
    }
    adresiTemizle();
  }, [adresiTemizle]);

  if (!gelen) return null;

  const anahtar = plakaAnahtari(gelen.plaka);
  const eslesen = araclar.filter((a) => plakaAnahtari(a.plaka) === anahtar);
  const arac = eslesen.length === 1 ? eslesen[0] : null;
  const an = tarihSaatCoz(gelen.tarih, gelen.saat);

  // Neden kaydedemediğimizi AÇIKÇA söyle; sessizce "tamam" deyip geçme.
  const engel = !arac
    ? eslesen.length === 0
      ? `"${gelen.plaka}" plakalı araç bu sayfadaki öz mal araçlar arasında bulunamadı (kiralık ya da kayıtlı olmayan bir araç olabilir).`
      : `"${gelen.plaka}" plakası birden fazla araçla eşleşti, hangisi olduğu belirsiz.`
    : !an
      ? `Tarih/saat beklenen biçimde değil ("${gelen.tarih}" / "${gelen.saat}").`
      : null;

  async function kaydet() {
    if (!arac || !an) return;
    setKaydediliyor(true);
    try {
      await updateArac(arac.id, { muayene_randevu: an.toISOString() });
      await onKaydedildi();
      toast.success(`${arac.plaka} — muayene randevusu kaydedildi.`);
      setGelen(null);
    } catch (err) {
      toast.error(`Randevu kaydedilemedi: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setKaydediliyor(false);
    }
  }

  return (
    <Dialog open onOpenChange={(a) => { if (!a) setGelen(null); }}>
      <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[#1E3A5F]">
            <CalendarCheck size={18} className="text-emerald-600" />
            TÜVTÜRK randevusu alındı
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3 text-sm">
          <div className="rounded-lg border bg-gray-50 p-3 space-y-1">
            <div className="flex justify-between"><span className="text-gray-500">Plaka</span><span className="font-semibold">{gelen.plaka}</span></div>
            <div className="flex justify-between"><span className="text-gray-500">Tarih</span><span className="font-semibold">{gelen.tarih}</span></div>
            <div className="flex justify-between"><span className="text-gray-500">Saat</span><span className="font-semibold">{gelen.saat}</span></div>
            {gelen.istasyon ? (
              <div className="flex justify-between"><span className="text-gray-500">İstasyon</span><span className="font-semibold">{gelen.istasyon}</span></div>
            ) : null}
          </div>

          {engel ? (
            <p className="text-[13px] text-red-700 bg-red-50 border border-red-200 rounded-lg p-2">
              {engel} Kaydedilmedi — doğru aracın satırındaki <b>Randevu Gir</b> ile elle yazabilirsiniz.
            </p>
          ) : (
            <p className="text-[13px] text-gray-600">
              <b>{arac!.plaka}</b> aracının muayene randevusu olarak kaydedilecek.
            </p>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={() => setGelen(null)}>
            {engel ? "Kapat" : "Vazgeç"}
          </Button>
          {!engel && (
            <Button type="button" onClick={() => void kaydet()} disabled={kaydediliyor}
              className="bg-emerald-600 hover:bg-emerald-700">
              {kaydediliyor ? "Kaydediliyor…" : "Kaydet"}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
