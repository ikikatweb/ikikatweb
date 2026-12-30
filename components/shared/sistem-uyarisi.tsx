"use client";

// SİSTEM UYARI ŞERİDİ — panel sustuğunda konuşan tek yer.
//
// NİYE (30.12.2026): Supabase düştüğünde ekranlar HATASIZ boş açılıyordu. Kullanıcı
// "veriler silinmiş" sanıyordu; kota aşımında ise giriş ekranı "şifre hatalı" diyordu.
// Arıza arıza gibi görünmüyordu. Bu şerit o boşluğu kapatır: veri gelmiyorsa SEBEBİNİ
// söyler ve "veri silinmedi" der.
//
// NEREDE: panel düzeninin en üstünde, içeriğin ÜSTÜNDE değil ÖNÜNDE — yani sayfayı
// aşağı iter, bir şeyin üzerini örtmez. Kapatılabilir; kapatılınca sorun TÜRÜ değişene
// kadar bir daha açılmaz (aynı arıza için her sorguda geri gelmesin).
import { useState, useSyncExternalStore } from "react";
import { AlertTriangle, X } from "lucide-react";
import {
  sistemDurumu, sistemDurumunuDinle, sistemMesaji,
} from "@/lib/supabase/sistem-durumu";

export default function SistemUyarisi() {
  // useSyncExternalStore — useEffect+useState DEĞİL. Sebep: şerit düzene sonradan
  // bağlanıyor ve bileşen açılmadan ÖNCE düşmüş bir hata olabilir; effect'le kurulan
  // dinleyici o ilk durumu kaçırır, elle okumak da "effect içinde setState" demektir.
  // Bu kanca dış depoyu ilk render'da okur, sonrasını abonelikle izler.
  const sorun = useSyncExternalStore(sistemDurumunuDinle, sistemDurumu, () => null);
  const [kapatilan, setKapatilan] = useState<string | null>(null);

  if (!sorun) return null;
  if (kapatilan === sorun.tur) return null;

  const { baslik, ayrinti } = sistemMesaji(sorun);
  const kota = sorun.tur === "kota";

  return (
    <div
      role="alert"
      className={`flex items-start gap-2 px-3 py-2 text-sm border-b ${
        kota ? "bg-red-50 border-red-200 text-red-800" : "bg-amber-50 border-amber-200 text-amber-900"
      }`}
    >
      <AlertTriangle size={16} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">
        <span className="font-semibold">{baslik}</span>{" "}
        <span className="opacity-90">{ayrinti}</span>
      </div>
      <button
        type="button"
        onClick={() => setKapatilan(sorun.tur)}
        title="Uyarıyı kapat"
        className="shrink-0 rounded p-1 hover:bg-black/5"
      >
        <X size={15} />
      </button>
    </div>
  );
}
