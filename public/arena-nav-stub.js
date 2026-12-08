/*
 * แถบล่าง Arena Super Apps — stub ของแชท ตามสัญญา #arena-nav v1 (#arena-nav-chat · Kelvin 8 ธ.ค. 2569)
 * ใช้เฉพาะเมื่อโหลด <shell>/_shell/nav.js ของจริงไม่ได้ (ยังไม่ขึ้น/ออฟไลน์) · ของจริงมาเมื่อไหร่ ตัวนี้ไม่ถูกโหลด
 * สัญญา: 5 แท็บ หน้าหลัก · แชท · เรียกรถ · ส่งของ · ฉัน · html.has-arena-nav + --arena-nav-h
 *        ซ่อนเมื่อ html.arena-nav-hide หรือคีย์บอร์ดเปิด (--arena-nav-h = 0px) · [data-arena-logo] → หน้าหลัก shell
 */
(function () {
  var d = document, h = d.documentElement;
  if (h.classList.contains("has-arena-nav") || d.getElementById("arena-nav")) return;
  var me = d.currentScript;
  var shell = (me && me.getAttribute("data-shell")) || h.getAttribute("data-arena-shell") || "https://app.aaiixz.com";
  var active = (me && me.getAttribute("data-tab")) || h.getAttribute("data-arena-tab") || "home";
  var th = /^th/i.test(h.lang || "");
  var L = th
    ? { home: "หน้าหลัก", chat: "แชท", ride: "เรียกรถ", send: "ส่งของ", me: "ฉัน", nav: "เมนู Super Apps" }
    : { home: "Home", chat: "Chat", ride: "Ride", send: "Delivery", me: "Me", nav: "Super Apps menu" };
  var ICON = {
    home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
    ride: '<path d="M5 17h14M6 17l1.5-6h9L18 17M7 17v2m10-2v2M8 11l1.5-4h5L16 11"/><circle cx="8" cy="15" r=".8"/><circle cx="16" cy="15" r=".8"/>',
    send: '<path d="M3 7l9-4 9 4-9 4-9-4zm0 0v10l9 4 9-4V7M12 11v10"/>',
    me: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  };
  var tabs = [
    ["home", shell + "/"],
    ["chat", location.origin + "/home"],
    ["ride", shell + "/ride"],
    ["send", shell + "/send"],
    ["me", shell + "/me"],
  ];
  var H = 64;
  var st = d.createElement("style");
  st.textContent =
    "#arena-nav{position:fixed;left:0;right:0;bottom:0;z-index:40;display:flex;justify-content:space-around;background:#0A1020;" +
    "border-top:1px solid rgba(255,255,255,.14);padding:4px max(0px,env(safe-area-inset-right)) calc(4px + env(safe-area-inset-bottom)) max(0px,env(safe-area-inset-left));" +
    "font:12px/1.2 system-ui,-apple-system,'Segoe UI',sans-serif}" +
    "#arena-nav a{flex:1;max-width:120px;min-height:52px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;color:#C9D2E3;text-decoration:none;border-radius:12px}" +
    "#arena-nav a[aria-current=page]{color:#22D3EE;font-weight:700}" +
    "#arena-nav a:focus-visible{outline:2px solid #22D3EE;outline-offset:-2px}" +
    "#arena-nav svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}" +
    "html.arena-nav-hide #arena-nav,html.arena-kb #arena-nav{display:none}" +
    "@media (max-height:500px) and (orientation:landscape){#arena-nav a{flex-direction:row;min-height:40px;gap:6px}}";
  d.head.appendChild(st);
  var nav = d.createElement("nav");
  nav.id = "arena-nav";
  nav.setAttribute("aria-label", L.nav);
  nav.setAttribute("data-testid", "arena-nav");
  tabs.forEach(function (t) {
    var a = d.createElement("a");
    a.href = t[1];
    a.setAttribute("data-arena-tab", t[0]);
    if (t[0] === active) a.setAttribute("aria-current", "page");
    a.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[t[0]] + "</svg><span>" + L[t[0]] + "</span>";
    nav.appendChild(a);
  });
  var kb = false;
  function size() {
    var hidden = h.classList.contains("arena-nav-hide") || kb;
    var px = hidden ? 0 : nav.getBoundingClientRect().height || H;
    h.style.setProperty("--arena-nav-h", px + "px");
  }
  function mount() {
    d.body.appendChild(nav);
    h.classList.add("has-arena-nav");
    size();
  }
  if (d.body) mount();
  else d.addEventListener("DOMContentLoaded", mount);
  // คีย์บอร์ดเปิด = visualViewport เตี้ยกว่าหน้าจอชัดเจน (+ช่องพิมพ์โฟกัส)
  var vv = window.visualViewport;
  function onVv() {
    var el = d.activeElement;
    var typing = !!el && /^(INPUT|TEXTAREA)$/.test(el.tagName || "") || !!(el && el.isContentEditable);
    var open = !!vv && typing && vv.height < window.innerHeight * 0.8;
    if (open !== kb) {
      kb = open;
      h.classList.toggle("arena-kb", kb);
      size();
    }
  }
  if (vv) vv.addEventListener("resize", onVv);
  d.addEventListener("focusin", onVv);
  d.addEventListener("focusout", function () { setTimeout(onVv, 50); });
  new MutationObserver(size).observe(h, { attributes: true, attributeFilter: ["class"] });
  window.addEventListener("resize", size);
  // โลโก้ A ทุกหน้า → หน้าหลัก Super Apps
  d.addEventListener("click", function (e) {
    var t = e.target && e.target.closest ? e.target.closest("[data-arena-logo]") : null;
    if (!t || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    location.href = shell + "/";
  }, true);
})();
