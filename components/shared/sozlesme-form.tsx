// SÖZLEŞME FORMU — değişken bilgiler girilir, metin otomatik yazılır.
//
// Alanlar örnek belgeden çıkarıldı ("06 FIP 699 Sözleşme iş makinesi ve araç
// sözleşmesi.pdf"). Belgede DEĞİŞKEN olan ne varsa burada bir alan var; sabit
// maddelerin (07-b tebligat, 08 fesih) metni kalıpta duruyor, girilmiyor.
//
// ELLE GİRİLMEYENLER, bilerek:
//   · Sözleşme No   → "<firma kısa adı>-<sıra>", firma seçilince hesaplanır.
//   · Sayfa sayısı  → ön izleme ölçüyor, MADDE 09'a kendi yazıyor.
//   · VKN/V.D./adres→ seçilen firma kaydından gelir.
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createSozlesme, updateSozlesme, siradakiSira, sozlesmeNoYaz,
  getSozlesmeTaraflar, hataMetni,
} from "@/lib/supabase/queries/sozlesmeler";
import { getFirmalar, updateFirma } from "@/lib/supabase/queries/firmalar";
import type {
  Firma, SozlesmeEkMadde, SozlesmeKalemi, SozlesmeTaraf, SozlesmeTuru,
  SozlesmeWithRelations,
} from "@/lib/supabase/types";
import OnizlemeSayfa from "@/components/shared/onizleme-sayfa";
import SozlesmeOnIzleme, {
  ARAC_KALIP_SAYISI, ARAC_MADDE_ADLARI, KALEM_ADI, kiralamaSozu, rolEtiket, vdBuyuk,
} from "@/components/shared/sozlesme-onizleme";
import { ekSartlari, maddeDizimi, maddeNo, yerBelirle } from "@/lib/utils/madde-sira";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  ARAC_ZORUNLU, Alan, Bolum, Eksik, EksikBilgiDialog, FirmaEkleDialog, SonKontrolUyarisi,
  TarafEkleDialog,
  eksikAlanlar, selectClass,
} from "@/components/shared/sozlesme-taraf-dialoglar";
import { ALT_SERIT_DOLGU_KAPAT } from "@/lib/utils/form-alt-serit";
import { yerelBugun } from "@/lib/utils/tarih";
import { Plus, Trash2, ChevronUp, ChevronDown, Pencil, Check, Eye, AlertTriangle } from "lucide-react";
import toast from "react-hot-toast";

/**
 * ŞOFÖR/OPERATÖRÜ SAĞLAYAN TARAFIN VARSAYILANI.
 *
 * Şoförü genelde aracın sahibi (kiraya veren) buluyor; hazır şartlar da ona
 * göre kuruluyor. Değişen sözleşmede kullanıcı şartların üstündeki listeden
 * kiralayanı seçiyor. Kayıtlı sözleşmeler kendi değeriyle açılır.
 */
const VARSAYILAN_SOFOR = "kiraya_veren" as const;

/**
 * MADDE 06 varsayılan maddeleri — örnek sözleşmeden birebir.
 * Varsayılan, kural değil: her sözleşmede değişiyor, kullanıcı siler/ekler/düzenler.
 */
/**
 * MADDE 06'nın HAZIR ŞARTLARI — örnek sözleşmeden geldi, sonra kullanıcı
 * isteğiyle düzeltildi/genişletildi.
 *
 * Metin KİRALANANIN CİNSİNE göre kuruluyor: araçta "Aracın … şoförü", iş
 * makinesinde "İş makinesinin … operatörü". Eskiden hepsinde "Araç" yazıyordu;
 * yalnız iş makinesi kiralanan sözleşmede "Aracın bakım onarımı…" çıkıyordu.
 *
 * Üçüncü kişilere kiralama yasağındaki izin BİZDE: hangi roldeysek o taraf
 * yazılıyor (sözleşme her iki rolde de bizi tutsun).
 */
export function varsayilanOzelSartlar(
  kalemler: SozlesmeKalemi[] | null | undefined,
  kiraGun: number,
  soforTaraf: "kiralayan" | "kiraya_veren",
): string[] {
  const tipler = new Set((kalemler ?? []).map((k) => k.tip));
  const arac = tipler.has("arac");
  const isMak = tipler.has("is_makinesi");
  // ad: "Aracın" (tamlayan) · adYalin: "Araç" · adYonelme: "araca" · kisi: şoför/operatör çekimleri
  const ad = arac && isMak ? "Araç ve iş makinesinin" : isMak ? "İş makinesinin" : "Aracın";
  const adYalin = arac && isMak ? "Araç ve iş makinesi" : isMak ? "İş makinesi" : "Araç";
  const adKucuk = adYalin.toLocaleLowerCase("tr");
  const adYonelme = arac && isMak ? "araç ve iş makinesine" : isMak ? "iş makinesine" : "araca";
  const kisiBelirtme = arac && isMak ? "şoförü/operatörü" : isMak ? "operatörü" : "şoförü";
  const kisiIlgi = arac && isMak ? "şoförün/operatörün" : isMak ? "operatörün" : "şoförün";
  const kisiBas = kisiIlgi.slice(0, 1).toLocaleUpperCase("tr") + kisiIlgi.slice(1);
  // ŞOFÖRÜ SAĞLAYAN TARAF: maaş, sigorta, konaklama, kusur ve araca verilen zarar
  // hep bu tarafa yazılıyor. Eski metin şoförü kiralayanın bulduğunu söylüyor ama
  // kusuru kiraya verene yüklüyordu — kişiyi seçmeyen tarafa sorumluluk kalıyordu.
  const sofor = soforTaraf === "kiraya_veren" ? "kiraya veren" : "kiralayan";
  const sofore = soforTaraf === "kiraya_veren" ? "kiraya verene" : "kiralayana";
  // DÖNEM: kesinti ve izin cümleleri kira gününü izler — 30 gün "bir ay", 15 gün "15 gün".
  const gun = Number.isFinite(kiraGun) && kiraGun > 0 ? Math.trunc(kiraGun) : 30;
  const donemIc = gun === 30 ? "bir ay" : `${gun} gün`;
  const donemDe = gun === 30 ? "ayda" : `${gun} günde`;
  return [
    `${ad} bakım, onarım ve diğer tüm masrafları kiraya verene aittir.`,
    `${ad} ${kisiBelirtme} ${sofor} tarafından bulunacak ve maaşını da ${sofor} ödeyecektir. ${kisiBas} sigortasını ${sofor} yaptıracaktır.`,
    `${ad} akaryakıt deposu dolu olarak teslim edilecektir. Depo dolu gelmemesi durumunda aradaki yakıt farkı kira bedelinden düşülecektir. ${ad} şantiyeye gidiş yakıtı kiralayana, iş bitimi dönüş yakıtı kiraya verene aittir.`,
    // KONAKLAMA: şoförü kim bulursa bulsun KİRALAYANA ait (kullanıcı kararı).
    // Kişi şantiyede konakladığı için barınmayı işin yürütüldüğü taraf sağlıyor.
    `${kisiBas} konaklama ve barınma ihtiyacını kiralayan karşılayacaktır.`,
    // ÇALIŞMA SEZONU: iş arazide yürüdüğü için takvime değil, arazinin durumuna
    // bağlı. Sezon, makine arazide çalışabilir hâle geldiğinde başlıyor; yağmurlar
    // başlayınca ya da arazi ürün ekimine girince bitiyor. Sözleşmenin süresi
    // belirsiz (bkz. MADDE 02) — bu yüzden sezonun bitmesi tek başına fesih
    // sayılmasın, ama bittiği günden sonrasına kira da işlemesin diye yazıldı;
    // yoksa bir alttaki "2 günü aşan günler" kuralı sezon dışına da uzanıyormuş
    // gibi okunabiliyordu.
    //
    // Metindeki üç kayıt bilinçli: (1) sezonun bittiğini kiralayan TEK BAŞINA
    // bildiriyor — bu şablon tekrar tekrar üretildiği için TBK m.20-25 (genel işlem
    // koşulu) tartışmasına açık; m.24 düzenleyene tek yanlı değiştirme yetkisi veren
    // kayıtları "yazılmamış saydığı" için bildirime 3 gün önel ve tutanak kondu
    // (taşınır kirasında olağan fesih öneli de TBK m.330'da 3 gün). Bildirim ŞEKLE
    // BAĞLI DEĞİL (sözlü de geçerli) — kullanıcı kararı: karşı tarafın KEP'i
    // olmayabiliyor, noter masrafı çıkmasın. "Yazılı olacak" diye geri çevirme;
    // ispatı 3 günlük önel ile tutanak taşıyor. (2) "Fesih
    // sayılmaz" ile "yeni sezonda yeniden mutabakat" birbiriyle çelişiyordu;
    // sözleşme ASKIDA kalıyor, yeni sezonda kendiliğinden işlerlik kazanıyor.
    // (3) İade için süre verildi; yoksa iade gecikirse kira işler mi tartışması çıkar.
    // NOT: madde her hâlde KİRALAYAN lehine — kiraya veren rolünde TBK m.324'ün
    // bize verdiği korumadan vazgeçiyoruz (yedek hüküm, aksi kararlaştırılabilir).
    `Çalışma sezonu, ${ad.toLocaleLowerCase("tr")} arazide çalışmaya elverişli hâle geldiği gün başlar; yağmurların başlaması, arazinin ürün ekimine girmesi veya arazinin benzer sebeplerle çalışmaya elverişsiz hâle gelmesiyle sona erer. Sezonun sona erdiği, kiralayan tarafından en az 3 gün önceden sözlü veya yazılı olarak kiraya verene iletilir; talep hâlinde arazinin durumu taraflarca tutanakla tespit edilir. Bildirilen tarihten sonraki günler için kira bedeli işlemez; kiralanan, bu tarihten itibaren 5 gün içinde teslim alındığı yere iade edilir. Sezon sonu nedeniyle çalışmaya ara verilmesi sözleşmenin feshi sayılmaz; sözleşme askıda kalır ve yeni sezonun başlamasıyla aynı şartlarla kendiliğinden işlerlik kazanır. Taraflar yalnız bu sebebe dayanarak birbirinden tazminat talep edemez.`,
    // KESİNTİ: 2 gün tolerans, aşan her gün düşülüyor. Eskiden yalnız "2 günden
    // fazla çalışmazsa kiradan düşülecektir" yazıyordu — ne kadar düşüleceği
    // belli değildi ve günlük bedel de tanımlı değildi (artık MADDE 03'te var).
    `${adYalin}, ${donemIc} içinde yağmur ve olumsuz hava koşulları, arıza, bakım-onarım, lastik patlaması, ${kisiIlgi} bulunmaması gibi sebeplerle çalışmazsa, çalışılmayan günlerin ilk 2 günü için kira bedeli tam ödenir; 2 günü aşan günler için kira bedeli ödenmez.`,
    `${adYalin} ${donemDe} 2 gün izinli sayılıp çalışmayacaktır. İzin günleri için kira bedelinden kesinti yapılmaz.`,
    `${ad} köprü, otoyol ve HGS/OGS geçiş ücretleri kiralayana aittir.`,
    `${ad} kullanımından doğan trafik cezaları kiralayan tarafından ödenir.`,
    // ÜÇÜNCÜ KİŞİ ZARARI: "iç ilişkide" kaydı şart. Karayolları Trafik Kanunu'nda
    // işleten üçüncü kişilere karşı kusursuz sorumludur ve KTK m.111 bu sorumluluğu
    // kaldıran/daraltan anlaşmaları geçersiz sayar — cümle zarar görene karşı değil,
    // yalnız taraflar arasında (rücu ilişkisinde) hüküm doğurur.
    `Taraflar arasındaki iç ilişkide, ${ad.toLocaleLowerCase("tr")} kullanımı sırasında üçüncü kişilere verilecek zararlar ile ${kisiIlgi} kusurundan doğan her türlü sorumluluk ${sofore} aittir.`,
    // OLAĞAN DIŞI ZARAR: KİRALAYAN öder (kullanıcı kararı). Şoförü kiraya veren
    // sağlıyorsa bir üstteki kusur maddesiyle çelişmesin diye kusur kaydı eklendi;
    // şoförü kiralayan buluyorsa zaten iki madde de aynı tarafı gösteriyor.
    `${adYalin} teslim alındığı durumda iade edilir. Olağan kullanımdan doğan yıpranma dışında, kiralama süresince ${adYonelme} verilen olağan dışı zararlar kiralayan tarafından ödenir.${soforTaraf === "kiraya_veren" ? ` Ancak ${kisiIlgi} kusurundan doğan zararlar için bir önceki hüküm uygulanır.` : ""}`,
    `Sözleşme konusu ${adKucuk} üçüncü kişilere kiralanamaz veya devredilemez.`,
  ];
}

/** "120.000" / "120000,5" → 120000 · boş → null. Okunamazsa null (tahmin edilmez). */
function sayi(v: string): number | null {
  const t = v.trim();
  if (!t) return null;
  const n = Number(t.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}
function sayiYaz(n: number | null | undefined): string {
  return n === null || n === undefined ? "" : String(n).replace(".", ",");
}

/**
 * Tutar alanlarının görünen hâli: 120000 → "120.000" (binlik nokta, belgedeki gibi).
 * KURUŞ YOK — kira bedeli tam sayıdır (kullanıcı: "rakam nettir").
 */
function binlikYaz(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "";
  return Math.trunc(n).toLocaleString("tr-TR", { maximumFractionDigits: 0 });
}

/**
 * Kira bedeli girişi — TAM SAYI (kullanıcı: "rakam nettir", kuruş yok).
 *
 * VİRGÜLDEN SONRASI ATILIR, rakam diye sayılmaz. Bu satır şart: önce "rakam
 * dışındaki her şeyi sil" denmişti ve "120.000,50" yazınca kuruş haneleri
 * tutara ekleniyordu — 12.000.050 TL. Tutarı yüz katına çıkaran, hiçbir uyarı
 * vermeyen bir hataydı.
 *
 * `sayi()` de kullanılmıyor: o virgülü ondalık ayracı sayıp 120000,5 kaydederdi.
 */
function tamTutar(ham: string): number | null {
  // Önce ilk virgül/ondalık işaretinde kes, sonra rakam dışını at.
  const tamKisim = ham.split(",")[0] ?? "";
  const rakamlar = tamKisim.replace(/[^0-9]/g, "");
  if (!rakamlar) return null;
  const n = Number(rakamlar);
  return Number.isSafeInteger(n) ? n : null;
}

/** "KİRAYA VEREN" → "Kiraya Veren" — belgede büyük, ekranda okunur. */
function bicimEtiket(x: string): string {
  return x.split(" ").map((k) => k.charAt(0) + k.slice(1).toLocaleLowerCase("tr")).join(" ");
}

type Props = {
  tur: SozlesmeTuru;
  /** YENİ kayıtta tür seçim penceresinde seçilen tarafımız. Düzenlemede kayıttan gelir. */
  bizimRol?: "kiralayan" | "kiraya_veren";
  sozlesme?: SozlesmeWithRelations;
  onIzleme?: boolean;
  onKaydedildi: () => void;
  onIptal: () => void;
  kullaniciId?: string | null;
  kullaniciAd?: string | null;
};

export default function SozlesmeForm({
  tur, bizimRol, sozlesme, onIzleme, onKaydedildi, onIptal, kullaniciId, kullaniciAd,
}: Props) {
  // Hangi taraftayız: biz HER ZAMAN A) şıkkındayız, etiketler buna göre değişir.
  const rol = sozlesme?.bizim_rol ?? bizimRol ?? "kiralayan";
  const rolAd = rolEtiket(rol);
  const [firmalar, setFirmalar] = useState<Firma[]>([]);
  const [taraflar, setTaraflar] = useState<SozlesmeTaraf[]>([]);
  const [loading, setLoading] = useState(false);
  // Yazarken belgenin hâli görünsün — kaydetmeden. Sözleşme uzun ve hemen hepsi
  // değişken; "kaydet, bak, düzelt" döngüsü her denemede bir kayıt bırakırdı.
  // "onay" = kaydetmeden önceki SON KONTROL ekranı: belge okunur, sonra kaydedilir.
  const [gorunum, setGorunum] = useState<"form" | "onizleme" | "onay">("form");
  const [onayTaraf, setOnayTaraf] = useState<SozlesmeTaraf | null>(null);
  const kokRef = useRef<HTMLDivElement>(null);
  /**
   * KATLANIR KARTLAR: başlıklar hep görünür, gövdeler ok ile açılır. Açık
   * başlayanlar sözleşmeyi kurmak için gereken üç kart — kiralayan, kiraya
   * veren ve kiralananın plaka/cins/bedel satırları. Kalanı kalıptan geldiği
   * için kapalı; gerekirse başlığındaki okla açılıyor.
   */
  const [acikKart, setAcikKart] = useState<Record<string, boolean>>({
    biz: true, karsi: true, kiralanan: true,
  });
  const kartAc = (anahtar: string) => setAcikKart((p) => ({ ...p, [anahtar]: true }));
  const kart = (anahtar: string) => ({
    katlanir: true,
    acik: !!acikKart[anahtar],
    degis: () => setAcikKart((p) => ({ ...p, [anahtar]: !p[anahtar] })),
  });
  /** Ön izlemenin ölçtüğü sayfa sayısı — MADDE 09'a o yazıyor, burada yalnız gösteriliyor. */
  const [olculenSayfa, setOlculenSayfa] = useState(1);

  const [tarih, setTarih] = useState(sozlesme?.sozlesme_tarihi ?? yerelBugun());
  const [firmaId, setFirmaId] = useState(sozlesme?.firma_id ?? "");
  const [tarafId, setTarafId] = useState(sozlesme?.taraf_id ?? "");
  const [kiraGun, setKiraGun] = useState(String(sozlesme?.kira_gun ?? 30));
  // Satır etiketi belgedekiyle aynı olsun: 30 gün "Aylık Kira", başka sayı
  // girilirse "26 Günlük Kira" (bkz. sozlesme-onizleme → bedelBasligi).
  const kiraBasligi = Number(kiraGun) === 30 ? "Aylık Kira" : `${Number(kiraGun) || 0} Günlük Kira`;
  // MADDE 03 ve 04'e kalıp cümlenin ALTINA eklenen serbest satırlar. Her sözleşmede
  // aynı şey yazılmıyor (peşinat, avans mahsubu, nakliye bedeli gibi) — kalıba
  // girmeyen bu cümleler buradan ekleniyor.
  const [bedelSatirlari, setBedelSatirlari] = useState<string[]>(sozlesme?.bedel_ek_satirlar ?? []);
  const [faturaZamani, setFaturaZamani] = useState(sozlesme?.fatura_zamani ?? "Her ayın sonunda");
  const [faturaSatirlari, setFaturaSatirlari] = useState<string[]>(sozlesme?.fatura_ek_satirlar ?? []);
  const [odemeGun, setOdemeGun] = useState(String(sozlesme?.odeme_gun ?? 45));
  const [kdvFatura, setKdvFatura] = useState(sayiYaz(sozlesme?.kdv_fatura ?? 20));
  const [kdvOdeme, setKdvOdeme] = useState(sayiYaz(sozlesme?.kdv_odeme));
  // SEÇİMLİK: boş bırakılırsa belgede o cümle hiç basılmaz.
  const [teminat, setTeminat] = useState(binlikYaz(sozlesme?.teminat_tutari));
  const [avans, setAvans] = useState(binlikYaz(sozlesme?.avans_tutari));
  // MADDE 05 satırları — birden fazla araç/iş makinesi, her birinin kendi kirası.
  const [kalemler, setKalemler] = useState<SozlesmeKalemi[]>(
    sozlesme?.kalemler?.length ? sozlesme.kalemler : [{ tip: "arac", plaka: null, cinsi: null, kira: null }],
  );
  // ŞOFÖRÜ/OPERATÖRÜ SAĞLAYAN TARAF — hazır şartların yarısı buna bağlı: maaş,
  // sigorta, konaklama, kusur sorumluluğu ve araca verilen zarar hep bu tarafa yazılır.
  // VARSAYILAN "kiraya veren": şoförü genelde aracın sahibi buluyor; aksi
  // durumda kullanıcı şartların üstündeki listeden değiştiriyor. (Kayıtlı
  // sözleşmelerde kendi değeri geliyor — kolon not null, eski kayıtlar etkilenmez.)
  const [soforTaraf, setSoforTaraf] = useState<"kiralayan" | "kiraya_veren">(
    sozlesme?.sofor_taraf ?? VARSAYILAN_SOFOR,
  );
  const [sartlar, setSartlar] = useState<string[]>(
    () => (sozlesme?.ozel_sartlar?.length
      ? sozlesme.ozel_sartlar
      : varsayilanOzelSartlar(sozlesme?.kalemler, Number(sozlesme?.kira_gun ?? 30), sozlesme?.sofor_taraf ?? VARSAYILAN_SOFOR)),
  );
  const [yetkiliIl, setYetkiliIl] = useState(sozlesme?.yetkili_il ?? "");
  /**
   * CİNS / KİRA GÜNÜ / ŞOFÖR TARAFI DEĞİŞİNCE hazır şartlar tazelenir: araçken
   * iş makinesi seçilirse "Aracın bakım onarımı…" yerine "İş makinesinin bakım
   * onarımı…", 30 gün yerine 15 yazılırsa "bir ay içinde" yerine "15 gün içinde" gelir.
   * ELLE DEĞİŞTİRİLMİŞ METNE DOKUNULMAZ: yalnız liste hâlâ bir önceki hazır
   * kalıbın aynısıysa değiştiriliyor, kullanıcının yazdığı silinmesin.
   */
  const oncekiVarsayilan = useRef<string[]>(
    varsayilanOzelSartlar(sozlesme?.kalemler, Number(sozlesme?.kira_gun ?? 30), sozlesme?.sofor_taraf ?? VARSAYILAN_SOFOR),
  );
  useEffect(() => {
    const yeni = varsayilanOzelSartlar(kalemler, Number(kiraGun), soforTaraf);
    const eski = oncekiVarsayilan.current;
    oncekiVarsayilan.current = yeni;
    if (JSON.stringify(yeni) === JSON.stringify(eski)) return;
    setSartlar((simdiki) => (JSON.stringify(simdiki) === JSON.stringify(eski) ? yeni : simdiki));
  }, [kalemler, kiraGun, soforTaraf]);
  // EK MADDELER — kalıpta olmayan maddeler; yeri seçiliyor, araya da giriyor.
  // Gövde MADDE 06'daki gibi ŞART ŞART tutuluyor. Eski kayıtlar tek parça
  // metin tutuyordu: açılışta şart listesine çevriliyor, kaydedilince yeni
  // biçimde yazılıyor — kayıtlı metin kaybolmuyor.
  const [ekMaddeler, setEkMaddeler] = useState<SozlesmeEkMadde[]>(
    () => (sozlesme?.ek_maddeler ?? []).map((e) => ({
      baslik: e.baslik ?? null, sartlar: ekSartlari(e), sonra: e.sonra ?? null,
    })),
  );
  const [notlar, setNotlar] = useState(sozlesme?.notlar ?? "");

  // Sözleşme numarası: yeni kayıtta firma seçilince hesaplanır, düzenlemede donar.
  const [siraNo, setSiraNo] = useState<number | null>(sozlesme?.sira_no ?? null);
  const [noHesaplaniyor, setNoHesaplaniyor] = useState(false);

  // Firma ekleme pencereleri (kiralayan → firmalar, kiraya veren → sozlesme_taraflar)
  const [firmaDialog, setFirmaDialog] = useState(false);
  const [tarafDialog, setTarafDialog] = useState(false);
  // Firmanın vergi dairesi boşsa buradan doldurulup FİRMA KAYDINA yazılır.
  const [vdTaslak, setVdTaslak] = useState("");
  const [vdKaydediliyor, setVdKaydediliyor] = useState(false);
  const [ilKaydediliyor, setIlKaydediliyor] = useState(false);
  /** MADDE 06'da düzenlemeye açık satır — doğrudan yazılmıyor, kalemle açılıyor. */
  const [duzenlenenSart, setDuzenlenenSart] = useState<number | null>(null);
  /** Taraf bilgileri eksikse Kaydet bunu açar; doldurulup kaydedilince sözleşme kaydedilir. */
  const [eksikDialog, setEksikDialog] = useState(false);

  const listeleriYukle = useCallback(async () => {
    // Listeler okunamazsa SESSİZ KALINMAZ: KİRALAYAN/KİRAYA VEREN boş basılmış
    // bir sözleşme, hatası fark edilmeden imzaya gidebilir.
    try { setFirmalar((await getFirmalar()) ?? []); }
    catch { toast.error("Firma listesi yüklenemedi — bizim firma seçilemez."); }
    try { setTaraflar(await getSozlesmeTaraflar()); }
    catch { toast.error("Karşı taraf listesi yüklenemedi."); }
  }, []);
  useEffect(() => { listeleriYukle(); }, [listeleriYukle]);

  const secilenFirma = useMemo(
    () => firmalar.find((f) => f.id === firmaId) ?? null, [firmalar, firmaId]);
  const secilenTaraf = useMemo(
    () => taraflar.find((t) => t.id === tarafId) ?? null, [taraflar, tarafId]);

  // Belgeye basılan taraf bilgilerinde eksik var mı — Kaydet buna bakıyor.
  const firmaEksik = useMemo(() => eksikAlanlar(secilenFirma, ARAC_ZORUNLU), [secilenFirma]);
  const tarafEksik = useMemo(() => eksikAlanlar(secilenTaraf, ARAC_ZORUNLU), [secilenTaraf]);

  // Firma değişince sıradaki numarayı getir (yalnız YENİ kayıtta — düzenlemede
  // numara sabittir, yoksa aynı sözleşme her açılışta numara değiştirirdi).
  useEffect(() => {
    if (sozlesme?.id || !firmaId) { if (!sozlesme?.id) setSiraNo(null); return; }
    let iptal = false;
    setNoHesaplaniyor(true);
    siradakiSira(firmaId)
      .then((n) => { if (!iptal) setSiraNo(n); })
      .catch(() => { if (!iptal) { setSiraNo(null); toast.error("Sözleşme numarası hesaplanamadı."); } })
      .finally(() => { if (!iptal) setNoHesaplaniyor(false); });
    return () => { iptal = true; };
  }, [firmaId, sozlesme?.id]);

  // YETKİLİ İL firma kaydından gelir. Kullanıcının yazdığının ÜZERİNE YAZMAZ:
  // alan boşken dolduruluyor, elle değiştirilmişse firma değişse de korunuyor
  // (tarafların başka bir il üzerinde anlaştığı sözleşme olabilir).
  useEffect(() => {
    const il = secilenFirma?.yetkili_il?.trim();
    if (il) setYetkiliIl((eski) => (eski.trim() ? eski : il));
  }, [secilenFirma]);

  const sozlesmeNo = useMemo(() => {
    if (sozlesme?.sozlesme_no) return sozlesme.sozlesme_no;
    if (!secilenFirma || siraNo === null) return "";
    return sozlesmeNoYaz(secilenFirma.kisa_adi, secilenFirma.firma_adi, siraNo);
  }, [sozlesme?.sozlesme_no, secilenFirma, siraNo]);

  const soz = useMemo(() => kiralamaSozu(kalemler), [kalemler]);
  const konu = soz.konu;

  /** Ön izlemeye verilen taslak — kaydedilmemiş hali canlı gösterir. */
  const taslak = useMemo(() => ({
    id: sozlesme?.id ?? "taslak",
    tur,
    sozlesme_no: sozlesmeNo || null,
    sira_no: siraNo,
    sozlesme_tarihi: tarih,
    firma_id: firmaId || null,
    kiralayan_vergi_dairesi: sozlesme?.kiralayan_vergi_dairesi ?? null,
    taraf_id: tarafId || null,
    karsi_unvan: secilenTaraf?.unvan ?? sozlesme?.karsi_unvan ?? "",
    karsi_adres: secilenTaraf?.adres ?? sozlesme?.karsi_adres ?? null,
    karsi_vkn: secilenTaraf?.vergi_no ?? sozlesme?.karsi_vkn ?? null,
    karsi_vergi_dairesi: secilenTaraf?.vergi_dairesi ?? sozlesme?.karsi_vergi_dairesi ?? null,
    santiye_id: null,
    konu,
    kalemler,
    kira_gun: Number(kiraGun) || 0,
    bedel_ek_satirlar: bedelSatirlari,
    fatura_zamani: faturaZamani,
    fatura_ek_satirlar: faturaSatirlari,
    odeme_gun: Number(odemeGun) || 0,
    kdv_fatura: sayi(kdvFatura),
    kdv_odeme: sayi(kdvOdeme),
    teminat_tutari: tamTutar(teminat),
    avans_tutari: tamTutar(avans),
    ozel_sartlar: sartlar,
    yetkili_il: yetkiliIl || null,
    ek_maddeler: ekMaddeler,
    bizim_rol: rol,
    sofor_taraf: soforTaraf,
    notlar: notlar || null,
    imzali_url: sozlesme?.imzali_url ?? null,
    imzali_ad: sozlesme?.imzali_ad ?? null,
    imzali_tarih: sozlesme?.imzali_tarih ?? null,
    imzali_yukleyen: sozlesme?.imzali_yukleyen ?? null,
    olusturan_id: null, olusturan_ad: null,
    silindi: false, silme_nedeni: null, silen_ad: null, silinme_tarihi: null,
    created_at: "", updated_at: "",
    firma: secilenFirma ? {
      id: secilenFirma.id, firma_adi: secilenFirma.firma_adi, kisa_adi: secilenFirma.kisa_adi,
      vergi_no: secilenFirma.vergi_no, vergi_dairesi: secilenFirma.vergi_dairesi ?? null,
      adres: secilenFirma.adres, antet_url: secilenFirma.antet_url, kase_url: secilenFirma.kase_url,
    } : null,
    santiye: null,
  }) as SozlesmeWithRelations, [
    sozlesme, tur, sozlesmeNo, siraNo, tarih, firmaId, tarafId, secilenTaraf, konu, kalemler,
    kiraGun, bedelSatirlari, faturaZamani, faturaSatirlari, odemeGun, kdvFatura, kdvOdeme,
    teminat, avans,
    sartlar, yetkiliIl, ekMaddeler, notlar, secilenFirma, rol, soforTaraf,
  ]);

  function kalemEkle() {
    // Yeni satır, bir öncekinin tipiyle açılıyor: arka arkaya üç araç girilecekse
    // her seferinde "Araç"a basmak gerekmesin.
    const sonTip = kalemler[kalemler.length - 1]?.tip ?? "arac";
    setKalemler((p) => [...p, { tip: sonTip, plaka: null, cinsi: null, kira: null }]);
  }
  function kalemSil(i: number) {
    // Son satır silinmiyor: MADDE 05 tamamen boş kalırsa belgede başlık altı boşluk
    // kalır ve kullanıcı neyi doldurması gerektiğini göremez.
    setKalemler((p) => (p.length <= 1 ? p : p.filter((_, x) => x !== i)));
  }
  function kalemYaz(i: number, yama: Partial<SozlesmeKalemi>) {
    setKalemler((p) => p.map((k, j) => (j === i ? { ...k, ...yama } : k)));
  }

  function sartEkle() { setSartlar((p) => [...p, ""]); setDuzenlenenSart(sartlar.length); }
  function sartSil(i: number) {
    setSartlar((p) => p.filter((_, x) => x !== i));
    setDuzenlenenSart(null);
  }
  function sartYaz(i: number, v: string) { setSartlar((p) => p.map((x, j) => (j === i ? v : x))); }
  function sartTasi(i: number, yon: -1 | 1) {
    setSartlar((p) => {
      const h = i + yon;
      if (h < 0 || h >= p.length) return p;
      const k = [...p];
      [k[i], k[h]] = [k[h], k[i]];
      return k;
    });
    setDuzenlenenSart(null);
  }

  const ekBaslikAlanlari = useRef<(HTMLInputElement | null)[]>([]);
  const [odakEk, setOdakEk] = useState<number | null>(null);
  useEffect(() => {
    if (odakEk === null) return;
    const el = ekBaslikAlanlari.current[odakEk];
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    el?.focus();
    setOdakEk(null);
  }, [odakEk]);

  // Madde numaraları ek maddelerin YERİNE göre kayıyor; rozetlerde ve bilgi
  // satırında gösterilen numara buradan geliyor. Ön izleme BOŞ ek maddeyi
  // basmıyor, bu yüzden numaralar da aynı süzgeçten geçiyor: boş satır hiçbir
  // numarayı kaydırmıyor, rozeti de boş kalıyor (ekNoSatir[i] undefined).
  const { dizim, ekNoSatir } = useMemo(() => {
    const dolu = ekMaddeler
      .map((e, i) => ({ e, i }))
      .filter(({ e }) => e?.baslik?.trim() || ekSartlari(e).length);
    const d = maddeDizimi(dolu.map((x) => x.e), ARAC_KALIP_SAYISI, true);
    const satir: (number | undefined)[] = [];
    dolu.forEach((x, j) => { satir[x.i] = d.ekNo[j]; });
    return { dizim: d, ekNoSatir: satir };
  }, [ekMaddeler]);

  /**
   * Yeni ANA MADDE açar. `sonra` = ardına gireceği kalıp maddenin sıra no;
   * verilmezse son kalıp maddenin (fesih) ardına gider — eskiden tek seçenek
   * buydu. Bölüm başlıklarındaki "+" buraya kendi numarasını geçiyor.
   */
  function ekMaddeEkle(sonra: number = ARAC_KALIP_SAYISI - 1) {
    // MADDE 06'daki gibi kalem simgesiyle açılmıyor: orada hazır gelen metni
    // kazara ezmemek içindi, burada satır boş doğuyor — doğrudan yazılabilir.
    setEkMaddeler((p) => [...p, { baslik: null, sartlar: [""], sonra }]);
    // Satır listenin dibinde doğuyor; "+" sayfanın yukarısındaysa kullanıcı
    // hiçbir şey olmamış sanmasın diye oraya kaydırıp imleci başlığa koyuyoruz.
    setOdakEk(ekMaddeler.length);
  }

  /**
   * İKİ MADDE ARASINA giren şerit. Düğme bölüm başlığının içindeyken o maddenin
   * alt başlığı sanılıyordu; artık kartların arasında, tam ekleneceği yerde
   * duruyor. Bastığında o maddenin ARDINA yeni bir ana madde açılıyor.
   */
  const araSerit = (kalip: number) => (
    <div className="flex items-center gap-2" aria-label={`MADDE ${maddeNo(dizim.kalipNo[kalip])} ile sonraki madde arası`}>
      <div className="h-px flex-1 bg-gray-200" />
      <button type="button" onClick={() => ekMaddeEkle(kalip)}
        title={`MADDE ${maddeNo(dizim.kalipNo[kalip])} ardına kendi numarası ve başlığı olan yeni bir madde açar; sonraki maddeler bir ileri kayar.`}
        className="flex items-center gap-1 rounded-full border border-dashed border-gray-300 bg-white px-2.5 py-1 text-[12px] font-medium text-gray-500 transition-colors hover:border-[#1E3A5F] hover:text-[#1E3A5F]">
        <Plus size={13} /> Araya madde
      </button>
      <div className="h-px flex-1 bg-gray-200" />
    </div>
  );

  // Maddenin gövdesi şart şart (MADDE 06'daki düzen). Satır içinde tek alan
  // yerine liste: "birden fazla şart eklenebilsin" istendi.
  function ekSartEkle(i: number) {
    setEkMaddeler((p) => p.map((e, j) => (
      j === i ? { ...e, sartlar: [...(e.sartlar ?? []), ""] } : e)));
  }

  function ekSartYaz(i: number, k: number, v: string) {
    setEkMaddeler((p) => p.map((e, j) => (
      j === i ? { ...e, sartlar: (e.sartlar ?? []).map((x, y) => (y === k ? v : x)) } : e)));
  }

  function ekSartSil(i: number, k: number) {
    setEkMaddeler((p) => p.map((e, j) => (
      j === i ? { ...e, sartlar: (e.sartlar ?? []).filter((_, y) => y !== k) } : e)));
  }

  function ekSartTasi(i: number, k: number, yon: -1 | 1) {
    setEkMaddeler((p) => p.map((e, j) => {
      if (j !== i) return e;
      const l = [...(e.sartlar ?? [])];
      const h = k + yon;
      if (h < 0 || h >= l.length) return e;
      [l[k], l[h]] = [l[h], l[k]];
      return { ...e, sartlar: l };
    }));
  }

  function ekMaddeSil(i: number) {
    setEkMaddeler((p) => p.filter((_, x) => x !== i));
  }
  function ekMaddeYaz(i: number, yama: Partial<SozlesmeEkMadde>) {
    setEkMaddeler((p) => p.map((e, j) => (j === i ? { ...e, ...yama } : e)));
  }
  function ekMaddeTasi(i: number, yon: -1 | 1) {
    setEkMaddeler((p) => {
      const h = i + yon;
      if (h < 0 || h >= p.length) return p;
      const k = [...p];
      [k[i], k[h]] = [k[h], k[i]];
      return k;
    });
  }

  /** Vergi dairesi FİRMA KAYDINA yazılır: bir kez girilsin, her sözleşmede gelsin. */
  async function vergiDairesiKaydet() {
    if (!secilenFirma || !vdTaslak.trim()) return;
    setVdKaydediliyor(true);
    try {
      // BÜYÜK HARF kaydediliyor (kullanıcı isteği): "tokat v.d." → "TOKAT V.D.".
      await updateFirma(secilenFirma.id, { vergi_dairesi: vdBuyuk(vdTaslak.trim()) });
      await listeleriYukle();
      setVdTaslak("");
      toast.success("Vergi dairesi firma kaydına işlendi.");
    } catch (e) {
      toast.error(`Kaydedilemedi: ${hataMetni(e)}`);
    } finally { setVdKaydediliyor(false); }
  }

  /** Yetkili il de FİRMA KAYDINA yazılır: bir kez girilsin, her sözleşmede gelsin. */
  async function yetkiliIlKaydet() {
    if (!secilenFirma || !yetkiliIl.trim()) return;
    setIlKaydediliyor(true);
    try {
      await updateFirma(secilenFirma.id, { yetkili_il: yetkiliIl.trim().toLocaleUpperCase("tr") });
      await listeleriYukle();
      toast.success("Yetkili mahkeme ili firma kaydına işlendi.");
    } catch (e) {
      toast.error(`Kaydedilemedi: ${hataMetni(e)}`);
    } finally { setIlKaydediliyor(false); }
  }

  /**
   * KAYDET KAPISI — taraf bilgileri eksikse sözleşme KAYDEDİLMEZ.
   *
   * Eksikler pencerede sorulur, firma/defter kaydına yazılır (kullanıcı akışı:
   * "doldurulması gereken veriler karşımıza çıksın"). Kapıyı geçen form KAYDA
   * DEĞİL son kontrol ekranına gider; kayıt orada onaylanır.
   */
  async function kaydet() {
    if (!firmaId) { toast.error(`${bicimEtiket(rolAd.biz)} firma seçilmeli.`); return; }
    if (!tarafId) { toast.error(`${bicimEtiket(rolAd.karsi)} firma seçilmeli.`); return; }
    // EKSİK ALANIN KARTI KENDİLİĞİNDEN AÇILIYOR: gövde kapalıyken "zorunludur"
    // uyarısı verip kartı kapalı bırakmak, kullanıcıyı göremediği bir alana
    // gönderirdi.
    if (!tarih) { kartAc("kunye"); toast.error("Sözleşme tarihi zorunludur — Sözleşme Bilgisi kartı açıldı."); return; }
    // YETKİLİ İL BOŞ GEÇİLEMEZ: boşken belgeye "… Mahkemeleri ve İcra Daireleri
    // yetkilidir" diye boşluklu basılıyor ve hangi yer mahkemesinin yetkili
    // olduğu yazmayan bir yetki maddesi hiçbir işe yaramıyordu.
    if (!yetkiliIl.trim()) { kartAc("mahkeme"); toast.error("Yetkili mahkeme ili zorunludur — boş bırakılırsa belgede boşluk basılıyor."); return; }
    if (!sozlesme?.id && siraNo === null) { toast.error("Sözleşme numarası hesaplanamadı — kaydedilmedi."); return; }
    if (firmaEksik.length || tarafEksik.length) {
      setEksikDialog(true);
      toast.error("Taraf bilgilerinde eksik var — sözleşme kaydedilmedi.");
      return;
    }
    // SON KONTROL: doğrulama bitti ama KAYIT YOK. Sözleşme imzaya gidiyor;
    // yanlışı burada görmek, kaydedilmiş belgeyi sonradan düzeltmekten ucuz.
    sonKontroleGec(null);
  }

  /** Doğrulamayı geçti — belgeyi ekrana koy, kaydı kullanıcının onayına bırak. */
  function sonKontroleGec(taraf: SozlesmeTaraf | null) {
    setOnayTaraf(taraf);
    setGorunum("onay");
    // Kullanıcı formun ortasındaydı; belgenin başına çıkar.
    requestAnimationFrame(() => kokRef.current?.scrollIntoView({ block: "start" }));
  }

  /** "Okudum, Kaydet" — onay ekranı dışında kaydetmenin başka yolu yok. */
  async function onaylaVeKaydet() {
    await kaydetIsle(onayTaraf);
  }

  /**
   * Asıl kayıt. `tarafUst`: eksik bilgi penceresinde defter kaydı az önce
   * güncellendiyse onun GÜNCEL hâli — listeler yenilenmeden kaydedildiğinde
   * belgeye yine eski (eksik) anlık kopya yazılırdı.
   */
  async function kaydetIsle(tarafUst?: SozlesmeTaraf | null) {
    const taraf = tarafUst ?? secilenTaraf;
    setLoading(true);
    try {
      const payload = {
        tur,
        sozlesme_no: sozlesmeNo || null,
        sira_no: siraNo,
        sozlesme_tarihi: tarih,
        firma_id: firmaId,
        taraf_id: tarafId,
        // ANLIK KOPYA: defterdeki firma sonradan düzeltilse de imzalanmış metin değişmesin.
        karsi_unvan: taraf?.unvan ?? "",
        karsi_adres: taraf?.adres ?? null,
        karsi_vkn: taraf?.vergi_no ?? null,
        karsi_vergi_dairesi: taraf?.vergi_dairesi ?? null,
        konu,
        kalemler: kalemler
          .map((k) => ({ ...k, plaka: k.plaka?.trim() || null, cinsi: k.cinsi?.trim() || null }))
          .filter((k) => k.plaka || k.cinsi || k.kira !== null),
        kira_gun: Number(kiraGun) || 30,
        // Boş satır kaydedilmez: belgede bomboş bir paragraf bırakırdı.
        bedel_ek_satirlar: bedelSatirlari.map((x) => x.trim()).filter(Boolean),
        fatura_zamani: faturaZamani.trim(),
        fatura_ek_satirlar: faturaSatirlari.map((x) => x.trim()).filter(Boolean),
        odeme_gun: Number(odemeGun) || 45,
        kdv_fatura: sayi(kdvFatura),
        kdv_odeme: sayi(kdvOdeme),
        teminat_tutari: tamTutar(teminat),
        avans_tutari: tamTutar(avans),
        ozel_sartlar: sartlar.map((x) => x.trim()).filter(Boolean),
        yetkili_il: yetkiliIl.trim() || null,
        // Boş ek madde kaydedilmez: belgede numara kaydırıp içi boş bir madde bırakırdı.
        ek_maddeler: ekMaddeler
          .map((e) => ({
            baslik: e.baslik?.trim() || null,
            sartlar: ekSartlari(e),
            // Yer de kaydediliyor: madde araya girdiyse bir daha açıldığında
            // aynı yerde dursun, numaralar oynamasın.
            sonra: yerBelirle(e.sonra, ARAC_KALIP_SAYISI - 1),
          }))
          .filter((e) => e.baslik || e.sartlar.length),
        bizim_rol: rol,
        sofor_taraf: soforTaraf,
        notlar: notlar.trim() || null,
      };
      if (sozlesme?.id) await updateSozlesme(sozlesme.id, payload);
      else await createSozlesme({ ...payload, olusturan_id: kullaniciId ?? null, olusturan_ad: kullaniciAd ?? null });
      toast.success(sozlesme?.id ? "Sözleşme güncellendi." : `Sözleşme kaydedildi (${sozlesmeNo}).`);
      onKaydedildi();
    } catch (e) {
      const m = hataMetni(e);
      // Tekil indeks ihlali = numarayı başkası kaptı. Sessizce geçilmiyor.
      toast.error(/duplicate key|sozlesmeler_firma_sira_uq/i.test(m)
        ? "Bu numara az önce başka bir kullanıcıya verildi. Pencereyi kapatıp yeniden açın."
        : `Kaydedilemedi: ${m}`);
    } finally { setLoading(false); }
  }

  const onizleme = (
    <OnizlemeSayfa>
      <SozlesmeOnIzleme s={taslak} onSayfaSayisi={setOlculenSayfa} />
    </OnizlemeSayfa>
  );

  if (onIzleme) {
    return (
      // min-w-0 ŞART: DialogContent bir grid; ızgara ögesinin varsayılan min-width'i
      // "auto" olduğu için içerideki 210mm sayfa pencereyi kendi genişliğine çeker,
      // pencere yatay kayar ve alt şerit yana taşıp düğme görünmez olur.
      <div className="space-y-4 min-w-0">
        {onizleme}
        <div className={`sticky bottom-0 z-20 -mx-4 flex flex-wrap items-center justify-end gap-2 rounded-b-xl border-t border-gray-200 bg-white px-4 py-3 ${ALT_SERIT_DOLGU_KAPAT}`}>
          <Button type="button" variant="outline" onClick={onIptal}>Kapat</Button>
        </div>
      </div>
    );
  }

  return (
    <div ref={kokRef} className="space-y-5 min-w-0">
      {/* Form / Ön izleme geçişi + ölçülen sayfa sayısı */}
      <div className="flex flex-wrap items-center gap-3">
        {/* Tek şablon dizgisi: JSX, ifade ile metin arasındaki boşluğu yutup
            "2 sayfa— MADDE" yazıyordu. */}
        <span className="text-[12px] text-gray-500">
          {`${olculenSayfa} sayfa — MADDE 09'a bu sayı yazılıyor`}
        </span>
        {sozlesmeNo && (
          <span className="rounded-md bg-slate-100 px-2 py-1 font-mono text-[12px] font-semibold text-[#1E3A5F]">
            {sozlesmeNo}
          </span>
        )}
      </div>

      {/* ÖN İZLEME HEP TAKILI, yalnız yeri değişiyor: sayfa sayısını kendisi ölçüyor
          ve "Bilgiler" sekmesindeyken de doğru görünsün istiyoruz. display:none
          OLMAZ — ölçüm sıfırlanır; bu yüzden ekranın dışına alınıyor. Tek örnek
          olduğu için iki ayrı ölçüm/çakışma riski yok. */}
      {gorunum === "onay" && (
        <SonKontrolUyarisi dugme={sozlesme?.id ? "Okudum, Güncelle" : "Okudum, Kaydet"} />
      )}

      <div className={gorunum === "form" ? "pointer-events-none absolute -left-[99999px] top-0 w-[820px]" : "min-w-0"}
        aria-hidden={gorunum === "form"}>
        {onizleme}
      </div>

      {gorunum !== "form" ? null : (
      <>
      {/* ——— Künye ——— */}
      <Bolum baslik="Sözleşme Bilgisi" {...kart("kunye")}>
        <Alan etiket="Sözleşme No"
          ipucu="Otomatik: firma kısa adı + sıra. Elle değiştirilmez, numaralar çakışmasın.">
          <Input readOnly disabled className="bg-gray-50 font-mono"
            value={noHesaplaniyor ? "hesaplanıyor…" : sozlesmeNo || "— firma seçin —"} />
        </Alan>
        <Alan etiket="Sözleşme Tarihi *" ipucu="MADDE 09'da basılır.">
          <Input type="date" value={tarih} onChange={(e) => setTarih(e.target.value)} />
        </Alan>
      </Bolum>

      {/* ——— MADDE 01-A ——— */}
      <Bolum baslik={`MADDE 01 — A) ${rolAd.biz} (biz)`} {...kart("biz")}>
        <Alan etiket="Firma *" ipucu="VKN, vergi dairesi ve adres firma kaydından otomatik gelir. Listede yoksa + ile ekleyin." genis>
          <div className="flex items-center gap-1.5">
            <select className={selectClass} value={firmaId} onChange={(e) => setFirmaId(e.target.value)}>
              <option value="">— Seçiniz —</option>
              {firmalar.map((f) => <option key={f.id} value={f.id}>{f.firma_adi}</option>)}
            </select>
            <Button type="button" variant="outline" className="h-9 w-9 shrink-0 p-0"
              title="Yeni firma ekle" onClick={() => setFirmaDialog(true)}>
              <Plus size={16} />
            </Button>
          </div>
          {secilenFirma && (
            <div className="mt-1.5 space-y-1 rounded-md bg-gray-50 px-2.5 py-2 text-[12px] leading-5 text-gray-600">
              <div>VKN: {secilenFirma.vergi_no || <Eksik>firma kaydında yok</Eksik>}</div>
              <div>Adres: {secilenFirma.adres || <Eksik>firma kaydında yok</Eksik>}</div>
              <div>Telefon: {secilenFirma.telefon || <Eksik>firma kaydında yok</Eksik>}</div>
              {secilenFirma.vergi_dairesi ? (
                <div>Vergi Dairesi: {vdBuyuk(secilenFirma.vergi_dairesi)}</div>
              ) : (
                // Vergi dairesi firma kaydında yoksa BURADAN doldurulur ve FİRMAYA
                // yazılır — her sözleşmede yeniden yazmak gerekmesin.
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <AlertTriangle size={13} className="text-amber-600" />
                  <span className="text-amber-700">Vergi dairesi firma kaydında yok:</span>
                  <Input className="h-7 w-40 text-[12px]" placeholder="TOKAT V.D."
                    value={vdTaslak} onChange={(e) => setVdTaslak(vdBuyuk(e.target.value))} />
                  <Button type="button" size="sm" variant="outline" className="h-7"
                    disabled={!vdTaslak.trim() || vdKaydediliyor} onClick={vergiDairesiKaydet}>
                    {vdKaydediliyor ? "…" : "Firmaya kaydet"}
                  </Button>
                </div>
              )}
            </div>
          )}
        </Alan>
      </Bolum>

      {/* ——— MADDE 01-B ——— */}
      <Bolum baslik={`MADDE 01 — B) ${rolAd.karsi} (karşı taraf)`} {...kart("karsi")}>
        <Alan etiket="Firma *" ipucu="Listede yoksa + ile ekleyin; unvan, adres, VKN ve vergi dairesi kaydedilir." genis>
          <div className="flex items-center gap-1.5">
            <select className={selectClass} value={tarafId} onChange={(e) => setTarafId(e.target.value)}>
              <option value="">— Seçiniz —</option>
              {taraflar.map((t) => <option key={t.id} value={t.id}>{t.unvan}</option>)}
            </select>
            <Button type="button" variant="outline" className="h-9 w-9 shrink-0 p-0"
              title="Yeni firma ekle" onClick={() => setTarafDialog(true)}>
              <Plus size={16} />
            </Button>
          </div>
          {secilenTaraf && (
            <div className="mt-1.5 space-y-0.5 rounded-md bg-gray-50 px-2.5 py-2 text-[12px] leading-5 text-gray-600">
              <div>VKN: {secilenTaraf.vergi_no || <Eksik>kayıtlı değil</Eksik>}</div>
              <div>Vergi Dairesi: {vdBuyuk(secilenTaraf.vergi_dairesi) || <Eksik>kayıtlı değil</Eksik>}</div>
              <div>Adres: {secilenTaraf.adres || <Eksik>kayıtlı değil</Eksik>}</div>
              <div>Telefon: {secilenTaraf.telefon || <Eksik>kayıtlı değil</Eksik>}</div>
            </div>
          )}
        </Alan>
      </Bolum>

      {/* ——— MADDE 02 ———
          Burada SEÇİM YOK, bilerek: aynı sözleşmede hem araç hem iş makinesi
          olabildiği için cins MADDE 05'te satır satır seçiliyor ve konu oradan
          türüyor. İki ayrı yerde seçilseydi biri "Araç", öbürü "İş Makinesi"
          diyebilir ve hangisinin belgeye gittiği belirsiz kalırdı. Bölüm yine de
          duruyor: maddenin ne yazacağı görünsün. */}
      {araSerit(1)}

      <Bolum baslik={`MADDE ${maddeNo(dizim.kalipNo[2])} — Sözleşmenin Konusu`} {...kart("konu")}>
        <Alan etiket="Konu" ipucu={`MADDE ${maddeNo(dizim.kalipNo[5])}'teki satırlardan türüyor — cinsi orada seçiyorsunuz.`} genis>
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2">
            <span className="text-sm font-medium text-[#1E3A5F]">{soz.konu}</span>
            <span className="text-gray-300">·</span>
            {(["arac", "is_makinesi"] as const).map((t) => {
              const secili = kalemler.some((k) => k.tip === t);
              return (
                <span key={t}
                  className={`rounded-md px-2 py-0.5 text-[12px] font-medium ${
                    secili ? "bg-[#1E3A5F] text-white" : "bg-white text-gray-400 ring-1 ring-gray-200"
                  }`}>
                  {KALEM_ADI[t]}
                  {secili ? ` (${kalemler.filter((k) => k.tip === t).length})` : ""}
                </span>
              );
            })}
          </div>
        </Alan>
      </Bolum>

      {araSerit(2)}

      {/* ——— MADDE 03 ———
          03 ile 04 eskiden tek bölümdeydi; araya madde girebilmesi için ayrıldı
          (tek kartta ikisinin ARASI diye bir yer yoktu). */}
      <Bolum baslik={`MADDE ${maddeNo(dizim.kalipNo[3])} — İşin Bedeli ve Ödeme Şekli`} {...kart("bedel")}>
        <Alan etiket="Kira bedeli kaç günlük çalışma karşılığı" ipucu="Bu maddede basılır.">
          <Input type="number" min={1} value={kiraGun} onChange={(e) => setKiraGun(e.target.value)} />
        </Alan>
        <SerbestSatirlar
          etiket="Bu maddeye eklenecek satırlar"
          ipucu="Kalıp cümlenin ALTINA, her biri ayrı paragraf olarak basılır. Boş satır basılmaz."
          yerTutucu="Ör. Kira bedeline akaryakıt dâhil değildir."
          satirlar={bedelSatirlari} yaz={setBedelSatirlari} />
      </Bolum>

      {araSerit(3)}

      {/* ——— MADDE 04 ——— */}
      {/* FATURA ZAMANI ve ÖDEME SÜRESİ her sözleşmede doldurulduğu için kart
          kapalıyken de görünüyor; KDV, teminat ve avans okun ardında. */}
      <Bolum baslik={`MADDE ${maddeNo(dizim.kalipNo[4])} — Faturalandırma ve Ödeme`} {...kart("fatura")}
        ozet={
          <>
            <Alan etiket="Fatura ne zaman kesilecek" ipucu="Cümlenin başına geçer: &quot;… fatura kesilecek ve …&quot;">
              <Input value={faturaZamani} onChange={(e) => setFaturaZamani(e.target.value)} placeholder="Her ayın sonunda" />
            </Alan>
            <Alan etiket="Ödeme süresi (gün)" ipucu="Fatura tarihinden itibaren.">
              <Input type="number" min={0} value={odemeGun} onChange={(e) => setOdemeGun(e.target.value)} />
            </Alan>
          </>
        }>
        <Alan etiket="Faturada kesilecek KDV (%)">
          <Input value={kdvFatura} onChange={(e) => setKdvFatura(e.target.value)} placeholder="20" />
        </Alan>
        <Alan etiket="Ödenecek KDV (%)"
          ipucu="Faturadakinden FARKLIYSA doldurun. Boşsa ya da aynıysa parantez içi not basılmaz.">
          <Input value={kdvOdeme} onChange={(e) => setKdvOdeme(e.target.value)} placeholder="10" />
        </Alan>
        <Alan etiket="Teminat (TL)"
          ipucu="Kiraya verenin vereceği teminat. BOŞSA belgede teminat cümlesi hiç basılmaz.">
          <div className="relative">
            <Input value={teminat} inputMode="numeric" placeholder="—"
              onChange={(e) => setTeminat(binlikYaz(tamTutar(e.target.value)))} />
            <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[12px] text-gray-500">TL</span>
          </div>
        </Alan>
        <Alan etiket="Avans (TL)"
          ipucu="Hakedişlerden mahsup edilecek avans. BOŞSA belgede avans cümlesi hiç basılmaz.">
          <div className="relative">
            <Input value={avans} inputMode="numeric" placeholder="—"
              onChange={(e) => setAvans(binlikYaz(tamTutar(e.target.value)))} />
            <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[12px] text-gray-500">TL</span>
          </div>
        </Alan>
        <SerbestSatirlar
          etiket="Bu maddeye eklenecek satırlar"
          ipucu="Kalıp cümlelerin ALTINA, her biri ayrı paragraf olarak basılır. Boş satır basılmaz."
          yerTutucu="Ör. Ödeme, kiraya verenin bildirdiği banka hesabına yapılacaktır."
          satirlar={faturaSatirlari} yaz={setFaturaSatirlari} />
      </Bolum>

      {araSerit(4)}

      {/* ——— MADDE 05 — kiralanan araç/iş makineleri ——— */}
      <Bolum duz {...kart("kiralanan")}
        baslik={`MADDE ${maddeNo(dizim.kalipNo[5])} — Kiralanan`}
        eylem={
          <Button type="button" size="sm" variant="outline" onClick={kalemEkle}>
            <Plus size={14} className="mr-1" /> Satır Ekle
          </Button>
        }>
        <p className="mb-2.5 text-[12px] leading-4 text-gray-500">
          Bir sözleşmeyle birden fazla araç ve iş makinesi kiralanabilir; karışık da olabilir.
          Kira bedeli her satırın kendisinde. <span className="font-medium">Cinsi buradan seçiliyor:</span>{" "}
          MADDE 02 konusu ve 03, 04, 05 başlıkları bu satırlara göre yazılıyor.
          <br />
          Şu an başlık: <span className="font-medium">{soz.madde5}</span>
        </p>
        <div className="space-y-2">
          {kalemler.map((k, i) => (
            <div key={i} className="rounded-lg border border-gray-200 bg-gray-50/60 p-2.5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex gap-1">
                  {(["arac", "is_makinesi"] as const).map((t) => (
                    <button key={t} type="button" onClick={() => kalemYaz(i, { tip: t })}
                      className={`rounded-md border px-2.5 py-1 text-[12px] font-medium transition-colors ${
                        k.tip === t
                          ? "border-[#1E3A5F] bg-[#1E3A5F] text-white"
                          : "border-gray-300 bg-white text-gray-600 hover:border-gray-400"
                      }`}>
                      {KALEM_ADI[t]}
                    </button>
                  ))}
                </div>
                <button type="button" onClick={() => kalemSil(i)} title="Satırı sil"
                  disabled={kalemler.length === 1}
                  className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30">
                  <Trash2 size={14} />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div>
                  <Label className="mb-1 block text-[12px]">Plaka</Label>
                  <Input className="h-8" value={k.plaka ?? ""} placeholder="06 FIP 699"
                    onChange={(e) => kalemYaz(i, { plaka: e.target.value })} />
                </div>
                <div>
                  <Label className="mb-1 block text-[12px]">Cinsi / Modeli</Label>
                  <Input className="h-8" value={k.cinsi ?? ""} placeholder="FORD KARGO 2530D"
                    onChange={(e) => kalemYaz(i, { cinsi: e.target.value })} />
                </div>
                <div>
                  <Label className="mb-1 block text-[12px]">{`${kiraBasligi} (KDV hariç)`}</Label>
                  <div className="relative">
                    <Input className="h-8 pr-8 text-right" value={binlikYaz(k.kira)} placeholder="120.000"
                      inputMode="numeric"
                      onChange={(e) => kalemYaz(i, { kira: tamTutar(e.target.value) })} />
                    <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[12px] text-gray-500">TL</span>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </Bolum>

      {araSerit(5)}

      {/* ——— MADDE 06 ——— */}
      {/* "Şart Ekle" MADDE 06'nın İÇİNE şart satırı ekliyor, yeni madde AÇMIYOR;
          "Araya madde" ile karışmasın diye adı böyle. */}
      <Bolum duz {...kart("sartlar")}
        baslik={`MADDE ${maddeNo(dizim.kalipNo[6])} — Özel Şartlar`}
        eylem={
          <Button type="button" size="sm" variant="outline" onClick={sartEkle}>
            <Plus size={14} className="mr-1" /> Şart Ekle
          </Button>
        }>
        <p className="mb-2.5 text-[12px] text-gray-500">
          Örnek sözleşmedeki maddeler hazır geldi. Değiştirmek için maddenin kalem simgesine
          basın — kazara üzerine yazılmasın diye kapalı duruyor.
        </p>
        {/* ŞOFÖR/OPERATÖR TARAFI — hazır şartların yarısı buna bağlı olduğu için
            şartların hemen üstünde duruyor. Elle değiştirilmiş metne dokunmaz. */}
        <div className="mb-2.5 flex flex-wrap items-center gap-2 rounded-md bg-gray-50 px-2.5 py-2">
          <Label className="text-[12.5px] font-medium text-gray-700">Şoför / operatörü kim sağlıyor?</Label>
          <select className={`${selectClass} h-8 w-auto bg-white text-[12.5px]`}
            value={soforTaraf}
            onChange={(e) => setSoforTaraf(e.target.value as "kiralayan" | "kiraya_veren")}>
            {/* Olağan hâl başta: şoförü genelde aracın sahibi sağlıyor. */}
            <option value="kiraya_veren">Kiraya veren (aracın sahibi)</option>
            <option value="kiralayan">Kiralayan (aracı kullanan taraf)</option>
          </select>
          <span className="text-[11.5px] text-gray-500">
            Maaş, sigorta, konaklama, kusur sorumluluğu ve araca verilen zarar bu tarafa yazılır.
          </span>
        </div>
        <div className="space-y-1">
          {sartlar.map((x, i) => (
            <div key={i} className="group flex items-start gap-1.5 rounded-md px-1 py-1 hover:bg-gray-50">
              <span className="mt-1.5 w-5 shrink-0 text-right text-xs text-gray-400">{i + 1}.</span>
              {duzenlenenSart === i ? (
                <Textarea autoFocus rows={3} value={x} onChange={(e) => sartYaz(i, e.target.value)} className="flex-1" />
              ) : (
                <p className="flex-1 whitespace-pre-wrap py-1 text-[13px] leading-5 text-gray-700">
                  {x || <span className="text-gray-400">(boş madde — kalemle yazın)</span>}
                </p>
              )}
              <div className="flex shrink-0 items-center gap-0.5">
                <button type="button" title={duzenlenenSart === i ? "Bitir" : "Düzenle"}
                  onClick={() => setDuzenlenenSart(duzenlenenSart === i ? null : i)}
                  className={`rounded p-1.5 ${duzenlenenSart === i
                    ? "bg-[#1E3A5F] text-white"
                    : "text-gray-400 hover:bg-gray-200 hover:text-gray-700"}`}>
                  {duzenlenenSart === i ? <Check size={14} /> : <Pencil size={14} />}
                </button>
                <button type="button" onClick={() => sartTasi(i, -1)} disabled={i === 0} title="Yukarı taşı"
                  className="rounded p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700 disabled:opacity-30">
                  <ChevronUp size={14} />
                </button>
                <button type="button" onClick={() => sartTasi(i, 1)} disabled={i === sartlar.length - 1} title="Aşağı taşı"
                  className="rounded p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700 disabled:opacity-30">
                  <ChevronDown size={14} />
                </button>
                <button type="button" onClick={() => sartSil(i)} title="Maddeyi sil"
                  className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600">
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
          {sartlar.length === 0 && (
            <p className="py-2 text-center text-sm text-gray-400">Özel şart yok — MADDE 06 başlığı boş basılır.</p>
          )}
        </div>
      </Bolum>

      {araSerit(6)}

      {/* ——— MADDE 07 ——— */}
      <Bolum baslik={`MADDE ${maddeNo(dizim.kalipNo[7])} — Yetkili Mahkeme`} {...kart("mahkeme")}>
        <Alan etiket="İl"
          ipucu={secilenFirma?.yetkili_il
            ? `Firma kaydından geldi (${secilenFirma.yetkili_il}). Bu sözleşme için değiştirebilirsiniz.`
            : "“… çekişmelerde X Mahkemeleri ve mercileri yetkilidir.”"}>
          <div className="flex items-center gap-1.5">
            <Input value={yetkiliIl} placeholder="TOKAT"
              onChange={(e) => setYetkiliIl(e.target.value.toLocaleUpperCase("tr"))} />
            {/* Firma kaydında yoksa düğme HEP GÖRÜNÜR (yalnız boşken pasif).
                Önce gizliydi, ancak alana yazınca beliriyordu; kullanıcı düğmeyi
                hiç görmediği için il firmaya işlenmedi ve "otomatik gelmiyor"
                diye geri döndü. */}
            {secilenFirma && !secilenFirma.yetkili_il && (
              <Button type="button" size="sm" variant="outline" className="h-9 shrink-0"
                disabled={ilKaydediliyor || !yetkiliIl.trim()} onClick={yetkiliIlKaydet}>
                {ilKaydediliyor ? "…" : "Firmaya kaydet"}
              </Button>
            )}
          </div>
          {secilenFirma && !secilenFirma.yetkili_il && (
            <p className="mt-1 flex items-center gap-1 text-[11.5px] text-amber-700">
              <AlertTriangle size={12} className="shrink-0" />
              Bu firmanın kaydında yetkili il yok. Yazıp “Firmaya kaydet” derseniz bundan
              sonraki sözleşmelerde kendiliğinden gelir.
            </p>
          )}
        </Alan>
      </Bolum>

      {araSerit(7)}

      {/* ——— EK MADDELER ———
          Kullanıcı isteği: kalıpta olmayan madde panel notunun üstündeki "+" ile
          eklenir. Madde ARAYA da girebiliyor ("madde 3 ile 4 arasına"): her satırın
          kendi yeri seçiliyor, sonraki kalıp maddeler bir ileri kayıyor. YÜRÜRLÜK
          maddesi her zaman en sonda; "… N maddeden ibaret" cümlesi ekleri sayıyor
          ve MADDE 03'teki "Madde N'deki" atfı da kaymayı izliyor. */}
      <Bolum duz {...kart("ekMadde")} baslik="Ek Maddeler"
        eylem={
          <Button type="button" size="sm" variant="outline" onClick={() => ekMaddeEkle()}>
            <Plus size={14} className="mr-1" /> Yeni Madde
          </Button>
        }>
        <p className="mb-2.5 text-[12px] text-gray-500">
          {ekMaddeler.length === 0
            ? "Kalıpta 8 madde + yürürlük maddesi var. Bu sözleşmeye özgü bir madde gerekiyorsa “Yeni Madde” ile buraya, araya girmesi gerekiyorsa bölümlerin arasındaki “Araya madde” düğmesiyle ekleyin."
            : `Her madde seçtiğiniz maddenin ardından basılır; yürürlük maddesi MADDE ${maddeNo(dizim.toplam)} olur ve “${dizim.toplam} maddeden ibaret” yazar. Tek şart düz paragraf, birden fazlası MADDE ${maddeNo(dizim.kalipNo[6])} gibi imli liste olarak basılır.`}
        </p>
        <div className="space-y-2">
          {ekMaddeler.map((e, i) => (
            <div key={i} className="rounded-md border border-gray-200 bg-gray-50/60 p-2.5">
              <div className="mb-1.5 flex items-center gap-1.5">
                <span className={`shrink-0 rounded bg-white px-1.5 py-0.5 font-mono text-[11.5px] font-semibold ring-1 ring-gray-200 ${
                  ekNoSatir[i] ? "text-[#1E3A5F]" : "text-gray-400"}`}
                  title={ekNoSatir[i] ? undefined : "Başlık ya da şart girilmedikçe belgeye basılmaz"}>
                  {ekNoSatir[i] ? `MADDE ${maddeNo(ekNoSatir[i] as number)}` : "MADDE ––"}
                </span>
                <Input ref={(el) => { ekBaslikAlanlari.current[i] = el; }}
                  className="h-8 flex-1 bg-white text-[13px]" placeholder="Madde başlığı (belgede büyük harf basılır)"
                  value={e.baslik ?? ""} onChange={(ev) => ekMaddeYaz(i, { baslik: ev.target.value })} />
                <div className="flex shrink-0 items-center gap-0.5">
                  <button type="button" onClick={() => ekMaddeTasi(i, -1)} disabled={i === 0} title="Yukarı taşı"
                    className="rounded p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700 disabled:opacity-30">
                    <ChevronUp size={14} />
                  </button>
                  <button type="button" onClick={() => ekMaddeTasi(i, 1)} disabled={i === ekMaddeler.length - 1} title="Aşağı taşı"
                    className="rounded p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700 disabled:opacity-30">
                    <ChevronDown size={14} />
                  </button>
                  <button type="button" onClick={() => ekMaddeSil(i)} title="Maddeyi sil"
                    className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600">
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
              <div className="mb-1.5 flex items-center gap-1.5">
                <span className="shrink-0 text-[12px] text-gray-500">Nereye girsin:</span>
                <select className={`${selectClass} h-8 flex-1 bg-white text-[12.5px]`}
                  value={yerBelirle(e.sonra, ARAC_KALIP_SAYISI - 1)}
                  onChange={(ev) => ekMaddeYaz(i, { sonra: Number(ev.target.value) })}>
                  {ARAC_MADDE_ADLARI.slice(0, ARAC_KALIP_SAYISI - 1).map((ad, k) => (
                    <option key={k} value={k + 1}>
                      {`MADDE ${maddeNo(dizim.kalipNo[k + 1])} — ${ad} maddesinden sonra`}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                {(e.sartlar ?? []).map((x, k) => (
                  <div key={k} className="flex items-start gap-1">
                    <span className="mt-2 w-4 shrink-0 text-center text-[12px] text-gray-400">
                      {(e.sartlar ?? []).length > 1 ? "•" : ""}
                    </span>
                    <Textarea rows={2} className="flex-1 bg-white" placeholder="Şart metni…"
                      value={x} onChange={(ev) => ekSartYaz(i, k, ev.target.value)} />
                    <div className="mt-1 flex shrink-0 items-center gap-0.5">
                      <button type="button" onClick={() => ekSartTasi(i, k, -1)} disabled={k === 0}
                        title="Yukarı taşı"
                        className="rounded p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700 disabled:opacity-30">
                        <ChevronUp size={13} />
                      </button>
                      <button type="button" onClick={() => ekSartTasi(i, k, 1)}
                        disabled={k === (e.sartlar ?? []).length - 1} title="Aşağı taşı"
                        className="rounded p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700 disabled:opacity-30">
                        <ChevronDown size={13} />
                      </button>
                      <button type="button" onClick={() => ekSartSil(i, k)} title="Şartı sil"
                        className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600">
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
                <button type="button" onClick={() => ekSartEkle(i)}
                  className="ml-5 flex items-center gap-1 rounded px-1.5 py-1 text-[12px] font-medium text-[#1E3A5F] hover:bg-gray-200">
                  <Plus size={13} /> Şart Ekle
                </button>
              </div>
            </div>
          ))}
        </div>
      </Bolum>

      <Bolum baslik="Panel Notu (belgeye basılmaz)" {...kart("not")}>
        <Alan etiket="Not" genis>
          <Textarea rows={2} value={notlar} onChange={(e) => setNotlar(e.target.value)} />
        </Alan>
      </Bolum>
      </>
      )}

      <div className={`sticky bottom-0 z-20 -mx-4 flex flex-wrap items-center justify-end gap-2 rounded-b-xl border-t border-gray-200 bg-white px-4 py-3 ${ALT_SERIT_DOLGU_KAPAT}`}>
        {/* ÖN İZLEMEDE İPTAL YOK: belgeyi okurken yanlışlıkla basılıp girilen
            her şey gidiyordu. O ekranda yalnız "Geri Dön" ve "Kaydet" var. */}
        {gorunum === "form" && (
          <Button type="button" variant="outline" onClick={onIptal} disabled={loading}>İptal</Button>
        )}
        {/* Ön izleme geçişi ALT ŞERİTTE: form uzun, kullanıcı yukarı çıkmadan baksın.
            ONAY ekranında bu düğme yok; oradaki dönüş yolu "Düzeltmeye Dön". */}
        {gorunum !== "onay" && (
          <Button type="button" variant="outline" disabled={loading}
            onClick={() => setGorunum((g) => (g === "form" ? "onizleme" : "form"))}>
            <Eye size={15} className="mr-1.5" />
            {gorunum === "onizleme" ? "Geri Dön" : "Ön İzleme"}
          </Button>
        )}
        {gorunum === "onay" ? (
          <>
            <Button type="button" variant="outline" disabled={loading}
              onClick={() => setGorunum("form")}>Düzeltmeye Dön</Button>
            <Button type="button" onClick={onaylaVeKaydet} disabled={loading}>
              {loading ? "Kaydediliyor…" : sozlesme?.id ? "Okudum, Güncelle" : "Okudum, Kaydet"}
            </Button>
          </>
        ) : (
          <Button type="button" onClick={kaydet} disabled={loading}>
            {sozlesme?.id ? "Güncelle" : "Kaydet"}
          </Button>
        )}
      </div>

      <FirmaEkleDialog
        acik={firmaDialog}
        etiket={bicimEtiket(rolAd.biz)}
        mevcutAdlar={firmalar.map((f) => f.firma_adi)}
        onKapat={() => setFirmaDialog(false)}
        onEklendi={async (yeni) => {
          setFirmaDialog(false);
          await listeleriYukle();
          setFirmaId(yeni.id);
        }}
      />

      <EksikBilgiDialog
        acik={eksikDialog}
        firma={secilenFirma}
        taraf={secilenTaraf}
        firmaEksik={firmaEksik}
        tarafEksik={tarafEksik}
        firmaEtiket={bicimEtiket(rolAd.biz)}
        tarafEtiket={bicimEtiket(rolAd.karsi)}
        sonKontrol
        onKapat={() => setEksikDialog(false)}
        onTamam={async (guncelTaraf) => {
          setEksikDialog(false);
          await listeleriYukle();
          // Eksikler kaydedildi → kayda DEĞİL, son kontrol ekranına gidiyor;
          // kullanıcı ikinci kez Kaydet'e basmak zorunda kalmasın diye akış sürüyor.
          sonKontroleGec(guncelTaraf);
        }}
      />

      <TarafEkleDialog
        acik={tarafDialog}
        etiket={bicimEtiket(rolAd.karsi)}
        onKapat={() => setTarafDialog(false)}
        onEklendi={async (yeni) => {
          setTarafDialog(false);
          await listeleriYukle();
          setTarafId(yeni.id);
        }}
      />
    </div>
  );
}

/**
 * Kalıp cümlenin altına serbest paragraf eklemek için satır listesi (MADDE 03, 04).
 * MADDE 06'nın "Şart Ekle"sinden farkı: burada hazır metin yok, satırlar hep açık
 * yazılır — kalem simgesiyle kilitlemeye gerek yok.
 */
function SerbestSatirlar({ etiket, ipucu, yerTutucu, satirlar, yaz }: {
  etiket: string;
  ipucu: string;
  yerTutucu: string;
  satirlar: string[];
  yaz: (y: string[]) => void;
}) {
  function tasi(i: number, yon: -1 | 1) {
    const j = i + yon;
    if (j < 0 || j >= satirlar.length) return;
    const y = [...satirlar];
    [y[i], y[j]] = [y[j], y[i]];
    yaz(y);
  }
  return (
    <div className="sm:col-span-2">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <Label className="text-[13px]">{etiket}</Label>
        <Button type="button" size="sm" variant="outline" onClick={() => yaz([...satirlar, ""])}>
          <Plus size={14} className="mr-1" /> Satır Ekle
        </Button>
      </div>
      {satirlar.length === 0 ? (
        <p className="text-[11.5px] leading-4 text-gray-500">{ipucu}</p>
      ) : (
        <>
          <div className="space-y-1.5">
            {satirlar.map((x, i) => (
              <div key={i} className="flex items-start gap-1">
                <span className="mt-2 w-4 shrink-0 text-center text-[12px] text-gray-400">
                  {satirlar.length > 1 ? "•" : ""}
                </span>
                <Textarea rows={2} className="flex-1" placeholder={yerTutucu}
                  value={x} onChange={(e) => yaz(satirlar.map((y, k) => (k === i ? e.target.value : y)))} />
                <div className="mt-1 flex shrink-0 items-center gap-0.5">
                  <button type="button" onClick={() => tasi(i, -1)} disabled={i === 0} title="Yukarı taşı"
                    className="rounded p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700 disabled:opacity-30">
                    <ChevronUp size={13} />
                  </button>
                  <button type="button" onClick={() => tasi(i, 1)} disabled={i === satirlar.length - 1}
                    title="Aşağı taşı"
                    className="rounded p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700 disabled:opacity-30">
                    <ChevronDown size={13} />
                  </button>
                  <button type="button" onClick={() => yaz(satirlar.filter((_, k) => k !== i))} title="Satırı sil"
                    className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600">
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
          <p className="mt-1 text-[11.5px] leading-4 text-gray-500">{ipucu}</p>
        </>
      )}
    </div>
  );
}
