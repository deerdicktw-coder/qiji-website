// 管理中心主程式（原本寫在 admin.html 裡，2026-12-16 搬出來以便套用 CSP 內容安全政策）
// 改完這個檔案後，請在專案根目錄執行 python stamp_asset_version.py，更新 admin.html 裡的 ?v= 版本號再部署。
/* =========================================================
 * 設定區
 * ========================================================= */
// 設定頁專用的 LIFF app（和抽獎頁同一個 LINE Login channel，Endpoint 指向這個 admin.html）
const ADMIN_LIFF_ID = "2013139763-xnDnBDUN";
const WORKER_URL = "https://qiji-shake.deerdick-tw.workers.dev";

// 本機測試：http://127.0.0.1:8765/liff/admin.html?dev=admin（搭配 shake-worker 的 npm run dev）
const DEV = ["127.0.0.1", "localhost"].includes(location.hostname) ? new URLSearchParams(location.search).get("dev") : null;
const API = DEV ? "http://127.0.0.1:8787" : WORKER_URL;
const DRAFT_KEY = "qiji-shake-admin-draft";

const DEFAULT_CONFIG = {
  settings: {
    title: "搖一搖抽好禮", sub: "活動期間每人一次機會，搖動手機抽專屬優惠", limit: "once",
    requireFriend: false, oaId: "@qiji", showOdds: true, game: "shake",
    start: "", end: "", foot: "優惠以門市公告為準", chatEnd: "我想預約使用！",
    shakes: 6, threshold: 22,
  },
  prizes: [
    { id:"WAX90",   enabled:true, weight:30, emoji:"✨", title:"熱蠟除毛 9 折",        desc:"單次熱蠟除毛療程享 9 折",           validity:"7" },
    { id:"FACIAL",  enabled:true, weight:25, emoji:"🌸", title:"臉部保養加購 8 折",    desc:"任一臉部療程加購項目享 8 折",        validity:"14" },
    { id:"POINT50", enabled:true, weight:30, emoji:"💎", title:"會員點數 +50",         desc:"到店出示此訊息，由服務人員為您加點", validity:"30" },
    { id:"MASSAGE", enabled:true, weight:12, emoji:"💆", title:"肩頸按摩加碼 10 分鐘", desc:"本次療程免費加贈肩頸放鬆 10 分鐘",   validity:"14" },
    { id:"JACKPOT", enabled:true, weight:3,  emoji:"🎉", title:"指定療程免費體驗",     desc:"大獎！請直接傳到聊天室，由專人與您約時間", validity:"30" },
  ],
};
const S_KEYS = ["game","title","sub","limit","start","end","foot","chatEnd","requireFriend","oaId","showOdds","shakes","threshold","paused","noEventUrl"];
const $ = id => document.getElementById(id);
let prizes = [], dirty = false, busy = false;

/* ---------- 狀態列 ---------- */
function setStatus(text, cls = ""){ const s = $("status"); s.textContent = text; s.className = "status " + cls; }
function markDirty(){ dirty = true; setStatus("有尚未儲存的修改", "dirty"); }
function showErrors(list){
  const box = $("errors");
  if (!list || !list.length){ box.classList.remove("on"); box.innerHTML = ""; return; }
  box.innerHTML = "<b>請先修正以下問題：</b><ul>" + list.map(e => `<li>${esc(e)}</li>`).join("") + "</ul>";
  box.classList.add("on"); box.scrollIntoView({ behavior:"smooth", block:"center" });
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;" }[c]));

/* ---------- 活動設定 ---------- */
const GAME_SUB = {
  shake:"活動期間每人一次機會，搖動手機抽專屬優惠",
  scratch:"活動期間每人一次機會，刮開看看你的專屬優惠",
  flip:"活動期間每人一次機會，選一張牌抽專屬優惠",
  wheel:"活動期間每人一次機會，轉動轉盤抽專屬優惠",
  dandelion:"活動期間每人一次機會，吹散蒲公英抽專屬優惠",
  candle:"活動期間每人一次機會，吹熄蠟燭抽專屬優惠",
  tilt:"活動期間每人一次機會，把珍珠滾進洞裡抽專屬優惠",
};
const GAME_TITLE = { shake:"搖一搖抽好禮", scratch:"刮刮樂抽好禮", flip:"翻牌抽好禮", wheel:"幸運大轉盤", dandelion:"吹蒲公英抽好禮", candle:"生日吹蠟燭", tilt:"幸運滾珍珠" };
function syncGameUI(){ $("shakeFeel").hidden = $("s-game").value !== "shake"; }
function fillSettings(s){
  for (const k of S_KEYS){
    const el = $("s-" + k);
    if (el.type === "checkbox") el.checked = !!s[k]; else el.value = s[k] ?? "";
  }
  updateSliders();
  syncGameUI();
}
function readSettings(){
  const s = {};
  for (const k of S_KEYS){
    const el = $("s-" + k);
    s[k] = el.type === "checkbox" ? el.checked : el.value.trim();
  }
  s.shakes = Number(s.shakes); s.threshold = Number(s.threshold);
  return s;
}
function updateSliders(){
  $("v-shakes").textContent = $("s-shakes").value + " 下";
  $("v-threshold").textContent = $("s-threshold").value;
}

/* ---------- 獎項表格 ---------- */
function validityMode(v){ v = String(v || ""); return !v ? "none" : /^\d+$/.test(v) ? "days" : "date"; }

function renderPrizes(){
  const total = prizes.reduce((s,p) => s + (p.enabled && p.weight > 0 ? Number(p.weight) : 0), 0);
  $("total").textContent = `啟用 ${prizes.filter(p => p.enabled && p.weight > 0).length} 項 · 權重合計 ${+total.toFixed(2)}`;
  $("prizes").innerHTML = prizes.map((p, i) => {
    const mode = validityMode(p.validity);
    const pct = p.enabled && total > 0 && p.weight > 0 ? (p.weight / total * 100).toFixed(1) + "%" : "—";
    return `<tr class="${p.enabled ? "" : "off"}${openPrizes.has(p) ? " open" : ""}" data-i="${i}">
      <td class="c-sum"><button type="button" class="psum" data-act="toggle" aria-expanded="${openPrizes.has(p)}"><span class="pe">${esc(p.emoji || "🎁")}</span><span class="pt"><b>${esc(p.title || "（未命名獎項）")}</b><small>${prizeSumText(p, pct)}</small></span><span class="chev"></span></button></td>
      <td class="c-on keep"><label class="onl"><input type="checkbox" data-k="enabled" ${p.enabled ? "checked" : ""} title="啟用"><span class="mob">${p.enabled ? "啟用中" : "已停用"}</span></label></td>
      <td class="c-emoji"><input data-k="emoji" value="${esc(p.emoji || "")}" maxlength="4"></td>
      <td class="c-id"><input data-k="id" value="${esc(p.id)}" maxlength="12" placeholder="例：WAX90"></td>
      <td class="c-title" data-label="獎項名稱"><input data-k="title" value="${esc(p.title)}" maxlength="24" placeholder="獎項名稱"></td>
      <td class="c-desc" data-label="使用說明"><input data-k="desc" value="${esc(p.desc || "")}" maxlength="60" placeholder="使用說明"></td>
      <td class="c-weight" data-label="機率（權重）"><input type="number" data-k="weight" value="${esc(p.weight)}" min="0" step="1"><span class="pct">實際機率 ${pct}</span></td>
      <td class="c-valid" data-label="使用期限"><div class="valid">
        <select data-k="vmode">
          <option value="none" ${mode==="none"?"selected":""}>不限</option>
          <option value="days" ${mode==="days"?"selected":""}>幾天內</option>
          <option value="date" ${mode==="date"?"selected":""}>指定日</option>
        </select>
        ${mode === "days" ? `<input type="number" data-k="validity" value="${esc(p.validity)}" min="1" step="1" placeholder="天數">`
          : mode === "date" ? `<input type="date" data-k="validity" value="${esc(p.validity)}">` : ""}
      </div></td>
      <td class="c-act keep">
        <button type="button" class="icon" data-act="up" title="上移" ${i === 0 ? "disabled" : ""}>↑</button>
        <button type="button" class="icon" data-act="down" title="下移" ${i === prizes.length - 1 ? "disabled" : ""}>↓</button>
        <button type="button" class="icon del" data-act="del" title="刪除">✕</button>
      </td>
    </tr>`;
  }).join("");
}

const openPrizes = new WeakSet();
function prizeSumText(p, pct){
  const m = validityMode(p.validity);
  const v = m === "days" ? `${p.validity} 天內` : m === "date" ? `${String(p.validity).replace(/-/g, "/")} 前` : "不限期限";
  return `${p.enabled ? "" : "已停用 · "}${p.id || "—"} · 機率 ${pct} · ${esc(v)}`;
}
function updatePcts(){
  const total = prizes.reduce((s,p) => s + (p.enabled && p.weight > 0 ? Number(p.weight) : 0), 0);
  $("total").textContent = `啟用 ${prizes.filter(p => p.enabled && p.weight > 0).length} 項 · 權重合計 ${+total.toFixed(2)}`;
  $("prizes").querySelectorAll("tr").forEach(tr => {
    const p = prizes[tr.dataset.i], el = tr.querySelector(".pct");
    const pc = p && p.enabled && total > 0 && p.weight > 0 ? (p.weight / total * 100).toFixed(1) + "%" : "—";
    if (p && el) el.textContent = "實際機率 " + pc;
    const sm = tr.querySelector(".psum small"), sb = tr.querySelector(".psum b"), se = tr.querySelector(".psum .pe");
    if (p && sm){ sm.innerHTML = prizeSumText(p, pc); sb.textContent = p.title || "（未命名獎項）"; se.textContent = p.emoji || "🎁"; }
  });
}
$("prizes").addEventListener("input", e => {
  const el = e.target, tr = el.closest("tr"); if (!tr) return;
  const p = prizes[tr.dataset.i], k = el.dataset.k;
  if (k === "enabled") p.enabled = el.checked;
  else if (k === "weight") p.weight = el.value === "" ? 0 : Number(el.value);
  else if (k === "id") p.id = el.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  else if (k === "vmode"){
    p.validity = el.value === "none" ? "" : el.value === "days" ? "7" : (new Date(Date.now() + 30*864e5)).toLocaleDateString("sv");
  }
  else if (k) p[k] = el.value;
  markDirty();
  // 只有影響顯示的欄位才重畫，避免輸入時游標跳走
  if (["enabled","vmode"].includes(k)) renderPrizes();
  else updatePcts();           // 只更新百分比文字，不重畫，打字時游標不會跳走
  if (k === "id" && el.value !== p.id){ const pos = el.selectionStart; el.value = p.id; el.setSelectionRange(pos, pos); }
});
$("prizes").addEventListener("click", e => {
  const b = e.target.closest("button[data-act]"); if (!b) return;
  const i = Number(b.closest("tr").dataset.i), act = b.dataset.act;
  if (act === "toggle"){
    const p = prizes[i], tr = b.closest("tr");
    if (openPrizes.has(p)) openPrizes.delete(p); else openPrizes.add(p);
    tr.classList.toggle("open", openPrizes.has(p)); b.setAttribute("aria-expanded", openPrizes.has(p));
    return;
  }
  if (act === "del"){
    if (!confirm(`確定刪除「${prizes[i].title || "這個獎項"}」？`)) return;
    prizes.splice(i, 1);
  }else{
    const j = act === "up" ? i - 1 : i + 1;
    [prizes[i], prizes[j]] = [prizes[j], prizes[i]];
  }
  markDirty(); renderPrizes();
});
$("addPrize").addEventListener("click", () => {
  let n = prizes.length + 1; while (prizes.some(p => p.id === "PRIZE" + n)) n++;
  prizes.push({ id:"PRIZE" + n, enabled:true, weight:10, emoji:"🎁", title:"", desc:"", validity:"7" });
  openPrizes.add(prizes[prizes.length - 1]);
  markDirty(); renderPrizes();
  const rows = $("prizes").querySelectorAll("tr"); rows[rows.length - 1].querySelector('[data-k="title"]').focus();
});

/* ---------- 其他輸入 ---------- */
document.querySelectorAll("main section .grid input, main section .grid select").forEach(el => {
  if (el.type === "checkbox") el.addEventListener("change", markDirty);
  el.addEventListener("input", () => { if (el.type === "range") updateSliders(); markDirty(); });
});
document.querySelectorAll("[data-clear]").forEach(b => b.addEventListener("click", () => { $(b.dataset.clear).value = ""; markDirty(); }));

/* ---------- 存檔 / 發布 ---------- */
function collect(){
  return {
    settings: readSettings(),
    prizes: prizes.map(p => ({
      id: p.id, enabled: !!p.enabled, weight: Number(p.weight) || 0,
      emoji: (p.emoji || "").trim(), title: (p.title || "").trim(), desc: (p.desc || "").trim(),
      validity: String(p.validity || "").trim(),
    })),
    updatedAt: new Date().toISOString(),
  };
}
function setBusy(b){ busy = b; ["saveBtn","previewBtn","activateBtn","newPlanBtn","dupPlanBtn","renamePlanBtn","delPlanBtn","planSel"].forEach(id => $(id).disabled = b); if (!b) renderPlanBar(); }

/* ---------- LINE 登入與 API ---------- */
function getToken(){
  if (DEV) return "token-" + DEV;
  return sess || liff.getIDToken();
}
// 保持登入：LINE 登入成功後，伺服器發一組長期憑證存在這台裝置（30 天沒用、滿 180 天或登出就失效），之後不必每小時重新登入
const SESS_KEY = "qiji-admin-session";
let sess = "";
try{ if (!DEV) sess = localStorage.getItem(SESS_KEY) || ""; }catch{}
function setSess(v){ sess = v; try{ v ? localStorage.setItem(SESS_KEY, v) : localStorage.removeItem(SESS_KEY); }catch{} }
async function keepLogin(){
  if (DEV || sess) return;
  const r = await api("POST", "/session").catch(() => null);   // 失敗就照舊用 LINE 登入，不影響使用
  if (r && r.ok && r.session) setSess(r.session);
}
async function logout(all){
  const r = await api("DELETE", "/session" + (all ? "?all=1" : "")).catch(() => null);
  if (all && !(r && r.ok)) return false;                       // 沒有真的登出其他裝置，要讓使用者知道
  setSess("");
  try{ await liff.init({ liffId: ADMIN_LIFF_ID }); if (liff.isLoggedIn()) liff.logout(); }catch{}
  dirty = rmDirty = false;
  location.reload();
  return true;
}
// LINE 的 ID token 只有效 1 小時；在一般瀏覽器裡 LIFF 會一直沿用舊的，必須先登出再登入才拿得到新的
const RELOGIN_KEY = "qiji-relogin-at", TAB_KEY = "qiji-relogin-tab";
function tokenExpired(){
  if (sess) return false;                                   // 有沒有過期由伺服器判斷
  const d = liff.getDecodedIDToken();
  return !d || d.exp * 1000 < Date.now() + 60_000;
}
function freshLogin(redirectUri){
  if (location.hash.length > 1) sessionStorage.setItem(TAB_KEY, location.hash.slice(1));   // 登入回來後回到原本的分頁
  if (sess) return location.reload();                       // 長期憑證失效：重開頁面，由 boot() 確認後改走 LINE 登入
  if (liff.isInClient()) return location.reload();          // LINE App 內重開頁面就會拿到新的
  if (liff.isLoggedIn()) liff.logout();
  liff.login({ redirectUri });
}
// 自動重新登入，但 30 秒內不重複，避免出問題時無限跳轉
function autoRelogin(redirectUri){
  const last = Number(sessionStorage.getItem(RELOGIN_KEY) || 0);
  if (Date.now() - last < 30_000) return false;
  sessionStorage.setItem(RELOGIN_KEY, String(Date.now()));
  freshLogin(redirectUri);
  return true;
}
// 登入過期時詢問一次；同時有好幾個請求失敗也只問一次
let askedAt = 0, typed = false;
document.addEventListener("input", () => { typed = true; }, true);
function askRelogin(){
  if (Date.now() - askedAt < 5000) return;
  const yes = confirm("LINE 登入已過期，要重新登入嗎？" + (typed || rmDirty ? "\n\n還沒儲存或送出的內容會不見，可以先按「取消」把文字複製起來。" : ""));
  askedAt = Date.now();
  if (yes) relogin();
}
function relogin(){
  // 重新登入會離開頁面，先把尚未儲存的內容暫存起來，回來後自動還原
  if (dirty) sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ planId: curPlanId, config: collect() }));
  if (DEV) return location.reload();
  freshLogin(location.href.split("#")[0]);
}
async function api(method, path, body){
  const go = () => fetch(API + path, {
    method,
    headers: { "Authorization": "Bearer " + getToken(), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  // 手機剛切回 App 時第一次連線常會失敗：只有「讀取」會自動再試一次，儲存、發送不重試以免重複
  const res = await go().catch(e => { if (method !== "GET") throw e; return new Promise(ok => setTimeout(ok, 800)).then(go); });
  const data = await res.json().catch(() => ({ ok:false, errors:["伺服器沒有回應，請稍後再試"] }));
  data.httpStatus = res.status;
  return data;
}

async function save(){
  setBusy(true); setStatus("儲存中…"); showErrors();
  try{
    const r = curPlanId
      ? await api("PUT", "/plans/" + curPlanId, { config: collect() })
      : await api("POST", "/plans", { name: readSettings().title || "方案 1", config: collect() });
    if (r.httpStatus === 401){
      setStatus("登入已過期", "err");
      if (confirm("LINE 登入已過期，要重新登入嗎？\n目前修改的內容會暫存，登入後自動帶回來。")) relogin();
      return false;
    }
    if (!r.ok){ showErrors(r.errors); setStatus("儲存失敗", "err"); return false; }
    dirty = false; sessionStorage.removeItem(DRAFT_KEY);
    plansData = r.plans; curPlanId = r.plan.id;
    renderPlanBar();
    const t = new Date(r.plan.updatedAt).toLocaleTimeString("zh-TW");
    setStatus(isLive() ? `已儲存 ✓ ${t}，約 1 分鐘內生效` : `已儲存 ✓ ${t}（這個方案未啟用，客人看不到）`, "ok");
    return true;
  }catch(e){ showErrors(["連線失敗，請確認網路後再試"]); setStatus("儲存失敗", "err"); return false; }
  finally{ setBusy(false); }
}

async function preview(){
  if (!isLive()){ alert("預覽會打開客人看到的抽獎頁，只能預覽「啟用中」的方案。\n要預覽這個方案，請先按「啟用這個方案」。"); return; }
  if (dirty && !(await save())) return;
  const w = window.open("shake.html?reset=1" + (DEV ? "&debug=1" : ""), "shake-preview");
  if (!w) setStatus("已儲存 ✓ 請再按一次「預覽」", "ok");     // iPhone 等儲存完才開新視窗會被擋
}

$("saveBtn").addEventListener("click", save);
$("previewBtn").addEventListener("click", preview);
window.addEventListener("beforeunload", e => { if (dirty){ e.preventDefault(); e.returnValue = ""; } });
document.addEventListener("keydown", e => { if ((e.ctrlKey || e.metaKey) && e.key === "s"){ e.preventDefault(); if (!busy) save(); } });

/* ---------- 核對兌換碼 ---------- */
const STATUS_TEXT = { unused:"✓ 可以使用", used:"已使用過", expired:"已過期" };
let me = null, lastCode = "";

function fmtDay(ymd){ if (!ymd) return "不限"; const [y,m,d] = ymd.split("-").map(Number); return `${y}/${m}/${d}（${"日一二三四五六"[new Date(y, m-1, d).getDay()]}）`; }

function showRedeem(r){
  const card = $("rcard"); card.classList.add("on");
  const badge = $("rBadge");
  $("redeemBtn").hidden = true; $("undoBtn").hidden = true;
  if (r.invalid || r.notFound){
    badge.className = "badge bad";
    badge.textContent = r.invalid ? "兌換碼格式不正確" : "查無此兌換碼（可能是假的或打錯字）";
    $("rBody").hidden = true;
    return;
  }
  const rec = r.record;
  lastCode = r.code;
  $("rBody").hidden = false;
  badge.className = "badge " + r.status;
  badge.textContent = (r.justRedeemed ? "兌換完成 ✓" : STATUS_TEXT[r.status]) + (r.already ? "（剛才已經有人兌換過）" : "");
  // 客人的 LINE 名稱可能含有任何字元，一律用 textContent 顯示
  $("rPrize").textContent = `${rec.prize.emoji || "🎁"} ${rec.prize.title}`;
  $("rDesc").textContent = rec.prize.desc || "";
  $("rCode").textContent = r.code;
  $("rName").textContent = rec.name || "（未提供）";
  $("rDate").textContent = fmtDay(rec.date);
  $("rDeadline").textContent = fmtDay(rec.deadline);
  $("rUsed").textContent = rec.redeemedAt ? `${new Date(rec.redeemedAt).toLocaleString("zh-TW")} · ${rec.redeemedBy || "（未知）"}` : "尚未使用";
  $("redeemBtn").hidden = r.status !== "unused";
  $("undoBtn").hidden = !(r.status === "used" && me && me.isAdmin);
}

// 掃客人抽獎頁上的 QR code 打開時（網址帶 ?code=），直接查好這組兌換碼
function openScanned(){
  // 只接受兌換碼格式（例 A100-1215ABCD）；LINE 登入後網址上的 code 是登入用的，不能當兌換碼
  const q = new URLSearchParams(location.search);
  const code = (q.get("code") || "").trim().toUpperCase();
  if (!/^[A-Z0-9]{2,12}-\d{4}[A-Z0-9]{4}$/.test(code)) return;
  q.delete("code");
  history.replaceState(null, "", location.pathname + (q.toString() ? "?" + q : "") + "#redeem");
  showTab("redeem");
  $("codeInput").value = code;
  lookup();
}

async function lookup(){
  const code = $("codeInput").value.trim();
  if (!code){ $("codeInput").focus(); return; }
  $("lookupBtn").disabled = true;
  try{
    const r = await api("GET", "/redeem?code=" + encodeURIComponent(code));
    if (r.httpStatus === 401){ askRelogin(); return; }
    if (!r.ok){ alert((r.errors || ["查詢失敗"]).join("\n")); return; }
    showRedeem(r);
  }catch{ alert("連線失敗，請確認網路後再試"); }
  finally{ $("lookupBtn").disabled = false; }
}

async function redeemAction(path, confirmText){
  if (!lastCode || !confirm(confirmText)) return;
  $("redeemBtn").disabled = $("undoBtn").disabled = true;
  try{
    const r = await api("POST", path, { code: lastCode });
    if (r.httpStatus === 401){ askRelogin(); return; }
    if (!r.ok){ alert((r.errors || ["操作失敗"]).join("\n")); return; }
    if (r.expired){ alert("這組兌換碼已經過期，無法兌換。"); }
    showRedeem({ ...r, justRedeemed: path === "/redeem" && r.already === false });
  }catch{ alert("連線失敗，請確認網路後再試"); }
  finally{ $("redeemBtn").disabled = $("undoBtn").disabled = false; }
}

/* 相機掃描：QR code 內容是抽獎頁產生的網址（帶 ?code=）或兌換碼本身。只負責「查詢」，兌換仍要按確認 */
const CODE_RE = /^[A-Z0-9]{2,12}-\d{4}[A-Z0-9]{4}$/;
function codeFromQr(text){
  let t = String(text || "").trim();
  try{
    const u = new URL(t);
    t = u.searchParams.get("code") || new URLSearchParams((u.searchParams.get("liff.state") || "").replace(/^[^?]*\?/, "")).get("code") || "";
  }catch{}
  t = t.trim().toUpperCase();
  return CODE_RE.test(t) ? t : "";
}
let jsqrLoad = null, scanRun = 0, scanStream = null;
function loadJsqr(){                                          // 第一次掃描才下載
  return jsqrLoad || (jsqrLoad = new Promise((ok, no) => {
    const s = document.createElement("script"); s.src = "jsqr.js?v=1.4.0"; s.onload = ok;
    s.onerror = () => { jsqrLoad = null; s.remove(); no(new Error("load")); };
    document.head.append(s);
  }));
}
function stopScan(){
  scanRun++;
  if (scanStream) scanStream.getTracks().forEach(t => t.stop());
  scanStream = null; $("scanVideo").srcObject = null; $("scanBox").hidden = true;
}
async function startScan(){
  stopScan();
  const run = scanRun, v = $("scanVideo"), msg = t => { if (run === scanRun) $("scanMsg").textContent = t; };
  $("scanBox").hidden = false; msg("相機開啟中…");
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia){ msg("這個瀏覽器不能使用相機，請改用輸入。"); return; }
  try{
    const lib = loadJsqr(); lib.catch(() => {});
    const st = await navigator.mediaDevices.getUserMedia({ audio:false, video:{ facingMode:{ ideal:"environment" }, width:{ ideal:1280 }, height:{ ideal:720 } } });
    if (run !== scanRun){ st.getTracks().forEach(t => t.stop()); return; }   // 還沒開好就按了關閉
    scanStream = st; v.srcObject = st;
    st.getVideoTracks()[0].addEventListener("ended", () => msg("相機已中斷，請關閉後再試一次。"));
    await v.play(); await lib;
  }catch(e){
    if (run !== scanRun) return;
    if (scanStream) scanStream.getTracks().forEach(t => t.stop());
    msg(e.name === "NotAllowedError" ? "沒有相機權限。請關閉後再按一次並選「允許」；如果沒有再詢問，請把 App 完全關掉重開，或到 iPhone「設定」允許相機。"
      : e.name === "NotFoundError" || e.name === "OverconstrainedError" ? "找不到相機，請改用輸入。"
      : e.name === "NotReadableError" ? "相機正被其他 App 使用，請關掉後再試。"
      : e.message === "load" ? "掃描功能下載失敗，請確認網路後再試。" : "相機開啟失敗，請改用輸入。");
    return;
  }
  if (run !== scanRun) return;
  msg("把客人的 QR code 放進框內");
  const c = document.createElement("canvas"), g = c.getContext("2d", { willReadFrequently:true });
  let bad = 0;
  while (run === scanRun){
    const w = v.videoWidth, h = v.videoHeight;
    if (w && h && v.readyState >= 2){
      const side = Math.min(w, h), n = Math.min(side, 600);   // 只看畫面中央的正方形，比較快
      c.width = c.height = n;
      g.drawImage(v, (w - side) / 2, (h - side) / 2, side, side, 0, 0, n, n);
      const hit = window.jsQR(g.getImageData(0, 0, n, n).data, n, n, { inversionAttempts:"dontInvert" });
      if (hit && hit.data){
        const code = codeFromQr(hit.data);
        if (code){
          stopScan();
          if (navigator.vibrate) navigator.vibrate(60);
          $("codeInput").value = code; $("rcard").classList.remove("on"); lastCode = "";
          lookup();
          return;
        }
        msg("這不是兌換碼的 QR code，請掃客人抽獎頁上的那一個"); bad = Date.now();
      } else if (bad && Date.now() - bad > 2500){ bad = 0; msg("把客人的 QR code 放進框內"); }
    }
    await new Promise(r => setTimeout(r, 120));
  }
}
$("scanBtn").onclick = startScan;
$("scanClose").onclick = () => { stopScan(); $("codeInput").focus(); };
document.addEventListener("visibilitychange", () => { if (document.hidden && !$("scanBox").hidden) stopScan(); });   // 離開畫面就關相機
$("lookupBtn").addEventListener("click", lookup);
$("codeInput").addEventListener("keydown", e => { if (e.key === "Enter") lookup(); });
$("codeInput").addEventListener("input", () => { $("rcard").classList.remove("on"); lastCode = ""; });
$("redeemBtn").addEventListener("click", () => redeemAction("/redeem", `確認兌換「${$("rPrize").textContent}」？\n兌換後這組碼就不能再使用。`));
$("undoBtn").addEventListener("click", () => redeemAction("/redeem/undo", "確定要取消這組兌換碼的「已使用」標記嗎？"));

$("s-game").addEventListener("change", () => {
  syncGameUI();
  const g = $("s-game").value;
  const isDefault = (map, v) => Object.values(map).includes(v.trim());
  if (isDefault(GAME_TITLE, $("s-title").value)) $("s-title").value = GAME_TITLE[g];
  if (isDefault(GAME_SUB, $("s-sub").value)) $("s-sub").value = GAME_SUB[g];
  else setStatus("換了玩法，記得檢查「標題下方說明」的文字是否還適用", "dirty");
});

/* ---------- 多方案 ---------- */
let plansData = { activeId:"", plans:[] }, curPlanId = null;
const curPlan = () => plansData.plans.find(p => p.id === curPlanId) || null;
const isLive = () => !!curPlanId && curPlanId === plansData.activeId;
function planCampaign(plan){
  const st = (plan && plan.config && plan.config.settings) || {};
  const dates = `${st.start || "-"}~${st.end || "-"}`;
  return plan && plan.id !== "default" ? `${plan.id}|${dates}` : dates;
}

function renderPlanBar(){
  if (curPlanId && !curPlan()) curPlanId = plansData.activeId || null;   // 指到已刪除的方案時改回啟用中的
  const sel = $("planSel");
  sel.replaceChildren(...(plansData.plans.length ? plansData.plans : [{ id:"", name:"（尚未建立方案）" }]).map(p =>
    el("option", { value:p.id, text: p.name + (p.id && p.id === plansData.activeId ? "　● 啟用中" : "") })));
  sel.value = curPlanId || "";
  const live = isLive();
  const cp = curPlan(), savedPaused = !!(cp && cp.config && cp.config.settings && cp.config.settings.paused);
  $("planBadge").className = "pill " + (live && !savedPaused ? "live" : "off");
  $("planBadge").textContent = live ? (savedPaused ? "⏸ 啟用中・暫停（客人不能抽）" : "● 啟用中（客人看到的）") : (savedPaused ? "未啟用・暫停" : "未啟用");
  $("activateBtn").hidden = live || !curPlanId;
  $("dupPlanBtn").disabled = busy || !curPlanId;
  $("renamePlanBtn").disabled = busy || !curPlanId;
  $("delPlanBtn").disabled = busy || !curPlanId || live;
  $("delPlanBtn").title = live ? "啟用中的方案不能刪除" : "";
  $("saveBtn").innerHTML = live || !curPlanId ? "儲存<span class=\"lg\">（立即生效）</span>" : "儲存方案";
  const p = curPlan();
  $("planHint").textContent = !curPlanId ? "儲存後會建立第一個方案並立即啟用。"
    : live ? "正在編輯啟用中的方案，按「儲存」後客人約 1 分鐘內就會看到。"
    : `正在編輯「${p ? p.name : ""}」，儲存不會影響客人；要讓客人抽這個方案，請按「啟用這個方案」。換方案後抽獎紀錄另外計算，參加過其他方案的客人可以再抽。`;
}

function loadPlanIntoForm(plan){
  const cfg = (plan && plan.config) || DEFAULT_CONFIG;
  fillSettings({ ...DEFAULT_CONFIG.settings, ...(cfg.settings || {}) });
  prizes = (cfg.prizes || []).map(p => ({ enabled:true, ...p }));
  renderPrizes();
  showErrors();
  dirty = false;
  renderPlanBar();
  setStatus(plan && plan.updatedAt ? `上次儲存：${new Date(plan.updatedAt).toLocaleString("zh-TW")}` + (plan.updatedBy ? ` 由 ${plan.updatedBy}` : "") : "尚未儲存");
}

function confirmDiscard(){ return !dirty || confirm("目前的修改還沒儲存，確定要放棄嗎？"); }

async function planCall(method, path, body){
  setBusy(true);
  try{
    const r = await api(method, path, body);
    if (r.httpStatus === 401){ askRelogin(); return null; }
    if (!r.ok){ alert((r.errors || ["操作失敗"]).join("\n")); return null; }
    if (r.plans) plansData = r.plans;
    return r;
  }catch{ alert("連線失敗，請確認網路後再試"); return null; }
  finally{ setBusy(false); }
}

$("planSel").addEventListener("change", e => {
  if (!confirmDiscard()){ e.target.value = curPlanId || ""; return; }
  curPlanId = e.target.value || null;
  loadPlanIntoForm(curPlan());
});

$("newPlanBtn").addEventListener("click", async () => {
  if (!confirmDiscard()) return;
  const name = prompt("新方案名稱（例：新年方案、VIP 回饋）：");
  if (!name || !name.trim()) return;
  const base = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  base.settings.title = name.trim().slice(0, 20);
  // 新方案沿用目前的獎項當起點，比較好改
  base.prizes = collect().prizes;
  const r = await planCall("POST", "/plans", { name, config: base });
  if (r){ curPlanId = r.plan.id; loadPlanIntoForm(r.plan); setStatus(`已建立「${r.plan.name}」，改好後按「儲存方案」`, "ok"); }
});

$("dupPlanBtn").addEventListener("click", async () => {
  const p = curPlan(); if (!p) return;
  const name = prompt("複製後的方案名稱：", (p.name + " 副本").slice(0, 20));
  if (!name || !name.trim()) return;
  const r = await planCall("POST", "/plans", { name, config: collect() });   // 含目前畫面上尚未儲存的修改
  if (r){ curPlanId = r.plan.id; loadPlanIntoForm(r.plan); setStatus(`已複製成「${r.plan.name}」`, "ok"); }
});

$("renamePlanBtn").addEventListener("click", async () => {
  const p = curPlan(); if (!p) return;
  const name = prompt("新的方案名稱：", p.name);
  if (!name || !name.trim() || name.trim() === p.name) return;
  const wasDirty = dirty;
  const r = await planCall("PUT", "/plans/" + p.id, { name });
  if (r){ renderPlanBar(); dirty = wasDirty; if (!wasDirty) setStatus("已重新命名 ✓", "ok"); }
});

$("delPlanBtn").addEventListener("click", async () => {
  const p = curPlan(); if (!p || isLive()) return;
  if (!confirm(`確定刪除方案「${p.name}」？\n刪除後無法復原（已經抽過的紀錄會保留在「抽獎紀錄」裡）。`)) return;
  const r = await planCall("DELETE", "/plans/" + p.id);
  if (r){ curPlanId = plansData.activeId || (plansData.plans[0] && plansData.plans[0].id) || null; loadPlanIntoForm(curPlan()); setStatus(`已刪除「${p.name}」`, "ok"); }
});

$("activateBtn").addEventListener("click", async () => {
  const p = curPlan(); if (!p) return;
  if (!confirm(`啟用「${p.name}」？\n\n客人約 1 分鐘內就會抽到這個方案。\n抽獎紀錄會另外計算，參加過其他方案的客人可以再抽一次。`)) return;
  if (dirty && !(await save())) return;
  const r = await planCall("POST", `/plans/${p.id}/activate`);
  if (r){ renderPlanBar(); recordsLoaded = false; setStatus(`已啟用「${r.plan.name}」✓，約 1 分鐘內生效`, "ok"); }
});

/* ---------- 抽獎紀錄與成效 ---------- */
let campaignTotal = 0, campaignVisits = 0, recordsLoaded = false, curCampaign = "", listOffset = 0, listQTimer = 0;
const PAGE = 100;
const STATUS_PILL = { unused:"未使用", used:"已兌換", expired:"已過期" };
const pct = (a, b) => b ? (a / b * 100).toFixed(1) + "%" : "—";
const num = n => Number(n || 0).toLocaleString("zh-TW");

function campaignLabel(c){
  let id = "default", dates = c;
  if (c.includes("|")) [id, dates] = c.split("|");
  const plan = plansData.plans.find(p => p.id === id);
  const name = plan ? plan.name : (id === "default" ? "" : "（已刪除的方案）");
  const [a, b] = dates.split("~");
  const f = d => d === "-" ? "不限" : d.replace(/-/g, "/");
  const fb = b !== "-" && a !== "-" && a.slice(0, 4) === b.slice(0, 4) ? b.slice(5).replace(/-/g, "/") : f(b);
  const range = a === "-" && b === "-" ? "不限期間" : `${f(a)}～${fb}`;
  return name ? `${name}｜${range}` : range;
}
function el(tag, attrs = {}, ...kids){
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)){ if (k === "class") e.className = v; else if (k === "text") e.textContent = v; else e.setAttribute(k, v); }
  for (const k of kids) if (k != null) e.append(k);
  return e;
}

async function loadRecords(campaign){
  recordsLoaded = true;
  const q = campaign ? "?campaign=" + encodeURIComponent(campaign) : "";
  const r = await api("GET", "/draws/summary" + q);
  if (r.httpStatus === 401){ askRelogin(); return; }
  if (!r.ok){ $("tiles").replaceChildren(el("div", { class:"empty", text:(r.errors || ["讀取失敗"]).join("、") })); return; }
  curCampaign = r.campaign;
  campaignTotal = r.total;
  campaignVisits = (r.visitors || 0) + (r.offVisitors || 0);

  // 活動期間選單（目前這期一定列在裡面）
  const list = r.campaigns.some(c => c.campaign === r.campaign) ? r.campaigns : [{ campaign:r.campaign, count:0 }, ...r.campaigns];
  $("campaignSel").replaceChildren(...list.map(c => el("option", { value:c.campaign, text:`${campaignLabel(c.campaign)}（${num(c.count)} 筆）` })));
  $("campaignSel").value = r.campaign;
  $("campaignHint").textContent = `資料更新：${new Date().toLocaleTimeString("zh-TW")}　·　活動期間會依設定頁的開始日／結束日分期。`;

  renderTiles(r);
  renderDaily(r.byDate);
  renderPrizes2(r);
  listOffset = 0;
  await loadList(true);
}

function renderTiles(r){
  const tile = (k, v, sub) => el("div", { class:"tile" }, el("div", { class:"k", text:k }), el("div", { class:"v", text:v }), sub ? el("div", { class:"s", text:sub }) : null);
  $("tiles").replaceChildren(
    tile("參加人數", num(r.people), r.total !== r.people ? `共抽 ${num(r.total)} 次` : "每人限抽一次"),
    tile("打開抽獎頁", num(r.visitors || 0), (r.visitors ? `其中 ${pct(r.people, r.visitors)} 有抽` : "12/15 起開始記錄") + (r.offVisitors ? `・沒活動時另有 ${num(r.offVisitors)} 人` : "")),
    tile("今日參加", num(r.todayCount), r.today.replace(/-/g, "/")),
    tile("已兌換", num(r.redeemed), "兌換率 " + pct(r.redeemed, r.total)),
    tile("尚未兌換", num(r.total - r.redeemed - r.expired), r.expired ? `另有 ${num(r.expired)} 張已過期` : "沒有過期的"),
  );
}

function renderDaily(rows){
  const box = $("dailyChart");
  if (!rows.length){ box.replaceChildren(el("div", { class:"empty", text:"這期還沒有人參加" })); return; }
  // 補齊沒有人參加的日期，長條才不會擠在一起誤導
  const days = [], map = Object.fromEntries(rows.map(r => [r.date, r.count]));
  for (let d = new Date(rows[0].date + "T00:00:00Z"), end = new Date(rows[rows.length - 1].date + "T00:00:00Z"); d <= end; d.setUTCDate(d.getUTCDate() + 1)){
    const k = d.toISOString().slice(0, 10); days.push({ date:k, count:map[k] || 0 });
  }
  const max = Math.max(...days.map(d => d.count)), peakIdx = days.findIndex(d => d.count === max);
  const chart = el("div", { class:"chart", role:"img", "aria-label":`每日參加人次，最高 ${max} 人次（${days[peakIdx].date}）` });
  days.forEach((d, i) => {
    const col = el("div", { class:"col" }, el("div", { class:"cbar", style:`height:${max ? d.count / max * 100 : 0}%` }));
    barTip(col, `${d.date.replace(/-/g, "/")}　${num(d.count)} 人次`);
    chart.append(col);
  });
  // 只標最高的那天
  chart.append(el("div", { class:"peak", text:`最高 ${num(max)}`, style:`left:${(peakIdx + .5) / days.length * 100}%; bottom:${100}%; top:auto` }));
  const fmt = d => d.slice(5).replace("-", "/");
  box.replaceChildren(chart, el("div", { class:"xaxis" }, el("span", { text:fmt(days[0].date) }), el("span", { text:fmt(days[days.length - 1].date) })));
  const peak = chart.querySelector(".peak"); peak.style.top = "4px"; peak.style.bottom = "auto";
}
/* 提示框對齊長條正上方，左右碰到螢幕邊就往內推，不會超出畫面 */
function showTip(col, text){
  const t = $("tip"), r = (col.querySelector(".cbar") || col).getBoundingClientRect();
  t.textContent = text; t.style.left = t.style.top = "0"; t.style.display = "block";
  const vw = document.documentElement.clientWidth, gap = 8;
  t.style.left = Math.max(gap, Math.min(r.left + r.width / 2 - t.offsetWidth / 2, vw - t.offsetWidth - gap)) + "px";
  t.style.top = Math.max(gap, r.top - t.offsetHeight - 6) + "px";
}
function hideTip(){ $("tip").style.display = "none"; }
function barTip(col, text){
  for (const n of ["mousemove", "click"]) col.addEventListener(n, () => showTip(col, text));
  col.addEventListener("mouseleave", hideTip);
}
// 手機沒有「滑鼠移開」：捲動或點其他地方就收起來
addEventListener("scroll", hideTip, { capture:true, passive:true });
addEventListener("pointerdown", e => { if (!e.target.closest(".chart .col")) hideTip(); });

function renderPrizes2(r){
  const box = $("prizeTable");
  if (!r.byPrize.length){ box.replaceChildren(el("div", { class:"empty", text:"還沒有資料" })); return; }
  const active = plansData.plans.find(p => p.id === plansData.activeId);
  const live = ((active && active.config.prizes) || prizes).filter(p => p.enabled !== false && p.weight > 0), wt = live.reduce((t, p) => t + Number(p.weight), 0);
  const setOdds = id => { const p = live.find(p => p.id === id); return p && wt ? (p.weight / wt * 100).toFixed(1) + "%" : "—"; };
  const isCurrent = r.campaign === campaignKeyNow();
  const head = el("tr", {}, ...["獎項", "抽出", "實際比例", isCurrent ? "設定機率" : null, "已兌換", "兌換率"].filter(Boolean)
    .map((h, i) => el("th", { class: i ? "num" : "", text:h })));
  const rows = r.byPrize.map(p => el("tr", {},
    el("td", { text:`${p.emoji || "🎁"} ${p.title}` }),
    el("td", { class:"num", text:num(p.count) }),
    el("td", { class:"num", text:pct(p.count, r.total) }),
    isCurrent ? el("td", { class:"num", text:setOdds(p.id) }) : null,
    el("td", { class:"num", text:num(p.redeemed) }),
    el("td", { class:"num", text:pct(p.redeemed, p.count) }),
  ));
  box.replaceChildren(el("table", { class:"data" }, el("thead", {}, head), el("tbody", {}, ...rows)));
}
function campaignKeyNow(){ return planCampaign(plansData.plans.find(p => p.id === plansData.activeId)); }

async function loadList(reset){
  if (reset){ listOffset = 0; }
  const q = $("listQ").value.trim();
  const r = await api("GET", `/draws?campaign=${encodeURIComponent(curCampaign)}&q=${encodeURIComponent(q)}&offset=${listOffset}&limit=${PAGE}`);
  if (!r.ok){ $("listTable").replaceChildren(el("div", { class:"empty", text:(r.errors || ["讀取失敗"]).join("、") })); return; }
  $("listTotal").textContent = `共 ${num(r.total)} 筆`;
  let tbody = $("listTable").querySelector("tbody");
  if (reset || !tbody){
    if (!r.total){ $("listTable").replaceChildren(el("div", { class:"empty", text: q ? "找不到符合的紀錄" : "這期還沒有人參加" })); $("moreBtn").hidden = true; return; }
    tbody = el("tbody");
    const head = el("tr", {}, ...["抽獎時間", "LINE 名稱", "獎項", "兌換碼", "使用期限", "狀態", ""].map(h => el("th", { text:h })));
    $("listTable").replaceChildren(el("div", { style:"overflow-x:auto" }, el("table", { class:"data plist" }, el("thead", {}, head), tbody)));
  }
  for (const x of r.rows){
    const status = el("span", { class:"pill " + x.status, text:STATUS_PILL[x.status] });
    if (x.redeemedAt) status.title = `${new Date(x.redeemedAt).toLocaleString("zh-TW")} · ${x.redeemedBy || ""}`;
    // LINE 名稱是客人自己取的，一律當純文字顯示
    tbody.append(el("tr", {},
      el("td", { class:"t", text:new Date(x.drawnAt).toLocaleString("zh-TW", { month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit" }) }),
      el("td", { class:"nm", text:x.name || "（未提供）" }),
      el("td", { class:"pz", text:`${x.prize.emoji || "🎁"} ${x.prize.title}` }),
      el("td", { class:"cd mono", text:x.code }),
      el("td", { class:"dl", text:x.deadline ? x.deadline.replace(/-/g, "/") : "不限" }),
      el("td", { class:"st" }, status),
      el("td", { class:"act" }, delBtn(x)),
    ));
  }
  listOffset += r.rows.length;
  $("moreBtn").hidden = listOffset >= r.total;
}

/* ---------- 刪除紀錄 ---------- */
function delBtn(x){
  const b = el("button", { class:"rowdel", type:"button", text:"刪除", title:"刪除這筆紀錄" });
  b.addEventListener("click", async () => {
    const msg = `確定刪除這筆抽獎紀錄？\n\n${x.name || "（未提供名稱）"}　${x.prize.title}\n兌換碼：${x.code}`
      + (x.status === "used" ? "\n（這張已兌換過）" : "")
      + "\n\n刪除後無法復原，兌換碼會失效，這位客人可以再抽一次。";
    if (!confirm(msg)) return;
    b.disabled = true;
    const r = await api("POST", "/draws/delete", { code:x.code });
    if (r.httpStatus === 401){ b.disabled = false; askRelogin(); return; }
    if (!r.ok){ b.disabled = false; alert((r.errors || ["刪除失敗"]).join("\n")); return; }
    await loadRecords(curCampaign);
  });
  return b;
}

async function clearAll(){
  const label = campaignLabel(curCampaign);
  if (!campaignTotal && !campaignVisits){ alert("這期沒有紀錄可以刪除。"); return; }
  const what = campaignTotal
    ? `這期的全部 ${campaignTotal} 筆抽獎紀錄（含 ${campaignVisits} 筆「打開抽獎頁」紀錄），所有兌換碼都會失效，客人可以重新抽獎`
    : `這期的 ${campaignVisits} 筆「打開抽獎頁」紀錄（目前沒有抽獎紀錄）`;
  const typed = prompt(`即將刪除「${label}」${what}。\n刪除後無法復原，建議先按「匯出 Excel」備份。\n\n確定要刪除的話，請輸入「刪除」兩個字：`);
  if (typed === null) return;
  if (typed.trim() !== "刪除"){ alert("輸入的不是「刪除」，沒有刪除任何資料。"); return; }
  $("clearBtn").disabled = true;
  try{
    const r = await api("POST", "/draws/clear", { campaign:curCampaign, confirm:curCampaign });
    if (r.httpStatus === 401){ askRelogin(); return; }
    if (!r.ok){ alert((r.errors || ["刪除失敗"]).join("\n")); return; }
    alert(`已刪除 ${r.deleted} 筆抽獎紀錄` + (r.visits != null ? `、${r.visits} 筆打開抽獎頁紀錄。` : "。"));
    await loadRecords(curCampaign);
  }finally{ $("clearBtn").disabled = false; }
}

// 匯出 CSV（Excel 可直接開）。開頭是 = + - @ 的欄位前面加 '，避免客人把 LINE 名稱取成公式（CSV 注入）
function csvCell(v){
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
async function exportCsv(){
  $("csvBtn").disabled = true;
  try{
    const r = await api("GET", `/draws?campaign=${encodeURIComponent(curCampaign)}&limit=5000`);
    if (!r.ok){ alert((r.errors || ["匯出失敗"]).join("\n")); return; }
    const head = ["抽獎時間", "抽獎日期", "LINE 名稱", "LINE userId", "獎項代碼", "獎項", "兌換碼", "使用期限", "狀態", "兌換時間", "經手人"];
    const lines = [head, ...r.rows.map(x => [
      new Date(x.drawnAt).toLocaleString("zh-TW"), x.date, x.name, x.userId, x.prize.id, x.prize.title, x.code,
      x.deadline || "不限", STATUS_PILL[x.status], x.redeemedAt ? new Date(x.redeemedAt).toLocaleString("zh-TW") : "", x.redeemedBy || "",
    ])].map(row => row.map(csvCell).join(","));
    const blob = new Blob(["﻿" + lines.join("\r\n")], { type:"text/csv;charset=utf-8" });
    const name = `抽獎紀錄_${curCampaign.replace(/~/g, "_")}.csv`;
    if (!await appShare(blob, name)){
      const a = el("a", { href:URL.createObjectURL(blob), download:name });
      document.body.append(a); a.click(); a.remove();
    }
    if (r.total > r.rows.length) alert(`資料共 ${r.total} 筆，這次匯出前 ${r.rows.length} 筆。`);
  }finally{ $("csvBtn").disabled = false; }
}

$("campaignSel").addEventListener("change", e => loadRecords(e.target.value));
$("refreshBtn").addEventListener("click", () => loadRecords(curCampaign));
$("csvBtn").addEventListener("click", exportCsv);
$("clearBtn").addEventListener("click", clearAll);
$("moreBtn").addEventListener("click", () => loadList(false));
$("listQ").addEventListener("input", () => { clearTimeout(listQTimer); listQTimer = setTimeout(() => loadList(true), 300); });

/* ---------- 人員名單 ---------- */
let membersLoaded = false, myRole = "";
const ROLE_TEXT = { owner:"主要管理員", admin:"管理員", staff:"門市人員" };
const ADMIN_URL = `https://liff.line.me/${ADMIN_LIFF_ID}`;
$("mAdminUrl").textContent = ADMIN_URL;
$("mLogoutAll").onclick = async () => {
  if (DEV) return alert("本機測試沒有保持登入");
  if (!confirm("登出你在所有手機和電腦上的管理中心？\n\n包含現在這台，之後要重新用 LINE 登入。")) return;
  $("mLogoutAll").disabled = true;
  if (!await logout(true)){ $("mLogoutAll").disabled = false; alert("登出失敗，請確認網路後再試一次。"); }
};
$("mCopyUrl").onclick = () => navigator.clipboard.writeText(ADMIN_URL).then(() => $("mCopyUrl").textContent = "已複製 ✓");

function mMsg(text, cls){ $("mMsg").textContent = text || ""; $("mMsg").className = "hint " + (cls || ""); }
async function loadMembers(){
  $("mTable").innerHTML = '<p class="hint">載入中…</p>';
  const r = await api("GET", "/members?t=" + Date.now()).catch(() => null);
  if (!r || !r.ok){ $("mTable").innerHTML = `<p class="hint">讀取失敗：${esc(((r && r.errors) || ["連線失敗"]).join("、"))}</p>`; return; }
  membersLoaded = true; myRole = r.myRole;
  renderMembers(r.members);
}
function renderMembers(m){
  const isOwner = myRole === "owner";
  $("mRole").querySelector('option[value="admin"]').disabled = !isOwner;
  if (!isOwner) $("mRole").value = "staff";
  $("mHint").textContent = isOwner
    ? "「主要管理員」是伺服器設定的，網頁上不能移除，確保你永遠進得來。新增或移除後約 1 分鐘內生效。"
    : "你可以新增、移除門市人員；管理員只有主要管理員能變更。新增或移除後約 1 分鐘內生效。";
  const rows = [
    ...m.owners.map(x => ({ ...x, role:"owner" })),
    ...m.admins.map(x => ({ ...x, role:"admin" })),
    ...m.staff.map(x => ({ ...x, role:"staff" })),
  ];
  const canRemove = x => !x.fixed && x.role !== "owner" && (isOwner || x.role === "staff");
  $("mTable").innerHTML = rows.map(x => `<div class="mrow">
      <span class="role ${x.role}">${ROLE_TEXT[x.role]}</span>
      <div class="mwho">
        <b>${esc(x.name || x.lineName || "（尚未登入過）")}</b>${x.id === me.userId ? ' <span class="hint">（你）</span>' : ""}
        ${x.name && x.lineName && x.name !== x.lineName ? `<span class="hint">LINE 名稱：${esc(x.lineName)}</span>` : ""}
        <span class="mono mid">${esc(x.id)}</span>
        <span class="hint">${x.fixed ? "伺服器設定" : esc((x.addedBy || "") + " 加入" + (x.addedAt ? " · " + new Date(x.addedAt).toLocaleDateString("zh-TW") : ""))}</span>
      </div>
      ${canRemove(x) ? `<button class="btn danger sm" data-rm="${esc(x.id)}" data-name="${esc(x.name || x.lineName || x.id)}">移除</button>` : "<span></span>"}
    </div>`).join("");
  $("mTable").querySelectorAll("[data-rm]").forEach(b => b.onclick = () => removeMember(b.dataset.rm, b.dataset.name));
}
async function addMember(){
  const id = $("mId").value.trim(), name = $("mName").value.trim(), role = $("mRole").value;
  if (!/^U[0-9a-f]{32}$/.test(id)){ mMsg("ID 格式不正確：應為 U 開頭、後面 32 個英數字（例：U4af4980629…）", "err"); return; }
  $("mAddBtn").disabled = true; mMsg("加入中…");
  try{
    const r = await api("POST", "/members", { id, name, role });
    if (!r.ok){ mMsg((r.errors || ["加入失敗"]).join("、"), "err"); return; }
    $("mId").value = ""; $("mName").value = "";
    mMsg(`已加入 ${name || id}（${ROLE_TEXT[role]}）✓ 請對方重新打開管理頁`, "ok");
    renderMembers(r.members);
  }catch{ mMsg("連線失敗，請稍後再試", "err"); }
  finally{ $("mAddBtn").disabled = false; }
}
async function removeMember(id, name){
  const self = id === me.userId;
  if (!confirm(self ? "要把「你自己」移出名單嗎？移除後你將無法再進入管理頁。" : `確定把「${name}」移出名單？移除後對方就不能再進管理頁。`)) return;
  const r = await api("DELETE", "/members/" + id).catch(() => null);
  if (!r || !r.ok){ alert("移除失敗：" + ((r && r.errors) || ["連線失敗"]).join("、")); return; }
  mMsg(`已移除 ${name} ✓`, "ok");
  renderMembers(r.members);
  if (self) location.reload();
}
$("mAddBtn").addEventListener("click", addMember);
$("mId").addEventListener("keydown", e => { if (e.key === "Enter") addMember(); });

/* ---------- LINE 數據 ---------- */
let osLoaded = false, osAccounts = [], osRetry = 0, osPending = Infinity, osSeq = 0, osExtra = {};
const OS_MSG = [
  ["broadcast", "群發訊息", true], ["targeting", "分眾訊息", true],
  ["apiBroadcast", "API 群發", true], ["apiPush", "API 推播", true], ["apiMulticast", "API 多人推播", true], ["apiNarrowcast", "API 分眾", true],
  ["autoResponse", "自動回應", false], ["welcomeResponse", "加入好友歡迎訊息", false], ["chat", "一對一聊天", false], ["apiReply", "API 回覆", false],
];
const OS_LABEL = {
  female:"女性", male:"男性", unknown:"不明", ios:"iPhone", android:"Android", others:"其他",
  within7days:"7 天內", within30days:"8～30 天", within90days:"31～90 天", within180days:"91～180 天", within365days:"181～365 天", over365days:"超過 1 年",
};
const osAge = a => { const m = a.match(/^from(\d+)(?:to(\d+))?$/); return m ? (m[2] ? `${m[1]}～${m[2]} 歲` : `${m[1]} 歲以上`) : (OS_LABEL[a] || a); };

async function osInit(){
  const r = await api("GET", "/oa?t=" + Date.now()).catch(() => null);
  if (!r || !r.ok){ $("osTiles").replaceChildren(el("div", { class:"empty", text:"讀取失敗：" + ((r && r.errors) || ["連線失敗"]).join("、") })); return; }
  osAccounts = r.accounts;
  $("osAcct").replaceChildren(...osAccounts.map(a => el("option", { value:a.key, text:`${a.name}（${a.basicId}）${a.hasToken ? "" : "　— 尚未設定 token"}`, ...(a.hasToken ? {} : { disabled:"" }) })));
  const first = osAccounts.find(a => a.hasToken);
  if (!first){ $("osTiles").replaceChildren(el("div", { class:"empty", text:"還沒有任何帳號設定 token" })); return; }
  $("osAcct").value = first.key;
  osLoaded = true;
  osLoad();
}
// auto＝自動補抓的那幾次：畫面上的資料先留著，不再整個換成「載入中」
async function osLoad(auto){
  const acct = $("osAcct").value, days = $("osDays").value, seq = ++osSeq;
  if (!auto){ osRetry = 0; osPending = Infinity; ["osDaily","osBlocks","osMsg","osDemo","osImpact","osClicks","osFunnel"].forEach(id => $(id).replaceChildren(el("p", { class:"hint", text:"載入中…" }))); }
  const [r, ck, fu] = await Promise.all([
    api("GET", `/oa/${acct}/stats?days=${days}&t=${Date.now()}`).catch(() => null),
    auto ? osExtra.ck : api("GET", `/oa/${acct}/clicks?days=${days}&t=${Date.now()}`).catch(() => null),
    auto ? osExtra.fu : api("GET", `/draws/summary?t=${Date.now()}`).catch(() => null),
  ]);
  if (seq !== osSeq) return;                                   // 期間或帳號已經換了，這次結果不用
  osExtra = { ck, fu };
  osClicksRender(ck); osFunnelRender(fu);
  if (!r || !r.ok){ if (!auto){ const msg = "讀取失敗：" + ((r && r.errors) || ["連線失敗"]).join("、"); $("osTiles").replaceChildren(el("div", { class:"empty", text:msg })); $("osInsights").replaceChildren(el("li", { text:msg })); ["osDaily","osBlocks","osMsg","osDemo","osImpact"].forEach(id => $(id).replaceChildren()); } return; }
  osRender(r);
  osImpactRender(r);
  osInsightsRender(r, ck, fu);
  const base = "LINE 的統計每天結算一次，要到隔天才看得到，所以最新只到昨天。名稱和官方帳號後台的「分析」一樣。";
  // 較早的日子要分幾次向 LINE 補抓；只有真的有進度才再抓，最多 6 次
  if (r.pending > 1 && !r.rateLimited && r.pending < osPending && osRetry < 6){
    osRetry++; osPending = r.pending;
    $("osHint").textContent = `正在向 LINE 補抓較早的資料（還差 ${r.pending} 天）…`;
    setTimeout(() => { if (seq === osSeq) osLoad(true); }, 1200);
  } else if (r.rateLimited){
    $("osHint").textContent = `LINE 規定這類統計每小時只能查 60 次，目前先顯示已有的資料；還差 ${r.pending} 天會在背景每小時自動補（約 ${Math.ceil(r.pending / 20)} 小時內補齊），之後再打開就完整了。`;
  } else {
    $("osHint").textContent = base + (r.pending > 1 ? `（還有 ${r.pending} 天沒有資料，稍後再按重新整理）` : "") + (r.fillError ? `（部分日期讀取失敗：${r.fillError}）` : "");
  }
}
function osRender(r){
  const rows = r.days.filter(d => d.followers != null);
  const last = rows[rows.length - 1], first = rows[0];
  const tile = (k, v, sub, cls) => el("div", { class:"tile" }, el("div", { class:"k", text:k }), el("div", { class:"v", text:v }), sub ? el("div", { class:"s " + (cls || ""), text:sub }) : null);
  const delta = (a, b) => (b - a >= 0 ? "+" : "") + num(b - a);
  const span = rows.length > 1 ? `${rows.length - 1} 天內` : "";
  const tiles = [];
  if (last){
    tiles.push(tile("好友人數", num(last.followers), span ? `${span} ${delta(first.followers, last.followers)}` : "", last.followers >= first.followers ? "up" : "down"));
    const eff = last.followers - last.blocks, effFirst = first.followers - first.blocks;
    tiles.push(tile("有效好友", num(eff), span ? `${span}淨增 ${delta(effFirst, eff)}（好友－封鎖）` : "好友人數－封鎖人數", eff >= effFirst ? "up" : "down"));
    tiles.push(tile("目標好友人數", last.targetedReaches == null ? "—" : num(last.targetedReaches), "收得到分眾訊息的好友（LINE 估算）"));
    tiles.push(tile("封鎖人數", num(last.blocks), `封鎖率 ${pct(last.blocks, last.followers)}${span ? `・${span} ${delta(first.blocks, last.blocks)}` : ""}`, last.blocks > first.blocks ? "down" : ""));
  } else tiles.push(tile("好友人數", "—", "LINE 還沒有提供這段期間的資料"));
  const q = r.quota;
  if (q) tiles.push(q.type === "limited"
    ? tile("本月訊息則數", `${num(q.used ?? 0)} / ${num(q.limit)}`, `還剩 ${num(Math.max(0, q.limit - (q.used ?? 0)))} 則（每月 1 日重算）`, q.used >= q.limit * .8 ? "down" : "")
    : tile("本月訊息則數", num(q.used ?? 0), "這個方案沒有則數上限"));
  $("osTiles").replaceChildren(...tiles);

  const diffs = key => rows.slice(1).map((d, i) => ({ date:d.date, count:Math.max(0, d[key] - rows[i][key]) }));
  osBar($("osDaily"), diffs("followers"), "人加入", "");
  osBar($("osBlocks"), diffs("blocks"), "人封鎖", "alt");

  // 訊息量（期間內加總，不含多抓的第一天）
  const sum = {};
  for (const d of r.days.slice(1)) for (const [k, v] of Object.entries(d.msg || {})) sum[k] = (sum[k] || 0) + v;
  const mrows = OS_MSG.filter(([k]) => sum[k]);
  $("osMsg").replaceChildren(mrows.length
    ? el("table", { class:"data" },
        el("thead", {}, el("tr", {}, el("th", { text:"種類" }), el("th", { class:"num", text:"送出則數" }), el("th", { text:"計入每月則數" }))),
        el("tbody", {}, ...mrows.map(([k, name, paid]) => el("tr", {}, el("td", { text:name }), el("td", { class:"num", text:num(sum[k]) }), el("td", { text: paid ? "是" : "否" })))))
    : el("div", { class:"empty", text:"這段期間沒有送出訊息" }));

  const dm = r.demographic;
  if (!dm || !dm.available){ $("osDemo").replaceChildren(el("div", { class:"empty", text: dm ? "好友還不到 20 人，LINE 不提供組成資料" : "讀不到好友組成資料" })); return; }
  const group = (title, list, key, label, top) => {
    const items = [...(list || [])].sort((a, b) => (a[key] === "unknown") - (b[key] === "unknown") || b.percentage - a.percentage).slice(0, top || 99);
    return el("div", {}, el("h3", { text:title }), ...items.map(x => el("div", { class:"hbar" },
      el("span", { text:label(x[key]) }), el("div", { class:"track" }, el("div", { class:"fill", style:`width:${Math.min(100, x.percentage)}%` })), el("span", { class:"n", text:x.percentage.toFixed(1) + "%" }))));
  };
  const lab = v => OS_LABEL[v] || v;
  $("osDemo").replaceChildren(el("div", { class:"dgrid" },
    group("性別", dm.genders, "gender", lab), group("年齡", dm.ages, "age", osAge),
    group("地區（前 6 名）", dm.areas, "area", lab, 6), group("加入多久", dm.subscriptionPeriods, "subscriptionPeriod", lab), group("手機系統", dm.appTypes, "appType", lab)));
}
/* ---------- 分析 ---------- */
// 「群發」只算一次發給很多人的（群發、分眾、API 群發／分眾）；API 推播多半是預約提醒這類一對一通知，不算
const OS_MASS = ["broadcast", "targeting", "apiBroadcast", "apiNarrowcast"];
const paidOf = d => OS_MASS.reduce((t, k) => t + ((d.msg || {})[k] || 0), 0);
const mmdd = d => d.slice(5).replace("-", "/");
/** 每天：新增好友、新增封鎖、計入則數的訊息（第一天是多抓的基準日，不算） */
function osSeries(r){
  const out = [];
  for (let i = 1; i < r.days.length; i++){
    const a = r.days[i - 1], b = r.days[i];
    const ok = a.followers != null && b.followers != null;
    out.push({ date:b.date, ok, add: ok ? Math.max(0, b.followers - a.followers) : 0, blk: ok ? Math.max(0, b.blocks - a.blocks) : 0, paid: paidOf(b) });
  }
  return out;
}
/** 群發日起 3 天內的封鎖 vs 平常 */
function osImpact(r){
  const sr = osSeries(r), W = 3;
  const near = new Set();
  sr.forEach((d, i) => { if (d.paid > 0) for (let k = 0; k < W; k++) near.add(i + k); });
  const calm = sr.filter((d, i) => d.ok && !near.has(i));
  const base = calm.length ? calm.reduce((t, d) => t + d.blk, 0) / calm.length : null;
  const rows = [];
  sr.forEach((d, i) => {
    if (!(d.paid > 0)) return;
    const win = sr.slice(i, i + W).filter(x => x.ok);
    if (!win.length) return;
    rows.push({ date:d.date, paid:d.paid, days:win.length, blk:win.reduce((t, x) => t + x.blk, 0), add:win.reduce((t, x) => t + x.add, 0) });
  });
  return { rows, base, calmDays: calm.length };
}
function osImpactRender(r){
  const { rows, base, calmDays } = osImpact(r);
  if (!rows.length){ $("osImpact").replaceChildren(el("div", { class:"empty", text:"這段期間沒有群發" })); return; }
  $("osImpact").replaceChildren(el("table", { class:"data" },
    el("thead", {}, el("tr", {}, el("th", { text:"群發日" }), el("th", { class:"num", text:"送出則數" }), el("th", { class:"num", text:"3 天內新增封鎖" }), el("th", { class:"num", text:"平常 3 天約" }), el("th", { class:"num", text:"3 天內新增好友" }))),
    el("tbody", {}, ...rows.map(x => el("tr", {},
      el("td", { text:mmdd(x.date) + (x.days < 3 ? `（只有 ${x.days} 天資料）` : "") }), el("td", { class:"num", text:num(x.paid) }),
      el("td", { class:"num", text:num(x.blk) }), el("td", { class:"num", text: base == null ? "—" : (base * x.days).toFixed(1) }), el("td", { class:"num", text:num(x.add) }))))),
    el("p", { class:"hint", style:"margin-top:6px", text: base == null ? "期間內每天都在群發後 3 天內，沒有「平常」可以比。" : `「平常」＝這段期間沒有群發影響的 ${calmDays} 天，平均每天 ${base.toFixed(2)} 個新增封鎖。` }));
}
function osClicksRender(ck){
  const box = $("osClicks");
  if (!ck || !ck.ok){ box.replaceChildren(el("div", { class:"empty", text:"讀不到點擊資料" + (ck && ck.errors ? "：" + ck.errors.join("、") : "") })); $("osLinks").replaceChildren(); return; }
  const total = ck.bySlot.reduce((t, x) => t + x.n, 0);
  const where = s => s.startsWith("p2-") ? (s === "p2-top" ? "第二頁・右上" : "第二頁・第 " + s.slice(3) + " 格") : "主選單・第 " + s + " 格";
  box.replaceChildren(total
    ? el("div", {},
        ...ck.bySlot.map(x => el("div", { class:"hbar" }, el("span", { text:`${x.label || "（未命名）"}` , title:where(x.slot) }),
          el("div", { class:"track" }, el("div", { class:"fill", style:`width:${x.n / ck.bySlot[0].n * 100}%` })), el("span", { class:"n", text:`${num(x.n)}（${pct(x.n, total)}）` }))),
        el("p", { class:"hint", style:"margin-top:6px", text:`${mmdd(ck.from)}～${mmdd(ck.to)} 共 ${num(total)} 次點擊（含今天，即時統計）。` }))
    : el("div", { class:"empty", text:`${mmdd(ck.from)}～${mmdd(ck.to)} 還沒有點擊紀錄。這個網頁套用過的選單會自動追蹤；後台設定的選單要先換成下方的追蹤連結。` }));
  const links = ck.links || [];
  $("osLinks").replaceChildren(...(links.length ? links.map(l => el("div", { class:"linkrow" },
    el("b", { text:`${l.page === 2 ? "第二頁" : "主選單"} ${l.pos}「${l.label}」` }),
    l.link ? el("code", { text:l.link }) : el("span", { class:"hint", text:"LINE 自己的連結，不經過追蹤，照原本的連結即可" }),
    l.link ? (() => { const b = el("button", { class:"btn plain", type:"button", text:"複製" }); b.onclick = async () => { try { await navigator.clipboard.writeText(l.link); b.textContent = "已複製 ✓"; } catch { prompt("請手動複製：", l.link); } }; return b; })() : null))
    : [el("div", { class:"empty", text:"這個帳號還沒在「圖文選單」分頁儲存過設定" })]));
}
function osFunnelRender(fu){
  const box = $("osFunnel");
  if (!fu || !fu.ok){ box.replaceChildren(el("div", { class:"empty", text:"讀不到抽獎資料" })); return; }
  if (!fu.visitors && !fu.people){ box.replaceChildren(el("div", { class:"empty", text:"這一期還沒有人打開抽獎頁或抽獎。" + (fu.offVisitors ? `（沒有活動時有 ${num(fu.offVisitors)} 人點了「優惠券」）` : "") })); return; }
  const steps = [["打開抽獎頁（活動中）", fu.visitors ?? 0], ["抽獎人數", fu.people], ["已到店兌換", fu.redeemed]];
  const top = Math.max(1, ...steps.map(s => s[1]));
  box.replaceChildren(...[
    ...steps.map(([k, v], i) => el("div", { class:"hbar" }, el("span", { text:k }), el("div", { class:"track" }, el("div", { class:"fill", style:`width:${v / top * 100}%` })),
      el("span", { class:"n", text: num(v) + (i ? `（${pct(v, steps[i - 1][1])}）` : "") }))),
    el("p", { class:"hint", style:"margin-top:6px", text:
      `括號是和上一步相比的比例。${fu.offVisitors ? `另有 ${num(fu.offVisitors)} 人在沒有活動時點了「優惠券」（有設定的話會被帶去好友介紹優惠券）。` : ""}${fu.expired ? `已過期沒兌換 ${num(fu.expired)} 張。` : ""}` }),
    fu.byPrize && fu.byPrize.length ? el("table", { class:"data", style:"margin-top:8px" },
      el("thead", {}, el("tr", {}, el("th", { text:"獎項" }), el("th", { class:"num", text:"抽中" }), el("th", { class:"num", text:"已兌換" }), el("th", { class:"num", text:"兌換率" }))),
      el("tbody", {}, ...fu.byPrize.map(p => el("tr", {}, el("td", { text:`${p.emoji || ""} ${p.title}` }), el("td", { class:"num", text:num(p.count) }), el("td", { class:"num", text:num(p.redeemed) }), el("td", { class:"num", text:pct(p.redeemed, p.count) }))))) : null,
  ].filter(Boolean));
}
function osInsightsRender(r, ck, fu){
  const li = [], add = (...k) => li.push(el("li", {}, ...k.map(x => typeof x === "string" ? document.createTextNode(x) : x)));
  const B = t => el("b", { text:t });
  const rows = r.days.filter(d => d.followers != null), last = rows[rows.length - 1], first = rows[0];
  const sr = osSeries(r).filter(d => d.ok);
  if (last){
    const eff = last.followers - last.blocks;
    add("有效好友 ", B(num(eff)), ` 人（好友 ${num(last.followers)} － 封鎖 ${num(last.blocks)}），封鎖率 `, B(pct(last.blocks, last.followers)), "。群發時真正收得到的是這些人。");
    if (rows.length > 1){
      const adds = sr.reduce((t, d) => t + d.add, 0), blks = sr.reduce((t, d) => t + d.blk, 0);
      add(`${rows.length - 1} 天內新增好友 `, B(num(adds)), "、新增封鎖 ", B(num(blks)), "，有效好友淨增 ", B(((adds - blks) >= 0 ? "+" : "") + num(adds - blks)),
        blks > adds ? "；新封鎖比新好友還多，好友實際上在變少，要先找出封鎖的原因。" : adds ? `；每 10 個新好友約有 ${(blks / adds * 10).toFixed(1)} 個新封鎖。` : "。");
      const peakAdd = sr.reduce((m, d) => d.add > (m?.add ?? 0) ? d : m, null);
      if (peakAdd && peakAdd.add > 1) add("加好友最多的一天是 ", B(mmdd(peakAdd.date)), `（${num(peakAdd.add)} 人）` + (peakAdd.paid ? "，當天有群發。" : "，可以對照當天有沒有辦活動或發文。"));
      const peakBlk = sr.reduce((m, d) => d.blk > (m?.blk ?? 0) ? d : m, null);
      if (peakBlk && peakBlk.blk > 1){
        const i = sr.indexOf(peakBlk), recent = sr.slice(Math.max(0, i - 2), i + 1).some(d => d.paid > 0);
        add("封鎖最多的一天是 ", B(mmdd(peakBlk.date)), `（${num(peakBlk.blk)} 人）`, recent ? "，當天或前兩天有群發，值得回頭看那則內容。" : "，前後沒有群發。");
      }
    }
  }
  const im = osImpact(r);
  if (im.rows.length && im.base != null){
    const avg = im.rows.reduce((t, x) => t + x.blk / x.days, 0) / im.rows.length;
    const ratio = im.base > 0 ? avg / im.base : null;
    const blkSum = im.rows.reduce((t, x) => t + x.blk, 0), few = im.rows.length < 3 || blkSum < 5;
    add(`期間群發 ${im.rows.length} 天，群發後每天平均 `, B(avg.toFixed(2)), " 個新封鎖，平常每天 ", B(im.base.toFixed(2)), " 個" +
      (ratio == null ? "。" : ratio >= 1.5 ? `，約 ${ratio.toFixed(1)} 倍` + (few ? `。不過只有 ${im.rows.length} 次群發、${blkSum} 個封鎖，樣本太少，先當參考；之後多發幾次再看是不是每次都這樣。` : "：群發會帶來明顯的封鎖，建議拉長間隔、內容更精準（例如分眾）。")
        : ratio > 1.1 ? `，略高（${ratio.toFixed(1)} 倍），可以接受。` : "，沒有明顯增加。"));
  } else if (!im.rows.length && last) add("這段期間沒有群發，封鎖都是平常自然發生的。");
  const q = r.quota;
  if (q && q.type === "limited" && q.limit){
    const reach = last ? Math.max(1, last.targetedReaches || (last.followers - last.blocks)) : 0;
    const left = Math.max(0, q.limit - (q.used || 0));
    add("本月訊息額度已用 ", B(`${num(q.used || 0)} / ${num(q.limit)}`), reach ? `；剩下的額度大約還能對全部有效好友群發 ${(left / reach).toFixed(1)} 次。` : "。");
  }
  if (ck && ck.ok){
    const total = ck.bySlot.reduce((t, x) => t + x.n, 0);
    if (total >= 20){
      const top = ck.bySlot.slice(0, 3).map(x => `${x.label}（${pct(x.n, total)}）`).join("、");
      add("圖文選單最常被點：", B(top), "。很少被點的格子可以考慮換成更想推的內容。");
    } else add(`圖文選單點擊還太少（${num(total)} 次），累積到 20 次以上才排名。選單若是在官方帳號後台設定的，要先把各格連結換成下方的追蹤連結才會開始計算。`);
  }
  if (fu && fu.ok && (fu.visitors || fu.people)){
    add("抽獎：", B(num(fu.visitors || 0)), " 人打開 → ", B(num(fu.people)), " 人抽獎 → ", B(num(fu.redeemed)), ` 人到店兌換（兌換率 ${pct(fu.redeemed, fu.total)}）。` +
      (fu.total >= 10 && fu.redeemed / fu.total < 0.3 ? "兌換率偏低，可以在到期前私訊提醒，或把獎項換成更想來店的誘因。" : ""));
  }
  $("osInsights").replaceChildren(...(li.length ? li : [el("li", { text:"資料還不夠，過幾天再看。" })]));
}

function osBar(box, days, unit, cls){
  if (!days.length){ box.replaceChildren(el("div", { class:"empty", text:"沒有資料" })); return; }
  const max = Math.max(...days.map(d => d.count)), peakIdx = days.findIndex(d => d.count === max);
  const chart = el("div", { class:"chart " + cls, role:"img", "aria-label":`最高 ${max}${unit}（${days[peakIdx].date}）` });
  days.forEach(d => {
    const col = el("div", { class:"col" }, el("div", { class:"cbar", style:`height:${max ? d.count / max * 100 : 0}%` }));
    barTip(col, `${d.date.replace(/-/g, "/")}　${num(d.count)} ${unit}`);
    chart.append(col);
  });
  if (max > 0) chart.append(el("div", { class:"peak", text:`最高 ${num(max)}`, style:`left:${(peakIdx + .5) / days.length * 100}%; top:4px` }));
  const fmt = d => d.slice(5).replace("-", "/");
  box.replaceChildren(chart, el("div", { class:"xaxis" }, el("span", { text:fmt(days[0].date) }), el("span", { text:`合計 ${num(days.reduce((t, d) => t + d.count, 0))} ${unit}` }), el("span", { text:fmt(days[days.length - 1].date) })));
}
$("osAcct").onchange = () => osLoad();
$("osDays").onchange = () => osLoad();
$("osReload").onclick = () => osLoad();

/* ---------- 圖文選單 ---------- */
const RM_POS = ["左上","中上","右上","左下","中下","右下"];
let rmLoaded = false, rmDirty = false, rmBusy = false;
let rm = { accounts:[], images:[], account:null, defaults:null };   // 伺服器資料
let rmForm = null;                                                   // 編輯中的設定
const rmThumb = key => `${API}/richmenu/thumb/${key}`;
const rmImg = key => rm.images.find(i => i.key === key);
const rmToday = () => (rm.account && rm.account.today) || new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
const rmDays = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);

function rmMsg(text, cls){ $("rmMsg").textContent = text || ""; $("rmMsg").className = "hint " + (cls || ""); }
function rmState(text, cls = ""){ $("rmState").textContent = text; $("rmState").className = "status " + cls; }
function rmErr(list){
  const box = $("rmErrors");
  box.classList.toggle("on", !!(list && list.length));
  box.replaceChildren(...(list && list.length ? [el("b", { text:"沒有儲存，請修正：" }), el("ul", {}, ...list.map(t => el("li", { text:t })))] : []));
  if (list && list.length) box.scrollIntoView({ behavior:"smooth", block:"center" });
}
function rmMark(){ rmDirty = true; rmState("有尚未儲存的修改", "dirty"); rmRenderTestSel(); }
function rmSetBusy(b){ rmBusy = b; ["rmSave","rmApply","rmTest","rmUntest","rmCleanup","rmUpload","rmAcct","rmReload"].forEach(id => $(id).disabled = b); }

async function rmLoad(acct){
  rmErr(); rmMsg("");
  $("rmStatus").replaceChildren(el("p", { class:"hint", text:"載入中…（會向 LINE 確認目前的選單）" }));
  const q = acct ? "?account=" + encodeURIComponent(acct) + "&t=" + Date.now() : "?t=" + Date.now();
  const r = await api("GET", "/richmenu" + q).catch(() => null);
  if (!r || !r.ok){ $("rmStatus").replaceChildren(el("p", { class:"hint err", text:"讀取失敗：" + ((r && r.errors) || ["連線失敗"]).join("、") })); return; }
  rm = r; rmLoaded = true;
  $("rmAcct").replaceChildren(...rm.accounts.map(a => el("option", { value:a.key, text:`${a.name}（${a.basicId}）${a.hasToken ? "" : "　— 尚未設定 token"}` })));
  $("rmAcct").value = rm.account.key;
  rmFormFrom(rm.account.settings);
  rmRenderAll();
  wnLoad(); lkLoad();
}
async function rmRefreshStatus(){
  const r = await api("GET", "/richmenu/" + rm.account.key + "?t=" + Date.now()).catch(() => null);
  if (r && r.ok){ rm.account = r.account; rm.images = r.images; rmRenderStatus(); rmRenderLog(); }
}
function rmFormFrom(s){
  const d = rm.defaults;
  rmForm = s ? JSON.parse(JSON.stringify(s)) : { buttons: JSON.parse(JSON.stringify(d.buttons)), chatBarText: d.chatBarText, auto:false, default:{ imageKey:"" }, schedule:[] };
  rmForm.page2 = rmP2Init(rmForm.page2);
  rmDirty = false;
  rmState(s ? `上次儲存：${new Date(s.updatedAt).toLocaleString("zh-TW")}${s.updatedBy ? "（" + s.updatedBy + "）" : ""}` : "這個帳號還沒有儲存過設定");
}
/* 第二頁：沒存過（或還是空白草稿）就用預設的 6 個療程 */
function rmP2Init(p){
  const d = JSON.parse(JSON.stringify(rm.defaults.page2));
  if (!p) return d;
  const blank = !p.enabled && p.buttons.every(b => !b.label && !b.uri) && !p.extra.label && !p.extra.uri;
  return blank ? { ...d, imageKey: p.imageKey || "", entry: p.entry } : p;
}
function rmRenderAll(){
  $("rmForm").hidden = false;
  $("rmAuto").checked = !!rmForm.auto;
  $("rmChatBar").value = rmForm.chatBarText || "";
  const other = rm.accounts.find(a => a.key !== rm.account.key);
  $("rmCopyBox").hidden = !!rm.account.settings || !other;
  if (other) $("rmCopyFrom").textContent = `從「${other.name}」複製設定`;
  rmRenderStatus(); rmRenderButtons(); rmRenderP2(); rmRenderDefault(); rmRenderSchedule(); rmRenderLib(); rmRenderLog();
}

function rmRenderStatus(){
  const a = rm.account, box = $("rmStatus"), kids = [];
  $("rmActs").hidden = !(a.hasToken && a.bot && a.settings);
  if (!a.hasToken){
    const w = el("div", { class:"rmwarn" });
    w.innerHTML = a.channelId
      ? `這個帳號還沒有設定 token，暫時不能切換選單（可以先編輯、儲存設定）。<br>
        到官方帳號後台「設定 → Messaging API」複製 <b>Channel secret</b>（Channel ID 應該是 ${esc(a.channelId)}），在電腦的 <b>shake-worker</b> 資料夾執行
        <code>npx wrangler secret put ${esc(a.secretVar)}</code> 再貼上。不需要進 LINE Developers，也不會影響別的系統在用的 token。`
      : `這個帳號還沒有設定 channel access token，暫時不能切換選單（可以先編輯、儲存設定）。<br>
        請在電腦的 <b>shake-worker</b> 資料夾執行 <code>npx wrangler secret put ${esc(a.tokenVar)}</code>，再貼上 token（LINE Developers → 該 channel → Messaging API → Channel access token）。`;
    kids.push(w);
  } else if (a.error){
    kids.push(el("div", { class:"rmwarn", text:"無法連到這個官方帳號：" + a.error }));
  } else if (a.bot){
    const today = a.today, exp = a.expected;
    const dl = el("dl");
    const row = (k, v) => { dl.append(el("dt", { text:k })); const dd = el("dd"); typeof v === "string" ? dd.textContent = v : dd.append(v); dl.append(dd); };
    row("今天", fmtDay(today) + (exp ? `　應該顯示「${exp}」` : ""));
    if (a.settings){
      const cur = a.current, ok = cur && cur.upToDate;
      const v = el("span");
      v.append(el("span", { class: ok ? "okc" : "badc", text: cur ? (cur.foreign ? cur.label : `「${cur.label}」`) : "後台設定的選單（API 沒有設定預設選單）" }));
      if (ok) v.append(" ✓");
      else if (cur && cur.foreign) v.append("　→ 這個網頁不會蓋掉它，自動切換和「立即套用」都會停下來");
      else if (cur && cur.label === exp) v.append(a.settings.auto ? "（舊版設定）→ 下次自動檢查（每小時）就會更新，或按「立即套用」" : "（舊版設定）→ 按「立即套用」更新");
      else v.append(a.settings.auto ? "　→ 下次自動檢查（每小時）就會更新，或按「立即套用」" : "　→ 自動切換沒開，按「立即套用」才會更新");
      row("所有好友目前看到", v);
      const p2 = a.settings.page2;
      if (p2 && p2.enabled) row("第二頁", `開啟：主選單${RM_POS[p2.entry]}「${a.settings.buttons[p2.entry].label}」翻到第二頁`);
      if (a.pendingBatch) row("排隊中", `有 ${a.pendingBatch} 筆「把翻過頁的好友換到新選單」在等 LINE 處理（LINE 每小時最多 3 次，每小時會自動再送）`);
      if (a.mine) row("你自己", `正在測試「${a.mine.label}」（只有你看得到，看不到自動切換）`);
      if (a.lineMenus) row("LINE 上的選單", rmLineMenus(a.lineMenus));
      row("下一個節慶", a.next ? `${a.next.name}（${fmtDay(a.next.from)} 起）` : "（沒有）");
      if (a.lastDay && rmDays(today, a.lastDay) < 45) row("提醒", `排程只排到 ${fmtDay(a.lastDay)}，記得補下一年的日期`);
    } else {
      row("所有好友目前看到", a.current ? (a.current.foreign ? a.current.label : `「${a.current.label}」`) : "後台設定的選單（API 沒有設定預設選單）");
      if (a.lineMenus) row("LINE 上的選單", rmLineMenus(a.lineMenus));
    }
    const pic = a.bot.pictureUrl ? el("img", { class:"pic", src:a.bot.pictureUrl, alt:"" }) : el("span");
    const head = el("div", {}, el("b", { text:a.bot.displayName }), " ", el("span", { class:"hint", text:a.bot.basicId }));
    kids.push(el("div", { class:"rmstat" }, pic, el("div", {}, head, dl)));
  }
  box.replaceChildren(...kids);
  $("rmUntest").hidden = !a.mine;
  rmRenderTestSel();
}
function rmLineMenus(lm){
  const parts = [`用這個帳號 API 建立的共 ${lm.total} 個`];
  if (lm.others.length) parts.push(`${lm.others.length} 個不是這個網頁建立的：` + lm.others.map(m => `「${m.name || "未命名"}」${m.isDefault ? "（目前預設）" : ""}`).join("、"));
  if (lm.leftover) parts.push(`${lm.leftover} 個是之前沒套用成功留下的（客人看不到），可以按「清理用不到的舊版選單」刪掉`);
  if (!lm.others.length && !lm.leftover) parts.push(lm.total ? "都是這個網頁建立的" : "後台或其他系統做的選單不會列在這裡");
  return parts.join("；");
}
function rmRenderTestSel(){
  const s = rm.account && rm.account.settings;
  const opts = s ? [el("option", { value:"default", text:"平常選單" }), ...s.schedule.map(e => el("option", { value:e.id, text:`${e.name}（${e.from.slice(5).replace("-","/")}～）` }))] : [];
  const keep = $("rmTestSel").value;
  $("rmTestSel").replaceChildren(...opts);
  if (keep && [...$("rmTestSel").options].some(o => o.value === keep)) $("rmTestSel").value = keep;
}

/** 一列按鈕（名稱＋連結）；switchNote 有值時連結欄停用（那格改成翻頁） */
function rmBtnRow(pos, b, onLabel, switchNote, optional){
  const label = el("input", { maxlength:"20", placeholder:"按鈕名稱", "aria-label":pos + "名稱" }); label.value = b.label;
  const uri = el("input", { maxlength:"1000", placeholder:"https://…", inputmode:"url", "aria-label":pos + "連結" }); uri.value = b.uri;
  label.oninput = () => { b.label = label.value; onLabel(); rmMark(); };
  uri.oninput = () => { b.uri = uri.value.trim(); rmMark(); };
  const test = el("a", { class:"clear", target:"_blank", rel:"noopener", text:"開啟連結測試" });
  test.onclick = e => { if (!/^https?:\/\//.test(b.uri)){ e.preventDefault(); alert("連結要是 https:// 開頭"); } else test.href = b.uri; };
  if (optional){ uri.placeholder = "https://…（留空＝這格不能點）"; test.onclick = e => { if (!b.uri){ e.preventDefault(); alert("這格沒有連結，客人點了不會開任何網頁"); } else if (!/^https?:\/\//.test(b.uri)){ e.preventDefault(); alert("連結要是 https:// 開頭"); } else test.href = b.uri; }; }
  if (switchNote){ uri.disabled = true; uri.value = ""; uri.placeholder = switchNote; uri.title = "原本的連結會保留，關掉第二頁就恢復"; test.hidden = true; }
  return el("div", { class:"rmbtnrow" }, el("span", { class:"pos", text:pos }), label, el("div", {}, uri, test));
}
const rmSwitchAt = () => (rmForm.page2 && rmForm.page2.enabled ? rmForm.page2.entry : -1);
function rmRenderButtons(){
  const sw = rmSwitchAt();
  $("rmBtnRows").replaceChildren(...rmForm.buttons.map((b, i) =>
    rmBtnRow(RM_POS[i], b, () => { rmRenderPreview(); rmRenderP2Entry(); }, i === sw ? "→ 翻到第二頁" : "")));
  rmRenderPreview();
}
function rmRenderPreview(){
  const k = rmForm.default.imageKey, sw = rmSwitchAt();
  const ov = el("div", { class:"ov" }, ...rmForm.buttons.map((b, i) => el("span", { class: i === sw ? "sw" : "", text: i === sw ? `${b.label} ⇄ 第二頁` : b.label })));
  $("rmPv").replaceChildren(...(k ? [el("img", { src:rmThumb(k), alt:"平常選單預覽" })] : []), ov);
}
function rmRenderP2Entry(){
  const p = rmForm.page2;
  $("p2Entry").replaceChildren(...rmForm.buttons.map((b, i) => el("option", { value:String(i), text:`${RM_POS[i]}「${b.label || "未命名"}」` })));
  $("p2Entry").value = String(p.entry);
}
function rmRenderP2(){
  const p = rmForm.page2;
  $("p2On").checked = !!p.enabled;
  $("p2Body").hidden = !p.enabled;
  rmRenderP2Entry();
  $("p2Img").replaceChildren(...rmImgSelect(p.imageKey, v => { p.imageKey = v; rmRenderP2Preview(); rmRenderLib(); rmMark(); }));
  $("p2Rows").replaceChildren(
    el("div", { class:"rmbtnrow" }, el("span", { class:"pos", text:"上方左" }), el("span", { text:"回主選單" }), el("span", { class:"hint", style:"margin:0", text:"固定：翻回主選單" })),
    rmBtnRow("上方右", p.extra, rmRenderP2Preview),
    ...p.buttons.map((b, i) => rmBtnRow(RM_POS[i], b, rmRenderP2Preview, "", true)));
  rmRenderP2Preview();
}
function rmRenderP2Preview(){
  const p = rmForm.page2, k = p.imageKey;
  const ov = el("div", { class:"ov" }, el("span", { class:"sw", text:"回主選單" }), el("span", { class:"none" }), el("span", { text:p.extra.label }),
    ...p.buttons.map(b => el("span", b.uri ? { text:b.label } : { class:"none", text:b.label + "（不能點）" })));
  $("p2Pv").replaceChildren(...(k ? [el("img", { src:rmThumb(k), alt:"第二頁預覽" })] : []), ov);
}

function rmImgSelect(value, onChange){
  const sel = el("select", { "aria-label":"選擇圖片" });
  sel.append(el("option", { value:"", text:"— 選擇圖片 —" }), ...rm.images.map(i => el("option", { value:i.key, text:i.name })));
  sel.value = value || "";
  const img = el("img", { alt:"" });
  const sync = () => { if (sel.value) img.src = rmThumb(sel.value); else img.removeAttribute("src"); };
  sel.onchange = () => { sync(); onChange(sel.value); };
  sync();
  return [sel, img];
}
function rmRenderDefault(){
  $("rmDefault").replaceChildren(...rmImgSelect(rmForm.default.imageKey, v => { rmForm.default.imageKey = v; rmRenderPreview(); rmMark(); }));
}

const rmOpenSch = new WeakSet();
function rmRenderSchedule(){
  const today = rmToday();
  const rows = [...rmForm.schedule].sort((a, b) => (a.from || "9").localeCompare(b.from || "9"));
  const head = el("div", { class:"rmrow head" }, ...["名稱","開始日","結束日","圖片","選單列文字（選填）",""].map(t => el("span", { text:t })));
  const out = rows.map(e => {
    const past = e.to && e.to < today, now = e.from && e.to && e.from <= today && today <= e.to;
    const name = el("input", { maxlength:"20", placeholder:"例：聖誕節" }); name.value = e.name || "";
    const from = el("input", { type:"date" }); from.value = e.from || "";
    const to = el("input", { type:"date" }); to.value = e.to || "";
    const bar = el("input", { maxlength:"14", placeholder:rmForm.chatBarText || "同上方設定" }); bar.value = e.chatBarText || "";
    const tag = el("span", { class:"tag", text: now ? "● 今天顯示這一款" : past ? "已結束" : e.from ? `${rmDays(today, e.from)} 天後開始` : "" });
    name.oninput = () => { e.name = name.value; rmMark(); };
    bar.oninput = () => { e.chatBarText = bar.value; rmMark(); };
    from.onchange = () => { e.from = from.value; if (e.from && (!e.to || e.to < e.from)) e.to = e.from; rmMark(); rmRenderSchedule(); };
    to.onchange = () => { e.to = to.value; rmMark(); rmRenderSchedule(); };
    const del = el("button", { class:"rowdel", type:"button", text:"刪除" });
    del.onclick = () => { rmForm.schedule = rmForm.schedule.filter(x => x !== e); rmMark(); rmRenderSchedule(); };
    const [isel, iimg] = rmImgSelect(e.imageKey, v => { e.imageKey = v; rmMark(); sth.src = v ? rmThumb(v) : ""; });
    const pick = el("div", { class:"imgpick full", "data-label":"圖片" }, isel, iimg);
    const md = d => d ? d.slice(5).replace("-", "/") : "?";
    const sth = el("img", { alt:"" }); if (e.imageKey) sth.src = rmThumb(e.imageKey);
    const sname = el("b", { text:e.name || "（未命名）" });
    name.addEventListener("input", () => { sname.textContent = name.value || "（未命名）"; });
    const sum = el("button", { type:"button", class:"rsum", "aria-expanded":String(rmOpenSch.has(e)) }, sth,
      el("span", { class:"pt" }, sname, el("small", { text:`${e.from ? e.from.slice(0, 4) + "/" : ""}${md(e.from)}～${md(e.to)}${now ? " · ● 使用中" : tag.textContent ? " · " + tag.textContent : ""}` })),
      el("span", { class:"chev" }));
    sum.onclick = () => { if (rmOpenSch.has(e)) rmOpenSch.delete(e); else rmOpenSch.add(e); row.classList.toggle("open", rmOpenSch.has(e)); sum.setAttribute("aria-expanded", rmOpenSch.has(e)); };
    const row = el("div", { class:"rmrow" + (past ? " past" : "") + (now ? " now" : "") + (rmOpenSch.has(e) ? " open" : "") },
      sum,
      el("div", { class:"full", "data-label":"名稱" }, name, tag),
      el("div", { "data-label":"開始日" }, from), el("div", { "data-label":"結束日" }, to),
      pick, el("div", { class:"full", "data-label":"選單列文字（選填）" }, bar), el("div", { class:"rmrowact" }, del));
    return row;
  });
  $("rmSch").replaceChildren(...(rows.length ? [head, ...out] : [el("p", { class:"empty", text:"還沒有排程，全年都會顯示平常選單。" })]));
  const pastN = rows.filter(e => e.to && e.to < today).length;
  $("rmDropPast").hidden = !pastN; $("rmDropPast").textContent = `刪除已結束的排程（${pastN} 筆）`;
  $("rmSchTotal").textContent = rows.length ? `共 ${rows.length} 筆` : "";
}
function rmAddYear(ymd){
  const [y, m, d] = ymd.split("-").map(Number);
  return `${y + 1}-${String(m).padStart(2,"0")}-${String(m === 2 && d === 29 ? 28 : d).padStart(2,"0")}`;
}
function rmCopyYear(){
  const ys = rmForm.schedule.filter(e => e.from).map(e => +e.from.slice(0, 4));
  if (!ys.length){ alert("還沒有排程可以複製"); return; }
  const y = Math.max(...ys);
  const src = rmForm.schedule.filter(e => e.from && +e.from.slice(0, 4) === y);
  const add = src.map(e => ({ name:e.name, from:rmAddYear(e.from), to:rmAddYear(e.to), imageKey:e.imageKey, chatBarText:e.chatBarText || "" }))
    .filter(n => !rmForm.schedule.some(e => e.name === n.name && e.from === n.from));
  if (!add.length){ alert(`${y + 1} 年的排程已經存在`); return; }
  if (!confirm(`把 ${y} 年開始的 ${src.length} 筆排程複製到 ${y + 1} 年（日期 +1 年）？\n\n注意：農曆節日（春節、端午、七夕、中秋）每年日期不同，複製後請記得改成 ${y + 1} 年的正確日期。`)) return;
  rmForm.schedule.push(...add);
  rmMark(); rmRenderSchedule();
}

function rmRenderLib(){
  const used = new Set([rmForm.default.imageKey, ...rmForm.schedule.map(e => e.imageKey), rmForm.page2.imageKey].filter(Boolean));
  $("rmLibTotal").textContent = rm.images.length ? `共 ${rm.images.length} 張` : "";
  $("rmLib").replaceChildren(...rm.images.map(i => {
    const ren = el("button", { class:"rowdel", type:"button", text:"改名" });
    ren.onclick = async () => {
      const n = prompt("圖片名稱", i.name); if (!n || n.trim() === i.name) return;
      const r = await api("PUT", "/richmenu/images/" + i.key, { name:n.trim() }).catch(() => null);
      if (!r || !r.ok){ alert("改名失敗：" + ((r && r.errors) || ["連線失敗"]).join("、")); return; }
      rm.images = r.images; rmRenderDefault(); rmRenderSchedule(); rmRenderP2(); rmRenderLib();
    };
    const del = el("button", { class:"rowdel", type:"button", text:"刪除" });
    del.disabled = used.has(i.key);
    if (del.disabled) del.title = "正在使用中";
    del.onclick = async () => {
      if (!confirm(`刪除圖片「${i.name}」？`)) return;
      const r = await api("DELETE", "/richmenu/images/" + i.key).catch(() => null);
      if (!r || !r.ok){ alert("刪除失敗：" + ((r && r.errors) || ["連線失敗"]).join("、")); return; }
      rm.images = r.images; rmRenderDefault(); rmRenderSchedule(); rmRenderP2(); rmRenderLib();
    };
    const off = i.w !== 2500 || i.h !== 1686;
    return el("div", { class:"rmimg" },
      el("img", { src:rmThumb(i.key), alt:i.name, loading:"lazy" }),
      el("div", { class:"meta" }, el("b", { text:i.name }), el("span", { text:`${i.w}×${i.h}・${Math.round(i.bytes / 1024)} KB${off ? "（非標準尺寸）" : ""}${used.has(i.key) ? "・使用中" : ""}` })),
      el("div", { class:"acts" }, ren, del));
  }));
}
function rmRenderLog(){
  const log = (rm.account && rm.account.log) || [];
  $("rmLog").replaceChildren(...(log.length ? log.map(x => el("li", { class: x.ok === false ? "bad" : "" },
    el("time", { text:new Date(x.at).toLocaleString("zh-TW", { month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit" }) }), el("span", { text:x.msg })))
    : [el("li", { class:"hint", text:"還沒有紀錄" })]));
}

/* 上傳：瀏覽器先檢查尺寸、做縮圖，再送到伺服器 */
function rmReadImage(file){
  return new Promise((ok, bad) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => ok({ img, url }); img.onerror = () => { URL.revokeObjectURL(url); bad(new Error("讀不到圖片")); };
    img.src = url;
  });
}
async function rmUploadOne(file){
  if (!/^image\/(png|jpeg)$/.test(file.type)) throw new Error("只接受 PNG 或 JPEG");
  if (file.size > 1024 * 1024) throw new Error(`檔案 ${Math.round(file.size / 1024)} KB，超過 LINE 規定的 1 MB`);
  const { img, url } = await rmReadImage(file);
  const w = img.naturalWidth, h = img.naturalHeight;
  try{
    if (w < 800 || w > 2500 || h < 250 || w / h < 1.45) throw new Error(`尺寸 ${w}×${h} 不符合 LINE 規定（寬 800～2500、寬÷高 1.45 以上，建議 2500×1686）`);
    const c = document.createElement("canvas"); c.width = 800; c.height = Math.round(800 * h / w);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    const thumb = await new Promise(r => c.toBlob(r, "image/jpeg", 0.82));
    const f = new FormData();
    f.append("image", file, file.name); f.append("thumb", thumb, "thumb.jpg"); f.append("name", file.name);
    const res = await fetch(API + "/richmenu/images", { method:"POST", headers:{ Authorization:"Bearer " + getToken() }, body:f });
    const r = await res.json().catch(() => ({ ok:false, errors:["伺服器沒有回應"] }));
    if (!r.ok) throw new Error((r.errors || ["上傳失敗"]).join("、"));
    rm.images = r.images;
    return { name: r.image.name, dup: r.duplicate, off: w !== 2500 || h !== 1686 };
  } finally { URL.revokeObjectURL(url); }
}
async function rmUpload(files){
  if (!files.length) return;
  rmSetBusy(true);
  const lines = [];
  for (const f of files){
    $("rmUpMsg").textContent = `上傳中：${f.name}…`; $("rmUpMsg").className = "hint";
    try{ const r = await rmUploadOne(f); lines.push(`✓ ${r.name}${r.dup ? "（已經有一樣的圖，沒有重複存）" : ""}${r.off ? "（不是 2500×1686，按鈕位置請自行確認）" : ""}`); }
    catch(e){ lines.push(`✗ ${f.name}：${e.message}`); }
  }
  $("rmUpMsg").textContent = lines.join("　"); $("rmUpMsg").className = "hint " + (lines.some(l => l.startsWith("✗")) ? "err" : "ok");
  $("rmFile").value = "";
  rmSetBusy(false);
  rmRenderDefault(); rmRenderSchedule(); rmRenderP2(); rmRenderLib();
}

async function rmSave(){
  rmErr();
  rmForm.chatBarText = $("rmChatBar").value.trim();
  rmForm.auto = $("rmAuto").checked;
  rmSetBusy(true); rmState("儲存中…");
  try{
    const r = await api("PUT", "/richmenu/" + rm.account.key, rmForm);
    if (r.httpStatus === 401){ rmState("登入已過期", "err"); askRelogin(); return false; }
    if (!r.ok){ rmErr(r.errors); rmState("儲存失敗", "err"); return false; }
    rm.account.settings = r.settings;
    rmFormFrom(r.settings);
    rmRenderAll();
    wnLoad();
    rmState(`已儲存 ✓ ${new Date().toLocaleTimeString("zh-TW")}` + (r.settings.auto ? "，自動切換會照新的設定進行" : ""), "ok");
    rmRefreshStatus();
    return true;
  }catch{ rmState("儲存失敗（連線問題）", "err"); return false; }
  finally{ rmSetBusy(false); }
}
async function rmAction(path, body, busyText){
  if (rmDirty){
    if (!confirm("有尚未儲存的修改，要先儲存嗎？")) return null;
    if (!(await rmSave())) return null;
  }
  rmSetBusy(true); rmMsg(busyText);
  try{
    const r = await api("POST", "/richmenu/" + rm.account.key + path, body);
    if (!r.ok){ rmMsg((r.errors || ["失敗"]).join("、"), "err"); return null; }
    return r;
  }catch{ rmMsg("連線失敗，請稍後再試", "err"); return null; }
  finally{ rmSetBusy(false); }
}

/* ---------- 好友目前看到哪一個選單（停在第二頁的名單） ---------- */
let lkTimer = null;
function lkMsg(text, cls){ $("lkMsg").textContent = text || ""; $("lkMsg").className = "hint " + (cls || ""); }
const lkTime = iso => iso ? new Date(iso).toLocaleString("zh-TW", { month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit" }) : "";
async function lkLoad(){
  clearTimeout(lkTimer);
  const a = rm.account;
  if (!a) return;
  const r = await api("GET", `/richmenu/${a.key}/linked?t=${Date.now()}`).catch(() => null);
  if (!r || !r.ok){ $("lkBody").replaceChildren(el("p", { class:"hint err", text:"讀取失敗：" + ((r && r.errors) || ["連線失敗"]).join("、") })); return; }
  lkRender(r.linked);
}
function lkRender(L){
  const box = $("lkBody");
  if (!L){ box.replaceChildren(el("p", { class:"hint", text:"還沒有檢查過。按「重新檢查全部好友」開始。" })); return; }
  if (L.pending){
    box.replaceChildren(el("p", { class:"hint", text:`檢查中… ${L.done || 0} / ${L.total || "?"} 位` + (L.note ? "（稍後自動接著查）" : "") }));
    lkTimer = setTimeout(lkLoad, 5000);
    return;
  }
  const linked = L.menus.reduce((n, m) => n + m.n, 0);
  const rows = [
    ...L.menus.map(m => el("tr", {}, el("td", { text: m.label + (m.page2 ? "　⚠️ 會一直停在第二頁" : "") }), el("td", { class:"num", text: m.n }))),
    el("tr", {}, el("td", { text:"看到所有人的預設選單" }), el("td", { class:"num", text: L.total - linked })),
  ];
  const stuck = L.users.filter(u => u.page2);
  box.replaceChildren(
    el("p", { class:"hint", text:`${lkTime(L.finishedAt)} 檢查了 ${L.total} 位好友` }),
    el("table", { class:"data" }, el("thead", {}, el("tr", {}, el("th", { text:"打開聊天室時看到的選單" }), el("th", { class:"num", text:"人數" }))), el("tbody", {}, ...rows)),
    el("h2", { text:`停在第二頁的好友（${stuck.length} 位）` }),
    stuck.length
      ? el("table", { class:"data" }, el("thead", {}, el("tr", {}, el("th", { text:"LINE 名稱" }), el("th", { text:"停在" }), el("th", { text:"LINE ID" }))),
          el("tbody", {}, ...stuck.map(u => el("tr", {}, el("td", { text: u.name || "（讀不到名稱）" }), el("td", { text: u.label }), el("td", { class:"mono", text: u.id.slice(0, 6) + "…" + u.id.slice(-4) })))))
      : el("p", { class:"hint ok", text:"沒有人停在第二頁 ✓" }),
  );
}
$("lkScan").addEventListener("click", async () => {
  const b = $("lkScan"); b.disabled = true; lkMsg("");
  const r = await api("POST", `/richmenu/${rm.account.key}/linked`).catch(() => null);
  b.disabled = false;
  if (!r || !r.ok){ lkMsg("無法開始檢查：" + ((r && r.errors) || ["連線失敗"]).join("、"), "err"); return; }
  lkRender(r.linked);
});
$("lkReset").addEventListener("click", async () => {
  if (!confirm("要把現在停在第二頁的好友放回主選單嗎？（正在看第二頁的客人畫面會跳回主選單）")) return;
  const b = $("lkReset"); b.disabled = true; lkMsg("處理中…");
  const r = await api("POST", `/richmenu/${rm.account.key}/reset2`).catch(() => null);
  b.disabled = false;
  if (!r || !r.ok){ lkMsg("失敗：" + ((r && r.errors) || ["連線失敗"]).join("、"), "err"); return; }
  lkMsg(!r.queued ? "這個帳號沒有開第二頁，不用處理。" : r.sent ? "已送出 ✓ 約 1 分鐘內生效，之後可以按「重新檢查」確認。" : "LINE 目前忙碌（每小時限 3 次），已排隊，下個整點自動送出。", r.queued && !r.sent ? "" : "ok");
});

/* ---------- 抽中客人的專屬選單 ---------- */
let wn = null, wnForm = null;
function wnMsg(text, cls){ $("wnMsg").textContent = text || ""; $("wnMsg").className = "hint " + (cls || ""); }
async function wnLoad(){
  const a = rm.account;
  $("wnSec").hidden = !(a && a.settings);
  $("rmSubWon").hidden = $("wnSec").hidden;
  if ($("wnSec").hidden && subShow.rmSub && subShow.rmSub.cur === "won") subShow.rmSub("btns");
  if ($("wnSec").hidden) return;
  const r = await api("GET", `/richmenu/${a.key}/won?t=${Date.now()}`).catch(() => null);
  if (!r || !r.ok){ $("wnStatus").replaceChildren(el("p", { class:"hint err", text:"讀取失敗：" + ((r && r.errors) || ["連線失敗"]).join("、") })); return; }
  wn = r; wnForm = JSON.parse(JSON.stringify(r.won));
  wnRender();
}
// 一般選單用到的每一張圖（平常＋節慶，依日期排，重複的只列一次）
function wnBases(){
  const s = rm.account.settings, seen = new Map();
  [{ name:"平常", imageKey:s.default.imageKey }, ...s.schedule.filter(e => !e.to || e.to >= rmToday())].forEach(e => {
    if (!e.imageKey) return;
    const x = seen.get(e.imageKey);
    if (!x) seen.set(e.imageKey, { key:e.imageKey, names:[e.name] }); else if (!x.names.includes(e.name)) x.names.push(e.name);
  });
  return [...seen.values()];
}
function wnRender(){
  const s = rm.account.settings, st = wn.state, cur = wn.current;
  // 沒選過的，自動帶入同名加「｜那一格名稱」的圖（例：K01 韓系手帳｜我的兌換碼）
  for (const [imgs, label] of [[wnForm.images, wnForm.label], [wnForm.used.images, wnForm.used.label]]){
    for (const b of wnBases()){
      if (imgs[b.key]) continue;
      const base = rmImg(b.key), alt = base && rm.images.find(i => i.name === `${base.name}｜${label}`);
      if (alt) imgs[b.key] = alt.key;
    }
  }

  const lines = [];
  const c = st.counts || { won: st.count, used: 0 };
  if (wn.won.enabled || wn.won.used.enabled) lines.push(`目前看到專屬選單的客人：抽中還沒兌換 <b>${c.won || 0}</b> 位、已兌換 <b>${c.used || 0}</b> 位${st.entry ? `（${esc(st.entry)}）` : ""}${st.at ? `，上次比對：${esc(new Date(st.at).toLocaleString("zh-TW"))}` : ""}。`);
  else lines.push("目前關閉，所有客人都看到一般選單。");
  if (cur && !cur.hasAlt && !wnForm.images[cur.imageKey]) lines.push(`<span class="err">①「${esc(cur.name)}」還沒選專屬圖片${wn.won.enabled ? "，這段期間抽中的客人先看一般選單" : ""}。</span>`);
  if (cur && !cur.hasUsedAlt && !wnForm.used.images[cur.imageKey]) lines.push(`<span class="err">②「${esc(cur.name)}」還沒選專屬圖片${wn.won.used.enabled ? "，這段期間兌換完的客人先看一般選單" : ""}。</span>`);
  if (st.error) lines.push(`<span class="err">上次比對失敗：${esc(st.error)}</span>`);
  const box = el("p", { class:"hint", style:"margin:0 0 8px" }); box.innerHTML = lines.join("<br>");
  $("wnStatus").replaceChildren(box);
  $("wnOn").checked = !!wnForm.enabled;
  $("wnUsedOn").checked = !!wnForm.used.enabled;
  $("wnUsedLabel").value = wnForm.used.label;
  $("wnUsedUri").value = wnForm.used.uri;
  $("wnUsedUri").placeholder = wn.referUri || "https://";
  const p2 = s.page2 && s.page2.enabled ? s.page2.entry : -1;
  $("wnSlot").replaceChildren(...s.buttons.map((b, i) => el("option", { value:i, text:`${RM_POS[i]}　${b.label}${i === p2 ? "（翻到第二頁，不能選）" : ""}`, disabled:i === p2 })));
  $("wnSlot").value = wnForm.slot;
  $("wnLabel").value = wnForm.label;
  $("wnImgs").replaceChildren(...wnRows(wnForm.images, wnForm.label || "我的兌換碼"));
  $("wnUsedImgs").replaceChildren(...wnRows(wnForm.used.images, wnForm.used.label || "介紹好友"));
  ["wnImgs", "wnUsedImgs"].forEach(wnFold);
}
const wnUnfold = new Set();
function wnFold(id){
  const grid = $(id), rows = [...grid.children];
  rows.forEach(r => { if (!r.querySelector(".wnsel select").value) r.classList.add("miss"); });
  const hidden = rows.filter(r => !r.classList.contains("now") && !r.classList.contains("miss")).length;
  let btn = $(id + "More");
  if (!btn){ btn = el("button", { type:"button", class:"add wnmore", id:id + "More" }); grid.after(btn); }
  const sync = () => {
    const open = wnUnfold.has(id);
    grid.classList.toggle("fold", !open);
    btn.hidden = !hidden;
    btn.textContent = open ? "只顯示使用中的節慶" : `顯示其他 ${hidden} 款節慶`;
  };
  btn.onclick = () => { if (wnUnfold.has(id)) wnUnfold.delete(id); else wnUnfold.add(id); sync(); };
  sync();
}
function wnRows(imgs, label){
  const cur = wn.current;
  return wnBases().map(b => {
    const base = rmImg(b.key), now = cur && cur.imageKey === b.key;
    const row = el("div", { class:"wnrow" + (now ? " now" : "") });
    const [sel, img] = rmImgSelect(imgs[b.key] || "", v => { if (v) imgs[b.key] = v; else delete imgs[b.key]; });
    const fig = (im, cap) => el("figure", { class:"wnfig" }, im, el("figcaption", { text:cap }));
    row.append(
      el("div", { class:"wnname" }, el("b", { text:b.names.join("、") }), now ? el("span", { class:"wnnow", text:"使用中" }) : null),
      fig(el("img", { alt:"", src:rmThumb(b.key), title:base ? base.name : "" }), "一般客人"),
      el("span", { class:"wnarrow", "aria-hidden":"true", text:"→" }),
      fig(img, label || "專屬"),
      el("div", { class:"wnsel" }, sel));
    return row;
  });
}
$("wnOn").onchange = () => { wnForm.enabled = $("wnOn").checked; };
$("wnSlot").onchange = () => { wnForm.slot = Number($("wnSlot").value); };
$("wnLabel").oninput = () => { wnForm.label = $("wnLabel").value; };
$("wnUsedOn").onchange = () => { wnForm.used.enabled = $("wnUsedOn").checked; };
$("wnUsedLabel").oninput = () => { wnForm.used.label = $("wnUsedLabel").value; };
$("wnUsedUri").oninput = () => { wnForm.used.uri = $("wnUsedUri").value.trim(); };
async function wnSend(method, path, body, busy){
  ["wnSave","wnSync"].forEach(id => $(id).disabled = true); wnMsg(busy);
  try{
    const r = await api(method, `/richmenu/${rm.account.key}/won${path}`, body);
    if (!r.ok){ wnMsg((r.errors || ["失敗"]).join("、"), "err"); return; }
    wn = r; wnForm = JSON.parse(JSON.stringify(r.won)); wnRender();
    const y = r.sync || {};
    wnMsg(y.enabled || y.used ? `✓ 完成：換上 ${y.linked} 人、換回一般選單 ${y.unlinked} 人，目前共 ${r.state.count} 人看到專屬選單` : `✓ 已關閉${y.unlinked ? `，${y.unlinked} 位客人換回一般選單` : ""}`, "ok");
    rmRefreshStatus();
  }catch{ wnMsg("連線失敗，請稍後再試", "err"); }
  finally{ ["wnSave","wnSync"].forEach(id => $(id).disabled = false); }
}
$("wnSave").onclick = () => {
  const turnOn = [wnForm.enabled && !wn.won.enabled && "抽中還沒兌換", wnForm.used.enabled && !wn.won.used.enabled && "這一期已兌換"].filter(Boolean);
  if (turnOn.length && !confirm(`開啟後，${turnOn.join("、")}的好友會馬上換成專屬選單。確定開啟？`)) return;
  wnSend("PUT", "", wnForm, "儲存中…（第一次會上傳選單圖到 LINE，約需幾秒）");
};
$("wnSync").onclick = () => wnSend("POST", "/sync", undefined, "比對中…");

$("rmAcct").onchange = () => {
  if (rmDirty && !confirm("目前的修改還沒儲存，確定要切換帳號嗎？")){ $("rmAcct").value = rm.account.key; return; }
  rmLoad($("rmAcct").value);
};
$("rmReload").onclick = () => { if (!rmDirty || confirm("目前的修改還沒儲存，確定要重新整理嗎？")) rmLoad(rm.account && rm.account.key); };
$("rmAuto").onchange = rmMark;
$("p2On").onchange = () => { rmForm.page2.enabled = $("p2On").checked; rmMark(); rmRenderP2(); rmRenderButtons(); };
$("p2Entry").onchange = () => { rmForm.page2.entry = Number($("p2Entry").value); rmMark(); rmRenderButtons(); };
$("rmChatBar").oninput = () => { rmForm.chatBarText = $("rmChatBar").value; rmMark(); };
$("rmAddSch").onclick = () => { const e = { name:"", from:"", to:"", imageKey:"", chatBarText:"" }; rmForm.schedule.push(e); rmOpenSch.add(e); rmMark(); rmRenderSchedule(); };
$("rmCopyYear").onclick = rmCopyYear;
$("rmDropPast").onclick = () => {
  const t = rmToday(), n = rmForm.schedule.filter(e => e.to && e.to < t).length;
  if (!confirm(`刪除 ${n} 筆已結束的排程？（按「儲存」後才會生效）`)) return;
  rmForm.schedule = rmForm.schedule.filter(e => !(e.to && e.to < t)); rmMark(); rmRenderSchedule();
};
$("rmUpload").onclick = () => $("rmFile").click();
$("rmFile").onchange = () => rmUpload([...$("rmFile").files]);
$("rmSave").onclick = rmSave;
$("rmCopyFrom").onclick = async () => {
  const other = rm.accounts.find(a => a.key !== rm.account.key);
  const r = await api("GET", "/richmenu/" + other.key + "?t=" + Date.now()).catch(() => null);
  if (!r || !r.ok || !r.account.settings){ alert(`「${other.name}」還沒有設定可以複製`); return; }
  const s = JSON.parse(JSON.stringify(r.account.settings));
  rmForm = { buttons:s.buttons, chatBarText:s.chatBarText, auto:false, default:s.default, schedule:s.schedule.map(e => ({ ...e, id:undefined })), page2:rmP2Init(s.page2) };
  rmRenderAll(); rmMark();
  rmMsg(`已複製「${other.name}」的設定（自動切換先保持關閉），確認後按「儲存」。`, "ok");
};
$("rmApply").onclick = async () => {
  const a = rm.account;
  const tabs = a.settings && a.settings.page2 && a.settings.page2.enabled;
  if (!confirm(`把「${a.bot ? a.bot.displayName : a.name}」所有好友的預設選單換成今天該顯示的「${a.expected}」${tabs ? "（含第二頁）" : ""}？`)) return;
  const r = await rmAction("/apply", undefined, "套用中…（第一次使用某款圖會先上傳到 LINE，約需幾秒）");
  if (!r) return;
  rmMsg(r.changed ? `✓ 已換成「${r.entry}」，好友重新打開聊天室就會看到` : `目前已經是「${r.entry}」，不用切換`, "ok");
  rmRefreshStatus();
};
$("rmTest").onclick = async () => {
  const sel = $("rmTestSel"), label = sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].text : "";
  const r = await rmAction("/test", { entryId: sel.value }, "套用到你的 LINE 中…");
  if (!r) return;
  const p2 = rm.account.settings && rm.account.settings.page2;
  const flip = p2 && p2.enabled ? `點主選單${RM_POS[p2.entry]}「${rm.account.settings.buttons[p2.entry].label}」可以翻到第二頁、再點「回主選單」翻回來。` : "";
  rmMsg(`✓ 已把「${r.entry}」套用到你自己的 LINE（其他好友不受影響）。打開這個官方帳號的聊天室查看；${flip}測完記得按「取消我的測試選單」。`, "ok");
  void label;
  rmRefreshStatus();
};
$("rmUntest").onclick = async () => {
  const r = await rmAction("/untest", undefined, "取消中…");
  if (!r) return;
  rmMsg("✓ 已取消，你會跟其他好友看到一樣的選單", "ok");
  rmRefreshStatus();
};
$("rmCleanup").onclick = async () => {
  if (!confirm("刪除這個網頁建立、但目前設定已經用不到的舊版選單？\n正在顯示的選單、排程會用到的選單都不會刪。")) return;
  const r = await rmAction("/cleanup", undefined, "清理中…");
  if (!r) return;
  rmMsg(r.removed.length ? `✓ 已刪除 ${r.removed.length} 個舊版選單` : "沒有需要清理的舊版選單", "ok");
  rmRefreshStatus();
};
window.addEventListener("beforeunload", e => { if (rmDirty){ e.preventDefault(); e.returnValue = ""; } });

/* ---------- 名單與提醒 ---------- */
let cmLoaded = false, cmSegs = null, cmAccounts = [];
const CM_HOURS = Array.from({ length: 13 }, (_, i) => i + 9);
const fmtYmd = t => t ? new Date(t).toLocaleDateString("zh-TW") : "—";
const cmBtn = (text, cls, fn) => { const b = el("button", { class:"btn " + cls, type:"button", text }); b.onclick = () => fn(b); return b; };
async function cmCall(method, path, body){
  const r = await api(method, path, body).catch(() => ({ ok:false, errors:["連線失敗"] }));
  if (r.httpStatus === 401){ askRelogin(); }
  return r;
}
async function cmInit(){
  cmLoaded = true;
  const [a, s] = await Promise.all([cmCall("GET", "/oa?t=" + Date.now()), cmCall("GET", "/draws/summary?t=" + Date.now())]);
  if (!a.ok){ $("cmSeg").replaceChildren(el("div", { class:"empty", text:"讀取失敗：" + (a.errors || []).join("、") })); return; }
  cmAccounts = a.accounts;
  const opts = () => cmAccounts.map(x => el("option", { value:x.key, text:`${x.name}（${x.basicId}）${x.hasToken ? "" : "　— 尚未設定 token"}`, ...(x.hasToken ? {} : { disabled:"" }) }));
  $("cmAcct").replaceChildren(...opts());
  $("cmRemAcct").replaceChildren(...opts());
  $("cmAcct").value = (cmAccounts.find(x => x.hasToken) || {}).key || "";
  $("cmRemHour").replaceChildren(...CM_HOURS.map(h => el("option", { value:h, text:`${h}:00` })));
  const camps = (s.ok && s.campaigns) || [];
  const cur = s.ok ? s.campaign : "";
  const list = camps.some(c => c.campaign === cur) || !cur ? camps : [{ campaign:cur, count:0 }, ...camps];
  $("cmCamp").replaceChildren(...list.map(c => el("option", { value:c.campaign, text:campaignLabel(c.campaign) + (c.campaign === cur ? "（目前這一期）" : "") })));
  if (!list.length) $("cmCamp").replaceChildren(el("option", { value:"", text:"還沒有活動" }));
  $("cmCamp").value = cur;
  $("cpStart").value = new Date().toLocaleDateString("sv"); $("cpEnd").value = new Date(Date.now() + 30 * 864e5).toLocaleDateString("sv");
  cpTypeSync();
  cmLoad(); cmRemLoad();
}
function cmLoad(fresh){
  cmSegLoad(fresh); cmAudLoad(); cmCpLoad(); cmMsgLoad();
}
const cmAcctName = () => { const a = cmAccounts.find(x => x.key === $("cmAcct").value); return a ? a.name : ""; };

async function cmSegLoad(fresh){
  $("cmSeg").replaceChildren(el("p", { class:"hint", text:"載入中…" }));
  const acct = $("cmAcct").value, camp = $("cmCamp").value;
  const r = await cmCall("GET", `/crm/${acct}/segments?campaign=${encodeURIComponent(camp)}${fresh ? "&fresh=1" : ""}&t=${Date.now()}`);
  if (!r.ok){ $("cmSeg").replaceChildren(el("div", { class:"empty", text:"讀取失敗：" + (r.errors || []).join("、") })); return; }
  cmSegs = r;
  const warn = [];
  if (r.mismatch) warn.push(`<b>注意：抽過獎的人在「${esc(cmAcctName())}」一個都對不上好友名單。</b>抽獎頁的 LINE 登入和這個官方帳號可能不在同一個 LINE 開發者 provider（客人 ID 不同），抽獎名單做成受眾或發送都會收不到。正式帳號已在 2026/12/15 換成同一個 provider；小號是另一個 provider，本來就對不上。`);
  if (!r.followers.available) warn.push(`「${esc(cmAcctName())}」不是認證帳號（或暫時讀不到），LINE 不提供好友名單，所以看不到「目前是好友」，也沒有「好友中從沒抽過獎的人」。`);
  $("cmWarn").innerHTML = warn.map(w => `<div class="cmwarn">${w}</div>`).join("");
  $("cmFolHint").textContent = r.followers.available
    ? `「目前是好友」是和 LINE 好友名單（${num(r.followers.count)} 人，${new Date(r.followers.at).toLocaleString("zh-TW", { hour12:false })} 讀取，每 6 小時更新）比對後，現在還收得到訊息的人。已封鎖、刪除好友的不算。`
    : "這個帳號讀不到好友名單，人數是抽獎紀錄裡的人數（不一定都還是好友）。";
  const rows = r.segments.map(sg => {
    const reach = sg.followers ? sg.count : (r.followers.available ? sg.friends : sg.count);
    const tr = el("tr", {},
      el("td", { class:"nm" }, el("b", { text:sg.label }), sg.campaign ? el("span", { class:"hint per", text:"依上方選的那一期" }) : null),
      el("td", { class:"n", "data-label":"人數", text: sg.count == null ? "—" : num(sg.count) }),
      el("td", { class:"n f", "data-label":"目前是好友", text: sg.followers ? (sg.count == null ? "—" : num(sg.count)) : (sg.friends == null ? "—" : num(sg.friends)) }),
      el("td", { class:"act" }));
    const act = tr.lastChild;
    if (reach) act.append(cmBtn("建立受眾", "plain", b => cmAudCreate(sg, reach, b)));
    else act.append(el("span", { class:"hint", text: reach === 0 ? "沒有人可發" : "" }));
    return tr;
  });
  $("cmSeg").replaceChildren(el("table", { class:"cmtable" },
    el("thead", {}, el("tr", {}, el("th", { text:"名單" }), el("th", { text:"人數", style:"text-align:right" }), el("th", { text:"目前是好友", style:"text-align:right" }), el("th"))),
    el("tbody", {}, ...rows)));
  // 優惠券「發給名單」要用
  document.querySelectorAll(".cpSegSel").forEach(sel => cpSegOptions(sel));
}

async function cmAudCreate(sg, reach, b){
  const small = reach < 50 ? `\n\n⚠ 只有 ${reach} 人，未滿 LINE 規定的 50 人，建好之後在後台用這個受眾也發不出去。還是要建立嗎？` : "";
  if (!confirm(`用「${sg.label}」建立受眾（${num(reach)} 人）到「${cmAcctName()}」？\n建立不用錢，也不會發訊息；之後在官方帳號後台的分眾訊息可以選它。${small}`)) return;
  b.disabled = true;
  const r = await cmCall("POST", `/crm/${$("cmAcct").value}/audiences`, { kind:sg.kind, campaign:$("cmCamp").value });
  b.disabled = false;
  if (!r.ok){ alert("建立失敗：" + (r.errors || []).join("、")); return; }
  alert(`已建立受眾（${num(r.count)} 人）。LINE 需要幾分鐘處理，狀態變成「可使用」後就能在後台選。`);
  cmAudLoad();
}
const AUD_STATUS = { IN_PROGRESS:"處理中", READY:"可使用", FAILED:"失敗", EXPIRED:"已過期", INACTIVE:"已停用", ACTIVATING:"重新啟用中" };
async function cmAudLoad(){
  const r = await cmCall("GET", `/crm/${$("cmAcct").value}/audiences?t=${Date.now()}`);
  if (!r.ok){ $("cmAud").replaceChildren(el("div", { class:"empty", text:"讀取失敗：" + (r.errors || []).join("、") })); return; }
  if (!r.audiences.length){ $("cmAud").replaceChildren(el("p", { class:"hint", text:"還沒有用這個網頁建立的受眾。" })); return; }
  $("cmAud").replaceChildren(el("table", { class:"cmtable" },
    el("thead", {}, el("tr", {}, el("th", { text:"受眾名稱" }), el("th", { text:"人數", style:"text-align:right" }), el("th", { text:"狀態" }), el("th"))),
    el("tbody", {}, ...r.audiences.map(a => {
      const tr = el("tr", {}, el("td", {}, a.description, el("span", { class:"hint", text:`　${fmtYmd(a.created)} 建立` })),
        el("td", { class:"n", text:num(a.count) }), el("td", {}, el("span", { class:"pill " + (a.status === "READY" ? "unused" : a.status === "IN_PROGRESS" ? "used" : "expired"), text:AUD_STATUS[a.status] || a.status })), el("td", { class:"act" }));
      tr.lastChild.append(cmBtn("刪除", "danger", async b => {
        if (!confirm(`刪除受眾「${a.description}」？刪除後無法復原，用它排程中的訊息可能會發不出去。`)) return;
        b.disabled = true; const d = await cmCall("DELETE", `/crm/${$("cmAcct").value}/audiences/${a.id}`);
        if (!d.ok) { b.disabled = false; alert("刪除失敗：" + (d.errors || []).join("、")); return; }
        cmAudLoad();
      }));
      return tr;
    }))));
}

/* 到期提醒 */
let cmRem = null;
function cmRemPreview(){
  const d = new Date(Date.now() + (+$("cmRemDays").value || 0) * 864e5);
  const dl = `${d.getMonth() + 1}/${d.getDate()}（${"日一二三四五六"[d.getDay()]}）`;
  const first = cmRem && cmRem.candidates[0];
  $("cmRemPrev").textContent = $("cmRemText").value.replaceAll("{prize}", first ? first.prize : "抵用券 300").replaceAll("{deadline}", dl);
}
async function cmRemLoad(){
  const r = await cmCall("GET", "/crm/remind?t=" + Date.now());
  if (!r.ok){ $("cmRemList").replaceChildren(el("div", { class:"empty", text:"讀取失敗：" + (r.errors || []).join("、") })); return; }
  cmRem = r;
  const s = r.settings;
  $("cmRemOn").checked = s.enabled; $("cmRemAcct").value = s.acct; $("cmRemDays").value = s.daysBefore; $("cmRemHour").value = s.hour; $("cmRemText").value = s.text;
  $("cmRemState").textContent = s.updatedAt ? `上次儲存：${new Date(s.updatedAt).toLocaleString("zh-TW", { hour12:false })}` : "尚未儲存過（目前是預設值，自動提醒關閉）";
  cmRemPreview();
  if (!r.candidates.length) $("cmRemList").replaceChildren(el("p", { class:"hint", text:`目前沒有 ${s.daysBefore} 天內到期、還沒兌換、也還沒提醒過的兌換碼。` }));
  else {
    $("cmRemList").replaceChildren(
      el("table", { class:"data" }, el("thead", {}, el("tr", {}, el("th", { text:"客人" }), el("th", { text:"獎項" }), el("th", { text:"兌換碼" }), el("th", { text:"到期日" }))),
        el("tbody", {}, ...r.candidates.map(c => el("tr", {}, el("td", { text:c.name || "（沒有名稱）" }), el("td", { text:`${c.emoji} ${c.prize}` }), el("td", { text:c.code }), el("td", { text:c.deadline.replace(/-/g, "/") }))))),
      el("div", { class:"cmacts" }, cmBtn(`現在提醒這 ${r.candidates.length} 張`, "secondary", cmRemSend)));
  }
  const st = r.stats;
  $("cmRemStats").innerHTML = st.reminded
    ? `<p style="margin:14px 0 0">最近 120 天提醒過 <b>${num(st.reminded)}</b> 張兌換碼，其中 <b>${num(st.redeemedAfter)}</b> 張在提醒後到店兌換（${pct(st.redeemedAfter, st.reminded)}）；還在等 ${num(st.waiting)} 張、提醒後仍過期 ${num(st.expired)} 張。${st.last ? `上次提醒：${new Date(st.last).toLocaleString("zh-TW", { hour12:false })}` : ""}</p>`
    : `<p class="hint" style="margin:14px 0 0">還沒有發過提醒；發過之後這裡會顯示「提醒後有幾張到店兌換」。</p>`;
}
async function cmRemSave(){
  const body = { enabled:$("cmRemOn").checked, acct:$("cmRemAcct").value, daysBefore:+$("cmRemDays").value, hour:+$("cmRemHour").value, text:$("cmRemText").value };
  if (body.enabled && !(cmRem && cmRem.settings.enabled) && !confirm(`開啟每天自動提醒？\n每天 ${body.hour}:00 會用「${$("cmRemAcct").selectedOptions[0].textContent}」自動傳 LINE 給兌換碼 ${body.daysBefore} 天內到期、還沒兌換的客人，每人算 1 則訊息額度。`)){ return; }
  $("cmRemState").textContent = "儲存中…";
  const r = await cmCall("PUT", "/crm/remind", body);
  if (!r.ok){ $("cmRemState").textContent = "儲存失敗：" + (r.errors || []).join("、"); return; }
  $("cmRemState").textContent = "已儲存 ✓";
  cmRemLoad();
}
async function cmRemSend(b){
  const c = cmRem.candidates;
  if (!confirm(`現在用「${$("cmRemAcct").selectedOptions[0].textContent}」傳到期提醒給 ${c.length} 張兌換碼的客人？\n每人算 1 則訊息額度，送出後無法收回。\n\n內容：\n${$("cmRemPrev").textContent}`)) return;
  b.disabled = true;
  const r = await cmCall("POST", "/crm/remind/send", { codes:c.map(x => x.code) });
  b.disabled = false;
  if (!r.ok){ alert("發送失敗：" + (r.errors || []).join("、")); return; }
  alert(`已送出 ${r.sent} 則提醒` + (r.errors && r.errors.length ? `\n部分失敗：${r.errors.join("、")}` : ""));
  cmRemLoad();
}

/* 優惠券 */
function cpTypeSync(){
  const t = $("cpType").value, priced = t === "discount" || t === "cashBack";
  $("cpPriceBox").hidden = !priced; $("cpAmountBox").hidden = !priced;
  $("cpAmountLabel").textContent = $("cpPriceType").value === "percentage" ? "打幾 % 的折扣（例：20＝折 20%）" : "折抵金額（元）";
}
const CP_STATUS = { RUNNING:"進行中", DRAFT:"草稿", CLOSED:"已停止" };
function cpReward(c){
  if (!c.reward) return "";
  const p = c.reward.price;
  if (p && p.type === "fixed") return `${c.reward.label} ${num(p.fixedAmount)} 元`;
  if (p && p.type === "percentage") return `${c.reward.label} ${p.percentage}%`;
  return c.reward.label;
}
function cpSegOptions(sel){
  const v = sel.value;
  sel.replaceChildren(el("option", { value:"", text:"選擇名單…" }), ...((cmSegs && cmSegs.segments) || []).map(sg => {
    const reach = sg.followers ? sg.count : (cmSegs.followers.available ? sg.friends : sg.count);
    return el("option", { value:sg.kind, text:`${sg.label}（${reach == null ? "—" : num(reach)} 人）`, ...(reach ? {} : { disabled:"" }) });
  }));
  sel.value = v;
}
async function cmCpLoad(){
  const r = await cmCall("GET", `/crm/${$("cmAcct").value}/coupons?t=${Date.now()}`);
  if (!r.ok){ $("cmCp").replaceChildren(el("div", { class:"empty", text:"讀取失敗：" + (r.errors || []).join("、") })); return; }
  if (!r.coupons.length){ $("cmCp").replaceChildren(el("p", { class:"hint", text:"這個帳號還沒有優惠券。" })); return; }
  const live = r.coupons.filter(c => c.status !== "CLOSED"), closed = r.coupons.filter(c => c.status === "CLOSED");
  const table = list => el("table", { class:"cmtable cptable" },
    el("thead", {}, el("tr", {}, el("th", { text:"優惠券" }), el("th", { text:"期間" }), el("th", { text:"狀態" }), el("th"))),
    el("tbody", {}, ...list.map(c => {
      const tr = el("tr", {},
        el("td", { class:"cp-t" }, el("b", { text:c.title }), el("span", { class:"hint", text:`${c.condition === "referral" ? "好友介紹・" : ""}${cpReward(c)}${c.lottery ? `・抽獎 ${c.lottery}%` : ""}・${c.once ? "限用一次" : "不限次數"}${c.usageCondition ? "・" + c.usageCondition : ""}` })),
        el("td", { class:"cp-d", text:`${fmtYmd(c.start)} ～ ${fmtYmd(c.end)}` }),
        el("td", { class:"cp-s" }, el("span", { class:"pill " + (c.status === "RUNNING" ? "unused" : c.status === "CLOSED" ? "used" : "expired"), text:CP_STATUS[c.status] || c.status })),
        el("td", { class:"act" }));
      if (c.status === "RUNNING" && c.condition === "referral") tr.lastChild.append(el("span", { class:"hint", text:"在官方帳號後台管理" }));
      else if (c.status === "RUNNING"){
        const sel = el("select", { class:"cpSegSel", "aria-label":"選擇名單" }); cpSegOptions(sel);
        tr.lastChild.append(sel, " ", cmBtn("發給名單", "secondary", b => cmCpSend(c, sel, b)), " ", cmBtn("停止", "danger", b => cmCpClose(c, b)));
      }
      return tr;
    })));
  $("cmCp").replaceChildren(
    live.length ? table(live) : el("p", { class:"hint", text:"目前沒有進行中的優惠券。" }),
    closed.length ? el("details", { style:"margin-top:10px" }, el("summary", { text:`已停止的 ${closed.length} 張` }), table(closed)) : null);
}
async function cmCpCreate(){
  const t = $("cpType").value, priced = t === "discount" || t === "cashBack";
  const body = { title:$("cpTitle").value, description:$("cpDesc").value, rewardType:t, priceType:priced ? $("cpPriceType").value : undefined, amount:priced ? $("cpAmount").value : undefined,
    start:$("cpStart").value, end:$("cpEnd").value, once:$("cpOnce").value === "1", lottery:$("cpLottery").value || 0, visibility:$("cpVis").value, usageCondition:$("cpCond").value };
  if (!confirm(`在「${cmAcctName()}」建立優惠券「${body.title}」？\n建立後不會自動發出；之後可以按「發給名單」傳給客人，或停止它（停止後不能恢復）。`)) return;
  $("cpState").textContent = "建立中…";
  const r = await cmCall("POST", `/crm/${$("cmAcct").value}/coupons`, body);
  if (!r.ok){ $("cpState").textContent = "建立失敗：" + (r.errors || []).join("、"); return; }
  $("cpState").textContent = "已建立 ✓"; $("cpTitle").value = ""; $("cpDesc").value = "";
  cmCpLoad();
}
async function cmCpSend(c, sel, b){
  if (!sel.value){ alert("請先選擇要發給哪份名單"); sel.focus(); return; }
  b.disabled = true;
  const dry = await cmCall("POST", `/crm/${$("cmAcct").value}/coupons/${c.id}/send`, { kind:sel.value, campaign:$("cmCamp").value, dry:true });
  b.disabled = false;
  if (!dry.ok){ alert("讀取名單失敗：" + (dry.errors || []).join("、")); return; }
  if (!dry.count){ alert(`「${dry.label}」目前沒有收得到的人。`); return; }
  const q = dry.quotaLeft == null ? "" : `\n本月剩餘額度：${num(dry.quotaLeft)} 則${dry.quotaLeft < dry.count ? "（不夠，會停止發送）" : ""}`;
  if (!confirm(`把優惠券「${c.title}」用「${cmAcctName()}」傳給「${dry.label}」共 ${num(dry.count)} 人？\n會用掉 ${num(dry.count)} 則訊息額度，送出後無法收回。${q}`)) return;
  b.disabled = true;
  const r = await cmCall("POST", `/crm/${$("cmAcct").value}/coupons/${c.id}/send`, { kind:sel.value, campaign:$("cmCamp").value });
  b.disabled = false;
  if (!r.ok){ alert("發送失敗：" + (r.errors || []).join("、")); return; }
  alert(`已送出給 ${num(r.sent)} 人`);
}
async function cmCpClose(c, b){
  if (!confirm(`停止優惠券「${c.title}」？\n停止後，已經領到的客人也不能再使用，而且無法恢復。\n（後台建立的券停止後，後台那張也會一起停止。）`)) return;
  b.disabled = true;
  const r = await cmCall("POST", `/crm/${$("cmAcct").value}/coupons/${c.id}/close`);
  if (!r.ok){ b.disabled = false; alert("停止失敗：" + (r.errors || []).join("、")); return; }
  cmCpLoad();
}

/* 訊息成效 */
async function cmMsgLoad(){
  const r = await cmCall("GET", `/crm/${$("cmAcct").value}/msgstats?t=${Date.now()}`);
  if (!r.ok){ $("cmMsg").replaceChildren(el("div", { class:"empty", text:"讀取失敗：" + (r.errors || []).join("、") })); return; }
  const v = x => x == null ? "未滿 20 人" : num(x) + " 人";
  const row = (name, d) => d.error ? el("tr", {}, el("td", { text:name }), el("td", { colspan:"3", text:"讀取失敗：" + d.error }))
    : el("tr", {}, el("td", { text:name }), el("td", { class:"n", text:d.messages ? num(d.messages) + " 則" : "沒有發過" }), el("td", { class:"n", text:d.messages ? v(d.impression) : "—" }), el("td", { class:"n", text:d.messages ? v(d.click) : "—" }));
  $("cmMsg").replaceChildren(el("table", { class:"cmtable" },
    el("thead", {}, el("tr", {}, el("th", { text:"類型" }), el("th", { text:"訊息", style:"text-align:right" }), el("th", { text:"打開的人", style:"text-align:right" }), el("th", { text:"點連結的人", style:"text-align:right" }))),
    el("tbody", {}, row("到期提醒", r.remind), row("優惠券", r.coupon), row("空檔通知", r.slots || {}), row("優惠活動", r.promo || {}))));
}

$("cmAcct").onchange = () => cmLoad();
$("cmCamp").onchange = () => cmSegLoad();
$("cmReload").onclick = () => { cmLoad(true); cmRemLoad(); };
$("cmRemText").oninput = cmRemPreview; $("cmRemDays").oninput = cmRemPreview;
$("cmRemSave").onclick = cmRemSave;
$("cpType").onchange = cpTypeSync; $("cpPriceType").onchange = cpTypeSync;
$("cpCreate").onclick = cmCpCreate;

/* ---------- 分頁 ---------- */
const HINTS = { home:"常用功能都在這裡，點一下就能進去。", slots:"把 MyFreeTime 上的空檔做成月曆圖分享，或用 LINE 通知老客人。", promo:"確認網站上的優惠，並用 LINE 宣傳給老客人。", lineai:"LINE 聊天室的 AI 小幫手：開關、回覆時段，以及轉送給 MyFreeTime 的狀況。", aiqa:"整理客人在 LINE 問過的問題，寫下你的標準回答，AI 就會照你的說法回。", chats:"看每位客人和 AI、老師的完整對話（回覆標記錯了可以點一下改）；可以匯入 LINE 後台下載的聊天記錄。", bcast:"挑選客人、編排內容，一次發 LINE 訊息給好友；可以先傳給自己看、也可以排定時間。", settings:"抽獎頁的文字、獎項與機率、活動期間。改完按「儲存」，客人約 1 分鐘內就會看到。", redeem:"掃描客人抽獎頁上的 QR code，或輸入兌換碼核對。", records:"每一期的參加人數、兌換率與每位客人的抽獎紀錄。", members:"誰可以進管理中心：管理員可以改設定、看紀錄；門市人員只能核對兌換碼。", richmenu:"官方帳號聊天室下方的選單：按鈕連結、節慶自動換圖、第二頁與抽獎客人的專屬選單。", oastats:"好友數、封鎖、訊息發送量、選單點擊與好友組成。", crm:"用抽獎紀錄整理顧客名單，做成受眾、發優惠券或兌換到期提醒。" };
const TITLES = { home:["淇肌淨膚","管理中心"], slots:["獲客","分享時段"], promo:["獲客","優惠活動"], lineai:["獲客","LINE AI 客服"], aiqa:["獲客","問題整理"], bcast:["獲客","LINE 群發"], chats:["獲客","對話紀錄"], redeem:["門市作業","核對兌換碼"], records:["抽獎活動","成效與紀錄"], settings:["抽獎活動","活動設定"], richmenu:["LINE 官方帳號","圖文選單"], crm:["LINE 官方帳號","顧客名單與推播"], oastats:["LINE 官方帳號","數據分析"], members:["系統","人員與權限"] };
function sideOpen(on){ document.body.classList.toggle("sideon", !!on); }
$("menuBtn").onclick = () => sideOpen(!document.body.classList.contains("sideon"));
$("scrim").onclick = () => sideOpen(false);
function showTab(name){
  if (!HINTS[name]) name = "redeem";
  if (name !== "redeem" && !(me && me.isAdmin)) name = "redeem";
  for (const t of Object.keys(HINTS)) $("tab-" + t).hidden = name !== t;
  $("bar").hidden = name !== "settings";
  $("rmBar").hidden = name !== "richmenu";
  $("headHint").textContent = HINTS[name];
  $("crumb").textContent = TITLES[name][0];
  $("pageTitle").textContent = TITLES[name][1];
  document.title = `${TITLES[name][1]}｜淇肌淨膚 LINE 管理中心`;
  sideOpen(false);
  if (name === "records" && !recordsLoaded) loadRecords();
  if (name === "members" && !membersLoaded) loadMembers();
  if (name === "richmenu" && !rmLoaded) rmLoad();
  if (name === "oastats" && !osLoaded) osInit();
  if (name === "crm" && !cmLoaded) cmInit();
  if (name === "slots" && !slLoaded) slInit();
  if (name === "promo" && !pmLoaded) pmInit();
  if (name === "lineai" && !laLoaded) laInit();
  if (name === "aiqa" && !qaLoaded) qaInit();
  if (name === "bcast" && !bcLoaded) bcInit();
  if (name === "chats" && !chLoaded) chInit();
  document.querySelectorAll("#tabs button, #bnav button").forEach(b => b.classList.toggle("on", b.dataset.tab === name));
  history.replaceState(null, "", "#" + name);
  if (name === "redeem" && matchMedia("(pointer:fine)").matches) setTimeout(() => $("codeInput").focus(), 50);   // 手機不自動跳出鍵盤，才看得到掃描鈕
}
document.querySelectorAll("#tabs button").forEach(b => b.addEventListener("click", () => showTab(b.dataset.tab)));

/* ---------- 手機版：首頁（功能卡片）＋底部分頁列 ---------- */
const HOME_DESC = { slots:"空檔做成月曆圖，或用 LINE 通知老客人", promo:"網站優惠＋用 LINE 宣傳", lineai:"AI 自動回覆客人、轉送狀況", aiqa:"客人問過的問題，寫回答教 AI", bcast:"挑客人、發 LINE 訊息、排程", chats:"客人和 AI、老師的對話", redeem:"掃 QR code 或輸入兌換碼", records:"參加人數、兌換率、每位客人的紀錄", settings:"文字、獎項與機率、活動期間", richmenu:"按鈕連結、節慶換圖、第二頁", crm:"受眾、優惠券、兌換到期提醒", oastats:"好友數、封鎖、選單點擊", members:"誰可以進管理中心" };
const ICO = {
  home:'<path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z"/>',
  pct:'<path d="M19 5 5 19"/><circle cx="7" cy="7" r="2.2"/><circle cx="17" cy="17" r="2.2"/>',
  doc:'<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>',
  pause:'<circle cx="12" cy="12" r="9"/><path d="M10 9v6M14 9v6"/>',
  cal:'<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>',
  link:'<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  eye:'<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  img:'<rect x="4" y="5" width="16" height="14" rx="2"/><path d="m4 16 5-5 4 4 3-3 4 4"/><circle cx="15.5" cy="9.5" r="1.2"/>',
};
const svgOf = inner => `<svg viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>`;
const tabSvg = t => document.querySelector(`#tabs button[data-tab="${t}"] svg`).outerHTML;
const HOME_QUICK = [
  ["redeem", null, "核對兌換碼", "q-rose"], ["settings", "prizes", "獎項與機率", "q-violet", ICO.pct], ["settings", "basic", "活動內容", "q-indigo", ICO.doc], ["settings", "more", "暫停・進階", "q-amber", ICO.pause],
  ["richmenu", "sch", "節慶排程", "q-teal", ICO.cal], ["richmenu", "btns", "按鈕與連結", "q-sky", ICO.link], ["richmenu", "linked", "好友看哪頁", "q-green", ICO.eye], ["richmenu", "lib", "圖片庫", "q-coral", ICO.img],
];
const BNAV = [["home", "首頁"], ["redeem", "兌換碼"], ["records", "成效"], ["richmenu", "選單"], ["crm", "顧客"]];
const SUBNAV = { settings:"setSub", richmenu:"rmSub" };
function goTab(tab, sub){
  showTab(tab);
  if (sub && SUBNAV[tab]) subShow[SUBNAV[tab]](sub);
  scrollTo(0, 0);
}
function buildHome(){
  if (buildHome.done) return; buildHome.done = true;
  let h = `<div class="hcard"><h3>常用</h3><div class="hq">` + HOME_QUICK.map(([t, sub, label, tint, ico]) =>
    `<button type="button" data-tab="${t}"${sub ? ` data-sub="${sub}"` : ""}><span class="qi ${tint}">${ico ? svgOf(ico) : tabSvg(t)}</span>${label}</button>`).join("") + `</div></div>`;
  for (const n of $("tabs").children){
    if (n.classList.contains("grp")){ h += `<h3 class="hgrp">${esc(n.textContent)}</h3>`; continue; }
    const t = n.dataset.tab; if (!t || n.hidden) continue;
    h += `<button type="button" class="hitem" data-tab="${t}"><span class="hic t-${t}">${tabSvg(t)}</span><span class="htx"><b>${esc(TITLES[t][1])}</b><small>${esc(HOME_DESC[t] || "")}</small></span><svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></button>`;
  }
  $("tab-home").innerHTML = h;
  $("bnav").innerHTML = BNAV.map(([t, label]) => `<button type="button" data-tab="${t}">${t === "home" ? svgOf(ICO.home) : tabSvg(t)}<span>${label}</span></button>`).join("");
}
for (const id of ["tab-home", "bnav"]) $(id).addEventListener("click", e => {
  const b = e.target.closest("button[data-tab]"); if (b) goTab(b.dataset.tab, b.dataset.sub);
});

/* ---------- 獲客：分享時段（空檔月曆圖＋LINE 通知）、優惠活動 ---------- */
const BOOK_URL = "https://myfreetime.io/shop/qijiskin/booking";
const PROMO_URL = "https://qiji-skin.com/#promotions";
const WKD = "日一二三四五六";
let slData = null, slLoaded = false, pmLoaded = false;
const twYmd = (t = Date.now()) => new Date(t).toLocaleDateString("sv", { timeZone:"Asia/Taipei" });
const addDays = (ymd, n) => { const d = new Date(ymd + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const md = ymd => `${+ymd.slice(5, 7)}/${+ymd.slice(8, 10)}`;
const wkOf = ymd => WKD[new Date(ymd + "T00:00:00Z").getUTCDay()];
/** ["10:00","10:30","11:00","14:00"] → ["10:00–11:00","14:00"]（連續的開始時間併成一段） */
function slRanges(slots){
  const m = t => +t.slice(0, 2) * 60 + +t.slice(3, 5), f = x => String(Math.floor(x / 60)).padStart(2, "0") + ":" + String(x % 60).padStart(2, "0");
  const out = []; let a = null, b = null;
  for (const t of [...slots].sort()){
    const x = m(t);
    if (b != null && x - b <= 30){ b = x; continue; }
    if (a != null) out.push([a, b]);
    a = b = x;
  }
  if (a != null) out.push([a, b]);
  return out.map(([x, y]) => x === y ? f(x) : `${f(x)}–${f(y)}`);
}
function slInRange(days){
  const from = twYmd(), to = addDays(from, days - 1);
  return { from, to, list: ((slData && slData.dates) || []).filter(d => d.date >= from && d.date <= to && d.slots && d.slots.length) };
}
function slText(list){
  if (!list.length) return "";
  return "【淇肌淨膚 近期空檔】\n" + list.map(d => `${md(d.date)}（${wkOf(d.date)}）${slRanges(d.slots).join("、")}`).join("\n")
    + "\n\n以上是可以開始的時間，每次約 2 小時。\n👉 線上預約：" + BOOK_URL + "\n或直接回覆這則訊息，我們幫你安排喔！";
}

/* 月曆圖：1080×1350（IG 直式） */
function slDraw(){
  const days = +$("slDays").value, { from, to, list } = slInRange(days);
  const byDate = Object.fromEntries(list.map(d => [d.date, d]));
  const W = 1080, H = 1350, c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d"), FONT = '"PingFang TC","Microsoft JhengHei","Noto Sans TC",sans-serif';
  const rr = (x, y, w, h, r) => { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); };
  g.fillStyle = "#fbf3f2"; g.fillRect(0, 0, W, H);
  g.fillStyle = "#ffffff"; rr(40, 40, W - 80, H - 80, 36); g.fill();
  g.textBaseline = "alphabetic"; g.textAlign = "center";
  g.fillStyle = "#bd6875"; g.font = `600 28px ${FONT}`; g.fillText("QIJI SKIN ・ 淇肌淨膚", W / 2, 120);
  g.fillStyle = "#262226"; g.font = `700 66px ${FONT}`; g.fillText($("slTitle").value.trim() || "近期可預約時段", W / 2, 205);
  g.fillStyle = "#6f6668"; g.font = `400 30px ${FONT}`; g.fillText(`${md(from)} – ${md(to)}　・　格子裡是可以開始的時間`, W / 2, 255);
  // 週一開頭的月曆
  const dow = ymd => (new Date(ymd + "T00:00:00Z").getUTCDay() + 6) % 7;
  const start = addDays(from, -dow(from)), end = addDays(to, 6 - dow(to));
  const weeks = Math.round((Date.parse(end) - Date.parse(start)) / 864e5 + 1) / 7;
  const gx = 72, gy = 300, gw = W - 144, cw = gw / 7, hh = 46, gh = H - gy - 190, ch = Math.min(270, (gh - hh) / weeks);
  g.font = `600 26px ${FONT}`;
  ["一","二","三","四","五","六","日"].forEach((w, i) => { g.fillStyle = i >= 5 ? "#bd6875" : "#6f6668"; g.fillText(w, gx + cw * i + cw / 2, gy + 32); });
  for (let k = 0; k < weeks * 7; k++){
    const ymd = addDays(start, k), col = k % 7, row = Math.floor(k / 7);
    const x = gx + col * cw + 5, y = gy + hh + row * ch + 5, w = cw - 10, h = ch - 10;
    const inR = ymd >= from && ymd <= to, d = byDate[ymd];
    g.fillStyle = !inR ? "#faf8f7" : d ? "#fbeef0" : "#f4f1f0"; rr(x, y, w, h, 16); g.fill();
    g.textAlign = "left"; g.fillStyle = !inR ? "#cfc8c6" : d ? "#bd6875" : "#9a9295";
    g.font = `700 30px ${FONT}`;
    const dnum = +ymd.slice(8, 10) === 1 || k === 0 ? md(ymd) : String(+ymd.slice(8, 10));
    g.fillText(dnum, x + 14, y + 40);
    if (!inR) continue;
    g.textAlign = "center";
    if (!d){ g.fillStyle = "#a8a0a2"; g.font = `500 24px ${FONT}`; g.fillText("已滿", x + w / 2, y + h / 2 + 22); continue; }
    // 每段兩行：開始時間（粗）／～結束時間；放不下的段數用「+N 段」帶過
    const rs = slRanges(d.slots).map(t => t.split("–"));
    const lines = [];
    for (const [a1, b1] of rs){ lines.push([a1, true]); if (b1) lines.push(["～" + b1, false]); }
    const LH = 31, maxLines = Math.max(1, Math.floor((h - 62) / LH));
    let shown = lines;
    if (lines.length > maxLines){ shown = lines.slice(0, maxLines - 1); if (shown.length && shown[shown.length - 1][1]) shown.pop(); shown.push([`另有 ${rs.length - shown.filter(l => l[1]).length} 段`, false]); }
    shown.forEach(([t, bold], i) => {
      g.fillStyle = bold ? "#262226" : "#6f6668";
      let fs = 26; g.font = `${bold ? 700 : 500} ${fs}px ${FONT}`;
      while (g.measureText(t).width > w - 10 && fs > 16){ fs--; g.font = `${bold ? 700 : 500} ${fs}px ${FONT}`; }
      g.fillText(t, x + w / 2, y + 78 + i * LH);
    });
  }
  g.textAlign = "center";
  g.fillStyle = "#bd6875"; rr(W / 2 - 330, H - 168, 660, 76, 38); g.fill();
  g.fillStyle = "#ffffff"; g.font = `700 32px ${FONT}`; g.fillText("線上預約 ・ LINE 搜尋 @qiji", W / 2, H - 118);
  g.fillStyle = "#9a9295"; g.font = `400 22px ${FONT}`;
  g.fillText(`myfreetime.io/shop/qijiskin　・　資料更新 ${slData && slData.syncedAt ? new Date(slData.syncedAt).toLocaleString("zh-TW", { month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit", hour12:false, timeZone:"Asia/Taipei" }) : ""}`, W / 2, H - 62);
  const url = c.toDataURL("image/png");
  $("slImg").src = url; $("slDown").href = url;
  $("slDown").download = `淇肌淨膚-空檔-${from}.png`;
}

/* 共用：選帳號、名單 → 試算 → 確認 → 送出 */
function pushPanel(host, unit, { defaultText, extra, onEdit } = {}){
  const acct = el("select", { "aria-label":"官方帳號" }), seg = el("select", { "aria-label":"名單" });
  const ta = el("textarea", { maxlength:"2000", "aria-label":"訊息內容" }), count = el("small", { class:"hint" });
  const msg = el("p", { class:"hint", style:"margin:0" });
  const send = el("button", { class:"btn primary", type:"button", text:"試算人數並發送" });
  let segs = null, edited = false;
  const setText = t => { if (!edited){ ta.value = t; count.textContent = `${ta.value.length} / 2000 字`; } };
  ta.addEventListener("input", () => { edited = true; count.textContent = `${ta.value.length} / 2000 字`; onEdit && onEdit(); });
  const loadSegs = async () => {
    seg.replaceChildren(el("option", { value:"", text:"名單讀取中…" }));
    const r = await cmCall("GET", `/crm/${acct.value}/segments?t=${Date.now()}`);
    if (!r.ok){ seg.replaceChildren(el("option", { value:"", text:"讀取失敗：" + (r.errors || []).join("、") })); return; }
    segs = r;
    seg.replaceChildren(el("option", { value:"", text:"選擇要通知的名單…" }), ...r.segments.map(sg => {
      const reach = sg.followers ? sg.count : (r.followers.available ? sg.friends : sg.count);
      return el("option", { value:sg.kind, text:`${sg.label}（${reach == null ? "—" : num(reach)} 人）`, ...(reach ? {} : { disabled:"" }) });
    }));
  };
  acct.onchange = loadSegs;
  send.onclick = async () => {
    const text = ta.value.trim();
    if (!seg.value){ alert("請先選擇要通知的名單"); seg.focus(); return; }
    if (!text){ alert("訊息內容是空的"); ta.focus(); return; }
    send.disabled = true; msg.textContent = "計算人數中…";
    const body = { kind:seg.value, text, unit };
    const dry = await cmCall("POST", `/crm/${acct.value}/push`, { ...body, dry:true });
    send.disabled = false;
    if (!dry.ok){ msg.textContent = "讀取名單失敗：" + (dry.errors || []).join("、"); return; }
    if (!dry.count){ msg.textContent = `「${dry.label}」目前沒有收得到的人。`; return; }
    const an = acct.options[acct.selectedIndex]?.text.replace(/（.*$/, "") || "";
    const q = dry.quotaLeft == null ? "" : `\n本月剩餘額度：${num(dry.quotaLeft)} 則${dry.quotaLeft < dry.count ? "（不夠，會停止發送）" : ""}`;
    if (!confirm(`用「${an}」把這則訊息傳給「${dry.label}」共 ${num(dry.count)} 人？\n會用掉 ${num(dry.count)} 則訊息額度，送出後無法收回。${q}`)){ msg.textContent = ""; return; }
    send.disabled = true; msg.textContent = "發送中…";
    const r = await cmCall("POST", `/crm/${acct.value}/push`, body);
    send.disabled = false;
    msg.textContent = r.ok ? `已送出給 ${num(r.sent)} 人 ✓` : "發送失敗：" + (r.errors || []).join("、");
  };
  host.replaceChildren(
    el("label", { class:"f" }, "官方帳號", acct), el("label", { class:"f" }, "通知誰", seg),
    ...(extra ? [extra] : []),
    el("label", { class:"f" }, "訊息內容（可以直接修改）", ta), count,
    el("div", { class:"rmacts stack" }, send), msg);
  (async () => {
    const a = cmAccounts.length ? { ok:true, accounts:cmAccounts } : await cmCall("GET", "/oa?t=" + Date.now());
    if (!a.ok){ acct.replaceChildren(el("option", { text:"讀取失敗" })); return; }
    cmAccounts = a.accounts;
    acct.replaceChildren(...a.accounts.map(x => el("option", { value:x.key, text:`${x.name}（${x.basicId}）${x.hasToken ? "" : "　— 尚未設定 token"}`, ...(x.hasToken ? {} : { disabled:"" }) })));
    acct.value = (a.accounts.find(x => x.hasToken) || {}).key || "";
    loadSegs();
  })();
  setText(defaultText ? defaultText() : "");
  return { setText, reset(){ edited = false; } };
}

async function slInit(){
  slLoaded = true;
  try{
    const r = await fetch("/slots.json?t=" + Math.floor(Date.now() / 60000), { cache:"no-store" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    slData = await r.json();
  }catch(e){ $("slInfo").textContent = "讀不到空檔資料：" + e.message; return; }
  const at = slData.syncedAt ? new Date(slData.syncedAt) : null;
  const stale = !at || Date.now() - at > 6 * 3600e3;
  $("slInfo").textContent = (slData.active === false ? "MyFreeTime 空檔同步目前關閉。" : "")
    + `資料來自 MyFreeTime 線上預約（${slData.operatorName || ""}，以 ${slData.serviceMinutes || 120} 分鐘的課程計算），每 30 分鐘自動更新。`
    + (at ? `上次更新：${at.toLocaleString("zh-TW", { hour12:false })}` : "") + (stale ? "　⚠️ 超過 6 小時沒更新，空檔可能不準" : "");
  const dayBox = el("div", { class:"days" });
  const pickDays = () => {
    const { list } = slInRange(21);
    dayBox.replaceChildren(el("small", { class:"hint", style:"flex-basis:100%;margin:0", text:"要放進訊息的日子：" }),
      ...list.map((d, i) => el("label", {}, el("input", { type:"checkbox", value:d.date, ...(i < 6 ? { checked:"" } : {}) }), `${md(d.date)}（${wkOf(d.date)}）`)));
    if (!list.length) dayBox.append(el("small", { class:"hint", text:"未來 3 週沒有空檔。" }));
  };
  pickDays();
  const chosen = () => { const on = new Set([...dayBox.querySelectorAll("input:checked")].map(x => x.value)); return slInRange(21).list.filter(d => on.has(d.date)); };
  const panel = pushPanel($("slPush"), "slots", { defaultText: () => slText(chosen()), extra: dayBox });
  dayBox.addEventListener("change", () => panel.setText(slText(chosen())));
  $("slDays").onchange = slDraw; $("slTitle").oninput = slDraw;
  $("slCopy").onclick = () => {
    const t = slText(slInRange(+$("slDays").value).list) || "目前沒有空檔";
    navigator.clipboard.writeText(t).then(() => { $("slCopy").textContent = "已複製 ✓"; setTimeout(() => $("slCopy").textContent = "複製文字版（貼到 IG、FB 說明）", 2000); }, () => alert(t));
  };
  slDraw();
}

async function pmInit(){
  pmLoaded = true;
  let p = null;
  try{ const r = await fetch("/promotion.json?t=" + Math.floor(Date.now() / 60000), { cache:"no-store" }); if (r.ok) p = await r.json(); }catch{}
  const b = (p && p.topBanner) || {}, pr = (p && p.parsed) || {};
  const expired = pr.endDate && new Date(pr.endDate + "T23:59:59+08:00") < new Date();
  const on = !!(p && p.active && !expired);
  const period = pr.startDate && pr.endDate ? `${md(pr.startDate)} – ${md(pr.endDate)}` : "";
  if (!p) $("pmNow").replaceChildren(el("p", { class:"hint", text:"讀不到網站的優惠資料。" }));
  else if (!on) $("pmNow").replaceChildren(el("p", {}, el("span", { class:"pill expired", text:expired ? "已過期" : "目前沒有" }), " 網站上沒有進行中的優惠。到 MyFreeTime 後台設定置頂公告後，約 1 小時內會出現在官網。"));
  else $("pmNow").replaceChildren(el("div", { class:"pmcard" },
    b.photoUrl ? el("img", { src:b.photoUrl, alt:"" }) : null,
    el("div", {}, el("span", { class:"pill unused", text:"網站顯示中" }), el("h3", { text:b.title || "", style:"margin:8px 0 2px;font-size:16px" }),
      period ? el("small", { class:"hint", text:"活動期間 " + period }) : null, el("div", { class:"pmbody", text:b.body || "" }),
      el("a", { href:PROMO_URL, target:"_blank", rel:"noopener", text:"在官網查看 ›", style:"font-size:13px;color:var(--brand-ink)" }))));
  const body = String(b.body || "").trim();
  const def = on ? `【${b.title}】${period ? "\n活動期間 " + period : ""}\n\n${body.length > 600 ? body.slice(0, 600) + "…" : body}\n\n👉 活動詳情：${PROMO_URL}\n👉 線上預約：${BOOK_URL}`
                 : `【優惠活動】\n（在這裡寫優惠內容與期間）\n\n👉 線上預約：${BOOK_URL}`;
  pushPanel($("pmPush"), "promo", { defaultText: () => def });
}

/* ---------- LINE AI 客服 ---------- */
let laLoaded = false, laData = null;
const LA_EV = { message:"訊息", follow:"加好友", unfollow:"封鎖", postback:"按選單", join:"加入群組", leave:"離開群組", accountLink:"帳號綁定", memberJoined:"加入群組", memberLeft:"離開群組", videoPlayComplete:"看完影片", beacon:"Beacon" };
const LA_MODES = [
  ["offhours", "只在下班時間回（建議）", "營業時間由你自己回，下班和公休日才由 AI 回覆，不會跟你搶著回。"],
  ["all", "全天都回", "回覆最快。你手動回覆時 AI 也可能跟著回，客人傳「找老師」AI 就會停 6 小時。"],
  ["faq", "只回常見問題", "只回答知識庫裡有標準答案的問題（營業時間、價格、位置…），其他都留給你。"],
];
const laAcct = () => $("laAcct").value;
async function laInit(){
  laLoaded = true;
  $("laAcct").onchange = laRender;
  const r = await cmCall("GET", "/lineai?t=" + Date.now());
  if (!r.ok){ ["laHook","laFwd","laAi"].forEach(id => $(id).replaceChildren(el("p", { class:"hint err", text:"讀取失敗：" + (r.errors || []).join("、") }))); laLoaded = false; return; }
  laData = r.overview; laRender();
}
function laNote(host, text, cls = "hint"){ const p = host.querySelector(".lanote") || host.appendChild(el("p", { class:"lanote " + cls })); p.className = "lanote " + cls; p.textContent = text; }
function laRender(){
  const a = laAcct(), d = laData && laData[a];
  if (!d) return;
  const main = a === "main", w = d.webhook || {};
  /* 客人訊息送到哪裡 */
  const hook = $("laHook");
  const st = {
    ai: ["pill live", main ? "轉送＋AI 運作中" : "送到 AI 小幫手", main ? "客人的訊息先到 AI 小幫手，再原封不動轉給 MyFreeTime。MyFreeTime 的預約通知、綁定都照常運作。" : "測試帳號的訊息會送到 AI 小幫手。"],
    original: ["pill off", "只送到 MyFreeTime", "目前是原本的設定：客人的訊息只送到 MyFreeTime，AI 小幫手收不到。"],
    other: ["pill expired", "送到其他地方", `Webhook 指向 ${w.host || "未知網址"}，不是記錄中的 MyFreeTime 網址。如果 MyFreeTime 換了網址，要先更新轉送網址才能切換。`],
    none: ["pill expired", "沒有設定", "LINE 沒有設定 Webhook 網址。"],
    unknown: ["pill expired", "讀不到", "讀不到目前的 Webhook 設定" + (w.note ? `（${w.note}）` : "") + "。"],
  }[w.state] || ["pill expired", "讀不到", ""];
  const acts = el("div", { class:"laacts" });
  if (main && w.state === "original") acts.append(laBtn("切換成「轉送＋AI」", "primary", laSwitch("ai")));
  if (main && w.state === "ai") acts.append(laBtn("還原給 MyFreeTime", "danger", laSwitch("original")));
  if (d.configured && d.configured.forward) acts.append(laBtn(main ? "跟 MyFreeTime 連線測試" : "轉送連線測試", "plain", laHandshake));
  const miss = d.configured ? Object.entries({ secret:"Channel secret", token:"token", forward:"轉送網址" }).filter(([k]) => !d.configured[k]).map(([, v]) => v) : [];
  laSet(hook, 
    el("div", { class:"lahook" }, el("span", { class:st[0], text:st[1] }), w.state === "ai" || w.state === "original" ? el("small", { class:"hint", style:"margin:0", text:w.active === false ? "（Webhook 沒有開啟）" : "" }) : null),
    el("p", { class:"hint", style:"margin:0", text:st[2] }),
    miss.length ? el("p", { class:"hint err", text:"還缺：" + miss.join("、") + "（用 wrangler secret put 設定）" }) : null,
    main ? null : el("p", { class:"hint", text:"測試帳號的 Webhook 網址在 LINE Developers 設定。" }),
    acts);
  /* 轉送狀況 */
  const f = d.last24h || { ok:0, fail:0 };
  const list = el("ul", { class:"lalist" }, ...(d.recent || []).map(x => el("li", {},
    el("span", { text:new Date(x.at).toLocaleString("zh-TW", { month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit" }) + "　" + ((x.events || []).length ? x.events.map(e => LA_EV[e] || e).join("、") : "連線測試") }),
    el("span", { class:x.ok ? "hint ok" : "hint err", style:"margin:0", text:(x.ok ? "✓ 成功" : `✗ 失敗（${x.status || x.error || "?"}）`) + (x.attempts > 1 ? `・試了 ${x.attempts} 次` : "") }))));
  laSet($("laFwd"), 
    d.forwardHost ? el("div", { class:"lanum" }, el("div", {}, el("b", { text:String(f.ok) }), el("small", { text:"轉送成功" })), el("div", {}, el("b", { text:String(f.fail), style:f.fail ? "color:var(--danger)" : "" }), el("small", { text:"轉送失敗" })))
      : el("p", { class:"hint", text:"這個帳號沒有設定轉送。" }),
    d.forwardHost ? el("p", { class:"hint", text:`轉送到 ${main ? "MyFreeTime" : "測試用的假 MyFreeTime"}（${d.forwardHost}）。失敗會自動重試 3 次。` + (main && w.state !== "ai" ? "切換成「轉送＋AI」之後才會開始轉送。" : "") }) : null,
    (d.recent || []).length ? list : null);
  /* AI 自動回覆 */
  const s = d.settings || {};
  const on = el("input", { type:"checkbox" }); on.checked = !!s.ai;
  const modes = el("div", { class:"lamodes" }, ...LA_MODES.map(([v, t, h]) => { const i = el("input", { type:"radio", name:"laMode", value:v }); i.checked = s.mode === v; return el("label", {}, i, el("span", {}, el("b", { text:t }), el("small", { text:h }))); }));
  const tm = v => el("input", { type:"time", value:v, step:"900" });
  const open = tm(s.open || "10:00"), close = tm(s.close || "22:00");
  const wkOpen = tm(s.wkOpen || s.open || "10:00"), wkClose = tm(s.wkClose || s.close || "18:00");
  const days = el("div", { class:"pushbox" }, el("div", { class:"days" }, ..."日一二三四五六".split("").map((c, i) => { const x = el("input", { type:"checkbox", value:String(i) }); x.checked = (s.closed || []).includes(i); return el("label", {}, x, "週" + c); })));
  const hours = el("div", {}, el("p", { class:"hint", style:"margin:4px 0 0", text:"營業時間（這段時間 AI 不回）" }),
    el("div", { class:"lahours" }, el("b", { class:"lawk", text:"平日（週一～五）" }), open, el("span", { text:"到" }), close),
    el("div", { class:"lahours" }, el("b", { class:"lawk", text:"週末（週六、日）" }), wkOpen, el("span", { text:"到" }), wkClose),
    el("p", { class:"hint", style:"margin:0 0 6px", text:"公休日（整天都由 AI 回）" }), days);
  const syncHours = () => { hours.hidden = (modes.querySelector("input:checked") || {}).value !== "offhours"; };
  modes.addEventListener("change", syncHours); syncHours();
  const saveBtn = laBtn("儲存", "primary", async () => {
    const body = { ai:on.checked, mode:(modes.querySelector("input:checked") || {}).value || "offhours", open:open.value, close:close.value, wkOpen:wkOpen.value, wkClose:wkClose.value, closed:[...days.querySelectorAll("input:checked")].map(x => +x.value) };
    if (body.ai && main && !confirm(`確定要在正式帳號打開 AI 自動回覆？\n回覆時段：${LA_MODES.find(m => m[0] === body.mode)[1]}`)) return;
    saveBtn.disabled = true; laNote($("laAi"), "儲存中…");
    const r = await cmCall("PUT", `/lineai/${a}/settings`, body);
    saveBtn.disabled = false;
    if (!r.ok){ laNote($("laAi"), "儲存失敗：" + (r.errors || []).join("、"), "hint err"); return; }
    laData = r.overview; laRender(); laNote($("laAi"), "已儲存 ✓ 約 1 分鐘內生效", "hint ok");
  });
  laSet($("laAi"), 
    el("label", { class:"lasw" }, on, "開啟 AI 自動回覆"),
    main && w.state !== "ai" ? el("p", { class:"hint", style:"margin:6px 0 0", text:"提醒：要先在上面切換成「轉送＋AI」，AI 小幫手才收得到訊息。" }) : null,
    modes, hours,
    el("p", { class:"hint", style:"margin:10px 0 0", text:"AI 只回答服務、價格、營業時間、空檔，以及你在「問題整理」寫的回答；其他問題或不確定的，會回「轉給老師」並停 6 小時，讓你接手。客人傳「找老師」也一樣；客人傳「小幫手」可以叫回 AI。MyFreeTime 會自動處理的事（改期取消、定金、預約確認提醒、生日、術後狀況），以及客人回「好的、收到、謝謝」、引用 MyFreeTime 通知的回覆，AI 都不回，留給 MyFreeTime 和你。像電話、驗證碼的訊息也不回。" + (s.updatedAt ? `　上次修改：${s.updatedBy || ""} ${new Date(s.updatedAt).toLocaleString("zh-TW")}` : "") }),
    el("div", { class:"laacts" }, saveBtn));
}
const laSet = (host, ...kids) => host.replaceChildren(...kids.filter(k => k != null && k !== false));
function laBtn(text, kind, onClick){ const b = el("button", { type:"button", class:"btn sm " + kind, text }); b.onclick = onClick; return b; }
function laSwitch(target){
  return async () => {
    const msg = target === "ai"
      ? "切換成「轉送＋AI」？\n\n・客人的訊息會先到 AI 小幫手，再原封不動轉給 MyFreeTime\n・會先自動做一次 MyFreeTime 連線測試，沒通過就不切換\n・AI 要另外在下面打開才會回覆\n・有任何問題，按「還原給 MyFreeTime」就恢復原狀"
      : "還原給 MyFreeTime？\n\n客人的訊息會改回只送到 MyFreeTime，AI 小幫手就收不到了。";
    if (!confirm(msg)) return;
    laNote($("laHook"), "處理中…");
    const r = await cmCall("POST", "/lineai/main/webhook", { target });
    if (!r.ok){ laNote($("laHook"), "沒有切換：" + (r.errors || []).join("、"), "hint err"); return; }
    laData = r.overview; laRender();
    const t = r.result && r.result.test;
    laNote($("laHook"), target === "ai" ? `已切換 ✓ ${t ? (t.success ? "LINE 測試送達、MyFreeTime 也收到了。" : `LINE 測試結果：${t.statusCode}`) : ""}請用手機傳一則訊息給官方帳號，確認 MyFreeTime 後台有收到。` : "已還原給 MyFreeTime ✓", "hint ok");
  };
}
async function laHandshake(){
  laNote($("laHook"), "測試中…");
  const r = await cmCall("POST", `/lineai/${laAcct()}/handshake`);
  const x = r.result || {};
  if (!r.ok) laNote($("laHook"), "測試失敗：" + (r.errors || []).join("、"), "hint err");
  else if (x.error === "too_soon") laNote($("laHook"), "剛剛才測過，請 1 分鐘後再試。", "hint err");
  else if (x.error) laNote($("laHook"), "設定不完整：" + (x.missing || [x.error]).join("、"), "hint err");
  else laNote($("laHook"), x.ok ? `MyFreeTime 正常回應 ✓（${x.status}，${(x.ms / 1000).toFixed(1)} 秒）這只是空的測試請求，不含任何客人資料。` : `MyFreeTime 沒有正常回應（${x.status || x.error}）`, x.ok ? "hint ok" : "hint err");
}

/* ---------- 對話紀錄 ---------- */
let chLoaded = false, chList = [], chCur = null, chParsed = null;
const chAcct = () => $("chAcct").value;
const chTime = t => { const d = new Date(t), n = new Date(); return d.toDateString() === n.toDateString() ? d.toLocaleTimeString("zh-TW", { hour:"2-digit", minute:"2-digit" }) : `${d.getMonth() + 1}/${d.getDate()}`; };
async function chInit(){
  chLoaded = true;
  $("chAcct").onchange = () => { chShowList(); chLoad(); };
  $("chSearch").oninput = chRenderList;
  $("chBack").onclick = chShowList;
  $("chFile").onchange = chReadFile;
  await chLoad();
}
async function chLoad(){
  const r = await cmCall("GET", `/lineai/${chAcct()}/chats?t=` + Date.now());
  if (!r.ok){ laSet($("chUsers"), el("p", { class:"hint err", text:"讀取失敗：" + (r.errors || []).join("、") })); chLoaded = false; return; }
  chList = r.chats; chRenderList();
  if (chParsed) chRenderImport();
}
function chRenderList(){
  const q = $("chSearch").value.trim().toLowerCase();
  const list = chList.filter(c => !q || (c.name + " " + c.preview).toLowerCase().includes(q));
  laSet($("chUsers"), list.length ? null : el("p", { class:"hint", text:chList.length ? "找不到符合的客人。" : "還沒有對話紀錄。客人傳訊息給官方帳號後就會出現。" }),
    ...list.slice(0, 300).map(c => { const b = el("button", { type:"button", class:"chuser" },
      el("span", { class:"av", text:(c.name || "?").slice(0, 1) }),
      el("span", { class:"mid" }, el("b", { text:(c.name || "（沒有名字）") + (c.imported ? "・匯入" : "") }), el("span", { text:c.preview })),
      el("time", { text:c.last ? chTime(c.last) : "" }));
      b.onclick = () => chOpen(c); return b; }));
}
function chShowList(){ $("chView").hidden = true; $("chList").hidden = false; chCur = null; }
async function chOpen(c){
  chCur = c; $("chList").hidden = true; $("chView").hidden = false; $("chName").textContent = c.name || "（沒有名字）";
  laSet($("chMsgs"), el("p", { class:"hint", text:"讀取中…" }));
  window.scrollTo(0, 0);
  const r = await cmCall("GET", `/lineai/${chAcct()}/chats/${c.id}?t=` + Date.now());
  if (!r.ok){ laSet($("chMsgs"), el("p", { class:"hint err", text:(r.errors || []).join("、") })); return; }
  const out = []; let day = "";
  r.messages.forEach((m, i) => {
    const d = new Date(m.t).toLocaleDateString("zh-TW", { month:"long", day:"numeric", weekday:"short" });
    if (d !== day){ day = d; out.push(el("div", { class:"chday", text:d })); }
    const tm = new Date(m.t).toLocaleTimeString("zh-TW", { hour:"2-digit", minute:"2-digit" });
    const b = el("div", { class:"chb " + m.r, text:m.x });
    if (["o", "ai", "n"].includes(m.r)){
      // 官方帳號的回覆：LINE 後台匯出的分不出是誰發的，可以自己改
      const role = el("select", { class:"chrole", "aria-label":"這則是誰發的" }, ...[["o", "老師"], ["ai", "AI 小幫手"], ["n", "系統通知"]].map(([v, t]) => el("option", { value:v, text:t })));
      role.value = m.r;
      role.onchange = async () => {
        role.disabled = true;
        const r2 = await cmCall("POST", `/lineai/${chAcct()}/chats/${c.id}/role`, { t:m.t, x:m.x, r:role.value });
        if (!r2.ok){ alert("改不了：" + (r2.errors || []).join("、")); role.value = m.r; role.disabled = false; return; }
        await chOpen(c);
      };
      b.append(el("small", {}, role, "・" + tm));
    } else b.append(el("small", { text:tm }));
    if (m.r === "o"){
      const q = [...r.messages.slice(0, i)].reverse().find(x => x.r === "c");
      const add = laBtn("加入 AI 補充問答", "plain kb", () => { add.remove(); b.after(chKbForm(q ? q.x : "", m.x)); });
      b.append(add);
    }
    out.push(b);
  });
  laSet($("chMsgs"), out.length ? null : el("p", { class:"hint", text:"沒有訊息。" }), ...out);
}
function chKbForm(q0, a0){
  const q = el("input", { maxlength:"300" }); q.value = q0;
  const a = el("textarea", { maxlength:"1500" }); a.value = a0;
  const note = el("span", { class:"hint", text:"可以先修改成通用的問法和回答（拿掉客人個人資料）再儲存。" });
  const box = el("div", { class:"chkb" }, el("b", { text:"加入 AI 補充問答" }), q, a);
  const save = laBtn("儲存", "primary", async () => {
    save.disabled = true;
    const r = await cmCall("PUT", "/lineai/kb/new", { q:q.value.trim(), a:a.value.trim() });
    save.disabled = false;
    if (!r.ok){ note.className = "hint err"; note.textContent = "儲存失敗：" + (r.errors || []).join("、"); return; }
    qaLoaded = false;
    laSet(box, el("span", { class:"hint ok", text:"已加入，AI 之後會照這個說法回答（可到「問題整理」修改）。" }));
  });
  box.append(el("div", { class:"acts" }, save, laBtn("取消", "plain", () => box.remove()), note));
  return box;
}

/* CSV：LINE 後台下載的聊天記錄。欄位名稱不固定，用關鍵字找 */
function chCsv(text){
  const rows = []; let row = [], cell = "", q = false;
  text = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++){
    const ch = text[i];
    if (q){ if (ch === '"'){ if (text[i + 1] === '"'){ cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ","){ row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r"){ if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell || row.length){ row.push(cell); rows.push(row); }
  return rows;
}
function chDate(d, t){
  let s = `${d || ""} ${t || ""}`.trim().replace(/[年月]/g, "/").replace(/日/g, " ").replace(/-/g, "/");
  let pm = /下午|PM/i.test(s), am = /上午|AM/i.test(s);
  s = s.replace(/上午|下午|AM|PM|\(.*?\)|（.*?）|星期.|週./gi, " ");
  const m = s.match(/(\d{4})\/(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return NaN;
  let h = +m[4]; if (pm && h < 12) h += 12; if (am && h === 12) h = 0;
  return new Date(+m[1], m[2] - 1, +m[3], h, +m[5], +(m[6] || 0)).getTime();
}
function chParse(text){
  const rows = chCsv(text).filter(r => r.some(c => c.trim()));
  const hi = rows.findIndex(r => r.some(c => /內容|content|message|訊息/i.test(c)) && r.some(c => /日期|時間|date|time/i.test(c)));
  if (hi < 0) throw new Error("看不懂這個檔案的格式（找不到「內容」「日期」欄位）");
  const H = rows[hi].map(c => c.trim()), col = re => H.findIndex(c => re.test(c));
  const ci = col(/內容|content|message|訊息/i), di = col(/日期|date/i), ti = H.findIndex((c, i) => i !== di && /時間|time/i.test(c));
  const typ = col(/類型|type/i), nm = col(/名稱|name|傳送者$|sender$/i), ui = col(/客人代號|user ?id/i), cn = col(/客人名稱|customer/i);
  let acctName = "";
  for (const r of rows.slice(0, hi)) if (/帳號|account/i.test(r[0] || "")) acctName = (r[1] || "").trim();
  const out = []; const names = {}; const groups = new Map();
  for (const r of rows.slice(hi + 1)){
    const x = (r[ci] || "").trim(); if (!x) continue;
    const t = chDate(r[di], ti >= 0 ? r[ti] : ""); if (!Number.isFinite(t)) continue;
    const ty = typ >= 0 ? (r[typ] || "") : "", who = nm >= 0 ? (r[nm] || "").trim() : "";
    let role = /user|用戶|使用者|客|customer/i.test(ty) ? "c" : /account|帳號|官方|manager|管理|bot/i.test(ty) ? "o" : (acctName && who === acctName ? "o" : "c");
    if (role === "c" && who) names[who] = (names[who] || 0) + 1;
    const row = { t, r:role, x:x.slice(0, 2000) };
    out.push(row);
    // 整批匯出的檔案：每列有客人代號，依客人分組
    const uid = ui >= 0 ? (r[ui] || "").trim() : "";
    if (/^U[0-9a-f]{32}$/.test(uid)){
      if (!groups.has(uid)) groups.set(uid, { uid, name:(cn >= 0 ? r[cn] : "").trim(), rows:[] });
      groups.get(uid).rows.push(row);
    }
  }
  if (!out.length) throw new Error("檔案裡沒有讀得到的訊息");
  if (groups.size) return { rows:out, groups:[...groups.values()] };
  const name = Object.entries(names).sort((a, b) => b[1] - a[1])[0]?.[0] || "";
  return { rows:out, name };
}
async function chReadFile(){
  const f = $("chFile").files[0]; if (!f) return;
  try {
    const buf = await f.arrayBuffer();
    let text = new TextDecoder("utf-8").decode(buf);
    if (text.includes("\uFFFD")) text = new TextDecoder("big5").decode(buf);
    chParsed = chParse(text);
  } catch (e){ chParsed = null; laSet($("chImp"), el("p", { class:"hint err", text:e.message })); return; }
  chRenderImport();
}
function chRenderBatch(){
  const p = chParsed, ts = p.rows.map(r => r.t), fmt = t => new Date(t).toLocaleDateString("zh-TW");
  const note = el("span", { class:"hint" }), bar = el("progress", { max:String(p.groups.length), value:"0", style:"width:100%" });
  const go = laBtn(`全部匯入（${p.groups.length} 位客人）`, "primary", async () => {
    go.disabled = true; let added = 0, skipped = 0, old = 0, fail = [];
    for (const [i, g] of p.groups.entries()){
      note.className = "hint"; note.textContent = `匯入中 ${i + 1}/${p.groups.length}：${g.name || "客人"}`;
      for (let k = 0; k < g.rows.length; k += 5000){
        const r = await cmCall("POST", `/lineai/${chAcct()}/chats/import`, { uid:g.uid, name:g.name, rows:g.rows.slice(k, k + 5000) });
        if (r.ok){ added += r.added; skipped += r.skipped; old += r.old; } else fail.push(`${g.name || "客人"}：${(r.errors || []).join("、")}`);
      }
      bar.value = i + 1;
    }
    chParsed = null; $("chFile").value = "";
    laSet($("chImp"), el("p", { class:"hint ok", text:`匯入完成：${p.groups.length} 位客人，新增 ${added} 則${skipped ? `，${skipped} 則已經有了` : ""}${old ? `，${old} 則超過 180 天略過` : ""}` }),
      ...fail.map(f => el("p", { class:"hint err", text:f })));
    await chLoad();
  });
  laSet($("chImp"),
    el("p", { class:"hint", text:`整批檔案：${p.groups.length} 位客人、共 ${p.rows.length} 則（客人 ${p.rows.filter(r => r.r === "c").length} 則），${fmt(Math.min(...ts))}～${fmt(Math.max(...ts))}` }),
    el("p", { class:"hint", text:"會依 LINE 客人代號對到原本的紀錄；之前單獨匯入、同名的客人會自動合併。" }),
    bar, el("div", { class:"acts" }, go, note));
}
function chRenderImport(){
  if (chParsed.groups) return chRenderBatch();
  const p = chParsed, ts = p.rows.map(r => r.t), fmt = t => new Date(t).toLocaleDateString("zh-TW");
  const c = p.rows.filter(r => r.r === "c").length;
  const sel = el("select", {}, el("option", { value:"", text:`新增一位客人「${p.name || "匯入的客人"}」` }),
    ...chList.filter(x => !x.imported || true).map(x => el("option", { value:x.id, text:`合併到：${x.name || "（沒有名字）"}` })));
  const hit = chList.find(x => x.name && x.name === p.name); if (hit) sel.value = hit.id;
  if (chCur && !hit) sel.value = chCur.id;
  const note = el("span", { class:"hint" });
  const go = laBtn("匯入", "primary", async () => {
    go.disabled = true; note.className = "hint"; note.textContent = "匯入中…";
    const r = await cmCall("POST", `/lineai/${chAcct()}/chats/import`, { id:sel.value || undefined, name:p.name, rows:p.rows });
    go.disabled = false;
    if (!r.ok){ note.className = "hint err"; note.textContent = "匯入失敗：" + (r.errors || []).join("、"); return; }
    chParsed = null; $("chFile").value = "";
    laSet($("chImp"), el("p", { class:"hint ok", text:`匯入完成：新增 ${r.added} 則${r.skipped ? `，${r.skipped} 則已經有了` : ""}${r.old ? `，${r.old} 則超過 180 天略過` : ""}` }));
    await chLoad();
    const c2 = chList.find(x => x.id === r.id); if (c2) chOpen(c2);
  });
  laSet($("chImp"),
    el("p", { class:"hint", text:`讀到 ${p.rows.length} 則（客人 ${c} 則、官方帳號 ${p.rows.length - c} 則），${fmt(Math.min(...ts))}～${fmt(Math.max(...ts))}` }),
    el("p", { class:"hint", text:"第一則：" + p.rows[0].x.slice(0, 50) }), sel, el("div", { class:"acts" }, go, note));
}

/* ---------- LINE 群發 ---------- */
let bcLoaded = false, bcData = null, bcMsgs = [];
let bcTarget = { type:"all" }, bcFilter = { gender:"", ageFrom:"", ageTo:"", areas:[], periodFrom:"", periodTo:"" }, bcTag = "";
const bcAcct = () => $("bcAcct").value;
const BC_TPL = {
  "優惠活動": "【淇肌淨膚｜{月}月限定優惠】\n\n✨ 臉部撥筋　原價 ○○○ → 優惠價 ○○○\n✨ 活動期間：即日起～{月}/○○\n\n名額有限，想預約請直接回覆這則訊息，或點選單「立即預約」喔！",
  "空檔通知": "【這週還有空檔】\n\n○/○（○）14:00、16:00\n○/○（○）11:00\n\n想要的話直接回覆時間就幫你保留喔 💕",
  "節慶問候": "🎄 淇肌淨膚祝你佳節愉快！\n\n謝謝這一年來的支持，新的一年也讓我們陪你好好照顧肌膚 ✨",
  "回訪邀請": "好久不見～最近肌膚狀況還好嗎？\n\n換季容易乾癢、冒痘，歡迎回來讓老師幫你看看 😊\n想預約直接回覆這則訊息就可以了！",
};
const bcFmt = t => new Date(t).toLocaleString("zh-TW", { month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit" });
async function bcInit(){
  bcLoaded = true;
  $("bcAcct").onchange = () => { bcTag = ""; if (bcTarget.type === "tag") bcTarget = { type:"all" }; bcLoad(); };
  $("bcTgtBtn").onclick = () => { $("bcTgt").hidden = !$("bcTgt").hidden; };
  $("bcAdd").onclick = () => { $("bcAddMenu").hidden = !$("bcAddMenu").hidden; };
  $("bcAddMenu").querySelectorAll("button").forEach(b => b.onclick = () => bcAddMsg(b.dataset.add));
  document.querySelectorAll('input[name="bcWhen"]').forEach(r => r.onchange = () => { $("bcAt").hidden = bcWhen() !== "later"; });
  $("bcTest").onclick = () => bcSend(true);
  $("bcSend").onclick = () => bcSend(false);
  bcAddMsg("text");
  await bcLoad();
}
const bcWhen = () => document.querySelector('input[name="bcWhen"]:checked').value;
async function bcLoad(){
  const r = await cmCall("GET", `/bc/${bcAcct()}?t=` + Date.now());
  if (!r.ok){ $("bcQuota").textContent = "讀取失敗：" + (r.errors || []).join("、"); $("bcQuota").className = "hint err"; bcLoaded = false; return; }
  bcData = r;
  const q = r.quota, f = r.followers;
  $("bcQuota").className = "hint";
  $("bcQuota").textContent = (q.limited ? `本月額度剩 ${q.left} 則（共 ${q.limit}）` : "本月額度：不限則數") + (f ? `・可收到群發的好友約 ${f.reach} 人` : "");
  bcRenderTarget(); bcRenderMsgs(); bcRenderLists();
}
function bcRenderTarget(){
  const d = bcData, o = d.options;
  const pick = (type, title, sub, extra) => {
    const r = el("input", { type:"radio", name:"bcTgtType", value:type }); r.checked = bcTarget.type === type;
    r.onchange = () => { bcTarget = { type }; bcRenderTarget(); };
    const row = el("label", { class:"bcpick" }, r, el("div", {}, el("b", { text:title }), el("small", { text:sub })));
    return [row, extra ? (extra.hidden = bcTarget.type !== type, extra) : null];
  };
  const chips = (items, isOn, toggle) => el("div", { class:"bcchips" }, ...items.map(([v, t]) => { const b = el("button", { type:"button", text:t, class:isOn(v) ? "on" : "" }); b.onclick = () => { toggle(v); bcRenderTarget(); }; return b; }));
  const sel = (val, opts, set) => { const s = el("select", {}, ...opts.map(([v, t]) => el("option", { value:v, text:t }))); s.value = val; s.onchange = () => { set(s.value); bcSum(); }; return s; };
  const F = bcFilter, ageOpt = [["", "不限"], ...o.ages.map(a => [String(a), a + " 歲"])], perOpt = [["", "不限"], ...Object.entries(o.periods)];
  const areas = Object.entries(o.areas), main4 = areas.slice(0, 4);
  const more = el("details", {}, el("summary", { class:"hint", text:"更多地區" }), chips(areas.slice(4), v => F.areas.includes(v), v => { F.areas = F.areas.includes(v) ? F.areas.filter(x => x !== v) : [...F.areas, v]; }));
  if (F.areas.some(a => !main4.some(([k]) => k === a))) more.open = true;
  const filterBox = el("div", { class:"bcsub" },
    el("h3", { text:"性別" }), chips([["", "不限"], ["female", "女性"], ["male", "男性"]], v => F.gender === v, v => { F.gender = v; }),
    el("h3", { text:"年齡範圍" }), el("div", { class:"bcsel" }, sel(F.ageFrom, ageOpt, v => F.ageFrom = v), el("span", { text:"到" }), sel(F.ageTo, ageOpt, v => F.ageTo = v), el("span", { class:"hint", text:"（不含）" })),
    el("h3", { text:"地區" }), chips(main4, v => F.areas.includes(v), v => { F.areas = F.areas.includes(v) ? F.areas.filter(x => x !== v) : [...F.areas, v]; }), more,
    el("h3", { text:"加好友多久" }), el("div", { class:"bcsel" }, el("span", { text:"超過" }), sel(F.periodFrom, perOpt, v => F.periodFrom = v), el("span", { text:"未滿" }), sel(F.periodTo, perOpt, v => F.periodTo = v)),
    el("p", { class:"hint", text:"性別、年齡、地區是 LINE 依使用者資料推估的（約 3 天前的資料），不是預約紀錄。符合的人要 100 人以上 LINE 才會送；額度不夠會整批不送，不會只送一半。" }));
  const tagBox = el("div", { class:"bcsub" }, ...d.tags.map(t => {
    const r = el("input", { type:"radio", name:"bcTag", value:t.kind }); r.checked = bcTag === t.kind; r.disabled = !t.count;
    r.onchange = () => { bcTag = t.kind; bcSum(); };
    return el("label", { class:"bcpick" }, r, el("div", {}, el("span", { text:t.label }), el("small", { text:t.error ? t.error : `${t.count} 人` })));
  }), el("p", { class:"hint", text:"「傳過訊息的客人」從 12/18 開始記錄，之後會越來越多。" }));
  const f = d.followers;
  laSet($("bcTgt"),
    ...pick("all", "所有好友", f ? `約 ${f.reach} 人（已扣掉封鎖的人）` : "所有沒封鎖的好友"),
    ...pick("filter", "依 LINE 資料篩選", "性別、年齡、地區、加好友多久", filterBox),
    ...pick("tag", "我們的名單", "最近傳過訊息的客人、抽獎活動名單", tagBox));
  bcSum();
}
function bcTargetBody(){
  if (bcTarget.type === "filter"){ const F = bcFilter; return { type:"filter", gender:F.gender ? [F.gender] : [], ageFrom:+F.ageFrom || 0, ageTo:+F.ageTo || 0, areas:F.areas, periodFrom:+F.periodFrom || 0, periodTo:+F.periodTo || 0 }; }
  if (bcTarget.type === "tag") return { type:"tag", kind:bcTag };
  return { type:"all" };
}
function bcSum(){
  let t = "所有好友";
  if (bcTarget.type === "tag"){ const g = bcData.tags.find(x => x.kind === bcTag); t = g ? `${g.label}（${g.count} 人）` : "請選名單"; }
  if (bcTarget.type === "filter"){
    const F = bcFilter, o = bcData.options, p = [];
    if (F.gender) p.push(F.gender === "female" ? "女性" : "男性");
    if (F.ageFrom || F.ageTo) p.push(F.ageFrom && F.ageTo ? `${F.ageFrom}～${F.ageTo - 1} 歲` : F.ageFrom ? `${F.ageFrom} 歲以上` : `未滿 ${F.ageTo} 歲`);
    if (F.areas.length) p.push(F.areas.map(a => o.areas[a]).join("、"));
    if (F.periodFrom || F.periodTo) p.push("加好友" + (F.periodFrom ? "超過" + o.periods[F.periodFrom] : "") + (F.periodTo ? "未滿" + o.periods[F.periodTo] : ""));
    t = p.length ? p.join("・") : "請選篩選條件";
  }
  $("bcTgtSum").textContent = t;
}
function bcAddMsg(type){
  if (bcMsgs.length >= 5){ alert("一次最多 5 則內容"); return; }
  bcMsgs.push(type === "text" ? { type, text:"" } : type === "image" ? { type, id:"", src:"" } : { type, id:"" });
  $("bcAddMenu").hidden = true;
  bcRenderMsgs();
}
async function bcPickImage(m, input, note){
  const file = input.files[0]; if (!file) return;
  note.className = "hint"; note.textContent = "處理中…";
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    let q = .9, data = c.toDataURL("image/jpeg", q);
    while (data.length * .75 > 950 * 1024 && q > .4){ q -= .1; data = c.toDataURL("image/jpeg", q); }
    const r = await cmCall("POST", "/bc/image", { data });
    if (!r.ok) throw new Error((r.errors || []).join("、"));
    m.id = r.id; m.src = data; bcRenderMsgs();
  } catch (e){ note.className = "hint err"; note.textContent = "圖片上傳失敗：" + e.message; }
}
function bcRenderMsgs(){
  const coupons = bcData ? bcData.coupons : [];
  laSet($("bcMsgs"), ...bcMsgs.map((m, i) => {
    const del = laBtn("刪除", "plain", () => { bcMsgs.splice(i, 1); bcRenderMsgs(); });
    const up = i ? laBtn("上移", "plain", () => { [bcMsgs[i - 1], bcMsgs[i]] = [bcMsgs[i], bcMsgs[i - 1]]; bcRenderMsgs(); }) : null;
    const hd = el("div", { class:"hd" }, el("span", { text:`第 ${i + 1} 則・${{ text:"文字", image:"圖片", coupon:"優惠券" }[m.type]}` }), el("span", {}, up, " ", del));
    if (m.type === "text"){
      const ta = el("textarea", { maxlength:"2000", placeholder:"輸入要傳給客人的訊息…（可以放網址）" }); ta.value = m.text;
      const cnt = el("span", { class:"hint", text:`${m.text.length}/2000` });
      ta.oninput = () => { m.text = ta.value; cnt.textContent = `${ta.value.length}/2000`; };
      const tpl = el("select", {}, el("option", { value:"", text:"套用範本…" }), ...Object.keys(BC_TPL).map(k => el("option", { value:k, text:k })));
      tpl.onchange = () => { if (!tpl.value) return; if (m.text && !confirm("用範本取代目前的文字？")) { tpl.value = ""; return; } m.text = BC_TPL[tpl.value].replaceAll("{月}", new Date().getMonth() + 1); bcRenderMsgs(); };
      return el("div", { class:"bcmsg" }, hd, ta, el("div", { class:"hd" }, tpl, cnt));
    }
    if (m.type === "image"){
      const note = el("span", { class:"hint", text:"JPG／PNG，會自動縮成適合 LINE 的大小" });
      const inp = el("input", { type:"file", accept:"image/jpeg,image/png" }); inp.onchange = () => bcPickImage(m, inp, note);
      return el("div", { class:"bcmsg" }, hd, m.src ? el("img", { src:m.src, alt:"群發圖片" }) : null, inp, note);
    }
    const s = el("select", {}, el("option", { value:"", text:coupons.length ? "選擇優惠券…" : "目前沒有進行中的優惠券" }), ...coupons.map(c => el("option", { value:c.id, text:c.title })));
    s.value = m.id; s.onchange = () => { m.id = s.value; };
    return el("div", { class:"bcmsg" }, hd, s, el("span", { class:"hint", text:"優惠券在「LINE 官方帳號 → 優惠券」建立。" }));
  }));
  $("bcAdd").hidden = bcMsgs.length >= 5;
}
function bcBody(){
  const messages = bcMsgs.map(m => m.type === "text" ? { type:"text", text:m.text } : { type:m.type, id:m.id });
  const body = { target:bcTargetBody(), messages, notify:$("bcNotify").checked };
  if (bcWhen() === "later"){
    if (!$("bcAt").value) throw new Error("請選擇發送時間");
    body.at = new Date($("bcAt").value).toISOString();
  }
  return body;
}
async function bcSend(test){
  const note = $("bcNote");
  let body;
  try { body = bcBody(); } catch (e){ note.className = "hint err"; note.textContent = e.message; return; }
  if (bcTarget.type === "tag" && !bcTag){ note.className = "hint err"; note.textContent = "請在「篩選客人 → 我們的名單」選一份名單"; return; }
  const btns = [$("bcTest"), $("bcSend")]; btns.forEach(b => b.disabled = true);
  note.className = "hint"; note.textContent = test ? "傳送中…" : "計算人數中…";
  try {
    if (test){
      const r = await cmCall("POST", `/bc/${bcAcct()}/send`, { ...body, test:true, at:undefined });
      if (!r.ok) throw new Error((r.errors || []).join("、"));
      note.className = "hint ok"; note.textContent = "已傳到你的 LINE，請打開看看效果（用掉 1 則額度）";
      return;
    }
    const d = await cmCall("POST", `/bc/${bcAcct()}/send`, { ...body, dry:true });
    if (!d.ok) throw new Error((d.errors || []).join("、"));
    const who = d.count == null ? "符合條件的好友（人數 LINE 送出後才會知道）" : `約 ${d.count} 人`;
    const when = body.at ? `\n發送時間：${bcFmt(body.at)}` : "\n發送時間：立即";
    const quota = d.quotaLeft == null ? "" : `\n本月額度剩 ${d.quotaLeft} 則`;
    if (!confirm(`確定要群發嗎？\n\n對象：${d.label}\n人數：${who}${quota}${when}\n內容：${d.summary}\n\n送出後就收不回來了。`)){ note.textContent = ""; return; }
    note.textContent = "發送中…";
    const r = await cmCall("POST", `/bc/${bcAcct()}/send`, body);
    if (!r.ok) throw new Error((r.errors || []).join("、"));
    note.className = "hint ok";
    note.textContent = r.scheduled ? `已排程，${bcFmt(r.sendAt)} 會自動發送` : r.status === "sending" ? "LINE 已收到，正在發送中（下面的紀錄會更新人數）" : "已送出 ✓";
    await bcLoad();
  } catch (e){ note.className = "hint err"; note.textContent = "沒有送出：" + e.message; }
  finally { btns.forEach(b => b.disabled = false); }
}
function bcRenderLists(){
  const d = bcData;
  laSet($("bcJobs"), d.jobs.length ? null : el("p", { class:"hint", text:"沒有排程中的群發。" }), ...d.jobs.map(j => el("div", { class:"bcitem" },
    el("div", { class:"top" }, el("b", { text:bcFmt(j.sendAt) + " 發送" }), laBtn("取消排程", "danger", async () => {
      if (!confirm("取消這筆排程？")) return;
      const r = await cmCall("DELETE", `/bc/${bcAcct()}/jobs/${j.id}`);
      if (!r.ok) alert((r.errors || []).join("、")); await bcLoad();
    })),
    el("span", { text:j.label }), el("span", { class:"sum", text:j.summary }))));
  const ST = { sent:["已送出", "done"], sending:["發送中", "ai"], failed:["失敗", "ft"] };
  laSet($("bcHist"), d.history.length ? null : el("p", { class:"hint", text:"還沒有發送紀錄。" }), ...d.history.map(h => {
    const [t, cls] = ST[h.status] || [h.status, ""];
    return el("div", { class:"bcitem" },
      el("div", { class:"top" }, el("b", { text:bcFmt(h.at) }), el("span", { class:"pill " + cls, text:t + (h.count != null ? `・${h.count} 人` : "") })),
      el("span", { text:h.label + (h.notify === false ? "（靜音）" : "") + (h.by ? `・${h.by}` : "") }),
      el("span", { class:"sum", text:h.summary }), h.error ? el("span", { class:"hint err", text:h.error }) : null);
  }));
}

/* ---------- 問題整理（客人問題＋補充問答） ---------- */
let qaLoaded = false, qaData = null, qaFilter = "todo";
const qaAcct = () => $("qaAcct").value;
const qaTime = t => new Date(t).toLocaleString("zh-TW", { month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit" });
async function qaInit(){
  qaLoaded = true;
  $("qaAcct").onchange = qaLoad;
  $("qaFilter").querySelectorAll("button").forEach(b => b.onclick = () => { qaFilter = b.dataset.f; $("qaFilter").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); qaRender(); });
  await qaLoad();
}
async function qaLoad(){
  const r = await cmCall("GET", `/lineai/${qaAcct()}/questions?t=` + Date.now());
  if (!r.ok){ laSet($("qaList"), el("p", { class:"hint err", text:"讀取失敗：" + (r.errors || []).join("、") })); qaLoaded = false; return; }
  qaData = r; qaRender();
}
function qaRender(){
  if (!qaData) return;
  const all = qaData.questions || [];
  const pick = { todo: q => !q.answer && !q.ignored, done: q => !!q.answer, ignored: q => q.ignored && !q.answer, all: () => true }[qaFilter];
  const list = all.filter(pick).sort((a, b) => qaFilter === "todo" ? (b.n - a.n) || (b.last - a.last) : b.last - a.last);
  const counts = { todo: all.filter(q => !q.answer && !q.ignored).length, done: all.filter(q => q.answer).length };
  $("qaFilter").querySelector('[data-f="todo"]').textContent = `還沒整理（${counts.todo}）`;
  $("qaFilter").querySelector('[data-f="done"]').textContent = `已寫回答（${counts.done}）`;
  laSet($("qaList"), list.length ? null : el("p", { class:"hint", text:{ todo:"目前沒有要整理的問題 👍", done:"還沒有寫過回答。", ignored:"沒有忽略的問題。", all:"還沒有收集到問題。客人在 LINE 問問題後會出現在這裡。" }[qaFilter] }), ...list.slice(0, 100).map(qaCard));
  qaRenderKb();
}
function qaCard(q){
  const ta = el("textarea", { placeholder:"寫下你會怎麼回答這個問題…", maxlength:"1500" }); ta.value = q.answer ? q.answer.a : "";
  const note = el("span", { class:"hint" });
  const save = laBtn(q.answer ? "更新回答" : "儲存回答", "primary", async () => {
    if (!ta.value.trim()){ note.className = "hint err"; note.textContent = "請先寫回答"; return; }
    save.disabled = true; note.className = "hint"; note.textContent = "儲存中…";
    const r = await cmCall("PUT", `/lineai/${qaAcct()}/questions/answer`, { key:q.key, a:ta.value.trim() });
    save.disabled = false;
    if (!r.ok){ note.className = "hint err"; note.textContent = "儲存失敗：" + (r.errors || []).join("、"); return; }
    qaData = r; qaRender();
  });
  const ign = laBtn(q.ignored ? "取消忽略" : "忽略", "plain", async () => {
    const r = await cmCall("POST", `/lineai/${qaAcct()}/questions/ignore`, { key:q.key, ignored:!q.ignored });
    if (r.ok){ qaData = r; qaRender(); }
  });
  return el("div", { class:"qacard" },
    el("div", { class:"qq", text:q.q }),
    el("div", { class:"qm" },
      el("span", { text:`${q.n} 次・${q.people} 人・最後 ${qaTime(q.last)}` }),
      q.answer ? el("span", { class:"pill done", text:"已寫回答" }) : null,
      q.topic ? el("span", { class:"pill ft", text:"MyFreeTime 處理：" + q.topic }) : el("span", { class:"pill ai", text:q.ai ? "AI 有回覆" : "AI 沒回覆" }),
      q.faq ? el("span", { text:"相關常見問題：" + q.faq }) : null),
    ta, el("div", { class:"acts" }, save, ign, note));
}
function qaRenderKb(){
  const kb = (qaData && qaData.kb) || [];
  const form = (it) => {
    const q = el("input", { placeholder:"問題，例如：可以帶小孩嗎？", maxlength:"300" }); q.value = it ? it.q : "";
    const a = el("textarea", { placeholder:"你的標準回答", maxlength:"1500" }); a.value = it ? it.a : "";
    const note = el("span", { class:"hint" });
    const save = laBtn(it ? "儲存修改" : "新增", "primary", async () => {
      save.disabled = true; note.className = "hint"; note.textContent = "儲存中…";
      const r = await cmCall("PUT", `/lineai/kb/${it ? it.id : "new"}`, { q:q.value.trim(), a:a.value.trim() });
      save.disabled = false;
      if (!r.ok){ note.className = "hint err"; note.textContent = "儲存失敗：" + (r.errors || []).join("、"); return; }
      await qaLoad();
    });
    const del = it ? laBtn("刪除", "danger", async () => {
      if (!confirm(`刪除這筆回答？\n\n${it.q}\n\n刪除後 AI 就不會再照這個說法回答。`)) return;
      const r = await cmCall("DELETE", `/lineai/kb/${it.id}`);
      if (!r.ok){ note.className = "hint err"; note.textContent = "刪除失敗：" + (r.errors || []).join("、"); return; }
      await qaLoad();
    }) : null;
    return el("div", { class:"qacard" }, q, a, el("div", { class:"acts" }, save, del, note,
      it ? el("span", { class:"hint", text:`${it.by || ""} ${qaTime(it.at)}` }) : null));
  };
  laSet($("qaKb"), ...kb.map(form), el("p", { class:"hint", style:"margin:14px 0 6px", text:"新增一筆" }), form(null));
}

/* ---------- 主畫面 App ---------- */
const isApp = () => navigator.standalone === true || matchMedia("(display-mode:standalone)").matches;
if (isApp()){
  // 只在主畫面 App 生效（樣式見 admin.html 的 html.app）；一般瀏覽器仍可放大
  document.documentElement.classList.add("app");
  document.querySelector('meta[name="viewport"]').content = "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover";
  for (const t of ["gesturestart", "gesturechange"]) document.addEventListener(t, e => e.preventDefault(), { passive:false });
  document.addEventListener("touchstart", () => {}, { passive:true });      // iPhone 要有這個，:active 的按下效果才會出現
}
// 主畫面 App 裡「下載」不可靠：改開系統的分享選單（可存到照片或檔案）。回傳 false 表示要照原本方式下載
async function appShare(blob, name){
  if (!isApp() || !navigator.canShare) return false;
  const files = [new File([blob], name, { type:blob.type.split(";")[0] })];
  if (!navigator.canShare({ files })) return false;
  try{ await navigator.share({ files }); return true; }
  catch(e){ return e.name === "AbortError"; }               // 使用者自己取消，不要再跳下載
}
$("slDown").addEventListener("click", e => {
  const a = $("slDown");
  if (!isApp() || !navigator.canShare || !a.href.startsWith("data:")) return;
  e.preventDefault();
  const bin = atob(a.href.split(",")[1]);                    // 不用 fetch(data:)，CSP 會擋
  appShare(new Blob([Uint8Array.from(bin, c => c.charCodeAt(0))], { type:"image/png" }), a.download)
    .then(ok => { if (!ok) alert("無法開啟分享選單，請長按圖片儲存。"); });
});
// 重新整理：先略過快取抓最新的頁面再重開，才不會停在舊版
$("appReload").addEventListener("click", async () => {
  if ((dirty || rmDirty) && !confirm("有尚未儲存的修改，重新整理後會不見。\n\n確定要重新整理嗎？")) return;
  $("appReload").disabled = true;
  try{ await fetch(location.pathname + location.search, { cache:"reload", signal:AbortSignal.timeout(8000) }); }catch{}
  dirty = rmDirty = false;
  location.reload();
});
// 切回 App 時看看有沒有新版（只提示，不自動重開，以免打斷正在做的事）
let verAt = Date.now();
document.addEventListener("visibilitychange", async () => {
  // 登入每小時過期：切回來時若已過期、也沒有打到一半的內容，就直接換新的登入，並回到原本的分頁
  if (!DEV && document.visibilityState === "visible" && me && me.ok && !typed && !dirty && !rmDirty && tokenExpired()
      && autoRelogin(location.href.split("#")[0])) return;
  if (document.visibilityState !== "visible" || Date.now() - verAt < 5 * 60e3) return;
  verAt = Date.now();
  try{
    const ver = s => (s.match(/admin\.js\?v=([0-9a-f]+)/) || [])[1];
    const now = ver(document.querySelector('script[src*="admin.js"]').src);
    const live = ver(await (await fetch(location.pathname, { cache:"no-store" })).text());
    if (now && live && now !== live){ $("appReload").classList.add("new"); $("appReloadT").hidden = false; }
  }catch{}
});

/* ---------- 載入 ---------- */
function gate(title, text, { code, btn, onClick } = {}){
  $("gate").hidden = false; $("app").hidden = true; $("bar").hidden = true; $("rmBar").hidden = true; $("tabs").hidden = true; $("menuBtn").hidden = true; $("bnav").hidden = true;
  $("crumb").textContent = "淇肌淨膚"; $("pageTitle").textContent = "LINE 管理中心"; $("headHint").textContent = "";
  $("gateTitle").textContent = title; $("gateText").textContent = text;
  $("gateCode").hidden = !code; $("gateCode").textContent = code || "";
  $("gateBtn").hidden = !btn; $("gateBtn").textContent = btn || "";
  $("gateBtn").onclick = onClick || null;
  $("gateApp").hidden = true;
}
/* 主畫面 App 登入：LINE 登入完會回到 Chrome／Safari，登入存不進 App，所以改用一次性代碼 */
function appGate(ended){
  gate(ended ? "請重新登入" : "登入主畫面 App", "只要做一次，之後打開就會直接進來。", { btn:"改用 LINE 登入", onClick: relogin });
  $("gaOpen").href = "googlechromes://" + location.host + location.pathname + "#applogin";
  $("gateApp").hidden = false;
}
$("gaGo").onclick = async () => {
  const code = $("gaCode").value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length !== 8){ $("gaMsg").textContent = "代碼是 8 個英文或數字"; return; }
  $("gaGo").disabled = true; $("gaMsg").textContent = "";
  let r;
  try{
    const res = await fetch(API + "/session/claim", { method:"POST", headers:{ "Content-Type":"application/json" }, body:JSON.stringify({ code }) });
    r = await res.json();
  }catch{ r = { errors:["連線失敗，請確認網路後再試"] }; }
  if (!r.ok){ $("gaGo").disabled = false; $("gaMsg").textContent = (r.errors || ["登入失敗"]).join("、"); return; }
  setSess(r.session);
  location.reload();
};
$("gaCode").addEventListener("keydown", e => { if (e.key === "Enter") $("gaGo").click(); });
async function showAppCode(){
  $("codeBox").hidden = false; $("cbCode").textContent = "……"; $("cbMsg").textContent = "產生中…"; $("cbCopy").disabled = true; $("cbCopy").textContent = "複製代碼";
  const r = await cmCall("POST", "/session/code");
  if (!r.ok){ $("cbMsg").textContent = "產生失敗：" + (r.errors || []).join("、"); return; }
  $("cbCode").textContent = r.code.slice(0, 4) + " " + r.code.slice(4);
  $("cbMsg").textContent = `${r.minutes} 分鐘內有效，只能用一次`;
  $("cbCopy").disabled = false;
  $("cbCopy").onclick = () => navigator.clipboard.writeText(r.code).then(() => $("cbCopy").textContent = "已複製 ✓", () => $("cbMsg").textContent = "無法自動複製，請長按代碼複製");
}
$("cbClose").onclick = () => { $("codeBox").hidden = true; $("cbCode").textContent = "……"; };
$("mAppCode").onclick = showAppCode;
// Chrome 已經開著管理中心時，只會換網址後面的 #，不會重新載入
window.addEventListener("hashchange", () => {
  if (location.hash !== "#applogin" || !me || !me.isStaff) return;
  history.replaceState(null, "", location.pathname + location.search);
  showAppCode();
});

async function boot(){
  let ended = false;
  if (sess){
    try{ me = await api("GET", "/whoami"); }
    catch{ gate("連線失敗", "無法連到設定伺服器，請確認網路後再試。", { btn:"再試一次", onClick: () => location.reload() }); return; }
    if (me.httpStatus === 401){ setSess(""); me = null; ended = true; }     // 失效了，往下走 LINE 登入
  }
  if (!DEV && !sess){
    if (!ADMIN_LIFF_ID){ gate("尚未設定", "admin.html 裡的 ADMIN_LIFF_ID 還是空的。"); return; }
    try{ await liff.init({ liffId: ADMIN_LIFF_ID }); }
    catch(e){ gate("LINE 初始化失敗", String(e.message || e)); return; }
    // 被「登出所有裝置」或太久沒用：不能拿還沒過期的 LINE 登入自動進來，要本人再按一次
    if (ended && !liff.isInClient() && liff.isLoggedIn()) liff.logout();
    if (isApp() && liff.isLoggedIn() && tokenExpired()) liff.logout();   // App 裡不自動跳去 LINE，會回不來
    if (isApp() && !liff.isLoggedIn()){ appGate(ended); return; }
    if (!liff.isLoggedIn()){ gate(ended ? "已登出" : "請先登入", ended ? "這台裝置的保持登入已結束，請重新用 LINE 登入。" : "使用 LINE 帳號登入後才能編輯設定。", { btn:"用 LINE 登入", onClick: relogin }); return; }
    if (tokenExpired() && autoRelogin(location.href.split("#")[0])) return;
  }

  try{ if (!sess) me = await api("GET", "/whoami"); }
  catch{ gate("連線失敗", "無法連到設定伺服器，請稍後重新整理。"); return; }
  if (me.httpStatus === 401){
    if (!DEV && autoRelogin(location.href.split("#")[0])) return;
    gate("登入已過期", "請重新登入。", { btn:"重新登入", onClick: relogin }); return;
  }
  if (!me.ok){ gate("發生錯誤", (me.errors || []).join("、")); return; }
  if (!me.isStaff){
    gate("沒有使用權限", `${me.name || "這個 LINE 帳號"} 還不在管理員或門市人員名單內。請按「複製 ID」把下面這組 ID 傳給管理員，由管理員在「人員名單」加入：`, {
      code: me.userId, btn: "複製 ID",
      onClick: () => navigator.clipboard.writeText(me.userId).then(() => $("gateBtn").textContent = "已複製 ✓"),
    });
    return;
  }

  await keepLogin();
  $("gate").hidden = true; $("app").hidden = false;
  const nm = me.name || me.userId;
  $("who").innerHTML = `<span class="av">${esc([...nm][0] || "?")}</span><span class="nm"><b>${esc(nm)}</b><small>${me.isOwner ? "擁有者" : me.isAdmin ? "管理員" : "門市人員"}${DEV ? "・本機測試" : ""}${window.QIJI_CSP ? "・🛡️ 安全模式" : ""}</small></span>` + (DEV ? "" : `<a id="logout" role="button">登出</a>`);
  $("menuBtn").hidden = false; $("menuBtn").dataset.av = [...nm][0] || "?";
  if (!DEV) $("logout").onclick = () => { if (!(dirty || rmDirty) || confirm("有尚未儲存的修改，登出後會不見。\n\n確定要登出嗎？")) logout(); };

  let backTab = sessionStorage.getItem(TAB_KEY); sessionStorage.removeItem(TAB_KEY);
  if (location.hash === "#applogin" || backTab === "applogin"){       // 從主畫面 App 過來拿代碼
    backTab = null; history.replaceState(null, "", location.pathname + location.search);
    showAppCode();
  }

  if (!me.isAdmin){ showTab("redeem"); openScanned(); return; }   // 門市人員只能核對兌換碼
  $("tabs").hidden = false; $("menuBtn").hidden = false;
  buildHome(); $("bnav").hidden = false; document.body.classList.add("bn");

  try{
    const r = await api("GET", "/plans?t=" + Date.now());
    if (!r.ok) throw new Error((r.errors || []).join("、") || "讀取設定失敗");
    plansData = r.plans;
  }catch(e){
    gate("讀取設定失敗", e.message + "。為避免覆蓋現有設定，請重新整理後再試。", { btn:"重新整理", onClick: () => location.reload() });
    return;
  }

  let draft = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || "null");
  if (draft && !("config" in draft)) draft = { planId: plansData.activeId || null, config: draft };   // 舊格式
  curPlanId = (draft && plansData.plans.some(p => p.id === draft.planId) && draft.planId) || plansData.activeId || null;

  if (curPlanId) loadPlanIntoForm(curPlan());
  else {
    // 還沒有任何方案：用備用設定檔當起點，儲存時會建立第一個方案
    const fb = await fetch("shake-config.json?t=" + Date.now(), { cache:"no-store" }).then(r => r.ok ? r.json() : null).catch(() => null);
    loadPlanIntoForm({ config: fb || DEFAULT_CONFIG });
  }
  if (draft){
    fillSettings({ ...DEFAULT_CONFIG.settings, ...(draft.config.settings || {}) });
    prizes = (draft.config.prizes || []).map(p => ({ enabled:true, ...p }));
    renderPrizes();
    dirty = true; setStatus("已還原上次未儲存的修改，記得按儲存", "dirty");
  }

  showTab(location.hash.slice(1) || backTab || (matchMedia("(max-width:1023px)").matches ? "home" : "settings"));
  openScanned();
}
/* 下拉選單放大成兩行的格子：「名稱｜期間」上下分開顯示，長名稱不會被切掉。
 * 原本的 <select> 還在（透明蓋在上面），點了一樣跳出系統選單，程式照舊讀寫它的 value。 */
function bigSelect(sel){
  const box = el("div", { class:"bigsel" }), t = el("b"), sub = el("small");
  sel.replaceWith(box);
  box.append(el("div", { class:"bs-txt" }, t, sub), sel);
  const sync = () => {
    const o = sel.options[sel.selectedIndex], s = o ? o.text : "", i = s.indexOf("｜");
    t.textContent = i < 0 ? s : s.slice(0, i);
    sub.textContent = i < 0 ? "" : s.slice(i + 1); sub.hidden = i < 0;
  };
  for (const k of ["value", "selectedIndex"]){
    const d = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, k);
    Object.defineProperty(sel, k, { configurable:true, get(){ return d.get.call(this); }, set(v){ d.set.call(this, v); sync(); } });
  }
  sel.addEventListener("change", sync);
  new MutationObserver(sync).observe(sel, { childList:true, subtree:true, characterData:true, attributes:true });
  sync();
}
["campaignSel", "cmCamp", "planSel", "cmAcct", "osAcct", "rmAcct"].forEach(id => $(id) && bigSelect($(id)));

/* 頁內分類標籤：一次只顯示一組設定，頁面短很多。記住上次看的分類。 */
const subShow = {};
function subTabs(navId){
  const nav = $(navId), scope = nav.closest("[id^=tab-]"), key = "qiji-admin-sub-" + navId;
  const show = name => {
    const btn = nav.querySelector(`button[data-sub="${name}"]:not([hidden])`) || nav.querySelector("button:not([hidden])");
    name = btn.dataset.sub; show.cur = name;
    nav.querySelectorAll("button").forEach(b => b.classList.toggle("on", b === btn));
    scope.querySelectorAll("section[data-sub]").forEach(sec => sec.classList.toggle("subhide", sec.dataset.sub !== name));
    try{ localStorage.setItem(key, name); }catch{}
  };
  nav.addEventListener("click", e => {
    const b = e.target.closest("button[data-sub]"); if (!b) return;
    show(b.dataset.sub);
    b.scrollIntoView({ block:"nearest", inline:"center" });
    const top = nav.getBoundingClientRect().top + scrollY - (parseFloat(getComputedStyle(nav).top) || 0);
    if (scrollY > top) scrollTo({ top });
  });
  let last = null; try{ last = localStorage.getItem(key); }catch{}
  show(last || nav.querySelector("button").dataset.sub);
  subShow[navId] = show;
}
subTabs("setSub"); subTabs("rmSub");
const topH = () => document.documentElement.style.setProperty("--toph", document.querySelector("header.top").offsetHeight + "px");
addEventListener("resize", topH); topH();


/* 手機把資料表排成卡片時，每格要知道自己的欄位名稱（從表頭抄過來） */
function labelTables(){
  document.querySelectorAll("table.data").forEach(t => {
    const hs = [...t.querySelectorAll("thead th")].map(th => th.textContent.trim());
    if (!hs.length) return;
    t.classList.toggle("tiles", t.querySelectorAll("thead th.num").length >= 3);
    t.querySelectorAll("tbody tr").forEach(tr => {
      let i = 0;
      for (const td of tr.children){ if (!td.hasAttribute("data-label")) td.dataset.label = hs[i] || ""; i += +td.colSpan || 1; }
    });
  });
}
let labelQ = 0;
new MutationObserver(() => { if (!labelQ) labelQ = requestAnimationFrame(() => { labelQ = 0; labelTables(); }); }).observe($("app"), { childList:true, subtree:true });

boot();

/* ---------- CSP：把被擋下的項目顯示在畫面下方（frame-guard.js 記錄） ---------- */
window.QIJI_CSP_SHOW = function(){
  const list = window.QIJI_CSP_BLOCKED || [];
  if (!list.length) return;
  let box = document.getElementById("cspBlocked");
  if (!box){
    box = document.createElement("div");
    box.id = "cspBlocked";
    box.style.cssText = "position:fixed;left:10px;right:10px;bottom:calc(84px + env(safe-area-inset-bottom));z-index:50;background:#fdecea;color:#b3261e;border:1px solid rgba(179,38,30,.35);border-radius:12px;padding:10px 14px;font-size:12px;line-height:1.5;max-height:40vh;overflow:auto;box-shadow:0 4px 18px rgba(0,0,0,.12)";
    document.body.appendChild(box);
  }
  box.textContent = "";
  const t = document.createElement("b");
  t.textContent = `🛡️ 安全模式擋下 ${list.length} 項，有功能不能用的話請截圖回報`;
  box.appendChild(t);
  for (const x of list){ const d = document.createElement("div"); d.textContent = x; box.appendChild(d); }
};
window.QIJI_CSP_SHOW();
