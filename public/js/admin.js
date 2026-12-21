// ProAttendance — Halaman Admin Syarikat
import { auth, db, call, workerEmail, FIREBASE_CONFIG } from './fb.js';
import { APP_VERSION, isSuperUid } from './config.js';
import { manualModal, manualFirstTime, ADMIN_TOPIC } from './manual.js';
import { bellHtml, startInbox, bindBell } from './inbox.js';
import { STAT_RATES } from './statutory.js';
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, onAuthStateChanged, signOut,
  sendPasswordResetEmail, GoogleAuthProvider, signInWithPopup
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  doc, getDoc, getDocs, setDoc, updateDoc, addDoc, deleteDoc, collection, query, where, orderBy, limit,
  onSnapshot, serverTimestamp, writeBatch, runTransaction, increment, Timestamp, deleteField
} from './fs.js';
import {
  $, $$, L, esc, toast, modal, confirmBox, busy, applyLang, langBtn, keepInputs, installBtn, todayStr, fmtTime, fmtDate, fmtDateTime, toDate,
  minsToHM, dayName, addDays, summarizeDay, TYPE_LABEL, METHOD_LABEL, getPosition, mapLink, applyBrand, logoHtml, haversine,
  isExpired, daysLeft, randPin, randSecret, money, copyText, authErr, icon, fileToDataURL
} from './ui.js';
import {
  leaveTypes, leaveTypeName, DEFAULT_LEAVE_TYPES, holidayMap, fixedNationalHolidays, shiftById, shiftLabel, resolveDay,
  lateSettings, otKind, OT_LABEL, otRates, loadRoster, dateRange, weekStart, leaveBalances, leaveDateMap,
  REQ_LABEL, STATUS_BADGE, countLeaveDays, submitAutoOT
} from './sched.js';
import {
  computeItem, applyStatutory, totals, payrollSettings, periodRange, periodLabel, payslipHtml, openPrint, r2, MIN_WAGE, stdDedList, stdDeductions
} from './payroll.js';
import { pushAvailable, enablePush, refreshPush } from './push.js';
import { computeClaim, claimRates, CLAIM_RATE_DEFAULTS, claimDocHtml, claimExcel, claimSummaryExcel, statusBadge as claimBadge, claimTimeline } from './claims.js';

const app = $('#app');
const S = {
  user: null, me: null, cid: null, company: null, workers: [], locations: [], plans: {},
  view: 'dashboard', unsubs: [], viewUnsub: null, pending: []
};
const cRef = () => doc(db, 'companies', S.cid);
const sub = (name) => collection(db, 'companies', S.cid, name);

// Akaun sekunder: cipta akaun pekerja tanpa log keluar admin
let secAuth = null;
const getSecAuth = () => (secAuth ||= getAuth(initializeApp(FIREBASE_CONFIG, 'secondary')));

const ALLOW_TYPES = () => [
  ['monthly', L('Bulanan tetap', 'Fixed monthly')],
  ['daily', L('Ikut hari hadir', 'Per day present')],
  ['once', L('Sekali sahaja', 'One-time')]
];
const DED_TYPES = () => [
  ['monthly', L('Setiap bulan', 'Monthly')],
  ['once', L('Sekali sahaja', 'One-time')]
];
const PAY_TYPES = () => [
  ['monthly', L('Bulanan', 'Monthly')],
  ['daily', L('Harian', 'Daily')],
  ['hourly', L('Ikut jam', 'Hourly')]
];
const MODES = () => [
  ['button', L('Butang biasa', 'Simple button')],
  ['gps', L('GPS + geofence', 'GPS + geofence')],
  ['qr', L('Imbas kod QR', 'Scan QR code')]
];
const opts = (arr, sel) => arr.map(([v, t]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(t)}</option>`).join('');

// ================================================================ AUTH
function renderAuth(mode = 'login') {
  S.screen = ['auth', mode];
  stopAll();
  applyBrand({ color: '#d9b44a' });
  const titles = {
    login: L('Log Masuk Majikan', 'Employer Login'),
    register: L('Daftar Akaun Baharu', 'Create New Account'),
    forgot: L('Lupa Kata Laluan', 'Forgot Password')
  };
  app.innerHTML = `
  <div class="login-wrap">
    <form class="login-card" id="af">
      <div class="row between" style="margin-bottom:.4rem"><span class="badge b-brand">${L('Admin', 'Admin')}</span>${langBtn()}</div>
      <div class="login-brand">
        <img class="logo-lg" src="/icon.svg" alt="ProAttendance" style="background:none;border:0;padding:0">
        <h2>${titles[mode]}</h2>
        <p class="muted small">${mode === 'register'
          ? L('Daftar dan cuba percuma. Isi butiran syarikat selepas ini.', 'Sign up and try it free. Fill in company details next.')
          : mode === 'forgot' ? L('Kami akan hantar pautan reset ke e-mel anda.', 'We will email you a reset link.')
          : L('Urus kehadiran pekerja syarikat anda.', "Manage your company's staff attendance.")}</p>
      </div>
      <div class="field"><label class="lbl">${L('E-mel', 'Email')}</label>
        <input class="input" type="email" id="em" required autocomplete="email"></div>
      ${mode !== 'forgot' ? `
      <div class="field"><label class="lbl">${L('Kata laluan', 'Password')}</label>
        <div class="pw"><input class="input" type="password" id="pw" required minlength="6" autocomplete="${mode === 'register' ? 'new-password' : 'current-password'}">
        <button type="button" data-eye>${icon('eye', 18)}</button></div></div>` : ''}
      ${mode === 'register' ? `
      <div class="field"><label class="lbl">${L('Sahkan kata laluan', 'Confirm password')}</label>
        <div class="pw"><input class="input" type="password" id="pw2" required minlength="6" autocomplete="new-password">
        <button type="button" data-eye>${icon('eye', 18)}</button></div></div>` : ''}
      <button class="btn btn-primary btn-block" id="ab" type="submit">${mode === 'login' ? L('Log Masuk', 'Log In') : mode === 'register' ? L('Daftar', 'Sign Up') : L('Hantar Pautan', 'Send Link')}</button>
      ${mode !== 'forgot' ? `
      <div class="divider">${L('atau', 'or')}</div>
      <button type="button" class="btn btn-ghost g-btn" id="gb">
        <svg width="18" height="18" viewBox="0 0 48 48"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
        ${mode === 'register' ? L('Daftar dengan Google', 'Sign up with Google') : L('Log masuk dengan Google', 'Sign in with Google')}
      </button>` : ''}
      <div class="row between small" style="margin-top:1rem">
        ${mode === 'login'
          ? `<button type="button" class="link-btn" data-m="register">${L('Daftar baharu', 'Sign up')}</button>
             <button type="button" class="link-btn" data-m="forgot">${L('Lupa kata laluan?', 'Forgot password?')}</button>`
          : `<button type="button" class="link-btn" data-m="login">← ${L('Kembali ke log masuk', 'Back to login')}</button>`}
      </div>
      <div class="divider"></div>
      <p class="center small"><a href="/worker">${L('Log masuk Pekerja', 'Staff login')}</a></p>
      <p class="center xs" style="margin-top:.6rem"><a href="/privasi.html" target="_blank">${L('Terma & Notis Privasi', 'Terms & Privacy Notice')}</a></p>
    </form>
  </div>`;
  $$('[data-m]').forEach(b => b.onclick = () => renderAuth(b.dataset.m));
  $('#gb') && ($('#gb').onclick = async () => {
    try { await signInWithPopup(auth, new GoogleAuthProvider()); } catch (e) { toast(authErr(e), 'bad'); }
  });
  $('#af').onsubmit = async (e) => {
    e.preventDefault();
    const em = $('#em').value.trim(), pw = $('#pw')?.value || '', btn = $('#ab');
    busy(btn, true);
    try {
      if (mode === 'login') await signInWithEmailAndPassword(auth, em, pw);
      else if (mode === 'register') {
        if (pw !== $('#pw2').value) { toast(L('Kata laluan tidak sepadan.', 'Passwords do not match.'), 'warn'); return; }
        await createUserWithEmailAndPassword(auth, em, pw);
      } else {
        await sendPasswordResetEmail(auth, em);
        toast(L('Pautan reset telah dihantar ke e-mel anda.', 'Reset link sent to your email.'));
        renderAuth('login');
      }
    } catch (err) { toast(authErr(err), 'bad'); }
    finally { busy(btn, false); }
  };
}
document.addEventListener('langchange', () => {
  if (S.user && S.company && $('.shell')) return renderShell();
  const [k, arg] = S.screen || [];
  if (k === 'onb') keepInputs(() => renderOnboarding(arg));
  else if (!S.user || k === 'auth') keepInputs(() => renderAuth(arg || 'login'));
});

function stopAll() {
  S.unsubs.forEach(u => u()); S.unsubs = [];
  if (S.viewUnsub) { S.viewUnsub(); S.viewUnsub = null; }
}

onAuthStateChanged(auth, async (u) => {
  S.user = u;
  stopAll();
  if (!u) return renderAuth(new URLSearchParams(location.search).get('register') ? 'register' : 'login');
  app.innerHTML = `<div class="loader"><span class="spin"></span></div>`;
  try {
    const [meS, plS, supS] = await Promise.all([
      getDoc(doc(db, 'users', u.uid)), getDoc(doc(db, 'config', 'plans')).catch(() => null), getDoc(doc(db, 'config', 'super')).catch(() => null)
    ]);
    S.plans = plS?.exists() ? plS.data() : {};
    S.isSuper = isSuperUid(u.uid, supS?.exists() ? supS.data() : null);
    const asCid = new URLSearchParams(location.search).get('cid');
    if (S.isSuper && asCid) {
      // Mod sokongan: Super Admin masuk ke syarikat pelanggan
      S.me = { role: 'admin', cid: asCid, perm: 'owner', support: true };
      S.cid = asCid;
      return startApp();
    }
    if (!meS.exists()) return renderOnboarding();
    S.me = meS.data();
    if (S.me.role === 'worker') { location.href = '/worker'; return; }
    if (S.me.role !== 'admin') { await signOut(auth); return; }
    S.cid = S.me.cid;
    startApp();
  } catch (e) {
    console.error(e);
    app.innerHTML = `<div class="blocked"><div class="card"><p>${L('Gagal memuatkan data.', 'Failed to load data.')}</p><p class="xs muted">${esc(e.code || e.message)}</p>
      <button class="btn btn-ghost" id="lo">${L('Log Keluar', 'Log Out')}</button></div></div>`;
    $('#lo').onclick = () => signOut(auth);
  }
});

// ================================================================ ONBOARDING
function suggestCode(name) {
  const w = name.toUpperCase().replace(/[^A-Z ]/g, '').split(/\s+/).filter(Boolean);
  let c = w.length >= 2 ? w.map(x => x[0]).join('') : (w[0] || '');
  return c.slice(0, 4).padEnd(3, 'X').slice(0, 6);
}
function renderOnboarding(extra = false) {
  S.screen = ['onb', extra];
  const td = Number(S.plans.trialDays || 14);
  app.innerHTML = `
  <div class="login-wrap">
    <form class="login-card" id="of" style="max-width:460px">
      <div class="row between"><span class="badge b-ok">${L(`Percubaan percuma ${td} hari`, `${td}-day free trial`)}</span>${langBtn()}</div>
      <div class="login-brand" style="margin-top:.8rem">
        <span class="logo-lg logo-ini">${icon('building', 38)}</span>
        <h2>${L('Daftar Syarikat Anda', 'Register Your Company')}</h2>
        <p class="muted small">${esc(S.user.email || '')}</p>
      </div>
      <div class="field"><label class="lbl">${L('Nama syarikat / perniagaan', 'Company / business name')} *</label>
        <input class="input" id="cn" required maxlength="80"></div>
      <div class="field"><label class="lbl">${L('Kod syarikat (2–6 huruf)', 'Company code (2–6 letters)')} *</label>
        <input class="input id-input" id="cc" required maxlength="6" pattern="[A-Za-z]{2,6}">
        <p class="xs muted" id="ccMsg">${L('Kod ini menjadi awalan ID pekerja, cth: KOD001. Tidak boleh ditukar.', 'This becomes the staff ID prefix, e.g. CODE001. Cannot be changed.')}</p></div>
      <div class="field"><label class="lbl">${L('E-mel syarikat', 'Company email')} *</label>
        <input class="input" id="cp" type="email" required maxlength="120" value="${esc(S.user.email || '')}"></div>
      <label class="check small" style="margin:.2rem 0 .8rem;align-items:flex-start"><input type="checkbox" id="obTerms" required>
        <span>${L('Saya bersetuju dengan <a href="/privasi.html" target="_blank">Terma & Notis Privasi</a>, dan akan mendapatkan persetujuan pekerja untuk data kehadiran (GPS, swafoto) & gaji.', 'I agree to the <a href="/privasi.html" target="_blank">Terms & Privacy Notice</a>, and will obtain staff consent for attendance (GPS, selfie) & payroll data.')}</span></label>
      <button class="btn btn-primary btn-block" id="ob" type="submit">${L('Mula Sekarang', 'Get Started')}</button>
      <p class="center small" style="margin-top:1rem">${extra ? `<button type="button" class="link-btn" id="back">← ${L('Kembali', 'Back')}</button> · ` : ''}${S.isSuper ? `<a href="/superadmin.html">Super Admin</a> · ` : ''}<button type="button" class="link-btn" id="lo">${L('Log keluar', 'Log out')}</button></p>
    </form>
  </div>`;
  let manual = false, tmr = 0, okCode = false;
  const cn = $('#cn'), cc = $('#cc'), msg = $('#ccMsg');
  const check = async () => {
    const v = cc.value.trim().toUpperCase();
    okCode = false;
    if (!/^[A-Z]{2,6}$/.test(v)) { msg.textContent = L('Gunakan 2–6 huruf sahaja.', 'Use 2–6 letters only.'); msg.style.color = 'var(--bad)'; return; }
    const s = await getDoc(doc(db, 'companyCodes', v));
    if (s.exists()) { msg.textContent = L(`Kod ${v} sudah digunakan. Cuba kod lain.`, `Code ${v} is taken. Try another.`); msg.style.color = 'var(--bad)'; }
    else { okCode = true; msg.textContent = L(`✓ Kod ${v} boleh digunakan. ID pekerja: ${v}001, ${v}002 …`, `✓ Code ${v} is available. Staff IDs: ${v}001, ${v}002 …`); msg.style.color = 'var(--ok)'; }
  };
  cn.oninput = () => { if (!manual) { cc.value = suggestCode(cn.value); clearTimeout(tmr); tmr = setTimeout(check, 400); } };
  cc.oninput = () => { manual = true; cc.value = cc.value.toUpperCase().replace(/[^A-Z]/g, ''); clearTimeout(tmr); tmr = setTimeout(check, 400); };
  $('#lo').onclick = () => signOut(auth);
  $('#back') && ($('#back').onclick = () => startApp());
  $('#of').onsubmit = async (e) => {
    e.preventDefault();
    await check();
    if (!okCode) return toast(L('Sila pilih kod syarikat yang sah.', 'Please choose a valid company code.'), 'warn');
    const btn = $('#ob'); busy(btn, true);
    try {
      const code = cc.value.trim().toUpperCase();
      const name = cn.value.trim();
      const newRef = doc(collection(db, 'companies'));
      const expiry = Timestamp.fromMillis(Date.now() + td * 86400000 - 120000);
      const b = writeBatch(db);
      let ref = '';
      try { ref = (localStorage.getItem('pa_ref') || '').toUpperCase().slice(0, 20); } catch {}
      b.set(newRef, {
        name, code, email: $('#cp').value.trim(), phone: '', termsAt: serverTimestamp(), termsVer: '2026-11', ownerUid: S.user.uid, ownerEmail: S.user.email || '', ref,
        logo: '', address: '', ssm: '', color: '#d9b44a',
        status: 'trial', plan: 'trial', expiry, createdAt: serverTimestamp(), seq: 0, workerCount: 0,
        settings: { workStart: '09:00', workEnd: '18:00', grace: 10, workDays: [1, 2, 3, 4, 5], selfie: true, oneDevice: false },
        departments: [], allowanceTemplates: []
      });
      b.set(doc(db, 'companyCodes', code), { cid: newRef.id, name, logo: '', color: '#d9b44a' });
      if (extra) {
        const cids = [...new Set([...(S.me.cids || [S.me.cid]), newRef.id])];
        b.update(doc(db, 'users', S.user.uid), { cid: newRef.id, cids });
        S.me = { ...S.me, cid: newRef.id, cids };
      } else {
        b.set(doc(db, 'users', S.user.uid), { role: 'admin', cid: newRef.id, cids: [newRef.id], email: S.user.email || '', createdAt: serverTimestamp() });
        S.me = { role: 'admin', cid: newRef.id, cids: [newRef.id] };
      }
      await b.commitFull();
      S.cid = newRef.id;
      stopAll();
      toast(L('Syarikat berjaya didaftarkan!', 'Company registered!'));
      startApp();
    } catch (err) { console.error(err); toast(authErr(err), 'bad', 5000); busy(btn, false); }
  };
  applyLang();
}

// ================================================================ APP
const perm = () => S.me?.perm || 'owner';
const isOwner = () => perm() === 'owner';
const isSupervisor = () => perm() === 'supervisor';
function logAct(action, detail = '') {
  if (!S.cid) return;
  addDoc(sub('logs'), {
    uid: S.user.uid, email: S.user.email || '', action, detail: String(detail).slice(0, 300),
    at: serverTimestamp(), support: !!S.me?.support
  }).catch(() => {});
}

function startApp() {
  stopAll();
  let first = true;
  S.unsubs.push(onSnapshot(cRef(), (s) => {
    S.company = s.data();
    applyBrand(S.company);
    if (first) { first = false; renderShell(); checkPayReturn(); if (!S.me.support) refreshPush(S.cid, S.user.uid, { role: 'admin', email: S.user.email || '', perm: perm() }); }
    else { updateBrandBits(); checkPaywall(); }
  }, err => toast(authErr(err), 'bad')));
  S.unsubs.push(onSnapshot(sub('workers'), (s) => {
    S.workers = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => a.id.localeCompare(b.id));
    if (S.view === 'workers') renderWorkerList();
  }));
  S.unsubs.push(onSnapshot(query(sub('requests'), where('status', '==', 'pending')), (s) => {
    S.pending = s.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }))
      .sort((a, b) => (toDate(a.createdAt)?.getTime() || 0) - (toDate(b.createdAt)?.getTime() || 0));
    updatePendingBadge();
    if (S.view === 'approvals') drawApprovals();
  }));
  S.unsubs.push(onSnapshot(sub('locations'), (s) => {
    S.locations = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    if (S.view === 'locations') viewLocations();
  }));
}

const NAV = () => [
  ['dashboard', 'home', L('Dashboard', 'Dashboard')],
  ['workers', 'users', L('Pekerja', 'Staff')],
  ['roster', 'cal', L('Syif & Jadual', 'Shifts & Roster')],
  ['approvals', 'check', L('Kelulusan (Cuti/OT)', 'Approvals (Leave/OT)')],
  ['claims', 'doc', L('Tuntutan', 'Claims')],
  ['payroll', 'money', L('Gaji', 'Payroll')],
  ['finance', 'gear', L('Tetapan Kewangan', 'Finance Settings')],
  ['hr', 'shield', L('Fail HR', 'HR Files')],
  ['locations', 'pin', L('Lokasi', 'Locations')],
  ['reports', 'chart', L('Laporan', 'Reports')],
  ['news', 'bell', L('Pengumuman', 'Announcements')],
  ['settings', 'gear', L('Tetapan', 'Settings')],
  ['billing', 'card', L('Langganan', 'Subscription')]
].filter(([k]) => !isSupervisor() || ['dashboard', 'roster', 'approvals', 'claims', 'tasks', 'reports', 'news'].includes(k))
 .filter(([k]) => k !== 'billing' || isOwner());

function renderShell() {
  S.screen = ['shell'];
  const c = S.company;
  app.innerHTML = `
  <div class="shell">
    <aside class="side" id="side">
      <div class="side-brand"><span data-brand-logo>${logoHtml(c)}</span>
        <div><div class="nm" data-brand-name>${esc(c.name)}</div><div class="xs" style="opacity:.7">${esc(c.code)} · ${S.me.support ? 'Super Admin' : ({ owner: L('Pemilik', 'Owner'), manager: L('Pengurus', 'Manager'), supervisor: L('Penyelia', 'Supervisor') })[perm()]}</div></div></div>
      ${S.me.support ? `<div style="background:var(--warn-soft);color:var(--warn);padding:.5rem 1rem;font-size:.8rem;font-weight:700;border-top:1px solid var(--line);border-bottom:1px solid var(--line)">${L('MOD SOKONGAN', 'SUPPORT MODE')} · <a href="/superadmin.html" style="color:var(--warn)">${L('Kembali', 'Back')}</a></div>` : ''}
      ${isOwner() && !S.me.support ? `<div style="padding:.5rem .8rem"><select class="input" id="coSwitch" style="font-size:.85rem;padding:.4rem .6rem;min-height:38px"></select></div>` : ''}
      <nav>${NAV().map(([k, ic, t]) => `<button data-v="${k}">${icon(ic)}<span class="grow">${t}</span>${k === 'approvals' ? '<span class="badge b-warn hide" id="pendBadge"></span>' : ''}</button>`).join('')}</nav>
      <div class="side-foot">
        <div class="sf-mail" title="${esc(S.user.email || '')}">${esc(S.user.email || '')}</div>
        <div class="sf-row"><button class="btn btn-sm btn-ghost" id="manBtn">📘 ${L('Manual', 'Manual')}</button>${installBtn('btn btn-sm btn-soft')}</div>
        ${S.isSuper && !S.me.support ? `<a class="btn btn-sm btn-primary" href="/superadmin.html" style="width:100%">⚙️ Super Admin</a>` : ''}
        <div class="sf-row">${langBtn()}<button class="btn btn-sm btn-ghost" id="lo">${icon('out', 15)} ${L('Keluar', 'Logout')}</button></div>
      </div>
    </aside>
    <div class="side-bg" id="sideBg"></div>
    <div class="main">
      <header class="topbar">
        <button class="icon-btn menu-btn" id="menuBtn">${icon('menu', 22)}</button>
        <h1 id="vTitle"></h1>
        <span id="subBadge"></span>
        <span class="ver">v${APP_VERSION}</span>
        ${bellHtml('icon-btn')}
      </header>
      <div class="content"><div class="pghero no-print"><div class="tag" id="vTag"></div><h2 class="gold-h" id="vH"></h2><p class="sub" id="vSub"></p></div><div id="view"></div></div>
    </div>
  </div>`;
  $$('.side nav button').forEach(b => b.onclick = () => { go(b.dataset.v); closeSide(); });
  $('#menuBtn').onclick = () => { $('#side').classList.add('open'); $('#sideBg').classList.add('open'); };
  $('#sideBg').onclick = closeSide;
  $('#lo').onclick = async () => { if (await confirmBox(L('Log keluar sekarang?', 'Log out now?'))) signOut(auth); };
  updateBrandBits();
  $('#manBtn') && ($('#manBtn').onclick = () => manualModal('admin', ADMIN_TOPIC[S.view] ?? 0));
  if (!$('#helpFab')) { const f = document.createElement('button'); f.id = 'helpFab'; f.className = 'help-fab'; f.type = 'button'; f.title = 'Manual'; f.setAttribute('aria-label', 'Manual'); f.textContent = '?'; f.onclick = () => manualModal('admin', ADMIN_TOPIC[S.view] ?? 0); document.body.appendChild(f); }
  if (!S.me?.support) manualFirstTime('admin');
  if (S._inboxFor !== S.cid + S.user.uid) { S._inboxFor = S.cid + S.user.uid; startInbox(db, S.cid, ['admins'], S.user.uid); } else bindBell();
  updatePendingBadge();
  if (!NAV().some(n => n[0] === S.view)) S.view = 'dashboard';
  go(S.view);
  checkPaywall();
  initSwitcher();
}

// Tukar antara syarikat (pemilik yang ada lebih dari satu syarikat)
async function initSwitcher() {
  const sel = $('#coSwitch'); if (!sel) return;
  const ids = [...new Set([...(S.me.cids || []), S.cid])];
  const docs = await Promise.all(ids.map(id => getDoc(doc(db, 'companies', id)).then(s => s.exists() ? { id, name: s.data().name } : null).catch(() => null)));
  sel.innerHTML = docs.filter(Boolean).map(d => `<option value="${d.id}" ${d.id === S.cid ? 'selected' : ''}>${esc(d.name)}</option>`).join('')
    + `<option value="__new">+ ${L('Tambah syarikat lain', 'Add another company')}</option>`;
  sel.onchange = async () => {
    if (sel.value === '__new') { stopAll(); S.company = null; return renderOnboarding(true); }
    try {
      await updateDoc(doc(db, 'users', S.user.uid), { cid: sel.value, cids: ids });
      S.me = { ...S.me, cid: sel.value, cids: ids }; S.cid = sel.value; S.view = 'dashboard';
      startApp();
    } catch (e) { toast(authErr(e), 'bad'); }
  };
}
function updatePendingBadge() {
  const b = $('#pendBadge'); if (!b) return;
  b.textContent = S.pending.length;
  b.classList.toggle('hide', !S.pending.length);
}
function closeSide() { $('#side')?.classList.remove('open'); $('#sideBg')?.classList.remove('open'); }
function updateBrandBits() {
  const c = S.company; if (!c) return;
  $$('[data-brand-name]').forEach(e => e.textContent = c.name);
  $$('[data-brand-logo]').forEach(e => e.innerHTML = logoHtml(c));
  const sb = $('#subBadge');
  if (sb) {
    const d = daysLeft(c);
    sb.innerHTML = isExpired(c) ? `<span class="badge b-bad">${L('Tamat', 'Expired')}</span>`
      : c.status === 'trial' ? `<span class="badge b-warn">${L('Percubaan', 'Trial')}: ${d} ${L('hari', 'days')}</span>`
      : d <= 7 ? `<span class="badge b-warn">${d} ${L('hari lagi', 'days left')}</span>` : '';
  }
  // Jalur peringatan langganan hampir tamat (untuk pemilik / pengurus)
  $('#expBanner')?.remove();
  const d = daysLeft(c);
  if (!isExpired(c) && d <= 7 && !isSupervisor() && !S.me?.support && $('#view')) {
    const el = document.createElement('div');
    el.id = 'expBanner'; el.className = 'card'; el.style.cssText = 'border-color:var(--warn);background:var(--warn-soft);display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-bottom:12px';
    el.innerHTML = `<span>⏰ ${c.status === 'trial' ? L(`Tempoh percubaan tamat dalam <b>${d} hari</b>.`, `Your trial ends in <b>${d} days</b>.`) : L(`Langganan tamat dalam <b>${d} hari</b>.`, `Subscription ends in <b>${d} days</b>.`)} ${L('Pekerja tidak boleh punch selepas tamat.', 'Staff cannot punch after it ends.')}</span>
      <button class="btn btn-sm btn-primary" id="expPay">${L('Bayar sekarang', 'Pay now')}</button>`;
    $('#view').insertAdjacentElement('beforebegin', el);
    $('#expPay').onclick = () => go('billing');
  }
}

function go(v) {
  if (S.viewUnsub) { S.viewUnsub(); S.viewUnsub = null; }
  S.viewToken = null;
  S.view = v;
  $$('.side nav button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  const t = NAV().find(n => n[0] === v);
  $('#vTitle').textContent = t ? t[2] : '';
  const H = {
    dashboard: [L('Kehadiran hari ini.', "Today's attendance."), fmtDate(todayStr(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })],
    workers: [L('Senarai pekerja.', 'Your staff.'), L('Tambah pekerja, elaun (+), potongan & kad pekerja.', 'Add staff, allowances (+), deductions & staff cards.')],
    roster: [L('Syif & jadual.', 'Shifts & roster.'), L('Templat syif dan jadual mingguan setiap pekerja.', 'Shift templates and each staff weekly roster.')],
    approvals: [L('Kelulusan.', 'Approvals.'), L('Cuti, OT (masuk slip gaji), pembetulan punch, pendahuluan & tukar syif.', 'Leave, OT (goes to payslip), punch fixes, advances & shift swaps.')],
    claims: [L('Tuntutan pekerja.', 'Staff claims.'), L('Borang tuntutan bulanan — dokumen kelulusan berasingan, tidak masuk slip gaji.', 'Monthly claim forms — separate approval document, not in the payslip.')],
    tasks: [L('Tugasan harian.', 'Daily tasks.'), L('Beri tugasan dan semak yang sudah siap.', 'Assign tasks and check what is done.')],
    finance: [L('Tetapan kewangan.', 'Finance settings.'), L('Kadar caruman, potongan, elaun, OT & PCB.', 'Contribution rates, deductions, allowances, OT & PCB.')],
    payroll: [L('Gaji pekerja.', 'Payroll.'), L('Jana, semak, kunci & terbit slip gaji.', 'Generate, review, lock & publish payslips.')],
    hr: [L('Fail HR.', 'HR files.'), L('Dokumen, amaran, prestasi, aset, pinjaman & onboarding.', 'Documents, warnings, reviews, assets, loans & onboarding.')],
    locations: [L('Lokasi kerja.', 'Work locations.'), L('Cawangan, geofence, kod QR & mod kiosk.', 'Branches, geofence, QR codes & kiosk mode.')],
    reports: [L('Laporan.', 'Reports.'), L('Kehadiran, cuti, lewat & OT — Excel / PDF.', 'Attendance, leave, lateness & OT — Excel / PDF.')],
    news: [L('Pengumuman.', 'Announcements.'), L('Mesej & undian kepada semua pekerja.', 'Messages & polls to all staff.')],
    settings: [L('Tetapan.', 'Settings.'), L('Profil syarikat, waktu kerja, cuti & admin.', 'Company profile, work hours, leave & admins.')],
    billing: [L('Langganan.', 'Subscription.'), L('Pakej, bayaran & kod promo.', 'Plans, payments & promo codes.')]
  }[v] || [t ? t[2] + '.' : '', ''];
  $('#vTag').textContent = '✦ ' + (S.company?.name || '');
  $('#vH').textContent = H[0];
  $('#vSub').textContent = H[1];
  ({ dashboard: viewDashboard, workers: viewWorkers, locations: viewLocations, reports: viewReports,
     news: viewNews, settings: viewSettings, finance: () => { $('#view').innerHTML = '<div id="payBody"></div>'; drawPaySettings(); }, billing: viewBilling, roster: viewRoster, approvals: viewApprovals, payroll: viewPayroll, tasks: viewTasks, hr: viewHR, claims: viewClaims })[v]();
  window.scrollTo(0, 0);
}

// ================================================================ PAYWALL
function checkPaywall() {
  $('#paywall')?.remove();
  if (!isExpired(S.company) || S.me.support) return;
  // Super Admin tidak disekat — hanya peringatan (pekerja tetap tidak boleh punch sehingga dilanjutkan)
  if (S.isSuper) { toast(L('Langganan syarikat ini tamat. Lanjutkan di Super Admin → Syarikat supaya pekerja boleh punch.', 'This company\'s subscription has expired. Extend it in Super Admin → Companies so staff can punch.'), 'warn', 8000); return; }
  const el = document.createElement('div');
  el.className = 'paywall'; el.id = 'paywall';
  el.innerHTML = `<div class="card">
    <div class="row" style="margin-bottom:.6rem">${logoHtml(S.company)}<div><h3 style="margin:0">${esc(S.company.name)}</h3>
      <span class="badge b-bad">${S.company.status === 'suspended' ? L('Digantung', 'Suspended') : L('Langganan tamat', 'Subscription expired')}</span></div></div>
    <p>${S.company.status === 'suspended'
      ? L('Akaun syarikat anda telah digantung. Sila hubungi kami untuk bantuan.', 'Your company account is suspended. Please contact us.')
      : L('Sila bayar langganan untuk terus menggunakan sistem. Pekerja anda tidak boleh punch sehingga langganan aktif semula.', 'Please renew your subscription to continue. Your staff cannot punch until it is active again.')}</p>
    ${S.company.status !== 'suspended' ? `<div id="pwPlans" style="margin-top:1rem"></div>` : ''}
    <div class="row" style="justify-content:flex-end;margin-top:1rem"><button class="btn btn-ghost" id="pwLo">${icon('out', 16)} ${L('Log Keluar', 'Log Out')}</button></div>
  </div>`;
  document.body.appendChild(el);
  $('#pwLo').onclick = () => signOut(auth);
  if ($('#pwPlans')) renderPlans($('#pwPlans'));
}

function renderPlans(box) {
  const p = S.plans || {};
  const items = [
    ['monthly', L('Bulanan', 'Monthly'), 1, p.monthly],
    ['sixMonth', L('6 Bulan', '6 Months'), 6, p.sixMonth],
    ['yearly', L('Tahunan', 'Yearly'), 12, p.yearly]
  ].filter(x => Number(x[3]) > 0);
  if (!items.length) { box.innerHTML = `<div class="empty small">${L('Pakej belum ditetapkan. Sila hubungi kami.', 'Plans not set yet. Please contact us.')}</div>`; return; }
  box.innerHTML = `<div class="plans">${items.map(([k, t, m, pr], i) => `
    <div class="plan ${i === items.length - 1 ? 'best' : ''}">
      ${i === items.length - 1 && items.length > 1 ? `<span class="badge b-brand">${L('Paling jimat', 'Best value')}</span>` : ''}
      <div class="bold" style="margin-top:.3rem">${t}</div>
      <div class="price">${S.promo ? `<s class="small muted">${money(pr)}</s> ${money(pr * (100 - S.promo.value) / 100)}` : money(pr)}</div>
      <div class="xs muted">≈ ${money(pr / m)} / ${L('bulan', 'month')}</div>
      <button class="btn btn-primary btn-block" style="margin-top:.7rem" data-plan="${k}">${L('Bayar', 'Pay')}</button>
    </div>`).join('')}</div>
    <p class="xs muted center" style="margin-top:.6rem">${L('Bayaran selamat melalui FPX / kad.', 'Secure payment via FPX / card.')}</p>`;
  $$('[data-plan]', box).forEach(b => b.onclick = async () => {
    busy(b, true);
    try {
      const r = await call('pa_createBill', { plan: b.dataset.plan, promo: S.promo?.code || '' });
      if (r?.url) location.href = r.url; else throw new Error('No URL');
    } catch (e) { toast(L('Gagal memulakan bayaran: ', 'Failed to start payment: ') + (e.message || e), 'bad', 5000); busy(b, false); }
  });
}

async function checkPayReturn() {
  const id = new URLSearchParams(location.search).get('pay');
  if (!id) return;
  history.replaceState(null, '', location.pathname);
  try {
    const r = await call('pa_checkPayment', { id });
    if (r?.status === 'paid') toast(L('Bayaran berjaya! Langganan telah dikemas kini.', 'Payment successful! Subscription updated.'), 'ok', 5000);
    else toast(L('Bayaran belum disahkan. Jika anda sudah bayar, semak semula sebentar lagi.', 'Payment not confirmed yet. If you have paid, check again shortly.'), 'warn', 6000);
  } catch { /* abaikan */ }
}

// ================================================================ DASHBOARD
function viewDashboard() {
  const v = $('#view');
  const t = todayStr();
  v.innerHTML = `
    <div class="row between" style="margin-bottom:.8rem">
      <span></span>
      <div class="row"><button class="btn btn-ok btn-sm" id="waSum">${icon('chat', 16)} ${L('Kongsi ringkasan', 'Share summary')}</button>
      <button class="btn btn-soft btn-sm" data-goto="reports">${icon('chart', 16)} ${L('Laporan', 'Reports')}</button></div>
    </div>
    <div class="stats" id="dStats"></div>
    <div class="cgrid" style="align-items:start">
      <div class="card"><div class="card-head"><h3>${L('Aktiviti terkini', 'Latest activity')}</h3></div><div id="dAct"></div></div>
      <div class="card"><div class="card-head"><h3>${L('Belum hadir', 'Not yet in')}</h3></div><div id="dAbs"></div></div>
    </div>
    <div class="cgrid" style="align-items:start;margin-top:1rem">
      <div class="card"><h3>${L('Kehadiran 14 hari', 'Attendance, last 14 days')}</h3><div id="dTrend"><div class="loader" style="min-height:100px"><span class="spin"></span></div></div></div>
      <div class="card"><h3>${L('Peringatan', 'Reminders')}</h3><div id="dRem"><div class="loader" style="min-height:100px"><span class="spin"></span></div></div></div>
    </div>
    <div class="cgrid" style="align-items:start;margin-top:1rem">
      <div class="card"><h3>${L('Kehadiran terbaik bulan ini', 'Best attendance this month')}</h3><div id="dRank"></div></div>
      <div class="card"><h3>${L('Ramalan kakitangan 14 hari', 'Staffing forecast, 14 days')}</h3><div id="dFc"></div></div>
    </div>`;
  $('#waSum').onclick = () => {
    const st = S.dashStats; if (!st) return;
    const txt = `*${S.company.name}* — ${L('Ringkasan kehadiran', 'Attendance summary')} ${fmtDate(t)}
${L('Hadir', 'Present')}: ${st.present}/${st.active}
${L('Lewat', 'Late')}: ${st.late}
${L('Bercuti', 'On leave')}: ${st.leave}
${L('Belum hadir', 'Not in')}: ${st.absent.length}${st.absent.length ? '\n- ' + st.absent.join('\n- ') : ''}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(txt)}`, '_blank');
  };
  dashExtras();
  $$('[data-goto]').forEach(b => b.onclick = () => go(b.dataset.goto));
  if (!S.workers.length && !S.locations.length) {
    $('#dAct').innerHTML = `<div class="empty">${L('Mula dengan menambah lokasi dan pekerja.', 'Start by adding locations and staff.')}<br><br>
      <button class="btn btn-primary btn-sm" data-goto2="locations">${icon('pin', 16)} ${L('Tambah Lokasi', 'Add Location')}</button>
      <button class="btn btn-primary btn-sm" data-goto2="workers">${icon('users', 16)} ${L('Tambah Pekerja', 'Add Staff')}</button></div>`;
    $$('[data-goto2]').forEach(b => b.onclick = () => go(b.dataset.goto2));
  }
  let roster = {}, todayLeave = {};
  const token = (S.viewToken = {});
  Promise.all([
    loadRoster(db, S.cid, t, t).then(r => { roster = r; }).catch(() => {}),
    getDocs(query(sub('requests'), where('status', '==', 'approved'))).then(s => {
      s.docs.map(d => d.data()).filter(r => r.kind === 'leave' && r.from <= t && (r.to || r.from) >= t)
        .forEach(r => { todayLeave[r.workerId] = r; });
    }).catch(() => {})
  ]).then(() => {
  if (S.viewToken !== token) return;
  S.viewUnsub = onSnapshot(query(sub('attendance'), where('date', '==', t)), (snap) => {
    const recs = snap.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }));
    const active = S.workers.filter(w => w.active !== false);
    const byUid = {};
    recs.forEach(r => (byUid[r.uid] = byUid[r.uid] || []).push(r));
    let present = 0, late = 0, onBreak = 0, out = 0;
    const presentIds = new Set();
    Object.values(byUid).forEach(list => {
      const w = S.workers.find(x => x.id === list[0].workerId);
      const s = summarizeDay(list, lateSettings(S.company, resolveDay(S.company, w, t, roster[t]?.[list[0].workerId])), t);
      if (s.firstIn) { present++; presentIds.add(list[0].workerId); }
      if (s.lateMin) late++;
      if (s.onBreak) onBreak++;
      if (s.lastType === 'out') out++;
    });
    const onLeave = active.filter(w => todayLeave[w.id] && !presentIds.has(w.id));
    S.dashStats = { present, late, active: active.length, leave: onLeave.length, absent: [] };
    const absent = active.filter(w => !presentIds.has(w.id) && !todayLeave[w.id]
      && resolveDay(S.company, w, t, roster[t]?.[w.id]).type === 'work');
    S.dashStats.absent = absent.map(w => w.name);
    $('#dStats').innerHTML = `
      <div class="stat"><div class="n">${active.length}</div><div class="t">${L('Pekerja aktif', 'Active staff')}</div></div>
      <div class="stat ok"><div class="n">${present}</div><div class="t">${L('Hadir', 'Present')}</div></div>
      <div class="stat warn"><div class="n">${late}</div><div class="t">${L('Lewat', 'Late')}</div></div>
      <div class="stat bad"><div class="n">${absent.length}</div><div class="t">${L('Belum hadir', 'Not in')}</div></div>
      <div class="stat info"><div class="n">${onBreak}</div><div class="t">${L('Sedang rehat', 'On break')}</div></div>
      <div class="stat"><div class="n">${out}</div><div class="t">${L('Sudah keluar', 'Clocked out')}</div></div>
      <div class="stat info"><div class="n">${onLeave.length}</div><div class="t">${L('Bercuti', 'On leave')}</div></div>
      <div class="stat warn" style="cursor:pointer" data-goto3="approvals"><div class="n">${S.pending.length}</div><div class="t">${L('Menunggu kelulusan', 'Pending approval')}</div></div>`;
    $$('[data-goto3]').forEach(b => b.onclick = () => go('approvals'));
    if (S.workers.length || recs.length) {
      const sorted = recs.sort((a, b) => (toDate(b.ts)?.getTime() || 0) - (toDate(a.ts)?.getTime() || 0)).slice(0, 60);
      $('#dAct').innerHTML = sorted.length ? `<div class="table-wrap"><table>
        <thead><tr><th>${L('Masa', 'Time')}</th><th>${L('Pekerja', 'Staff')}</th><th>${L('Jenis', 'Type')}</th><th>${L('Lokasi', 'Location')}</th><th></th></tr></thead>
        <tbody>${sorted.map(r => `<tr>
          <td class="bold">${fmtTime(r.ts)}</td>
          <td>${esc(r.name)}<div class="xs muted mono">${esc(r.workerId)}</div></td>
          <td><span class="badge ${r.type === 'in' ? 'b-ok' : r.type === 'out' ? 'b-bad' : 'b-warn'}">${TYPE_LABEL[r.type]()}</span></td>
          <td class="small">${esc(r.locName || '-')}<div class="xs muted">${METHOD_LABEL[r.method || 'button']()}${r.dist != null ? ' · ' + r.dist + ' m' : ''}
            ${r.lat != null ? ` · <a href="${mapLink(r.lat, r.lng)}" target="_blank" rel="noopener">${L('Peta', 'Map')}</a>` : ''}</div></td>
          <td>${r.selfie ? `<img class="thumb" src="${r.selfie}" data-img="${r.id}" alt="">` : r.hasSelfie ? `<button class="btn btn-sm btn-ghost" data-img="${r.id}">📷</button>` : ''}</td>
        </tr>`).join('')}</tbody></table></div>` : `<div class="empty">${L('Belum ada punch hari ini.', 'No punches yet today.')}</div>`;
      $$('[data-img]').forEach(im => im.onclick = () => {
        const r = recs.find(x => x.id === im.dataset.img);
        showSelfie(r);
      });
    }
    $('#dAbs').innerHTML = absent.length ? `<ul class="timeline">${absent.map(w =>
      `<li><span class="dot d-out"></span><span class="grow">${esc(w.name)}</span><span class="xs muted mono">${esc(w.id)}</span></li>`).join('')}</ul>`
      : `<div class="empty small">${active.length ? L('Semua pekerja yang bertugas sudah hadir 🎉', 'Everyone on duty is in 🎉') : L('Tiada pekerja aktif.', 'No active staff.')}</div>`;
  }, err => toast(authErr(err), 'bad'));
  });
}

async function showSelfie(r) {
  let src = r.selfie;
  if (!src) {
    try { const s = await getDoc(doc(db, 'companies', S.cid, 'selfies', r.id)); src = s.exists() ? s.data().selfie : ''; } catch {}
  }
  modal({
    title: `${esc(r.name)} · ${TYPE_LABEL[r.type]?.() || r.type} ${fmtTime(r.ts)}`,
    body: src ? `<img src="${src}" style="width:100%;border-radius:12px">` : `<div class="empty">${L('Tiada gambar.', 'No photo.')}</div>`
  });
}

// ================================================================ PEKERJA
function viewWorkers() {
  $('#view').innerHTML = `
  <div class="card">
    <div class="card-head">
      <input class="input" id="wq" style="max-width:280px" placeholder="${L('Cari nama / ID…', 'Search name / ID…')}">
      <div class="row"><button class="btn btn-ghost" id="impW">${icon('dl', 18)} ${L('Import Excel', 'Import Excel')}</button>
      <button class="btn btn-ghost" id="cardsAll">${icon('qr', 18)} ${L('Kad semua', 'All cards')}</button>
      <button class="btn btn-primary" id="addW">${icon('plus', 18)} ${L('Tambah Pekerja', 'Add Staff')}</button></div>
    </div>
    <div id="wList"></div>
  </div>`;
  $('#addW').onclick = () => workerForm(null);
  $('#impW').onclick = importWorkers;
  $('#cardsAll').onclick = () => printCards(S.workers.filter(w => w.active !== false));
  $('#wq').oninput = renderWorkerList;
  renderWorkerList();
}

function renderWorkerList() {
  const box = $('#wList'); if (!box) return;
  const q = ($('#wq')?.value || '').toLowerCase();
  const list = S.workers.filter(w => !q || (w.name || '').toLowerCase().includes(q) || w.id.toLowerCase().includes(q));
  if (!S.workers.length) {
    box.innerHTML = `<div class="empty">${L('Belum ada pekerja. Tekan "Tambah Pekerja" untuk mula.', 'No staff yet. Tap "Add Staff" to start.')}</div>`;
    return;
  }
  const locName = id => S.locations.find(l => l.id === id)?.name || L('Mana\u2011mana', 'Any');
  box.innerHTML = `<div class="table-wrap"><table>
    <thead><tr><th>ID</th><th>${L('Nama', 'Name')}</th><th>${L('Jawatan', 'Position')}</th><th>${L('Lokasi', 'Location')}</th><th>${L('Status', 'Status')}</th><th></th></tr></thead>
    <tbody>${list.map(w => `<tr>
      <td class="mono bold">${esc(w.id)}</td>
      <td><div class="row" style="flex-wrap:nowrap;gap:.5rem">${w.photo ? `<img class="avatar" src="${esc(w.photo)}" alt="">` : `<span class="avatar">${esc((w.name || '?').trim()[0] || '?').toUpperCase()}</span>`}<div>${esc(w.name)}${w.empType === 'part' ? ` <span class="badge b-info">${L('Separuh masa', 'Part-time')}</span>` : ''}<div class="xs muted">${esc(w.phone || '')}</div></div></div></td>
      <td class="small">${esc(w.position || '-')}<div class="xs muted">${esc(w.dept || '')}</div></td>
      <td class="small">${esc(locName(w.branchId))}</td>
      <td>${w.active === false ? `<span class="badge b-bad">${L('Tidak aktif', 'Inactive')}</span>` : `<span class="badge b-ok">${L('Aktif', 'Active')}</span>`}
        ${w.mustChangePin ? `<div class="xs muted">${L('Belum log masuk', 'Not logged in yet')}</div>` : ''}</td>
      <td class="right" style="white-space:nowrap">
        ${w.phone ? `<a class="btn btn-sm btn-ghost" title="WhatsApp" target="_blank" rel="noopener" href="https://wa.me/${String(w.phone).replace(/\D/g, '').replace(/^0/, '60')}">${icon('chat', 16)}</a>` : ''}
        <button class="btn btn-sm btn-primary" data-cal="${esc(w.id)}">${icon('cal', 16)} ${L('Kalendar', 'Calendar')}</button>
        ${w.active !== false ? `<button class="btn btn-sm btn-soft" data-cp="${esc(w.id)}" title="${L('Salin ID & PIN untuk dihantar kepada pekerja', 'Copy ID & PIN to send to the staff member')}">${icon('copy', 16)} ${L('Salin log masuk', 'Copy login')}</button>` : ''}
        <button class="btn btn-sm btn-ghost" data-ed="${esc(w.id)}">${L('Sunting', 'Edit')}</button>
        <button class="btn btn-sm btn-ghost" data-more="${esc(w.id)}">⋯</button>
      </td></tr>`).join('')}</tbody></table></div>
    <p class="xs muted" style="margin-top:.6rem">${list.length} / ${S.workers.length} ${L('pekerja', 'staff')}</p>`;
  $$('[data-ed]', box).forEach(b => b.onclick = () => workerForm(S.workers.find(w => w.id === b.dataset.ed)));
  $$('[data-cp]', box).forEach(b => b.onclick = (e) => copyLogin(S.workers.find(w => w.id === b.dataset.cp), e.currentTarget));
  $$('[data-cal]', box).forEach(b => b.onclick = () => staffCalendar(S.workers.find(w => w.id === b.dataset.cal)));
  $$('[data-more]', box).forEach(b => b.onclick = () => workerMenu(S.workers.find(w => w.id === b.dataset.more)));
}

function allowRow(a = {}, finance = false) {
  return `<div class="dyn-row${finance ? '' : ' ded'}" data-row="allow">
    <input class="input" data-k="name" ${finance ? '' : 'list="allowList"'} placeholder="${L('Nama elaun', 'Allowance name')}" value="${esc(a.name || '')}">
    <input class="input" data-k="amount" type="number" step="0.01" min="0" placeholder="RM" value="${a.amount ?? ''}">
    <select class="input" data-k="type">${opts(ALLOW_TYPES(), a.type || 'monthly')}</select>
    ${finance ? `<label class="check"><input type="checkbox" data-k="epf" ${a.epf ? 'checked' : ''}>${L('KWSP', 'EPF')}</label>
    <label class="check"><input type="checkbox" data-k="socso" ${a.socso ? 'checked' : ''}>${L('PERKESO', 'SOCSO')}</label>` : ''}
    <button type="button" class="icon-btn" data-del>✕</button>
  </div>`;
}
function dedRow(a = {}) {
  return `<div class="dyn-row ded" data-row="ded">
    <input class="input" data-k="name" list="dedList" placeholder="${L('Nama potongan', 'Deduction name')}" value="${esc(a.name || '')}">
    <input class="input" data-k="amount" type="number" step="0.01" min="0" placeholder="RM" value="${a.amount ?? ''}">
    <select class="input" data-k="type">${opts(DED_TYPES(), a.type || 'monthly')}</select>
    <button type="button" class="icon-btn" data-del>✕</button>
  </div>`;
}
function readRows(root, kind) {
  return $$(`[data-row="${kind}"]`, root).map(r => {
    const o = {};
    $$('[data-k]', r).forEach(i => { o[i.dataset.k] = i.type === 'checkbox' ? i.checked : i.value.trim(); });
    o.amount = Number(o.amount || 0);
    return o;
  }).filter(o => o.name);
}
function bindDyn(root) {
  root.addEventListener('click', e => { const d = e.target.closest('[data-del]'); if (d) d.closest('.dyn-row').remove(); });
}

function workerForm(w) {
  const isNew = !w; w = w || {};
  const c = S.company;
  const tpls = c.allowanceTemplates || [];
  const m = modal({
    title: isNew ? L('Tambah Pekerja', 'Add Staff') : `${L('Sunting', 'Edit')} · ${esc(w.id)}`,
    wide: true,
    body: `
    <form id="wf">
      <div class="sec-title">${L('Maklumat Peribadi', 'Personal Details')}</div>
      <div class="row" style="margin-bottom:.8rem;flex-wrap:nowrap">
        <div id="wPhP" class="avatar avatar-lg">${w.photo ? `<img src="${esc(w.photo)}" alt="">` : icon('user', 34)}</div>
        <div><input type="hidden" name="photo" id="wPh" value="${esc(w.photo || '')}">
          <div class="row"><label class="btn btn-sm btn-soft" style="margin:0">${icon('plus', 16)} ${L('Gambar pekerja', 'Staff photo')}<input type="file" accept="image/*" id="wPhF" hidden></label>
          <button type="button" class="btn btn-sm btn-ghost ${w.photo ? '' : 'hide'}" id="wPhX">${L('Buang', 'Remove')}</button></div>
          <div class="xs muted" style="margin-top:.3rem">${L('Pilihan. Dipaparkan dalam senarai pekerja & app pekerja.', 'Optional. Shown in the staff list & staff app.')}</div></div>
      </div>
      <div class="grid2">
        <div class="field"><label class="lbl">${L('Nama penuh', 'Full name')} *</label><input class="input" name="name" required value="${esc(w.name || '')}"></div>
        <div class="field"><label class="lbl">${L('No. IC / Pasport', 'IC / Passport no.')}</label><input class="input" name="ic" value="${esc(w.ic || '')}"></div>
        <div class="field"><label class="lbl">${L('No. telefon', 'Phone no.')}</label><input class="input" name="phone" inputmode="tel" value="${esc(w.phone || '')}"></div>
        <div class="field"><label class="lbl">${L('E-mel (pilihan)', 'Email (optional)')}</label><input class="input" name="email" type="email" value="${esc(w.email || '')}"></div>
        <div class="field"><label class="lbl">${L('Tarikh lahir', 'Date of birth')}</label><input class="input" name="dob" type="date" value="${esc(w.dob || '')}"></div>
      </div>
      <div class="sec-title">${L('Pekerjaan', 'Employment')}</div>
      <div class="grid2">
        <div class="field"><label class="lbl">${L('Jawatan', 'Position')}</label><input class="input" name="position" value="${esc(w.position || '')}"></div>
        <div class="field"><label class="lbl">${L('Jabatan', 'Department')}</label>
          <select class="input" name="dept"><option value="">—</option>${(c.departments || []).map(d => `<option ${d === w.dept ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select></div>
        <div class="field"><label class="lbl">${L('Lokasi utama', 'Main location')}</label>
          <select class="input" name="branchId"><option value="">${L('Mana-mana lokasi', 'Any location')}</option>${S.locations.map(l => `<option value="${l.id}" ${l.id === w.branchId ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></div>
        ${S.locations.length > 1 ? `<div class="field" style="grid-column:1/-1"><label class="lbl">${L('Lokasi dibenarkan punch (kosong = ikut lokasi utama / semua)', 'Locations allowed for punching (none = main location / all)')}</label>
          <div class="row">${S.locations.map(l => `<label class="check"><input type="checkbox" data-wloc="${l.id}" ${(w.locIds || []).includes(l.id) ? 'checked' : ''}>${esc(l.name)}</label>`).join('')}</div></div>` : ''}
        <div class="field"><label class="lbl">${L('Tarikh mula kerja', 'Start date')}</label><input class="input" name="startDate" type="date" value="${esc(w.startDate || '')}"></div>
        <div class="field"><label class="lbl">${L('Taraf pekerjaan', 'Employment type')}</label><select class="input" name="empType" id="wEmpT">
          <option value="full" ${w.empType !== 'part' ? 'selected' : ''}>${L('Sepenuh masa', 'Full-time')}</option>
          <option value="part" ${w.empType === 'part' ? 'selected' : ''}>${L('Separuh masa — bayar ikut jam', 'Part-time — paid by the hour')}</option></select>
          <div class="xs muted hide" id="wEmpTn" style="margin-top:.3rem">${L('Gaji = jam kerja (dari punch) × kadar sejam. Tiada KWSP, PERKESO, SIP, PCB, OT atau potongan lewat.', 'Pay = hours worked (from punches) × hourly rate. No EPF, SOCSO, EIS, PCB, OT or late deductions.')}</div></div>
        <div class="field"><label class="lbl">${L('Jenis gaji', 'Pay type')}</label><select class="input" name="payType">${opts(PAY_TYPES(), w.payType || 'monthly')}</select></div>
        <div class="field"><label class="lbl">${L('Kadar gaji asas (RM)', 'Basic pay rate (RM)')}</label><input class="input" name="salary" type="number" step="0.01" min="0" value="${w.salary ?? ''}">
          <div class="xs" id="wMinW" style="margin-top:.3rem"></div></div>
        <div class="field"><label class="lbl">${L('Had jam kerja sehari (tamat kerja automatik)', 'Max work hours per day (auto end work)')}</label>
          <input class="input" name="maxHours" type="number" step="0.25" min="0" max="16" placeholder="${L('cth: 4 — kosong = ikut syif', 'e.g. 4 — blank = follow shift')}" value="${w.maxHours || ''}">
          <div class="xs muted" style="margin-top:.3rem">${L('Bila jam kerja (tolak rehat) cukup, sistem rekod Tamat Kerja automatik pada masa itu.', 'When work hours (less breaks) are reached, the system records End Work automatically at that time.')}</div></div>
      </div>
      <div class="sec-title">${L('Bank & Berkanun', 'Bank & Statutory')}</div>
      <div class="grid2">
        <div class="field"><label class="lbl">${L('Nama bank', 'Bank name')}</label><input class="input" name="bank" value="${esc(w.bank || '')}"></div>
        <div class="field"><label class="lbl">${L('No. akaun bank', 'Bank account no.')}</label><input class="input" name="bankAcc" value="${esc(w.bankAcc || '')}"></div>
        <div class="field"><label class="lbl">${L('No. KWSP', 'EPF no.')}</label><input class="input" name="epfNo" value="${esc(w.epfNo || '')}"></div>
        <div class="field"><label class="lbl">${L('No. PERKESO', 'SOCSO no.')}</label><input class="input" name="socsoNo" value="${esc(w.socsoNo || '')}"></div>
        <div class="field"><label class="lbl">${L('No. cukai (LHDN)', 'Tax no. (LHDN)')}</label><input class="input" name="taxNo" value="${esc(w.taxNo || '')}"></div>
        <div class="field"><label class="lbl">${L('Kod negara (pekerja asing, cth: ID, BD, NP)', 'Country code (foreign staff, e.g. ID, BD, NP)')}</label><input class="input" name="countryCode" maxlength="2" value="${esc(w.countryCode || '')}" style="text-transform:uppercase"></div>
        <div class="field"><label class="lbl">${L('No. Tabung Haji (pilihan)', 'Tabung Haji no. (optional)')}</label><input class="input" name="thNo" value="${esc(w.thNo || '')}"></div>
        <div class="field"><label class="lbl">${L('No. ASB (pilihan)', 'ASB no. (optional)')}</label><input class="input" name="asbNo" value="${esc(w.asbNo || '')}"></div>
        <div class="field"><label class="lbl">${L('Status (untuk caruman)', 'Status (for contributions)')}</label><select class="input" name="nationality">${opts([['citizen', L('Warganegara', 'Citizen')], ['pr', L('Pemastautin Tetap (PR)', 'Permanent Resident (PR)')], ['foreign', L('Pekerja asing', 'Foreign worker')]], w.nationality || 'citizen')}</select></div>
        <label class="check small"><input type="checkbox" name="socsoCat2" ${w.socsoCat2 ? 'checked' : ''}>${L('PERKESO Kategori 2 (mula mencarum pada umur 55+)', 'SOCSO Category 2 (first contributed at age 55+)')}</label>
        <label class="check small"><input type="checkbox" name="skbbkOut" ${w.skbbk === false ? 'checked' : ''}>${L('Tarik diri SKBBK / Lindung 24 Jam (warganegara sahaja)', 'Opted out of SKBBK / Lindung 24 Jam (locals only)')}</label>
      </div>
      <div class="sec-title">${L('Syif & Hari Bekerja', 'Shift & Work Days')}</div>
      <div class="grid2">
        <div class="field"><label class="lbl">${L('Syif biasa', 'Default shift')}</label>
          <select class="input" name="defaultShift"><option value="">${L('Ikut waktu kerja syarikat', 'Company work hours')} (${esc((c.settings || {}).workStart || '09:00')}–${esc((c.settings || {}).workEnd || '18:00')})</option>
          ${(c.shiftTemplates || []).map(sh => `<option value="${esc(sh.id)}" ${sh.id === w.defaultShift ? 'selected' : ''}>${esc(shiftLabel(sh))}</option>`).join('')}</select></div>
        <div class="field"><label class="lbl">${L('Hari bekerja', 'Work days')}</label>
          <label class="check" style="margin-bottom:.4rem"><input type="checkbox" id="wdOwn" ${Array.isArray(w.workDays) && w.workDays.length ? 'checked' : ''}>${L('Tetapkan khas untuk pekerja ini', 'Set specifically for this staff')}</label>
          <div class="row" id="wdBox">${[1, 2, 3, 4, 5, 6, 0].map(d => `<label class="check"><input type="checkbox" data-wwd="${d}" ${(Array.isArray(w.workDays) && w.workDays.length ? w.workDays : ((c.settings || {}).workDays || [1, 2, 3, 4, 5])).includes(d) ? 'checked' : ''}>${dayName(d)}</label>`).join('')}</div></div>
      </div>
      <div class="sec-title">${L('Kelayakan Cuti (setahun)', 'Leave Entitlement (per year)')}</div>
      <div class="table-wrap"><table>
        <thead><tr><th>${L('Jenis cuti', 'Leave type')}</th><th>${L('Kelayakan (hari)', 'Entitlement (days)')}</th><th>${L('Bawa ke hadapan', 'Carried forward')}</th></tr></thead>
        <tbody>${leaveTypes(c).map(lt => `<tr><td>${esc(lt.name)}</td>
          <td><input class="input" type="number" min="0" step="0.5" data-ent="${esc(lt.id)}" value="${w.leaveEntitle?.[lt.id] ?? ''}" placeholder="${lt.days ?? 0}" style="max-width:110px"></td>
          <td><input class="input" type="number" min="0" step="0.5" data-carry="${esc(lt.id)}" value="${w.leaveCarry?.[lt.id] ?? ''}" placeholder="0" style="max-width:110px"></td></tr>`).join('')}</tbody>
      </table></div>
      <p class="xs muted">${L('Kosongkan untuk guna nilai lalai syarikat.', 'Leave blank to use the company default.')}</p>
      <div class="sec-title">${L('Elaun', 'Allowances')}</div>
      <p class="xs muted" style="margin-top:-.3rem">${L('KWSP / PERKESO untuk setiap elaun ditetapkan oleh finance di Tetapan Kewangan.', 'EPF / SOCSO for each allowance is set by finance in Finance Settings.')}</p>
      <datalist id="dedList">${['Zakat', 'Tabung Haji', 'ASB', L('Pinjaman', 'Loan'), L('Peribadi', 'Personal'), L('Cukai Pendapatan', 'Income Tax')].map(x => `<option value="${esc(x)}">`).join('')}</datalist>
      <datalist id="allowList">${tpls.map(t => `<option value="${esc(t.name)}">`).join('')}</datalist>
      <div id="allowBox">${(w.allowances || []).map(a => allowRow(a)).join('')}</div>
      <div class="row">
        <button type="button" class="btn btn-sm btn-plus" id="addAllow">${icon('plus', 16)} ${L('Tambah Elaun', 'Add Allowance')}</button>
        ${tpls.length ? `<select class="input" id="tplSel" style="width:auto;padding:.38rem .6rem;font-size:.85rem">
          <option value="">${L('+ Dari templat…', '+ From template…')}</option>${tpls.map((t, i) => `<option value="${i}">${esc(t.name)}${t.amount ? ` (${money(t.amount)})` : ""}</option>`).join('')}</select>` : ''}
      </div>
      <div class="sec-title">${L('Potongan', 'Deductions')}</div>
      ${stdDedList(S.company).length ? `<div class="sd-pick">${stdDedList(S.company).map(sd => {
        const on = w.stdDed?.[sd.key] || {};
        const def = sd.method === 'percent' ? `${sd.value}%` : money(sd.value || 0);
        return `<div class="sd-p"><label class="check" style="margin:0"><input type="checkbox" data-sdon="${esc(sd.key)}" ${on.on ? 'checked' : ''}>${esc(sd.name)}</label>
          <input class="input" type="number" step="0.01" min="0" data-sdamt="${esc(sd.key)}" placeholder="${esc(def)}" value="${on.amount || ''}" title="${L('Kosong = ikut tetapan kewangan', 'Blank = finance setting')}"></div>`;
      }).join('')}</div>
      <div class="xs muted" style="margin:-.2rem 0 .6rem">${L('Tick untuk aktifkan. Kosong = ikut Tetapan Kewangan.', 'Tick to enable. Blank = finance setting.')}</div>` : ''}
      <div id="dedBox">${(w.deductions || []).map(dedRow).join('')}</div>
      <button type="button" class="btn btn-sm btn-plus" id="addDed">${icon('plus', 16)} ${L('Tambah Potongan', 'Add Deduction')}</button>
    </form>`,
    actions: [
      { label: L('Batal', 'Cancel') },
      { label: isNew ? L('Simpan & Jana ID', 'Save & Generate ID') : L('Simpan', 'Save'), cls: 'btn-primary', onClick: ({ el }) => saveWorker(el, isNew ? null : w) }
    ]
  });
  const el = m.el;
  bindDyn(el);
  const empT = () => {
    const part = $('#wEmpT', el).value === 'part';
    $('#wEmpTn', el).classList.toggle('hide', !part);
    if (part) $('[name="payType"]', el).value = 'hourly';
  };
  $('#wEmpT', el).onchange = () => { empT(); minW(); }; $('#wEmpTn', el).classList.toggle('hide', $('#wEmpT', el).value !== 'part');
  // Nota gaji minimum (Perintah Gaji Minimum 2024: RM1,700 sebulan / RM8.72 sejam)
  const minW = () => {
    const t = $('[name="payType"]', el).value, v = Number($('[name="salary"]', el).value || 0);
    const min = t === 'hourly' ? MIN_WAGE.hourly : t === 'daily' ? r2(MIN_WAGE.monthly / 26) : MIN_WAGE.monthly;
    const unit = t === 'hourly' ? L('sejam', 'per hour') : t === 'daily' ? L('sehari (6 hari seminggu)', 'per day (6-day week)') : L('sebulan', 'per month');
    const low = v > 0 && v < min;
    $('#wMinW', el).innerHTML = `<span style="color:${low ? 'var(--bad)' : 'var(--muted)'}">${low ? '⚠️ ' + L('Di bawah gaji minimum! ', 'Below minimum wage! ') : ''}${L('Gaji minimum', 'Minimum wage')}: RM${min.toFixed(2)} ${unit}</span>`;
  };
  $('[name="payType"]', el).addEventListener('change', minW); $('[name="salary"]', el).addEventListener('input', minW); minW();
  $('#wPhF', el).onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const url = await fileToDataURL(f, 320, 'image/jpeg', 0.8);
      $('#wPh', el).value = url; $('#wPhP', el).innerHTML = `<img src="${url}" alt="">`; $('#wPhX', el).classList.remove('hide');
    } catch { toast(L('Gambar tidak dapat dibaca.', 'Could not read the image.'), 'bad'); }
    e.target.value = '';
  };
  $('#wPhX', el).onclick = () => { $('#wPh', el).value = ''; $('#wPhP', el).innerHTML = icon('user', 34); $('#wPhX', el).classList.add('hide'); };
  $('#addAllow', el).onclick = () => $('#allowBox', el).insertAdjacentHTML('beforeend', allowRow());
  $('#addDed', el).onclick = () => $('#dedBox', el).insertAdjacentHTML('beforeend', dedRow());
  const syncWd = () => $$('[data-wwd]', el).forEach(x => x.disabled = !$('#wdOwn', el).checked);
  $('#wdOwn', el).onchange = syncWd; syncWd();
  const ts = $('#tplSel', el);
  if (ts) ts.onchange = () => { if (ts.value !== '') { $('#allowBox', el).insertAdjacentHTML('beforeend', allowRow(tpls[Number(ts.value)])); ts.value = ''; } };
}

async function saveWorker(el, w) {
  const f = $('#wf', el);
  if (!f.reportValidity()) return false;
  const fd = Object.fromEntries(new FormData(f).entries());
  const data = {
    name: fd.name.trim(), photo: fd.photo || '', ic: fd.ic.trim(), phone: fd.phone.trim(), email: fd.email.trim(), dob: fd.dob || '',
    position: fd.position.trim(), dept: fd.dept, branchId: fd.branchId || null, locIds: $$('[data-wloc]', el).filter(x => x.checked).map(x => x.dataset.wloc), startDate: fd.startDate || '',
    payType: fd.payType, salary: Number(fd.salary || 0),
    bank: fd.bank.trim(), bankAcc: fd.bankAcc.trim(), epfNo: fd.epfNo.trim(), socsoNo: fd.socsoNo.trim(), taxNo: fd.taxNo.trim(),
    thNo: (fd.thNo || '').trim(), asbNo: (fd.asbNo || '').trim(),
    stdDed: Object.fromEntries($$('[data-sdon]', el).map(c => [c.dataset.sdon, { on: c.checked, amount: Number($(`[data-sdamt="${c.dataset.sdon}"]`, el)?.value || 0) || 0 }])),
    empType: fd.empType === 'part' ? 'part' : 'full', maxHours: Math.min(16, Math.max(0, Number(fd.maxHours || 0))) || null, nationality: fd.nationality || 'citizen', countryCode: String(fd.countryCode || '').trim().toUpperCase().slice(0, 2), socsoCat2: !!fd.socsoCat2, skbbk: !(fd.skbbkOut && fd.nationality !== 'foreign'),
    allowances: readRows(el, 'allow'), deductions: readRows(el, 'ded'), updatedAt: serverTimestamp(),
    defaultShift: fd.defaultShift || '',
    workDays: $('#wdOwn', el).checked ? $$('[data-wwd]', el).filter(x => x.checked).map(x => Number(x.dataset.wwd)) : [],
    leaveEntitle: Object.fromEntries($$('[data-ent]', el).filter(x => x.value !== '').map(x => [x.dataset.ent, Number(x.value)])),
    leaveCarry: Object.fromEntries($$('[data-carry]', el).filter(x => x.value !== '').map(x => [x.dataset.carry, Number(x.value)])),
    leaveCarryYear: new Date().getFullYear(),
    statutory: {}
  };
  try {
    if (w) {
      await updateDoc(doc(db, 'companies', S.cid, 'workers', w.id), data);
      logAct('worker.update', `${w.id} ${data.name}`);
      toast(L('Maklumat pekerja dikemas kini.', 'Staff updated.'));
      return;
    }
    // Pekerja baharu: jana ID berturutan
    const seq = await runTransaction(db, async tx => {
      const s = await tx.get(cRef());
      const n = (s.data().seq || 0) + 1;
      tx.update(cRef(), { seq: n });
      return n;
    });
    const wid = `${S.company.code}${String(seq).padStart(3, '0')}`;
    const pin = randPin();
    const sa = getSecAuth();
    const cred = await createUserWithEmailAndPassword(sa, workerEmail(wid), pin);
    const uid = cred.user.uid;
    await signOut(sa).catch(() => {});
    const b = writeBatch(db);
    b.set(doc(db, 'users', uid), { role: 'worker', cid: S.cid, workerId: wid, createdAt: serverTimestamp() });
    b.set(doc(db, 'companies', S.cid, 'workers', wid), { ...data, uid, active: true, mustChangePin: true, tempPin: pin, deviceId: null, createdAt: serverTimestamp() });
    b.update(cRef(), { workerCount: increment(1) });
    await b.commitFull();
    logAct('worker.create', `${wid} ${data.name}`);
    showLogin(wid, pin, data.name, data.phone, true);
  } catch (e) {
    console.error(e);
    toast(authErr(e), 'bad', 5000);
    return false;
  }
}

function loginText(wid, pin, name) {
  return L(
`Salam ${name},
Akaun kehadiran ${S.company.name} anda telah dibuka.

🔗 ${location.origin}/worker
🆔 ID Pekerja: ${wid}
🔑 PIN sementara: ${pin}

Sila log masuk dan tukar PIN anda. Anda boleh "Add to Home Screen" untuk guna seperti app.`,
`Hi ${name},
Your ${S.company.name} attendance account is ready.

🔗 ${location.origin}/worker
🆔 Staff ID: ${wid}
🔑 Temporary PIN: ${pin}

Please log in and change your PIN. You can "Add to Home Screen" to use it like an app.`);
}

// Salin maklumat log masuk untuk ditampal dalam chat pekerja.
// PIN sementara disimpan sehingga pekerja menukarnya; selepas itu PIN sementara baharu dijana.
async function copyLogin(w, btn) {
  if (!w) return;
  if (w.mustChangePin && w.tempPin) {
    copyText(loginText(w.id, w.tempPin, w.name));
    return toast(L('Disalin — tampal dalam chat pekerja.', 'Copied — paste it in the staff chat.'));
  }
  if (!await confirmBox(L(`${w.name} sudah menukar PIN sendiri, jadi PIN itu tidak diketahui sistem. Jana PIN sementara baharu dan salin? (PIN lama tidak sah lagi)`, `${w.name} has already set their own PIN, so the system doesn't know it. Generate a new temporary PIN and copy? (The old PIN stops working)`), L('Jana & Salin', 'Generate & Copy'))) return;
  const pin = randPin();
  busy(btn, true);
  try {
    await call('pa_resetWorkerPin', { workerId: w.id, pin });
    logAct('worker.resetPin', w.id);
    copyText(loginText(w.id, pin, w.name));
    toast(L('PIN baharu disalin — tampal dalam chat pekerja.', 'New PIN copied — paste it in the staff chat.'));
  } catch (err) { toast(authErr(err), 'bad'); }
  finally { busy(btn, false); }
}

function showLogin(wid, pin, name, phone, isNew) {
  const txt = loginText(wid, pin, name);
  const ph = String(phone || '').replace(/\D/g, '').replace(/^0/, '60');
  modal({
    title: isNew ? L('Pekerja Ditambah ✓', 'Staff Added ✓') : L('PIN Baharu', 'New PIN'),
    body: `
      <div class="center" style="padding:.5rem 0 1rem">
        <div class="muted small">${esc(name)}</div>
        <div class="stats" style="margin:.8rem 0">
          <div class="stat"><div class="t">${L('ID Pekerja', 'Staff ID')}</div><div class="n mono">${esc(wid)}</div></div>
          <div class="stat warn"><div class="t">PIN</div><div class="n mono">${esc(pin)}</div></div>
        </div>
        <p class="small muted">${L('Berikan maklumat ini kepada pekerja. Mereka wajib tukar PIN semasa log masuk pertama.', 'Give these details to the staff member. They must change the PIN on first login.')}</p>
      </div>`,
    actions: [
      { label: L('Salin', 'Copy'), onClick: () => { copyText(txt); return false; }, autoClose: false },
      { label: 'WhatsApp', cls: 'btn-ok', onClick: () => { window.open(`https://wa.me/${ph}?text=${encodeURIComponent(txt)}`, '_blank'); return false; }, autoClose: false },
      { label: L('Selesai', 'Done'), cls: 'btn-primary' }
    ]
  });
}

function workerMenu(w) {
  const m = modal({
    title: `${esc(w.name)} · ${esc(w.id)}`,
    body: `<div class="stack">
      <button class="btn btn-ghost btn-block" data-act="pin">${icon('shield', 18)} ${L('Reset PIN', 'Reset PIN')}</button>
      <button class="btn btn-ghost btn-block" data-act="dev">${icon('user', 18)} ${L('Reset telefon berdaftar', 'Reset registered phone')}</button>
      <button class="btn btn-ghost btn-block" data-act="hist">${icon('cal', 18)} ${L('Lihat rekod kehadiran', 'View attendance')}</button>
      ${!isSupervisor() ? `<button class="btn btn-ghost btn-block" data-act="hr">${icon('shield', 18)} ${L('Fail HR', 'HR File')}</button>` : ''}
      <button class="btn btn-ghost btn-block" data-act="card">${icon('qr', 18)} ${L('Cetak kad pekerja', 'Print staff card')}</button>
      <button class="btn ${w.active === false ? 'btn-ok' : 'btn-danger'} btn-block" data-act="act">${w.active === false ? L('Aktifkan semula', 'Reactivate') : L('Nyahaktifkan pekerja', 'Deactivate staff')}</button>
    </div>`
  });
  $$('[data-act]', m.el).forEach(b => b.onclick = async () => {
    const a = b.dataset.act;
    if (a === 'pin') {
      if (!await confirmBox(L(`Reset PIN untuk ${w.name}?`, `Reset PIN for ${w.name}?`))) return;
      busy(b, true);
      const pin = randPin();
      try { await call('pa_resetWorkerPin', { workerId: w.id, pin }); logAct('worker.resetPin', w.id); m.close(); showLogin(w.id, pin, w.name, w.phone, false); }
      catch (e) { toast(L('Gagal reset PIN: ', 'Failed to reset PIN: ') + (e.message || e), 'bad', 5000); }
      finally { busy(b, false); }
    } else if (a === 'dev') {
      await updateDoc(doc(db, 'companies', S.cid, 'workers', w.id), { deviceId: null });
      toast(L('Telefon direset. Pekerja boleh log masuk dari telefon baharu.', 'Phone reset. Staff can log in from a new phone.'));
      m.close();
    } else if (a === 'hist') {
      m.close(); S.reportWorker = w.id; go('reports');
    } else if (a === 'hr') {
      m.close(); S.hrWorker = w.id; go('hr');
    } else if (a === 'card') {
      printCards([w]);
    } else if (a === 'act') {
      const to = w.active === false;
      if (!await confirmBox(to ? L(`Aktifkan semula ${w.name}?`, `Reactivate ${w.name}?`) : L(`Nyahaktifkan ${w.name}? Pekerja tidak boleh log masuk atau punch.`, `Deactivate ${w.name}? They will not be able to log in or punch.`))) return;
      busy(b, true);
      try { await call('pa_setWorkerActive', { workerId: w.id, active: to }); }
      catch { await updateDoc(doc(db, 'companies', S.cid, 'workers', w.id), { active: to }); }
      logAct(to ? 'worker.activate' : 'worker.deactivate', w.id);
      toast(to ? L('Pekerja diaktifkan.', 'Staff activated.') : L('Pekerja dinyahaktifkan.', 'Staff deactivated.'));
      m.close();
    }
  });
}

// ================================================================ LOKASI
function viewLocations() {
  const v = $('#view');
  v.innerHTML = `
  <div class="card">
    <div class="card-head"><div><h3>${L('Lokasi & Cawangan', 'Locations & Branches')}</h3>
      <p class="small muted">${L('Setiap lokasi boleh guna mod clock-in yang berbeza.', 'Each location can use a different clock-in mode.')}</p></div>
      <div class="row"><a class="btn btn-ghost" href="/kiosk.html" target="_blank">${icon('building', 18)} ${L('Mod Kiosk (tablet)', 'Kiosk Mode (tablet)')}</a>
      <button class="btn btn-primary" id="addL">${icon('plus', 18)} ${L('Tambah Lokasi', 'Add Location')}</button></div></div>
    ${S.locations.length ? `<div class="table-wrap"><table>
      <thead><tr><th>${L('Nama', 'Name')}</th><th>${L('Mod', 'Mode')}</th><th>${L('Radius', 'Radius')}</th><th>${L('Koordinat', 'Coordinates')}</th><th></th></tr></thead>
      <tbody>${S.locations.map(l => `<tr>
        <td class="bold">${esc(l.name)}</td>
        <td><span class="badge b-brand">${esc(MODES().find(x => x[0] === l.mode)?.[1] || l.mode)}</span></td>
        <td>${l.mode === 'gps' ? (l.radius || 100) + ' m' : '-'}</td>
        <td class="small">${l.lat != null ? `<a href="${mapLink(l.lat, l.lng)}" target="_blank" rel="noopener">${Number(l.lat).toFixed(5)}, ${Number(l.lng).toFixed(5)}</a>` : '-'}</td>
        <td class="right" style="white-space:nowrap">
          ${l.mode === 'qr' ? `<a class="btn btn-sm btn-soft" href="/qr.html?l=${l.id}" target="_blank">${icon('qr', 16)} ${L('Papar QR', 'Show QR')}</a>` : ''}
          <button class="btn btn-sm btn-ghost" data-el="${l.id}">${L('Sunting', 'Edit')}</button>
          <button class="btn btn-sm btn-ghost" data-dl="${l.id}">✕</button>
        </td></tr>`).join('')}</tbody></table></div>`
      : `<div class="empty">${L('Belum ada lokasi. Tambah lokasi pejabat / kedai / tapak anda.', 'No locations yet. Add your office / shop / site.')}</div>`}
  </div>
  <div class="card small">
    <b>${L('Panduan mod:', 'Mode guide:')}</b>
    <ul style="margin:.4rem 0 0;padding-left:1.1rem">
      <li><b>${L('Butang biasa', 'Simple button')}</b> — ${L('pekerja tekan butang sahaja (lokasi GPS tetap direkod jika ada).', 'staff just tap a button (GPS is still recorded if available).')}</li>
      <li><b>GPS + geofence</b> — ${L('pekerja hanya boleh punch dalam radius lokasi.', 'staff can only punch within the radius.')}</li>
      <li><b>${L('Imbas kod QR', 'Scan QR')}</b> — ${L('paparkan QR pada tablet/telefon di lokasi. Kod bertukar setiap 30 saat.', 'show the QR on a tablet/phone on site. The code changes every 30 seconds.')}</li>
    </ul>
  </div>`;
  $('#addL').onclick = () => locationForm(null);
  $$('[data-el]').forEach(b => b.onclick = () => locationForm(S.locations.find(l => l.id === b.dataset.el)));
  $$('[data-dl]').forEach(b => b.onclick = async () => {
    const l = S.locations.find(x => x.id === b.dataset.dl);
    if (!await confirmBox(L(`Padam lokasi "${l.name}"?`, `Delete location "${l.name}"?`))) return;
    await deleteDoc(doc(db, 'companies', S.cid, 'locations', l.id));
    logAct('location.delete', l.name);
    toast(L('Lokasi dipadam.', 'Location deleted.'));
  });
}

function locationForm(l) {
  const isNew = !l; l = l || { mode: 'gps', radius: 100 };
  const m = modal({
    title: isNew ? L('Tambah Lokasi', 'Add Location') : L('Sunting Lokasi', 'Edit Location'),
    body: `<form id="lf">
      <div class="field"><label class="lbl">${L('Nama lokasi', 'Location name')} *</label><input class="input" name="name" required value="${esc(l.name || '')}" placeholder="${L('cth: Kedai Puchong', 'e.g. HQ Office')}"></div>
      <div class="grid2">
        <div class="field"><label class="lbl">${L('Mod clock-in', 'Clock-in mode')}</label><select class="input" name="mode" id="lm">${opts(MODES(), l.mode)}</select></div>
        <div class="field" id="radF"><label class="lbl">${L('Radius dibenarkan (meter)', 'Allowed radius (metres)')}</label><input class="input" name="radius" type="number" min="20" max="5000" value="${l.radius || 100}"></div>
      </div>
      <div class="field"><label class="lbl">${L('Koordinat (latitud, longitud)', 'Coordinates (latitude, longitude)')}</label>
        <input class="input" name="coords" id="lc" value="${l.lat != null ? `${l.lat}, ${l.lng}` : ''}" placeholder="3.0333, 101.6167">
        <p class="xs muted">${L('Tekan butang di bawah semasa berada di lokasi, atau tampal koordinat dari Google Maps (tekan lama pada peta).', 'Tap the button below while on site, or paste coordinates from Google Maps (long-press on the map).')}</p>
        <button type="button" class="btn btn-sm btn-soft" id="useMe">${icon('pin', 16)} ${L('Guna lokasi saya sekarang', 'Use my current location')}</button>
        <span class="small muted" id="accMsg"></span>
      </div>
    </form>`,
    actions: [
      { label: L('Batal', 'Cancel') },
      {
        label: L('Simpan', 'Save'), cls: 'btn-primary', onClick: async ({ el }) => {
          const f = $('#lf', el); if (!f.reportValidity()) return false;
          const fd = Object.fromEntries(new FormData(f).entries());
          const mm = String(fd.coords || '').match(/(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)/);
          if (fd.mode === 'gps' && !mm) { toast(L('Mod GPS memerlukan koordinat lokasi.', 'GPS mode needs coordinates.'), 'warn'); return false; }
          const data = {
            name: fd.name.trim(), mode: fd.mode, radius: Number(fd.radius || 100),
            lat: mm ? Number(mm[1]) : null, lng: mm ? Number(mm[2]) : null, updatedAt: serverTimestamp()
          };
          try {
            if (isNew) await addDoc(sub('locations'), { ...data, qrSecret: randSecret(), createdAt: serverTimestamp() });
            else await updateDoc(doc(db, 'companies', S.cid, 'locations', l.id), { ...data, ...(l.qrSecret ? {} : { qrSecret: randSecret() }) });
            logAct('location.save', data.name);
            toast(L('Lokasi disimpan.', 'Location saved.'));
          } catch (e) { toast(authErr(e), 'bad'); return false; }
        }
      }
    ]
  });
  const el = m.el;
  const syncMode = () => { $('#radF', el).style.display = $('#lm', el).value === 'gps' ? '' : 'none'; };
  $('#lm', el).onchange = syncMode; syncMode();
  $('#useMe', el).onclick = async (e) => {
    const b = e.currentTarget; busy(b, true);
    try {
      const p = await getPosition(20000);
      $('#lc', el).value = `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`;
      $('#accMsg', el).textContent = ` ±${p.acc} m`;
    } catch { toast(L('Tidak dapat kesan lokasi. Benarkan akses lokasi.', 'Cannot get location. Allow location access.'), 'bad'); }
    finally { busy(b, false); }
  };
}

// ================================================================ LAPORAN
function viewReports() {
  const t = todayStr();
  const from = S.repFrom || t.slice(0, 8) + '01', to = S.repTo || t;
  const wsel = S.reportWorker || '';
  S.reportWorker = '';
  $('#view').innerHTML = `
  <div class="card no-print">
    <div class="grid3" style="align-items:end">
      <div class="field"><label class="lbl">${L('Dari', 'From')}</label><input class="input" type="date" id="rf" value="${from}"></div>
      <div class="field"><label class="lbl">${L('Hingga', 'To')}</label><input class="input" type="date" id="rt" value="${to}"></div>
      <div class="field"><label class="lbl">${L('Pekerja', 'Staff')}</label><select class="input" id="rw"><option value="">${L('Semua pekerja', 'All staff')}</option>
        ${S.workers.map(w => `<option value="${esc(w.id)}" ${w.id === wsel ? 'selected' : ''}>${esc(w.id)} · ${esc(w.name)}</option>`).join('')}</select></div>
    </div>
    <div class="row">
      <button class="btn btn-primary" id="rgo">${icon('chart', 18)} ${L('Jana Laporan', 'Generate')}</button>
      <button class="btn btn-ghost" id="rxl" disabled>${icon('dl', 18)} Excel</button>
      <button class="btn btn-ghost" id="rpr" disabled>${icon('print', 18)} ${L('Cetak / PDF', 'Print / PDF')}</button>
      <button class="btn btn-soft" id="rpdf" disabled>${icon('doc', 18)} ${L('PDF setiap pekerja', 'PDF per staff')}</button>
      <button class="btn btn-soft" id="rTrail">${icon('pin', 18)} ${L('Jejak Lokasi', 'Location Trail')}</button>
    </div>
  </div>
  <div class="card" id="rOut" style="margin-top:1rem"><div class="empty">${L('Pilih tarikh dan tekan "Jana Laporan".', 'Choose dates and tap "Generate".')}</div></div>`;
  $('#rgo').onclick = genReport;
  $('#rTrail').onclick = () => trailView($('#rw').value, $('#rt').value || t);
  $('#rpr').onclick = () => window.print();
  if (wsel) genReport();
}

// ---------------------------------------------------------------- JEJAK LOKASI (punch + jejak 2 jam + update kerja)
async function trailView(wid0, date0) {
  const m = modal({
    title: L('Jejak Lokasi Pekerja', 'Staff Location Trail'), wide: true,
    body: `<div class="grid2" style="align-items:end"><div class="field"><label class="lbl">${L('Pekerja', 'Staff')}</label><select class="input" id="tw">${S.workers.map(w => `<option value="${esc(w.id)}" ${w.id === wid0 ? 'selected' : ''}>${esc(w.id)} · ${esc(w.name)}</option>`).join('')}</select></div>
      <div class="field"><label class="lbl">${L('Tarikh', 'Date')}</label><input class="input" type="date" id="td" value="${esc(date0 || todayStr())}" max="${todayStr()}"></div></div>
      <div id="tOut"></div>`,
    actions: [{ label: L('Tutup', 'Close') }]
  });
  const el = m.el;
  const draw = async () => {
    const wid = $('#tw', el).value, d = $('#td', el).value; if (!wid || !d) return;
    $('#tOut', el).innerHTML = `<div class="loader" style="min-height:90px"><span class="spin"></span></div>`;
    try {
      const [a, tr] = await Promise.all([
        getDocs(query(sub('attendance'), where('workerId', '==', wid), where('date', '==', d))).catch(() => getDocs(query(sub('attendance'), where('date', '==', d)))),
        getDocs(query(sub('trail'), where('workerId', '==', wid), where('date', '==', d))).catch(() => getDocs(query(sub('trail'), where('date', '==', d))))
      ]);
      const pts = [
        ...a.docs.map(x => x.data()).filter(r => r.workerId === wid).map(r => ({ t: toDate(r.ts) || new Date(r.clientTs || 0), lat: r.lat, lng: r.lng, what: TYPE_LABEL[r.type] ? TYPE_LABEL[r.type]() : r.type, place: r.type === 'visit' ? [r.locName, r.note].filter(Boolean).join(' — ') : (r.locName || ''), auto: r.auto })),
        ...tr.docs.map(x => x.data()).filter(r => r.workerId === wid).map(r => ({ t: toDate(r.ts) || new Date(r.clientTs || 0), lat: r.lat, lng: r.lng, what: L('Jejak 2 jam', '2-hour trail'), place: r.place || '' }))
      ].sort((x, y) => x.t - y.t);
      let km = 0, prev = null;
      pts.forEach(p => { if (p.lat != null && prev) km += haversine(prev.lat, prev.lng, p.lat, p.lng) / 1000; if (p.lat != null) prev = p; });
      $('#tOut', el).innerHTML = pts.length ? `<p class="small muted">${pts.length} ${L('titik', 'points')} · ${L('anggaran jarak garis lurus', 'approx. straight-line distance')} <b>${km.toFixed(1)} km</b></p>
        <div class="table-wrap"><table><thead><tr><th>${L('Masa', 'Time')}</th><th>${L('Rekod', 'Record')}</th><th>${L('Tempat', 'Place')}</th><th></th></tr></thead><tbody>
        ${pts.map(p => `<tr><td class="mono">${fmtTime(p.t)}</td><td class="small">${esc(p.what)}${p.auto ? ' <span class="badge b-warn">AUTO</span>' : ''}</td><td class="small">${esc(p.place || '-')}</td>
          <td class="right">${p.lat != null ? `<a class="btn btn-sm btn-ghost" target="_blank" rel="noopener" href="https://www.google.com/maps?q=${p.lat},${p.lng}">${icon('pin', 14)} ${L('Peta', 'Map')}</a>` : ''}</td></tr>`).join('')}</tbody></table></div>`
        : `<div class="empty small">${L('Tiada rekod lokasi pada tarikh ini.', 'No location records on this date.')}</div>`;
    } catch (e) { $('#tOut', el).innerHTML = `<div class="empty small">${esc(authErr(e))}</div>`; }
  };
  $('#tw', el).onchange = draw; $('#td', el).onchange = draw;
  draw();
}

let REPORT = null;
async function genReport() {
  const from = $('#rf').value, to = $('#rt').value, wid = $('#rw').value;
  if (!from || !to || from > to) return toast(L('Julat tarikh tidak sah.', 'Invalid date range.'), 'warn');
  S.repFrom = from; S.repTo = to;
  const out = $('#rOut');
  out.innerHTML = `<div class="loader" style="min-height:150px"><span class="spin"></span></div>`;
  try {
    const [s, roster, rq] = await Promise.all([
      getDocs(query(sub('attendance'), where('date', '>=', from), where('date', '<=', to))),
      loadRoster(db, S.cid, from, to).catch(() => ({})),
      getDocs(query(sub('requests'), where('status', '==', 'approved'))).catch(() => null)
    ]);
    let recs = s.docs.map(d => ({ id: d.id, ...d.data() }));
    if (wid) recs = recs.filter(r => r.workerId === wid);
    const approved = rq ? rq.docs.map(d => d.data()) : [];
    const workers = S.workers.filter(w => wid ? w.id === wid : true);
    const wById = Object.fromEntries(S.workers.map(w => [w.id, w]));
    const info = (w, d) => resolveDay(S.company, w, d, roster[d]?.[w?.id]);
    // Harian
    const key = {};
    recs.forEach(r => { const k = r.workerId + '|' + r.date; (key[k] = key[k] || []).push(r); });
    const daily = Object.entries(key).map(([k, list]) => {
      const [workerId, date] = k.split('|');
      const sm = summarizeDay(list, lateSettings(S.company, info(wById[workerId], date)), date);
      return { workerId, name: list[0].name, date, ...sm };
    }).sort((a, b) => a.date.localeCompare(b.date) || a.workerId.localeCompare(b.workerId));
    const end = to > todayStr() ? todayStr() : to;
    const dates = from <= end ? dateRange(from, end) : [];
    // Ringkasan
    const summary = workers.map(w => {
      const rows = daily.filter(r => r.workerId === w.id);
      const presentDates = new Set(rows.filter(r => r.firstIn).map(r => r.date));
      const lv = leaveDateMap(approved.filter(r => r.workerId === w.id));
      const start = w.startDate || '0000-00-00';
      let absent = 0, leave = 0;
      dates.forEach(d => {
        if (d < start) return;
        const di = info(w, d);
        if (lv[d] && di.type === 'work') { leave += (lv[d].half && lv[d].from === lv[d].to) ? 0.5 : 1; return; }
        if (di.type === 'work' && !presentDates.has(d)) absent++;
      });
      const ot = { normal: 0, rest: 0, holiday: 0 };
      approved.filter(r => r.kind === 'ot' && r.workerId === w.id && r.date >= from && r.date <= to).forEach(r => {
        ot[otKind(info(w, r.date))] += Number(r.approvedHours ?? r.hours ?? 0);
      });
      return {
        id: w.id, name: w.name, dept: w.dept || '', present: presentDates.size, leave, absent,
        lateDays: rows.filter(r => r.lateMin > 0).length,
        lateMin: rows.reduce((a, r) => a + r.lateMin, 0),
        workMin: rows.reduce((a, r) => a + r.workMin, 0),
        ot
      };
    });
    REPORT = { from, to, daily, summary };
    const c = S.company;
    out.innerHTML = `
      <div class="print-head">${logoHtml(c)}<div><h3 style="margin:0">${esc(c.name)}</h3>
        <div class="small">${L('Laporan Kehadiran', 'Attendance Report')} · ${fmtDate(from)} – ${fmtDate(to)}</div></div></div>
      <div class="tabs no-print"><button class="on" data-rt="sum">${L('Ringkasan', 'Summary')}</button><button data-rt="day">${L('Harian', 'Daily')}</button></div>
      <div id="rtSum">
        <div class="table-wrap"><table>
          <thead><tr><th>ID</th><th>${L('Nama', 'Name')}</th><th>${L('Hadir', 'Present')}</th><th>${L('Cuti', 'Leave')}</th><th>${L('Tidak hadir', 'Absent')}</th><th>${L('Hari lewat', 'Late days')}</th><th>${L('Minit lewat', 'Late mins')}</th><th>${L('Jam kerja', 'Hours')}</th>
            <th>OT ${L('biasa', 'normal')}</th><th>OT ${L('rehat', 'rest')}</th><th>OT ${L('C.umum', 'holiday')}</th></tr></thead>
          <tbody>${summary.map(r => `<tr><td class="mono">${esc(r.id)}</td><td>${esc(r.name)}</td><td>${r.present}</td><td>${r.leave || 0}</td>
            <td>${r.absent ? `<span class="badge b-bad">${r.absent}</span>` : 0}</td><td>${r.lateDays ? `<span class="badge b-warn">${r.lateDays}</span>` : 0}</td>
            <td>${r.lateMin}</td><td>${minsToHM(r.workMin)}</td><td>${r.ot.normal}j</td><td>${r.ot.rest}j</td><td>${r.ot.holiday}j</td></tr>`).join('') || `<tr><td colspan="11" class="center muted">${L('Tiada data', 'No data')}</td></tr>`}</tbody>
        </table></div>
        <p class="xs muted" style="margin-top:.5rem">${L('Tidak hadir = hari bekerja (ikut syif/jadual) tanpa punch dan tanpa cuti diluluskan. Cuti umum & hari rehat tidak dikira. OT = jam OT yang diluluskan.', 'Absent = work days (by shift/roster) with no punch and no approved leave. Holidays & rest days excluded. OT = approved OT hours.')}</p>
      </div>
      <div id="rtDay" class="hide">
        <div class="table-wrap"><table>
          <thead><tr><th>${L('Tarikh', 'Date')}</th><th>ID</th><th>${L('Nama', 'Name')}</th><th>${L('Masuk', 'In')}</th><th>${L('Keluar', 'Out')}</th><th>${L('Rehat', 'Break')}</th><th>${L('Jam kerja', 'Hours')}</th><th>${L('Lewat', 'Late')}</th><th>${L('Lokasi', 'Location')}</th></tr></thead>
          <tbody>${daily.map(r => `<tr><td>${fmtDate(r.date)}</td><td class="mono">${esc(r.workerId)}</td><td>${esc(r.name)}</td>
            <td>${fmtTime(r.firstIn)}</td><td>${r.open ? '<span class="badge b-info">' + L('Belum keluar', 'Not out') + '</span>' : fmtTime(r.lastOut)}</td>
            <td>${Math.round(r.breakMin)}m</td><td>${minsToHM(r.workMin)}</td><td>${r.lateMin ? `<span class="badge b-warn">${r.lateMin}m</span>` : '-'}</td><td class="small">${esc(r.locName)}</td></tr>`).join('')
            || `<tr><td colspan="9" class="center muted">${L('Tiada data', 'No data')}</td></tr>`}</tbody>
        </table></div>
      </div>`;
    $$('[data-rt]', out).forEach(b => b.onclick = () => {
      $$('[data-rt]', out).forEach(x => x.classList.toggle('on', x === b));
      $('#rtSum').classList.toggle('hide', b.dataset.rt !== 'sum');
      $('#rtDay').classList.toggle('hide', b.dataset.rt !== 'day');
    });
    $('#rxl').disabled = false; $('#rpr').disabled = false; $('#rpdf').disabled = false;
    $('#rpdf').onclick = () => openPrint(staffReportHtml()) || toast(L('Benarkan pop-up untuk cetak.', 'Allow pop-ups to print.'), 'warn');
    $('#rxl').onclick = exportExcel;
  } catch (e) { console.error(e); out.innerHTML = `<div class="empty">${esc(authErr(e))}</div>`; }
}

// Laporan bulanan setiap pekerja (satu halaman seorang) — untuk ditandatangani / difailkan
function staffReportHtml() {
  const c = S.company, R = REPORT;
  const logo = c.logo ? `<img src="${c.logo}" alt="" style="height:44px;width:44px;object-fit:contain;border-radius:8px">` : '';
  const pages = R.summary.map(sm => {
    const w = S.workers.find(x => x.id === sm.id) || {};
    const rows = R.daily.filter(r => r.workerId === sm.id);
    return `<section class="pg">
      <div class="hd">${logo}<div><h1>${esc(c.name)}</h1><div class="sub">${L('Laporan Kehadiran Bulanan', 'Monthly Attendance Report')} · ${fmtDate(R.from)} – ${fmtDate(R.to)}</div></div></div>
      <table class="info"><tr><td><b>${L('Nama', 'Name')}</b></td><td>${esc(sm.name)}</td><td><b>ID</b></td><td>${esc(sm.id)}</td></tr>
        <tr><td><b>${L('Jawatan', 'Position')}</b></td><td>${esc(w.position || '-')}</td><td><b>${L('Jabatan', 'Department')}</b></td><td>${esc(sm.dept || '-')}</td></tr></table>
      <div class="boxes">
        <div><b>${sm.present}</b><span>${L('Hadir', 'Present')}</span></div><div><b>${sm.leave || 0}</b><span>${L('Cuti', 'Leave')}</span></div>
        <div><b>${sm.absent}</b><span>${L('Tidak hadir', 'Absent')}</span></div><div><b>${sm.lateDays}</b><span>${L('Hari lewat', 'Late days')} (${sm.lateMin}m)</span></div>
        <div><b>${minsToHM(sm.workMin)}</b><span>${L('Jam kerja', 'Work hours')}</span></div><div><b>${r2(sm.ot.normal + sm.ot.rest + sm.ot.holiday)}j</b><span>OT ${L('diluluskan', 'approved')}</span></div>
      </div>
      <table class="d"><thead><tr><th>${L('Tarikh', 'Date')}</th><th>${L('Masuk', 'In')}</th><th>${L('Keluar', 'Out')}</th><th>${L('Rehat', 'Break')}</th><th>${L('Jam kerja', 'Hours')}</th><th>${L('Lewat', 'Late')}</th><th>${L('Lokasi', 'Location')}</th></tr></thead>
        <tbody>${rows.map(r => `<tr><td>${fmtDate(r.date)}</td><td>${fmtTime(r.firstIn)}</td><td>${r.open ? '-' : fmtTime(r.lastOut)}</td><td>${Math.round(r.breakMin)}m</td><td>${minsToHM(r.workMin)}</td><td>${r.lateMin ? r.lateMin + 'm' : ''}</td><td>${esc(r.locName || '')}</td></tr>`).join('') || `<tr><td colspan="7" style="text-align:center">${L('Tiada rekod', 'No records')}</td></tr>`}</tbody></table>
      <div class="sig"><div>${L('Disediakan oleh', 'Prepared by')}</div><div>${L('Tandatangan pekerja', 'Staff signature')}</div><div>${L('Disahkan oleh', 'Verified by')}</div></div>
    </section>`;
  }).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(c.name)} — ${L('Laporan Kehadiran', 'Attendance Report')}</title><style>
    body{font:12px/1.4 Arial,Helvetica,sans-serif;color:#111;margin:0}
    .pg{padding:18mm 14mm;page-break-after:always}.pg:last-child{page-break-after:auto}
    .hd{display:flex;gap:12px;align-items:center;border-bottom:2px solid #111;padding-bottom:8px;margin-bottom:10px}
    h1{font-size:17px;margin:0}.sub{color:#444}
    .info{width:100%;border-collapse:collapse;margin-bottom:10px}.info td{padding:3px 6px;border:1px solid #ccc}
    .boxes{display:grid;grid-template-columns:repeat(6,1fr);gap:6px;margin-bottom:10px}
    .boxes div{border:1px solid #ccc;border-radius:6px;padding:6px;text-align:center}.boxes b{display:block;font-size:15px}.boxes span{font-size:10px;color:#555}
    .d{width:100%;border-collapse:collapse}.d th,.d td{border:1px solid #bbb;padding:3px 5px;text-align:left}.d th{background:#f1f1f1}
    .sig{display:grid;grid-template-columns:repeat(3,1fr);gap:24px;margin-top:40px}.sig div{border-top:1px solid #111;padding-top:4px;text-align:center}
    @page{size:A4;margin:0}
  </style></head><body>${pages}</body></html>`;
}

function exportExcel() {
  if (!window.XLSX || !REPORT) return toast(L('Modul Excel belum dimuatkan.', 'Excel module not loaded.'), 'warn');
  const wb = XLSX.utils.book_new();
  const head = [[S.company.name], [`${L('Laporan Kehadiran', 'Attendance Report')}: ${REPORT.from} – ${REPORT.to}`], []];
  const s1 = XLSX.utils.aoa_to_sheet([...head,
    ['ID', L('Nama', 'Name'), L('Jabatan', 'Department'), L('Hadir', 'Present'), L('Cuti', 'Leave'), L('Tidak hadir', 'Absent'), L('Hari lewat', 'Late days'), L('Minit lewat', 'Late mins'), L('Jam kerja', 'Hours'),
      L('OT hari biasa (jam)', 'OT normal (hrs)'), L('OT hari rehat (jam)', 'OT rest (hrs)'), L('OT cuti umum (jam)', 'OT holiday (hrs)')],
    ...REPORT.summary.map(r => [r.id, r.name, r.dept, r.present, r.leave, r.absent, r.lateDays, r.lateMin, +(r.workMin / 60).toFixed(2), r.ot.normal, r.ot.rest, r.ot.holiday])]);
  const s2 = XLSX.utils.aoa_to_sheet([...head,
    [L('Tarikh', 'Date'), 'ID', L('Nama', 'Name'), L('Masuk', 'In'), L('Keluar', 'Out'), L('Rehat (min)', 'Break (min)'), L('Jam kerja', 'Hours'), L('Lewat (min)', 'Late (min)'), L('Lokasi', 'Location')],
    ...REPORT.daily.map(r => [r.date, r.workerId, r.name, fmtTime(r.firstIn), r.open ? '' : fmtTime(r.lastOut), Math.round(r.breakMin), +(r.workMin / 60).toFixed(2), r.lateMin, r.locName])]);
  s1['!cols'] = [{ wch: 10 }, { wch: 28 }, { wch: 16 }, { wch: 8 }, { wch: 8 }, { wch: 11 }, { wch: 10 }, { wch: 11 }, { wch: 10 }, { wch: 14 }, { wch: 14 }, { wch: 16 }];
  s2['!cols'] = [{ wch: 12 }, { wch: 10 }, { wch: 28 }, { wch: 8 }, { wch: 8 }, { wch: 11 }, { wch: 10 }, { wch: 10 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(wb, s1, L('Ringkasan', 'Summary'));
  XLSX.utils.book_append_sheet(wb, s2, L('Harian', 'Daily'));
  XLSX.writeFile(wb, `Kehadiran_${S.company.code}_${REPORT.from}_${REPORT.to}.xlsx`);
}

// ================================================================ PENGUMUMAN
function viewNews() {
  $('#view').innerHTML = `
  <div class="card">
    <h3>${L('Hantar Pengumuman', 'Post Announcement')}</h3>
    <div class="field"><input class="input" id="nt" maxlength="120" placeholder="${L('Tajuk', 'Title')}"></div>
    <div class="field"><textarea class="input" id="nbd" maxlength="2000" placeholder="${L('Mesej kepada semua pekerja…', 'Message to all staff…')}"></textarea></div>
    <div class="field"><label class="lbl">${L('Undian (pilihan) — satu pilihan setiap baris', 'Poll (optional) — one option per line')}</label>
      <textarea class="input" id="nopt" maxlength="500" style="min-height:60px" placeholder="${L('cth:\nSetuju\nTidak setuju', 'e.g.\nAgree\nDisagree')}"></textarea></div>
    <button class="btn btn-primary" id="nsend">${icon('plus', 18)} ${L('Hantar', 'Post')}</button>
  </div>
  <div class="card"><h3>${L('Senarai Pengumuman', 'Announcements')}</h3><div id="nlist"></div></div>`;
  $('#nsend').onclick = async (e) => {
    const title = $('#nt').value.trim(), body = $('#nbd').value.trim();
    if (!title) return toast(L('Sila isi tajuk.', 'Please enter a title.'), 'warn');
    busy((e.__b = e.currentTarget), true);
    const options = $('#nopt').value.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 10);
    try { await addDoc(sub('announcements'), { title, body, options, createdAt: serverTimestamp(), by: S.user.email || '' }); $('#nt').value = ''; $('#nbd').value = ''; $('#nopt').value = ''; logAct('announcement.create', title); toast(L('Pengumuman dihantar.', 'Announcement posted.')); }
    catch (err) { toast(authErr(err), 'bad'); }
    finally { busy(e.__b || e.currentTarget, false); }
  };
  S.viewUnsub = onSnapshot(query(sub('announcements'), orderBy('createdAt', 'desc'), limit(50)), s => {
    $('#nlist').innerHTML = s.empty ? `<div class="empty">${L('Tiada pengumuman.', 'No announcements.')}</div>` : s.docs.map(d => {
      const a = d.data({ serverTimestamps: 'estimate' });
      return `<div class="day-row" style="align-items:flex-start"><div class="grow"><div class="bold">${esc(a.title)}</div>
        <div class="small" style="white-space:pre-wrap">${esc(a.body)}</div>
        ${(a.options || []).length ? `<div class="row" style="margin:.3rem 0" data-res="${d.id}">${a.options.map((o, i) => `<span class="badge" data-o="${i}">${esc(o)}: …</span>`).join('')}</div>` : ''}
        <div class="xs muted">${fmtDateTime(a.createdAt)}</div></div>
        <button class="icon-btn" data-dn="${d.id}">✕</button></div>`;
    }).join('');
    $$('[data-res]').forEach(async box => {
      try {
        const v = await getDocs(collection(db, 'companies', S.cid, 'announcements', box.dataset.res, 'votes'));
        const cnt = {}; v.docs.forEach(x => { cnt[x.data().opt] = (cnt[x.data().opt] || 0) + 1; });
        $$('[data-o]', box).forEach(b => { b.textContent = b.textContent.replace(/: …$/, '') + ': ' + (cnt[b.dataset.o] || 0); b.classList.add('b-brand'); });
      } catch {}
    });
    $$('[data-dn]').forEach(b => b.onclick = async () => {
      if (await confirmBox(L('Padam pengumuman ini?', 'Delete this announcement?'))) await deleteDoc(doc(db, 'companies', S.cid, 'announcements', b.dataset.dn));
    });
  });
}

// ================================================================ TETAPAN
function viewSettings() {
  const c = S.company, st = c.settings || {};
  const wd = st.workDays || [1, 2, 3, 4, 5];
  $('#view').innerHTML = `
  <div class="card">
    <div class="card-head"><h3>${L('Profil Syarikat', 'Company Profile')}</h3><span class="badge b-brand mono">${L('Kod', 'Code')}: ${esc(c.code)}</span></div>
    <p class="small muted">${L('Nama & logo ini dipaparkan pada halaman admin, halaman pekerja, slip & laporan.', 'This name & logo appear on the admin page, staff page, slips & reports.')}</p>
    <div class="row" style="margin:.6rem 0 1rem">
      <span id="logoPrev">${logoHtml(c, 'logo-lg')}</span>
      <div class="row" style="margin:0">
        <label class="btn btn-sm btn-soft" style="margin:0">${icon('plus', 16)} ${L('Muat naik logo', 'Upload logo')}<input type="file" accept="image/*" id="logoF" hidden></label>
        ${c.logo ? `<button class="btn btn-sm btn-ghost" id="logoX">${L('Buang logo', 'Remove logo')}</button>` : ''}
      </div>
    </div>
    <div class="grid2">
      <div class="field"><label class="lbl">${L('Nama syarikat', 'Company name')}</label><input class="input" id="sName" value="${esc(c.name)}"></div>
      <div class="field"><label class="lbl">${L('No. pendaftaran (SSM)', 'Registration no. (SSM)')}</label><input class="input" id="sSsm" value="${esc(c.ssm || '')}"></div>
      <div class="field"><label class="lbl">${L('No. majikan KWSP', 'EPF employer no.')}</label><input class="input" id="sEpfE" value="${esc(c.epfEmp || '')}"></div>
      <div class="field"><label class="lbl">${L('Kod majikan PERKESO', 'SOCSO employer code')}</label><input class="input" id="sSocE" maxlength="12" value="${esc(c.socsoEmp || '')}"></div>
      <div class="field"><label class="lbl">${L('No. E majikan (LHDN)', 'Employer E no. (LHDN)')}</label><input class="input" id="sTaxE" placeholder="E 1234567890" value="${esc(c.taxEmp || '')}"></div>
      <div class="field"><label class="lbl">${L('No. E ibu pejabat (jika lain)', 'HQ E no. (if different)')}</label><input class="input" id="sTaxHq" value="${esc(c.taxEmpHq || '')}"></div>
      <div class="field"><label class="lbl">${L('No. telefon', 'Phone no.')}</label><input class="input" id="sPhone" inputmode="tel" value="${esc(c.phone || '')}"></div>
      <div class="field"><label class="lbl">${L('E-mel syarikat', 'Company email')}</label><input class="input" id="sEmail" type="email" value="${esc(c.email || c.ownerEmail || '')}"></div>
      <div class="field"><label class="lbl">${L('No. faks (pilihan)', 'Fax no. (optional)')}</label><input class="input" id="sFax" inputmode="tel" value="${esc(c.fax || '')}"></div>
      <div class="field"><label class="lbl">${L('Warna tema', 'Theme colour')}</label><input class="input" type="color" id="sColor" value="${esc(c.color && c.color.toLowerCase() !== '#1d4ed8' ? c.color : '#d9b44a')}" style="height:46px;padding:.2rem"></div>
    </div>
    <div class="field"><label class="lbl">${L('Alamat', 'Address')}</label><textarea class="input" id="sAddr" style="min-height:70px">${esc(c.address || '')}</textarea></div>
    <div class="field"><label class="lbl">${L('Cop syarikat (untuk slip gaji, pilihan)', 'Company stamp (for payslips, optional)')}</label>
      <div class="row"><span id="stampPrev">${c.stamp ? `<img src="${c.stamp}" alt="" style="height:64px;border-radius:8px;background:#fff;padding:4px">` : `<span class="small muted">${L('Tiada cop', 'No stamp')}</span>`}</span>
        <label class="btn btn-sm btn-soft" style="margin:0">${icon('plus', 16)} ${L('Muat naik cop', 'Upload stamp')}<input type="file" accept="image/*" id="stampF" hidden></label>
        ${c.stamp ? `<button class="btn btn-sm btn-ghost" id="stampX" type="button">${L('Buang', 'Remove')}</button>` : ''}</div>
      <div class="xs muted">${L('Gunakan gambar cop berlatar putih / lutsinar (PNG).', 'Use a stamp image with a white / transparent background (PNG).')}</div></div>
    <button class="btn btn-primary" id="saveProf">${L('Simpan Profil', 'Save Profile')}</button>
  </div>

  <div class="card">
    <h3>${L('Waktu Kerja', 'Working Hours')}</h3>
    <div class="grid3">
      <div class="field"><label class="lbl">${L('Masuk', 'Start')}</label><input class="input" type="time" id="wS" value="${esc(st.workStart || '09:00')}"></div>
      <div class="field"><label class="lbl">${L('Keluar', 'End')}</label><input class="input" type="time" id="wE" value="${esc(st.workEnd || '18:00')}"></div>
      <div class="field"><label class="lbl">${L('Tempoh tenggang lewat (minit)', 'Late grace (minutes)')}</label><input class="input" type="number" min="0" max="120" id="wG" value="${st.grace ?? 10}"></div>
    </div>
    <label class="lbl">${L('Hari bekerja', 'Work days')}</label>
    <div class="row" style="margin-bottom:1rem">${[1, 2, 3, 4, 5, 6, 0].map(d => `<label class="check"><input type="checkbox" data-wd="${d}" ${wd.includes(d) ? 'checked' : ''}>${dayName(d)}</label>`).join('')}</div>
    <h3 style="margin-top:.6rem">${L('Rehat & OT Automatik', 'Automatic Break & OT')}</h3>
    <div class="set-row"><div><b>${L('Rehat automatik', 'Automatic break')}</b><div class="small muted">${L('Masa rehat ditolak sendiri untuk semua pekerja — tidak perlu punch rehat. Syif boleh ada masa rehat sendiri.', 'Break time is deducted automatically for all staff — no break punch needed. Shifts can have their own break time.')}</div></div>
      <label class="switch"><input type="checkbox" id="tABrk" ${st.autoBreak ? 'checked' : ''}><span></span></label></div>
    <div class="grid2" style="margin-top:.4rem">
      <div class="field"><label class="lbl">${L('Rehat mula', 'Break from')}</label><input class="input" type="time" id="wBs" value="${esc(st.breakStart || '13:00')}"></div>
      <div class="field"><label class="lbl">${L('Rehat tamat', 'Break until')}</label><input class="input" type="time" id="wBe" value="${esc(st.breakEnd || '14:00')}"></div>
    </div>
    <div class="set-row"><div><b>${L('OT automatik', 'Automatic OT')}</b><div class="small muted">${L('Bila pekerja keluar lewat dari tamat syif, atau masuk semula (cth: waktu malam), jam OT dikira dan dihantar ke Kelulusan. Hari rehat / cuti umum: semua jam dikira OT.', 'When staff clock out after shift end, or come back (e.g. at night), OT hours are calculated and sent to Approvals. Rest days / public holidays: all hours count as OT.')}</div></div>
      <label class="switch"><input type="checkbox" id="tAOT" ${st.autoOT ? 'checked' : ''}><span></span></label></div>
    <div class="grid2" style="margin-top:.4rem">
      <div class="field"><label class="lbl">${L('OT minimum (minit)', 'Minimum OT (minutes)')}</label><input class="input" type="number" min="0" id="wOm" value="${st.otMin ?? 30}"></div>
      <div class="field"><label class="lbl">${L('Bundar ke bawah setiap (minit)', 'Round down to every (minutes)')}</label><input class="input" type="number" min="1" id="wOr" value="${st.otRound ?? 15}"></div>
    </div>
    <div class="set-row"><div><b>${L('Tamat kerja automatik', 'Automatic clock-out')}</b><div class="small muted">${L('Pekerja yang lupa tekan Tamat Kerja dikeluarkan automatik pada waktu tamat syif (ditanda AUTO; pekerja dapat notifikasi & boleh mohon pembetulan jika masih bekerja). Mula Kerja tetap manual.', 'Staff who forget to tap End Work are clocked out automatically at shift end (marked AUTO; they get a notification & can request a fix if still working). Start Work stays manual.')}</div></div>
      <label class="switch"><input type="checkbox" id="tAOut" ${st.autoOut !== false ? 'checked' : ''}><span></span></label></div>
    <div class="grid2">
      <div class="field"><label class="lbl">${L('Semak selepas tamat syif (minit)', 'Check after shift end (minutes)')}</label><input class="input" type="number" min="0" max="240" id="wAOut" value="${st.autoOutAfter ?? 30}"></div>
      <div class="field"><label class="lbl">${L('Hari rehat / cuti umum: keluar automatik selepas (jam dari masuk)', 'Rest day / public holiday: auto clock-out after (hours from clock-in)')}</label><input class="input" type="number" min="1" max="16" step="0.5" id="wAOffH" value="${st.offDayAutoOutHrs ?? 9}"></div>
    </div>
    <p class="xs muted" style="margin-top:-.2rem">${L('Bila pembetulan punch "Tamat Kerja" diluluskan, rekod AUTO diganti dengan masa sebenar dan OT (jika OT automatik hidup) dikira semula & dihantar ke Kelulusan.', 'When a "Clock Out" punch correction is approved, the AUTO record is replaced with the real time and OT (if automatic OT is on) is recalculated & sent to Approvals.')}</p>
    <div class="set-row"><div><b>${L('Jejak lokasi waktu kerja', 'Work-hours location trail')}</b><div class="small muted">${L('Semasa bekerja (bukan rehat), lokasi pekerja direkod lebih kurang setiap 2 jam bila app dibuka — hanya jika berpindah lebih 100 m. Pekerja dapat notifikasi peringatan. Berguna untuk rekod tapak & tuntutan perjalanan. Tiada rekod di luar waktu kerja.', 'While working (not on break), staff location is recorded about every 2 hours when the app is open — only if they moved more than 100 m. Staff get a reminder notification. Useful for site records & travel claims. Nothing is recorded outside working hours.')}</div></div>
      <label class="switch"><input type="checkbox" id="tTrail" ${st.trail ? 'checked' : ''}><span></span></label></div>
    <h3 style="margin-top:.6rem">${L('Tetapan Clock-in', 'Clock-in Settings')}</h3>
    <div class="set-row"><div><b>${L('Selfie wajib semasa punch', 'Selfie required when punching')}</b><div class="small muted">${L('Gambar disimpan sebagai bukti (tanpa pengecaman wajah).', 'Photo kept as proof (no face recognition).')}</div></div>
      <label class="switch"><input type="checkbox" id="tSelfie" ${st.selfie !== false ? 'checked' : ''}><span></span></label></div>
    <div class="set-row"><div><b>${L('Satu telefon seorang pekerja', 'One phone per staff')}</b><div class="small muted">${L('Akaun dikunci pada telefon pertama yang log masuk.', 'Account locks to the first phone that logs in.')}</div></div>
      <label class="switch"><input type="checkbox" id="tDev" ${st.oneDevice ? 'checked' : ''}><span></span></label></div>
    <div class="set-row"><div><b>${L('Butang Update Kerja (luar pejabat)', 'Work Update button (outside office)')}</b><div class="small muted">${L('Muncul hanya bila pekerja berada di luar kawasan pejabat. Lokasi GPS, kerja & gambar dikemas kini ke Jadual & Catatan.', 'Appears only when staff are outside the office area. GPS location, work & photo update Schedule & Notes.')}</div></div>
      <label class="switch"><input type="checkbox" id="tVisit" ${st.visits ? 'checked' : ''}><span></span></label></div>
    <button class="btn btn-primary" id="saveWork" style="margin-top:.8rem">${L('Simpan Tetapan', 'Save Settings')}</button>
  </div>

  <div class="card">
    <h3>${L('Jabatan', 'Departments')}</h3>
    <div class="chips" id="deptChips" style="margin-bottom:.7rem"></div>
    <div class="row"><input class="input grow" id="deptIn" style="max-width:300px" placeholder="${L('Nama jabatan', 'Department name')}">
      <button class="btn btn-plus" id="deptAdd">${icon('plus', 16)} ${L('Tambah', 'Add')}</button></div>
  </div>

  <div class="card">
    <h3>${L('Jenis Cuti', 'Leave Types')}</h3>
    <p class="small muted">${L('Kelayakan lalai setahun. Boleh diubah untuk setiap pekerja.', 'Default yearly entitlement. Can be changed per staff.')}</p>
    <div id="ltBox">${leaveTypes(c).map(ltRow).join('')}</div>
    <div class="row"><button class="btn btn-sm btn-plus" id="ltAdd">${icon('plus', 16)} ${L('Tambah Jenis Cuti', 'Add Leave Type')}</button>
      <button class="btn btn-primary btn-sm" id="ltSave">${L('Simpan', 'Save')}</button></div>
    <div class="sec-title">${L('Pro-rata & Bawa ke Hadapan', 'Pro-rata & Carry Forward')}</div>
    <div class="set-row"><div><b>${L('Cuti tahunan pro-rata', 'Pro-rated annual leave')}</b><div class="small muted">${L('Pekerja yang mula bekerja tahun ini dapat cuti tahunan ikut bulan berkhidmat (perlu Tarikh Mula Kerja dalam profil).', 'Staff who joined this year get annual leave by months served (needs Start Date in the profile).')}</div></div>
      <label class="switch"><input type="checkbox" id="lvPr" ${c.settings?.leaveProrata ? 'checked' : ''}><span></span></label></div>
    <div class="set-row"><div><b>${L('Had bawa ke hadapan (hari)', 'Carry-forward limit (days)')}</b><div class="small muted">${L('Baki cuti tahunan maksimum yang boleh dibawa ke tahun baharu.', 'Maximum unused annual leave carried into the new year.')}</div></div>
      <input class="input" type="number" min="0" step="0.5" id="lvCarryMax" value="${c.settings?.carryMax ?? 5}" style="max-width:100px"></div>
    <div class="row"><button class="btn btn-primary btn-sm" id="lvSave">${L('Simpan', 'Save')}</button>
      <button class="btn btn-soft btn-sm" id="lvCarry">${L(`Kira baki bawa ke ${new Date().getFullYear()}`, `Calculate carry-forward into ${new Date().getFullYear()}`)}</button></div>
  </div>

  <div class="card">
    <h3>${L('Cuti Umum', 'Public Holidays')}</h3>
    <p class="small muted">${L('Hari cuti umum tidak dikira tidak hadir, dan OT pada hari ini guna kadar cuti umum.', 'Holidays are not counted as absent, and OT on these days uses the holiday rate.')}</p>
    <div id="holBox">${[...(c.holidays || [])].sort((a, b) => a.date.localeCompare(b.date)).map(holRow).join('')}</div>
    <div class="row">
      <button class="btn btn-sm btn-plus" id="holAdd">${icon('plus', 16)} ${L('Tambah Cuti Umum', 'Add Holiday')}</button>
      <button class="btn btn-sm btn-soft" id="holFixed">${L('+ Cuti tetap kebangsaan', '+ Fixed national holidays')} ${new Date().getFullYear()}</button>
      <button class="btn btn-sm btn-soft" id="holCopy">${L('Salin dari tahun lepas', 'Copy from last year')}</button>
      <button class="btn btn-primary btn-sm" id="holSave">${L('Simpan', 'Save')}</button>
    </div>
    <p class="xs muted" style="margin-top:.5rem">${L('Cuti agama (Hari Raya, CNY, Deepavali dll.) berubah setiap tahun — sila tambah sendiri ikut kalendar rasmi negeri anda.', 'Religious holidays (Hari Raya, CNY, Deepavali etc.) change yearly — add them from your state\'s official calendar.')}</p>
  </div>

  ${isOwner() ? `<div class="card">
    <div class="card-head"><h3>${L('Admin & Penyelia', 'Admins & Supervisors')}</h3>
      <button class="btn btn-sm btn-plus" id="admAdd">${icon('plus', 16)} ${L('Tambah Admin', 'Add Admin')}</button></div>
    <p class="small muted">${L('Pengurus: semua kecuali langganan & urus admin. Penyelia: dashboard, jadual, kelulusan, tugasan, laporan & pengumuman sahaja.', 'Manager: everything except subscription & admin management. Supervisor: dashboard, roster, approvals, tasks, reports & announcements only.')}</p>
    <div id="admList"><div class="loader" style="min-height:60px"><span class="spin"></span></div></div>
  </div>` : ''}

  <div class="card">
    <h3>${L('Akaun', 'Account')}</h3>
    <div class="set-row"><span class="muted">${L('E-mel', 'Email')}</span><b>${esc(S.user.email || '')}</b></div>
    <div class="set-row"><span class="muted">${L('Bahasa', 'Language')}</span>${langBtn().replace('lang-btn', 'btn btn-sm btn-ghost')}</div>
    <div class="set-row hide" id="pushRow"><span class="muted">${L('Notifikasi push (permohonan baharu)', 'Push notifications (new requests)')}</span>
      <button class="btn btn-sm btn-ghost" id="pushA">${L('Hidupkan', 'Turn on')}</button></div>
    <div class="set-row"><span class="muted">${L('Pautan login pekerja', 'Staff login link')}</span>
      <button class="btn btn-sm btn-ghost" id="cpLink">${esc(location.host)}/worker · ${L('Salin', 'Copy')}</button></div>
  </div>`;

  let logo = c.logo || '';
  $('#logoF').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      logo = await fileToDataURL(f, 200, 'image/png');
      if (logo.length > 150000) logo = await fileToDataURL(f, 160, 'image/jpeg', 0.85);
      $('#logoPrev').innerHTML = logoHtml({ ...c, logo }, 'logo-lg');
    } catch { toast(L('Gagal membaca imej.', 'Failed to read image.'), 'bad'); }
  };
  $('#logoX') && ($('#logoX').onclick = () => { logo = ''; $('#logoPrev').innerHTML = logoHtml({ ...c, logo: '' }, 'logo-lg'); });
  let stamp = c.stamp || '';
  $('#stampF').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      stamp = await fileToDataURL(f, 260, 'image/png');
      if (stamp.length > 180000) stamp = await fileToDataURL(f, 200, 'image/jpeg', 0.85);
      $('#stampPrev').innerHTML = `<img src="${stamp}" alt="" style="height:64px;border-radius:8px;background:#fff;padding:4px">`;
    } catch { toast(L('Gagal membaca imej.', 'Failed to read image.'), 'bad'); }
  };
  $('#stampX') && ($('#stampX').onclick = () => { stamp = ''; $('#stampPrev').innerHTML = `<span class="small muted">${L('Cop akan dibuang selepas Simpan.', 'Stamp will be removed after Save.')}</span>`; });
  $('#saveProf').onclick = async (e) => {
    const name = $('#sName').value.trim();
    if (!name) return toast(L('Nama syarikat diperlukan.', 'Company name required.'), 'warn');
    const color = $('#sColor').value;
    busy((e.__b = e.currentTarget), true);
    try {
      const b = writeBatch(db);
      b.update(cRef(), { name, logo, color, stamp, ssm: $('#sSsm').value.trim(), epfEmp: $('#sEpfE').value.trim(), socsoEmp: $('#sSocE').value.trim().toUpperCase(), taxEmp: $('#sTaxE').value.trim(), taxEmpHq: $('#sTaxHq').value.trim(), phone: $('#sPhone').value.trim(), fax: $('#sFax').value.trim(), email: $('#sEmail').value.trim(), address: $('#sAddr').value.trim() });
      b.update(doc(db, 'companyCodes', c.code), { name, logo, color });
      await b.commit();
      logAct('settings.profile', name);
      toast(L('Profil disimpan.', 'Profile saved.'));
    } catch (err) { toast(authErr(err), 'bad'); }
    finally { busy(e.__b || e.currentTarget, false); }
  };
  $('#saveWork').onclick = async (e) => {
    busy((e.__b = e.currentTarget), true);
    try {
      await updateDoc(cRef(), {
        'settings.workStart': $('#wS').value || '09:00', 'settings.workEnd': $('#wE').value || '18:00',
        'settings.grace': Number($('#wG').value || 0),
        'settings.autoBreak': $('#tABrk').checked, 'settings.breakStart': $('#wBs').value || '', 'settings.breakEnd': $('#wBe').value || '',
        'settings.autoOT': $('#tAOT').checked, 'settings.otMin': Number($('#wOm').value || 0), 'settings.otRound': Math.max(1, Number($('#wOr').value || 15)),
        'settings.autoOut': $('#tAOut').checked, 'settings.autoOutAfter': Math.max(0, Number($('#wAOut').value || 0)), 'settings.offDayAutoOutHrs': Math.min(16, Math.max(1, Number($('#wAOffH').value || 9))), 'settings.trail': $('#tTrail').checked,
        'settings.workDays': $$('[data-wd]').filter(x => x.checked).map(x => Number(x.dataset.wd)),
        'settings.selfie': $('#tSelfie').checked, 'settings.oneDevice': $('#tDev').checked, 'settings.visits': $('#tVisit').checked
      });
      logAct('settings.work');
      toast(L('Tetapan disimpan.', 'Settings saved.'));
    } catch (err) { toast(authErr(err), 'bad'); }
    finally { busy(e.__b || e.currentTarget, false); }
  };
  const drawDepts = () => {
    const d = S.company.departments || [];
    $('#deptChips').innerHTML = d.length ? d.map((x, i) => `<span class="chip">${esc(x)}<button data-dd="${i}">✕</button></span>`).join('') : `<span class="small muted">${L('Tiada jabatan.', 'No departments.')}</span>`;
    $$('[data-dd]').forEach(b => b.onclick = async () => {
      const arr = [...(S.company.departments || [])]; arr.splice(Number(b.dataset.dd), 1);
      await updateDoc(cRef(), { departments: arr }); S.company.departments = arr; drawDepts();
    });
  };
  drawDepts();
  $('#deptAdd').onclick = async () => {
    const v = $('#deptIn').value.trim(); if (!v) return;
    const arr = [...new Set([...(S.company.departments || []), v])];
    await updateDoc(cRef(), { departments: arr }); S.company.departments = arr; $('#deptIn').value = ''; drawDepts();
  };
  $('#cpLink').onclick = () => copyText(location.origin + '/worker');

  if (!S.me.support) pushAvailable().then(ok => {
    if (!ok || !$('#pushRow')) return;
    $('#pushRow').classList.remove('hide');
    if (Notification.permission === 'granted') $('#pushA').textContent = '✓ ' + L('Aktif', 'On');
    $('#pushA').onclick = async () => {
      try { await enablePush(S.cid, S.user.uid, { role: 'admin', email: S.user.email || '', perm: perm() }); $('#pushA').textContent = '✓ ' + L('Aktif', 'On'); }
      catch { toast(L('Notifikasi tidak dibenarkan oleh pelayar.', 'Notifications blocked by the browser.'), 'warn'); }
    };
  });
  if ($('#admList')) { drawAdmins(); $('#admAdd').onclick = addAdmin; }

  // Jenis cuti
  const ltBox = $('#ltBox'); bindDyn(ltBox);
  $('#ltAdd').onclick = () => ltBox.insertAdjacentHTML('beforeend', ltRow({}));
  $('#ltSave').onclick = async (e) => {
    const rows = $$('[data-row="lt"]', ltBox).map(r => ({
      id: r.dataset.id || ('t' + Math.random().toString(36).slice(2, 8)),
      name: $('[data-k="name"]', r).value.trim(), days: Number($('[data-k="days"]', r).value || 0), paid: $('[data-k="paid"]', r).checked
    })).filter(x => x.name);
    busy((e.__b = e.currentTarget), true);
    try { await updateDoc(cRef(), { leaveTypes: rows }); toast(L('Jenis cuti disimpan.', 'Leave types saved.')); viewSettings(); }
    catch (err) { toast(authErr(err), 'bad'); busy(e.__b || e.currentTarget, false); }
  };
  // Pro-rata & bawa ke hadapan
  $('#lvSave').onclick = async (e) => {
    busy((e.__b = e.currentTarget), true);
    try { await updateDoc(cRef(), { 'settings.leaveProrata': $('#lvPr').checked, 'settings.carryMax': Number($('#lvCarryMax').value || 0) }); toast(L('Disimpan.', 'Saved.')); }
    catch (err) { toast(authErr(err), 'bad'); } finally { busy(e.__b || e.currentTarget, false); }
  };
  $('#lvCarry').onclick = async (e) => {
    const Y = new Date().getFullYear(), max = Number($('#lvCarryMax').value || 0);
    busy((e.__b = e.currentTarget), true);
    try {
      const s = await getDocs(query(sub('requests'), where('kind', '==', 'leave')));
      const prev = s.docs.map(d => d.data()).filter(r => r.status === 'approved' && String(r.from || '').startsWith(String(Y - 1)));
      const rows = S.workers.filter(w => w.active !== false).map(w => {
        const b = leaveBalances(S.company, { ...w, leaveCarryYear: w.leaveCarryYear ?? Y - 1 }, prev.filter(r => r.workerId === w.id), Y - 1).find(x => x.id === 'annual');
        const left = Math.max(0, b ? b.left : 0);
        return { w, left, carry: Math.min(max, left) };
      });
      busy(e.__b || e.currentTarget, false);
      modal({
        title: L(`Baki cuti tahunan dibawa ke ${Y}`, `Annual leave carried into ${Y}`), wide: true,
        body: `<p class="small muted">${L(`Baki cuti tahunan ${Y - 1} setiap pekerja, dihadkan kepada ${max} hari.`, `Each staff member's unused ${Y - 1} annual leave, capped at ${max} days.`)}</p>
          <div class="table-wrap" style="max-height:340px;overflow:auto"><table><thead><tr><th>${L('Pekerja', 'Staff')}</th><th class="right">${L(`Baki ${Y - 1}`, `${Y - 1} balance`)}</th><th class="right">${L('Dibawa', 'Carried')}</th></tr></thead><tbody>
          ${rows.map(r => `<tr><td>${esc(r.w.name)} <span class="xs muted mono">${esc(r.w.id)}</span></td><td class="right">${r.left}</td><td class="right"><b>${r.carry}</b></td></tr>`).join('')}</tbody></table></div>`,
        actions: [{ label: L('Batal', 'Cancel') }, { label: L('Simpan ke profil pekerja', 'Save to staff profiles'), cls: 'btn-primary', onClick: async () => {
          const b = writeBatch(db);
          rows.forEach(r => b.update(doc(db, 'companies', S.cid, 'workers', r.w.id), { 'leaveCarry.annual': r.carry, leaveCarryYear: Y }));
          await b.commit(); logAct('leave.carry', `${Y}`); toast(L('Baki bawa ke hadapan disimpan.', 'Carry-forward saved.'));
        } }]
      });
    } catch (err) { toast(authErr(err), 'bad'); busy(e.__b || e.currentTarget, false); }
  };

  // Cuti umum
  const holBox = $('#holBox'); bindDyn(holBox);
  const readHol = () => $$('[data-row="hol"]', holBox).map(r => ({ date: $('[data-k="date"]', r).value, name: $('[data-k="name"]', r).value.trim() })).filter(h => h.date);
  const drawHol = (list) => { holBox.innerHTML = list.sort((a, b) => a.date.localeCompare(b.date)).map(holRow).join(''); };
  const mergeHol = (add) => { const m = {}; [...readHol(), ...add].forEach(h => { m[h.date] = h; }); drawHol(Object.values(m)); };
  $('#holAdd').onclick = () => holBox.insertAdjacentHTML('beforeend', holRow({}));
  $('#holFixed').onclick = () => { mergeHol(fixedNationalHolidays(new Date().getFullYear())); toast(L('Ditambah. Tekan Simpan.', 'Added. Press Save.'), 'warn'); };
  $('#holCopy').onclick = () => {
    const y = new Date().getFullYear();
    const prev = readHol().filter(h => h.date.startsWith(String(y - 1))).map(h => ({ date: (y) + h.date.slice(4), name: h.name }));
    if (!prev.length) return toast(L(`Tiada cuti umum ${y - 1} untuk disalin.`, `No ${y - 1} holidays to copy.`), 'warn');
    mergeHol(prev);
    toast(L('Disalin. Semak tarikh cuti agama, kemudian tekan Simpan.', 'Copied. Check religious holiday dates, then press Save.'), 'warn', 5000);
  };
  $('#holSave').onclick = async (e) => {
    busy((e.__b = e.currentTarget), true);
    try { await updateDoc(cRef(), { holidays: readHol() }); toast(L('Cuti umum disimpan.', 'Holidays saved.')); }
    catch (err) { toast(authErr(err), 'bad'); }
    finally { busy(e.__b || e.currentTarget, false); }
  };
  // Kadar OT
}

function ltRow(t = {}) {
  return `<div class="dyn-row ded" data-row="lt" data-id="${esc(t.id || '')}">
    <input class="input" data-k="name" placeholder="${L('Nama cuti', 'Leave name')}" value="${esc(t.name || '')}">
    <input class="input" data-k="days" type="number" min="0" step="0.5" placeholder="${L('Hari', 'Days')}" value="${t.days ?? ''}">
    <label class="check"><input type="checkbox" data-k="paid" ${t.paid !== false ? 'checked' : ''}>${L('Bergaji', 'Paid')}</label>
    <button type="button" class="icon-btn" data-del>✕</button>
  </div>`;
}
function holRow(h = {}) {
  return `<div class="dyn-row ded" data-row="hol" style="grid-template-columns:1fr 2fr auto">
    <input class="input" data-k="date" type="date" value="${esc(h.date || '')}">
    <input class="input" data-k="name" placeholder="${L('Nama cuti umum', 'Holiday name')}" value="${esc(h.name || '')}">
    <button type="button" class="icon-btn" data-del>✕</button>
  </div>`;
}

// ================================================================ LANGGANAN
async function viewBilling() {
  const c = S.company, d = daysLeft(c);
  $('#view').innerHTML = `
  ${S.isSuper ? `<div class="card" style="border-color:var(--gold)"><div class="row between"><div><b>⚙️ Super Admin</b>
    <div class="small muted">${L('Jualan · ubah langganan · kod promo · harga', 'Sales · change subscriptions · promo codes · pricing')}</div></div>
    <a class="btn btn-primary" href="/superadmin.html">${L('Buka', 'Open')}</a></div></div>` : ''}
  <div class="card">
    <h3>${L('Status Langganan', 'Subscription Status')}</h3>
    <div class="stats" style="margin:.6rem 0 0">
      <div class="stat ${isExpired(c) ? 'bad' : c.status === 'trial' ? 'warn' : 'ok'}"><div class="t">${L('Pakej', 'Plan')}</div>
        <div class="n" style="font-size:1.2rem">${c.status === 'suspended' ? L('Digantung', 'Suspended') : c.status === 'trial' ? L('Percubaan', 'Trial') : planName(c.plan)}</div></div>
      <div class="stat"><div class="t">${L('Tamat pada', 'Expires on')}</div><div class="n" style="font-size:1.2rem">${fmtDate(c.expiry)}</div></div>
      <div class="stat ${d <= 7 ? 'warn' : 'info'}"><div class="t">${L('Baki', 'Remaining')}</div><div class="n" style="font-size:1.2rem">${Math.max(0, d)} ${L('hari', 'days')}</div></div>
      <div class="stat"><div class="t">${L('Pekerja', 'Staff')}</div><div class="n" style="font-size:1.2rem">${S.workers.length}</div></div>
    </div>
  </div>
  <div class="card"><h3>${L('Kod Promo', 'Promo Code')}</h3>
    <div class="row"><input class="input id-input" id="promoIn" style="max-width:220px" placeholder="KOD">
      <button class="btn btn-soft" id="promoBtn">${L('Guna', 'Apply')}</button><span class="small" id="promoMsg">${S.promo ? `✓ ${esc(S.promo.code)} −${S.promo.value}%` : ''}</span></div></div>
  <div class="card"><h3>${L('Perbaharui / Naik Taraf', 'Renew / Upgrade')}</h3>
    <p class="small muted">${L('Tempoh baharu akan ditambah selepas tarikh tamat semasa.', 'New period is added after the current expiry date.')}</p>
    <div id="bPlans" style="margin-top:.8rem"></div></div>
  <div class="card"><h3>${L('Sejarah Bayaran', 'Payment History')}</h3><div id="bHist"><div class="loader" style="min-height:80px"><span class="spin"></span></div></div></div>`;
  renderPlans($('#bPlans'));
  $('#promoBtn').onclick = async (e) => {
    const code = $('#promoIn').value.trim().toUpperCase(); if (!code) return;
    busy((e.__b = e.currentTarget), true);
    try {
      const r = await call('pa_redeemPromo', { code });
      if (r.type === 'days') { toast(L(`Berjaya! Langganan dilanjutkan ${r.value} hari.`, `Done! Subscription extended by ${r.value} days.`)); logAct('promo.redeem', code); }
      else { S.promo = { code, value: r.value }; toast(L(`Diskaun ${r.value}% akan digunakan semasa bayaran.`, `${r.value}% discount will apply at payment.`)); viewBilling(); }
    } catch (err) { toast(err.message || String(err), 'bad', 5000); }
    finally { busy(e.__b || e.currentTarget, false); }
  };
  try {
    const s = await getDocs(query(collection(db, 'payments'), where('cid', '==', S.cid)));
    const list = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (toDate(b.createdAt)?.getTime() || 0) - (toDate(a.createdAt)?.getTime() || 0));
    $('#bHist').innerHTML = list.length ? `<div class="table-wrap"><table>
      <thead><tr><th>${L('Tarikh', 'Date')}</th><th>${L('Pakej', 'Plan')}</th><th>${L('Jumlah', 'Amount')}</th><th>${L('Status', 'Status')}</th><th>Ref</th><th></th></tr></thead>
      <tbody>${list.map(p => `<tr><td>${fmtDateTime(p.createdAt)}</td><td>${planName(p.plan)}</td><td>${money(p.amount)}</td>
        <td><span class="badge ${p.status === 'paid' ? 'b-ok' : p.status === 'failed' ? 'b-bad' : 'b-warn'}">${p.status === 'paid' ? L('Berjaya', 'Paid') : p.status === 'failed' ? L('Gagal', 'Failed') : L('Menunggu', 'Pending')}</span></td>
        <td class="xs mono">${esc(p.billCode || p.id)}</td><td>${p.status === 'paid' ? `<button class="btn btn-sm btn-soft" data-rcpt="${esc(p.id)}">${icon('print', 14)} ${L('Resit', 'Receipt')}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`
      : `<div class="empty small">${L('Tiada bayaran lagi.', 'No payments yet.')}</div>`;
    $$('[data-rcpt]').forEach(b => b.onclick = () => openPrint(receiptHtml(list.find(x => x.id === b.dataset.rcpt)), false) || toast(L('Benarkan pop-up.', 'Allow pop-ups.'), 'warn'));
  } catch (e) { $('#bHist').innerHTML = `<div class="empty small">${esc(authErr(e))}</div>`; }
}
// Resit langganan (cetak / PDF)
function receiptHtml(p) {
  const c = S.company, sp = S.plans || {};
  const d = (t) => { const x = toDate(t); return x ? x.toLocaleDateString('en-GB') : '-'; };
  const no = 'PA-' + (toDate(p.paidAt) || new Date()).toISOString().slice(0, 7).replace('-', '') + '-' + String(p.id).slice(-6).toUpperCase();
  return `<!doctype html><html><head><meta charset="utf-8"><title>${L('Resit', 'Receipt')} ${no}</title><style>
    *{box-sizing:border-box} body{font-family:Arial,Helvetica,sans-serif;color:#111;margin:0;padding:32px;font-size:13px}
    .w{max-width:720px;margin:0 auto} .top{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #111827;padding-bottom:14px}
    .brand{display:flex;gap:12px;align-items:center} .brand b{font-size:18px} h1{font-size:22px;margin:0;letter-spacing:.06em}
    table{width:100%;border-collapse:collapse;margin-top:18px} th,td{border:1px solid #ccc;padding:8px 10px;text-align:left} th{background:#f2f4f7}
    .r{text-align:right} .meta td{border:0;padding:3px 0} .muted{color:#666;font-size:11px} .tot td{font-weight:700;background:#fff8e1}
    .paid{display:inline-block;border:2px solid #16a34a;color:#16a34a;font-weight:700;padding:4px 12px;border-radius:6px;transform:rotate(-4deg);margin-top:16px}
    @media print{body{padding:0}}
  </style></head><body><div class="w">
    <div class="top"><div class="brand"><img src="${location.origin}/icon.svg" width="44" height="44" alt=""><div><b>${esc(sp.sellerName || 'KUKUSAN LEGACY')}</b><div class="muted">ProAttendance${sp.sellerSsm ? ' · SSM ' + esc(sp.sellerSsm) : ''}</div>
      <div class="muted">${esc(sp.sellerAddr || '')}${sp.sellerEmail ? '<br>' + esc(sp.sellerEmail) : ''}</div></div></div>
      <div style="text-align:right"><h1>${L('RESIT', 'RECEIPT')}</h1><div class="muted">No. ${no}</div><div class="muted">${L('Tarikh', 'Date')}: ${d(p.paidAt || p.createdAt)}</div></div></div>
    <table class="meta" style="margin-top:14px"><tr><td style="width:120px" class="muted">${L('Diterima daripada', 'Received from')}</td><td><b>${esc(c.name)}</b></td></tr>
      <tr><td class="muted">${L('Alamat', 'Address')}</td><td>${esc(c.address || '-')}</td></tr><tr><td class="muted">${L('E-mel', 'Email')}</td><td>${esc(c.email || c.ownerEmail || '-')}</td></tr>
      <tr><td class="muted">${L('Kod syarikat', 'Company code')}</td><td>${esc(c.code)}</td></tr></table>
    <table><thead><tr><th>${L('Perkara', 'Description')}</th><th class="r">${L('Jumlah (RM)', 'Amount (RM)')}</th></tr></thead><tbody>
      <tr><td>${L('Langganan ProAttendance', 'ProAttendance subscription')} — ${esc(planName(p.plan))}${p.newExpiry ? `<div class="muted">${L('Aktif sehingga', 'Active until')} ${d(p.newExpiry)}</div>` : ''}${p.promo ? `<div class="muted">${L('Kod promo', 'Promo code')}: ${esc(p.promo)}${p.discount ? ` (−${Number(p.discount)}%)` : ''}</div>` : ''}</td><td class="r">${Number(p.amount || 0).toFixed(2)}</td></tr>
      <tr class="tot"><td class="r">${L('JUMLAH DIBAYAR', 'TOTAL PAID')}</td><td class="r">RM ${Number(p.amount || 0).toFixed(2)}</td></tr></tbody></table>
    <table class="meta" style="margin-top:12px"><tr><td style="width:120px" class="muted">${L('Kaedah', 'Method')}</td><td>ToyyibPay (FPX / ${L('kad', 'card')})</td></tr>
      <tr><td class="muted">${L('Rujukan', 'Reference')}</td><td>${esc(p.refNo || p.billCode || p.id)}</td></tr></table>
    <div class="paid">${L('DIBAYAR', 'PAID')}</div>
    <p class="muted" style="margin-top:28px">${L('Resit ini dijana oleh komputer dan tidak memerlukan tandatangan.', 'This is a computer-generated receipt; no signature is required.')}</p>
  </div><script>setTimeout(()=>print(),400)</script></body></html>`;
}
function planName(p) {
  return ({ monthly: L('Bulanan', 'Monthly'), sixMonth: L('6 Bulan', '6 Months'), yearly: L('Tahunan', 'Yearly'), trial: L('Percubaan', 'Trial'), manual: L('Manual', 'Manual') })[p] || (p || '-');
}

const CLAIM_LABEL = (k) => ({ mileage: L('Perbatuan', 'Mileage'), toll: L('Tol', 'Toll'), parking: L('Parkir', 'Parking'), fuel: L('Minyak', 'Fuel'),
  outstation: L('Elaun Outstation', 'Outstation'), overnight: L('Elaun Bermalam', 'Overnight'), meal: L('Makan', 'Meals'), hotel: L('Hotel', 'Hotel'),
  transport: L('Pengangkutan', 'Transport'), other: L('Lain-lain', 'Others') })[k] || k;
function claimItemsHtml(r) {
  const unit = { mileage: 'km', outstation: L('hari', 'days'), overnight: L('malam', 'nights') };
  return `<div class="table-wrap" style="margin-top:.5rem"><table><thead><tr><th>${L('Tarikh', 'Date')}</th><th>${L('Perkara', 'Item')}</th><th>${L('No. resit', 'Receipt no.')}</th><th class="right">RM</th><th></th></tr></thead><tbody>
    ${r.items.map(x => `<tr><td class="small">${fmtDate(x.date, { day: 'numeric', month: 'short' })}</td>
      <td><b>${esc(CLAIM_LABEL(x.cat))}</b>${x.qty ? ` <span class="xs muted">${x.qty} ${unit[x.cat] || ''}${x.rate ? ' × ' + money(x.rate) : ''}</span>` : ''}${x.desc ? `<div class="xs muted">${esc(x.desc)}</div>` : ''}</td>
      <td class="small mono">${esc(x.inv || '-')}</td><td class="right">${money(x.amount)}</td>
      <td>${x.photo ? `<img src="${x.photo}" class="thumb" data-ciph="1">` : ''}</td></tr>`).join('')}</tbody>
    <tfoot><tr><th colspan="3">${L('Jumlah', 'Total')}</th><th class="right">${money(r.items.reduce((a, x) => a + Number(x.amount || 0), 0))}</th><th></th></tr></tfoot></table></div>`;
}

// ================================================================ SYIF & JADUAL
function viewRoster() {
  S.rosterTab = S.rosterTab || 'week';
  $('#view').innerHTML = `
    <div class="tabs">
      <button data-rtab="week">${L('Jadual Mingguan', 'Weekly Roster')}</button>
      <button data-rtab="tpl">${L('Templat Syif', 'Shift Templates')}</button>
    </div>
    <div id="rosterBody"></div>`;
  $$('[data-rtab]').forEach(b => {
    b.classList.toggle('on', b.dataset.rtab === S.rosterTab);
    b.onclick = () => { S.rosterTab = b.dataset.rtab; viewRoster(); };
  });
  S.rosterTab === 'tpl' ? drawShiftTpl() : drawWeek();
}

function shiftRow(sh = {}) {
  return `<div class="dyn-row" data-row="shift" data-id="${esc(sh.id || '')}" style="grid-template-columns:2fr 1fr 1fr 1fr 1fr .8fr auto">
    <input class="input" data-k="name" placeholder="${L('Nama syif (cth: Pagi)', 'Shift name (e.g. Morning)')}" value="${esc(sh.name || '')}">
    <input class="input" data-k="start" type="time" value="${esc(sh.start || '08:00')}" title="${L('Masuk', 'Start')}">
    <input class="input" data-k="end" type="time" value="${esc(sh.end || '17:00')}" title="${L('Keluar', 'End')}">
    <input class="input" data-k="bStart" type="time" value="${esc(sh.bStart || '')}" title="${L('Rehat mula', 'Break from')}">
    <input class="input" data-k="bEnd" type="time" value="${esc(sh.bEnd || '')}" title="${L('Rehat tamat', 'Break until')}">
    <input class="input" data-k="grace" type="number" min="0" max="120" value="${sh.grace ?? (S.company.settings?.grace ?? 10)}" title="${L('Tenggang lewat (minit)', 'Late grace (min)')}">
    <button type="button" class="icon-btn" data-del>✕</button>
  </div>`;
}

function drawShiftTpl() {
  const box = $('#rosterBody');
  box.innerHTML = `
  <div class="card">
    <h3>${L('Templat Syif', 'Shift Templates')}</h3>
    <p class="small muted">${L('Contoh: Pagi 07:00–15:00, Petang 15:00–23:00, Malam 23:00–07:00. Lajur: nama · masuk · keluar · rehat mula · rehat tamat · tenggang lewat (minit). Rehat kosong = ikut rehat syarikat.', 'E.g. Morning 07:00–15:00, Evening 15:00–23:00, Night 23:00–07:00. Columns: name · start · end · break from · break until · late grace (min).')}</p>
    <div class="dyn-row shd" style="grid-template-columns:2fr 1fr 1fr 1fr 1fr .8fr auto;background:none;border:0;padding-bottom:0">
      ${[L('Nama syif', 'Shift name'), L('Mula kerja', 'Start Work'), L('Tamat kerja', 'End Work'), L('Mula rehat', 'Start Break'), L('Tamat rehat', 'End Break'), L('Lewat (minit)', 'Late (min)')].map(t => `<span class="xs muted bold">${t}</span>`).join('')}<span style="width:36px"></span></div>
    <div id="shBox">${(S.company.shiftTemplates || []).map(shiftRow).join('')}</div>
    <div class="row">
      <button class="btn btn-sm btn-plus" id="shAdd">${icon('plus', 16)} ${L('Tambah Syif', 'Add Shift')}</button>
      <button class="btn btn-primary btn-sm" id="shSave">${L('Simpan Templat', 'Save Templates')}</button>
    </div>
  </div>`;
  const shBox = $('#shBox'); bindDyn(shBox);
  $('#shAdd').onclick = () => shBox.insertAdjacentHTML('beforeend', shiftRow());
  $('#shSave').onclick = async (e) => {
    const rows = $$('[data-row="shift"]', shBox).map(r => ({
      id: r.dataset.id || ('s' + Math.random().toString(36).slice(2, 8)),
      name: $('[data-k="name"]', r).value.trim(), start: $('[data-k="start"]', r).value, end: $('[data-k="end"]', r).value,
      grace: Number($('[data-k="grace"]', r).value || 0),
      bStart: $('[data-k="bStart"]', r).value || '', bEnd: $('[data-k="bEnd"]', r).value || ''
    })).filter(x => x.name && x.start && x.end);
    busy((e.__b = e.currentTarget), true);
    try { await updateDoc(cRef(), { shiftTemplates: rows }); toast(L('Templat syif disimpan.', 'Shift templates saved.')); }
    catch (err) { toast(authErr(err), 'bad'); }
    finally { busy(e.__b || e.currentTarget, false); }
  };
}

async function drawWeek() {
  const box = $('#rosterBody');
  S.weekFrom = S.weekFrom || weekStart();
  const from = S.weekFrom, to = addDays(from, 6), days = dateRange(from, to);
  const hol = holidayMap(S.company);
  const tpls = S.company.shiftTemplates || [];
  const workers = S.workers.filter(w => w.active !== false);
  box.innerHTML = `
  <div class="card">
    <div class="card-head">
      <div class="row">
        <button class="btn btn-sm btn-ghost" id="wkPrev">${icon('left', 16)}</button>
        <b>${fmtDate(from, { day: 'numeric', month: 'short' })} – ${fmtDate(to)}</b>
        <button class="btn btn-sm btn-ghost" id="wkNext">${icon('right', 16)}</button>
        <button class="btn btn-sm btn-ghost" id="wkToday">${L('Minggu ini', 'This week')}</button>
      </div>
      <div class="row">
        <button class="btn btn-sm btn-primary" id="wkAuto">${icon('cal', 16)} ${L('Jadual Auto', 'Auto Roster')}</button>
        <button class="btn btn-sm btn-soft" id="wkCopy">${L('Salin minggu lepas', 'Copy last week')}</button>
        <button class="btn btn-sm btn-ghost" id="wkClear">${L('Kosongkan', 'Clear')}</button>
      </div>
    </div>
    ${!tpls.length ? `<p class="small" style="color:var(--warn)">${L('Belum ada templat syif. Tambah di tab "Templat Syif" dahulu — atau guna waktu kerja biasa.', 'No shift templates yet. Add them in "Shift Templates" first — or use normal hours.')}</p>` : ''}
    <div id="wkGrid"><div class="loader" style="min-height:120px"><span class="spin"></span></div></div>
    <p class="xs muted" style="margin-top:.6rem">${L('↺ = ikut biasa (syif biasa & hari kerja dalam profil pekerja). Pekerja yang syifnya tetap TIDAK perlu diubah di sini — tetapkan sekali sahaja di Pekerja → Edit → Syif biasa & Hari kerja. Guna <b>Jadual Auto</b> untuk syif bergilir. Tekan nama pekerja atau tajuk hari untuk ubah sekali gus.', '↺ = default (usual shift & work days in the staff profile). Staff with fixed shifts need NO changes here — set them once in Staff → Edit → Usual shift & Work days. Use <b>Auto Roster</b> for rotating shifts. Tap a staff name or day header to change in bulk.')}</p>
  </div>`;
  $('#wkPrev').onclick = () => { S.weekFrom = addDays(from, -7); drawWeek(); };
  $('#wkNext').onclick = () => { S.weekFrom = addDays(from, 7); drawWeek(); };
  $('#wkToday').onclick = () => { S.weekFrom = weekStart(); drawWeek(); };
  const [roster, rq, pl] = await Promise.all([
    loadRoster(db, S.cid, from, to).catch(() => ({})),
    getDocs(query(sub('requests'), where('status', '==', 'approved'))).catch(() => null),
    getDocs(query(sub('plans'), where('date', '>=', from), where('date', '<=', to))).catch(() => null)
  ]);
  const notes = {}; (pl ? pl.docs : []).forEach(d => { const x = d.data(); notes[x.workerId + '|' + x.date] = x.note; });
  const lv = {};
  (rq ? rq.docs.map(d => d.data()) : []).filter(r => r.kind === 'leave' && r.from <= to && (r.to || r.from) >= from)
    .forEach(r => dateRange(r.from, r.to || r.from).forEach(d => { (lv[r.workerId] = lv[r.workerId] || {})[d] = r; }));
  if (!workers.length) { $('#wkGrid').innerHTML = `<div class="empty">${L('Tiada pekerja aktif.', 'No active staff.')}</div>`; return; }
  const defLabel = (w, d) => {
    const di = resolveDay(S.company, w, d, undefined);
    return di.type === 'off' ? L('Rehat', 'Rest') : di.type === 'holiday' ? L('C. umum', 'Holiday') : (di.shift?.name || '');
  };
  $('#wkGrid').innerHTML = `<div class="table-wrap"><table>
    <thead><tr><th>${L('Pekerja', 'Staff')}</th>${days.map(d => {
      const dt = new Date(d + 'T00:00:00');
      return `<th class="center" data-dcol="${d}" style="cursor:pointer" title="${L('Ubah semua pekerja hari ini', 'Change all staff this day')}">${dayName(dt.getDay())}<div style="font-weight:600;text-transform:none">${dt.getDate()}/${dt.getMonth() + 1}</div>${hol[d] ? `<div class="badge b-info" style="text-transform:none">${esc(hol[d])}</div>` : ''}</th>`;
    }).join('')}</tr></thead>
    <tbody>${workers.map(w => `<tr><td style="white-space:nowrap;cursor:pointer" data-wrow="${esc(w.id)}" title="${L('Ubah sekali gus', 'Change in bulk')}"><b>${esc(w.name)}</b><div class="xs muted mono">${esc(w.id)}</div></td>
      ${days.map(d => {
        const val = roster[d]?.[w.id] || '';
        const leave = lv[w.id]?.[d];
        return `<td style="min-width:118px">
          <select class="input" data-cell="${esc(w.id)}|${d}" style="padding:.35rem .4rem;font-size:.8rem;${val === 'off' ? 'background:var(--card2);color:var(--muted)' : val ? 'background:var(--brand-soft);color:var(--gold)' : ''}">
            <option value="">↺ ${esc(defLabel(w, d))}</option>
            ${tpls.map(t => `<option value="${esc(t.id)}" ${val === t.id ? 'selected' : ''}>${esc(t.name)} ${esc(t.start)}</option>`).join('')}
            <option value="off" ${val === 'off' ? 'selected' : ''}>${L('Rehat', 'Rest')}</option>
          </select>
          ${leave ? `<div class="badge b-info" style="margin-top:2px">${L('Cuti', 'Leave')}</div>` : ''}
          ${notes[w.id + '|' + d] ? `<div class="xs" style="color:var(--gold);margin-top:2px;max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(notes[w.id + '|' + d])}">📍 ${esc(notes[w.id + '|' + d])}</div>` : ''}
        </td>`;
      }).join('')}</tr>`).join('')}</tbody></table></div>`;
  $$('[data-cell]').forEach(sel => sel.onchange = async () => {
    const [w, d] = sel.dataset.cell.split('|');
    const v = sel.value;
    sel.style.background = v === 'off' ? 'var(--card2)' : v ? 'var(--brand-soft)' : ''; sel.style.color = v === 'off' ? 'var(--muted)' : v ? 'var(--gold)' : '';
    try { await setDoc(doc(db, 'companies', S.cid, 'roster', d), { a: { [w]: v || deleteField() } }, { merge: true }); }
    catch (e) { toast(authErr(e), 'bad'); }
  });
  $('#wkAuto').onclick = () => autoRoster(from, workers.map(w => w.id));
  $$('[data-wrow]').forEach(td => td.onclick = () => autoRoster(from, [td.dataset.wrow], 1));
  $$('[data-dcol]').forEach(th => th.onclick = () => {
    const d = th.dataset.dcol;
    modal({
      title: `${L('Semua pekerja', 'All staff')} · ${fmtDate(d)}`,
      body: `<div class="field"><label class="lbl">${L('Tetapkan kepada', 'Set to')}</label><select class="input" id="dv">
        <option value="">↺ ${L('Ikut biasa', 'Default')}</option>${tpls.map(t => `<option value="${esc(t.id)}">${esc(t.name)} ${esc(t.start)}–${esc(t.end)}</option>`).join('')}<option value="off">${L('Rehat', 'Rest')}</option></select></div>`,
      actions: [{ label: L('Batal', 'Cancel') }, { label: L('Simpan', 'Save'), cls: 'btn-primary', onClick: async ({ el }) => {
        const v = $('#dv', el).value, a = {};
        workers.forEach(w => { a[w.id] = v || deleteField(); });
        try { await setDoc(doc(db, 'companies', S.cid, 'roster', d), { a }, { merge: true }); drawWeek(); } catch (e) { toast(authErr(e), 'bad'); return false; }
      } }]
    });
  });
  $('#wkCopy').onclick = async (e) => {
    if (!await confirmBox(L('Salin jadual minggu lepas ke minggu ini? Jadual sedia ada akan ditulis ganti.', "Copy last week's roster to this week? Existing entries will be overwritten."))) return;
    busy((e.__b = e.currentTarget), true);
    try {
      const prev = await loadRoster(db, S.cid, addDays(from, -7), addDays(from, -1));
      const b = writeBatch(db);
      days.forEach((d, i) => {
        const src = prev[addDays(from, i - 7)] || {};
        b.set(doc(db, 'companies', S.cid, 'roster', d), { a: src });
      });
      await b.commit();
      toast(L('Jadual disalin.', 'Roster copied.'));
      drawWeek();
    } catch (err) { toast(authErr(err), 'bad'); busy(e.__b || e.currentTarget, false); }
  };
  $('#wkClear').onclick = async () => {
    if (!await confirmBox(L('Kosongkan semua jadual minggu ini? Semua pekerja akan ikut syif biasa.', "Clear this week's roster? Everyone goes back to their default shift."))) return;
    const b = writeBatch(db);
    days.forEach(d => b.delete(doc(db, 'companies', S.cid, 'roster', d)));
    await b.commit();
    drawWeek();
  };
}

// ================================================================ KELULUSAN
function viewApprovals() {
  S.apTab = S.apTab || 'pending';
  $('#view').innerHTML = `
    <div class="tabs">
      <button data-atab="pending">${L('Menunggu', 'Pending')} <span class="badge b-warn" id="apCount">${S.pending.length}</span></button>
      <button data-atab="history">${L('Sejarah', 'History')}</button>
      <button data-atab="lcal">📅 ${L('Kalendar Cuti', 'Leave Calendar')}</button>
    </div>
    <div id="apBody"></div>`;
  $$('[data-atab]').forEach(b => {
    b.classList.toggle('on', b.dataset.atab === S.apTab);
    b.onclick = () => { S.apTab = b.dataset.atab; viewApprovals(); };
  });
  S.apApproved = null;
  drawApprovals();
}

async function drawApprovals() {
  const box = $('#apBody'); if (!box) return;
  const cnt = $('#apCount'); if (cnt) cnt.textContent = S.pending.length;
  // cuti diluluskan (untuk kira baki)
  if (!S.apApproved) {
    try {
      const s = await getDocs(query(sub('requests'), where('status', '==', 'approved')));
      S.apApproved = s.docs.map(d => ({ id: d.id, ...d.data() }));
    } catch { S.apApproved = []; }
  }
  if (S.apTab === 'lcal') return leaveCalendar(box);
  let list;
  if (S.apTab === 'pending') list = S.pending;
  else {
    box.innerHTML = `<div class="loader" style="min-height:120px"><span class="spin"></span></div>`;
    try {
      const s = await getDocs(query(sub('requests'), orderBy('createdAt', 'desc'), limit(150)));
      list = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(r => r.status !== 'pending');
    } catch (e) { box.innerHTML = `<div class="empty">${esc(authErr(e))}</div>`; return; }
  }
  if (!list.length) {
    box.innerHTML = `<div class="card"><div class="empty">${S.apTab === 'pending' ? L('Tiada permohonan menunggu 🎉', 'No pending requests 🎉') : L('Tiada sejarah.', 'No history.')}</div></div>`;
    return;
  }
  box.innerHTML = list.map(r => {
    const w = S.workers.find(x => x.id === r.workerId);
    let detail = '', extra = '';
    if (r.kind === 'leave') {
      detail = `<b>${esc(r.typeName || leaveTypeName(S.company, r.typeId))}</b> · ${fmtDate(r.from)}${r.to && r.to !== r.from ? ' – ' + fmtDate(r.to) : ''} · <b>${r.days}</b> ${L('hari', 'day(s)')}${r.half ? ` (${r.half === 'am' ? L('pagi', 'AM') : L('petang', 'PM')})` : ''}`;
      if (w && r.status === 'pending') {
        const b = leaveBalances(S.company, w, S.apApproved.filter(x => x.workerId === w.id)).find(x => x.id === r.typeId);
        if (b && (b.ent + b.carry) > 0) extra = `<span class="badge ${b.left >= r.days ? 'b-ok' : 'b-bad'}">${L('Baki semasa', 'Current balance')}: ${b.left}</span>`;
      }
    } else if (r.kind === 'ot') {
      detail = `${r.auto ? '<span class="badge b-info">AUTO</span> ' : ''}${fmtDate(r.date)} · ${esc(r.start)}–${esc(r.end)} · <b>${r.approvedHours ?? r.hours}</b> ${L('jam', 'hrs')} · ${OT_LABEL[otKind(resolveDay(S.company, w, r.date))]()}`;
    } else if (r.kind === 'swap') {
      const o = S.workers.find(x => x.id === r.withId);
      detail = `${fmtDate(r.date)} · ${L('tukar syif dengan', 'swap shift with')} <b>${esc(r.withId)}</b> ${o ? esc(o.name) : `<span class="badge b-bad">${L('ID tidak wujud', 'ID not found')}</span>`}`;
    } else if (r.kind === 'claim') {
      detail = `<b>${esc(r.category || '')}</b>${r.km ? ` · ${r.km} km` : ''} · ${fmtDate(r.date)} · <b>${money(r.approvedAmount ?? r.amount)}</b>${r.paidPeriod ? ` · <span class="badge b-ok">${L('Dibayar', 'Paid')} ${esc(r.paidPeriod)}</span>` : ''}`;
    } else if (r.kind === 'advance') {
      detail = `<b>${money(r.approvedAmount ?? r.amount)}</b> · ${fmtDate(r.date)}${r.paidPeriod ? ` · <span class="badge b-ok">${L('Dipotong', 'Deducted')} ${esc(r.paidPeriod)}</span>` : ''}`;
    } else {
      detail = `${fmtDate(r.date)} · ${TYPE_LABEL[r.type]?.() || r.type} <b>${esc(r.time)}</b>`;
    }
    return `<div class="card">
      <div class="row between">
        <div><b>${esc(r.name)}</b> <span class="xs muted mono">${esc(r.workerId)}</span></div>
        <div class="row"><span class="badge b-brand">${REQ_LABEL[r.kind]()}</span>${STATUS_BADGE(r.status)}</div>
      </div>
      <div class="small" style="margin-top:.4rem">${detail} ${extra}</div>
      ${r.reason ? `<div class="small muted" style="margin-top:.3rem">“${esc(r.reason)}”</div>` : ''}
      ${r.kind === 'claim' && r.items?.length ? claimItemsHtml(r) : ''}
      ${r.attachment ? `<img src="${r.attachment}" class="thumb" style="width:64px;height:64px;margin-top:.5rem;border-radius:8px;object-fit:cover;cursor:pointer" data-att="${r.id}">` : ''}
      ${r.adminNote ? `<div class="xs" style="margin-top:.3rem">💬 ${esc(r.adminNote)}</div>` : ''}
      <div class="row between" style="margin-top:.6rem">
        <span class="xs muted">${fmtDateTime(r.createdAt)}</span>
        ${r.status === 'pending' ? `<div class="row">
          <button class="btn btn-sm btn-danger" data-rej="${r.id}">${L('Tolak', 'Reject')}</button>
          <button class="btn btn-sm btn-ok" data-ok="${r.id}">${icon('check', 16)} ${L('Lulus', 'Approve')}</button></div>` : ''}
      </div>
    </div>`;
  }).join('');
  $$('[data-ciph]', box).forEach(im => im.onclick = () => modal({ title: L('Resit', 'Receipt'), body: `<img src="${im.src}" style="width:100%;border-radius:10px">` }));
  $$('[data-att]', box).forEach(im => im.onclick = () => modal({ title: L('Lampiran', 'Attachment'), body: `<img src="${im.src}" style="width:100%;border-radius:10px">` }));
  $$('[data-ok]', box).forEach(b => b.onclick = () => decide(list.find(r => r.id === b.dataset.ok), true));
  $$('[data-rej]', box).forEach(b => b.onclick = () => decide(list.find(r => r.id === b.dataset.rej), false));
}

// Kalendar cuti pasukan — siapa cuti (diluluskan & menunggu) setiap hari
function leaveCalendar(box, month) {
  S.lcMonth = month || S.lcMonth || todayStr().slice(0, 7);
  const ym = S.lcMonth, [y, mo] = ym.split('-').map(Number);
  const first = new Date(y, mo - 1, 1), days = new Date(y, mo, 0).getDate();
  const reqs = [...(S.apApproved || []), ...S.pending].filter(r => r.kind === 'leave');
  const by = {};
  reqs.forEach(r => dateRange(r.from, r.to || r.from).forEach(d => { if (d.startsWith(ym)) (by[d] = by[d] || []).push(r); }));
  const hol = holidayMap(S.company);
  const lead = (first.getDay() + 6) % 7;
  const max = Math.max(1, ...Object.values(by).map(a => a.length));
  box.innerHTML = `<div class="card">
    <div class="row between" style="margin-bottom:.6rem">
      <div class="row"><button class="btn btn-sm btn-ghost" id="lcP">‹</button><b>${esc(periodLabel(ym))}</b><button class="btn btn-sm btn-ghost" id="lcN">›</button></div>
      <div class="row xs"><span class="badge b-ok">${L('Diluluskan', 'Approved')}</span><span class="badge b-warn">${L('Menunggu', 'Pending')}</span></div>
    </div>
    <div class="lcal">${['Isn', 'Sel', 'Rab', 'Kha', 'Jum', 'Sab', 'Ahd'].map((d, i) => `<div class="cal-h">${dayName((i + 1) % 7)}</div>`).join('')}
      ${'<div></div>'.repeat(lead)}
      ${Array.from({ length: days }, (_, i) => {
        const d = `${ym}-${String(i + 1).padStart(2, '0')}`, list = by[d] || [];
        const heat = list.length ? Math.min(1, list.length / Math.max(3, max)) : 0;
        return `<div class="lc-day ${d === todayStr() ? 'today' : ''}" style="${heat ? `background:rgba(217,180,74,${0.08 + heat * 0.25})` : ''}">
          <div class="row between" style="flex-wrap:nowrap"><b>${i + 1}</b>${list.length ? `<span class="badge">${list.length}</span>` : ''}</div>
          ${hol[d] ? `<div class="xs" style="color:var(--info)">${esc(hol[d])}</div>` : ''}
          ${list.slice(0, 4).map(r => `<div class="lc-p ${r.status === 'approved' ? 'ok' : 'wait'}" title="${esc(r.name)} · ${esc(r.typeName || '')}">${esc((r.name || '').split(' ')[0])}</div>`).join('')}
          ${list.length > 4 ? `<div class="xs muted">+${list.length - 4}</div>` : ''}</div>`;
      }).join('')}
    </div>
    <p class="xs muted" style="margin-top:.6rem">${L('Warna lebih gelap = lebih ramai bercuti pada hari itu. Semak sebelum meluluskan cuti baharu.', 'Darker = more people on leave that day. Check before approving new leave.')}</p></div>`;
  const shift = (k) => { const d = new Date(y, mo - 1 + k, 1); leaveCalendar(box, `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`); };
  $('#lcP').onclick = () => shift(-1); $('#lcN').onclick = () => shift(1);
}

// Siapa lagi cuti pada tarikh yang sama (untuk amaran semasa lulus)
function leaveOverlap(r) {
  if (r.kind !== 'leave') return '';
  const ds = new Set(dateRange(r.from, r.to || r.from));
  const others = [...(S.apApproved || []), ...S.pending].filter(x => x.kind === 'leave' && x.id !== r.id && x.workerId !== r.workerId
    && dateRange(x.from, x.to || x.from).some(d => ds.has(d)));
  if (!others.length) return `<p class="xs muted">✓ ${L('Tiada pekerja lain bercuti pada tarikh ini.', 'No other staff on leave on these dates.')}</p>`;
  return `<div class="card small" style="border-color:var(--warn);padding:.6rem .8rem">⚠️ <b>${L('Turut bercuti pada tarikh sama:', 'Also on leave on the same dates:')}</b>
    ${others.slice(0, 8).map(x => `<div>${esc(x.name)} · ${fmtDate(x.from)}${x.to && x.to !== x.from ? '–' + fmtDate(x.to) : ''} ${x.status === 'approved' ? '' : `<span class="badge b-warn">${L('menunggu', 'pending')}</span>`}</div>`).join('')}</div>`;
}

function decide(r, ok) {
  modal({
    title: ok ? L('Luluskan permohonan', 'Approve request') : L('Tolak permohonan', 'Reject request'),
    body: `<p class="small"><b>${esc(r.name)}</b> · ${REQ_LABEL[r.kind]()}</p>
      ${ok ? leaveOverlap(r) : ''}
      ${ok && r.kind === 'ot' ? `<div class="field"><label class="lbl">${L('Jam OT diluluskan', 'Approved OT hours')}</label><input class="input" type="number" step="0.1" min="0" id="apH" value="${r.hours}"></div>` : ''}
      ${ok && r.kind === 'advance' ? `<div class="field"><label class="lbl">${L('Amaun diluluskan (RM)', 'Approved amount (RM)')}</label><input class="input" type="number" step="0.01" min="0" id="apA" value="${r.amount}"></div>
        <p class="xs muted">${L('Akan dipotong dalam gaji bulan berikutnya yang diproses.', 'Will be deducted in the next payroll run.')}</p>` : ''}
      ${ok && r.kind === 'fix' ? `<p class="small muted">${L('Rekod punch akan ditambah secara automatik:', 'A punch record will be added automatically:')} ${fmtDate(r.date)} ${esc(r.time)} · ${TYPE_LABEL[r.type]?.()}</p>` : ''}
      <div class="field"><label class="lbl">${ok ? L('Catatan kepada pekerja (pilihan)', 'Note to staff (optional)') : L('Sebab ditolak (wajib)', 'Reason for rejection (required)')}</label><textarea class="input" id="apN" maxlength="300" style="min-height:60px"></textarea></div>`,
    actions: [
      { label: L('Batal', 'Cancel') },
      {
        label: ok ? L('Lulus', 'Approve') : L('Tolak', 'Reject'), cls: ok ? 'btn-ok' : 'btn-danger', onClick: async ({ el }) => {
          if (!ok && !$('#apN', el).value.trim()) { toast(L('Sila nyatakan sebab ditolak.', 'Please give a reason for rejection.'), 'warn'); return false; }
          try {
            const b = writeBatch(db);
            // Pembetulan "Tamat Kerja": buang rekod keluar AUTO pada hari itu (diganti masa sebenar)
            let dayRecs = [];
            if (ok && r.kind === 'fix' && r.type === 'out') {
              dayRecs = (await getDocs(query(sub('attendance'), where('workerId', '==', r.workerId), where('date', '==', r.date)))).docs.map(d => ({ id: d.id, ...d.data() }));
              dayRecs.filter(x => x.auto && ['out', 'break_out'].includes(x.type)).forEach(x => b.delete(doc(db, 'companies', S.cid, 'attendance', x.id)));
              dayRecs = dayRecs.filter(x => !(x.auto && ['out', 'break_out'].includes(x.type)));
            }
            const upd = { status: ok ? 'approved' : 'rejected', decidedAt: serverTimestamp(), decidedBy: S.user.email || '', adminNote: $('#apN', el).value.trim() };
            if (ok && r.kind === 'ot') upd.approvedHours = Number($('#apH', el).value || 0);
            if (ok && r.kind === 'advance') upd.approvedAmount = Number($('#apA', el).value || 0);
            b.update(doc(db, 'companies', S.cid, 'requests', r.id), upd);
            if (ok && r.kind === 'swap') {
              const ro = await loadRoster(db, S.cid, r.date, r.date);
              const a = ro[r.date] || {};
              const eff = (wid) => {
                if (a[wid]) return a[wid];
                const w = S.workers.find(x => x.id === wid);
                const di = resolveDay(S.company, w, r.date, undefined);
                return di.type === 'off' ? 'off' : (di.shift?.id || '');
              };
              const mine = eff(r.workerId), theirs = eff(r.withId);
              b.set(doc(db, 'companies', S.cid, 'roster', r.date), { a: { [r.workerId]: theirs || deleteField(), [r.withId]: mine || deleteField() } }, { merge: true });
            }
            if (ok && r.kind === 'fix') {
              const ts = new Date(`${r.date}T${r.time}:00`);
              b.set(doc(sub('attendance')), {
                uid: r.uid, workerId: r.workerId, name: r.name, type: r.type, ts: Timestamp.fromDate(ts), date: r.date,
                lid: null, locName: L('Pembetulan', 'Correction'), method: 'fix', lat: null, lng: null, acc: null, dist: null,
                selfie: null, deviceId: '', fixed: true, reqId: r.id, by: S.user.email || ''
              });
            }
            await b.commit();
            logAct(ok ? 'request.approve' : 'request.reject', `${r.kind} ${r.workerId} ${r.id}`);
            // Kira semula OT dari masa keluar sebenar
            if (ok && r.kind === 'fix' && r.type === 'out' && S.company.settings?.autoOT) {
              try {
                const w = S.workers.find(x => x.id === r.workerId);
                const recs = [...dayRecs, { type: 'out', ts: Timestamp.fromDate(new Date(`${r.date}T${r.time}:00`)), date: r.date }];
                const ro = await loadRoster(db, S.cid, r.date, r.date).catch(() => ({}));
                const ex = (await getDocs(query(sub('requests'), where('workerId', '==', r.workerId), where('date', '==', r.date)))).docs.map(d => d.data());
                const h = w ? await submitAutoOT(db, S.cid, S.company, w, r.uid, r.date, recs, ro[r.date]?.[r.workerId], ex) : 0;
                if (h) toast(L(`OT ${h} jam dikira dari masa sebenar & dihantar ke Kelulusan.`, `OT of ${h} hrs calculated from the real time & sent to Approvals.`), 'ok', 5000);
              } catch (e) { console.warn('autoOT fix', e); }
            }
            S.apApproved = null;
            toast(ok ? L('Diluluskan.', 'Approved.') : L('Ditolak.', 'Rejected.'));
            if (S.apTab !== 'pending') drawApprovals();
          } catch (e) { toast(authErr(e), 'bad'); return false; }
        }
      }
    ]
  });
}

// Jumlah ansuran pinjaman yang telah dibayar (dari gaji yang dikunci)
function loanPaid(hr, loanId, exceptPeriod) {
  return r2(Object.entries(hr?.loanTx || {}).filter(([p]) => p !== exceptPeriod)
    .reduce((a, [, arr]) => a + (arr || []).filter(x => x.id === loanId).reduce((b, x) => b + Number(x.amt || 0), 0), 0));
}

// ================================================================ GAJI
function viewPayroll() {
  S.payTab = S.payTab || 'run';
  $('#view').innerHTML = `
    <div class="tabs">
      <button data-ptab="run">${L('Proses Gaji', 'Run Payroll')}</button>
      <button data-ptab="mgmt">📊 ${L('Ringkasan Pengurusan', 'Management Summary')}</button>
      <button data-ptab="ea">${L('Ringkasan Tahunan (EA)', 'Yearly Summary (EA)')}</button>
    </div>
    <div id="payBody"></div>`;
  $$('[data-ptab]').forEach(b => {
    b.classList.toggle('on', b.dataset.ptab === S.payTab);
    b.onclick = () => { S.payTab = b.dataset.ptab; viewPayroll(); };
  });
  if (S.payTab === 'settings') S.payTab = 'run';
  S.payTab === 'ea' ? drawEA() : S.payTab === 'mgmt' ? drawPayMgmt() : drawPayrun();
}

// ---------- Ringkasan pengurusan: kos majikan, pecahan, OT, jabatan & trend 12 bulan (slip diluluskan sahaja) ----------
function payBreak(items) {
  const z = { n: 0, gross: 0, net: 0, basic: 0, allow: 0, ot: 0, bonus: 0, other: 0, unpaid: 0, erEpf: 0, erSocso: 0, erEis: 0, levy: 0, otHrs: 0, cost: 0 };
  items.forEach(x => {
    z.n++; z.gross += Number(x.gross || 0); z.net += Number(x.net || 0);
    (x.earnings || []).forEach(e => { const k = ['basic', 'allow', 'ot', 'bonus'].includes(e.kind) ? e.kind : 'other'; z[k] += Number(e.amount || 0); });
    (x.deductions || []).forEach(d => { if (d.kind === 'unpaid' || d.kind === 'late') z.unpaid += Number(d.amount || 0); });
    z.erEpf += Number(x.employer?.epf || 0); z.erSocso += Number(x.employer?.socso || 0); z.erEis += Number(x.employer?.eis || 0); z.levy += Number(x.employer?.levy || 0);
    z.otHrs += Number(x.days?.ot?.normal || 0) + Number(x.days?.ot?.rest || 0) + Number(x.days?.ot?.holiday || 0);
  });
  z.cost = z.gross + z.erEpf + z.erSocso + z.erEis + z.levy;
  Object.keys(z).forEach(k => { z[k] = r2(z[k]); });
  return z;
}
const approvedOf = (run) => Object.values(run?.items || {}).filter(x => x.status === 'approved' || run.status === 'locked');

async function drawPayMgmt() {
  const box = $('#payBody');
  S.mgMonth = S.mgMonth || todayStr().slice(0, 7);
  const per = S.mgMonth, [y, m] = per.split('-').map(Number);
  const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(y, m - 12 + i, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; });
  box.innerHTML = `<div class="card no-print"><div class="row between"><div class="row"><label class="lbl" style="margin:0">${L('Bulan', 'Month')}</label>
      <input type="month" class="input" id="mgMon" value="${per}" style="width:auto"></div>
      <button class="btn btn-sm btn-ghost" id="mgPrint">${icon('print', 16)} ${L('Cetak', 'Print')}</button></div></div>
    <div id="mgOut"><div class="loader" style="min-height:150px"><span class="spin"></span></div></div>`;
  $('#mgMon').onchange = (e) => { S.mgMonth = e.target.value; drawPayMgmt(); };
  $('#mgPrint').onclick = () => window.print();
  let runs = {};
  try {
    const s = await getDocs(query(sub('payruns'), where('period', '>=', months[0]), where('period', '<=', per)));
    s.docs.forEach(d => { runs[d.data().period || d.id] = d.data(); });
  } catch (e) { $('#mgOut').innerHTML = `<div class="card"><div class="empty">${esc(authErr(e))}</div></div>`; return; }
  const prevPer = months[10];
  const cur = payBreak(approvedOf(runs[per])), prev = payBreak(approvedOf(runs[prevPer]));
  const pending = Object.values(runs[per]?.items || {}).length - cur.n;
  const delta = (a, b) => {
    if (!b) return `<span class="xs muted">—</span>`;
    const p = ((a - b) / b) * 100, up = p >= 0;
    return `<span class="xs" style="color:${Math.abs(p) < 0.5 ? 'var(--muted)' : up ? 'var(--warn)' : 'var(--ok)'}">${up ? '▲' : '▼'} ${Math.abs(p).toFixed(1)}%</span>`;
  };
  const trend = months.map(p => ({ p, b: payBreak(approvedOf(runs[p])) }));
  const tMax = Math.max(1, ...trend.map(t => t.b.cost));
  // Ikut jabatan
  const wDept = Object.fromEntries(S.workers.map(w => [w.id, w.dept || L('Tiada jabatan', 'No department')]));
  const dep = {};
  approvedOf(runs[per]).forEach(x => { const k = wDept[x.workerId] || L('Tiada jabatan', 'No department'); (dep[k] = dep[k] || []).push(x); });
  const depRows = Object.entries(dep).map(([k, list]) => ({ k, b: payBreak(list) })).sort((a, b) => b.b.cost - a.b.cost);
  // OT tertinggi
  const topOt = approvedOf(runs[per]).map(x => ({ x, h: r2(Number(x.days?.ot?.normal || 0) + Number(x.days?.ot?.rest || 0) + Number(x.days?.ot?.holiday || 0)), rm: r2((x.earnings || []).filter(e => e.kind === 'ot').reduce((a, e) => a + e.amount, 0)) }))
    .filter(o => o.h > 0).sort((a, b) => b.rm - a.rm).slice(0, 5);
  const row = (label, a, b) => `<tr><td>${label}</td><td class="right">${money(a)}</td><td class="right">${money(b)}</td><td class="right">${delta(a, b)}</td></tr>`;
  $('#mgOut').innerHTML = `
    <div class="print-head">${logoHtml(S.company)}<div><h3 style="margin:0">${esc(S.company.name)}</h3><div class="small">${L('Ringkasan Gaji Pengurusan', 'Management Payroll Summary')} · ${esc(periodLabel(per))}</div></div></div>
    ${pending > 0 ? `<div class="card small" style="border-color:var(--warn)">⚠️ ${L(`${pending} slip bulan ini masih draf — tidak dikira dalam ringkasan.`, `${pending} slips this month are still drafts — not included in the summary.`)}</div>` : ''}
    ${!cur.n ? `<div class="card"><div class="empty">${L('Tiada slip diluluskan untuk bulan ini.', 'No approved slips for this month.')}</div></div>` : ''}
    <div class="stats">
      <div class="stat"><div class="n" style="font-size:1.15rem">${money(cur.cost)}</div><div class="t">${L('Jumlah kos majikan', 'Total employer cost')} ${delta(cur.cost, prev.cost)}</div></div>
      <div class="stat info"><div class="n" style="font-size:1.15rem">${money(cur.gross)}</div><div class="t">${L('Gaji kasar', 'Gross pay')} ${delta(cur.gross, prev.gross)}</div></div>
      <div class="stat ok"><div class="n" style="font-size:1.15rem">${money(cur.net)}</div><div class="t">${L('Gaji bersih dibayar', 'Net pay paid')} ${delta(cur.net, prev.net)}</div></div>
      <div class="stat warn"><div class="n" style="font-size:1.15rem">${money(cur.ot)}</div><div class="t">OT · ${cur.otHrs} ${L('jam', 'hrs')} ${delta(cur.ot, prev.ot)}</div></div>
      <div class="stat"><div class="n">${cur.n}</div><div class="t">${L('Pekerja dibayar', 'Staff paid')} · ${L('purata kos', 'avg cost')} ${money(cur.n ? cur.cost / cur.n : 0)}</div></div>
    </div>
    <div class="cgrid" style="align-items:start">
      <div class="card"><h3>${L('Pecahan kos', 'Cost breakdown')}</h3>
        <div class="table-wrap"><table><thead><tr><th></th><th class="right">${esc(periodLabel(per))}</th><th class="right">${esc(periodLabel(prevPer))}</th><th class="right">%</th></tr></thead><tbody>
          ${row(L('Gaji asas', 'Basic pay'), cur.basic, prev.basic)}${row(L('Elaun', 'Allowances'), cur.allow, prev.allow)}${row('OT', cur.ot, prev.ot)}
          ${row(L('Bonus / insentif', 'Bonus / incentive'), cur.bonus, prev.bonus)}${row(L('Lain-lain', 'Other'), cur.other, prev.other)}
          ${row(L('KWSP majikan', 'Employer EPF'), cur.erEpf, prev.erEpf)}${row(L('PERKESO majikan', 'Employer SOCSO'), cur.erSocso, prev.erSocso)}${row(L('SIP majikan', 'Employer EIS'), cur.erEis, prev.erEis)}
          ${cur.levy || prev.levy ? row(L('Levi HRD', 'HRD levy'), cur.levy, prev.levy) : ''}
          <tr class="bold"><td>${L('Jumlah kos majikan', 'Total employer cost')}</td><td class="right">${money(cur.cost)}</td><td class="right">${money(prev.cost)}</td><td class="right">${delta(cur.cost, prev.cost)}</td></tr>
          ${cur.unpaid ? `<tr><td class="muted">${L('Potongan tanpa gaji / lewat (penjimatan)', 'Unpaid / late deductions (savings)')}</td><td class="right muted">${money(cur.unpaid)}</td><td class="right muted">${money(prev.unpaid)}</td><td></td></tr>` : ''}
        </tbody></table></div></div>
      <div class="card"><h3>${L('Trend kos majikan 12 bulan', 'Employer cost trend, 12 months')}</h3>
        <div class="mg-chart">${trend.map(t => `<div class="mg-col" title="${esc(periodLabel(t.p))}: ${money(t.b.cost)}">
          <div class="mg-v">${t.b.cost ? (t.b.cost >= 1000 ? (t.b.cost / 1000).toFixed(t.b.cost >= 100000 ? 0 : 1) + 'k' : Math.round(t.b.cost)) : ''}</div>
          <div class="mg-bar ${t.p === per ? 'on' : ''}" style="height:calc((100% - 34px) * ${(t.b.cost / tMax).toFixed(3)})"><span style="height:${t.b.cost ? Math.round((t.b.ot / t.b.cost) * 100) : 0}%"></span></div>
          <div class="mg-l">${t.p.slice(5)}/${t.p.slice(2, 4)}</div></div>`).join('')}</div>
        <div class="row xs muted" style="margin-top:.4rem"><span><span class="mg-key"></span> ${L('Kos majikan', 'Employer cost')}</span><span><span class="mg-key ot"></span> ${L('bahagian OT', 'OT portion')}</span></div></div>
    </div>
    <div class="cgrid" style="align-items:start">
      <div class="card"><h3>${L('Ikut jabatan', 'By department')}</h3>
        ${depRows.length ? `<div class="table-wrap"><table><thead><tr><th>${L('Jabatan', 'Department')}</th><th class="right">${L('Pekerja', 'Staff')}</th><th class="right">${L('Kasar', 'Gross')}</th><th class="right">OT</th><th class="right">${L('Kos majikan', 'Employer cost')}</th><th class="right">%</th></tr></thead><tbody>
          ${depRows.map(d => `<tr><td>${esc(d.k)}</td><td class="right">${d.b.n}</td><td class="right">${money(d.b.gross)}</td><td class="right">${money(d.b.ot)}</td><td class="right bold">${money(d.b.cost)}</td><td class="right">${cur.cost ? ((d.b.cost / cur.cost) * 100).toFixed(1) : 0}%</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">-</div>`}</div>
      <div class="card"><h3>${L('OT tertinggi bulan ini', 'Highest OT this month')}</h3>
        ${topOt.length ? `<div class="table-wrap"><table><thead><tr><th>${L('Pekerja', 'Staff')}</th><th class="right">${L('Jam', 'Hours')}</th><th class="right">RM</th></tr></thead><tbody>
          ${topOt.map(o => `<tr><td>${esc(o.x.name)}</td><td class="right">${o.h}</td><td class="right">${money(o.rm)}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty small">${L('Tiada OT.', 'No OT.')}</div>`}
        <p class="xs muted">${L('Ringkasan hanya mengira slip yang telah diluluskan. % = perubahan berbanding bulan sebelumnya (▲ kos naik).', 'Only approved slips are counted. % = change vs the previous month (▲ cost up).')}</p></div>
    </div>`;
}

// Komit batch dalam ketulan (had 500 operasi)
async function commitOps(ops) {
  for (let i = 0; i < ops.length; i += 400) {
    const b = writeBatch(db);
    ops.slice(i, i + 400).forEach(fn => fn(b));
    await b.commit();
  }
}

function payTotals(items) {
  const list = Object.values(items || {});
  const sum = (f) => r2(list.reduce((a, x) => a + Number(f(x) || 0), 0));
  return {
    count: list.length, gross: sum(x => x.gross), claims: sum(x => x.claims), ded: sum(x => x.totalDed), net: sum(x => x.net),
    employer: sum(x => x.employerTotal),
    epf: sum(x => (x.deductions || []).filter(d => d.kind === 'epf').reduce((a, d) => a + d.amount, 0) + (x.employer?.epf || 0)),
    socso: sum(x => (x.deductions || []).filter(d => d.kind === 'socso').reduce((a, d) => a + d.amount, 0) + (x.employer?.socso || 0)),
    eis: sum(x => (x.deductions || []).filter(d => d.kind === 'eis').reduce((a, d) => a + d.amount, 0) + (x.employer?.eis || 0)),
    skbbk: sum(x => (x.deductions || []).filter(d => d.kind === 'skbbk').reduce((a, d) => a + d.amount, 0)),
    pcb: sum(x => (x.deductions || []).filter(d => d.kind === 'pcb').reduce((a, d) => a + d.amount, 0))
  };
}

// Status setiap pekerja dalam larian gaji: 'draft' (semakan finance) → 'approved' (slip diterbitkan kepada pekerja)
const isAp = (x) => x.status === 'approved';
async function drawPayrun() {
  const box = $('#payBody');
  S.payPeriod = S.payPeriod || todayStr().slice(0, 7);
  S.paySub = S.paySub || 'draft';
  const period = S.payPeriod;
  box.innerHTML = `
    <div class="card no-print">
      <div class="row between">
        <div class="row"><label class="lbl" style="margin:0">${L('Bulan gaji', 'Pay month')}</label>
          <input type="month" class="input" id="payMon" value="${period}" style="width:auto"></div>
        <div class="row" id="payActs"></div>
      </div>
    </div>
    <div id="payOut" style="margin-top:1rem"><div class="loader" style="min-height:150px"><span class="spin"></span></div></div>`;
  $('#payMon').onchange = (e) => { S.payPeriod = e.target.value; drawPayrun(); };
  let run;
  try { const s = await getDoc(doc(db, 'companies', S.cid, 'payruns', period)); run = s.exists() ? s.data() : null; }
  catch (e) { $('#payOut').innerHTML = `<div class="card"><div class="empty">${esc(authErr(e))}</div></div>`; return; }
  // Larian lama yang dikunci = semua diluluskan
  if (run && run.status === 'locked') Object.values(run.items || {}).forEach(x => { if (!x.status) x.status = 'approved'; });
  // Maklumat profil terkini (IC, bank, no. KWSP/PERKESO/cukai/TH/ASB, jawatan) untuk slip yang belum diluluskan
  if (run) Object.values(run.items || {}).forEach(x => {
    if (isAp(x)) return;
    const w = S.workers.find(q => q.id === x.workerId); if (!w) return;
    Object.assign(x, { name: w.name || x.name, ic: w.ic || '', position: w.position || '', dept: w.dept || '', bank: w.bank || '', bankAcc: w.bankAcc || '',
      epfNo: w.epfNo || '', socsoNo: w.socsoNo || '', taxNo: w.taxNo || '', thNo: w.thNo || '', asbNo: w.asbNo || '' });
    // Potongan pilihan & kadar caruman terkini (tanpa perlu jana semula)
    x.deductions = [...(x.deductions || []).filter(d => d.kind !== 'std' && !(d.kind === 'zakat' && !d.auto)), ...stdDeductions(S.company, w, x.earnings)];
    totals(applyStatutory(x, payrollSettings(S.company), w));
  });
  S.payRun = run;
  if (!run) {
    $('#payOut').innerHTML = `<div class="card"><div class="empty">
      <p><b>${esc(periodLabel(period))}</b> — ${L('belum diproses.', 'not processed yet.')}</p>
      <p class="small">${L('Sistem kira gaji asas, elaun (ikut senarai profil pekerja), OT diluluskan, cuti, pendahuluan & caruman. Finance semak setiap pekerja, lihat slip, kemudian luluskan — hanya slip yang diluluskan dihantar kepada pekerja.', 'The system calculates basic pay, allowances (from each staff profile), approved OT, leave, advances & contributions. Finance reviews each staff member, previews the slip, then approves — only approved slips are sent to staff.')}</p>
      <button class="btn btn-primary" id="genPay">${icon('money', 18)} ${L('Jana Gaji', 'Generate Payroll')}</button></div></div>`;
    $('#genPay').onclick = (e) => generatePayrun(period, e.currentTarget);
    return;
  }
  const all = Object.values(run.items || {}).sort((a, b) => a.workerId.localeCompare(b.workerId));
  const drafts = all.filter(x => !isAp(x)), approved = all.filter(isAp);
  const list = S.paySub === 'approved' ? approved : drafts;
  const t = payTotals(Object.fromEntries(list.map(x => [x.workerId, x])));
  $('#payActs').innerHTML = S.paySub === 'draft'
    ? `${drafts.length ? `<button class="btn btn-sm btn-soft" id="payBonus">🎁 ${L('Bonus / Insentif', 'Bonus / Incentive')}</button>
       <button class="btn btn-sm btn-ghost" id="regen">${L('Jana semula draf', 'Regenerate drafts')}</button>
       <button class="btn btn-sm btn-primary" id="apSel">${icon('check', 16)} ${L('Luluskan dipilih', 'Approve selected')}</button>` : ''}
       <button class="btn btn-sm btn-ghost" id="payXl">${icon('dl', 16)} Excel</button>`
    : `<button class="btn btn-sm btn-ghost" id="payXl">${icon('dl', 16)} Excel</button>
       <button class="btn btn-sm btn-ghost" id="payBank">${icon('dl', 16)} ${L('Fail bank', 'Bank file')}</button>
       <button class="btn btn-sm btn-soft" id="payStat">${icon('dl', 16)} ${L('Fail caruman', 'Contribution files')}</button>
       <button class="btn btn-sm btn-ghost" id="payPrint">${icon('print', 16)} ${L('Semua slip', 'All slips')}</button>`;
  $('#payOut').innerHTML = `
    <div class="tabs" style="margin-bottom:.8rem">
      <button data-psub="draft" class="${S.paySub === 'draft' ? 'on' : ''}">📝 ${L('Semakan (Draf)', 'Review (Draft)')} · ${drafts.length}</button>
      <button data-psub="approved" class="${S.paySub === 'approved' ? 'on' : ''}">✅ ${L('Diluluskan', 'Approved')} · ${approved.length}</button>
    </div>
    <div class="stats">
      <div class="stat"><div class="n">${t.count}</div><div class="t">${L('Pekerja', 'Staff')}</div></div>
      <div class="stat info"><div class="n" style="font-size:1.15rem">${money(t.gross)}</div><div class="t">${L('Gaji kasar', 'Gross pay')}</div></div>
      <div class="stat warn"><div class="n" style="font-size:1.15rem">${money(t.ded)}</div><div class="t">${L('Potongan', 'Deductions')}</div></div>
      <div class="stat ok"><div class="n" style="font-size:1.15rem">${money(t.net)}</div><div class="t">${L('Gaji bersih', 'Net pay')}</div></div>
      <div class="stat"><div class="n" style="font-size:1.15rem">${money(t.employer)}</div><div class="t">${L('Caruman majikan', 'Employer contrib.')}</div></div>
    </div>
    <div class="card">
      ${list.length ? `<div class="table-wrap"><table>
        <thead><tr>${S.paySub === 'draft' ? `<th><input type="checkbox" id="selAll" checked aria-label="${L('Pilih semua', 'Select all')}"></th>` : ''}<th>ID</th><th>${L('Nama', 'Name')}</th><th class="right">${L('Kasar', 'Gross')}</th>
          <th class="right">${L('Potongan', 'Deductions')}</th><th class="right">${L('Bersih', 'Net')}</th><th></th></tr></thead>
        <tbody>${list.map(x => `<tr>
          ${S.paySub === 'draft' ? `<td><input type="checkbox" data-sel="${esc(x.workerId)}" checked aria-label="${esc(x.name)}"></td>` : ''}
          <td class="mono">${esc(x.workerId)}</td><td><b>${esc(x.name)}</b><div class="xs muted">${L('Hadir', 'Present')} ${x.days?.present ?? 0} · OT ${r2((x.days?.ot?.normal || 0) + (x.days?.ot?.rest || 0) + (x.days?.ot?.holiday || 0))}j${(x.earnings || []).some(e => e.kind === 'bonus') ? ' · 🎁' : ''}${isAp(x) && x.approvedBy ? ` · ✓ ${esc(x.approvedBy)}` : ''}</div></td>
          <td class="right">${money(x.gross)}</td><td class="right">${money(x.totalDed)}</td><td class="right bold">${money(x.net)}</td>
          <td class="right" style="white-space:nowrap">
            <button class="btn btn-sm btn-soft" data-pcal="${esc(x.workerId)}" title="${L('Kalendar', 'Calendar')}">${icon('cal', 14)}</button>
            <button class="btn btn-sm btn-primary" data-pdet="${esc(x.workerId)}">${L('Butiran & Slip', 'Details & Slip')}</button>
            ${isAp(x) ? `<button class="btn btn-sm btn-ghost" data-punap="${esc(x.workerId)}">${L('Tarik balik', 'Withdraw')}</button>` : `<button class="btn btn-sm btn-ok" data-pap="${esc(x.workerId)}">${icon('check', 14)} ${L('Lulus', 'Approve')}</button>`}
          </td></tr>`).join('')}</tbody>
        <tfoot><tr>${S.paySub === 'draft' ? '<th></th>' : ''}<th></th><th>${L('Jumlah', 'Total')}</th><th class="right">${money(t.gross)}</th><th class="right">${money(t.ded)}</th><th class="right">${money(t.net)}</th><th></th></tr></tfoot>
      </table></div>`
      : `<div class="empty">${S.paySub === 'draft' ? (approved.length ? L('Semua pekerja sudah diluluskan untuk bulan ini. 🎉', 'All staff are approved for this month. 🎉') : L('Tiada draf.', 'No drafts.')) : L('Belum ada slip diluluskan bulan ini.', 'No approved slips this month yet.')}</div>`}
    </div>
    <div class="card small">
      <b>${L('Ringkasan caruman (pekerja + majikan)', 'Contributions summary (employee + employer)')}</b>
      <div class="row" style="margin-top:.4rem">
        <span class="badge">${L('KWSP', 'EPF')}: ${money(t.epf)}</span><span class="badge">${L('PERKESO', 'SOCSO')}: ${money(t.socso)}</span>
        <span class="badge">${L('SIP', 'EIS')}: ${money(t.eis)}</span><span class="badge">SKBBK: ${money(t.skbbk)}</span><span class="badge">PCB: ${money(t.pcb)}</span>
      </div>
      <p class="xs muted" style="margin-top:.5rem">${S.paySub === 'draft'
        ? L('Tekan "Butiran & Slip" untuk lihat kiraan automatik & pratonton slip. Pekerja TIDAK nampak draf — slip hanya dihantar selepas diluluskan.', 'Tap "Details & Slip" to see the automatic calculation & slip preview. Staff do NOT see drafts — slips are sent only after approval.')
        : L('Slip di tab ini sudah dihantar kepada pekerja. "Tarik balik" memadam slip daripada app pekerja & kembalikan ke draf.', 'Slips in this tab have been sent to staff. "Withdraw" removes the slip from the staff app & returns it to draft.')}</p>
    </div>`;
  $$('[data-psub]').forEach(b => b.onclick = () => { S.paySub = b.dataset.psub; drawPayrun(); });
  $$('[data-pcal]').forEach(b => b.onclick = () => staffCalendar(S.workers.find(w => w.id === b.dataset.pcal), period));
  $$('[data-pdet]').forEach(b => b.onclick = () => payDetail(period, run.items[b.dataset.pdet]));
  $$('[data-pap]').forEach(b => b.onclick = (e) => approvePay(period, [b.dataset.pap], e.currentTarget));
  $$('[data-punap]').forEach(b => b.onclick = (e) => withdrawPay(period, b.dataset.punap, e.currentTarget));
  $('#selAll') && ($('#selAll').onchange = (e) => $$('[data-sel]').forEach(c => c.checked = e.target.checked));
  $('#apSel') && ($('#apSel').onclick = (e) => { const ids = $$('[data-sel]').filter(c => c.checked).map(c => c.dataset.sel); if (!ids.length) return toast(L('Pilih sekurang-kurangnya seorang.', 'Select at least one.'), 'warn'); approvePay(period, ids, e.currentTarget); });
  $('#payBonus') && ($('#payBonus').onclick = () => bonusTool(period, drafts));
  $('#payXl') && ($('#payXl').onclick = () => payExcel(period, list, t));
  $('#payBank') && ($('#payBank').onclick = () => bankFile(period, approved));
  $('#payStat') && ($('#payStat').onclick = () => statFiles(period, approved));
  $('#payPrint') && ($('#payPrint').onclick = () => openPrint(payslipHtml(S.company, approved, period)) || toast(L('Benarkan pop-up untuk cetak.', 'Allow pop-ups to print.'), 'warn'));
  $('#regen') && ($('#regen').onclick = async (e) => {
    if (!await confirmBox(L('Jana semula semua DRAF (suntingan & bonus dalam draf akan ditulis ganti). Slip yang sudah diluluskan tidak disentuh. Teruskan?', 'Regenerate all DRAFTS (edits & bonuses in drafts will be overwritten). Approved slips are untouched. Continue?'))) return;
    generatePayrun(period, e.currentTarget);
  });
}

// Butiran kiraan automatik + pratonton slip sebelum lulus
function payDetail(period, x) {
  if (!x) return;
  const w = S.workers.find(q => q.id === x.workerId) || {};
  const P = payrollSettings(S.company), d = x.days || {};
  const line = (e) => `<tr><td>${esc(e.name)}${e.note ? `<div class="xs muted">${esc(e.note)}</div>` : ''}</td><td class="small">${e.kind === 'basic' || e.kind === 'allow' || e.kind === 'ot' || e.kind === 'bonus' || e.kind === 'other' ? `${e.epf ? 'KWSP ✓' : ''}${e.socso ? ' PERKESO ✓' : ''}` : ''}</td><td class="right">${money(e.amount)}</td></tr>`;
  const slip = payslipHtml(S.company, [x], period).replace(/<p class="noprint"[\s\S]*?<\/p>/, '');
  const m = modal({
    title: `${esc(x.name)} · ${esc(periodLabel(period))}`, wide: true,
    body: `
      ${(x.payType === 'hourly' && x.rate > 0 && x.rate < MIN_WAGE.hourly) || ((!x.payType || x.payType === 'monthly') && x.rate > 0 && x.rate < MIN_WAGE.monthly) ? `<div class="card small" style="border-color:var(--bad)">⚠️ ${L(`Kadar gaji di bawah gaji minimum (RM${MIN_WAGE.monthly} sebulan / RM${MIN_WAGE.hourly} sejam).`, `Pay rate is below minimum wage (RM${MIN_WAGE.monthly}/month / RM${MIN_WAGE.hourly}/hour).`)}</div>` : ''}
      ${x.hourLog?.length ? `<p class="small muted" style="margin:.2rem 0 .6rem">🕒 ${L('Rekod jam kerja harian dilampirkan bersama slip.', 'Daily hours log is attached to the slip.')}</p>` : ''}
      <div class="row" style="margin-bottom:.6rem">${isAp(x) ? `<span class="badge b-ok">✓ ${L('Diluluskan', 'Approved')}${x.approvedBy ? ' · ' + esc(x.approvedBy) : ''}</span>` : `<span class="badge b-warn">${L('Draf — pekerja belum nampak', 'Draft — not visible to staff')}</span>`}</div>
      <div class="tabs" style="margin-bottom:.6rem"><button data-dt="calc" class="on">${L('Kiraan', 'Calculation')}</button><button data-dt="slip">${L('Pratonton Slip', 'Slip Preview')}</button></div>
      <div data-dp="calc">
        <div class="sec-title" style="margin-top:0">1. ${L('Kehadiran bulan ini', 'Attendance this month')}</div>
        <div class="row small">
          <span class="badge">${L('Hadir', 'Present')}: ${d.present ?? 0}</span><span class="badge">${L('Cuti bergaji', 'Paid leave')}: ${d.leavePaid ?? 0}</span>
          <span class="badge">${L('Tanpa gaji', 'Unpaid')}: ${d.leaveUnpaid ?? 0}</span><span class="badge">${L('Tidak hadir', 'Absent')}: ${d.absent ?? 0}</span>
          <span class="badge">${L('Lewat', 'Late')}: ${d.lateMin ?? 0}m</span><span class="badge">${L('Jam kerja', 'Hours')}: ${d.workHours ?? 0}</span>
          <span class="badge">${L('Kadar sehari', 'Daily rate')}: ${money(x.dailyRate)}</span><span class="badge">${L('Kadar sejam', 'Hourly rate')}: ${money(x.hourlyRate)}</span>
        </div>
        <div class="sec-title">2. ${L('Pendapatan', 'Earnings')}</div>
        <div class="table-wrap"><table><tbody>${(x.earnings || []).map(line).join('')}
          <tr class="bold"><td>${L('Gaji kasar', 'Gross pay')}</td><td></td><td class="right">${money(x.gross)}</td></tr></tbody></table></div>
        <div class="sec-title">3. ${L('Caruman berkanun', 'Statutory contributions')}</div>
        <p class="small muted" style="margin:.2rem 0">${P.statMode === 'percent' ? L('Kaedah: peratus manual.', 'Method: manual percentage.') : L('Kaedah: jadual rasmi KWSP/PERKESO/SIP/SKBBK.', 'Method: official EPF/SOCSO/EIS/SKBBK tables.')}
          ${L('Status', 'Status')}: <b>${esc({ citizen: L('Warganegara', 'Citizen'), pr: 'PR', foreign: L('Asing', 'Foreign') }[w.nationality || 'citizen'])}</b>${w.dob ? ` · ${L('Lahir', 'Born')} ${esc(w.dob)}` : ` · <span style="color:var(--warn)">${L('tarikh lahir tiada', 'no date of birth')}</span>`}${x.statNote ? ' · ' + esc(x.statNote) : ''}</p>
        <div class="table-wrap"><table><thead><tr><th></th><th class="right">${L('Asas kiraan', 'Base')}</th><th class="right">${L('Pekerja', 'Employee')}</th><th class="right">${L('Majikan', 'Employer')}</th></tr></thead><tbody>
          ${[['epf', L('KWSP', 'EPF'), x.bases?.epf], ['socso', L('PERKESO', 'SOCSO'), x.bases?.socso], ['eis', L('SIP', 'EIS'), x.bases?.socso], ['skbbk', 'SKBBK', x.bases?.socso]].map(([k, n, b]) => {
            const ee = (x.deductions || []).filter(q => q.kind === k).reduce((a, q) => a + q.amount, 0);
            return `<tr><td>${n}</td><td class="right">${b != null ? money(b) : '-'}</td><td class="right">${money(ee)}</td><td class="right">${k === 'skbbk' ? '-' : money(x.employer?.[k] || 0)}</td></tr>`;
          }).join('')}
          ${x.employer?.levy ? `<tr><td>${L('Levi HRD', 'HRD levy')}</td><td></td><td class="right">-</td><td class="right">${money(x.employer.levy)}</td></tr>` : ''}
        </tbody></table></div>
        <div class="sec-title">4. ${L('Potongan', 'Deductions')}</div>
        <div class="table-wrap"><table><tbody>${(x.deductions || []).map(e => `<tr><td>${esc(e.name)}${e.note ? `<div class="xs muted">${esc(e.note)}</div>` : ''}</td><td class="right">${money(e.amount)}</td></tr>`).join('') || `<tr><td class="muted">-</td><td></td></tr>`}
          <tr class="bold"><td>${L('Jumlah potongan', 'Total deductions')}</td><td class="right">${money(x.totalDed)}</td></tr></tbody></table></div>
        ${x.pcbCalc ? `<div class="sec-title">5. ${L('Kiraan PCB automatik (formula LHDN)', 'Automatic PCB calculation (LHDN formula)')}${x.pcbCalc.note ? ` · ${esc(x.pcbCalc.note)}` : ''}</div>
        <div class="table-wrap"><table><tbody>
          <tr><td>${L('Kategori', 'Category')}</td><td class="right">${x.pcbCalc.cat || 1}</td></tr>
          <tr><td>${L('Saraan biasa bulan ini (Y1) / KWSP (K1)', 'Normal pay this month (Y1) / EPF (K1)')}</td><td class="right">${money(x.pcbCalc.y1)} / ${money(x.pcbCalc.k1)}</td></tr>
          ${x.pcbCalc.yt ? `<tr><td>${L('Saraan tambahan / bonus (Yt) / KWSP (Kt)', 'Additional pay / bonus (Yt) / EPF (Kt)')}</td><td class="right">${money(x.pcbCalc.yt)} / ${money(x.pcbCalc.kt)}</td></tr>` : ''}
          <tr><td>${L('Terkumpul bulan lepas: saraan / KWSP / PCB', 'Year-to-date: pay / EPF / PCB')}</td><td class="right">${money(x.pcbCalc.ytd?.y || 0)} / ${money(x.pcbCalc.ytd?.k || 0)} / ${money(x.pcbCalc.ytd?.x || 0)}</td></tr>
          <tr><td>${L('Jumlah pelepasan', 'Total relief')}</td><td class="right">${money(x.pcbCalc.relief || 0)}</td></tr>
          <tr><td>${L('Anggaran pendapatan bercukai setahun (P)', 'Estimated annual chargeable income (P)')}</td><td class="right">${money(x.pcbCalc.P || 0)}</td></tr>
          <tr><td>${L('PCB saraan biasa / bonus', 'PCB normal / bonus')}</td><td class="right">${money(x.pcbCalc.normal || 0)} / ${money(x.pcbCalc.bonus || 0)}</td></tr>
          <tr class="bold"><td>${L('PCB bulan ini', 'PCB this month')}${x.pcbCalc.zakat ? ` (${L('selepas zakat', 'after zakat')} ${money(x.pcbCalc.zakat)})` : ''}</td><td class="right">${money(x.pcbCalc.pcb)}</td></tr>
        </tbody></table></div>` : ''}
        <div class="card" style="background:var(--gold2);border-color:var(--gold);margin-top:.6rem"><div class="row between"><b>${L('GAJI BERSIH', 'NET PAY')}</b><b style="color:var(--gold);font-size:1.25rem">${money(x.net)}</b></div>
          <div class="xs muted">${money(x.gross)} − ${money(x.totalDed)} · ${L('Kos majikan', 'Employer cost')}: ${money((x.gross || 0) + (x.employerTotal || 0))}</div></div>
      </div>
      <div data-dp="slip" class="hide"><iframe id="slipFrame" title="${L('Pratonton slip', 'Slip preview')}" style="width:100%;height:560px;border:1px solid var(--line);border-radius:10px;background:#fff"></iframe></div>`,
    actions: [
      { label: L('Tutup', 'Close') },
      { label: L('Kalendar', 'Calendar'), cls: 'btn-ghost', autoClose: false, onClick: () => { staffCalendar(w, period); return false; } },
      { label: L('Cetak slip', 'Print slip'), cls: 'btn-ghost', autoClose: false, onClick: () => { openPrint(payslipHtml(S.company, [x], period), false); return false; } },
      ...(!isAp(x) ? [
        { label: L('Sunting', 'Edit'), cls: 'btn-soft', onClick: () => { setTimeout(() => editPayItem(period, x), 50); } },
        { label: L('Lulus & Hantar Slip', 'Approve & Send Slip'), cls: 'btn-ok', onClick: () => { approvePay(period, [x.workerId], null); } }] : [])
    ]
  });
  const el = m.el;
  $('#slipFrame', el).srcdoc = slip;
  $$('[data-dt]', el).forEach(b => b.onclick = () => { $$('[data-dt]', el).forEach(q => q.classList.toggle('on', q === b)); $$('[data-dp]', el).forEach(p => p.classList.toggle('hide', p.dataset.dp !== b.dataset.dt)); });
}

// Lulus & terbitkan slip (seorang atau ramai)
async function approvePay(period, ids, btn) {
  const run = S.payRun; if (!run) return;
  const items = ids.map(id => run.items[id]).filter(x => x && !isAp(x));
  if (!items.length) return;
  if (!await confirmBox(L(`Luluskan & hantar slip gaji ${periodLabel(period)} kepada ${items.length} pekerja?`, `Approve & send ${periodLabel(period)} payslips to ${items.length} staff?`), L('Lulus & Hantar', 'Approve & Send'))) return;
  btn && busy(btn, true);
  try {
    const by = S.user.displayName || S.user.email || '';
    const ops = [];
    const upd = { updatedAt: serverTimestamp() };
    items.forEach(it => {
      const ap = { ...it, status: 'approved', approvedBy: by };
      upd[`items.${it.workerId}`] = { ...it, status: 'approved', approvedBy: by, approvedAt: serverTimestamp() };
      ops.push(b => b.set(doc(db, 'companies', S.cid, 'payslips', `${period}_${it.workerId}`), { ...ap, period, publishedAt: serverTimestamp() }));
      (it.advanceIds || []).forEach(id => ops.push(b => b.update(doc(db, 'companies', S.cid, 'requests', id), { paidPeriod: period })));
      if ((it.loanPays || []).length) ops.push(b => b.set(doc(db, 'companies', S.cid, 'hr', it.workerId), { loanTx: { [period]: it.loanPays } }, { merge: true }));
      const w = S.workers.find(q => q.id === it.workerId);
      if (w && ((w.allowances || []).some(a => a.type === 'once') || (w.deductions || []).some(d => d.type === 'once'))) {
        ops.push(b => b.update(doc(db, 'companies', S.cid, 'workers', w.id), { allowances: (w.allowances || []).filter(a => a.type !== 'once'), deductions: (w.deductions || []).filter(d => d.type !== 'once') }));
      }
    });
    const remaining = Object.values(run.items).filter(x => !isAp(x) && !ids.includes(x.workerId)).length;
    upd.status = remaining ? 'draft' : 'locked';
    if (!remaining) { upd.lockedAt = serverTimestamp(); upd.lockedBy = by; }
    ops.unshift(b => b.update(doc(db, 'companies', S.cid, 'payruns', period), upd));
    await commitOps(ops);
    logAct('payroll.approve', `${period} · ${items.map(x => x.workerId).join(', ')}`);
    toast(L(`${items.length} slip diluluskan & dihantar kepada pekerja.`, `${items.length} slips approved & sent to staff.`));
    drawPayrun();
  } catch (e) { console.error(e); toast(authErr(e), 'bad', 5000); btn && busy(btn, false); }
}

async function withdrawPay(period, wid, btn) {
  const it = S.payRun?.items?.[wid]; if (!it) return;
  if (!await confirmBox(L(`Tarik balik slip ${it.name}? Slip dipadam daripada app pekerja dan kembali ke draf untuk disunting.`, `Withdraw ${it.name}'s slip? It is removed from the staff app and returns to draft for editing.`))) return;
  busy(btn, true);
  try {
    const ru = { [`items.${wid}.status`]: 'draft', [`items.${wid}.approvedBy`]: deleteField(), [`items.${wid}.approvedAt`]: deleteField(), status: 'draft', updatedAt: serverTimestamp() };
    // Larian lama (dikunci sebelum ada status setiap pekerja): tandakan yang lain sebagai diluluskan secara eksplisit
    Object.values(S.payRun.items || {}).forEach(x => { if (x.workerId !== wid && isAp(x)) ru[`items.${x.workerId}.status`] = 'approved'; });
    const ops = [
      b => b.update(doc(db, 'companies', S.cid, 'payruns', period), ru),
      b => b.delete(doc(db, 'companies', S.cid, 'payslips', `${period}_${wid}`))
    ];
    (it.advanceIds || []).forEach(id => ops.push(b => b.update(doc(db, 'companies', S.cid, 'requests', id), { paidPeriod: deleteField() })));
    if ((it.loanPays || []).length) ops.push(b => b.set(doc(db, 'companies', S.cid, 'hr', wid), { loanTx: { [period]: deleteField() } }, { merge: true }));
    await commitOps(ops);
    logAct('payroll.withdraw', `${period} · ${wid}`);
    toast(L('Slip ditarik balik.', 'Slip withdrawn.'));
    S.paySub = 'draft'; drawPayrun();
  } catch (e) { toast(authErr(e), 'bad'); busy(btn, false); }
}

// Bonus / insentif pilihan (tahunan, raya, prestasi…) — ditambah ke draf
function bonusTool(period, drafts) {
  const yr = period.slice(0, 4);
  const basic = (x) => (x.earnings || []).filter(e => e.kind === 'basic').reduce((a, e) => a + e.amount, 0);
  const m = modal({
    title: L('Bonus / Insentif', 'Bonus / Incentive'), wide: true,
    body: `<p class="small muted">${L('Pilihan — isi hanya jika ada bonus bulan ini. Nilai boleh diubah untuk setiap pekerja; kosongkan / 0 = tiada bonus.', 'Optional — fill only if there is a bonus this month. Values can be changed per staff; blank / 0 = no bonus.')}</p>
      <div class="grid3">
        <div class="field"><label class="lbl">${L('Nama bonus', 'Bonus name')}</label><input class="input" id="bnN" value="Bonus ${yr}"></div>
        <div class="field"><label class="lbl">${L('Kaedah', 'Method')}</label><select class="input" id="bnM"><option value="months">${L('Bulan gaji asas (cth: 1.5)', 'Months of basic pay (e.g. 1.5)')}</option><option value="fixed">${L('Amaun tetap (RM)', 'Fixed amount (RM)')}</option></select></div>
        <div class="field"><label class="lbl">${L('Nilai', 'Value')}</label><input class="input" type="number" step="0.01" min="0" id="bnV" value="1"></div>
      </div>
      <label class="check small"><input type="checkbox" id="bnEpf" checked>${L('Dikenakan KWSP (biasanya ya; PERKESO tidak dikenakan atas bonus)', 'Subject to EPF (usually yes; SOCSO does not apply to bonuses)')}</label>
      <div class="table-wrap" style="max-height:320px;overflow:auto;margin-top:.6rem"><table><thead><tr><th>${L('Pekerja', 'Staff')}</th><th class="right">${L('Gaji asas', 'Basic')}</th><th class="right">${L('Bonus (RM)', 'Bonus (RM)')}</th></tr></thead><tbody id="bnRows"></tbody></table></div>`,
    actions: [{ label: L('Batal', 'Cancel') }, { label: L('Tambah ke draf', 'Add to drafts'), cls: 'btn-primary', autoClose: false, onClick: () => { save(); return false; } }]
  });
  const el = m.el;
  const fill = () => {
    const mode = $('#bnM', el).value, v = Number($('#bnV', el).value || 0);
    $('#bnRows', el).innerHTML = drafts.map(x => `<tr><td>${esc(x.name)} <span class="xs muted mono">${esc(x.workerId)}</span></td><td class="right">${money(basic(x))}</td>
      <td class="right"><input class="input" type="number" step="0.01" min="0" data-bn="${esc(x.workerId)}" value="${r2(mode === 'fixed' ? v : basic(x) * v)}" style="max-width:130px;margin-left:auto"></td></tr>`).join('');
  };
  $('#bnM', el).onchange = fill; $('#bnV', el).oninput = fill; fill();
  const save = async () => {
    const name = $('#bnN', el).value.trim() || 'Bonus', epf = $('#bnEpf', el).checked;
    const upd = { updatedAt: serverTimestamp() }, items = { ...S.payRun.items };
    $$('[data-bn]', el).forEach(i => {
      const x = items[i.dataset.bn]; if (!x || isAp(x)) return;
      const amt = r2(i.value);
      const earnings = (x.earnings || []).filter(e => !(e.kind === 'bonus' && e.name === name));
      if (amt > 0) earnings.push({ name, amount: amt, kind: 'bonus', epf, socso: false, note: '' });
      const it = totals(applyStatutory({ ...x, earnings }, payrollSettings(S.company), S.workers.find(w => w.id === x.workerId) || {}));
      items[x.workerId] = it; upd[`items.${x.workerId}`] = it;
    });
    upd.totals = payTotals(items);
    try { await updateDoc(doc(db, 'companies', S.cid, 'payruns', period), upd); logAct('payroll.bonus', `${period} · ${name}`); toast(L('Bonus ditambah ke draf. Caruman dikira semula.', 'Bonus added to drafts. Contributions recalculated.')); m.close(); drawPayrun(); }
    catch (e) { toast(authErr(e), 'bad'); }
  };
}

async function generatePayrun(period, btn) {
  busy(btn, true);
  try {
    const { from, to } = periodRange(period);
    const [att, roster, rq, hrS] = await Promise.all([
      getDocs(query(sub('attendance'), where('date', '>=', from), where('date', '<=', to))),
      loadRoster(db, S.cid, from, to).catch(() => ({})),
      getDocs(query(sub('requests'), where('status', '==', 'approved'))),
      getDocs(sub('hr')).catch(() => null)
    ]);
    const hrMap = {}; (hrS ? hrS.docs : []).forEach(d => { hrMap[d.id] = d.data(); });
    const recs = att.docs.map(d => d.data());
    const reqs = rq.docs.map(d => ({ id: d.id, ...d.data() }));
    const withRecs = new Set(recs.map(r => r.workerId));
    const workers = S.workers.filter(w => w.active !== false || withRecs.has(w.id));
    const items = {};
    // Kekalkan slip yang sudah diluluskan
    const prev = (await getDoc(doc(db, 'companies', S.cid, 'payruns', period)).catch(() => null))?.data?.();
    const keep = prev ? Object.fromEntries(Object.entries(prev.items || {}).filter(([, x]) => x.status === 'approved' || prev.status === 'locked')) : {};
    const ytd = await payYtd(period);
    workers.forEach(w => {
      if (keep[w.id]) { items[w.id] = { ...keep[w.id], status: 'approved' }; return; }
      items[w.id] = computeItem({
        c: S.company, w, period, roster,
        recs: recs.filter(r => r.workerId === w.id),
        reqs: reqs.filter(r => r.workerId === w.id),
        loans: (hrMap[w.id]?.loans || []).map(l => ({ ...l, paid: loanPaid(hrMap[w.id], l.id, period) })),
        ytd: ytd[w.id]
      });
    });
    await setDoc(doc(db, 'companies', S.cid, 'payruns', period), {
      period, status: Object.values(items).every(isAp) ? 'locked' : 'draft', items, totals: payTotals(items), createdAt: serverTimestamp(), updatedAt: serverTimestamp(), by: S.user.email || ''
    });
    logAct('payroll.generate', period);
    toast(L('Draf gaji dijana. Sila semak.', 'Payroll draft generated. Please review.'));
    drawPayrun();
  } catch (e) { console.error(e); toast(authErr(e), 'bad', 5000); busy(btn, false); }
}

// Profil cukai PCB (kategori, anak, OKU, zakat)
const PCB_CAT = () => ({ 1: L('1 — Bujang / balu / duda / bercerai', '1 — Single / widowed / divorced'), 2: L('2 — Berkahwin, pasangan TIDAK bekerja', '2 — Married, spouse NOT working'), 3: L('3 — Berkahwin, pasangan bekerja', '3 — Married, spouse working') });
function pcbProfileText(cfg = {}) {
  if (cfg.nonRes) return L('Bukan pemastautin (30%)', 'Non-resident (30%)');
  const k = Number(cfg.kids || 0) + Number(cfg.kidsHigher || 0) + Number(cfg.kidsOku || 0);
  return `${L('Kategori', 'Category')} ${cfg.cat || 1}${k ? ` · ${k} ${L('anak', 'children')}` : ''}${cfg.zakat ? ` · zakat ${money(cfg.zakat)}` : ''}`;
}
function pcbProfileModal(w, cfg, done) {
  if (!w) return;
  const m = modal({
    title: `${L('Profil cukai', 'Tax profile')} · ${esc(w.name)}`,
    body: `<div class="field"><label class="lbl">${L('Kategori', 'Category')}</label><select class="input" id="pcC">${Object.entries(PCB_CAT()).map(([k, v]) => `<option value="${k}" ${Number(cfg.cat || 1) === Number(k) ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="grid3">
        <div class="field"><label class="lbl">${L('Anak < 18 / sekolah', 'Children < 18 / school')}</label><input class="input" type="number" min="0" max="20" id="pcK" value="${cfg.kids || 0}"></div>
        <div class="field"><label class="lbl">${L('Anak 18+ di IPT (diploma ke atas)', 'Children 18+ in higher education')}</label><input class="input" type="number" min="0" max="20" id="pcKh" value="${cfg.kidsHigher || 0}"></div>
        <div class="field"><label class="lbl">${L('Anak OKU', 'Disabled children')}</label><input class="input" type="number" min="0" max="20" id="pcKo" value="${cfg.kidsOku || 0}"></div>
      </div>
      <label class="check"><input type="checkbox" id="pcO" ${cfg.oku ? 'checked' : ''}>${L('Pekerja OKU', 'Staff is disabled (OKU)')}</label>
      <label class="check"><input type="checkbox" id="pcSo" ${cfg.spouseOku ? 'checked' : ''}>${L('Pasangan OKU (kategori 2)', 'Disabled spouse (category 2)')}</label>
      <div class="grid2" style="margin-top:.5rem">
        <div class="field"><label class="lbl">${L('Zakat potongan gaji sebulan (RM)', 'Monthly zakat via salary (RM)')}</label><input class="input" type="number" min="0" step="0.01" id="pcZ" value="${cfg.zakat || ''}"></div>
        <div class="field"><label class="lbl">${L('Taraf', 'Residency')}</label><select class="input" id="pcR"><option value="">${L('Pemastautin', 'Resident')}</option><option value="1" ${cfg.nonRes ? 'selected' : ''}>${L('Bukan pemastautin (< 182 hari)', 'Non-resident (< 182 days)')}</option></select></div>
      </div>
      <p class="xs muted">${L('Ikut borang TP1 / TP3 pekerja. Simpan, kemudian tekan Simpan PCB.', 'Based on the staff TP1 / TP3 forms. Save, then tap Save PCB.')}</p>`,
    actions: [{ label: L('Batal', 'Cancel') }, { label: L('OK', 'OK'), cls: 'btn-primary', onClick: ({ el }) => {
      Object.assign(cfg, { mode: 'auto', cat: Number($('#pcC', el).value), kids: Number($('#pcK', el).value || 0), kidsHigher: Number($('#pcKh', el).value || 0), kidsOku: Number($('#pcKo', el).value || 0),
        oku: $('#pcO', el).checked, spouseOku: $('#pcSo', el).checked, zakat: Number($('#pcZ', el).value || 0), nonRes: !!$('#pcR', el).value });
      done && done();
    } }]
  });
  return m;
}

// Jumlah terkumpul tahun semasa (bulan sebelum) daripada slip yang diluluskan — untuk PCB berkomputer
async function payYtd(period) {
  const y = period.slice(0, 4), out = {};
  const s = await getDocs(query(sub('payruns'), where('period', '>=', `${y}-01`), where('period', '<', period))).catch(() => null);
  (s ? s.docs : []).forEach(d => {
    const run = d.data();
    Object.values(run.items || {}).forEach(x => {
      if (!(x.status === 'approved' || run.status === 'locked')) return;
      const o = out[x.workerId] = out[x.workerId] || { y: 0, k: 0, x: 0, z: 0 };
      const ded = (k) => (x.deductions || []).filter(q => q.kind === k).reduce((a, q) => a + Number(q.amount || 0), 0);
      o.y = r2(o.y + Number(x.gross || 0) - ded('unpaid') - ded('late'));
      o.k = r2(o.k + ded('epf'));
      o.x = r2(o.x + ded('pcb'));
      o.z = r2(o.z + Number(x.pcbCalc?.zakat || 0));
    });
  });
  return out;
}

function payLineRow(x, kind) {
  return `<div class="dyn-row ded" data-row="${kind}" data-kind="${esc(x.kind || 'other')}" data-epf="${x.epf ? 1 : 0}" data-socso="${x.socso ? 1 : 0}" data-once="${x.once ? 1 : 0}" style="grid-template-columns:2fr 1fr auto">
    <div><input class="input" data-k="name" value="${esc(x.name || '')}" placeholder="${L('Perkara', 'Item')}">${x.note ? `<div class="xs muted">${esc(x.note)}</div>` : ''}</div>
    <input class="input" data-k="amount" type="number" step="0.01" value="${x.amount ?? ''}" placeholder="RM">
    <button type="button" class="icon-btn" data-del>✕</button>
  </div>`;
}
function readPayLines(root, kind) {
  return $$(`[data-row="${kind}"]`, root).map(r => ({
    name: $('[data-k="name"]', r).value.trim(), amount: r2($('[data-k="amount"]', r).value),
    kind: r.dataset.kind, epf: r.dataset.epf === '1', socso: r.dataset.socso === '1', once: r.dataset.once === '1',
    note: $('.xs', r)?.textContent || ''
  })).filter(x => x.name);
}

function editPayItem(period, item) {
  const w = S.workers.find(x => x.id === item.workerId) || {};
  const m = modal({
    title: `${esc(item.name)} · ${esc(periodLabel(period))}`, wide: true,
    body: `
      <div class="row small" style="margin-bottom:.6rem">
        <span class="badge">${L('Hadir', 'Present')}: ${item.days?.present ?? 0}</span>
        <span class="badge">${L('Cuti bergaji', 'Paid leave')}: ${item.days?.leavePaid ?? 0}</span>
        <span class="badge">${L('Tanpa gaji', 'Unpaid')}: ${item.days?.leaveUnpaid ?? 0}</span>
        <span class="badge">${L('Tidak hadir', 'Absent')}: ${item.days?.absent ?? 0}</span>
        <span class="badge">${L('Lewat', 'Late')}: ${item.days?.lateMin ?? 0}m</span>
        <span class="badge">${L('Kadar sehari', 'Daily rate')}: ${money(item.dailyRate)}</span>
        <span class="badge">${L('Kadar sejam', 'Hourly rate')}: ${money(item.hourlyRate)}</span>
      </div>
      <div class="sec-title">${L('Pendapatan', 'Earnings')}</div>
      <div id="earnBox">${item.earnings.map(x => payLineRow(x, 'earn')).join('')}</div>
      <div class="row"><button class="btn btn-sm btn-plus" id="addEarn">${icon('plus', 16)} ${L('Tambah pendapatan', 'Add earning')}</button>
        <label class="check xs"><input type="checkbox" id="newEpf" checked>${L('baris baharu kena KWSP/PERKESO', 'new lines subject to EPF/SOCSO')}</label></div>
      <div class="sec-title">${L('Potongan', 'Deductions')}</div>
      <div id="dedBox2">${item.deductions.map(x => payLineRow(x, 'ded2')).join('')}</div>
      <div class="row"><button class="btn btn-sm btn-plus" id="addDed2">${icon('plus', 16)} ${L('Tambah potongan', 'Add deduction')}</button>
        <button class="btn btn-sm btn-soft" id="reStat">${L('Kira semula caruman', 'Recalculate contributions')}</button></div>
      <div class="sec-title">${L('Caruman majikan', 'Employer contributions')}</div>
      <div class="grid3">
        <div class="field"><label class="lbl">${L('KWSP', 'EPF')}</label><input class="input" type="number" step="0.01" id="erEpf" value="${item.employer?.epf ?? 0}"></div>
        <div class="field"><label class="lbl">${L('PERKESO', 'SOCSO')}</label><input class="input" type="number" step="0.01" id="erSocso" value="${item.employer?.socso ?? 0}"></div>
        <div class="field"><label class="lbl">${L('SIP', 'EIS')}</label><input class="input" type="number" step="0.01" id="erEis" value="${item.employer?.eis ?? 0}"></div>
      </div>
      <div class="card" style="background:var(--brand-soft);margin-top:.5rem"><div class="row between">
        <span>${L('Kasar', 'Gross')}: <b id="tG"></b></span><span>${L('Potongan', 'Deductions')}: <b id="tD"></b></span><span>${L('Bersih', 'Net')}: <b id="tN" style="font-size:1.1rem"></b></span>
      </div></div>`,
    actions: [
      { label: L('Batal', 'Cancel') },
      {
        label: L('Simpan', 'Save'), cls: 'btn-primary', onClick: async () => {
          const it = build();
          try {
            const items = { ...S.payRun.items, [it.workerId]: it };
            await updateDoc(doc(db, 'companies', S.cid, 'payruns', period), { [`items.${it.workerId}`]: it, totals: payTotals(items), updatedAt: serverTimestamp() });
            toast(L('Disimpan.', 'Saved.'));
            drawPayrun();
          } catch (e) { toast(authErr(e), 'bad'); return false; }
        }
      }
    ]
  });
  const el = m.el;
  const build = () => totals({
    ...item, earnings: readPayLines(el, 'earn'), deductions: readPayLines(el, 'ded2'),
    employer: { ...(item.employer || {}), epf: r2($('#erEpf', el).value), socso: r2($('#erSocso', el).value), eis: r2($('#erEis', el).value) }
  });
  const refresh = () => { const it = build(); $('#tG', el).textContent = money(it.gross + it.claims); $('#tD', el).textContent = money(it.totalDed); $('#tN', el).textContent = money(it.net); };
  bindDyn(el);
  el.addEventListener('input', refresh);
  el.addEventListener('click', e => { if (e.target.closest('[data-del]')) setTimeout(refresh, 0); });
  $('#addEarn', el).onclick = () => { const f = $('#newEpf', el).checked; $('#earnBox', el).insertAdjacentHTML('beforeend', payLineRow({ kind: 'other', epf: f, socso: f }, 'earn')); };
  $('#addDed2', el).onclick = () => $('#dedBox2', el).insertAdjacentHTML('beforeend', payLineRow({ kind: 'other' }, 'ded2'));
  $('#reStat', el).onclick = () => {
    const it = applyStatutory(build(), payrollSettings(S.company), w);
    $('#dedBox2', el).innerHTML = it.deductions.map(x => payLineRow(x, 'ded2')).join('');
    $('#erEpf', el).value = it.employer.epf; $('#erSocso', el).value = it.employer.socso; $('#erEis', el).value = it.employer.eis;
    refresh();
  };
  refresh();
}

function payExcel(period, items, t) {
  if (!window.XLSX) return toast(L('Modul Excel belum dimuatkan.', 'Excel module not loaded.'), 'warn');
  const dk = (x, k) => r2((x.deductions || []).filter(d => d.kind === k).reduce((a, d) => a + d.amount, 0));
  const other = (x) => r2((x.deductions || []).filter(d => !['epf', 'socso', 'eis', 'skbbk', 'pcb'].includes(d.kind)).reduce((a, d) => a + d.amount, 0));
  const head = [[S.company.name], [`${L('Gaji', 'Payroll')}: ${periodLabel(period)}`], []];
  const rows = items.map(x => [x.workerId, x.name, x.ic, x.bank, x.bankAcc, x.days?.present ?? 0, x.gross,
    dk(x, 'epf'), dk(x, 'socso'), dk(x, 'eis'), dk(x, 'skbbk'), dk(x, 'pcb'), other(x), x.totalDed, x.net, x.employer?.epf || 0, x.employer?.socso || 0, x.employer?.eis || 0]);
  const ws = XLSX.utils.aoa_to_sheet([...head,
    ['ID', L('Nama', 'Name'), 'IC', 'Bank', L('No. akaun', 'Account'), L('Hadir', 'Present'), L('Kasar', 'Gross'),
      L('KWSP pekerja', 'EPF ee'), L('PERKESO pekerja', 'SOCSO ee'), L('SIP pekerja', 'EIS ee'), 'SKBBK', 'PCB', L('Potongan lain', 'Other ded.'), L('Jumlah potongan', 'Total ded.'), L('Bersih', 'Net'),
      L('KWSP majikan', 'EPF er'), L('PERKESO majikan', 'SOCSO er'), L('SIP majikan', 'EIS er')],
    ...rows, [], ['', L('JUMLAH', 'TOTAL'), '', '', '', rows.reduce((a, r) => a + Number(r[5] || 0), 0), ...rows[0] ? rows[0].slice(6).map((_, k) => r2(rows.reduce((a, r) => a + Number(r[6 + k] || 0), 0))) : []]]);
  ws['!cols'] = [{ wch: 9 }, { wch: 26 }, { wch: 15 }, { wch: 12 }, { wch: 16 }, ...Array(12).fill({ wch: 12 })];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, period);
  XLSX.writeFile(wb, `Gaji_${S.company.code}_${period}.xlsx`);
}

function bankFile(period, items) {
  const csvEsc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [['Nama', 'IC', 'Bank', 'No Akaun', 'Amaun', 'Rujukan'].map(csvEsc).join(',')];
  items.filter(x => x.net > 0).forEach(x => lines.push([x.name, x.ic, x.bank, x.bankAcc, x.net.toFixed(2), `GAJI ${period} ${x.workerId}`].map(csvEsc).join(',')));
  const missing = items.filter(x => x.net > 0 && !x.bankAcc).length;
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `Bank_${S.company.code}_${period}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  if (missing) toast(L(`${missing} pekerja tiada no. akaun bank.`, `${missing} staff have no bank account number.`), 'warn', 5000);
}

// ---------- Fail caruman untuk dimuat naik ke portal (PERKESO ASSIST, LHDN e-Data PCB) & Borang A KWSP ----------
const dlText = (name, text) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
const fxL = (v, n) => String(v ?? '').replace(/[\r\n]/g, ' ').slice(0, n).padEnd(n, ' ');
const fxN = (v, n) => String(Math.max(0, Math.round(Number(v || 0)))).slice(-n).padStart(n, '0');
const cents = (v) => Math.round(Number(v || 0) * 100);
const digits = (v) => String(v || '').replace(/\D/g, '');
const dk2 = (x, k) => (x.deductions || []).filter(d => d.kind === k).reduce((a, d) => a + Number(d.amount || 0), 0);

function statFiles(period, items) {
  const c = S.company, [yy, mm] = period.split('-');
  const wk = (id) => S.workers.find(w => w.id === id) || {};
  const miss = [];
  if (!c.socsoEmp) miss.push(L('Kod majikan PERKESO', 'SOCSO employer code'));
  if (!c.taxEmp) miss.push(L('No. E majikan (LHDN)', 'Employer E number (LHDN)'));
  if (!c.epfEmp) miss.push(L('No. majikan KWSP', 'EPF employer number'));
  const m = modal({
    title: `${L('Fail caruman', 'Contribution files')} · ${esc(periodLabel(period))}`, wide: true,
    body: `<p class="small muted" style="margin-top:0">${L(`Dijana daripada ${items.length} slip yang diluluskan. Muat naik ke portal masing-masing; portal akan menyemak fail sebelum diterima.`, `Generated from ${items.length} approved slips. Upload to each portal; the portal checks the file before accepting it.`)}</p>
      ${miss.length ? `<div class="card" style="border-color:var(--warn)"><b>⚠️ ${L('Lengkapkan dahulu di Tetapan → Profil Syarikat:', 'Complete first in Settings → Company Profile:')}</b> ${miss.map(esc).join(', ')}</div>` : ''}
      <div class="set-row"><div><b>PERKESO + SIP (ASSIST 2.0)</b><div class="xs muted">${L('Fail teks gabungan PERKESO + SIP + SKBBK, format rasmi PERKESO 2026 (278 aksara sebaris). Portal ASSIST → Contribution → SOCSO + EIS → Text File.', 'Combined SOCSO + EIS + SKBBK text file, official PERKESO 2026 format (278 characters per line). ASSIST portal → Contribution → SOCSO + EIS → Text File.')}</div></div>
        <button class="btn btn-sm btn-primary" id="sfSocso">${icon('dl', 16)} .txt</button></div>
      <div class="set-row"><div><b>LHDN CP39 (e-Data PCB)</b><div class="xs muted">${L('Fail teks PCB bulanan (Header + Detail). e-Data PCB → Muat naik / Semak Fail Teks. Hanya pekerja yang ada PCB / CP38.', 'Monthly PCB text file (Header + Detail). e-Data PCB → Upload / Check Text File. Only staff with PCB / CP38.')}</div></div>
        <button class="btn btn-sm btn-primary" id="sfPcb">${icon('dl', 16)} .txt</button></div>
      <div class="set-row"><div><b>KWSP Borang A</b><div class="xs muted">${L('Senarai caruman (No. ahli, IC, nama, upah, syer majikan & pekerja) dalam Excel — untuk semakan / isi di i-Akaun Majikan, dan boleh dicetak.', 'Contribution list (member no., IC, name, wages, employer & employee share) in Excel — for checking / entering in i-Akaun Employer, and printable.')}</div></div>
        <button class="btn btn-sm btn-primary" id="sfEpf">${icon('dl', 16)} Excel</button></div>`,
    actions: [{ label: L('Tutup', 'Close') }]
  });
  const el = m.el;
  $('#sfSocso', el).onclick = () => {
    const rows = items.filter(x => dk2(x, 'socso') + dk2(x, 'eis') + (x.employer?.socso || 0) + (x.employer?.eis || 0) > 0);
    const lines = rows.map(x => {
      const w = wk(x.workerId), foreign = (w.nationality || 'citizen') === 'foreign';
      const id = foreign ? (w.socsoNo || x.socsoNo || w.passport || '') : digits(x.ic || w.ic);
      return fxL(c.socsoEmp || '', 12) + fxL(digits(c.ssm), 20) + fxL(String(id).toUpperCase(), 12) + fxL(String(x.name || '').toUpperCase(), 150)
        + mm + yy + fxN(cents(x.bases?.socso ?? x.gross), 14)
        + fxN(cents(x.employer?.socso), 6) + fxN(cents(dk2(x, 'socso')), 6) + fxN(cents(x.employer?.eis), 6) + fxN(cents(dk2(x, 'eis')), 6)
        + fxN(cents(dk2(x, 'skbbk')), 6) + ' '.repeat(14) + ' '.repeat(20);
    });
    if (!lines.length) return toast(L('Tiada caruman PERKESO bulan ini.', 'No SOCSO contributions this month.'), 'warn');
    dlText(`PERKESO_${c.code || ''}_${mm}${yy}.txt`, lines.join('\r\n') + '\r\n');
    logAct('payroll.file', `perkeso ${period}`);
  };
  $('#sfPcb', el).onclick = () => {
    const rows = items.filter(x => dk2(x, 'pcb') > 0 || dk2(x, 'cp38') > 0);
    if (!rows.length) return toast(L('Tiada PCB bulan ini.', 'No PCB this month.'), 'warn');
    const eNo = digits(c.taxEmp), hq = digits(c.taxEmpHq || c.taxEmp);
    const totP = rows.reduce((a, x) => a + cents(dk2(x, 'pcb')), 0), totC = rows.reduce((a, x) => a + cents(dk2(x, 'cp38')), 0);
    const nP = rows.filter(x => dk2(x, 'pcb') > 0).length, nC = rows.filter(x => dk2(x, 'cp38') > 0).length;
    const head = 'H' + fxN(hq, 10) + fxN(eNo, 10) + yy + mm + fxN(totP, 10) + fxN(nP, 5) + fxN(totC, 10) + fxN(nC, 5);
    const det = rows.map(x => {
      const w = wk(x.workerId), foreign = (w.nationality || 'citizen') === 'foreign';
      return 'D' + fxN(digits(x.taxNo || w.taxNo).slice(0, 10), 10) + '0' + fxL(String(x.name || '').toUpperCase(), 60) + ' '.repeat(12)
        + fxL(foreign ? '' : digits(x.ic || w.ic), 12) + fxL(foreign ? String(w.passport || x.ic || '').toUpperCase() : '', 12)
        + fxL(foreign ? String(w.countryCode || '').toUpperCase() : 'MY', 2) + fxN(cents(dk2(x, 'pcb')), 8) + fxN(cents(dk2(x, 'cp38')), 8) + fxL(x.workerId, 10);
    });
    const noTax = rows.filter(x => !digits(x.taxNo || wk(x.workerId).taxNo)).length;
    dlText(`${fxN(eNo, 10)}${mm}_${yy}.txt`, [head, ...det].join('\r\n') + '\r\n');
    logAct('payroll.file', `cp39 ${period}`);
    if (noTax) toast(L(`${noTax} pekerja tiada no. cukai — lengkapkan dalam profil pekerja.`, `${noTax} staff have no tax number — complete it in the staff profile.`), 'warn', 6000);
  };
  $('#sfEpf', el).onclick = () => {
    const rows = items.filter(x => dk2(x, 'epf') + (x.employer?.epf || 0) > 0);
    if (!rows.length) return toast(L('Tiada caruman KWSP bulan ini.', 'No EPF contributions this month.'), 'warn');
    const data = rows.map((x, i) => [i + 1, x.epfNo || wk(x.workerId).epfNo || '', x.ic || '', String(x.name || '').toUpperCase(), r2(x.bases?.epf ?? x.gross), r2(x.employer?.epf || 0), r2(dk2(x, 'epf')), r2((x.employer?.epf || 0) + dk2(x, 'epf'))]);
    const sum = (k) => r2(data.reduce((a, r) => a + Number(r[k] || 0), 0));
    const ws = XLSX.utils.aoa_to_sheet([
      [`BORANG A KWSP — ${c.name || ''}`], [`No. Majikan: ${c.epfEmp || '-'}`, '', '', `Bulan caruman: ${mm}/${yy}`], [],
      ['Bil', 'No. Ahli KWSP', 'No. Kad Pengenalan', 'Nama Pekerja', 'Upah (RM)', 'Caruman Majikan (RM)', 'Caruman Pekerja (RM)', 'Jumlah (RM)'],
      ...data, [], ['', '', '', 'JUMLAH', sum(4), sum(5), sum(6), sum(7)]]);
    ws['!cols'] = [{ wch: 5 }, { wch: 14 }, { wch: 16 }, { wch: 34 }, { wch: 12 }, { wch: 16 }, { wch: 16 }, { wch: 12 }];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Borang A');
    XLSX.writeFile(wb, `KWSP_BorangA_${c.code || ''}_${period}.xlsx`);
    logAct('payroll.file', `kwsp ${period}`);
    const noNo = rows.filter(x => !(x.epfNo || wk(x.workerId).epfNo)).length;
    if (noNo) toast(L(`${noNo} pekerja tiada no. ahli KWSP.`, `${noNo} staff have no EPF member number.`), 'warn', 6000);
  };
}

function drawPaySettings() {
  const P = payrollSettings(S.company), c = S.company;
  const num = (id, v, step = '0.01') => `<input class="input" type="number" step="${step}" min="0" id="${id}" value="${v}">`;
  $('#payBody').innerHTML = `
  <div class="card">
    <h3>${L('Caruman Berkanun', 'Statutory Contributions')}</h3>
    <div class="field"><label class="lbl">${L('Kaedah kiraan', 'Calculation method')}</label>
      <select class="input" id="pMode" style="max-width:460px">
        <option value="table" ${P.statMode !== 'percent' ? 'selected' : ''}>${L('Jadual rasmi KWSP / PERKESO / SIP / SKBBK (disyorkan)', 'Official EPF / SOCSO / EIS / SKBBK tables (recommended)')}</option>
        <option value="percent" ${P.statMode === 'percent' ? 'selected' : ''}>${L('Peratus manual (isi sendiri)', 'Manual percentage (enter yourself)')}</option>
      </select></div>
    <div id="pModeTable" class="${P.statMode === 'percent' ? 'hide' : ''}">
      <p class="small muted">${L('Kadar semasa (ubah bila kerajaan menukar kadar). Julat & pembundaran ikut jadual rasmi.', 'Current rates (change when the government updates them). Bands & rounding follow the official tables.')}</p>
      ${(() => { const R = { ...STAT_RATES, ...(P.statRates || {}) }; const n = (k, step = '0.01') => `<input class="input" type="number" step="${step}" min="0" data-sr="${k}" value="${R[k] ?? ''}" style="max-width:110px">`;
        return `<div class="table-wrap"><table class="rate-tbl"><thead><tr><th></th><th>${L('Pekerja (%)', 'Employee (%)')}</th><th>${L('Majikan (%)', 'Employer (%)')}</th></tr></thead><tbody>
          <tr><td>${L('Had gaji KWSP (RM)', 'EPF pay limit (RM)')}</td><td colspan="2">${n('epfErLimit', '1')}</td></tr>
          <tr><td>${L('KWSP (gaji ≤ had)', 'EPF (pay ≤ limit)')}</td><td>${n('epfEe')}</td><td>${n('epfErLow')}</td></tr>
          <tr><td>${L('KWSP', 'EPF')} (${L('gaji lebih', 'pay above')})</td><td class="muted small">${L('sama', 'same')}</td><td>${n('epfErHigh')}</td></tr>
          <tr><td>${L('KWSP — umur ≥60', 'EPF — age ≥60')}</td><td>${n('epf60Ee')}</td><td>${n('epf60Er')}</td></tr>
          <tr><td>${L('KWSP — pekerja asing', 'EPF — foreign staff')}</td><td>${n('epfFgnEe')}</td><td>${n('epfFgnEr')}</td></tr>
          <tr><td>${L('PERKESO Kategori 1', 'SOCSO Category 1')}</td><td>${n('socsoEe')}</td><td>${n('socsoEr')}</td></tr>
          <tr><td>${L('PERKESO Kategori 2 (≥60)', 'SOCSO Category 2 (≥60)')}</td><td class="muted small">0</td><td>${n('socsoEr2')}</td></tr>
          <tr><td>${L('SIP', 'EIS')}</td><td>${n('eisEe')}</td><td>${n('eisEr')}</td></tr>
          <tr><td>SKBBK / Lindung 24 Jam</td><td>${n('skbbk')}<div class="xs muted">${L('kosong = ikut tarikh rasmi', 'blank = official schedule')}</div></td><td class="muted small">-</td></tr>
          <tr><td>${L('Siling gaji PERKESO / SIP (RM)', 'SOCSO / EIS wage ceiling (RM)')}</td><td colspan="2">${n('socsoCeil', '100')}</td></tr>
        </tbody></table></div>
        <button type="button" class="btn btn-sm btn-ghost" id="srReset" style="margin-top:.4rem">${L('Set semula ke kadar rasmi', 'Reset to official rates')}</button>`; })()}
      <details class="small" style="margin-top:.5rem"><summary class="muted">${L('Nota kadar rasmi', 'Official rate notes')}</summary>
      <ul class="small" style="padding-left:1.1rem;line-height:1.6;margin:.3rem 0 .6rem">
        <li>${L('KWSP: 11% pekerja; majikan 13% (≤RM5,000) / 12%. Umur ≥60: 0% / 4%. Asing: 2% / 2%. Ikut julat Jadual Ketiga.', 'EPF: 11% employee; employer 13% (≤RM5,000) / 12%. Age ≥60: 0% / 4%. Foreign: 2% / 2%. Third Schedule bands.')}</li>
        <li>${L('PERKESO: Kategori 1 — majikan 1.75%, pekerja 0.5%; Kategori 2 (≥60) — majikan 1.25%. Siling RM6,000.', 'SOCSO: Category 1 — employer 1.75%, employee 0.5%; Category 2 (≥60) — employer 1.25%. Ceiling RM6,000.')}</li>
        <li>${L('SIP: 0.2% + 0.2% (bukan untuk asing / ≥60). Siling RM6,000.', 'EIS: 0.2% + 0.2% (not for foreign / ≥60). Ceiling RM6,000.')}</li>
        <li>${L('SKBBK / Lindung 24 Jam: 0.75% pekerja sahaja (wajib untuk asing; warganegara boleh tarik diri di profil pekerja).', 'SKBBK / Lindung 24 Jam: 0.75% employee only (mandatory for foreign staff; locals can opt out in the staff profile).')}</li>
      </ul></details>
    </div>
    <div class="table-wrap ${P.statMode === 'percent' ? '' : 'hide'}" id="pModePct" style="margin-top:.6rem"><table>
      <thead><tr><th></th><th>${L('Pekerja (%)', 'Employee (%)')}</th><th>${L('Majikan (%)', 'Employer (%)')}</th></tr></thead>
      <tbody>
        <tr><td>${L('KWSP', 'EPF')}</td><td>${num('pEpfEe', P.epfEe)}</td><td>${num('pEpfEr', P.epfEr)}</td></tr>
        <tr><td>${L('PERKESO', 'SOCSO')}</td><td>${num('pSoEe', P.socsoEe)}</td><td>${num('pSoEr', P.socsoEr)}</td></tr>
        <tr><td>${L('SIP', 'EIS')}</td><td>${num('pEiEe', P.eisEe)}</td><td>${num('pEiEr', P.eisEr)}</td></tr>
      </tbody></table></div>
    <div class="set-row"><span>${L('OT dikira untuk KWSP', 'OT counts for EPF')}</span><label class="switch"><input type="checkbox" id="pOtEpf" ${P.otInEpf ? 'checked' : ''}><span></span></label></div>
    <div class="set-row"><span>${L('OT dikira untuk PERKESO / SIP', 'OT counts for SOCSO / EIS')}</span><label class="switch"><input type="checkbox" id="pOtSo" ${P.otInSocso ? 'checked' : ''}><span></span></label></div>
    <div class="set-row"><div><span>${L('Elaun lain (tiada dalam senarai elaun) dikira untuk KWSP', 'Other allowances (not in the list) count for EPF')}</span></div><label class="switch"><input type="checkbox" id="pOaEpf" ${P.otherAllowEpf ? 'checked' : ''}><span></span></label></div>
    <div class="set-row"><div><span>${L('Elaun lain dikira untuk PERKESO / SIP', 'Other allowances count for SOCSO / EIS')}</span></div><label class="switch"><input type="checkbox" id="pOaSo" ${P.otherAllowSocso ? 'checked' : ''}><span></span></label></div>
    <div class="sec-title">${L('Slip Gaji & Levi', 'Payslip & Levy')}</div>
    <div class="grid2">
      <div class="field"><label class="lbl">${L('Gaya slip gaji', 'Payslip style')}</label><select class="input" id="pSlip">
        <option value="classic" ${P.slipStyle !== 'modern' ? 'selected' : ''}>${L('Klasik korporat (Pendapatan | Potongan | Caruman Majikan)', 'Corporate classic (Earnings | Deductions | Employer contribution)')}</option>
        <option value="modern" ${P.slipStyle === 'modern' ? 'selected' : ''}>${L('Moden (dengan ringkasan kehadiran)', 'Modern (with attendance summary)')}</option></select></div>
      <div class="field"><label class="lbl">${L('Levi HRD Corp (majikan)', 'HRD Corp levy (employer)')}</label><select class="input" id="pHrd">
        ${[[0, L('Tiada', 'None')], [0.5, '0.5%'], [1, '1%']].map(([v, t]) => `<option value="${v}" ${Number(P.hrdRate || 0) === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
    </div>
    <div class="set-row"><span>${L('Papar caruman majikan pada slip', 'Show employer contributions on payslip')}</span><label class="switch"><input type="checkbox" id="pSlipEr" ${P.slipEmployer !== false ? 'checked' : ''}><span></span></label></div>
    <div class="set-row"><div><span>${L('Papar cop syarikat pada slip', 'Show company stamp on payslip')}</span><div class="xs muted">${L('Muat naik cop di Tetapan → Profil Syarikat.', 'Upload the stamp in Settings → Company Profile.')}</div></div><label class="switch"><input type="checkbox" id="pSlipSt" ${P.slipStamp !== false ? 'checked' : ''}><span></span></label></div>
  </div>
  <div class="card">
    <h3>${L('Kiraan Gaji', 'Pay Calculation')}</h3>
    <div class="grid2">
      <div class="field"><label class="lbl">${L('Hari bekerja sebulan (untuk kadar sehari)', 'Work days per month (for daily rate)')}</label>${num('pWd', P.workDaysPerMonth, '0.5')}</div>
      <div class="field"><label class="lbl">${L('Jam bekerja sehari (untuk kadar sejam / OT)', 'Work hours per day (for hourly rate / OT)')}</label>${num('pHd', P.hoursPerDay, '0.5')}</div>
    </div>
    <div class="set-row"><div><b>${L('Potong gaji untuk cuti tanpa gaji', 'Deduct pay for unpaid leave')}</b><div class="small muted">${L('Pekerja bergaji bulanan sahaja.', 'Monthly-paid staff only.')}</div></div><label class="switch"><input type="checkbox" id="pUnpaid" ${P.deductUnpaid ? 'checked' : ''}><span></span></label></div>
    <div class="set-row"><div><b>${L('Potong gaji untuk hari tidak hadir', 'Deduct pay for absent days')}</b><div class="small muted">${L('Hari bekerja tanpa punch & tanpa cuti.', 'Work days with no punch & no leave.')}</div></div><label class="switch"><input type="checkbox" id="pAbsent" ${P.deductAbsent ? 'checked' : ''}><span></span></label></div>
    <div class="grid2" style="margin-top:.8rem">
      <div class="field"><label class="lbl">${L('Potongan lewat', 'Late deduction')}</label>
        <select class="input" id="pLate">${opts([['none', L('Tiada', 'None')], ['perMin', L('Per minit lewat', 'Per late minute')], ['perDay', L('Per hari lewat', 'Per late day')]], P.lateMode)}</select></div>
      <div class="field"><label class="lbl">${L('Amaun (RM)', 'Amount (RM)')}</label>${num('pLateAmt', P.lateAmount)}</div>
    </div>
    <div class="field"><label class="lbl">${L('Bonus kehadiran penuh sebulan (RM, 0 = tiada)', 'Monthly perfect attendance bonus (RM, 0 = none)')}</label>${num('pBonus', P.perfectBonus)}</div>
    <button class="btn btn-primary" id="pSave">${L('Simpan Tetapan Gaji', 'Save Payroll Settings')}</button>
  </div>
  <div class="card">
    <h3>${L('Elaun & Caruman', 'Allowances & Contributions')}</h3>
    <p class="small muted">${L('Senarai ini diambil terus daripada elaun dalam profil pekerja. Finance hanya tandakan sama ada setiap elaun dikenakan KWSP / PERKESO — gaji dikira automatik.', 'This list comes straight from the allowances in staff profiles. Finance just ticks whether each allowance is subject to EPF / SOCSO — payroll calculates automatically.')}</p>
    <div id="alBox"></div>
    <div class="row" style="margin-top:.6rem"><input class="input grow" id="alNew" style="max-width:280px" placeholder="${L('Tambah nama elaun lain', 'Add another allowance name')}">
      <button class="btn btn-sm btn-plus" id="alAdd">${icon('plus', 16)} ${L('Tambah', 'Add')}</button>
      <button class="btn btn-primary btn-sm" id="tplSave">${L('Simpan', 'Save')}</button></div>
  </div>
  <div class="card">
    <h3>${L('Kadar OT', 'Overtime Rates')}</h3>
    <p class="small muted">${L('Gandaan kadar sejam. Isi ikut polisi syarikat anda.', 'Multiplier of the hourly rate. Set according to your company policy.')}</p>
    <div class="grid3">
      <div class="field"><label class="lbl">${L('Hari biasa', 'Normal day')}</label><input class="input" type="number" step="0.1" min="0" id="otN" value="${otRates(c).normal}"></div>
      <div class="field"><label class="lbl">${L('Hari rehat', 'Rest day')}</label><input class="input" type="number" step="0.1" min="0" id="otR" value="${otRates(c).rest}"></div>
      <div class="field"><label class="lbl">${L('Cuti umum', 'Public holiday')}</label><input class="input" type="number" step="0.1" min="0" id="otH" value="${otRates(c).holiday}"></div>
    </div>
    <button class="btn btn-primary btn-sm" id="otSave">${L('Simpan', 'Save')}</button>
  </div>

  <div class="card">
    <h3>${L('Borang Tuntutan — Kadar & Projek', 'Claim Form — Rates & Projects')}</h3>
    <p class="small muted">${L('Kadar ini digunakan dalam borang tuntutan bulanan pekerja (Justification, Allowance & Claim Form).', 'These rates are used in the staff monthly claim form (Justification, Allowance & Claim Form).')}</p>
    <div class="grid3">
      <div class="field"><label class="lbl">Mileage (RM/km)</label><input class="input" type="number" step="0.01" min="0" id="crKm" value="${claimRates(c).km}"></div>
      <div class="field"><label class="lbl">Outstation (RM)</label><input class="input" type="number" step="0.01" min="0" id="crOut" value="${claimRates(c).outstation}"></div>
      <div class="field"><label class="lbl">Overnight (RM)</label><input class="input" type="number" step="0.01" min="0" id="crOver" value="${claimRates(c).overnight}"></div>
      <div class="field"><label class="lbl">Mileage allowance offset (RM)</label><input class="input" type="number" step="0.01" min="0" id="crOff" value="${claimRates(c).offset}"></div>
      <div class="field"><label class="lbl">SST (%)</label><input class="input" type="number" step="0.1" min="0" id="crSst" value="${claimRates(c).sst}"></div>
    </div>
    <button class="btn btn-primary btn-sm" id="crSave">${L('Simpan Kadar', 'Save Rates')}</button>
    <div class="sec-title">${L('Senarai Projek (Purpose of Journey / Remark)', 'Project List (Purpose of Journey / Remark)')}</div>
    <div class="chips" id="prjChips" style="margin-bottom:.7rem"></div>
    <div class="row"><input class="input grow" id="prjIn" style="max-width:340px" placeholder="${L('Nama projek', 'Project name')}">
      <button class="btn btn-plus" id="prjAdd">${icon('plus', 16)} ${L('Tambah', 'Add')}</button></div>
  </div>

  <div class="card">
    <h3>${L('Potongan Gaji', 'Salary Deductions')}</h3>
    <p class="small muted">${L('Senarai potongan pilihan. Aktifkan untuk setiap pekerja di profil pekerja.', 'Optional deductions. Enable per staff in the staff profile.')}</p>
    <div id="sdBox"></div>
    <div class="row"><button type="button" class="btn btn-sm btn-plus" id="sdAdd">${icon('plus', 16)} ${L('Tambah potongan', 'Add deduction')}</button>
      <button class="btn btn-primary btn-sm" id="sdSave">${L('Simpan', 'Save')}</button></div>
  </div>

  <div class="card">
    <h3>${L('PCB / Cukai Bulanan Pekerja', 'Monthly PCB / Tax per Staff')}</h3>
    <p class="small muted">${L('<b>Auto</b>: PCB dikira setiap bulan ikut formula berkomputer LHDN (gaji, KWSP, bonus, kategori, anak & jumlah terkumpul tahun ini). Tekan <b>Profil cukai</b> untuk isi kategori & anak (ikut borang TP1 / maklumat pekerja). <b>Manual</b>: isi amaun tetap (cth. dari Kalkulator PCB LHDN). Kosong = tiada PCB.', '<b>Auto</b>: PCB is calculated monthly using the LHDN computerised formula (pay, EPF, bonus, category, children & year-to-date totals). Tap <b>Tax profile</b> to set category & children (from TP1 / staff details). <b>Manual</b>: a fixed amount (e.g. from the LHDN PCB Calculator). Blank = no PCB.')}</p>
    <div class="table-wrap"><table><thead><tr><th>${L('Pekerja', 'Staff')}</th><th>${L('Gaji asas', 'Basic pay')}</th><th>${L('Kaedah', 'Method')}</th><th>${L('PCB manual (RM)', 'Manual PCB (RM)')}</th><th></th></tr></thead><tbody>
      ${S.workers.filter(w => w.active !== false).map(w => {
        const cfg = (c.pcbMap || {})[w.id], auto = cfg && typeof cfg === 'object' && cfg.mode === 'auto';
        const amt = cfg && typeof cfg === 'object' ? (cfg.amount ?? '') : (cfg ?? '');
        return `<tr data-pcbrow="${esc(w.id)}"><td><b>${esc(w.name)}</b><div class="xs muted mono">${esc(w.id)}</div></td><td>${w.payType === 'monthly' || !w.payType ? money(w.salary || 0) : esc(w.payType)}</td>
        <td><select class="input" data-pcbm style="max-width:130px"><option value="manual" ${auto ? '' : 'selected'}>${L('Manual', 'Manual')}</option><option value="auto" ${auto ? 'selected' : ''}>Auto (LHDN)</option></select></td>
        <td><input class="input" type="number" step="0.01" min="0" data-pcb value="${esc(String(amt))}" style="max-width:120px" ${auto ? 'disabled' : ''}></td>
        <td><button type="button" class="btn btn-sm btn-soft" data-pcbp>${L('Profil cukai', 'Tax profile')}</button><div class="xs muted" data-pcbsum>${auto ? esc(pcbProfileText(cfg)) : ''}</div></td></tr>`;
      }).join('')}</tbody></table></div>
    <div class="row"><button class="btn btn-primary btn-sm" id="pcbSave">${L('Simpan PCB', 'Save PCB')}</button>
      <button class="btn btn-ghost btn-sm" id="pcbAllAuto">${L('Tukar semua ke Auto', 'Switch all to Auto')}</button></div>
    <p class="xs muted" style="margin-top:.5rem">${L('Nota: PCB Auto ialah kiraan anggaran ikut formula LHDN (pelepasan wajib, KWSP had RM4,000, rebat RM400, zakat). Pelepasan lain (insurans, perubatan dll.) tidak diambil kira — sama seperti Jadual PCB. 2027 guna kadar cadangan Bajet 2027. Semak dengan Kalkulator PCB LHDN jika ragu.', 'Note: Auto PCB is an estimate using the LHDN formula (mandatory reliefs, EPF cap RM4,000, RM400 rebate, zakat). Other reliefs (insurance, medical etc.) are not included — same as the PCB Schedule. 2027 uses the proposed Budget 2027 rates. Check with the LHDN PCB Calculator if unsure.')}</p>
  </div>
`;
  const pcbCfg = {};
  S.workers.forEach(w => { const v = (c.pcbMap || {})[w.id]; pcbCfg[w.id] = v && typeof v === 'object' ? { ...v } : { mode: 'manual', amount: v ?? '' }; });
  $$('[data-pcbrow]').forEach(r => {
    const id = r.dataset.pcbrow;
    $('[data-pcbm]', r).onchange = (e) => { pcbCfg[id].mode = e.target.value; $('[data-pcb]', r).disabled = e.target.value === 'auto'; $('[data-pcbsum]', r).textContent = e.target.value === 'auto' ? pcbProfileText(pcbCfg[id]) : ''; };
    $('[data-pcbp]', r).onclick = () => pcbProfileModal(S.workers.find(w => w.id === id), pcbCfg[id], () => { $('[data-pcbm]', r).value = 'auto'; $('[data-pcbm]', r).onchange({ target: $('[data-pcbm]', r) }); });
  });
  $('#pcbAllAuto').onclick = () => $$('[data-pcbm]').forEach(x => { x.value = 'auto'; x.onchange({ target: x }); });
  // Potongan gaji pilihan
  let sdList = stdDedList(S.company).map(x => ({ ...x }));
  const sdDraw = () => {
    $('#sdBox').innerHTML = sdList.map((d, i) => `<div class="sd-row" data-sd="${i}">
      <input class="input" data-f="name" value="${esc(d.name)}" placeholder="${L('Nama', 'Name')}">
      <select class="input" data-f="method"><option value="fixed" ${d.method !== 'percent' ? 'selected' : ''}>RM</option><option value="percent" ${d.method === 'percent' ? 'selected' : ''}>%</option></select>
      <input class="input" data-f="value" type="number" step="0.01" min="0" value="${d.value ?? 0}">
      <select class="input" data-f="base" ${d.method !== 'percent' ? 'disabled' : ''}><option value="basic" ${d.base !== 'gross' ? 'selected' : ''}>${L('drp gaji asas', 'of basic')}</option><option value="gross" ${d.base === 'gross' ? 'selected' : ''}>${L('drp gaji kasar', 'of gross')}</option></select>
      <button type="button" class="icon-btn" data-sdx="${i}" aria-label="${L('Buang', 'Remove')}">✕</button></div>`).join('');
    $$('[data-sd]').forEach(r => {
      const i = Number(r.dataset.sd);
      $$('[data-f]', r).forEach(inp => inp.onchange = inp.oninput = () => {
        sdList[i][inp.dataset.f] = inp.dataset.f === 'value' ? Number(inp.value || 0) : inp.value;
        if (inp.dataset.f === 'method') $('[data-f="base"]', r).disabled = inp.value !== 'percent';
      });
    });
    $$('[data-sdx]').forEach(b => b.onclick = () => { sdList.splice(Number(b.dataset.sdx), 1); sdDraw(); });
  };
  sdDraw();
  $('#sdAdd').onclick = () => { sdList.push({ key: 'c' + Date.now().toString(36), name: '', method: 'fixed', value: 0, base: 'basic' }); sdDraw(); };
  $('#sdSave').onclick = async (e) => {
    const list = sdList.filter(d => String(d.name || '').trim()).map(d => ({ key: d.key, name: String(d.name).trim(), method: d.method === 'percent' ? 'percent' : 'fixed', value: Number(d.value || 0), base: d.base === 'gross' ? 'gross' : 'basic' }));
    busy((e.__b = e.currentTarget), true);
    try { await updateDoc(cRef(), { stdDed: list }); S.company.stdDed = list; logAct('finance.stdDed'); toast(L('Disimpan.', 'Saved.')); }
    catch (err) { toast(authErr(err), 'bad'); } finally { busy(e.__b || e.currentTarget, false); }
  };
  $('#pcbSave').onclick = async (e) => {
    const map = {};
    $$('[data-pcbrow]').forEach(r => {
      const id = r.dataset.pcbrow, cfg = pcbCfg[id], amt = Number($('[data-pcb]', r).value || 0);
      if (cfg.mode === 'auto') map[id] = { ...cfg, mode: 'auto', amount: amt || 0 };
      else if (amt > 0) map[id] = amt;
    });
    busy((e.__b = e.currentTarget), true);
    try { await updateDoc(cRef(), { pcbMap: map }); S.company.pcbMap = map; logAct('finance.pcb'); toast(L('PCB disimpan. Jana semula draf gaji untuk guna tetapan baharu.', 'PCB saved. Regenerate payroll drafts to apply the new settings.')); }
    catch (err) { toast(authErr(err), 'bad'); } finally { busy(e.__b || e.currentTarget, false); }
  };
  // Senarai elaun = templat syarikat + semua elaun dalam profil pekerja
  const key = (n) => String(n || '').trim().toLowerCase();
  const alMap = new Map();
  (c.allowanceTemplates || []).forEach(t => { if (t.name) alMap.set(key(t.name), { ...t, name: t.name.trim(), users: 0, total: 0 }); });
  S.workers.filter(w => w.active !== false).forEach(w => (w.allowances || []).forEach(a => {
    if (!a.name) return;
    const k = key(a.name);
    if (!alMap.has(k)) alMap.set(k, { name: a.name.trim(), amount: 0, type: a.type || 'monthly', epf: !!P.otherAllowEpf, socso: !!P.otherAllowSocso, users: 0, total: 0, isNew: true });
    const o = alMap.get(k); o.users++; o.total += a.type === 'daily' ? Number(a.amount || 0) * (P.workDaysPerMonth || 26) : Number(a.amount || 0);
  }));
  const drawAl = () => {
    const rows = [...alMap.values()].sort((x, y) => y.users - x.users || x.name.localeCompare(y.name));
    $('#alBox').innerHTML = rows.length ? `<div class="table-wrap"><table><thead><tr><th>${L('Elaun', 'Allowance')}</th><th>${L('Digunakan oleh', 'Used by')}</th><th class="center">${L('KWSP', 'EPF')}</th><th class="center">${L('PERKESO / SIP', 'SOCSO / EIS')}</th><th></th></tr></thead><tbody>
      ${rows.map(r => `<tr><td><b>${esc(r.name)}</b>${r.isNew ? ` <span class="badge b-warn">${L('baru — sila semak', 'new — please check')}</span>` : ''}</td>
        <td class="small">${r.users ? `${r.users} ${L('pekerja', 'staff')} · ~${money(r.total)}/${L('bln', 'mo')}` : '<span class="muted">-</span>'}</td>
        <td class="center"><input type="checkbox" data-alk="${esc(key(r.name))}" data-f="epf" ${r.epf ? 'checked' : ''}></td>
        <td class="center"><input type="checkbox" data-alk="${esc(key(r.name))}" data-f="socso" ${r.socso ? 'checked' : ''}></td>
        <td class="right">${r.users ? '' : `<button class="icon-btn" data-aldel="${esc(key(r.name))}">✕</button>`}</td></tr>`).join('')}</tbody></table></div>`
      : `<div class="empty small">${L('Belum ada elaun dalam profil pekerja.', 'No allowances in staff profiles yet.')}</div>`;
    $$('[data-alk]').forEach(cb => cb.onchange = () => { const o = alMap.get(cb.dataset.alk); if (o) o[cb.dataset.f] = cb.checked; });
    $$('[data-aldel]').forEach(b => b.onclick = () => { alMap.delete(b.dataset.aldel); drawAl(); });
  };
  drawAl();
  $('#alAdd').onclick = () => { const n = $('#alNew').value.trim(); if (!n || alMap.has(key(n))) return; alMap.set(key(n), { name: n, amount: 0, type: 'monthly', epf: true, socso: true, users: 0, total: 0 }); $('#alNew').value = ''; drawAl(); };
  $('#tplSave').onclick = async (e) => {
    const list = [...alMap.values()].map(({ name, amount, type, epf, socso }) => ({ name, amount: Number(amount || 0), type: type || 'monthly', epf: !!epf, socso: !!socso }));
    busy((e.__b = e.currentTarget), true);
    try {
      await updateDoc(cRef(), { allowanceTemplates: list }); S.company.allowanceTemplates = list;
      alMap.forEach(o => { delete o.isNew; }); drawAl();
      logAct('finance.allowances'); toast(L('Disimpan. Gaji akan dikira ikut tetapan ini.', 'Saved. Payroll will follow these settings.'));
    } catch (err) { toast(authErr(err), 'bad'); }
    finally { busy(e.__b || e.currentTarget, false); }
  };
  $('#otSave').onclick = async (e) => {
    busy((e.__b = e.currentTarget), true);
    try {
      await updateDoc(cRef(), { otRates: { normal: Number($('#otN').value || 0), rest: Number($('#otR').value || 0), holiday: Number($('#otH').value || 0) } });
      toast(L('Kadar OT disimpan.', 'OT rates saved.'));
    } catch (err) { toast(authErr(err), 'bad'); }
    finally { busy(e.__b || e.currentTarget, false); }
  };
  // Kadar tuntutan & projek
  $('#crSave').onclick = async (e) => {
    const v = (id) => Number($('#' + id).value || 0);
    busy((e.__b = e.currentTarget), true);
    try {
      await updateDoc(cRef(), { claimRates: { km: v('crKm'), outstation: v('crOut'), overnight: v('crOver'), offset: v('crOff'), sst: v('crSst') } });
      logAct('settings.claimRates'); toast(L('Kadar disimpan.', 'Rates saved.'));
    } catch (err) { toast(authErr(err), 'bad'); }
    finally { busy(e.__b || e.currentTarget, false); }
  };
  const drawPrj = () => {
    const d = S.company.projects || [];
    $('#prjChips').innerHTML = d.length ? d.map((x, i) => `<span class="chip">${esc(x)}<button data-pdx="${i}">✕</button></span>`).join('') : `<span class="small muted">${L('Tiada projek.', 'No projects.')}</span>`;
    $$('[data-pdx]').forEach(b => b.onclick = async () => { const arr = [...(S.company.projects || [])]; arr.splice(Number(b.dataset.pdx), 1); await updateDoc(cRef(), { projects: arr }); S.company.projects = arr; drawPrj(); });
  };
  drawPrj();
  $('#prjAdd').onclick = async () => {
    const v = $('#prjIn').value.trim(); if (!v) return;
    const arr = [...new Set([...(S.company.projects || []), v])];
    await updateDoc(cRef(), { projects: arr }); S.company.projects = arr; $('#prjIn').value = ''; drawPrj();
  };


  $('#pMode').onchange = (e) => { $('#pModeTable').classList.toggle('hide', e.target.value === 'percent'); $('#pModePct').classList.toggle('hide', e.target.value !== 'percent'); };
  $('#srReset') && ($('#srReset').onclick = () => $$('[data-sr]').forEach(i => { i.value = STAT_RATES[i.dataset.sr] ?? ''; }));
  $('#pSave').onclick = async (e) => {
    const v = (id) => Number($('#' + id).value || 0);
    busy((e.__b = e.currentTarget), true);
    try {
      await updateDoc(cRef(), {
        payroll: {
          statRates: Object.fromEntries($$('[data-sr]').map(i => [i.dataset.sr, i.value === '' ? '' : Number(i.value)])),
          statMode: $('#pMode').value, epfEe: v('pEpfEe'), epfEr: v('pEpfEr'), socsoEe: v('pSoEe'), socsoEr: v('pSoEr'), eisEe: v('pEiEe'), eisEr: v('pEiEr'),
          otInEpf: $('#pOtEpf').checked, otInSocso: $('#pOtSo').checked,
          otherAllowEpf: $('#pOaEpf').checked, otherAllowSocso: $('#pOaSo').checked,
          workDaysPerMonth: v('pWd') || 26, hoursPerDay: v('pHd') || 8,
          deductUnpaid: $('#pUnpaid').checked, deductAbsent: $('#pAbsent').checked,
          lateMode: $('#pLate').value, lateAmount: v('pLateAmt'), perfectBonus: v('pBonus'),
          slipStyle: $('#pSlip').value, hrdRate: Number($('#pHrd').value || 0), slipEmployer: $('#pSlipEr').checked, slipStamp: $('#pSlipSt').checked
        }
      });
      toast(L('Tetapan gaji disimpan.', 'Payroll settings saved.'));
    } catch (err) { toast(authErr(err), 'bad'); }
    finally { busy(e.__b || e.currentTarget, false); }
  };
}

// ================================================================ DASHBOARD: ANALITIK & PERINGATAN
async function dashExtras() {
  const t = todayStr();
  const from = addDays(t, -13), monthStart = t.slice(0, 8) + '01';
  const qFrom = from < monthStart ? from : monthStart;
  try {
    const [att, ro, rq, files] = await Promise.all([
      getDocs(query(sub('attendance'), where('date', '>=', qFrom), where('date', '<=', t))),
      loadRoster(db, S.cid, t, addDays(t, 13)).catch(() => ({})),
      getDocs(query(sub('requests'), where('status', '==', 'approved'))).catch(() => null),
      isSupervisor() ? null : getDocs(query(sub('hrfiles'), where('expiry', '<=', addDays(t, 30)))).catch(() => null),
      getDocs(query(sub('plans'), where('date', '==', t))).catch(() => null)
    ]).then(r => { S.todayPlans = r[4] ? r[4].docs.map(d => d.data()) : []; return r; });
    const recs = att.docs.map(d => d.data()).filter(r => r.type !== 'visit');
    const wById = Object.fromEntries(S.workers.map(w => [w.id, w]));
    // Trend 14 hari
    const days = dateRange(from, t);
    const per = days.map(d => {
      const byW = {};
      recs.filter(r => r.date === d).forEach(r => (byW[r.workerId] = byW[r.workerId] || []).push(r));
      let p = 0, late = 0;
      Object.entries(byW).forEach(([wid, list]) => {
        const s = summarizeDay(list, lateSettings(S.company, resolveDay(S.company, wById[wid], d)), d);
        if (s.firstIn) p++; if (s.lateMin) late++;
      });
      return { d, p, late };
    });
    const max = Math.max(1, ...per.map(x => x.p), S.workers.filter(w => w.active !== false).length);
    if ($('#dTrend')) $('#dTrend').innerHTML = `
      <div style="display:flex;align-items:flex-end;gap:4px;height:130px;padding-top:.5rem">${per.map(x => {
        const dt = new Date(x.d + 'T00:00:00');
        return `<div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:2px" title="${fmtDate(x.d)}: ${x.p} ${L('hadir', 'present')}, ${x.late} ${L('lewat', 'late')}">
          <span class="xs muted">${x.p || ''}</span>
          <div style="width:100%;height:${Math.round(x.p / max * 90)}px;background:var(--brand);border-radius:4px 4px 0 0;position:relative">
            <div style="position:absolute;bottom:0;width:100%;height:${x.p ? Math.round(x.late / x.p * 100) : 0}%;background:var(--warn);border-radius:0 0 0 0"></div></div>
          <span class="xs muted">${dt.getDate()}</span></div>`;
      }).join('')}</div>
      <div class="row xs muted" style="margin-top:.4rem"><span><span class="dot" style="display:inline-block;background:var(--brand)"></span> ${L('Hadir', 'Present')}</span><span><span class="dot" style="display:inline-block;background:var(--warn)"></span> ${L('Lewat', 'Late')}</span></div>`;
    // Ranking bulan ini
    const score = {};
    const mrecs = recs.filter(r => r.date >= monthStart);
    const byWD = {};
    mrecs.forEach(r => { const k = r.workerId + '|' + r.date; (byWD[k] = byWD[k] || []).push(r); });
    Object.entries(byWD).forEach(([k, list]) => {
      const [wid, d] = k.split('|');
      const s = summarizeDay(list, lateSettings(S.company, resolveDay(S.company, wById[wid], d)), d);
      score[wid] = score[wid] || { p: 0, late: 0 };
      if (s.firstIn) score[wid].p++; score[wid].late += s.lateMin;
    });
    const rank = Object.entries(score).filter(([wid]) => wById[wid]).sort((a, b) => b[1].p - a[1].p || a[1].late - b[1].late).slice(0, 5);
    if ($('#dRank')) $('#dRank').innerHTML = rank.length ? rank.map(([wid, x], i) => `<div class="set-row"><span>${['🥇', '🥈', '🥉', '4.', '5.'][i]} ${esc(wById[wid].name)}</span>
      <span class="small">${x.p} ${L('hari', 'days')} · ${L('lewat', 'late')} ${x.late}m</span></div>`).join('') : `<div class="empty small">${L('Belum ada data.', 'No data yet.')}</div>`;
    // Ramalan 14 hari
    const approved = rq ? rq.docs.map(d => d.data()) : [];
    const lv = {};
    approved.filter(r => r.kind === 'leave').forEach(r => dateRange(r.from, r.to || r.from).forEach(d => { (lv[d] = lv[d] || new Set()).add(r.workerId); }));
    const active = S.workers.filter(w => w.active !== false);
    const fc = dateRange(t, addDays(t, 13)).map(d => {
      let on = 0, leave = 0;
      active.forEach(w => {
        const di = resolveDay(S.company, w, d, ro[d]?.[w.id]);
        if (di.type !== 'work' && !(di.type === 'holiday' && di.shift)) return;
        if (lv[d]?.has(w.id)) leave++; else on++;
      });
      return { d, on, leave };
    });
    if ($('#dFc')) $('#dFc').innerHTML = `<div class="table-wrap"><table><thead><tr><th>${L('Tarikh', 'Date')}</th><th>${L('Bertugas', 'On duty')}</th><th>${L('Cuti', 'Leave')}</th></tr></thead>
      <tbody>${fc.map(x => { const dt = new Date(x.d + 'T00:00:00'); const low = active.length && x.on < active.length * 0.6 && x.on + x.leave > 0;
        return `<tr><td>${dayName(dt.getDay())} ${fmtDate(x.d, { day: 'numeric', month: 'short' })}</td><td>${low ? `<span class="badge b-bad">${x.on}</span>` : x.on}</td><td>${x.leave || '-'}</td></tr>`; }).join('')}</tbody></table></div>`;
    // Peringatan
    const m = t.slice(5, 7);
    const bdays = active.filter(w => (w.dob || '').slice(5, 7) === m).sort((a, b) => a.dob.slice(8).localeCompare(b.dob.slice(8)));
    const anniv = active.filter(w => (w.startDate || '').slice(5, 7) === m && w.startDate.slice(0, 4) < t.slice(0, 4));
    const exp = files ? files.docs.map(d => d.data()).filter(f => f.expiry && wById[f.workerId]).sort((a, b) => a.expiry.localeCompare(b.expiry)) : [];
    const items = [
      ...(S.todayPlans || []).map(p => `<div class="set-row"><span>📍 ${esc(p.name)}</span><span class="small right" style="color:var(--gold)">${esc(p.note).replace(/\n+/g, '<br>')}</span></div>`),
      ...exp.map(f => `<div class="set-row"><span>📄 ${esc(f.title)} · ${esc(wById[f.workerId].name)}</span><span class="badge ${f.expiry < t ? 'b-bad' : 'b-warn'}">${f.expiry < t ? L('Tamat', 'Expired') : L('Tamat', 'Expires')} ${fmtDate(f.expiry)}</span></div>`),
      ...bdays.map(w => `<div class="set-row"><span>🎂 ${esc(w.name)}</span><span class="small">${fmtDate(w.dob, { day: 'numeric', month: 'short' })}</span></div>`),
      ...anniv.map(w => `<div class="set-row"><span>🎉 ${esc(w.name)}</span><span class="small">${Number(t.slice(0, 4)) - Number(w.startDate.slice(0, 4))} ${L('tahun berkhidmat', 'years of service')}</span></div>`)
    ];
    if ($('#dRem')) $('#dRem').innerHTML = items.length ? items.join('') : `<div class="empty small">${L('Tiada peringatan.', 'No reminders.')}</div>`;
  } catch (e) {
    console.error(e);
    ['#dTrend', '#dRem'].forEach(s => { if ($(s)) $(s).innerHTML = `<div class="empty small">${esc(authErr(e))}</div>`; });
  }
}

// ================================================================ KAD PEKERJA
function printCards(list) {
  if (!window.QRCode) return toast(L('Modul QR belum dimuatkan.', 'QR module not loaded.'), 'warn');
  const c = S.company;
  const qr = (text) => { const d = document.createElement('div'); new QRCode(d, { text, width: 160, height: 160, correctLevel: QRCode.CorrectLevel.M }); const cv = d.querySelector('canvas'); return cv ? cv.toDataURL() : (d.querySelector('img')?.src || ''); };
  const cards = list.map(w => `
    <div class="card">
      <div class="top">${c.logo ? `<img src="${c.logo}" class="lg">` : ''}<div><b>${esc(c.name)}</b><div class="s">${L('KAD PEKERJA', 'STAFF CARD')}</div></div></div>
      <div class="mid"><div><div class="nm">${esc(w.name)}</div><div class="s">${esc(w.position || '')}</div><div class="id">${esc(w.id)}</div></div><img src="${qr('PAW|' + w.id)}" class="qr"></div>
    </div>`).join('');
  openPrint(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${L('Kad Pekerja', 'Staff Cards')}</title><style>
    body{font-family:Arial,sans-serif;margin:10mm} .wrap{display:flex;flex-wrap:wrap;gap:6mm}
    .card{width:86mm;height:54mm;border:1px solid #999;border-radius:3mm;padding:4mm;box-sizing:border-box;display:flex;flex-direction:column;justify-content:space-between;page-break-inside:avoid;border-top:3mm solid ${esc(c.color || '#1d4ed8')}}
    .top{display:flex;gap:3mm;align-items:center;font-size:11px} .lg{width:10mm;height:10mm;object-fit:contain} .s{font-size:9px;color:#666}
    .mid{display:flex;justify-content:space-between;align-items:flex-end} .nm{font-weight:bold;font-size:13px} .id{font-family:monospace;font-size:16px;font-weight:bold;margin-top:2mm}
    .qr{width:24mm;height:24mm}
  </style></head><body><div class="wrap">${cards}</div></body></html>`);
}

// ================================================================ TUGASAN
async function viewTasks() {
  S.taskDate = S.taskDate || todayStr();
  const active = S.workers.filter(w => w.active !== false);
  $('#view').innerHTML = `
  <div class="card">
    <h3>${L('Beri Tugasan', 'Assign Task')}</h3>
    <div class="grid2">
      <div class="field"><label class="lbl">${L('Pekerja', 'Staff')}</label><select class="input" id="tkW"><option value="__all">${L('Semua pekerja aktif', 'All active staff')}</option>${active.map(w => `<option value="${esc(w.id)}">${esc(w.id)} · ${esc(w.name)}</option>`).join('')}</select></div>
      <div class="field"><label class="lbl">${L('Tarikh', 'Date')}</label><input class="input" type="date" id="tkD" value="${S.taskDate}"></div>
    </div>
    <div class="field"><label class="lbl">${L('Tugasan', 'Task')}</label><input class="input" id="tkT" maxlength="120"></div>
    <div class="field"><label class="lbl">${L('Catatan (pilihan)', 'Notes (optional)')}</label><textarea class="input" id="tkN" maxlength="500" style="min-height:60px"></textarea></div>
    <button class="btn btn-primary" id="tkAdd">${icon('plus', 18)} ${L('Beri Tugasan', 'Assign')}</button>
  </div>
  <div class="card"><div class="card-head"><h3>${L('Senarai Tugasan', 'Tasks')}</h3><input type="date" class="input" id="tkF" value="${S.taskDate}" style="width:auto"></div><div id="tkList"></div></div>`;
  $('#tkF').onchange = (e) => { S.taskDate = e.target.value; drawTasks(); };
  $('#tkAdd').onclick = async (e) => {
    const title = $('#tkT').value.trim(), date = $('#tkD').value, sel = $('#tkW').value;
    if (!title || !date) return toast(L('Sila isi tugasan dan tarikh.', 'Please fill in task and date.'), 'warn');
    const targets = sel === '__all' ? active : active.filter(w => w.id === sel);
    busy((e.__b = e.currentTarget), true);
    try {
      await commitOps(targets.filter(w => w.uid).map(w => (b) => b.set(doc(sub('tasks')), {
        uid: w.uid, workerId: w.id, name: w.name, title, note: $('#tkN').value.trim(), date, status: 'open', createdAt: serverTimestamp(), by: S.user.email || ''
      })));
      logAct('task.create', `${title} → ${targets.length}`);
      toast(L('Tugasan diberi.', 'Task assigned.')); $('#tkT').value = ''; $('#tkN').value = '';
      S.taskDate = date; $('#tkF').value = date; drawTasks();
    } catch (err) { toast(authErr(err), 'bad'); }
    finally { busy(e.__b || e.currentTarget, false); }
  };
  drawTasks();
}
async function drawTasks() {
  const box = $('#tkList'); if (!box) return;
  box.innerHTML = `<div class="loader" style="min-height:80px"><span class="spin"></span></div>`;
  try {
    const s = await getDocs(query(sub('tasks'), where('date', '==', S.taskDate)));
    const list = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.status === 'done') - (b.status === 'done') || a.workerId.localeCompare(b.workerId));
    box.innerHTML = list.length ? `<div class="table-wrap"><table><thead><tr><th>${L('Pekerja', 'Staff')}</th><th>${L('Tugasan', 'Task')}</th><th>${L('Status', 'Status')}</th><th></th></tr></thead><tbody>
      ${list.map(x => `<tr><td>${esc(x.name)}<div class="xs muted mono">${esc(x.workerId)}</div></td>
        <td><b>${esc(x.title)}</b>${x.note ? `<div class="xs muted">${esc(x.note)}</div>` : ''}${x.workerNote ? `<div class="xs">💬 ${esc(x.workerNote)}</div>` : ''}</td>
        <td>${x.status === 'done' ? `<span class="badge b-ok">${L('Siap', 'Done')} ${fmtTime(x.doneAt)}</span>` : `<span class="badge b-warn">${L('Belum', 'Open')}</span>`}
          ${x.photo ? `<img src="${x.photo}" class="thumb" data-tph="${x.id}" style="margin-top:.3rem">` : ''}</td>
        <td><button class="icon-btn" data-tdel="${x.id}">✕</button></td></tr>`).join('')}</tbody></table></div>`
      : `<div class="empty">${L('Tiada tugasan untuk tarikh ini.', 'No tasks for this date.')}</div>`;
    $$('[data-tph]', box).forEach(im => im.onclick = () => modal({ title: L('Gambar kerja', 'Work photo'), body: `<img src="${im.src}" style="width:100%;border-radius:10px">` }));
    $$('[data-tdel]', box).forEach(b => b.onclick = async () => { if (await confirmBox(L('Padam tugasan ini?', 'Delete this task?'))) { await deleteDoc(doc(db, 'companies', S.cid, 'tasks', b.dataset.tdel)); drawTasks(); } });
  } catch (e) { box.innerHTML = `<div class="empty">${esc(authErr(e))}</div>`; }
}

// ================================================================ FAIL HR
async function viewHR() {
  const ws = S.workers;
  if (!ws.length) { $('#view').innerHTML = `<div class="card"><div class="empty">${L('Tiada pekerja.', 'No staff.')}</div></div>`; return; }
  S.hrWorker = S.hrWorker && ws.some(w => w.id === S.hrWorker) ? S.hrWorker : ws[0].id;
  const w = ws.find(x => x.id === S.hrWorker);
  $('#view').innerHTML = `
  <div class="card"><div class="row between">
    <select class="input" id="hrSel" style="max-width:340px">${ws.map(x => `<option value="${esc(x.id)}" ${x.id === w.id ? 'selected' : ''}>${esc(x.id)} · ${esc(x.name)}${x.active === false ? ' (' + L('tidak aktif', 'inactive') + ')' : ''}</option>`).join('')}</select>
    <span class="small muted">${esc(w.position || '')} ${w.startDate ? '· ' + L('mula', 'since') + ' ' + fmtDate(w.startDate) : ''}</span>
  </div></div>
  <div id="hrBody"><div class="loader" style="min-height:150px"><span class="spin"></span></div></div>`;
  $('#hrSel').onchange = (e) => { S.hrWorker = e.target.value; viewHR(); };
  let hr = {}, files = [];
  try {
    const [h, f] = await Promise.all([getDoc(doc(db, 'companies', S.cid, 'hr', w.id)), getDocs(query(sub('hrfiles'), where('workerId', '==', w.id)))]);
    hr = h.exists() ? h.data() : {};
    files = f.docs.map(d => ({ id: d.id, ...d.data() }));
  } catch (e) { $('#hrBody').innerHTML = `<div class="card"><div class="empty">${esc(authErr(e))}</div></div>`; return; }
  const t = todayStr();
  const sec = (key, title, desc, cols, rows, addLabel) => `
    <div class="card"><div class="card-head"><div><h3>${title}</h3>${desc ? `<p class="small muted" style="margin:0">${desc}</p>` : ''}</div>
      <div class="row"><button class="btn btn-sm btn-plus" data-hadd="${key}">${icon('plus', 16)} ${addLabel}</button><button class="btn btn-sm btn-primary" data-hsave="${key}">${L('Simpan', 'Save')}</button></div></div>
      <div data-hbox="${key}">${rows.map(r => hrRow(key, cols, r)).join('')}</div></div>`;
  const C = HR_COLS();
  $('#hrBody').innerHTML = `
    <div class="card"><div class="card-head"><h3>${L('Dokumen', 'Documents')}</h3><button class="btn btn-sm btn-plus" id="fAdd">${icon('plus', 16)} ${L('Muat naik dokumen', 'Upload document')}</button></div>
      ${files.length ? files.sort((a, b) => (a.expiry || '9').localeCompare(b.expiry || '9')).map(f => `<div class="set-row"><div><b>${esc(f.title)}</b>
        <div class="xs muted">${f.expiry ? `${L('Tamat', 'Expires')}: ${fmtDate(f.expiry)}` : L('Tiada tarikh tamat', 'No expiry')} ${f.expiry && f.expiry < t ? `<span class="badge b-bad">${L('Tamat', 'Expired')}</span>` : f.expiry && f.expiry <= addDays(t, 30) ? `<span class="badge b-warn">${L('Hampir tamat', 'Expiring')}</span>` : ''}</div></div>
        <div class="row">${f.image ? `<button class="btn btn-sm btn-ghost" data-fv="${f.id}">${L('Lihat', 'View')}</button>` : ''}<button class="icon-btn" data-fd="${f.id}">✕</button></div></div>`).join('')
        : `<div class="empty small">${L('Tiada dokumen. Contoh: IC, permit kerja, lesen, sijil.', 'No documents. E.g. IC, work permit, licence, certificate.')}</div>`}
    </div>
    ${sec('onboard', L('Senarai Semak Onboarding', 'Onboarding Checklist'), '', C.onboard, hr.onboard || [], L('Tambah', 'Add'))}
    ${sec('warnings', L('Amaran & Disiplin', 'Warnings & Discipline'), '', C.warnings, hr.warnings || [], L('Tambah amaran', 'Add warning'))}
    ${sec('reviews', L('Penilaian Prestasi', 'Performance Reviews'), L('Markah 1–5.', 'Score 1–5.'), C.reviews, hr.reviews || [], L('Tambah penilaian', 'Add review'))}
    ${sec('assets', L('Aset Syarikat', 'Company Assets'), L('Telefon, kunci, uniform dll. yang dipegang pekerja.', 'Phones, keys, uniforms etc. held by the staff.'), C.assets, hr.assets || [], L('Tambah aset', 'Add asset'))}
    ${sec('loans', L('Pinjaman Pekerja', 'Staff Loans'), L('Ansuran dipotong automatik dalam gaji mulai bulan dipilih.', 'Instalments are deducted automatically in payroll from the chosen month.'), C.loans,
      (hr.loans || []).map(l => ({ ...l, _paid: loanPaid(hr, l.id) })), L('Tambah pinjaman', 'Add loan'))}
    <div class="card"><h3>${L('Berhenti Kerja', 'Resignation / Exit')}</h3>
      <div class="grid3">
        <div class="field"><label class="lbl">${L('Jenis', 'Type')}</label><select class="input" id="exType">${opts([['', '—'], ['resign', L('Letak jawatan', 'Resignation')], ['terminate', L('Penamatan', 'Termination')], ['contract', L('Tamat kontrak', 'Contract end')]], hr.exit?.type || '')}</select></div>
        <div class="field"><label class="lbl">${L('Tarikh notis', 'Notice date')}</label><input class="input" type="date" id="exNotice" value="${esc(hr.exit?.notice || '')}"></div>
        <div class="field"><label class="lbl">${L('Hari terakhir', 'Last day')}</label><input class="input" type="date" id="exLast" value="${esc(hr.exit?.lastDay || '')}"></div>
      </div>
      <div class="field"><label class="lbl">${L('Catatan / gaji akhir', 'Notes / final pay')}</label><textarea class="input" id="exNote" style="min-height:60px">${esc(hr.exit?.note || '')}</textarea></div>
      <p class="xs muted">${L('Gaji akhir: proses gaji bulan terakhir seperti biasa (kehadiran dikira sehingga hari terakhir). Nyahaktifkan pekerja selepas hari terakhir.', 'Final pay: run the last month payroll as usual (attendance counts up to the last day). Deactivate the staff after the last day.')}</p>
      <button class="btn btn-primary btn-sm" id="exSave">${L('Simpan', 'Save')}</button>
    </div>`;
  const hrRef = doc(db, 'companies', S.cid, 'hr', w.id);
  $$('[data-hadd]').forEach(b => b.onclick = () => $(`[data-hbox="${b.dataset.hadd}"]`).insertAdjacentHTML('beforeend', hrRow(b.dataset.hadd, C[b.dataset.hadd], {})));
  $$('[data-hbox]').forEach(bx => bindDyn(bx));
  $$('[data-hsave]').forEach(b => b.onclick = async () => {
    const key = b.dataset.hsave, cols = C[key];
    const rows = $$(`[data-hbox="${key}"] .dyn-row`).map(r => {
      const o = { id: r.dataset.id || ('x' + Math.random().toString(36).slice(2, 8)) };
      cols.forEach(c => { const i = $(`[data-k="${c.k}"]`, r); if (!i) return; o[c.k] = c.type === 'check' ? i.checked : c.type === 'number' ? Number(i.value || 0) : i.value.trim(); });
      return o;
    }).filter(o => cols.some(c => c.type !== 'check' && o[c.k]));
    busy(b, true);
    try { await setDoc(hrRef, { [key]: rows, updatedAt: serverTimestamp() }, { merge: true }); logAct('hr.' + key, w.id); toast(L('Disimpan.', 'Saved.')); }
    catch (e) { toast(authErr(e), 'bad'); }
    finally { busy(b, false); }
  });
  $('#exSave').onclick = async (e) => {
    busy((e.__b = e.currentTarget), true);
    try {
      await setDoc(hrRef, { exit: { type: $('#exType').value, notice: $('#exNotice').value, lastDay: $('#exLast').value, note: $('#exNote').value.trim() } }, { merge: true });
      logAct('hr.exit', w.id); toast(L('Disimpan.', 'Saved.'));
    } catch (err) { toast(authErr(err), 'bad'); }
    finally { busy(e.__b || e.currentTarget, false); }
  };
  $('#fAdd').onclick = () => {
    let img = null;
    const m = modal({
      title: L('Muat naik dokumen', 'Upload document'),
      body: `<div class="field"><label class="lbl">${L('Nama dokumen', 'Document name')}</label><input class="input" id="fT" placeholder="${L('cth: Permit kerja', 'e.g. Work permit')}"></div>
        <div class="field"><label class="lbl">${L('Tarikh tamat (pilihan)', 'Expiry date (optional)')}</label><input class="input" type="date" id="fE"></div>
        <div class="field"><label class="lbl">${L('Gambar dokumen', 'Document image')}</label><input class="input" type="file" accept="image/*" id="fI"><div id="fP"></div></div>`,
      actions: [{ label: L('Batal', 'Cancel') }, {
        label: L('Simpan', 'Save'), cls: 'btn-primary', onClick: async ({ el }) => {
          const title = $('#fT', el).value.trim(); if (!title) { toast(L('Sila isi nama dokumen.', 'Please enter a name.'), 'warn'); return false; }
          try { await addDoc(sub('hrfiles'), { workerId: w.id, title, expiry: $('#fE', el).value || '', image: img, at: serverTimestamp() }); logAct('hr.file', `${w.id} ${title}`); viewHR(); }
          catch (e) { toast(authErr(e), 'bad'); return false; }
        }
      }]
    });
    $('#fI', m.el).onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { img = await fileToDataURL(f, 1000, 'image/jpeg', 0.6); $('#fP', m.el).innerHTML = `<img src="${img}" style="max-width:140px;border-radius:8px;margin-top:.4rem">`; } catch {} };
  };
  $$('[data-fv]').forEach(b => b.onclick = () => { const f = files.find(x => x.id === b.dataset.fv); modal({ title: esc(f.title), body: `<img src="${f.image}" style="width:100%;border-radius:10px">` }); });
  $$('[data-fd]').forEach(b => b.onclick = async () => { if (await confirmBox(L('Padam dokumen ini?', 'Delete this document?'))) { await deleteDoc(doc(db, 'companies', S.cid, 'hrfiles', b.dataset.fd)); viewHR(); } });
}

const HR_COLS = () => ({
  onboard: [{ k: 'item', ph: L('Perkara (cth: Serah salinan IC)', 'Item (e.g. Submit IC copy)') }, { k: 'done', type: 'check', label: L('Siap', 'Done') }],
  warnings: [{ k: 'date', type: 'date' }, { k: 'level', ph: L('Tahap (cth: Lisan / Bertulis 1)', 'Level (e.g. Verbal / Written 1)') }, { k: 'reason', ph: L('Sebab', 'Reason') }],
  reviews: [{ k: 'date', type: 'date' }, { k: 'score', type: 'number', ph: '1–5' }, { k: 'notes', ph: L('Ulasan', 'Comments') }],
  assets: [{ k: 'name', ph: L('Aset', 'Asset') }, { k: 'serial', ph: L('No. siri', 'Serial no.') }, { k: 'issued', type: 'date' }, { k: 'returned', type: 'check', label: L('Dipulangkan', 'Returned') }],
  loans: [{ k: 'name', ph: L('Tujuan', 'Purpose') }, { k: 'total', type: 'number', ph: L('Jumlah RM', 'Total RM') }, { k: 'monthly', type: 'number', ph: L('Sebulan RM', 'Monthly RM') }, { k: 'start', type: 'month' }, { k: 'active', type: 'check', label: L('Aktif', 'Active') }]
});
function hrRow(key, cols, r) {
  return `<div class="dyn-row" data-id="${esc(r.id || '')}" style="grid-template-columns:${cols.map(c => c.type === 'check' ? 'auto' : c.type === 'date' || c.type === 'month' || c.type === 'number' ? '1fr' : '2fr').join(' ')} auto">
    ${cols.map(c => c.type === 'check'
      ? `<label class="check"><input type="checkbox" data-k="${c.k}" ${r[c.k] || (c.k === 'active' && r.active === undefined) ? 'checked' : ''}>${c.label}</label>`
      : `<input class="input" data-k="${c.k}" type="${c.type || 'text'}" ${c.type === 'number' ? 'step="0.01" min="0"' : ''} placeholder="${esc(c.ph || '')}" value="${esc(r[c.k] ?? '')}">`).join('')}
    <button type="button" class="icon-btn" data-del>✕</button>
    ${key === 'loans' && r.total ? `<div class="xs muted" style="grid-column:1/-1">${L('Dibayar', 'Paid')}: ${money(r._paid || 0)} · ${L('Baki', 'Balance')}: ${money((r.total || 0) - (r._paid || 0))}</div>` : ''}
  </div>`;
}

// ================================================================ ADMIN TAMBAHAN
async function drawAdmins() {
  const box = $('#admList'); if (!box) return;
  try {
    const s = await getDocs(query(collection(db, 'users'), where('cid', '==', S.cid), where('role', '==', 'admin')));
    const list = s.docs.map(d => ({ uid: d.id, ...d.data() }));
    box.innerHTML = `<div class="table-wrap"><table><thead><tr><th>${L('E-mel', 'Email')}</th><th>${L('Peranan', 'Role')}</th><th></th></tr></thead><tbody>
      ${list.map(a => `<tr><td>${esc(a.email || a.uid)}</td><td>${a.uid === S.company.ownerUid ? `<span class="badge b-brand">${L('Pemilik', 'Owner')}</span>`
        : `<select class="input" data-perm="${a.uid}" style="width:auto;padding:.3rem .5rem">${opts([['manager', L('Pengurus', 'Manager')], ['supervisor', L('Penyelia', 'Supervisor')]], a.perm)}</select>`}</td>
        <td>${a.uid !== S.company.ownerUid ? `<button class="icon-btn" data-adel="${a.uid}">✕</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
    $$('[data-perm]', box).forEach(sel => sel.onchange = async () => { try { await updateDoc(doc(db, 'users', sel.dataset.perm), { perm: sel.value }); logAct('admin.perm', sel.value); toast(L('Dikemas kini.', 'Updated.')); } catch (e) { toast(authErr(e), 'bad'); } });
    $$('[data-adel]', box).forEach(b => b.onclick = async () => {
      if (!await confirmBox(L('Buang akses admin ini?', 'Remove this admin access?'))) return;
      try { await deleteDoc(doc(db, 'users', b.dataset.adel)); logAct('admin.remove', b.dataset.adel); drawAdmins(); } catch (e) { toast(authErr(e), 'bad'); }
    });
  } catch (e) { box.innerHTML = `<div class="empty small">${esc(authErr(e))}</div>`; }
}
function addAdmin() {
  modal({
    title: L('Tambah Admin', 'Add Admin'),
    body: `<div class="field"><label class="lbl">${L('E-mel', 'Email')}</label><input class="input" type="email" id="aE"></div>
      <div class="field"><label class="lbl">${L('Kata laluan sementara (min 6)', 'Temporary password (min 6)')}</label><input class="input" id="aP" value="${randPin()}${randPin().slice(0, 2)}"></div>
      <div class="field"><label class="lbl">${L('Peranan', 'Role')}</label><select class="input" id="aR">${opts([['manager', L('Pengurus', 'Manager')], ['supervisor', L('Penyelia', 'Supervisor')]], 'supervisor')}</select></div>
      <p class="xs muted">${L('Admin baharu log masuk di halaman admin dengan e-mel & kata laluan ini, kemudian boleh tukar kata laluan melalui "Lupa kata laluan".', 'The new admin logs in on the admin page with this email & password, and can change it via "Forgot password".')}</p>`,
    actions: [{ label: L('Batal', 'Cancel') }, {
      label: L('Tambah', 'Add'), cls: 'btn-primary', onClick: async ({ el }) => {
        const email = $('#aE', el).value.trim(), pw = $('#aP', el).value;
        if (!email || pw.length < 6) { toast(L('Sila isi e-mel dan kata laluan (min 6).', 'Enter email and password (min 6).'), 'warn'); return false; }
        try {
          const sa = getSecAuth();
          const cred = await createUserWithEmailAndPassword(sa, email, pw);
          await signOut(sa).catch(() => {});
          await setDoc(doc(db, 'users', cred.user.uid), { role: 'admin', cid: S.cid, email, perm: $('#aR', el).value, createdAt: serverTimestamp() });
          logAct('admin.add', email);
          copyText(`${location.origin}/\n${email}\n${pw}`);
          toast(L('Admin ditambah. Maklumat login telah disalin.', 'Admin added. Login details copied.'), 'ok', 5000);
          drawAdmins();
        } catch (e) {
          toast(e.code === 'auth/email-already-in-use' ? L('E-mel ini sudah ada akaun. Guna e-mel lain.', 'This email already has an account. Use another email.') : authErr(e), 'bad', 6000);
          return false;
        }
      }
    }]
  });
}

// ================================================================ LOG & SANDARAN
async function showLogs() {
  const m = modal({ title: L('Log Perubahan', 'Change Log'), wide: true, body: `<div class="loader" style="min-height:100px"><span class="spin"></span></div>` });
  try {
    const s = await getDocs(query(sub('logs'), orderBy('at', 'desc'), limit(200)));
    $('.modal-body', m.el).innerHTML = s.empty ? `<div class="empty">${L('Tiada log.', 'No logs.')}</div>` : `<div class="table-wrap"><table>
      <thead><tr><th>${L('Masa', 'Time')}</th><th>${L('Oleh', 'By')}</th><th>${L('Tindakan', 'Action')}</th><th>${L('Butiran', 'Details')}</th></tr></thead>
      <tbody>${s.docs.map(d => { const x = d.data(); return `<tr><td class="small">${fmtDateTime(x.at)}</td><td class="small">${esc(x.email)}${x.support ? ' <span class="badge b-warn">support</span>' : ''}</td><td class="mono small">${esc(x.action)}</td><td class="small">${esc(x.detail)}</td></tr>`; }).join('')}</tbody></table></div>`;
  } catch (e) { $('.modal-body', m.el).innerHTML = `<div class="empty">${esc(authErr(e))}</div>`; }
}
async function backupAll(btn) {
  busy(btn, true);
  try {
    const cols = ['workers', 'locations', 'roster', 'requests', 'attendance', 'payruns', 'payslips', 'announcements', 'tasks', 'hr', 'hrfiles', 'claims'];
    const out = { exportedAt: new Date().toISOString(), company: S.company };
    for (const c of cols) {
      try { const s = await getDocs(sub(c)); out[c] = s.docs.map(d => ({ _id: d.id, ...d.data() })); } catch { out[c] = []; }
    }
    const blob = new Blob([JSON.stringify(out, (k, v) => (v && typeof v === 'object' && typeof v.toDate === 'function') ? v.toDate().toISOString() : v, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `Sandaran_${S.company.code}_${todayStr()}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    logAct('backup.export');
  } catch (e) { toast(authErr(e), 'bad'); }
  finally { busy(btn, false); }
}

// ================================================================ RINGKASAN TAHUNAN (EA)
async function drawEA() {
  S.eaYear = S.eaYear || String(new Date().getFullYear());
  const box = $('#payBody');
  box.innerHTML = `<div class="card"><div class="row between"><div class="row"><label class="lbl" style="margin:0">${L('Tahun', 'Year')}</label>
    <input class="input" type="number" id="eaY" value="${S.eaYear}" style="width:110px"></div>
    <button class="btn btn-sm btn-ghost" id="eaPrint">${icon('print', 16)} ${L('Cetak semua penyata', 'Print all statements')}</button></div>
    <p class="xs muted">${L('Ringkasan daripada slip gaji yang telah dikunci — untuk membantu mengisi Borang EA rasmi LHDN. Ini bukan Borang EA rasmi.', 'Summary from locked payslips — to help you fill the official LHDN EA form. This is not the official EA form.')}</p>
    <div id="eaOut"><div class="loader" style="min-height:100px"><span class="spin"></span></div></div></div>`;
  $('#eaY').onchange = (e) => { S.eaYear = e.target.value; drawEA(); };
  try {
    const y = S.eaYear;
    const s = await getDocs(query(sub('payslips'), where('period', '>=', `${y}-01`), where('period', '<=', `${y}-12`)));
    const by = {};
    s.docs.map(d => d.data()).forEach(x => {
      const k = x.workerId; const ded = (kind) => (x.deductions || []).filter(d => d.kind === kind).reduce((a, d) => a + d.amount, 0);
      const o = by[k] = by[k] || { workerId: k, name: x.name, ic: x.ic, taxNo: x.taxNo, epfNo: x.epfNo, months: 0, gross: 0, epf: 0, socso: 0, eis: 0, pcb: 0, net: 0, erEpf: 0 };
      o.months++; o.gross += x.gross || 0; o.epf += ded('epf'); o.socso += ded('socso'); o.eis += ded('eis'); o.pcb += ded('pcb'); o.net += x.net || 0; o.erEpf += x.employer?.epf || 0;
    });
    const list = Object.values(by).sort((a, b) => a.workerId.localeCompare(b.workerId));
    $('#eaOut').innerHTML = list.length ? `<div class="table-wrap"><table><thead><tr><th>ID</th><th>${L('Nama', 'Name')}</th><th>${L('Bulan', 'Months')}</th><th class="right">${L('Saraan kasar', 'Gross')}</th>
      <th class="right">${L('KWSP', 'EPF')}</th><th class="right">${L('PERKESO', 'SOCSO')}</th><th class="right">${L('SIP', 'EIS')}</th><th class="right">PCB</th><th></th></tr></thead><tbody>
      ${list.map((o, i) => `<tr><td class="mono">${esc(o.workerId)}</td><td>${esc(o.name)}</td><td>${o.months}</td><td class="right">${money(o.gross)}</td><td class="right">${money(o.epf)}</td><td class="right">${money(o.socso)}</td><td class="right">${money(o.eis)}</td><td class="right">${money(o.pcb)}</td>
        <td><button class="btn btn-sm btn-ghost" data-ea="${i}">${icon('print', 14)}</button></td></tr>`).join('')}</tbody></table></div>`
      : `<div class="empty">${L('Tiada slip gaji dikunci untuk tahun ini.', 'No locked payslips for this year.')}</div>`;
    const stmt = (arr) => {
      const c = S.company;
      return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>EA ${y}</title><style>body{font-family:Arial,sans-serif;font-size:12px;margin:20px}
        .p{page-break-after:always;max-width:700px;margin:0 auto} .p:last-child{page-break-after:auto} table{width:100%;border-collapse:collapse;margin-top:10px} td{padding:6px;border:1px solid #ccc} .r{text-align:right} h2{margin:4px 0}</style></head><body>
        ${arr.map(o => `<div class="p">${c.logo ? `<img src="${c.logo}" style="height:50px">` : ''}<h2>${esc(c.name)}</h2><div>${esc(c.address || '')}</div>
          <h3>${L('PENYATA SARAAN TAHUNAN', 'ANNUAL REMUNERATION STATEMENT')} ${y}</h3><p style="color:#666">${L('Ringkasan untuk rujukan pengisian Borang EA (bukan Borang EA rasmi).', 'Summary for reference when filling the EA form (not the official EA form).')}</p>
          <table><tr><td>${L('Nama', 'Name')}</td><td>${esc(o.name)}</td></tr><tr><td>${L('No. IC', 'IC No.')}</td><td>${esc(o.ic || '')}</td></tr><tr><td>${L('No. Cukai', 'Tax No.')}</td><td>${esc(o.taxNo || '')}</td></tr><tr><td>${L('No. KWSP', 'EPF No.')}</td><td>${esc(o.epfNo || '')}</td></tr></table>
          <table><tr><td>${L('Jumlah saraan kasar', 'Total gross remuneration')} (${o.months} ${L('bulan', 'months')})</td><td class="r">${money(o.gross)}</td></tr>
          <tr><td>${L('Caruman KWSP pekerja', 'Employee EPF')}</td><td class="r">${money(o.epf)}</td></tr><tr><td>${L('Caruman PERKESO pekerja', 'Employee SOCSO')}</td><td class="r">${money(o.socso)}</td></tr>
          <tr><td>${L('Caruman SIP pekerja', 'Employee EIS')}</td><td class="r">${money(o.eis)}</td></tr><tr><td>${L('PCB dipotong', 'PCB deducted')}</td><td class="r">${money(o.pcb)}</td></tr>
          <tr><td>${L('Caruman KWSP majikan', 'Employer EPF')}</td><td class="r">${money(o.erEpf)}</td></tr></table></div>`).join('')}</body></html>`;
    };
    $$('[data-ea]').forEach(b => b.onclick = () => openPrint(stmt([list[Number(b.dataset.ea)]])));
    $('#eaPrint').onclick = () => list.length && openPrint(stmt(list));
  } catch (e) { $('#eaOut').innerHTML = `<div class="empty">${esc(authErr(e))}</div>`; }
}


// ================================================================ DATA DEMO
const DEMO_COLS = ['attendance', 'requests', 'claims', 'tasks', 'announcements', 'hrfiles', 'hr', 'plans', 'workers'];

async function seedDemo(btn) {
  if (S.workers.some(w => w.demo)) return toast(L('Data demo sudah ada. Padam dahulu jika mahu isi semula.', 'Demo data already exists. Delete it first to refill.'), 'warn', 5000);
  if (!await confirmBox(L('Isi data demo? Tetapan syif, cuti umum, jenis cuti dan kadar caruman CONTOH juga akan ditetapkan (sila semak sebelum guna sebenar).', 'Fill demo data? SAMPLE shift templates, holidays, leave types and contribution rates will also be set (review them before real use).'))) return;
  busy(btn, true, L('Mengisi…', 'Filling…'));
  try {
    const c = S.company, t = todayStr(), yr = t.slice(0, 4);
    // Generator rawak tetap (hasil sama setiap kali)
    let seed = 7; const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    const pick = (a) => a[Math.floor(rnd() * a.length)];
    const at = (d, hh, mm) => Timestamp.fromDate(new Date(`${d}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00`));

    // 1) Tetapan syarikat
    const shiftTemplates = [
      { id: 'sPagi', name: L('Pagi', 'Morning'), start: '08:00', end: '17:00', grace: 10, bStart: '12:30', bEnd: '13:30' },
      { id: 'sPetang', name: L('Petang', 'Evening'), start: '14:00', end: '23:00', grace: 10, bStart: '18:30', bEnd: '19:30' }
    ];
    const holidays = [...(c.holidays || []), ...fixedNationalHolidays(Number(yr))].filter((h, i, a) => a.findIndex(x => x.date === h.date) === i);
    await updateDoc(cRef(), {
      shiftTemplates: c.shiftTemplates?.length ? c.shiftTemplates : shiftTemplates,
      holidays,
      departments: [...new Set([...(c.departments || []), L('Operasi', 'Operations'), L('Dapur', 'Kitchen'), L('Pentadbiran', 'Admin')])],
      leaveTypes: c.leaveTypes?.length ? c.leaveTypes : DEFAULT_LEAVE_TYPES(),
      allowanceTemplates: c.allowanceTemplates?.length ? c.allowanceTemplates : [
        { name: L('Elaun Makan', 'Meal Allowance'), amount: 10, type: 'daily', epf: false, socso: false },
        { name: L('Elaun Tetap', 'Fixed Allowance'), amount: 150, type: 'monthly', epf: true, socso: true }
      ],
      payroll: { ...(c.payroll || {}), epfEe: 11, epfEr: 13, socsoEe: 0.5, socsoEr: 1.75, eisEe: 0.2, eisEr: 0.2, workDaysPerMonth: 26, hoursPerDay: 8, perfectBonus: 50, lateMode: 'perMin', lateAmount: 0.2, deductUnpaid: true, deductAbsent: false },
      'settings.visits': true, 'settings.autoBreak': true, 'settings.breakStart': '13:00', 'settings.breakEnd': '14:00',
      'settings.autoOT': true, 'settings.otMin': 30, 'settings.otRound': 15
    });
    const sh = (await getDoc(cRef())).data().shiftTemplates || shiftTemplates;

    // 2) Lokasi
    let loc = S.locations[0];
    if (!loc) {
      const r = await addDoc(sub('locations'), { name: L('Ibu Pejabat (Demo)', 'HQ (Demo)'), mode: 'button', radius: 150, lat: null, lng: null, qrSecret: randSecret(), createdAt: serverTimestamp(), demo: true });
      loc = { id: r.id, name: L('Ibu Pejabat (Demo)', 'HQ (Demo)') };
    }

    // 3) Pekerja
    const P = [
      ['Ahmad Faiz bin Rahman', 'Penyelia Operasi', 0, 'monthly', 3200, '1990-' + t.slice(5, 7) + '-21'],
      ['Nurul Aina binti Hassan', 'Kerani Akaun', 2, 'monthly', 2400, '1995-03-12'],
      ['Muhammad Hakim bin Ali', 'Tukang Masak', 1, 'monthly', 2600, '1992-07-04'],
      ['Siti Hajar binti Osman', 'Pembantu Dapur', 1, 'monthly', 1800, '1998-11-30'],
      ['Tan Wei Ming', 'Juruteknik', 0, 'monthly', 2900, '1988-01-15'],
      ['Kavitha a/p Raj', 'Penyambut Tetamu', 2, 'monthly', 1900, '1996-' + t.slice(5, 7) + '-08'],
      ['Amirul Hafiz bin Zainal', 'Pekerja Am (Harian)', 0, 'daily', 80, '2000-05-19'],
      ['Farah Nadia binti Yusof', 'Pembantu Kedai (Sambilan)', 0, 'hourly', 10, '2002-09-27']
    ];
    const depts = [L('Operasi', 'Operations'), L('Dapur', 'Kitchen'), L('Pentadbiran', 'Admin')];
    const seq0 = await runTransaction(db, async tx => { const s = await tx.get(cRef()); const n = s.data().seq || 0; tx.update(cRef(), { seq: n + P.length }); return n; });
    const workers = [];
    for (let i = 0; i < P.length; i++) {
      const [name, position, di, payType, salary, dob] = P[i];
      const wid = `${c.code}${String(seq0 + i + 1).padStart(3, '0')}`;
      let uid = '';
      if (i < 2) { // Dua akaun sebenar untuk cuba login pekerja (PIN 123456)
        try { const cr = await createUserWithEmailAndPassword(getSecAuth(), workerEmail(wid), '123456'); uid = cr.user.uid; await signOut(getSecAuth()).catch(() => {}); } catch {}
      }
      workers.push({
        id: wid, uid, name, position, dept: depts[di], payType, salary, dob, phone: '0123456' + String(100 + i), ic: `9${i}0101-10-${String(1000 + i * 7)}`,
        branchId: loc.id, startDate: '2025-01-06', bank: pick(['Maybank', 'CIMB', 'Bank Islam', 'RHB']), bankAcc: '1640' + String(1000000 + i * 1234),
        epfNo: String(20000000 + i * 911), socsoNo: '', taxNo: i % 2 ? '' : 'SG' + String(1000000 + i), active: true, mustChangePin: false, deviceId: null,
        defaultShift: i === 2 || i === 3 ? 'sPagi' : '', workDays: payType === 'hourly' ? [1, 3, 5, 6] : [],
        allowances: payType === 'monthly' ? [{ name: L('Elaun Makan', 'Meal Allowance'), amount: 10, type: 'daily', epf: false, socso: false }, ...(i === 0 ? [{ name: L('Elaun Penyelia', 'Supervisor Allowance'), amount: 300, type: 'monthly', epf: true, socso: true }] : [])] : [],
        deductions: i === 4 ? [{ name: L('Potongan uniform', 'Uniform deduction'), amount: 30, type: 'once' }] : [],
        leaveEntitle: {}, leaveCarry: i === 1 ? { annual: 2 } : {}, statutory: {}, demo: true
      });
    }
    const ops = [];
    workers.forEach(w => {
      const { id, ...data } = w;
      ops.push(b => b.set(doc(db, 'companies', S.cid, 'workers', id), { ...data, createdAt: serverTimestamp() }));
      if (w.uid) ops.push(b => b.set(doc(db, 'users', w.uid), { role: 'worker', cid: S.cid, workerId: id, createdAt: serverTimestamp() }));
    });
    ops.push(b => b.update(cRef(), { workerCount: increment(workers.length) }));
    const uidOf = (w) => w.uid || ('demo-' + w.id);

    // 4) Kehadiran 30 hari lepas + hari ini
    const roster = {};
    const ws = weekStart(t);
    dateRange(ws, addDays(ws, 6)).forEach((d, i) => { if (i % 2 === 0) roster[d] = { [workers[4].id]: 'sPetang' }; if (i === 2) roster[d] = { ...(roster[d] || {}), [workers[5].id]: 'off' }; });
    const leaveDays = new Set(dateRange(addDays(t, -9), addDays(t, -8)).map(d => workers[2].id + d));
    for (const d of dateRange(addDays(t, -30), t)) {
      for (const w of workers) {
        const info = resolveDay({ ...c, shiftTemplates: sh, holidays }, w, d, roster[d]?.[w.id]);
        if (info.type !== 'work' || leaveDays.has(w.id + d)) continue;
        if (rnd() < 0.05 && d !== t) continue; // tidak hadir sekali-sekala
        const [sh0, sm0] = info.shift.start.split(':').map(Number), [eh, em] = info.shift.end.split(':').map(Number);
        const late = rnd() < 0.15 ? 12 + Math.floor(rnd() * 25) : -Math.floor(rnd() * 15);
        const inMin = sh0 * 60 + sm0 + late;
        const base = { uid: uidOf(w), workerId: w.id, name: w.name, date: d, lid: loc.id, locName: loc.name, method: pick(['button', 'gps', 'qr']), lat: 3.0333, lng: 101.6167, acc: 12, dist: Math.floor(rnd() * 60), selfie: null, hasSelfie: false, deviceId: 'demo', dept: w.dept, demo: true };
        ops.push(b => b.set(doc(sub('attendance')), { ...base, type: 'in', ts: at(d, Math.floor(inMin / 60), inMin % 60) }));
        if (d === t && new Date().getHours() < eh) continue; // hari ini: masih bekerja
        if (w.payType !== 'hourly') {
          ops.push(b => b.set(doc(sub('attendance')), { ...base, type: 'break_in', ts: at(d, sh0 + 4, Math.floor(rnd() * 10)) }));
          ops.push(b => b.set(doc(sub('attendance')), { ...base, type: 'break_out', ts: at(d, sh0 + 5, Math.floor(rnd() * 10)) }));
        }
        const outMin = eh * 60 + em + Math.floor(rnd() * 40);
        ops.push(b => b.set(doc(sub('attendance')), { ...base, type: 'out', ts: at(d, Math.floor(outMin / 60) % 24, outMin % 60) }));
      }
    }
    // Lawatan tapak
    ops.push(b => b.set(doc(sub('attendance')), { uid: uidOf(workers[4]), workerId: workers[4].id, name: workers[4].name, type: 'visit', ts: at(addDays(t, -1), 11, 20), date: addDays(t, -1), lid: null, locName: L('Tapak Pelanggan - Puchong', 'Client Site - Puchong'), note: L('Servis penghawa dingin', 'Air-cond service'), method: 'gps', lat: 3.03, lng: 101.62, acc: 15, dist: null, selfie: null, hasSelfie: false, deviceId: 'demo', dept: workers[4].dept, demo: true }));

    // 5) Jadual minggu ini
    Object.entries(roster).forEach(([d, a]) => ops.push(b => b.set(doc(db, 'companies', S.cid, 'roster', d), { a }, { merge: true })));

    // 6) Permohonan
    const R = (w, data) => ops.push(b => b.set(doc(sub('requests')), { uid: uidOf(w), workerId: w.id, name: w.name, createdAt: serverTimestamp(), demo: true, ...data }));
    R(workers[2], { kind: 'leave', typeId: 'annual', typeName: leaveTypeName(c, 'annual'), from: addDays(t, -9), to: addDays(t, -8), half: '', days: 2, reason: L('Urusan keluarga', 'Family matters'), status: 'approved', adminNote: 'OK' });
    R(workers[3], { kind: 'leave', typeId: 'sick', typeName: leaveTypeName(c, 'sick'), from: addDays(t, 3), to: addDays(t, 3), half: '', days: 1, reason: L('Temujanji klinik', 'Clinic appointment'), status: 'pending' });
    R(workers[0], { kind: 'ot', date: addDays(t, -3), start: '18:00', end: '21:00', hours: 3, approvedHours: 3, otKind: 'normal', reason: L('Stok masuk', 'Stock arrival'), status: 'approved' });
    R(workers[4], { kind: 'ot', date: addDays(t, -1), start: '23:00', end: '01:00', hours: 2, otKind: 'normal', reason: L('Kerosakan mesin', 'Machine breakdown'), status: 'pending' });
    // Borang tuntutan bulanan (dokumen berasingan, ikut format Excel)
    const mo = t.slice(0, 7), dd = (n) => `${mo}-${String(n).padStart(2, '0')}`, PJ = ['DMZ Sepang', 'Logger Puchong'];
    ops.push(b => b.set(doc(db, 'companies', S.cid, 'claims', `${workers[0].id}_${mo}`), {
      uid: uidOf(workers[0]), workerId: workers[0].id, name: workers[0].name, month: mo, status: 'submitted', submittedAt: serverTimestamp(), demo: true,
      journeys: [
        { date: dd(3), route: 'Puchong - Sepang - Puchong', project: PJ[0], km: 86, toll: 7.4, parking: 0, outstation: 0, overnight: 0, remarks: L('Pasang logger', 'Install logger') },
        { date: dd(5), route: 'Puchong - Kuantan', project: PJ[0], km: 250, toll: 32.5, parking: 6, outstation: 1, overnight: 1, remarks: L('Lawatan tapak', 'Site visit') },
        { date: dd(6), route: 'Kuantan - Puchong', project: PJ[0], km: 250, toll: 32.5, parking: 0, outstation: 1, overnight: 0, remarks: '' },
        { date: dd(9), route: 'Puchong - Bandar Kinrara', project: PJ[1], km: 24, toll: 2.1, parking: 4, outstation: 0, overnight: 0, remarks: L('Semak sensor', 'Check sensor') }],
      purchases: [
        { date: dd(5), supplier: 'Hotel Seri Malaysia', sstCode: '', invoice: 'INV-88213', cat: 'LODGING', amount: 120, sst: 9.6, project: PJ[0] },
        { date: dd(5), supplier: 'Restoran Pak Su', sstCode: '', invoice: 'R-1022', cat: 'FOOD AND BEVERAGES', amount: 38.5, sst: 0, project: PJ[0] },
        { date: dd(9), supplier: 'Mr DIY', sstCode: 'W10-1808-32000123', invoice: 'MD-55190', cat: 'TOOLS', amount: 46.3, sst: 3.7, project: PJ[1] }],
      allowances: [], otherDetails: ''
    }));
    ops.push(b => b.set(doc(db, 'companies', S.cid, 'claims', `${workers[4].id}_${mo}`), {
      uid: uidOf(workers[4]), workerId: workers[4].id, name: workers[4].name, month: mo, status: 'approved', submittedAt: serverTimestamp(), approvedBy: 'Demo Admin', approvedAt: t.split('-').reverse().join('/'), demo: true,
      journeys: [{ date: dd(2), route: 'Puchong - Klang - Puchong', project: PJ[1], km: 60, toll: 4.2, parking: 3, outstation: 0, overnight: 0, remarks: '' }],
      purchases: [], allowances: [], otherDetails: ''
    }));
    if (!(S.company.projects || []).length) ops.push(b => b.update(cRef(), { projects: PJ }));
    R(workers[3], { kind: 'advance', date: addDays(t, -5), amount: 200, approvedAmount: 200, reason: L('Kecemasan', 'Emergency'), status: 'approved' });
    R(workers[5], { kind: 'fix', date: addDays(t, -1), time: '18:05', type: 'out', reason: L('Terlupa punch keluar', 'Forgot to clock out'), status: 'pending' });
    R(workers[6], { kind: 'swap', date: addDays(t, 2), withId: workers[7].id, reason: L('Urusan peribadi', 'Personal matters'), status: 'pending' });

    // Catatan "pergi mana"
    [[workers[4], t, L('Tapak pelanggan Puchong', 'Client site Puchong')], [workers[0], addDays(t, 1), L('Mesyuarat pembekal, Shah Alam', 'Supplier meeting, Shah Alam')], [workers[1], addDays(t, 2), L('Bank & LHDN', 'Bank & LHDN')]]
      .forEach(([w, d, note]) => ops.push(b => b.set(doc(db, 'companies', S.cid, 'plans', `${w.id}_${d}`), { uid: uidOf(w), workerId: w.id, name: w.name, date: d, note, at: serverTimestamp(), demo: true })));
    // OT automatik (contoh: keluar lewat semalam)
    R(workers[1], { kind: 'ot', auto: true, date: addDays(t, -1), start: '18:00', end: '19:45', hours: 1.75, otKind: 'normal', reason: L('Auto: bekerja selepas tamat syif', 'Auto: worked after shift end'), status: 'pending' });

    // 7) Tugasan, pengumuman, fail HR
    [[workers[0], L('Semak stok gudang', 'Check warehouse stock'), 'done'], [workers[2], L('Sediakan menu katering Sabtu', "Prepare Saturday's catering menu"), 'open'], [workers[4], L('Servis mesin pendingin', 'Service the chiller'), 'open']]
      .forEach(([w, title, status]) => ops.push(b => b.set(doc(sub('tasks')), { uid: uidOf(w), workerId: w.id, name: w.name, title, note: '', date: t, status, ...(status === 'done' ? { doneAt: serverTimestamp(), workerNote: L('Siap, semua cukup', 'Done, all in stock') } : {}), createdAt: serverTimestamp(), demo: true })));
    ops.push(b => b.set(doc(sub('announcements')), { title: L('Makan malam syarikat', 'Company dinner'), body: L('Makan malam akhir tahun pada Sabtu depan, jam 8 malam. Sila undi lokasi pilihan anda.', 'Year-end dinner next Saturday at 8pm. Please vote for your preferred venue.'), options: ['Restoran Nasi Kandar', 'Restoran Thai', 'BBQ di pejabat'], createdAt: serverTimestamp(), demo: true }));
    ops.push(b => b.set(doc(sub('announcements')), { title: L('Selamat datang ke sistem kehadiran baharu', 'Welcome to the new attendance system'), body: L('Mulai hari ini sila punch masuk & keluar melalui telefon. Hubungi penyelia jika ada masalah.', 'From today please clock in & out on your phone. Contact your supervisor if you have any issues.'), options: [], createdAt: serverTimestamp(), demo: true }));
    ops.push(b => b.set(doc(sub('hrfiles')), { workerId: workers[4].id, title: L('Lesen memandu (GDL)', 'Driving licence (GDL)'), expiry: addDays(t, 20), image: null, at: serverTimestamp(), demo: true }));
    ops.push(b => b.set(doc(sub('hrfiles')), { workerId: workers[3].id, title: L('Sijil tifoid', 'Typhoid certificate'), expiry: addDays(t, -3), image: null, at: serverTimestamp(), demo: true }));
    ops.push(b => b.set(doc(db, 'companies', S.cid, 'hr', workers[1].id), {
      demo: true, loans: [{ id: 'xloan1', name: L('Pinjaman motosikal', 'Motorcycle loan'), total: 1200, monthly: 200, start: t.slice(0, 7), active: true }],
      onboard: [{ id: 'o1', item: L('Serah salinan IC', 'Submit IC copy'), done: true }, { id: 'o2', item: L('Buka akaun bank', 'Open bank account'), done: true }, { id: 'o3', item: L('Latihan keselamatan', 'Safety training'), done: false }],
      reviews: [{ id: 'r1', date: addDays(t, -60), score: 4, notes: L('Teliti dan cepat belajar', 'Careful and learns quickly') }]
    }, { merge: true }));
    ops.push(b => b.set(doc(db, 'companies', S.cid, 'hr', workers[6].id), { demo: true, warnings: [{ id: 'w1', date: addDays(t, -14), level: L('Amaran lisan', 'Verbal warning'), reason: L('Lewat 3 kali seminggu', 'Late 3 times in a week') }] }, { merge: true }));

    await commitOps(ops);
    logAct('demo.seed', `${workers.length} workers`);
    modal({
      title: L('Data demo siap ✓', 'Demo data ready ✓'),
      body: `<p>${L('Semua halaman kini ada data contoh. Cuba:', 'Every page now has sample data. Try:')}</p>
        <ul class="small"><li>${L('Dashboard — kehadiran hari ini, carta 14 hari, peringatan', 'Dashboard — today, 14-day chart, reminders')}</li>
        <li>${L('Kelulusan — 5 permohonan menunggu', 'Approvals — 5 pending requests')}</li>
        <li>${L('Gaji → Jana Gaji bulan ini → Kunci → lihat slip', 'Payroll → Generate this month → Lock → view slips')}</li>
        <li>${L('Laporan, Syif & Jadual, Tugasan, Fail HR', 'Reports, Shifts & Roster, Tasks, HR Files')}</li></ul>
        <p><b>${L('Login pekerja demo', 'Demo staff login')}</b> (${location.origin}/worker):<br>
        ID <b class="mono">${workers[0].id}</b> / <b class="mono">${workers[1].id}</b> · PIN <b class="mono">123456</b></p>
        <p class="xs muted">${L('Kadar caruman demo hanyalah contoh — semak di Gaji → Tetapan Gaji sebelum guna sebenar.', 'Demo contribution rates are examples only — review them in Payroll → Settings before real use.')}</p>`
    });
  } catch (e) { console.error(e); toast(authErr(e), 'bad', 6000); }
  finally { busy(btn, false); }
}

async function clearDemo(btn) {
  if (!await confirmBox(L('Padam semua data demo (pekerja, kehadiran, permohonan, tugasan, pengumuman, fail HR demo)? Data sebenar tidak terjejas.', 'Delete all demo data (demo staff, attendance, requests, tasks, announcements, HR files)? Real data is not affected.'))) return;
  busy(btn, true, L('Memadam…', 'Deleting…'));
  try {
    const ops = [];
    let n = 0;
    for (const col of DEMO_COLS) {
      const s = await getDocs(query(sub(col), where('demo', '==', true)));
      s.docs.forEach(d => {
        ops.push(b => b.delete(d.ref));
        if (col === 'workers') { n++; const u = d.data().uid; if (u) ops.push(b => b.delete(doc(db, 'users', u))); }
      });
    }
    const ls = await getDocs(query(sub('locations'), where('demo', '==', true)));
    ls.docs.forEach(d => ops.push(b => b.delete(d.ref)));
    if (n) ops.push(b => b.update(cRef(), { workerCount: increment(-n) }));
    await commitOps(ops);
    logAct('demo.clear', `${ops.length} docs`);
    toast(L('Data demo dipadam.', 'Demo data deleted.'));
  } catch (e) { toast(authErr(e), 'bad'); }
  finally { busy(btn, false); }
}


// ================================================================ TUNTUTAN (borang bulanan, dokumen berasingan)
async function viewClaims() {
  S.clMonth = S.clMonth || todayStr().slice(0, 7);
  $('#view').innerHTML = `
  <div class="card no-print"><div class="row between">
    <div class="row"><label class="lbl" style="margin:0">${L('Bulan', 'Month')}</label><input type="month" class="input" id="clM" value="${S.clMonth}" style="width:auto"></div>
    <div class="row"><select class="input" id="clF" style="width:auto">
      <option value="">${L('Semua status', 'All statuses')}</option><option value="submitted">${L('Menunggu semakan', 'Awaiting check')}</option><option value="checked">${L('Disemak, menunggu kelulusan', 'Checked, awaiting approval')}</option>
      <option value="approved">${L('Diluluskan', 'Approved')}</option><option value="paid">${L('Dibayar', 'Paid')}</option><option value="rejected">${L('Ditolak', 'Rejected')}</option><option value="draft">${L('Draf', 'Draft')}</option></select>
      <button class="btn btn-sm btn-ghost" id="clX">${icon('dl', 16)} ${L('Ringkasan Excel', 'Summary Excel')}</button></div>
  </div></div>
  <div id="clOut" style="margin-top:12px"><div class="loader" style="min-height:120px"><span class="spin"></span></div></div>`;
  $('#clM').onchange = (e) => { S.clMonth = e.target.value; viewClaims(); };
  let list = [];
  try {
    const s = await getDocs(query(sub('claims'), where('month', '==', S.clMonth)));
    list = s.docs.map(d => ({ id: d.id, ...d.data() }));
  } catch (e) { $('#clOut').innerHTML = `<div class="card"><div class="empty">${esc(authErr(e))}</div></div>`; return; }
  const order = isSupervisor() ? { submitted: 0, checked: 1, approved: 2, rejected: 3, paid: 4, draft: 5 } : { checked: 0, submitted: 1, approved: 2, rejected: 3, paid: 4, draft: 5 };
  const draw = () => {
    const f = $('#clF').value;
    const rows = list.filter(x => !f || x.status === f).sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9) || (a.workerId || '').localeCompare(b.workerId || ''));
    const tot = (st) => list.filter(x => st.includes(x.status)).reduce((a, x) => a + computeClaim(x, S.company).reimbursement, 0);
    $('#clOut').innerHTML = `
      <div class="stats">
        <div class="stat warn"><div class="n" style="font-size:1.15rem">${money(tot(['submitted']))}</div><div class="t">${L('Menunggu semakan penyelia', 'Awaiting supervisor check')}</div></div>
        <div class="stat warn"><div class="n" style="font-size:1.15rem">${money(tot(['checked']))}</div><div class="t">${L('Menunggu kelulusan finance/boss', 'Awaiting finance/boss approval')}</div></div>
        <div class="stat info"><div class="n" style="font-size:1.15rem">${money(tot(['approved']))}</div><div class="t">${L('Lulus, belum dibayar', 'Approved, unpaid')}</div></div>
        <div class="stat ok"><div class="n" style="font-size:1.15rem">${money(tot(['paid']))}</div><div class="t">${L('Dibayar', 'Paid')}</div></div>
      </div>
      <div class="card">${rows.length ? `<div class="table-wrap"><table><thead><tr><th>${L('Pekerja', 'Staff')}</th><th class="right">Claim</th><th class="right">Allowance</th><th class="right">Reimbursement</th><th>${L('Status', 'Status')}</th><th></th></tr></thead><tbody>
        ${rows.map(x => { const X = computeClaim(x, S.company); return `<tr><td><b>${esc(x.name)}</b><div class="xs muted mono">${esc(x.workerId)}</div></td>
          <td class="right">${money(X.claimTotal)}</td><td class="right">${money(X.allowanceTotal)}</td><td class="right bold">${money(X.reimbursement)}</td>
          <td>${claimBadge(x.status)}${x.paidRef ? `<div class="xs muted">${esc(x.paidRef)}</div>` : ''}</td>
          <td class="right"><button class="btn btn-sm btn-soft" data-cl="${esc(x.id)}">${L('Buka', 'Open')}</button></td></tr>`; }).join('')}</tbody></table></div>`
        : `<div class="empty">${L('Tiada tuntutan untuk bulan ini.', 'No claims for this month.')}</div>`}</div>`;
    $$('[data-cl]').forEach(b => b.onclick = () => openClaimAdmin(list.find(x => x.id === b.dataset.cl), () => viewClaims()));
  };
  $('#clF').onchange = draw;
  $('#clX').onclick = (e) => {
    if (!list.length) return toast(L('Tiada tuntutan untuk bulan ini.', 'No claims for this month.'), 'warn');
    busy((e.__b = e.currentTarget), true);
    claimSummaryExcel(S.company, list, S.clMonth).catch(() => toast(L('Gagal muat modul Excel. Semak internet.', 'Could not load the Excel module. Check your connection.'), 'warn')).finally(() => busy(e.__b || e.currentTarget, false));
  };
  draw();
}

async function claimFiles(cl) {
  const ids = (cl.purchases || []).map(p => p.fileId).filter(Boolean), out = {};
  await Promise.all(ids.map(id => getDoc(doc(db, 'companies', S.cid, 'claimFiles', id)).then(s => { if (s.exists()) out[id] = s.data().img; }).catch(() => {})));
  return out;
}

function openClaimAdmin(cl, after) {
  const X = computeClaim(cl, S.company);
  const ref = doc(db, 'companies', S.cid, 'claims', cl.id);
  const m = modal({
    title: `${esc(cl.name)} · ${esc(cl.month)}`, wide: true,
    body: `
      <div class="row between" style="margin-bottom:.6rem">${claimBadge(cl.status)}<span class="xs muted">${cl.submittedAt ? L('Dihantar', 'Submitted') + ' ' + fmtDateTime(cl.submittedAt) : ''}</span></div>
      ${claimTimeline(cl)}
      <div class="stats">
        <div class="stat"><div class="n" style="font-size:1.1rem">${money(X.claimTotal)}</div><div class="t">Total (Claim)</div></div>
        <div class="stat info"><div class="n" style="font-size:1.1rem">${money(X.allowanceTotal)}</div><div class="t">Total (Allowance)</div></div>
        <div class="stat ok"><div class="n" style="font-size:1.1rem">${money(X.reimbursement)}</div><div class="t">Claim Reimbursement</div></div>
      </div>
      <div class="table-wrap"><table><thead><tr><th>PROJECT</th><th class="right">MILEAGE</th><th class="right">TOLL</th><th class="right">TRAVEL</th><th class="right">OUTST/OVERN</th><th class="right">LODGING</th><th class="right">PARKING</th><th class="right">F&amp;B</th><th class="right">TOOLS</th><th class="right">STAT.</th><th class="right">MED.</th><th class="right">OTHERS</th><th class="right">TOTAL</th></tr></thead><tbody>
        ${X.rows.map(r => `<tr><td>${esc(r.project)}</td>${['mileage', 'toll', 'travel', 'outOver', 'lodging', 'parking', 'fnb', 'tools', 'stationery', 'medical', 'others', 'total'].map(k => `<td class="right">${r[k].toFixed(2)}</td>`).join('')}</tr>`).join('')}
        <tr><td>MILEAGE ALLOWANCE OFFSET</td><td class="right">${X.offset ? (-X.offset).toFixed(2) : '0.00'}</td><td colspan="11"></td></tr></tbody></table></div>
      <div class="grid2" style="margin-top:.6rem"><div>
        <div class="set-row"><span>Total Expenses</span><b>${money(X.totalExpenses)}</b></div>
</div><div>
        <div class="set-row"><span>Total (Allowance)</span><b>${money(X.allowanceTotal)}</b></div>
        <div class="set-row"><span>Total (Claim)</span><b>${money(X.claimTotal)}</b></div>
        <div class="set-row"><span><b>Claim Reimbursement</b></span><b style="color:var(--gold)">${money(X.reimbursement)}</b></div></div></div>
      ${cl.adminNote ? `<p class="small">💬 ${esc(cl.adminNote)}</p>` : ''}
      <div class="row" style="margin-top:.6rem">
        <button class="btn btn-ghost" id="cDoc">${icon('print', 16)} ${L('Dokumen penuh / PDF', 'Full document / PDF')}</button>
        <button class="btn btn-ghost" id="cXl">${icon('dl', 16)} Excel</button>
      </div>`,
    actions: [
      ...(isSupervisor() && cl.status === 'submitted' ? [
        { label: L('Tolak', 'Reject'), cls: 'btn-danger', autoClose: false, onClick: () => { decideClaim(false); return false; } },
        { label: L('Semak & hantar ke finance', 'Check & send to finance'), cls: 'btn-ok', autoClose: false, onClick: () => { decideClaim('check'); return false; } }] : []),
      ...(!isSupervisor() && cl.status === 'submitted' ? [
        { label: L('Tolak', 'Reject'), cls: 'btn-danger', autoClose: false, onClick: () => { decideClaim(false); return false; } },
        { label: L('Semak', 'Check'), cls: 'btn-ghost', autoClose: false, onClick: () => { decideClaim('check'); return false; } },
        { label: L('Lulus terus', 'Approve directly'), cls: 'btn-ok', autoClose: false, onClick: () => { decideClaim(true); return false; } }] : []),
      ...(!isSupervisor() && cl.status === 'checked' ? [
        { label: L('Tolak', 'Reject'), cls: 'btn-danger', autoClose: false, onClick: () => { decideClaim(false); return false; } },
        { label: L('Lulus', 'Approve'), cls: 'btn-ok', autoClose: false, onClick: () => { decideClaim(true); return false; } }] : []),
      ...(!isSupervisor() && cl.status === 'approved' ? [
        { label: L('Tolak / minta edit', 'Reject / request edit'), cls: 'btn-danger', autoClose: false, onClick: () => { decideClaim(false); return false; } },
        { label: L('Tanda sudah dibayar', 'Mark as paid'), cls: 'btn-primary', autoClose: false, onClick: () => { markPaid(); return false; } }] : []),
      ...(!isSupervisor() && cl.status === 'paid' ? [{ label: L('Batal status dibayar', 'Undo paid'), cls: 'btn-ghost', autoClose: false, onClick: () => { undoPaid(); return false; } }] : []),
      { label: L('Tutup', 'Close') }
    ]
  });
  $('#cDoc', m.el).onclick = async () => { const f = await claimFiles(cl); openPrint(claimDocHtml(S.company, cl, f), false) || toast(L('Benarkan pop-up.', 'Allow pop-ups.'), 'warn'); };
  $('#cXl', m.el).onclick = (e) => { busy((e.__b = e.currentTarget), true); claimExcel(S.company, cl).catch(() => toast(L('Gagal muat modul Excel. Semak internet.', 'Could not load the Excel module. Check your connection.'), 'warn')).finally(() => busy(e.__b || e.currentTarget, false)); };
  const decideClaim = (ok) => ok === 'check' ? modal({
    title: L('Semak tuntutan', 'Check claim'),
    body: `<p class="small">${esc(cl.name)} · ${esc(cl.month)} · <b>${money(X.reimbursement)}</b></p>
      <p class="xs muted">${L('Selepas disemak, tuntutan dihantar kepada finance/boss untuk kelulusan.', 'After checking, the claim goes to finance/boss for approval.')}</p>
      <div class="field"><label class="lbl">${L('Disemak oleh (nama)', 'Checked by (name)')}</label><input class="input" id="dBy" value="${esc(S.user.displayName || S.user.email || '')}"></div>
      <div class="field"><label class="lbl">${L('Catatan (pilihan)', 'Note (optional)')}</label><textarea class="input" id="dN" maxlength="300" style="min-height:60px"></textarea></div>`,
    actions: [{ label: L('Batal', 'Cancel') }, {
      label: L('Hantar ke finance', 'Send to finance'), cls: 'btn-ok', onClick: async ({ el }) => {
        try {
          await updateDoc(ref, { status: 'checked', checkedBy: $('#dBy', el).value.trim() || S.user.email || '', checkedAt: todayStr().split('-').reverse().join('/'), adminNote: $('#dN', el).value.trim(), decidedAt: serverTimestamp() });
          logAct('claim.check', cl.id); toast(L('Dihantar ke finance.', 'Sent to finance.')); m.close(); after && after();
        } catch (e) { toast(authErr(e), 'bad'); return false; }
      }
    }]
  }) : modal({
    title: ok ? L('Luluskan tuntutan', 'Approve claim') : L('Tolak tuntutan', 'Reject claim'),
    body: `<p class="small">${esc(cl.name)} · ${esc(cl.month)} · <b>${money(X.reimbursement)}</b></p>
      ${ok ? `<div class="field"><label class="lbl">${L('Diluluskan oleh (nama)', 'Approved by (name)')}</label><input class="input" id="dBy" value="${esc(S.user.displayName || S.user.email || '')}"></div>` : ''}
      <div class="field">${!ok ? `<p class="xs muted">${L('Pekerja boleh edit borang ini dan hantar semula.', 'The staff member can edit this form and resubmit.')}</p>` : ''}<label class="lbl">${ok ? L('Catatan (pilihan)', 'Note (optional)') : L('Sebab ditolak (wajib)', 'Reason for rejection (required)')}</label><textarea class="input" id="dN" maxlength="300" style="min-height:60px"></textarea></div>`,
    actions: [{ label: L('Batal', 'Cancel') }, {
      label: ok ? L('Lulus', 'Approve') : L('Tolak', 'Reject'), cls: ok ? 'btn-ok' : 'btn-danger', onClick: async ({ el }) => {
        const note = $('#dN', el).value.trim();
        if (!ok && !note) { toast(L('Sila nyatakan sebab ditolak.', 'Please give a reason.'), 'warn'); return false; }
        try {
          await updateDoc(ref, ok
            ? { status: 'approved', approvedBy: $('#dBy', el).value.trim() || S.user.email || '', approvedAt: todayStr().split('-').reverse().join('/'), decidedAt: serverTimestamp(), adminNote: note }
            : { status: 'rejected', adminNote: note, decidedAt: serverTimestamp(), approvedBy: '', approvedAt: '', checkedBy: '', checkedAt: '' });
          logAct(ok ? 'claim.approve' : 'claim.reject', cl.id);
          toast(ok ? L('Diluluskan.', 'Approved.') : L('Ditolak.', 'Rejected.'));
          m.close(); after && after();
        } catch (e) { toast(authErr(e), 'bad'); return false; }
      }
    }]
  });
  const undoPaid = async () => {
    if (!(await confirmBox(L('Batalkan status dibayar? Tuntutan akan kembali ke "Diluluskan".', 'Undo paid? The claim goes back to "Approved".')))) return;
    try { await updateDoc(ref, { status: 'approved', paidRef: '', paidAt: null }); logAct('claim.unpaid', cl.id); toast(L('Status dibayar dibatalkan.', 'Paid status undone.')); m.close(); after && after(); }
    catch (e) { toast(authErr(e), 'bad'); }
  };
  const markPaid = () => modal({
    title: L('Tanda sudah dibayar', 'Mark as paid'),
    body: `<div class="field"><label class="lbl">${L('Rujukan bayaran (cth: no. transaksi bank, tarikh)', 'Payment reference (e.g. bank transaction no., date)')}</label><input class="input" id="pRef" value="${todayStr().split('-').reverse().join('/')}"></div>`,
    actions: [{ label: L('Batal', 'Cancel') }, {
      label: L('Simpan', 'Save'), cls: 'btn-primary', onClick: async ({ el }) => {
        try { await updateDoc(ref, { status: 'paid', paidRef: $('#pRef', el).value.trim(), paidAt: serverTimestamp() }); logAct('claim.paid', cl.id); m.close(); after && after(); }
        catch (e) { toast(authErr(e), 'bad'); return false; }
      }
    }]
  });
}


// ---------------------------------------------------------------- JADUAL AUTO (syif bergilir)
function autoRoster(from, preIds, preWeeks = 4) {
  const tpls = S.company.shiftTemplates || [];
  const workers = S.workers.filter(w => w.active !== false);
  const depts = [...new Set(workers.map(w => w.dept).filter(Boolean))];
  const st = S.company.settings || {};
  const DOW = [1, 2, 3, 4, 5, 6, 0];
  const m = modal({
    title: L('Jadual Auto', 'Auto Roster'), wide: true,
    body: `
      <p class="small muted">${L('Pilih pekerja, susunan syif dan hari rehat. Sistem isi jadual untuk beberapa minggu sekali gus.', 'Pick staff, shift order and rest days. The system fills the roster for several weeks at once.')}</p>
      <div class="sec-title">1. ${L('Pekerja', 'Staff')}</div>
      <div class="row" style="margin-bottom:.4rem"><button type="button" class="btn btn-sm btn-ghost" id="arAll">${L('Pilih semua', 'Select all')}</button><button type="button" class="btn btn-sm btn-ghost" id="arNone">${L('Kosongkan', 'None')}</button>
        ${depts.map(d => `<button type="button" class="btn btn-sm btn-soft" data-ardept="${esc(d)}">${esc(d)}</button>`).join('')}</div>
      <div class="chips" style="max-height:170px;overflow:auto">${workers.map(w => `<label class="check" style="min-width:210px"><input type="checkbox" data-arw="${esc(w.id)}" ${preIds.includes(w.id) ? 'checked' : ''}>${esc(w.name)} <span class="xs muted mono">${esc(w.id)}</span></label>`).join('')}</div>

      <div class="sec-title">2. ${L('Susunan syif', 'Shift order')}</div>
      <p class="xs muted">${L('Satu syif = syif tetap. Dua atau lebih = bergilir mengikut minggu (cth: Pagi → Petang → Malam).', 'One shift = fixed. Two or more = rotate weekly (e.g. Morning → Evening → Night).')}</p>
      <div id="arSeq" class="stack"></div>
      <button type="button" class="btn btn-sm btn-plus" id="arAdd">${icon('plus', 16)} ${L('Tambah syif dalam giliran', 'Add shift to rotation')}</button>
      <label class="check" style="margin-top:.5rem"><input type="checkbox" id="arStag" checked>${L('Agihkan sama rata (pekerja bermula pada syif berbeza supaya setiap syif ada orang)', 'Spread evenly (staff start on different shifts so every shift is covered)')}</label>

      <div class="sec-title">3. ${L('Hari rehat', 'Rest days')}</div>
      <select class="input" id="arRestMode" style="max-width:360px">
        <option value="own">${L('Ikut hari kerja setiap pekerja', "Follow each staff's work days")}</option>
        <option value="fixed">${L('Tetapkan hari rehat yang sama untuk semua', 'Same rest days for everyone')}</option>
        <option value="rot">${L('Hari rehat bergilir (berbeza untuk setiap pekerja)', 'Rotating rest day (different for each staff)')}</option>
      </select>
      <div class="row hide" id="arRestDays" style="margin-top:.4rem">${DOW.map(d => `<label class="check"><input type="checkbox" data-arr="${d}" ${!(st.workDays || [1, 2, 3, 4, 5]).includes(d) ? 'checked' : ''}>${dayName(d)}</label>`).join('')}</div>
      <div class="hide" id="arRotBox" style="margin-top:.4rem"><label class="lbl">${L('Bilangan hari rehat seminggu', 'Rest days per week')}</label><input class="input" type="number" min="0" max="3" id="arRotN" value="1" style="max-width:100px"></div>

      <div class="sec-title">4. ${L('Tempoh', 'Period')}</div>
      <div class="grid2">
        <div class="field"><label class="lbl">${L('Mula minggu', 'Starting week')}</label><input class="input" type="date" id="arFrom" value="${from}"></div>
        <div class="field"><label class="lbl">${L('Berapa minggu', 'How many weeks')}</label><input class="input" type="number" min="1" max="12" id="arWeeks" value="${preWeeks}"></div>
      </div>
      <label class="check"><input type="checkbox" id="arHol" checked>${L('Cuti umum ikut biasa (tidak diisi)', 'Leave public holidays as default (not filled)')}</label>
      <div class="card" style="margin-top:.6rem;background:var(--gold2);border-color:var(--gold)" id="arPrev"></div>`,
    actions: [{ label: L('Batal', 'Cancel') }, { label: L('Jana Jadual', 'Generate Roster'), cls: 'btn-primary', autoClose: false, onClick: () => { run(); return false; } }]
  });
  const el = m.el;
  const seqRow = (id = '') => `<div class="row" data-seq><select class="input grow" style="max-width:320px">${tpls.map(t => `<option value="${esc(t.id)}" ${t.id === id ? 'selected' : ''}>${esc(t.name)} ${esc(t.start)}–${esc(t.end)}</option>`).join('')}
    <option value="__normal" ${id === '__normal' ? 'selected' : ''}>${L('Waktu biasa syarikat', 'Company normal hours')} ${esc(st.workStart || '09:00')}–${esc(st.workEnd || '18:00')}</option></select><button type="button" class="icon-btn" data-sdel>✕</button></div>`;
  const seqBox = $('#arSeq', el);
  seqBox.innerHTML = seqRow(tpls[0]?.id || '__normal');
  $('#arAdd', el).onclick = () => { seqBox.insertAdjacentHTML('beforeend', seqRow(tpls[$$('[data-seq]', seqBox).length]?.id || '')); prev(); };
  seqBox.onclick = (e) => { if (e.target.closest('[data-sdel]') && $$('[data-seq]', seqBox).length > 1) { e.target.closest('[data-seq]').remove(); prev(); } };
  const ids = () => $$('[data-arw]', el).filter(x => x.checked).map(x => x.dataset.arw);
  $('#arAll', el).onclick = () => { $$('[data-arw]', el).forEach(x => x.checked = true); prev(); };
  $('#arNone', el).onclick = () => { $$('[data-arw]', el).forEach(x => x.checked = false); prev(); };
  $$('[data-ardept]', el).forEach(b => b.onclick = () => { $$('[data-arw]', el).forEach(x => { x.checked = S.workers.find(w => w.id === x.dataset.arw)?.dept === b.dataset.ardept; }); prev(); });
  $('#arRestMode', el).onchange = (e) => { $('#arRestDays', el).classList.toggle('hide', e.target.value !== 'fixed'); $('#arRotBox', el).classList.toggle('hide', e.target.value !== 'rot'); prev(); };
  el.addEventListener('change', () => prev());

  // Bina pelan: { date: { wid: value } }
  const build = () => {
    const seq = $$('[data-seq] select', seqBox).map(x => x.value);
    const sel = ids(), weeks = Math.min(12, Math.max(1, Number($('#arWeeks', el).value || 1)));
    const start = weekStart($('#arFrom', el).value || from);
    const mode = $('#arRestMode', el).value, stag = $('#arStag', el).checked, skipHol = $('#arHol', el).checked;
    const fixedRest = $$('[data-arr]', el).filter(x => x.checked).map(x => Number(x.dataset.arr));
    const rotN = Math.min(3, Math.max(0, Number($('#arRotN', el).value || 0)));
    const hol = holidayMap(S.company), plan = {};
    sel.forEach((wid, i) => {
      const w = S.workers.find(x => x.id === wid);
      const own = Array.isArray(w?.workDays) && w.workDays.length ? w.workDays : (st.workDays || [1, 2, 3, 4, 5]);
      for (let k = 0; k < weeks; k++) {
        const sh = seq[(k + (stag ? i : 0)) % seq.length];
        const rotRest = Array.from({ length: rotN }, (_, j) => DOW[(i * rotN + j) % 7]); // hari rehat tetap, berbeza setiap pekerja
        for (let dI = 0; dI < 7; dI++) {
          const d = addDays(start, k * 7 + dI), dow = new Date(d + 'T00:00:00').getDay();
          const rest = mode === 'own' ? !own.includes(dow) : mode === 'fixed' ? fixedRest.includes(dow) : rotRest.includes(dow);
          let v;
          if (skipHol && hol[d]) v = '';
          else if (rest) v = 'off';
          else v = sh === '__normal' ? '' : sh;
          (plan[d] = plan[d] || {})[wid] = v;
        }
      }
    });
    return { plan, start, weeks, sel, seq };
  };
  const prev = () => {
    const { plan, start, weeks, sel, seq } = build();
    const name = (v) => v === 'off' ? L('Rehat', 'Rest') : v === '' ? '↺' : (tpls.find(t => t.id === v)?.name || v);
    const wk1 = dateRange(start, addDays(start, 6));
    $('#arPrev', el).innerHTML = sel.length ? `<b>${L('Pratonton minggu pertama', 'First week preview')}</b> · ${sel.length} ${L('pekerja', 'staff')} · ${weeks} ${L('minggu', 'weeks')}${seq.length > 1 ? ' · ' + L('bergilir', 'rotating') : ''}
      <div class="table-wrap" style="margin-top:.4rem"><table><thead><tr><th></th>${wk1.map(d => `<th class="center">${dayName(new Date(d + 'T00:00:00').getDay())}</th>`).join('')}</tr></thead>
      <tbody>${sel.slice(0, 6).map(wid => `<tr><td class="small">${esc(S.workers.find(w => w.id === wid)?.name || wid)}</td>${wk1.map(d => `<td class="center small">${esc(name(plan[d]?.[wid] ?? ''))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      ${sel.length > 6 ? `<div class="xs muted">+${sel.length - 6} ${L('lagi', 'more')}</div>` : ''}` : `<span class="small">${L('Pilih sekurang-kurangnya seorang pekerja.', 'Select at least one staff member.')}</span>`;
  };
  prev();
  const run = async () => {
    const { plan, sel, weeks } = build();
    if (!sel.length) return toast(L('Pilih pekerja dahulu.', 'Select staff first.'), 'warn');
    if (!await confirmBox(L(`Isi jadual ${weeks} minggu untuk ${sel.length} pekerja? Jadual sedia ada pekerja ini akan ditulis ganti.`, `Fill ${weeks} weeks for ${sel.length} staff? Their existing roster entries will be overwritten.`))) return;
    try {
      const b = writeBatch(db);
      Object.entries(plan).forEach(([d, a]) => {
        const upd = {}; Object.entries(a).forEach(([wid, v]) => { upd[wid] = v || deleteField(); });
        b.set(doc(db, 'companies', S.cid, 'roster', d), { a: upd }, { merge: true });
      });
      await b.commit();
      logAct('roster.auto', `${sel.length} staff × ${weeks} weeks`);
      toast(L('Jadual dijana.', 'Roster generated.'));
      m.close(); drawWeek();
    } catch (e) { toast(authErr(e), 'bad'); }
  };
}


// ================================================================ IMPORT PEKERJA DARI EXCEL
const IMP_COLS = [
  ['name', 'Nama *'], ['ic', 'No. IC / Pasport'], ['phone', 'No. Telefon'], ['email', 'E-mel'], ['dob', 'Tarikh Lahir (YYYY-MM-DD)'],
  ['position', 'Jawatan'], ['dept', 'Jabatan'], ['startDate', 'Tarikh Mula Kerja (YYYY-MM-DD)'],
  ['payType', 'Jenis Gaji (Bulanan / Harian / Jam)'], ['salary', 'Gaji / Kadar (RM)'],
  ['nationality', 'Status (Warganegara / PR / Asing)'],
  ['bank', 'Bank'], ['bankAcc', 'No. Akaun Bank'], ['epfNo', 'No. KWSP'], ['socsoNo', 'No. PERKESO'], ['taxNo', 'No. Cukai'],
  ['a1n', 'Elaun 1 — Nama'], ['a1v', 'Elaun 1 — RM sebulan'], ['a2n', 'Elaun 2 — Nama'], ['a2v', 'Elaun 2 — RM sebulan']
];
function impTemplate() {
  if (!window.XLSX) return toast(L('Modul Excel belum dimuatkan.', 'Excel module not loaded.'), 'warn');
  const head = IMP_COLS.map(c => c[1]);
  const ex = ['Ahmad bin Ali', '900101-10-1234', '0123456789', 'ahmad@email.com', '1990-01-01', 'Juruteknik', (S.company.departments || [])[0] || 'Operasi', '2026-01-02', 'Bulanan', 2500, 'Warganegara', 'Maybank', '1640123456', '12345678', '', '', 'Elaun Rumah', 150, 'Transport', 200];
  const ws = XLSX.utils.aoa_to_sheet([head, ex]);
  ws['!cols'] = head.map(h => ({ wch: Math.max(14, h.length + 2) }));
  const info = XLSX.utils.aoa_to_sheet([
    ['Cara isi'], ['1. Satu baris = seorang pekerja. Padam baris contoh sebelum import.'], ['2. Hanya "Nama" wajib. Lajur lain boleh dikosongkan & diisi kemudian.'],
    ['3. Tarikh dalam format YYYY-MM-DD (cth: 2026-01-02).'], ['4. Jenis Gaji: Bulanan, Harian atau Jam.'], ['5. Status: Warganegara, PR atau Asing (untuk kiraan KWSP/PERKESO/SIP).'],
    ['6. ID pekerja & PIN dijana automatik. Selepas import, muat turun senarai ID & PIN untuk diberi kepada pekerja.'],
    ['Jabatan sedia ada: ' + ((S.company.departments || []).join(', ') || '-')]
  ]);
  info['!cols'] = [{ wch: 100 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Pekerja'); XLSX.utils.book_append_sheet(wb, info, 'Panduan');
  XLSX.writeFile(wb, `Templat_Pekerja_${S.company.code}.xlsx`);
}
const impDate = (v) => {
  if (v == null || v === '') return '';
  if (v instanceof Date && !isNaN(v)) return new Date(v.getTime() - v.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const t = String(v).trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/); if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = t.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/); if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
};
function impRow(r) {
  const g = (k) => { const v = r[k]; return v == null ? '' : (typeof v === 'string' ? v.trim() : v); };
  const err = [];
  const name = String(g('name') || '');
  if (!name) err.push(L('Nama kosong', 'Name empty'));
  const pt = String(g('payType') || 'Bulanan').toLowerCase();
  const payType = /hari|daily/.test(pt) ? 'daily' : /jam|hour/.test(pt) ? 'hourly' : 'monthly';
  const nat = String(g('nationality') || 'Warganegara').toLowerCase();
  const nationality = /asing|foreign/.test(nat) ? 'foreign' : /pr|tetap|permanent/.test(nat) ? 'pr' : 'citizen';
  const dob = impDate(g('dob')), startDate = impDate(g('startDate'));
  if (dob === null) err.push(L('Tarikh lahir tidak sah', 'Invalid date of birth'));
  if (startDate === null) err.push(L('Tarikh mula tidak sah', 'Invalid start date'));
  const salary = Number(String(g('salary') || 0).toString().replace(/[^\d.]/g, '')) || 0;
  const allowances = [['a1n', 'a1v'], ['a2n', 'a2v']].map(([n, v]) => ({ name: String(g(n) || ''), amount: Number(g(v) || 0) })).filter(a => a.name && a.amount > 0).map(a => ({ ...a, type: 'monthly' }));
  return {
    err, data: {
      name, ic: String(g('ic') || ''), phone: String(g('phone') || ''), email: String(g('email') || ''), dob: dob || '',
      position: String(g('position') || ''), dept: String(g('dept') || ''), branchId: null, startDate: startDate || '',
      payType, salary, nationality, bank: String(g('bank') || ''), bankAcc: String(g('bankAcc') || ''), epfNo: String(g('epfNo') || ''),
      socsoNo: String(g('socsoNo') || ''), taxNo: String(g('taxNo') || ''), allowances, deductions: [], defaultShift: '', workDays: [],
      leaveEntitle: {}, leaveCarry: {}, statutory: {}
    }
  };
}
function importWorkers() {
  let rows = [];
  const m = modal({
    title: L('Import Pekerja dari Excel', 'Import Staff from Excel'), wide: true,
    body: `
      <ol class="small" style="padding-left:1.2rem;line-height:1.7">
        <li>${L('Muat turun templat & isi satu baris seorang pekerja.', 'Download the template & fill one row per staff member.')} <button type="button" class="btn btn-sm btn-soft" id="impTpl">${icon('dl', 16)} ${L('Templat Excel', 'Excel template')}</button></li>
        <li>${L('Pilih fail yang sudah diisi. Semak pratonton.', 'Choose the filled file. Check the preview.')}</li>
        <li>${L('Tekan Import. ID & PIN dijana automatik — muat turun senarai untuk diberi kepada pekerja.', 'Press Import. IDs & PINs are generated — download the list to give to staff.')}</li>
      </ol>
      <input type="file" class="input" id="impFile" accept=".xlsx,.xls,.csv">
      <div id="impPrev" style="margin-top:.8rem"></div>`,
    actions: [{ label: L('Tutup', 'Close') }, { label: L('Import', 'Import'), cls: 'btn-primary', autoClose: false, onClick: () => { run(); return false; } }]
  });
  const el = m.el;
  $('#impTpl', el).onclick = impTemplate;
  $('#impFile', el).onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (!window.XLSX) return toast(L('Modul Excel belum dimuatkan.', 'Excel module not loaded.'), 'warn');
    try {
      const wb = XLSX.read(await f.arrayBuffer(), { cellDates: true });
      const sh = wb.Sheets[wb.SheetNames[0]];
      const aoa = XLSX.utils.sheet_to_json(sh, { header: 1, defval: '', raw: true });
      const head = (aoa[0] || []).map(h => String(h).trim().toLowerCase());
      const idx = IMP_COLS.map(([k, label]) => [k, head.indexOf(label.toLowerCase())]);
      if (idx.find(([k]) => k === 'name')[1] < 0) { $('#impPrev', el).innerHTML = `<div class="empty small">${L('Lajur "Nama *" tidak dijumpai. Guna templat yang disediakan.', 'Column "Nama *" not found. Use the provided template.')}</div>`; return; }
      rows = aoa.slice(1).filter(r => r.some(v => String(v).trim() !== '')).map(r => impRow(Object.fromEntries(idx.filter(([, i]) => i >= 0).map(([k, i]) => [k, r[i]]))));
      const bad = rows.filter(r => r.err.length).length;
      $('#impPrev', el).innerHTML = `<p class="small"><b>${rows.length}</b> ${L('pekerja dijumpai', 'staff found')}${bad ? ` · <span style="color:var(--bad)">${bad} ${L('ada ralat (tidak diimport)', 'with errors (skipped)')}</span>` : ''}</p>
        <div class="table-wrap" style="max-height:320px;overflow:auto"><table><thead><tr><th>#</th><th>${L('Nama', 'Name')}</th><th>${L('Jawatan', 'Position')}</th><th>${L('Gaji', 'Pay')}</th><th>${L('Status', 'Status')}</th><th></th></tr></thead><tbody>
        ${rows.map((r, i) => `<tr><td>${i + 1}</td><td><b>${esc(r.data.name || '-')}</b><div class="xs muted">${esc(r.data.ic)}</div></td><td class="small">${esc(r.data.position)}</td>
          <td class="small">${money(r.data.salary)} · ${esc(PAY_TYPES().find(p => p[0] === r.data.payType)[1])}</td><td class="small">${esc({ citizen: L('Warganegara', 'Citizen'), pr: 'PR', foreign: L('Asing', 'Foreign') }[r.data.nationality])}</td>
          <td class="small">${r.err.length ? `<span style="color:var(--bad)">${esc(r.err.join(', '))}</span>` : '✓'}</td></tr>`).join('')}</tbody></table></div>`;
    } catch (err) { console.error(err); $('#impPrev', el).innerHTML = `<div class="empty small">${L('Fail tidak dapat dibaca.', 'Could not read the file.')}</div>`; }
  };
  const run = async () => {
    const ok = rows.filter(r => !r.err.length);
    if (!ok.length) return toast(L('Pilih fail dengan sekurang-kurangnya seorang pekerja.', 'Choose a file with at least one staff member.'), 'warn');
    if (!await confirmBox(L(`Import ${ok.length} pekerja? Akaun log masuk akan dibuka untuk setiap pekerja.`, `Import ${ok.length} staff? A login account will be created for each.`))) return;
    const prev = $('#impPrev', el);
    const out = [];
    try {
      const seq0 = await runTransaction(db, async tx => { const s = await tx.get(cRef()); const n = s.data().seq || 0; tx.update(cRef(), { seq: n + ok.length }); return n; });
      const sa = getSecAuth();
      for (let i = 0; i < ok.length; i++) {
        const d = ok[i].data, wid = `${S.company.code}${String(seq0 + i + 1).padStart(3, '0')}`, pin = randPin();
        prev.innerHTML = `<p class="small"><span class="spin"></span> ${L('Membuka akaun', 'Creating accounts')} ${i + 1} / ${ok.length} — ${esc(d.name)}</p>`;
        try {
          const cred = await createUserWithEmailAndPassword(sa, workerEmail(wid), pin);
          await signOut(sa).catch(() => {});
          const b = writeBatch(db);
          b.set(doc(db, 'users', cred.user.uid), { role: 'worker', cid: S.cid, workerId: wid, createdAt: serverTimestamp() });
          b.set(doc(db, 'companies', S.cid, 'workers', wid), { ...d, uid: cred.user.uid, active: true, mustChangePin: true, tempPin: pin, deviceId: null, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
          b.update(cRef(), { workerCount: increment(1) });
          await b.commitFull();
          out.push({ wid, pin, name: d.name, phone: d.phone, ok: true });
        } catch (err) {
          console.error(err);
          out.push({ wid, pin: '', name: d.name, phone: d.phone, ok: false, err: authErr(err) });
          if (err.code === 'auth/too-many-requests') { toast(L('Terlalu banyak akaun dibuka serentak. Cuba baki selepas 1 jam.', 'Too many accounts at once. Try the rest after 1 hour.'), 'warn', 8000); break; }
        }
      }
      logAct('worker.import', `${out.filter(o => o.ok).length} staff`);
    } catch (err) { toast(authErr(err), 'bad'); }
    const good = out.filter(o => o.ok);
    prev.innerHTML = `<p><b>${good.length}</b> ${L('pekerja berjaya diimport', 'staff imported')}${out.length - good.length ? ` · <span style="color:var(--bad)">${out.length - good.length} ${L('gagal', 'failed')}</span>` : ''}.</p>
      <p class="small muted">${L('Muat turun senarai ID & PIN sekarang — PIN tidak boleh dilihat semula (boleh reset kemudian).', 'Download the ID & PIN list now — PINs cannot be viewed again (can be reset later).')}</p>
      <button type="button" class="btn btn-primary" id="impDl">${icon('dl', 16)} ${L('Muat turun ID & PIN', 'Download IDs & PINs')}</button>`;
    $('#impDl', el).onclick = () => {
      const aoa = [[S.company.name], [L('Akaun pekerja — log masuk di ', 'Staff accounts — log in at ') + location.origin + '/worker'], [], ['ID', L('Nama', 'Name'), L('Telefon', 'Phone'), L('PIN sementara', 'Temporary PIN'), L('Status', 'Status')],
        ...out.map(o => [o.ok ? o.wid : '', o.name, o.phone, o.pin, o.ok ? 'OK' : (o.err || 'Gagal')])];
      const wb = XLSX.utils.book_new(); const ws = XLSX.utils.aoa_to_sheet(aoa); ws['!cols'] = [{ wch: 10 }, { wch: 30 }, { wch: 14 }, { wch: 14 }, { wch: 30 }];
      XLSX.utils.book_append_sheet(wb, ws, 'ID & PIN'); XLSX.writeFile(wb, `Akaun_Pekerja_${S.company.code}.xlsx`);
    };
    rows = [];
  };
}


// ================================================================ KALENDAR PEKERJA (semakan sebelum lulus gaji)
// Satu skrin: masuk/keluar setiap hari, lewat, tidak hadir, cuti/MC, OT, auto-keluar, lokasi & tuntutan.
async function staffCalendar(w, month) {
  if (!w) return;
  month = month || S.calMonth || todayStr().slice(0, 7);
  S.calMonth = month;
  const m = modal({ title: `${esc(w.name)} · ${esc(w.id)}`, wide: true, body: `<div class="loader" style="min-height:220px"><span class="spin"></span></div>`, actions: [{ label: L('Tutup', 'Close') }] });
  const el = m.el, body = $('.modal-body', el) || el.querySelector('.modal-body') || el;
  const [y, mo] = month.split('-').map(Number);
  const from = `${month}-01`, to = `${month}-${String(new Date(y, mo, 0).getDate()).padStart(2, '0')}`;
  const t = todayStr();
  let att = [], reqs = [], trail = [], roster = {}, claim = null, notes = {};
  try {
    const uidQ = w.uid ? getDocs(query(sub('attendance'), where('uid', '==', w.uid), where('date', '>=', from), where('date', '<=', to))) : Promise.resolve({ docs: [] });
    const [a, r, tr, ro, cl, pl] = await Promise.all([
      uidQ.catch(() => getDocs(query(sub('attendance'), where('date', '>=', from), where('date', '<=', to)))),
      getDocs(query(sub('requests'), where('workerId', '==', w.id))).catch(() => ({ docs: [] })),
      getDocs(query(sub('trail'), where('workerId', '==', w.id))).catch(() => ({ docs: [] })),
      loadRoster(db, S.cid, from, to).catch(() => ({})),
      getDoc(doc(db, 'companies', S.cid, 'claims', `${w.id}_${month}`)).catch(() => null),
      getDocs(query(sub('plans'), where('workerId', '==', w.id))).catch(() => ({ docs: [] }))
    ]);
    att = a.docs.map(x => ({ id: x.id, ...x.data() })).filter(x => x.workerId === w.id);
    reqs = r.docs.map(x => ({ id: x.id, ...x.data() }));
    trail = tr.docs.map(x => x.data()).filter(x => x.date >= from && x.date <= to);
    roster = ro; claim = cl?.exists?.() ? cl.data() : null;
    pl.docs.forEach(x => { const d = x.data(); if (d.date >= from && d.date <= to) notes[d.date] = d.note; });
  } catch (e) { body.innerHTML = `<div class="empty">${esc(authErr(e))}</div>`; return; }

  const lv = leaveDateMap(reqs), hol = holidayMap(S.company);
  const byDate = {}; att.forEach(r => (byDate[r.date] = byDate[r.date] || []).push(r));
  const tByDate = {}; trail.forEach(r => (tByDate[r.date] = tByDate[r.date] || []).push(r));
  const reqOn = (d) => reqs.filter(r => (r.kind === 'leave' ? (d >= r.from && d <= (r.to || r.from)) : r.date === d));
  const days = dateRange(from, to);
  const tot = { sched: 0, present: 0, late: 0, lateMin: 0, absent: 0, leave: 0, mc: 0, workMin: 0, otAp: 0, otPend: 0, auto: 0 };
  const info = days.map(d => {
    const day = resolveDay(S.company, w, d, roster[d]?.[w.id]);
    const recs = (byDate[d] || []).filter(r => r.type !== 'visit');
    const sm = recs.length ? summarizeDay(recs, lateSettings(S.company, day), d) : null;
    const leave = lv[d];
    const isMC = leave && (leave.typeId === 'sick' || /\bmc\b|sakit|sick|medical/i.test(leave.typeName || ''));
    const ots = reqs.filter(r => r.kind === 'ot' && r.date === d);
    const otAp = ots.filter(r => r.status === 'approved').reduce((a, r) => a + Number(r.approvedHours ?? r.hours ?? 0), 0);
    const otPend = ots.filter(r => r.status === 'pending').reduce((a, r) => a + Number(r.hours || 0), 0);
    const auto = recs.some(r => r.auto);
    let st = '';
    if (leave) { st = isMC ? 'mc' : 'leave'; isMC ? tot.mc++ : tot.leave++; }
    else if (hol[d] && !sm) st = 'hol';
    else if (day.type !== 'work' && !sm) st = 'off';
    else if (sm) { st = sm.lateMin > 0 ? 'late' : 'ok'; tot.present++; if (sm.lateMin > 0) { tot.late++; tot.lateMin += sm.lateMin; } tot.workMin += sm.workMin || 0; }
    else if (d <= t && day.type === 'work') { st = 'abs'; tot.absent++; }
    if (day.type === 'work') tot.sched++;
    tot.otAp += otAp; tot.otPend += otPend; if (auto) tot.auto++;
    return { d, day, sm, leave, isMC, otAp, otPend, auto, st, recs: byDate[d] || [], tr: tByDate[d] || [], rq: reqOn(d) };
  });
  const CLS = { ok: 'cal-ok', late: 'cal-late', leave: 'cal-leave', mc: 'cal-leave', hol: 'cal-hol', off: 'cal-off', abs: 'cal-abs' };
  const LBL = { ok: L('Hadir', 'Present'), late: L('Lewat', 'Late'), leave: L('Cuti', 'Leave'), mc: 'MC', hol: L('Cuti U.', 'Holiday'), off: L('Rehat', 'Off'), abs: L('Tak hadir', 'Absent') };
  const first = new Date(y, mo - 1, 1).getDay(), lead = (first + 6) % 7;
  const X = claim ? computeClaim(claim, S.company) : null;
  const stat = (n, t2, cls = '') => `<div class="stat ${cls}"><div class="n" style="font-size:1.15rem">${n}</div><div class="t">${t2}</div></div>`;

  body.innerHTML = `
    <div class="row between" style="margin-bottom:.6rem">
      <div class="row"><button class="btn btn-sm btn-ghost" id="scPrev">‹</button><b>${new Date(y, mo - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</b><button class="btn btn-sm btn-ghost" id="scNext">›</button></div>
      <span class="small muted">${esc(w.position || '')}${w.dept ? ' · ' + esc(w.dept) : ''}</span>
    </div>
    <div class="stats">
      ${stat(`${tot.present}/${tot.sched}`, L('Hadir / hari kerja', 'Present / work days'), 'ok')}
      ${stat(`${tot.late}${tot.lateMin ? ` · ${tot.lateMin}m` : ''}`, L('Lewat', 'Late'), 'warn')}
      ${stat(tot.absent, L('Tidak hadir', 'Absent'), 'bad')}
      ${stat(`${tot.leave} / ${tot.mc}`, L('Cuti / MC (hari)', 'Leave / MC (days)'), 'info')}
      ${stat(minsToHM(tot.workMin), L('Jam kerja', 'Work hours'))}
      ${stat(`${r1(tot.otAp)}j${tot.otPend ? ` <span class="small" style="color:var(--warn)">+${r1(tot.otPend)}j ${L('menunggu', 'pending')}</span>` : ''}`, L('OT diluluskan', 'Approved OT'))}
      ${stat(tot.auto, L('Auto tamat kerja', 'Auto clock-outs'), tot.auto ? 'warn' : '')}
      ${stat(X ? money(X.reimbursement) : '-', `${L('Tuntutan', 'Claim')}${claim ? ' · ' + esc(claim.status) : ''}`)}
    </div>
    <div class="cal" style="margin-top:.6rem">
      ${[1, 2, 3, 4, 5, 6, 0].map(i => `<div class="cal-h">${dayName(i)}</div>`).join('')}
      ${'<div></div>'.repeat(lead)}
      ${info.map(x => `<button type="button" class="cal-d ${CLS[x.st] || ''} ${x.d === t ? 'cal-today' : ''}" data-scd="${x.d}" style="aspect-ratio:auto;min-height:74px;align-content:start;padding:4px 2px;line-height:1.15">
        <b>${Number(x.d.slice(8))}</b>
        ${x.sm ? `<span class="cal-t">${fmtTime(x.sm.firstIn)}<br>${x.sm.open ? '…' : fmtTime(x.sm.lastOut)}</span>` : ''}
        <span class="cal-s">${LBL[x.st] || ''}</span>
        ${x.otAp || x.otPend ? `<span class="cal-s" style="color:var(--gold)">OT ${r1(x.otAp || x.otPend)}j${x.otPend && !x.otAp ? '?' : ''}</span>` : ''}
        ${x.auto ? `<span class="cal-s" style="color:var(--warn)">AUTO</span>` : ''}
        ${x.tr.length || x.recs.some(r => r.type === 'visit') ? '<i></i>' : ''}</button>`).join('')}
    </div>
    <p class="xs muted" style="margin:.4rem 0">${L('Tekan tarikh untuk butiran: masuk/keluar, lokasi, OT, cuti & catatan. OT dengan "?" belum diluluskan. • = ada rekod lokasi luar.', 'Tap a date for details: in/out, locations, OT, leave & notes. OT with "?" is not yet approved. • = has outside-location records.')}</p>
    <div id="scDay"></div>`;
  $('#scPrev', el).onclick = () => { m.close(); const d = new Date(y, mo - 2, 1); staffCalendar(w, `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`); };
  $('#scNext', el).onclick = () => { m.close(); const d = new Date(y, mo, 1); staffCalendar(w, `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`); };
  const showDay = (d) => {
    const x = info.find(i => i.d === d); if (!x) return;
    $$('[data-scd]', el).forEach(b => b.style.outline = b.dataset.scd === d ? '2px solid var(--gold)' : '');
    const pts = [
      ...x.recs.map(r => ({ t: toDate(r.ts) || new Date(r.clientTs || 0), what: (TYPE_LABEL[r.type] ? TYPE_LABEL[r.type]() : r.type), how: METHOD_LABEL[r.method] ? METHOD_LABEL[r.method]() : (r.method || ''), place: r.type === 'visit' ? [r.locName, r.note].filter(Boolean).join(' — ') : (r.locName || ''), lat: r.lat, lng: r.lng, auto: r.auto })),
      ...x.tr.map(r => ({ t: toDate(r.ts) || new Date(r.clientTs || 0), what: L('Jejak lokasi', 'Location trail'), how: 'GPS', place: r.place || '', lat: r.lat, lng: r.lng }))
    ].sort((a, b) => a.t - b.t);
    $('#scDay', el).innerHTML = `<div class="card" style="margin-top:.4rem">
      <h3 style="margin-top:0">${fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
      <div class="set-row"><span class="muted small">${L('Syif', 'Shift')}</span><b>${x.day.shift ? esc(shiftLabel(x.day.shift)) : (x.day.type === 'holiday' ? esc(hol[d] || L('Cuti umum', 'Holiday')) : L('Hari rehat', 'Rest day'))}</b></div>
      ${x.sm ? `<div class="set-row"><span class="muted small">${L('Masuk → Keluar', 'In → Out')}</span><b>${fmtTime(x.sm.firstIn)} → ${x.sm.open ? L('masih bekerja', 'still working') : fmtTime(x.sm.lastOut)}</b></div>
        <div class="set-row"><span class="muted small">${L('Jam kerja / rehat', 'Work / break')}</span><b>${minsToHM(x.sm.workMin)} · ${Math.round(x.sm.breakMin || 0)}m</b></div>
        ${x.sm.lateMin ? `<div class="set-row"><span class="muted small">${L('Lewat', 'Late')}</span><b style="color:var(--warn)">${x.sm.lateMin} ${L('minit', 'min')}</b></div>` : ''}` : ''}
      ${x.leave ? `<div class="set-row"><span class="muted small">${x.isMC ? 'MC' : L('Cuti', 'Leave')}</span><b>${esc(x.leave.typeName || leaveTypeName(S.company, x.leave.typeId) || '')}${x.leave.attachment ? ` <a href="#" data-scmc="${esc(x.leave.id)}">📎 ${L('Lihat MC', 'View MC')}</a>` : ''}</b></div>` : ''}
      ${x.rq.filter(r => r.kind !== 'leave' || r.status !== 'approved').map(r => `<div class="set-row"><span class="small">${esc(REQ_LABEL[r.kind] ? REQ_LABEL[r.kind]() : r.kind)}${r.auto ? ' <span class="badge b-info">AUTO</span>' : ''}${r.kind === 'ot' ? ` · ${esc(r.start || '')}–${esc(r.end || '')} · <b>${r.approvedHours ?? r.hours}j</b>` : ''}${r.reason ? `<div class="xs muted">${esc(r.reason)}</div>` : ''}</span>${STATUS_BADGE(r.status)}</div>`).join('')}
      ${notes[d] ? `<div class="set-row"><span class="muted small">📍 ${L('Catatan', 'Note')}</span><span class="small" style="white-space:pre-line;text-align:right">${esc(notes[d])}</span></div>` : ''}
      ${pts.length ? `<div class="sec-title">${L('Rekod & lokasi', 'Records & locations')}</div>
        <div class="table-wrap"><table><tbody>${pts.map(p => `<tr><td class="mono">${fmtTime(p.t)}</td><td class="small">${esc(p.what)}${p.auto ? ' <span class="badge b-warn">AUTO</span>' : ''}<div class="xs muted">${esc(p.how)}</div></td><td class="small">${esc(p.place || '-')}</td>
          <td class="right">${p.lat != null ? `<a class="btn btn-sm btn-ghost" target="_blank" rel="noopener" href="https://www.google.com/maps?q=${p.lat},${p.lng}">${icon('pin', 14)} ${L('Peta', 'Map')}</a>` : ''}</td></tr>`).join('')}</tbody></table></div>` : `<p class="small muted">${L('Tiada rekod punch.', 'No punch records.')}</p>`}
      ${x.rq.some(r => r.status === 'pending') ? `<button class="btn btn-sm btn-primary" id="scGoAp" style="margin-top:.6rem">${L('Pergi ke Kelulusan', 'Go to Approvals')}</button>` : ''}
    </div>`;
    $('#scGoAp', el) && ($('#scGoAp', el).onclick = () => { m.close(); go('approvals'); });
    $$('[data-scmc]', el).forEach(a => a.onclick = (e) => { e.preventDefault(); const r = reqs.find(q => q.id === a.dataset.scmc); if (r?.attachment) modal({ title: 'MC', body: `<img src="${esc(r.attachment)}" alt="MC" style="width:100%;border-radius:10px">`, actions: [{ label: L('Tutup', 'Close') }] }); });
    $('#scDay', el).scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };
  $$('[data-scd]', el).forEach(b => b.onclick = () => showDay(b.dataset.scd));
  showDay(days.includes(t) ? t : days[days.length - 1]);
}
const r1 = (n) => Math.round((Number(n) || 0) * 10) / 10;
