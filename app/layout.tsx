// Root layout - Inter font, Toaster, global meta bilgileri
import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { cookies } from "next/headers";
import ToasterX from "@/components/shared/toaster-x";
import PwaEkleBanner from "@/components/shared/pwa-ekle-banner";
import TarihYilKoruma from "@/components/shared/tarih-yil-koruma";
import TruncateTooltip from "@/components/shared/truncate-tooltip";
import "./globals.css";

const inter = Inter({
  variable: "--font-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "İkikat Yönetim",
  description: "Taahhüt şirketi yönetim uygulaması",
  manifest: "/manifest.json",
  // ══ ANA EKRAN SİMGESİ "UYGULAMA" DEĞİL, SAYFA KISAYOLU ══
  // capable:true iken iOS simgeyi AYRI BİR UYGULAMA gibi açıyordu: adres çubuğu yok,
  // Safari'nin geri hareketi yok, oturum/çerezler Safari'den AYRI (panelde yeniden
  // giriş isteniyordu), ekler/PDF'ler kendi penceresinde garip açılıyordu. Kullanıcı
  // 30.11.2026'da "ben iPhone'da sayfayı ana ekrana eklediğimde nasıl oluyorsa aynısı
  // olsun, seninki kullanışsız" dedi. capable:false → meta "no" basılır, simge normal
  // Safari sekmesi gibi açılır (manifest'te display:"browser" ile birlikte).
  //
  // BEDELİ BİLİNEREK: iOS'ta web push YALNIZ ana ekrana "web uygulaması" olarak
  // eklenmiş sitelere gidiyor. Sade kısayolda iPhone'a push bildirimi DÜŞMEZ
  // (Android ve masaüstü etkilenmez).
  appleWebApp: {
    capable: false,
    title: "İkikat",
  },
  icons: {
    icon: "/logo.png",
    apple: "/logo.png",
  },
};

export const viewport = {
  themeColor: "#1E3A5F",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  // viewportFit: "cover" — iOS notch'lu cihazlarda tam ekran kullansın
  viewportFit: "cover" as const,
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Yazı boyutu tercihi: COOKIE'den SSR'da okunup <html>'e inline stil basılır → açılışta flicker yok.
  // React ağacında <script> YOK — inline script çözümleri (next/script beforeInteractive ve düz
  // dangerouslySetInnerHTML) React 19'un "Encountered a script tag" uyarısını tetikliyordu (client
  // re-mount'ta script'ler çalıştırılmadığı için React her koşulda uyarıyor). Cookie'yi topbar'daki
  // zoom ayarı yazar; yalnız localStorage'ı olan eski tercih, topbar mount olunca uygulanıp cookie'ye
  // de yazılır → bir sonraki açılıştan itibaren flicker'sız.
  const zoomHam = (await cookies()).get("site-font-zoom")?.value;
  const zoom = zoomHam ? parseInt(zoomHam, 10) : NaN;
  const fontSize = Number.isFinite(zoom) && zoom >= 50 && zoom <= 200 ? `${(zoom / 100) * 16}px` : undefined;
  return (
    <html lang="tr" className={`${inter.variable} h-full antialiased`}
      style={fontSize ? { fontSize } : undefined} suppressHydrationWarning>
      <body className="min-h-full flex flex-col font-sans">
        {children}
        <PwaEkleBanner />
        <ToasterX />
        <TarihYilKoruma />
        <TruncateTooltip />
      </body>
    </html>
  );
}
