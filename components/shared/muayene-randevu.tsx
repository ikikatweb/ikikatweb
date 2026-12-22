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
import { CheckCircle2, AlertTriangle, X } from "lucide-react";
import toast from "react-hot-toast";
import { updateArac } from "@/lib/supabase/queries/araclar";
import { toastSuresi } from "@/lib/utils/toast-sure";
import { eklentiSurumu, EklentiKurulumDialog } from "@/components/shared/eklenti-durumu";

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
 * Panoya yazar; başardı mı diye söyler. BİLDİRİMİ BURADA YAPMAZ:
 * "Randevu Al" TÜVTÜRK'ü yeni sekmede açıyor, tarayıcı o sekmeyi hemen öne alıyor ve
 * panel sekmesindeki toast görülmeden kapanıyor. 22.12.2026'da "randevu al diyorum ama
 * hiçbir uyarı gelmiyor" diye bildirildi — uyarı çıkıyordu, arkadaki sekmede.
 * Söylenecek bir şey varsa artık sekme AÇILMADAN önce pencereyle söyleniyor.
 */
async function panoyaYaz(metin: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(metin);
    return true;
  } catch (e) {
    // SESSİZ DEĞİL: çağıran pencereyle haber veriyor, kullanıcı "kopyalandı" sanmasın.
    console.error("Panoya kopyalanamadı:", e);
    return false;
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
  // "Randevu Al" sonrası söylenecek bir şey varsa pencere: toast arkada kalan sekmede
  // görünmeden kapanıyordu (bkz. panoyaYaz yorumu).
  const [uyari, setUyari] = useState<null | {
    /** Eklenti kurulu mu — kurulu değilse alanlar elle doldurulacak. */
    eklentiVar: boolean;
    /** Pano kullanılabildi mi — kullanılamadıysa bilgiyi elle yazmak gerekiyor. */
    kopyalandi: boolean;
    /** TÜVTÜRK sekmesi zaten açıldı mı (açıldıysa pencerede "aç" düğmesi olmaz). */
    sekmeAcildi: boolean;
    /** Plaka + ruhsat seri/no — elle yazılacaksa gözüksün. */
    metin: string;
  }>(null);
  const [kurulumAcik, setKurulumAcik] = useState(false);
  const alanId = `randevu-${aracId}`;

  /**
   * EKLENTİ YOKSA SEKME HEMEN AÇILMAZ: önce pencere çıkar, açmaya kullanıcı karar verir.
   * Eklenti varsa bağlantı normal çalışır (açılır pencere engelleyicisine takılmasın);
   * o durumda yalnız pano kopyalanamadıysa pencere çıkar — sayfa zaten açılmış olur.
   */
  async function randevuTikla(ev: React.MouseEvent<HTMLAnchorElement>) {
    const eklentiVar = !!eklentiSurumu();
    // Ctrl/⌘/orta tık: sekme ARKA PLANDA açılır, panel önde kalır — engellemeye gerek yok.
    const modifiyeli = ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey;
    const sekmeAcildi = eklentiVar || modifiyeli;
    if (!sekmeAcildi) ev.preventDefault();

    const metin = [plaka, ruhsatSeriNo].filter(Boolean).join("   ");
    const kopyalandi = await panoyaYaz(metin);

    if (eklentiVar && kopyalandi) {
      // Her şey yolunda: alanlar kendiliğinden dolacak, pencereyle yolu kesme.
      toast.success(
        ruhsatSeriNo
          ? `${plaka} · ${ruhsatSeriNo} panoya kopyalandı.`
          : `${plaka} panoya kopyalandı. Ruhsat seri/no araç kartında kayıtlı değil.`,
        { duration: toastSuresi(7000) },
      );
      return;
    }
    setUyari({ eklentiVar, kopyalandi, sekmeAcildi, metin });
  }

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
        onClick={(ev) => void randevuTikla(ev)}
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

      {/* UYARI PENCERESİ — toastın yerine. Eklenti yokken TÜVTÜRK sekmesi bu pencere
          onaylanmadan AÇILMAZ; sayfa açıldıktan sonra gelen bildirim görülmüyordu. */}
      {uyari && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/40 p-4"
          onClick={() => setUyari(null)}>
          {/* whitespace-normal ZORUNLU: pencere tablo hücresinin içinde çiziliyor ve
              hücrenin "whitespace-nowrap"u buraya da miras kalıyor — metin sarmıyor,
              kutudan taşıyordu (position:fixed mirası kesmiyor). */}
          <div className="bg-white rounded-xl shadow-xl max-w-lg w-full p-5 text-left whitespace-normal"
            onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-base font-bold text-[#1E3A5F] flex items-center gap-2">
                <AlertTriangle size={18} className="text-amber-500 shrink-0" />
                {uyari.eklentiVar
                  ? "Plaka panoya kopyalanamadı"
                  : "Bu bilgisayarda doldurucu eklenti yok"}
              </h3>
              <button type="button" onClick={() => setUyari(null)}
                className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
            </div>

            <p className="text-sm text-gray-700 mt-3 leading-relaxed">
              {uyari.eklentiVar
                ? "TÜVTÜRK sayfası açıldı. Eklenti kurulu olduğu için alanlar kendiliğinden dolmalı; dolmazsa aşağıdaki bilgiyi elle yazın."
                : "TÜVTÜRK randevu sayfasındaki plaka, ruhsat seri/no ve şehir alanları kendiliğinden DOLMAYACAK."}
              {!uyari.eklentiVar && (uyari.kopyalandi
                ? " Plaka ve ruhsat panoya kopyalandı — sayfada alanlara Ctrl+V ile yapıştırabilirsiniz."
                : " Pano da kullanılamadı (tarayıcı izin vermedi); aşağıdaki bilgiyi elle yazmanız gerekiyor.")}
            </p>

            <div className="mt-3 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 font-mono text-sm text-[#1E3A5F] select-all break-all">
              {uyari.metin}
            </div>

            <div className="flex flex-wrap justify-end gap-2 mt-5">
              {!uyari.eklentiVar && (
                <button type="button" onClick={() => setKurulumAcik(true)}
                  className="h-9 px-4 rounded-md border border-amber-300 bg-amber-50 text-amber-900 text-sm font-semibold hover:bg-amber-100">
                  Eklentiyi Kur
                </button>
              )}
              <button type="button" onClick={() => setUyari(null)}
                className="h-9 px-4 rounded-md border border-gray-300 text-gray-700 text-sm hover:bg-gray-50">
                {uyari.sekmeAcildi ? "Kapat" : "Vazgeç"}
              </button>
              {!uyari.sekmeAcildi && (
                // Gerçek bağlantı: kullanıcının tıklamasıyla açılır, engelleyiciye takılmaz.
                <a href={randevuAdresi(plaka, ruhsatSeriNo, sehir)} target="_blank" rel="noopener noreferrer"
                  onClick={() => setUyari(null)}
                  className="h-9 px-5 inline-flex items-center rounded-md bg-[#1E3A5F] text-white text-sm font-semibold hover:bg-[#2a4f7a]">
                  TÜVTÜRK&apos;ü Aç
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      <EklentiKurulumDialog acik={kurulumAcik} kapat={() => setKurulumAcik(false)} surum={eklentiSurumu()} />
    </div>
  );
}
