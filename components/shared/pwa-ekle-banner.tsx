// "Ana ekrana ekle" öneri banner'ı — telefondan girene paneli ana ekrana KISAYOL olarak
// eklemeyi anlatır.
//
// ══ KISAYOL, UYGULAMA DEĞİL (30.11.2026) ══
// Önceden site kendini "web uygulaması" diye tanıtıyordu (mobile-web-app-capable + manifest
// display:standalone). iOS'ta simge ayrı bir program gibi açılıyordu: adres çubuğu yok,
// Safari'nin geri hareketi yok, oturum/çerezler Safari'den AYRI (panel yeniden giriş
// istiyordu), ekler ve PDF'ler kendi penceresinde garip açılıyordu. Kullanıcı "ben iPhone'da
// sayfayı ana ekrana eklediğimde nasıl oluyorsa aynısı olsun, seninki kullanışsız" dedi.
// Artık app/layout.tsx'te capable:false, manifest'te display:"browser" — simge normal bir
// Safari/Chrome sekmesi gibi açılır. Bu banner da yalnız "nasıl eklenir"i anlatır.
//
// TEK DOKUNUŞLA KURULUM YOK: "beforeinstallprompt" ancak kurulabilir (standalone) bir
// uygulamada tetiklenir; site artık öyle tanıtılmadığı için o olay hiç gelmez. Onun yerine
// iki platformda da elle ekleme adımları yazılı — kurulum Chrome'un/Safari'nin kendi
// menüsünden yapılır, gelen şey yine sade bir sayfa kısayoludur.
//
// ══ NEREDEYKEN ÖNERİLİR: PANEL İÇİ ══
// "Ana Ekrana Ekle" O ANDA AÇIK OLAN ADRESİ kaydeder. Banner her sayfada çıktığı için
// insanlar GİRİŞ SAYFASINDAYKEN ekliyordu: simge /login'i açıyor, panel her açılışta şifre
// soruyor gibi görünüyordu (10.11.2026). Artık öneri yalnız panel içindeyken çıkıyor.
//
// Gösterilmediği durumlar: masaüstü, zaten ana ekrandan (standalone) açılmış eski simge, ya
// da kullanıcı daha önce kapatmışsa (localStorage; süre dolunca tekrar önerilir).
"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Share, SquarePlus, Smartphone, MoreVertical, X } from "lucide-react";

const KAPAT_ANAHTAR = "pwa-ekle-kapatildi"; // localStorage: kapatma zaman damgası (ms)
const TEKRAR_ONER_GUN = 14; // kapatıldıktan bu kadar gün sonra tekrar öner

// Kullanıcı yakın zamanda kapattı mı?
function yakindaKapatildi(): boolean {
  try {
    const ham = localStorage.getItem(KAPAT_ANAHTAR);
    if (!ham) return false;
    const gecen = Date.now() - parseInt(ham, 10);
    return gecen < TEKRAR_ONER_GUN * 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

// Eski kurulumdan (standalone) mı açıldı? Öyleyse öneriye gerek yok.
function standaloneMi(): boolean {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    // iOS Safari standalone bayrağı (standart dışı)
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export default function PwaEkleBanner() {
  // "gizli" hiçbir şey gösterme · "ios" Safari adımları · "android" Chrome adımları.
  // İlk render (SSR + hydration) daima "gizli" → hidrasyon uyuşmazlığı olmaz; karar effect'te.
  const [mod, setMod] = useState<"gizli" | "ios" | "android">("gizli");
  // Açık bir pencere (belge görüntüleyici, form, onay) varken banner gizlenir.
  // Telefonda belgenin alt kısmını kapatıyordu — öneri kutusu okumanın önüne geçmesin.
  const [pencereAcik, setPencereAcik] = useState(false);
  const yol = usePathname();

  useEffect(() => {
    if (typeof document === "undefined") return;
    // Pencereler body'ye portal ediliyor; DOM'u izleyip varlığına bakıyoruz.
    // (Pencere bileşenini banner'dan haberdar etmek her çağrı yerine dokunmayı
    // gerektirirdi; tek yerden izlemek daha az kırılgan.)
    const bak = () => setPencereAcik(!!document.querySelector('[data-slot="dialog-content"]'));
    bak();
    const gozlemci = new MutationObserver(bak);
    gozlemci.observe(document.body, { childList: true, subtree: true });
    return () => gozlemci.disconnect();
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (standaloneMi() || yakindaKapatildi()) return;
    // PANEL DIŞINDA ÖNERME: eklenecek adres panelin kendisi olsun (yukarıdaki nota bakın).
    if (!yol?.startsWith("/dashboard")) return;

    const ua = window.navigator.userAgent;
    const iosCihaz = /iphone|ipad|ipod/i.test(ua);
    // iPadOS 13+ kendini Mac gibi tanıtır → dokunmatik + Mac = iPad
    const iPadMasaustu = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
    const ios = iosCihaz || iPadMasaustu;
    // iOS'te ana ekrana ekleme yalnız Safari'de var (Chrome/Firefox iOS'te sunmuyor).
    const iosSafari = ios && /safari/i.test(ua) && !/crios|fxios|edgios/i.test(ua);
    const androidTarayici = !ios && /android/i.test(ua);

    // Tarayıcı bilgisi (UA) render sırasında bilinemez → karar burada.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (iosSafari) setMod("ios");
    else if (androidTarayici) setMod("android");
  }, [yol]);

  function kapat() {
    setMod("gizli");
    try {
      localStorage.setItem(KAPAT_ANAHTAR, String(Date.now()));
    } catch {
      /* sessiz: kapatma damgası yazılamazsa banner bir sonraki açılışta yine çıkar —
         kullanıcı yine kapatabilir, kaybolan bir iş yok. */
    }
  }

  if (mod === "gizli" || pencereAcik) return null;
  const iosMod = mod === "ios";

  return (
    <div
      className="fixed inset-x-0 bottom-0 z-[60] p-3"
      style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 0.75rem)" }}
      role="dialog"
      aria-label="Paneli ana ekrana ekle"
    >
      <div className="mx-auto flex max-w-md items-start gap-3 rounded-2xl border border-black/5 bg-white p-4 shadow-xl">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1E3A5F] text-white">
          <Smartphone className="h-5 w-5" />
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-900">İkikat&apos;i ana ekrana ekle</p>

          {iosMod ? (
            <div className="mt-1 space-y-1 text-xs leading-relaxed text-slate-600">
              <p>
                <span className="font-semibold text-slate-700">1.</span> Alttaki{" "}
                <Share className="mx-0.5 inline h-3.5 w-3.5 align-text-bottom" />
                <span className="font-medium">Paylaş</span> düğmesine dokun.
              </p>
              <p>
                <span className="font-semibold text-slate-700">2.</span>{" "}
                <SquarePlus className="mx-0.5 inline h-3.5 w-3.5 align-text-bottom" />
                <span className="font-medium">Ana Ekrana Ekle</span> → <span className="font-medium">Ekle</span>.
              </p>
              <p className="text-[11px] text-slate-500">
                Simge Safari&apos;de normal sayfa gibi açılır; sekmeleriniz ve oturumunuz aynı kalır.
                (&quot;Web Uygulaması Olarak Aç&quot; seçeneği çıkarsa <strong>kapalı</strong> bırakın.)
              </p>
            </div>
          ) : (
            <div className="mt-1 space-y-1 text-xs leading-relaxed text-slate-600">
              <p>
                <span className="font-semibold text-slate-700">1.</span> Sağ üstteki{" "}
                <MoreVertical className="mx-0.5 inline h-3.5 w-3.5 align-text-bottom" />
                <span className="font-medium">menü</span> düğmesine dokun.
              </p>
              <p>
                <span className="font-semibold text-slate-700">2.</span>{" "}
                <span className="font-medium">Ana ekrana ekle</span> seçeneğini seç.
              </p>
              <p className="text-[11px] text-slate-500">
                Simge tarayıcıda normal sayfa gibi açılır; oturumunuz aynı kalır.
              </p>
            </div>
          )}

          <button
            type="button"
            onClick={kapat}
            className="mt-2 text-xs font-medium text-slate-500 underline-offset-2 hover:underline"
          >
            Şimdi değil
          </button>
        </div>

        <button
          type="button"
          onClick={kapat}
          className="-mr-1 -mt-1 shrink-0 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          aria-label="Kapat"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
