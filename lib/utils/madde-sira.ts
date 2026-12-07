// MADDE SIRASI — kalıp maddeler + araya giren ek maddeler, numaralandırılmış.
//
// Ek madde artık yalnız sona değil ARAYA da girebiliyor (kullanıcı isteği:
// "madde 3 ile madde 4 arasına madde ekleyip eski madde 4'ü 5, 5'i 6 yapmalıyız").
// Numaralar burada tek yerden hesaplanıyor: belge, form rozetleri ve metin
// içindeki atıflar (ör. "Madde 5'deki kira bedeli") aynı sayıyı kullansın.
import type { SozlesmeEkMadde } from "@/lib/supabase/types";
import { sayiYaziyla } from "@/lib/utils/sayi-yazi";

/**
 * Ek maddenin gövdesi — şart listesi. Eski kayıtlar tek parça `metin`
 * tutuyordu; o da tek şart sayılıyor, yoksa kayıtlı metin sessizce kaybolurdu.
 */
export function ekSartlari(e: SozlesmeEkMadde | null | undefined): string[] {
  if (!e) return [];
  const liste = e.sartlar?.length ? e.sartlar : e.metin ? [e.metin] : [];
  return liste.map((x) => (x ?? "").trim()).filter(Boolean);
}

export type MaddeYeri =
  | { tip: "kalip"; kalipNo: number; no: number }
  | { tip: "ek"; ekIndex: number; no: number };

export type Dizim = {
  /** Belgeye basılacak sıra. */
  sira: MaddeYeri[];
  /** Toplam madde sayısı — "… N maddeden ibaret" cümlesi buradan. */
  toplam: number;
  /** kalipNo[k] = k numaralı kalıp maddenin BASILAN numarası. */
  kalipNo: number[];
  /** ekNo[i] = i'nci ek maddenin basılan numarası. */
  ekNo: number[];
};

/**
 * @param ekler         Ek maddeler (sonra = hangi kalıp maddeden sonra).
 * @param kalipSayisi   Kalıptaki madde sayısı (araç 9, taşeronluk 12).
 * @param sonKalipSabit Son kalıp madde HEP SONDA kalsın mı? Araç sözleşmesinde
 *                      evet: YÜRÜRLÜK maddesi sözleşmeyi kapatıyor ve kendi
 *                      içinde madde sayısını yazıyor; arkasına madde girerse
 *                      o cümle metnin ortasında kalırdı.
 */
export function maddeDizimi(
  ekler: SozlesmeEkMadde[] | null | undefined,
  kalipSayisi: number,
  sonKalipSabit = false,
): Dizim {
  const liste = (ekler ?? []).filter((e) => e);
  const sonEklenebilir = sonKalipSabit ? kalipSayisi - 1 : kalipSayisi;
  const sira: MaddeYeri[] = [];
  const kalipNo: number[] = [];
  const ekNo: number[] = [];
  let no = 0;

  const ekleriKoy = (hedef: number) => {
    liste.forEach((e, i) => {
      if (yerBelirle(e.sonra, sonEklenebilir) !== hedef) return;
      no += 1;
      sira.push({ tip: "ek", ekIndex: i, no });
      ekNo[i] = no;
    });
  };

  for (let k = 1; k <= kalipSayisi; k++) {
    no += 1;
    sira.push({ tip: "kalip", kalipNo: k, no });
    kalipNo[k] = no;
    if (k <= sonEklenebilir) ekleriKoy(k);
  }
  return { sira, toplam: no, kalipNo, ekNo };
}

/** Geçersiz/boş yer → en sona. Eski kayıtlarda `sonra` alanı yok. */
export function yerBelirle(sonra: number | null | undefined, sonEklenebilir: number): number {
  if (typeof sonra !== "number" || !Number.isFinite(sonra)) return sonEklenebilir;
  return Math.min(Math.max(Math.trunc(sonra), 1), sonEklenebilir);
}

/** 9 → "09" (belgede maddeler iki haneli yazılıyor). */
export function maddeNo(n: number): string {
  return String(n).padStart(2, "0");
}

const SESLILER = "aeıioöuü";

/**
 * Metin içindeki atıf: "Madde 5'deki", "Madde 6'daki".
 * Ek bir madde araya girince kira bedelinin maddesi kayıyor; atıf da kaymalı,
 * yoksa sözleşme var olmayan bir maddeye gönderme yapar.
 *
 * Ünlü uyumu sayının OKUNUŞUNA göre: beş → "deki", altı → "daki".
 * Ünsüz benzeşmesi (doğrusu "5'teki") KASITLI uygulanmıyor — örnek belgede
 * "Madde 5'deki" yazıyor, ev usulü yazım korunuyor.
 */
export function maddeAtfi(n: number): string {
  const yazi = sayiYaziyla(n);
  let sesli = "e";
  for (let i = yazi.length - 1; i >= 0; i--) {
    const c = yazi[i].toLocaleLowerCase("tr");
    if (SESLILER.includes(c)) { sesli = c; break; }
  }
  return "aıou".includes(sesli) ? `Madde ${n}'daki` : `Madde ${n}'deki`;
}
