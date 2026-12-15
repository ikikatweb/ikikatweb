// Belge görüntüleyici — zoom + kaydırma penceresi. Kasa Defteri'ndeki
// "Slip Görüntüle" ile Araç Bakım'daki fatura/foto penceresi BU bileşen;
// iki kopya tutulurken biri düzelip öteki eski kalıyordu.
//
// PDF'i TARAYICININ GÖRÜNTÜLEYİCİSİNE GÖMMÜYORUZ. Eskiden <iframe> vardı:
// yakınlaştırınca belge değil, belgenin içinde durduğu o görüntüleyici sayfası
// büyüyordu — indirme/yazdırma çubuğu da birlikte büyüyor, yazı bulanıklaşıyordu.
// Şimdi sayfalar pdf.js ile DOĞRUDAN tuvale çiziliyor ve her yakınlaştırmada
// o ölçekte YENİDEN çiziliyor; belge %500'de de net kalıyor.
//
// DOSYA ADRESİ: kovalar ÖZEL. Görüntü dosyaUrl(), pdf baytları dosyaUrlHam()
// ile oturumlu geçitten geçer; kayıtlı adrese doğrudan gidilirse 400 döner.
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ExternalLink } from "lucide-react";
import { dosyaUrl, dosyaUrlHam } from "@/lib/utils/dosya-url";

const EN_AZ = 0.5;
const EN_COK = 5;

function pdfMi(u: string): boolean {
  return /\.pdf(\?|$)/i.test(u);
}

function sinirla(z: number): number {
  return Math.max(EN_AZ, Math.min(EN_COK, Math.round(z * 100) / 100));
}

export default function BelgeGoruntule({
  url,
  onKapat,
  baslik = "Belge Görüntüle",
}: {
  /** Gösterilecek dosyanın KAYITLI adresi. null ise pencere kapalı. */
  url: string | null;
  onKapat: () => void;
  baslik?: string;
}) {
  return (
    <Dialog open={!!url} onOpenChange={(o) => { if (!o) onKapat(); }}>
      {/* GENİŞLİK "sm:" ÖNEKİYLE: pencere bileşeninin kendi sm:max-w-sm kuralı
          öneksiz max-w-3xl'i eziyor, pencere 384 px kalıyordu — belge okunmazdı. */}
      <DialogContent className="sm:max-w-3xl h-[85vh] flex flex-col p-4">
        <DialogHeader>
          <DialogTitle>{baslik}</DialogTitle>
        </DialogHeader>
        {/* key={url}: belge değişince gövde sıfırdan kurulur, zoom da sıfırlanır. */}
        {url && <Govde key={url} url={url} />}
      </DialogContent>
    </Dialog>
  );
}

function Govde({ url }: { url: string }) {
  const [zoom, setZoom] = useState(1);
  const [surukleniyor, setSurukleniyor] = useState(false);
  const kapRef = useRef<HTMLDivElement | null>(null);

  // DOKUNMATİK + FARE TEK YOLDAN: pointer olayları ikisini de veriyor. Eskiden
  // yalnız mouse olayları vardı, telefonda belge hiç kaydırılamıyordu.
  const noktalar = useRef<Map<number, { x: number; y: number }>>(new Map());
  const surukleRef = useRef<{ x: number; y: number; sol: number; ust: number } | null>(null);
  const cimdikRef = useRef<{ mesafe: number; zoom: number } | null>(null);

  const ikiParmakMesafe = () => {
    const [a, b] = [...noktalar.current.values()];
    if (!a || !b) return 0;
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  const bitir = (id: number) => {
    noktalar.current.delete(id);
    if (noktalar.current.size < 2) cimdikRef.current = null;
    if (noktalar.current.size === 0) { surukleRef.current = null; setSurukleniyor(false); }
  };

  // Parmak/fare görüntü alanının dışında kaldırılırsa da sürükleme bitsin.
  useEffect(() => {
    if (!surukleniyor) return;
    const onUp = () => {
      noktalar.current.clear();
      cimdikRef.current = null;
      surukleRef.current = null;
      setSurukleniyor(false);
    };
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [surukleniyor]);

  // YAKINLAŞTIRMADA ORTA NOKTA KORUNUR. Yoksa %300'e çıkınca kaydırma 0,0'da
  // kalıyor ve ekranda belgenin yanındaki boşluk görünüyordu — "belge kayboldu"
  // diye bakılıyor. Çocuk bileşenlerin efekti önce çalıştığı için ölçüler bu
  // noktada güncel.
  const oncekiZoomRef = useRef(1);
  useEffect(() => {
    const kap = kapRef.current;
    const onceki = oncekiZoomRef.current;
    oncekiZoomRef.current = zoom;
    if (!kap || onceki === zoom) return;
    const k = zoom / onceki;
    kap.scrollLeft = (kap.scrollLeft + kap.clientWidth / 2) * k - kap.clientWidth / 2;
    kap.scrollTop = (kap.scrollTop + kap.clientHeight / 2) * k - kap.clientHeight / 2;
  }, [zoom]);

  // Callback ref — node tam attach olunca wheel listener'ı bağla.
  // Radix Dialog portal'ı asenkron mount ettiği için useEffect+useRef güvenilir değil.
  const tekerlekTemizleRef = useRef<(() => void) | null>(null);
  const viewportRef = useCallback((node: HTMLDivElement | null) => {
    kapRef.current = node;
    if (tekerlekTemizleRef.current) {
      tekerlekTemizleRef.current();
      tekerlekTemizleRef.current = null;
    }
    if (!node) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const adim = e.deltaY < 0 ? 0.15 : -0.15;
      setZoom((z) => sinirla(z + adim));
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    tekerlekTemizleRef.current = () => node.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <>
      {/* Zoom kontrolleri */}
      <div className="flex items-center gap-2 flex-wrap">
        <Button type="button" size="sm" variant="outline" title="Küçült"
          onClick={() => setZoom((z) => sinirla(z - 0.25))}>−</Button>
        <span className="text-sm font-medium min-w-[60px] text-center bg-gray-100 rounded px-2 py-1">
          {Math.round(zoom * 100)}%
        </span>
        <Button type="button" size="sm" variant="outline" title="Büyüt"
          onClick={() => setZoom((z) => sinirla(z + 0.25))}>+</Button>
        <Button type="button" size="sm" variant="ghost"
          onClick={() => { setZoom(1); kapRef.current?.scrollTo({ top: 0, left: 0 }); }}
        >Sıfırla</Button>
        {/* İpucu cihaza göre: masaüstünde tekerlek, telefonda iki parmak. */}
        <span className="text-xs text-gray-500 ml-2 hidden sm:inline">
          Tekerlek: zoom · Sürükle: kaydır
        </span>
        <span className="text-[11px] text-gray-500 ml-1 sm:hidden">
          İki parmak: zoom · Sürükle: kaydır
        </span>
        {/* YENİ SEKME: yazdırmak ya da indirmek isteyen buradan çıkar. Belgeyi
            tuvale kendimiz çizdiğimiz için tarayıcının indir/yazdır çubuğu yok;
            o yolu kapatmamak için bu bağlantı duruyor. Adres oturumlu geçitten
            geçer (kovalar özel). */}
        <a
          href={dosyaUrl(url)}
          target="_blank"
          rel="noopener noreferrer"
          title="Belgeyi yeni sekmede aç (yazdırma/indirme için)"
          className="ml-auto inline-flex h-8 items-center gap-1 rounded-md border border-input bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50"
        >
          <ExternalLink size={14} /> Yeni sekme
        </a>
      </div>

      {/* Görüntü alanı. Yakınlaştırınca içerik büyür, taşan kısım bu kutuda
          kaydırılır — sürükleme de kaydırmayı oynatır (transform ile taşımak
          yerine), böylece sayfa sınırları kaybolmuyor. */}
      <div
        ref={viewportRef}
        className="flex-1 overflow-auto bg-gray-100 rounded-lg relative select-none touch-none"
        style={{ cursor: surukleniyor ? "grabbing" : "grab" }}
        onPointerDown={(e) => {
          // Yakalama başarısız olabilir (parmak kalkmışsa tarayıcı hata atıyor);
          // bu yüzden sarmalanıyor — hata, aşağıdaki kaydırma kurulumunu düşürmesin.
          try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* yakalama şart değil */ }
          noktalar.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (noktalar.current.size === 2) {
            // İki parmak değdi → çimdikle yakınlaştırma başlıyor, sürükleme iptal.
            surukleRef.current = null;
            cimdikRef.current = { mesafe: ikiParmakMesafe(), zoom };
            setSurukleniyor(false);
            return;
          }
          const kap = e.currentTarget;
          surukleRef.current = { x: e.clientX, y: e.clientY, sol: kap.scrollLeft, ust: kap.scrollTop };
          setSurukleniyor(true);
        }}
        onPointerMove={(e) => {
          if (!noktalar.current.has(e.pointerId)) return;
          noktalar.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          const cimdik = cimdikRef.current;
          if (noktalar.current.size >= 2 && cimdik && cimdik.mesafe > 0) {
            setZoom(sinirla(cimdik.zoom * (ikiParmakMesafe() / cimdik.mesafe)));
            return;
          }
          const s = surukleRef.current;
          if (!s) return;
          const kap = e.currentTarget;
          kap.scrollLeft = s.sol - (e.clientX - s.x);
          kap.scrollTop = s.ust - (e.clientY - s.y);
        }}
        onPointerUp={(e) => bitir(e.pointerId)}
        onPointerCancel={(e) => bitir(e.pointerId)}
      >
        {pdfMi(url) ? <PdfGorunum url={url} zoom={zoom} /> : <ResimGorunum url={url} zoom={zoom} />}
      </div>
    </>
  );
}

/** Ortak ölçüm: kaydırma kutusunun iç ölçüsünü verir. useEffect içinde
 *  setState yapmamak için callback ref — efektle yapınca fazladan render oluyor. */
function useKutuOlcusu() {
  const [kutu, setKutu] = useState<{ w: number; h: number } | null>(null);
  const temizleRef = useRef<(() => void) | null>(null);
  const olcRef = useCallback((node: HTMLDivElement | null) => {
    temizleRef.current?.();
    temizleRef.current = null;
    const kap = node?.parentElement;
    if (!kap) return;
    const olc = () => setKutu({ w: Math.max(1, kap.clientWidth - 10), h: Math.max(1, kap.clientHeight - 10) });
    olc();
    const ro = new ResizeObserver(olc);
    ro.observe(kap);
    temizleRef.current = () => ro.disconnect();
  }, []);
  return { kutu, olcRef };
}

/** Görsel: %100'de alana sığar, yakınlaştırınca KUTU DEĞİL görselin kendisi
 *  büyür. Boyut layout ile veriliyor (transform: scale() değil) — tarayıcı
 *  görüntüyü o boyutta yeniden çiziyor, bu yüzden net kalıyor. */
function ResimGorunum({ url, zoom }: { url: string; zoom: number }) {
  const { kutu, olcRef } = useKutuOlcusu();
  const [dogal, setDogal] = useState<{ w: number; h: number } | null>(null);
  const [hata, setHata] = useState(false);

  const sigdir = dogal && kutu ? Math.min(kutu.w / dogal.w, kutu.h / dogal.h) : null;
  const en = dogal && sigdir ? Math.round(dogal.w * sigdir * zoom) : undefined;
  const boy = dogal && sigdir ? Math.round(dogal.h * sigdir * zoom) : undefined;

  return (
    <div ref={olcRef} className="flex min-h-full w-max min-w-full items-center justify-center p-1">
      {hata ? (
        <div className="py-6 text-center text-sm">
          <p className="font-medium text-red-600">Görsel açılamadı.</p>
          <a
            href={dosyaUrl(url)}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 inline-block rounded-lg bg-blue-600 px-4 py-2 text-white hover:bg-blue-700"
          >Yeni sekmede aç</a>
        </div>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={dosyaUrl(url)}
          alt="Belge"
          draggable={false}
          onLoad={(e) => setDogal({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          // SESSİZ GEÇME: görsel inmezse boş kutu bırakmıyoruz, söylüyoruz.
          onError={() => setHata(true)}
          style={en && boy ? { width: `${en}px`, height: `${boy}px` } : { maxWidth: "100%", maxHeight: "100%" }}
          className="block"
        />
      )}
    </div>
  );
}

/** PDF: sayfalar pdf.js ile DOĞRUDAN tuvale çizilir. Yakınlaştırma o ölçekte
 *  yeniden çizdirir, bu yüzden yazılar her zoom'da net. Tarayıcının PDF
 *  görüntüleyicisi (ve onun indir/yazdır çubuğu) hiç devreye girmez. */
function PdfGorunum({ url, zoom }: { url: string; zoom: number }) {
  const { kutu, olcRef } = useKutuOlcusu();
  const tuvalKabiRef = useRef<HTMLDivElement | null>(null);
  const [durum, setDurum] = useState<"yukleniyor" | "hata" | "hazir">("yukleniyor");
  const [hata, setHata] = useState("");

  // Belge BİR KEZ indirilir; zoom değişince yalnız yeniden çizilir.
  // (Her zoom adımında yeniden indirmek boşuna veri trafiği demekti.)
  const docRef = useRef<{ numPages: number; getPage: (n: number) => Promise<PdfSayfa> } | null>(null);
  const sigdirRef = useRef(1);
  const istekRef = useRef(0);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  const ciz = useCallback(async () => {
    const kap = tuvalKabiRef.current;
    const doc = docRef.current;
    if (!kap || !doc) return;
    const benim = ++istekRef.current;
    const z = zoomRef.current;
    const dpr = Math.min(3, (typeof window !== "undefined" && window.devicePixelRatio) || 1);
    try {
      const parca = document.createDocumentFragment();
      for (let i = 1; i <= doc.numPages; i++) {
        const sayfa = await doc.getPage(i);
        if (benim !== istekRef.current) return;
        const vp = sayfa.getViewport({ scale: sigdirRef.current * z * dpr });
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.floor(vp.width));
        canvas.height = Math.max(1, Math.floor(vp.height));
        const cssW = Math.round(vp.width / dpr);
        const cssH = Math.round(vp.height / dpr);
        // Taban ölçü (zoom=1 hâli) saklanıyor: zoom değişince yeni çizim
        // gelene kadar tuvali hemen bu orana göre esnetiyoruz.
        canvas.dataset.tabanW = String(Math.round(cssW / z));
        canvas.dataset.tabanH = String(Math.round(cssH / z));
        canvas.style.cssText =
          `width:${cssW}px;height:${cssH}px;display:block;margin:0 auto 8px;`
          + "background:#fff;border-radius:4px;box-shadow:0 1px 4px rgba(0,0,0,.2)";
        await sayfa.render({ canvas, viewport: vp }).promise;
        if (benim !== istekRef.current) return;
        parca.appendChild(canvas);
      }
      kap.replaceChildren(parca);
      setDurum("hazir");
    } catch (err) {
      console.error("Belge görüntüleme — PDF çizilemedi:", err);
      setHata(err instanceof Error ? err.message : String(err));
      setDurum("hata");
    }
  }, []);

  // 1) Belgeyi indir + ilk çizim. Kutu ölçüsü bilinmeden sığdırma hesaplanamaz.
  useEffect(() => {
    if (!kutu || docRef.current) return;
    let iptal = false;
    (async () => {
      try {
        // Kovalar ÖZEL: baytlar ham geçitten iner (kayıtlı adrese fetch 400 döner).
        const yanit = await fetch(dosyaUrlHam(url));
        if (!yanit.ok) throw new Error(`Dosya indirilemedi (${yanit.status})`);
        const veri = await yanit.arrayBuffer();
        if (iptal) return;
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc =
          new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
        // wasmUrl ŞART: pdf.js 6'da JBIG2 / JPEG2000 / renk profili çözücüleri
        // WebAssembly'ye taşındı. Adres verilmezse tarayıcı konsoluna uyarı
        // düşüyor ama SAYFA BOŞ BEYAZ çiziliyor — hata yokmuş gibi. Tarayıcıdan
        // gelen taranmış belgeler (Sharp/Canon çok işlevli yazıcılar) JBIG2
        // kullanıyor; 60 ADR 790'ın 07.11.2026 bakım belgesi tam böyleydi.
        // Dosyalar public/pdfjs/wasm altında (node_modules'tan kopya).
        // pdf.js buffer'ı devralıp boşaltıyor → KOPYA ver.
        const doc = await pdfjs.getDocument({
          data: new Uint8Array(veri.slice(0)),
          wasmUrl: "/pdfjs/wasm/",
        }).promise;
        if (iptal) return;
        const ilk = await doc.getPage(1);
        const v1 = ilk.getViewport({ scale: 1 });
        // %100 = ilk sayfa alana tam sığar.
        sigdirRef.current = Math.min(kutu.w / v1.width, kutu.h / v1.height);
        docRef.current = doc as unknown as { numPages: number; getPage: (n: number) => Promise<PdfSayfa> };
        await ciz();
      } catch (err) {
        // SESSİZ GEÇME: belge açılmadıysa kullanıcı bunu başka türlü anlayamaz.
        console.error("Belge görüntüleme — PDF açılamadı:", err);
        if (!iptal) {
          setHata(err instanceof Error ? err.message : String(err));
          setDurum("hata");
        }
      }
    })();
    return () => { iptal = true; };
  }, [url, kutu, ciz]);

  // 2) Zoom değişti: tuvalleri HEMEN esnet (anında geri bildirim), kısa bir
  //    bekleyişten sonra o ölçekte yeniden çiz (netlik).
  useEffect(() => {
    const kap = tuvalKabiRef.current;
    if (kap) {
      for (const c of Array.from(kap.querySelectorAll("canvas"))) {
        const tw = Number(c.dataset.tabanW), th = Number(c.dataset.tabanH);
        if (tw && th) { c.style.width = `${Math.round(tw * zoom)}px`; c.style.height = `${Math.round(th * zoom)}px`; }
      }
    }
    if (!docRef.current) return;
    const z = window.setTimeout(() => { void ciz(); }, 250);
    return () => window.clearTimeout(z);
  }, [zoom, ciz]);

  return (
    <div ref={olcRef} className="min-h-full w-max min-w-full p-1">
      {durum === "yukleniyor" && (
        <p className="py-6 text-center text-sm text-gray-500">Belge hazırlanıyor…</p>
      )}
      {durum === "hata" && (
        <div className="py-6 text-center text-sm">
          <p className="font-medium text-red-600">Belge görüntülenemedi.</p>
          <p className="mt-1 text-xs text-gray-500">{hata}</p>
          <a
            href={dosyaUrl(url)}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 inline-block rounded-lg bg-blue-600 px-4 py-2 text-white hover:bg-blue-700"
          >Yeni sekmede aç</a>
        </div>
      )}
      <div ref={tuvalKabiRef} />
    </div>
  );
}

/** pdf.js sayfa nesnesinin kullandığımız kadarı. */
type PdfSayfa = {
  getViewport: (p: { scale: number }) => { width: number; height: number };
  render: (p: { canvas: HTMLCanvasElement; viewport: { width: number; height: number } }) => { promise: Promise<void> };
};
