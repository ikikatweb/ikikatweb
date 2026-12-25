// İŞÇİLİK TAKİBİ — İŞ BİLGİ KARTI (sicil bilgileri)
//
// Sicil numarası, sözleşme/ek sözleşme bedeli, fiyat farkı, işçilik oranı, yatacak-yatan-kalan
// prim, teslim tarihi ve süre. TEK YERDE durur çünkü iki ekran gösteriyor:
//   • İşçilik Takibi detay sayfası (/dashboard/iscilik-takibi/<id>)
//   • Bordro Takibi'nde karta sağ tık → "Sicil Bilgileri" penceresi
// Süre alanının şantiyeye yansıması (ana süre + uzatımlar + bitim tarihleri) buradaki
// tek kopyadan yürür; ayrı yazılsaydı iki ekran farklı tarih hesaplardı.
"use client";

import { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { upsertIscilikTakibi } from "@/lib/supabase/queries/iscilik-takibi";
import { updateSantiye } from "@/lib/supabase/queries/santiyeler";
import type { IscilikTakibiWithSantiye } from "@/lib/supabase/types";
import { sgkBicimle } from "@/lib/sgk-sicil";
import { NetsimRozet, netsimKaynakli } from "@/components/shared/netsim-rozet";
import { Pencil } from "lucide-react";
import toast from "react-hot-toast";
import { gunEkle } from "@/lib/utils/tarih";
import { isBitimHesapla } from "@/lib/bordro/is-bitim";

export function formatPara(n: number | null) {
  if (n == null) return "—";
  return n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
export function formatYuzde(n: number) {
  return `%${n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
/**
 * GERÇEKLEŞME ORANI — tamamlanan keşif ÷ sözleşme bedeli. Bordro kartındaki yüzdeyle
 * birebir aynı formül; ek sözleşme bedeli paydaya GİRMEZ. Veri yoksa null.
 */
export function gerceklesmeOraniHesapla(takip: IscilikTakibiWithSantiye): number | null {
  const bedel = takip.santiyeler?.sozlesme_bedeli ?? 0;
  const gerceklesen = takip.santiyeler?.sozlesme_fiyatlariyla_gerceklesen ?? 0;
  if (bedel <= 0 || gerceklesen <= 0) return null;
  return (gerceklesen / bedel) * 100;
}

export function formatTarih(d: string | null) {
  if (!d) return "—";
  const dt = new Date(d + (d.length === 10 ? "T00:00:00" : ""));
  return `${String(dt.getDate()).padStart(2, "0")}.${String(dt.getMonth() + 1).padStart(2, "0")}.${dt.getFullYear()}`;
}

/**
 * SÜRE METNİNDEN TARİHLER — "15 + 60" → ana süre 15, uzatım 60.
 *
 * FORMÜL ŞANTİYE FORMUYLA BİREBİR (components/shared/santiye-form.tsx):
 *     iş bitim       = işyeri teslim + ana süre
 *     uzatımlı tarih = iş bitim + toplam uzatım
 * Teslim gününün KENDİSİ süreye SAYILMAZ, yani "−1" YOK. Tokat Niksar Çatı
 * Onarımı'nda teslim 04.12.2026, süre 15+60=75 → 17.02.2027 (25.12.2026).
 */
function sureTarihleri(teslim: string | null, sureText: string | null) {
  const parcalar = sureText
    ? sureText.split("+").map((x) => parseInt(x.trim()) || 0).filter((n) => n > 0)
    : [];
  const anaSure = parcalar.length > 0 ? parcalar[0] : null;
  const uzatimlar = parcalar.slice(1);
  const toplamUzatim = uzatimlar.reduce((t, n) => t + n, 0);
  const isBitim = teslim && anaSure ? gunEkle(teslim, anaSure) : null;
  return {
    anaSure, uzatimlar, toplamUzatim, isBitim,
    uzatimliTarih: isBitim && toplamUzatim > 0 ? gunEkle(isBitim, toplamUzatim) : null,
  };
}

// Değer kutusu: tüm satırlarda aynı genişlik + sağa yaslı rakam → sütun hâlinde hizalı.
// tabular-nums: rakamlar eşit genişlikte, binlik ayraçları alt alta oturur.
const DEGER_KUTU = "inline-flex min-w-[9.5rem] items-center justify-end px-2 py-1 text-right text-xs tabular-nums";

// BU İKİ BİLEŞEN BİLEŞEN DIŞINDA DURMAK ZORUNDA. İçeride tanımlıyken her render'da
// yeni bir bileşen kimliği doğuyordu: React satırı söküp yeniden kuruyor, düzenlenen
// Input yeni bir DOM düğümü olarak doğuyor, odak kayboluyor ve onBlur kaydı düşürüyordu.
// Belirtisi: "Süre" alanına TEK rakam yazınca alan kendiliğinden onaylanıp görüntüleme
// kipine dönüyordu — birkaç rakam yan yana yazılamıyordu (24.12.2026).

/** Satır: etiket solda, değer sağda sabit yuvada, rozet değerin DIŞINDA. */
function Satir({ etiket, deger, netsim = false, netsimRozet, vurgu = "", etiketSinif = "text-gray-500" }: {
  etiket: string; deger: React.ReactNode; netsim?: boolean;
  /** Farklı açıklamalı rozet gerekiyorsa (ör. hesaplanan ama oranı Netsim'den gelen tutar). */
  netsimRozet?: React.ReactNode;
  vurgu?: string; etiketSinif?: string;
}) {
  return (
    <div className={`flex items-center justify-between gap-2 border-b border-gray-100 py-1 ${vurgu}`}>
      <span className={`text-xs font-medium ${etiketSinif}`}>{etiket}</span>
      <span className="flex items-center">
        {deger}
        {/* ROZET YUVASI sabit genişlikte: rozeti olan ve olmayan satırların
            rakamları aynı dikey hizada kalsın. */}
        <span className="flex w-4 shrink-0 justify-center">{netsimRozet ?? (netsim && <NetsimRozet />)}</span>
      </span>
    </div>
  );
}

/**
 * DEĞİŞTİRİLEBİLİR DEĞER. Hafif gri zemin + ince iç çerçeve: alan bir giriş kutusu
 * gibi okunur, ama satırı yormaz. Kalem simgesi yalnız üzerine gelince belirir —
 * sürekli durduğunda altı satır üst üste "kalem kalem" görünüyordu.
 * Hesaplanan satırlar (yatacak prim, kalan, bitiş tarihi) düz metin kalır.
 */
function TiklanabilirDeger({ onAc, yetki, children }: {
  onAc: () => void; yetki: boolean; children: React.ReactNode;
}) {
  if (!yetki) return <span className={`${DEGER_KUTU} font-semibold`}>{children}</span>;
  return (
    <button type="button" onClick={onAc}
      title="Değiştirmek için tıklayın"
      className={`group ${DEGER_KUTU} font-semibold text-[#1E3A5F] rounded-md bg-gray-50 ring-1 ring-inset ring-gray-200 transition-colors hover:bg-white hover:text-[#F97316] hover:ring-[#F97316] focus-visible:bg-white focus-visible:ring-[#F97316] focus-visible:outline-none`}>
      {/* Kalem SOLDA (mr-auto): sağda dursaydı rakamı içeri iter, kutular arasında
          sağ kenar kayardı. Yalnız üzerine gelince belirir. */}
      <Pencil size={10} className="mr-auto shrink-0 text-gray-400 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
      {children}
    </button>
  );
}

export default function IscilikBilgiKarti({
  takip, sonHakedis, toplamYatan, tahminiBordro, yDuzenle, onTakipDegisti,
}: {
  takip: IscilikTakibiWithSantiye;
  /** Netsim son hakediş (tahmini fiyat farkı oranı buradan çıkar). */
  sonHakedis?: { kesif: number; fark: number; tarih: string | null };
  /** Aylık satırların yüklenici + alt yüklenici toplamı. */
  toplamYatan: number;
  /** Henüz girilmemiş aylar için bordro tahmini (atama günü × günlük/brüt ücret).
   *  Verilmezse satır çıkmaz ve KALAN hesabına girmez. */
  tahminiBordro?: number;
  yDuzenle: boolean;
  /** Bir alan kaydedilince güncel kaydı geri verir — çağıran ekranını tazeler. */
  onTakipDegisti: (yeni: IscilikTakibiWithSantiye) => void;
}) {
  const [editingHeader, setEditingHeader] = useState<string | null>(null);
  const [headerEditValue, setHeaderEditValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (editingHeader && inputRef.current) inputRef.current.focus(); }, [editingHeader]);

  const setTakip = (f: (p: IscilikTakibiWithSantiye) => IscilikTakibiWithSantiye) => onTakipDegisti(f(takip));


  const sozlesmeBedeli = takip.santiyeler?.sozlesme_bedeli ?? 0;
  const kesifArtisi = takip.kesif_artisi ?? 0;
  const fiyatFarki = takip.fiyat_farki ?? 0;
  const iscilikOrani = takip.santiyeler?.asgari_iscilik_orani ?? 0;
  // Kalan keşfin alacağı tahmini fiyat farkı — İşçilik Durum Raporu, Bordro kartı ve
  // geçici kabul kontrolüyle AYNI formül, dört ekran aynı rakamı göstersin diye.
  const kalanKesif = sozlesmeBedeli + kesifArtisi - (takip.santiyeler?.sozlesme_fiyatlariyla_gerceklesen ?? 0);
  const tahminiFiyatFarki = sonHakedis && sonHakedis.kesif > 0 && sonHakedis.fark > 0 && kalanKesif > 0
    ? kalanKesif * (sonHakedis.fark / sonHakedis.kesif)
    : 0;
  // Yatacak Toplam Prim = (Sözleşme Bedeli + Ek Sözleşme Bedeli + Fiyat Farkı + Tahmini Fiyat Farkı) × İşçilik Oranı / 100
  const yatacakToplamPrim = (sozlesmeBedeli + kesifArtisi + fiyatFarki + tahminiFiyatFarki) * iscilikOrani / 100;
  // KALAN = yatacak − yatan − TAHMİNİ BORDRO. Bordro kartındaki "sonuç" rakamıyla aynı
  // formül: girilmemiş ayların beklenen primi de hesaba katılır, yoksa iki ekran farklı
  // rakam gösteriyordu (Bilecik'te −1.675.282,09 kartta, −1.611.424,09 pencerede).
  // Tahmin verilmeyen ekranlarda (detay sayfası) 0 sayılır → davranış değişmez.
  const kalanPrim = yatacakToplamPrim - toplamYatan - (tahminiBordro ?? 0);

  // NETSİM ROZETİ: değer, senkronun en son yazdığı gölge alanla birebir aynıysa çıkar
  // (bkz. components/shared/netsim-rozet). "Bu rakama kimse elle dokunmadı" demektir.
  const gerceklesen = takip.santiyeler?.sozlesme_fiyatlariyla_gerceklesen ?? null;
  const ffNetsim = netsimKaynakli(takip.fiyat_farki, takip.netsim_fiyat_farki);
  const gerceklesenNetsim = netsimKaynakli(gerceklesen, takip.santiyeler?.netsim_gerceklesen);
  const oranNetsim = netsimKaynakli(
    takip.santiyeler?.asgari_iscilik_orani, takip.santiyeler?.netsim_asgari_iscilik_orani);

  async function saveHeaderEdit() {
    if (!editingHeader) return;
    if (!yDuzenle) { toast.error("Düzenleme yetkiniz yok."); return; }
    // Metin alanları (sicil_no) için raw string, para alanları için parse et
    const metinAlanlari = new Set(["sicil_no"]);
    let value: string | number | null;
    if (metinAlanlari.has(editingHeader)) {
      value = headerEditValue.trim() || null;
    } else {
      const cleaned = headerEditValue.replace(/\./g, "").replace(",", ".").replace(/[^\d.-]/g, "");
      value = cleaned ? parseFloat(cleaned) : null;
    }
    try {
      await upsertIscilikTakibi(takip.santiye_id, { [editingHeader]: value });
      setTakip((p) => ({ ...p, [editingHeader]: value }) as IscilikTakibiWithSantiye);
    } catch (err) {
      console.error("Header güncelleme hatası:", err);
      toast.error(`Güncelleme hatası: ${err instanceof Error ? err.message : String(err)}`);
    }
    setEditingHeader(null);
  }

  /** İŞ YERİ TESLİM TARİHİ kaydı. Enter de buradan yürür (odak bırakılır). */
  async function kaydetTeslimTarihi() {
    if (!yDuzenle) { setEditingHeader(null); return; }
    try {
      const yeniDeger = headerEditValue || null;
      await upsertIscilikTakibi(takip.santiye_id, { baslangic_tarihi: yeniDeger });
      // SYNC: santiyeler tablosuna da yansıt (isyeri_teslim_tarihi) — VE bitim
      // tarihleri. Teslim tarihi süre hesabının tabanı; yalnız teslim yazılırsa
      // iş kaydındaki bitim tarihi eski tabana göre hesaplanmış hâlde kalıyordu.
      // Süre metni boşsa tarihlere DOKUNULMAZ (yoksa kayıtlı tarih silinirdi).
      const td = sureTarihleri(yeniDeger, takip.sure_text);
      try {
        await updateSantiye(takip.santiye_id, td.anaSure
          ? { isyeri_teslim_tarihi: yeniDeger, is_bitim_tarihi: td.isBitim, sure_uzatimli_tarih: td.uzatimliTarih }
          : { isyeri_teslim_tarihi: yeniDeger });
        setTakip((p) => p ? { ...p, santiyeler: { ...p.santiyeler,
          isyeri_teslim_tarihi: yeniDeger,
          ...(td.anaSure ? { is_bitim_tarihi: td.isBitim, sure_uzatimli_tarih: td.uzatimliTarih } : {}),
        } } : p);
      } catch (e) {
        // SESSİZ GEÇME: işçilik satırı kaydedildi ama iş kaydındaki
        // teslim tarihi eski kaldı — ikisi ayrışırsa süre hesapları
        // sessizce yanlış çıkar. Kullanıcı bunu başka türlü göremez.
        toast.error(`Teslim tarihi iş kaydına işlenemedi: ${e instanceof Error ? e.message : String(e)}`);
      }
      setTakip((p) => p ? { ...p, baslangic_tarihi: yeniDeger } : p);
    } catch { toast.error("Güncelleme hatası."); }
    setEditingHeader(null);
  }

  /** SÜRE kaydı — "420 + 27" biçimi şantiyeye ana süre + uzatım olarak dağılır. */
  async function kaydetSure() {
    if (!yDuzenle) { setEditingHeader(null); return; }
    try {
      const yeniDeger = headerEditValue || null;
      await upsertIscilikTakibi(takip.santiye_id, { sure_text: yeniDeger });
      // SYNC → şantiye: "420 + 27 + 45" biçiminde İLK sayı ana iş süresi,
      // KALANLAR süre uzatımlarıdır. Böylece buraya "+27" eklemek, İş Deneyim
      // ekranındaki "Süre Uzatımı" alanına da 27 olarak işlenir.
      // (Eskiden tüm parçaların TOPLAMI is_suresi'ne yazılıyordu → uzatım
      //  ana süreye gömülüyor, şantiyedeki uzatım alanı boş kalıyordu.)
      // Tarihler şantiye formundaki formülle BİREBİR aynı hesaplanır (bkz. sureTarihleri).
      const td = sureTarihleri(takip.baslangic_tarihi, yeniDeger);
      try {
        await updateSantiye(takip.santiye_id, {
          is_suresi: td.anaSure,
          sure_uzatimlari: td.uzatimlar,
          sure_uzatimi: td.toplamUzatim > 0 ? td.toplamUzatim : null,
          is_bitim_tarihi: td.isBitim,
          sure_uzatimli_tarih: td.uzatimliTarih,
        });
        // YEREL KOPYAYI DA TAZELE: "Bitiş Tarihi" artık iş kaydındaki tarihten
        // okunuyor; burası güncellenmezse pencere az önce kaydedilen tarihi değil
        // eskisini gösterir.
        setTakip((p) => p ? { ...p, santiyeler: { ...p.santiyeler,
          is_suresi: td.anaSure,
          sure_uzatimi: td.toplamUzatim > 0 ? td.toplamUzatim : null,
          is_bitim_tarihi: td.isBitim,
          sure_uzatimli_tarih: td.uzatimliTarih,
        } } : p);
      } catch (e) {
        // Aynı gerekçe: süre/uzatım iş kaydına geçmezse bitiş tarihi
        // iki ekranda farklı görünür. Sessiz kalmasın.
        toast.error(`Süre iş kaydına işlenemedi: ${e instanceof Error ? e.message : String(e)}`);
      }
      setTakip((p) => p ? { ...p, sure_text: yeniDeger } : p);
    } catch { toast.error("Güncelleme hatası."); }
    setEditingHeader(null);
  }

  function headerField(label: string, field: string, value: number | null, editable = true, netsim = false) {
    const isEd = editingHeader === field;
    // Yetki: yDuzenle yoksa düzenleme tamamen kapalı
    const duzenlenebilir = editable && yDuzenle;
    return (
      <Satir etiket={label} netsim={netsim} deger={
        isEd ? (
          <Input ref={inputRef} value={headerEditValue}
            onChange={(e) => setHeaderEditValue(e.target.value)}
            onBlur={saveHeaderEdit}
            onKeyDown={(e) => { if (e.key === "Enter") saveHeaderEdit(); if (e.key === "Escape") setEditingHeader(null); }}
            className="h-7 min-w-[9.5rem] text-xs text-right" />
        ) : duzenlenebilir ? (
          <TiklanabilirDeger yetki={yDuzenle} onAc={() => { setEditingHeader(field); setHeaderEditValue(value != null ? formatPara(value) : ""); }}>
            {value != null ? formatPara(value) : "—"}
          </TiklanabilirDeger>
        ) : (
          <span className={`${DEGER_KUTU} font-semibold`}>{value != null ? formatPara(value) : "—"}</span>
        )
      } />
    );
  }

  return (
    <>
          {/* İşin Adı */}
          <div className="border-b border-gray-200 pb-3 mb-3">
            <span className="text-[10px] text-gray-400 uppercase tracking-wider">İşin Adı</span>
            <h2 className="text-lg font-bold text-[#1E3A5F]">{takip.santiyeler?.is_adi ?? "—"}</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-4 md:gap-y-0">
            {/* Sol: sözleşmeden gelen tutarlar ve oran */}
            <div>
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                Sözleşme ve oran
              </div>
              {/* Sicil Numarası — metin, düzenlenebilir */}
              <Satir etiket="Sicil Numarası" deger={
                editingHeader === "sicil_no" ? (
                  <Input ref={inputRef} value={headerEditValue}
                    onChange={(e) => setHeaderEditValue(e.target.value)}
                    onBlur={saveHeaderEdit}
                    onKeyDown={(e) => { if (e.key === "Enter") saveHeaderEdit(); if (e.key === "Escape") setEditingHeader(null); }}
                    className="h-7 min-w-[9.5rem] text-xs text-right" />
                ) : (
                  <TiklanabilirDeger yetki={yDuzenle} onAc={() => { setEditingHeader("sicil_no"); setHeaderEditValue(takip.sicil_no ?? ""); }}>
                    {/* Bitişik girilmiş numara mevzuattaki bölümlere ayrılarak gösterilir;
                        kayıttaki değere dokunulmaz. */}
                    {sgkBicimle(takip.sicil_no) || "—"}
                  </TiklanabilirDeger>
                )
              } />
              <Satir etiket="Sözleşme Bedeli" deger={
                <span className={`${DEGER_KUTU} font-semibold`}>{formatPara(sozlesmeBedeli)}</span>} />
              {headerField("Ek Sözleşme Bedeli", "kesif_artisi", takip.kesif_artisi, true)}
              {headerField("Fiyat Farkı", "fiyat_farki", takip.fiyat_farki, true, ffNetsim)}
              {/* TAMAMLANAN KEŞİF: elle girilmez, Netsim senkronu yazar. Tahmini fiyat
                  farkının tabanı bu olduğu için burada görünmesi hesabı okunur kılıyor
                  (kalan keşif = sözleşme + ek sözleşme − tamamlanan). */}
              {gerceklesen != null && gerceklesen > 0 && (
                <Satir etiket="Tamamlanan Keşif" netsim={gerceklesenNetsim} etiketSinif="text-gray-400" deger={
                  <span className={`${DEGER_KUTU} font-semibold text-gray-400`}>{formatPara(gerceklesen)}</span>} />
              )}
              {tahminiFiyatFarki > 0 && (
                <div title={`Kalan keşif: ${formatPara(kalanKesif)}
Oran: %${((sonHakedis!.fark / sonHakedis!.kesif) * 100).toFixed(2)} (Netsim'deki son hakediş)`}>
                  {/* Hesaplanan bir tutar ama ORANI Netsim'in son hakedişinden geliyor. */}
                  <Satir etiket="Tahmini Fiyat Farkı" etiketSinif="text-gray-400"
                    netsimRozet={<NetsimRozet hesaplanan title="Netsim'den GELMEZ, burada hesaplanır: kalan keşif × (Netsim'deki son hakedişin fiyat farkı ÷ keşif bedeli). İçi boş rozet = Netsim verisiyle hesaplandı." />}
                    deger={<span className={`${DEGER_KUTU} font-semibold text-gray-400`}>{formatPara(tahminiFiyatFarki)}</span>} />
                </div>
              )}
              {/* ASGARİ İŞÇİLİK ORANI — BURADAN GİRİLMEZ (kullanıcı kararı, 04.12.2026).
                  Oran Netsim'in iş kartından geliyor (K_ASGARI_ISCILIK_ORANI); aynı rakamı
                  bir de buraya elle girmek gereksizdi. Değiştirmek gerekirse yeri tek:
                  iş deneyim belgesi > Sözleşme ve Mali Veri. Oradaki değişiklik bu ekrana
                  ve prim hesabına aynı anda yansır — iki ayrı kopya yok. */}
              <Satir etiket="Asgari İşçilik Oranı %" netsim={oranNetsim} deger={
                <span className={`${DEGER_KUTU} font-semibold`}
                  title={iscilikOrani > 0
                    ? "İş deneyim belgesi > Sözleşme ve Mali Veri sekmesinden değiştirilir."
                    : "Girilmemiş. İş deneyim belgesi > Sözleşme ve Mali Veri sekmesinden girilir; o alan ihaleli işlerde zorunludur."}>
                  {iscilikOrani > 0 ? formatPara(iscilikOrani) : "—"}
                </span>} />
            </div>

            {/* Sağ: prim durumu ve takvim */}
            <div>
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                Prim durumu ve süre
              </div>
              {/* YATACAK → YATAN → KALAN sırası: hedef, ödenen, açık. Yatacak tutar
                  eskiden sol sütunun en altındaydı, karşılaştırması gözle yapılamıyordu. */}
              <Satir etiket="Yatacak Toplam Prim" vurgu="bg-[#F1F5F9] px-1 rounded" deger={
                <span className={`${DEGER_KUTU} font-bold text-[#1E3A5F]`}>{formatPara(yatacakToplamPrim)}</span>} />
              <Satir etiket="Yatan" vurgu="bg-green-50 px-1 rounded" deger={
                <span className={`${DEGER_KUTU} font-bold text-green-700`}>{formatPara(toplamYatan)}</span>} />
              {/* TAHMİNİ BORDRO: veri girilmemiş aylar için beklenen prim. KALAN'dan
                  düşülür — Bordro kartındaki sonuç rakamıyla aynı formül. */}
              {tahminiBordro != null && tahminiBordro > 0 && (
                <Satir etiket="Tahmini Bordro" etiketSinif="text-gray-400" deger={
                  <span className={`${DEGER_KUTU} font-semibold text-gray-400`}
                    title="Veri girilmemiş aylar için bordro tahmini: atama günü × günlük/brüt ücret. Kalan tutardan düşülmüştür.">
                    {formatPara(tahminiBordro)}
                  </span>} />
              )}
              <Satir etiket="Kalan" vurgu="bg-red-50 px-1 rounded" deger={
                <span className={`${DEGER_KUTU} font-bold text-red-700`}>{formatPara(kalanPrim)}</span>} />
              {/* SÖZLEŞME TARİHİ — süre hesabının başladığı yer; işyeri teslim tarihinin
                  hemen üstünde dursun ki ikisi birlikte okunabilsin (kullanıcı isteği,
                  04.12.2026). Buradan GİRİLMEZ: iş deneyim belgesinin verisi, orada
                  değiştirilir — iki kopya tutulsa ekranlar farklı tarih gösterirdi. */}
              <Satir etiket="Sözleşme Tarihi" deger={
                <span className={`${DEGER_KUTU} font-semibold`}
                  title="İş deneyim belgesi > Sözleşme ve Mali Veri sekmesinden değiştirilir.">
                  {formatTarih(takip.santiyeler?.sozlesme_tarihi ?? null)}
                </span>} />
              {/* İş Yeri Teslim Tarihi - elle */}
              {(() => {
                const isEdBas = editingHeader === "baslangic_tarihi";
                return (
                  <Satir etiket="İş Yeri Teslim Tarihi" deger={
                    isEdBas ? (
                      <Input ref={inputRef} type="date" value={headerEditValue}
                        onChange={(e) => setHeaderEditValue(e.target.value)}
                        onBlur={kaydetTeslimTarihi}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") { e.currentTarget.blur(); return; }
                          if (e.key === "Escape") setEditingHeader(null);
                        }}
                        className="h-7 min-w-[9.5rem] text-xs text-right" />
                    ) : (
                      <TiklanabilirDeger yetki={yDuzenle} onAc={() => { setEditingHeader("baslangic_tarihi"); setHeaderEditValue(takip.baslangic_tarihi ?? ""); }}>
                        {takip.baslangic_tarihi ? formatTarih(takip.baslangic_tarihi) : "—"}
                      </TiklanabilirDeger>
                    )
                  } />
                );
              })()}
              {/* Süre - + ile toplama */}
              {(() => {
                const isEdSure = editingHeader === "sure_text";
                const sureText = takip.sure_text ?? "";
                const sureToplam = sureText ? sureText.split("+").reduce((t, s) => t + (parseInt(s.trim()) || 0), 0) : 0;
                return (
                  <Satir etiket="Süre" deger={
                    isEdSure ? (
                      <Input ref={inputRef} value={headerEditValue} placeholder="100 + 200 + 300"
                        onChange={(e) => setHeaderEditValue(e.target.value)}
                        onBlur={kaydetSure}
                        // ENTER = ONAY. Tuşa basınca odak bırakılır, kayıt onBlur'dan yürür;
                        // böylece tek bir kayıt yolu kalır, Enter ile blur iki kez yazmaz.
                        onKeyDown={(e) => {
                          if (e.key === "Enter") { e.currentTarget.blur(); return; }
                          if (e.key === "Escape") setEditingHeader(null);
                        }}
                        className="h-7 min-w-[9.5rem] text-xs text-right" />
                    ) : (
                      <TiklanabilirDeger yetki={yDuzenle} onAc={() => { setEditingHeader("sure_text"); setHeaderEditValue(sureText); }}>
                        {sureText ? `${sureText} = ${sureToplam} gün` : "—"}
                      </TiklanabilirDeger>
                    )
                  } />
                );
              })()}
              {/* BİTİŞ TARİHİ — iş kaydına YAZILMIŞ tarihten okunur, burada yeniden
                  türetilmez. Eskiden "başlangıç + süre toplamı − 1" yazıyordu: aynı
                  pencere iş kaydına 17.02.2027 yazarken ekranda 16.02.2027 gösteriyordu
                  (Tokat Niksar Çatı Onarımı, teslim 04.12.2026, süre 15+60; 25.12.2026).
                  Sıralama her ekranda aynı olsun diye isBitimHesapla kullanılıyor. */}
              {(() => {
                const bitisTarihi = isBitimHesapla({
                  sureUzatimliTarih: takip.santiyeler?.sure_uzatimli_tarih,
                  isBitimTarihi: takip.santiyeler?.is_bitim_tarihi,
                  baslangicTarihi: takip.baslangic_tarihi,
                  sureText: takip.sure_text,
                  isyeriTeslimTarihi: takip.santiyeler?.isyeri_teslim_tarihi,
                  isSuresi: takip.santiyeler?.is_suresi,
                });
                return (
                  <Satir etiket="Bitiş Tarihi" deger={
                    <span className={`${DEGER_KUTU} font-semibold`}>{bitisTarihi ? formatTarih(bitisTarihi) : "—"}</span>} />
                );
              })()}
            </div>
          </div>
    </>
  );
}
