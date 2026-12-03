/**
 * เบราว์เซอร์ในแอป (#esport-open-external · Kelvin 3 ธ.ค. 2569): Messenger/Facebook/Instagram/LINE/TikTok/X/WeChat ฯลฯ
 * Google บล็อกล็อกอินในเบราว์เซอร์ในแอป (403 disallowed_useragent) → พาออกไปเบราว์เซอร์หลักตั้งแต่ก่อนโหลดหน้า (ครั้งเดียวต่อการเปิด)
 * ไม่ใช้กับ: PWA ที่ติดตั้งแล้ว · เบราว์เซอร์ปกติ · บอตพรีวิวลิงก์ (บอตไม่รันสคริปต์อยู่แล้ว + กันซ้ำด้วยรายชื่อ)
 */
export const IN_APP_RULES: [string, string][] = [
  ["messenger", "Messenger|Orca-Android|MessengerForiOS|MessengerLiteForiOS"],
  ["facebook", "FBAN|FBAV|FB_IAB|FBIOS"],
  ["instagram", "Instagram"],
  ["line", "\\bLine/\\d"],
  ["tiktok", "musical_ly|BytedanceWebview|TikTok|trill_"],
  ["x", "Twitter for|TwitterAndroid"],
  ["wechat", "MicroMessenger"],
  ["kakaotalk", "KAKAOTALK"],
  ["snapchat", "Snapchat"],
  ["telegram", "Telegram(?!Bot)"],
  ["discord", "Discord/\\d"],
  ["zalo", "Zalo"],
];
export const PREVIEW_BOTS = "facebookexternalhit|Facebot|Twitterbot|LinkedInBot|Slackbot|Discordbot|TelegramBot|WhatsApp/|Linespider|Line-Poker|Googlebot|bingbot|Applebot|bot\\b|crawler|spider|Embedly|SkypeUriPreview";

export function detectInApp(ua: string): string | null {
  if (new RegExp(PREVIEW_BOTS, "i").test(ua)) return null;
  for (const [name, re] of IN_APP_RULES) if (new RegExp(re, "i").test(ua)) return name;
  return null;
}
export const isIOS = (ua: string) => /iPhone|iPad|iPod/i.test(ua);
export const isAndroid = (ua: string) => /Android/i.test(ua);
export const TRIED_KEY = "arena-ext-tried";

/** URL ที่เปิดในเบราว์เซอร์หลัก (Android = Chrome ผ่าน intent · มี fallback เป็นเบราว์เซอร์หลักของเครื่อง) */
export function androidIntent(href: string): string {
  const u = new URL(href);
  return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(href)};end`;
}

/**
 * สคริปต์ใน <head> (รันก่อนหน้าโหลด): ตรวจ UA → พาออกครั้งเดียว · LINE = ?openExternalBrowser=1 · Android = intent:// Chrome · iOS = x-safari-https://
 * window.__arenaExtNav = ตัวจำลองใน E2E (ไม่เปลี่ยนหน้าจริง)
 */
export const OPEN_EXTERNAL_SCRIPT = `(function(){try{
var ua=navigator.userAgent||"";
if(new RegExp(${JSON.stringify(PREVIEW_BOTS)},"i").test(ua))return;
if((window.matchMedia&&matchMedia("(display-mode: standalone)").matches)||navigator.standalone)return;
var rules=${JSON.stringify(IN_APP_RULES)},app=null;
for(var i=0;i<rules.length;i++){if(new RegExp(rules[i][1],"i").test(ua)){app=rules[i][0];break;}}
if(!app)return;
document.documentElement.setAttribute("data-in-app",app);
var key=${JSON.stringify(TRIED_KEY)};
try{if(sessionStorage.getItem(key))return;sessionStorage.setItem(key,"1");}catch(e){}
var go=window.__arenaExtNav||function(u,replace){replace?location.replace(u):(location.href=u);};
var href=location.href;
if(app==="line"){var u=new URL(href);if(!u.searchParams.has("openExternalBrowser")){u.searchParams.set("openExternalBrowser","1");go(u.toString(),true);}return;}
if(/Android/i.test(ua)){go("intent://"+location.host+location.pathname+location.search+"#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url="+encodeURIComponent(href)+";end");return;}
if(/iPhone|iPad|iPod/i.test(ua)){go("x-safari-"+href);}
}catch(e){}})();`;
