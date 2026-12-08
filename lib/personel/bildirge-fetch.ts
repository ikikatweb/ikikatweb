// Personel işe giriş / işten çıkış BİLDİRGE takibi — muhasebenin cevabındaki SGK bildirge PDF'ini
// yakalayıp açık talebi ("bekliyor") kapatır. IMAP'ın izinli olduğu makinede (Türkiye IP) çalışır;
// Vercel mail sunucusuna bağlanamadığı için (bkz. lib/arvento/mail-fetch) bu kontrol de PC'de
// Görev Zamanlayıcı ile döner. scripts/personel-bildirge-sync.ts bu fonksiyonu çağırır.
//
// Posta kutuları firmalar tablosundaki SMTP kimliklerinden türetilir (muhasebe@ikikat / muhasebe@kadtem):
//   IMAP host = env BILDIRGE_IMAP_HOST || "mail.<kullanıcı-alan-adı>", port 993, kullanıcı+şifre = smtp_user/smtp_password.
// Cevap hangi kutuya düşerse düşsün (çapraz cevap oluyor) HER İKİ kutu da taranır; gönderen filtre DEĞİL.
// Eşleştirme TC ile: PDF metnindeki 11 haneli TC, "bekliyor" kaydının personel_tc'si ile eşleşir.
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { createClient } from "@supabase/supabase-js";

export type BildirgeSonuc = {
  taranan: number; // incelenen PDF sayısı
  eslesme: number; // kapatılan talep sayısı
  kapatilan: { ad: string; tip: "giris" | "cikis"; tc: string | null; kutu: string }[];
  uyari: string[];
};

// TC kontrol hanesi doğrulaması — toplu bildirgede kutucuklu haneler arasından doğru 11'liyi seçmek için.
import { tcGecerliMi } from "@/lib/utils/tc-kimlik";
// SGK sicil yardımcıları saf modülde (lib/personel/sicil) — IMAP/DB'siz, client de kullanır. Buradan re-export.
import { isyeriSicili, sicilDuz, sicilEslesir } from "@/lib/personel/sicil";
export { isyeriSicili, sicilCekirdek, sicilEslesir } from "@/lib/personel/sicil";

// Türkçe harfleri sadeleştirip büyük harfe çevir (PDF başlığı eşleştirmesi için — SGK formu Türkçe).
export function trUpper(s: string): string {
  return s
    .replace(/İ/g, "I").replace(/ı/g, "I").replace(/i/g, "I")
    .replace(/Ş/g, "S").replace(/ş/g, "S")
    .replace(/Ğ/g, "G").replace(/ğ/g, "G")
    .replace(/Ü/g, "U").replace(/ü/g, "U")
    .replace(/Ö/g, "O").replace(/ö/g, "O")
    .replace(/Ç/g, "C").replace(/ç/g, "C")
    .toUpperCase();
}


// ───────────────────────────────────────────────────────────────────────────────────────────
// PDF → SAYFA SAYFA yapılandırılmış bildirge okuma (pdfjs-dist; SGK e-bildirgeleri metin tabanlı).
//
// NEDEN SAYFA SAYFA: 08.12.2026'da muhasebe 15 kişinin işe giriş bildirgesini TEK PDF'te
// gönderdi ("niksar iş merkezi ... SgkiseGiris.pdf"). Eski kod bütün sayfaları tek metinde
// birleştirip TEK TC arıyordu; bu düzende TC'yi hiç bulamadığı için PDF'i SESSİZCE atladı —
// 15 talep "bekliyor"da kaldı ve kimse uyarılmadı.
//
// NEDEN KONUMDAN (x/y) OKUMA: toplu dökümde düz metin akışı işe yaramıyor —
//   • TC kutucuklu ve önünde komşu kutunun "0"ı aynı hizada duruyor: "0 4 2 1 1 8 3 9 4 8 0 0"
//     → 12 hane; düz metinde hangi 11'inin TC olduğu belli değil (kontrol hanesiyle seçilir).
//   • Tarihler "04/12/2026", doğum tarihi de "01/01/1986" → düz metinde ayırt edilemez
//     (tekil bildirgede doğum tarihi YYYY-MM-DD yazıldığı için tek aday kalıyordu).
//   • İşyeri sicili sıfırsız basılıyor ("4 4100 1 1 1072444 60 5 13 0") → isyeriSicili() tutmuyor.
// Her alan ETİKETİNİN satırından/altından okunur. Okunamayan alan null döner; TAHMİN EDİLMEZ.
// Not: dinamik import'ta specifier değişkende tutulur ki tsc modülü statik çözmeye çalışmasın.
type PdfOge = { s: string; u: string; x: number; y: number };

export type BildirgeSayfa = {
  sayfa: number;
  tip: "giris" | "cikis" | null; // sayfa başlığından (bildirge değilse null)
  tc: string | null;             // kontrol hanesi doğrulanmış
  olay: string | null;           // işe giriş / işten çıkış tarihi, YYYY-MM-DD
  sicil: string | null;          // SGK işyeri sicil no
  metin: string;                 // sayfanın düz metni (trUpper + boşluk teke inmiş)
};

async function pdfSayfalari(buf: Buffer): Promise<PdfOge[][]> {
  const spec = "pdfjs-dist/legacy/build/pdf.mjs";
  const pdfjs = await import(spec);
  const task = pdfjs.getDocument({ data: new Uint8Array(buf), useSystemFonts: true, isEvalSupported: false });
  const pdf = await task.promise;
  const sayfalar: PdfOge[][] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const c = await page.getTextContent();
    sayfalar.push((c.items as { str?: string; transform?: number[] }[])
      .map((it) => {
        const s = (it.str ?? "").trim();
        return { s, u: trUpper(s), x: it.transform?.[4] ?? 0, y: it.transform?.[5] ?? 0 };
      })
      .filter((o) => o.s.length > 0));
  }
  try { await pdf.cleanup(); } catch { /* sessiz: metin zaten alındı */ }
  return sayfalar;
}

function sayfaCoz(oge: PdfOge[], sayfa: number): BildirgeSayfa {
  const metin = trUpper(oge.map((o) => o.s).join(" ")).replace(/\s+/g, " ");
  const tip: "giris" | "cikis" | null =
    /SIGORTALI ISTEN AYRILIS BILDIRGE/.test(metin) ? "cikis"
      : /SIGORTALI ISE GIRIS BILDIRGE/.test(metin) ? "giris" : null;

  const etiket = (re: RegExp) => oge.find((o) => re.test(o.u)) ?? null;
  const satirda = (y: number, tol = 3) => oge.filter((o) => Math.abs(o.y - y) <= tol).sort((a, b) => a.x - b.x);
  // Etiketin ALTINDAKİ satırlar, yukarıdan aşağıya (en çok `derinlik` punto aşağısı).
  const altSatirlar = (y: number, derinlik: number) =>
    [...new Set(oge.map((o) => Math.round(o.y)))]
      .filter((v) => v < y - 0.5 && v > y - derinlik)
      .sort((a, b) => b - a)
      .map((v) => satirda(v));

  // TC: "(T.C.KİMLİK NUMARASI)" başlığının altındaki kutucuk satırı. Satırda 11'den fazla hane
  // olabiliyor (komşu kutunun hanesi aynı hizada) → 11'lik pencereler arasından KONTROL HANESİ
  // geçerli olan seçilir. Birden fazla geçerli pencere varsa null: tahmin yok.
  let tc: string | null = null;
  const tcBas = etiket(/T\.?\s?C\.?\s?KIMLIK NUMARASI/);
  if (tcBas) {
    for (const satir of altSatirlar(tcBas.y, 40)) {
      const haneler = satir.filter((o) => /^\d$/.test(o.s)).map((o) => o.s).join("");
      if (haneler.length < 11) continue;
      const adaylar = new Set<string>();
      for (let k = 0; k + 11 <= haneler.length; k++) {
        const pencere = haneler.slice(k, k + 11);
        if (tcGecerliMi(pencere)) adaylar.add(pencere);
      }
      if (adaylar.size === 1) { tc = [...adaylar][0]; break; }
    }
  }

  // OLAY TARİHİ: etiketin KENDİ satırında, sağındaki ilk tarih. Doğum tarihi başka satırda
  // olduğu için karışmaz. Etiket/konum bulunamazsa düz metin elemesine düşülür (olayTarihi).
  let olay: string | null = null;
  const tarihBas = tip === "cikis"
    ? etiket(/ISTEN AYRILIS TARIHI|ISTEN CIKIS TARIHI|ISTEN AYRILDIGI TARIH/)
    : etiket(/ISE BASLADIGI TARIH|ISE GIRIS TARIHI/);
  if (tarihBas) {
    const m = satirda(tarihBas.y).filter((o) => o.x > tarihBas.x)
      .map((o) => o.s.match(new RegExp(TARIH_KALIP)))
      .find((x): x is RegExpMatchArray => !!x);
    if (m) olay = tarihNormalize(m[1], m[2], m[3]);
  }
  if (!olay) olay = olayTarihi(metin, tip ?? undefined);

  // SİCİL: "SGK İŞYERİ SİCİL NUMARASI" başlığının altındaki, tamamı sayıdan oluşan ve içinde
  // 7 haneli grup (işyeri sıra no) bulunan satır. Bulunamazsa düz metin kalıbına düşülür.
  let sicil: string | null = null;
  const sicilBas = etiket(/SGK ISYERI SICIL NUMARASI/);
  if (sicilBas) {
    for (const satir of altSatirlar(sicilBas.y, 25)) {
      if (satir.length < 6 || !satir.every((o) => /^\d+$/.test(o.s))) continue;
      if (!satir.some((o) => o.s.length === 7)) continue;
      sicil = satir.map((o) => o.s).join(" ");
      break;
    }
  }
  if (!sicil) sicil = isyeriSicili(metin);

  return { sayfa, tip, tc, olay, sicil, metin };
}

// PDF'teki her sayfayı ayrı bildirge olarak çöz. Toplu dökümde her sayfa bir kişidir.
export async function bildirgeSayfalari(buf: Buffer): Promise<BildirgeSayfa[]> {
  return (await pdfSayfalari(buf)).map((o, i) => sayfaCoz(o, i + 1));
}

const tcNorm = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

// DD.MM.YYYY / DD/MM/YYYY / DD-MM-YYYY → YYYY-MM-DD (bekleyen kaydın islem_tarihi formatı)
function tarihNormalize(g: string, a: string, y: string): string {
  return `${y}-${a.padStart(2, "0")}-${g.padStart(2, "0")}`;
}
// YYYY-MM-DD → DD.MM.YYYY (kullanıcıya gösterim). Geçersizse olduğu gibi döndür.
function ymdToTr(s: string | null | undefined): string {
  const m = (s ?? "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : (s ?? "?");
}
// Bildirgedeki gerçek OLAY tarihini (işe giriş / işten çıkış tarihi) çıkar.
//
// İKİ AYRI PDF DÜZENİ var; ikisi de SGK'dan çıkıyor ama metin olarak bambaşka:
//
//   A) YAYGIN OLAN ("<TC>_iseGiris.pdf" / "<TC>_ayrilis.pdf"): PDF'te önce bütün ETİKETLER
//      art arda, SONRA bütün DEĞERLER gelir. Etiketin yanında değeri yoktur. Doğum tarihi
//      burada YYYY-MM-DD yazılır, yani DD.MM.YYYY aramasına hiç takılmaz.
//
//   B) "REFERANS KODU"LU DÜZEN (muhasebe e-Devlet'ten dökünce): etiket ve değer YAN YANA,
//      doğum tarihi de DD.MM.YYYY. Eski kod bu düzeni hiç görmemişti; 07.12.2026'da bir
//      giriş bildirgesinde DOĞUM TARİHİNİ işe giriş tarihi sanıp "tarih uyuşmuyor,
//      düzelteyim mi?" dedi. Kullanıcı "düzelt" deseydi doğru giriş tarihi altmışlı
//      yıllara çekilecekti.
//
// Sıra:
//   1) ETİKETİNE BİTİŞİK değer varsa o alınır (B düzeni kesin çözülür).
//   2) Yoksa eleme: belge tanzim tarihi HEP saatlidir ("07.12.2026 09:56:49"), boilerplate
//      HEP "01.10.2008 TARIHINDEN ONCE...", doğum tarihi de etiketinin hemen ardındadır.
//   3) Elemeden GERİYE TEK TARİH kalmazsa null döner — tahmin YOK. Çağıran taraf o zaman
//      "tarih PDF'ten okunamadı" diyip TC+tip+sicil ile eşleştirir; yanlış bir tarihle
//      sahte "düzelteyim mi?" önerisi çıkarmaz.
//
// `norm`: trUpper'dan geçmiş, boşluğu teke inmiş metin.
const TARIH_KALIP = String.raw`(\d{1,2})[.\/](\d{1,2})[.\/](\d{4})`;
// Etiket ile değeri arasında alan numarası/iki nokta olabilir; arada BAŞKA bir sayı olamaz.
const ETIKETLER: Record<"giris" | "cikis", RegExp[]> = {
  giris: [
    new RegExp(`ISE BASLADIGI TARIH[^0-9]{0,6}${TARIH_KALIP}`),
    new RegExp(`ISE GIRIS TARIHI[^0-9]{0,6}${TARIH_KALIP}`),
  ],
  cikis: [
    new RegExp(`ISTEN AYRILIS TARIHI[^0-9]{0,6}${TARIH_KALIP}`),
    new RegExp(`ISTEN CIKIS TARIHI[^0-9]{0,6}${TARIH_KALIP}`),
  ],
};

export function olayTarihi(norm: string, tip?: "giris" | "cikis"): string | null {
  // 1) Etiketine bitişik değer
  for (const kalip of (tip ? ETIKETLER[tip] : [])) {
    const m = norm.match(kalip);
    if (m) return tarihNormalize(m[1], m[2], m[3]);
  }

  // 2) Eleme
  const adaylar: string[] = [];
  const EK_KALIP = String.raw`(\s+\d{1,2}[:.]\d{2}|\s+TARIHINDE\w*)?`;
  for (const m of norm.matchAll(new RegExp(TARIH_KALIP + EK_KALIP, "g"))) {
    if (m[4]) continue; // saat (belge tanzim tarihi) veya "TARIHINDE..." (boilerplate)
    // Doğum tarihi: etiketi hemen önündeyse olay tarihi değildir (B düzeni).
    const onek = norm.slice(Math.max(0, (m.index ?? 0) - 24), m.index ?? 0);
    if (/DOGUM TARIHI[^0-9]{0,6}$/.test(onek)) continue;
    adaylar.push(tarihNormalize(m[1], m[2], m[3]));
  }
  const uniq = [...new Set(adaylar)];
  // 3) Tek tarih kaldıysa odur; birden fazlaysa TAHMİN ETME.
  return uniq.length === 1 ? uniq[0] : null;
}

// kesin: sicil, talebin KENDİ işlem tarihine birebir uyan atamadan bulunduysa true.
// En güncel atamaya düşüldüyse false — o sicil ile "tutmuyor" diye karar VERİLMEZ.
type SicilCozum = { santiyeId: string | null; sicil: string | null; kesin: boolean };

// Açık talepleri tara, muhasebe kutularındaki bildirge PDF'lerini oku, eşleşenleri kapat.
export async function tarayVeKapat(gun = 7): Promise<BildirgeSonuc> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase yapılandırması eksik (URL / SERVICE_ROLE_KEY).");
  const supabase = createClient(url, key);

  // Kişinin bu işleme (giriş/çıkış) ait ŞANTİYESİNİ ve o şantiyenin iscilik_takibi.sicil_no'sunu bul.
  //
  // ÖNCE KAYDIN KENDİ ŞANTİYESİ (personel_islem_takip.santiye_id): mail atılırken yazılır,
  // en güvenilir kaynaktır ve TC yanlış girilmiş olsa bile doğrudur.
  //
  // Yazılı değilse (eski kayıt) eski yol: TC → personel → personel_atama_gecmisi → santiye_id.
  // Atama, giriş için baslangic_tarihi, çıkış için bitis_tarihi == islem_tarihi olanla eşlenir;
  // tarih tutmazsa en güncel atamaya düşülür. Bu yol TAHMİNDİR: kişi aynı gün iki şantiyeye
  // atandıysa limit(1) rastgele birini getirir ve sicil karşılaştırması yanlış işyerine bakar
  // (05.12.2026'da ana ekranda aynı hata görüldü). Bu yüzden kolon dolu olduğunda kullanılmaz.
  const santiyeSiciliBul = async (
    tc: string | null, tip: "giris" | "cikis", islemTarihi: string | null, kayitSantiyeId?: string | null,
  ): Promise<SicilCozum> => {
    if (kayitSantiyeId) {
      const { data: itk } = await supabase.from("iscilik_takibi")
        .select("sicil_no").eq("santiye_id", kayitSantiyeId).maybeSingle();
      // kesin: şantiye tahminden değil kaydın kendisinden geldi.
      return { santiyeId: kayitSantiyeId, sicil: (itk as { sicil_no?: string | null } | null)?.sicil_no ?? null, kesin: true };
    }
    const tcn = sicilDuz(tc);
    if (tcn.length !== 11) return { santiyeId: null, sicil: null, kesin: false };
    const { data: p } = await supabase.from("personel").select("id").eq("tc_kimlik_no", tcn).maybeSingle();
    const personelId = (p as { id?: string } | null)?.id;
    if (!personelId) return { santiyeId: null, sicil: null, kesin: false };
    const alan = tip === "cikis" ? "bitis_tarihi" : "baslangic_tarihi";
    let santiyeId: string | null = null;
    let kesin = false;
    if (islemTarihi) {
      const { data: at } = await supabase.from("personel_atama_gecmisi")
        .select("santiye_id").eq("personel_id", personelId).eq(alan, islemTarihi).limit(1).maybeSingle();
      santiyeId = (at as { santiye_id?: string } | null)?.santiye_id ?? null;
      kesin = !!santiyeId;
    }
    if (!santiyeId) {
      const { data: ats } = await supabase.from("personel_atama_gecmisi")
        .select("santiye_id").eq("personel_id", personelId).order("baslangic_tarihi", { ascending: false }).limit(1);
      santiyeId = (ats as { santiye_id?: string }[] | null)?.[0]?.santiye_id ?? null;
    }
    if (!santiyeId) return { santiyeId: null, sicil: null, kesin: false };
    const { data: it } = await supabase.from("iscilik_takibi")
      .select("sicil_no").eq("santiye_id", santiyeId).maybeSingle();
    return { santiyeId, sicil: (it as { sicil_no?: string | null } | null)?.sicil_no ?? null, kesin };
  };

  // Aynı talep bir turda birkaç kez sorulabiliyor — tur boyunca sonucu sakla.
  const sicilOnbellek = new Map<string, SicilCozum>();
  const sicilCoz = async (
    tc: string | null, tip: "giris" | "cikis", islemTarihi: string | null, kayitSantiyeId?: string | null,
  ): Promise<SicilCozum> => {
    const anahtar = `${sicilDuz(tc)}|${tip}|${islemTarihi ?? ""}|${kayitSantiyeId ?? ""}`;
    const onbellekte = sicilOnbellek.get(anahtar);
    if (onbellekte) return onbellekte;
    const cozum = await santiyeSiciliBul(tc, tip, islemTarihi, kayitSantiyeId);
    sicilOnbellek.set(anahtar, cozum);
    return cozum;
  };

  const kapatilan: BildirgeSonuc["kapatilan"] = [];
  const uyari: string[] = [];

  // 1) Açık talepler (TC'si olanlar — eşleştirme TC + tip + TARİH ile yapılır)
  const { data: acik, error: acikErr } = await supabase
    .from("personel_islem_takip")
    .select("id, personel_ad, personel_tc, tip, islem_tarihi, gonderim_tarihi, santiye_id")
    .eq("durum", "bekliyor");
  if (acikErr) throw new Error("Açık talepler okunamadı: " + acikErr.message);
  const bekleyen = (acik ?? []).filter((r) => tcNorm(r.personel_tc).length === 11) as {
    id: string; personel_ad: string; personel_tc: string | null; tip: "giris" | "cikis";
    islem_tarihi: string | null; gonderim_tarihi: string | null; santiye_id: string | null;
  }[];
  if (bekleyen.length === 0) return { taranan: 0, eslesme: 0, kapatilan, uyari: ["Bekleyen talep yok."] };

  // 2) Posta kutuları — firmalar SMTP kimliklerinden türet, kullanıcıya göre tekilleştir
  const { data: firmalar } = await supabase
    .from("firmalar")
    .select("smtp_user, smtp_password")
    .not("smtp_user", "is", null).not("smtp_password", "is", null);
  const kutuMap = new Map<string, { user: string; pass: string; host: string; etiket: string }>();
  for (const f of firmalar ?? []) {
    const user = (f.smtp_user ?? "").trim();
    const pass = f.smtp_password ?? "";
    if (!user || !pass || kutuMap.has(user.toLowerCase())) continue;
    const alan = user.split("@")[1] ?? "";
    const host = (process.env.BILDIRGE_IMAP_HOST || (alan ? `mail.${alan}` : "")).trim();
    if (!host) continue;
    kutuMap.set(user.toLowerCase(), { user, pass, host, etiket: (alan.split(".")[0] || user) });
  }
  if (kutuMap.size === 0) return { taranan: 0, eslesme: 0, kapatilan, uyari: ["IMAP kutusu bulunamadı (firmalar SMTP boş)."] };

  const port = parseInt(process.env.BILDIRGE_IMAP_PORT ?? "993", 10);
  // TARAMA PENCERESİ: en eski AÇIK talebin gönderim gününden geriye bakmaya gerek yok — o tarihten
  // önce gelen mailler zaten hiçbir açık talebe cevap olamaz. Böylece hem gereksiz mail okunmaz hem
  // de eski bildirgelerin yeni taleplere eşleşme ihtimali baştan ortadan kalkar.
  // (Gönderim tarihi olmayan kayıt varsa güvenli tarafta kalıp klasik `gun` penceresi kullanılır.)
  const varsayilanSince = new Date(Date.now() - gun * 86400000);
  const gonderimGunleri = bekleyen.map((r) => r.gonderim_tarihi).filter((g): g is string => !!g);
  const hepsindeGonderimVar = gonderimGunleri.length === bekleyen.length && gonderimGunleri.length > 0;
  const enEskiGonderim = hepsindeGonderimVar
    ? new Date(gonderimGunleri.reduce((a, b) => (a < b ? a : b)) + "T00:00:00")
    : null;
  const since = enEskiGonderim && enEskiGonderim > varsayilanSince ? enEskiGonderim : varsayilanSince;
  let taranan = 0;

  // 3) Her kutuyu tara
  for (const kutu of kutuMap.values()) {
    const client = new ImapFlow({
      host: kutu.host, port, secure: port === 993,
      auth: { user: kutu.user, pass: kutu.pass },
      logger: false,
      // Paylaşımlı hosting sertifikası (*.natrohost.com) alan adıyla eşleşmeyebilir → doğrulamayı gevşet.
      tls: { rejectUnauthorized: false },
    });
    try {
      await client.connect();
      const lock = await client.getMailboxLock("INBOX");
      try {
        // ── ARTIMLI OKUMA ────────────────────────────────────────────────────────────
        // Her tur aynı pencereyi baştan indirmek yerine, kutu başına en son işlenen
        // UID'den sonrasını okuruz. 30 dk'da bir dönerken günde ~9.600 mail indiriliyordu;
        // 5 dakikaya çekilince ~57.600 olacaktı ve posta sunucusunu zorlayacaktı.
        //
        // Güvenlik ağı: saatte bir TAM pencere taranır. Bildirge, talep oluşturulmadan
        // ÖNCE gelmiş olsa bile (muhasebe erken yollarsa) o turda yakalanır.
        // UIDVALIDITY değişmişse sunucu kutuyu yeniden numaralandırmıştır → durum sıfırlanır.
        const { data: durumRow } = await supabase
          .from("bildirge_imap_durum").select("uid_validity, son_uid, son_tam_tarama")
          .eq("kutu", kutu.user.toLowerCase()).maybeSingle();
        const durum = durumRow as { uid_validity: number | null; son_uid: number | null; son_tam_tarama: string | null } | null;

        // imapflow uidValidity'yi bigint olarak tiplemiş — karşılaştırma için number'a çeviriyoruz.
        const kutuBilgi = client.mailbox as unknown as { uidValidity?: bigint | number } | false;
        const uidValidity = kutuBilgi && typeof kutuBilgi === "object" ? Number(kutuBilgi.uidValidity ?? 0) : 0;
        const tamTaramaYasi = durum?.son_tam_tarama
          ? Date.now() - new Date(durum.son_tam_tarama).getTime()
          : Infinity;
        const tamTara =
          !durum?.son_uid ||
          (uidValidity > 0 && Number(durum.uid_validity) !== uidValidity) ||
          tamTaramaYasi > 60 * 60 * 1000;

        let secili: number[] | string;
        let uidModu = false;
        if (tamTara) {
          const seqs = await client.search({ since });
          secili = (Array.isArray(seqs) ? seqs : []).slice(-250); // son mailler (üst sınır)
          if ((secili as number[]).length === 0) {
            // Taranacak mail yok ama tam tarama yapıldı sayılır — saat sıfırlansın.
            await supabase.from("bildirge_imap_durum").upsert({
              kutu: kutu.user.toLowerCase(), uid_validity: uidValidity,
              son_uid: durum?.son_uid ?? null, son_tam_tarama: new Date().toISOString(),
              guncellendi: new Date().toISOString(),
            }, { onConflict: "kutu" });
            continue;
          }
        } else {
          secili = `${Number(durum!.son_uid) + 1}:*`; // yalnız yeni gelenler
          uidModu = true;
        }

        let enBuyukUid = Number(durum?.son_uid ?? 0);
        for await (const msg of client.fetch(secili, { source: true, uid: true }, uidModu ? { uid: true } : undefined)) {
          if (typeof msg.uid === "number" && msg.uid > enBuyukUid) enBuyukUid = msg.uid;
          if (!msg.source) continue;
          let parsed;
          try { parsed = await simpleParser(msg.source as Buffer); } catch { continue; }
          // Mailin geliş günü (YEREL saat, YYYY-MM-DD) — aşağıdaki "talep gönderildikten sonra
          // gelmiş olmalı" kapısı için. UTC'ye çevirmiyoruz: gece yarısına yakın gelen mail bir
          // önceki güne kaymasın.
          const mailGunu = parsed.date
            ? `${parsed.date.getFullYear()}-${String(parsed.date.getMonth() + 1).padStart(2, "0")}-${String(parsed.date.getDate()).padStart(2, "0")}`
            : null;
          const pdfEkler = (parsed.attachments ?? []).filter(
            (a) => /\.pdf$/i.test(a.filename ?? "") || /pdf/i.test(a.contentType ?? ""),
          );
          if (pdfEkler.length === 0) continue;
          const gonderen = (parsed.from?.value?.[0]?.address ?? "").toLowerCase();
          // ZAMAN KAPISI: bildirge, talebin muhasebeye GÖNDERİLDİĞİ günde ya da SONRASINDA gelmiş
          // olmalı. Aksi halde aynı kişinin ESKİ bildirgesi (ör. 12.08'de gelen çıkış bildirgesi)
          // bugün açılan talebe eşleşip "tarih uyuşmuyor" uyarısı üretiyordu — cevap gelmeden
          // uyuşmazlık çıkıyordu. Mail tarihi okunamazsa kapı uygulanmaz (eski davranış).
          const zamanUygun = (r: { gonderim_tarihi: string | null }) =>
            !mailGunu || !r.gonderim_tarihi || mailGunu >= String(r.gonderim_tarihi).slice(0, 10);

          // TEK BİLDİRGEYİ İŞLE. Toplu PDF'te her sayfa için bir kez çağrılır; tekil PDF'te bir kez.
          // `pdfAd` kullanıcıya gösterilen kaynak (toplu dökümde "dosya.pdf (3. sayfa)").
          const bildirgeIsle = async (
            k: { tip: "giris" | "cikis"; tc: string; olay: string | null; sicil: string | null; metin: string },
            pdfAd: string,
          ) => {
            const { tip, tc: tcFn, olay, sicil: sicilBildirge } = k;
            const adaylar = bekleyen.filter(
              (r) => r.tip === tip && tcNorm(r.personel_tc) === tcFn && zamanUygun(r),
            );

            if (adaylar.length === 0) {
              // TC TUTMADI. Eskiden burada sessizce atlanıyordu; talebindeki TC hatalı girilmişse
              // bildirge asla eşleşmiyor ve kimse fark etmiyordu (11.09.2026, Fatih SOYLU).
              //
              // Kişiyi bildirgedeki TC ile personel kartından buluruz; aynı İSİMDE bekleyen bir
              // talep varsa ve TC'si farklıysa, talepteki TC yanlış demektir → kullanıcıya sor.
              // İsim PDF'ten okunmaya ÇALIŞILMAZ: personel kartı zaten doğru TC'yi taşıyor.
              const { data: kisi } = await supabase
                .from("personel").select("ad_soyad").eq("tc_kimlik_no", tcFn).maybeSingle();
              const kisiAd = (kisi as { ad_soyad?: string } | null)?.ad_soyad ?? null;
              if (!kisiAd) return;

              const adEsit = (a: string | null, b: string | null) =>
                !!a && !!b && trUpper(a).replace(/\s+/g, " ").trim() === trUpper(b).replace(/\s+/g, " ").trim();
              const tcAdaylar = bekleyen.filter(
                (r) => r.tip === tip && adEsit(r.personel_ad, kisiAd)
                  && tcNorm(r.personel_tc) !== tcFn && zamanUygun(r),
              );
              // Birden fazlaysa hangisinin kastedildiği belirsiz — dokunma, yanlış kaydı bozmayalım.
              if (tcAdaylar.length !== 1) return;

              const hedef = tcAdaylar[0];

              // SİCİL ÇAPRAZ KONTROLÜ (01.12.2026): bu kol da yanlış firmanın kaydına
              // yazabiliyordu. Kişinin iki firmada birden çıkışı varsa ve biri kapanmışsa,
              // geriye kalan TEK açık talep öbür firmanınki olur ve isim eşleşmesi onu seçer.
              // Kayıttaki TC hatalı olduğu için şantiyeyi BİLDİRGEDEKİ TC ile, kaydın kendi
              // işlem tarihinden çözeriz. Kesin çözülüyor ve sicil tutmuyorsa bu bildirge
              // başka işyerine ait → o kayda DOKUNMA (sessiz değil, uyarıya düşer).
              if (sicilBildirge) {
                const cTc = await sicilCoz(tcFn, tip, hedef.islem_tarihi, hedef.santiye_id);
                if (cTc.kesin && sicilDuz(cTc.sicil).length > 0 && !sicilEslesir(cTc.sicil, sicilBildirge)) {
                  uyari.push(`${hedef.personel_ad} (${tip === "giris" ? "giriş" : "çıkış"}): bildirgedeki işyeri sicili (${sicilBildirge}) bu talebin işyeriyle tutmuyor — TC uyarısı yazılmadı.`);
                  return;
                }
              }

              const not = `Bildirgedeki TC (${tcFn}) kayıttaki TC (${hedef.personel_tc ?? "—"}) ile uyuşmuyor. `
                + `Personel kartında ${tcFn} yazıyor; kayıttaki TC hatalı girilmiş olabilir. Düzelteyim mi?`;
              await supabase.from("personel_islem_takip").update({
                uyusmazlik: not, uyusmazlik_tip: "tc", bildirge_tc: tcFn,
                cevap_pdf_ad: pdfAd || null, cevap_kutu: kutu.etiket, cevap_gonderen: gonderen || null,
              }).eq("id", hedef.id).eq("durum", "bekliyor");
              uyari.push(`${hedef.personel_ad}: ${not}`);
              return;
            }

            taranan++;

            // ── SİCİL ÖN ELEMESİ (01.12.2026) ───────────────────────────────────────────────
            // Sicil eskiden YALNIZ tarih teyidi geçtikten sonra bakılıyordu. Aynı kişiye aynı
            // gün İKİ ayrı firmadan çıkış verilebiliyor ve bildirge PDF'inin adı yalnız TC
            // taşıdığı için, bir firmanın bildirgesi öbür firmanın kaydıyla karşılaştırılıyordu.
            // Ölçülen olay (01.12.2026): kapanmış bir çıkışın bildirgesi saatlik TAM TARAMADA
            // yeniden okundu; o kayıt kapalı olduğu için aynı TC'ye açık tek çıkış DİĞER
            // firmanınki kaldı ve ona "tarih uyuşmuyor, düzelteyim mi?" yazıldı. Kullanıcı
            // "düzelt" deseydi doğru çıkış tarihi bozulacaktı.
            //
            // Bu yüzden sicil TARİHTEN ÖNCE okunur: bildirgedeki işyeri sicili hangi talebin
            // şantiyesine aitse yalnız o talep aday kalır; tutmuyorsa O KAYDA HİÇ DOKUNULMAZ
            // (sessiz de geçilmez, uyarı listesine düşer).
            //
            // Eleme yalnız KESİN bilgiyle yapılır: talebin kendi işlem tarihine birebir uyan
            // atamadan çıkan sicil. En güncel atamaya düşülmüşse (muhasebe tarihi farklı girmiş
            // olabilir) sicil "doğrulanamadı" sayılır ve aday elenmez — yoksa muhasebenin geç
            // girdiği GERÇEK tarih uyuşmazlıkları sessizce kaybolurdu.
            let adaylarSicilli = adaylar;
            if (sicilBildirge) {
              const tutan: typeof adaylar = [];
              const dogrulanamayan: typeof adaylar = [];
              for (const r of adaylar) {
                const c = await sicilCoz(r.personel_tc, tip, r.islem_tarihi, r.santiye_id);
                if (!c.kesin || sicilDuz(c.sicil).length === 0) dogrulanamayan.push(r);
                else if (sicilEslesir(c.sicil, sicilBildirge)) tutan.push(r);
              }
              adaylarSicilli = tutan.length > 0 ? tutan : dogrulanamayan;
              if (adaylarSicilli.length === 0) {
                // Bu bildirge açık taleplerin hiçbirine ait değil — büyük olasılıkla zaten
                // kapanmış bir işlemin bildirgesi yeniden okundu. Sessiz geçmiyoruz ama
                // YANLIŞ KAYDA DA DOKUNMUYORUZ.
                uyari.push(`${adaylar[0].personel_ad} (${tip === "giris" ? "giriş" : "çıkış"}): bildirgedeki işyeri sicili (${sicilBildirge}) açık taleplerin sicilleriyle tutmuyor — hiçbir kayda işlenmedi.`);
                return;
              }
            }

            // TARİH TEYİDİ: bizim gönderdiğimiz islem_tarihi, bildirgedeki OLAY tarihiyle tutmalı.
            let aday = olay ? (adaylarSicilli.find((r) => r.islem_tarihi === olay) ?? null) : null;
            if (!aday) {
              if (!olay) {
                // Tarih okunamadı → dosya adı TC+tip'i, sicil de işyerini doğruladığı için kapat (uyar)
                aday = adaylarSicilli[0];
                uyari.push(`${adaylarSicilli[0].personel_ad} (${tip === "giris" ? "giriş" : "çıkış"}): tarih PDF'ten okunamadı, TC+tip${sicilBildirge ? "+sicil" : ""} ile eşleştirildi.`);
              } else {
                const tarihsiz = adaylarSicilli.find((r) => !r.islem_tarihi);
                if (tarihsiz) {
                  aday = tarihsiz; // kaydımızda tarih yok → doğrulayamayız, kabul et
                } else {
                  // Tip+TC(+sicil) uyuyor ama TARİH tutmuyor (muhasebe geç girmiş olabilir) → KAPATMA;
                  // uyuşmazlığı + bildirgedeki tek resmi tarihi yaz → ana sayfada "düzelt?" butonu çıksın.
                  const hedef = adaylarSicilli[0];
                  const not = `Muhasebe işlemi geç girmiş olabilir: gelen ${tip === "giris" ? "giriş" : "çıkış"} bildirgesindeki tarih (${ymdToTr(olay)}) sizin kaydınızla (${ymdToTr(hedef.islem_tarihi)}) uyuşmuyor. Düzeltmek ister misiniz?`;
                  await supabase.from("personel_islem_takip")
                    .update({ uyusmazlik: not, uyusmazlik_tip: "tarih", bildirge_tarihi: olay }).eq("id", hedef.id).eq("durum", "bekliyor");
                  uyari.push(`${hedef.personel_ad}: ${not}`);
                  return;
                }
              }
            }
            // ── SİCİL DOĞRULAMA ──────────────────────────────────────────────────────────────────
            // Tarih teyidi geçti, kapatmak üzereyiz. Son kontrol: bildirgedeki İŞYERİ SİCİL NO, kişinin
            // şantiyesinin iscilik_takibi.sicil_no'su ile tutmalı. Tutmuyor/boş/okunamıyorsa KAPATMA →
            // ana sayfada "devam edeyim mi?" sorusu bırak (kullanıcı onaylayınca /api/.../onayla kapatır).
            const cozum = await sicilCoz(aday.personel_tc, tip, aday.islem_tarihi, aday.santiye_id);
            const sicilKaydiVar = sicilDuz(cozum.sicil).length > 0;
            if (!sicilBildirge) {
              await supabase.from("personel_islem_takip").update({
                uyusmazlik: "Bildirgede işyeri sicil numarası okunamadı. Yine de kapatayım mı?",
                uyusmazlik_tip: "sicil_yok", cevap_sicil: null, sicil_santiye_id: cozum.santiyeId,
                cevap_pdf_ad: pdfAd || null, cevap_kutu: kutu.etiket, cevap_gonderen: gonderen || null,
              }).eq("id", aday.id).eq("durum", "bekliyor");
              uyari.push(`${aday.personel_ad} (${tip === "giris" ? "giriş" : "çıkış"}): bildirgeden sicil okunamadı.`);
              return;
            }
            if (!sicilKaydiVar) {
              await supabase.from("personel_islem_takip").update({
                uyusmazlik: `İşçilik takibinde sicil numarası yazılı değil. Bildirgedeki sicil: ${sicilBildirge}. Devam edeyim mi?`,
                uyusmazlik_tip: "sicil_yok", cevap_sicil: sicilBildirge, sicil_santiye_id: cozum.santiyeId,
                cevap_pdf_ad: pdfAd || null, cevap_kutu: kutu.etiket, cevap_gonderen: gonderen || null,
              }).eq("id", aday.id).eq("durum", "bekliyor");
              uyari.push(`${aday.personel_ad} (${tip === "giris" ? "giriş" : "çıkış"}): işçilik takibinde sicil yok.`);
              return;
            }
            if (!sicilEslesir(cozum.sicil, sicilBildirge)) {
              await supabase.from("personel_islem_takip").update({
                uyusmazlik: `İşçilik takibindeki sicil (${cozum.sicil}) ile bildirgedeki sicil (${sicilBildirge}) tutmuyor. Devam edeyim mi?`,
                uyusmazlik_tip: "sicil_farkli", cevap_sicil: sicilBildirge, sicil_santiye_id: cozum.santiyeId,
                cevap_pdf_ad: pdfAd || null, cevap_kutu: kutu.etiket, cevap_gonderen: gonderen || null,
              }).eq("id", aday.id).eq("durum", "bekliyor");
              uyari.push(`${aday.personel_ad} (${tip === "giris" ? "giriş" : "çıkış"}): sicil uyuşmuyor (${cozum.sicil} ≠ ${sicilBildirge}).`);
              return;
            }
            // Sicil tutuyor → normal kapat.
            const { error: updErr } = await supabase
              .from("personel_islem_takip")
              .update({
                durum: "tamamlandi",
                cevap_tarihi: new Date().toISOString(),
                cevap_pdf_ad: pdfAd || null,
                cevap_kutu: kutu.etiket,
                cevap_gonderen: gonderen || null,
                cevap_sicil: sicilBildirge,
                uyusmazlik: null, uyusmazlik_tip: null, bildirge_tarihi: null, sicil_santiye_id: null, // önceki uyuşmazlık işaretleri temizlenir
              })
              .eq("id", aday.id).eq("durum", "bekliyor");
            if (!updErr) {
              kapatilan.push({ ad: aday.personel_ad, tip, tc: aday.personel_tc, kutu: kutu.etiket });
              const idx = bekleyen.indexOf(aday);
              if (idx >= 0) bekleyen.splice(idx, 1); // aynı çalıştırmada tekrar eşleşmesin
            }
          };

          for (const ek of pdfEkler) {
            // DOSYA ADI İPUCU: SGK bildirgesi çoğu zaman "<TC>_ayrilis.pdf" / "<TC>_iseGiris.pdf"
            // biçiminde gelir (muhasebe sonuna isim eklese de TC + tip kalır).
            const fn = ek.filename ?? "";
            const fnUp = trUpper(fn);
            const tcFn = tcNorm((fn.match(/\d{11}/) ?? [])[0]);
            const tipFn: "giris" | "cikis" | null =
              /AYRIL|ISTEN|CIKIS/.test(fnUp) ? "cikis" : (/GIRIS|ISE/.test(fnUp) ? "giris" : null);

            // PDF HER ZAMAN AÇILIR ve SAYFA SAYFA çözülür. Eskiden dosya adı TC+tip verdiğinde
            // içerik hiç okunmuyordu; 08.12.2026'da gelen 15 sayfalık TOPLU bildirge bu yüzden
            // tek kişi sanılıp (aslında TC'si de okunamadığı için) sessizce atlanmıştı.
            let sayfalar: BildirgeSayfa[];
            try { sayfalar = await bildirgeSayfalari(ek.content as Buffer); }
            catch (e) {
              // Okunamayan PDF: bildirge olma ihtimali varsa SESSİZ GEÇMEYİZ.
              if (tipFn || /BILDIRGE/.test(fnUp)) {
                uyari.push(`PDF okunamadı (${fn || "?"}): ${e instanceof Error ? e.message : String(e)}`);
              }
              continue;
            }

            // İŞLENECEK BİLDİRGELER. Başlığı "SİGORTALI İŞE GİRİŞ / İŞTEN AYRILIŞ BİLDİRGESİ" olan
            // her SAYFA ayrı bir kişidir. Başlık taşımayan PDF'ler (BORDRO / ÜCRET PUSULASI gibi
            // onlarca TC içeren toplu dökümler) hiç işlenmez — yanlış eşleşme olmasın.
            const bildirgeSayfa = sayfalar.filter((s) => s.tip !== null);
            const kayitlar: { tip: "giris" | "cikis"; tc: string; olay: string | null; sicil: string | null; metin: string; pdfAd: string }[] = [];

            if (bildirgeSayfa.length > 1) {
              // TOPLU DÖKÜM: her sayfa kendi TC'si ile işlenir (dosya adındaki TC yok sayılır).
              for (const s of bildirgeSayfa) {
                if (!s.tc) {
                  uyari.push(`${fn || "ek"} — ${s.sayfa}. sayfa bildirge ama TC okunamadı, bu sayfa işlenmedi.`);
                  continue;
                }
                kayitlar.push({ tip: s.tip!, tc: s.tc, olay: s.olay, sicil: s.sicil, metin: s.metin, pdfAd: `${fn} (${s.sayfa}. sayfa)` });
              }
            } else if (bildirgeSayfa.length === 1) {
              // TEKİL BİLDİRGE. Tip belgenin kendi başlığından alınır (dosya adı yanıltabilir).
              const s = bildirgeSayfa[0];
              // Dosya adındaki TC ile belgedeki TC çelişiyorsa yanlış ek gönderilmiş olabilir → dokunma.
              if (tcFn.length === 11 && s.tc && s.tc !== tcFn) {
                uyari.push(`${fn}: dosya adındaki TC (${tcFn}) ile bildirgedeki TC (${s.tc}) farklı — işlenmedi.`);
                continue;
              }
              const tc = s.tc ?? (tcFn.length === 11 ? tcFn : null);
              if (!tc) {
                uyari.push(`${fn || "ek"}: bildirge ama TC okunamadı — işlenmedi.`);
                continue;
              }
              kayitlar.push({ tip: s.tip!, tc, olay: s.olay, sicil: s.sicil, metin: s.metin, pdfAd: fn });
            } else if (tipFn && tcFn.length === 11) {
              // Başlık okunamadı (ör. metinsiz/taranmış PDF) ama dosya adı TC+tip veriyor → eski yol:
              // bütün sayfaların metni birlikte değerlendirilir.
              const hepsi = sayfalar.map((s) => s.metin).join(" ");
              kayitlar.push({ tip: tipFn, tc: tcFn, olay: olayTarihi(hepsi, tipFn), sicil: isyeriSicili(hepsi), metin: hepsi, pdfAd: fn });
            }

            for (const k of kayitlar) await bildirgeIsle(k, k.pdfAd);
          }
        }
        // Bu kutu için ilerlemeyi kaydet
        await supabase.from("bildirge_imap_durum").upsert({
          kutu: kutu.user.toLowerCase(),
          uid_validity: uidValidity,
          son_uid: enBuyukUid > 0 ? enBuyukUid : (durum?.son_uid ?? null),
          son_tam_tarama: tamTara ? new Date().toISOString() : (durum?.son_tam_tarama ?? null),
          guncellendi: new Date().toISOString(),
        }, { onConflict: "kutu" });
      } finally { lock.release(); }
      await client.logout();
    } catch (e) {
      uyari.push(`${kutu.etiket} kutusu: ${e instanceof Error ? e.message : String(e)}`);
      try { await client.logout(); } catch { /* sessiz */ }
    }
  }

  return { taranan, eslesme: kapatilan.length, kapatilan, uyari };
}
