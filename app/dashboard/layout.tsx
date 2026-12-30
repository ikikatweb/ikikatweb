// Dashboard layout - Sidebar, üst bar, AuthProvider ile sarmalanmış
"use client";

import { useState, useEffect } from "react";
import { usePathname } from "next/navigation";
import { AuthProvider } from "@/lib/auth-context";
import Sidebar from "@/components/shared/sidebar";
import Topbar from "@/components/shared/topbar";
import PullToRefresh from "@/components/shared/pull-to-refresh";
import TruncateTooltipHandler from "@/components/shared/truncate-tooltip-handler";
import EpostaZorunlu from "@/components/shared/eposta-zorunlu";
import AvukatTakipNotu from "@/components/shared/avukat-takip-notu";
import TanitimVideo from "@/components/shared/tanitim-video";
import SistemUyarisi from "@/components/shared/sistem-uyarisi";
import KarsilamaVideosu from "@/components/shared/karsilama-videosu";
import { Sheet, SheetContent } from "@/components/ui/sheet";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Navigasyon geçmişi takibi — bazı sayfalar (örn. personel) düzenleme alt-route'undan
  // dönüldüğünde filtreleri korumak için "önceki yol" bilgisine ihtiyaç duyar.
  // sessionStorage.nav-prev-path = bir önceki pathname, nav-current-path = mevcut.
  const pathname = usePathname();
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const current = sessionStorage.getItem("nav-current-path") ?? "";
      if (current && current !== pathname) {
        sessionStorage.setItem("nav-prev-path", current);
      }
      sessionStorage.setItem("nav-current-path", pathname);
    } catch { /* sessiz */ }
  }, [pathname]);

  // Service worker'dan gelen "BILDIRIM_NAVIGATE" mesajını dinle.
  // Bildirime tıklayınca SW bu mesajı yollar; biz window.location.href ile
  // tam yönlendirme yaparak sayfanın doğru URL'e gitmesini garanti ederiz
  // (client.navigate iOS Safari'de bazen sessizce başarısız oluyor).
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    const handler = (e: MessageEvent) => {
      const data = e.data as { type?: string; url?: string } | undefined;
      if (data?.type === "BILDIRIM_NAVIGATE" && data.url) {
        window.location.href = data.url;
      }
    };
    navigator.serviceWorker.addEventListener("message", handler);
    return () => navigator.serviceWorker.removeEventListener("message", handler);
  }, []);

  return (
    <AuthProvider>
      {/* Mobil tap tooltip + masaüstü tooltip suppressor — global olarak çalışır */}
      <TruncateTooltipHandler />
      {/* E-posta adresi olmayan kullanıcıya kapatılamaz kutu: adres girilmeden panelde
          işlem yapılamaz. "Şifremi unuttum" akışı kayıtlı adrese bağlı. */}
      <EpostaZorunlu />
      {/* AVUKATA MAİL GİDİNCE ÇIKAN TAKİP NOTU: gönderen pencereler kapandığı
          için not panel düzeninde duruyor (bkz. avukat-takip-notu). */}
      <AvukatTakipNotu />
      {/* SAĞ TIK → "Sayfayı Tanı": bulunulan ekranın tanıtım videosunu küçük pencerede oynatır.
          Kendi sağ tık menüsü olan bileşenlere ve bağlantı/görsel/yazı alanlarına karışmaz. */}
      <TanitimVideo />
      {/* "Tanıtım videoları nasıl izlenir" — girişten sonra bir kez açılır, izleyen bir daha
          görmez (işaret kullanıcının kendi kaydında, cihazda değil). Video kovaya konmadıysa
          hiç açılmaz. */}
      <KarsilamaVideosu />
      <div
        className="flex overflow-hidden bg-[#FAFAFA]"
        style={{
          // PWA standalone modda status bar (telefon saati) ile çakışmasın diye
          // safe-area-inset-top kadar boşluk bırakılır. Tarayıcıda env değeri 0'dır.
          height: "100dvh",
          paddingTop: "env(safe-area-inset-top, 0px)",
          paddingBottom: "env(safe-area-inset-bottom, 0px)",
        }}
      >
        <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:shrink-0">
          <Sidebar />
        </aside>

        <Sheet open={sidebarOpen} onOpenChange={setSidebarOpen}>
          <SheetContent side="left" className="p-0 w-64 border-0">
            <Sidebar onNavigate={() => setSidebarOpen(false)} />
          </SheetContent>
        </Sheet>

        <div className="flex flex-1 flex-col overflow-hidden">
          <Topbar onMenuToggle={() => setSidebarOpen(true)} />
          {/* SİSTEM SUSARSA KONUŞAN ŞERİT — Supabase cevap vermiyorsa ya da kota
              kapanmışsa burada görünür. Yoksa listeler hatasız boş açılıyor ve
              kullanıcı verilerin silindiğini sanıyor (sistem-durumu.ts). */}
          <SistemUyarisi />
          <PullToRefresh scrollTargetId="dashboard-main" />
          <main className="flex-1 overflow-auto overscroll-contain p-4 md:p-6" id="dashboard-main">
            {children}
          </main>
        </div>
      </div>
    </AuthProvider>
  );
}
