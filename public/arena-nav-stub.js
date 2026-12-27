/*
 * หัวบน + แถบล่าง Arena Super Apps — stub ของแชท ตามสัญญา nav.js v2 (#arena-nav-chat · #arena-top-chat · Kelvin 8 ธ.ค. 2569)
 * โหลดเมื่อ <shell>/_shell/nav.js ของจริงโหลดไม่ได้ หรือยังวาดไม่ครบ (v1 มีแค่แถบล่าง) → วาดเฉพาะส่วนที่ขาด
 * สัญญา v1: แถบล่าง #arena-nav 5 แท็บ หน้าหลัก · แชท · เรียกรถ · ส่งของ · ฉัน · html.has-arena-nav + --arena-nav-h
 *          ซ่อนเมื่อ html.arena-nav-hide หรือคีย์บอร์ดเปิด (--arena-nav-h = 0px) · [data-arena-logo] → หน้าหลัก shell
 * สัญญา v2: หัวบน #arena-top 56px + safe-area (โลโก้ A + Arena → หน้าหลัก · ตัวเลือกภาษา · ช่อง [data-arena-top-action] 1 ปุ่ม)
 *          html.has-arena-top + --arena-top-h · ซ่อนเมื่อ html.arena-top-hide (สัญญา v2 แยกจาก arena-nav-hide · ห้องแชท/จอสายตั้งทั้งสอง)
 *          เปลี่ยนภาษา → event "arena-lang" {detail:{lang}} บน document (หน้าเรียก preventDefault แล้วจัดการเอง ไม่งั้นเติม ?lang= แล้วโหลดใหม่)
 *          html[data-arena-nav-aware] = หน้าเว้นที่ให้หัว/แถบเอง → ไม่เติม padding ให้ body
 * สัญญา v3 (#arena-responsive-chat · ตรง nav.js v3 จริง superapp #27): <600 แถบล่างเต็มกว้าง · 600–1023 แถบล่างกลางจอ กว้างสุด 560 · ≥1024 แถบซ้าย (rail)
 *          html.arena-nav-rail + --arena-rail-w (ความกว้าง rail) · --arena-nav-h = 0 เมื่อเป็น rail
 */
(function () {
  var d = document, h = d.documentElement;
  var needNav = !h.classList.contains("has-arena-nav") && !d.getElementById("arena-nav");
  var needTop = !h.classList.contains("has-arena-top") && !d.getElementById("arena-top");
  if (!needNav && !needTop) return;
  var aware = h.hasAttribute("data-arena-nav-aware");
  var me = d.currentScript;
  var shell = (me && me.getAttribute("data-shell")) || h.getAttribute("data-arena-shell") || "https://app.aaiixz.com";
  var active = (me && me.getAttribute("data-tab")) || h.getAttribute("data-arena-tab") || "home";
  var th = /^th/i.test(h.lang || "");
  var L = th
    ? { home: "หน้าหลัก", chat: "แชท", ride: "เรียกรถ", send: "ส่งของ", me: "ฉัน", nav: "เมนู Super Apps", top: "AaiixZ Super Apps", lang: "ภาษา", logo: "AaiixZ หน้าหลัก" }
    : { home: "Home", chat: "Chat", ride: "Ride", send: "Delivery", me: "Me", nav: "Super Apps menu", top: "AaiixZ Super Apps", lang: "Language", logo: "AaiixZ home" };
  var LANGS = [["th", "ไทย"], ["en", "English"], ["zh-Hans", "简体中文"], ["ko", "한국어"], ["lo", "ລາວ"], ["vi", "Tiếng Việt"]];
  var ICON = {
    home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
    ride: '<path d="M5 17h14M6 17l1.5-6h9L18 17M7 17v2m10-2v2M8 11l1.5-4h5L16 11"/><circle cx="8" cy="15" r=".8"/><circle cx="16" cy="15" r=".8"/>',
    send: '<path d="M3 7l9-4 9 4-9 4-9-4zm0 0v10l9 4 9-4V7M12 11v10"/>',
    me: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  };
  var tabs = [
    ["home", shell + "/"],
    ["chat", location.origin + "/chat/home"],
    ["ride", shell + "/ride"],
    ["send", shell + "/send"],
    ["me", shell + "/me"],
  ];
  var H = 64;
  var RAIL = 96; // = RAIL_W ของ nav.js v3 จริง (+ safe area ซ้าย)
  var railMq = window.matchMedia("(min-width: 1024px)");
  var st = d.createElement("style");
  st.textContent =
    "#arena-nav{position:fixed;left:0;right:0;bottom:0;z-index:30;display:flex;justify-content:space-around;background:#0A1020;" +
    "border-top:1px solid rgba(255,255,255,.14);padding:4px max(0px,env(safe-area-inset-right)) calc(4px + env(safe-area-inset-bottom)) max(0px,env(safe-area-inset-left));" +
    "font:12px/1.2 system-ui,-apple-system,'Segoe UI',sans-serif}" +
    "#arena-nav a{flex:1;max-width:120px;min-height:52px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;color:#C9D2E3;text-decoration:none;border-radius:12px}" +
    "#arena-nav a[aria-current=page]{color:#22D3EE;font-weight:700}" +
    "#arena-nav a:focus-visible{outline:2px solid #22D3EE;outline-offset:-2px}" +
    "#arena-nav svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}" +
    "html.arena-nav-hide #arena-nav,html.arena-kb #arena-nav{display:none}" +
    "@media (max-height:500px) and (orientation:landscape){#arena-nav a{flex-direction:row;min-height:40px;gap:6px}}" +
    "@media (min-width:600px) and (max-width:1023px){#arena-nav{max-width:560px;margin:0 auto;border:1px solid rgba(255,255,255,.14);border-bottom:0;border-radius:16px 16px 0 0}}" +
    "@media (min-width:1024px){#arena-nav{top:var(--arena-top-h,0px);right:auto;width:var(--arena-rail-w);flex-direction:column;justify-content:flex-start;gap:4px;" +
    "padding:12px 0 max(12px,env(safe-area-inset-bottom)) env(safe-area-inset-left);border-top:0;border-right:1px solid rgba(255,255,255,.14)}" +
    "#arena-nav a{flex:none;max-width:none;min-height:64px}}" +
    "#arena-top{position:fixed;left:0;right:0;top:0;z-index:30;box-sizing:border-box;height:calc(56px + env(safe-area-inset-top));display:flex;align-items:center;gap:8px;" +
    "padding:env(safe-area-inset-top) max(12px,env(safe-area-inset-right)) 0 max(12px,env(safe-area-inset-left));background:#0A1020;color:#fff;border-bottom:1px solid rgba(255,255,255,.14);" +
    "font:15px/1.2 system-ui,-apple-system,'Segoe UI',sans-serif}" +
    "#arena-top .at-logo{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding-right:6px;color:#fff;text-decoration:none;font-weight:800;font-size:17px;border-radius:10px}" +
    "#arena-top .at-logo img{width:32px;height:32px;border-radius:8px;flex:none}" +
    "#arena-top .at-sp{flex:1;min-width:0}" +
    "#arena-top [data-arena-top-action]{display:inline-flex;align-items:center}" +
    "#arena-top select{min-height:36px;max-width:42vw;background:#16203A;color:#fff;border:1px solid rgba(255,255,255,.24);border-radius:10px;padding:4px 8px;font:inherit;font-size:14px}" +
    "#arena-top a:focus-visible,#arena-top select:focus-visible{outline:2px solid #22D3EE;outline-offset:2px}" +
    "html.arena-top-hide #arena-top{display:none}" +
    (aware ? "" : "html.has-arena-top body{padding-top:var(--arena-top-h,0px)}html.has-arena-nav body{padding-bottom:var(--arena-nav-h,0px)}html.has-arena-nav:not([data-arena-rail-aware]) body{padding-left:var(--arena-rail-w,0px)}");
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
  var top = d.createElement("header");
  top.id = "arena-top";
  top.setAttribute("aria-label", L.top);
  top.setAttribute("data-testid", "arena-top");
  var logo = d.createElement("a");
  logo.className = "at-logo";
  logo.href = shell + "/";
  logo.setAttribute("data-arena-logo", "");
  logo.setAttribute("aria-label", L.logo);
  logo.innerHTML = '<img src="/chat/icons/arena-icon.svg" alt="" width="32" height="32"><span>AaiixZ</span>';
  var sp = d.createElement("span");
  sp.className = "at-sp";
  var slot = d.createElement("span");
  slot.setAttribute("data-arena-top-action", "");
  var sel = d.createElement("select");
  sel.setAttribute("aria-label", L.lang);
  sel.setAttribute("data-testid", "arena-top-lang");
  var cur = h.lang || "th";
  LANGS.forEach(function (l) {
    var o = d.createElement("option");
    o.value = l[0];
    o.lang = l[0];
    o.textContent = l[1];
    if (l[0] === cur) o.selected = true;
    sel.appendChild(o);
  });
  sel.addEventListener("change", function () {
    var ev = new CustomEvent("arena-lang", { detail: { lang: sel.value }, cancelable: true });
    if (d.dispatchEvent(ev)) {
      var u = new URL(location.href);
      u.searchParams.set("lang", sel.value);
      location.href = u.toString();
    }
  });
  top.appendChild(logo);
  top.appendChild(sp);
  top.appendChild(slot);
  top.appendChild(sel);
  var kb = false;
  function size() {
    var hide = h.classList.contains("arena-nav-hide"), hideTop = h.classList.contains("arena-top-hide");
    if (needNav) {
      var rail = railMq.matches && !hide;
      if (h.classList.contains("arena-nav-rail") !== rail) h.classList.toggle("arena-nav-rail", rail);
      h.style.setProperty("--arena-rail-w", rail ? "calc(" + RAIL + "px + env(safe-area-inset-left, 0px))" : "0px");
      h.style.setProperty("--arena-nav-h", (hide || kb || rail ? 0 : nav.getBoundingClientRect().height || H) + "px");
    }
    if (needTop) h.style.setProperty("--arena-top-h", (hideTop ? 0 : top.getBoundingClientRect().height || 56) + "px");
  }
  function mount() {
    if (needTop) {
      d.body.insertBefore(top, d.body.firstChild);
      h.classList.add("has-arena-top");
    }
    if (needNav) {
      d.body.appendChild(nav);
      h.classList.add("has-arena-nav");
    }
    size();
    d.dispatchEvent(new CustomEvent("arena-nav-ready"));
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
