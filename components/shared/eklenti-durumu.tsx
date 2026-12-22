"use client";

// TÜVTÜRK EKLENTİSİ KURULU MU? — paneldeki tek kaynak.
//
// NİYE VAR: "Randevu Al" eklenti kuruluyken TÜVTÜRK alanlarını kendiliğinden dolduruyor,
// kurulu değilken hiçbir şey olmuyordu. Panel bunu söylemediği için kullanıcı "bu bilgisayarda
// niye dolmuyor?" diye arıyordu (21.12.2026). Artık sessiz kalmıyor.
//
// NASIL ANLIYOR: eklenti (v1.2.0+) panel adreslerinde çalışan küçük bir betikle <html>
// etiketine sürümünü damgalıyor — <html data-ikikat-eklenti="1.2.0">. Tarayıcı bir sayfaya
// kurulu eklentilerin listesini VERMEZ; tek yol eklentinin kendini bildirmesidir.
//
// YANLIŞ POZİTİF UYARISI: 1.2.0'dan ESKİ sürümler damga bırakmıyor, bu yüzden "kurulu değil"
// görünürler. Metinler bu yüzden "kurulu değil ya da eski sürüm" diyor — ikisinin de çaresi
// aynı: klasörü yenileyip chrome://extensions'tan ↻ yapmak.

import { useEffect, useState } from "react";
import { Puzzle, X } from "lucide-react";
import manifest from "@/tuvturk-eklenti/manifest.json";

/** Repodaki eklentinin sürümü — zip ile birlikte dağıtılan sürüm budur. */
export const EKLENTI_SURUM: string = manifest.version;

/** Eklenti klasörünün zip hâli (public/). Kurulum penceresindeki indirme bağlantısı. */
export const EKLENTI_ZIP = "/tuvturk-eklenti.zip";

const DAMGA = "data-ikikat-eklenti";

export type EklentiDurum =
  | "bilinmiyor"  // daha bakılmadı (ilk çizim) — bu sırada hiçbir uyarı gösterilmez
  | "yok"         // damga yok: kurulu değil ya da 1.2.0'dan eski
  | "eski"        // damga var ama repodaki sürümden geri
  | "guncel";

/** "1.10.0" > "1.9.0" doğru çıksın diye sayı sayı karşılaştırır. */
function surumKarsilastir(a: string, b: string): number {
  const pa = a.split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const f = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (f !== 0) return f < 0 ? -1 : 1;
  }
  return 0;
}

/** Damgayı O AN okur (tıklama gibi anlık kontroller için). Sunucuda null döner. */
export function eklentiSurumu(): string | null {
  if (typeof document === "undefined") return null;
  return document.documentElement.getAttribute(DAMGA);
}

/**
 * Eklentinin durumu. İlk çizimde "bilinmiyor" döner: damga document_start'ta konuyor ama
 * React daha erken çizebilir — kurulu eklentiyi "yok" diye suçlamamak için kısa bir tur
 * daha bakılır. Sunucu çizimiyle istemci çizimi de böylece aynı kalır (hydration).
 */
export function useEklentiDurumu(): { durum: EklentiDurum; surum: string | null } {
  const [surum, setSurum] = useState<string | null>(null);
  const [bakildi, setBakildi] = useState(false);

  useEffect(() => {
    const oku = () => {
      const s = eklentiSurumu();
      if (s) { setSurum(s); setBakildi(true); return true; }
      return false;
    };
    if (oku()) return;
    // Damga yoksa eklentiye bir kez sor (çerçeve silmiş olabilir), sonra tekrar bak.
    document.dispatchEvent(new CustomEvent("ikikat-eklenti-sor"));
    const t = setTimeout(() => { oku(); setBakildi(true); }, 1200);
    return () => clearTimeout(t);
  }, []);

  if (!bakildi) return { durum: "bilinmiyor", surum: null };
  if (!surum) return { durum: "yok", surum: null };
  return { durum: surumKarsilastir(surum, EKLENTI_SURUM) < 0 ? "eski" : "guncel", surum };
}

/**
 * Kurulum penceresi. Adımlar eklenti klasöründeki README ile aynı; burada olmasının sebebi
 * kurulumun yapılacağı bilgisayarda o README'nin HENÜZ OLMAMASI.
 */
export function EklentiKurulumDialog({ acik, kapat, surum }: { acik: boolean; kapat: () => void; surum: string | null }) {
  if (!acik) return null;
  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/40 p-4" onClick={kapat}>
      {/* whitespace-normal: pencere artık tablo hücresinden de açılıyor (randevu uyarısı),
          hücrenin "whitespace-nowrap"u miras kalınca metin sarmıyordu. */}
      <div className="bg-white rounded-xl shadow-xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-5 whitespace-normal" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-base font-bold text-[#1E3A5F] flex items-center gap-2">
            <Puzzle size={18} /> TÜVTÜRK Randevu Doldurucu — kurulum
          </h3>
          <button type="button" onClick={kapat} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
        </div>

        <p className="text-sm text-gray-700 mt-3 leading-relaxed">
          Bu küçük Chrome eklentisi, &quot;Randevu Al&quot; ile açılan TÜVTÜRK sayfasında plaka,
          ruhsat seri/no ve şehir alanlarını doldurur. <strong>Formu göndermez, güvenlik kodunu
          çözmez</strong> — onlar sizde kalır. İnternete hiçbir şey göndermez.
        </p>
        <p className="text-sm text-gray-700 mt-2 leading-relaxed">
          Her bilgisayara bir kez elle kurulur: eklenti Chrome Web Store&apos;da olmadığı için
          siteden kendiliğinden kurulamaz (Chrome 2018&apos;den beri siteden eklenti kurulmasına
          izin vermiyor).
        </p>

        <ol className="text-sm text-gray-700 mt-4 space-y-2 list-decimal list-inside leading-relaxed">
          <li>
            <a href={EKLENTI_ZIP} download className="text-sky-700 underline font-semibold">Eklentiyi indir (zip)</a>
            {" "}— sonra zip&apos;i <code className="bg-gray-100 px-1 rounded">C:\ikikat-eklenti</code> gibi
            <strong> kalıcı</strong> bir klasöre çıkarın. Klasör sonradan silinir ya da taşınırsa eklenti kaybolur.
          </li>
          <li>Chrome&apos;da adres çubuğuna <code className="bg-gray-100 px-1 rounded">chrome://extensions</code> yazın.</li>
          <li>Sağ üstteki <strong>Geliştirici modu</strong>nu açın.</li>
          <li><strong>Paketlenmemiş öğe yükle</strong> → 1. adımdaki klasörü seçin.</li>
          <li>Bu sayfayı yenileyin; uyarı kaybolmalı.</li>
        </ol>

        <p className="text-xs text-gray-500 mt-4 leading-relaxed">
          Zaten kuruluysa ve bu uyarıyı görüyorsanız sürüm eskidir: yeni zip&apos;i eski klasörün
          üzerine çıkarın, <code className="bg-gray-100 px-1 rounded">chrome://extensions</code> sayfasında
          eklentinin <strong>↻</strong> simgesine basın.
          {" "}Panelin beklediği sürüm: <strong>{EKLENTI_SURUM}</strong>
          {surum ? `, bu bilgisayarda kurulu: ${surum}` : "."}
        </p>

        <div className="flex justify-end mt-5">
          <button type="button" onClick={kapat}
            className="h-9 px-5 rounded-md bg-[#1E3A5F] text-white text-sm font-semibold hover:bg-[#2a4f7a]">
            Kapat
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Sayfa üstü uyarı şeridi. Eklenti güncelse HİÇ ÇİZİLMEZ — her şey yolundayken
 * ekranda yer kaplamasın.
 */
export function EklentiUyariSeridi() {
  const { durum, surum } = useEklentiDurumu();
  const [kurulumAcik, setKurulumAcik] = useState(false);

  if (durum === "bilinmiyor" || durum === "guncel") return null;

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
        <Puzzle size={14} className="shrink-0" />
        <span>
          {durum === "eski"
            ? `TÜVTÜRK randevu eklentisi bu bilgisayarda eski sürümde (${surum}, güncel ${EKLENTI_SURUM}).`
            : "TÜVTÜRK alanlarını kendiliğinden dolduran eklenti bu bilgisayarda kurulu değil (ya da 1.2.0'dan eski)."}
          {" "}&quot;Randevu Al&quot; yine çalışır: plaka ve ruhsat panoya kopyalanır, elle yapıştırırsınız.
        </span>
        <button type="button" onClick={() => setKurulumAcik(true)}
          className="ml-auto shrink-0 rounded border border-amber-300 bg-white px-2 py-1 font-semibold hover:bg-amber-100">
          Nasıl kurulur?
        </button>
      </div>
      <EklentiKurulumDialog acik={kurulumAcik} kapat={() => setKurulumAcik(false)} surum={surum} />
    </>
  );
}
