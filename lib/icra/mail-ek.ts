// MAİL EKİ Mİ, GÖVDEYE GÖMÜLÜ GÖRSEL Mİ? — tek yerde (30.11.2026).
//
// NİYE: muhasebenin cevabında iki "ek" geliyordu — antet.png (imzadaki logo) ve
// "güncelleme ASIM AYKUT.docx" (asıl belge). Ayrım yalnız `cid` var mı diye
// yapılıyordu; Gmail GERÇEK EKE DE cid veriyor (`f_...`), bu yüzden belge ek
// listesinde HİÇ GÖRÜNMEDİ. Kullanıcı "cevabı oku dedim, 2 eki göremiyorum"
// dedi — mail panelde duruyordu ama belgeye ulaşılamıyordu.
//
// ÖLÇÜ ÜÇ ADIM:
//   1) Görsel olmayan dosya (docx/pdf/xlsx…) HER ZAMAN ektir. Kimse Word belgesini
//      mailin gövdesine gömmez.
//   2) Gmail'in `f_` ön ekli cid'i "kullanıcının eklediği dosya" demek; `ii_` ise
//      gövdeye gömülü görsel. Görselse bile `f_` ek sayılır (fotoğrafla gönderilen
//      ekstre böyle geliyor).
//   3) Kalan görseller: cid'i varsa gömülüdür (antet/imza logosu), yoksa ektir.
//
// Not: "cid gövdede geçiyor mu" diye bakmak işe yaramıyor — Gmail alıntılanan
// yazışmadaki görselleri `data:image/png;base64,...` olarak gömüyor, gövdede hiç
// `cid:` kalmıyor. O yolla antet de "ek" görünürdü.

export type MailEki = { ad: string; yol: string; cid?: string };

const RESIM = /\.(png|jpe?g|gif|webp|bmp|svg|heic|heif|tiff?)$/i;

/** Ek listesinde gösterilmeli mi? (gövdeye gömülü logolar gösterilmez) */
export function gercekEkMi(ek: MailEki): boolean {
  if (!RESIM.test(ek.ad)) return true;          // 1 — belge/tablo/pdf: daima ek
  if (!ek.cid) return true;                     // 3 — cid'siz görsel: ek
  return ek.cid.startsWith("f_");               // 2 — Gmail: f_ ek, ii_ gömülü
}

/** Yalnız gerçek ekler — ek şeridi ve "N ek" sayısı bunu kullanır. */
export function gercekEkler(liste: MailEki[] | null | undefined): MailEki[] {
  return (liste ?? []).filter(gercekEkMi);
}
