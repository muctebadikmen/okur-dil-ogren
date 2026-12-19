// Kelime kartı / cümle yardımı kabuğu. Üç kip (genişliğe göre, yeniden boyutlanınca değişir):
//   < 700 px   alt sayfa: perde, tutamaç, aşağı çekerek kapatma, hedef kelime görünür alanın üst %40'ına kaydırılır
//   700-1199   popover: hedefin altında (sığmazsa üstünde), 0,98→1 ölçek + opaklık ile belirir
//   ≥ 1200     yan panel (yan: true): sağ boşlukta sabit, metin örtülmez; sığmazsa metin sütunu sola kayar (CSS)
// Popover ve alt sayfada aria-modal + odak tuzağı; Esc, "Kapat" ve tutamaç odağı hedefe geri verir.
// Kâğıt: kapat düğmesi ikonlu; açık kelime `.kt.acik` yıkamasını okuma.js verir.
import { h } from "../dom.js";
import { ikon } from "./ikon.js";

const dar = () => window.matchMedia("(max-width: 699px)").matches;
const genis = () => window.matchMedia("(min-width: 1200px)").matches;
let acik = null;

export function kapatHepsi() { if (acik) acik.kapat(); }

const ODAKLANABILIR = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])';

export function acilirAc(hedef, { baslik = "", kapaninca = null, etiket = "Ayrıntı", yan = false } = {}) {
  kapatHepsi();
  const govde = h("div", { sinif: "acilir-govde" });
  const tutamac = h("div", { sinif: "acilir-tutamac", "aria-hidden": "true" }, h("span"));
  const kok = h("div", { sinif: "acilir", role: "dialog", "aria-modal": "true", "aria-label": etiket, tabIndex: -1 },
    tutamac,
    h("button", { type: "button", sinif: "acilir-kapat", "aria-label": "Kapat", title: "Kapat", onclick: () => nesne.kapat({ odak: true }) }, ikon("kapat")),
    baslik ? h("div", { sinif: "acilir-baslik" }, baslik) : null,
    govde);
  const perde = h("div", { sinif: "perde" });
  const nesne = { kok, govde, kapat, konumla, kip: null };

  const kipBul = () => (dar() ? "sayfa" : (yan && genis() ? "yan" : "popover"));

  function bodyIsaretle(kip) {
    document.body.classList.toggle("sayfa-acik", kip === "sayfa");
    document.body.classList.toggle("yan-panel-acik", kip === "yan");
  }

  // alt sayfa: hedef kelime sayfanın görünür (örtülmeyen) bölümünün üst %40'ına gelsin
  function hedefiGorunurYap() {
    if (nesne.kip !== "sayfa" || !hedef || !hedef.isConnected) return;
    const gorunen = window.innerHeight - kok.getBoundingClientRect().height;
    if (gorunen < 80) return;
    const r = hedef.getBoundingClientRect();
    if (r.top < 8 || r.bottom > gorunen * 0.5) window.scrollBy({ top: r.top - gorunen * 0.3, behavior: "auto" });
  }

  function konumla() {
    const kip = kipBul();
    nesne.kip = kip;
    kok.classList.toggle("alt-sayfa", kip === "sayfa");
    kok.classList.toggle("yan-panel", kip === "yan");
    kok.setAttribute("aria-modal", kip === "yan" ? "false" : "true");
    bodyIsaretle(kip);
    kok.style.transform = "";
    if (kip !== "popover") { kok.style.left = kok.style.top = ""; kok.style.width = ""; if (kip === "sayfa") hedefiGorunurYap(); return; }
    if (!hedef) return;
    const r = hedef.getBoundingClientRect();
    const g = Math.min(340, window.innerWidth - 24);
    kok.style.width = g + "px";
    let sol = r.left + window.scrollX;
    sol = Math.min(Math.max(12 + window.scrollX, sol), window.scrollX + window.innerWidth - g - 12);
    kok.style.left = sol + "px";
    const yuk = kok.offsetHeight;
    const altaSigar = r.bottom + 8 + yuk <= window.innerHeight - 8;
    const ustteYer = r.top - 8 - yuk >= 8;
    kok.style.top = ((!altaSigar && ustteYer ? r.top - 8 - yuk : r.bottom + 8) + window.scrollY) + "px";
  }

  // içerik sonradan büyüyünce (anlam gelince, cümle yardımı) yeniden konumla / kaydır
  const gozcu = new MutationObserver(() => {
    if (!kok.isConnected) return;
    konumla();
    if (nesne.kip === "popover") kok.scrollIntoView({ block: "nearest" });
  });
  gozcu.observe(govde, { childList: true, subtree: true });

  function kapat({ odak = false } = {}) {
    if (acik !== nesne) return;
    acik = null;
    gozcu.disconnect();
    kok.remove(); perde.remove();
    bodyIsaretle(null);
    document.removeEventListener("pointerdown", disarida, true);
    document.removeEventListener("keydown", tus, true);
    window.removeEventListener("resize", konumla);
    if (odak && hedef && hedef.isConnected && hedef.focus) hedef.focus({ preventScroll: true });
    if (kapaninca) kapaninca();
  }
  // yan panel kalıcıdır (başka kelimeye dokunmak içeriği değiştirir); popover ve alt sayfa dışarı dokununca kapanır
  function disarida(e) { if (nesne.kip !== "yan" && !kok.contains(e.target)) kapat(); }
  function tus(e) {
    if (e.key === "Escape") { e.preventDefault(); kapat({ odak: true }); return; }
    if (e.key !== "Tab" || nesne.kip === "yan") return;
    const liste = [...kok.querySelectorAll(ODAKLANABILIR)].filter((x) => x.offsetParent !== null);
    if (!liste.length) { e.preventDefault(); kok.focus(); return; }
    const ilk = liste[0], son = liste[liste.length - 1], a = document.activeElement;
    if (!kok.contains(a)) { e.preventDefault(); (e.shiftKey ? son : ilk).focus(); }
    else if (e.shiftKey && (a === ilk || a === kok)) { e.preventDefault(); son.focus(); }
    else if (!e.shiftKey && a === son) { e.preventDefault(); ilk.focus(); }
  }

  // aşağı çekerek kapatma (yalnız alt sayfa tutamacı)
  let sur = null;
  tutamac.addEventListener("pointerdown", (e) => { if (nesne.kip !== "sayfa") return; sur = { y: e.clientY, dy: 0 }; tutamac.setPointerCapture(e.pointerId); });
  tutamac.addEventListener("pointermove", (e) => {
    if (!sur) return;
    sur.dy = Math.max(0, e.clientY - sur.y);
    kok.style.transform = `translateY(${sur.dy}px)`;
  });
  const surBitir = (iptal) => {
    if (!sur) return;
    const kapanir = !iptal && sur.dy > 80;
    sur = null;
    if (kapanir) kapat({ odak: true }); else kok.style.transform = "";
  };
  tutamac.addEventListener("pointerup", () => surBitir(false));
  tutamac.addEventListener("pointercancel", () => surBitir(true));

  document.body.append(perde, kok);
  acik = nesne;
  konumla();
  // pointerdown'u bir sonraki turda bağla: açan dokunuş hemen kapatmasın
  setTimeout(() => { if (acik === nesne) document.addEventListener("pointerdown", disarida, true); }, 0);
  document.addEventListener("keydown", tus, true);
  window.addEventListener("resize", konumla);
  kok.focus({ preventScroll: true });
  return nesne;
}
