// Bordro Takibi — şantiye kanban + drag-drop personel transferi
"use client";

import { useEffect, useState, useCallback, useMemo, useRef, useLayoutEffect } from "react";
import { getGeciciKabulDilekceleri } from "@/lib/supabase/queries/gecici-kabul-prim";
import { useAuth, useOturumFiltresi, useUzunBasma, bordroMailDegisti } from "@/hooks";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { UserPlus, Trash2, Mail, Building2, Users, Send, Eye, EyeOff, FileText, HardHat, ArrowRight, Lock, ChevronLeft, ChevronRight, ChevronDown, FileDown, FileSpreadsheet, Plus, AlertTriangle, Banknote } from "lucide-react";
import SayfayiTaniMaddesi from "@/components/shared/sayfayi-tani-maddesi";
import { sayfaMenusuAcildi } from "@/lib/tanitim/menu-kopru";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import XLSX from "xlsx-js-style";
import toast from "react-hot-toast";
import { toastSuresi } from "@/lib/utils/toast-sure";
import PersonelHizliEkleDialog from "@/components/shared/personel-hizli-ekle-dialog";
import { getSantiyelerAll, setBordroGizli } from "@/lib/supabase/queries/santiyeler";
import SicilBilgileriDialog from "@/components/shared/sicil-bilgileri-dialog";
import { getIscilikTakibi, getTumIscilikAyliklari, getSonHakedisMap } from "@/lib/supabase/queries/iscilik-takibi";
import { getDegerler } from "@/lib/supabase/queries/tanimlamalar";
import { getFirmalar } from "@/lib/supabase/queries/firmalar";
import {
  getTeknikPersonelKayitlari,
  setPersonelTeknikSantiye,
  type PersonelTeknikRow,
} from "@/lib/supabase/queries/personel-teknik";
import {
  getBordroPersoneller,
  insertBordroPersonel,
  isenCikar,
  iseGeriAl,
  transferEt,
  getAtamaGecmisiTumu,
  gunHesapla,
  gunHesaplaAyBazliOverride,
  aySonuSantiyeMap,
  updateAtama,
  deleteAtama,
  insertAtama,
  getManuelGunler,
  setManuelGun,
  deleteManuelGun,
  getBilgiNotlari,
  setBilgiNotu,
  deleteBilgiNotu,
  type BilgiNotu,
  getGunlukUcretler,
  type GunlukUcret,
} from "@/lib/supabase/queries/bordro";
import { getTumPersonelBrutUcretler, brutUcretForAy, aylikBrutTutar } from "@/lib/supabase/queries/personel-brut-ucret";
import { filtreliSantiyeler as filtreliSantiyelerHelper } from "@/lib/utils/santiye-filtre";
// Çalışılmayan dönem hesabı ORTAK: ana ekrandaki "dönem başladı" uyarısı da aynı kaynağı kullanır.
import { calisilmayanBasladiMi } from "@/lib/utils/calisilmayan-donem";
import {
  getPendingMailler,
  insertPendingMail,
  deletePendingMail,
  deletePendingMailler,
  type BordroPendingDB,
} from "@/lib/supabase/queries/bordro-pending";
import { bordroDonemIsaretle } from "@/lib/supabase/queries/bordro-gonderim";
import { OGRENIM_DURUMLARI, type Personel, type PersonelAtamaGecmisi, type PersonelAtamaManuelGun, type PersonelBrutUcret } from "@/lib/supabase/types";
import { formatKisiAdi, trAramaNormalize } from "@/lib/utils/isim";
import { NetsimRozet, netsimKaynakli } from "@/components/shared/netsim-rozet";
import { isBitimHesapla } from "@/lib/bordro/is-bitim";
import { GERIYE_DONUK_GUN } from "@/lib/bordro/geriye-donuk-gun";
import TcGosterim from "@/components/shared/tc-gosterim";
import { ALT_SERIT_DOLGU_KAPAT } from "@/lib/utils/form-alt-serit";
import { yerelBugun, yerelTarih } from "@/lib/utils/tarih";

// Telefon formatlama: 0535 535 35 35
function formatTelefon(val: string): string {
  const digits = val.replace(/\D/g, "").slice(0, 11);
  if (digits.length <= 4) return digits;
  if (digits.length <= 7) return `${digits.slice(0, 4)} ${digits.slice(4)}`;
  if (digits.length <= 9) return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
  return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7, 9)} ${digits.slice(9)}`;
}

type SantiyeBasic = {
  id: string; is_adi: string; durum: string;
  gecici_kabul_tarihi?: string | null;
  kesin_kabul_tarihi?: string | null;
  tasfiye_tarihi?: string | null;
  devir_tarihi?: string | null;
  yuklenici_firma_id?: string | null;
  isyeri_teslim_tarihi?: string | null;
  is_suresi?: number | null;  // toplam gün sayısı (bitim hesabı için)
  is_bitim_tarihi?: string | null;  // manuel girilmişse — yoksa hesaplanır
  sure_uzatimli_tarih?: string | null;  // süre uzatımı varsa nihai bitiş tarihi (yoksa null → is_bitim kullanılır)
  teknik_personel_sayisi?: number | null;
  teknik_personeller?: string[] | null;
  // Atama açılamayan kişilerin (firma sahibi vb.) doldurduğu roller — GEÇMİŞİYLE.
  // Biçim: {"rol": [{"ad","giris","cikis"}]}; önceki iki biçim de okunur.
  teknik_dis_atama?: Record<string, string | { ad: string; tarih?: string | null } | DisAtamaKayit[]> | null;
  calisilmayan_bas?: string | null; // çalışılmayan dönem başlangıcı
  calisilmayan_bit?: string | null; // çalışılmayan dönem bitişi
  ihaleli?: boolean | null;         // false → ihalesiz iş (listede ihalelilerin altında)
  sozlesme_tarihi?: string | null;  // "en yeni iş üstte" sıralaması için
  ihale_tarihi?: string | null;     // sözleşme tarihi yoksa yedek
  bordro_gizli?: boolean | null;    // true → karta sağ tıklanıp "Gizle" denmiş (sql/bordro_gizli.sql)
};
/** Atama açılamayan kişinin (firma sahibi vb.) bir teknik rolü doldurduğu dönem. */
type DisAtamaKayit = { ad: string; giris: string; cikis?: string | null };

type Firma = {
  id: string;
  firma_adi: string;
  kisa_adi?: string | null;
  // Sigortalanamayan yetkililer (firma sahibi vb.) — teknik rol atamasında seçilir.
  yetkililer?: { ad: string; gorev?: string | null }[] | null;
  renk?: string | null;  // örn. "#3b82f6"
  smtp_host?: string | null;
  smtp_user?: string | null;
  smtp_password?: string | null;
};

// Bekleyen değişiklik kaydı (mail kuyruğu için)
type PendingChange = {
  id: string;            // benzersiz id (örn. timestamp+random)
  tip: "giris" | "cikis" | "transfer";
  personelAd: string;
  personelTc?: string;
  personelGorev?: string;
  personelMeslek?: string;
  personelOgrenim?: string; // öğrenim durumu — mail gövdesinde gösterilir
  santiyeAd?: string;     // hedef şantiye (giriş/transfer)
  onceSantiyeAd?: string; // önceki şantiye (çıkış/transfer)
  tarih: string;          // YYYY-MM-DD
  // Transfer için: ESKİ atamanın bitis_tarihi (revert için kritik).
  // Backdated transferde tarih ile farklı olabilir.
  // Yoksa "tarih" değeri kullanılır (geriye uyumluluk).
  cikisTarih?: string;
  // Mail bu firmadan gönderilir (giriş/transfer→hedef şantiyenin firması; çıkış→eski şantiyenin firması)
  firmaId?: string;
  // Mail önizlemesinde her satıra eklenebilen not (kırmızı renkte gönderilir)
  not?: string;
};

/** Mail gönderimine giden zenginleştirilmiş satır. Kuyrukta (bordro_pending_mail) yalnız
 *  şantiye ADI duruyor; kimlik gönderim anında çözülür ve bildirge takibine o yazılır. */
type GonderilecekDegisiklik = PendingChange & {
  teknik?: boolean;
  teknikIsim?: string | null;
  santiyeId?: string | null;
  onceSantiyeId?: string | null;
};

/** TAMAMLANMIŞ iş = geçici kabul VEYA kesin kabul VEYA tasfiye VEYA devir tarihi dolu.
 *  Sadece geçici kabule bakmak yetmiyor: kesin kabul / tasfiye / devir ile biten ama geçici
 *  kabul tarihi girilmemiş işler "aktif" sekmesinde kalıyordu. Sekme ayrımını yapan ekran
 *  listesi de export kapsamı da buradan geçer — iki yerde ayrı ölçü olmasın. */
function santiyeTamamlandiMi(s: {
  gecici_kabul_tarihi?: string | null; kesin_kabul_tarihi?: string | null;
  tasfiye_tarihi?: string | null; devir_tarihi?: string | null;
}): boolean {
  const dolu = (v: string | null | undefined) => !!v && v.trim().length > 0;
  return dolu(s.gecici_kabul_tarihi) || dolu(s.kesin_kabul_tarihi) || dolu(s.tasfiye_tarihi) || dolu(s.devir_tarihi);
}

const PASIF_KEY = "__pasif__";
const ATANMAMIS_KEY = "__atanmamis__";
const PENDING_LS_KEY = "bordro-pending-changes";

function su_an_ay(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

// YEREL tarihi YYYY-MM-DD'ye çevir — toISOString() UTC verir, gece kayması olur.
// Uygulama lib/utils/tarih.ts'te; burada yalnız eski ad korunuyor.
const tarihStr = yerelTarih;
// ISO tarih ("2026-06-08") → "08.06.2026" (gün.ay.yıl, başına sıfırlı).
function gunAyYil(d?: string | null): string {
  if (!d) return "";
  const [y, m, g] = d.split("T")[0].split("-");
  return g && m && y ? `${g}.${m}.${y}` : d;
}
function ayDegistir(ayStr: string, delta: number): string {
  const [y, m] = ayStr.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
const TR_AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
function ayLabel(ayStr: string): string {
  const [y, m] = ayStr.split("-").map(Number);
  return `${TR_AYLAR[m - 1]} ${y}`;
}
// Türkçe karakterleri ASCII'ye çevir (PDF için)
function trAscii(s: string): string {
  return s.replace(/ğ/g, "g").replace(/Ğ/g, "G").replace(/ü/g, "u").replace(/Ü/g, "U")
    .replace(/ş/g, "s").replace(/Ş/g, "S").replace(/ö/g, "o").replace(/Ö/g, "O")
    .replace(/ç/g, "c").replace(/Ç/g, "C").replace(/ı/g, "i").replace(/İ/g, "I");
}

// Hızlı manuel gün girişi kartı (gün düzenle dialogunun başında).
// KAYDETMEZ — değişikliği onDegis ile üst dialoga bildirir; kayıt, dialogun altındaki TEK
// "Kaydet" butonuyla (diğer bölümlerle birlikte) yapılır.
function ManuelGunHizliKart({
  mevcutGun, kayitliMi, aySonGun, onDegis, adminBypass = false, ayMinGun = 0,
}: {
  mevcutGun: number;
  // Bu personel × şantiye × ay için KAYITLI bir manuel gün var mı?
  // Yoksa kutu BOŞ açılır (0 yazılı gelmez) ve kullanıcının yazdığı 0 gerçek bir değer sayılır:
  // "girişi yapılmış ama hiç çalışmamış" personel 0 gün olarak kaydedilip muhasebeye gönderilebilsin.
  kayitliMi: boolean;
  aySonGun: number;
  // null = değişiklik yok; {deger, gecerli} = bekleyen değişiklik. deger=null → kaydı SİL (doğal hesaba dön).
  onDegis: (p: { deger: number | null; gecerli: boolean } | null) => void;
  // adminBypass=true → kullanıcı admin (yönetici); sınır aşılsa bile kaydedilebilir,
  // ama uyarı görsel olarak hâlâ kırmızı görünür.
  adminBypass?: boolean;
  // ayMinGun: çıkışı yapılmış (kapalı) atamaların bu ayki kesinleşmiş günü.
  // Manuel toplam bunun ALTINA inemez (admin dahil) — kapalı dönem günleriyle oynanmaz.
  ayMinGun?: number;
}) {
  // Kayıt yoksa BOŞ aç — "0" yazılı gelirse kullanıcı 0'ı kaydedemiyordu (değişiklik sayılmıyordu).
  const [val, setVal] = useState(kayitliMi ? String(mevcutGun) : "");
  useEffect(() => { setVal(kayitliMi ? String(mevcutGun) : ""); }, [mevcutGun, kayitliMi]);
  const bos = val.trim() === "";
  // CLAMP YAPMA — kullanıcı yazdığı değeri görsün; sınır aşılırsa hata göster.
  const N = Math.max(0, parseInt(val) || 0);
  const tooHigh = !bos && N > aySonGun;
  // Çıkışı yapılmış (kapalı) atamaların günleri kesinleşmiştir; manuel toplam bu
  // tabanın (ayMinGun) ALTINA inemez — admin dahil. Bu günleri değiştirmek için
  // detay editöründen ilgili atamanın çıkış tarihi düzenlenir.
  const tooLowFloor = ayMinGun > 0 && val.trim() !== "" && N < ayMinGun;
  // Geçerli aralık [ayMinGun, aySonGun] arasıdır. Bu aralıkta uyarı YOK.
  // Kırmızı yalnızca: max'ı aşınca (tooHigh) veya kesinleşmiş taban altına inince (tooLowFloor).
  const uyari = tooHigh || tooLowFloor;
  // tooHigh: admin bypass edebilir. tooLowFloor: SADECE UYARI — kaydetmeyi engellemez.
  const bildir = (s: string) => {
    setVal(s);
    if (s.trim() === "") {
      // Kutuyu boşaltmak = manuel günü KALDIR (doğal hesaba dön). Zaten kayıt yoksa değişiklik yok.
      onDegis(kayitliMi ? { deger: null, gecerli: true } : null);
      return;
    }
    const n = Math.max(0, parseInt(s) || 0);
    const hi = n > aySonGun;
    // Kayıt YOKSA her değer (0 dahil) yeni bir kayıttır; varsa yalnız farklıysa değişiklik sayılır.
    const degisti = !kayitliMi || n !== mevcutGun;
    onDegis(degisti ? { deger: n, gecerli: !hi || !!adminBypass } : null);
  };
  return (
    <div className={`border-2 rounded-lg p-3 ${uyari ? "bg-red-50 border-red-300" : "bg-blue-50 border-blue-200"}`}>
      <div className={`text-xs font-semibold mb-1.5 ${uyari ? "text-red-700" : "text-blue-700"}`}>
        Hızlı Manuel Gün Girişi
      </div>
      <div className="flex items-center gap-2">
        <input
          type="number"
          // min={0}: sadece negatifi engeller. ayMinGun (kesinleşmiş taban) SADECE UYARIDIR
          // (tooLowFloor) — native min'e koyulursa ok tuşları taban altında kilitlenir/çalışmaz.
          min={0}
          value={val}
          placeholder="—"
          onChange={(e) => bildir(e.target.value)}
          className={`w-24 h-10 text-2xl font-bold text-center bg-white border-2 rounded-lg outline-none ${
            uyari ? "text-red-700 border-red-400 focus:border-red-500" : "text-blue-700 border-blue-300 focus:border-blue-500"
          }`}
        />
        <span className="text-sm text-gray-600">gün <span className="text-[10px] text-gray-400">{ayMinGun > 0 ? `/ min ${ayMinGun} – max ${aySonGun}` : `/ max ${aySonGun}`}</span></span>
      </div>
      {tooHigh && (
        <p className="text-xs text-red-700 font-semibold mt-2">
          ⚠️ {aySonGun} günden fazla giriş.
          {aySonGun === 0 ? " Bu personelin bu şantiyede atama günü yok." : ` Çıkış tarihine kadar olan gün sayısı: ${aySonGun}.`}
          {adminBypass
            ? <span className="block mt-0.5 text-[11px] font-normal text-red-600">Admin yetkinizle yine de kaydedebilirsiniz; ancak SGK günü 30'u aşabilir, dikkat edin.</span>
            : <span className="block mt-0.5 text-[11px] font-normal">Kaydetme engellendi.</span>}
        </p>
      )}
      {tooLowFloor && (
        <p className="text-xs text-red-700 font-semibold mt-2">
          ⚠️ Çıkışı yapılmış dönemin günleri kesinleşmiştir; en az <strong>{ayMinGun} gün</strong> girilmelidir.
          <span className="block mt-0.5 text-[11px] font-normal text-red-600">Bu günleri değiştirmek için aşağıdaki detay editöründen ilgili atamanın çıkış tarihini düzenleyebilirsiniz. Yine de bu değerle kaydedebilirsiniz.</span>
        </p>
      )}
      <p className="text-[10px] text-gray-500 mt-1.5 leading-relaxed">
        Sadece bu ay içindeki gün sayısını günceller — atamanın <strong>çıkış tarihi atılmaz</strong>, personel halen aktif kalır.
        Çıkış için aşağıdaki detay editöründe &quot;İşten Çıkış&quot; tarihini elle girin.
        <span className="block mt-1">
          <strong>0</strong> yazıp kaydedebilirsiniz — girişi yapılmış ama hiç çalışmamış personel bu ay
          <strong> 0 gün</strong> olarak muhasebeye gider. Kutuyu <strong>boş bırakırsanız</strong> manuel kayıt kaldırılır.
        </span>
      </p>
    </div>
  );
}

// Bilgi Notu kartı: gün düzenle dialogu içinde kullanılır.
// Not personel × şantiye bazlı KALICIDIR — kullanıcı silmedikçe her ay görünür.
// KAYDETMEZ — değişikliği onDegis ile üst dialoga bildirir (null = değişmedi, "" = notu sil);
// kayıt, dialogun altındaki TEK "Kaydet" ile yapılır. "Sil" yalnız kutuyu boşaltır.
function BilgiNotuKarti({
  personelId, santiyeId, notlar, onDegis,
}: {
  personelId: string;
  santiyeId: string;
  notlar: BilgiNotu[];
  onDegis: (yeniNot: string | null) => void;
}) {
  const mevcut = notlar.find((n) => n.personel_id === personelId && n.santiye_id === santiyeId);
  const mevcutNot = mevcut?.icerik ?? "";
  const [val, setVal] = useState(mevcutNot);
  useEffect(() => { setVal(mevcutNot); }, [mevcutNot]);
  const bildir = (s: string) => { setVal(s); onDegis(s !== mevcutNot ? s : null); };
  const degisti = val !== mevcutNot;
  return (
    <div className="bg-amber-50 border-2 border-amber-200 rounded-lg p-3">
      <div className="flex items-center justify-between mb-1.5">
        <div className="text-xs text-amber-800 font-semibold">📝 Bilgi Notu</div>
        <span className="text-[10px] text-gray-500">
          {degisti ? "değişiklik bekliyor — alttaki Kaydet ile kaydedilir" : mevcut ? "Mevcut not var" : ""}
        </span>
      </div>
      <textarea
        value={val}
        onChange={(e) => bildir(e.target.value)}
        rows={3}
        placeholder="Bu personel için bu ay/şantiye ile ilgili not (PDF ve Excel'de yazılır)..."
        className="w-full text-sm border border-amber-200 rounded p-2 outline-none focus:border-amber-500 bg-white resize-y"
      />
      {mevcut && (
        <div className="flex justify-end mt-1.5">
          <button
            type="button"
            onClick={() => bildir("")}
            className="px-2 py-1 text-[11px] text-red-600 border border-red-200 rounded hover:bg-red-50"
            title="Kutuyu boşaltır; alttaki Kaydet'e basınca not silinir"
          >
            Sil
          </button>
        </div>
      )}
    </div>
  );
}

// Atama satır editörü (gün düzenle dialogu için).
// KAYDETMEZ — tarih değişikliğini onDegis ile üst dialoga bildirir (null = değişiklik yok);
// kayıt, dialogun altındaki TEK "Kaydet" ile yapılır. "Sil" anında çalışır (yıkıcı işlem).
function AtamaSatir({
  atama, gunSayisi, onDegis, onDelete, isYonetici,
}: {
  atama: PersonelAtamaGecmisi;
  gunSayisi: number;
  onDegis: (p: { bas: string; bit: string | null; gecerli: boolean } | null) => void;
  onDelete: () => void;
  // Yönetici → tarihte kısıtlama yok. Diğerleri (şantiye yöneticisi dahil): max bugün, min bugünden GERIYE_DONUK_GUN gün önce.
  isYonetici: boolean;
}) {
  const [bas, setBas] = useState(atama.baslangic_tarihi);
  const [bit, setBit] = useState(atama.bitis_tarihi ?? "");
  const [halen, setHalen] = useState(atama.bitis_tarihi == null);
  const degisti = bas !== atama.baslangic_tarihi
    || (halen ? atama.bitis_tarihi !== null : bit !== (atama.bitis_tarihi ?? ""));
  // Çıkış tarihi başlangıçtan önce olamaz
  const tarihHatasi = !halen && bit && bas && bit < bas;
  // Her tarih/halen değişiminde bekleyen durumu üst dialoga bildir
  const bildir = (nBas: string, nBit: string, nHalen: boolean) => {
    setBas(nBas); setBit(nBit); setHalen(nHalen);
    const nDegisti = nBas !== atama.baslangic_tarihi
      || (nHalen ? atama.bitis_tarihi !== null : nBit !== (atama.bitis_tarihi ?? ""));
    const nHata = !nHalen && !!nBit && !!nBas && nBit < nBas;
    onDegis(nDegisti ? { bas: nBas, bit: nHalen ? null : (nBit || null), gecerli: !nHata } : null);
  };
  // Yönetici hariç tüm kullanıcılar için tarih kısıtlaması: bugünden GERIYE_DONUK_GUN gün geri, bugünden ileri yok
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const todayStr = tarihStr(today);
  const minDate = new Date(today); minDate.setDate(minDate.getDate() - GERIYE_DONUK_GUN);
  const minDateStr = tarihStr(minDate);
  return (
    <div className={`border rounded-lg p-3 ${degisti ? "border-blue-300 bg-blue-50" : "border-gray-200 bg-gray-50"}`}>
      <div className="grid grid-cols-2 gap-2 mb-2">
        <div>
          <label className="text-[10px] text-gray-500">İşe Başlama</label>
          <input type="date" value={bas} onChange={(e) => bildir(e.target.value, bit, halen)}
            min={isYonetici ? undefined : minDateStr}
            max={isYonetici ? undefined : todayStr}
            className="w-full h-8 border rounded px-2 text-xs" />
        </div>
        <div>
          <label className="text-[10px] text-gray-500 flex items-center justify-between">
            <span>İşten Çıkış</span>
            <span className="flex items-center gap-1">
              <input type="checkbox" checked={halen} onChange={(e) => bildir(bas, bit, e.target.checked)} className="cursor-pointer" />
              <span className="text-[10px]">Halen</span>
            </span>
          </label>
          <input type="date" value={halen ? "" : bit} onChange={(e) => bildir(bas, e.target.value, halen)}
            min={isYonetici ? (bas || undefined) : (bas && bas > minDateStr ? bas : minDateStr)}
            max={isYonetici ? undefined : todayStr}
            disabled={halen}
            className={`w-full h-8 border rounded px-2 text-xs disabled:bg-gray-100 ${tarihHatasi ? "border-red-400 bg-red-50" : ""}`} />
        </div>
      </div>
      {tarihHatasi && (
        <p className="text-[10px] text-red-600 font-semibold mb-1.5">
          ⚠️ İşten çıkış tarihi, işe başlama tarihinden önce olamaz.
        </p>
      )}
      <div className="flex items-center justify-between">
        <span className="text-xs text-emerald-700 font-semibold">Bu ayda: {gunSayisi} gün</span>
        <div className="flex items-center gap-2">
          {degisti && !tarihHatasi && (
            <span className="text-[10px] text-blue-600">değişiklik bekliyor — alttaki Kaydet ile</span>
          )}
          <button type="button" onClick={onDelete}
            className="px-2 py-1 text-[11px] text-red-600 border border-red-200 rounded hover:bg-red-50">
            Sil
          </button>
        </div>
      </div>
    </div>
  );
}

// Yeni atama ekleme satırı
function YeniAtamaSatir({
  defaultBaslangic, defaultBitis, onEkle, isYonetici,
}: {
  defaultBaslangic: string;
  defaultBitis: string;
  onEkle: (baslangic: string, bitis: string | null) => void;
  isYonetici: boolean;
}) {
  const [acik, setAcik] = useState(false);
  const [bas, setBas] = useState(defaultBaslangic);
  const [bit, setBit] = useState(defaultBitis);
  const [halen, setHalen] = useState(false);
  // Çıkış tarihi başlangıçtan önce olamaz
  const tarihHatasi = !halen && bit && bas && bit < bas;
  // Yönetici hariç tarih kısıtlaması
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const todayStr = tarihStr(today);
  const minDate = new Date(today); minDate.setDate(minDate.getDate() - GERIYE_DONUK_GUN);
  const minDateStr = tarihStr(minDate);
  if (!acik) {
    return (
      <button type="button" onClick={() => setAcik(true)}
        className="w-full text-xs border-2 border-dashed border-gray-300 rounded-lg py-2 text-gray-500 hover:border-emerald-500 hover:text-emerald-600">
        + Yeni atama ekle
      </button>
    );
  }
  return (
    <div className="border border-emerald-200 rounded-lg p-3 bg-emerald-50">
      <div className="grid grid-cols-2 gap-2 mb-2">
        <div>
          <label className="text-[10px] text-gray-500">İşe Başlama</label>
          <input type="date" value={bas} onChange={(e) => setBas(e.target.value)}
            min={isYonetici ? undefined : minDateStr}
            max={isYonetici ? undefined : todayStr}
            className="w-full h-8 border rounded px-2 text-xs" />
        </div>
        <div>
          <label className="text-[10px] text-gray-500 flex items-center justify-between">
            <span>İşten Çıkış</span>
            <span className="flex items-center gap-1">
              <input type="checkbox" checked={halen} onChange={(e) => setHalen(e.target.checked)} className="cursor-pointer" />
              <span className="text-[10px]">Halen</span>
            </span>
          </label>
          <input type="date" value={halen ? "" : bit} onChange={(e) => setBit(e.target.value)}
            min={isYonetici ? (bas || undefined) : (bas && bas > minDateStr ? bas : minDateStr)}
            max={isYonetici ? undefined : todayStr}
            disabled={halen}
            className={`w-full h-8 border rounded px-2 text-xs disabled:bg-gray-100 ${tarihHatasi ? "border-red-400 bg-red-50" : ""}`} />
        </div>
      </div>
      {tarihHatasi && (
        <p className="text-[10px] text-red-600 font-semibold mb-1.5">
          ⚠️ İşten çıkış tarihi, işe başlama tarihinden önce olamaz.
        </p>
      )}
      <div className="flex justify-end gap-1">
        <button type="button" onClick={() => setAcik(false)}
          className="px-2 py-1 text-[11px] text-gray-500 border border-gray-200 rounded hover:bg-gray-50">İptal</button>
        <button type="button"
          disabled={!!tarihHatasi}
          onClick={() => { onEkle(bas, halen ? null : (bit || null)); setAcik(false); }}
          className="px-3 py-1 text-[11px] bg-emerald-600 text-white rounded hover:bg-emerald-700 disabled:bg-gray-300 disabled:cursor-not-allowed">Ekle</button>
      </div>
    </div>
  );
}

// Atama listesi — şantiye-bazlı atamaları gösterir.
// Varsayılan: en yeni 2 tanesini gösterir. Daha fazlası varsa "Devamını Gör" butonu çıkar.
function AtamaListesi({
  atamalar, liste, ayInGun, onDegis, onDelete, isYonetici,
}: {
  atamalar: PersonelAtamaGecmisi[];
  liste: PersonelAtamaGecmisi[];
  ayInGun: (a: PersonelAtamaGecmisi) => number;
  // Satırdaki tarih değişikliği bekleyen olarak üst dialoga bildirilir (null = o satırda değişiklik kalmadı)
  onDegis: (atamaId: string, p: { bas: string; bit: string | null; gecerli: boolean } | null) => void;
  onDelete: (atamaId: string) => void;
  isYonetici: boolean;
}) {
  const [hepsiniGoster, setHepsiniGoster] = useState(false);
  const VARSAYILAN_LIMIT = 2;
  const gosterilenler = hepsiniGoster ? atamalar : atamalar.slice(0, VARSAYILAN_LIMIT);
  const gizliSayi = Math.max(0, atamalar.length - VARSAYILAN_LIMIT);
  return (
    <div className="border-2 border-gray-200 rounded-lg p-3 bg-gray-50 space-y-2">
      <div className="flex items-center justify-between">
        <div className="text-xs font-semibold text-gray-700">📅 Giriş / Çıkış Tarihleri</div>
        <span className="text-[10px] text-gray-500">{atamalar.length} atama</span>
      </div>
      {atamalar.length === 0 && (
        <p className="text-xs text-gray-400 italic">Bu şantiyede henüz atama yok. Aşağıdan yeni atama ekleyebilirsiniz.</p>
      )}
      {gosterilenler.map((a) => {
        const cakisanAyDa = liste.find((l) => l.id === a.id);
        const aylikGun = cakisanAyDa ? ayInGun(a) : 0;
        return (
          <AtamaSatir
            key={a.id}
            atama={a}
            gunSayisi={aylikGun}
            onDegis={(p) => onDegis(a.id, p)}
            onDelete={() => onDelete(a.id)}
            isYonetici={isYonetici}
          />
        );
      })}
      {gizliSayi > 0 && (
        <button
          type="button"
          onClick={() => setHepsiniGoster((v) => !v)}
          className="w-full text-xs py-2 rounded-lg border border-dashed border-gray-300 text-gray-600 hover:border-blue-400 hover:text-blue-600 hover:bg-blue-50 font-semibold"
        >
          {hepsiniGoster ? "▲ Daha Az Göster" : `▼ Devamını Gör (${gizliSayi} atama daha)`}
        </button>
      )}
    </div>
  );
}

// Hangi durumdaki şantiyeler gösterilecek:
//  - "aktif" → sadece durum=aktif
//  - "pasif" → durum=tamamlandi / tasfiye / devir (yani aktif olmayan tüm işler)
type GosterilecekDurum = "aktif" | "pasif";

type BordroTakibiProps = {
  gosterilecekDurum?: GosterilecekDurum;
};

/** "Saha Elemanı …#3" → "Saha Elemanı …". Dış atama ve personel ataması rolleri
 *  "ad#sıra" ile anahtarlıyor; ekranda sıra gösterilmez. */
const rolAdi = (k: string) => k.replace(/#\d+$/, "");

/** personel_teknik.teknik_isim → anahtar listesi ("ad#sıra").
 *  DÜZ split(",") KULLANILAMAZ: rol adının İÇİNDE virgül olabiliyor —
 *  "Saha Elemanı - Harita Mühendisi, Harita Teknikeri veya Topoğraf 3 Yıl Deneyimli".
 *  Virgülden bölününce anahtar ikiye parçalanıyor, hiçbir kutucuk eşleşmiyor ve
 *  rol seçili görünmüyordu (başlık "1 seçili" derken tik basmıyordu). */
function teknikAnahtarlari(ham: string | null | undefined): string[] {
  const t = (ham ?? "").trim();
  if (!t) return [];
  const m = Array.from(t.matchAll(/(.+?)#(\d+)(?:,\s*|$)/g));
  if (m.length > 0) return m.map((x) => `${x[1].trim()}#${x[2]}`);
  return [t];   // eski format: indekssiz tek ad
}

/** BU ÜÇ BİLEŞEN (SantiyeAccordion / PersonelTablo / PersonelSatir) BİLEŞEN DIŞINDA
 *  DURMAK ZORUNDA. BordroTakibi'nin İÇİNDE tanımlıyken her render'da yeni bir bileşen
 *  kimliği doğuyordu: React elemanı farklı tip sayıp bütün accordion ağacını söküp
 *  yeniden kuruyordu. Belirtisi: arama kutusuna yazarken sonuç HİÇ değişmese bile
 *  (103 satır → aynı 103 satır) her <tr> yeniden yaratılıyor ve tek tuş ~150 ms
 *  sürüyordu (24.12.2026).
 *
 *  Gövdeler değişmedi; BordroTakibi'den okudukları değerler tek bir `ctx` nesnesiyle
 *  taşınıp girişte açılıyor. Buraya yeni bir değer gerekirse BordroCtx'e EKLE —
 *  bileşeni tekrar içeri almak yavaşlığı geri getirir. */
type BordroCtx = {
  seciliAy: string;
  santiyeler: SantiyeBasic[];
  atamalar: PersonelAtamaGecmisi[];
  manuelGunler: PersonelAtamaManuelGun[];
  brutUcretGecmisi: PersonelBrutUcret[];
  gunlukUcretler: GunlukUcret[];
  primMap: Map<string, { yatmasiGereken: number; yatan: number; sonAy: string | null; bedel: number; kesif: number; ff: number; ffNetsim: boolean; oran: number; gerceklesen: number; gerceklesenNetsim: boolean; tahminiFF: number; yatmasiGerekenTahminsiz: number }>;
  sonHakedisMap: Map<string, { kesif: number; fark: number; tarih: string | null }>;
  iscilikBitimMap: Map<string, {
    baslangic_tarihi: string | null;
    sure_text: string | null;
    is_bitim_tarihi: string | null;
    isyeri_teslim_tarihi: string | null;
    is_suresi: number | null;
  }>;
  gunMap: Map<string, Map<string, number>>;
  naturalGunMap: Map<string, Map<string, number>>;
  aktifSantiyeMap: Map<string, Set<string>>;
  teknikPersonelMap: Map<string, Set<string>>;
  teknikIsimMap: Map<string, string>;
  personelAySonuToplamMap: Map<string, number>;
  personelAyTavanMap: Map<string, number>;
  personelEfektifToplamMap: Map<string, number>;
  selectedKeys: Set<string>;
  tahminiFFKapali: boolean;
  isReadOnly: boolean;
  yEkle: boolean;
  yDuzenle: boolean;
  tcTamGorebilir: boolean;
  kartMenuAcildiRef: React.RefObject<boolean>;
  bordroToplamForSantiye: (santiyeId: string) => number;
  yatmasiGerekenFor: (prim: { yatmasiGereken: number; yatmasiGerekenTahminsiz: number }) => number;
  otuzuDolduramiyorMu: (personelId: string) => boolean;
  santiyeAdiKisa: (santiyeId: string) => string;
  toggleSecim: (personelId: string, sutunKey: string) => void;
  setBilgiSantiyeId: React.Dispatch<React.SetStateAction<string | null>>;
  setTahminiFFKapali: React.Dispatch<React.SetStateAction<boolean>>;
  setCikisOnay: React.Dispatch<React.SetStateAction<{ personel: Personel; santiyeId: string } | null>>;
  setGeriAlPersonel: React.Dispatch<React.SetStateAction<Personel | null>>;
  setGeriAlSantiye: React.Dispatch<React.SetStateAction<string>>;
  setGunEdit: React.Dispatch<React.SetStateAction<{ personel: Personel; santiyeId: string } | null>>;
};

// Accordion satırı: işin adı + sayım + chevron, tıklayınca açılıp altta personel listesi
function SantiyeAccordion({
  ctx,
  santiyeId, baslik, renk, count, tumGun, acik, tumSecili, teknikPersoneller, disAtamaOzet,
  suresiGecenGun = null, dilekceTarihi = null,
  onToggle, onTumunuSecToggle, onPlus, onKartMenu, onKartBasiliBasla, onKartBasiliHareket, onKartBasiliBitir, children,
}: {
  ctx: BordroCtx;
  santiyeId: string;
  baslik: string;
  renk: string;
  count: number;
  tumGun: number;
  acik: boolean;
  tumSecili: boolean;
  teknikPersoneller?: string[] | null;
  disAtamaOzet?: string | null;
  /** Bitim tarihi geçtiyse kaç gün geçtiği; geçmemişse null. */
  suresiGecenGun?: number | null;
  /** Geçici kabul dilekçesi verildiyse tarihi — "kabul bekleniyor" ile
   *  "süre doldu, dilekçe bile yok" ayrımı için. */
  dilekceTarihi?: string | null;
  onKartMenu?: (x: number, y: number) => void;
  onKartBasiliBasla?: (x: number, y: number) => void;
  /** Parmak kaydı — eşiği aşarsa basılı tutma iptal edilir (kaydırma yapılıyordur). */
  onKartBasiliHareket?: (x: number, y: number) => void;
  onKartBasiliBitir?: () => void;
  onToggle: () => void;
  onTumunuSecToggle: () => void;
  onPlus?: () => void;
  children: React.ReactNode;
}) {
  const {
    iscilikBitimMap, santiyeler, seciliAy, primMap, sonHakedisMap,
    bordroToplamForSantiye, yatmasiGerekenFor, tahminiFFKapali, setTahminiFFKapali,
    setBilgiSantiyeId, kartMenuAcildiRef,
  } = ctx;

  void santiyeId;

  // İş bitim tarihi ve kalan gün hesabı — öncelik sırası:
  // 0) SÜRE UZATIMI VARSA → santiye.sure_uzatimli_tarih (nihai/uzatımlı bitiş). Kullanıcı isteği:
  //    uzatım yoksa bu alan boştur → normal bitim tarihine düşülür (1-3).
  // 1) iscilik_takibi.baslangic_tarihi + sure_text toplam (işçilik durum raporu formatı)
  // 2) santiye.is_bitim_tarihi manuel
  // 3) santiye.isyeri_teslim_tarihi + is_suresi
  const bitimBilgi = (() => {
    if (santiyeId === PASIF_KEY || santiyeId === ATANMAMIS_KEY) return null;
    const info = iscilikBitimMap.get(santiyeId);
    const s = santiyeler.find((x) => x.id === santiyeId);
    const bitimTarihi = isBitimHesapla({
      sureUzatimliTarih: s?.sure_uzatimli_tarih,
      isBitimTarihi: info?.is_bitim_tarihi ?? s?.is_bitim_tarihi,
      baslangicTarihi: info?.baslangic_tarihi,
      sureText: info?.sure_text,
      isyeriTeslimTarihi: info?.isyeri_teslim_tarihi ?? s?.isyeri_teslim_tarihi,
      isSuresi: info?.is_suresi ?? s?.is_suresi,
    });
    if (!bitimTarihi) return null;
    // Kalan gün: bitim - bugün
    const bugun = new Date();
    bugun.setHours(0, 0, 0, 0);
    const bitim = new Date(bitimTarihi + "T00:00:00");
    const kalanGun = Math.ceil((bitim.getTime() - bugun.getTime()) / 86400000);
    const fmtTr = (d: string) => {
      const dt = new Date(d + "T00:00:00");
      return isNaN(dt.getTime()) ? d : dt.toLocaleDateString("tr-TR");
    };
    return { bitimTarihi: fmtTr(bitimTarihi), kalanGun };
  })();
  // Çalışılmayan dönem BAŞLADIYSA iş adının yanında tam aralığı "GG.AA / GG.AA" göster.
  // Ölçü satırın grisiyle AYNI (calisilmayanBasladiMi): rozet de tam başlangıç gününde çıkar —
  // 25 Kasım'da başlayan dönem için Kasım'ın 1'inde değil, 25'inde.
  const calDonemEtiket = (() => {
    if (santiyeId === PASIF_KEY || santiyeId === ATANMAMIS_KEY) return null;
    const s = santiyeler.find((x) => x.id === santiyeId);
    if (!s || (!s.calisilmayan_bas && !s.calisilmayan_bit)) return null;
    if (!calisilmayanBasladiMi(s.calisilmayan_bas, s.calisilmayan_bit, seciliAy)) return null;
    const ga = (v: string | null | undefined) => { const [m, d] = (v ?? "").split("-"); return `${d || "??"}.${m || "??"}`; }; // "AA-GG" → "GG.AA"
    return `${ga(s.calisilmayan_bas)} / ${ga(s.calisilmayan_bit)}`;
  })();
  return (
    // SÜRESİ DOLMUŞ İŞ: listenin altında durur, gizlenmez — bu işlerde hâlâ sigortalı
    // olabiliyor ve asıl fazla prim ödemesi orada oluyor.
    //
    // BİTMİŞ SAYILMANIN ÖLÇÜSÜ TEK BAŞINA TARİH DEĞİL (07.11.2026):
    // süresi geçen her kart soluklaşıp listenin altına atılıyordu. Panelde soluk
    // görünüm "pasif" demek; içinde 4 kişi sigortalı olan Karabük işi bu yüzden pasif
    // sanıldı. Sözleşme süresinin dolması işi kapatmaz — geçici kabul, süre uzatımı ve
    // primin tamamlanması ayrı süreçler, bu işlerde fazla prim ödemesi de oluyor.
    // Ölçü: SÜRESİ GEÇMİŞ **VE** ÜSTÜNDE KİMSE YOK → bitmiş sayılır, soluklaşır ve
    // altta durur. Bir kişi bile varsa iş devam ediyordur: devam eden işlerle birlikte
    // yukarıda ve aynı canlılıkta durur, "süre doldu" bilgisini tarihin yanındaki
    // "N gün geçti" yazısı ile dilekçe rozeti taşır.
    // Aynı ölçü sıralamada da kullanılıyor (bkz. isGrubu) — ikisi birlikte değişmeli.
    <div
      data-santiye-id={santiyeId === PASIF_KEY || santiyeId === ATANMAMIS_KEY ? undefined : santiyeId}
      className={`bg-white rounded-lg border-2 overflow-hidden shadow-md ${
      suresiGecenGun != null && count === 0 ? "border-gray-200 opacity-70" : "border-gray-300"
    }`}>
      {/* lg:min-h — kartların hepsi aynı yükseklikte dursun diye. Sağdaki rakam bloğu
          işe göre 2 ile 4 satır arasında değişiyordu (fiyat farkı ve tahmini FF yalnız
          doluysa yazılıyor) ve kart boyu onunla birlikte oynuyordu. 4 satırlık yükseklik
          (4 × 12px + py-2.5) taban olarak sabitlendi; rakamı hiç olmayan kartlar da
          aynı boyda kalıyor. Dar ekranda rakamlar gizli olduğundan taban da uygulanmaz. */}
      {/* KART MENÜSÜ: sağ tık (telefonda yarım saniye basılı tutma) kartın HER YERİNDE
          açılır — Sicil Bilgileri / Teknik Personel Ata / Gizle. Eskiden yalnız teknik
          personel satırına sağ tıklanınca açılıyordu, o satır olmayan kartta menüye
          ulaşılamıyordu. İçerideki teknik satırları aynı menüyü açmaya devam ediyor
          (kendi ipuçları duruyor), olayı durdurdukları için çift açılma olmuyor. */}
      <div
        // select-none + touch-callout: telefonda basılı tutunca Android/iOS kendi metin
        // seçme balonunu açıyordu; bizim menü onun altında kalıyordu.
        className="flex select-none items-center gap-2 px-3 py-2.5 lg:min-h-[4.25rem] cursor-pointer hover:bg-gray-50 transition-colors border-l-4"
        style={{ borderLeftColor: renk, WebkitTouchCallout: "none" }}
        onClick={() => {
          // Basılı tutup menü açıldıysa parmağı kaldırınca gelen tıklama kartı da
          // açıyordu; menü açıldıysa bu tıklama yutulur.
          if (kartMenuAcildiRef.current) { kartMenuAcildiRef.current = false; return; }
          onToggle();
        }}
        // stopPropagation: sayfa geneli uzun basma sayacı da dolmasın — kartın menüsü
        // açılacakken bir an "iş seçilmedi" menüsü görünürdü.
        onTouchStart={(e) => { e.stopPropagation(); const d = e.touches[0]; onKartBasiliBasla?.(d.clientX, d.clientY); }}
        onTouchEnd={() => onKartBasiliBitir?.()}
        onTouchCancel={() => onKartBasiliBitir?.()}
        onTouchMove={(e) => { const d = e.touches[0]; onKartBasiliHareket?.(d.clientX, d.clientY); }}
      >
        {acik ? <ChevronDown size={16} className="text-gray-400 flex-shrink-0" /> : <ChevronRight size={16} className="text-gray-400 flex-shrink-0" />}
        {/* SOL SÜTUN: iş adı + prim/bitim satırları. lg'de sabit genişlik → uzun adlar hep aynı
            noktada kesilir, gri ayırıcı çizgi ve sağdaki sözleşme rakamları her kartta aynı hizadan
            başlar. Yüzde KULLANILMAZ: yüzde kalan genişliğe göre ölçülür, sağdaki rozetler
            (ör. "41 gün") karttan karta değişince çizgi kayardı. */}
        {/* SOL SÜTUN iki hücre: solda metin (iş adı + prim/bitim satırları), sağda sigortalı
            kişi rozeti. items-center → rozet sütunun TAMAMINA göre yukarı-aşağı ortalanır
            (eskiden başlık satırının içindeydi, üste yapışıyordu). */}
        <div className="flex items-center gap-2 flex-1 min-w-0 lg:flex-none lg:w-[28rem] 2xl:w-[34rem] lg:border-r lg:border-gray-300 lg:pr-3">
          <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            {/* İş adı 60 karakterde kesilir. truncate (CSS) kalan yeri kadar gösteriyordu;
                60 karakter sabit bir sınır koyar, ad ne olursa olsun aynı uzunlukta durur.
                Tam ad title'da (üzerine gelince) duruyor. Hizalamaya dokunulmadı. */}
            <h3 className="font-bold text-sm text-[#1E3A5F] truncate" title={baslik}>
              {baslik.length > 60 ? baslik.slice(0, 60) + "…" : baslik}
            </h3>
            {/* Süresi dolmuş işte rozet YALNIZ dilekçe durumunu söyler; kaç gün
                geçtiği zaten kartta tarihin yanında yazıyor, tekrarlamaya gerek yok. */}
            {suresiGecenGun != null && (
              dilekceTarihi ? (
                <span className="flex-shrink-0 whitespace-nowrap rounded border border-sky-300 bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800"
                  title={`İş bitti, geçici kabul dilekçesi ${new Date(dilekceTarihi + "T00:00:00").toLocaleDateString("tr-TR")} tarihinde verildi; kabul bekleniyor.`}>
                  Dilekçe verildi · {new Date(dilekceTarihi + "T00:00:00").toLocaleDateString("tr-TR")}
                </span>
              ) : (
                <span className="flex-shrink-0 whitespace-nowrap rounded border border-red-300 bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-700"
                  title="Bitim tarihi geçmiş ama geçici kabul dilekçesi kaydı yok. Süre uzatımı işlenmemiş ya da dilekçe verilmemiş olabilir.">
                  Dilekçe yok
                </span>
              )
            )}
            {calDonemEtiket && (
              <span className="text-[10px] font-semibold text-amber-800 bg-amber-100 border border-amber-300 px-1.5 py-0.5 rounded flex-shrink-0 whitespace-nowrap" title="Çalışılmayan dönem">
                ⛔ {calDonemEtiket}
              </span>
            )}
          </div>
          {/* ATANMAMIŞ teknik personel listesi — başlık altında uyarı satırı.
              PDF/Excel çıktısı ile tutarlı: sadece kimseye verilmemiş roller görünür. */}
          {teknikPersoneller && teknikPersoneller.length > 0 && (
            <div
              onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onKartMenu?.(e.clientX, e.clientY); }}
              onTouchStart={(e) => { e.stopPropagation(); const d = e.touches[0]; onKartBasiliBasla?.(d.clientX, d.clientY); }}
              onTouchEnd={() => onKartBasiliBitir?.()}
              onTouchCancel={() => onKartBasiliBitir?.()}
              onTouchMove={(e) => { const d = e.touches[0]; onKartBasiliHareket?.(d.clientX, d.clientY); }}
              className="text-[10px] text-red-600 mt-0.5 truncate select-none"
              title={`Atanmamış Teknik Personel: ${teknikPersoneller.map(rolAdi).join(", ")}\nAtama açılamayan biri (firma sahibi vb.) dolduruyorsa SAĞ TIKLAYIN.`}
            >
              <span className="font-semibold">Atanmamış Teknik:</span> {teknikPersoneller.map(rolAdi).join(", ")}
            </div>
          )}
          {/* Bordro dışından doldurulan roller — hem bilgi hem düzeltme girişi.
              Uyarı kalktıktan sonra bu kaydı değiştirecek başka bir yer kalmıyordu.
              ETİKET: eskiden "Teknik (atamasız)" yazıyordu ve rol DOLU olduğu hâlde
              boşmuş gibi okunuyordu — firma yetkilisi atandığı hâlde "atamasız" görünmesi
              kafa karıştırdı. Bu kişiler sigortalanamadığı için bordroda atamaları yok;
              rol onlarla dolu. Bunu MOR renk zaten anlatıyor, ayrıca yazmaya gerek yok;
              ayrıntı ipucunda duruyor. "Atanmamış Teknik" (kırmızı, üstteki satır)
              gerçekten BOŞ rolleri gösterir — ikisi ayrı şey. */}
          {disAtamaOzet && (
            <div
              onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onKartMenu?.(e.clientX, e.clientY); }}
              onTouchStart={(e) => { e.stopPropagation(); const d = e.touches[0]; onKartBasiliBasla?.(d.clientX, d.clientY); }}
              onTouchEnd={() => onKartBasiliBitir?.()}
              onTouchCancel={() => onKartBasiliBitir?.()}
              onTouchMove={(e) => { const d = e.touches[0]; onKartBasiliHareket?.(d.clientX, d.clientY); }}
              className="text-[10px] text-indigo-700 mt-0.5 truncate select-none"
              title="Rol DOLU — bordroda ataması olmayan biri (firma yetkilisi vb.) tarafından dolduruldu. Değiştirmek için SAĞ TIKLAYIN."
            >
              <span className="font-semibold">Teknik personel:</span>{" "}
              {disAtamaOzet}
            </div>
          )}
          {(() => {
            // Prim hesabı: yatması gereken - yatan - bordroToplam = sonuç
            if (santiyeId === PASIF_KEY || santiyeId === ATANMAMIS_KEY) return null;
            const prim = primMap.get(santiyeId);
            if (!prim) return null;
            const yatmasi = yatmasiGerekenFor(prim);
            const yatan = prim.yatan;
            const bordro = bordroToplamForSantiye(santiyeId);
            if (yatmasi === 0 && yatan === 0 && bordro === 0) return null;
            const sonuc = yatmasi - yatan - bordro;
            const fmt = (n: number) => n.toLocaleString("tr-TR", { maximumFractionDigits: 2 });
            const sonucClass = sonuc < 0 ? "text-red-600" : sonuc > 0 ? "text-emerald-700" : "text-gray-600";
            // Title: mobilde TruncateTooltip bunu toast olarak gösterir — formülün adı yerine
            // gerçek rakamları (etiketli olarak) göster ki kullanıcı hesabı görebilsin.
            const titleMetni =
              `Sözleşme Bedeli: ${fmt(prim.bedel)} ₺\n` +
              `Ek Sözleşme Bedeli: ${fmt(prim.kesif)} ₺\n` +
              `Fiyat Farkı: ${fmt(prim.ff)} ₺${prim.ffNetsim ? " (Netsim)" : ""}\n` +
              `Tahmini Fiyat Farkı: ${fmt(prim.tahminiFF)} ₺${tahminiFFKapali ? " — HESAP DIŞI" : ""}\n` +
              `Asgari İşçilik Oranı: %${prim.oran}\n` +
              `──────────\n` +
              `Yatması Gereken: ${fmt(yatmasi)} ₺   = (${fmt(prim.bedel)} + ${fmt(prim.kesif)} + ${fmt(prim.ff)}${tahminiFFKapali ? "" : ` + ${fmt(prim.tahminiFF)}`}) × %${prim.oran}\n` +
              `Yatan: ${fmt(yatan)} ₺\n` +
              `Bordro Tahmini: ${fmt(bordro)} ₺\n` +
              `Sonuç: ${fmt(sonuc)} ₺`;
            return (
              <div className="text-[10px] text-gray-500 font-mono mt-0.5 truncate" title={titleMetni}>
                <span className="text-[#1E3A5F]">{fmt(yatmasi)}</span>
                <span> − </span>
                <span className="text-emerald-700">{fmt(yatan)}</span>
                <span> − </span>
                <span className="text-gray-400">{fmt(bordro)}</span>
                <span> = </span>
                <span className={`font-bold ${sonucClass}`}>{fmt(sonuc)}</span>
                {bitimBilgi && (
                  <>
                    <span className="mx-2 text-gray-300">|</span>
                    <span className="text-[#1E3A5F]" title="İş bitim tarihi">📅 {bitimBilgi.bitimTarihi}</span>
                    <span className={`ml-1.5 font-semibold ${
                      bitimBilgi.kalanGun < 0
                        ? "text-red-600"
                        : bitimBilgi.kalanGun <= 30
                          ? "text-orange-600"
                          : "text-emerald-700"
                    }`} title="Bugünden bitim tarihine kalan gün">
                      ({bitimBilgi.kalanGun >= 0 ? `${bitimBilgi.kalanGun} gün kaldı` : `${Math.abs(bitimBilgi.kalanGun)} gün geçti`})
                    </span>
                  </>
                )}
              </div>
            );
          })()}
          {/* Prim hesabı yoksa bile, iş bitim tarihi varsa ayrı satırda göster */}
          {bitimBilgi && (() => {
            const prim = primMap.get(santiyeId);
            const primVar = prim && (prim.yatmasiGereken !== 0 || prim.yatan !== 0 || bordroToplamForSantiye(santiyeId) !== 0);
            if (primVar) return null; // zaten yukarıda gösterildi
            return (
              <div className="text-[10px] text-gray-500 font-mono mt-0.5 truncate">
                <span className="text-[#1E3A5F]">📅 {bitimBilgi.bitimTarihi}</span>
                <span className={`ml-1.5 font-semibold ${
                  bitimBilgi.kalanGun < 0
                    ? "text-red-600"
                    : bitimBilgi.kalanGun <= 30
                      ? "text-orange-600"
                      : "text-emerald-700"
                }`}>
                  ({bitimBilgi.kalanGun >= 0 ? `${bitimBilgi.kalanGun} gün kaldı` : `${Math.abs(bitimBilgi.kalanGun)} gün geçti`})
                </span>
              </div>
            );
          })()}
          </div>
          {/* Rozet hücresi: solunda dik çizgi, sağda sütunu bitiren çizgiye yaslı.
              self-stretch → çizgi sütun boyunca iner, rozet ortasında durur. */}
          <div className="self-stretch flex items-center border-l border-gray-300 pl-2 flex-shrink-0">
            <span
              className="text-xs bg-gray-100 border border-gray-300 px-2 py-0.5 rounded-full font-semibold text-gray-700 whitespace-nowrap"
              title="Bu işte sigortalı kişi sayısı"
            >
              {count} kişi
            </span>
          </div>
        </div>
        {/* SAĞ SÜTUN: sözleşme bedeli / ek sözleşme bedeli (= keşif artışı) / fiyat farkı.
            Etiket solda, tutar sağda; 2 sütunlu grid + tabular-nums ile rakamlar hem kendi
            içinde hem kartlar arasında hizalı. Sol sütunun YANINDA durur → kart yüksekliği
            artmaz. Bu üç rakam alttaki SGK prim satırının "yatması gereken" ayağını besler:
            (sözleşme bedeli + keşif artışı + fiyat farkı) × işçilik oranı / 100.
            Fiyat farkı sadece doluysa satır açar. lg altında yan yana sığmadığı için gizlenir;
            telefonda aynı bilgiler başlıktaki ₺ tuşuyla açılan pencerede gösterilir. */}
        {(() => {
          // Rakamı olmayan işte (ör. ihalesiz "İkikat Merkez") bile aynı genişlikte BOŞ sütun
          // bırakılır — yoksa kişi sayısı / "Tümünü Seç" rozetleri sola kayıp diğer kartlarla
          // hizasız durur.
          const bosSutun = <div className="hidden lg:block flex-1" aria-hidden="true" />;
          if (santiyeId === PASIF_KEY || santiyeId === ATANMAMIS_KEY) return bosSutun;
          const prim = primMap.get(santiyeId);
          if (!prim) return bosSutun;
          if (prim.bedel === 0 && prim.kesif === 0 && prim.ff === 0) return bosSutun;
          // Para formatı: binlik ayraç + her zaman 2 ondalık.
          const fmt = (n: number) => n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
          // Yüzde biçimi: "%82,23"
          const yuzde = (n: number) => `%${n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
          // opt.tiklama verilirse satır anahtar gibi davranır (tahmini FF açma/kapama);
          // opt.kapali ise etiket ve tutar kırmızı çizgiyle üzeri çizili gösterilir.
          const satir = (etiket: string, deger: number, renk: string, ipucu: string, ek?: React.ReactNode,
                         opt?: { tiklama?: () => void; kapali?: boolean }) => (
            <>
              <span
                className={`whitespace-nowrap ${opt?.kapali ? "text-gray-300 line-through decoration-red-500 decoration-2" : "text-gray-400"}${opt?.tiklama ? " cursor-pointer select-none hover:text-[#1E3A5F]" : ""}`}
                title={ipucu}
                onClick={opt?.tiklama ? (e) => { e.stopPropagation(); opt.tiklama!(); } : undefined}
              >{etiket}</span>
              <span className={`text-right tabular-nums font-semibold whitespace-nowrap ${opt?.kapali ? "text-gray-300 line-through decoration-red-400" : deger === 0 ? "text-gray-300" : renk}`} title={ipucu}>
                {fmt(deger)}
              </span>
              {/* Üçüncü sütun = ekler (Netsim rozeti, gerçekleşen tutar/oran). Bunlar tutar
                  hücresinin İÇİNDE olsaydı o satırın rakamını sola itip diğer satırlarla
                  hizasız bırakırdı. */}
              <span className="flex items-center gap-1.5 whitespace-nowrap">{ek}</span>
            </>
          );
          return (
            <div className="hidden lg:block flex-1 min-w-0 overflow-hidden">
              {/* w-fit ŞART: grid kabı genişliğe yayılırsa "auto" sütunlar boş alanı yutar ve
                  etiket sütunu genişleyip tutarları sağa iter. w-fit ile izler içeriğe göre
                  daralır, blok sola yaslı kalır. Etiket sütunu auto ama en geniş etiket
                  ("Ek Sözleşme Bedeli") her kartta yazıldığından genişlik tüm kartlarda aynı;
                  tutar sütunu sabit genişlikte olduğu için rakamlar alt alta ve kartlar arası hizalı. */}
              <div className="grid w-fit grid-cols-[auto_6rem_auto] items-center gap-x-1.5 text-[10px] font-mono leading-[1.2]">
                {satir("Sözleşme Bedeli", prim.bedel, "text-[#1E3A5F]", `Sözleşme Bedeli: ${fmt(prim.bedel)} ₺`,
                  prim.gerceklesen > 0 ? (
                    <>
                      <span className="text-gray-300">−</span>
                      <span className="tabular-nums text-gray-400" title="Tamamlanan keşif (sözleşme fiyatlarıyla gerçekleşen)">
                        {fmt(prim.gerceklesen)}
                      </span>
                      {prim.gerceklesenNetsim && <NetsimRozet />}
                      {prim.bedel > 0 && (
                        <span className="font-semibold text-emerald-700" title="Gerçekleşme oranı (tamamlanan keşif / sözleşme bedeli)">
                          {yuzde((prim.gerceklesen / prim.bedel) * 100)}
                        </span>
                      )}
                    </>
                  ) : null)}
                {satir("Ek Sözleşme Bedeli", prim.kesif, "text-orange-600", `Ek Sözleşme Bedeli (İşçilik Durum Raporu'ndaki Keşif Artışı): ${fmt(prim.kesif)} ₺`)}
                {prim.ff !== 0 && satir(
                  "Fiyat Farkı",
                  prim.ff,
                  "text-purple-700",
                  prim.ffNetsim
                    ? `Fiyat Farkı: ${fmt(prim.ff)} ₺ — Netsim'den otomatik geldi`
                    : `Fiyat Farkı: ${fmt(prim.ff)} ₺ — elle girildi`,
                  prim.ffNetsim ? <NetsimRozet /> : null,
                )}
                {/* TAHMİNİ FİYAT FARKI — kalan keşfin alacağı fiyat farkı.
                    Oran, işin ortalaması DEĞİL, Netsim'deki EN SON hakedişin oranıdır:
                    fiyat farkı Yi-ÜFE ile hakediş hakediş yükseldiği için (Kampüs Altyapı'da
                    %0 → %18,82) ortalama kalan işi ciddi biçimde eksik tahmin ediyor.
                      kalan keşif = (sözleşme + ek sözleşme) − tamamlanan keşif
                      tahmini FF  = kalan keşif × (son hakediş FF ÷ son hakediş bedeli)  */}
                {(() => {
                  const sh = sonHakedisMap.get(santiyeId);
                  if (!sh || sh.kesif <= 0 || sh.fark <= 0) return null;
                  const kalanKesif = prim.bedel + prim.kesif - prim.gerceklesen;
                  if (kalanKesif <= 0) return null;   // keşif tamamlanmış → tahmin edilecek bir şey yok
                  const ffOran = sh.fark / sh.kesif;
                  const tahmin = kalanKesif * ffOran;
                  const tarih = sh.tarih ? new Date(sh.tarih + "T00:00:00").toLocaleDateString("tr-TR") : "—";
                  const ipucu =
                    `Kalan keşfin alacağı tahmini fiyat farkı\n` +
                    `Kalan keşif: ${fmt(kalanKesif)} ₺  (sözleşme + ek sözleşme − tamamlanan keşif)\n` +
                    `Oran: ${yuzde(ffOran * 100)}  (${tarih} tarihli son hakediş: ${fmt(sh.fark)} ÷ ${fmt(sh.kesif)})\n` +
                    `Tahmini FF: ${fmt(tahmin)} ₺\n` +
                    `Toplam FF (alınan + tahmini): ${fmt(prim.ff + tahmin)} ₺\n` +
                    (tahminiFFKapali
                      ? "HESAP DIŞI — prime katılmıyor. Açmak için \"Tahmini FF\" yazısına tıklayın."
                      : "Prime dahil. Tüm işlerde hesap dışı bırakmak için \"Tahmini FF\" yazısına tıklayın.");
                  return satir("Tahmini FF", tahmin, "text-purple-400", ipucu, (
                    <span className={tahminiFFKapali ? "text-gray-300 line-through decoration-red-400" : "text-gray-400"} title={ipucu}>
                      {yuzde(ffOran * 100)} · kalan {fmt(kalanKesif)}
                    </span>
                  ), { tiklama: () => setTahminiFFKapali((v) => !v), kapali: tahminiFFKapali });
                })()}
              </div>
            </div>
          );
        })()}
        {/* TELEFON: sözleşme rakamları yan sütuna sığmıyor → tek tuş, pencerede gösterilir. */}
        {santiyeId !== PASIF_KEY && santiyeId !== ATANMAMIS_KEY && primMap.has(santiyeId) && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setBilgiSantiyeId(santiyeId); }}
            title="Sözleşme bilgileri"
            aria-label="Sözleşme bilgileri"
            className="lg:hidden h-6 w-6 flex items-center justify-center rounded-full border border-[#1E3A5F]/25 text-[#1E3A5F] bg-[#1E3A5F]/5 active:bg-[#1E3A5F]/15 flex-shrink-0"
          >
            <Banknote size={13} />
          </button>
        )}
        {tumGun > 0 && (
          <span className="text-[10px] bg-emerald-50 text-emerald-700 px-1.5 py-0.5 rounded font-semibold flex-shrink-0">
            {tumGun} gün
          </span>
        )}
        {count > 0 && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onTumunuSecToggle(); }}
            title={tumSecili ? "Seçimi kaldır" : "Tümünü seç"}
            className={`text-[10px] px-2 py-0.5 rounded border ${tumSecili ? "bg-blue-600 text-white border-blue-600" : "bg-white text-gray-600 border-gray-300 hover:border-blue-400"}`}
          >
            {tumSecili ? "✓ Hepsi" : "Tümünü Seç"}
          </button>
        )}
        {onPlus && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onPlus(); }}
            title="Bu işe toplu personel ekle"
            className="h-6 w-6 flex items-center justify-center rounded-full bg-emerald-500 text-white hover:bg-emerald-600 flex-shrink-0"
          >
            <Plus size={12} />
          </button>
        )}
      </div>
      {acik && (
        <div className="bg-gray-50 border-t">
          {children}
        </div>
      )}
    </div>
  );
}

// Personeller için tablo wrapper'ı
function PersonelTablo({ ctx, liste, sutunKey }: { ctx: BordroCtx; liste: Personel[]; sutunKey: string }) {
  const { seciliAy, gunlukUcretler, brutUcretGecmisi } = ctx;
  const yil = parseInt(seciliAy.split("-")[0], 10);
  // Yıllık varsayılan günlük ücret (Bordro Takibi > Günlük Ücret sekmesinden)
  const defaultUcret = gunlukUcretler.find((u) => u.yil === yil)?.ucret ?? 0;
  // Tutar sütununu göster: varsayılan ücret >0 veya listedeki herhangi bir personelin brüt ücreti tarihçesi varsa
  const tutarSutunuGoster = defaultUcret > 0 || liste.some((p) => brutUcretForAy(brutUcretGecmisi, p.id, seciliAy) > 0);
  const isAtanmamis = sutunKey === ATANMAMIS_KEY;
  const isPasif = sutunKey === PASIF_KEY;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs border-collapse">
        <thead>
          <tr className="bg-gray-100 border-y border-gray-200">
            <th className="w-8 px-2 py-1.5"></th>
            <th className="text-left px-2 py-1.5 font-semibold text-gray-600">Ad Soyad</th>
            <th className="text-left px-2 py-1.5 font-semibold text-gray-600">Meslek</th>
            <th className="text-left px-2 py-1.5 font-semibold text-gray-600 hidden md:table-cell">TC</th>
            {!isAtanmamis && !isPasif && (
              <>
                <th className="text-left px-2 py-1.5 font-semibold text-gray-600 whitespace-nowrap">İşe Başlama</th>
                <th className="text-left px-2 py-1.5 font-semibold text-gray-600 whitespace-nowrap">Çıkış</th>
                <th className="text-right px-2 py-1.5 font-semibold text-gray-600 whitespace-nowrap">Gün</th>
                {tutarSutunuGoster && (
                  <th className="text-right px-2 py-1.5 font-semibold text-gray-600 whitespace-nowrap">Tutar</th>
                )}
              </>
            )}
            <th className="w-12"></th>
          </tr>
        </thead>
        <tbody>
          {liste.map((p) => <PersonelSatir key={p.id} ctx={ctx} p={p} sutunKey={sutunKey} ucret={defaultUcret} tutarGoster={tutarSutunuGoster} />)}
        </tbody>
      </table>
    </div>
  );
}

// Tek satır personel: <tr> formatında, checkbox + sütunlar + butonlar
function PersonelSatir({ ctx, p, sutunKey, ucret, tutarGoster }: { ctx: BordroCtx; p: Personel; sutunKey: string; ucret: number; tutarGoster: boolean }) {
  const {
    seciliAy, santiyeler, atamalar, manuelGunler, brutUcretGecmisi, gunMap, naturalGunMap,
    aktifSantiyeMap, teknikPersonelMap, teknikIsimMap, personelAySonuToplamMap,
    personelAyTavanMap, personelEfektifToplamMap, selectedKeys,
    isReadOnly, yEkle, yDuzenle, tcTamGorebilir,
    otuzuDolduramiyorMu, santiyeAdiKisa, toggleSecim,
    setCikisOnay, setGeriAlPersonel, setGeriAlSantiye, setGunEdit,
  } = ctx;
  // Personelin seçili ay için brüt ücreti varsa onu günlük ücret olarak kullan,
  // yoksa yıl bazlı varsayılan ücret. Brüt ücret tarihsel: değişiklikten sonra yeni değer baz alınır.
  const personelBrut = brutUcretForAy(brutUcretGecmisi, p.id, seciliAy);
  const kullanilanUcret = personelBrut > 0 ? personelBrut : ucret;
  const brutKullanildi = personelBrut > 0;
  const ozelGun = sutunKey !== PASIF_KEY && sutunKey !== ATANMAMIS_KEY
    ? gunMap.get(p.id)?.get(sutunKey) ?? 0
    : 0;
  // Manuel gün girildi mi?
  const manuelEntry = manuelGunler.find(
    (m) => m.personel_id === p.id && m.santiye_id === sutunKey && m.ay === seciliAy,
  );
  const hasManuel = !!manuelEntry;
  // Doğal hesap (atama tarihlerinden) — manuel girilmediğinde tutar bunun üzerinden silik gri gösterilir
  const naturalGun = sutunKey !== PASIF_KEY && sutunKey !== ATANMAMIS_KEY
    ? naturalGunMap.get(p.id)?.get(sutunKey) ?? 0
    : 0;
  // Tutar hesabı: manuel varsa manuel gün × ücret, yoksa doğal gün × ücret
  // Ücret: personelin brüt ücreti varsa o, yoksa yıl bazlı varsayılan
  const tutarGun = hasManuel ? ozelGun : naturalGun;
  // Ay içi ücret değişimini GERÇEK çalışılan günlere göre böler (atama tarih aralıkları).
  const tutarHesap = aylikBrutTutar(brutUcretGecmisi, p.id, seciliAy, tutarGun, ucret, atamalar, sutunKey);
  const inPasifCol = sutunKey === PASIF_KEY;
  const inAtanmamisCol = sutunKey === ATANMAMIS_KEY;
  // ÇALIŞILMAYAN DÖNEM: dönem BAŞLADIYSA satır gri+italik (başlangıç gününe kadar normal).
  const santiyeSatir = !inPasifCol && !inAtanmamisCol ? santiyeler.find((s) => s.id === sutunKey) : undefined;
  const donemDisi = calisilmayanBasladiMi(santiyeSatir?.calisilmayan_bas, santiyeSatir?.calisilmayan_bit, seciliAy);
  // İşten çıkar: atama düzenlemesi → yDuzenle. Geri al: yeni atama → yEkle.
  const showCikis = !inPasifCol && !inAtanmamisCol && yDuzenle;
  const showGeriAl = inPasifCol && yEkle;
  // Çift tık ile gün düzenle: yDuzenle veya yEkle gerekli
  const tiklanabilir = !isReadOnly && !inPasifCol && !inAtanmamisCol && (yDuzenle || yEkle);
  const key = `${p.id}:${sutunKey}`;
  const secili = selectedKeys.has(key);

  let iseBaslama: string | null = null;
  let isenCikis: string | null = null;
  if (sutunKey !== PASIF_KEY && sutunKey !== ATANMAMIS_KEY) {
    const matches = atamalar
      .filter((a) => a.personel_id === p.id && a.santiye_id === sutunKey)
      .sort((a, b) => b.baslangic_tarihi.localeCompare(a.baslangic_tarihi));
    if (matches.length > 0) {
      iseBaslama = matches[0].baslangic_tarihi;
      // Eğer en son atama kapandıysa (transfer edildi → bu şantiyeden çıktı) çıkış tarihi göster
      isenCikis = matches[0].bitis_tarihi;
    }
  }
  // Çıkış SEÇİLİ AYDAN SONRAYSA (ör. Temmuz görünümü, çıkış 02.08) bu ay hâlâ AKTİF sayılır →
  // greyleme/kısıtlama yok, çıkış hücresi o ay için "—" gösterilir. Çıkış seçili ay veya öncesindeyse geçmiş.
  const donemselCikis = isenCikis && isenCikis.slice(0, 7) <= seciliAy ? isenCikis : null;
  // İşten çıkış tarihi (bu ay/öncesi) varsa bu personel "geçmiş" — butonlar ve seçim devre dışı
  const gecmisKayit = !!donemselCikis;
  const formatTr = (d: string) => {
    const dt = new Date(d + "T00:00:00");
    return isNaN(dt.getTime()) ? d : dt.toLocaleDateString("tr-TR");
  };

  // SEÇİLİ AYDA giriş/çıkış → satırın kimlik hücreleri renklenir (PDF'teki kuralın aynısı):
  // o ay işe GİRDİYSE yeşil, ÇIKTIYSA kırmızı. İkisi de aynı aydaysa kırmızı — çıkış
  // sonraki olay, satırın son durumunu o anlatıyor. Bordronun hangi ay için alındığını
  // aramadan görünsün diye.
  const ayCikis = isenCikis?.slice(0, 7) === seciliAy;
  const ayGiris = iseBaslama?.slice(0, 7) === seciliAy;
  const ayVurgu = ayCikis ? "text-red-600 font-bold" : ayGiris ? "text-emerald-700 font-bold" : null;

  const isAktifKolon = sutunKey !== PASIF_KEY && sutunKey !== ATANMAMIS_KEY;
  return (
    <tr
      data-personel-row
      className={`border-b border-gray-100 hover:bg-blue-50/50 transition-colors ${secili ? "bg-blue-50" : "bg-white"} ${gecmisKayit ? "opacity-60" : ""} ${donemDisi ? "italic [&_td]:text-gray-400" : ""}`}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest("button, input")) return;
        if (tiklanabilir) setGunEdit({ personel: p, santiyeId: sutunKey });
      }}
      title={tiklanabilir ? "Çift tıkla: giriş/çıkış tarihleri ve gün düzenle" : ""}
    >
      <td className="px-2 py-1.5 text-center">
        <input
          type="checkbox"
          checked={secili}
          disabled={gecmisKayit}
          onChange={() => !gecmisKayit && toggleSecim(p.id, sutunKey)}
          className="cursor-pointer disabled:cursor-not-allowed"
          onClick={(e) => e.stopPropagation()}
          title={gecmisKayit ? "Bu personel bu şantiyeden çıkış yapmış — işlem yapılamaz" : ""}
        />
      </td>
      <td className={`px-2 py-1.5 ${ayVurgu ?? "font-semibold text-[#1E3A5F]"}`}>
        <div className="flex items-center gap-1 flex-wrap">
          <span className="truncate">{p.ad_soyad}</span>
          {(personelEfektifToplamMap.get(p.id) ?? 0) > 30 && (
            <span
              className="flex-shrink-0 text-[10px] bg-orange-100 text-orange-700 px-1.5 py-0.5 rounded font-bold cursor-help"
              title={`Bu personel ${ayLabel(seciliAy)} ayında ${personelEfektifToplamMap.get(p.id)} gün çalışıyor — 30 günü aşıyor (manuel + hesaplanan gri günler dahil)`}
            >
              ⚠️ {personelEfektifToplamMap.get(p.id)}g
            </span>
          )}
          {/* EKSİK = kişinin o ay alabileceği günü alamamak. Ölçü sabit 30 DEĞİL,
              kişinin tavanıdır: ayın 26'sında girenin tavanı 5 gündür, 5 gün yatması
              eksik değildir. Kişi aynı anda birden çok şantiyede sigortalı olabilir,
              günler toplanır. Karar ay sonu projeksiyonuyla verilir, yoksa ayın
              ortasında tavana henüz ulaşmamış herkes eksik görünürdü. */}
          {otuzuDolduramiyorMu(p.id) && (
            <span
              className="flex-shrink-0 text-[10px] bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded font-bold cursor-help"
              title={`Bu personel ${ayLabel(seciliAy)} ayında eksik yatıyor: alabileceği ${personelAyTavanMap.get(p.id) ?? 30} güne karşılık tüm şantiyeler toplamı ${personelAySonuToplamMap.get(p.id)} gün (ay sonuna kadar). Bu ay şu ana kadar ${personelEfektifToplamMap.get(p.id)} gün.`}
            >
              {personelAySonuToplamMap.get(p.id)}g
            </span>
          )}
          {/* ÇOKLU ŞANTİYE: aynı kişinin birden çok şantiyede aynı anda açık (çıkışsız)
              ataması olabilir — günler toplanır. Satır tek şantiyeyi gösterdiği için
              diğerleri görünmüyordu. Rozet BU SATIRINKİNİ SAYMAZ: "başka kaç şantiyede
              daha sigortalı" sorusunun cevabıdır; adlar balonda alt alta. */}
          {(() => {
            const digerler = [...(aktifSantiyeMap.get(p.id) ?? [])]
              .filter((sid) => sid !== sutunKey)
              .map((sid) => santiyeAdiKisa(sid))
              .sort((a, b) => a.localeCompare(b, "tr"));
            if (digerler.length === 0) return null;
            return (
              <span
                className="flex-shrink-0 text-[9px] bg-purple-100 text-purple-700 px-1.5 py-0.5 rounded font-bold cursor-help"
                title={`Bu personel ayrıca ${digerler.length} şantiyede daha sigortalı:\n${digerler.map((ad) => "• " + ad).join("\n")}`}
              >
                +{digerler.length} şantiye
              </span>
            );
          })()}
          {p.personel_tipi === "taseron" && (
            <span className="text-[8px] bg-amber-100 text-amber-700 px-1 py-0.5 rounded font-bold flex-shrink-0">TŞ</span>
          )}
          {/* Şantiye-bazlı: bu satırın şantiyesinde teknikse rozet görünür */}
          {teknikPersonelMap.get(p.id)?.has(sutunKey) && (() => {
            const isim = teknikIsimMap.get(`${p.id}|${sutunKey}`);
            return (
              <span className="text-[8px] bg-indigo-100 text-indigo-700 px-1 py-0.5 rounded font-bold flex-shrink-0" title={isim ? `Teknik Personel: ${isim}` : "Teknik Personel"}>
                Teknik Personel
              </span>
            );
          })()}
        </div>
      </td>
      <td className={`px-2 py-1.5 text-[11px] ${ayVurgu ?? "text-gray-600"}`}>{p.meslek ?? "—"}</td>
      <td className={`px-2 py-1.5 font-mono text-[11px] hidden md:table-cell ${ayVurgu ?? "text-gray-500"}`}><TcGosterim tc={p.tc_kimlik_no} tamGorebilir={tcTamGorebilir} /></td>
      {isAktifKolon && (
        <>
          {/* İşe başlama SİYAH; yalnız SEÇİLİ AYDA işe girenler yeşil (ayVurgu).
              Eskiden yedek renk de yeşildi, yani tüm tarihler yeşil çıkıyordu ve
              "bu ay giren" vurgusu kaybolup gidiyordu. */}
          <td className={`px-2 py-1.5 whitespace-nowrap text-[11px] ${ayVurgu ?? "text-gray-900"}`}>
            {iseBaslama ? formatTr(iseBaslama) : "—"}
          </td>
          {/* Çıkış da SİYAH; yalnız SEÇİLİ AYDA çıkanlar kırmızı (ayVurgu).
              İşe Başlama'daki ile aynı sorun: yedek renk kırmızı olduğu için tarihi
              olan her çıkış kırmızı çıkıyor, "bu ay çıktı" vurgusu kayboluyordu. */}
          <td className={`px-2 py-1.5 whitespace-nowrap text-[11px] ${ayVurgu ?? "text-gray-900"}`}>
            {donemselCikis ? formatTr(donemselCikis) : "—"}
          </td>
          <td className={`px-2 py-1.5 text-right whitespace-nowrap ${ayVurgu ?? ""}`}>
            {/* hasManuel (ozelGun > 0 DEĞİL): manuel girilen 0 da gerçek bir değerdir — yeşil "0"
                gösterilir. Yoksa "0 gün kaydedildi" ile "hiç girilmedi" ayırt edilemiyordu. */}
            {hasManuel ? (
              <span className="bg-emerald-50 text-emerald-700 px-1.5 py-0.5 rounded font-semibold" title="Manuel girilen gün">
                {ozelGun}
              </span>
            ) : naturalGun > 0 ? (
              // Manuel gün girilmemiş — atama tarihlerinden hesaplanmış doğal
              // günü gri/silik şekilde sadece görme amaçlı göster.
              <span
                className="text-gray-400 italic text-[12px] font-medium"
                title={`${naturalGun} gün (atama tarihlerinden hesaplanmış — manuel değil)`}
              >
                {naturalGun}
              </span>
            ) : <span className="text-gray-300">—</span>}
          </td>
          {tutarGoster && (
            <td
              className={`px-2 py-1.5 text-right font-mono text-[11px] whitespace-nowrap ${hasManuel ? "text-gray-900 font-semibold" : "text-gray-400"}`}
              title={`${tutarGun} gün × ${kullanilanUcret.toLocaleString("tr-TR")} TL ${hasManuel ? "(manuel)" : "(otomatik hesap)"}${brutKullanildi ? " · brüt ücret" : " · yıl bazlı ücret"}`}
            >
              {tutarHesap > 0 ? (
                <span className="inline-flex items-center gap-1 whitespace-nowrap">
                  {brutKullanildi && <span className="text-[8px] bg-amber-100 text-amber-700 px-1 rounded font-bold" title="Brüt ücretten">B</span>}
                  <span className="whitespace-nowrap">{tutarHesap.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL</span>
                </span>
              ) : "—"}
            </td>
          )}
        </>
      )}
      <td className="px-1 py-1.5 text-center">
        {!isReadOnly && !gecmisKayit && (showCikis || showGeriAl) && (
          <div className="flex gap-0.5 justify-center">
            {showCikis && (
              <button
                type="button"
                onClick={() => setCikisOnay({ personel: p, santiyeId: sutunKey })}
                title="Bu şantiyeden işten çıkar (diğer şantiyelerdeki atamaları etkilemez)"
                className="p-1 text-red-500 hover:bg-red-50 rounded"
              >
                <Trash2 size={14} />
              </button>
            )}
            {showGeriAl && (
              <button
                type="button"
                onClick={() => { setGeriAlPersonel(p); setGeriAlSantiye(""); }}
                title="İşe geri al"
                className="p-1 text-emerald-500 hover:bg-emerald-50 rounded"
              >
                <UserPlus size={14} />
              </button>
            )}
          </div>
        )}
      </td>
    </tr>
  );
}

export default function BordroTakibi({ gosterilecekDurum = "aktif" }: BordroTakibiProps = {}) {
  const { kullanici, isYonetici, hasPermission } = useAuth();
  // Modül yetkileri (bordro-takibi modülü): ekle / duzenle / sil
  const yEkle = hasPermission("bordro-takibi", "ekle");
  const yDuzenle = hasPermission("bordro-takibi", "duzenle");
  const ySil = hasPermission("bordro-takibi", "sil");
  // TC KİMLİK — yalnız personel yetkisi olana TAM gösterilir (veri minimizasyonu).
  // Bordro ekranını 12 kişi görüyor ama personel yetkisi 7'sinde var; kalan 5 kişinin
  // (şantiye yöneticileri / kısıtlı kullanıcılar) işi TC numarasını okumayı gerektirmiyor.
  const tcTamGorebilir = isYonetici || hasPermission("yonetim-personel", "goruntule");
  const [loading, setLoading] = useState(true);
  const [santiyeler, setSantiyeler] = useState<SantiyeBasic[]>([]);
  const [personeller, setPersoneller] = useState<Personel[]>([]);
  const [atamalar, setAtamalar] = useState<PersonelAtamaGecmisi[]>([]);
  const [manuelGunler, setManuelGunler] = useState<PersonelAtamaManuelGun[]>([]);
  const [bilgiNotlari, setBilgiNotlari] = useState<BilgiNotu[]>([]);
  // Personel × Şantiye bazlı teknik personel kayıtları (sadece bilgi amaçlı rozet için)
  const [teknikKayitlari, setTeknikKayitlari] = useState<PersonelTeknikRow[]>([]);
  /**
   * teknik_dis_atama üç biçimde olabilir; hepsi TEK bir geçmiş listesine çevrilir:
   *   "Ad Soyad"                        → ilk sürüm, tarihsiz
   *   { ad, tarih }                     → tek kayıt, giriş tarihli
   *   [{ ad, giris, cikis }]            → güncel biçim, geçmişiyle
   * Böylece eski kayıtlar ekranı bozmadan okunmaya devam ediyor.
   */
  const disAtamaGecmis = (v: string | { ad: string; tarih?: string | null } | DisAtamaKayit[] | undefined): DisAtamaKayit[] => {
    if (!v) return [];
    if (typeof v === "string") return v.trim() ? [{ ad: v.trim(), giris: "", cikis: null }] : [];
    if (Array.isArray(v)) return v.filter((x) => x?.ad?.trim());
    return v.ad?.trim() ? [{ ad: v.ad.trim(), giris: v.tarih ?? "", cikis: null }] : [];
  };

  /**
   * Rol, VERİLEN GÜNDE bu kayıtlardan biriyle dolu mu?
   * Giriş o günden önce başlamış ve çıkış verilmemiş ya da o günden sonraysa doludur.
   * Giriş tarihi boş olan eski kayıtlar "hep vardı" sayılır — geçmişi bozmamak için.
   */
  /** Rol listesinde AYNI AD birden çok kez geçebiliyor (ör. "Saha Elemanı …" x2).
   *  Bu yüzden dış atama kaydı rol ADIYLA değil "ad#sıra" ile anahtarlanır — personel
   *  ataması (personel_teknik.teknik_isim) zaten bu biçimi kullanıyor.
   *  Ad ile anahtarlanınca tek bir dış atama aynı adlı TÜM rolleri dolu gösteriyordu:
   *  Eskişehir'de bir "Saha Elemanı" firma yetkilisindeyken diğerine kimse atanamıyordu. */
  const disAtamaAnahtar = (isim: string, idx: number) => `${isim}#${idx}`;

  /** (isim, idx) rolünün dış atama geçmişi. Eski kayıtlar yalnız rol adıyla anahtarlı;
   *  o kayıt, adın listedeki İLK sırasına ait sayılır — aksi hâlde yine iki rolü birden
   *  doldururdu. Böylece veri taşımaya gerek kalmıyor. */
  const disAtamaGecmisFor = (
    disAtama: Record<string, unknown>,
    roller: string[],
    isim: string,
    idx: number,
  ): DisAtamaKayit[] => {
    const indeksli = disAtama[disAtamaAnahtar(isim, idx)];
    if (indeksli !== undefined) return disAtamaGecmis(indeksli as never);
    if (idx === roller.indexOf(isim) && disAtama[isim] !== undefined) {
      return disAtamaGecmis(disAtama[isim] as never);
    }
    return [];
  };

  const disAtamaDoluMu = (kayitlar: DisAtamaKayit[], gun: string): DisAtamaKayit | null =>
    kayitlar.find((k) => (!k.giris || k.giris <= gun) && (!k.cikis || k.cikis > gun)) ?? null;

  // ATAMA DIŞI TEKNİK ATAMA penceresi: kırmızı "Atanmamış Teknik" yazısına tıklayınca açılır.
  // Firma sahibi sigortalanamadığı için şantiyeye atama açılamıyor; rolü yine de o dolduruyor.
  const [disAtamaDialog, setDisAtamaDialog] = useState<{ santiyeId: string; santiyeAd: string } | null>(null);
  // Uyarı yazısı SOL TIKLA açılıyordu ve listede gezerken kazara açılıyordu. Artık sağ tık
  // (telefonda basılı tutma) küçük bir menü açıyor; pencere ancak menüden seçilince geliyor.
  // santiyeId null → boş alana sağ tıklandı: yalnız liste geneli seçenek (gizlileri göster)
  // etkin, işe özgü olanlar (sicil bilgileri, yetkili ataması, gizle) pasif görünür.
  // Yazan iki seçenek (yetkili ataması, gizle) ayrıca "düzenle" yetkisi ister — ikisi de
  // şantiye kaydını değiştirir, sonucu herkes görür.
  const [kartMenu, setKartMenu] = useState<{ santiyeId: string | null; santiyeAd: string; x: number; y: number } | null>(null);
  // Sayfa geneli sağ tık / basılı tutma (kartın kendi sayacı aşağıda, ayrı).
  const uzunBasma = useUzunBasma();
  // Menü perdesi — altındaki öğeyi bulmak için bir anlığına saydamlaştırılır.
  const perdeRef = useRef<HTMLDivElement>(null);
  const kartBasiliRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Basılı tutarken parmağın başladığı nokta — küçük kaymalar menüyü iptal etmesin.
  const kartBasiliNoktaRef = useRef<{ x: number; y: number } | null>(null);
  // Menünün açıldığı an. Telefonda parmağı kaldırınca gelen tıklama perdeye düşüp
  // menüyü hemen kapatıyordu; açılışın ilk yarım saniyesindeki tıklama yutulur.
  const kartMenuAcilisRef = useRef(0);
  // Basılı tutarak menü açıldı → parmak kalkınca gelen tıklama kartı AÇMASIN.
  const kartMenuAcildiRef = useRef(false);
  // ALT ŞERİT: asıl araç çubuğu yukarı kayıp görünmez olunca ekranın altında
  // arama + ay ileri/geri belirir. Aksi hâlde ayı değiştirmek için her seferinde
  // listenin en üstüne dönmek gerekiyordu (160 iş).
  const aracCubuguRef = useRef<HTMLDivElement>(null);
  const [aracCubuguGorunmez, setAracCubuguGorunmez] = useState(false);
  // Sicil Bilgileri penceresi — karttan açılır, sayfadan çıkılmaz.
  const [sicilDialog, setSicilDialog] = useState<{ santiyeId: string; santiyeAd: string } | null>(null);
  // Gizlenmiş işler listede görünsün mü? (oturumluk; kalıcı olan gizlemenin kendisi)
  const [gizliGoster, setGizliGoster] = useState(false);
  const [disAtamaSecim, setDisAtamaSecim] = useState<Record<string, DisAtamaKayit[]>>({});
  const [disAtamaKaydediliyor, setDisAtamaKaydediliyor] = useState(false);
  const [gunlukUcretler, setGunlukUcretler] = useState<GunlukUcret[]>([]);
  const [brutUcretGecmisi, setBrutUcretGecmisi] = useState<PersonelBrutUcret[]>([]);
  // Şantiye bazlı prim bilgisi: santiye_id → { yatmasiGereken, yatan, sonAy }
  // Accordion başlığında "yatması gereken - yatan - bordro tahmini = sonuç" göstermek için.
  // Tahmini fiyat farkı hesaba katılmasın mı? "Tahmini FF" etiketine tıklanarak açılıp kapanır.
  // İşçilik Durum Raporu'ndaki sütun başlığı anahtarının buradaki karşılığı; aynı şekilde
  // bilerek SADECE bu sekmede yaşar, veritabanına yazılmaz.
  const [tahminiFFKapali, setTahminiFFKapali] = useState(false);
  // Prime giren "yatması gereken": tahmini FF kapalıysa tahminsiz karşılığı kullanılır.
  const yatmasiGerekenFor = (prim: { yatmasiGereken: number; yatmasiGerekenTahminsiz: number }) =>
    tahminiFFKapali ? prim.yatmasiGerekenTahminsiz : prim.yatmasiGereken;
  // Telefonda sözleşme rakamlarını gösteren pencere — kart başlığındaki ₺ tuşu açar.
  // Masaüstünde aynı bilgiler zaten satır satır kartın sağında duruyor; dar ekranda
  // yan yana sığmadığı ve alt alta yazınca kart okunmaz hâle geldiği için pencereye alındı.
  const [bilgiSantiyeId, setBilgiSantiyeId] = useState<string | null>(null);
  const paraFmt = (n: number) => n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const yuzdeFmt = (n: number) => `%${n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  // Kart ile pencere AYNI rakamı göstersin diye tek kaynak.
  function sozlesmeBilgisi(santiyeId: string) {
    const prim = primMap.get(santiyeId);
    if (!prim) return null;
    const sh = sonHakedisMap.get(santiyeId);
    const kalanKesif = prim.bedel + prim.kesif - prim.gerceklesen;
    const ffOran = sh && sh.kesif > 0 && sh.fark > 0 ? sh.fark / sh.kesif : 0;
    const tahmin = ffOran > 0 && kalanKesif > 0 ? kalanKesif * ffOran : 0;
    return {
      prim, kalanKesif, ffOran, tahmin,
      gerceklesmeOrani: prim.bedel > 0 ? (prim.gerceklesen / prim.bedel) * 100 : 0,
      sonHakTarih: sh?.tarih ?? null,
      sonHakKesif: sh?.kesif ?? 0,
      sonHakFark: sh?.fark ?? 0,
    };
  }
  const [primMap, setPrimMap] = useState<Map<string, { yatmasiGereken: number; yatan: number; sonAy: string | null; bedel: number; kesif: number; ff: number; ffNetsim: boolean; oran: number; gerceklesen: number; gerceklesenNetsim: boolean; tahminiFF: number; yatmasiGerekenTahminsiz: number }>>(new Map());
  // Netsim'in yazdığı son hakediş tutarları — santiye_id → { kesif, fark, tarih }.
  // Tahmini fiyat farkı oranı (fark / kesif) buradan gelir. sql/netsim_son_hakedis.sql
  // çalıştırılmadıysa boş kalır ve tahmini FF satırı hiç görünmez.
  const [sonHakedisMap, setSonHakedisMap] = useState<Map<string, { kesif: number; fark: number; tarih: string | null }>>(new Map());
  // İş bitim tarihi haritası — santiye_id → { baslangic_tarihi, sure_text, is_bitim_tarihi, isyeri_teslim_tarihi, is_suresi }
  // iscilik_takibi VE santiyeler verilerinden birleşik
  const [iscilikBitimMap, setIscilikBitimMap] = useState<Map<string, {
    baslangic_tarihi: string | null;
    sure_text: string | null;
    is_bitim_tarihi: string | null;
    isyeri_teslim_tarihi: string | null;
    is_suresi: number | null;
  }>>(new Map());
  const [firmalar, setFirmalar] = useState<Firma[]>([]);
  const [muhasebeEmail, setMuhasebeEmail] = useState<string>("");
  const [gorevSecenekleri, setGorevSecenekleri] = useState<string[]>([]);
  const [meslekSecenekleri, setMeslekSecenekleri] = useState<string[]>([]);
  const [arama, setArama] = useOturumFiltresi("bordro-takibi:arama", "");
  // Personel tipi filtresi: "tumu" | "teknik" — yalnız teknik personeli süzmek için
  const [tipFiltre, setTipFiltre] = useOturumFiltresi<"tumu" | "teknik">("bordro-takibi:tip", "tumu");
  // "Limit Dışı" filtresi: aktifken efektif toplam günü 30'dan FARKLI personeller.
  //  - Halen aktif (açık atama) olanlar: eksik yatanlar da 30'u aşanlar da listelenir.
  //  - İşten ayrılmış olanlar: SADECE 30'u aşanlar (SGK çift sigorta ihlali) listelenir.
  // (Kural detayı: limitDisiKapsar)
  const [limitDisi, setLimitDisi] = useState(false);

  // Drag state
  const [dragPersonelId, setDragPersonelId] = useState<string | null>(null);
  // Drag başlatılan kaynak şantiye id — drag-to-PASIF işleminde sadece bu atama kapatılsın
  const [dragSourceSantiyeId, setDragSourceSantiyeId] = useState<string | null>(null);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);

  // Ekle dialog (sadeleştirildi: ad soyad + TC + görev select + şantiye select + tarih)
  const [ekleAcik, setEkleAcik] = useState(false);
  const [ekleAd, setEkleAd] = useState("");
  const [ekleTc, setEkleTc] = useState("");
  const [ekleGorev, setEkleGorev] = useState("");
  const [ekleMeslek, setEkleMeslek] = useState("");
  const [ekleOgrenim, setEkleOgrenim] = useState(""); // öğrenim durumu — zorunlu
  const [ekleSantiye, setEkleSantiye] = useState("");
  const [ekleTarih, setEkleTarih] = useState(() => yerelBugun());
  const [ekleCepTelefon, setEkleCepTelefon] = useState("");
  // Ekleme sırasında teknik personel mi sorusu — sadece personel_teknik tablosuna kayıt için.
  // Atamalara, giriş/çıkış tarihlerine etkisi yoktur.
  const [ekleTeknik, setEkleTeknik] = useState(false);
  const [kaydetYukleniyor, setKaydetYukleniyor] = useState(false);

  // Çıkış onayı + çıkış tarihi
  // İşten çıkış onayı: ŞANTİYE BAZLI — sadece o atamayı kapatır.
  // Aynı personel başka şantiyelerde aktif kalır.
  const [cikisOnay, setCikisOnay] = useState<{ personel: Personel; santiyeId: string } | null>(null);
  const [cikisTarih, setCikisTarih] = useState<string>(() => yerelBugun());

  // Geri alma seç dialog (pasif personeli hangi şantiyeye)
  const [geriAlPersonel, setGeriAlPersonel] = useState<Personel | null>(null);
  const [geriAlSantiye, setGeriAlSantiye] = useState("");

  // Gün düzenleme dialog: bir personelin belirli bir şantiyedeki atamaları
  const [gunEdit, setGunEdit] = useState<{ personel: Personel; santiyeId: string } | null>(null);
  // Gün düzenle dialogu — TOPLU KAYDET: bölümlerin (manuel gün / atama tarihleri / bilgi notu)
  // kendi Kaydet butonları kaldırıldı; her bölüm değişikliğini buraya bildirir, alttaki TEK
  // "Kaydet" hepsini birden kaydeder. not: undefined = değişmedi, "" = notu sil.
  const [gunEditBekleyen, setGunEditBekleyen] = useState<{
    manuelGun?: { deger: number | null; gecerli: boolean };   // deger=null → manuel gün kaydını sil
    atamalar: Map<string, { bas: string; bit: string | null; gecerli: boolean }>;
    not?: string;
  }>({ atamalar: new Map() });
  const [gunEditKaydediyor, setGunEditKaydediyor] = useState(false);
  useEffect(() => { setGunEditBekleyen({ atamalar: new Map() }); }, [gunEdit]); // dialog açılış/kapanışında sıfırla

  // Accordion: hangi firmalar / hangi şantiyeler açık
  const [expandedFirmalar, setExpandedFirmalar] = useState<Set<string>>(new Set());
  const [expandedSantiyeler, setExpandedSantiyeler] = useState<Set<string>>(new Set());
  // Çoklu seçim: hangi personeller seçili (sutunKey ile birlikte saklanır → benzersiz)
  // key formatı: `${personelId}:${sutunKey}`
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  // Toplu transfer dialog
  const [topluTransferAcik, setTopluTransferAcik] = useState(false);
  const [topluTransferHedef, setTopluTransferHedef] = useState("");
  const [topluTransferIsleniyor, setTopluTransferIsleniyor] = useState(false);
  // Toplu transfer tarihleri — admin: serbest, diğer: bugünden GERIYE_DONUK_GUN gün geriye
  // Çıkış: eski şantiyeden ayrılma tarihi; Giriş: yeni şantiyeye başlama tarihi
  const [topluTransferTarih, setTopluTransferTarih] = useState(() => yerelBugun()); // çıkış tarihi
  // Giriş tarihi otomatik hesaplanır (çıkış + 1 gün, ya da geçmişse bugün).
  // Kullanıcı isterse manuel olarak değiştirebilir.
  const [topluTransferGirisTarih, setTopluTransferGirisTarih] = useState(""); // boşsa otomatik
  // Çıkış tarihi değiştiğinde giriş tarihini otomatik güncelle
  useEffect(() => {
    if (!topluTransferTarih) return;
    const today = yerelBugun();
    let yeniGiris: string;
    if (topluTransferTarih < today) {
      // Geçmiş tarih → bugünden işbaşı
      yeniGiris = today;
    } else {
      // Bugün veya gelecek → çıkış + 1 gün
      const [y, m, d] = topluTransferTarih.split("-").map(Number);
      const dt = new Date(y, m - 1, d);
      dt.setDate(dt.getDate() + 1);
      yeniGiris = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
    }
    setTopluTransferGirisTarih(yeniGiris);
  }, [topluTransferTarih]);
  const [topluCikisOnay, setTopluCikisOnay] = useState(false);
  const [topluCikisIsleniyor, setTopluCikisIsleniyor] = useState(false);
  // Toplu çıkış tarihi — admin: serbest, diğer: bugünden GERIYE_DONUK_GUN gün geriye
  const [topluCikisTarih, setTopluCikisTarih] = useState(() => yerelBugun());

  // Toplu personel ekleme dialog: şantiye sütununun + butonu
  const [topluEkleSantiyeId, setTopluEkleSantiyeId] = useState<string | null>(null);
  // Kadrolu personel hızlı ekleme penceresi — hangi şantiyeye ekleneceğini tutar.
  // Taşeron eklemenin aksine bu ekranın kendi formu yok, paylaşılan bileşen açılır.
  const [kadroEkleSantiyeId, setKadroEkleSantiyeId] = useState<string | null>(null);
  const [topluSecilenler, setTopluSecilenler] = useState<Set<string>>(new Set());
  const [topluArama, setTopluArama] = useState("");
  const [topluTarih, setTopluTarih] = useState(() => yerelBugun());
  // Teknik personel onayı: yeni iş eklendiğinde, kota dolmadan eklenen kişiler için soru dialogu
  // resolve callback'i ile Promise tabanlı çalışıyor → topluPersonelEkle bekler.
  const [teknikSorusu, setTeknikSorusu] = useState<{
    santiyeAd: string;
    teslimTarihi: string;
    teknikSayisi: number;
    kalanSlot: number;
    eklenecekKisiSayisi: number;
    // Eklenecek kişilerin isim listesi (seçim sırasına göre)
    kisiAdlari: string[];
    resolve: (cevap: "evet" | "hayir" | "iptal") => void;
  } | null>(null);
  const [topluEkleniyor, setTopluEkleniyor] = useState(false);

  // Ay seçici (default: bu ay). Tüm aylar düzenlenebilir — kullanıcı geçmiş ve gelecek
  // ayların kayıtları üzerinde de işlem yapabilir.
  // Ay: URL'de ?ay=YYYY-MM varsa (bordro hatırlatmasından gelindiğinde önceki ay) onu, yoksa bu ay.
  const [seciliAy, setSeciliAy] = useState<string>(() => {
    if (typeof window !== "undefined") {
      const q = new URLSearchParams(window.location.search).get("ay");
      if (q && /^\d{4}-\d{2}$/.test(q)) return q;
    }
    return su_an_ay();
  });
  // SSR/hydration'da useState initializer sunucuda çalışıp (window yok) bu ayı verir → ?ay okunmaz.
  // Bu yüzden CLIENT'ta bir kez daha oku (bordro hatırlatmasından ?ay=YYYY-MM ile gelince önceki ay açılsın).
  const ayParamUygulandiRef = useRef(false);
  useEffect(() => {
    if (ayParamUygulandiRef.current) return;
    ayParamUygulandiRef.current = true;
    const q = new URLSearchParams(window.location.search).get("ay");
    if (q && /^\d{4}-\d{2}$/.test(q)) setSeciliAy(q);
  }, []);
  const buAy = su_an_ay();
  // Sadece görüntüleme yetkisi olan kullanıcılar için tüm yazma aksiyonları kapalı
  // (drag-drop, çift tıkla gün düzenle, sil/geri al butonları, plus butonları)
  const isReadOnly = !yEkle && !yDuzenle && !ySil;

  // Bekleyen değişiklikler — mail kuyruğu (DB'de paylaşımlı, tüm adminler aynı kuyruğu görür)
  const [pending, setPending] = useState<PendingChange[]>([]);
  const [mailDialogAcik, setMailDialogAcik] = useState(false);
  const [mailGonderiliyor, setMailGonderiliyor] = useState(false);
  const [ekMailNotu, setEkMailNotu] = useState("");
  // Her pending kayıt için ek not (mailde kırmızı renkle satırın altında çıkar)
  // Kalıcı değil — mail gönderildikten sonra temizlenir.
  const [satirNotlari, setSatirNotlari] = useState<Record<string, string>>({});

  // DB row → PendingChange dönüşümü (UI tarafı kayıt yapısı koruyor)
  const dbRowToPending = (r: BordroPendingDB): PendingChange => ({
    id: r.id,
    tip: r.tip,
    personelAd: r.personel_ad,
    personelTc: r.personel_tc ?? undefined,
    personelGorev: r.personel_gorev ?? undefined,
    personelMeslek: r.personel_meslek ?? undefined,
    personelOgrenim: r.personel_ogrenim ?? undefined,
    santiyeAd: r.santiye_ad ?? undefined,
    onceSantiyeAd: r.once_santiye_ad ?? undefined,
    tarih: r.tarih,
    cikisTarih: r.cikis_tarihi ?? undefined,
    firmaId: r.firma_id ?? undefined,
  });

  // Kuyruk DB'den EN AZ BİR KEZ okundu mu? Menü rozetine haber verirken şart:
  // açılışta `pending` daha boşken yayın yapılırsa rozet 0'lanıyor ve okuma
  // başarısız olursa orada kalıyordu — "bekleyen yok" diye okunur, oysa bilinmiyor.
  const pendingYuklendiRef = useRef(false);

  // DB'den kuyruğu çek — tüm adminler aynı liste
  const refreshPending = useCallback(async () => {
    try {
      const rows = await getPendingMailler();
      setPending(rows.map(dbRowToPending));
      pendingYuklendiRef.current = true;
    } catch { /* sessiz */ }
  }, []);

  // MENÜ ROZETİ — kuyruk uzunluğu her değiştiğinde sol menüdeki mavi rozet tazelensin.
  // Tek yerden haber verilir: ekleme/silme/gönderim yollarının hepsi sonunda `pending`i
  // güncelliyor, böylece her çağrı yerine ayrı ayrı dokunmaya gerek kalmıyor.
  // Sayıyı olayın kendisi taşır — mail gönderiminde DB silme isteği uçarken yeniden
  // sayılsaydı rozet eski değeri okurdu (bkz. use-bekleyen-bordro-mail).
  // Kuyruk daha okunmadıysa SUSULUR: rozet kendi saydığı doğru sayıyı göstermeye devam
  // etsin, açılıştaki boş liste onu ezmesin.
  useEffect(() => {
    if (!pendingYuklendiRef.current) return;
    bordroMailDegisti(pending.length);
  }, [pending.length]);

  // loadData ref — daha aşağıda tanımlanan loadData'yı focus listener içinden çağırabilmek için
  const loadDataRef = useRef<(() => void) | null>(null);

  // İlk yüklemede + her 30 saniyede bir yenile (diğer adminlerin işlemleri görünsün)
  useEffect(() => {
    refreshPending();
    const intv = setInterval(refreshPending, 30_000);
    // Sekme tekrar fokuslanınca pending kuyruğunu yenile.
    // ÖNEMLİ: loadData burada ÇAĞRILMAZ — her küçük tıklamada (örn. dialog focus dönüşü)
    // tetiklenip sayfa scroll'unu sıfırlamasın. loadData sadece visibility değişiminde
    // (gerçekten tab'a geri dönüldüğünde) ve manuel işlemlerden sonra çağrılır.
    const onFocus = () => {
      refreshPending();
    };
    window.addEventListener("focus", onFocus);
    // Mobile/desktop: sayfa visibility değiştiğinde (tab değişikliği) yenile
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        refreshPending();
        loadDataRef.current?.();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(intv);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refreshPending]);

  // (Eski localStorage kuyruğu varsa migrate et — tek seferlik)
  useEffect(() => {
    try {
      const saved = localStorage.getItem(PENDING_LS_KEY);
      if (!saved) return;
      const eski = JSON.parse(saved) as PendingChange[];
      if (!Array.isArray(eski) || eski.length === 0) {
        localStorage.removeItem(PENDING_LS_KEY);
        return;
      }
      // DB'ye taşı
      (async () => {
        for (const p of eski) {
          await insertPendingMail({
            tip: p.tip,
            personel_ad: p.personelAd,
            personel_tc: p.personelTc ?? null,
            personel_gorev: p.personelGorev ?? null,
            personel_meslek: p.personelMeslek ?? null,
            personel_ogrenim: p.personelOgrenim ?? null,
            santiye_ad: p.santiyeAd ?? null,
            once_santiye_ad: p.onceSantiyeAd ?? null,
            tarih: p.tarih,
            firma_id: p.firmaId ?? null,
            created_by: kullanici?.id ?? null,
            created_by_ad: kullanici?.ad_soyad ?? null,
          }).catch(() => {});
        }
        localStorage.removeItem(PENDING_LS_KEY);
        await refreshPending();
      })();
    } catch { /* sessiz */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 17:00'da otomatik mail gönder — kuyrukta bekleyen varsa muhasebeye iletilir.
  // localStorage'da "son otomatik gönderim tarihi" tutuluyor (gün başına 1 kez).
  useEffect(() => {
    if (pending.length === 0) return;
    let cancelled = false;
    const checkAndSend = async () => {
      if (cancelled) return;
      const now = new Date();
      const todayKey = tarihStr(now);
      const lastSentKey = localStorage.getItem("bordro-auto-mail-tarih");
      // Bugün zaten otomatik gönderilmişse skip
      if (lastSentKey === todayKey) return;
      // 17:00 (saat 17, dakika 0+) tetikleyici — 17:00–17:05 aralığında yakala
      if (now.getHours() === 17 && now.getMinutes() < 5) {
        if (!muhasebeEmail || firmalar.length === 0) return;
        localStorage.setItem("bordro-auto-mail-tarih", todayKey); // duplicate önle
        try {
          await bulkMailGonder();
          toast.success("⏰ 17:00 otomatik mail gönderimi tamamlandı", { duration: toastSuresi() });
        } catch {
          // bulkMailGonder kendi hata mesajını gösterir
        }
      }
    };
    // Her dakika kontrol et
    const intv = setInterval(checkAndSend, 60_000);
    // Sayfa açılır açılmaz da hemen kontrol et (17:00'ı geçmiş olabilir)
    checkAndSend();
    return () => { cancelled = true; clearInterval(intv); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending.length, muhasebeEmail, firmalar.length]);

  // SCROLL KORUMA — state değişimleri (özellikle checkbox seçimi) scroll'u sıfırlamasın.
  // useLayoutEffect: her render'dan SONRA, DOM güncellenmiş ama tarayıcı paint etmeden
  // önce çalışır → scroll sıfırlanmışsa anında geri yüklenir, kullanıcı sıçramayı görmez.
  const sonScrollRef = useRef<number>(0);
  useEffect(() => {
    const mainEl = document.getElementById("dashboard-main");
    if (!mainEl) return;
    const handleScroll = () => {
      // Sadece kullanıcı scroll'larında güncelle (yani scroll > 0 olduğunda)
      sonScrollRef.current = mainEl.scrollTop;
    };
    mainEl.addEventListener("scroll", handleScroll, { passive: true });
    return () => mainEl.removeEventListener("scroll", handleScroll);
  }, []);
  // Render sonrası: eğer scrollTop 0'a düştüyse ve son bilinen konum > 0 ise, geri yükle.
  useLayoutEffect(() => {
    const mainEl = document.getElementById("dashboard-main");
    if (!mainEl) return;
    const son = sonScrollRef.current;
    // Eğer son bilinen konum 0 değil ama şimdi 0'a düştüyse (unexpected reset) → geri yükle
    if (son > 0 && mainEl.scrollTop === 0) {
      mainEl.scrollTop = son;
    }
  });

  // Boşluğa tıkla / ESC ile seçimi temizle
  useEffect(() => {
    if (selectedKeys.size === 0) return;
    function clickHandler(e: MouseEvent) {
      const target = e.target as HTMLElement;
      // Personel satırı, toplu bar, dialog içi, tumunu seç butonu, accordion başlıkları → temizleme
      if (target.closest("[data-personel-row], [data-toplu-bar], [role=dialog], [data-tumunu-sec], [data-santiye-header], button, input, select, label")) return;
      setSelectedKeys(new Set());
    }
    function keyHandler(e: KeyboardEvent) {
      if (e.key === "Escape") setSelectedKeys(new Set());
    }
    document.addEventListener("click", clickHandler);
    document.addEventListener("keydown", keyHandler);
    return () => {
      document.removeEventListener("click", clickHandler);
      document.removeEventListener("keydown", keyHandler);
    };
  }, [selectedKeys.size]);
  // pendingEkle: önce optimistic olarak yerel state'e ekle, sonra DB'ye yaz.
  // Diğer adminler 30sn'lik refresh ile görür.
  async function pendingEkle(p: Omit<PendingChange, "id">): Promise<boolean> {
    const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setPending((prev) => [...prev, { ...p, id: tempId }]);
    const inserted = await insertPendingMail({
      tip: p.tip,
      personel_ad: p.personelAd,
      personel_tc: p.personelTc ?? null,
      personel_gorev: p.personelGorev ?? null,
      personel_meslek: p.personelMeslek ?? null,
      personel_ogrenim: p.personelOgrenim ?? null,
      santiye_ad: p.santiyeAd ?? null,
      once_santiye_ad: p.onceSantiyeAd ?? null,
      tarih: p.tarih,
      cikis_tarihi: p.cikisTarih ?? null,
      firma_id: p.firmaId ?? null,
      created_by: kullanici?.id ?? null,
      created_by_ad: kullanici?.ad_soyad ?? null,
    });
    if (inserted) {
      // Temp ID yerine gerçek DB row'una geç
      setPending((prev) => prev.map((x) => (x.id === tempId ? dbRowToPending(inserted) : x)));
      return true;
    } else {
      // Insert başarısız → temp kaydı geri al, kullanıcıyı uyar
      setPending((prev) => prev.filter((x) => x.id !== tempId));
      toast.error(
        "Mail kuyruğuna eklenemedi. Veritabanında 'bordro_pending_mail' tablosu yoksa Supabase SQL editöründe oluşturun.",
        { duration: toastSuresi() },
      );
      return false;
    }
  }

  // İlk yüklemeden sonra loadData spinner göstermez — kanban mevcut yerinde kalır,
  // arka planda data tazelenir, scroll sıfırlanmaz.
  // Scroll koruma: loadData (veya açılan dialog) sırasında kanbanın yeniden render
  // edilmesi scroll konumunu sıfırlayabilir → sayfa en üste atlar. Bunu önlemek için
  // loadData başlarken kaydet, bitince geri yükle.
  const ilkYuklemeYapildi = useRef(false);
  const loadData = useCallback(async () => {
    // Scroll konumunu kaydet (ilk yükleme HARİÇ)
    const mainEl = typeof document !== "undefined" ? document.getElementById("dashboard-main") : null;
    const savedScroll = ilkYuklemeYapildi.current && mainEl ? mainEl.scrollTop : null;
    if (!ilkYuklemeYapildi.current) {
      setLoading(true);
    }
    try {
      const [s, p, a, m, f, iscilik, gorevler, meslekler, mGunler, notlar, ucretler, brutGecmis, ayliklar, teknikRows, sonHakedisler] = await Promise.all([
        getSantiyelerAll().catch(() => []),
        getBordroPersoneller().catch(() => []),
        getAtamaGecmisiTumu().catch(() => []),
        getDegerler("muhasebe_email").catch(() => []),
        getFirmalar().catch(() => []),
        getIscilikTakibi(false).catch(() => [] as { santiye_id: string; santiyeler?: SantiyeBasic | null }[]),
        getDegerler("personel_gorev").catch(() => []),
        getDegerler("personel_meslek").catch(() => []),
        getManuelGunler().catch(() => []),
        getBilgiNotlari().catch(() => []),
        getGunlukUcretler().catch(() => []),
        getTumPersonelBrutUcretler().catch(() => [] as PersonelBrutUcret[]),
        getTumIscilikAyliklari().catch(() => [] as { iscilik_takibi_id: string; ait_oldugu_ay: string }[]),
        getTeknikPersonelKayitlari().catch(() => [] as PersonelTeknikRow[]),
        getSonHakedisMap().catch(() => new Map<string, { kesif: number; fark: number; tarih: string | null }>()),
      ]);
      setGorevSecenekleri(gorevler ?? []);
      setMeslekSecenekleri(meslekler ?? []);
      setManuelGunler(mGunler);
      setBilgiNotlari(notlar);
      setGunlukUcretler(ucretler);
      setTeknikKayitlari(teknikRows);
      setSonHakedisMap(sonHakedisler);
      setBrutUcretGecmisi(brutGecmis);
      // İşçilik Durum Raporu'ndaki filtreyle BİREBİR AYNI + firma_id mapleme.
      const iscilikRaporSantiyeIds = new Set<string>();
      const firmaIdMap = new Map<string, string>(); // santiye_id → firma_id
      // Prim hesabı için santiye_id → { yatmasiGereken, yatan, sonAy } map'i
      // Aynı şantiyenin birden fazla iscilik_takibi kaydı olabilir → toplam alınır.
      const primInfo = new Map<string, { yatmasiGereken: number; yatan: number; sonAyNum: number; sonAy: string | null; bedel: number; kesif: number; ff: number; ffNetsim: boolean; oran: number; gerceklesen: number; gerceklesenNetsim: boolean; tahminiFF: number; yatmasiGerekenTahminsiz: number }>();
      // ait_oldugu_ay "MM.YYYY" → numerik karşılaştırma için YYYYMM
      const ayYilNum = (s: string): number => {
        if (!s) return 0;
        const mm = s.match(/^(\d{1,2})\.(\d{4})$/);
        if (mm) return parseInt(mm[2]) * 100 + parseInt(mm[1]);
        const iso = s.match(/^(\d{4})-(\d{2})/);
        if (iso) return parseInt(iso[1]) * 100 + parseInt(iso[2]);
        return 0;
      };
      // iscilik_takibi_id → en son ait_oldugu_ay
      const sonAyByTakibi = new Map<string, string>();
      for (const ay of (ayliklar as { iscilik_takibi_id: string; ait_oldugu_ay: string }[]) ?? []) {
        const mevcut = sonAyByTakibi.get(ay.iscilik_takibi_id);
        if (!mevcut || ayYilNum(ay.ait_oldugu_ay) > ayYilNum(mevcut)) {
          sonAyByTakibi.set(ay.iscilik_takibi_id, ay.ait_oldugu_ay);
        }
      }
      // İş bitim tarihi map'i — iscilik + santiye verilerinden
      const bitimInfo = new Map<string, {
        baslangic_tarihi: string | null;
        sure_text: string | null;
        is_bitim_tarihi: string | null;
        isyeri_teslim_tarihi: string | null;
        is_suresi: number | null;
      }>();
      for (const r of (iscilik as { id: string; santiye_id: string; baslangic_tarihi?: string | null; sure_text?: string | null; kesif_artisi: number | null; fiyat_farki: number | null; netsim_fiyat_farki?: number | null; yatan_prim: number | null; santiyeler?: (SantiyeBasic & { sozlesme_bedeli?: number | null; asgari_iscilik_orani?: number | null; sozlesme_fiyatlariyla_gerceklesen?: number | null; netsim_gerceklesen?: number | null }) | null }[]) ?? []) {
        const sant = r.santiyeler ?? null;
        // BÜTÜN iscilik_takibi'ye girmiş işleri al — sekme filtresi (Bordro / Geçici Kabulü)
        // sonradan ayıracak. Burada "bitmiş" diye filtreleme yapmıyoruz.
        if (r.santiye_id) {
          iscilikRaporSantiyeIds.add(r.santiye_id);
          if (sant?.yuklenici_firma_id) firmaIdMap.set(r.santiye_id, sant.yuklenici_firma_id);
          // Bitim için iscilik + santiye bilgilerini birleştir
          bitimInfo.set(r.santiye_id, {
            baslangic_tarihi: r.baslangic_tarihi ?? null,
            sure_text: r.sure_text ?? null,
            is_bitim_tarihi: sant?.is_bitim_tarihi ?? null,
            isyeri_teslim_tarihi: sant?.isyeri_teslim_tarihi ?? null,
            is_suresi: sant?.is_suresi ?? null,
          });
          // Prim hesapla: yatması gereken = (sözleşme bedeli + keşif + ff) × oran / 100
          const bedel = sant?.sozlesme_bedeli ?? 0;
          const kesif = r.kesif_artisi ?? 0;
          const ff = r.fiyat_farki ?? 0;
          // Rozet: fiyat farkı, senkronun en son yazdığı değerle birebir aynıysa Netsim kaynaklıdır.
          const ffNetsim = netsimKaynakli(r.fiyat_farki, r.netsim_fiyat_farki);
          // Tamamlanan keşif (sözleşme fiyatlarıyla gerçekleşen) — şantiyenin kendi alanı.
          const gerceklesen = sant?.sozlesme_fiyatlariyla_gerceklesen ?? 0;
          const gerceklesenNetsim = netsimKaynakli(gerceklesen, sant?.netsim_gerceklesen);
          const oran = r.santiyeler?.asgari_iscilik_orani ?? 0;
          // Kalan keşfin alacağı tahmini fiyat farkı — İşçilik Durum Raporu'ndaki
          // yatacakPrimHesapla() ile AYNI formül, iki ekran aynı rakamı göstersin diye.
          //   kalan keşif = (sözleşme + keşif artışı) − tamamlanan keşif
          //   tahmini FF  = kalan keşif × (son hakediş fiyat farkı ÷ son hakediş bedeli)
          const sh = sonHakedisler.get(r.santiye_id);
          const kalanKesif = bedel + kesif - gerceklesen;
          const tahminiFF = sh && sh.kesif > 0 && sh.fark > 0 && kalanKesif > 0
            ? kalanKesif * (sh.fark / sh.kesif)
            : 0;
          const yatacak = (bedel + kesif + ff + tahminiFF) * oran / 100;
          // Tahmini FF kapatıldığında yeniden çekmeden gösterebilmek için tahminsiz karşılığı
          // da AYNI döngüde hesaplanır. Aggregate'lerden geri hesaplamak, aynı şantiyenin
          // birden fazla takibi kaydı (farklı oranlarla) olduğunda birebir tutmazdı.
          const yatacakTahminsiz = (bedel + kesif + ff) * oran / 100;
          const yatan = r.yatan_prim ?? 0;
          const sonAy = sonAyByTakibi.get(r.id) ?? null;
          const sonAyN = sonAy ? ayYilNum(sonAy) : 0;
          const mevcut = primInfo.get(r.santiye_id);
          if (mevcut) {
            mevcut.yatmasiGereken += yatacak;
            mevcut.yatmasiGerekenTahminsiz += yatacakTahminsiz;
            mevcut.yatan += yatan;
            // Sözleşme bedeli şantiyenin kendi alanı — takibi başına tekrar etmesin, en büyüğü tutulur.
            // Keşif artışı ve fiyat farkı takibi bazlı → toplanır. Oran farklıysa en büyüğü gösterilir.
            if (bedel > mevcut.bedel) mevcut.bedel = bedel;
            if (gerceklesen > mevcut.gerceklesen) { mevcut.gerceklesen = gerceklesen; mevcut.gerceklesenNetsim = gerceklesenNetsim; }
            mevcut.kesif += kesif;
            mevcut.ff += ff;
            mevcut.tahminiFF += tahminiFF;
            // Birden fazla takibi varsa: hepsi Netsim'den gelmedikçe rozet çıkmaz.
            mevcut.ffNetsim = mevcut.ffNetsim && ffNetsim;
            if (oran > mevcut.oran) mevcut.oran = oran;
            // Birden fazla takibi varsa max sonAyNum'u tut
            if (sonAyN > mevcut.sonAyNum) {
              mevcut.sonAyNum = sonAyN;
              mevcut.sonAy = sonAy;
            }
          } else {
            primInfo.set(r.santiye_id, { yatmasiGereken: yatacak, yatmasiGerekenTahminsiz: yatacakTahminsiz, yatan, sonAyNum: sonAyN, sonAy, bedel, kesif, ff, ffNetsim, oran, gerceklesen, gerceklesenNetsim, tahminiFF });
          }
        }
      }
      // Final map: sonAyNum'u dışarı taşımadan sadece görünen alanları sakla
      const finalPrimMap = new Map<string, { yatmasiGereken: number; yatan: number; sonAy: string | null; bedel: number; kesif: number; ff: number; ffNetsim: boolean; oran: number; gerceklesen: number; gerceklesenNetsim: boolean; tahminiFF: number; yatmasiGerekenTahminsiz: number }>();
      for (const [k, v] of primInfo) {
        finalPrimMap.set(k, { yatmasiGereken: v.yatmasiGereken, yatmasiGerekenTahminsiz: v.yatmasiGerekenTahminsiz, yatan: v.yatan, sonAy: v.sonAy, bedel: v.bedel, kesif: v.kesif, ff: v.ff, ffNetsim: v.ffNetsim, oran: v.oran, gerceklesen: v.gerceklesen, gerceklesenNetsim: v.gerceklesenNetsim, tahminiFF: v.tahminiFF });
      }
      setPrimMap(finalPrimMap);
      setIscilikBitimMap(bitimInfo);
      const tumSantiyeler = (s as SantiyeBasic[]) ?? [];
      // Bordro'da görünecek şantiyeler:
      //  1) İşçilik Takibi (Durum Raporu) kaydı olanlar (eski davranış), VEYA
      //  2) AKTİF (açık = bitis_tarihi null) personel ataması olan şantiyeler.
      //     SADECE açık atamalar — herkesi çıkmış/tamamlanmış (kapanmış atamalı)
      //     şantiyeler "0 kişi" ile gelmesin diye. Bordro personel bazlıdır:
      //     fiilen personeli olan şantiye görünür.
      const atamaliSantiyeIds = new Set<string>();
      for (const at of (a as PersonelAtamaGecmisi[]) ?? []) {
        if (at.santiye_id && at.bitis_tarihi == null) atamaliSantiyeIds.add(at.santiye_id);
      }
      const aktifSantiyeler = tumSantiyeler
        .filter((x) => iscilikRaporSantiyeIds.has(x.id) || atamaliSantiyeIds.has(x.id))
        .map((x) => ({ ...x, yuklenici_firma_id: x.yuklenici_firma_id ?? firmaIdMap.get(x.id) ?? null }));
      setSantiyeler(aktifSantiyeler);
      setPersoneller(p);
      setAtamalar(a);
      // Birden fazla muhasebe email tanımlanmışsa hepsine gönder (virgülle ayrılmış)
      setMuhasebeEmail((m ?? []).filter(Boolean).join(", "));
      setFirmalar((f as Firma[]) ?? []);
    } catch (err) {
      console.error(err);
      toast.error(`Yükleme hatası: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoading(false);
      ilkYuklemeYapildi.current = true;
      // Scroll konumunu geri yükle (re-render sonrasında, microtask sonu)
      if (savedScroll !== null && mainEl) {
        // requestAnimationFrame ile bir frame bekle — React state'i DOM'a yansısın
        requestAnimationFrame(() => {
          if (mainEl) mainEl.scrollTop = savedScroll;
        });
      }
    }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  // loadData'yı ref'e bağla — focus/visibility listener'larından çağrılabilsin
  useEffect(() => { loadDataRef.current = loadData; }, [loadData]);

  /**
   * Karttan "Gizle" / "Gizlemeyi Kaldır". Gizleme HERKES İÇİN geçerli (şantiye kaydında
   * tutulur), oturuma özel değil. Önce ekranda uygulanır, yazma başarısızsa geri alınır —
   * kullanıcı "gizlendi" sanıp sonra geri geldiğini görmesin.
   */
  const gizleDegistir = useCallback(async (santiyeId: string, gizli: boolean) => {
    // Gizleme HERKESİN listesini değiştirir → salt görüntüleyen kullanıcı yapamaz.
    if (!yDuzenle) { toast.error("Düzenleme yetkiniz yok."); return; }
    setSantiyeler((p) => p.map((x) => (x.id === santiyeId ? { ...x, bordro_gizli: gizli } : x)));
    try {
      await setBordroGizli(santiyeId, gizli);
      toast.success(gizli ? "İş listeden gizlendi." : "İş yeniden listede.");
    } catch (e) {
      setSantiyeler((p) => p.map((x) => (x.id === santiyeId ? { ...x, bordro_gizli: !gizli } : x)));
      toast.error(e instanceof Error ? e.message : "Kaydedilemedi.");
    }
  }, [yDuzenle]);

  /**
   * Sağ tıklanan noktadaki kartı bulup menüyü açar. Kart, DOM'daki data-santiye-id'den
   * çözülür: kartın başlığı, rakam bloğu ya da açılmış personel listesi — hepsi aynı
   * işi verir. Kart dışında ise santiyeId null kalır, işe özgü seçenekler pasif gelir.
   */
  const kartMenusunuAc = useCallback((x: number, y: number, hedef: HTMLElement | null) => {
    // Genel "Sayfayı Tanı" menüsü bu sayfada açılmasın: telefonda uzun basınca ikisi üst
    // üste biniyordu. Tanıtım bu menünün en altına madde olarak konuyor.
    sayfaMenusuAcildi();
    const kart = hedef?.closest<HTMLElement>("[data-santiye-id]");
    const sid = kart?.dataset.santiyeId ?? null;
    kartMenuAcilisRef.current = Date.now();
    setKartMenu({
      santiyeId: sid,
      santiyeAd: sid ? (santiyeler.find((k) => k.id === sid)?.is_adi ?? "") : "",
      x, y,
    });
  }, [santiyeler]);

  // Gizlenmiş iş sayısı — liste altındaki düğme bunu gösterir (yetki süzgecinden geçmiş hâli).
  const gizliSayisi = useMemo(
    () => filtreliSantiyelerHelper(santiyeler, kullanici).filter((x) => x.bordro_gizli === true).length,
    [santiyeler, kullanici],
  );

  // Araç çubuğu ekranda mı? IntersectionObserver kaydırma kabından bağımsız çalışır
  // (dashboard içeriği #dashboard-main içinde kayıyor).
  useEffect(() => {
    const el = aracCubuguRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const gozcu = new IntersectionObserver(
      ([giris]) => setAracCubuguGorunmez(!giris.isIntersecting),
      { threshold: 0 },
    );
    gozcu.observe(el);
    return () => gozcu.disconnect();
  }, [loading]);

  // Yetki bazlı şantiye filtresi:
  // - Yönetici: tüm şantiyeler
  // - Şantiye admini / Kısıtlı: sadece atandığı şantiye(ler)
  const filtreliSantiyeler = useMemo(() => {
    // Önce yetki bazlı (kısıtlı kullanıcı sadece izinli şantiyeler) filtre
    const yetkiliTumu = filtreliSantiyelerHelper(santiyeler, kullanici);
    // GİZLENENLER: karta sağ tıklanıp "Gizle" denmiş işler. "Gizli işleri göster"
    // açıkken hepsi görünür (kayıt silinmiyor, yalnız listeden çıkıyor).
    const yetkili = gizliGoster ? yetkiliTumu : yetkiliTumu.filter((x) => x.bordro_gizli !== true);
    const dolu = (v: string | null | undefined) => !!v && v.trim().length > 0;
    const tamamlandi = santiyeTamamlandiMi;
    // "aktif" sekmesi → tamamlanmamış (devam eden) işler
    if (gosterilecekDurum === "aktif") {
      return yetkili.filter((s) => !tamamlandi(s));
    }
    // "pasif" sekmesi (Geçici/Kesin Kabulü Yapılmış İşler) → tamamlanmış işler.
    // En son tamamlanma tarihi (kabul/tasfiye/devir'in en yenisi) en üstte (DESC).
    const tamTarih = (s: typeof yetkili[number]): string =>
      [s.gecici_kabul_tarihi, s.kesin_kabul_tarihi, s.tasfiye_tarihi, s.devir_tarihi]
        .filter((v): v is string => dolu(v))
        .sort()
        .pop() ?? "";
    return yetkili
      .filter((s) => tamamlandi(s))
      .sort((a, b) => tamTarih(b).localeCompare(tamTarih(a))); // descending
  }, [santiyeler, kullanici, gosterilecekDurum, gizliGoster]);

  // Doğal hesaplanmış günler — sadece max validation için kullanılır
  const naturalGunMap = useMemo(
    () => gunHesaplaAyBazliOverride(atamalar, seciliAy, new Map()),
    [atamalar, seciliAy],
  );

  // Görüntülenen gün sayıları — KULLANICI ENTRY MODELİ:
  //  - Override (manuel gün) varsa → override değer
  //  - Yoksa → 0 (kullanıcı manuel girer)
  const gunMap = useMemo(() => {
    const display = new Map<string, Map<string, number>>();
    // Önce 0 ile başla — atama olan her (personel, şantiye) için
    for (const [pid, sMap] of naturalGunMap) {
      if (!display.has(pid)) display.set(pid, new Map());
      for (const [sid] of sMap) {
        display.get(pid)!.set(sid, 0);
      }
    }
    // Override'ları uygula
    for (const m of manuelGunler) {
      if (m.ay !== seciliAy) continue;
      if (!display.has(m.personel_id)) display.set(m.personel_id, new Map());
      display.get(m.personel_id)!.set(m.santiye_id, m.gun);
    }
    return display;
  }, [naturalGunMap, manuelGunler, seciliAy]);

  // Toplam (tüm zamanlar) — bilgi olarak gösterilebilir
  const gunMapToplam = useMemo(() => gunHesapla(atamalar), [atamalar]);
  void gunMapToplam;

  // Personel başına AYLIK EFEKTİF toplam gün (tüm şantiyeler): manuel girilmişse
  // manuel değer, yoksa doğal hesap (atama tarihleri). Bordroya yansıyan gerçek
  // gün budur — "Limit Dışı" filtresi bunu 30 ile karşılaştırır.
  const personelEfektifToplamMap = useMemo(() => {
    const manuelLookup = new Map<string, number>(); // "pid|sid" → gun
    for (const m of manuelGunler) {
      if (m.ay !== seciliAy) continue;
      manuelLookup.set(`${m.personel_id}|${m.santiye_id}`, m.gun);
    }
    const map = new Map<string, number>();
    for (const [pid, sMap] of naturalGunMap) {
      let toplam = 0;
      for (const [sid, dogal] of sMap) {
        const k = `${pid}|${sid}`;
        toplam += manuelLookup.has(k) ? manuelLookup.get(k)! : dogal;
      }
      map.set(pid, toplam);
    }
    return map;
  }, [naturalGunMap, manuelGunler, seciliAy]);

  // AY SONU PROJEKSİYONU — açık atamalar bugüne değil AY SONUNA kadar sayılır.
  // "Eksik" kararı bununla verilir: eksik demek "o ay alabileceği günü alamayacak" demek,
  // bu da ancak ayın tamamına bakılarak söylenebilir. Bugüne kadarki günle bakılırsa
  // ayın ortasında herkes eksik görünür (19 Ekim'de 25 günü olan kişi gibi).
  // NOT: ekranda GÖSTERİLEN gün sayısı değişmez; bu yalnız eksik KARARI içindir.
  const aySonuNaturalGunMap = useMemo(
    () => gunHesaplaAyBazliOverride(atamalar, seciliAy, new Map(), true),
    [atamalar, seciliAy],
  );
  const personelAySonuToplamMap = useMemo(() => {
    const manuelLookup = new Map<string, number>();
    for (const m of manuelGunler) {
      if (m.ay !== seciliAy) continue;
      manuelLookup.set(`${m.personel_id}|${m.santiye_id}`, m.gun);
    }
    const map = new Map<string, number>();
    for (const [pid, sMap] of aySonuNaturalGunMap) {
      let toplam = 0;
      for (const [sid, dogal] of sMap) {
        const k = `${pid}|${sid}`;
        toplam += manuelLookup.has(k) ? manuelLookup.get(k)! : dogal;
      }
      map.set(pid, toplam);
    }
    return map;
  }, [aySonuNaturalGunMap, manuelGunler, seciliAy]);

  /** Kişinin BU AYDA alabileceği EN ÇOK prim günü (tavan).
   *
   *  30 herkes için geçerli bir tavan DEĞİLDİR: ayın 26'sında işe giren birinin
   *  alabileceği en çok gün 5'tir, 5 gün yatması eksik değil tamdır. Tavan, kişinin
   *  o ay içindeki İLK sigortalı gününden SON sigortalı gününe kadarki aralıktır
   *  (açık atamalar ay sonuna kadar projekte edilir). Aralığın içindeki boşluklar
   *  tavana dahildir — asıl yakalamak istediğimiz eksik odur. Ayı baştan sona
   *  kapsayan aralık SGK kuralıyla 30 sayılır.
   */
  const personelAyTavanMap = useMemo(() => {
    const [yil, ay] = seciliAy.split("-").map(Number);
    const ayBas = `${yil}-${String(ay).padStart(2, "0")}-01`;
    const sonGun = new Date(yil, ay, 0).getDate();
    const ayBit = `${yil}-${String(ay).padStart(2, "0")}-${String(sonGun).padStart(2, "0")}`;
    const gunFarki = (a: string, b: string) =>
      Math.max(0, Math.round(
        (new Date(b + "T00:00:00").getTime() - new Date(a + "T00:00:00").getTime()) / 86400000,
      ) + 1);

    const aralik = new Map<string, { ilk: string; son: string }>();
    for (const a of atamalar) {
      const bitisHam = a.bitis_tarihi ?? ayBit;   // açık atama → ay sonuna projeksiyon
      if (a.baslangic_tarihi > ayBit) continue;
      if (bitisHam < ayBas) continue;
      const bas = a.baslangic_tarihi > ayBas ? a.baslangic_tarihi : ayBas;
      const bit = bitisHam < ayBit ? bitisHam : ayBit;
      const mevcutAralik = aralik.get(a.personel_id);
      if (!mevcutAralik) aralik.set(a.personel_id, { ilk: bas, son: bit });
      else {
        if (bas < mevcutAralik.ilk) mevcutAralik.ilk = bas;
        if (bit > mevcutAralik.son) mevcutAralik.son = bit;
      }
    }

    const map = new Map<string, number>();
    for (const [pid, r] of aralik) {
      const tamAy = r.ilk === ayBas && r.son === ayBit;
      map.set(pid, tamAy ? 30 : Math.min(30, gunFarki(r.ilk, r.son)));
    }
    return map;
  }, [atamalar, seciliAy]);

  /** Kişi bu ayda alabileceği günü alamıyor mu? Ölçü ATAMALARDAN BEKLENEN gün değil,
   *  kişinin TAVANIDIR (bkz. personelAyTavanMap): tam ay çalışanda 30, ayın 26'sında
   *  girende 5. Kişi aynı anda birden çok şantiyede sigortalı olabilir, günler
   *  toplanır; toplam tavanın altındaysa eksik vardır. */
  const otuzuDolduramiyorMu = useCallback((personelId: string): boolean => {
    const t = personelAySonuToplamMap.get(personelId) ?? 0;
    const tavan = personelAyTavanMap.get(personelId) ?? 30;
    return t > 0 && t < tavan;
  }, [personelAySonuToplamMap, personelAyTavanMap]);

  // Personel → halen AÇIK (aktif) ataması olan şantiyeler (çıkış tarihi girilmemiş).
  // Limit Dışı'da hem "halen aktif mi" kontrolü hem de "çıkış yaptığı şantiyede
  // gösterme" yerleşim kuralı için kullanılır.
  const aktifSantiyeMap = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const a of atamalar) {
      if (a.bitis_tarihi == null) {
        if (!m.has(a.personel_id)) m.set(a.personel_id, new Set());
        m.get(a.personel_id)!.add(a.santiye_id);
      }
    }
    return m;
  }, [atamalar]);
  // Halen aktif (en az bir açık ataması olan) personel kümesi.
  const aktifPersonelIds = useMemo(() => new Set(aktifSantiyeMap.keys()), [aktifSantiyeMap]);

  /** Şantiye adı, rozet balonuna sığacak kadar (30 karakter). Ad bulunamazsa kimliği
   *  yazmak işe yaramaz — kullanıcı için anlamsız; açıkça "bilinmeyen" denir. */
  const santiyeAdiKisa = useCallback((santiyeId: string): string => {
    const ad = santiyeler.find((x) => x.id === santiyeId)?.is_adi;
    if (!ad) return "Bilinmeyen şantiye";
    return ad.length > 30 ? ad.slice(0, 30) + "…" : ad;
  }, [santiyeler]);

  // Bir personel "Limit Dışı" listesine girer mi? (eksik rozetiyle AYNI eşik)
  //  - Halen aktif (açık atama) ise: o ay ALABİLECEĞİ GÜNÜ ALAMIYOR (eksik) VEYA toplam
  //    30'u AŞIYOR (çift sigortalılık / SGK ihlali) → limit dışı.
  //  - İşten ayrılmış (açık atama yok) ise: SADECE 30'u AŞANLAR listelenir —
  //    az gün çalışıp ayrılmak normaldir, eksik sayılmaz.
  // Eksik ölçüsü sabit 30 DEĞİL kişinin tavanıdır (bkz. personelAyTavanMap): ayın 26'sında
  // girenin tavanı 5 gündür. Kişi aynı anda birden çok şantiyede sigortalı olabilir,
  // günler toplanır; toplam tavanın altındaysa eksik vardır. 30 aşımı ayrı bir ihlaldir.
  /** Personel, SEÇİLİ AYIN SONUNDA o şantiyede hâlâ sigortalı mı?
   *  Rozetlerde "kaç kişi duruyor" sorusunun cevabı budur; tablo ise o ay ÇALIŞAN
   *  herkesi gösterir (ayın ortasında çıkan günleri bordroya girer). */
  // GEÇİCİ KABUL DİLEKÇESİ — süresi dolmuş işlerde "kabul bekleniyor" mu yoksa
  // "dilekçe bile verilmemiş" mi olduğunu ayırmak için. Giden evraktaki geçici kabul
  // yazısını bulan mantık zaten var (lib/gecici-kabul-dilekce), onu kullanır.
  const [dilekceTarihMap, setDilekceTarihMap] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    let iptal = false;
    getGeciciKabulDilekceleri()
      .then((liste) => {
        if (iptal) return;
        setDilekceTarihMap(new Map(liste.map((d) => [d.santiye_id, d.dilekceTarihi])));
      })
      .catch(() => { /* dilekçe bilgisi yoksa rozet "dilekçe yok" der */ });
    return () => { iptal = true; };
  }, []);

  /** İş bitim tarihi — accordion'daki kartla AYNI öncelik sırası:
   *  süre uzatımlı tarih → iscilik_takibi (başlangıç + süre) → is_bitim_tarihi →
   *  işyeri teslim + iş süresi. Hem kart rozetini hem listedeki sıralamayı aynı
   *  kaynaktan beslemek için burada; iki yerde ayrı hesap ayrışmaya yol açardı. */
  const isBitimTarihi = useCallback((sid: string): string | null => {
    if (sid === PASIF_KEY || sid === ATANMAMIS_KEY) return null;
    const info = iscilikBitimMap.get(sid);
    const s = santiyeler.find((x) => x.id === sid);
    return isBitimHesapla({
      sureUzatimliTarih: s?.sure_uzatimli_tarih,
      isBitimTarihi: info?.is_bitim_tarihi ?? s?.is_bitim_tarihi,
      baslangicTarihi: info?.baslangic_tarihi,
      sureText: info?.sure_text,
      isyeriTeslimTarihi: info?.isyeri_teslim_tarihi ?? s?.isyeri_teslim_tarihi,
      isSuresi: info?.is_suresi ?? s?.is_suresi,
    });
  }, [iscilikBitimMap, santiyeler]);

  /** Süresi dolmuş iş: bitim tarihi geçmiş ama kabul/tasfiye/devir yapılmamış.
   *  Bu işler fiilen bitmiştir, devam edenlerle aynı görünümde durmamalı. */
  const suresiGectiMi = useCallback((sid: string): number | null => {
    const bitim = isBitimTarihi(sid);
    if (!bitim) return null;
    const bugun = new Date(); bugun.setHours(0, 0, 0, 0);
    const gecen = Math.floor((bugun.getTime() - new Date(bitim + "T00:00:00").getTime()) / 86400000);
    return gecen > 0 ? gecen : null;
  }, [isBitimTarihi]);

  const aySonundaAktifMi = useCallback((personelId: string, santiyeId: string): boolean => {
    const [y, m] = seciliAy.split("-").map(Number);
    const aySonu = `${y}-${String(m).padStart(2, "0")}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`;
    return atamalar.some((a) =>
      a.personel_id === personelId && a.santiye_id === santiyeId
      && (!a.bitis_tarihi || a.bitis_tarihi > aySonu));
  }, [atamalar, seciliAy]);

  const limitDisiKapsar = useCallback((personelId: string): boolean => {
    const t = personelEfektifToplamMap.get(personelId) ?? 0;
    if (t === 0) return false;
    const aktif = aktifPersonelIds.has(personelId);
    if (aktif) return otuzuDolduramiyorMu(personelId) || t > 30;
    return t > 30;
  }, [personelEfektifToplamMap, aktifPersonelIds, otuzuDolduramiyorMu]);

  // "Limit Dışı" buton rozeti için: filtreye giren personel sayısı.
  const limitDisiAdet = useMemo(() => {
    let n = 0;
    for (const p of personeller) {
      if (limitDisiKapsar(p.id)) n++;
    }
    return n;
  }, [personeller, limitDisiKapsar]);

  // Teknik personel tespiti — PERSONEL × ŞANTİYE BAZLI (sadece bilgi amaçlı rozet için).
  //   teknikPersonelMap.get(personelId) → Set<santiyeId>
  // Veri kaynağı: personel_teknik tablosunda HEM is_teknik=true HEM teknik_isim DOLU olan
  // satırlar. Sadece bir koşul sağlanıyorsa "atama yapılmamış / silinmiş" sayılır ve
  // teknik kabul edilmez — screen ile PDF/Excel arasında tutarlılık sağlar.
  // GÖRÜNTÜLENEN AYDA teknik personel sayılır mı?
  //
  // personel_teknik kaydı işten çıkışta silinmiyor. Yalnız o kayda bakılınca çıkmış kişi
  // rolü sonsuza kadar dolu tutuyordu: Vezirköprü'de Emre Bozkurt'a 13.09'da çıkış verildi,
  // "Harita Mühendisi" rolü boşta kaldı ama ne rozet kalktı ne uyarı çıktı.
  //
  // Kural AYA BAĞLI: kişi o ayın sonunda hâlâ çalışıyorsa rol o ay doludur.
  //   • Ağustos'a bakarken (çıkış 13.09 > 31.08) → rozet durur, rol dolu, uyarı yok.
  //   • Eylül'e bakarken (çıkış 13.09 ≤ 30.09)   → rozet kalkar, rol boşalır, uyarı çıkar.
  // Böylece geçmiş aylar olduğu gibi kalır, çıkış ayından itibaren eksik görünür.
  const ayindaTeknikMi = useCallback((personelId: string, santiyeId: string): boolean => {
    const [yil, ay] = seciliAy.split("-").map(Number);
    const aySonu = `${yil}-${String(ay).padStart(2, "0")}-${String(new Date(yil, ay, 0).getDate()).padStart(2, "0")}`;
    // O şantiyedeki atamalardan biri ay sonunda hâlâ açıksa (ya da o tarihten sonra bitmişse) çalışıyordur.
    return atamalar.some((a) =>
      a.personel_id === personelId && a.santiye_id === santiyeId
      && (!a.bitis_tarihi || a.bitis_tarihi > aySonu));
  }, [atamalar, seciliAy]);

  const teknikPersonelMap = useMemo(() => {
    const map = new Map<string, Set<string>>();
    const ekle = (pId: string, sId: string) => {
      if (!map.has(pId)) map.set(pId, new Set());
      map.get(pId)!.add(sId);
    };
    for (const r of teknikKayitlari) {
      if (r.is_teknik && r.teknik_isim && r.teknik_isim.trim().length > 0 && ayindaTeknikMi(r.personel_id, r.santiye_id)) {
        ekle(r.personel_id, r.santiye_id);
      }
    }
    return map;
  }, [teknikKayitlari, ayindaTeknikMi]);

  // Personel'in HERHANGİ bir şantiyede teknik olup olmadığı (arama/filtre için)
  const teknikPersonelIds = useMemo(() => {
    const ids = new Set<string>();
    for (const [pId, set] of teknikPersonelMap) {
      if (set.size > 0) ids.add(pId);
    }
    return ids;
  }, [teknikPersonelMap]);

  // Personel'e atanmış teknik isim haritası: "personelId|santiyeId" → atanmış isim (display)
  // DB'de format "Şantiye Şefi#0" gibi index-suffix ile olabilir → display için index temizle.
  const teknikIsimMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of teknikKayitlari) {
      if (r.is_teknik && r.teknik_isim) {
        // İndex suffix'i kaldır: "Şantiye Şefi#0" → "Şantiye Şefi".
        // Ayrıştırma teknikAnahtarlari ile: rol adında virgül olabiliyor.
        const isimler = teknikAnahtarlari(r.teknik_isim).map(rolAdi);
        m.set(`${r.personel_id}|${r.santiye_id}`, isimler.join(", "));
      }
    }
    return m;
  }, [teknikKayitlari]);

  // Şantiyenin ATANMAMIŞ teknik personel rollerini döndür (PDF/Excel ile aynı mantık).
  // Şantiye id × teknik isimleri listesi → kullanıcıya atanmamış (boş kalan) roller.
  // teknik_isim key formatı "isim#index" — isimler İÇİNDE virgül olabilir, bu yüzden
  // regex ile "(.+?)#(\d+)" pattern'i yakalanır (ham split yanıltıcı olur).
  const atanmamisTeknikPersoneller = useMemo(() => {
    const cache = new Map<string, string[]>();
    // Rol, atanan kişi GÖRÜNTÜLENEN AYDA çalışıyorsa dolu sayılır (bkz. ayindaTeknikMi).
    // Ayrıca DIŞ ATAMA: firma sahibi gibi sigortalanamayan kişiler rolü doldurabiliyor
    // (santiyeler.teknik_dis_atama). Bunlar için personel ataması yok, o yüzden ay kuralına
    // girmezler — kayıt durduğu sürece rol doludur.
    function hesapla(santiyeId: string, teknikIsimler: string[] | null | undefined): string[] {
      if (!teknikIsimler || teknikIsimler.length === 0) return [];
      if (cache.has(santiyeId)) return cache.get(santiyeId)!;
      const disAtama = santiyeler.find((x) => x.id === santiyeId)?.teknik_dis_atama ?? {};
      const [ay_y, ay_m] = seciliAy.split("-").map(Number);
      const aySonuTarihi = `${ay_y}-${String(ay_m).padStart(2, "0")}-${String(new Date(ay_y, ay_m, 0).getDate()).padStart(2, "0")}`;
      const atanmisKeyler = new Set<string>();
      for (const r of teknikKayitlari) {
        if (r.santiye_id !== santiyeId || !r.is_teknik || !r.teknik_isim) continue;
        if (!ayindaTeknikMi(r.personel_id, r.santiye_id)) continue;   // o ay çalışmıyor → rol boş
        const matches = Array.from(r.teknik_isim.matchAll(/(.+?)#(\d+)(?:,\s*|$)/g));
        if (matches.length > 0) {
          for (const m of matches) atanmisKeyler.add(`${m[1].trim()}#${m[2]}`);
        } else {
          const ham = r.teknik_isim.trim();
          const idx = teknikIsimler.findIndex((isim) => isim === ham);
          if (idx >= 0) atanmisKeyler.add(`${ham}#${idx}`);
        }
      }
      const result: string[] = [];
      teknikIsimler.forEach((isim, idx) => {
        if (atanmisKeyler.has(`${isim}#${idx}`)) return;
        // Atama dışı doldurulmuşsa: o ayın SONUNDA hâlâ görevde olan bir kayıt var mı?
        // Arama İNDEKSLİ: aynı adlı ikinci rol, birincinin dış ataması yüzünden dolu sayılmasın.
        if (disAtamaDoluMu(disAtamaGecmisFor(disAtama, teknikIsimler, isim, idx), aySonuTarihi)) return;
        // Dönen değer "ad#sıra" — aynı adlı roller birbirinden ayırt edilebilsin diye.
        result.push(disAtamaAnahtar(isim, idx));
      });
      cache.set(santiyeId, result);
      return result;
    }
    return hesapla;
  }, [teknikKayitlari, ayindaTeknikMi, santiyeler, seciliAy]);

  /**
   * Çıkış verilen kişi o şantiyede TEKNİK PERSONEL ise hangi rolün boşta kaldığını söyler.
   *
   * Çıkış anında uyarı gerekiyor: teknik personel şartı sözleşme gereği, boş kalması
   * fark edilmezse sorun büyüyor. Rozet listede görünüyordu ama çıkış verince kimse
   * uyarmıyordu — kayıt silinmediği için rol dolu sanılıyordu.
   */
  const teknikRolAdi = useCallback((personelId: string, santiyeId: string): string | null => {
    const r = teknikKayitlari.find(
      (x) => x.personel_id === personelId && x.santiye_id === santiyeId && x.is_teknik && x.teknik_isim,
    );
    if (!r?.teknik_isim) return null;
    // teknik_isim "isim#index" biçiminde saklanıyor; gösterirken indeksi at.
    return teknikAnahtarlari(r.teknik_isim).map(rolAdi).filter(Boolean).join(", ") || null;
  }, [teknikKayitlari]);

  /**
   * Atama dışı teknik atamayı kaydet (santiyeler.teknik_dis_atama).
   *
   * Personel ataması AÇILMAZ: firma sahibi sigortalanamıyor, atama açmak puantaja,
   * bordroya ve SGK bildirgesine düşmesi demek olurdu. Burada yalnız "bu rolü şu kişi
   * dolduruyor" bilgisi saklanır; sözleşme şartı bakımından rol dolu sayılır.
   */
  async function disAtamaKaydet() {
    if (!disAtamaDialog) return;
    if (!yDuzenle) { toast.error("Düzenleme yetkiniz yok."); return; }
    setDisAtamaKaydediliyor(true);
    try {
      // Tarihler ZORUNLU: geçmişi tarihsiz tutmak "ne zaman girdi, ne zaman çıktı"
      // sorusunu cevapsız bırakır — bu kaydın tek amacı da o.
      const temiz: Record<string, DisAtamaKayit[]> = {};
      for (const [rol, liste] of Object.entries(disAtamaSecim)) {
        const satirlar = (liste ?? []).filter((k) => k.ad?.trim());
        for (const k of satirlar) {
          if (!k.giris) { toast.error(`${rolAdi(rol)}: ${k.ad} için giriş tarihi girin.`); return; }
          if (k.cikis && k.cikis < k.giris) { toast.error(`${rolAdi(rol)}: ${k.ad} çıkışı girişten önce olamaz.`); return; }
        }
        // Aynı rolde birden çok "devam eden" kayıt olamaz — biri çıkmadan diğeri giremez.
        if (satirlar.filter((k) => !k.cikis).length > 1) {
          toast.error(`${rolAdi(rol)}: aynı anda birden fazla kişi görevde olamaz, öncekine çıkış verin.`);
          return;
        }
        if (satirlar.length) {
          temiz[rol] = satirlar
            .map((k) => ({ ad: k.ad.trim(), giris: k.giris, cikis: k.cikis?.trim() || null }))
            .sort((a, b) => b.giris.localeCompare(a.giris));   // en yeni üstte
        }
      }
      const supabase = (await import("@/lib/supabase/client")).createClient();
      // .select() ŞART: update tek başına satır yazılmadığında da hata döndürmüyor.
      // Yetki (RLS) engellerse sessizce 0 satır etkileniyor ve ekran "kaydedildi" diyordu.
      const { data: yazilan, error } = await supabase.from("santiyeler")
        .update({ teknik_dis_atama: temiz }).eq("id", disAtamaDialog.santiyeId).select("id");
      if (error) throw error;
      if (!yazilan || yazilan.length === 0) {
        toast.error("Kaydedilemedi: bu şantiyeyi düzenleme yetkiniz yok görünüyor.");
        return;
      }
      toast.success("Teknik personel ataması kaydedildi.");
      setDisAtamaDialog(null);
      await loadData();
    } catch (err) {
      toast.error(`Kaydedilemedi: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setDisAtamaKaydediliyor(false);
    }
  }

  /**
   * Başlıkta gösterilecek özet: görüntülenen ayda görevde olan atama dışı kişiler.
   * Çıkmış olanlar özette yer almaz — geçmişleri pencerede duruyor.
   */
  const disAtamaOzeti = useCallback((santiyeId: string): string | null => {
    const sant = santiyeler.find((x) => x.id === santiyeId);
    const kayit = sant?.teknik_dis_atama;
    if (!kayit) return null;
    const roller = sant?.teknik_personeller ?? [];
    const [y, m] = seciliAy.split("-").map(Number);
    const aySonu = `${y}-${String(m).padStart(2, "0")}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`;
    const parcalar: string[] = [];
    // Kayıt anahtarları üzerinden DEĞİL, rol listesi üzerinden gezilir: aynı adlı iki rol
    // tek anahtara sığmıyordu, biri görünmüyordu.
    for (let i = 0; i < roller.length; i++) {
      const rol = roller[i];
      const aktif = disAtamaDoluMu(disAtamaGecmisFor(kayit, roller, rol, i), aySonu);
      if (!aktif) continue;
      const gun = aktif.giris ? new Date(aktif.giris + "T00:00:00").toLocaleDateString("tr-TR") : null;
      parcalar.push(`${rol} — ${aktif.ad}${gun ? ` (${gun})` : ""}`);
    }
    return parcalar.length ? parcalar.join(" · ") : null;
  }, [santiyeler, seciliAy]);

  // Bir şantiyede şu anda kaç AKTİF teknik personel var?
  // = teknik_personel_sayisi alanına göre "kapasite" dolu mu kontrolü için.
  // Personel hem teknik işaretli OLMALI hem de o şantiyede bitiş_tarihi=null aktif atamaya sahip OLMALI.
  const aktifTeknikSayisiMap = useMemo(() => {
    const aktifAtamaSet = new Set<string>(); // "pId|sId" — aktif atamalı
    for (const a of atamalar) {
      if (!a.bitis_tarihi) aktifAtamaSet.add(`${a.personel_id}|${a.santiye_id}`);
    }
    const map = new Map<string, number>();
    for (const [pId, set] of teknikPersonelMap) {
      for (const sId of set) {
        if (!aktifAtamaSet.has(`${pId}|${sId}`)) continue;
        map.set(sId, (map.get(sId) ?? 0) + 1);
      }
    }
    return map;
  }, [teknikPersonelMap, atamalar]);

  // Bir şantiyede teknik personel kalan kontenjanı: target - mevcut.
  // Kullanım: ekle dialog'da "Teknik Personel mi?" sorusunu göstermek için.
  const teknikKalanSlot = useCallback((santiyeId: string): number => {
    const santiye = santiyeler.find((s) => s.id === santiyeId);
    if (!santiye) return 0;
    const target = santiye.teknik_personel_sayisi ?? 0;
    if (target <= 0) return 0;
    const mevcut = aktifTeknikSayisiMap.get(santiyeId) ?? 0;
    return Math.max(0, target - mevcut);
  }, [santiyeler, aktifTeknikSayisiMap]);

  // Şantiyenin BOŞTAKİ teknik rol KEY'leri ("isim#index" formatında, liste sırasıyla).
  // Personel eklerken "teknik personel" onayı verilince rol OTOMATİK buradan atanır:
  // teknik sayımı (rozet/PDF/Excel) personel_teknik'te İSİMLİ kayıt ister; eskiden yalnız
  // bayrak yazıldığı için onaylanan kişi teknik olarak GÖRÜNMÜYORDU.
  const bosTeknikRolKeyleri = useCallback((santiyeId: string): string[] => {
    const santiye = santiyeler.find((s) => s.id === santiyeId);
    const isimler = (santiye?.teknik_personeller ?? []).filter((s) => s && s.trim().length > 0);
    if (isimler.length === 0) return [];
    const atanmis = new Set<string>();
    for (const r of teknikKayitlari) {
      if (r.santiye_id !== santiyeId || !r.is_teknik || !r.teknik_isim) continue;
      const matches = Array.from(r.teknik_isim.matchAll(/(.+?)#(\d+)(?:,\s*|$)/g));
      if (matches.length > 0) {
        for (const m of matches) atanmis.add(`${m[1].trim()}#${m[2]}`);
      } else {
        const idx = isimler.findIndex((i) => i === r.teknik_isim!.trim());
        if (idx >= 0) atanmis.add(`${isimler[idx]}#${idx}`);
      }
    }
    const out: string[] = [];
    isimler.forEach((isim, idx) => { const k = `${isim}#${idx}`; if (!atanmis.has(k)) out.push(k); });
    return out;
  }, [santiyeler, teknikKayitlari]);

  // Filtrele: arama (Türkçe karakter ve büyük/küçük harf duyarlılığı YOK)
  // OR mantığı:
  //  (a) Normal metin araması: ad, TC, görev, meslek alanlarında geçer mi?
  //  (b) "Teknik personel" sanal etiket araması: aranan q metni "teknik personel"
  //      yazısının bir parçasıysa (min 3 karakter), teknik etiketi olan personeller
  //      de eşleşir. Örn: "teknik", "teknik personel", "teknik per" → teknik olanlar
  const filtreli = useMemo(() => {
    // NOKTALI VİRGÜLLE ÇOKLU ARAMA: "ahmet; 1234; teknik" → üçünden HERHANGİ biri
    // eşleşirse personel listede kalır. Tek arama kutusuyla birkaç kişiyi/alanı aynı
    // anda süzmek için (ör. üç sigortalıyı yan yana görmek).
    const teknikLabel = trAramaNormalize("teknik personel");
    const parcalar = arama.split(";").map((x) => trAramaNormalize(x)).filter(Boolean);
    const teknikEtiketiAraniyor = parcalar.some((q) => q.length >= 3 && teknikLabel.includes(q));
    return personeller.filter((p) => {
      const isTeknik = teknikPersonelIds.has(p.id);
      if (tipFiltre === "teknik" && !isTeknik) return false;
      // Limit Dışı: halen aktifse eksik yatan ya da 30'u aşan; ayrılmışsa sadece 30'u aşan.
      if (limitDisi && !limitDisiKapsar(p.id)) return false;
      if (parcalar.length === 0) return true;
      // Sadece personel metin alanlarında ara — ad_soyad, TC, görev, meslek.
      // Şantiye adı eşleşmesi KALDIRILDI: kullanıcı "tugay" arattığında, geçmişte
      // "tugay" isimli bir şantiyede çalışmış olan farklı personellerin de görünmesi
      // istenmiyor — sadece arama metnini içeren personeller görünmeli.
      const text = trAramaNormalize([p.ad_soyad, p.tc_kimlik_no, p.gorev, p.meslek].filter(Boolean).join(" "));
      if (parcalar.some((q) => text.includes(q))) return true;
      // Sanal "teknik personel" etiketi araması — sadece teknik işaretli olanlar eşleşir
      if (isTeknik && teknikEtiketiAraniyor) return true;
      return false;
    });
  }, [personeller, arama, tipFiltre, teknikPersonelIds, limitDisi, limitDisiKapsar]);

  // Şantiye → personel listesi haritası — TAMAMEN atama_gecmisi'nden türetilir.
  // Personel tablosundaki santiye_id ve durum bordro tarafından KULLANILMAZ
  // (bordro bağımsız → diğer sayfaları etkilemez, diğer sayfalar bordro'yu etkilemez).
  //
  // Sınıflandırma:
  //  - Seçili ayda atama varsa → o şantiye(ler)de göster
  //  - Atama yok ama geçmişte atama vardı (hepsi kapalı) → PASIF
  //  - Hiç atama yok → ATANMAMIŞ (yeni eklenen veya kadrodan henüz bordroya konmamış)
  const kanbanMap = useMemo(() => {
    const map = new Map<string, Personel[]>();
    for (const s of filtreliSantiyeler) map.set(s.id, []);
    map.set(PASIF_KEY, []);
    map.set(ATANMAMIS_KEY, []);

    // Yetki bazlı: kısıtlı/şantiye admini sadece kendi şantiyelerindeki personelleri görür
    // Yönetici: tüm şantiyeler izinli
    const izinliSantiyeIds = new Set(filtreliSantiyeler.map((s) => s.id));

    // Her personel için tüm atamalar
    const personelAtamalari = new Map<string, PersonelAtamaGecmisi[]>();
    for (const a of atamalar) {
      if (!personelAtamalari.has(a.personel_id)) personelAtamalari.set(a.personel_id, []);
      personelAtamalari.get(a.personel_id)!.push(a);
    }

    // Arama durumu: aranan q metni "teknik personel" sanal etiketinin parçası mı?
    // Eğer öyleyse VE personel metin alanlarında eşleşmiyorsa → sadece teknik etiketi
    // olduğu şantiyelerde göster (rozet yoksa orada listelenmesin)
    // Noktalı virgülle çoklu arama — filtreli ile AYNI parçalama (bkz. yukarısı).
    const aramaParcalari = arama.split(";").map((x) => trAramaNormalize(x)).filter(Boolean);
    const teknikLabel = trAramaNormalize("teknik personel");
    const qTeknikEtiketAramasi = aramaParcalari.some((q) => q.length >= 3 && teknikLabel.includes(q));

    for (const p of filtreli) {
      // Bu personel arama SONUCUNA neden eşleşti? — text mi, teknik etiketi mi?
      let matchesViaText = false;
      if (aramaParcalari.length > 0) {
        const text = trAramaNormalize([p.ad_soyad, p.tc_kimlik_no, p.gorev, p.meslek].filter(Boolean).join(" "));
        matchesViaText = aramaParcalari.some((q) => text.includes(q));
      }
      // Sadece teknik etiketi ile eşleşmiş (text alanlarında "teknik" yok) → şantiye kısıtla
      const sadeceTeknikEtiketIle = aramaParcalari.length > 0 && qTeknikEtiketAramasi && !matchesViaText;
      // "Sadece Teknik Personel" filtre seçiliyse de aynı kısıtlama: personel yalnız
      // teknik olarak işaretlendiği şantiyelerde gösterilir, başka şantiyelerde değil.
      const teknikFiltreyleKisitla = tipFiltre === "teknik";

      const santiyeGunleri = gunMap.get(p.id);
      let calistigiSantiyeler = santiyeGunleri
        ? Array.from(santiyeGunleri.keys()).filter((sid) => map.has(sid))
        : [];

      // Teknik etiketi araması VEYA tipFiltre=teknik → yalnız teknik olduğu şantiyelerde göster
      if (sadeceTeknikEtiketIle || teknikFiltreyleKisitla) {
        const teknikSantiyeleri = teknikPersonelMap.get(p.id);
        if (teknikSantiyeleri && teknikSantiyeleri.size > 0) {
          calistigiSantiyeler = calistigiSantiyeler.filter((sid) => teknikSantiyeleri.has(sid));
        } else {
          calistigiSantiyeler = [];
        }
      }

      // Limit Dışı: personel başka bir şantiyede halen AKTİF (açık atama) ise,
      // ÇIKIŞ yaptığı şantiyelerde tekrar gösterme — zaten aktif olduğu şantiyede
      // listeleniyor. (Yalnızca ekran filtresi; bordro/export etkilenmez.)
      if (limitDisi) {
        const aktifSant = aktifSantiyeMap.get(p.id);
        if (aktifSant && aktifSant.size > 0) {
          calistigiSantiyeler = calistigiSantiyeler.filter((sid) => aktifSant.has(sid));
        }
      }

      if (calistigiSantiyeler.length > 0) {
        for (const sid of calistigiSantiyeler) {
          map.get(sid)!.push(p);
        }
      } else if (!sadeceTeknikEtiketIle && !teknikFiltreyleKisitla) {
        // Teknik kısıtlama yokken PASIF / ATANMAMIŞ klasmanına bakmaya devam et
        const tumAtamalari = personelAtamalari.get(p.id) ?? [];
        const izinliAtamalari = tumAtamalari.filter((a) => izinliSantiyeIds.has(a.santiye_id));
        if (izinliAtamalari.length > 0) {
          map.get(PASIF_KEY)!.push(p);
        } else if (tumAtamalari.length === 0) {
          map.get(ATANMAMIS_KEY)!.push(p);
        }
      }
    }
    void aySonuSantiyeMap;
    return map;
  }, [filtreli, filtreliSantiyeler, gunMap, atamalar, arama, teknikPersonelMap, tipFiltre, limitDisi, aktifSantiyeMap]);

  // Arama aktifken görünen tüm (personel × şantiye) hücrelerinin toplam
  // gün ve tutarını hesaplar. Sayfanın altında "Genel Toplam" şeklinde gösterilir.
  const aramaGenelToplam = useMemo(() => {
    if (!arama.trim()) return null;
    const yil = parseInt(seciliAy.split("-")[0], 10);
    const defaultUcret = gunlukUcretler.find((u) => u.yil === yil)?.ucret ?? 0;
    let toplamGun = 0;
    let toplamTutar = 0;
    let kisiSayisi = 0;
    const goruldu = new Set<string>();
    for (const p of filtreli) {
      let personelGorundu = false;
      for (const s of filtreliSantiyeler) {
        const inKanban = (kanbanMap.get(s.id) ?? []).some((px) => px.id === p.id);
        if (!inKanban) continue;
        personelGorundu = true;
        const ozelGun = gunMap.get(p.id)?.get(s.id) ?? 0;
        const manuelEntry = manuelGunler.find(
          (m) => m.personel_id === p.id && m.santiye_id === s.id && m.ay === seciliAy,
        );
        const hasManuel = !!manuelEntry;
        const naturalGun = naturalGunMap.get(p.id)?.get(s.id) ?? 0;
        const tutarGun = hasManuel ? ozelGun : naturalGun;
        toplamGun += tutarGun;
        // Ay içi ücret değişimlerini gerçek çalışılan günlere göre böler (atama aralıkları).
        toplamTutar += aylikBrutTutar(brutUcretGecmisi, p.id, seciliAy, tutarGun, defaultUcret, atamalar, s.id);
      }
      if (personelGorundu && !goruldu.has(p.id)) {
        goruldu.add(p.id);
        kisiSayisi++;
      }
    }
    return { toplamGun, toplamTutar, kisiSayisi };
  }, [arama, filtreli, filtreliSantiyeler, kanbanMap, gunMap, naturalGunMap, manuelGunler, brutUcretGecmisi, gunlukUcretler, seciliAy]);

  // santiye_id'den firma_id bul (yoksa undefined)
  function firmaIdFromSantiyeId(santiyeId: string | undefined | null): string | undefined {
    if (!santiyeId) return undefined;
    return santiyeler.find((s) => s.id === santiyeId)?.yuklenici_firma_id ?? undefined;
  }
  // santiye adı ile bul (fallback için)
  function firmaIdFromSantiyeAd(santiyeAd: string | undefined | null): string | undefined {
    if (!santiyeAd) return undefined;
    const s = santiyeler.find((x) => x.is_adi === santiyeAd);
    return s?.yuklenici_firma_id ?? undefined;
  }

  // AYNI ŞANTİYEYE İKİNCİ İŞE GİRİŞ YASAK.
  // Kişi bir şantiyede HÂLEN sigortalıysa (o şantiyede bitiş tarihi BOŞ bir
  // personel_atama_gecmisi kaydı varsa) aynı şantiye için ikinci bir "giriş" talebi
  // SGK'da karşılığı olmayan bir istektir: ikinci bildirge hiç üretilmez, açılan takip
  // kaydı sonsuza kadar "bildirge bekleniyor" listesinde kalır. 05.12.2026'da aynı giriş
  // iki gün arka arkaya muhasebeye gitti, ikinci takip kaydı elle iptal edilmek zorunda
  // kaldı. Bu yüzden onay/bypass düğmesi YOKTUR — işlem baştan engellenir.
  // haricAtamaId: düzenlenen atamanın kendisi sayılmasın (yeniden açma akışı).
  function acikAtamaBul(
    personelId: string,
    santiyeId: string | undefined | null,
    haricAtamaId?: string,
  ): PersonelAtamaGecmisi | undefined {
    if (!santiyeId) return undefined;
    return atamalar.find(
      (a) => a.personel_id === personelId
        && a.santiye_id === santiyeId
        && !a.bitis_tarihi
        && a.id !== haricAtamaId,
    );
  }
  // Engel mesajı — AGENTS.md: sessiz hata yok, sebep kullanıcıya SÖYLENİR.
  function ikinciGirisEngelMesaji(adSoyad: string, santiyeId: string, atama: PersonelAtamaGecmisi): string {
    const santiyeAd = santiyeler.find((s) => s.id === santiyeId)?.is_adi ?? "bu şantiye";
    const girisStr = atama.baslangic_tarihi
      ? new Date(atama.baslangic_tarihi + "T00:00:00").toLocaleDateString("tr-TR")
      : "tarih yok";
    return `${adSoyad} zaten ${santiyeAd} şantiyesinde sigortalı (giriş: ${girisStr}). `
      + `İkinci işe giriş yapılamaz — SGK aynı giriş için ikinci bildirge üretmez.`;
  }

  // Bordroda ELLE gün girilmiş bir personel için çıkış/transfer yapıldığında,
  // muhasebeye gidecek maile otomatik hatırlatma notu üretir ("Puantajda 4 gün görünecek").
  // Sadece ÖNERİDİR: mail önizlemesinde kullanıcı notu değiştirebilir, devamına yazabilir
  // ya da kutuyu boşaltarak tamamen kaldırabilir (satirNotlari'ndaki değer önceliklidir).
  function otomatikPuantajNotu(c: PendingChange): string {
    if (c.tip !== "cikis" && c.tip !== "transfer") return "";
    // Manuel gün, personelin AYRILDIĞI şantiyede girilmiştir.
    const santiye = c.onceSantiyeAd ? santiyeler.find((x) => x.is_adi === c.onceSantiyeAd) : undefined;
    if (!santiye) return "";
    const personel = c.personelTc
      ? personeller.find((pp) => pp.tc_kimlik_no === c.personelTc)
      : personeller.find((pp) => pp.ad_soyad === c.personelAd);
    if (!personel) return "";
    // Çıkışın düştüğü ay önceliklidir; o ayda manuel kayıt yoksa ekranda seçili aya bakılır.
    const cikisAy = (c.cikisTarih ?? c.tarih).slice(0, 7);
    const manuelBul = (ay: string) => manuelGunler.find(
      (m) => m.personel_id === personel.id && m.santiye_id === santiye.id && m.ay === ay,
    );
    const kayit = manuelBul(cikisAy) ?? (cikisAy !== seciliAy ? manuelBul(seciliAy) : undefined);
    if (!kayit) return "";
    return `Puantajda ${kayit.gun} gün görünecek`;
  }

  // Bekleyen değişiklik kuyruğa ekle (mail göndermez — preview + send butonu kullanır).
  // ÖNEMLİ: Farklı firmalar arası transferde 2 ayrı mail kuyruğa eklenir:
  //   - Eski firmaya: "çıkış" maili (eski firmanın SMTP'sinden gidecek)
  //   - Yeni firmaya: "giriş" maili (yeni firmanın SMTP'sinden gidecek)
  // Aynı firma içi transferde tek "transfer" maili.
  async function kuyrugaEkle(payload: {
    tip: "giris" | "cikis" | "transfer";
    personel: Personel;
    santiyeAd?: string;
    onceSantiyeAd?: string;
    santiyeId?: string;
    onceSantiyeId?: string;
    // DB'ye yazılan ASIL tarih — backdated (eski tarihli) işlemlerde verilir.
    // Bu tarih revert sırasında DB satırını bulmak için kullanılır.
    // Verilmezse bugünün tarihi kullanılır.
    // Transfer için: bu giriş tarihi (yeni şantiyeye giriş).
    tarih?: string;
    // Transfer farklı firmalar arası ise, eski firmadaki ÇIKIŞ tarihi.
    // Verilmezse `tarih` kullanılır (eski davranış).
    cikisTarih?: string;
  }): Promise<boolean> {
    const tarih = payload.tarih ?? yerelBugun();
    const cikisTarih = payload.cikisTarih ?? tarih;

    // SON KAPI — aynı şantiyeye ikinci "işe giriş" talebi buradan GEÇMEZ.
    // Çağıran akışlar bu kontrolü DB'ye yazmadan önce de yapar; buradaki kapı yeni bir
    // akış eklendiğinde kuyruğun sessizce kirlenmemesi içindir. Çıkış ve transfer
    // akışları etkilenmez (transferin hedef şantiyesi kendi akışında denetlenir).
    if (payload.tip === "giris") {
      const cakisan = acikAtamaBul(payload.personel.id, payload.santiyeId);
      if (cakisan && payload.santiyeId) {
        toast.error(
          `${ikinciGirisEngelMesaji(payload.personel.ad_soyad, payload.santiyeId, cakisan)} `
          + `Mail kuyruğuna eklenmedi.`,
          { duration: toastSuresi() },
        );
        return false;
      }
    }

    // Push bildirim — diğer admin'lere/yetkililere "bu işlem yapıldı" bilgisini ver.
    // Tag: "bordro-takibi". Tıklayınca bordro takibi sayfasına götürür.
    try {
      // Async import — sayfada extra bağımlılık yaratmasın
      import("@/lib/bildirim").then(({ bildirimGonder }) => {
        const tipLabel = payload.tip === "giris" ? "🟢 İşe Giriş"
          : payload.tip === "cikis" ? "🔴 İşten Çıkış"
          : "🔄 Şantiye Transferi";
        let govde = payload.personel.ad_soyad;
        if (payload.tip === "transfer" && payload.onceSantiyeAd && payload.santiyeAd) {
          govde += ` · ${payload.onceSantiyeAd} → ${payload.santiyeAd}`;
        } else if (payload.santiyeAd) {
          govde += ` · ${payload.santiyeAd}`;
        } else if (payload.onceSantiyeAd) {
          govde += ` · ${payload.onceSantiyeAd}`;
        }
        bildirimGonder({
          baslik: `${tipLabel} — Bordro Takibi`,
          govde: govde.slice(0, 150),
          url: "/dashboard/bordro-takibi",
          tag: "bordro-takibi",
          santiye_id: payload.santiyeId ?? payload.onceSantiyeId ?? null,
        });
      }).catch(() => { /* sessiz */ });
    } catch { /* sessiz */ }

    const baseFields = {
      personelAd: payload.personel.ad_soyad,
      personelTc: payload.personel.tc_kimlik_no,
      // Görev alanı bordroda gösterilmez/iletilmez — sadece meslek kullanılır
      personelGorev: undefined,
      personelMeslek: payload.personel.meslek ?? undefined,
      personelOgrenim: payload.personel.ogrenim_durumu ?? undefined,
      tarih,
    };

    if (payload.tip === "transfer") {
      const eskiFirmaId = firmaIdFromSantiyeId(payload.onceSantiyeId)
        ?? firmaIdFromSantiyeAd(payload.onceSantiyeAd);
      const yeniFirmaId = firmaIdFromSantiyeId(payload.santiyeId)
        ?? firmaIdFromSantiyeAd(payload.santiyeAd);

      if (eskiFirmaId && yeniFirmaId && eskiFirmaId !== yeniFirmaId) {
        // FARKLI FİRMA → 2 ayrı kayıt (her birinin kendi tarihi)
        // Eski firma muhasebesine ÇIKIŞ maili — çıkış tarihi
        // BUG #2 fix: split transferi linked yapmak için iki tarafa da cikisTarih ekle
        const ok1 = await pendingEkle({
          ...baseFields,
          tarih: cikisTarih,
          cikisTarih,
          tip: "cikis",
          onceSantiyeAd: payload.onceSantiyeAd,
          firmaId: eskiFirmaId,
        });
        // Yeni firma muhasebesine GİRİŞ maili — giriş tarihi (çıkış+1 ya da bugün)
        const ok2 = await pendingEkle({
          ...baseFields,
          tarih, // giriş tarihi
          cikisTarih, // linked eşleştirmesi için
          tip: "giris",
          santiyeAd: payload.santiyeAd,
          firmaId: yeniFirmaId,
        });
        return ok1 && ok2;
      }
      // Aynı firma içi transfer → tek mail (transfer tipi)
      // ÖNEMLİ: cikisTarih, eski atamanın bitis_tarihi'ni saklar (revert için).
      return await pendingEkle({
        ...baseFields,
        tip: "transfer",
        santiyeAd: payload.santiyeAd,
        onceSantiyeAd: payload.onceSantiyeAd,
        firmaId: yeniFirmaId,
        cikisTarih,
      });
    }

    // Giriş veya çıkış (transfer değil)
    let firmaId: string | undefined;
    if (payload.tip === "cikis") {
      firmaId = firmaIdFromSantiyeId(payload.onceSantiyeId)
        ?? firmaIdFromSantiyeAd(payload.onceSantiyeAd);
    } else {
      firmaId = firmaIdFromSantiyeId(payload.santiyeId)
        ?? firmaIdFromSantiyeAd(payload.santiyeAd);
    }
    return await pendingEkle({
      ...baseFields,
      tip: payload.tip,
      santiyeAd: payload.santiyeAd,
      onceSantiyeAd: payload.onceSantiyeAd,
      firmaId,
    });
  }

  // Mail dialogu üzerinden bulk gönderim — firma bazlı gruplandırılır,
  // her firma kendi SMTP'si ile mail atar. SMTP'si eksik firmaların kayıtları gönderilmez.
  async function bulkMailGonder() {
    if (!muhasebeEmail) {
      toast.error("Muhasebe email tanımlı değil. Tanımlamalar > muhasebe_email kategorisinden ekleyin.");
      return;
    }
    if (firmalar.length === 0) {
      toast.error("Firma bulunamadı — SMTP ayarları için firma gerekli.");
      return;
    }
    if (pending.length === 0) {
      toast("Gönderilecek değişiklik yok.", { icon: "ℹ️" });
      return;
    }

    const FALLBACK_KEY = "__fallback__";
    const grup = new Map<string, GonderilecekDegisiklik[]>();
    // Şantiye adından KESİN kimlik. Aynı adı taşıyan birden fazla iş varsa null döner:
    // bildirge kaydı YANLIŞ işe yazılmaktansa boş kalsın (ekran "tahmin" diye gösterir).
    const santiyeIdBul = (ad?: string | null): string | null => {
      if (!ad) return null;
      const esler = santiyeler.filter((s) => s.is_adi === ad);
      return esler.length === 1 ? esler[0].id : null;
    };
    for (const p of pending) {
      // Her satıra varsa kullanıcının yazdığı notu iliştir (mailde kırmızı çıkacak)
      const notu = (satirNotlari[p.id] ?? otomatikPuantajNotu(p)).trim();
      // Personelin ilgili şantiyede teknik mi? (giriş/transfer için hedef şantiye, çıkış için eski şantiye)
      const ilgiliSantiyeAd = p.tip === "cikis" ? p.onceSantiyeAd : p.santiyeAd;
      const ilgiliSantiye = ilgiliSantiyeAd
        ? santiyeler.find((s) => s.is_adi === ilgiliSantiyeAd)
        : undefined;
      const personelKayit = p.personelTc
        ? personeller.find((pp) => pp.tc_kimlik_no === p.personelTc)
        : personeller.find((pp) => pp.ad_soyad === p.personelAd);
      let teknik = false;
      let teknikIsim: string | null = null;
      if (personelKayit && ilgiliSantiye) {
        teknik = !!teknikPersonelMap.get(personelKayit.id)?.has(ilgiliSantiye.id);
        teknikIsim = teknikIsimMap.get(`${personelKayit.id}|${ilgiliSantiye.id}`) ?? null;
      }
      const enriched: GonderilecekDegisiklik = {
        ...p,
        ...(notu ? { not: notu } : {}),
        teknik,
        teknikIsim,
        // Bildirge takibi bu kimliklere yazılır; ekran artık atamalardan TAHMİN ETMEZ.
        santiyeId: santiyeIdBul(p.santiyeAd),
        onceSantiyeId: santiyeIdBul(p.onceSantiyeAd),
      };
      const k = p.firmaId || FALLBACK_KEY;
      if (!grup.has(k)) grup.set(k, []);
      grup.get(k)!.push(enriched);
    }

    setMailGonderiliyor(true);
    try {
      let basari = 0;
      let basarisiz = 0;
      const basariliKeys = new Set<string>();
      const hataMesajlari: string[] = [];
      const eksikSmtpFirmaAdlari: string[] = [];

      for (const [firmaKey, changes] of grup) {
        const kullanilanFirma = firmalar.find((f) => f.id === firmaKey);
        const firmaAdi = kullanilanFirma?.firma_adi ?? "(bilinmeyen firma)";
        // SMTP eksikse SADECE BU FİRMA ATLA — fallback YAPMA (kullanıcı yanlış firmadan mail gitmesin)
        if (!kullanilanFirma || !kullanilanFirma.smtp_host || !kullanilanFirma.smtp_user || !kullanilanFirma.smtp_password) {
          basarisiz += changes.length;
          eksikSmtpFirmaAdlari.push(firmaAdi);
          continue;
        }

        try {
          const res = await fetch("/api/bordro-mail-bulk", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              firmaId: kullanilanFirma.id,
              muhasebeEmail,
              changes,
              ekBilgi: ekMailNotu.trim() || undefined,
              gonderenKullaniciAd: kullanici?.ad_soyad ?? undefined,
            }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Mail gönderilemedi");
          // Mail gitti ama bildirge takibi açılamadıysa sunucu bunu söyler — yutma.
          if (data.takipUyari) toast.error(String(data.takipUyari), { duration: toastSuresi() });
          // Bildirgesi zaten gelmiş bir işlem tekrar gönderildi → takip kaydı açılmadı, söyle.
          if (data.tekrarUyari) toast(String(data.tekrarUyari), { icon: "⚠️", duration: toastSuresi() });
          basari += changes.length;
          for (const c of changes) basariliKeys.add(c.id);
        } catch (err) {
          basarisiz += changes.length;
          hataMesajlari.push(`${firmaAdi}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      if (basari > 0) {
        toast.success(`${basari} değişiklik gönderildi → ${muhasebeEmail}`);
      }
      if (eksikSmtpFirmaAdlari.length > 0) {
        toast.error(
          `Bu firmalar için SMTP ayarları eksik (mail gönderilemedi): ${eksikSmtpFirmaAdlari.join(", ")}. ` +
          `Yönetim > Firmalar sayfasından SMTP Host/User/Password alanlarını doldurun.`,
          { duration: toastSuresi() },
        );
      }
      if (hataMesajlari.length > 0) {
        toast.error(hataMesajlari[0], { duration: toastSuresi() });
      }
      // Sadece BAŞARILI gönderilenleri kuyruktan çıkar (DB + yerel)
      if (basari > 0) {
        const ids = Array.from(basariliKeys).filter((id) => !id.startsWith("temp-"));
        deletePendingMailler(ids).catch(() => { /* sessiz — bir sonraki refresh düzeltir */ });
        setPending((prev) => prev.filter((p) => !basariliKeys.has(p.id)));
        // Gönderilmiş kayıtların satır notlarını sil
        setSatirNotlari((prev) => {
          const next = { ...prev };
          for (const id of basariliKeys) delete next[id];
          return next;
        });
      }
      if (basari > 0 && basarisiz === 0) {
        setEkMailNotu("");
        setMailDialogAcik(false);
      }
    } finally {
      setMailGonderiliyor(false);
    }
  }

  // Pending'ten silmek = DB operasyonunu da geri almak (mail gönderilmediği için).
  async function pendingSil(id: string) {
    const change = pending.find((p) => p.id === id);
    if (!change) return;
    if (!confirm(`Bu işlemi kuyruktan silmek + DB'de geri almak istiyor musunuz?\n\nMail gönderilmediği için işlem tamamen iptal edilir.`)) return;
    try {
      const supabase = (await import("@/lib/supabase/client")).createClient();
      const personelId = personeller.find((p) => p.tc_kimlik_no === change.personelTc || p.ad_soyad === change.personelAd)?.id;
      if (!personelId) {
        toast.error("Personel bulunamadı, sadece kuyruktan silinecek");
        setPending((prev) => prev.filter((p) => p.id !== id));
        return;
      }

      // Tek bir change'i DB'de geri alan helper.
      // BUG #3 fix: transfer için ÖNCE yeni atamayı sil, SONRA eski atamayı aç (constraint riski).
      // BUG #4 fix: Her supabase çağrısının .select() ile sonucunu kontrol et, 0 satır = hata.
      // BUG #1 fix: transfer için eski atamanın bitis_tarihi = c.cikisTarih (yoksa c.tarih).
      async function revertOne(c: PendingChange): Promise<{ ok: boolean; mesaj?: string }> {
        const hatalar: string[] = [];
        if (c.tip === "cikis" && c.onceSantiyeAd) {
          const sant = santiyeler.find((s) => s.is_adi === c.onceSantiyeAd);
          if (sant) {
            const { data, error } = await supabase
              .from("personel_atama_gecmisi")
              .update({ bitis_tarihi: null })
              .eq("personel_id", personelId)
              .eq("santiye_id", sant.id)
              .eq("bitis_tarihi", c.tarih)
              .select();
            if (error) hatalar.push(`Çıkış geri alma DB hatası: ${error.message}`);
            else if (!data || data.length === 0) hatalar.push(`Çıkış kaydı bulunamadı (${c.onceSantiyeAd} · ${c.tarih})`);
          }
        } else if (c.tip === "giris" && c.santiyeAd) {
          const sant = santiyeler.find((s) => s.is_adi === c.santiyeAd);
          if (sant) {
            const { data, error } = await supabase
              .from("personel_atama_gecmisi")
              .delete()
              .eq("personel_id", personelId)
              .eq("santiye_id", sant.id)
              .eq("baslangic_tarihi", c.tarih)
              .is("bitis_tarihi", null)
              .select();
            if (error) hatalar.push(`Giriş geri alma DB hatası: ${error.message}`);
            else if (!data || data.length === 0) hatalar.push(`Giriş kaydı bulunamadı (${c.santiyeAd} · ${c.tarih})`);
          }
        } else if (c.tip === "transfer") {
          // BUG #3 fix: ÖNCE yeni atamayı sil
          if (c.santiyeAd) {
            const sant = santiyeler.find((s) => s.is_adi === c.santiyeAd);
            if (sant) {
              const { data, error } = await supabase
                .from("personel_atama_gecmisi")
                .delete()
                .eq("personel_id", personelId)
                .eq("santiye_id", sant.id)
                .eq("baslangic_tarihi", c.tarih)
                .is("bitis_tarihi", null)
                .select();
              if (error) hatalar.push(`Transfer yeni atama silme hatası: ${error.message}`);
              else if (!data || data.length === 0) hatalar.push(`Transfer yeni atama bulunamadı (${c.santiyeAd} · ${c.tarih})`);
            }
          }
          // SONRA eski atamanın bitis_tarihi'ni null'a çek
          if (c.onceSantiyeAd) {
            const sant = santiyeler.find((s) => s.is_adi === c.onceSantiyeAd);
            if (sant) {
              // BUG #1 fix: eski atama bitis_tarihi = cikisTarih (varsa) yoksa tarih
              const eskiBitis = c.cikisTarih ?? c.tarih;
              const { data, error } = await supabase
                .from("personel_atama_gecmisi")
                .update({ bitis_tarihi: null })
                .eq("personel_id", personelId)
                .eq("santiye_id", sant.id)
                .eq("bitis_tarihi", eskiBitis)
                .select();
              if (error) hatalar.push(`Transfer eski atama açma hatası: ${error.message}`);
              else if (!data || data.length === 0) hatalar.push(`Transfer eski atama bulunamadı (${c.onceSantiyeAd} · ${eskiBitis})`);
            }
          }
        }
        if (hatalar.length > 0) return { ok: false, mesaj: hatalar.join("; ") };
        return { ok: true };
      }

      // BUG #2 fix: Aynı personel + tarih + farklı firma transfer için 2 ayrı pending oluşur
      // (biri "cikis" eski firmada, biri "giris" yeni firmada). Bu ikisi linked sayılır.
      // Eşleştirme: TC + (cikisTarih === otherChange.cikisTarih VEYA tarih === otherChange.tarih)
      const linked = pending.filter((p) =>
        p.id !== id
        && p.personelTc === change.personelTc
        && ((change.tip === "cikis" && p.tip === "giris") || (change.tip === "giris" && p.tip === "cikis"))
        // Aynı tarih EŞLEŞMESİ — split transferde cikisTarih bir tarafta, tarih diğer tarafta
        && (p.tarih === change.tarih
          || p.tarih === change.cikisTarih
          || p.cikisTarih === change.tarih
          || (change.cikisTarih && p.tarih && Math.abs(
            new Date(p.tarih).getTime() - new Date(change.cikisTarih).getTime(),
          ) <= 86400000 * 7)) // ya da 7 gün içinde — split transferlerde giriş tarihi çıkış+1 vs olabilir
      );

      // Önce ana change'i, sonra bağlı kayıtları DB'de geri al
      const sonuclar: { ok: boolean; mesaj?: string }[] = [];
      sonuclar.push(await revertOne(change));
      for (const lk of linked) {
        sonuclar.push(await revertOne(lk));
      }
      const hatalı = sonuclar.filter((s) => !s.ok);
      if (hatalı.length > 0) {
        const detay = hatalı.map((s) => s.mesaj).filter(Boolean).join("\n• ");
        toast.error(`Bazı işlemler geri alınamadı:\n• ${detay}`, { duration: toastSuresi(8000) });
      }

      const idsToRemove = new Set([id, ...linked.map((l) => l.id)]);
      // DB'den de sil (temp olmayanları); paylaşımlı kuyruk → diğer adminler de görür.
      const dbIds = Array.from(idsToRemove).filter((x) => !x.startsWith("temp-"));
      if (dbIds.length > 0) {
        deletePendingMailler(dbIds).catch(() => { /* sessiz */ });
      }
      setPending((prev) => prev.filter((p) => !idsToRemove.has(p.id)));
      toast.success(linked.length > 0
        ? `Transfer geri alındı (${1 + linked.length} bağlı kayıt: hem giriş hem çıkış DB'den silindi)`
        : "İşlem geri alındı, kuyruktan silindi"
      );
      await loadData();
    } catch (err) {
      toast.error(`Geri alma hatası: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Gün düzenle: bir personelin belirli şantiyedeki atamaları + ay sınırlarına çakışan günler
  // Şantiye bazlı bordro tahmini: işçilik takibinde yatan_prim altındaki silik gri rakamla AYNI mantık.
  // sonAy'dan sonraki ayların (manuel + doğal atama gün) × ücret toplamı.
  function bordroToplamForSantiye(santiyeId: string): number {
    const ayYilNum = (s: string): number => {
      if (!s) return 0;
      const mm = s.match(/^(\d{1,2})\.(\d{4})$/);
      if (mm) return parseInt(mm[2]) * 100 + parseInt(mm[1]);
      const iso = s.match(/^(\d{4})-(\d{2})/);
      if (iso) return parseInt(iso[1]) * 100 + parseInt(iso[2]);
      return 0;
    };
    const sonAy = primMap.get(santiyeId)?.sonAy ?? null;
    const sonAyNum = sonAy ? ayYilNum(sonAy) : 0;
    const dahilEdilen = new Set<string>();
    let toplam = 0;
    const personelUcret = (personelId: string, ayStr: string, yil: number): number => {
      const brut = brutUcretForAy(brutUcretGecmisi, personelId, ayStr);
      if (brut > 0) return brut;
      return gunlukUcretler.find((u) => u.yil === yil)?.ucret ?? 0;
    };
    // 1) Manuel girişler — sonAy sonrası (BORDRO KURALI: 30'da tavanla, Şubat tamamla)
    for (const m of manuelGunler) {
      if (m.santiye_id !== santiyeId) continue;
      const mAyNum = ayYilNum(m.ay);
      if (sonAyNum > 0 && mAyNum <= sonAyNum) continue;
      const yil = parseInt(m.ay.split("-")[0], 10);
      const ucret = personelUcret(m.personel_id, m.ay, yil);
      if (ucret > 0) {
        const bordroGun = ayBordroGun(m.gun, m.ay);
        toplam += aylikBrutTutar(brutUcretGecmisi, m.personel_id, m.ay, bordroGun, gunlukUcretler.find((u) => u.yil === yil)?.ucret ?? 0, atamalar, santiyeId);
        dahilEdilen.add(`${m.personel_id}|${m.ay}`);
      }
    }
    // 2) Doğal hesap — sonAy sonrası ve manuel girilmemiş aylar
    const santiyeAtamalari = atamalar.filter((a) => a.santiye_id === santiyeId);
    if (santiyeAtamalari.length === 0) return toplam;
    const bugun = new Date();
    const buYilAy = `${bugun.getFullYear()}-${String(bugun.getMonth() + 1).padStart(2, "0")}`;
    const buYilAyNum = ayYilNum(buYilAy);
    if (buYilAyNum <= sonAyNum) return toplam;
    const baslangic = sonAyNum > 0 ? sonAyNum + 1 : (() => {
      let enErken = Infinity;
      for (const a of santiyeAtamalari) {
        const aNum = ayYilNum(a.baslangic_tarihi.slice(0, 7));
        if (aNum < enErken) enErken = aNum;
      }
      return enErken === Infinity ? buYilAyNum : enErken;
    })();
    let yil = Math.floor(baslangic / 100);
    let ay = baslangic % 100;
    if (ay === 0) { yil -= 1; ay = 12; }
    while (yil * 100 + ay <= buYilAyNum) {
      const ayStr = `${yil}-${String(ay).padStart(2, "0")}`;
      // gunHesaplaAyBazli benzeri: iscilik-takibi/page.tsx'teki gibi tek tek hesap
      // Burada inline yapıyoruz — atama tarih aralığını bu ay ile clamp et.
      const [yLs, mLs] = [yil, ay];
      const ayBaslangic = `${yLs}-${String(mLs).padStart(2, "0")}-01`;
      const sonGun = new Date(yLs, mLs, 0).getDate();
      // Kısmi dönemde ayın GERÇEK gün sayısı kullanılır (31 çeken ayda 31. gün dahil); tam ay/Şubat ayBordroGun ile 30'a tamamlanır.
      const ayBitis = `${yLs}-${String(mLs).padStart(2, "0")}-${String(sonGun).padStart(2, "0")}`;
      const today = yerelBugun();
      const aktifSanal = today >= ayBaslangic && today <= ayBitis ? today : ayBitis;
      // Personel × ay bazında gün topla
      const ayHesap = new Map<string, number>();
      for (const at of santiyeAtamalari) {
        const bH = at.bitis_tarihi ?? aktifSanal;
        if (at.baslangic_tarihi > ayBitis) continue;
        if (bH < ayBaslangic) continue;
        const cb = at.baslangic_tarihi > ayBaslangic ? at.baslangic_tarihi : ayBaslangic;
        const cbt = bH < ayBitis ? bH : ayBitis;
        const ta = new Date(cb + "T00:00:00").getTime();
        const tb = new Date(cbt + "T00:00:00").getTime();
        const gun = Math.max(0, Math.round((tb - ta) / 86400000) + 1);
        ayHesap.set(at.personel_id, (ayHesap.get(at.personel_id) ?? 0) + gun);
      }
      for (const [pId, gun] of ayHesap) {
        if (gun <= 0) continue;
        if (dahilEdilen.has(`${pId}|${ayStr}`)) continue;
        const ucret = personelUcret(pId, ayStr, yil);
        if (ucret > 0) {
          // BORDRO KURALI: Ay 31 çekse bile gün sayısı 30'da tavanlanır,
          // Şubat'ta tam ay çalışıldıysa 30'a tamamlanır.
          const bordroGun = ayBordroGun(gun, ayStr);
          toplam += aylikBrutTutar(brutUcretGecmisi, pId, ayStr, bordroGun, gunlukUcretler.find((u) => u.yil === yil)?.ucret ?? 0, atamalar, santiyeId);
        }
      }
      ay += 1;
      if (ay > 12) { ay = 1; yil += 1; }
    }
    return toplam;
  }

  // sonlandir=false → toplu kaydetten çağrılıyor: dialog kapatma + loadData'yı toplu kaydet yapar.
  async function gunEditAtamaUpdate(atamaId: string, baslangic: string, bitis: string | null, sonlandir = true) {
    if (!yDuzenle) { toast.error("Düzenleme yetkiniz yok."); return; }
    if (bitis && bitis < baslangic) {
      toast.error("İşten çıkış tarihi, işe başlama tarihinden önce olamaz.");
      return;
    }
    // Yönetici hariç: bugünden GERIYE_DONUK_GUN gün geri, gelecek tarih yok
    if (!isYonetici) {
      const today = new Date(); today.setHours(0, 0, 0, 0);
      const todayStr = tarihStr(today);
      const minDate = new Date(today); minDate.setDate(minDate.getDate() - GERIYE_DONUK_GUN);
      const minDateStr = tarihStr(minDate);
      if (baslangic > todayStr || (bitis && bitis > todayStr)) {
        toast.error("Gelecek tarih girilemez.");
        return;
      }
      if (baslangic < minDateStr || (bitis && bitis < minDateStr)) {
        toast.error(`En fazla ${GERIYE_DONUK_GUN} gün geriye tarih girilebilir. Daha eski tarihler için yöneticinize başvurun.`);
        return;
      }
    }
    try {
      // Mail kuyruğu mantığı için ESKİ haline bak
      const eskiAtama = atamalar.find((a) => a.id === atamaId);
      const personel = eskiAtama ? personeller.find((p) => p.id === eskiAtama.personel_id) : undefined;
      const santiyeAd = eskiAtama ? santiyeler.find((s) => s.id === eskiAtama.santiye_id)?.is_adi : undefined;

      // Kapalı atama yeniden AÇILIYOR → bu bir "işe giriş"tir. Kişi aynı şantiyede
      // başka bir açık atamayla hâlen sigortalıysa ikinci giriş yapılamaz.
      if (eskiAtama && personel && eskiAtama.bitis_tarihi && !bitis) {
        const cakisan = acikAtamaBul(eskiAtama.personel_id, eskiAtama.santiye_id, atamaId);
        if (cakisan) {
          toast.error(ikinciGirisEngelMesaji(personel.ad_soyad, eskiAtama.santiye_id, cakisan), {
            duration: toastSuresi(),
          });
          return;
        }
      }

      await updateAtama(atamaId, { baslangic_tarihi: baslangic, bitis_tarihi: bitis });

      // Mail kuyruğuna ekle (önceki durum → yeni durum).
      // ÖNEMLİ: kuyruğa DB'ye yazılan ASIL tarihi (revert sırasında satırı bulmak için) iletiyoruz.
      if (eskiAtama && personel) {
        const eskiAcik = !eskiAtama.bitis_tarihi;
        const yeniAcik = !bitis;
        if (eskiAcik && !yeniAcik && bitis) {
          // Açık atama kapatıldı → işten çıkış maili (revert: bitis_tarihi = bitis)
          await kuyrugaEkle({ tip: "cikis", personel, onceSantiyeAd: santiyeAd, onceSantiyeId: eskiAtama.santiye_id, tarih: bitis });
          toast.success(`Atama güncellendi · ${personel.ad_soyad} işten çıkış maili kuyruğa eklendi`);
        } else if (!eskiAcik && yeniAcik) {
          // Kapalı atama yeniden açıldı → işe geri giriş maili (revert: baslangic_tarihi = baslangic)
          await kuyrugaEkle({ tip: "giris", personel, santiyeAd, santiyeId: eskiAtama.santiye_id, tarih: baslangic });
          toast.success(`Atama güncellendi · ${personel.ad_soyad} işe giriş maili kuyruğa eklendi`);
        } else {
          toast.success("Atama güncellendi");
        }
      } else {
        toast.success("Atama güncellendi");
      }
      if (sonlandir) {
        setGunEdit(null); // Kaydet sonrası pencereyi kapat
        await loadData();
      }
    } catch (err) {
      toast.error(`Hata: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  async function gunEditAtamaSil(atamaId: string) {
    if (!ySil) { toast.error("Silme yetkiniz yok."); return; }
    if (!confirm("Bu atamayı silmek istediğinize emin misiniz?")) return;
    try {
      await deleteAtama(atamaId);
      toast.success("Atama silindi");
      setGunEdit(null); // Sil sonrası pencereyi kapat
      await loadData();
    } catch (err) {
      toast.error(`Hata: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  async function gunEditAtamaEkle(personelId: string, santiyeId: string, baslangic: string, bitis: string | null) {
    if (!yEkle) { toast.error("Ekleme yetkiniz yok."); return; }
    if (bitis && bitis < baslangic) {
      toast.error("İşten çıkış tarihi, işe başlama tarihinden önce olamaz.");
      return;
    }
    // Yönetici hariç: bugünden GERIYE_DONUK_GUN gün geri, gelecek tarih yok
    if (!isYonetici) {
      const today = new Date(); today.setHours(0, 0, 0, 0);
      const todayStr = tarihStr(today);
      const minDate = new Date(today); minDate.setDate(minDate.getDate() - GERIYE_DONUK_GUN);
      const minDateStr = tarihStr(minDate);
      if (baslangic > todayStr || (bitis && bitis > todayStr)) {
        toast.error("Gelecek tarih girilemez.");
        return;
      }
      if (baslangic < minDateStr || (bitis && bitis < minDateStr)) {
        toast.error(`En fazla ${GERIYE_DONUK_GUN} gün geriye tarih girilebilir. Daha eski tarihler için yöneticinize başvurun.`);
        return;
      }
    }
    // Açık atama (bitişi boş) = işe giriş. Kişi bu şantiyede hâlen sigortalıysa
    // ikinci bir giriş satırı açılamaz — kuyruğa da mail eklenmez.
    if (!bitis) {
      const cakisan = acikAtamaBul(personelId, santiyeId);
      if (cakisan) {
        const personelAd = personeller.find((p) => p.id === personelId)?.ad_soyad ?? "Personel";
        toast.error(ikinciGirisEngelMesaji(personelAd, santiyeId, cakisan), { duration: toastSuresi() });
        return;
      }
    }
    try {
      await insertAtama(personelId, santiyeId, baslangic, bitis);

      // Mail kuyruğu: yeni atama açık (bitis_tarihi yok) ise giriş maili gönder.
      // Kapalı atama (bitis dolu) eklendiyse bu geçmiş bir kayıt — mail gönderme.
      const personel = personeller.find((p) => p.id === personelId);
      const santiyeAd = santiyeler.find((s) => s.id === santiyeId)?.is_adi;
      if (personel && !bitis) {
        // Revert için DB'ye yazılan ASIL baslangic_tarihi tarihini ilet
        await kuyrugaEkle({ tip: "giris", personel, santiyeAd, santiyeId, tarih: baslangic });
        toast.success(`Atama eklendi · ${personel.ad_soyad} işe giriş maili kuyruğa eklendi`);
      } else {
        toast.success("Atama eklendi");
      }
      setGunEdit(null); // Ekle sonrası pencereyi kapat
      await loadData();
    } catch (err) {
      toast.error(`Hata: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Manuel gün sayısı kaydı (override).
  //  - Atamanın çıkış tarihi DEĞİŞTİRİLMEZ (bitis_tarihi=null kalır, personel halen aktif).
  //  - Sadece o ay × o şantiye için "manuel_gun" tablosuna override yazılır.
  //  - Atama henüz yoksa açık bir atama (bitis_tarihi=null) oluşturulur.
  //  - 0 girilirse override silinir → doğal hesaplamaya döner.
  // sonlandir=false → toplu kaydetten çağrılıyor: dialog kapatma + loadData'yı toplu kaydet yapar.
  // N = null → manuel gün kaydını SİL (doğal hesaba dön). N = 0 → GERÇEK bir değer olarak kaydedilir
  // (girişi yapılmış ama hiç çalışmamış personel "0 gün" olarak muhasebeye gitsin).
  async function kaydetManuelGun(personelId: string, santiyeId: string, ayStr: string, N: number | null, sonlandir = true) {
    if (!yDuzenle && !yEkle) { toast.error("Yetkiniz yok."); return; }
    const [yil, ay] = ayStr.split("-").map(Number);
    const ayBas = `${yil}-${String(ay).padStart(2, "0")}-01`;
    const sonGun = new Date(yil, ay, 0).getDate();
    const ayBit = `${yil}-${String(ay).padStart(2, "0")}-${String(sonGun).padStart(2, "0")}`;
    const today = yerelBugun();
    const aktifSanal = today >= ayBas && today <= ayBit ? today : ayBit;

    const liste = atamalar.filter((a) => {
      if (a.personel_id !== personelId || a.santiye_id !== santiyeId) return false;
      const bH = a.bitis_tarihi ?? aktifSanal;
      if (a.baslangic_tarihi > ayBit) return false;
      if (bH < ayBas) return false;
      return true;
    });

    try {
      if (liste.length === 0 && N != null && N > 0) {
        // Atama yoksa: AÇIK atama oluştur (bitis_tarihi=null) — kullanıcı çıkış tarihi atmadıkça kapatılmaz
        await insertAtama(personelId, santiyeId, ayBas, null);
      }
      if (N == null) {
        // Kutu boşaltıldı → override sil, doğal hesaplamaya dön
        await deleteManuelGun(personelId, santiyeId, ayStr).catch(() => {});
        toast.success("Manuel gün kaydı kaldırıldı (doğal hesaba dönüldü)");
      } else {
        // Override yaz/güncelle (0 DAHİL) — atama tarihleri DOKUNULMAZ
        await setManuelGun(personelId, santiyeId, ayStr, N);
        toast.success(
          N === 0
            ? "Gün sayısı 0 olarak kaydedildi — bu ay sigortalı gün bildirilmeyecek (atama açık kaldı)"
            : `Gün sayısı ${N} olarak kaydedildi (atama açık kaldı)`,
        );
      }

      // SGK 30 gün uyarısı — bildirim amaçlı (kayıt iptal edilmez). Silmede (N=null) uyarı yok.
      if (N == null) {
        /* kayıt silindi — gün uyarısı anlamsız */
      } else if (N > 30) {
        toast(
          `⚠️ Bu şantiyede ${N} gün girdiniz. SGK'da bir ay için en fazla 30 gün sayılır.`,
          { icon: "⚠️", duration: toastSuresi(), style: { background: "#FEF3C7", color: "#92400E", border: "1px solid #FCD34D" } },
        );
      } else {
        // Birden fazla şantiyede çalışıyorsa toplamı kontrol et
        const personel = personeller.find((p) => p.id === personelId);
        const personelAd = personel?.ad_soyad ?? "Personel";
        const mevcutGunMap = gunMap.get(personelId);
        if (mevcutGunMap) {
          // Bu şantiye dışındaki şantiyelerin gün toplamı + yeni N
          let digerToplam = 0;
          for (const [sId, gun] of mevcutGunMap) {
            if (sId !== santiyeId) digerToplam += gun;
          }
          const yeniToplam = N + digerToplam;
          if (yeniToplam > 30) {
            toast(
              `⚠️ ${personelAd} için ${ayLabel(ayStr)} toplamı ${yeniToplam} gün — SGK 30 günü aşıyor (bu şantiye: ${N}, diğerleri: ${digerToplam})`,
              { icon: "⚠️", duration: toastSuresi(), style: { background: "#FEF3C7", color: "#92400E", border: "1px solid #FCD34D" } },
            );
          }
        }
      }

      if (sonlandir) {
        setGunEdit(null); // Pencereyi kapat
        await loadData();
      }
    } catch (err) {
      toast.error(`Hata: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Bilgi notunu kaydet/sil — gün düzenle dialogunun toplu kaydetinden çağrılır.
  async function kaydetBilgiNotu(personelId: string, santiyeId: string, yeniNot: string, sonlandir = true) {
    if (!yDuzenle && !yEkle) { toast.error("Yetkiniz yok."); return; }
    try {
      if (yeniNot.trim()) {
        await setBilgiNotu(personelId, santiyeId, yeniNot);
        toast.success("Not kaydedildi");
      } else {
        await deleteBilgiNotu(personelId, santiyeId);
        toast.success("Not silindi");
      }
      if (sonlandir) { setGunEdit(null); await loadData(); }
    } catch (err) {
      toast.error(`Hata: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Gün düzenle dialogunun TEK "Kaydet"i: bölümlerde biriken tüm değişiklikleri sırayla kaydeder
  // (atama tarihleri → manuel gün → bilgi notu), sonra dialogu kapatıp veriyi BİR kez tazeler.
  async function gunEditToptanKaydet() {
    if (!gunEdit) return;
    const b = gunEditBekleyen;
    const atamaList = [...b.atamalar.entries()];
    if (b.manuelGun === undefined && atamaList.length === 0 && b.not === undefined) return;
    setGunEditKaydediyor(true);
    try {
      for (const [id, v] of atamaList) {
        await gunEditAtamaUpdate(id, v.bas, v.bit, false);
      }
      if (b.manuelGun !== undefined) {
        await kaydetManuelGun(gunEdit.personel.id, gunEdit.santiyeId, seciliAy, b.manuelGun.deger, false);
      }
      if (b.not !== undefined) {
        await kaydetBilgiNotu(gunEdit.personel.id, gunEdit.santiyeId, b.not, false);
      }
      setGunEdit(null);
      await loadData();
    } finally {
      setGunEditKaydediyor(false);
    }
  }

  // Toplu personel ekle: dialog'dan seçili personelleri belirtilen şantiyeye atama açar
  async function topluPersonelEkle() {
    if (!yEkle) { toast.error("Ekleme yetkiniz yok."); return; }
    if (!topluEkleSantiyeId || topluSecilenler.size === 0) return;
    const santiye = santiyeler.find((s) => s.id === topluEkleSantiyeId);
    const santiyeAd = santiye?.is_adi;

    // Admin olmayan kullanıcılar için: Yeni iş kuralı
    //  - Şantiye boşsa (henüz atama yok) → işyeri teslim tarihi olmalı
    //  - İşyeri teslim tarihi boşsa → giriş engelli
    //  - Henüz dolmamışsa: max teknik_personel_sayisi kadar personel ekleyebilir; tarih=isyeri_teslim_tarihi
    const buGun = yerelBugun();
    let kullanilanTarih = isYonetici && topluTarih ? topluTarih : buGun;

    // Teknik personel kotası dolmadıysa "Bu kişi(ler) teknik personel mi?" sor.
    // Teknik personel sayımı: bu şantiyenin işyeri_teslim_tarihi'nde başlayan açık atamalar.
    // teknikSayisi: bu batch'te kaç kişiyi teknik personel olarak işaretleyeceğiz (split için)
    let teknikIlkN = 0; // 0 = hiçbiri teknik (hayır), N = ilk N kişi teknik
    let teknikTeslim: string | null = null;
    if (santiye) {
      const teknikPersonelSayisi = santiye.teknik_personel_sayisi ?? 0;
      const teslim = santiye.isyeri_teslim_tarihi ?? null;
      // YENİ: Mevcut teknik personel sayısı personel_teknik tablosundan (aktif atamalı) gelir.
      // Eski (atama.baslangic === teslim) heuristic'i fallback olarak teknikPersonelMap içinde uygulanmış durumda.
      const mevcutTeknikSayisi = aktifTeknikSayisiMap.get(topluEkleSantiyeId) ?? 0;
      const kalanSlot = Math.max(0, teknikPersonelSayisi - mevcutTeknikSayisi);

      if (teknikPersonelSayisi > 0 && kalanSlot > 0) {
        if (!teslim) {
          // Tıklanabilir custom toast — tıklayınca şantiye düzenleme sayfasını açar
          const santiyeId = santiye.id;
          const duzenleUrl = `/dashboard/yonetim/santiyeler/${santiyeId}/duzenle`;
          toast.custom(
            (tt) => (
              <div
                role="button"
                tabIndex={0}
                onClick={() => {
                  window.open(duzenleUrl, "_blank", "noopener,noreferrer");
                  toast.dismiss(tt.id);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    window.open(duzenleUrl, "_blank", "noopener,noreferrer");
                    toast.dismiss(tt.id);
                  }
                }}
                className={`${tt.visible ? "animate-in slide-in-from-top-4" : "animate-out slide-out-to-top-4"} cursor-pointer bg-red-500 text-white shadow-2xl rounded-lg px-4 py-3 max-w-md flex items-start gap-2.5 hover:bg-red-600 transition-colors`}
              >
                <span className="text-xl flex-shrink-0">⚠️</span>
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-sm">İşyeri teslim tarihi belirtilmemiş</div>
                  <div className="text-xs mt-1 leading-relaxed">
                    <strong>{santiyeAd}</strong> işine teknik personel girişi yapılamıyor.
                  </div>
                  <div className="text-[11px] mt-1.5 underline font-semibold">
                    👉 Tıkla: Şantiye düzenleme ekranını yeni sekmede aç
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); toast.dismiss(tt.id); }}
                  className="text-white/70 hover:text-white text-lg leading-none flex-shrink-0"
                  aria-label="Kapat"
                >×</button>
              </div>
            ),
            { duration: toastSuresi() },
          );
          return;
        }
        // Seçim sırasına göre kişi adlarını çıkar — split sırasında ilk N teknik olur
        const kisiAdlari: string[] = [];
        for (const pid of topluSecilenler) {
          const p = personeller.find((x) => x.id === pid);
          if (p) kisiAdlari.push(p.ad_soyad);
        }
        const cevap = await new Promise<"evet" | "hayir" | "iptal">((resolve) => {
          setTeknikSorusu({
            santiyeAd: santiyeAd ?? "",
            teslimTarihi: teslim,
            teknikSayisi: teknikPersonelSayisi,
            kalanSlot,
            eklenecekKisiSayisi: topluSecilenler.size,
            kisiAdlari,
            resolve,
          });
        });
        setTeknikSorusu(null);
        if (cevap === "iptal") return;
        if (cevap === "evet") {
          // Evet: ilk min(kalanSlot, secilenSayisi) kişi teknik personel olur
          teknikIlkN = Math.min(kalanSlot, topluSecilenler.size);
          teknikTeslim = teslim;
          // kalan kişiler default tarih (admin: topluTarih veya bugün; non-admin: bugün) ile eklenir
        }
        // "hayir" → teknikIlkN = 0 → herkes default tarih
      }
    }

    // Admin olmayan kullanıcı için tarih kısıtlaması (eski 9-gün kuralı korunuyor)
    // ÖNEMLİ: Tüm tarihler UTC ISO slice ile karşılaştırılır (timezone tutarsızlığını önle).
    if (!isYonetici && santiye) {
      const todayStr = buGun; // UTC ile aynı kaynak
      const minDate = new Date();
      minDate.setUTCDate(minDate.getUTCDate() - GERIYE_DONUK_GUN);
      const minDateStr = tarihStr(minDate);
      // Teknik personel cevabı evet'se kullanilanTarih = teslim tarihi olabilir; bu istisna kabul.
      // Aksi tarihler GERIYE_DONUK_GUN gün-bugün aralığında olmalı.
      if (kullanilanTarih !== santiye.isyeri_teslim_tarihi) {
        if (kullanilanTarih > todayStr) {
          toast.error("Gelecek tarih girilemez.");
          return;
        }
        if (kullanilanTarih < minDateStr) {
          toast.error(`En fazla ${GERIYE_DONUK_GUN} gün geriye tarih girilebilir.`);
          return;
        }
      }
    }

    setTopluEkleniyor(true);
    try {
      let basari = 0;
      let teknikSayilan = 0;
      let normalSayilan = 0;
      let atlandi = 0;
      const atlananAdlar: string[] = [];
      // "Evet" cevabında teknik kişilere şantiyenin BOŞTAKİ rollerinden SIRAYLA rol atanır
      // (personel_teknik'e isimli kayıt). Rol listesi tanımsızsa null → yalnız bayrak (eski model).
      const bosRoller = teknikIlkN > 0 ? bosTeknikRolKeyleri(topluEkleSantiyeId) : [];
      let idx = 0;
      for (const personelId of topluSecilenler) {
        try {
          const personel = personeller.find((p) => p.id === personelId);
          if (!personel) { idx++; continue; }
          // BUG #7 fix: bu personelin BU şantiyede zaten aktif ataması var mı kontrol et
          const ayniSantiyedeAktif = atamalar.some(
            (a) => a.personel_id === personelId && a.santiye_id === topluEkleSantiyeId && !a.bitis_tarihi,
          );
          if (ayniSantiyedeAktif) {
            atlandi++;
            atlananAdlar.push(personel.ad_soyad);
            idx++;
            continue;
          }
          // Split: ilk teknikIlkN kişi teknik personel (teslim tarihi), kalan default tarih
          const buKisininTarihi = (idx < teknikIlkN && teknikTeslim) ? teknikTeslim : kullanilanTarih;
          const buKisininTeknikMi = idx < teknikIlkN;
          await insertAtama(personelId, topluEkleSantiyeId, buKisininTarihi, null, buKisininTeknikMi);
          // TEKNİK ROL ATAMASI — "Evet" onayı verilen kişi personel_teknik'e İSİMLİ yazılır;
          // rozet/PDF teknik sayımı isimli kayıt istediği için bu olmadan kişi teknik GÖRÜNMÜYORDU.
          if (buKisininTeknikMi) {
            const rol = bosRoller.shift() ?? null;
            try {
              await setPersonelTeknikSantiye(personelId, topluEkleSantiyeId, true, rol);
            } catch (tknErr) {
              console.warn("Teknik rol ataması başarısız:", tknErr);
            }
          }
          await kuyrugaEkle({ tip: "giris", personel, santiyeAd, santiyeId: topluEkleSantiyeId, tarih: buKisininTarihi });
          basari++;
          if (idx < teknikIlkN) teknikSayilan++; else normalSayilan++;
        } catch (e) {
          console.error("Toplu ekleme hatası:", e);
        }
        idx++;
      }
      if (atlandi > 0) {
        toast(
          `${atlandi} kişi zaten bu şantiyede aktif olduğu için atlandı: ${atlananAdlar.slice(0, 3).join(", ")}${atlananAdlar.length > 3 ? "..." : ""}`,
          { icon: "ℹ️", duration: toastSuresi() },
        );
      }
      // Toast'da bölme bilgisini ver
      if (teknikSayilan > 0 && normalSayilan > 0) {
        toast.success(
          `${basari}/${topluSecilenler.size} personel eklendi (${teknikSayilan} teknik · ${normalSayilan} bugün)`,
          { duration: toastSuresi() },
        );
      } else if (teknikSayilan > 0) {
        toast.success(`${basari}/${topluSecilenler.size} teknik personel eklendi (teslim tarihi)`);
      } else {
        toast.success(`${basari}/${topluSecilenler.size} personel eklendi`);
      }
      setTopluEkleSantiyeId(null);
      setTopluSecilenler(new Set());
      setTopluArama("");
      await loadData();
    } finally {
      setTopluEkleniyor(false);
    }
  }

  // Bordro gün hesabı kuralı:
  // - 31 günü aşan değer → 30'a tavanla
  // - Şubat (28/29 gün) için TAM AY çalışıldıysa → 30'a tamamla (SGK kuralı)
  // - Kısmi (örn: 25 gün) → olduğu gibi kal
  function ayBordroGun(gunSayisi: number, ayStr: string): number {
    if (gunSayisi <= 0) return 0;
    // Önce 30'da tavanla
    const tavanli = Math.min(gunSayisi, 30);
    // Şubat tam ay tamamlama
    const [yil, ay] = ayStr.split("-").map(Number);
    if (ay === 2) {
      const subatGunSayisi = new Date(yil, ay, 0).getDate(); // 28 veya 29
      if (gunSayisi >= subatGunSayisi) return 30; // tam Şubat → 30 olarak hesap
    }
    return tavanli;
  }

  // Firma-Şantiye-Personel hiyerarşisinde export verisi.
  // İşe başlama = atama.baslangic_tarihi
  // İşten çıkış = atama.bitis_tarihi veya "Halen"
  // Gün = seçili ay içindeki gün sayısı
  // Export "İşe Başlama" tarihi için ortak kural: personelin (opsiyonel: belirli
  // şantiyede) seçili ay ile ÇAKIŞAN atamaları arasından EN SON AKTİF olanının
  // başlangıç tarihi. Aktif (çıkış tarihi yok) atama varsa onların en geç başlayanı;
  // hepsi kapalıysa en geç başlayan atamanın başlangıcı. Çakışan atama yoksa null.
  // (Eski davranış EN ESKİ tarihi gösteriyordu — bir şantiyeye eskiden başlayıp
  //  ayrılan ve yakın tarihte tekrar girenlerde yanlış/eski tarih çıkıyordu.)
  const enSonAktifBaslangic = useCallback((personelId: string, santiyeId?: string): string | null => {
    const [yil, ay] = seciliAy.split("-").map(Number);
    const ayBas = `${yil}-${String(ay).padStart(2, "0")}-01`;
    const sonGun = new Date(yil, ay, 0).getDate();
    const ayBit = `${yil}-${String(ay).padStart(2, "0")}-${String(sonGun).padStart(2, "0")}`;
    const today = yerelBugun();
    const aktifSanalBitis = today >= ayBas && today <= ayBit ? today : ayBit;
    const list = atamalar.filter((a) => {
      if (a.personel_id !== personelId) return false;
      if (santiyeId != null && a.santiye_id !== santiyeId) return false;
      const bitisHam = a.bitis_tarihi ?? aktifSanalBitis;
      if (a.baslangic_tarihi > ayBit) return false;
      if (bitisHam < ayBas) return false;
      return true;
    });
    if (list.length === 0) return null;
    const aktifler = list.filter((a) => a.bitis_tarihi == null);
    const havuz = aktifler.length > 0 ? aktifler : list;
    return havuz.reduce((en, a) => (a.baslangic_tarihi > en.baslangic_tarihi ? a : en)).baslangic_tarihi;
  }, [atamalar, seciliAy]);

  function exportSantiyeBazli() {
    type Row = {
      firmaId: string; firmaAd: string;
      santiyeId: string; santiyeAd: string;
      adSoyad: string; tc: string; gorev: string;
      iseBaslama: string; isenCikis: string;
      gun: number;
      not: string;
      // Teknik personel mi? Export sırasında ad yanına "(Teknik Personel)" eklenir.
      isTeknik?: boolean;
      // Atanmış teknik rolü ismi (örn. "Şantiye Şefi") — Gün ile Not arasında ayrı sütun
      teknikIsim?: string | null;
      // Şantiyenin "çalışılmayan dönem"i seçili ayla çakışıyorsa true → gri+italik gösterilir.
      calisilmayan?: boolean;
    };
    const rows: Row[] = [];
    const [yil, ay] = seciliAy.split("-").map(Number);
    const ayBas = `${yil}-${String(ay).padStart(2, "0")}-01`;
    const sonGun = new Date(yil, ay, 0).getDate();
    // Kısmi dönemde ayın GERÇEK gün sayısı kullanılır (31 çeken ayda 31. gün dahil); tam ay/Şubat ayBordroGun ile 30'a tamamlanır.
    const ayBit = `${yil}-${String(ay).padStart(2, "0")}-${String(sonGun).padStart(2, "0")}`;
    const today = yerelBugun();
    // Aktif atama (bitis_tarihi=null) için sanal bitiş: ay sınırı veya bugün
    const aktifSanalBitis = today >= ayBas && today <= ayBit ? today : ayBit;
    const fmt = (d: string) => {
      const dt = new Date(d + "T00:00:00");
      return isNaN(dt.getTime()) ? d : dt.toLocaleDateString("tr-TR");
    };
    const gFark = (a: string, b: string) => {
      const ta = new Date(a + "T00:00:00").getTime();
      const tb = new Date(b + "T00:00:00").getTime();
      return Math.max(0, Math.round((tb - ta) / 86400000) + 1);
    };

    const filtrelenmisIds = new Set(filtreli.map((p) => p.id));
    // EXPORT KAPSAMI — ekrandaki listeden (filtreliSantiyeler) DEĞİL, yetkili işlerin
    // tamamından kurulur. Tek fark sekme ayrımıdır (devam eden / tamamlanmış).
    //
    // GİZLİ İŞLER DE GİRER: "Gizle" karttan ekranı sadeleştirmek içindir, bordroyu kapatmak
    // için değil. Gizli işte o ay sigortalı personel varsa giriş/çıkışı muhasebeye
    // bildirilmek ZORUNDA — eskiden iş gizlendiği anda Excel/PDF ve bordro mailinden de
    // düşüyordu, kimse fark etmeden eksik bordro gidiyordu.
    // Boş işler kendiliğinden dışarda kalır: satırlar ATAMALARDAN türetilir, o ay
    // ataması olmayan iş hiç satır üretmez ve başlığı da çıkmaz.
    const kapsamTumu = filtreliSantiyelerHelper(santiyeler, kullanici);
    const santiyeIds = new Set(
      kapsamTumu
        .filter((s) => (gosterilecekDurum === "aktif" ? !santiyeTamamlandiMi(s) : santiyeTamamlandiMi(s)))
        .map((s) => s.id),
    );
    // EK: Geçici kabulü yapılmış işlerde YATMASI GEREKEN TUTAR varsa onları da
    // export'a dahil et (sigortalı personel ödeme yapılacak şantiyeler).
    // Sadece "aktif" Bordro sekmesinde geçerli — "Geçici Kabulü Yapılmış" tabında
    // tüm pasif şantiyeler zaten görünür.
    if (gosterilecekDurum === "aktif") {
      const yetkili = filtreliSantiyelerHelper(santiyeler, kullanici);
      for (const s of yetkili) {
        if (santiyeIds.has(s.id)) continue;
        if (!s.gecici_kabul_tarihi || s.gecici_kabul_tarihi.trim().length === 0) continue;
        const prim = primMap.get(s.id);
        if (prim && prim.yatmasiGereken > 0) {
          santiyeIds.add(s.id);
        }
      }
    }

    // Önce ham satırları topla
    const ham: (Row & { _bas: string; _bit: string | null; _pid: string })[] = [];
    for (const a of atamalar) {
      if (!filtrelenmisIds.has(a.personel_id)) continue;
      if (!santiyeIds.has(a.santiye_id)) continue;
      const bitisHam = a.bitis_tarihi ?? aktifSanalBitis;
      if (a.baslangic_tarihi > ayBit) continue;
      if (bitisHam < ayBas) continue;
      const personel = personeller.find((p) => p.id === a.personel_id);
      // Sant aramada filtreliSantiyeler kapsamı dışındaki (geçici kabul yapılmış
      // ama yatması gereken > 0) şantiyeleri de bulmalıyız → tüm santiyeler'e bak
      const sant = santiyeler.find((s) => s.id === a.santiye_id);
      if (!personel || !sant) continue;
      const firma = sant.yuklenici_firma_id ? firmalar.find((f) => f.id === sant.yuklenici_firma_id) : null;
      const clampBas = a.baslangic_tarihi > ayBas ? a.baslangic_tarihi : ayBas;
      const clampBit = bitisHam < ayBit ? bitisHam : ayBit;
      // Teknik personel mi? Export sırasında ad yanına "(Teknik Personel)" eklenir.
      // SADECE teknik_isim (rol) atanmış kayıtlar teknik sayılır — eski "is_teknik=true
      // ama rol seçilmemiş" kayıtlardaki kafa karışıklığını önlemek için.
      const teknikIsim = teknikIsimMap.get(`${personel.id}|${sant.id}`) ?? null;
      const isTeknik = !!teknikIsim;
      // "Teknik Personel" filtresi açıkken, personel BU şantiyede teknik değilse satırı atla.
      // (Personel başka bir şantiyede teknik olabilir ama burada normal personel — listede gözükmemeli.)
      // Screen tarafında kanbanMap'te aynı kısıtlama uygulanıyor; export burada eşleşir.
      if (tipFiltre === "teknik" && !isTeknik) continue;
      ham.push({
        firmaId: firma?.id ?? "",
        firmaAd: firma?.firma_adi ?? "(Firma atanmamış)",
        santiyeId: sant.id,
        santiyeAd: sant.is_adi,
        calisilmayan: calisilmayanBasladiMi(sant.calisilmayan_bas, sant.calisilmayan_bit, seciliAy),
        adSoyad: personel.ad_soyad,
        isTeknik,
        teknikIsim,
        tc: personel.tc_kimlik_no ?? "",
        gorev: personel.meslek ?? "",
        iseBaslama: fmt(a.baslangic_tarihi),
        isenCikis: a.bitis_tarihi ? fmt(a.bitis_tarihi) : "Halen",
        gun: gFark(clampBas, clampBit),
        not: "",
        _bas: a.baslangic_tarihi,
        _bit: a.bitis_tarihi,
        _pid: a.personel_id,
      });
    }

    // (personel × şantiye) bazlı topla — aynı personel aynı şantiyede ay içinde
    // 2+ atama almışsa → tek satıra indirgenip günler toplanır.
    const gruplar = new Map<string, typeof ham>();
    for (const r of ham) {
      const key = `${r.tc || r.adSoyad}:${r.santiyeId}`;
      if (!gruplar.has(key)) gruplar.set(key, []);
      gruplar.get(key)!.push(r);
    }
    for (const [, list] of gruplar) {
      list.sort((a, b) => a._bas.localeCompare(b._bas));
      const ilk = list[0];
      const sonAtama = [...list].sort((a, b) => (a._bit ?? "9999").localeCompare(b._bit ?? "9999")).pop()!;
      const isenCikis = list.some((x) => x._bit == null) ? "Halen" : (sonAtama._bit ? fmt(sonAtama._bit) : "Halen");
      const toplamGun = list.reduce((s, x) => s + x.gun, 0);
      rows.push({
        firmaId: ilk.firmaId,
        firmaAd: ilk.firmaAd,
        santiyeId: ilk.santiyeId,
        santiyeAd: ilk.santiyeAd,
        calisilmayan: ilk.calisilmayan,
        adSoyad: ilk.adSoyad,
        tc: ilk.tc,
        gorev: ilk.gorev,
        // İşe başlama: bu şantiyedeki EN SON AKTİF atamanın başlangıcı (en eski değil).
        iseBaslama: fmt(enSonAktifBaslangic(ilk._pid, ilk.santiyeId) ?? ilk._bas),
        isenCikis,
        // BORDRO KURALI:
        // - Ay 31 çekse bile gün sayısı 30'da tavanlanır.
        // - Şubat (28/29 gün) için, personel TAM AY çalıştıysa → 30'a tamamlanır.
        //   (SGK Şubat'ta tam ay çalışanı 30 gün olarak hesaplar.)
        // - Şubat'ta KISMİ çalışan (25 gün vb.) için tamamlama YAPILMAZ.
        gun: ayBordroGun(toplamGun, seciliAy),
        not: "",
        isTeknik: ilk.isTeknik,
        teknikIsim: ilk.teknikIsim,
      });
    }
    // Manuel gün override — manuel girilen değer de aynı bordro kuralına tabi.
    // ŞANTİYE, EXPORT KAPSAMINDAN (santiyeIds) ARANIR, filtreliSantiyeler'den DEĞİL:
    // geçici kabulü yapılmış ama primi devam eden işler Bordro sekmesinde listede olmadığı
    // hâlde export'a ekleniyor (yukarıdaki prim bloku). filtreliSantiyeler'de aranması
    // yüzünden o işlerin manuel günleri sessizce düşüyor, takvimden hesaplanan ham gün
    // gidiyordu: ekranda 1 gün yazan personel bordro mailinde 15 gün çıkıyordu.
    for (const m of manuelGunler) {
      if (m.ay !== seciliAy) continue;
      const personel = personeller.find((p) => p.id === m.personel_id);
      const sant = santiyeIds.has(m.santiye_id) ? santiyeler.find((s) => s.id === m.santiye_id) : undefined;
      if (!personel || !sant) continue;
      const key = `${personel.tc_kimlik_no || personel.ad_soyad}:${sant.id}`;
      const idx = rows.findIndex((r) => `${r.tc || r.adSoyad}:${r.santiyeId}` === key);
      if (idx >= 0) {
        rows[idx].gun = ayBordroGun(m.gun, seciliAy);
      }
    }

    // Bilgi notlarını uygula (ay-bağımsız — kalıcı not, her ay görünür)
    for (const n of bilgiNotlari) {
      const personel = personeller.find((p) => p.id === n.personel_id);
      // Manuel günle aynı gerekçe: not da export kapsamındaki işten aranır.
      const sant = santiyeIds.has(n.santiye_id) ? santiyeler.find((s) => s.id === n.santiye_id) : undefined;
      if (!personel || !sant) continue;
      const key = `${personel.tc_kimlik_no || personel.ad_soyad}:${sant.id}`;
      const idx = rows.findIndex((r) => `${r.tc || r.adSoyad}:${r.santiyeId}` === key);
      if (idx >= 0 && n.icerik) {
        rows[idx].not = n.icerik;
      }
    }

    // Firma → şantiye → personel sırası
    // Firmalar: "Yönetim > Firmalar" sayfasındaki sıraya göre (sira_no).
    // Bu sıra `firmalar` state'inde zaten korunuyor (getFirmalar sira_no ile döner).
    const firmaSiraMap = new Map<string, number>();
    firmalar.forEach((f, i) => firmaSiraMap.set(f.firma_adi, i));
    rows.sort((a, b) => {
      const fa = firmaSiraMap.get(a.firmaAd) ?? Number.MAX_SAFE_INTEGER;
      const fb = firmaSiraMap.get(b.firmaAd) ?? Number.MAX_SAFE_INTEGER;
      if (fa !== fb) return fa - fb;
      // Aynı firmada şantiye ve personel alfabetik (Türkçe locale)
      const sc = a.santiyeAd.localeCompare(b.santiyeAd, "tr");
      if (sc !== 0) return sc;
      return a.adSoyad.localeCompare(b.adSoyad, "tr");
    });
    return rows;
  }

  // Bordro export rows'undan, ay içinde TOPLAM gün sayısı 30'u GEÇEN
  // personelleri çıkar. Her personel için tek satır (toplam gün gösterilir).
  // SGK günü 30'a sınırlıdır; manuel girişler veya birden fazla şantiyedeki
  // çakışan atamalar nedeniyle bu sınır aşılabilir → uyarı tablosunda gösterilir.
  type OtuzAsanRow = {
    adSoyad: string;
    tc: string;
    gorev: string;
    iseBaslama: string;
    isenCikis: string;
    toplamGun: number;
    not: string;
    isTeknik?: boolean;
    teknikIsim?: string | null;
  };

  // SGK ihlali tespiti için tüm şantiyeleri (aktif + geçici kabulü yapılmış)
  // kapsayan personel-bazlı gün toplamı. Sigorta günleri proje statüsünden
  // bağımsızdır; geçici kabulü yapılmış işteki bir personelin günleri de SGK'da sayılır.
  function personelGunToplamTumSantiyeler(): {
    [tc: string]: {
      adSoyad: string; tc: string; gorev: string;
      iseBaslama: string; isenCikis: string;
      toplamGun: number; beklenenToplam: number;
      isTeknik: boolean; teknikIsim: string | null;
      personelId: string;
    };
  } {
    const sonuc: ReturnType<typeof personelGunToplamTumSantiyeler> = {};
    const [yil, ay] = seciliAy.split("-").map(Number);
    const ayBas = `${yil}-${String(ay).padStart(2, "0")}-01`;
    const sonGun = new Date(yil, ay, 0).getDate();
    // Kısmi dönemde ayın GERÇEK gün sayısı kullanılır (31 çeken ayda 31. gün dahil); tam ay/Şubat ayBordroGun ile 30'a tamamlanır.
    const ayBit = `${yil}-${String(ay).padStart(2, "0")}-${String(sonGun).padStart(2, "0")}`;
    const today = yerelBugun();
    const aktifSanalBitis = today >= ayBas && today <= ayBit ? today : ayBit;
    const gFark = (a: string, b: string) => {
      const ta = new Date(a + "T00:00:00").getTime();
      const tb = new Date(b + "T00:00:00").getTime();
      return Math.max(0, Math.round((tb - ta) / 86400000) + 1);
    };
    // Personel × şantiye bazlı: doğal gün (atama), manuel gün
    type PSAcc = {
      personel_id: string; santiye_id: string;
      naturalGun: number; manuelGun: number | null;
      iseBaslama: string; isenCikis: string;
    };
    const psMap = new Map<string, PSAcc>();
    // 1) Atama tarihlerinden doğal gün
    for (const a of atamalar) {
      const bitisHam = a.bitis_tarihi ?? aktifSanalBitis;
      if (a.baslangic_tarihi > ayBit) continue;
      if (bitisHam < ayBas) continue;
      const clampBas = a.baslangic_tarihi > ayBas ? a.baslangic_tarihi : ayBas;
      const clampBit = bitisHam < ayBit ? bitisHam : ayBit;
      const gun = gFark(clampBas, clampBit);
      const key = `${a.personel_id}|${a.santiye_id}`;
      const ex = psMap.get(key);
      if (!ex) {
        psMap.set(key, {
          personel_id: a.personel_id, santiye_id: a.santiye_id,
          naturalGun: gun, manuelGun: null,
          iseBaslama: a.baslangic_tarihi,
          isenCikis: a.bitis_tarihi ? a.bitis_tarihi : "Halen",
        });
      } else {
        ex.naturalGun += gun;
        if (a.baslangic_tarihi < ex.iseBaslama) ex.iseBaslama = a.baslangic_tarihi;
        if (a.bitis_tarihi == null) ex.isenCikis = "Halen";
        else if (ex.isenCikis !== "Halen" && a.bitis_tarihi > ex.isenCikis) {
          ex.isenCikis = a.bitis_tarihi;
        }
      }
    }
    // 2) Manuel gün override
    for (const m of manuelGunler) {
      if (m.ay !== seciliAy) continue;
      const key = `${m.personel_id}|${m.santiye_id}`;
      const ex = psMap.get(key);
      if (ex) {
        ex.manuelGun = m.gun;
      } else {
        psMap.set(key, {
          personel_id: m.personel_id, santiye_id: m.santiye_id,
          naturalGun: 0, manuelGun: m.gun,
          iseBaslama: "",
          isenCikis: "Halen",
        });
      }
    }
    // 3) Personel bazında topla
    for (const ps of psMap.values()) {
      const personel = personeller.find((p) => p.id === ps.personel_id);
      if (!personel) continue;
      const tc = personel.tc_kimlik_no || personel.ad_soyad;
      const actual = ps.manuelGun != null ? ps.manuelGun : ps.naturalGun;
      // Manuel değer: yalnız 30'da tavanlanır (explicit override — Şubat tamamlaması yapılmaz).
      // Doğal değer: prim gün kuralıyla → tam ay/Şubat 30'a tamamlanır, kısmi gerçek gün.
      const actualCap = ps.manuelGun != null ? Math.min(ps.manuelGun, 30) : ayBordroGun(ps.naturalGun, seciliAy);
      const naturalCap = ayBordroGun(ps.naturalGun, seciliAy);
      const sant = santiyeler.find((s) => s.id === ps.santiye_id);
      const teknikIsim = teknikIsimMap.get(`${ps.personel_id}|${ps.santiye_id}`) ?? null;
      const isTeknik = !!teknikIsim;
      // Teknik filtre açıkken: personelin BU şantiyede teknik olmadığı satırlar atlanır
      if (tipFiltre === "teknik" && !isTeknik) continue;
      if (!sonuc[tc]) {
        sonuc[tc] = {
          adSoyad: personel.ad_soyad,
          tc: personel.tc_kimlik_no ?? "",
          gorev: personel.meslek ?? "",
          // İşe başlama: personelin EN SON AKTİF olduğu şantiyedeki başlangıç tarihi
          // (tüm şantiyeler arası; en eski değil).
          iseBaslama: (() => {
            const d = enSonAktifBaslangic(ps.personel_id);
            return d ? new Date(d + "T00:00:00").toLocaleDateString("tr-TR") : "";
          })(),
          isenCikis: ps.isenCikis === "Halen"
            ? "Halen"
            : new Date(ps.isenCikis + "T00:00:00").toLocaleDateString("tr-TR"),
          toplamGun: actualCap,
          beklenenToplam: naturalCap,
          isTeknik,
          teknikIsim,
          personelId: ps.personel_id,
        };
      } else {
        sonuc[tc].toplamGun += actualCap;
        sonuc[tc].beklenenToplam += naturalCap;
        if (isTeknik) sonuc[tc].isTeknik = true;
        if (teknikIsim && !sonuc[tc].teknikIsim) sonuc[tc].teknikIsim = teknikIsim;
        // iseBaslama, personel bazında "en son aktif" kuralıyla oluşturma anında
        // set edildi (enSonAktifBaslangic tüm şantiyeleri zaten kapsıyor) — burada
        // tekrar override edilmez.
        if (ps.isenCikis === "Halen" || sonuc[tc].isenCikis === "Halen") {
          sonuc[tc].isenCikis = "Halen";
        }
      }
      void sant;
    }
    return sonuc;
  }
  function otuzGununAsanlar(): OtuzAsanRow[] {
    // TÜM ŞANTİYELERİ (aktif + geçici kabulü yapılmış) hesaba katarak
    // çift sigortalılık ihlali tespit et.
    const tum = personelGunToplamTumSantiyeler();
    const sonuc: OtuzAsanRow[] = [];
    for (const acc of Object.values(tum)) {
      if (acc.toplamGun > 30) {
        sonuc.push({
          adSoyad: acc.adSoyad,
          tc: acc.tc,
          gorev: acc.gorev,
          iseBaslama: acc.iseBaslama,
          isenCikis: acc.isenCikis,
          toplamGun: acc.toplamGun,
          not: "",
          isTeknik: acc.isTeknik,
          teknikIsim: acc.teknikIsim,
        });
      }
    }
    sonuc.sort((a, b) => b.toplamGun - a.toplamGun);
    return sonuc;
  }

  // EKSİK GÜN yatan personelleri çıkar. TÜM ŞANTİYELERİ (aktif +
  // geçici kabulü yapılmış) kapsar — SGK için tüm günler önemli.
  //
  // EKSİK = KİŞİNİN O AY ALABİLECEĞİ GÜNÜ ALAMAMAK. Ölçü sabit 30 DEĞİLDİR: ayın
  // 26'sında işe giren birinin tavanı 5 gündür, 5 gün yatması tamdır (bkz.
  // personelAyTavanMap). Kişi aynı anda birden çok şantiyede sigortalı olabilir
  // (bu normaldir), günler toplanır; toplam tavanın altındaysa eksik vardır.
  // Ör. ay boyu çalışan birinde 3 + 20 + 5 = 28 → eksik.
  // Karar AY SONU projeksiyonuyla verilir; bugüne kadarki günle bakılsaydı ayın
  // ortasında tavana henüz ulaşmamış herkes eksik görünürdü.
  // Gösterilen "Gün" sütunu değişmez — o bugüne kadarki gerçek gündür.
  function otuzGununAltinda(): OtuzAsanRow[] {
    const tum = personelGunToplamTumSantiyeler();
    const sonuc: OtuzAsanRow[] = [];
    for (const acc of Object.values(tum)) {
      // Sadece aktif personeller (işten çıkışı olanlar dahil değil)
      if (acc.isenCikis !== "Halen") continue;
      if (acc.toplamGun <= 0) continue;
      if (otuzuDolduramiyorMu(acc.personelId)) {
        sonuc.push({
          adSoyad: acc.adSoyad,
          tc: acc.tc,
          gorev: acc.gorev,
          iseBaslama: acc.iseBaslama,
          isenCikis: acc.isenCikis,
          toplamGun: acc.toplamGun,
          not: "",
          isTeknik: acc.isTeknik,
          teknikIsim: acc.teknikIsim,
        });
      }
    }
    sonuc.sort((a, b) => a.toplamGun - b.toplamGun);
    return sonuc;
  }

  // "MAYIS 2026" gibi büyük harfli ay başlığı (ay başlığında kullanılır)
  function ayBuyukLabel(ayStr: string): string {
    const lbl = ayLabel(ayStr);
    return lbl.toLocaleUpperCase("tr-TR");
  }

  // Yeni formatlı bordro Excel'ini üreten ortak yardımcı.
  // Hem indirme (exportExcel) hem mail eki (bordroGonder) için kullanılır.
  // exportExcel "writeFile" der, bordroGonder ise base64 olarak alır.
  function buildBordroWorkbook(): XLSX.WorkBook | null {
    const rows = exportSantiyeBazli();
    if (rows.length === 0) return null;

    // hex → ARGB (xlsx-js-style 8-haneli renk bekler)
    const hexToArgb = (hex: string) => {
      const h = hex.replace("#", "").trim();
      return ("FF" + (h.length === 6 ? h : h.slice(0, 6))).toUpperCase();
    };
    const isLight = (hex: string) => {
      const h = hex.replace("#", "");
      const r = parseInt(h.slice(0, 2), 16);
      const g = parseInt(h.slice(2, 4), 16);
      const b = parseInt(h.slice(4, 6), 16);
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      return lum > 0.6;
    };
    // Firma rengini beyaza / siyaha doğru karıştırır. PDF'teki altSatirRengi ile AYNI
    // mantık: her iş grubu, bağlı olduğu firmanın renginin açık tonuyla boyanır; böylece
    // hangi işin hangi firmaya ait olduğu Excel'de de bir bakışta görülür.
    //   oran 0 = rengin kendisi, 1 = bembeyaz (acTon) / simsiyah (koyuTon)
    const karistir = (hex: string, oran: number, hedef: number) => {
      const h = hex.replace("#", "").trim();
      const kanal = (i: number) => {
        const v = parseInt(h.slice(i, i + 2), 16);
        const y = Math.round(v + (hedef - v) * oran);
        return Math.max(0, Math.min(255, y)).toString(16).padStart(2, "0");
      };
      return ("FF" + kanal(0) + kanal(2) + kanal(4)).toUpperCase();
    };
    const acTon = (hex: string, oran: number) => karistir(hex, oran, 255);
    const koyuTon = (hex: string, oran: number) => karistir(hex, oran, 0);
    // Zemin üzerinde daha okunur olanı seç: siyah mı, beyaz mı? Eşik yerine gerçek
    // karşıtlık oranına bakılır — canlı kırmızı gibi orta parlaklıktaki tonlarda eşik
    // beyazı seçip yazıyı zor okunur bırakıyordu.
    const zeminYazisi = (argb: string) => {
      const h = argb.slice(2);
      const bagil = [0, 2, 4]
        .map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
        .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
      const L = 0.2126 * bagil[0] + 0.7152 * bagil[1] + 0.0722 * bagil[2];
      const beyaz = 1.05 / (L + 0.05);
      const siyah = (L + 0.05) / 0.05;
      return siyah > beyaz ? "FF000000" : "FFFFFFFF";
    };

    type Cell = { v: string | number; s?: object };
    const sheet: Record<string, Cell> = {};
    let curRow = 0;
    const merges: { s: { r: number; c: number }; e: { r: number; c: number } }[] = [];
    // 9 sütun: Ad Soyad | (Teknik etiket) | TC | Meslek | İşe Başlama | İşten Çıkış | Gün | Teknik Personel | Not
    const NUM_COLS = 9;

    const setCell = (r: number, c: number, v: string | number, s?: object) => {
      sheet[XLSX.utils.encode_cell({ r, c })] = { v, s };
    };

    setCell(curRow, 0, `Bordro Raporu — ${ayLabel(seciliAy)}`, {
      font: { bold: true, sz: 22, color: { rgb: "1E3A5F" } },
      alignment: { horizontal: "center", vertical: "center" },
      fill: { fgColor: { rgb: "F8FAFC" }, patternType: "solid" },
    });
    merges.push({ s: { r: curRow, c: 0 }, e: { r: curRow, c: NUM_COLS - 1 } });
    curRow++;
    curRow++;

    const firmaGruplari = new Map<string, Map<string, typeof rows>>();
    for (const r of rows) {
      if (!firmaGruplari.has(r.firmaAd)) firmaGruplari.set(r.firmaAd, new Map());
      const sm = firmaGruplari.get(r.firmaAd)!;
      if (!sm.has(r.santiyeAd)) sm.set(r.santiyeAd, []);
      sm.get(r.santiyeAd)!.push(r);
    }

    for (const [firmaAd, santiyeMap] of firmaGruplari) {
      const firma = firmalar.find((f) => f.firma_adi === firmaAd);
      const firmaRenk = firma?.renk ?? "#1E3A5F";
      const firmaArgb = hexToArgb(firmaRenk);
      const yaziArgb = isLight(firmaRenk) ? "FF000000" : "FFFFFFFF";
      // İş bandı / tablo başlığı / zebra satırı / hücre çizgisi — hepsi firma renginin tonu.
      const bantArgb = acTon(firmaRenk, 0.55);
      const bantYazi = koyuTon(firmaRenk, isLight(firmaRenk) ? 0.72 : 0.55);
      const basArgb = acTon(firmaRenk, 0.22);
      const basYazi = zeminYazisi(basArgb);
      const zebraArgb = acTon(firmaRenk, 0.88);
      const cizgiArgb = acTon(firmaRenk, 0.62);
      const firmaToplamKisi = Array.from(santiyeMap.values()).reduce((s, l) => s + l.length, 0);
      const firmaToplamGun = Array.from(santiyeMap.values()).flat().reduce((s, r) => s + r.gun, 0);

      setCell(curRow, 0, `${firmaAd}  (${santiyeMap.size} iş · ${firmaToplamKisi} kişi · ${firmaToplamGun} gün)`, {
        font: { bold: true, sz: 16, color: { rgb: yaziArgb } },
        alignment: { horizontal: "left", vertical: "center" },
        fill: { fgColor: { rgb: firmaArgb }, patternType: "solid" },
      });
      merges.push({ s: { r: curRow, c: 0 }, e: { r: curRow, c: NUM_COLS - 1 } });
      curRow++;

      for (const [santiyeAd, list] of santiyeMap) {
        const sToplam = list.reduce((s, r) => s + r.gun, 0);
        // Teknik personel listesini şantiye kaydından çek
        // Manuel gün/notla aynı gerekçe: ekrandaki listede olmayan (primı süren geçici
        // kabullü) işin teknik personel listesi de bulunabilsin diye tüm şantiyelerden aranır.
        const santiyeKayit = santiyeler.find((s) => s.id === list[0]?.santiyeId);
        const teknikIsimler = santiyeKayit?.teknik_personeller ?? [];
        const santiyeIdAktif = list[0]?.santiyeId ?? "";
        // Atanmış teknik rol key'lerini topla. Key formatı: "isim#index" — isimler İÇİNDE
        // VİRGÜL OLABİLİR (örn. "Saha Elemanı - Harita Mühendisi, Harita Teknikeri..."),
        // bu yüzden ham `,` split yanıltıcı. Regex ile "anyChars#digits" pattern'i ararız.
        const atanmisKeyler = new Set<string>();
        for (const r of teknikKayitlari) {
          if (r.santiye_id !== santiyeIdAktif || !r.is_teknik || !r.teknik_isim) continue;
          // Önce "#index" pattern'lerini bul
          const matches = Array.from(r.teknik_isim.matchAll(/(.+?)#(\d+)(?:,\s*|$)/g));
          if (matches.length > 0) {
            for (const m of matches) {
              atanmisKeyler.add(`${m[1].trim()}#${m[2]}`);
            }
          } else {
            // Eski format — "#" yok, tek bir isim. Listeden ilk eşleşen indexi bul.
            const ham = r.teknik_isim.trim();
            const idx = teknikIsimler.findIndex((isim) => isim === ham);
            if (idx >= 0) atanmisKeyler.add(`${ham}#${idx}`);
          }
        }
        // Atanmamış teknik personel rolleri (henüz kimseye atanmamış)
        const bostaRoller: string[] = [];
        teknikIsimler.forEach((isim, idx) => {
          if (!atanmisKeyler.has(`${isim}#${idx}`)) bostaRoller.push(isim);
        });

        // İŞ ADI başlığı — her iş grubunu net ayır: belirgin bant + üstünde KALIN çizgi (gruplar arası ayrım).
        for (let c = 0; c < NUM_COLS; c++) {
          setCell(curRow, c, c === 0 ? `▼ ${santiyeAd}  (${list.length} kişi · ${sToplam} gün)` : "", {
            font: { bold: true, sz: 13, color: { rgb: bantYazi } },
            alignment: { horizontal: "left", vertical: "center" },
            fill: { fgColor: { rgb: bantArgb }, patternType: "solid" },
            border: { top: { style: "medium", color: { rgb: firmaArgb } } },
          });
        }
        merges.push({ s: { r: curRow, c: 0 }, e: { r: curRow, c: NUM_COLS - 1 } });
        curRow++;

        // Atanmamış teknik personel rolleri satırı (sadece atanmamış olanlar)
        if (bostaRoller.length > 0) {
          setCell(curRow, 0, `Atanmamış Teknik Personel: ${bostaRoller.join(", ")}`, {
            font: { italic: true, sz: 10, color: { rgb: "FFB91C1C" } },
            alignment: { horizontal: "left" },
            fill: { fgColor: { rgb: "FEF2F2" }, patternType: "solid" },
          });
          merges.push({ s: { r: curRow, c: 0 }, e: { r: curRow, c: NUM_COLS - 1 } });
          curRow++;
        }

        const headers = ["Ad Soyad", "", "TC", "Meslek", "İşe Başlama", "İşten Çıkış", "Gün", "Teknik Personel", "Not"];
        for (let c = 0; c < headers.length; c++) {
          setCell(curRow, c, headers[c], {
            font: { bold: true, sz: 11, color: { rgb: basYazi } },
            alignment: { horizontal: "center", vertical: "center" },
            fill: { fgColor: { rgb: basArgb }, patternType: "solid" },
            border: {
              top: { style: "thin", color: { rgb: firmaArgb } },
              bottom: { style: "thin", color: { rgb: firmaArgb } },
              left: { style: "thin", color: { rgb: firmaArgb } },
              right: { style: "thin", color: { rgb: firmaArgb } },
            },
          });
        }
        curRow++;

        for (let i = 0; i < list.length; i++) {
          const r = list[i];
          const bgArgb = i % 2 === 0 ? "FFFFFFFF" : zebraArgb;
          // 9 sütun: Ad Soyad | (Teknik) | TC | Meslek | İşe Başlama | İşten Çıkış | Gün | Teknik Personel | Not
          const teknikEtiket = r.isTeknik ? "(Teknik Personel)" : "";
          const teknikIsimVal = r.teknikIsim ?? "";
          const rowVals: (string | number)[] = [r.adSoyad, teknikEtiket, r.tc, r.gorev, r.iseBaslama, r.isenCikis, r.gun, teknikIsimVal, r.not];
          for (let c = 0; c < rowVals.length; c++) {
            // c === 1 = Teknik etiket sütunu (sadece teknikse dolu, kalın + indigo)
            const isTeknikEtiketSutun = c === 1 && r.isTeknik;
            // c === 7 = Teknik personel rolü sütunu (varsa kalın + indigo)
            const isTeknikIsimSutun = c === 7 && !!teknikIsimVal;
            setCell(curRow, c, rowVals[c], {
              // Çalışılmayan dönem → gri + italik (gözden kaçmasın); teknik sütunlar yine kalın.
              font: r.calisilmayan
                ? { sz: 10, italic: true, color: { rgb: "FF94A3B8" }, bold: isTeknikEtiketSutun || isTeknikIsimSutun }
                : isTeknikEtiketSutun || isTeknikIsimSutun
                ? { sz: 10, bold: true, color: { rgb: "FF4338CA" } }
                : { sz: 10 },
              alignment: { horizontal: c === 6 ? "right" : "left", vertical: "center", wrapText: c === 8 },
              fill: { fgColor: { rgb: bgArgb }, patternType: "solid" },
              border: {
                top: { style: "thin", color: { rgb: cizgiArgb } },
                bottom: { style: "thin", color: { rgb: cizgiArgb } },
                left: { style: "thin", color: { rgb: cizgiArgb } },
                right: { style: "thin", color: { rgb: cizgiArgb } },
              },
            });
          }
          curRow++;
        }
        curRow++;
      }
      curRow++;
    }

    // En altta: 30 günü aşan personel uyarı tablosu (sigortalılık ihlali)
    const otuzAsanlar = otuzGununAsanlar();
    if (otuzAsanlar.length > 0) {
      curRow++; // boş satır

      // Siyah başlık
      setCell(curRow, 0,
        `${ayBuyukLabel(seciliAy)} AYINDA SİGORTALILIK SÜRESİ 30 GÜNÜ GEÇEN PERSONEL LİSTESİ`,
        {
          font: { bold: true, sz: 12, color: { rgb: "FFFFFFFF" } },
          alignment: { horizontal: "center", vertical: "center" },
          fill: { fgColor: { rgb: "FF000000" }, patternType: "solid" },
        },
      );
      merges.push({ s: { r: curRow, c: 0 }, e: { r: curRow, c: NUM_COLS - 1 } });
      curRow++;

      const otHeaders = ["Ad Soyad", "", "TC", "Görev", "İşe Başlama", "İşten Çıkış", "Gün", "Teknik Personel", "Not"];
      for (let c = 0; c < otHeaders.length; c++) {
        setCell(curRow, c, otHeaders[c], {
          font: { bold: true, sz: 11, color: { rgb: "FFFFFFFF" } },
          alignment: { horizontal: "center", vertical: "center" },
          fill: { fgColor: { rgb: "FF323232" }, patternType: "solid" },
          border: {
            top: { style: "thin", color: { rgb: "FF000000" } },
            bottom: { style: "thin", color: { rgb: "FF000000" } },
            left: { style: "thin", color: { rgb: "FF000000" } },
            right: { style: "thin", color: { rgb: "FF000000" } },
          },
        });
      }
      curRow++;

      for (let i = 0; i < otuzAsanlar.length; i++) {
        const r = otuzAsanlar[i];
        const bgArgb = i % 2 === 0 ? "FFFFFFFF" : "FFF5F5F5";
        const teknikEtiket = r.isTeknik ? "(Teknik Personel)" : "";
        const teknikIsimVal = r.teknikIsim ?? "";
        const rowVals: (string | number)[] = [r.adSoyad, teknikEtiket, r.tc, r.gorev, r.iseBaslama, r.isenCikis, r.toplamGun, teknikIsimVal, r.not];
        for (let c = 0; c < rowVals.length; c++) {
          const isTeknikEtiketSutun = c === 1 && r.isTeknik;
          const isTeknikIsimSutun = c === 7 && !!teknikIsimVal;
          setCell(curRow, c, rowVals[c], {
            font: isTeknikEtiketSutun || isTeknikIsimSutun
              ? { sz: 10, bold: true, color: { rgb: "FF4338CA" } }
              : { sz: 10 },
            alignment: { horizontal: c === 6 ? "right" : "left", vertical: "center", wrapText: c === 8 },
            fill: { fgColor: { rgb: bgArgb }, patternType: "solid" },
            border: {
              top: { style: "thin", color: { rgb: "FFD1D5DB" } },
              bottom: { style: "thin", color: { rgb: "FFD1D5DB" } },
              left: { style: "thin", color: { rgb: "FFD1D5DB" } },
              right: { style: "thin", color: { rgb: "FFD1D5DB" } },
            },
          });
        }
        curRow++;
      }
    }

    // En altta: EKSİK GÜN yatan personel tablosu
    const otuzAltindakiler = otuzGununAltinda();
    if (otuzAltindakiler.length > 0) {
      curRow++; // boş satır

      // Mavi başlık (30 üstü siyah idi → ayırt etmek için)
      setCell(curRow, 0,
        `${ayBuyukLabel(seciliAy)} AYINDA EKSİK GÜN YATAN PERSONEL LİSTESİ`,
        {
          font: { bold: true, sz: 12, color: { rgb: "FFFFFFFF" } },
          alignment: { horizontal: "center", vertical: "center" },
          fill: { fgColor: { rgb: "FF1E3A5F" }, patternType: "solid" },
        },
      );
      merges.push({ s: { r: curRow, c: 0 }, e: { r: curRow, c: NUM_COLS - 1 } });
      curRow++;

      // Header (aynı kolonlar)
      const altHeaders = ["Ad Soyad", "", "TC", "Görev", "İşe Başlama", "İşten Çıkış", "Gün", "Teknik Personel", "Not"];
      for (let c = 0; c < altHeaders.length; c++) {
        setCell(curRow, c, altHeaders[c], {
          font: { bold: true, sz: 11, color: { rgb: "FFFFFFFF" } },
          alignment: { horizontal: "center", vertical: "center" },
          fill: { fgColor: { rgb: "FF3B5C7E" }, patternType: "solid" },
          border: {
            top: { style: "thin", color: { rgb: "FF000000" } },
            bottom: { style: "thin", color: { rgb: "FF000000" } },
            left: { style: "thin", color: { rgb: "FF000000" } },
            right: { style: "thin", color: { rgb: "FF000000" } },
          },
        });
      }
      curRow++;

      for (let i = 0; i < otuzAltindakiler.length; i++) {
        const r = otuzAltindakiler[i];
        const bgArgb = i % 2 === 0 ? "FFFFFFFF" : "FFF0F4F8";
        const teknikEtiket = r.isTeknik ? "(Teknik Personel)" : "";
        const teknikIsimVal = r.teknikIsim ?? "";
        const rowVals: (string | number)[] = [r.adSoyad, teknikEtiket, r.tc, r.gorev, r.iseBaslama, r.isenCikis, r.toplamGun, teknikIsimVal, r.not];
        for (let c = 0; c < rowVals.length; c++) {
          const isTeknikEtiketSutun = c === 1 && r.isTeknik;
          const isTeknikIsimSutun = c === 7 && !!teknikIsimVal;
          setCell(curRow, c, rowVals[c], {
            font: isTeknikEtiketSutun || isTeknikIsimSutun
              ? { sz: 10, bold: true, color: { rgb: "FF4338CA" } }
              : { sz: 10 },
            alignment: { horizontal: c === 6 ? "right" : "left", vertical: "center", wrapText: c === 8 },
            fill: { fgColor: { rgb: bgArgb }, patternType: "solid" },
            border: {
              top: { style: "thin", color: { rgb: "FFD1D5DB" } },
              bottom: { style: "thin", color: { rgb: "FFD1D5DB" } },
              left: { style: "thin", color: { rgb: "FFD1D5DB" } },
              right: { style: "thin", color: { rgb: "FFD1D5DB" } },
            },
          });
        }
        curRow++;
      }
    }

    const ws: Record<string, unknown> = sheet;
    ws["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: curRow, c: NUM_COLS - 1 } });
    // 9 sütun: Ad Soyad | (Teknik) | TC | Meslek | İşe Başlama | İşten Çıkış | Gün | Teknik Personel | Not
    ws["!cols"] = [
      { wch: 28 }, { wch: 18 }, { wch: 14 }, { wch: 18 }, { wch: 14 }, { wch: 14 }, { wch: 8 }, { wch: 22 }, { wch: 30 },
    ];
    ws["!rows"] = [{ hpt: 32 }];
    ws["!merges"] = merges;
    ws["!pageSetup"] = { paperSize: 9, fitToWidth: 1, fitToHeight: 10, orientation: "portrait" };
    ws["!margins"] = { left: 0.5, right: 0.5, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 };
    ws["!printOptions"] = { headings: false, gridLines: false };

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws as XLSX.WorkSheet, `Bordro ${ayLabel(seciliAy)}`);
    return wb;
  }

  function exportExcel() {
    const wb = buildBordroWorkbook();
    if (!wb) { toast.error("İndirilecek kayıt yok."); return; }
    XLSX.writeFile(wb, `bordro-${seciliAy}.xlsx`);
  }


  // Seçili personellerin (key formatı `personelId:sutunKey`) personel + sütun bilgilerini çıkart
  function selectedItems() {
    const items: { personel: Personel; sutunKey: string }[] = [];
    for (const key of selectedKeys) {
      const [pid, ...rest] = key.split(":");
      const sutunKey = rest.join(":");
      const personel = personeller.find((p) => p.id === pid);
      if (personel) items.push({ personel, sutunKey });
    }
    return items;
  }

  // Scroll'u state değişimi sırasında koruyan yardımcı.
  // setState'ten önce mevcut scrollTop'u yakalar, ardından 300ms boyunca her frame'de
  // scroll bozulup bozulmadığını kontrol eder. Bozulduysa anında geri yükler.
  // Bu, tarayıcının asenkron scrollIntoView / focus restoration davranışlarını da yakalar.
  function scrollKoru<T>(fn: () => T): T {
    const mainEl = typeof document !== "undefined" ? document.getElementById("dashboard-main") : null;
    const savedScroll = mainEl?.scrollTop ?? 0;
    const result = fn();
    if (mainEl && savedScroll > 0) {
      const baslangic = performance.now();
      const sure = 300; // ms — bu süre boyunca her frame'de kontrol et
      const tick = () => {
        if (mainEl.scrollTop !== savedScroll) {
          mainEl.scrollTop = savedScroll;
          // Sonraki scroll listener tetiklenmesini önlemek için referansı da güncelle
          sonScrollRef.current = savedScroll;
        }
        if (performance.now() - baslangic < sure) {
          requestAnimationFrame(tick);
        }
      };
      requestAnimationFrame(tick);
    }
    return result;
  }

  function toggleSecim(personelId: string, sutunKey: string) {
    const key = `${personelId}:${sutunKey}`;
    scrollKoru(() => {
      setSelectedKeys((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
    });
  }
  // Bu (personel × şantiye) kombinasyonu "geçmiş kayıt" mı? (en son atama kapanmış mı)
  function isGecmisKayit(personelId: string, sutunKey: string): boolean {
    if (sutunKey === PASIF_KEY || sutunKey === ATANMAMIS_KEY) return false;
    const matches = atamalar
      .filter((a) => a.personel_id === personelId && a.santiye_id === sutunKey)
      .sort((a, b) => b.baslangic_tarihi.localeCompare(a.baslangic_tarihi));
    return matches.length > 0 && !!matches[0].bitis_tarihi;
  }
  function tumunuSec(items: { id: string; sutunKey: string }[]) {
    scrollKoru(() => setSelectedKeys((prev) => {
      const next = new Set(prev);
      for (const it of items) {
        // İşten çıkış tarihi olanları (geçmiş kayıt) atla
        if (isGecmisKayit(it.id, it.sutunKey)) continue;
        next.add(`${it.id}:${it.sutunKey}`);
      }
      return next;
    }));
  }
  function tumunuKaldir(items: { id: string; sutunKey: string }[]) {
    scrollKoru(() => setSelectedKeys((prev) => {
      const next = new Set(prev);
      for (const it of items) next.delete(`${it.id}:${it.sutunKey}`);
      return next;
    }));
  }

  async function topluCikarYap() {
    // İşten çıkarma = atama kaydının bitiş tarihini yazmak → DÜZENLEME yetkisi
    if (!yDuzenle) { toast.error("Düzenleme yetkiniz yok."); return; }
    const items = selectedItems();
    const aktifOlanlar = items.filter((it) => it.sutunKey !== PASIF_KEY && it.sutunKey !== ATANMAMIS_KEY);
    if (aktifOlanlar.length === 0) {
      toast.error("Çıkarılacak aktif personel seçilmedi.");
      return;
    }
    // Tarih doğrulama (admin hariç)
    const cikisTarih = topluCikisTarih;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const secilen = new Date(cikisTarih + "T00:00:00");
    if (isNaN(secilen.getTime())) { toast.error("Geçerli bir tarih girin"); return; }
    if (!isYonetici) {
      const minTarih = new Date(today); minTarih.setDate(minTarih.getDate() - GERIYE_DONUK_GUN);
      if (secilen > today) { toast.error("Çıkış tarihi gelecek olamaz"); return; }
      if (secilen < minTarih) { toast.error(`Çıkış tarihi en fazla ${GERIYE_DONUK_GUN} gün geriye olabilir`); return; }
    }
    setTopluCikisIsleniyor(true);
    try {
      let basari = 0;
      // Şantiye bazlı çıkış: aynı personel birden fazla şantiye sütununda seçilmişse
      // her sütun için ayrı çıkış uygulanır (sadece o şantiyenin ataması kapanır).
      const supabase = (await import("@/lib/supabase/client")).createClient();
      for (const it of aktifOlanlar) {
        const personel = it.personel;
        const santiyeId = it.sutunKey;
        const onceSantiyeAd = santiyeler.find((s) => s.id === santiyeId)?.is_adi;
        try {
          const { error } = await supabase
            .from("personel_atama_gecmisi")
            .update({ bitis_tarihi: cikisTarih })
            .eq("personel_id", personel.id)
            .eq("santiye_id", santiyeId)
            .is("bitis_tarihi", null);
          if (error) throw error;
          await kuyrugaEkle({ tip: "cikis", personel, onceSantiyeAd, onceSantiyeId: santiyeId, tarih: cikisTarih });
          basari++;
        } catch (e) { console.error(e); }
      }
      toast.success(`${basari} personel işten çıkarıldı (${cikisTarih}, mail kuyruğuna eklendi)`);
      // Çıkarılanlar arasında teknik personel varsa her biri için ayrı uyarı.
      for (const it of aktifOlanlar) {
        const rol = teknikRolAdi(it.personel.id, it.sutunKey);
        if (!rol) continue;
        const sAd = santiyeler.find((x) => x.id === it.sutunKey)?.is_adi ?? "şantiye";
        toast.error(`TEKNİK PERSONEL BOŞTA: ${sAd} — "${rol}" rolü boş kaldı (${it.personel.ad_soyad} çıktı).`,
          { duration: 12000 });
      }
      setSelectedKeys(new Set());
      setTopluCikisOnay(false);
      // Tarihi bugüne sıfırla
      setTopluCikisTarih(yerelBugun());
      await loadData();
    } finally {
      setTopluCikisIsleniyor(false);
    }
  }

  async function topluTransferYap() {
    if (!yDuzenle) { toast.error("Düzenleme yetkiniz yok."); return; }
    if (!topluTransferHedef) { toast.error("Hedef şantiye seçin"); return; }
    const items = selectedItems();
    if (items.length === 0) { toast.error("Personel seçilmedi"); return; }

    // Tarih doğrulaması: admin değilse bugünden GERIYE_DONUK_GUN gün geriye, gelecek yok
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const todayStr = tarihStr(today);
    const minDate = new Date(today); minDate.setDate(minDate.getDate() - GERIYE_DONUK_GUN);
    const minDateStr = tarihStr(minDate);
    if (!isYonetici) {
      if (topluTransferTarih > todayStr) { toast.error("Gelecek tarih girilemez."); return; }
      if (topluTransferTarih < minDateStr) {
        toast.error(`En fazla ${GERIYE_DONUK_GUN} gün geriye tarih girilebilir. Daha eski için yöneticinize başvurun.`);
        return;
      }
    }
    // Giriş tarihi girildiyse, çıkış tarihinden önce olmamalı
    if (topluTransferGirisTarih.trim() && topluTransferGirisTarih < topluTransferTarih) {
      toast.error("Giriş tarihi çıkış tarihinden önce olamaz.");
      return;
    }

    const hedefAd = santiyeler.find((s) => s.id === topluTransferHedef)?.is_adi;
    setTopluTransferIsleniyor(true);
    try {
      let basari = 0;
      let basarisiz = 0;
      let zatenSigortali = 0;
      const basarisizAdlar: string[] = [];
      const zatenSigortaliAdlar: string[] = [];
      // ŞANTİYE-BAZLI işlem: kullanıcı hangi (personel × kaynak şantiye) çiftlerini
      // seçtiyse her birinden hedef şantiyeye AYRI transfer yapılır.
      // Aynı personelin BAŞKA şantiyelerdeki açık atamaları DOKUNULMADAN korunur.
      for (const it of items) {
        const personel = it.personel;
        const kaynakSantiyeId = it.sutunKey;
        // Pasif/atanmamış kaynaklı transferler için iseGeriAl kullan
        if (kaynakSantiyeId === PASIF_KEY || kaynakSantiyeId === ATANMAMIS_KEY) {
          try {
            // Hedef şantiyede zaten aktif mi kontrolü
            const hedefteAktif = atamalar.some(
              (a) => a.personel_id === personel.id && a.santiye_id === topluTransferHedef && !a.bitis_tarihi,
            );
            if (hedefteAktif) {
              zatenSigortali++;
              zatenSigortaliAdlar.push(personel.ad_soyad);
              continue;
            }
            const girisTarih = await iseGeriAl(personel.id, topluTransferHedef, topluTransferTarih);
            await kuyrugaEkle({ tip: "giris", personel, santiyeAd: hedefAd, santiyeId: topluTransferHedef, tarih: girisTarih });
            basari++;
          } catch (e) {
            console.error("[topluTransferYap]", personel.ad_soyad, e);
            basarisiz++;
            basarisizAdlar.push(personel.ad_soyad);
          }
          continue;
        }
        try {
          // Hedef şantiyede personel zaten sigortalı mı? (başka aktif atama var mı?)
          const hedefteAktif = atamalar.some(
            (a) => a.personel_id === personel.id && a.santiye_id === topluTransferHedef && !a.bitis_tarihi,
          );
          if (hedefteAktif) {
            zatenSigortali++;
            zatenSigortaliAdlar.push(personel.ad_soyad);
            continue;
          }
          // ŞANTİYE-BAZLI transfer: sadece kaynak şantiyedeki atamayı kapat
          const onceSantiyeAd = santiyeler.find((s) => s.id === kaynakSantiyeId)?.is_adi;
          // Manuel giriş tarihi varsa onu kullan, yoksa otomatik (cikis+1)
          const manuelGiris = topluTransferGirisTarih.trim() || undefined;
          const r = await transferEt(personel.id, topluTransferHedef, topluTransferTarih, kaynakSantiyeId, manuelGiris);
          await kuyrugaEkle({
            tip: "transfer", personel,
            santiyeAd: hedefAd, onceSantiyeAd,
            santiyeId: topluTransferHedef, onceSantiyeId: kaynakSantiyeId,
            tarih: r.giris, cikisTarih: r.cikis,
          });
          basari++;
        } catch (e) {
          console.error("[topluTransferYap]", personel.ad_soyad, e);
          basarisiz++;
          basarisizAdlar.push(personel.ad_soyad);
        }
      }
      if (zatenSigortali > 0) {
        toast.error(
          `${zatenSigortali} kişi ${hedefAd} şantiyesinde zaten sigortalı, transfer yapılamadı:\n${zatenSigortaliAdlar.slice(0, 5).join(", ")}${zatenSigortaliAdlar.length > 5 ? "..." : ""}`,
          { duration: toastSuresi(8000) },
        );
      }
      if (basarisiz > 0) {
        toast.error(
          `${basari} transfer edildi · ${basarisiz} kişi başarısız:\n${basarisizAdlar.slice(0, 5).join(", ")}${basarisizAdlar.length > 5 ? "..." : ""}`,
          { duration: toastSuresi(8000) },
        );
      } else if (basari > 0) {
        toast.success(`${basari} personel ${hedefAd} şantiyesine transfer edildi (${topluTransferTarih}, mail kuyruğuna eklendi)`);
      }
      setSelectedKeys(new Set());
      setTopluTransferAcik(false);
      setTopluTransferHedef("");
      setTopluTransferGirisTarih("");
      await loadData();
    } finally {
      setTopluTransferIsleniyor(false);
    }
  }

  // Bordro raporunu Excel olarak hazırla + muhasebeye mail at
  async function bordroGonder() {
    if (!muhasebeEmail) {
      toast.error("Muhasebe email tanımlı değil. Tanımlamalar > muhasebe_email kategorisinden ekleyin.");
      return;
    }
    if (firmalar.length === 0) {
      toast.error("Firma bulunamadı — SMTP ayarları için firma gerekli.");
      return;
    }
    const smtpFirmasi = firmalar.find((f) => f.smtp_host && f.smtp_user && f.smtp_password);
    if (!smtpFirmasi) {
      toast.error("Hiçbir firmada SMTP ayarları yok. Yönetim > Firmalar'dan girin.");
      return;
    }
    if (!confirm(`${ayLabel(seciliAy)} bordro raporunu ${muhasebeEmail} adresine göndermek istiyor musunuz?`)) return;
    try {
      // Yeni formatlı Excel'i ortak helper ile üret (indirme ile aynı görünüm + renkler).
      const wb = buildBordroWorkbook();
      if (!wb) { toast.error("Gönderilecek bordro verisi yok."); return; }
      // base64 olarak çıkart
      const b64 = XLSX.write(wb, { bookType: "xlsx", type: "base64" }) as string;
      // API'ye gönder
      const tId = toast.loading("Mail gönderiliyor...");
      const res = await fetch("/api/bordro-rapor-mail", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firmaId: smtpFirmasi.id,
          muhasebeEmail,
          ay: ayLabel(seciliAy),
          ayKey: seciliAy,
          excelBase64: b64,
          gonderenKullaniciAd: kullanici?.ad_soyad ?? undefined,
        }),
      });
      const data = await res.json();
      toast.dismiss(tId);
      if (!res.ok) throw new Error(data.error || "Mail gönderilemedi");
      toast.success(data.mesaj || "Bordro raporu gönderildi");
      // Bu dönem "gönderildi" → dashboard hatırlatması HERKESTE kalkar (paylaşımlı DB).
      try { await bordroDonemIsaretle(seciliAy, kullanici?.id ?? null, kullanici?.ad_soyad ?? null); } catch { /* uyarı işaretleme kritik değil */ }
    } catch (err) {
      toast.error(`Hata: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // "Ad Soyad (Teknik Personel)" hücresini yeniden çizer: isim normal siyah, ek KALIN indigo.
  // autoTable tek renkle çizdiği için hücre dolgu rengiyle kapatılıp metin iki parça elle yazılır.
  // Sütun genişlikleri artık SABİT olduğundan metin sığmayabilir → sığmıyorsa yazı boyutu küçültülür
  // (yoksa isim komşu sütunun üstüne taşardı).
  function pdfTeknikAdCiz(
    doc: jsPDF,
    data: { cell: { raw: unknown; x: number; y: number; width: number; height: number; styles: { fillColor?: unknown; cellPadding?: unknown; fontSize?: unknown; textColor?: unknown } } },
    // Satır o ay giriş/çıkış yaptıysa ad hücresi de o renkte yazılır. Verilmezse eski
    // davranış: isim siyah, "(Teknik Personel)" eki indigo.
    satirRengi?: [number, number, number],
  ) {
    const fullTxt = String(data.cell.raw ?? "");
    const marker = " (Teknik Personel)";
    const idx = fullTxt.lastIndexOf(marker);
    if (idx < 0) return;
    const namePart = fullTxt.slice(0, idx);
    const suffixPart = fullTxt.slice(idx);
    // Mevcut hücreyi dolgu rengiyle kapla (kenarlığı koru — 0.15mm inset)
    let fillRgb: [number, number, number] = [255, 255, 255];
    const fc = data.cell.styles.fillColor;
    if (Array.isArray(fc) && fc.length >= 3) fillRgb = [fc[0] as number, fc[1] as number, fc[2] as number];
    doc.setFillColor(fillRgb[0], fillRgb[1], fillRgb[2]);
    doc.rect(data.cell.x + 0.15, data.cell.y + 0.15, data.cell.width - 0.3, data.cell.height - 0.3, "F");
    // Padding'i hücreden çek (cellPadding sayı veya obje olabilir)
    const cp = data.cell.styles.cellPadding;
    let padLeft = 1.5;
    if (typeof cp === "number") padLeft = cp;
    else if (cp && typeof cp === "object" && "left" in cp) padLeft = (cp as { left: number }).left;
    const temelFont = (data.cell.styles.fontSize as number) ?? 8;
    // Sığdır: isim + ek toplam genişliği hücreye sığmıyorsa fontu oranla küçült (en az 5pt).
    const kullanilabilir = Math.max(1, data.cell.width - padLeft * 2);
    doc.setFontSize(temelFont);
    doc.setFont("helvetica", "normal");
    const wName = doc.getTextWidth(namePart);
    doc.setFont("helvetica", "bold");
    const wSuffix = doc.getTextWidth(suffixPart);
    const toplam = wName + wSuffix;
    const fontSize = toplam > kullanilabilir ? Math.max(5, temelFont * (kullanilabilir / toplam)) : temelFont;
    // baseline:"middle" → Y = cell.y + cell.height/2 (autoTable da aynı şekilde hizalar)
    const textY = data.cell.y + data.cell.height / 2;
    const nameX = data.cell.x + padLeft;
    doc.setFontSize(fontSize);
    // İSİM RENGİ hücrenin kendi rengidir, saf siyah DEĞİL. Önce 0,0,0 yazılıyordu ve
    // teknik personel adları tablonun geri kalanından koyu görünüyordu: autoTable'ın
    // "striped" temasında gövde yazısı gri (80,80,80), bu hücre ise elle çizildiği için
    // siyah kalıyordu. Bilerek yapılmış bir ayrım değildi, elle çizimin yan etkisiydi.
    const tc = data.cell.styles.textColor;
    const hucreRengi: [number, number, number] = Array.isArray(tc) && tc.length >= 3
      ? [tc[0] as number, tc[1] as number, tc[2] as number]
      : typeof tc === "number" ? [tc, tc, tc] : [80, 80, 80];
    doc.setFont("helvetica", satirRengi ? "bold" : "normal");
    doc.setTextColor(...(satirRengi ?? hucreRengi));
    doc.text(namePart, nameX, textY, { baseline: "middle" });
    const nameWidth = doc.getTextWidth(namePart);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...(satirRengi ?? [67, 56, 202] as [number, number, number]));
    doc.text(suffixPart, nameX + nameWidth, textY, { baseline: "middle" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(temelFont);
    doc.setTextColor(0, 0, 0);
  }

  /**
   * PDF'te gösterilen "gg.aa.yyyy" tarihi SEÇİLİ AYA mı düşüyor?
   * Bordroyu hangi ay için aldığını aramak zorunda kalmamak için, o ay içinde işe giren
   * ve işten çıkan personelin tarihi renklendirilir.
   * "Halen" gibi tarih olmayan değerler false döner.
   */
  const pdfSeciliAydaMi = (gosterilen: string) => {
    const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(gosterilen.trim());
    return !!m && `${m[3]}-${m[2]}` === seciliAy;
  };

  /**
   * Satır seçili ayda işe GİRDİYSE yeşil, ÇIKTIYSA kırmızı. İkisi de aynı aydaysa
   * kırmızı: çıkış sonraki olay, satırın son durumunu o anlatıyor.
   * Renk satırın tamamına uygulanır (ad, TC, görev, tarihler, gün) — bordronun hangi ay
   * için alındığı aranmadan görünsün diye.
   */
  const pdfSatirRengi = (r: { iseBaslama?: string; isenCikis?: string } | undefined):
    [number, number, number] | undefined => {
    if (!r) return undefined;
    if (pdfSeciliAydaMi(r.isenCikis ?? "")) return [220, 38, 38];
    if (pdfSeciliAydaMi(r.iseBaslama ?? "")) return [22, 163, 74];
    return undefined;
  };

  // PDF KOLON GENİŞLİKLERİ — TÜM tablolarda AYNI (mm). autoTable varsayılanı içeriğe göre
  // otomatik ölçüyordu: teknik personeli olan işte "Teknik Personel" sütunu genişliyor, olmayanda
  // daralıyor, sütunlar iş iş kayıyordu ve işler karşılaştırılamıyordu. Sabitlendi → her tablo
  // birebir aynı hizada. Toplam yatay A4 kullanılabilir genişliğe eşittir: 297 − 14 − 14 = 269 mm.
  //   Sira 12 · Ad Soyad 58 · TC 26 · Gorev 34 · Ise Baslama 22 · Isten Cikis 22 · Gun 12 · Teknik 44 · Not 39
  // Ad Soyad 58: en uzun gerçek isim + " (Teknik Personel)" eki 58,8 mm — 55 mm'lik iç alana
  // yalnız en uzun birkaç isim sığmaz, onlarda yazı ~%6 küçülür (bkz. pdfTeknikAdCiz).
  const PDF_KOL_SIRALI = {
    0: { cellWidth: 12 }, 1: { cellWidth: 58 }, 2: { cellWidth: 26 }, 3: { cellWidth: 34 },
    4: { cellWidth: 22 }, 5: { cellWidth: 22 }, 6: { cellWidth: 12 }, 7: { cellWidth: 44 },
    8: { cellWidth: 39 },
  } as const;
  // Alt özet tabloları "Sira" sütunu içermez → onun 12 mm'si Ad Soyad'a eklenir (58+12=70).
  // Böylece kalan sütunlar üstteki tablolarla AYNI x konumunda başlar.
  const PDF_KOL_OZET = {
    0: { cellWidth: 70 }, 1: { cellWidth: 26 }, 2: { cellWidth: 34 }, 3: { cellWidth: 22 },
    4: { cellWidth: 22 }, 5: { cellWidth: 12 }, 6: { cellWidth: 44 }, 7: { cellWidth: 39 },
  } as const;

  function exportPDF() {
    const rows = exportSantiyeBazli();
    if (rows.length === 0) { toast.error("İndirilecek kayıt yok."); return; }
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    doc.setFont("helvetica", "bold"); doc.setFontSize(14);
    doc.text(trAscii(`Bordro Raporu - ${ayLabel(seciliAy)}`), 14, 15);
    doc.setFont("helvetica", "normal"); doc.setFontSize(8);
    doc.text(`Olusturma: ${new Date().toLocaleDateString("tr-TR")}  |  Toplam: ${rows.length} kayit`, 14, 21);

    // Firma → Şantiye → Personel hiyerarşisi
    const firmaGruplari = new Map<string, Map<string, typeof rows>>();
    for (const r of rows) {
      if (!firmaGruplari.has(r.firmaAd)) firmaGruplari.set(r.firmaAd, new Map());
      const santiyeMap = firmaGruplari.get(r.firmaAd)!;
      if (!santiyeMap.has(r.santiyeAd)) santiyeMap.set(r.santiyeAd, []);
      santiyeMap.get(r.santiyeAd)!.push(r);
    }

    // hex (#RRGGBB) → [r,g,b] tuple. Geçersiz ise default lacivert.
    const hexToRgb = (hex: string | null | undefined): [number, number, number] => {
      if (!hex) return [30, 58, 95];
      const h = hex.replace("#", "").trim();
      if (!/^[0-9a-fA-F]{6}$/.test(h)) return [30, 58, 95];
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    };
    // Renk açıksa siyah, koyuysa beyaz yazı
    const yaziRengi = (rgb: [number, number, number]): [number, number, number] => {
      const [r, g, b] = rgb;
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      return lum > 0.6 ? [0, 0, 0] : [255, 255, 255];
    };
    // Renk için soft alternate satır rengi (firmanın renginin %92 açık tonu)
    const altSatirRengi = (rgb: [number, number, number]): [number, number, number] => {
      const [r, g, b] = rgb;
      // Beyaza yaklaştır
      return [Math.round(r + (255 - r) * 0.88), Math.round(g + (255 - g) * 0.88), Math.round(b + (255 - b) * 0.88)];
    };

    let cursorY = 25;
    const pageHeight = doc.internal.pageSize.getHeight();
    for (const [firmaAd, santiyeMap] of firmaGruplari) {
      const firmaToplamKisi = Array.from(santiyeMap.values()).reduce((s, l) => s + l.length, 0);
      const firmaToplamGun = Array.from(santiyeMap.values()).flat().reduce((s, r) => s + r.gun, 0);

      // Firmanın özel rengini al (Yönetim > Firmalar'dan ayarlanan)
      const firma = firmalar.find((f) => f.firma_adi === firmaAd);
      const firmaRgb = hexToRgb(firma?.renk);
      const firmaYazi = yaziRengi(firmaRgb);
      const altRgb = altSatirRengi(firmaRgb);

      // Yeni sayfaya geçmek gerekirse
      if (cursorY > pageHeight - 40) {
        doc.addPage();
        cursorY = 15;
      }

      // Firma başlığı (firmanın kendi renginde)
      doc.setFillColor(firmaRgb[0], firmaRgb[1], firmaRgb[2]);
      doc.rect(14, cursorY - 4, doc.internal.pageSize.getWidth() - 28, 7, "F");
      doc.setFont("helvetica", "bold"); doc.setFontSize(11);
      doc.setTextColor(firmaYazi[0], firmaYazi[1], firmaYazi[2]);
      doc.text(trAscii(`FIRMA: ${firmaAd}  (${santiyeMap.size} is, ${firmaToplamKisi} kisi, ${firmaToplamGun} gun)`), 17, cursorY + 1);
      doc.setTextColor(0, 0, 0);
      cursorY += 8;

      for (const [santiyeAd, list] of santiyeMap) {
        const sToplam = list.reduce((s, r) => s + r.gun, 0);
        cursorY += 7; // iş grupları arası boşluk — çerçeveyle birlikte grupları ayırır
        // Sayfa kontrolü
        if (cursorY > pageHeight - 30) {
          doc.addPage();
          cursorY = 15;
        }
        // İŞ ADI başlığı — açık gri bant → her iş grubu net bir bölüm başlığıyla başlar.
        // Bandın ALT kenarı tablonun başlangıcı olur: ikisi arasında boşluk kalırsa iş adı
        // ayrı bir öğe gibi duruyor, tabloyla aynı gruba ait olduğu anlaşılmıyordu.
        // Bant ve tablo AYNI renkte çerçeveyle çevrilir: iki öğe tek blok gibi okunur ve
        // alt alta gelen işler birbirine karışmaz. Çerçeve rengi firmanın rengi, böylece
        // hangi işin hangi firmaya ait olduğu da bir bakışta belli olur.
        doc.setFillColor(226, 232, 240);
        doc.setDrawColor(firmaRgb[0], firmaRgb[1], firmaRgb[2]);
        doc.setLineWidth(0.05); // belli belirsiz: grubu çevreler ama göze batmaz
        doc.rect(14, cursorY - 4, doc.internal.pageSize.getWidth() - 28, 6, "FD");
        const bantAlt = cursorY + 2;
        // İş adı bir punto büyük ve koyu: grup başlığı, altındaki tablo metninden ayrışsın.
        //
        // Dikey ORTALAMA: bant cursorY−4'ten 6 mm yüksekliğinde, yani ortası cursorY−1.
        // 10 pt yazının büyük harf yüksekliği ~2,5 mm; taban çizgisi ortanın 1,25 mm
        // altına konur ki harf gövdesi bandın tam ortasına otursun. Önce cursorY+1,2'ydi
        // ve yazı alt kenara yapışıyordu.
        doc.setFont("helvetica", "bold"); doc.setFontSize(10);
        doc.setTextColor(12, 28, 52);
        doc.text(trAscii(`${santiyeAd}  (${list.length} kisi, ${sToplam} gun)`), 17, cursorY - 1 + 1.25);
        doc.setTextColor(0, 0, 0);
        cursorY += 3;
        // ATANMAMIŞ teknik personel rolleri — şantiye başlığı altında kursiv kırmızı satır.
        // Key format'i "isim#index" şeklinde ve isimler İÇİNDE virgül olabileceği için
        // ham `,` split yapılmaz, regex ile "anyChars#digits" pattern'i aranır.
        // Excel'deki ile aynı gerekçe: ekran listesinde olmayan (gizli ya da primi süren
        // geçici kabullü) işin teknik personel listesi de bulunabilsin diye tüm şantiyeler.
        const santiyeKayitPdf = santiyeler.find((s) => s.id === list[0]?.santiyeId);
        const teknikIsimlerPdf = santiyeKayitPdf?.teknik_personeller ?? [];
        const santiyeIdPdf = list[0]?.santiyeId ?? "";
        const atanmisKeylerPdf = new Set<string>();
        for (const r of teknikKayitlari) {
          if (r.santiye_id !== santiyeIdPdf || !r.is_teknik || !r.teknik_isim) continue;
          const matches = Array.from(r.teknik_isim.matchAll(/(.+?)#(\d+)(?:,\s*|$)/g));
          if (matches.length > 0) {
            for (const m of matches) {
              atanmisKeylerPdf.add(`${m[1].trim()}#${m[2]}`);
            }
          } else {
            const ham = r.teknik_isim.trim();
            const idx = teknikIsimlerPdf.findIndex((isim) => isim === ham);
            if (idx >= 0) atanmisKeylerPdf.add(`${ham}#${idx}`);
          }
        }
        const bostaRollerPdf: string[] = [];
        teknikIsimlerPdf.forEach((isim, idx) => {
          if (!atanmisKeylerPdf.has(`${isim}#${idx}`)) bostaRollerPdf.push(isim);
        });
        if (bostaRollerPdf.length > 0) {
          doc.setFont("helvetica", "italic"); doc.setFontSize(8);
          doc.setTextColor(185, 28, 28); // kırmızı (atanmamış = dikkat)
          doc.text(trAscii(`  Atanmamis Teknik Personel: ${bostaRollerPdf.join(", ")}`), 17, cursorY + 3);
          doc.setTextColor(0, 0, 0);
          doc.setFont("helvetica", "normal");
          cursorY += 5;
        }
        autoTable(doc, {
          // Atanmamış teknik personel satırı varsa araya o giriyor, bitişiklik bozulur;
          // yoksa tablo doğrudan bandın alt kenarından başlar.
          startY: bostaRollerPdf.length > 0 ? cursorY + 1 : bantAlt,
          head: [["Sira", "Ad Soyad", "TC", "Gorev", "Ise Baslama", "Isten Cikis", "Gun", "Teknik Personel", "Not"]],
          body: list.map((r, i) => [
            String(i + 1),
            trAscii(r.isTeknik ? `${r.adSoyad} (Teknik Personel)` : r.adSoyad),
            r.tc,
            trAscii(r.gorev),
            r.iseBaslama,
            r.isenCikis,
            String(r.gun),
            trAscii(r.teknikIsim ?? ""),
            trAscii(r.not),
          ]),
          // textColor siyah: autoTable'ın "striped" teması gövdeyi gri (80,80,80) yazıyor,
          // bordro çıktısında soluk duruyordu. Çalışılmayan dönem grisi, o ay giriş/çıkış
          // yeşil/kırmızısı bunu hücre bazında ezmeye devam ediyor.
          // valign "middle": autoTable varsayılanı "top". Ad sütunu ortalı görünüyordu
          // çünkü o hücre "(Teknik Personel)" rozeti için elle, ortalanmış biçimde yeniden
          // çiziliyor (pdfTeknikAdCiz); diğer sütunlar üstte kalınca satır kayık duruyordu.
          styles: { fontSize: 8, cellPadding: 1.5, valign: "middle", textColor: [0, 0, 0] },
          // Tablonun dış çerçevesi bandınkiyle aynı — ikisi tek kutu olur.
          tableLineWidth: 0.05,
          tableLineColor: firmaRgb,
          headStyles: {
            fillColor: firmaRgb,
            textColor: firmaYazi,
          },
          alternateRowStyles: { fillColor: altRgb },
          margin: { left: 14, right: 14 },
          tableWidth: 269,                 // sayfa genişliğine sabitle (içeriğe göre daralmasın)
          columnStyles: PDF_KOL_SIRALI,    // TÜM işlerde aynı sütun genişliği
          didParseCell: (data) => {
            if (data.section !== "body") return;
            // Çalışılmayan dönem satırları → gri + italik (gözden kaçmasın).
            if (list[data.row.index]?.calisilmayan) {
              data.cell.styles.textColor = [148, 163, 184];
              data.cell.styles.fontStyle = "italic";
            }
            // SEÇİLİ AYDA giriş/çıkış → satırın kimlik sütunları renklenir:
            // 1 Ad Soyad · 2 TC · 3 Görev · 4 İşe Başlama · 5 İşten Çıkış · 6 Gün.
            // Sıra, Teknik Personel ve Not sütunları dışarıda. Çalışılmayan dönem
            // grisinden SONRA uygulanır ki onu ezebilsin.
            const satirRenk = pdfSatirRengi(list[data.row.index]);
            if (satirRenk && data.column.index >= 1 && data.column.index <= 6) {
              data.cell.styles.textColor = satirRenk;
              data.cell.styles.fontStyle = "bold";
            }
          },
          // "(Teknik Personel)" suffix'ini SADECE kalın + indigo yap (isim normal kalır).
          // Hücre çizildikten sonra overdraw: önce dolgu rengiyle üzerini kapat,
          // sonra metni iki parça halinde elle çiz. autoTable ile aynı baseline + padding.
          didDrawCell: (data) => {
            if (data.section !== "body" || data.column.index !== 1) return;
            // Ad hücresi üzerine elle çiziliyor; satır renkliyse o renkle yazılmalı,
            // yoksa renk yalnız ad sütununda kaybolurdu.
            pdfTeknikAdCiz(doc, data, pdfSatirRengi(list[data.row.index]));
          },
        });
        // @ts-expect-error autoTable lastAutoTable typing
        cursorY = (doc as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 4;
      }
      cursorY += 4;
    }

    // En altta: 30 günü aşan personel uyarı tablosu
    const otuzAsanlar = otuzGununAsanlar();
    if (otuzAsanlar.length > 0) {
      // Yeterli yer yoksa yeni sayfa
      if (cursorY > pageHeight - 40) {
        doc.addPage();
        cursorY = 15;
      } else {
        cursorY += 4;
      }
      // Siyah başlık bandı
      doc.setFillColor(0, 0, 0);
      doc.rect(14, cursorY, doc.internal.pageSize.getWidth() - 28, 7, "F");
      doc.setFont("helvetica", "bold"); doc.setFontSize(10);
      doc.setTextColor(255, 255, 255);
      doc.text(
        trAscii(`${ayBuyukLabel(seciliAy)} AYINDA SIGORTALILIK SURESI 30 GUNU GECEN PERSONEL LISTESI`),
        17, cursorY + 5,
      );
      doc.setTextColor(0, 0, 0);
      // Bant 7 mm; tablo tam alt kenarından başlasın (önce 2 mm boşluk kalıyordu).
      cursorY += 7;
      autoTable(doc, {
        startY: cursorY,
        head: [["Ad Soyad", "TC", "Gorev", "Ise Baslama", "Isten Cikis", "Gun", "Teknik Personel", "Not"]],
        body: otuzAsanlar.map((r) => [
          trAscii(r.isTeknik ? `${r.adSoyad} (Teknik Personel)` : r.adSoyad),
          r.tc,
          trAscii(r.gorev),
          r.iseBaslama,
          r.isenCikis,
          String(r.toplamGun),
          trAscii(r.teknikIsim ?? ""),
          trAscii(r.not),
        ]),
        styles: { fontSize: 8, cellPadding: 1.5, valign: "middle", textColor: [0, 0, 0] },
        headStyles: { fillColor: [50, 50, 50], textColor: 255 },
        alternateRowStyles: { fillColor: [245, 245, 245] },
        margin: { left: 14, right: 14 },
        tableWidth: 269,
        columnStyles: PDF_KOL_OZET,
        // 30 günü aşanlar — ad sütunu index 0; autoTable ile aynı baseline + padding kullan
        didDrawCell: (data) => {
          if (data.section !== "body" || data.column.index !== 0) return;
          pdfTeknikAdCiz(doc, data);
        },
      });
      // @ts-expect-error autoTable lastAutoTable typing
      cursorY = (doc as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 4;
    }

    // En altta: EKSİK GÜN yatan personel listesi
    const otuzAltindakiler = otuzGununAltinda();
    if (otuzAltindakiler.length > 0) {
      if (cursorY > pageHeight - 40) {
        doc.addPage();
        cursorY = 15;
      } else {
        cursorY += 4;
      }
      // Lacivert başlık bandı (üstteki 30 üstü siyahtı, ayırt etmek için)
      doc.setFillColor(30, 58, 95);
      doc.rect(14, cursorY, doc.internal.pageSize.getWidth() - 28, 7, "F");
      doc.setFont("helvetica", "bold"); doc.setFontSize(10);
      doc.setTextColor(255, 255, 255);
      doc.text(
        trAscii(`${ayBuyukLabel(seciliAy)} AYINDA EKSIK GUN YATAN PERSONEL LISTESI`),
        17, cursorY + 5,
      );
      doc.setTextColor(0, 0, 0);
      // Bant 7 mm; tablo tam alt kenarından başlasın (önce 2 mm boşluk kalıyordu).
      cursorY += 7;
      autoTable(doc, {
        startY: cursorY,
        head: [["Ad Soyad", "TC", "Gorev", "Ise Baslama", "Isten Cikis", "Gun", "Teknik Personel", "Not"]],
        body: otuzAltindakiler.map((r) => [
          trAscii(r.isTeknik ? `${r.adSoyad} (Teknik Personel)` : r.adSoyad),
          r.tc,
          trAscii(r.gorev),
          r.iseBaslama,
          r.isenCikis,
          String(r.toplamGun),
          trAscii(r.teknikIsim ?? ""),
          trAscii(r.not),
        ]),
        styles: { fontSize: 8, cellPadding: 1.5, valign: "middle", textColor: [0, 0, 0] },
        headStyles: { fillColor: [59, 92, 126], textColor: 255 },
        alternateRowStyles: { fillColor: [240, 244, 248] },
        margin: { left: 14, right: 14 },
        tableWidth: 269,
        columnStyles: PDF_KOL_OZET,
        didDrawCell: (data) => {
          if (data.section !== "body" || data.column.index !== 0) return;
          pdfTeknikAdCiz(doc, data);
        },
      });
    }

    doc.save(`bordro-${seciliAy}.pdf`);
  }

  // Personel ekle
  async function personelEkle() {
    if (!yEkle) { toast.error("Ekleme yetkiniz yok."); return; }
    if (!ekleAd.trim()) { toast.error("Ad soyad gerekli"); return; }
    if (!ekleTc.trim() || ekleTc.length !== 11) { toast.error("11 haneli TC gerekli"); return; }
    if (!ekleCepTelefon.trim()) { toast.error("Cep telefonu zorunlu"); return; }
    if (!ekleMeslek.trim()) { toast.error("Meslek zorunlu"); return; }
    if (!ekleOgrenim.trim()) { toast.error("Öğrenim durumu zorunlu"); return; }
    setKaydetYukleniyor(true);
    try {
      // Admin'se ekleTarih (eski tarih girebilir), değilse her zaman bugün
      const buGun = yerelBugun();
      const kullanilanTarih = isYonetici && ekleTarih ? ekleTarih : buGun;
      const yeni = await insertBordroPersonel({
        ad_soyad: formatKisiAdi(ekleAd),
        tc_kimlik_no: ekleTc.trim(),
        gorev: null,
        meslek: ekleMeslek || null,
        ogrenim_durumu: ekleOgrenim || null,
        santiye_id: ekleSantiye || null,
        maas: null,
        izin_hakki: null,
        mesai_ucreti_var: false,
        ise_giris_tarihi: kullanilanTarih,
        ev_telefon: null,
        cep_telefon: ekleCepTelefon.trim() || null,
        durum: "aktif",
        pasif_tarihi: null,
      });
      // NOT: personel_santiye (puantaj ataması) BİLEREK YAZILMIYOR — bordro takibi ile puantaj
      // birbirinden BAĞIMSIZDIR (kullanıcı isteği, 14.07.2026): bordrodan eklenen taşeron personel
      // puantaja otomatik DÜŞMEZ. Puantaja girmesi gerekiyorsa oradan ayrıca atanır.
      // Teknik personel işaretliyse personel_teknik tablosuna İSİMLİ kayıt aç: şantiyenin
      // BOŞTAKİ ilk rolü otomatik atanır (rozet/PDF teknik sayımı isimli kayıt ister; yalnız
      // bayrak yazılınca kişi teknik GÖRÜNMÜYORDU). Rol listesi tanımsızsa null (eski model).
      // Kalan slot yoksa atla (kullanıcı dialog açıkken araya başka kayıt sıkışmış olabilir)
      if (ekleTeknik && ekleSantiye && yeni?.id) {
        const kalan = teknikKalanSlot(ekleSantiye);
        if (kalan > 0) {
          const rol = bosTeknikRolKeyleri(ekleSantiye)[0] ?? null;
          try {
            await setPersonelTeknikSantiye(yeni.id, ekleSantiye, true, rol);
          } catch (tknErr) {
            console.warn("Teknik personel kaydı başarısız:", tknErr);
          }
        } else {
          toast(`Teknik personel kontenjanı dolu, rozet eklenmedi.`, { icon: "ℹ️" });
        }
      }
      toast.success("Personel eklendi (mail kuyruğa eklendi)");
      // Mail kuyruğuna ekle
      const santiyeAd = ekleSantiye ? santiyeler.find((s) => s.id === ekleSantiye)?.is_adi : undefined;
      await kuyrugaEkle({ tip: "giris", personel: yeni, santiyeAd, santiyeId: ekleSantiye || undefined });
      // Kapat + reload
      setEkleAcik(false);
      setEkleAd(""); setEkleTc(""); setEkleGorev(""); setEkleMeslek(""); setEkleOgrenim("");
      setEkleSantiye(""); setEkleTarih(yerelBugun()); setEkleCepTelefon("");
      setEkleTeknik(false);
      await loadData();
    } catch (err) {
      toast.error(`Hata: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setKaydetYukleniyor(false);
    }
  }

  // İşten çıkar — kullanıcı tarafından seçilen tarih ile.
  // Admin (isYonetici): herhangi bir tarih girebilir.
  // Diğer kullanıcılar: bugünden GERIYE_DONUK_GUN gün geri.
  async function cikisYap() {
    // İşten çıkarma = atama kaydının bitiş tarihini yazmak → DÜZENLEME yetkisi
    if (!yDuzenle) { toast.error("Düzenleme yetkiniz yok."); return; }
    if (!cikisOnay) return;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const secilenTarih = new Date(cikisTarih + "T00:00:00");
    if (isNaN(secilenTarih.getTime())) { toast.error("Geçerli bir tarih girin"); return; }
    if (!isYonetici) {
      const minTarih = new Date(today); minTarih.setDate(minTarih.getDate() - GERIYE_DONUK_GUN);
      if (secilenTarih > today) { toast.error("Çıkış tarihi gelecek olamaz"); return; }
      if (secilenTarih < minTarih) { toast.error(`Çıkış tarihi en fazla ${GERIYE_DONUK_GUN} gün geriye olabilir`); return; }
    }
    try {
      // ŞANTİYE BAZLI çıkış: SADECE bu personelin BU ŞANTİYEDEKİ açık atamasını kapat.
      // Personel başka şantiyelerde aktifse onlar etkilenmez.
      const { personel, santiyeId } = cikisOnay;
      const oldSantiyeAd = santiyeler.find((s) => s.id === santiyeId)?.is_adi;
      const supabase = (await import("@/lib/supabase/client")).createClient();
      const { error } = await supabase
        .from("personel_atama_gecmisi")
        .update({ bitis_tarihi: cikisTarih })
        .eq("personel_id", personel.id)
        .eq("santiye_id", santiyeId)
        .is("bitis_tarihi", null);
      if (error) throw error;
      toast.success(`${personel.ad_soyad} ${oldSantiyeAd ?? ""} şantiyesinden çıkarıldı (${cikisTarih}, mail kuyruğa)`);
      const bosalanRol = teknikRolAdi(personel.id, santiyeId);
      if (bosalanRol) {
        toast.error(`TEKNİK PERSONEL BOŞTA: ${oldSantiyeAd ?? "şantiye"} — "${bosalanRol}" rolü boş kaldı, yerine atama yapın.`,
          { duration: 12000 });
      }
      // ÖNEMLİ: DB'ye yazılan ASIL tarihi (cikisTarih) kuyruğa ilet — revert için gerekli.
      await kuyrugaEkle({ tip: "cikis", personel, onceSantiyeAd: oldSantiyeAd, onceSantiyeId: santiyeId, tarih: cikisTarih });
      setCikisOnay(null);
      setCikisTarih(yerelBugun());
      await loadData();
    } catch (err) {
      toast.error(`Hata: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // İşe geri al
  async function geriAlYap() {
    if (!yEkle) { toast.error("Ekleme yetkiniz yok."); return; }
    if (!geriAlPersonel || !geriAlSantiye) return;
    // Hedef şantiyede personel zaten aktif (sigortalı) ise engelle
    const hedefteAktif = atamalar.some(
      (a) => a.personel_id === geriAlPersonel.id && a.santiye_id === geriAlSantiye && !a.bitis_tarihi,
    );
    if (hedefteAktif) {
      const hedefAd = santiyeler.find((s) => s.id === geriAlSantiye)?.is_adi ?? "bu şantiye";
      toast.error(`${geriAlPersonel.ad_soyad} ${hedefAd} şantiyesinde zaten sigortalı, geri alınamaz.`);
      return;
    }
    try {
      const girisTarih = await iseGeriAl(geriAlPersonel.id, geriAlSantiye);
      const yeniSantiyeAd = santiyeler.find((s) => s.id === geriAlSantiye)?.is_adi;
      toast.success(`${geriAlPersonel.ad_soyad} işe geri alındı (${girisTarih}, mail kuyruğa)`);
      await kuyrugaEkle({ tip: "giris", personel: geriAlPersonel, santiyeAd: yeniSantiyeAd, santiyeId: geriAlSantiye, tarih: girisTarih });
      setGeriAlPersonel(null); setGeriAlSantiye("");
      await loadData();
    } catch (err) {
      toast.error(`Hata: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Drag-drop
  function onDragStart(personelId: string, kaynakSantiyeId?: string) {
    if (isReadOnly) return;
    setDragPersonelId(personelId);
    setDragSourceSantiyeId(kaynakSantiyeId ?? null);
  }
  function onDragOver(e: React.DragEvent, key: string) {
    if (isReadOnly) return;
    e.preventDefault();
    setDragOverKey(key);
  }
  function onDragLeave() {
    setDragOverKey(null);
  }
  async function onDrop(e: React.DragEvent, hedefKey: string) {
    e.preventDefault();
    setDragOverKey(null);
    if (isReadOnly) return;
    if (!yDuzenle && !yEkle) { toast.error("Yetkiniz yok."); return; }
    if (!dragPersonelId) return;
    const personel = personeller.find((p) => p.id === dragPersonelId);
    if (!personel) { setDragPersonelId(null); return; }

    // Bordro durumu: SADECE atama_gecmisi'nden türetilir.
    const personelAtamalari = atamalar.filter((a) => a.personel_id === personel.id);
    const aktifAtama = personelAtamalari.find((a) => !a.bitis_tarihi);
    const aktifSantiyeId = aktifAtama?.santiye_id ?? null;
    const bordroDurum: "aktif" | "pasif" | "atanmamis" = aktifAtama
      ? "aktif"
      : (personelAtamalari.length > 0 ? "pasif" : "atanmamis");

    // Aynı sütuna düşürdüyse iptal
    if (bordroDurum === "pasif" && hedefKey === PASIF_KEY) { setDragPersonelId(null); return; }
    if (aktifSantiyeId === hedefKey) { setDragPersonelId(null); return; }
    if (bordroDurum === "atanmamis" && hedefKey === ATANMAMIS_KEY) { setDragPersonelId(null); return; }

    // Hedef şantiyede personel zaten sigortalı (aktif atama) mı? → transfer ENGELLE
    if (hedefKey !== PASIF_KEY && hedefKey !== ATANMAMIS_KEY) {
      const hedefteAktif = atamalar.some(
        (a) => a.personel_id === personel.id && a.santiye_id === hedefKey && !a.bitis_tarihi,
      );
      if (hedefteAktif) {
        const hedefAd = santiyeler.find((s) => s.id === hedefKey)?.is_adi ?? "bu şantiye";
        toast.error(`${personel.ad_soyad} ${hedefAd} şantiyesinde zaten sigortalı, transfer yapılamaz.`);
        setDragPersonelId(null);
        setDragSourceSantiyeId(null);
        return;
      }
    }

    try {
      if (hedefKey === PASIF_KEY) {
        // İşten çıkar (drag ile) — SADECE drag kaynağı şantiyedeki atamayı kapat
        const kaynakSantiyeId = dragSourceSantiyeId ?? aktifSantiyeId;
        if (kaynakSantiyeId) {
          setCikisOnay({ personel, santiyeId: kaynakSantiyeId });
        }
        setDragPersonelId(null);
        setDragSourceSantiyeId(null);
        return;
      }
      if (hedefKey === ATANMAMIS_KEY) {
        // Atamayı kaldır — santiye_id null + aktif atamayı kapat
        toast("Atanmamış sütununa transfer desteklenmiyor. Çöp ikonu ile işten çıkarın.", { icon: "⚠️" });
        setDragPersonelId(null);
        return;
      }
      // Şantiye transferi / yeni atama
      // ÖNEMLİ: dragSourceSantiyeId — kullanıcının SÜRÜKLEDİĞİ kart hangi şantiyedeydi.
      // Personel birden fazla şantiyede aktif olabilir, sadece SÜRÜKLENEN kaynak şantiyedeki
      // atama kapanır. Diğer şantiyelerdeki aktif atamalar DOKUNULMADAN korunur.
      const kaynakSantiyeId = dragSourceSantiyeId ?? aktifSantiyeId ?? undefined;
      const onceSantiyeAd = kaynakSantiyeId
        ? santiyeler.find((s) => s.id === kaynakSantiyeId)?.is_adi
        : undefined;
      const yeniSantiyeAd = santiyeler.find((s) => s.id === hedefKey)?.is_adi;
      if (bordroDurum === "pasif" || bordroDurum === "atanmamis") {
        // Pasif veya atanmamış → yeni atama aç (giriş maili)
        const girisTarih = await iseGeriAl(personel.id, hedefKey);
        await kuyrugaEkle({ tip: "giris", personel, santiyeAd: yeniSantiyeAd, santiyeId: hedefKey, tarih: girisTarih });
      } else {
        // ŞANTİYE-BAZLI: sadece sürüklenen kaynak şantiyedeki atamayı kapat
        const r = await transferEt(personel.id, hedefKey, undefined, kaynakSantiyeId);
        await kuyrugaEkle({ tip: "transfer", personel, santiyeAd: yeniSantiyeAd, onceSantiyeAd, santiyeId: hedefKey, onceSantiyeId: kaynakSantiyeId, tarih: r.giris, cikisTarih: r.cikis });
      }
      toast.success(`${personel.ad_soyad} → ${yeniSantiyeAd} (mail kuyruğa)`);
      await loadData();
    } catch (err) {
      toast.error(`Transfer hatası: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setDragPersonelId(null);
    }
  }

  // Kart bileşeni
  function PersonelKart({ p, sutunKey }: { p: Personel; sutunKey: string }) {
    const ozelGun = sutunKey !== PASIF_KEY && sutunKey !== ATANMAMIS_KEY
      ? gunMap.get(p.id)?.get(sutunKey) ?? 0
      : 0;
    // Bu sütun için en son aktif/güncel atamanın baslangic_tarihi'ni bul.
    // (Personel A→B transfer edildiyse B'deki başlangıç = transfer tarihi.)
    let iseBaslama: string | null = null;
    if (sutunKey !== PASIF_KEY && sutunKey !== ATANMAMIS_KEY) {
      const matches = atamalar
        .filter((a) => a.personel_id === p.id && a.santiye_id === sutunKey)
        .sort((a, b) => b.baslangic_tarihi.localeCompare(a.baslangic_tarihi));
      if (matches.length > 0) iseBaslama = matches[0].baslangic_tarihi;
    }
    const formatTr = (d: string) => {
      const dt = new Date(d + "T00:00:00");
      return isNaN(dt.getTime()) ? d : dt.toLocaleDateString("tr-TR");
    };
    const inPasifCol = sutunKey === PASIF_KEY;
    const inAtanmamisCol = sutunKey === ATANMAMIS_KEY;
    // ÇALIŞILMAYAN DÖNEM: dönem BAŞLADIYSA personel gri+italik (başlangıç gününe kadar normal).
    const santiyeKart = !inPasifCol && !inAtanmamisCol ? santiyeler.find((s) => s.id === sutunKey) : undefined;
    const donemDisi = calisilmayanBasladiMi(santiyeKart?.calisilmayan_bas, santiyeKart?.calisilmayan_bit, seciliAy);
    // Bordro durumu, atama_gecmisi'ne göre — personel.durum'a bakılmaz.
    // Pasif sütununda gri görünüm uygulanır; diğer sütunlarda normal renk.
    const grileştir = inPasifCol && !isReadOnly;
    // Aktif şantiye sütununda → "Çıkar" butonu (atamayı kapat) — yDuzenle ister
    //   (atama bitiş tarihi yazma → düzenleme niteliği, silme değil)
    // PASIF sütununda → "İşe Geri Al" butonu (yeni atama aç) — yEkle ister
    const showCikis = !inPasifCol && !inAtanmamisCol && yDuzenle;
    const showGeriAl = inPasifCol && yEkle;
    // Sürüklenebilir: yDuzenle veya yEkle yetkisi gerekli — drag transfer/atama yapar
    const sürüklenebilir = !isReadOnly && (yDuzenle || yEkle);
    // Tıklayınca gün düzenle dialog (atama tarihi yok ise dialogda yeni ekleme açılır)
    // yDuzenle veya yEkle gerekli (atama düzenleme/oluşturma)
    const tiklanabilir = !isReadOnly && !inPasifCol && !inAtanmamisCol && (yDuzenle || yEkle);
    // Mouse ile yakalanmayı engelleyen iç text seçimini bastırmak için select-none
    return (
      <div
        draggable={sürüklenebilir}
        onDragStart={(e) => {
          if (!sürüklenebilir) return;
          // Drag verisi (gerekli değil ama bazı tarayıcılarda drag tetiklemesi için)
          try { e.dataTransfer.setData("text/plain", p.id); } catch { /* sessiz */ }
          onDragStart(p.id, sutunKey);
        }}
        onDoubleClick={(e) => {
          // Buton üzerindeki çift tıklamaları yakala değil
          if ((e.target as HTMLElement).closest("button")) return;
          if (tiklanabilir) {
            setGunEdit({ personel: p, santiyeId: sutunKey });
          }
        }}
        title={sürüklenebilir ? "Tek tıklayıp sürükle: taşıma · Çift tıkla: gün düzenle" : ""}
        className={`bg-white border border-gray-200 rounded-md p-2 mb-2 shadow-sm hover:shadow-md hover:border-blue-300 transition-all select-none ${
          sürüklenebilir ? "cursor-grab active:cursor-grabbing" : "cursor-default"
        } ${dragPersonelId === p.id ? "opacity-50" : ""} ${grileştir ? "solgun-satir opacity-70 grayscale" : ""} ${donemDisi ? "italic opacity-70 bg-gray-50" : ""}`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0">
            <div className={`font-semibold text-sm truncate flex items-center gap-1 flex-wrap ${donemDisi ? "text-gray-400" : "text-[#1E3A5F]"}`}>
              <span className="truncate" title={donemDisi ? "Çalışılmayan dönem — bu şantiyede bu ay çalışılmıyor" : undefined}>{p.ad_soyad}</span>
              {p.personel_tipi === "taseron" && (
                <span className="text-[8px] bg-amber-100 text-amber-700 px-1 py-0.5 rounded font-bold flex-shrink-0">TŞ</span>
              )}
              {/* Şantiye-bazlı: rozet sadece bu sütundaki şantiyede teknikse görünür */}
              {teknikPersonelMap.get(p.id)?.has(sutunKey) && (() => {
                const isim = teknikIsimMap.get(`${p.id}|${sutunKey}`);
                return (
                  <span className="text-[8px] bg-indigo-100 text-indigo-700 px-1 py-0.5 rounded font-bold flex-shrink-0" title={isim ? `Teknik Personel: ${isim}` : "Teknik Personel"}>
                    Teknik Personel
                  </span>
                );
              })()}
            </div>
            {p.meslek && <div className="text-[10px] text-gray-500 truncate">{p.meslek}</div>}
            {p.tc_kimlik_no && <div className="text-[10px] font-mono text-gray-400"><TcGosterim tc={p.tc_kimlik_no} tamGorebilir={tcTamGorebilir} /></div>}
            {iseBaslama && (
              <div className="text-[9px] text-gray-400 mt-0.5">
                İşe başlama: {formatTr(iseBaslama)}
              </div>
            )}
            {ozelGun > 0 && (
              <div className="mt-1 inline-flex items-center gap-1 text-[10px] bg-emerald-50 text-emerald-700 px-1.5 py-0.5 rounded font-semibold">
                {ozelGun} gün
              </div>
            )}
          </div>
          {!isReadOnly && (showCikis || showGeriAl) && (
            <div className="flex flex-col gap-0.5">
              {showCikis && (
                <button
                  type="button"
                  onClick={() => setCikisOnay({ personel: p, santiyeId: sutunKey })}
                  title="Bu şantiyeden işten çıkar (diğer şantiyelerdeki atamaları etkilemez)"
                  className="p-1 text-red-500 hover:bg-red-50 rounded"
                >
                  <Trash2 size={12} />
                </button>
              )}
              {showGeriAl && (
                <button
                  type="button"
                  onClick={() => { setGeriAlPersonel(p); setGeriAlSantiye(""); }}
                  title="İşe geri al"
                  className="p-1 text-emerald-500 hover:bg-emerald-50 rounded"
                >
                  <UserPlus size={12} />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  // Yukarıdaki üç bileşen (SantiyeAccordion / PersonelTablo / PersonelSatir) modül
  // düzeyinde duruyor — gövdelerinde kullandıkları her şey buradan geçiyor.
  // Eskiden bileşenler bu noktada TANIMLIYDI ve her render'da kimlikleri değiştiği için
  // React bütün listeyi söküp yeniden kuruyordu (bkz. BordroCtx açıklaması).
  const altCtx: BordroCtx = {
    seciliAy, santiyeler, atamalar, manuelGunler, brutUcretGecmisi, gunlukUcretler,
    primMap, sonHakedisMap, iscilikBitimMap, gunMap, naturalGunMap, aktifSantiyeMap,
    teknikPersonelMap, teknikIsimMap, personelAySonuToplamMap, personelAyTavanMap,
    personelEfektifToplamMap, selectedKeys, tahminiFFKapali,
    isReadOnly, yEkle, yDuzenle, tcTamGorebilir, kartMenuAcildiRef,
    bordroToplamForSantiye, yatmasiGerekenFor, otuzuDolduramiyorMu, santiyeAdiKisa,
    toggleSecim, setBilgiSantiyeId, setTahminiFFKapali,
    setCikisOnay, setGeriAlPersonel, setGeriAlSantiye, setGunEdit,
  };

  function Sutun({ key_, baslik, renk, count, children, onPlus }: {
    key_: string; baslik: string; renk: string; count: number;
    children: React.ReactNode;
    onPlus?: () => void;
  }) {
    const aktifDrop = dragOverKey === key_;
    return (
      <div
        onDragOver={(e) => onDragOver(e, key_)}
        onDragLeave={onDragLeave}
        onDrop={(e) => onDrop(e, key_)}
        className={`flex-shrink-0 w-64 bg-gray-50 rounded-lg border-2 ${
          aktifDrop ? "border-blue-400 bg-blue-50" : "border-gray-200"
        } transition-colors`}
      >
        <div className="px-3 py-2 border-b border-gray-200 sticky top-0 bg-gray-50 rounded-t-lg z-10" style={{ borderTopColor: renk, borderTopWidth: 3 }}>
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-[#1E3A5F] truncate" title={baslik}>{baslik}</h3>
            <div className="flex items-center gap-1.5 flex-shrink-0">
              <span className="text-[10px] bg-white border border-gray-300 px-1.5 py-0.5 rounded-full font-semibold text-gray-600">
                {count}
              </span>
              {onPlus && !isReadOnly && yEkle && (
                <button
                  type="button"
                  onClick={onPlus}
                  title="Bu şantiyeye toplu personel ekle"
                  className="h-5 w-5 flex items-center justify-center rounded-full bg-emerald-500 text-white hover:bg-emerald-600"
                >
                  <Plus size={12} />
                </button>
              )}
            </div>
          </div>
        </div>
        <div className="p-2 min-h-[200px] max-h-[65vh] overflow-y-auto">
          {children}
        </div>
      </div>
    );
  }

  if (loading) {
    return <div className="text-center py-12 text-gray-500">Yükleniyor...</div>;
  }

  return (
    <div
      // SAYFAYA SAĞ TIK: kartın dışına tıklanınca da bizim menümüz açılsın (tarayıcınınki
      // değil). İş seçilmediği için işe özgü seçenekler pasif gelir. Metin kutularında
      // tarayıcı menüsü BIRAKILIR — kopyala/yapıştır oradan yapılıyor.
      // Telefonda da aynısı: parmağı basılı tutmak menüyü açar (hooks/use-uzun-basma).
      // Metin kutularında karışılmaz — kopyala/yapıştır tarayıcının menüsünden yapılıyor.
      {...uzunBasma(
        (mx, my) => kartMenusunuAc(mx, my, document.elementFromPoint(mx, my) as HTMLElement | null),
        { atla: (h) => !!h?.closest("input, textarea, select, [contenteditable='true']") },
      )}
    >
      {/* Toolbar */}
      <div ref={aracCubuguRef} className="flex flex-col sm:flex-row gap-2 mb-3 items-stretch sm:items-center">
        <div className="flex-1">
          <Input
            placeholder="Personel ara (ad, TC, görev) — birkaçını noktalı virgülle ayırın: ahmet; 12345; teknik personel"
            value={arama}
            onChange={(e) => setArama(e.target.value)}
          />
        </div>
        <select
          value={tipFiltre}
          onChange={(e) => setTipFiltre(e.target.value as "tumu" | "teknik")}
          className="h-9 rounded-md border border-input bg-white px-2 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/50"
          title="Personel tipi filtresi"
        >
          <option value="tumu">Tüm Çalışanlar</option>
          <option value="teknik">Teknik Personel</option>
        </select>
        {/* GİZLİ İŞLER — karta sağ tıklayıp "Gizle" denen işler. Düğme ARAÇ ÇUBUĞUNDA:
            önce listenin dibindeydi, 160 işlik listede kimse oraya kadar inmiyordu.
            Aynı seçenek sağ tık menüsünde de var (kart üzerindeyken daha yakın). */}
        {gizliSayisi > 0 && (
          <button
            type="button"
            onClick={() => setGizliGoster((v) => !v)}
            aria-pressed={gizliGoster}
            title={gizliGoster
              ? "Gizlenen işleri listeden yeniden kaldır."
              : "Gizlenen işleri listede göster (kayıt silinmedi, yalnız listeden çıkarıldı)."}
            className={`h-9 flex-shrink-0 inline-flex items-center gap-1 rounded-md border px-2.5 text-sm font-medium transition-colors ${
              gizliGoster
                ? "border-[#1E3A5F] bg-[#1E3A5F] text-white"
                : "border-input bg-white text-gray-600 hover:bg-gray-50"}`}
          >
            {gizliGoster ? <EyeOff size={15} /> : <Eye size={15} />}
            <span className="hidden sm:inline">{gizliGoster ? "Gizlileri sakla" : "Gizli işler"}</span>
            <span className="rounded bg-black/10 px-1 text-[11px] tabular-nums">{gizliSayisi}</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => setLimitDisi((v) => !v)}
          aria-pressed={limitDisi}
          title="Halen aktif çalışıp eksik yatan ya da 30'u aşanlar + işten ayrılıp toplamı 30'u aşanlar (SGK ihlali)"
          className={`h-9 flex-shrink-0 inline-flex items-center gap-1 rounded-md border px-2.5 text-sm font-medium transition-colors ${
            limitDisi
              ? "border-orange-400 bg-orange-500 text-white hover:bg-orange-600"
              : "border-input bg-white text-gray-700 hover:bg-gray-50"
          }`}
        >
          <AlertTriangle size={14} />
          Limit Dışı
          {limitDisiAdet > 0 && (
            <span
              className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
                limitDisi ? "bg-white/25 text-white" : "bg-orange-100 text-orange-700"
              }`}
            >
              {limitDisiAdet}
            </span>
          )}
        </button>
        <div className="flex items-center gap-2 flex-wrap">
          {/* Ay seçici — sabit genişlik (135px input + 36px×2 oklar + 90px etiket) */}
          <div className="flex items-center gap-1 flex-shrink-0">
            <button
              type="button"
              onClick={() => setSeciliAy(ayDegistir(seciliAy, -1))}
              title="Önceki ay"
              className="h-9 w-9 flex-shrink-0 flex items-center justify-center rounded-md border border-input bg-white hover:bg-gray-50"
            >
              <ChevronLeft size={16} />
            </button>
            <input
              type="month"
              value={seciliAy}
              onChange={(e) => setSeciliAy(e.target.value || buAy)}
              className="h-9 w-[140px] flex-shrink-0 rounded-md border border-input bg-white px-2 text-xs"
            />
            <button
              type="button"
              onClick={() => setSeciliAy(ayDegistir(seciliAy, 1))}
              title="Sonraki ay"
              className="h-9 w-9 flex-shrink-0 flex items-center justify-center rounded-md border border-input bg-white hover:bg-gray-50"
            >
              <ChevronRight size={16} />
            </button>
            <span className="text-[11px] font-semibold text-[#1E3A5F] ml-1 w-[100px] flex-shrink-0 truncate">{ayLabel(seciliAy)}</span>
            {isReadOnly && (
              <span className="inline-flex items-center gap-1 text-[10px] bg-amber-50 border border-amber-200 text-amber-700 px-1.5 py-0.5 rounded ml-1 flex-shrink-0">
                <Lock size={10} /> salt-okunur
              </span>
            )}
          </div>
          <span className="text-[11px] text-gray-500 inline-flex items-center gap-1">
            <Mail size={12} />
            {muhasebeEmail ? (
              <span title={muhasebeEmail} className="cursor-help">
                {muhasebeEmail.split(",").map((e) => e.trim()).filter(Boolean).length} alıcı
              </span>
            ) : (
              <span className="italic text-amber-600">tanımsız</span>
            )}
          </span>
          <Button variant="outline" size="sm" onClick={exportPDF} className="gap-1">
            <FileDown size={14} /> PDF
          </Button>
          <Button variant="outline" size="sm" onClick={exportExcel} className="gap-1">
            <FileSpreadsheet size={14} /> Excel
          </Button>
          <Button
            onClick={() => setMailDialogAcik(true)}
            size="sm"
            variant="outline"
            disabled={pending.length === 0}
            className="border-blue-300 text-blue-700 hover:bg-blue-50"
          >
            <Send size={14} className="mr-1" /> Mail Gönder
            {pending.length > 0 && (
              <span className="ml-1 bg-blue-600 text-white text-[10px] px-1.5 py-0.5 rounded-full">
                {pending.length}
              </span>
            )}
          </Button>
          <Button
            onClick={bordroGonder}
            size="sm"
            variant="outline"
            className="border-purple-300 text-purple-700 hover:bg-purple-50"
            title={`${ayLabel(seciliAy)} bordrosunu Excel olarak muhasebeye mail at`}
          >
            <FileSpreadsheet size={14} className="mr-1" /> Bordro Gönder
          </Button>
        </div>
      </div>

      {!muhasebeEmail && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 px-3 py-2 rounded mb-3 text-xs">
          ⚠️ Muhasebe email adresi tanımlanmamış. Tanımlamalar &gt; <code>muhasebe_email</code> kategorisinden ekleyin
          (giriş/çıkış/transfer mailleri buraya gidecek).
        </div>
      )}

      {/* İşlem barı — fixed position. Boşluğa tıkla / ESC ile temizlenir.
           1 kişi: "Transfer / İşten Çıkar"
           Birden fazla: "Toplu Transfer / Toplu İşten Çıkar" */}
      <div
        data-toplu-bar
        className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-40 bg-blue-50 border border-blue-300 rounded-lg p-2 flex items-center gap-2 shadow-lg transition-opacity ${
          selectedKeys.size > 0 ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
      >
        <div className="text-sm text-blue-900 font-semibold pl-2">
          {selectedKeys.size} kişi seçildi
          <span className="ml-2 text-[10px] text-blue-600 font-normal">(ESC veya boşluğa tıkla → temizle)</span>
        </div>
        {yDuzenle && (
          <Button size="sm" variant="outline"
            onClick={() => setTopluTransferAcik(true)}
            className="border-blue-400 text-blue-700 hover:bg-blue-100">
            {selectedKeys.size > 1 ? "Toplu Transfer" : "Transfer"}
          </Button>
        )}
        {yDuzenle && (
          <Button size="sm" variant="outline"
            onClick={() => setTopluCikisOnay(true)}
            className="border-red-400 text-red-700 hover:bg-red-100">
            {selectedKeys.size > 1 ? "Toplu İşten Çıkar" : "İşten Çıkar"}
          </Button>
        )}
      </div>

      {/* Accordion görünüm: Firma → İş (Şantiye) → Personel */}
      <div className="space-y-2">
        {(() => {
          // Şantiyeleri firma_id'ye göre grupla
          const firmaGrup = new Map<string, typeof filtreliSantiyeler>();
          for (const s of filtreliSantiyeler) {
            const fId = s.yuklenici_firma_id || "__firmasiz__";
            if (!firmaGrup.has(fId)) firmaGrup.set(fId, []);
            firmaGrup.get(fId)!.push(s);
          }
          // Firma sırasını korumak için firmalar listesindeki sira_no'ya göre sırala
          // (Yönetim > Firmalar sayfasındaki sıra burada da kullanılır)
          const firmaSiraMap = new Map<string, number>();
          firmalar.forEach((f, i) => firmaSiraMap.set(f.id, i));
          // Geçici Kabulü Yapılmış İşler sekmesinde firmaları,
          // o firmanın en yeni gecici_kabul_tarihi'ne göre sırala (DESC).
          // Normal Bordro sekmesinde firma sıra numarasına göre.
          const firmaIds = Array.from(firmaGrup.keys()).sort((a, b) => {
            if (gosterilecekDurum === "pasif") {
              const maxTarih = (fId: string) => {
                const list = firmaGrup.get(fId) ?? [];
                let max = "";
                for (const s of list) {
                  const t = s.gecici_kabul_tarihi ?? "";
                  if (t > max) max = t;
                }
                return max;
              };
              const at = maxTarih(a);
              const bt = maxTarih(b);
              return bt.localeCompare(at);
            }
            const fa = firmaSiraMap.get(a) ?? Number.MAX_SAFE_INTEGER;
            const fb = firmaSiraMap.get(b) ?? Number.MAX_SAFE_INTEGER;
            return fa - fb;
          });

          // Arama aktifse → eşleşen personel İÇEREN şantiyeleri göster (boşlar gizli)
          // Dropdown filtre aktifse → tüm şantiyeler görünür (boşlar da görünür)
          // HİÇBİR durumda accordion'lar otomatik AÇILMAZ — kullanıcı kendi açar.
          const aramaAktif = arama.trim().length > 0;
          return firmaIds.map((fId, fIdx) => {
            const firma = firmalar.find((f) => f.id === fId);
            const firmaAd = firma?.firma_adi ?? "(Firma atanmamış)";
            const tumFirmaSantiyeler = firmaGrup.get(fId) ?? [];
            // Arama VEYA Limit Dışı aktifken: SADECE personel içeren şantiyeler görünür
            // (boş "0 kişi" şantiyeler gizlenir).
            const bosGizle = aramaAktif || limitDisi;
            const firmaSantiyelerHam = bosGizle
              ? tumFirmaSantiyeler.filter((s) => (kanbanMap.get(s.id) ?? []).length > 0)
              : tumFirmaSantiyeler;
            // SIRALAMA — üç grup, üstten alta:
            //   0) İHALELİ işler
            //   1) İHALESİZ işler (ihaleli = false)
            //   2) BİTMİŞ SAYILAN işler
            // Her grubun İÇİNDE en yeni iş üstte: sözleşme tarihi, yoksa ihale tarihi.
            // Tarihi olmayanlar grubun sonunda (ad sırasını korurlar).
            //
            // BİTMİŞ SAYILMAK İÇİN İKİSİ BİRDEN GEREKİR: süresi geçmiş OLACAK **VE**
            // üstünde kimse kalmamış olacak. Eskiden yalnız tarihe bakılıyordu; içinde
            // 4 kişi sigortalı olan Karabük işi bu yüzden en alta düşüyor ve bitmiş
            // sanılıyordu. Sözleşme süresinin dolması işi kapatmaz. Kart görünümündeki
            // soluklaştırma da aynı ölçüyü kullanıyor — ikisi birlikte değişmeli.
            const aktifKisiVarMi = (sid: string) =>
              (kanbanMap.get(sid) ?? []).some((p) => aySonundaAktifMi(p.id, sid));
            const isGrubu = (x: { id: string; ihaleli?: boolean | null }) =>
              (suresiGectiMi(x.id) != null && !aktifKisiVarMi(x.id)) ? 2 : (x.ihaleli === false ? 1 : 0);
            const yenilikAnahtari = (x: { sozlesme_tarihi?: string | null; ihale_tarihi?: string | null }) =>
              x.sozlesme_tarihi || x.ihale_tarihi || "";
            const firmaSantiyeler = [...firmaSantiyelerHam].sort((a, b) => {
              const ga = isGrubu(a), gb = isGrubu(b);
              if (ga !== gb) return ga - gb;
              const ta = yenilikAnahtari(a), tb = yenilikAnahtari(b);
              if (!ta && tb) return 1;          // tarihsizler sona
              if (ta && !tb) return -1;
              if (ta !== tb) return tb.localeCompare(ta);   // yeni → eski
              return 0;
            });
            // Görünür şantiyesi kalmayan firmayı da gizle
            if (bosGizle && firmaSantiyeler.length === 0) return null;
            // Firma accordion'u kullanıcı kontrollü — auto-expand yok
            const firmaAcik = expandedFirmalar.has(fId);
            // Firma toplam: kişi sayısı + gün + prim hesabı toplamı
            let firmaToplamKisi = 0;
            let firmaToplamGun = 0;
            // Firmanın tüm şantiyelerinin prim hesabı (her şantiyenin yanındaki rakamların toplamı)
            let firmaYatmasiGereken = 0;
            let firmaYatan = 0;
            let firmaBordro = 0;
            for (const s of firmaSantiyeler) {
              const liste = kanbanMap.get(s.id) ?? [];
              // Firma rozeti de yalnız AKTİFLERİ sayar — şantiye rozetleriyle tutarlı olsun
              // diye. Eskiden o ay çalışmış herkesi sayıyordu, çıkanlar da dâhildi.
              firmaToplamKisi += liste.filter((p) => aySonundaAktifMi(p.id, s.id)).length;
              for (const p of liste) firmaToplamGun += gunMap.get(p.id)?.get(s.id) ?? 0;
              const prim = primMap.get(s.id);
              if (prim) {
                firmaYatmasiGereken += yatmasiGerekenFor(prim);
                firmaYatan += prim.yatan;
              }
              firmaBordro += bordroToplamForSantiye(s.id);
            }
            const firmaSonuc = firmaYatmasiGereken - firmaYatan - firmaBordro;
            const firmaPrimVar = firmaYatmasiGereken !== 0 || firmaYatan !== 0 || firmaBordro !== 0;
            // Firmanın kayıtlı rengi varsa onu kullan, yoksa fallback paleti
            const fallbackRenkler = ["#1E3A5F", "#7c3aed", "#dc2626", "#059669", "#d97706", "#0891b2"];
            const firmaRenk = firma?.renk || fallbackRenkler[fIdx % fallbackRenkler.length];

            return (
              <div key={fId} className="rounded-lg overflow-hidden shadow-md ring-1 ring-gray-200">
                {/* Firma başlığı — belirgin koyu mavi-beyaz tema */}
                <div
                  className="flex items-center gap-3 px-4 py-3 cursor-pointer transition-colors"
                  style={{
                    background: `linear-gradient(135deg, ${firmaRenk} 0%, ${firmaRenk}dd 100%)`,
                  }}
                  onClick={() => {
                    setExpandedFirmalar((prev) => {
                      const next = new Set(prev);
                      if (next.has(fId)) next.delete(fId);
                      else next.add(fId);
                      return next;
                    });
                  }}
                >
                  {firmaAcik
                    ? <ChevronDown size={20} className="text-white flex-shrink-0" />
                    : <ChevronRight size={20} className="text-white flex-shrink-0" />}
                  <Building2 size={18} className="text-white flex-shrink-0" />
                  <span className="text-[10px] font-bold text-white/70 uppercase tracking-widest">FİRMA</span>
                  <div className="flex-1 min-w-0">
                    <h2 className="font-bold text-base text-white truncate" title={firmaAd}>{firmaAd}</h2>
                    {firmaPrimVar && (() => {
                      const fmt = (n: number) => n.toLocaleString("tr-TR", { maximumFractionDigits: 2 });
                      const sonucClass = firmaSonuc < 0 ? "text-red-200" : firmaSonuc > 0 ? "text-emerald-200" : "text-white/80";
                      // Title: mobilde TruncateTooltip toast ile gösterir — formül yerine gerçek rakamlar.
                      const titleMetni =
                        `Tüm işlerin toplamı (${firmaAd}):\n` +
                        `Yatması Gereken: ${fmt(firmaYatmasiGereken)} ₺\n` +
                        `Yatan: ${fmt(firmaYatan)} ₺\n` +
                        `Bordro Tahmini: ${fmt(firmaBordro)} ₺\n` +
                        `Sonuç: ${fmt(firmaSonuc)} ₺`;
                      return (
                        <div className="text-[10px] text-white/80 font-mono mt-0.5 truncate" title={titleMetni}>
                          <span className="text-white">{fmt(firmaYatmasiGereken)}</span>
                          <span> − </span>
                          <span className="text-emerald-200">{fmt(firmaYatan)}</span>
                          <span> − </span>
                          <span className="text-white/60">{fmt(firmaBordro)}</span>
                          <span> = </span>
                          <span className={`font-bold ${sonucClass}`}>{fmt(firmaSonuc)}</span>
                        </div>
                      );
                    })()}
                  </div>
                  <span className="text-[11px] bg-white/20 backdrop-blur text-white px-2 py-0.5 rounded-full font-semibold flex-shrink-0">
                    {firmaSantiyeler.length} iş
                  </span>
                  <span className="text-[11px] bg-white/20 backdrop-blur text-white px-2 py-0.5 rounded-full font-semibold flex-shrink-0">
                    {firmaToplamKisi} kişi
                  </span>
                  {firmaToplamGun > 0 && (
                    <span className="text-[11px] bg-emerald-500 text-white px-2 py-0.5 rounded-full font-bold flex-shrink-0">
                      {firmaToplamGun} gün
                    </span>
                  )}
                </div>

                {/* Firma içerik: işler — soluk gri/yeşil tema, indented sol margin ile hiyerarşi belli */}
                {firmaAcik && (
                  <div className="bg-slate-50 border-t border-slate-200 p-3 space-y-3 pl-6">
                    {firmaSantiyeler.length === 0 ? (
                      <div className="text-center py-3 text-gray-400 text-xs italic">Bu firmada iş yok</div>
                    ) : (
                      firmaSantiyeler.map((s, i) => {
                        // İş kartının sol şeridi FİRMANIN rengi. Eskiden 8 renklik bir palet
                        // sıraya göre dağıtılıyordu (isRenkler[i % 8]): renk işin kendisine değil
                        // LİSTEDEKİ SIRASINA bağlıydı — filtre değişince ya da üste bir iş
                        // eklenince aynı iş renk değiştiriyordu, 8'den fazla işte renkler de
                        // tekrarlıyordu. Bilgi taşımayan ama taşıyormuş gibi duran renk göz
                        // yoruyordu. Firmanın rengi hem sabit hem de gruplamayı pekiştiriyor:
                        // kart firma başlığıyla aynı rengi taşıyor.
                        const renk = firmaRenk;
                        const liste = kanbanMap.get(s.id) ?? [];
                        // Şantiye accordion'u kullanıcı kontrollü — arama/filtre auto-expand yok.
                        const acik = expandedSantiyeler.has(s.id);
                        const tumGun = liste.reduce((acc, p) => acc + (gunMap.get(p.id)?.get(s.id) ?? 0), 0);
                        const tumSecili = liste.length > 0 && liste.every((p) => selectedKeys.has(`${p.id}:${s.id}`));
                        // ROZET YALNIZ AKTİFLERİ SAYAR (bkz. aySonundaAktifMi).
                        const aktifKisiSayisi = liste.filter((p) => aySonundaAktifMi(p.id, s.id)).length;
                        return (
                          <SantiyeAccordion
                            key={s.id}
                            ctx={altCtx}
                            santiyeId={s.id}
                            baslik={s.is_adi}
                            renk={renk}
                            count={aktifKisiSayisi}
                            suresiGecenGun={suresiGectiMi(s.id)}
                            dilekceTarihi={dilekceTarihMap.get(s.id) ?? null}
                            tumGun={tumGun}
                            acik={acik}
                            tumSecili={tumSecili}
                            teknikPersoneller={atanmamisTeknikPersoneller(s.id, s.teknik_personeller)}
                            disAtamaOzet={disAtamaOzeti(s.id)}
                            onKartMenu={yDuzenle ? (x, y) => { sayfaMenusuAcildi(); setKartMenu({ santiyeId: s.id, santiyeAd: s.is_adi, x, y }); } : undefined}
                            onKartBasiliBasla={yDuzenle ? (x, y) => {
                              // Telefonda sağ tık yok — yarım saniye basılı tutmak aynı menüyü açar.
                              if (kartBasiliRef.current) clearTimeout(kartBasiliRef.current);
                              kartBasiliNoktaRef.current = { x, y };
                              kartBasiliRef.current = setTimeout(() => {
                                kartBasiliRef.current = null;
                                kartMenuAcildiRef.current = true;
                                kartMenuAcilisRef.current = Date.now();
                                // Kartta uzun basma: genel "Sayfayı Tanı" menüsü de kendi
                                // sayacını dolduruyor — ikisi üst üste binmesin.
                                sayfaMenusuAcildi();
                                setKartMenu({ santiyeId: s.id, santiyeAd: s.is_adi, x, y });
                              }, 500);
                            } : undefined}
                            onKartBasiliHareket={(x, y) => {
                              // Yalnız GERÇEK kaydırmada iptal: parmak doğal olarak birkaç piksel
                              // oynuyor, her kıpırtıda iptal edilince menü telefonda hiç açılmıyordu.
                              const b = kartBasiliNoktaRef.current;
                              if (!b) return;
                              if (Math.abs(x - b.x) > 12 || Math.abs(y - b.y) > 12) {
                                if (kartBasiliRef.current) { clearTimeout(kartBasiliRef.current); kartBasiliRef.current = null; }
                                kartBasiliNoktaRef.current = null;
                              }
                            }}
                            onKartBasiliBitir={() => {
                              if (kartBasiliRef.current) { clearTimeout(kartBasiliRef.current); kartBasiliRef.current = null; }
                              kartBasiliNoktaRef.current = null;
                            }}
                            onToggle={() => {
                              setExpandedSantiyeler((prev) => {
                                const next = new Set(prev);
                                if (next.has(s.id)) next.delete(s.id);
                                else next.add(s.id);
                                return next;
                              });
                            }}
                            onTumunuSecToggle={() => {
                              if (tumSecili) tumunuKaldir(liste.map((p) => ({ id: p.id, sutunKey: s.id })));
                              else tumunuSec(liste.map((p) => ({ id: p.id, sutunKey: s.id })));
                            }}
                            onPlus={!isReadOnly && yEkle ? () => {
                              setTopluEkleSantiyeId(s.id);
                              setTopluSecilenler(new Set());
                              setTopluArama("");
                              setTopluTarih(yerelBugun());
                            } : undefined}
                          >
                            {liste.length === 0 ? (
                              <div className="text-center py-3 text-gray-400 text-xs italic">
                                <Building2 size={18} className="mx-auto mb-1" />
                                Bu işe atanmış personel yok
                              </div>
                            ) : (
                              <PersonelTablo ctx={altCtx} liste={liste} sutunKey={s.id} />
                            )}
                          </SantiyeAccordion>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            );
          });
        })()}

        {/* Atanmamış ve İşten Çıkarılanlar listeleri kullanıcı isteği üzerine kaldırıldı.
            Personeller hala kanban'a eklenirken sınıflandırılır (kanbanMap üzerinde),
            sadece UI'da gösterilmiyor. */}

        {/* Genel Toplam — arama aktifken sayfanın altında, filtrelenen tüm
            personel × şantiye hücrelerinin toplam gün ve tutarı */}
        {aramaGenelToplam && (
          <div className="mt-4 rounded-lg shadow-md ring-1 ring-gray-200 overflow-hidden">
            <div
              className="px-4 py-3 text-white flex items-center justify-between flex-wrap gap-2"
              style={{ background: "linear-gradient(135deg, #1E3A5F 0%, #2a4f7a 100%)" }}
            >
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold">GENEL TOPLAM</span>
                <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded">
                  Arama: &quot;{arama}&quot;
                </span>
                <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded">
                  {aramaGenelToplam.kisiSayisi} kişi
                </span>
              </div>
              <div className="flex items-center gap-4 text-sm">
                <span>
                  <span className="text-[11px] text-white/70 mr-1">Toplam Gün:</span>
                  <strong className="text-base">{aramaGenelToplam.toplamGun}</strong>
                </span>
                <span className="h-4 w-px bg-white/30" />
                <span>
                  <span className="text-[11px] text-white/70 mr-1">Toplam Tutar:</span>
                  <strong className="text-base">
                    {aramaGenelToplam.toplamTutar.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL
                  </strong>
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Ekle Dialog */}
      <Dialog open={ekleAcik} onOpenChange={setEkleAcik}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Taşeron Çalışanı Ekle</DialogTitle></DialogHeader>
          <p className="text-[11px] text-gray-500 -mt-2 mb-1">
            Bu kayıt <span className="font-semibold text-amber-700">taşeron</span> olarak işaretlenir,
            Personeller sayfasında ayrı bölümde görünür.
          </p>
          <div className="space-y-3 py-2">
            <div>
              <Label className="text-xs">Ad Soyad <span className="text-red-500">*</span></Label>
              <Input
                value={ekleAd}
                onChange={(e) => setEkleAd(e.target.value)}
                onBlur={() => setEkleAd(formatKisiAdi(ekleAd))}
                placeholder="Ahmet ÇELİK"
              />
              <p className="text-[10px] text-gray-400 mt-0.5">
                Adın baş harfi büyük, soyadı tamamı büyük olarak otomatik düzeltilir.
              </p>
            </div>
            <div>
              <Label className="text-xs">TC Kimlik No <span className="text-red-500">*</span></Label>
              <Input value={ekleTc} onChange={(e) => setEkleTc(e.target.value.replace(/\D/g, "").slice(0, 11))}
                placeholder="11 haneli TC" inputMode="numeric" />
            </div>
            <div>
              <Label className="text-xs">Cep Telefonu <span className="text-red-500">*</span></Label>
              <Input
                type="tel"
                value={ekleCepTelefon}
                onChange={(e) => setEkleCepTelefon(formatTelefon(e.target.value))}
                placeholder="0535 535 35 35"
                required
              />
            </div>
            <div>
              <Label className="text-xs">Meslek <span className="text-red-500">*</span></Label>
              <select value={ekleMeslek} onChange={(e) => setEkleMeslek(e.target.value)}
                className="w-full h-9 rounded-md border border-input bg-white px-3 text-sm">
                <option value="">Seçiniz</option>
                {meslekSecenekleri.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
              {meslekSecenekleri.length === 0 && (
                <p className="text-[10px] text-amber-600 mt-1">
                  Meslek listesi boş. Tanımlamalar &gt; <code>personel_meslek</code> kategorisinden ekleyin.
                </p>
              )}
            </div>
            <div>
              <Label className="text-xs">Öğrenim Durumu <span className="text-red-500">*</span></Label>
              <select value={ekleOgrenim} onChange={(e) => setEkleOgrenim(e.target.value)}
                className="w-full h-9 rounded-md border border-input bg-white px-3 text-sm">
                <option value="">Seçiniz</option>
                {OGRENIM_DURUMLARI.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            </div>
            <div>
              <Label className="text-xs">Şantiye <span className="text-red-500">*</span></Label>
              <select
                value={ekleSantiye}
                onChange={(e) => { setEkleSantiye(e.target.value); setEkleTeknik(false); }}
                className="w-full h-9 rounded-md border border-input bg-white px-3 text-sm">
                <option value="">Şantiye seçin</option>
                {santiyeler.map((s) => <option key={s.id} value={s.id}>{s.is_adi}</option>)}
              </select>
            </div>
            {/* Admin için eskiye dönük işe başlama tarihi */}
            {isYonetici && (
              <div>
                <Label className="text-xs">İşe Başlama Tarihi <span className="text-gray-400">(admin)</span></Label>
                <Input type="date" value={ekleTarih} onChange={(e) => setEkleTarih(e.target.value)} />
                <p className="text-[10px] text-gray-400 mt-0.5">Boş bırakılırsa bugün kullanılır.</p>
              </div>
            )}
            {/* Teknik Personel sorusu — şantiyenin "teknik_personel_sayisi" hedefine göre
                kalan slot varsa sorulur. Atamalara, giriş/çıkış tarihlerine ETKİSİ YOKTUR. */}
            {(() => {
              if (!ekleSantiye) return null;
              const santiye = santiyeler.find((s) => s.id === ekleSantiye);
              const target = santiye?.teknik_personel_sayisi ?? 0;
              const mevcut = aktifTeknikSayisiMap.get(ekleSantiye) ?? 0;
              const kalan = teknikKalanSlot(ekleSantiye);
              // Şantiyede teknik personel hedefi tanımlı değilse soru gösterme
              if (target <= 0) return null;
              // Kontenjan dolduysa bilgi mesajı göster
              if (kalan <= 0) {
                return (
                  <div className="text-[11px] text-gray-500 p-2 bg-gray-50 border border-gray-200 rounded">
                    Bu şantiye için teknik personel kontenjanı dolu ({mevcut}/{target}). Teknik personel olarak işaretlenemez.
                  </div>
                );
              }
              return (
                <label className={`flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer ${
                  ekleTeknik ? "bg-indigo-50 border-indigo-200" : "bg-white border-gray-200 hover:bg-gray-50"
                }`}>
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-indigo-600"
                    checked={ekleTeknik}
                    onChange={(e) => setEkleTeknik(e.target.checked)}
                  />
                  <div className="flex-1">
                    <div className="text-sm font-semibold text-[#1E3A5F]">
                      Teknik Personel mi?
                      {ekleTeknik && (
                        <span className="ml-2 text-[9px] bg-indigo-100 text-indigo-700 px-1.5 py-0.5 rounded font-bold">EVET</span>
                      )}
                    </div>
                    <div className="text-[10px] text-gray-500">
                      Bu şantiyede teknik personel kotası: <strong>{mevcut}/{target}</strong> dolu, <strong>{kalan}</strong> slot kaldı.
                      İşaretlerseniz personelin adı yanında &quot;Teknik Personel&quot; rozeti görünür.
                    </div>
                  </div>
                </label>
              );
            })()}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setEkleAcik(false)}>İptal</Button>
              <Button className="bg-emerald-600 hover:bg-emerald-700 text-white"
                onClick={personelEkle} disabled={kaydetYukleniyor}>
                {kaydetYukleniyor ? "Kaydediliyor..." : "Ekle + Mail Kuyruğa"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Kadrolu personel hızlı ekleme — Personeller ekranındakiyle AYNI bileşen.
          Kayıt sonrası hem kanban (loadData) hem mail kuyruğu (refreshPending)
          tazelenir; pencere kendi içinde insertPendingMail çağırıyor. */}
      <PersonelHizliEkleDialog
        tip="kadro"
        acik={!!kadroEkleSantiyeId}
        varsayilanSantiyeId={kadroEkleSantiyeId ?? undefined}
        onOpenChange={(o) => { if (!o) setKadroEkleSantiyeId(null); }}
        onEklendi={() => { loadData(); refreshPending(); }}
      />

      {/* Toplu Personel Ekle Dialog */}
      <Dialog open={!!topluEkleSantiyeId} onOpenChange={(o) => !o && setTopluEkleSantiyeId(null)}>
        <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto overflow-x-hidden">
          <DialogHeader className="pr-8">
            <DialogTitle className="text-base">
              <span className="block text-xs text-gray-500 font-normal">Toplu Personel Ekle</span>
              <span className="block break-words leading-tight">
                {santiyeler.find((s) => s.id === topluEkleSantiyeId)?.is_adi}
              </span>
            </DialogTitle>
          </DialogHeader>
          {topluEkleSantiyeId && (() => {
            // Bu şantiyede aktif atama yapan personeller — listeden çıkar
            const buSantiyedeAktifIds = new Set(
              atamalar
                .filter((a) => a.santiye_id === topluEkleSantiyeId && !a.bitis_tarihi)
                .map((a) => a.personel_id)
            );
            const aday = personeller.filter((p) => !buSantiyedeAktifIds.has(p.id));
            const q = trAramaNormalize(topluArama);
            const goruntulenen = q ? aday.filter((p) => {
              const text = trAramaNormalize([p.ad_soyad, p.tc_kimlik_no, p.gorev, p.meslek].filter(Boolean).join(" "));
              return text.includes(q);
            }) : aday;
            const tumuSecili = goruntulenen.length > 0 && goruntulenen.every((p) => topluSecilenler.has(p.id));
            return (
              <div className="space-y-3 py-2">
                {/* Listede olmayan yeni kişi — İKİ TİP (02.12.2026, kullanıcı isteği).
                    Eskiden yalnız taşeron düğmesi vardı; kadrolu biri eklenecekse
                    Personeller ekranına gidip dönmek gerekiyordu. Farkı düğmelerin
                    altında yazıyoruz: hangisine basacağı maaş/puantaj tutulup
                    tutulmamasına göre değişiyor. */}
                <div className="bg-amber-50 border border-amber-200 rounded-lg p-2 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="text-[11px] text-amber-800">
                      Listede olmayan yeni biri mi var?
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <Button
                        size="sm"
                        className="bg-[#1E3A5F] hover:bg-[#162c47] text-white"
                        onClick={() => {
                          // Taşeron düğmesiyle aynı davranış: toplu pencere kapanır,
                          // şantiye seçili olarak ekleme penceresi açılır.
                          const hedef = topluEkleSantiyeId;
                          setTopluEkleSantiyeId(null);
                          setKadroEkleSantiyeId(hedef);
                        }}
                      >
                        <UserPlus size={14} className="mr-1" /> Kadrolu Personel Ekle
                      </Button>
                      <Button
                        size="sm"
                        className="bg-amber-600 hover:bg-amber-700 text-white"
                        onClick={() => {
                          // Bu şantiyeyi pre-select et + ekle dialogu aç + toplu kapansın
                          setEkleSantiye(topluEkleSantiyeId || "");
                          setTopluEkleSantiyeId(null);
                          setEkleAcik(true);
                        }}
                      >
                        <UserPlus size={14} className="mr-1" /> Taşeron Çalışanı Ekle
                      </Button>
                    </div>
                  </div>
                  <div className="text-[10px] text-amber-800/90 leading-relaxed border-t border-amber-200 pt-1.5">
                    <span className="font-semibold text-[#1E3A5F]">Kadrolu personel:</span> maaşı
                    belirlenir, puantajı tutulur — firmanın kendi çalışanı.
                    <br />
                    <span className="font-semibold text-amber-700">Taşeron çalışanı:</span> maaş ve
                    puantaj tutulmaz, kayıt yalnızca sigortası yapılsın diye açılır.
                    <br />
                    İkisinde de işe giriş maili kuyruğa alınır.
                  </div>
                </div>
                {/* Admin için eskiye dönük tarih girişi */}
                {isYonetici && (
                  <div>
                    <Label className="text-xs">Başlangıç Tarihi <span className="text-gray-400">(admin)</span></Label>
                    <Input type="date" value={topluTarih} onChange={(e) => setTopluTarih(e.target.value)} />
                  </div>
                )}
                <div>
                  <Label className="text-xs">Personel Ara</Label>
                  <Input value={topluArama} onChange={(e) => setTopluArama(e.target.value)}
                    placeholder="Ad, TC, görev..." />
                </div>
                <div className="border rounded-lg max-h-[40vh] overflow-y-auto">
                  <div className="bg-gray-50 px-3 py-1.5 border-b sticky top-0 flex items-center gap-2 text-xs font-semibold">
                    <input
                      type="checkbox"
                      checked={tumuSecili}
                      onChange={(e) => {
                        setTopluSecilenler((prev) => {
                          const next = new Set(prev);
                          if (e.target.checked) {
                            for (const p of goruntulenen) next.add(p.id);
                          } else {
                            for (const p of goruntulenen) next.delete(p.id);
                          }
                          return next;
                        });
                      }}
                    />
                    <span>Tümünü Seç ({goruntulenen.length})</span>
                    <span className="ml-auto text-gray-500 font-normal">
                      Seçili: {topluSecilenler.size}
                    </span>
                  </div>
                  {goruntulenen.length === 0 ? (
                    <div className="text-center py-6 text-xs text-gray-400 italic">
                      Eklenebilecek personel yok.
                    </div>
                  ) : (
                    <ul>
                      {goruntulenen.map((p) => (
                        <li key={p.id} className="border-b last:border-b-0 px-3 py-2 hover:bg-gray-50 flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={topluSecilenler.has(p.id)}
                            onChange={(e) => {
                              setTopluSecilenler((prev) => {
                                const next = new Set(prev);
                                if (e.target.checked) next.add(p.id); else next.delete(p.id);
                                return next;
                              });
                            }}
                            className="flex-shrink-0"
                          />
                          <div className="flex-1 min-w-0 overflow-hidden">
                            <div className="text-sm font-semibold text-[#1E3A5F] truncate flex items-center gap-1">
                              <span className="truncate">{p.ad_soyad}</span>
                              {p.personel_tipi === "taseron" && (
                                <span className="text-[8px] bg-amber-100 text-amber-700 px-1 py-0.5 rounded font-bold flex-shrink-0">TŞ</span>
                              )}
                            </div>
                            <div className="text-[10px] text-gray-500 truncate">
                              {p.meslek ?? ""}
                              {p.tc_kimlik_no && ` · ${p.tc_kimlik_no}`}
                            </div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                {/* Beyaz gölge: şeridin ALTINDA kalan pencere dolgusunu boyar, yoksa
                    oradan form satırları kayarken görünüyor. ALT_SERIT_DOLGU_KAPAT. */}
                <div className="flex flex-wrap gap-2 pt-2 border-t sticky bottom-0 bg-white -mx-4 px-4 -mb-4 pb-3 shadow-[0_2rem_0_0_#fff]">
                  <Button variant="outline" size="sm" className="flex-1 min-w-0" onClick={() => setTopluEkleSantiyeId(null)}>
                    İptal
                  </Button>
                  <Button
                    size="sm"
                    className="bg-emerald-600 hover:bg-emerald-700 text-white flex-1 min-w-0"
                    onClick={topluPersonelEkle}
                    disabled={topluSecilenler.size === 0 || topluEkleniyor}
                  >
                    {topluEkleniyor ? "Ekleniyor..." : `Ekle (${topluSecilenler.size})`}
                  </Button>
                </div>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Gün Düzenle Dialog — scrollbar gizli (scroll çalışır ama görünmez) */}
      <Dialog open={!!gunEdit} onOpenChange={(o) => !o && setGunEdit(null)}>
        <DialogContent className="!max-w-4xl sm:!max-w-4xl w-[95vw] max-h-[95vh] overflow-y-auto scrollbar-hidden">
          <DialogHeader>
            <DialogTitle>
              {gunEdit?.personel.ad_soyad} · {santiyeler.find((s) => s.id === gunEdit?.santiyeId)?.is_adi}
            </DialogTitle>
          </DialogHeader>
          {gunEdit && (() => {
            const [yil, ay] = seciliAy.split("-").map(Number);
            const ayBas = `${yil}-${String(ay).padStart(2, "0")}-01`;
            // Ayın GERÇEK gün sayısı (Şubat 28/29, 31 çeken aylar 31). Tam ay → 30
            // sabitlemesi ayInGun içinde (ayBordroGun) uygulanır; kısmi dönem gerçek gün.
            const sonGun = new Date(yil, ay, 0).getDate();
            const ayBit = `${yil}-${String(ay).padStart(2, "0")}-${String(sonGun).padStart(2, "0")}`;
            const today = yerelBugun();
            // Aktif atama için sanal bitiş: ay sınırı veya bugün
            const aktifSanal = today >= ayBas && today <= ayBit ? today : ayBit;
            // Bu personel × şantiye için, seçili ay ile çakışan atamalar
            const liste = atamalar
              .filter((a) => a.personel_id === gunEdit.personel.id && a.santiye_id === gunEdit.santiyeId)
              .filter((a) => {
                const bitisHam = a.bitis_tarihi ?? aktifSanal;
                if (a.baslangic_tarihi > ayBit) return false;
                if (bitisHam < ayBas) return false;
                return true;
              })
              .sort((a, b) => a.baslangic_tarihi.localeCompare(b.baslangic_tarihi));

            const gFark = (a: string, b: string) => {
              const ta = new Date(a + "T00:00:00").getTime();
              const tb = new Date(b + "T00:00:00").getTime();
              return Math.max(0, Math.round((tb - ta) / 86400000) + 1);
            };
            const ayInGun = (a: PersonelAtamaGecmisi) => {
              const bitisHam = a.bitis_tarihi ?? aktifSanal;
              const cb = a.baslangic_tarihi > ayBas ? a.baslangic_tarihi : ayBas;
              const cbt = bitisHam < ayBit ? bitisHam : ayBit;
              // Prim gün kuralı: tam ay (Şubat dahil) → 30; kısmi → gerçek gün.
              return ayBordroGun(gFark(cb, cbt), seciliAy);
            };

            const toplamAylikGun = liste.reduce((s, a) => s + ayInGun(a), 0);

            // Şantiyenin teknik personel listesi (iş formunda girilen isimler)
            const santiyeKayit = santiyeler.find((s) => s.id === gunEdit.santiyeId);
            const santiyeTeknikIsimleri = santiyeKayit?.teknik_personeller ?? [];
            // "Teknik personele gerek yok" tıklı iş → DB'de teknik_personeller = []  (boş dizi).
            // Legacy/tanımsız iş → null/undefined. Bu ikisini ayırt ederek "gerek yok" durumunda
            // tek checkbox fallback'ini de gizleyelim — kullanıcı explicit kapatmış demektir.
            const teknikGerekliDegil = Array.isArray(santiyeKayit?.teknik_personeller)
              && santiyeKayit!.teknik_personeller!.length === 0;
            // INDEX-BAZLI KEY: "Şantiye Şefi#0" gibi. Aynı isim 2 kez varsa farklı index → farklı key.
            // DB'ye yazılırken bu format ile yazılır, görsel olarak sadece isim gösterilir.
            // AYNI ADLI ROLLER NUMARALANIR. Eskişehir'de "Saha Elemanı …" iki kez geçiyor;
            // iki satırın yazısı birebir aynı olduğu için hangisini tiklediğiniz görünmüyordu
            // ("seçildi" diyor ama tik ikizine düşüyor sanılıyordu). Ad tek geçiyorsa numara yok.
            const adSayisi = new Map<string, number>();
            for (const i of santiyeTeknikIsimleri) adSayisi.set(i, (adSayisi.get(i) ?? 0) + 1);
            const adSira = new Map<string, number>();
            const teknikSecenekleri = santiyeTeknikIsimleri.map((isim, idx) => {
              const n = (adSira.get(isim) ?? 0) + 1;
              adSira.set(isim, n);
              return {
                isim,
                etiket: (adSayisi.get(isim) ?? 0) > 1 ? `${isim}  (${n}. kişi)` : isim,
                key: `${isim}#${idx}`,
              };
            });
            // Şu an bu personele atanmış keys (DB'de "Şantiye Şefi#0" gibi virgülle ayrılmış)
            const mevcutKeyStr = teknikKayitlari.find(
              (r) => r.personel_id === gunEdit.personel.id && r.santiye_id === gunEdit.santiyeId,
            )?.teknik_isim ?? "";
            const mevcutKeyListesi = teknikAnahtarlari(mevcutKeyStr);
            // Geriye uyumluluk: eski kayıt key formatı olmayan "Şantiye Şefi" gibi ise,
            // listedeki İLK eşleşen indeksi ile yorumla.
            const mevcutKeySet = new Set<string>();
            for (const raw of mevcutKeyListesi) {
              if (raw.includes("#")) {
                mevcutKeySet.add(raw);
              } else {
                // Eski format: ilk eşleşen ismi key'e dönüştür
                const eslesen = teknikSecenekleri.find((o) => o.isim === raw && !mevcutKeySet.has(o.key));
                if (eslesen) mevcutKeySet.add(eslesen.key);
              }
            }
            const teknikMi = mevcutKeySet.size > 0
              || !!teknikPersonelMap.get(gunEdit.personel.id)?.has(gunEdit.santiyeId);

            // Bir key'i seç/kaldır — TEK SEÇİM (radio button davranışı, index-bazlı).
            const toggleTeknikIsim = async (key: string) => {
              const ayniKeye_yeniden_tiklandi = mevcutKeySet.has(key) && mevcutKeySet.size === 1;
              const yeniIsTeknik = !ayniKeye_yeniden_tiklandi;
              const yeniIsimStr = yeniIsTeknik ? key : "";
              // Display amaçlı: key'den ismi çıkar (eski format için key === isim)
              const goruntuIsim = key.includes("#") ? key.split("#")[0] : key;

              // OPTIMISTIC UPDATE: state'i hemen güncelle
              setTeknikKayitlari((prev) => {
                const filtered = prev.filter(
                  (r) => !(r.personel_id === gunEdit.personel.id && r.santiye_id === gunEdit.santiyeId),
                );
                filtered.push({
                  personel_id: gunEdit.personel.id,
                  santiye_id: gunEdit.santiyeId,
                  is_teknik: yeniIsTeknik,
                  teknik_isim: yeniIsTeknik ? yeniIsimStr : null,
                });
                return filtered;
              });

              try {
                await setPersonelTeknikSantiye(
                  gunEdit.personel.id,
                  gunEdit.santiyeId,
                  yeniIsTeknik,
                  yeniIsTeknik ? yeniIsimStr : null,
                );
                toast.success(yeniIsTeknik
                  ? `"${goruntuIsim}" seçildi.`
                  : `"${goruntuIsim}" kaldırıldı.`);
              } catch (err) {
                console.error("[teknik personel toggle] Hata:", err);
                const msg = err instanceof Error ? err.message : String(err);
                toast.error(`Kayıt yapılamadı: ${msg}`);
                await loadData();
              }
            };

            return (
              <div className="space-y-3 py-2">
                <div className="text-xs text-gray-500">
                  Ay: <span className="font-semibold">{ayLabel(seciliAy)}</span> · Toplam atama: {liste.length}
                </div>

                {/* 2-kolon yerleşim: SOL = Teknik Personel (tam yükseklik),
                    SAĞ = Hızlı Manuel Gün Girişi + Giriş/Çıkış Tarihleri.
                    Bilgi Notu ise grid'in altında TAM GENİŞLİK. Mobilde alt alta. */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {/* ────────── SOL KOLON ────────── */}
                  <div className="space-y-3">
                {/* Teknik Personel — şantiyenin teknik isim listesi, her isim ayrı checkbox.
                    Başka personele atanmış isimler PASİF (tikli + disabled) görünür,
                    yanlarında o personelin adı gösterilir.
                    Atamalara, giriş/çıkış tarihlerine ETKİSİ YOKTUR. */}
                {!isReadOnly && yDuzenle && teknikSecenekleri.length > 0 && (() => {
                  // Başka personellere atanmış key'leri topla: key → ad_soyad
                  // (key formatı "isim#index" — index olmayan eski kayıtlar için ilk eşleşene mapleme)
                  const baskaPersonelinKeyi = new Map<string, string>();
                  for (const r of teknikKayitlari) {
                    if (r.santiye_id !== gunEdit.santiyeId) continue;
                    if (r.personel_id === gunEdit.personel.id) continue;
                    if (!r.is_teknik || !r.teknik_isim) continue;
                    // ÇIKMIŞ KİŞİ ROLÜ KİLİTLEMEZ. Kayıt işten ayrılınca silinmediği için
                    // rol sonsuza kadar "başkasında" görünüyor ve boşalan role yeni kimse
                    // atanamıyordu — oysa uyarı da "bu rol boş" diyor. Kişi o ayda hâlâ
                    // çalışıyorsa kilit sürer, çıkmışsa rol serbest kalır.
                    if (!ayindaTeknikMi(r.personel_id, r.santiye_id)) continue;
                    const rawKeyler = teknikAnahtarlari(r.teknik_isim);
                    const baskaPersonel = personeller.find((p) => p.id === r.personel_id);
                    const ad = baskaPersonel?.ad_soyad ?? "—";
                    for (const raw of rawKeyler) {
                      if (raw.includes("#")) {
                        baskaPersonelinKeyi.set(raw, ad);
                      } else {
                        // Eski format — ilk eşleşen index'i bul
                        const eslesen = teknikSecenekleri.find(
                          (o) => o.isim === raw && !baskaPersonelinKeyi.has(o.key),
                        );
                        if (eslesen) baskaPersonelinKeyi.set(eslesen.key, ad);
                      }
                    }
                  }
                  return (
                    <div className={`p-2.5 rounded-lg border ${
                      teknikMi ? "bg-indigo-50 border-indigo-200" : "bg-white border-gray-200"
                    }`}>
                      <div className="text-sm font-semibold text-[#1E3A5F] mb-1.5">
                        Teknik Personel
                        {mevcutKeySet.size > 0 && (
                          <span className="ml-2 text-[9px] text-indigo-700 font-normal">
                            (1 seçili)
                          </span>
                        )}
                      </div>
                      <div className="space-y-1">
                        {teknikSecenekleri.map(({ etiket, key }) => {
                          const seciliMi = mevcutKeySet.has(key);
                          const baskasinda = baskaPersonelinKeyi.get(key);
                          // Bu key başka birine atanmışsa → pasif (tikli + disabled)
                          if (baskasinda) {
                            return (
                              <div
                                key={key}
                                className="flex items-center gap-2 px-2 py-1.5 rounded border bg-gray-100 border-gray-300 opacity-70 cursor-not-allowed"
                                title={`Bu rol şu an "${baskasinda}" personeline atanmış.`}
                              >
                                <input
                                  type="checkbox"
                                  checked
                                  disabled
                                  className="h-4 w-4 accent-gray-400 cursor-not-allowed"
                                />
                                <span className="text-sm text-gray-600 flex-1 min-w-0">
                                  <span className="line-through">{etiket}</span>
                                  <span className="ml-2 text-[10px] text-red-600 font-semibold">
                                    {baskasinda}'da
                                  </span>
                                </span>
                              </div>
                            );
                          }
                          return (
                            <label
                              key={key}
                              className={`flex items-center gap-2 px-2 py-1.5 rounded border cursor-pointer ${
                                seciliMi ? "bg-indigo-100 border-indigo-300" : "bg-white border-gray-200 hover:bg-gray-50"
                              }`}
                            >
                              <input
                                type="checkbox"
                                className="h-4 w-4 accent-indigo-600"
                                checked={seciliMi}
                                onChange={() => toggleTeknikIsim(key)}
                              />
                              <span className="text-sm text-[#1E3A5F]">{etiket}</span>
                            </label>
                          );
                        })}
                      </div>
                      <div className="text-[10px] text-gray-500 mt-1.5">
                        İşin teknik personel listesi. Bu personele uygulanan rolü seçin (tek seçim).
                        Yeni bir rol seçerseniz öncekinin seçimi kalkar. Soluk olanlar başka personellere atanmış (kilitli).
                        İşten çıkan personelin rolü kilitli kalmaz, yeniden atanabilir.
                      </div>
                    </div>
                  );
                })()}

                {/* Şantiyede teknik personel listesi tanımlı değilse uyarı — eski tikleme ile geri uyumlu.
                    "Teknik personele gerek yok" tıklı (boş dizi) işlerde fallback'i de gizle. */}
                {!isReadOnly && yDuzenle && santiyeTeknikIsimleri.length === 0 && !teknikGerekliDegil && (
                  <label className={`flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer ${
                    teknikMi ? "bg-indigo-50 border-indigo-200" : "bg-white border-gray-200 hover:bg-gray-50"
                  }`}>
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-indigo-600"
                      checked={teknikMi}
                      onChange={async (e) => {
                        const yeniTeknik = e.target.checked;
                        try {
                          await setPersonelTeknikSantiye(gunEdit.personel.id, gunEdit.santiyeId, yeniTeknik);
                          await loadData();
                        } catch (err) {
                          console.error("[teknik personel toggle] Hata:", err);
                          const msg = err instanceof Error ? err.message : String(err);
                          toast.error(`Kayıt yapılamadı: ${msg}`);
                        }
                      }}
                    />
                    <div className="flex-1">
                      <div className="text-sm font-semibold text-[#1E3A5F]">
                        Teknik Personel
                        {teknikMi && (
                          <span className="ml-2 text-[9px] bg-indigo-100 text-indigo-700 px-1.5 py-0.5 rounded font-bold">AÇIK</span>
                        )}
                      </div>
                      <div className="text-[10px] text-amber-700">
                        Bu işin teknik personel listesi tanımlı değil. Yönetim → Şantiyeler &gt; İş Düzenle'den isimler ekleyebilirsiniz.
                      </div>
                    </div>
                  </label>
                )}
                  </div>
                  {/* ────────── SAĞ KOLON ────────── */}
                  <div className="space-y-3">

                {/* Hızlı manuel gün girişi — atama tarihlerini DEĞİŞTİRMEZ.
                    HEM admin HEM diğerleri için max = doğal hesap × ay sonu (çıkış tarihi varsa o tarihe kadar).
                    Fark: admin sınır aşılınca da KAYDEDEBİLİR (adminBypass), diğerleri kaydedemez.
                    Her durumda kırmızı uyarı görünür. */}
                {!isReadOnly && (yDuzenle || yEkle) && (() => {
                  const naturalMax = naturalGunMap.get(gunEdit.personel.id)?.get(gunEdit.santiyeId) ?? sonGun;
                  const max = Math.min(sonGun, naturalMax);
                  // Çıkışı yapılmış (kapalı) atamaların bu ayki günü = manuel toplam tabanı.
                  // liste & ayInGun, dış IIFE'de bu personel×şantiye için zaten hesaplı.
                  // Açık (Halen) atamalar tabana dahil edilmez — onların günü düşürülebilir.
                  const kapaliGun = liste.reduce((s, a) => s + (a.bitis_tarihi ? ayInGun(a) : 0), 0);
                  return (
                    <ManuelGunHizliKart
                      mevcutGun={gunMap.get(gunEdit.personel.id)?.get(gunEdit.santiyeId) ?? 0}
                      // Kayıt yoksa kutu BOŞ açılsın; kullanıcının yazdığı 0 gerçek değer olarak kaydedilsin.
                      kayitliMi={manuelGunler.some((m) => m.personel_id === gunEdit.personel.id && m.santiye_id === gunEdit.santiyeId && m.ay === seciliAy)}
                      aySonGun={max}
                      ayMinGun={Math.min(kapaliGun, max)}
                      adminBypass={isYonetici}
                      onDegis={(p) => setGunEditBekleyen((prev) => ({ ...prev, manuelGun: p ?? undefined }))}
                    />
                  );
                })()}

                {/* Giriş / Çıkış Tarihleri — atama editörü.
                    SADECE bu şantiyedeki atamalar gösterilir (santiye_id filtresi).
                    Tarih sırasına göre yeniden eskiye. Varsayılan: en yeni 2 atama,
                    fazlası varsa "Devamını Gör" butonuyla açılır.
                    SADECE ADMIN (yönetici) görebilir/düzenleyebilir. */}
                {!isReadOnly && isYonetici && (() => {
                  const tumAtamalar = atamalar
                    .filter((a) => a.personel_id === gunEdit.personel.id && a.santiye_id === gunEdit.santiyeId)
                    .sort((a, b) => b.baslangic_tarihi.localeCompare(a.baslangic_tarihi));
                  return (
                    <AtamaListesi
                      atamalar={tumAtamalar}
                      liste={liste}
                      ayInGun={ayInGun}
                      onDegis={(id, p) => setGunEditBekleyen((prev) => {
                        const m = new Map(prev.atamalar);
                        if (p) m.set(id, p); else m.delete(id);
                        return { ...prev, atamalar: m };
                      })}
                      onDelete={(id) => gunEditAtamaSil(id)}
                      isYonetici={isYonetici}
                    />
                  );
                })()}

                {liste.length === 0 && (
                  <p className="text-sm text-gray-400 italic">Bu ay için atama yok.</p>
                )}
                  </div>
                  {/* ────────── /SAĞ KOLON ────────── */}
                </div>

                {/* Bilgi Notu — TAM GENİŞLİK (grid dışında). Kalıcı, ay-bağımsız. */}
                <BilgiNotuKarti
                  personelId={gunEdit.personel.id}
                  santiyeId={gunEdit.santiyeId}
                  notlar={bilgiNotlari}
                  onDegis={(v) => setGunEditBekleyen((prev) => ({ ...prev, not: v ?? undefined }))}
                />

                {/* TEK KAYDET: bölümlerde biriken tüm değişiklikler (manuel gün + atama tarihleri +
                    bilgi notu) birlikte kaydedilir. Geçersiz değişiklik (tarih hatası / limit aşımı)
                    varken buton kilitli kalır. */}
                {(() => {
                  const b = gunEditBekleyen;
                  const bekleyenSayi = (b.manuelGun !== undefined ? 1 : 0) + b.atamalar.size + (b.not !== undefined ? 1 : 0);
                  const hepsiGecerli = (b.manuelGun?.gecerli ?? true) && [...b.atamalar.values()].every((x) => x.gecerli);
                  return (
                    <div className="flex items-center justify-end gap-2 pt-2 border-t">
                      {bekleyenSayi > 0 && (
                        <span className={`text-[11px] mr-auto ${hepsiGecerli ? "text-blue-600" : "text-red-600"}`}>
                          {hepsiGecerli
                            ? `${bekleyenSayi} bekleyen değişiklik`
                            : "Geçersiz değişiklik var — kırmızı uyarıları düzeltin"}
                        </span>
                      )}
                      <Button variant="outline" onClick={() => setGunEdit(null)}>Kapat</Button>
                      <Button
                        disabled={bekleyenSayi === 0 || !hepsiGecerli || gunEditKaydediyor}
                        onClick={gunEditToptanKaydet}
                        className="bg-[#1E3A5F] hover:bg-[#16304f] text-white"
                      >
                        {gunEditKaydediyor ? "Kaydediliyor..." : "Kaydet"}
                      </Button>
                    </div>
                  );
                })()}
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Toplu Transfer Dialog */}
      <Dialog open={topluTransferAcik} onOpenChange={(o) => !o && setTopluTransferAcik(false)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{selectedKeys.size > 1 ? "Toplu Transfer" : "Transfer"} ({selectedKeys.size} kişi)</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <p className="text-sm text-gray-600">
              Seçili personeller hangi şantiyeye transfer edilsin?
            </p>
            <div>
              <Label className="text-xs">Hedef Şantiye <span className="text-red-500">*</span></Label>
              <select
                value={topluTransferHedef}
                onChange={(e) => setTopluTransferHedef(e.target.value)}
                className="w-full h-9 rounded-md border border-input bg-white px-3 text-sm"
              >
                <option value="">Şantiye seçin</option>
                {(() => {
                  // Şantiyeleri firma firma grupla → optgroup
                  const grup = new Map<string, typeof filtreliSantiyeler>();
                  for (const s of filtreliSantiyeler) {
                    const fId = s.yuklenici_firma_id || "__firmasiz__";
                    if (!grup.has(fId)) grup.set(fId, []);
                    grup.get(fId)!.push(s);
                  }
                  // Firma sırasını korumak için sira_no'ya göre (Yönetim > Firmalar sırası)
                  const firmaSiraMap = new Map<string, number>();
                  firmalar.forEach((f, i) => firmaSiraMap.set(f.id, i));
                  const firmaIds = Array.from(grup.keys()).sort((a, b) => {
                    const fa = firmaSiraMap.get(a) ?? Number.MAX_SAFE_INTEGER;
                    const fb = firmaSiraMap.get(b) ?? Number.MAX_SAFE_INTEGER;
                    return fa - fb;
                  });
                  return firmaIds.map((fId) => {
                    const firma = firmalar.find((f) => f.id === fId);
                    const firmaAd = firma?.firma_adi ?? "(Firma atanmamış)";
                    return (
                      <optgroup key={fId} label={firmaAd}>
                        {grup.get(fId)!.map((s) => (
                          <option key={s.id} value={s.id}>{s.is_adi}</option>
                        ))}
                      </optgroup>
                    );
                  });
                })()}
              </select>
            </div>
            {/* Çıkış ve Giriş tarihleri ayrı — eski şantiyeden ayrılma ve
                yeni şantiyeye başlama günleri */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-xs text-red-700 font-semibold">
                  Çıkış Tarihi <span className="text-red-500">*</span>
                </Label>
                {(() => {
                  const today = new Date();
                  const min = new Date(); min.setDate(min.getDate() - GERIYE_DONUK_GUN);
                  const fmtIso = (d: Date) => tarihStr(d);
                  return (
                    <Input
                      type="date"
                      value={topluTransferTarih}
                      min={isYonetici ? undefined : fmtIso(min)}
                      max={isYonetici ? undefined : fmtIso(today)}
                      onChange={(e) => setTopluTransferTarih(e.target.value)}
                    />
                  );
                })()}
                <p className="text-[10px] text-gray-500 mt-0.5">Eski şantiyeden ayrılma günü</p>
              </div>
              <div>
                <Label className="text-xs text-emerald-700 font-semibold">
                  Giriş Tarihi
                </Label>
                <Input
                  type="date"
                  value={topluTransferGirisTarih}
                  onChange={(e) => setTopluTransferGirisTarih(e.target.value)}
                />
                <p className="text-[10px] text-gray-500 mt-0.5">
                  Otomatik (çıkış + 1 gün) — değiştirilebilir
                </p>
              </div>
            </div>
            <p className="text-[10px] text-gray-500">
              {isYonetici
                ? "🔓 Admin: istediğiniz tarihi girebilirsiniz."
                : `Bugünden en fazla ${GERIYE_DONUK_GUN} gün geriye tarih girebilirsiniz.`}
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t">
              <Button variant="outline" size="sm" onClick={() => setTopluTransferAcik(false)}>İptal</Button>
              <Button
                size="sm"
                className="bg-blue-600 hover:bg-blue-700 text-white"
                disabled={!topluTransferHedef || topluTransferIsleniyor}
                onClick={topluTransferYap}
              >
                {topluTransferIsleniyor ? "Transfer ediliyor..." : `Transfer Et (${selectedKeys.size})`}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Toplu Çıkış Onayı + Tarih */}
      <Dialog open={topluCikisOnay} onOpenChange={(o) => !o && setTopluCikisOnay(false)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>{selectedKeys.size > 1 ? "Toplu İşten Çıkar" : "İşten Çıkar"}</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <p className="text-sm text-gray-700">
              <span className="font-bold">{selectedKeys.size} kişi</span> işten çıkarılacak ve muhasebeye{selectedKeys.size > 1 ? " toplu" : ""} mail kuyruğuna eklenecek.
            </p>
            <div>
              <Label className="text-xs">Çıkış Tarihi <span className="text-red-500">*</span></Label>
              {(() => {
                const today = new Date();
                const min = new Date(); min.setDate(min.getDate() - GERIYE_DONUK_GUN);
                const fmtIso = (d: Date) => tarihStr(d);
                return (
                  <Input
                    type="date"
                    value={topluCikisTarih}
                    min={isYonetici ? undefined : fmtIso(min)}
                    max={isYonetici ? undefined : fmtIso(today)}
                    onChange={(e) => setTopluCikisTarih(e.target.value)}
                  />
                );
              })()}
              <p className="text-[10px] text-gray-500 mt-0.5">
                {isYonetici
                  ? "🔓 Admin: istediğiniz tarihi girebilirsiniz."
                  : `Bugünden en fazla ${GERIYE_DONUK_GUN} gün geriye tarih girebilirsiniz.`}
              </p>
            </div>
            <div className="flex gap-2 justify-end pt-2 border-t">
              <Button variant="outline" size="sm" onClick={() => setTopluCikisOnay(false)}>İptal</Button>
              <Button variant="destructive" size="sm" disabled={topluCikisIsleniyor} onClick={topluCikarYap}>
                {topluCikisIsleniyor ? "İşleniyor..." : "Çıkar (Mail Kuyruğa)"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Çıkış Onayı + Tarih */}
      <Dialog open={!!cikisOnay} onOpenChange={(o) => !o && setCikisOnay(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>İşten Çıkar</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <p className="text-sm text-gray-700">
              <span className="font-bold">{cikisOnay?.personel.ad_soyad}</span>
              {cikisOnay && (() => {
                const sAd = santiyeler.find((s) => s.id === cikisOnay.santiyeId)?.is_adi;
                return sAd ? <span> · <span className="text-red-600 font-semibold">{sAd}</span> şantiyesinden çıkarılacak.</span> : null;
              })()}
            </p>
            <p className="text-[10px] text-gray-500">
              ℹ️ Bu işlem yalnızca seçilen şantiyedeki atamayı kapatır — personel diğer şantiyelerde aktifse orada kalır.
            </p>
            <div>
              <Label className="text-xs">Çıkış Tarihi <span className="text-red-500">*</span></Label>
              {(() => {
                const today = new Date();
                const min = new Date(); min.setDate(min.getDate() - GERIYE_DONUK_GUN);
                const fmtIso = (d: Date) => tarihStr(d);
                return (
                  <Input
                    type="date"
                    value={cikisTarih}
                    min={isYonetici ? undefined : fmtIso(min)}
                    max={isYonetici ? undefined : fmtIso(today)}
                    onChange={(e) => setCikisTarih(e.target.value)}
                  />
                );
              })()}
              <p className="text-[10px] text-gray-500 mt-0.5">
                {isYonetici
                  ? "🔓 Admin: istediğiniz tarihi girebilirsiniz."
                  : `Bugünden en fazla ${GERIYE_DONUK_GUN} gün geriye tarih girebilirsiniz.`}
              </p>
            </div>
            <div className="flex gap-2 justify-end pt-2 border-t">
              <Button variant="outline" size="sm" onClick={() => setCikisOnay(null)}>İptal</Button>
              <Button variant="destructive" size="sm" onClick={cikisYap}>Çıkar + Mail Kuyruğa</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Teknik Personel Sorusu — yeni iş eklendiğinde işyeri teslim tarihi ile giriş için */}
      <Dialog
        open={!!teknikSorusu}
        onOpenChange={(o) => {
          if (!o && teknikSorusu) {
            teknikSorusu.resolve("iptal");
            setTeknikSorusu(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Teknik Personel Onayı</DialogTitle>
          </DialogHeader>
          {teknikSorusu && (() => {
            const t = teknikSorusu;
            const fmtTr = (iso: string) => {
              const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
              if (!m) return iso;
              return `${m[3]}.${m[2]}.${m[1]}`;
            };
            const overflow = t.eklenecekKisiSayisi > t.kalanSlot;
            const teknikN = Math.min(t.kalanSlot, t.eklenecekKisiSayisi);
            const normalN = Math.max(0, t.eklenecekKisiSayisi - t.kalanSlot);
            return (
              <div className="space-y-3 py-2">
                <div className="bg-amber-50 border border-amber-200 rounded p-2.5 text-sm leading-relaxed">
                  <p>
                    <span className="font-bold text-[#1E3A5F]">{t.santiyeAd}</span> işi için
                    <strong> {t.teknikSayisi} kişi teknik personel</strong> olarak işe alınmalıdır.
                  </p>
                  <p className="mt-2 text-xs text-amber-800">
                    Kalan teknik personel kontenjanı: <strong>{t.kalanSlot} kişi</strong>
                    {" · "}
                    Eklediğiniz: <strong>{t.eklenecekKisiSayisi} kişi</strong>
                  </p>
                </div>

                {overflow && (
                  <div className="bg-blue-50 border-2 border-blue-300 rounded p-2.5 text-xs leading-relaxed">
                    <p className="font-semibold text-blue-900 mb-1">⚠️ Kontenjan aşımı: kişiler bölünecek</p>
                    <p className="text-blue-800">
                      Evet derseniz <strong>ilk {teknikN} kişi</strong> teknik personel olarak (teslim tarihi: <strong>{fmtTr(t.teslimTarihi)}</strong>),
                      kalan <strong>{normalN} kişi</strong> ise <strong>bugün</strong> tarihi ile eklenecek.
                    </p>
                    <p className="text-[10px] text-blue-700 mt-1">
                      Hangi kişilerin teknik personel olacağına karar vermek istiyorsanız İptal'e basın ve daha az kişi seçerek tekrar deneyin.
                    </p>
                  </div>
                )}

                {/* Seçilen kişilerin listesi — kim teknik kim normal olacak */}
                <div className="bg-white border border-gray-200 rounded p-2.5 text-xs space-y-2">
                  {teknikN > 0 && (
                    <div>
                      <div className="font-semibold text-emerald-700 mb-1">
                        ✓ Teknik personel olacak ({teknikN} kişi · teslim tarihi {fmtTr(t.teslimTarihi)}):
                      </div>
                      <ul className="space-y-0.5 ml-3">
                        {t.kisiAdlari.slice(0, teknikN).map((ad, i) => (
                          <li key={`tek-${i}`} className="text-emerald-800">• {ad}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {normalN > 0 && (
                    <div className={teknikN > 0 ? "border-t pt-2" : ""}>
                      <div className="font-semibold text-gray-700 mb-1">
                        — Bugün tarihi ile eklenecek ({normalN} kişi):
                      </div>
                      <ul className="space-y-0.5 ml-3">
                        {t.kisiAdlari.slice(teknikN).map((ad, i) => (
                          <li key={`nor-${i}`} className="text-gray-700">• {ad}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                <p className="text-sm text-gray-700">
                  Şu an eklediğiniz <strong>{t.eklenecekKisiSayisi} kişi</strong> teknik personel mi?
                </p>
                <div className="text-[11px] text-gray-500 leading-relaxed border-l-2 border-blue-300 pl-2">
                  <strong className="text-emerald-700">Evet</strong>:
                  {overflow ? (
                    <> İlk {teknikN} kişi teknik personel (teslim tarihi <strong>{fmtTr(t.teslimTarihi)}</strong>), kalan {normalN} kişi bugün</>
                  ) : (
                    <> Hepsi teknik personel — başlangıç tarihi = İşyeri teslim tarihi (<strong>{fmtTr(t.teslimTarihi)}</strong>)</>
                  )}
                  <br />
                  <strong className="text-gray-700">Hayır</strong>: Hepsi bugün tarihi (normal giriş)
                </div>
                <div className="flex gap-2 justify-end pt-2 border-t flex-wrap">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => { t.resolve("iptal"); setTeknikSorusu(null); }}
                  >
                    İptal
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => { t.resolve("hayir"); setTeknikSorusu(null); }}
                  >
                    Hayır (Hepsi Bugün)
                  </Button>
                  <Button
                    size="sm"
                    className="bg-emerald-600 hover:bg-emerald-700 text-white"
                    onClick={() => { t.resolve("evet"); setTeknikSorusu(null); }}
                  >
                    {overflow ? `Evet (İlk ${teknikN} Teknik)` : "Evet (Teslim Tarihi)"}
                  </Button>
                </div>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Mail Önizleme + Gönder */}
      <Dialog open={mailDialogAcik} onOpenChange={setMailDialogAcik}>
        <DialogContent className="w-[95vw] max-w-[95vw] sm:max-w-3xl max-h-[90vh] overflow-y-auto overflow-x-hidden p-3 sm:p-6">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Eye size={18} /> Mail Önizleme — {pending.length} değişiklik
            </DialogTitle>
          </DialogHeader>
          {pending.length === 0 ? (
            <p className="text-sm text-gray-500 py-6 text-center">Bekleyen değişiklik yok.</p>
          ) : (
            <div className="space-y-3 py-2">
              {(() => {
                // Firma bazlı SMTP durumu — her firmanın kendi SMTP'si ile gönderim yapılır
                const firmaIdGruplari = new Map<string, number>();
                for (const p of pending) {
                  const k = p.firmaId || "__fallback__";
                  firmaIdGruplari.set(k, (firmaIdGruplari.get(k) ?? 0) + 1);
                }
                return (
                  <>
                    <div className="text-xs text-gray-500">
                      Alıcı: <span className="font-semibold text-gray-800">{muhasebeEmail || "(tanımsız!)"}</span>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 min-w-0">
                      <div className="text-[11px] font-semibold text-slate-700 mb-1.5">Gönderici Firmalar (her biri kendi SMTP'si ile gönderir):</div>
                      <ul className="space-y-1">
                        {Array.from(firmaIdGruplari).map(([fId, sayi]) => {
                          const firma = firmalar.find((f) => f.id === fId);
                          const firmaAd = firma?.firma_adi ?? (fId === "__fallback__" ? "(Firma atanmamış)" : "(silinmiş firma)");
                          const smtpOK = !!firma && !!firma.smtp_host && !!firma.smtp_user && !!firma.smtp_password;
                          return (
                            <li
                              key={fId}
                              className={`text-[11px] flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2 px-2 py-1 rounded min-w-0 ${smtpOK ? "bg-emerald-50" : "bg-red-50 border border-red-200"}`}
                            >
                              {/* Mobilde firma adı kendi satırında, break-words ile sarılır */}
                              <span className="font-semibold min-w-0 sm:flex-1 break-words" title={firmaAd}>
                                {smtpOK ? "✓" : "⚠️"} {firmaAd}
                              </span>
                              <span className="flex items-center gap-2 flex-shrink-0 whitespace-nowrap">
                                <span className={smtpOK ? "text-emerald-700" : "text-red-700"}>
                                  {smtpOK ? "SMTP hazır" : "SMTP eksik"}
                                </span>
                                <span className="text-gray-500">{sayi} kayıt</span>
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                      {Array.from(firmaIdGruplari).some(([fId]) => {
                        const firma = firmalar.find((f) => f.id === fId);
                        return !firma || !firma.smtp_host || !firma.smtp_user || !firma.smtp_password;
                      }) && (
                        <p className="text-[10px] text-red-700 mt-2 leading-relaxed">
                          ⚠️ SMTP eksik firmalar için mail GÖNDERİLMEZ. Yönetim &gt; Firmalar sayfasından firmaların SMTP Host/User/Password/Port alanlarını doldurun ve tekrar deneyin.
                        </p>
                      )}
                    </div>
                  </>
                );
              })()}
              {/* Kategori bazlı listeleme */}
              {(["giris", "transfer", "cikis"] as const).map((tip) => {
                const liste = pending.filter((p) => p.tip === tip);
                if (liste.length === 0) return null;
                const baslik = tip === "giris" ? "İşe Girişler" : tip === "cikis" ? "İşten Çıkışlar" : "Şantiye Transferleri";
                const renk = tip === "giris" ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                  : tip === "cikis" ? "bg-red-50 border-red-200 text-red-800"
                  : "bg-blue-50 border-blue-200 text-blue-800";
                return (
                  <div key={tip} className={`border rounded-lg p-3 ${renk}`}>
                    <div className="font-bold text-sm mb-2">{baslik} ({liste.length})</div>
                    <ul className="space-y-1.5">
                      {liste.map((c) => {
                        const not = satirNotlari[c.id] ?? otomatikPuantajNotu(c);
                        // Kullanıcı henüz dokunmadıysa ve dolu ise: otomatik üretilmiş öneri
                        const otomatik = satirNotlari[c.id] === undefined && not !== "";
                        return (
                        <li key={c.id} className="text-xs bg-white/70 rounded px-2 py-1.5 min-w-0">
                          <div className="flex items-start gap-2">
                            <div className="flex-1 min-w-0 overflow-hidden">
                              <div className="font-semibold text-gray-800 truncate" title={c.personelAd}>{c.personelAd}</div>
                              <div className="text-gray-500 text-[10px] break-words [overflow-wrap:anywhere]">
                                {c.personelTc && <span className="font-mono">{c.personelTc}</span>}
                                {c.personelMeslek && <span> · {c.personelMeslek}</span>}
                                <br />
                                {c.tip === "transfer" ? (
                                  <>
                                    <span>
                                      <span className="text-red-700 font-semibold">{c.onceSantiyeAd ?? "—"}</span>
                                      {" "}<ArrowRight size={10} className="inline" />{" "}
                                      <span className="text-emerald-700 font-semibold">{c.santiyeAd ?? "—"}</span>
                                    </span>
                                    <br />
                                    <span className="text-red-700 font-semibold">çıkış: {gunAyYil(c.cikisTarih ?? c.tarih)}</span>
                                    <span className="text-gray-400"> · </span>
                                    <span className="text-emerald-700 font-semibold">giriş: {gunAyYil(c.tarih)}</span>
                                  </>
                                ) : c.tip === "giris" ? (
                                  <>
                                    <span className="text-emerald-700 font-semibold">{c.santiyeAd ?? "—"}</span>
                                    <span className="ml-1 text-emerald-700 font-semibold">(giriş: {gunAyYil(c.tarih)})</span>
                                  </>
                                ) : (
                                  <>
                                    <span className="text-red-700 font-semibold">{c.onceSantiyeAd ?? "—"}</span>
                                    <span className="ml-1 text-red-700 font-semibold">(çıkış: {gunAyYil(c.tarih)})</span>
                                  </>
                                )}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => pendingSil(c.id)}
                              className="p-1 text-gray-400 hover:text-red-600 flex-shrink-0"
                              title="Bu satırı kuyruktan kaldır + DB geri al"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                          {/* Personel bazlı not — mailde kırmızı renkle satırın altında çıkar.
                              Elle gün girilmiş çıkış/transferlerde otomatik doldurulur; kullanıcı
                              değiştirebilir, devamına yazabilir ya da boşaltıp kaldırabilir. */}
                          <input
                            type="text"
                            value={not}
                            onChange={(e) => setSatirNotlari((prev) => ({ ...prev, [c.id]: e.target.value }))}
                            placeholder="Bu personel için not (mailde kırmızı renkle gözükür)"
                            title={otomatik ? "Otomatik öneri — değiştirebilir, devamına yazabilir veya silebilirsiniz." : undefined}
                            className="mt-1 w-full text-[11px] border border-red-200 bg-red-50/40 rounded px-1.5 py-1 outline-none placeholder:text-red-300 text-red-700 focus:border-red-500 focus:bg-white"
                          />
                          {otomatik && (
                            <div className="text-[9px] text-red-400 mt-0.5 leading-tight">
                              Otomatik öneri — düzenleyebilir veya silebilirsiniz.
                            </div>
                          )}
                        </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
              <div>
                <Label className="text-xs">Ek Not (opsiyonel — mailin sonuna eklenir)</Label>
                <textarea
                  value={ekMailNotu}
                  onChange={(e) => setEkMailNotu(e.target.value)}
                  rows={2}
                  className="w-full text-xs border rounded px-2 py-1 outline-none focus:border-blue-500"
                  placeholder="Örn. Acil işlem yapılması rica olunur."
                />
              </div>
              <div className={`flex flex-wrap justify-end gap-2 pt-2 border-t sticky bottom-0 bg-white ${ALT_SERIT_DOLGU_KAPAT}`}>
                <Button variant="outline" size="sm" onClick={() => setMailDialogAcik(false)} className="flex-shrink-0">
                  İptal
                </Button>
                <Button
                  size="sm"
                  className="bg-blue-600 hover:bg-blue-700 text-white flex-shrink-0 whitespace-nowrap"
                  onClick={bulkMailGonder}
                  disabled={mailGonderiliyor || !muhasebeEmail || firmalar.length === 0}
                >
                  <Send size={14} className="mr-1" />
                  {mailGonderiliyor ? "Gönderiliyor..." : "Mail Gönder"}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* İşe geri alma */}
      <Dialog open={!!geriAlPersonel} onOpenChange={(o) => !o && setGeriAlPersonel(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>İşe Geri Al</DialogTitle></DialogHeader>
          <p className="text-sm text-gray-600 pb-3">
            <span className="font-bold">{geriAlPersonel?.ad_soyad}</span> hangi şantiyede işe başlasın?
          </p>
          <select value={geriAlSantiye} onChange={(e) => setGeriAlSantiye(e.target.value)}
            className="w-full h-9 rounded-md border border-input bg-white px-3 text-sm mb-3">
            <option value="">Şantiye seçin</option>
            {santiyeler.map((s) => <option key={s.id} value={s.id}>{s.is_adi}</option>)}
          </select>
          <div className="flex gap-2 justify-end">
            <Button variant="outline" onClick={() => setGeriAlPersonel(null)}>İptal</Button>
            <Button className="bg-emerald-600 hover:bg-emerald-700 text-white"
              onClick={geriAlYap} disabled={!geriAlSantiye}>Geri Al + Mail</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* TELEFON: sözleşme bilgileri penceresi. Masaüstünde aynı rakamlar kartın sağında
          satır satır duruyor; dar ekranda yan yana sığmadığı için buraya alındı. */}
      <Dialog open={!!bilgiSantiyeId} onOpenChange={(o) => !o && setBilgiSantiyeId(null)}>
        <DialogContent className="max-w-[92vw] sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm leading-snug pr-6">
              {santiyeler.find((x) => x.id === bilgiSantiyeId)?.is_adi ?? "Sözleşme Bilgileri"}
            </DialogTitle>
          </DialogHeader>
          {(() => {
            const b = bilgiSantiyeId ? sozlesmeBilgisi(bilgiSantiyeId) : null;
            if (!b) return <p className="text-sm text-gray-500">Bu iş için sözleşme bilgisi yok.</p>;
            const { prim } = b;
            // Etiket üstte küçük gri, tutar altta büyük — dar ekranda iki sütun sıkışmasın diye.
            const Kalem = ({ etiket, tutar, renk, alt, ustu }: {
              etiket: string; tutar: number; renk: string; alt?: React.ReactNode; ustu?: boolean;
            }) => (
              <div className="py-2 border-b border-gray-100 last:border-b-0">
                <div className={`text-[11px] ${ustu ? "text-gray-400 line-through decoration-red-500 decoration-2" : "text-gray-500"}`}>{etiket}</div>
                <div className={`text-base font-semibold tabular-nums ${ustu ? "text-gray-300 line-through decoration-red-400" : renk}`}>
                  {paraFmt(tutar)} ₺
                </div>
                {alt && <div className="text-[11px] text-gray-500 mt-0.5">{alt}</div>}
              </div>
            );
            return (
              <div className="-mt-1">
                <Kalem etiket="Sözleşme Bedeli" tutar={prim.bedel} renk="text-[#1E3A5F]" />
                <Kalem etiket="Tamamlanan Keşif" tutar={prim.gerceklesen} renk="text-sky-700"
                  alt={prim.gerceklesen > 0 ? (
                    <span className="inline-flex items-center gap-1.5 flex-wrap">
                      <span className="font-semibold text-emerald-700">{yuzdeFmt(b.gerceklesmeOrani)}</span>
                      <span>sözleşme bedelinin</span>
                      {prim.gerceklesenNetsim && <NetsimRozet />}
                    </span>
                  ) : null} />
                <Kalem etiket="Kalan Keşif" tutar={b.kalanKesif} renk="text-amber-600"
                  alt="(sözleşme + ek sözleşme) − tamamlanan keşif" />
                <Kalem etiket="Ek Sözleşme Bedeli" tutar={prim.kesif} renk="text-orange-600" />
                <Kalem etiket="Fiyat Farkı" tutar={prim.ff} renk="text-purple-700"
                  alt={prim.ff !== 0 ? (
                    <span className="inline-flex items-center gap-1.5">
                      {prim.ffNetsim ? <>{"Netsim'den geldi"} <NetsimRozet /></> : "Elle girildi"}
                    </span>
                  ) : null} />
                {b.tahmin > 0 && (
                  <Kalem etiket="Tahmini Fiyat Farkı" tutar={b.tahmin} renk="text-purple-500" ustu={tahminiFFKapali}
                    alt={<>
                      Kalan keşif × {yuzdeFmt(b.ffOran * 100)}
                      {b.sonHakTarih && <> · {new Date(b.sonHakTarih + "T00:00:00").toLocaleDateString("tr-TR")} tarihli son hakediş oranı</>}
                    </>} />
                )}
                {b.tahmin > 0 && (
                  <button type="button" onClick={() => setTahminiFFKapali((v) => !v)}
                    className={`mt-3 w-full h-9 rounded-md border text-xs font-semibold ${
                      tahminiFFKapali
                        ? "border-emerald-300 text-emerald-700 bg-emerald-50"
                        : "border-red-300 text-red-700 bg-red-50"
                    }`}>
                    {tahminiFFKapali ? "Tahmini fiyat farkını hesaba kat" : "Tahmini fiyat farkını hesaba katma"}
                  </button>
                )}
                {/* Kartın altındaki prim satırının aynısı. Tahmini FF anahtarı yukarıda olduğu
                    için değişim hemen altında görünür. */}
                {(() => {
                  const yatmasi = yatmasiGerekenFor(prim);
                  const yatan = prim.yatan;
                  const bordro = bordroToplamForSantiye(bilgiSantiyeId!);
                  const sonuc = yatmasi - yatan - bordro;
                  const sonucRenk = sonuc < 0 ? "text-red-600" : sonuc > 0 ? "text-emerald-700" : "text-gray-600";
                  return (
                    <div className="mt-3 pt-3 border-t">
                      <div className="text-[11px] text-gray-500 leading-relaxed">
                        Yatması Gereken = (sözleşme + ek sözleşme + fiyat farkı
                        {tahminiFFKapali ? "" : " + tahmini FF"}) × %{prim.oran}
                      </div>
                      <div className="mt-1.5 font-mono text-[10px] tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span className="font-semibold text-[#1E3A5F]">{paraFmt(yatmasi)}</span>
                        <span className="text-gray-300">−</span>
                        <span className="font-semibold text-emerald-700">{paraFmt(yatan)}</span>
                        <span className="text-gray-300">−</span>
                        <span className="text-gray-400">{paraFmt(bordro)}</span>
                        <span className="text-gray-300">=</span>
                        <span className={`font-bold ${sonucRenk}`}>{paraFmt(sonuc)}</span>
                      </div>
                      <div className="mt-1 text-[10px] text-gray-400">
                        Yatması Gereken − Yatan Prim − Tahmini Bordro = <span className="font-semibold text-gray-500">Kalan Prim</span>
                      </div>
                    </div>
                  );
                })()}
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* KART SAĞ TIK MENÜSÜ — Sicil Bilgileri / Teknik Personel Ata / Gizle. */}
      {kartMenu && (() => {
        // İŞ SEÇİLİ Mİ? Boş alana sağ tıklandıysa (santiyeId null) işe özgü seçenekler
        // pasiftir — hangi iş için yapılacağı belli değil.
        const kMenuId = kartMenu.santiyeId;
        const kMenuSant = kMenuId ? santiyeler.find((x) => x.id === kMenuId) : undefined;
        const kMenuGizli = kMenuSant?.bordro_gizli === true;
        const isSecili = !!kMenuId;
        const pasifSinif = "disabled:cursor-not-allowed disabled:text-gray-300 disabled:hover:bg-transparent";
        const pasifIpucu = "Bu seçenek için bir işin üzerine sağ tıklayın.";
        // YAZAN SEÇENEKLER (gizleme, teknik personel ataması) şantiye kaydını değiştirir ve
        // sonucu HERKES görür → salt görüntüleme yetkisinde pasif gelir. Okuyan seçenekler
        // (Sicil Bilgileri, gizlileri göster/sakla) herkese açık kalır.
        const yazPasif = !isSecili || !yDuzenle;
        const yazIpucu = !isSecili ? pasifIpucu : "Bunun için \"düzenle\" yetkisi gerekir — sonucu herkes görür.";
        return (
        <>
          <div className="fixed inset-0 z-[85]"
            ref={perdeRef}
            onClick={() => { if (Date.now() - kartMenuAcilisRef.current < 500) return; setKartMenu(null); }}
            // Menü açıkken başka bir yere sağ tıklamak / basılı tutmak menüyü ORAYA taşır.
            // Perde her şeyin üstünde durduğu için altta ne olduğu elementFromPoint ile bulunur.
            {...uzunBasma((mx, my) => {
              const perde = perdeRef.current;
              if (perde) perde.style.pointerEvents = "none";
              const alt = document.elementFromPoint(mx, my) as HTMLElement | null;
              if (perde) perde.style.pointerEvents = "";
              if (alt?.closest("input, textarea, select, [contenteditable='true']")) { setKartMenu(null); return; }
              kartMenusunuAc(mx, my, alt);
            }, { durdur: true })} />
          <div className="fixed z-[90] w-[280px] max-w-[92vw] rounded-lg border border-gray-200 bg-white py-1 shadow-xl"
            style={{
              left: Math.min(kartMenu.x, (typeof window !== "undefined" ? window.innerWidth : 400) - 292),
              top: Math.min(kartMenu.y, (typeof window !== "undefined" ? window.innerHeight : 800) - 190),
            }}>
            <div className="px-3 pb-1.5 pt-1 text-[11px] font-semibold text-gray-400 truncate" title={kartMenu.santiyeAd}>
              {isSecili ? kartMenu.santiyeAd : "İş seçilmedi"}
            </div>

            <button type="button" disabled={!isSecili}
              title={isSecili ? undefined : pasifIpucu}
              onClick={() => { if (!kMenuId) return; setSicilDialog({ santiyeId: kMenuId, santiyeAd: kartMenu.santiyeAd }); setKartMenu(null); }}
              className={`w-full flex items-center gap-2 text-left px-3 py-2 text-sm text-[#1E3A5F] hover:bg-gray-50 border-t border-gray-100 ${pasifSinif}`}>
              <FileText size={15} className="shrink-0 text-gray-400" />
              Sicil Bilgileri
            </button>

            <button type="button" disabled={yazPasif}
              onClick={() => {
                if (!kMenuId) return;
                // Mevcut kayıtlar İNDEKSLİ anahtara çevrilerek yüklenir; eski (yalnız ad)
                // anahtarlar da disAtamaGecmisFor ile doğru sıraya düşer.
                const roller = kMenuSant?.teknik_personeller ?? [];
                const mevcut: Record<string, DisAtamaKayit[]> = {};
                roller.forEach((rol, i) => {
                  const g = disAtamaGecmisFor(kMenuSant?.teknik_dis_atama ?? {}, roller, rol, i);
                  if (g.length) mevcut[disAtamaAnahtar(rol, i)] = g;
                });
                setDisAtamaSecim(mevcut);
                setDisAtamaDialog({ santiyeId: kMenuId, santiyeAd: kartMenu.santiyeAd });
                setKartMenu(null);
              }}
              className={`w-full flex items-center gap-2 text-left px-3 py-2 text-sm text-[#1E3A5F] hover:bg-gray-50 border-t border-gray-100 ${pasifSinif}`}
              title={yazPasif
                ? yazIpucu
                : "Atama açılamayan biri (firma sahibi vb.) teknik personel rolünü dolduruyorsa buradan bağlanır."}>
              <HardHat size={15} className="shrink-0 text-gray-400" />
              Yetkiliyi Teknik Personel Ata
            </button>

            <button type="button" disabled={yazPasif}
              onClick={() => { if (!kMenuId) return; void gizleDegistir(kMenuId, !kMenuGizli); setKartMenu(null); }}
              className={`w-full flex items-center gap-2 text-left px-3 py-2 text-sm hover:bg-gray-50 border-t border-gray-100 ${pasifSinif} ${
                kMenuGizli ? "text-emerald-700" : "text-red-600"}`}
              title={yazPasif ? yazIpucu : kMenuGizli
                ? "İş yeniden listede görünür."
                : "İş bu listeden kaldırılır. Kayıt silinmez; araç çubuğundaki \"Gizli işler\" düğmesiyle geri gelir. Gizleme herkes için geçerlidir."}>
              {kMenuGizli ? <Eye size={15} className="shrink-0" /> : <EyeOff size={15} className="shrink-0" />}
              {kMenuGizli ? "Gizlemeyi Kaldır" : "Gizle"}
            </button>

            {/* Gizlenmiş iş varsa listeyi buradan da açıp kapatabilsin — araç
                çubuğundaki düğmenin aynısı, kart üstündeyken daha yakın. */}
            {gizliSayisi > 0 && (
              <button type="button"
                onClick={() => { setGizliGoster((v) => !v); setKartMenu(null); }}
                className="w-full flex items-center gap-2 text-left px-3 py-2 text-sm text-gray-600 hover:bg-gray-50 border-t border-gray-100">
                {gizliGoster ? <EyeOff size={15} className="shrink-0 text-gray-400" /> : <Eye size={15} className="shrink-0 text-gray-400" />}
                {gizliGoster ? "Gizlileri listeden sakla" : `Gizli işleri göster (${gizliSayisi})`}
              </button>
            )}
            <SayfayiTaniMaddesi onSecildi={() => setKartMenu(null)} />
          </div>
        </>
        );
      })()}

      {/* ———— ALT ŞERİT ————
          Araç çubuğu yukarıda kalınca ekranın altında arama + ay ileri/geri. Aynı
          state'lere bağlı (arama, seciliAy) → üstteki ile birebir aynı işi yapar.

          TAM GENİŞLİKTE BEYAZ BİR BANT DEĞİL: sadece denetimler kadar yer kaplayan
          küçük bir ada, sağ altta. Önce bant hâlindeydi; altındaki her şeyi beyazla
          örtüyor ve seçim yapınca çıkan "transfer / çıkış" şeridinin üzerine biniyordu.
          KONUM SABİT (bottom-3): seçim şeridi ortada-solda durduğu için çakışma yok;
          seçim yapınca yukarı kaydırmak ayı yerinden oynatıyor, aranan kişiyi
          seçerken düğmeler elin altından kayıyordu. z-30 → seçim şeridi (z-40) üstte
          kalır. Çıktıda görünmesin diye print:hidden. */}
      {aracCubuguGorunmez && !loading && (
        <div className="fixed bottom-3 right-3 z-30 flex items-center gap-1 rounded-lg border border-gray-200 bg-white/85 p-1 shadow-lg backdrop-blur print:hidden">
          <Input
            placeholder="Ara — ahmet; mehmet"
            value={arama}
            onChange={(e) => setArama(e.target.value)}
            className="h-8 w-48 bg-white/80 text-xs sm:w-80"
          />
          <button type="button" onClick={() => setSeciliAy(ayDegistir(seciliAy, -1))} title="Önceki ay"
            className="h-8 w-8 flex flex-shrink-0 items-center justify-center rounded-md border border-input bg-white hover:bg-gray-50">
            <ChevronLeft size={15} />
          </button>
          <span className="w-[86px] flex-shrink-0 truncate text-center text-[11px] font-semibold text-[#1E3A5F]">
            {ayLabel(seciliAy)}
          </span>
          <button type="button" onClick={() => setSeciliAy(ayDegistir(seciliAy, 1))} title="Sonraki ay"
            className="h-8 w-8 flex flex-shrink-0 items-center justify-center rounded-md border border-input bg-white hover:bg-gray-50">
            <ChevronRight size={15} />
          </button>
        </div>
      )}

      {/* SİCİL BİLGİLERİ — karttan sağ tık ile açılır, sayfadan çıkılmaz. Kaydedilince
          liste tazelenir (yatacak/yatan/kalan rakamları kartta da değişsin). */}
      <SicilBilgileriDialog
        hedef={sicilDialog}
        onKapat={() => setSicilDialog(null)}
        yDuzenle={yDuzenle}
        tahminiBordro={sicilDialog?.santiyeId ? bordroToplamForSantiye(sicilDialog.santiyeId) : undefined}
        onKaydedildi={() => { void loadData(); }}
      />

      {/* ATAMA DIŞI TEKNİK PERSONEL — uyarıya sağ tıklayıp menüden seçilince açılır.
          Firma sahibi gibi sigortalanamayan kişiler burada role bağlanır; personel ataması
          açılmadığı için puantaj/bordro/SGK akışları etkilenmez. */}
      <Dialog open={!!disAtamaDialog} onOpenChange={(o) => { if (!o) setDisAtamaDialog(null); }}>
        <DialogContent className="w-[96vw] max-w-[96vw] sm:max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Teknik Personel Ataması</DialogTitle>
          </DialogHeader>
          {disAtamaDialog && (() => {
            const sant = santiyeler.find((x) => x.id === disAtamaDialog.santiyeId);
            const roller = sant?.teknik_personeller ?? [];
            // Personelden atanmış roller burada değiştirilmez — yalnız BOŞ roller listelenir.
            const bosRoller = atanmamisTeknikPersoneller(disAtamaDialog.santiyeId, roller);
            // YALNIZ FİRMA YETKİLİLERİ. Personelden seçilecek biri olsaydı zaten normal
            // teknik personel ataması yapılırdı; buraya düşen durum "atama açılamayan kişi".
            const firma = firmalar.find((f) => f.id === sant?.yuklenici_firma_id);
            const yetkililer = (firma?.yetkililer ?? []).filter((y) => y.ad?.trim());
            return (
              <div className="space-y-3 py-1">
                <p className="text-xs text-gray-600">
                  <b>{disAtamaDialog.santiyeAd}</b> — sigortalanamayan bir kişi (firma sahibi gibi)
                  bu rolü dolduruyorsa buradan bağlayın. <b>Personel ataması açılmaz</b>; puantaj,
                  bordro ve SGK bildirgesi etkilenmez.
                </p>
                {yetkililer.length === 0 && (
                  <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1.5">
                    Bu şantiyenin yüklenici firmasında tanımlı yetkili yok. Yönetim → Firmalar
                    ekranından <b>Firma Yetkilileri</b> alanına ekleyebilirsiniz.
                  </p>
                )}
                {bosRoller.length === 0 && Object.keys(disAtamaSecim).length === 0 ? (
                  <p className="text-xs text-gray-400 py-4 text-center">Boş teknik personel rolü yok.</p>
                ) : (
                  <div className="space-y-2">
                    {Array.from(new Set([...bosRoller, ...Object.keys(disAtamaSecim)])).map((rol) => {
                      // rol = "ad#sıra" — aynı adlı iki rol ayrı satır olarak görünür.
                      const liste = disAtamaSecim[rol] ?? [];
                      const guncelle = (i: number, yama: Partial<DisAtamaKayit>) =>
                        setDisAtamaSecim((prev) => {
                          const l = [...(prev[rol] ?? [])];
                          l[i] = { ...l[i], ...yama };
                          return { ...prev, [rol]: l };
                        });
                      const sil = (i: number) =>
                        setDisAtamaSecim((prev) => ({ ...prev, [rol]: (prev[rol] ?? []).filter((_, j) => j !== i) }));
                      const gorevdeVar = liste.some((k) => !k.cikis && k.ad);
                      return (
                        <div key={rol} className="rounded-lg border border-gray-200 p-2.5">
                          <div className="text-xs font-semibold text-[#1E3A5F] mb-1.5">{rolAdi(rol)}</div>

                          {liste.length === 0 && (
                            <p className="text-[11px] text-gray-400 mb-1.5">Bu rolü dolduran kimse yok.</p>
                          )}
                          {liste.some((k) => k.ad && !k.giris) && (
                            <p className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded px-2 py-1 mb-1.5">
                              Bu kayıt giriş tarihi tutulmadan önce oluşturulmuş. Kaydedebilmek için
                              kırmızı işaretli giriş tarihini doldurun.
                            </p>
                          )}

                          <div className="space-y-1.5">
                            {liste.map((k, i) => (
                              // Çıkışı verilmiş kayıt GEÇMİŞTİR: soluk görünür ve "çıktı" etiketi taşır.
                              // Aynı satırda iki tarih dolu olunca "hâlâ görevde mi" karışıyordu.
                              <div key={i} className={`rounded-md border p-2 ${
                                k.cikis ? "border-gray-200 bg-gray-100 opacity-75" : "border-emerald-200 bg-emerald-50"}`}>
                                <div className="flex items-center gap-2 mb-1">
                                  <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${
                                    k.cikis ? "bg-gray-300 text-gray-700" : "bg-emerald-600 text-white"}`}>
                                    {k.cikis ? "ÇIKTI" : "GÖREVDE"}
                                  </span>
                                </div>
                                <div className="flex gap-2 items-center">
                                  <select
                                    value={k.ad}
                                    onChange={(e) => guncelle(i, { ad: e.target.value })}
                                    style={{ fontSize: "16px" }}
                                    className="h-9 flex-1 min-w-0 rounded-md border border-input bg-white px-2 text-sm outline-none focus:border-ring"
                                  >
                                    <option value="">Kişi seçin…</option>
                                    {/* Eski kayıttaki kişi listede yoksa yine görünsün, seçim kaybolmasın. */}
                                    {k.ad && !yetkililer.some((y) => y.ad === k.ad) && (
                                      <option value={k.ad}>{k.ad}</option>
                                    )}
                                    {yetkililer.map((y) => (
                                      <option key={`y-${y.ad}`} value={y.ad}>{y.ad}{y.gorev ? ` — ${y.gorev}` : ""}</option>
                                    ))}
                                  </select>
                                  <button type="button" onClick={() => sil(i)}
                                    title="Bu kaydı sil"
                                    className="h-9 w-9 flex-shrink-0 rounded-md border border-red-200 text-red-600 hover:bg-red-50">×</button>
                                </div>
                                <div className="mt-1.5 grid grid-cols-2 gap-2">
                                  <label className="block">
                                    <span className={`text-[10px] ${k.ad && !k.giris ? "text-red-600 font-semibold" : "text-gray-500"}`}>
                                      Giriş tarihi *{k.ad && !k.giris ? " — zorunlu" : ""}
                                    </span>
                                    <input type="date" value={k.giris ?? ""}
                                      onChange={(e) => guncelle(i, { giris: e.target.value })}
                                      style={{ fontSize: "16px" }}
                                      className={`h-9 w-full rounded-md border bg-white px-2 text-sm outline-none focus:border-ring ${
                                        k.ad && !k.giris ? "border-red-400 bg-red-50" : "border-input"}`} />
                                  </label>
                                  <label className="block">
                                    <span className="text-[10px] text-gray-500">Çıkış tarihi</span>
                                    <input type="date" value={k.cikis ?? ""}
                                      onChange={(e) => guncelle(i, { cikis: e.target.value })}
                                      style={{ fontSize: "16px" }}
                                      className="h-9 w-full rounded-md border border-input bg-white px-2 text-sm outline-none focus:border-ring" />
                                  </label>
                                </div>
                                {!k.cikis && k.ad && (
                                  <button type="button"
                                    onClick={() => guncelle(i, { cikis: yerelBugun() })}
                                    className="mt-1.5 text-[11px] text-red-700 underline decoration-dotted">
                                    Bugün çıkış ver
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>

                          {/* Görevde biri varken yeni satır açılmaz: önce ona çıkış verilmeli. */}
                          {/* Görevde kimse yokken yeni atama asıl yapılacak iş — düğme öne çıkar.
                              Kapanmış kaydın üzerine yazmaya çalışmak yerine yeni satır açılsın. */}
                          <button type="button"
                            disabled={gorevdeVar}
                            onClick={() => setDisAtamaSecim((prev) => ({
                              ...prev,
                              [rol]: [{ ad: "", giris: yerelBugun(), cikis: null }, ...(prev[rol] ?? [])],
                            }))}
                            title={gorevdeVar ? "Önce görevdeki kişiye çıkış verin" : undefined}
                            className={`mt-2 h-9 px-3 rounded-md border text-[12px] font-medium disabled:opacity-50 disabled:cursor-not-allowed ${
                              gorevdeVar
                                ? "border-dashed border-gray-300 text-gray-600"
                                : "border-emerald-500 text-emerald-700 bg-emerald-50 hover:bg-emerald-100"}`}>
                            {liste.length > 0 && !gorevdeVar ? "+ Yeni yetkili ata" : "+ Yetkili ata"}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
                <div className="flex gap-2 pt-1">
                  <button type="button" disabled={disAtamaKaydediliyor}
                    onClick={() => setDisAtamaDialog(null)}
                    className="flex-1 rounded-md border border-gray-300 px-3 py-2 text-sm">
                    Vazgeç
                  </button>
                  {/* KAYDEDİLECEK BİR ŞEY YOKSA PASİF: boş teknik personel rolü de yoksa
                      düzenlenecek kayıt da yoksa pencerede hiçbir alan yok — Kaydet'in
                      aktif durması "bir şey yaptım" izlenimi veriyordu. */}
                  <button type="button"
                    disabled={disAtamaKaydediliyor || (bosRoller.length === 0 && Object.keys(disAtamaSecim).length === 0)}
                    onClick={disAtamaKaydet}
                    title={bosRoller.length === 0 && Object.keys(disAtamaSecim).length === 0
                      ? "Kaydedilecek bir şey yok." : undefined}
                    className="flex-1 rounded-md bg-emerald-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-50 disabled:cursor-not-allowed">
                    {disAtamaKaydediliyor ? "Kaydediliyor…" : "Kaydet"}
                  </button>
                </div>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>
    </div>
  );
}
