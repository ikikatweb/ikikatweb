// SAYAÇ HÜCRESİ — Arvento ile yürütülen göstergeyi gösterir, tıklayınca SAYAÇTAN OKUNAN değer girilir.
//
// NEDEN ELLE GİRİŞ: Arvento eksik sayıyor. 60 AJ 465'te taban 23.05.2026 bakımındaki 501.130 km,
// Arvento 165 günde 10.945 km eklemiş → 512.075 km; sayaçta 513.110 km vardı. Yarım yılda 1.035 km
// sapma, bakım eşiğini geç haber verdiriyor. Girilen değer O ANIN okuması olarak saklanır
// (araclar.son_okuma_deger + son_okuma_tarihi + son_okuma_ad); tahmin tabanı o ana taşınır,
// Arvento AYNI GÜNÜN KALANINDAN itibaren eklemeye başlar (lib/arac/tahmini-gosterge).
//
// YAZANI VERİTABANI DAMGALAR: son_okuma_by/son_okuma_ad'ı tetikleyici auth.uid()'den
// dolduruyor (sql/arac_gosterge_okumasi.sql). İstemciden ad göndermiyoruz — gönderilen ad
// kullanıcının kim olduğunu değil, tarayıcının ne yazdığını kanıtlardı.
//
// NEDEN ORTAK BİLEŞEN: aynı sayaç iki ekranda görünüyor (Sigorta & Muayene, Araç Bakım Listesi).
// Yazma kuralı tek yerde: guncel_gosterge ile son_okuma_deger/tarihi HER ZAMAN birlikte yazılır.
// Ayrı yazılsaydı tarihsiz bir kart değeri tahmini yanlış tabana oturtur.
"use client";

import { useState } from "react";
import { SatelliteDish } from "lucide-react";
import toast from "react-hot-toast";
import { updateArac } from "@/lib/supabase/queries/araclar";
import type { TahminiGosterge } from "@/lib/arac/tahmini-gosterge";

const KAYNAK_METNI = {
  elle: "sayaçtan okunan",
  yakit: "yakıt kaydında girilen",
  bakim: "bakım kaydında girilen",
  puantaj: "araç puantajında girilen",
} as const;

export function formatGosterge(n: number | null | undefined): string {
  if (n == null) return "—";
  return n.toLocaleString("tr-TR", { maximumFractionDigits: 1 });
}

function formatTarih(d: string | null | undefined): string {
  if (!d) return "—";
  const dt = new Date(d.slice(0, 10) + "T00:00:00");
  return `${String(dt.getDate()).padStart(2, "0")}.${String(dt.getMonth() + 1).padStart(2, "0")}.${dt.getFullYear()}`;
}

/** ISO an → "28.11.2026 14:05" (Türkiye saati). Okuma artık güne değil ANA bağlı. */
function formatAn(iso: string | null | undefined): string {
  if (!iso) return "—";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "—";
  return dt.toLocaleString("tr-TR", {
    timeZone: "Europe/Istanbul",
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

/** Sayaca en son ELLE yazılan değer + yazıldığı an + yazan (araclar.son_okuma_*). */
export type SonOkuma = {
  deger: number | null;
  /** ISO an (UTC saklanır, ekranda Türkiye saatine çevrilir). */
  tarih: string | null;
  ad: string | null;
};

type Props = {
  aracId: string;
  sayacTipi: "km" | "saat" | null;
  /** Araç kartındaki değer (tahmin üretilemediğinde gösterilen). */
  guncelGosterge: number | null;
  /** Varsa tahmin — gösterilecek değer bu olur. */
  tahmin?: TahminiGosterge | null;
  /** ARVENTO CANLI SAYACI (araclar.arvento_gosterge). guncelGosterge ile AYNIYSA ekrandaki
   *  sayı doğrudan cihazdan geliyor demektir ve rozet çıkar — tahmin üretilmese bile.
   *  NİYE GEREKLİ: rozet yalnız tahmine bağlıydı. Kalibre edilmiş araçta gösterge her
   *  dakika cihaz sayacından yazılıyor (scripts/arvento-anlik-sync.mjs), bu yüzden tahmin
   *  hiç üretilmiyor ve rozet de çıkmıyordu. Yan yana duran 34-00-11-6911 (kalibresiz →
   *  rozetli) ile 60 BP 933 (kalibreli → rozetsiz) aynı kaynaktan besleniyordu; kullanıcı
   *  933'ün sayısını elle yazılmış sanıyordu. */
  arventoGosterge?: number | null;
  /** Sayaca en son elle yazılan değer. Tahmin ÜRETİLMEYEN araçta tek bilgi kaynağı bu:
   *  ekrandaki sayı aylardır kıpırdamamış olabilir, kullanıcı kime soracağını bilmeli. */
  sonOkuma?: SonOkuma | null;
  duzenlenebilir: boolean;
  /** Kayıttan sonra listeyi tazelemek için: yeni değer ve damgalanan okuma üst bileşene verilir. */
  onKaydedildi?: (aracId: string, deger: number, okuma: SonOkuma) => void;
};

export function GostergeHucresi({
  aracId, sayacTipi, guncelGosterge, tahmin, arventoGosterge, sonOkuma, duzenlenebilir, onKaydedildi,
}: Props) {
  const [duzenle, setDuzenle] = useState(false);
  const [kaydediyor, setKaydediyor] = useState(false);
  const birim = sayacTipi === "saat" ? "sa" : "km";
  const deger = tahmin ? tahmin.tahmini : guncelGosterge;
  // Tahmin yok ama kart değeri cihaz sayacının ta kendisi → yine Arvento verisi.
  const arventoCanli = !tahmin && arventoGosterge != null && guncelGosterge != null
    && Number(arventoGosterge) === Number(guncelGosterge);
  const arventolu = !!tahmin || arventoCanli;

  async function kaydet(metin: string) {
    const temiz = metin.replace(/[.\s]/g, "").replace(",", ".");
    if (!temiz) { setDuzenle(false); return; }
    const sayi = Number(temiz);
    if (!isFinite(sayi) || sayi <= 0) {
      toast.error("Geçerli bir sayaç değeri girin.");
      return;
    }
    const yeni = Math.round(sayi);
    setKaydediyor(true);
    try {
      // SESSİZ YAZMA YOK: updateArac şema kayması olursa bilinmeyen kolonu çıkarıp tekrar
      // deniyor; okuma tarihi yazılmazsa tahmin yanlış tabana oturur. Dönen satır kontrol edilir.
      const sonuc = await updateArac(aracId, {
        guncel_gosterge: yeni,
        son_okuma_deger: yeni,
        son_okuma_tarihi: new Date().toISOString(),
      });
      // Yazanı tetikleyici damgalıyor (sql/arac_gosterge_okumasi.sql); dönen satırdan okunur,
      // böylece ipucu sayfa yenilenmeden "kim yazdı"yı gösterebilir.
      const kayitli = sonuc as unknown as {
        son_okuma_deger?: number | null; son_okuma_tarihi?: string | null; son_okuma_ad?: string | null;
      };
      if (kayitli.son_okuma_deger == null || !kayitli.son_okuma_tarihi) {
        toast.error(
          `${formatGosterge(yeni)} ${birim} karta yazıldı ama OKUMA TARİHİ saklanamadı — `
          + "tahmin bu değerden devam etmeyecek. sql: araclar.son_okuma_deger/son_okuma_tarihi",
          { duration: 12000 },
        );
      } else {
        toast.success(
          `${formatGosterge(yeni)} ${birim} kaydedildi (${formatAn(new Date().toISOString())} okuması). `
          + "Arvento bu andan itibaren bu değerin üstüne ekleyecek.",
        );
      }
      setDuzenle(false);
      onKaydedildi?.(aracId, yeni, {
        deger: kayitli.son_okuma_deger ?? yeni,
        tarih: kayitli.son_okuma_tarihi ?? new Date().toISOString(),
        ad: kayitli.son_okuma_ad ?? null,
      });
    } catch (e) {
      toast.error(`Sayaç kaydedilemedi: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setKaydediyor(false);
    }
  }

  if (duzenle) {
    return (
      <input
        type="text" inputMode="numeric" autoFocus disabled={kaydediyor}
        defaultValue={deger != null ? String(deger) : ""}
        placeholder={`Sayaçtaki ${birim}`}
        title="Sayaçtaki değeri yazıp Enter'a basın. Esc: vazgeç."
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); void kaydet((e.target as HTMLInputElement).value); }
          if (e.key === "Escape") { e.preventDefault(); setDuzenle(false); }
        }}
        // BLUR = İPTAL, kayıt YOK. Yanlışlıkla hücreye tıklayıp başka yere tıklandığında
        // ekrandaki TAHMİN gerçek okuma gibi yazılırdı ("~512.075" bir anda kesinleşirdi).
        // Aynı tablodaki tarih hücreleri de böyle çalışıyor: Enter kaydeder, Esc/boşluk iptal.
        onBlur={() => { if (!kaydediyor) setDuzenle(false); }}
        className="h-7 w-full rounded border px-1 text-right text-xs tabular-nums"
      />
    );
  }

  // İPUCU — fareyle beklerken şu üç şey görünür:
  //   1) sayaca EN SON ELLE kim, ne zaman, kaç yazdı  (tahmin olsun olmasın HER hücrede)
  //   2) tahmin varsa tabanı ve Arvento'dan eklenen
  //   3) okuma gününün kalanı ölçülemediyse bunun söylenmesi
  //
  // (1) NEDEN HER HÜCREDE: Tahmin üretilmeyen araçta ekrandaki sayı aylardır kıpırdamamış
  // olabiliyor ve ipucunda yalnız "tıklayın" yazıyordu. Rakamın ne kadar eski olduğunu ve
  // kime sorulacağını kullanıcı hiçbir yerden göremiyordu — 60 ACN 701'de sayı 68 gün
  // boyunca 138.892'de donmuştu, kimse fark etmedi.
  // Tarih noktalar arasinda kalinca neyin tarihi oldugu okunmuyordu (okuma gunu mu,
  // yazilma ani mi?). Acikca yazilir: sayaca BAKILIP degerin yazildigi andir.
  const okumaSatiri = sonOkuma?.tarih
    ? `Sayaca en son elle yazılan: ${formatGosterge(sonOkuma.deger)} ${birim}`
      + ` — ${formatAn(sonOkuma.tarih)} tarihinde yazıldı`
      + `${sonOkuma.ad ? `, yazan: ${sonOkuma.ad}` : ", yazan kayıtlı değil"}.`
    : "Sayaca bugüne kadar elle hiç değer yazılmamış.";

  const tabanAni = tahmin
    ? tahmin.tabanSaat ? `${formatTarih(tahmin.tabanTarih)} ${tahmin.tabanSaat}` : formatTarih(tahmin.tabanTarih)
    : "";
  const gunNotu = tahmin
    ? tahmin.okumaGunu === "yok"
      ? " Okuma gününe ait Arvento kaydı bulunamadı, o gün hesaba KATILMADI."
      : tahmin.okumaGunu === "oranli"
        ? " Okuma günü, kontak penceresine göre oranlanarak eklendi."
        : ""
    : "";
  // Taban zaten elle okumaysa (1) ile aynı şeyi iki kez yazmayalım.
  const tabanSatiri = tahmin
    ? tahmin.tabanKaynak === "elle" && okumaSatiri
      ? `Üzerine Arvento'dan ${formatGosterge(tahmin.eklenen)} ${birim} eklendi (${tahmin.gun} tam gün).`
      : `Taban: ${tabanAni} ${KAYNAK_METNI[tahmin.tabanKaynak]} ${formatGosterge(tahmin.taban)} ${birim}`
        + `, üzerine Arvento'dan ${formatGosterge(tahmin.eklenen)} ${birim} (${tahmin.gun} tam gün).`
    : "";

  const ipucu = [
    tahmin ? "Arvento ile yürütülüyor." : "",
    arventoCanli ? "Arvento cihaz sayacından otomatik yürüyor — elle girilmedi." : "",
    okumaSatiri,
    tabanSatiri + gunNotu,
    duzenlenebilir ? "Sayaçtaki değeri yazmak için tıklayın." : "",
  ].filter((p) => p.trim()).join(" ");

  const icerik = deger == null ? (
    <span className="text-gray-400">{duzenlenebilir ? "gir" : "—"}</span>
  ) : arventolu ? (
    // ARVENTO ROZETİ: eskiden "~123.456 / tahmini" yazıyordu. Rakamın önündeki tilde,
    // sayıyı kopyalayıp hesap yapanın eline bozuk veri veriyordu; "tahmini" sözcüğü de
    // değerin nereden geldiğini söylemiyordu. Rozet kaynağı söyler, sayı sayı kalır.
    <span className="text-[#0F766E]">
      {formatGosterge(deger)} <span className="text-[#0F766E]/70">{birim}</span>
      <span className="mt-0.5 flex justify-end">
        <span className="inline-flex items-center gap-0.5 rounded-full border border-[#0F766E]/30 bg-[#0F766E]/10 px-1 py-px text-[8px] font-semibold leading-none text-[#0F766E]">
          <SatelliteDish className="h-2 w-2 shrink-0" aria-hidden />
          Arvento
        </span>
      </span>
    </span>
  ) : (
    <>{formatGosterge(deger)} <span className="text-gray-400">{birim}</span></>
  );

  if (!duzenlenebilir) {
    return <span className="tabular-nums" title={ipucu}>{icerik}</span>;
  }

  return (
    <button
      type="button" title={ipucu} onClick={() => setDuzenle(true)}
      className="w-full rounded px-1 py-0.5 text-right tabular-nums hover:ring-2 hover:ring-blue-300"
    >
      {icerik}
    </button>
  );
}
