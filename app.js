import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut,
  updatePassword, reauthenticateWithCredential, EmailAuthProvider
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, collection, doc, onSnapshot, getDoc, setDoc, addDoc, deleteDoc,
  writeBatch, serverTimestamp, query, orderBy, limit
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import { firebaseConfig, DOMAIN, PEOPLE, SPRINTS, PHASES } from "./config.js";
import { checksFor, LEVELS, STATUS, GUIDE } from "./content.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const root = document.getElementById("app");

/* ---------------- الحالة العامة ---------------- */
const S = {
  user: null, me: null, person: null, role: null,
  states: new Map(), comments: [], logs: [],
  loaded: { state: false, comments: false, logs: false },
  dataError: null,
  view: "home", openId: null,
  filters: { owner: "", level: "", status: "", sprint: "", q: "" },
  drafts: {}, unsubs: [], busy: false
};
let TASKS = [];             // تُحمَّل من Firestore بعد الدخول فقط (meta/tasks)
let TASK_BY_ID = new Map();
let TASKS_META = null;
function setTasks(list, meta) { TASKS = Array.isArray(list) ? list : []; TASK_BY_ID = new Map(TASKS.map(t => [t.id, t])); TASKS_META = meta || null; }
const OWNERS = ["khalil", "hamdi", "hisham"];

/* ---------------- أدوات مساعدة ---------------- */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const keyOfEmail = (email) => Object.keys(PEOPLE).find(k => PEOPLE[k].email === String(email || "").toLowerCase()) || null;
const nameOf = (email) => { const k = keyOfEmail(email); return k ? PEOPLE[k].name : (email || "—"); };
const toDate = (ts) => ts?.toDate ? ts.toDate() : (ts instanceof Date ? ts : null);
const dtf = new Intl.DateTimeFormat("ar-u-nu-latn", { day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit" });
const rtf = new Intl.RelativeTimeFormat("ar-u-nu-latn", { numeric: "auto" });
function ago(ts) {
  const d = toDate(ts); if (!d) return "الآن";
  const s = (d.getTime() - Date.now()) / 1000;
  const a = Math.abs(s);
  if (a < 60) return "الآن";
  if (a < 3600) return rtf.format(Math.round(s / 60), "minute");
  if (a < 86400) return rtf.format(Math.round(s / 3600), "hour");
  if (a < 86400 * 30) return rtf.format(Math.round(s / 86400), "day");
  return dtf.format(d);
}
const fullDate = (ts) => { const d = toDate(ts); return d ? dtf.format(d) : ""; };
const day = (iso) => new Date(iso + "T00:00:00");

function stateOf(id) {
  const s = S.states.get(id) || {};
  return { ...s, status: s.status || "todo", checks: s.checks || {} };
}
function checkProgress(task, st = stateOf(task.id)) {
  const list = checksFor(task);
  const done = list.filter(c => st.checks[c.key] === "done" || (!c.required && st.checks[c.key] === "na")).length;
  return { done, total: list.length, complete: done === list.length };
}
function currentPeriod(now = new Date()) {
  for (const sp of SPRINTS) if (now >= day(sp.from) && now <= new Date(day(sp.to).getTime() + 86399999)) return { kind: "sprint", sp };
  for (const ph of PHASES) if (now >= day(ph.from) && now <= new Date(day(ph.to).getTime() + 86399999)) return { kind: "phase", ph };
  if (now < day(SPRINTS[0].from)) return { kind: "before", days: Math.ceil((day(SPRINTS[0].from) - now) / 86400000) };
  return { kind: "after" };
}
function isOverdue(task, st = stateOf(task.id)) {
  if (st.status === "approved" || task.sprint == null || task.level === "rec") return false;
  if (!/^(الدورة \d|آخر يوم في الدورة \d)$/.test(task.when)) return false;
  const sp = SPRINTS[task.sprint];
  return new Date() > new Date(day(sp.to).getTime() + 86399999);
}
const canEditTask = (task) => S.role === "approver" || (S.role === "member" && task.owner === S.me);
const isApprover = () => S.role === "approver";

function toast(msg, kind = "") {
  const el = document.createElement("div");
  el.className = "toast " + kind; el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.classList.add("show"), 10);
  setTimeout(() => { el.classList.remove("show"); setTimeout(() => el.remove(), 300); }, 3200);
}
function authError(e) {
  const c = e?.code || "";
  if (c.includes("invalid-credential") || c.includes("wrong-password") || c.includes("user-not-found") || c.includes("invalid-email")) return "البريد أو كلمة المرور غير صحيحة.";
  if (c.includes("too-many-requests")) return "محاولات كثيرة. انتظر قليلًا ثم حاول مرة أخرى.";
  if (c.includes("network")) return "تعذّر الاتصال بالإنترنت.";
  if (c.includes("weak-password")) return "كلمة المرور ضعيفة. استخدم 8 أحرف على الأقل.";
  if (c.includes("requires-recent-login")) return "انتهت صلاحية الجلسة. اخرج وادخل مرة أخرى ثم أعد المحاولة.";
  if (c.includes("user-disabled")) return "هذا الحساب موقوف.";
  if (c.includes("operation-not-allowed") || c.includes("configuration-not-found")) return "الدخول بالبريد وكلمة المرور غير مفعّل في Firebase (Authentication ← Sign-in method ← Email/Password).";
  if (c.includes("api-key") || c.includes("app-not-authorized") || c.includes("unauthorized-domain")) return "إعدادات Firebase في الموقع لا تطابق المشروع، أو النطاق غير مضاف في Authorized domains.";
  if (c.includes("missing-password")) return "اكتب كلمة المرور.";
  if (c.includes("permission-denied")) return "ليست لديك صلاحية لهذه العملية.";
  return "حدث خطأ غير متوقع: " + (c || e?.message || "");
}

/* ---------------- الدخول ---------------- */
function renderLogin(msg = "") {
  document.title = "تسجيل الدخول | مهام IOMSTO";
  root.innerHTML = `
  <div class="auth-wrap">
    <form class="auth-card" id="loginForm" autocomplete="on">
      <div class="brand-mark">IOMSTO</div>
      <h1>متابعة مهام الفريق</h1>
      <p class="muted">نظام إدارة العمليات الداخلية للمؤسسات التقنية</p>
      <label>البريد الإلكتروني
        <input name="email" type="text" dir="ltr" inputmode="email" autocomplete="username" placeholder="name@${DOMAIN}" required>
      </label>
      <label>كلمة المرور
        <div class="pw"><input name="password" type="password" dir="ltr" autocomplete="current-password" required>
        <button type="button" class="pw-eye" data-act="eye" aria-label="إظهار كلمة المرور">إظهار</button></div>
      </label>
      <div class="form-msg">${esc(msg)}</div>
      <button class="btn primary wide" type="submit">دخول</button>
      <p class="hint">إذا نسيت كلمة المرور فاطلب من خليل إعادة تعيينها.</p>
    </form>
  </div>`;
  const f = document.getElementById("loginForm");
  f.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    let email = f.email.value.trim().toLowerCase();
    if (email && !email.includes("@")) email += "@" + DOMAIN;
    const btn = f.querySelector("button[type=submit]");
    btn.disabled = true; btn.textContent = "جارٍ الدخول…";
    const pw = f.password.value;
    try {
      try { await signInWithEmailAndPassword(auth, email, pw); }
      catch (e1) {
        // كلمة مرور منسوخة من رسالة قد تحمل مسافة في أولها أو آخرها
        if (pw !== pw.trim() && String(e1?.code).includes("invalid-credential")) await signInWithEmailAndPassword(auth, email, pw.trim());
        else throw e1;
      }
    }
    catch (e) { f.querySelector(".form-msg").textContent = authError(e); btn.disabled = false; btn.textContent = "دخول"; }
  });
}

/* ---------------- تغيير كلمة المرور ---------------- */
function renderChangePassword(forced) {
  document.title = "تغيير كلمة المرور | مهام IOMSTO";
  root.innerHTML = `
  <div class="auth-wrap">
    <form class="auth-card" id="pwForm">
      <div class="brand-mark">IOMSTO</div>
      <h1>${forced ? "غيّر كلمة المرور المؤقتة" : "تغيير كلمة المرور"}</h1>
      <p class="muted">${forced
        ? `مرحبًا ${esc(S.person.name)}. هذه أول مرة تدخل فيها، فاختر كلمة مرور خاصة بك قبل المتابعة. بريدك يبقى كما هو: <span dir="ltr">${esc(S.person.email)}</span>`
        : "اختر كلمة مرور جديدة. بريدك يبقى كما هو."}</p>
      <label>كلمة المرور الحالية${forced ? " (المؤقتة)" : ""}
        <div class="pw"><input name="cur" type="password" dir="ltr" autocomplete="current-password" required><button type="button" class="pw-eye" data-act="eye" aria-label="إظهار كلمة المرور">إظهار</button></div></label>
      <label>كلمة المرور الجديدة
        <div class="pw"><input name="nw" type="password" dir="ltr" autocomplete="new-password" minlength="8" required><button type="button" class="pw-eye" data-act="eye" aria-label="إظهار كلمة المرور">إظهار</button></div></label>
      <label>تأكيد كلمة المرور الجديدة
        <div class="pw"><input name="nw2" type="password" dir="ltr" autocomplete="new-password" minlength="8" required><button type="button" class="pw-eye" data-act="eye" aria-label="إظهار كلمة المرور">إظهار</button></div></label>
      <p class="hint">8 أحرف على الأقل، ويُفضَّل أن تجمع بين حروف وأرقام.</p>
      <div class="form-msg"></div>
      <button class="btn primary wide" type="submit">حفظ كلمة المرور</button>
      ${forced ? `<button class="btn ghost wide" type="button" data-act="logout">خروج</button>`
               : `<button class="btn ghost wide" type="button" data-act="cancel-pw">إلغاء</button>`}
    </form>
  </div>`;
  const f = document.getElementById("pwForm");
  f.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const m = f.querySelector(".form-msg");
    const cur = f.cur.value, nw = f.nw.value, nw2 = f.nw2.value;
    if (nw.length < 8) return m.textContent = "كلمة المرور الجديدة قصيرة، استخدم 8 أحرف على الأقل.";
    if (nw !== nw2) return m.textContent = "كلمتا المرور الجديدتان غير متطابقتين.";
    if (nw === cur) return m.textContent = "اختر كلمة مرور مختلفة عن الحالية.";
    const btn = f.querySelector("button[type=submit]"); btn.disabled = true; btn.textContent = "جارٍ الحفظ…";
    try {
      await reauthenticateWithCredential(S.user, EmailAuthProvider.credential(S.user.email, cur));
      await updatePassword(S.user, nw);
      await setDoc(doc(db, "users", S.user.uid), { email: S.user.email, pwChanged: true, at: serverTimestamp() });
      toast("تم تغيير كلمة المرور بنجاح", "ok");
      root.innerHTML = "";
      if (forced) startApp(); else render();
    } catch (e) {
      m.textContent = (e?.code || "").includes("invalid-credential") || (e?.code || "").includes("wrong-password")
        ? "كلمة المرور الحالية غير صحيحة." : authError(e);
      btn.disabled = false; btn.textContent = "حفظ كلمة المرور";
    }
  });
}

/* ---------------- تشغيل التطبيق ---------------- */
onAuthStateChanged(auth, async (u) => {
  stopListeners();
  S.user = u;
  if (!u) { S.me = S.person = S.role = null; return renderLogin(); }
  const k = keyOfEmail(u.email);
  if (!k) { await signOut(auth); return renderLogin("هذا الحساب ليس ضمن حسابات الفريق."); }
  S.me = k; S.person = PEOPLE[k]; S.role = PEOPLE[k].role;
  root.innerHTML = `<div class="loading">جارٍ التحميل…</div>`;
  try {
    const snap = await getDoc(doc(db, "users", u.uid));
    if (!snap.exists() || !snap.data().pwChanged) return renderChangePassword(true);
  } catch (e) {
    root.innerHTML = `<div class="auth-wrap"><div class="auth-card"><h1>تعذّر الوصول إلى البيانات</h1>
      <p class="muted">${esc(authError(e))}</p><p class="hint">إذا ظهرت هذه الرسالة لأول مرة فتأكد أن قواعد الأمان (firestore.rules) منشورة في Firebase.</p>
      <button class="btn ghost wide" data-act="logout">خروج</button></div></div>`;
    return;
  }
  startApp();
});

function stopListeners() { S.unsubs.forEach(f => f()); S.unsubs = []; S.states.clear(); S.comments = []; S.logs = []; S.loaded = { state: false, comments: false, logs: false, tasks: false }; setTasks([]); }

function startApp() {
  stopListeners();
  readHash();
  // كل مستخدم يبدأ بفلاتره ومسوداته، حتى لو دخل بعد شخص آخر على الجهاز نفسه
  S.filters = { owner: S.role === "member" ? S.me : "", level: "", status: "", sprint: "", q: "" };
  S.drafts = {}; S.dataError = null; S.reply = null;
  const onErr = (e) => { S.dataError = authError(e); render(); };
  S.unsubs.push(onSnapshot(doc(db, "meta", "tasks"), (snap) => {
    const d = snap.exists() ? snap.data() : null;
    setTasks(d?.tasks, d ? { version: d.version, by: d.importedBy, at: d.at } : null);
    S.loaded.tasks = true; readHash(); render();
  }, onErr));
  S.unsubs.push(onSnapshot(collection(db, "state"), (qs) => {
    S.states = new Map(qs.docs.map(d => [d.id, d.data()])); S.loaded.state = true; render();
  }, onErr));
  S.unsubs.push(onSnapshot(query(collection(db, "comments"), orderBy("at", "asc")), (qs) => {
    S.comments = qs.docs.map(d => ({ id: d.id, ...d.data() })); S.loaded.comments = true; render();
  }, onErr));
  S.unsubs.push(onSnapshot(query(collection(db, "log"), orderBy("at", "desc"), limit(400)), (qs) => {
    S.logs = qs.docs.map(d => ({ id: d.id, ...d.data() })); S.loaded.logs = true; render();
  }, onErr));
  render();
}

/* ---------------- التوجيه بالروابط ---------------- */
function readHash() {
  const h = decodeURIComponent(location.hash.slice(1));
  const [v, id] = h.split("/");
  S.view = ["home", "tasks", "review", "activity", "guide"].includes(v) ? v : (v === "task" ? (S.view || "tasks") : "home");
  S.openId = v === "task" && TASK_BY_ID.has(id) ? id : null;
}
window.addEventListener("hashchange", () => { if (S.user && S.role) { readHash(); render(); } });
function go(hash) { if (location.hash !== "#" + hash) location.hash = hash; else { readHash(); render(); } }

/* ---------------- الرسم الرئيسي ---------------- */
function render() {
  if (!S.user || !S.role) return;
  if (document.getElementById("pwForm")) return; // لا نقاطع شاشة تغيير كلمة المرور
  // حفظ التركيز والنص أثناء التحديث الحي
  const a = document.activeElement;
  const focusId = a && a.id ? a.id : null;
  const sel = focusId && "selectionStart" in a ? [a.selectionStart, a.selectionEnd] : null;
  const modalScroll = document.querySelector(".modal-body")?.scrollTop;

  const ready = S.loaded.state && S.loaded.comments && S.loaded.tasks;
  const pending = TASKS.filter(t => stateOf(t.id).status === "review");
  const returned = TASKS.filter(t => t.owner === S.me && stateOf(t.id).status === "doing" && stateOf(t.id).reviewNote);
  document.title = "مهام فريق IOMSTO";

  root.innerHTML = `
  <header class="top">
    <div class="top-in">
      <div class="logo"><span class="brand-mark sm">IOMSTO</span><span class="logo-t">متابعة المهام</span></div>
      <nav class="tabs">
        ${tab("home", "الرئيسية")}
        ${tab("tasks", "المهام", S.role === "member" && returned.length ? returned.length : 0, "warn")}
        ${isApprover() ? tab("review", "بانتظار الاعتماد", pending.length) : ""}
        ${tab("activity", "النشاط")}
        ${tab("guide", "دليل التسليم")}
      </nav>
      <div class="who">
        <div class="who-n">${esc(S.person.name)}<small>${roleLabel(S.role)}</small></div>
        <button class="btn ghost sm" data-act="change-pw">كلمة المرور</button>
        <button class="btn ghost sm" data-act="logout">خروج</button>
      </div>
    </div>
  </header>
  <main class="wrap">
    ${S.dataError ? `<div class="alert">${esc(S.dataError)} — تأكد أن قواعد الأمان منشورة في Firebase.</div>` : ""}
    ${!ready && !S.dataError ? `<div class="loading">جارٍ تحميل البيانات…</div>` : (TASKS.length ? viewHtml() : noTasksView())}
  </main>
  ${S.openId ? modalHtml(TASK_BY_ID.get(S.openId)) : ""}`;

  if (focusId) {
    const el = document.getElementById(focusId);
    if (el) { el.focus(); if (sel && el.setSelectionRange) try { el.setSelectionRange(sel[0], sel[1]); } catch (_) {} }
  }
  if (modalScroll != null) { const mb = document.querySelector(".modal-body"); if (mb) mb.scrollTop = modalScroll; }
}
const roleLabel = (r) => ({ approver: "المعتمِد", member: "منفّذ مهام", commenter: "تعليق وتشجيع" }[r]);
function tab(v, label, badge = 0, kind = "") {
  return `<a href="#${v}" class="tab ${S.view === v ? "on" : ""}">${label}${badge ? `<span class="badge ${kind}">${badge}</span>` : ""}</a>`;
}
function viewHtml() {
  switch (S.view) {
    case "tasks": return tasksView();
    case "review": return isApprover() ? reviewView() : homeView();
    case "activity": return activityView();
    case "guide": return guideView();
    default: return homeView();
  }
}

/* ---------------- استيراد المهام ---------------- */
function importBox(first) {
  return `<div class="import">
    <input type="file" id="importFile" accept=".json,application/json" hidden>
    <button class="btn primary" data-act="pick-import">${first ? "اختيار ملف tasks.json ونشر المهام" : "تحديث المهام من ملف tasks.json"}</button>
    <span class="muted sm">${first ? "" : "حالات المهام وتعليقاتها تبقى كما هي ما دامت الرموز لم تتغير."}</span>
  </div>`;
}
function noTasksView() {
  if (!isApprover()) return `<section class="card"><p class="empty">لم تُنشر قائمة المهام بعد. سيظهر كل شيء هنا بعد أن ينشرها خليل.</p></section>`;
  return `<section class="card"><div class="card-h"><h2>نشر قائمة المهام لأول مرة</h2></div>
    <p>قائمة المهام لا تُرفع إلى GitHub حتى لا يقرأها أحد من خارج الفريق، بل تُحفظ في قاعدة البيانات ولا تُقرأ إلا بعد تسجيل الدخول.</p>
    <p>اختر ملف <b dir="ltr">tasks.json</b> الذي استلمته مع ملفات الموقع. هذه الخطوة تتم مرة واحدة، وتظهر بعدها المهام للفريق كله مباشرة.</p>
    ${importBox(true)}</section>`;
}
async function importTasksFile(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch (_) { return toast("الملف ليس JSON صالحًا", "err"); }
  const list = Array.isArray(data) ? data : data?.tasks;
  const okOwner = { AN: "khalil", BE: "hamdi", BED: "hamdi", FE: "hisham", FED: "hisham" };
  if (!Array.isArray(list) || !list.length) return toast("لم أجد قائمة مهام في الملف", "err");
  const ids = new Set();
  for (const t of list) {
    const pre = String(t?.id || "").split("-")[0];
    if (!/^(AN|BE|BED|FE|FED)-\d{1,2}$/.test(String(t?.id || "")) || !t.title || okOwner[pre] !== t.owner || !["must", "feature", "rec"].includes(t.level) || ids.has(t.id))
      return toast("مهمة غير صالحة في الملف: " + (t?.id || "بلا رمز"), "err");
    ids.add(t.id);
  }
  if (TASKS.length && !confirmBox(`استبدال قائمة المهام الحالية (${TASKS.length}) بالقائمة الجديدة (${list.length})؟`)) return;
  try {
    await setDoc(doc(db, "meta", "tasks"), { tasks: list, version: String(data?.version || ""), importedBy: S.user.email, at: serverTimestamp() });
    toast(`نُشرت ${list.length} مهمة`, "ok");
  } catch (e) { toast(authError(e), "err"); }
}
document.addEventListener("change", (ev) => {
  if (ev.target.id === "importFile" && ev.target.files?.[0]) { importTasksFile(ev.target.files[0]); ev.target.value = ""; }
});

/* ---------------- الرئيسية ---------------- */
function homeView() {
  const p = currentPeriod();
  let period;
  if (p.kind === "sprint") period = `<b>الدورة ${p.sp.n}</b> (${p.sp.label})<br><span>${esc(p.sp.focus)}</span>`;
  else if (p.kind === "phase") period = `<b>${p.ph.label}</b>`;
  else if (p.kind === "before") period = `<b>مرحلة ما قبل التطوير</b><br><span>الدورة 0 تبدأ في 18 يناير 2027، بعد ${p.days} يومًا</span>`;
  else period = `<b>انتهت الدورات</b><br><span>مرحلة العرض والتسليم</span>`;

  const nextSprint = p.kind === "sprint" ? p.sp.n : (p.kind === "before" ? 0 : null);
  const pending = TASKS.filter(t => stateOf(t.id).status === "review");
  const mine = TASKS.filter(t => t.owner === S.me);
  const returned = mine.filter(t => stateOf(t.id).status === "doing" && stateOf(t.id).reviewNote);
  const sprintMine = nextSprint != null ? mine.filter(t => t.sprint === nextSprint && stateOf(t.id).status !== "approved") : [];
  const recentComments = [...S.comments].reverse().slice(0, 6);
  const repliesToMe = [...S.comments].reverse().filter(c => c.replyTo === S.user.email && c.by !== S.user.email).slice(0, 5);

  return `
  <section class="hero">
    <div><h1>أهلًا ${esc(S.person.name.split(" ")[0])}</h1><p class="muted">${esc(S.person.title)}</p></div>
    <div class="period">${period}</div>
  </section>

  ${isApprover() ? `
  <section class="card">
    <div class="card-h"><h2>بانتظار اعتمادك</h2><a href="#review" class="link">عرض الكل</a></div>
    ${pending.length ? listRows(pending.slice(0, 6)) : `<p class="empty">لا توجد مهام بانتظار الاعتماد.</p>`}
  </section>` : ""}

  ${S.role === "member" && returned.length ? `
  <section class="card warn-card">
    <div class="card-h"><h2>مهام أعادها خليل بملاحظات</h2></div>
    ${listRows(returned)}
  </section>` : ""}

  ${S.role !== "commenter" && sprintMine.length ? `
  <section class="card">
    <div class="card-h"><h2>مهامك في الدورة ${nextSprint}</h2><a href="#tasks" class="link">كل مهامك</a></div>
    ${listRows(sprintMine)}
  </section>` : ""}

  ${repliesToMe.length ? `
  <section class="card">
    <div class="card-h"><h2>ردود على تعليقاتك</h2></div>
    <ul class="feed">${repliesToMe.map(c => feedComment(c)).join("")}</ul>
  </section>` : ""}

  <section class="grid3">${OWNERS.map(memberCard).join("")}</section>

  <section class="card">
    <div class="card-h"><h2>التقدم حسب الدورات</h2><span class="muted sm">المعتمد من المهام المرتبطة بكل دورة</span></div>
    <div class="table-wrap"><table class="t">
      <thead><tr><th>الدورة</th><th>الفترة</th><th>حمدي جربان</th><th>هشام الأديب</th><th>خليل الخولي</th></tr></thead>
      <tbody>${SPRINTS.map(sp => {
        const cell = (o) => { const ts = TASKS.filter(t => t.owner === o && t.sprint === sp.n && t.level !== "rec"); if (!ts.length) return `<td class="muted">—</td>`;
          const ok = ts.filter(t => stateOf(t.id).status === "approved").length; return `<td>${miniBar(ok, ts.length)}</td>`; };
        const cur = p.kind === "sprint" && p.sp.n === sp.n;
        return `<tr class="${cur ? "cur" : ""}"><td><b>${sp.n}</b>${cur ? ` <span class="pill gold">الحالية</span>` : ""}</td><td class="nowrap">${sp.label}</td>${cell("hamdi")}${cell("hisham")}${cell("khalil")}</tr>`;
      }).join("")}</tbody></table></div>
  </section>

  <section class="card">
    <div class="card-h"><h2>آخر التعليقات</h2><a href="#activity" class="link">كل النشاط</a></div>
    ${recentComments.length ? `<ul class="feed">${recentComments.map(c => feedComment(c)).join("")}</ul>` : `<p class="empty">لا توجد تعليقات بعد.</p>`}
  </section>`;
}
function miniBar(ok, total) {
  const pct = total ? Math.round(ok * 100 / total) : 0;
  return `<div class="mini"><div class="bar"><i style="width:${pct}%"></i></div><span>${ok} من ${total}</span></div>`;
}
function memberCard(o) {
  const P = PEOPLE[o];
  const ts = TASKS.filter(t => t.owner === o);
  const cnt = (f) => ts.filter(f).length;
  const lv = (l) => { const x = ts.filter(t => t.level === l); const ok = x.filter(t => stateOf(t.id).status === "approved").length; return { ok, total: x.length }; };
  const must = lv("must"), feat = lv("feature"), rec = lv("rec");
  const pct = must.total ? Math.round(must.ok * 100 / must.total) : 0;
  const overdue = cnt(t => isOverdue(t));
  return `
  <div class="card member">
    <div class="m-h"><div><h3>${esc(P.name)}</h3><span class="muted sm">${esc(P.title)}</span></div>
      <div class="ring" style="--p:${pct}"><span>${pct}%</span></div></div>
    <div class="lv"><span>الأساسي</span>${miniBar(must.ok, must.total)}</div>
    <div class="lv"><span>الميزات</span>${miniBar(feat.ok, feat.total)}</div>
    <div class="lv"><span>التوصيات</span>${miniBar(rec.ok, rec.total)}</div>
    <div class="chips">
      <span class="pill st-doing">قيد التنفيذ ${cnt(t => stateOf(t.id).status === "doing")}</span>
      <span class="pill st-review">بانتظار الاعتماد ${cnt(t => stateOf(t.id).status === "review")}</span>
      <span class="pill st-approved">معتمدة ${cnt(t => stateOf(t.id).status === "approved")}</span>
      ${overdue ? `<span class="pill late">متأخرة ${overdue}</span>` : ""}
    </div>
    <a class="link" href="#tasks" data-act="filter-owner" data-owner="${o}">عرض مهامه</a>
  </div>`;
}

/* ---------------- قائمة المهام ---------------- */
function filtered() {
  const f = S.filters, q = f.q.trim().toLowerCase();
  return TASKS.filter(t => {
    const st = stateOf(t.id);
    if (f.owner && t.owner !== f.owner) return false;
    if (f.level && (f.level === "test" ? !t.test : f.level === "doc" ? !t.doc : t.level !== f.level)) return false;
    if (f.status === "late") { if (!isOverdue(t)) return false; }
    else if (f.status === "returned") { if (!(st.status === "doing" && st.reviewNote)) return false; }
    else if (f.status && st.status !== f.status) return false;
    if (f.sprint !== "") { if (f.sprint === "none" ? t.sprint != null : t.sprint !== Number(f.sprint)) return false; }
    if (q && !(t.id + " " + t.title + " " + t.details + " " + t.output + " " + t.accept).toLowerCase().includes(q)) return false;
    return true;
  });
}
function tasksView() {
  const f = S.filters;
  const list = filtered();
  const sel = (name, opts) => `<select data-filter="${name}">${opts.map(([v, l]) => `<option value="${v}" ${String(f[name]) === String(v) ? "selected" : ""}>${l}</option>`).join("")}</select>`;
  const groups = [];
  for (const o of OWNERS) for (const l of ["must", "feature", "rec"]) {
    const items = list.filter(t => t.owner === o && t.level === l);
    if (items.length) groups.push({ o, l, items });
  }
  return `
  <section class="filters card">
    <input id="q" type="search" placeholder="بحث برمز المهمة أو عنوانها…" value="${esc(f.q)}" data-filter="q">
    ${sel("owner", [["", "كل الأعضاء"], ...OWNERS.map(o => [o, PEOPLE[o].name])])}
    ${sel("level", [["", "كل المستويات"], ["must", "الأساسي"], ["feature", "الميزات"], ["rec", "التوصيات"], ["test", "الاختبار والأمان"], ["doc", "ملفات توثيق الدورات"]])}
    ${sel("status", [["", "كل الحالات"], ...Object.entries(STATUS).map(([k, v]) => [k, v.label]), ["returned", "مُرجعة بملاحظة"], ["late", "متأخرة"]])}
    ${sel("sprint", [["", "كل الدورات"], ...SPRINTS.map(s => [s.n, "الدورة " + s.n]), ["none", "مستمرة أو بلا دورة"]])}
    <button class="btn ghost sm" data-act="clear-filters">مسح</button>
    <span class="muted sm count">${list.length} مهمة</span>
  </section>
  ${groups.length ? groups.map(g => `
    <section class="card">
      <div class="card-h"><h2>${esc(PEOPLE[g.o].name)} <span class="muted">· ${LEVELS[g.l].label}</span></h2><span class="muted sm">${LEVELS[g.l].hint}</span></div>
      ${listRows(g.items)}
    </section>`).join("") : `<div class="card"><p class="empty">لا توجد مهام بهذه الشروط.</p></div>`}`;
}
function listRows(items) {
  return `<ul class="rows">${items.map(t => {
    const st = stateOf(t.id), pr = checkProgress(t, st);
    const nC = S.comments.filter(c => c.taskId === t.id).length;
    return `<li><a class="row" href="#task/${t.id}">
      <span class="code">${t.id}</span>
      <span class="row-main"><span class="row-t">${esc(t.title)}</span>
        <span class="row-meta">
          ${t.when ? `<span>${esc(t.when)}</span>` : ""}
          ${t.test ? `<span class="tag">اختبار وأمان</span>` : ""}
          ${t.doc ? `<span class="tag">توثيق</span>` : ""}
          ${S.filters.owner ? "" : `<span>${esc(PEOPLE[t.owner].name)}</span>`}
        </span></span>
      <span class="row-side">
        ${st.status !== "approved" ? `<span class="chk" title="شروط الإنجاز">${pr.done}/${pr.total}</span>` : ""}
        ${nC ? `<span class="cm" title="التعليقات">${nC} تعليق</span>` : ""}
        ${isOverdue(t, st) ? `<span class="pill late">متأخرة</span>` : ""}
        ${st.status === "doing" && st.reviewNote ? `<span class="pill late">مُرجعة</span>` : ""}
        <span class="pill ${STATUS[st.status].cls}">${STATUS[st.status].label}</span>
      </span></a></li>`;
  }).join("")}</ul>`;
}

/* ---------------- بانتظار الاعتماد ---------------- */
function reviewView() {
  const pending = TASKS.filter(t => stateOf(t.id).status === "review")
    .sort((a, b) => (toDate(stateOf(a.id).submittedAt)?.getTime() || 0) - (toDate(stateOf(b.id).submittedAt)?.getTime() || 0));
  return `
  <section class="card">
    <div class="card-h"><h2>بانتظار الاعتماد</h2><span class="muted sm">الأقدم أولًا. افتح المهمة لمراجعة الشروط ثم اعتمدها أو أرجعها بملاحظة.</span></div>
    ${pending.length ? `<ul class="rows">${pending.map(t => {
      const st = stateOf(t.id);
      return `<li><a class="row" href="#task/${t.id}"><span class="code">${t.id}</span>
        <span class="row-main"><span class="row-t">${esc(t.title)}</span>
        <span class="row-meta"><span>${esc(PEOPLE[t.owner].name)}</span><span>أُرسلت ${ago(st.submittedAt)}</span></span></span>
        <span class="row-side"><span class="pill st-review">بانتظار الاعتماد</span></span></a></li>`;
    }).join("")}</ul>` : `<p class="empty">لا توجد مهام بانتظار الاعتماد.</p>`}
  </section>`;
}

/* ---------------- النشاط ---------------- */
const ACTIONS = {
  start: "بدأ العمل على", submit: "أرسل للاعتماد", withdraw: "سحب طلب الاعتماد لـ",
  approve: "اعتمد", reject: "أرجع بملاحظة", reopen: "ألغى اعتماد", reset: "أعاد إلى «لم تبدأ»"
};
function feedLog(l) {
  const t = TASK_BY_ID.get(l.taskId);
  return `<li class="f-${esc(l.action)}"><div><b>${esc(nameOf(l.by))}</b> ${ACTIONS[l.action] || esc(l.action)}
    <a href="#task/${esc(l.taskId)}" class="code-link">${esc(l.taskId)}</a> ${t ? esc(t.title) : ""}
    ${l.note ? `<div class="note">${esc(l.note)}</div>` : ""}</div><time title="${fullDate(l.at)}">${ago(l.at)}</time></li>`;
}
function feedComment(c) {
  const t = TASK_BY_ID.get(c.taskId);
  return `<li class="f-comment"><div><b>${esc(nameOf(c.by))}</b> ${c.parentId ? `ردّ على ${esc(nameOf(c.replyTo))} في` : "علّق على"}
    <a href="#task/${esc(c.taskId)}" class="code-link">${esc(c.taskId)}</a> ${t ? esc(t.title) : ""}
    <div class="note">${esc(c.text)}</div></div><time title="${fullDate(c.at)}">${ago(c.at)}</time></li>`;
}
function activityView() {
  const items = [
    ...S.logs.map(l => ({ at: toDate(l.at)?.getTime() || Date.now(), html: feedLog(l) })),
    ...S.comments.map(c => ({ at: toDate(c.at)?.getTime() || Date.now(), html: feedComment(c) }))
  ].sort((a, b) => b.at - a.at).slice(0, 200);
  return `<section class="card"><div class="card-h"><h2>آخر النشاط</h2><span class="muted sm">تغييرات الحالات والتعليقات من كل الفريق</span></div>
    ${items.length ? `<ul class="feed">${items.map(i => i.html).join("")}</ul>` : `<p class="empty">لا يوجد نشاط بعد.</p>`}</section>`;
}

/* ---------------- دليل التسليم ---------------- */
function guideView() {
  return `
  ${isApprover() ? `<section class="card"><div class="card-h"><h2>قائمة المهام</h2>
    <span class="muted sm">${TASKS.length} مهمة${TASKS_META?.at ? ` · آخر تحديث ${ago(TASKS_META.at)}` : ""}</span></div>
    <p class="muted">لتعديل نص مهمة أو إضافة مهمة: عدّل ملف tasks.json على جهازك ثم ارفعه من هنا. لا تغيّر رمز مهمة بدأ العمل عليها.</p>
    ${importBox(false)}</section>` : ""}
  <section class="card"><div class="card-h"><h2>كيف تعمل حالات المهمة</h2></div>
    <ol class="flow">${GUIDE.workflow.map(([a, b]) => `<li><b>${a}</b><span>${b}</span></li>`).join("")}</ol>
    <p class="muted">صاحب المهمة فقط يغيّر حالتها ويؤشّر على شروطها، والاعتماد من خليل وحده. ياسر ومروان يعلّقان ويشجعان على أي مهمة.</p>
  </section>
  <section class="card"><div class="card-h"><h2>المهمة لا تُعدّ منجزة إلا بهذه الشروط</h2></div>
    <ol class="list">${GUIDE.dod.map(x => `<li>${esc(x)}</li>`).join("")}</ol>
    <p class="muted">داخل كل مهمة قائمة شروط مفصلة بحسب نوعها. الشرط غير المناسب للمهمة يُعلَّم «لا ينطبق»، إلا الشروط الإلزامية.</p>
  </section>
  <section class="card"><div class="card-h"><h2>طريقة العمل في Gitea</h2></div>
    <ul class="list">${GUIDE.gitea.map(x => `<li>${esc(x)}</li>`).join("")}</ul></section>
  <section class="card"><div class="card-h"><h2>إيقاع الدورة</h2></div>
    <div class="table-wrap"><table class="t"><thead><tr><th>الموعد</th><th>النشاط</th><th>المسؤول</th></tr></thead>
    <tbody>${GUIDE.rhythm.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div></section>
  <section class="card"><div class="card-h"><h2>العقد بين الخلفية والواجهة</h2></div>
    <ul class="list">${GUIDE.contract.map(x => `<li>${esc(x)}</li>`).join("")}</ul></section>
  <section class="card"><div class="card-h"><h2>الدورات الزمنية</h2></div>
    <div class="table-wrap"><table class="t"><thead><tr><th>الدورة</th><th>الفترة</th><th>محورها</th></tr></thead>
    <tbody>${SPRINTS.map(s => `<tr><td><b>${s.n}</b></td><td class="nowrap">${s.label}</td><td>${esc(s.focus)}</td></tr>`).join("")}
    <tr><td colspan="3" class="muted">بعد الدورة 9: الاختبار الشامل (من 7 إلى 20 يونيو)، ثم النشر واختبار القبول (من 21 يونيو إلى 4 يوليو)، والعرض والتسليم في النصف الثاني من يوليو.</td></tr>
    </tbody></table></div></section>`;
}

/* ---------------- نافذة المهمة ---------------- */
function modalHtml(t) {
  if (!t) return "";
  const st = stateOf(t.id), checks = checksFor(t), pr = checkProgress(t, st);
  const owner = PEOPLE[t.owner];
  const editable = canEditTask(t) && (st.status === "todo" || st.status === "doing" || (isApprover() && st.status === "review"));
  const comments = S.comments.filter(c => c.taskId === t.id);
  const logs = S.logs.filter(l => l.taskId === t.id);
  const isOwner = t.owner === S.me;

  let actions = "";
  if (isApprover()) {
    if (st.status === "review") actions = `
      <button class="btn primary" data-act="approve" ${pr.complete ? "" : "disabled title=\"لم تُستوفَ كل الشروط\""}>اعتماد</button>
      <button class="btn danger" data-act="reject">إرجاع بملاحظة</button>`;
    else if (st.status === "approved") actions = `<button class="btn ghost" data-act="reopen">إلغاء الاعتماد</button>`;
    else if (isOwner) actions = `
      ${st.status === "todo" ? `<button class="btn ghost" data-act="start">بدء العمل</button>` : ""}
      <button class="btn primary" data-act="approve" ${pr.complete ? "" : "disabled"}>تأكيد الإنجاز واعتماده</button>`;
    else actions = `<span class="muted sm">تنتظر أن يرسلها ${esc(owner.name)} للاعتماد.</span>`;
    if (!isOwner && st.status !== "todo" && st.status !== "approved") actions += ` <button class="btn ghost sm" data-act="reset">إعادة إلى «لم تبدأ»</button>`;
  } else if (S.role === "member" && isOwner) {
    if (st.status === "todo") actions = `<button class="btn primary" data-act="start">بدء العمل</button>`;
    else if (st.status === "doing") actions = `
      <textarea id="submitNote" rows="2" placeholder="ملاحظة لخليل مع التسليم (اختياري): رابط طلب الدمج، ما لم يُنجَز…">${esc(S.drafts["s_" + t.id] || "")}</textarea>
      <button class="btn primary" data-act="submit" ${pr.complete ? "" : "disabled"}>إرسال للاعتماد</button>
      ${pr.complete ? "" : `<span class="muted sm">أكمل كل الشروط أولًا (${pr.done} من ${pr.total}).</span>`}`;
    else if (st.status === "review") actions = `<span class="muted sm">أُرسلت ${ago(st.submittedAt)}، وتنتظر مراجعة خليل.</span> <button class="btn ghost sm" data-act="withdraw">سحب الطلب للتعديل</button>`;
    else actions = `<span class="muted sm">اعتمدها ${esc(nameOf(st.approvedBy))} ${ago(st.approvedAt)}.</span>`;
  }

  return `
  <div class="modal-bg" data-act="close">
    <div class="modal" role="dialog" aria-modal="true" data-stop>
      <div class="modal-h">
        <div><span class="code">${t.id}</span> <span class="pill ${STATUS[st.status].cls}">${STATUS[st.status].label}</span>
          ${isOverdue(t, st) ? `<span class="pill late">متأخرة</span>` : ""}
          <h2>${esc(t.title)}</h2>
          <div class="muted sm">${esc(owner.name)} · ${LEVELS[t.level].label}${t.test ? " · اختبار وأمان" : ""}${t.when ? " · " + esc(t.when) : ""}</div></div>
        <button class="x" data-act="close" aria-label="إغلاق">×</button>
      </div>
      <div class="modal-body">
        ${st.status === "doing" && st.reviewNote ? `<div class="alert warn"><b>ملاحظة خليل عند الإرجاع:</b> ${esc(st.reviewNote)}</div>` : ""}
        <dl class="facts">
          ${t.details ? `<dt>التفاصيل</dt><dd>${esc(t.details)}</dd>` : ""}
          ${t.output ? `<dt>${t.owner === "khalil" ? "المخرج" : "ما يُسلَّم"}</dt><dd>${esc(t.output)}</dd>` : ""}
          ${t.accept ? `<dt>معيار القبول</dt><dd>${esc(t.accept)}</dd>` : ""}
          ${t.when ? `<dt>الموعد</dt><dd>${esc(t.when)}${t.sprint != null && SPRINTS[t.sprint] ? ` <span class="muted">(${SPRINTS[t.sprint].label})</span>` : ""}</dd>` : ""}
        </dl>

        <h3 class="sec">شروط الإنجاز <span class="muted sm">${pr.done} من ${pr.total}</span></h3>
        <ul class="checks ${editable ? "" : "ro"}">
          ${checks.map(c => {
            const v = st.checks[c.key] || "";
            return `<li class="${v}">
              <label><input type="checkbox" data-act="check" data-key="${c.key}" ${v === "done" ? "checked" : ""} ${editable && v !== "na" ? "" : "disabled"}>
              <span>${esc(c.text)}${c.required ? ` <em class="req">إلزامي</em>` : ""}</span></label>
              ${!c.required ? (editable ? `<button class="na-btn ${v === "na" ? "on" : ""}" data-act="na" data-key="${c.key}">${v === "na" ? "لا ينطبق ✓" : "لا ينطبق"}</button>` : (v === "na" ? `<span class="na-tag">لا ينطبق</span>` : "")) : ""}
            </li>`;
          }).join("")}
        </ul>
        ${!canEditTask(t) ? `<p class="muted sm">صاحب المهمة فقط يؤشّر على الشروط.</p>` : ""}

        ${actions ? `<div class="actions">${actions}</div>` : ""}

        <h3 class="sec">التعليقات <span class="muted sm">${comments.length}</span></h3>
        <ul class="comments">${commentsThread(t, comments)}</ul>
        <div class="quick">
          ${["المهمة غير مفهومة، أرجو التوضيح", "متى تتوقع إنهاءها؟", "أحسنت، عمل رائع 👏", "بالتوفيق، استمر 💪"].map(q => `<button class="chip" data-act="quick" data-text="${esc(q)}">${esc(q)}</button>`).join("")}
        </div>
        <div class="c-new">
          <textarea id="commentBox" rows="2" maxlength="2000" placeholder="اكتب تعليقًا…">${esc(S.drafts["c_" + t.id] || "")}</textarea>
          <button class="btn primary" data-act="comment">إرسال</button>
        </div>

        ${logs.length ? `<h3 class="sec">سجل المهمة</h3><ul class="feed small">${logs.map(feedLog).join("")}</ul>` : ""}
      </div>
    </div>
  </div>`;
}

/* ---------------- التعليقات والردود ---------------- */
// الردود بمستوى واحد مثل فيسبوك: كل رد يُعلَّق تحت التعليق الأصلي، ويُذكر فيه اسم من يُرَدّ عليه
function commentsThread(t, comments) {
  if (!comments.length) return `<li class="empty">لا توجد تعليقات. اسأل إذا كانت المهمة غير واضحة، أو شجّع صاحبها.</li>`;
  const ids = new Set(comments.map(c => c.id));
  const tops = comments.filter(c => !c.parentId || !ids.has(c.parentId));
  return tops.map(c => {
    const replies = comments.filter(r => r.parentId === c.id);
    const open = S.reply && S.reply.parentId === c.id;
    return `<li class="c-top">${commentBody(c)}
      ${replies.length || open ? `<ul class="replies">${replies.map(r => `<li>${commentBody(r)}</li>`).join("")}
        ${open ? `<li class="reply-box">
          <div class="muted sm">ردّ على <b>${esc(nameOf(S.reply.to))}</b></div>
          <textarea id="replyBox" rows="2" maxlength="2000" placeholder="اكتب ردّك…">${esc(S.drafts["r_" + c.id] || "")}</textarea>
          <div class="reply-act"><button class="btn primary sm" data-act="send-reply">إرسال الرد</button>
          <button class="btn ghost sm" data-act="cancel-reply">إلغاء</button></div></li>` : ""}
      </ul>` : ""}</li>`;
  }).join("");
}
function commentBody(c) {
  const isReply = !!c.parentId;
  const top = isReply ? c.parentId : c.id;
  return `<div class="c-h"><b>${esc(nameOf(c.by))}</b>
      ${isReply && c.replyTo ? `<span class="muted sm">ردًّا على ${esc(nameOf(c.replyTo))}</span>` : ""}
      <time title="${fullDate(c.at)}">${ago(c.at)}</time>
      <span class="c-tools">
        <button class="link sm" data-act="reply" data-parent="${esc(top)}" data-to="${esc(c.by)}">رد</button>
        ${c.by === S.user.email || isApprover() ? `<button class="link danger sm" data-act="del-comment" data-id="${esc(c.id)}">حذف</button>` : ""}
      </span></div>
    <p>${esc(c.text)}</p>`;
}

/* ---------------- الكتابة في Firestore ---------------- */
async function writeState(t, patch, logEntry) {
  if (S.busy) return; S.busy = true;
  try {
    const b = writeBatch(db);
    b.set(doc(db, "state", t.id), { ...patch, updatedAt: serverTimestamp(), updatedBy: S.user.email }, { merge: true });
    if (logEntry) b.set(doc(collection(db, "log")), { taskId: t.id, action: logEntry.action, note: logEntry.note || "", by: S.user.email, at: serverTimestamp() });
    await b.commit();
    return true;
  } catch (e) { toast(authError(e), "err"); return false; }
  finally { S.busy = false; }
}
async function postComment(taskId, text, reply) {
  text = text.trim(); if (!text) return false;
  const data = { taskId, text: text.slice(0, 2000), by: S.user.email, at: serverTimestamp() };
  if (reply) { data.parentId = reply.parentId; data.replyTo = reply.to; }
  try { await addDoc(collection(db, "comments"), data); return true; }
  catch (e) { toast(authError(e), "err"); return false; }
}

/* ---------------- الأحداث ---------------- */
document.addEventListener("click", async (ev) => {
  const el = ev.target.closest("[data-act]");
  if (!el) return;
  if (el.dataset.act === "close" && ev.target.closest("[data-stop]") && !ev.target.closest(".x")) return;
  const act = el.dataset.act;
  const t = S.openId ? TASK_BY_ID.get(S.openId) : null;
  const st = t ? stateOf(t.id) : null;

  switch (act) {
    case "eye": { const i = el.previousElementSibling; i.type = i.type === "password" ? "text" : "password"; el.textContent = i.type === "password" ? "إظهار" : "إخفاء"; break; }
    case "pick-import": document.getElementById("importFile")?.click(); break;
    case "logout": await signOut(auth); location.hash = ""; break;
    case "change-pw": renderChangePassword(false); break;
    case "cancel-pw": root.innerHTML = ""; render(); break;
    case "close": ev.preventDefault(); S.reply = null; go(S.view); break;
    case "filter-owner": S.filters = { owner: el.dataset.owner, level: "", status: "", sprint: "", q: "" }; break;
    case "clear-filters": S.filters = { owner: S.role === "member" ? S.me : "", level: "", status: "", sprint: "", q: "" }; render(); break;

    case "check": {
      ev.preventDefault();
      if (!t || !canEditTask(t)) return;
      const cur = st.checks[el.dataset.key] || "";
      const next = cur === "done" ? "" : "done";
      await writeState(t, { status: st.status === "todo" ? "doing" : st.status, checks: { ...st.checks, [el.dataset.key]: next } },
        st.status === "todo" ? { action: "start" } : null);
      break;
    }
    case "na": {
      if (!t || !canEditTask(t)) return;
      const cur = st.checks[el.dataset.key] || "";
      await writeState(t, { status: st.status === "todo" ? "doing" : st.status, checks: { ...st.checks, [el.dataset.key]: cur === "na" ? "" : "na" } },
        st.status === "todo" ? { action: "start" } : null);
      break;
    }
    case "start": await writeState(t, { status: "doing" }, { action: "start" }); break;
    case "submit": {
      if (!checkProgress(t, st).complete) return toast("أكمل كل الشروط أولًا", "err");
      const note = (S.drafts["s_" + t.id] || "").trim();
      if (await writeState(t, { status: "review", submittedAt: serverTimestamp() }, { action: "submit", note })) {
        S.drafts["s_" + t.id] = ""; toast("أُرسلت المهمة إلى خليل للاعتماد", "ok");
      }
      break;
    }
    case "withdraw": await writeState(t, { status: "doing" }, { action: "withdraw" }); break;
    case "approve": {
      if (!isApprover()) return;
      if (!confirmBox(`اعتماد ${t.id}؟`)) return;
      if (await writeState(t, { status: "approved", approvedAt: serverTimestamp(), approvedBy: S.user.email, reviewNote: "" }, { action: "approve" })) toast("تم اعتماد المهمة", "ok");
      break;
    }
    case "reject": case "reopen": {
      if (!isApprover()) return;
      const note = prompt(act === "reject" ? "اكتب سبب الإرجاع وما المطلوب تعديله:" : "سبب إلغاء الاعتماد:");
      if (note == null) return;
      if (!note.trim()) return toast("الملاحظة مطلوبة", "err");
      if (await writeState(t, { status: "doing", reviewNote: note.trim(), reviewedAt: serverTimestamp() }, { action: act, note: note.trim() })) toast("أُعيدت المهمة إلى صاحبها", "ok");
      break;
    }
    case "reset": {
      if (!isApprover() || !confirmBox("إعادة المهمة إلى «لم تبدأ» ومسح شروطها؟")) return;
      await writeState(t, { status: "todo", checks: {}, reviewNote: "" }, { action: "reset" });
      break;
    }
    case "quick": {
      const box = document.getElementById("commentBox");
      if (box) { box.value = el.dataset.text; S.drafts["c_" + t.id] = box.value; box.focus(); }
      break;
    }
    case "comment": {
      const box = document.getElementById("commentBox");
      if (await postComment(t.id, box?.value || "")) { S.drafts["c_" + t.id] = ""; if (box) box.value = ""; }
      break;
    }
    case "reply": {
      S.reply = { parentId: el.dataset.parent, to: el.dataset.to };
      render();
      document.getElementById("replyBox")?.focus();
      break;
    }
    case "cancel-reply": S.reply = null; render(); break;
    case "send-reply": {
      const box = document.getElementById("replyBox");
      if (!S.reply || !box) return;
      const r = S.reply;
      if (await postComment(t.id, box.value, r)) { S.drafts["r_" + r.parentId] = ""; S.reply = null; render(); }
      break;
    }
    case "del-comment": {
      if (!confirmBox("حذف التعليق؟")) return;
      try { await deleteDoc(doc(db, "comments", el.dataset.id)); } catch (e) { toast(authError(e), "err"); }
      break;
    }
  }
});
const confirmBox = (m) => window.confirm(m);

document.addEventListener("input", (ev) => {
  const el = ev.target;
  if (el.id === "commentBox" && S.openId) S.drafts["c_" + S.openId] = el.value;
  if (el.id === "replyBox" && S.reply) S.drafts["r_" + S.reply.parentId] = el.value;
  if (el.id === "submitNote" && S.openId) S.drafts["s_" + S.openId] = el.value;
  if (el.dataset.filter === "q") { S.filters.q = el.value; clearTimeout(S._qt); S._qt = setTimeout(render, 200); }
});
document.addEventListener("change", (ev) => {
  const el = ev.target;
  if (el.dataset.filter && el.dataset.filter !== "q") { S.filters[el.dataset.filter] = el.value; render(); }
});
document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape" && S.openId) go(S.view);
  if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey) && ev.target.id === "commentBox") document.querySelector('[data-act="comment"]')?.click();
  if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey) && ev.target.id === "replyBox") document.querySelector('[data-act="send-reply"]')?.click();
});
