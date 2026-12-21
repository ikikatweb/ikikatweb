"use client";

// MUAYENE RANDEVUSU — ana ekran ve Araçlar > Sigorta & Muayene sayfası aynı parçayı kullanır.
//
// TÜVTÜRK randevusu uçtan uca otomatikleştirilemiyor: ilk adımda resimli güvenlik kodu var ve
// site adres satırından ön doldurma kabul etmiyor (denendi: ?txtPlate=..., ?plakaNo=...).
// Panelin yaptığı iki iş:
//   (1) Randevu sayfasını açar; plaka + ruhsat seri/no panoya kopyalanır, ayrıca adresin
//       # kısmında taşınır — tuvturk-eklenti/ kuruluysa alanlar ekranda kendiliğinden dolar.
//   (2) Alınan randevunun tarih-saatini saklar, böylece ana ekran boşuna uyarmaz.
//
// İki sayfada ayrı ayrı yazılmış olsaydı biri güncellenip öteki eskide kalırdı; tek yer.

import { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import toast from "react-hot-toast";
import { updateArac } from "@/lib/supabase/queries/araclar";
import { toastSuresi } from "@/lib/utils/toast-sure";
import { eklentiSurumu } from "@/components/shared/eklenti-durumu";

const TUVTURK_RANDEVU = "https://www.tuvturk.com.tr/hizmetlerimiz/hizli-islemler/arac-muayene-randevusu-alma";

/** ISO an → "12.12 10:30" (kısa, rozetin içine sığsın). */
export function randevuMetni(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}.${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * Randevu saati HENÜZ GELMEDİ mi? "Randevu Al" düğmesi buna göre kapanır.
 * Saati geçmiş randevu düğmeyi KİLİTLEMEZ: randevu kaçırılmışsa yenisi alınabilmeli
 * (muayene yapıldıysa araç zaten yaklaşanlar listesinden düşer).
 * Saat bilerek bileşenin içinde değil burada okunuyor — çizim sırasında okunan "şu an"
 * saf olmayan değer sayılıyor (react-hooks/purity) ve sunucu/istemci farkı yaratıyor.
 */
export function randevuBekliyorMu(iso: string | null | undefined): boolean {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return !Number.isNaN(t) && t > Date.now();
}

/** ISO an → datetime-local kutusunun beklediği "2026-12-12T10:30" (yerel saat). */
export function randevuInputDegeri(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * Adresin # kısmı TÜVTÜRK sunucusuna GİTMEZ, yalnız tarayıcıda kalır. İkikat eklentisi
 * kuruluysa plaka, ruhsat seri/no ve şehri ekranda doldurur; kurulu değilse hiçbir şey
 * olmaz, sayfa normal açılır (pano kopyası yine çalışır).
 */
export function randevuAdresi(plaka: string, seri: string | null, sehir: string | null): string {
  const veri = encodeURIComponent(JSON.stringify({ plaka, seri: seri ?? "", sehir: sehir ?? "" }));
  return `${TUVTURK_RANDEVU}#ikikat=${veri}`;
}

/**
 * Sayfayı bağlantının kendisi açar (açılır pencere engelleyicisine takılmasın); buradaki
 * iş yalnız plaka + ruhsat seri/no'yu panoya koymak.
 */
export async function randevuPanoyaKopyala(plaka: string, ruhsatSeriNo: string | null) {
  const metin = [plaka, ruhsatSeriNo].filter(Boolean).join("   ");
  // EKLENTİ YOKSA SESSİZ KALMA: alanlar dolmayacak, kullanıcı bunu TÜVTÜRK sayfasına
  // bakıp tahmin etmek zorunda kalmasın (21.12.2026'da "diğer bilgisayarlarda niye
  // dolmuyor?" diye soruldu). Damgayı bırakan eklenti sürümü: 1.2.0+.
  const eklentiVar = !!eklentiSurumu();
  const eklentiNotu = eklentiVar
    ? ""
    : " Bu bilgisayarda doldurucu eklenti yok — alanları elle yapıştırın (Sigorta & Muayene sayfasındaki sarı şeritte kurulum var).";
  let kopyalandi = false;
  try {
    await navigator.clipboard.writeText(metin);
    kopyalandi = true;
  } catch (e) {
    // SESSİZ DEĞİL: pano izni yoksa kullanıcı "kopyalandı" sanıp boşuna yapıştırmasın.
    console.error("Panoya kopyalanamadı:", e);
  }
  if (kopyalandi) {
    const govde = ruhsatSeriNo
      ? `${plaka} · ${ruhsatSeriNo} panoya kopyalandı — TÜVTÜRK sayfasına yapıştırın.`
      : `${plaka} panoya kopyalandı. Ruhsat seri/no araç kartında kayıtlı değil, ruhsattan okumanız gerekecek.`;
    // Eklenti yokken "başarılı" demek yanıltıcı olur: iş yarım kaldı, uyarı tonu doğru.
    const bildir = eklentiVar ? toast.success : toast;
    bildir(govde + eklentiNotu, { duration: toastSuresi(eklentiVar ? 7000 : 11000) });
  } else {
    toast.error(`Panoya kopyalanamadı — elle yazın: ${metin}.${eklentiNotu}`, { duration: toastSuresi(10000) });
  }
}

type Props = {
  aracId: string;
  plaka: string;
  /** Araç kartı > Belgeler sekmesindeki "Ruhsat Seri / No". Boşsa düğme yine çalışır, uyarır. */
  ruhsatSeriNo: string | null;
  /** Aracın şantiyesinin ili — TÜVTÜRK'te şehir kutusuna önerilir. Bilinmiyorsa null. */
  sehir: string | null;
  /** Kayıtlı randevu (ISO) ya da null. */
  randevu: string | null;
  /**
   * İkinci düğmenin yazısı. "tarih": randevu varken tarihi gösterir (tarihin başka yerde
   * görünmediği tablolar için). "duzenle": "Randevuyu Düzenle" yazar (ana ekranda tarih
   * zaten Durum sütunundaki yeşil rozette görünüyor, iki kere yazılmasın).
   */
  etiket?: "tarih" | "duzenle";
  /** Yetki yoksa yalnız "Randevu Al" görünür, tarih girilemez. */
  duzenlenebilir?: boolean;
  /** Kayıttan sonra listeyi tazelemek için. */
  onKaydedildi: () => void | Promise<void>;
};

export function MuayeneRandevuHucresi({
  aracId, plaka, ruhsatSeriNo, sehir, randevu,
  etiket = "tarih", duzenlenebilir = true, onKaydedildi,
}: Props) {
  const [acik, setAcik] = useState(false);
  const alanId = `randevu-${aracId}`;

  const randevuBekliyor = randevuBekliyorMu(randevu);

  async function kaydet(deger: string) {
    try {
      // datetime-local "2026-12-12T10:30" → yerel saat olarak saklanır (ISO'ya çevrilir).
      await updateArac(aracId, { muayene_randevu: deger ? new Date(deger).toISOString() : null });
      setAcik(false);
      await onKaydedildi();
      toast.success(deger ? "Muayene randevusu kaydedildi." : "Muayene randevusu silindi.");
    } catch (err) {
      toast.error(`Randevu kaydedilemedi: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (acik) {
    return (
      <div className="flex items-center gap-1 justify-center">
        <input type="datetime-local" autoFocus
          defaultValue={randevuInputDegeri(randevu)}
          data-randevu-edit={alanId}
          onKeyDown={(ev) => {
            if (ev.key === "Enter") void kaydet((ev.target as HTMLInputElement).value);
            if (ev.key === "Escape") setAcik(false);
          }}
          onBlur={() => setAcik(false)}
          className="h-6 text-[10px] border rounded px-1" />
        <button type="button" title="Kaydet" onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            const el = document.querySelector(`[data-randevu-edit="${alanId}"]`) as HTMLInputElement | null;
            if (el) void kaydet(el.value);
          }} className="text-emerald-600"><CheckCircle2 size={12} /></button>
        {randevu && (
          <button type="button" title="Randevuyu sil" onMouseDown={(e) => e.preventDefault()}
            onClick={() => void kaydet("")}
            className="text-red-600 text-[10px]">sil</button>
        )}
      </div>
    );
  }

  // RANDEVU ALINMIŞSA "Randevu Al" KAPALI. İki kere randevu alınmasın; ikincisi
  // birinciyi iptal etmiyor, araç iki ayrı saate yazılıyor ve istasyon boşa bekliyor.
  // Düğme gizlenmiyor, SÖNÜK duruyor: kaybolsa "nereye gitti?" diye aranırdı; üstüne
  // gelince neden kapalı olduğunu ve tarihi söylüyor.
  // Saati GEÇMİŞ randevu kilitlemez: randevu kaçırılmışsa yenisi alınabilmeli
  // (muayene yapıldıysa araç bu listeden zaten düşer).

  return (
    <div className="flex items-center gap-1 justify-center">
      {randevuBekliyor ? (
        <span
          aria-disabled="true"
          title={`${randevuMetni(randevu)} randevusu alınmış. Değiştirmek ya da silmek için "Randevuyu Düzenle".`}
          className="inline-flex items-center gap-0.5 text-[9px] text-gray-400 bg-gray-50 border border-gray-200 rounded px-1.5 py-0.5 whitespace-nowrap cursor-not-allowed">
          Randevu Al
        </span>
      ) : (
      <a
        href={randevuAdresi(plaka, ruhsatSeriNo, sehir)} target="_blank" rel="noopener noreferrer"
        onClick={() => void randevuPanoyaKopyala(plaka, ruhsatSeriNo)}
        title={ruhsatSeriNo
          ? `TÜVTÜRK randevu sayfasını açar; ${plaka} · ${ruhsatSeriNo} panoya kopyalanır`
          : `TÜVTÜRK randevu sayfasını açar; ${plaka} panoya kopyalanır (ruhsat seri/no araç kartında kayıtlı değil)`}
        className="inline-flex items-center gap-0.5 text-[9px] text-sky-700 bg-sky-50 border border-sky-200 rounded px-1.5 py-0.5 hover:bg-sky-100 whitespace-nowrap">
        Randevu Al
      </a>
      )}
      {duzenlenebilir && (
        <button type="button"
          onClick={() => setAcik(true)}
          title={randevu ? "Randevu tarihini değiştir / sil" : "Alınan randevunun tarih ve saatini yaz"}
          className={`inline-flex items-center gap-0.5 text-[9px] border rounded px-1.5 py-0.5 whitespace-nowrap ${
            randevu
              ? "text-emerald-800 bg-emerald-50 border-emerald-200 hover:bg-emerald-100"
              : "text-gray-700 bg-gray-50 border-gray-200 hover:bg-gray-100"
          }`}>
          {randevu ? (etiket === "tarih" ? randevuMetni(randevu) : "Randevuyu Düzenle") : "Randevu Gir"}
        </button>
      )}
    </div>
  );
}
