// BAKIM / TAMİRAT / YEDEK PARÇA KAYDININ DETAY GÖRÜNÜMÜ — ortak bileşen.
//
// NEDEN ORTAK: Araç Bakım listesindeki göz ikonunun açtığı pencere ile kasa
// defterinin "Harcamaya ilişkin bakım kaydı bu mu?" penceresi AYNI kaydı
// gösteriyor. İki ayrı kopya tutulsa biri düzelip öteki eski kalırdı — bu
// dosyada düzeltilen her şey ikisinde de geçerli.
//
// Gövde yalnız KAYDI gösterir: paylaşım, kopyalama, dosya indirme gibi işler
// çağıran tarafta kalır (kasa penceresinde bunların hiçbiri gerekmiyor).
"use client";

import type { AracBakimWithArac, ParcaSecimi } from "@/lib/supabase/types";

const PARCA_ETIKET: Record<string, string> = {
  orijinal: "Orijinal",
  yan_sanayi: "Yan sanayi",
  degismedi: "Değişmedi",
};

function tarihYaz(d: string | null | undefined): string {
  if (!d) return "—";
  const [y, a, g] = d.slice(0, 10).split("-");
  return y && a && g ? `${g}.${a}.${y}` : "—";
}

function sayiYaz(n: number | null | undefined): string {
  if (n == null) return "—";
  return n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function tipEtiketi(tip: string | null | undefined): string {
  return tip === "tamirat" ? "Tamirat" : tip === "yedek_parca" ? "Yedek Parça" : "Bakım";
}

/** Tip rozeti — listede ve iki detay penceresinde aynı renkler. */
export function TipRozeti({ tip }: { tip: string | null | undefined }) {
  const sinif = (tip ?? "bakim") === "tamirat"
    ? "border-orange-200 bg-orange-100 text-orange-700"
    : tip === "yedek_parca"
      ? "border-purple-200 bg-purple-100 text-purple-700"
      : "border-emerald-200 bg-emerald-100 text-emerald-700";
  return (
    <span className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-semibold ${sinif}`}>
      {tipEtiketi(tip)}
    </span>
  );
}

/** Başlık bloğu: araç adı + plaka + tip rozeti + tarih. */
export function BakimDetayBaslik({
  kayit, motorNo, saseNo,
}: {
  kayit: AracBakimWithArac;
  motorNo?: string | null;
  saseNo?: string | null;
}) {
  const aracAdi = [kayit.araclar?.marka, kayit.araclar?.model].filter(Boolean).join(" ");
  return (
    <>
      <div className="text-lg font-semibold leading-tight">{aracAdi || "Araç bilgisi yok"}</div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-bold tracking-wide text-[#1E3A5F]">{kayit.araclar?.plaka ?? "—"}</span>
        <TipRozeti tip={kayit.tip} />
        <span className="text-gray-500">{tarihYaz(kayit.bakim_tarihi)}</span>
        {kayit.araclar?.cinsi && <span className="text-[11px] text-gray-400">{kayit.araclar.cinsi}</span>}
      </div>
      {/* MOTOR + ŞASE aracın hemen altında: servise parça sorulurken ilk istenen
          bunlar. select-all ile tek tıkta kopyalanır. */}
      {(motorNo || saseNo) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[11px] text-gray-500">
          {motorNo && <span>Motor No: <span className="select-all font-medium tracking-wide text-gray-700">{motorNo}</span></span>}
          {saseNo && <span>Şase No: <span className="select-all font-medium tracking-wide text-gray-700">{saseNo}</span></span>}
        </div>
      )}
    </>
  );
}

/** Etiket | değer satırı — iki pencerede de aynı hizalama. */
export function DetaySatir({ etiket, children }: { etiket: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 border-b border-gray-100 py-1.5 last:border-0">
      <div className="w-32 shrink-0 text-[11px] uppercase tracking-wide text-gray-400">{etiket}</div>
      <div className="flex-1 text-sm text-[#1E3A5F]">{children}</div>
    </div>
  );
}

/**
 * Kaydın bilgi satırları.
 *
 * `dosyalar`: dosya düğmelerini çağıran çizer (Araç Bakım'da tıklanınca büyük
 * görüntüleyici açılıyor). Verilmezse "Dosyalar" satırı hiç çıkmaz — kasa
 * penceresinde kaydın ekleriyle işi yok.
 */
export default function BakimDetayGovde({
  kayit, dosyalar,
}: {
  kayit: AracBakimWithArac;
  dosyalar?: React.ReactNode;
}) {
  const birim = kayit.araclar?.sayac_tipi === "saat" ? "sa" : "km";
  const parcalar = (kayit.parca_secimleri ?? []).filter((x): x is ParcaSecimi => !!x?.ad);
  return (
    <div className="mt-1">
      <DetaySatir etiket="Km / Saat">
        {kayit.km != null ? `${kayit.km.toLocaleString("tr-TR")} ${birim}` : "—"}
      </DetaySatir>
      <DetaySatir etiket="Yaptıran">{kayit.yaptiran_ad ?? kayit.yaptiran_adi ?? "—"}</DetaySatir>
      <DetaySatir etiket="Servis / Tamirci">{kayit.servis_tamirci ?? "—"}</DetaySatir>
      {/* Detay listede kırpılıyordu; burada satır sonlarıyla tam görünür. */}
      <DetaySatir etiket="Yapılan iş"><span className="whitespace-pre-line">{kayit.detay ?? "—"}</span></DetaySatir>
      {/* TAKILAN PARÇALAR — bakım formunda seçilen cins. Gösterilmezse veri
          yazılıp hiç okunmayan bir alan olur. */}
      {parcalar.length > 0 && (
        <DetaySatir etiket="Takılan parçalar">
          <span className="flex flex-wrap gap-1">
            {parcalar.map((x) => (
              <span
                key={x.ad}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] ${
                  x.secim === "orijinal" ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                  : x.secim === "yan_sanayi" ? "border-amber-300 bg-amber-50 text-amber-800"
                  : "border-gray-300 bg-gray-100 text-gray-600"
                }`}
              >
                <span className="opacity-70">{x.ad}</span>
                <strong>{PARCA_ETIKET[x.secim] ?? x.secim}</strong>
                {/* Yan sanayide marka rozetin içinde: "yan sanayi" tek başına
                    hangi parçanın takıldığını söylemiyor. */}
                {x.marka ? <span className="font-semibold">· {x.marka}</span> : null}
              </span>
            ))}
          </span>
        </DetaySatir>
      )}
      {/* NULL = "ücreti belli değil" (kasadan ödeme girilince dolar), 0 = ücretsiz.
          Eskiden ikisi de yoktu, bilinmeyen tutara 1 TL yazılıyordu. */}
      <DetaySatir etiket="Tutar">
        {kayit.tutar == null
          ? <span className="font-semibold text-amber-700">Ücreti belli değil</span>
          : kayit.tutar === 0
            ? <span className="font-semibold text-emerald-700">Ücretsiz</span>
            : <span className="font-semibold">{sayiYaz(kayit.tutar)} TL</span>}
      </DetaySatir>
      {/* UCRETSIZ ISTE ODEME DIYE BIR SEY YOK: "Odenmedi" yazmak borc var
          sanisi veriyordu. Satir yine duruyor ki pencerenin boyu degismesin. */}
      <DetaySatir etiket="Ödeme">
        {kayit.tutar === 0
          ? <span className="text-gray-400">Ücretsiz — ödeme yok</span>
          : kayit.odeme_yapildi
            ? <span className="text-emerald-700">{kayit.odeyen_adi ? `${kayit.odeyen_adi} ödedi` : "Ödendi"}</span>
            : <span className="text-red-600">Ödenmedi</span>}
      </DetaySatir>
      <DetaySatir etiket="Sonraki bakım">
        {(kayit.sonraki_bakim_km != null || kayit.sonraki_bakim_tarihi)
          ? [
              kayit.sonraki_bakim_km != null ? `${kayit.sonraki_bakim_km.toLocaleString("tr-TR")} ${birim}` : null,
              kayit.sonraki_bakim_tarihi ? tarihYaz(kayit.sonraki_bakim_tarihi) : null,
            ].filter(Boolean).join("  /  ")
          : "—"}
      </DetaySatir>
      {kayit.isleme_giren_ad && <DetaySatir etiket="Kaydı giren">{kayit.isleme_giren_ad}</DetaySatir>}
      {dosyalar !== undefined && <DetaySatir etiket="Dosyalar">{dosyalar}</DetaySatir>}
    </div>
  );
}
