// Alt bildirimi: olgusal metin, isteğe bağlı "Geri al". Fare ya da odak üstündeyken süre durur,
// Esc kapatır. "Geri al"lı bildirim en az 12 sn, diğerleri 8 sn (ya da verilen süre) açık kalır.
import { h } from "../dom.js";
import { ikon } from "./ikon.js";

const GERI_AL_EN_AZ = 12000;
let escKuruldu = false;

function escKur() {
  if (escKuruldu) return;
  escKuruldu = true;
  document.addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape") return;
    const kap = document.getElementById("bildirimler");
    if (!kap || !kap.lastElementChild) return;
    // Kart ya da form alanındayken Esc o katmana aittir; diğer durumlarda en yeni bildirimi kapatır.
    const a = document.activeElement;
    if (a && a.closest && a.closest(".acilir, [aria-modal='true'], input, textarea, select")) return;
    kap.lastElementChild.dispatchEvent(new Event("bildirim-kapat"));
  });
}

export function bildir(metin, { geriAl = null, sure = 8000, hata = false } = {}) {
  const kap = document.getElementById("bildirimler");
  if (!kap) return () => {};
  escKur();
  const toplam = geriAl ? Math.max(sure, GERI_AL_EN_AZ) : sure;
  let kalan = toplam;
  let basladi = 0;
  let zaman = null;
  let uzerinde = false;
  let odakta = false;
  const durdur = () => { if (zaman !== null) { clearTimeout(zaman); zaman = null; kalan = Math.max(1500, kalan - (Date.now() - basladi)); } };
  const baslat = () => { if (zaman !== null || uzerinde || odakta) return; basladi = Date.now(); zaman = setTimeout(kapat, kalan); };
  const kapat = () => { if (zaman !== null) clearTimeout(zaman); zaman = null; b.remove(); };
  const b = h("div", {
    sinif: "bildirim" + (hata ? " hata" : ""), role: hata ? "alert" : "status",
    onmouseenter: () => { uzerinde = true; durdur(); },
    onmouseleave: () => { uzerinde = false; baslat(); },
    onfocusin: () => { odakta = true; durdur(); },
    onfocusout: () => { odakta = false; baslat(); },
  },
    h("span", { sinif: "bildirim-metin" }, metin),
    geriAl ? h("button", { type: "button", sinif: "bildirim-geri", onclick: async () => { kapat(); await geriAl(); } }, "Geri al") : null,
    h("button", { type: "button", sinif: "bildirim-kapat", "aria-label": "Kapat", title: "Kapat", onclick: kapat }, ikon("kapat")));
  b.addEventListener("bildirim-kapat", kapat);
  kap.append(b);
  baslat();
  return kapat;
}
