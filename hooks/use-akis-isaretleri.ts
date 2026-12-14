// ANA EKRAN AKIŞ İŞARETLERİ — "yeni / gördüm / sonra bak" katmanı.
//
// Üç tasarım denemesi de (liste, bant, kartlar) aynı işaret mantığını kullanıyor;
// sunucu konuşması, iyimser güncelleme ve hata geri alması tek yerde dursun diye
// buraya alındı. Gösterim biçimi her denemede farklı, işaretlerin kuralı aynı.
//
// İŞARETLER TARAYICIDA DEĞİL KULLANICI KAYDINDA (sql/ana_ekran_akis_isaret.sql):
// bilgisayarda kapatılan uyarı telefonda geri geliyordu. Kalıcı susturma da yok —
// işin son tarihi değişince imza tutmaz ve işaret kendiliğinden düşer.
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { type AkisIsaret, isaretGecerli } from "@/lib/dashboard/akis";

/** İşaret mantığının tanıdığı en az satır: kimlik + durum imzası. */
export type AkisAnahtarli = { anahtar: string; imza: string };

export type AkisDurum = "gorulen" | "sonra";

// "YENİ" ROZETİNİN ÖMRÜ. Rozet iki kaynaktan doğar: (1) bu açılışta listeye ilk
// kez düşen iş, (2) ilk görülme damgası bu pencerenin içinde olan iş. İkincisi
// olmadan rozet kırılgandı — liste bir kez kaydedildikten sonra sayfa yeniden
// çizilince (React'in geliştirme kipindeki çift bağlaması da buna dahil) iş
// artık "bilinen" sayılıp rozet kayboluyordu.
// İlk görülme damgası ancak bir sayfa işi EKRANDA GÖSTERDİĞİNDE yazılır; yani
// bu pencere "bu oturumda listeye düştü" demekle aynı kapıya çıkıyor.
const YENI_PENCERE_MS = 10 * 60 * 1000;

type Depo = Record<string, AkisIsaret>;

export function useAkisIsaretleri(satirlar: AkisAnahtarli[]) {
  const [depo, setDepo] = useState<Depo | null>(null);
  // "Sonra bak" süresinin dolup dolmadığı bu ana göre ölçülür. ÇİZİM SIRASINDA
  // Date.now() ÇAĞRILMAZ (react-hooks/purity): saat, depo okunurken ve her
  // işaretlemede tazelenir — gün hassasiyetinde bir karşılaştırma için yeterli.
  const [simdi, setSimdi] = useState(0);
  // HATA GİZLENMEZ: işaretler okunamazsa kullanıcı bunu bilmeli, yoksa "gördüm"
  // dediği satır bir sonraki açılışta geri gelince panele güvenmeyi bırakır.
  const [hata, setHata] = useState<string | null>(null);
  const [yeniler, setYeniler] = useState<Set<string>>(new Set());
  const tanitilan = useRef<Set<string>>(new Set());

  useEffect(() => {
    let iptal = false;
    fetch("/api/ana-ekran-akis")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => { if (iptal) return; setSimdi(Date.now()); setDepo((d?.depo as Depo) ?? {}); })
      .catch(() => {
        if (iptal) return;
        setSimdi(Date.now());
        setDepo({});
        setHata("İşaretler okunamadı — bu açılışta “gördüm” ve “sonra bak” çalışmıyor, listenin tamamı gösteriliyor.");
      });
    return () => { iptal = true; };
  }, []);

  // İLK GÖRÜLME DAMGASI: listede ilk kez beliren iş "yeni" rozeti alır ve damgası
  // sunucuya yazılır. Bir kez yazılır (API tarafında ignoreDuplicates), yoksa rozet
  // hiç eskimez ve her şey sürekli yeni görünürdü.
  useEffect(() => {
    if (!depo || satirlar.length === 0) return;
    const yeni = satirlar.filter((s) => !depo[s.anahtar] && !tanitilan.current.has(s.anahtar));
    if (yeni.length === 0) return;
    for (const s of yeni) tanitilan.current.add(s.anahtar);
    const anahtarlar = yeni.map((s) => s.anahtar);
    let iptal = false;
    fetch("/api/ana-ekran-akis", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tanit: yeni.map((s) => ({ anahtar: s.anahtar, imza: s.imza })) }),
    })
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); })
      .catch(() => {
        if (!iptal) setHata("Yeni iş damgası kaydedilemedi — “yeni” rozeti bir sonraki açılışta tekrar çıkabilir.");
      })
      // Rozet kayıt başarısız olsa da gösterilir: iş gerçekten yeni, kullanıcı görsün.
      .finally(() => { if (!iptal) setYeniler((p) => new Set([...p, ...anahtarlar])); });
    return () => { iptal = true; };
  }, [depo, satirlar]);

  /** "gördüm" / "sonra bak" yaz. Ekranda hemen uygulanır, hata olursa geri alınır. */
  function isaretle(s: AkisAnahtarli, ne: { gorulen?: boolean; sonraGun?: number | null }) {
    if (!depo) return;
    const sonra = ne.sonraGun == null
      ? null
      : new Date(Date.now() + ne.sonraGun * 86400000).toISOString();
    const oncesi = depo;
    const mevcut = depo[s.anahtar];
    setDepo({
      ...depo,
      [s.anahtar]: {
        ilkGorulme: mevcut?.ilkGorulme ?? new Date().toISOString(),
        gorulenAt: ne.gorulen ? new Date().toISOString() : null,
        sonraAt: sonra,
        imza: s.imza,
      },
    });
    setHata(null);
    setSimdi(Date.now());
    fetch("/api/ana-ekran-akis", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        isaret: [{ anahtar: s.anahtar, imza: s.imza, gorulen: !!ne.gorulen, sonra }],
      }),
    })
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); })
      .catch(() => {
        // SESSİZ BAŞARISIZLIK YOK: işaret geri alınır ve sebebi yazılır, yoksa
        // kullanıcı işaretlediğini sanıp sayfayı yenileyince geri geldiğini görür.
        setDepo(oncesi);
        setHata("İşaret kaydedilemedi — satır listede kaldı. Bağlantıyı kontrol edip tekrar deneyin.");
      });
  }

  const { durum, yeniSet, gorulenSayi, sonraSayi } = useMemo(() => {
    const d = depo ?? {};
    // Satırın durumu BURADA belirlenir, çizimde değil: çizim sırasında saate
    // bakmak saflık kuralını bozuyor ve satır ile sayaç farklı şeyler söyleyebilirdi.
    const durum = new Map<string, AkisDurum>();
    const yeniSet = new Set<string>(yeniler);
    let gorulenSayi = 0, sonraSayi = 0;
    for (const s of satirlar) {
      const i = d[s.anahtar];
      const ilk = i?.ilkGorulme;
      if (ilk && simdi > 0 && simdi - new Date(ilk).getTime() < YENI_PENCERE_MS) yeniSet.add(s.anahtar);
      const gecerli = isaretGecerli(i, s.imza);
      if (gecerli && i?.gorulenAt) { durum.set(s.anahtar, "gorulen"); gorulenSayi++; continue; }
      if (gecerli && i?.sonraAt && new Date(i.sonraAt).getTime() > simdi) {
        durum.set(s.anahtar, "sonra"); sonraSayi++;
      }
    }
    return { durum, yeniSet, gorulenSayi, sonraSayi };
  }, [satirlar, depo, simdi, yeniler]);

  return { durum, yeniSet, gorulenSayi, sonraSayi, hata, isaretle };
}
