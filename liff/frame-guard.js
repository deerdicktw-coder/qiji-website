// 防點擊劫持：被嵌在別的網站的 iframe 裡時，隱藏內容並跳出 iframe（GitHub Pages 無法設定 X-Frame-Options）
// 放在 <head> 最前面同步載入，讓畫面出現前就生效。
if (window.top !== window.self){ document.documentElement.className = "framed"; try{ window.top.location = window.location.href; }catch(e){} }

/* ---------- CSP 內容安全政策（2026-12-16 手機實測後永遠開啟） ----------
 * 只允許載入自己網站、LINE 登入工具、抽獎伺服器的程式與資料；就算頁面出現漏洞被植入程式，
 * 也不能執行、不能把登入憑證傳到外部網站。
 * 刻意不提供網址關閉開關：有開關的話，攻擊者可以用帶參數的連結把保護關掉。
 * 要新增外部網域（圖片、API）請加進下面的 policy；不要在 admin.html 寫 inline <script> 或 onclick= 屬性。
 */
(function(){
  try{ sessionStorage.removeItem("qiji-csp"); }catch(e){}   // 清掉試用期留下的開關
  var local = /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
  var worker = "https://qiji-shake.deerdick-tw.workers.dev" + (local ? " http://127.0.0.1:8787" : "");
  var policy = [
    "default-src 'self'",
    "script-src 'self' https://static.line-scdn.net",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: " + worker + " https://*.line-scdn.net https://storage.googleapis.com",
    "connect-src 'self' " + worker + " https://api.line.me https://*.line.me https://*.line-scdn.net",
    "frame-src https://*.line.me",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join("; ");
  document.write('<meta http-equiv="Content-Security-Policy" content="' + policy + '">');
  window.QIJI_CSP = true;
  // 被擋下的項目記下來，顯示在畫面上（手機看不到開發者工具；以後改版誤擋時才看得出來）
  var seen = {};
  window.QIJI_CSP_BLOCKED = [];
  document.addEventListener("securitypolicyviolation", function(e){
    var item = (e.effectiveDirective || e.violatedDirective) + " " + (e.blockedURI || "inline").replace(/[?#].*$/, "");
    if (seen[item]) return;
    seen[item] = 1;
    window.QIJI_CSP_BLOCKED.push(item);
    if (window.QIJI_CSP_SHOW) window.QIJI_CSP_SHOW();
  });
})();
