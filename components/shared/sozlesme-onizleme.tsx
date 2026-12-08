// SÖZLEŞME ÖN İZLEME — A4, çıktıya birebir giden metin.
//
// Kalıp örnek belgeden alındı: "06 FIP 699 Sözleşme iş makinesi ve araç
// sözleşmesi.pdf" (KİRA SÖZLEŞMESİ, 9 madde). Sabit metinler orada ne yazıyorsa
// odur — "düzeltilmedi". Belgedeki ifade bozuklukları (ör. MADDE 07-b'de nokta
// olmaması) KASITLI korunuyor: ev usulü metin, imzalanmış örnekleriyle aynı kalsın.
//
// DEĞİŞENLER, kullanıcı isteğiyle:
//   · Kira bedeli MADDE 04'ten MADDE 05'e taşındı; MADDE 03'ün atfı da
//     "Madde 4'deki" yerine "Madde 5'deki" oldu.
//   · MADDE 03/04/05'teki "MAKİNE" kelimesi kiralananın cinsine göre yazılıyor:
//     Araç / İş Makinesi / Araç ve İş Makinesi.
"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { KiralamaTipi, SozlesmeEkMadde, SozlesmeKalemi, SozlesmeWithRelations } from "@/lib/supabase/types";
import { ekSartlari, maddeAtfi, maddeDizimi, maddeNo } from "@/lib/utils/madde-sira";
import { dosyaUrlHam } from "@/lib/utils/dosya-url";
import { unvanBicimle } from "@/lib/utils/unvan-bicim";

/**
 * KALIPTAKİ madde sayısı — YÜRÜRLÜK dâhil. Ek maddeler araya girdikçe basılan
 * numaralar kayar; toplam sayıyı maddeDizimi() hesaplıyor.
 */
export const ARAC_KALIP_SAYISI = 9;

/** Kalıp maddelerin kısa adları — formdaki "nereye eklensin" listesi için. */
export const ARAC_MADDE_ADLARI = [
  "Taraflar",
  "Sözleşmenin Konusu İş",
  "İşin Bedeli ve Ödeme Şekli",
  "Faturalandırma ve Ödeme",
  "Kiralanan ve Kira Bedeli",
  "Özel Şartlar",
  "Yetkili Mahkeme",
  "Sözleşmenin Feshi",
  "Yürürlük",
];

/**
 * TARAF ETİKETLERİ. Biz hangi taraftaysak A) şıkkında, yani belgenin en üstünde
 * duruyoruz; karşı taraf B) şıkkında. Fesih maddesindeki taraf adları da buna
 * göre yer değiştiriyor: o madde sözleşmeyi feshetme yetkisini SÖZLEŞMEYİ
 * HAZIRLAYAN tarafa veriyor, örnek belgede o taraf kiralayandı.
 */
export function rolEtiket(rol: "kiralayan" | "kiraya_veren"): { biz: string; karsi: string } {
  return rol === "kiraya_veren"
    ? { biz: "KİRAYA VEREN", karsi: "KİRALAYAN" }
    : { biz: "KİRALAYAN", karsi: "KİRAYA VEREN" };
}

/** Sözleşmedeki toplam madde sayısı (kalıp + ekler). */
export function maddeSayisi(ekler: SozlesmeEkMadde[] | null | undefined): number {
  return maddeDizimi(ekler, ARAC_KALIP_SAYISI, true).toplam;
}

const MM = 3.7795275591; // 1mm ≈ 3.78px (96dpi)

// A4 ve BASKI KENAR BOŞLUKLARI — app/globals.css'teki @page kuralıyla BİREBİR aynı
// olmak zorunda (üst 1.25cm, sağ 2.25cm, alt 2.5cm, sol 2.25cm). Baskıda
// .evrak-onizleme'nin kendi dolgusu sıfırlanıp yerine @page geçiyor; ekrandaki
// dolgu aynı değerlerde olmazsa satırlar farklı sarar ve ÖLÇÜLEN SAYFA SAYISI
// ÇIKTIDAKİNDEN FARKLI OLUR — MADDE 09 yanlış sayı yazardı.
const UST_MM = 12.5, ALT_MM = 25, YAN_MM = 22.5;
/** Bir sayfaya sığan içerik yüksekliği (A4 297mm − üst − alt). */
const SAYFA_ICERIK_PX = (297 - UST_MM - ALT_MM) * MM;

/**
 * 120000 → "120.000" (binlik nokta). KURUŞ BASILMAZ: kira bedeli tam sayıdır.
 * Boşsa null — belgeye "—" yazdırmıyoruz, satır eksik kalsın.
 */
function tutarYaz(n: number | null | undefined): string | null {
  if (n === null || n === undefined || !Number.isFinite(n)) return null;
  return Math.trunc(n).toLocaleString("tr-TR", { maximumFractionDigits: 0 });
}

/** "2026-06-16" → "16/06/2026" (belgedeki biçim eğik çizgili). */
function tarihEgik(t: string | null | undefined): string {
  if (!t) return "";
  const [y, a, g] = t.slice(0, 10).split("-");
  return y && a && g ? `${g}/${a}/${y}` : "";
}

/**
 * Vergi dairesi BÜYÜK HARF basılır (kullanıcı isteği). Türkçe yerele göre:
 * düz toUpperCase() "izmir"i "IZMIR" yapar, doğrusu "İZMİR".
 * Kayıt da büyük harfle tutuluyor; bu, elle girilmiş eski kayıtlar için ağ.
 */
export function vdBuyuk(v: string | null | undefined): string {
  return (v ?? "").toLocaleUpperCase("tr");
}

/** Oran: 20 → "%20". Küsurat varsa korunur. */
function oran(n: number | null | undefined): string | null {
  if (n === null || n === undefined || !Number.isFinite(n)) return null;
  return `%${n.toLocaleString("tr-TR", { maximumFractionDigits: 2 })}`;
}

/** Tek bir kalemin cinsi — form düğmelerinde ve başlık türetmede kullanılır. */
export const KALEM_ADI: Record<KiralamaTipi, string> = {
  arac: "Araç",
  is_makinesi: "İş Makinesi",
};

/**
 * MADDE 02 konusu ve MADDE 05 başlığı KALEMLERİN TİPLERİNDEN türetilir.
 * Aynı sözleşmeyle hem araç hem iş makinesi kiralanabiliyor; o zaman ikisi de yazılır.
 * Hiç kalem yoksa "Araç"a düşülüyor (boş belge basılmasın diye değil — başlık
 * cümlesi eksik kalmasın diye; kalem yoksa MADDE 05 listesi zaten boş görünür).
 */
export function kiralamaSozu(kalemler: SozlesmeKalemi[] | null | undefined): {
  ad: string; adBuyuk: string; adBelirtme: string; konu: string; madde5: string;
} {
  const tipler = new Set((kalemler ?? []).map((k) => k.tip));
  const arac = tipler.has("arac");
  const isMak = tipler.has("is_makinesi");
  const ad = arac && isMak ? "Araç ve İş Makinesi"
    : isMak ? "İş Makinesi"
    : "Araç";
  const adBuyuk = ad.toLocaleUpperCase("tr");
  return {
    ad,
    adBuyuk,
    // Belirtme hâli (MADDE 01'deki tanım cümlesi için): "aracı" / "iş makinesini"
    adBelirtme: arac && isMak ? "araç ve iş makinesini" : isMak ? "iş makinesini" : "aracı",
    konu: `${ad} Kiralama`,
    madde5: `KİRALANACAK ${adBuyuk} PLAKASI VE KİRA BEDELİ`,
  };
}

const BASLIK: React.CSSProperties = { fontSize: "11pt", fontWeight: "bold", margin: "0 0 0.35cm 0" };

/** 0 → "a", 1 → "b" … 26'dan sonra "aa", "ab" (şart listesi o kadar uzamaz). */
function bentHarfi(i: number): string {
  const h = "abcdefghijklmnopqrstuvwxyz";
  return i < h.length ? h[i] : h[Math.floor(i / h.length) - 1] + h[i % h.length];
}

/** "KİRAYA VEREN" → "Kiraya Veren" — cümle içinde kullanmak için. */
function rolYazi(x: string): string {
  return x.split(" ").map((k) => k.slice(0, 1) + k.slice(1).toLocaleLowerCase("tr")).join(" ");
}

/**
 * MADDE GÖVDESİ — bent bent, "a) …", "b) …" diye.
 *
 * MADDE 01 DIŞINDA bütün maddeler bunu kullanıyor (kullanıcı isteği): eskiden
 * MADDE 05 "1) 2)" diye numaralı, 02/03/04/08/09 ise imsiz düz paragraftı.
 * Tek bentli maddede de harf basılıyor, belgenin her yerinde aynı görünsün.
 */
function Bentler({ parcalar }: { parcalar: React.ReactNode[] }) {
  if (parcalar.length === 0) return null;
  return (
    <div style={{ margin: "0 0 0.5cm 0", paddingLeft: "0.8cm" }}>
      {parcalar.map((x, i) => (
        <p key={i} style={{
          fontSize: "11pt", lineHeight: 1.5, textAlign: "justify",
          margin: "0 0 0.2cm 0", paddingLeft: "0.75cm", textIndent: "-0.75cm",
          whiteSpace: "pre-wrap",
        }}>{`${bentHarfi(i)}) `}{x}</p>
      ))}
    </div>
  );
}

export default function SozlesmeOnIzleme({ s, onSayfaSayisi }: {
  s: SozlesmeWithRelations;
  /** Ölçülen sayfa sayısı dışarıya bildirilir (form "2 sayfa" rozetini gösteriyor). */
  onSayfaSayisi?: (n: number) => void;
}) {
  // SAYFA SAYISI ÖLÇÜLÜYOR, elle girilmiyor: içerik yüksekliği / bir sayfanın
  // baskı alanı. İlk çizimde 1 varsayılıp ölçümle düzeltiliyor; sayı metnin
  // içinde olduğu için ölçüm ikinci kez çalışır ve orada durur (1 hane, satır
  // sayısını değiştirmez). Değişmedikçe state'e yazılmıyor — sonsuz döngü olmaz.
  const icerikRef = useRef<HTMLDivElement>(null);
  const [sayfa, setSayfa] = useState(1);

  useLayoutEffect(() => {
    const olc = () => {
      const h = icerikRef.current?.offsetHeight ?? 0;
      if (h <= 0) return; // henüz yerleşmemiş
      const n = Math.max(1, Math.ceil(h / SAYFA_ICERIK_PX));
      setSayfa((eski) => (eski === n ? eski : n));
    };
    olc();
    const ro = new ResizeObserver(olc);
    if (icerikRef.current) ro.observe(icerikRef.current);
    // Yazı tipleri geç yüklenirse yükseklik değişir; bir kez daha ölç.
    const t = setTimeout(olc, 250);
    return () => { clearTimeout(t); ro.disconnect(); };
    // Bağımlılık YOK, bilerek: gözlemci içerik yüksekliği değiştikçe zaten
    // tetikleniyor. Her render'da yeniden kurmak gereksiz iş olurdu.
  }, []);

  useEffect(() => { onSayfaSayisi?.(sayfa); }, [sayfa, onSayfaSayisi]);

  const firma = s.firma;
  const rol = rolEtiket(s.bizim_rol ?? "kiralayan");
  // Vergi dairesi artık FİRMA kaydında. Eski sözleşmelerde kendi sütununda
  // kalmış olabilir; o kayıtlar basılırken kendi değerini kullansın.
  const vd = vdBuyuk(firma?.vergi_dairesi || s.kiralayan_vergi_dairesi);
  const vkn = [firma?.vergi_no, vd].filter(Boolean).join(" - ");
  const kalemler = (s.kalemler ?? []).filter((k) => k.plaka?.trim() || k.cinsi?.trim() || k.kira !== null);
  // CİNS, satır boş olsa da seçilmiş tipten okunur: süzülmüş listeye bakınca
  // plakası henüz girilmemiş bir iş makinesi sözleşmesinde başlıklar "Araç"
  // diye çıkıyordu (MADDE 02 konusu doğru, 03/05 yanlış).
  const soz = kiralamaSozu(s.kalemler);
  const kdvF = oran(s.kdv_fatura);
  const kdvO = oran(s.kdv_odeme);
  // Parantez içi not YALNIZ iki oran da doluysa ve FARKLIYSA basılır. Aynıysa
  // "%20 kesilecek ama %20 ödenecek" diye saçma bir cümle çıkıyordu.
  // Kira bedelleri MADDE 05'e taşındığı için bu not artık kendi cümlesi.
  const kdvNot = kdvF && kdvO && s.kdv_fatura !== s.kdv_odeme
    ? `FATURADA KDV ${kdvF} OLARAK KESİLECEK AMA ${kdvO} OLARAK ÖDENECEKTİR.`
    : "";
  const sartlar = (s.ozel_sartlar ?? []).filter((x) => x?.trim());
  // KİRA BEDELİ BAŞLIĞI — 30 gün girilmişse "Aylık", başka bir sayı girilmişse
  // gün sayısıyla ("26 Günlük"). Eskiden hep "Aylık" basıyordu: 26 gün yazan
  // sözleşmede belge aynı anda hem aylık hem 26 günlük demiş oluyordu.
  const bedelBasligi = s.kira_gun === 30 ? "Aylık Kira Bedeli" : `${s.kira_gun} Günlük Kira Bedeli`;
  const teminat = tutarYaz(s.teminat_tutari);
  const avans = tutarYaz(s.avans_tutari);
  // MADDE 03/04'e elle eklenen serbest satırlar — boş satır belgeye girmez.
  const bedelSatirlari = (s.bedel_ek_satirlar ?? []).map((x) => (x ?? "").trim()).filter(Boolean);
  const faturaSatirlari = (s.fatura_ek_satirlar ?? []).map((x) => (x ?? "").trim()).filter(Boolean);
  // EK MADDELER — boş satır belgeye girmez (başlıksız/metinsiz madde numara kaydırırdı).
  const ekler = (s.ek_maddeler ?? []).filter((e) => e?.baslik?.trim() || ekSartlari(e).length);
  const karsiVd = [s.karsi_vkn, vdBuyuk(s.karsi_vergi_dairesi) || null].filter(Boolean).join(" - ");

  // MADDE SIRASI — ek maddeler ARAYA girebiliyor, numaralar ona göre kayıyor.
  // YÜRÜRLÜK hep sonda (sözleşmeyi kapatan madde, madde sayısını kendi yazıyor).
  const dizim = maddeDizimi(ekler, ARAC_KALIP_SAYISI, true);
  /** Kira bedellerinin bulunduğu madde — MADDE 03'ün atfı buna bakıyor. */
  const kiralananNo = dizim.kalipNo[5];

  // Kalıp maddeye eklenen NUMARASIZ paragraflar (kullanıcı isteğiyle MADDE 03-04
  // bölümünden giriliyor). Maddenin sonuna basılıyor, numara kaydırmıyor.
  // KALIP MADDELER — numara DIŞINDA her şey burada. Numara dizimden geliyor;
  // metin ile numarayı ayırmanın sebebi araya giren ek madde (eski 04 → 05).
  // `ek`: "MADDE NN" ile başlığın arasına giren kısım, örnek belgedeki gibi
  // (bazısında "- ", birinde boşluksuz "-", yürürlükte " - ").
  const kalip: {
    ek: string;
    stil?: React.CSSProperties;
    /** Yalnız MADDE 01 — kendi A)/B) şıkları var, harfli bentlere girmiyor. */
    govde?: React.ReactNode;
    /** Öteki maddeler: a) b) c) diye basılan bentler. */
    bentler?: React.ReactNode[];
  }[] = [
    {
      ek: "- TARAFLAR",
      govde: (
        <>
          {/* TERİM TANIMI — belgedeki "kiralayan" kelimesi 818 sayılı eski Borçlar
              Kanunu'nda KİRAYA VEREN anlamına geliyordu; TBK bu karışıklık yüzünden
              terimi "kiraya veren / kiracı" olarak değiştirdi. Biz yerleşik
              kullanımı koruyoruz, ama hangi tarafın kastedildiğini tek cümleyle
              belgenin başında tanımlıyoruz ki uyuşmazlıkta tartışma çıkmasın. */}
          <div style={{
            fontSize: "11pt", lineHeight: 1.5, textAlign: "justify",
            margin: "0 0 0.4cm 0", paddingLeft: "0.8cm",
          }}>
            {`Bu sözleşmede "kiralayan", sözleşme konusu ${soz.adBelirtme} kiralayan ve kullanan tarafı; "kiraya veren" ise ${soz.adBelirtme} kiraya veren tarafı ifade eder.`}
          </div>
          <div style={{ marginLeft: "1cm", marginBottom: "0.5cm" }}>
            <div style={{ ...BASLIK, marginBottom: "0.1cm" }}>{`A) ${rol.biz}`}</div>
            <div style={{ fontSize: "11pt", lineHeight: 1.45 }}>
              <div>Firma : {unvanBicimle(firma?.firma_adi)}</div>
              {vkn && <div>Vkn -Vd. : {vkn}</div>}
              {firma?.adres && <div>Adres : {firma.adres}</div>}
            </div>
          </div>
          <div style={{ marginLeft: "1cm", marginBottom: "0.6cm" }}>
            <div style={{ ...BASLIK, marginBottom: "0.1cm" }}>{`B) ${rol.karsi} :`}</div>
            <div style={{ fontSize: "11pt", lineHeight: 1.45 }}>
              <div>Firma : {unvanBicimle(s.karsi_unvan)}</div>
              {karsiVd && <div>Vkn -Vd. : {karsiVd}</div>}
              {s.karsi_adres && <div>Adres : {s.karsi_adres}</div>}
            </div>
          </div>
        </>
      ),
    },
    {
      ek: "-  SÖZLEŞMENİN KONUSU İŞ:",
      bentler: [
        s.konu || soz.konu,
        // SÜRE ve ÇALIŞMA YERİ: örnek belgede yoktu, kullanıcı isteğiyle eklendi.
        // Süre belirsiz — sözleşme fesihle biter (bkz. SÖZLEŞMENİN FESHİ maddesi).
        "Kiralama süresi belirli değildir; sözleşme, taraflardan birinin fesih bildirimine kadar yürürlükte kalır.",
        `${soz.ad}, Türkiye Cumhuriyeti sınırları içerisinde kiralayanın yürüttüğü işlere ait tüm şantiyelerde çalıştırılabilir.`,
      ],
    },
    {
      ek: "- İŞİN BEDELİ VE ÖDEME ŞEKLİ:",
      bentler: [
        `${maddeAtfi(kiralananNo)} ${soz.ad} kira bedeli, ${s.kira_gun} gün çalışmanın karşılığı olup KDV hariçtir.`,
        // GÜNLÜK BEDEL tanımı: özel şartlardaki "2 günden fazla çalışmazsa kesilir"
        // kuralı bu olmadan hesaplanamıyordu (belgede yalnız aylık bedel vardı).
        `Günlük kira bedeli, ${maddeAtfi(kiralananNo).toLocaleLowerCase("tr")} kira bedelinin ${s.kira_gun} güne bölünmesiyle bulunur.`,
        ...bedelSatirlari,
      ],
    },
    {
      ek: `-${soz.adBuyuk} ÇALIŞMASININ FATURALANDIRILMASI ve ÖDEMESİ`,
      bentler: [
        `${s.fatura_zamani} fatura kesilecek ve fatura tarihinden itibaren ${s.odeme_gun} gün içinde ödeme yapılacaktır.`,
        // KDV ORANI artık belgede yazılı: eskiden yalnız iki oran FARKLIYSA not
        // çıkıyordu, faturada uygulanacak oran hiçbir yerde geçmiyordu.
        kdvF ? `Kira bedeline ${kdvF} oranında KDV eklenir.` : null,
        kdvNot || null,
        "Ödemenin gecikmesi hâlinde Türk Ticaret Kanunu'nun ticari işlerde temerrüt faizine ilişkin hükümleri uygulanır.",
        teminat
          ? `Kiraya veren, sözleşmenin imzalanmasıyla birlikte kiralayana ${teminat} TL tutarında teminat verecektir. Teminat, sözleşmenin sona ermesi ve tarafların borçlarının tasfiyesinden sonra iade edilir.`
          : null,
        avans
          ? `Kiralayan, kiraya verene ${avans} TL avans ödeyecek; bu tutar hakedişlerden mahsup edilecektir.`
          : null,
        "Bu sözleşmeden doğacak damga vergisi ve benzeri yükümlülükler kiralayana aittir.",
        ...faturaSatirlari,
      ].filter(Boolean),
    },
    {
      ek: `- ${soz.madde5} :`,
      stil: { marginBottom: kalemler.length ? "0.2cm" : undefined },
      bentler: kalemler.map((k) => {
        const tutar = tutarYaz(k.kira);
        return `${k.plaka ?? ""}${k.cinsi ? ` (${k.cinsi})` : ""}`
          + (tutar ? ` — ${bedelBasligi}: ${tutar} TL + KDV` : "");
      }),
    },
    {
      ek: "- ÖZEL ŞARTLAR:",
      stil: { marginTop: "0.45cm" },
      bentler: sartlar,
    },
    {
      ek: "- YETKİLİ MAHKEME VE MERCİLER İLE GEÇERLİ TEBLİGAT ADRESLERİ :",
      bentler: [
        // TACİR KAYDI: HMK m.17 yetki sözleşmesini yalnız tacirler ve kamu tüzel
        // kişileri arasında geçerli sayıyor. Kayıtsız yazılırsa karşı taraf tacir
        // olmadığında madde tümden geçersiz kalıyordu; bu hâlde genel yetki işler.
        `Taraflardan her ikisinin de tacir olması hâlinde, bu sözleşmeden doğan uyuşmazlıklarda ${s.yetkili_il ?? ""} Mahkemeleri ve İcra Daireleri yetkilidir; aksi hâlde kanunun genel yetki kuralları uygulanır.`,
        "Tarafların bu sözleşmede yazılı adresleri, geçerli tebligat adresleridir. Adres değişikliği karşı tarafa yazılı olarak bildirilmedikçe bu adreslere yapılan tebligat geçerli sayılır.",
      ],
    },
    {
      ek: "- SÖZLEŞMENİN FESHİ :",
      stil: { marginBottom: "0.1cm" },
      // FESİH YETKİSİ HEP BİZDE: hangi tarafta olursak olalım rol adları yer değiştirir.
      //
      // a) Aykırılık HAKLI SEBEP sayılıyor — haklı fesihte ihtar/süre aranmaz, madde
      //    bu yüzden ayakta kalır. Eski metin gerekçesiz, sebepsiz fesih yetkisi
      //    veriyordu; hâkim önünde "keyfî fesih" diye düşebilirdi.
      // b) Taşınır (araç/iş makinesi) kirasında Türk Borçlar Kanunu belirsiz süreli
      //    sözleşmeyi her iki tarafa üç gün önceden bildirimle feshetme hakkı veriyor.
      //    Bu hak sözleşmeyle kaldırılamıyor; yazmamak onu yok etmiyor, yalnız belgeyi
      //    gerçek dışı gösteriyordu. Yazınca biz de aynı çıkışı kullanabiliyoruz.
      // c) Örnek belgedeki "hiçbir hak iddia edemez" ifadesi hakkın TAMAMINDAN peşinen
      //    feragat anlamına geldiği için mahkemede ayakta kalmayabilirdi; hak kaybı
      //    çalışılmayan günlerle sınırlandı. KASIT/AĞIR KUSUR kaydı da şart: önceden
      //    yapılan ağır kusur sorumsuzluğu anlaşması kanunen kesin hükümsüz, kayıt
      //    olmasaydı hâkim maddenin tamamını sakat sayabilirdi.
      bentler: [
        `${rolYazi(rol.karsi)} tarafının bu sözleşmedeki yükümlülüklerine aykırı davranması haklı fesih sebebidir. Bu hâlde ${rolYazi(rol.biz)}, ihtar çekmeye ve süre vermeye gerek olmaksızın sözleşmeyi tek taraflı olarak derhal feshetmeye yetkilidir. Fesih bildirimi, bu sözleşmede yazılı adrese ulaştığı anda sonuçlarını doğurur.`,
        "Haklı sebep bulunmasa dahi taraflar, Türk Borçlar Kanunu'nun taşınır kiralarına ilişkin hükümleri uyarınca üç gün önceden yapacakları yazılı bildirimle sözleşmeyi her zaman feshedebilir.",
        `${rolYazi(rol.karsi)}, haklı sebeple yapılan fesih nedeniyle, fesih tarihine kadar fiilen çalışılan günlerin kira bedeli dışında tazminat, kâr kaybı, ceza ve benzeri adlar altında hiçbir talepte bulunamaz. Bu hüküm, ${rolYazi(rol.biz)} tarafının uğradığı zararları talep hakkını ve tarafların kasıt veya ağır kusurundan doğan sorumluluğunu ortadan kaldırmaz.`,
      ],
    },
    {
      ek: " - YÜRÜRLÜK :",
      bentler: [
        `Bu sözleşme ${sayfa} sayfa ve ${dizim.toplam} maddeden ibaret olup iki örnek olarak ${tarihEgik(s.sozlesme_tarihi)} tarihinde taraflarca karşılıklı imzalanmıştır.`,
      ],
    },
  ];

  return (
    <div className="evrak-onizleme evrak-sozlesme bg-white mx-auto" style={{
      fontFamily: "Arial, Helvetica, sans-serif", width: "210mm", minHeight: "297mm",
      paddingTop: `${UST_MM}mm`, paddingBottom: `${ALT_MM}mm`,
      paddingLeft: `${YAN_MM}mm`, paddingRight: `${YAN_MM}mm`,
      boxSizing: "border-box", color: "#000",
    }}>
      {/* Ölçülen kutu: dolgusuz, yalnız içerik. Sayfa sayısı buradan çıkıyor. */}
      <div ref={icerikRef}>
        {/* ANTET — firmaya göre. Ham geçitten geçiyor: iPhone'da evrak PDF'i
            html2canvas ile üretiliyor, 302'yle gelen görsel tuvali kirletiyor
            (bkz. lib/utils/dosya-url → dosyaUrlHam). Anteti olmayan firmada
            (şahsi firmalar) hiçbir şey basılmıyor. */}
        {firma?.antet_url && (
          <div style={{ marginBottom: "0.5cm" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={dosyaUrlHam(firma.antet_url)} alt="Antet"
              style={{ width: "100%", height: "auto" }} loading="eager" decoding="sync" />
          </div>
        )}
        <div style={{ textAlign: "center", fontSize: "12pt", fontWeight: "bold", textDecoration: "underline", marginBottom: "0.8cm" }}>
          KİRA SÖZLEŞMESİ
        </div>

        {/* MADDELER — kalıp maddeler ve aralarına giren ek maddeler, tek sırada.
            Numara dizimden geliyor: 3 ile 4 arasına madde eklenirse eski 04 → 05,
            05 → 06 … ve MADDE 03'ün kira bedeline atfı da o numaraya kayar. */}
        {dizim.sira.map((y) => {
          if (y.tip === "kalip") {
            const m = kalip[y.kalipNo - 1];
            return (
              <div key={`k${y.kalipNo}`}>
                <div style={{ ...BASLIK, ...(m.stil ?? {}) }}>{`MADDE ${maddeNo(y.no)}${m.ek}`}</div>
                {m.govde ?? <Bentler parcalar={m.bentler ?? []} />}
              </div>
            );
          }
          const e = ekler[y.ekIndex];
          return (
            <div key={`e${y.ekIndex}`}>
              {/* Başlık girilmezse yalnız "MADDE 09- :" basılır, uydurma başlık yazılmaz. */}
              <div style={BASLIK}>
                {`MADDE ${maddeNo(y.no)}- ${(e.baslik ?? "").trim().toLocaleUpperCase("tr")} :`}
              </div>
              <Bentler parcalar={ekSartlari(e)} />
            </div>
          );
        })}

        {/* İMZA — ıslak imza/kaşe için boş bırakılır (örnek belgede de öyle). */}
        <div style={{ display: "flex", justifyContent: "space-around", marginTop: "3cm", textAlign: "center", gap: "1cm" }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: "11pt", fontWeight: "bold", marginBottom: "0.4cm" }}>{rol.biz}</div>
            <div style={{ fontSize: "11pt", fontWeight: "bold", lineHeight: 1.45 }}>{unvanBicimle(firma?.firma_adi)}</div>
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: "11pt", fontWeight: "bold", marginBottom: "0.4cm" }}>{rol.karsi}</div>
            <div style={{ fontSize: "11pt", fontWeight: "bold", lineHeight: 1.45 }}>{unvanBicimle(s.karsi_unvan)}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
