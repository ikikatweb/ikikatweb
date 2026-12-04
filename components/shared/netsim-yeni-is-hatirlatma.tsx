"use client";

// Dashboard uyarısı: Netsim'de YENİ bir işlem noktası açılmış ama sitede karşılığı
// (iş deneyim belgesi / şantiye) yok.
//
// Neden gerekli: Netsim'de iş açılıp hakedişler işlenmeye başlıyor, sitede ise iş hiç
// görünmüyordu — tamamlanan keşif tutarı hiçbir yere akmıyor, iş deneyim belgesi eksik
// kalıyordu. Şu an böyle 64 eski nokta var; bu uyarı BUNDAN SONRA açılanları yakalar.
//
// Kaydı scripts/netsim-sync.ts açar (netsim_yeni_nokta tablosu, durum='bekliyor').
// "Evet" → yeni iş ekleme ekranı, adı ve Netsim nokta no'su önceden dolu gelir.
// "Hayır" → kayıt 'yoksayildi' olur, SORU bir daha sorulmaz.
//
// İKİNCİ BÖLÜM (04.12.2026, kullanıcı isteği): "Hayır" denmiş ama hâlâ siteye
// eklenmemiş işler alttaki soluk listede ONERI_GUN gün daha hatırlatılır. Soru değil,
// hatırlatma: tek düğmesi "Yine de ekle", kendiliğinden düşer. Sebebi 280 numaralı
// Niksar İş Merkezi: 20.11'de soruldu, 01.12'de "Hayır" dendi, sonra aynı iş elle
// eklenmek istendiğinde hiçbir yerde görünmüyordu. Aynı havuzu yeni iş formu da
// okuyor (lib/supabase/queries/netsim.ts → getSorulanEklenmemisIsler).
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check, X } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/hooks";
import { toastSuresi } from "@/lib/utils/toast-sure";
import { createClient } from "@/lib/supabase/client";
import {
  getSorulanEklenmemisIsler, ONERI_GUN, type NetsimSorulanIs,
} from "@/lib/supabase/queries/netsim";

/** Ana ekranda iş adı 50 karakterde kesilir — uzun adlar satırı bozuyordu. */
const kisalt = (ad: string, sinir = 50) => (ad.length > sinir ? ad.slice(0, sinir).trimEnd() + "…" : ad);

const tl = (n: number) => n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " ₺";
const tarih = (g: string) => new Date(g + "T00:00:00").toLocaleDateString("tr-TR");
const oran = (n: number) => "%" + n.toLocaleString("tr-TR", { maximumFractionDigits: 2 });

/**
 * Netsim'de DOLU olan alanları etiketli rozetlere çevirir. Boş alan hiç yazılmaz:
 * 106 iş noktasının ölçümünde sözleşme bedeli 93'ünde, İKN 39'unda, iş grubu 25'inde
 * doluydu — hepsini basmak uyarıyı "— / —" satırlarıyla doldururdu.
 */
function bilgiler(n: NetsimSorulanIs): { etiket: string; deger: string }[] {
  const x: { etiket: string; deger: string }[] = [];
  if (n.sozlesme_bedeli != null) x.push({ etiket: "Sözleşme bedeli", deger: tl(n.sozlesme_bedeli) });
  if (n.ek_sozlesme_bedeli != null) x.push({ etiket: "Ek sözleşme", deger: tl(n.ek_sozlesme_bedeli) });
  if (n.yaklasik_maliyet != null) x.push({ etiket: "Yaklaşık maliyet", deger: tl(n.yaklasik_maliyet) });
  if (n.ihale_kayit_no) x.push({ etiket: "İKN", deger: n.ihale_kayit_no });
  if (n.ihale_tarihi) x.push({ etiket: "İhale", deger: tarih(n.ihale_tarihi) });
  if (n.ilan_tarihi) x.push({ etiket: "İlan", deger: tarih(n.ilan_tarihi) });
  if (n.sozlesme_tarihi) x.push({ etiket: "Sözleşme", deger: tarih(n.sozlesme_tarihi) });
  if (n.isyeri_teslim_tarihi) x.push({ etiket: "İşyeri teslim", deger: tarih(n.isyeri_teslim_tarihi) });
  if (n.is_grubu) x.push({ etiket: "İş grubu", deger: n.is_grubu });
  if (n.asgari_iscilik_orani != null) x.push({ etiket: "Asgari işçilik", deger: oran(n.asgari_iscilik_orani) });
  if (n.pilot_firma) {
    x.push({ etiket: "Pilot", deger: n.pilot_firma + (n.ortaklik_orani != null ? ` ${oran(n.ortaklik_orani)}` : "") });
  } else if (n.ortaklik_orani != null) {
    x.push({ etiket: "Ortaklık oranı", deger: oran(n.ortaklik_orani) });
  }
  if (n.sorumlu) x.push({ etiket: "Sorumlu", deger: n.sorumlu });
  return x;
}

export default function NetsimYeniIsHatirlatma() {
  const router = useRouter();
  const { hasPermission, kullanici } = useAuth();
  // Yeni iş açacak yetkisi olmayana sormanın anlamı yok.
  const yetkili = hasPermission("yonetim-santiyeler", "ekle");
  const [kayitlar, setKayitlar] = useState<NetsimSorulanIs[]>([]);
  const [islemde, setIslemde] = useState<number | null>(null);

  // Havuz (bekleyenler + son ONERI_GUN günde "Hayır" denmişler) ortak sorgudan gelir;
  // şantiyeye bağlanmış noktaların elenmesi de orada. Sorgu hata verirse boş döner:
  // uyarı görünmez, sayfa bozulmaz.
  const kontrol = useCallback(async () => {
    try {
      setKayitlar(await getSorulanEklenmemisIsler());
    } catch {
      setKayitlar([]);
    }
  }, []);

  useEffect(() => {
    if (!yetkili) { setKayitlar([]); return; }
    void kontrol();
    const onFocus = () => void kontrol();   // iş eklenip dönülünce uyarı kalksın
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [yetkili, kontrol]);

  /** Hayır — bir daha sorma. Kayıt silinmez, "yoksayildi" olarak kalır (iz sürülebilsin). */
  const yoksay = async (n: NetsimSorulanIs) => {
    // Onay ŞART: "Hayır" geri alınamaz, o nokta bir daha sorulmaz.
    if (!confirm(`"${n.ad}" işi iş deneyim belgelerine EKLENMEYECEK ve bir daha sorulmayacak.

Emin misiniz?`)) return;
    setIslemde(n.nokta_no);
    try {
      const sb = createClient();
      const { data, error } = await sb.from("netsim_yeni_nokta")
        .update({ durum: "yoksayildi", karar_veren: kullanici?.ad_soyad ?? null, karar_at: new Date().toISOString() })
        .eq("nokta_no", n.nokta_no).select("nokta_no");
      if (error) throw error;
      // .select() ŞART: satır yazılmadığında da hata gelmiyor, "tamam" demek yanıltıcı olur.
      if (!data?.length) { toast.error("Kaydedilemedi: yetkiniz yok görünüyor.", { duration: toastSuresi() }); return; }
      setKayitlar((s) => s.filter((x) => x.nokta_no !== n.nokta_no));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "İşlenemedi", { duration: toastSuresi() });
    } finally {
      setIslemde(null);
    }
  };

  /** Evet — yeni iş ekleme ekranını açar; ad ve nokta no önceden dolu gelir. */
  const ekle = (n: NetsimSorulanIs) => {
    const q = new URLSearchParams({ netsim: String(n.nokta_no), ad: n.ad });
    router.push(`/dashboard/yonetim/santiyeler/yeni?${q.toString()}`);
  };

  // Ana ekranda İKİ ayrı liste: sorulmayı bekleyenler ve "Hayır" denmiş ama hâlâ
  // eklenmemiş olanlar. İkincisi SORU DEĞİL — kullanıcı kararını verdi, yalnız iş
  // siteye girmediği için hatırlatılıyor; yeniden "Hayır" sorulmaz.
  const bekleyenler = kayitlar.filter((k) => k.durum === "bekliyor");
  const reddedilenler = kayitlar.filter((k) => k.karar_veren != null);
  if (!yetkili || kayitlar.length === 0) return null;

  /** Tek iş satırı — iki listede de aynı görünür, yalnız düğmeleri değişir. */
  const Satir = ({ n, cocuk }: { n: NetsimSorulanIs; cocuk: ReactNode }) => (
    <li className="rounded-lg border border-sky-200 bg-white/70 px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10px] font-mono text-sky-600">[{n.nokta_no}]</span>
        {/* Uzun iş adı satırı kırıp rozetleri aşağı itiyordu; 50 karakterde kesilir,
            tamamı üzerine gelince görünür. Forma TAM ad gider, kısaltma yalnız burada. */}
        <span className="font-medium text-sky-900" title={n.ad}>{kisalt(n.ad)}</span>
        {n.kod && (
          <span className="rounded bg-sky-100 px-1.5 py-0.5 font-mono text-[10px] text-sky-700">{n.kod}</span>
        )}
        <span className="text-[10px] text-sky-600">
          {new Date(n.ilk_gorulme).toLocaleDateString("tr-TR")}
        </span>
        <span className="flex-1" />
        {cocuk}
      </div>
      {bilgiler(n).length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
          {bilgiler(n).map((b) => (
            <span key={b.etiket} className="whitespace-nowrap">
              <span className="text-sky-600">{b.etiket}</span>{" "}
              <span className="font-medium text-sky-900">{b.deger}</span>
            </span>
          ))}
        </div>
      )}
    </li>
  );

  return (
    <div className="mb-4 space-y-3">
      {bekleyenler.length > 0 && (
        <div className="rounded-xl border border-sky-300 bg-sky-50 px-4 py-3 text-sky-900 shadow-sm">
          <div className="flex items-center gap-3">
            <AlertTriangle size={22} className="shrink-0 text-sky-600" />
            <div className="flex-1">
              <div className="font-semibold">
                ⚠️ Netsim&apos;de {bekleyenler.length} yeni iş açılmış
              </div>
              <div className="text-xs text-sky-700">
                Bu işlerin sitede karşılığı yok. İş deneyim belgelerine eklemek ister misiniz?
              </div>
            </div>
          </div>
          <ul className="mt-2 space-y-2 pl-9 text-sm">
            {bekleyenler.map((n) => (
              <Satir
                key={n.nokta_no}
                n={n}
                cocuk={
                  <>
                    <button type="button" disabled={islemde === n.nokta_no}
                      onClick={() => ekle(n)}
                      className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-60">
                      <Check size={13} /> Evet, ekle
                    </button>
                    <button type="button" disabled={islemde === n.nokta_no}
                      onClick={() => yoksay(n)}
                      className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-100 px-2.5 py-1 text-xs text-red-800 hover:bg-red-200 disabled:opacity-60">
                      <X size={13} /> Hayır
                    </button>
                  </>
                }
              />
            ))}
          </ul>
        </div>
      )}

      {/* "HAYIR" DENMİŞ AMA HÂLÂ EKLENMEMİŞ İŞLER. Soluk ve soru sormadan duruyor:
          kullanıcı kararını verdi, yalnız iş Netsim'de dururken sitede yok ve
          hakedişleri akmıyor. Kendiliğinden düşer (ONERI_GUN gün). */}
      {reddedilenler.length > 0 && (
        <div className="rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-gray-700">
          <div className="text-sm font-semibold text-gray-800">
            Daha önce &quot;Hayır&quot; dediğiniz, hâlâ siteye eklenmemiş {reddedilenler.length} iş
          </div>
          <div className="text-xs text-gray-500">
            Netsim&apos;de duruyor ama iş deneyim belgelerinde yok — hakedişleri de akmıyor.
            Fikriniz değiştiyse buradan ekleyebilirsiniz; bu liste {ONERI_GUN} gün sonra
            kendiliğinden düşer. Yeni iş ekleme ekranı da aynı işleri soruyor.
          </div>
          <ul className="mt-2 space-y-2 text-sm">
            {reddedilenler.map((n) => (
              <Satir
                key={n.nokta_no}
                n={n}
                cocuk={
                  <>
                    <span className="text-[10px] text-gray-500">
                      {n.karar_veren}{" "}&quot;Hayır&quot; dedi
                      {n.karar_at ? ` (${new Date(n.karar_at).toLocaleDateString("tr-TR")})` : ""}
                    </span>
                    <button type="button" disabled={islemde === n.nokta_no}
                      onClick={() => ekle(n)}
                      className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-white px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-60">
                      <Check size={13} /> Yine de ekle
                    </button>
                  </>
                }
              />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
