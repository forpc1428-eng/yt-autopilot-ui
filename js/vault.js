const $ = id => document.getElementById(id);
const esc = s => String(s || "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
const enc = new TextEncoder();
const dec = new TextDecoder();

let toastTimer = null;
function showToast(msg, tone = "info") {
  const t = $("toast");
  if (!t) return;
  t.textContent = msg;
  t.style.borderColor = tone === "bad" ? "rgba(251,113,133,.5)" : tone === "ok" ? "rgba(52,211,153,.5)" : "rgba(255,255,255,.24)";
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 3200);
}

function reportError(ctx, err) {
  const msg = `${ctx}: ${err?.message || err}`;
  if ($("globalErrorMsg")) $("globalErrorMsg").textContent = msg;
  if ($("globalErrorBar")) $("globalErrorBar").style.display = "flex";
  showToast(msg, "bad");
}

// ---------- WebCrypto PBKDF2 + AES-GCM Vault ----------
const b64uEnc = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
const b64uDec = str => Uint8Array.from(atob(str.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));

async function deriveKey(passcode, salt) {
  const base = await crypto.subtle.importKey("raw", enc.encode(passcode), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 150000, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

async function encryptPayload(obj, passcode) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passcode, salt);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify(obj))));
  const out = new Uint8Array(28 + cipher.length);
  out.set(salt, 0);
  out.set(iv, 16);
  out.set(cipher, 28);
  return b64uEnc(out);
}

async function decryptPayload(blob, passcode) {
  const raw = b64uDec(blob);
  const key = await deriveKey(passcode, raw.slice(0, 16));
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: raw.slice(16, 28) }, key, raw.slice(28));
  return JSON.parse(dec.decode(plain));
}

// ---------- Passcode & Session Gate ----------
const VAULT_KEY = "yt_autopilot_vault_v2";
const SESSION_KEY = "yt_autopilot_session_v2";
const DEVICE_KEY = "yt_autopilot_device_v2";
let sessionAuth = null;
let activeBlobMode = null;

async function initGate() {
  const hashMatch = location.hash.match(/access=([A-Za-z0-9_-]+)/);
  if (hashMatch) {
    activeBlobMode = hashMatch[1];
    $("gateTitle").textContent = "Private Studio Link";
    $("gateSub").textContent = "Enter your passcode to unlock.";
    $("gateSetupFields").style.display = "none";
    $("gateBtnLabel").textContent = "Unlock Studio";
    $("gateResetBtn").style.display = "none";
    return;
  }

  const activeTab = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(DEVICE_KEY);
  if (activeTab) {
    try {
      sessionAuth = JSON.parse(activeTab);
      if (sessionAuth?.pat && sessionAuth?.repo) { enterApp(); return; }
    } catch (_) {}
  }

  const savedVault = localStorage.getItem(VAULT_KEY);
  if (savedVault) {
    activeBlobMode = savedVault;
    $("gateTitle").textContent = "Unlock YT Autopilot";
    $("gateSub").textContent = "Enter your passcode to open this device.";
    $("gateSetupFields").style.display = "none";
    $("gateBtnLabel").textContent = "Unlock Studio";
    $("gateResetBtn").style.display = "inline-flex";
    return;
  }

  try {
    const res = await fetch(`./vault.enc.json?t=${Date.now()}`, { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      if (data?.blob) {
        activeBlobMode = data.blob;
        $("gateTitle").textContent = "Passcode Protected Studio";
        $("gateSub").textContent = "Enter your single studio passcode.";
        $("gateSetupFields").style.display = "none";
        $("gateBtnLabel").textContent = "Unlock With Passcode";
        $("gateResetBtn").style.display = "none";
      }
    }
  } catch (_) {}
}

function showGateError(msg) {
  const el = $("gateError");
  el.textContent = msg;
  el.style.display = "inline-flex";
}

async function handleGateSubmit() {
  $("gateError").style.display = "none";
  const pass = $("gatePasscode").value;
  const remember = $("gateRemember").checked;
  if (!pass || pass.length < 4) { showGateError("Passcode must be at least 4 characters."); return; }

  $("gateSubmitBtn").disabled = true;
  try {
    if (activeBlobMode) {
      sessionAuth = await decryptPayload(activeBlobMode, pass);
      if (!sessionAuth?.pat || !sessionAuth?.repo) throw new Error("Invalid vault payload.");
    } else {
      const repo = $("gateRepo").value.trim();
      const pat = $("gatePat").value.trim();
      if (!repo.includes("/") || !pat) { showGateError("Enter owner/repo and GitHub PAT."); $("gateSubmitBtn").disabled = false; return; }
      sessionAuth = { repo, pat, geminiKey: "", providerKeys: {} };
      const sealed = await encryptPayload(sessionAuth, pass);
      localStorage.setItem(VAULT_KEY, sealed);
    }
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(sessionAuth));
    if (remember) localStorage.setItem(DEVICE_KEY, JSON.stringify(sessionAuth));
    else localStorage.removeItem(DEVICE_KEY);
    $("gatePasscode").value = "";
    enterApp();
  } catch (_) {
    showGateError("Wrong passcode or unreadable vault.");
  }
  $("gateSubmitBtn").disabled = false;
}

function resetLocalVault() {
  if (!confirm("Remove saved encrypted credentials from this browser?")) return;
  localStorage.removeItem(VAULT_KEY);
  localStorage.removeItem(DEVICE_KEY);
  sessionStorage.removeItem(SESSION_KEY);
  activeBlobMode = null;
  location.reload();
}

function lockSessionNow() {
  sessionAuth = null;
  sessionStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(DEVICE_KEY);
  $("appShell").classList.remove("active");
  $("gateView").style.display = "grid";
  initGate();
  showToast("Studio locked");
}

// ---------- RFC 7693 BLAKE2b + TweetNaCl SealedBox ----------
const B2_IV = [0x6a09e667f3bcc908n, 0xbb67ae8584caa73bn, 0x3c6ef372fe94f82bn, 0xa54ff53a5f1d36f1n, 0x510e527fade682d1n, 0x9b05688c2b3e6c1fn, 0x1f83d9abfb41bd6bn, 0x5be0cd19137e2179n];
const B2_SIGMA = [[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15],[14,10,4,8,9,15,13,6,1,12,0,2,11,7,5,3],[11,8,12,0,5,2,15,13,10,14,3,6,7,1,9,4],[7,9,3,1,13,12,11,14,2,6,5,10,4,0,15,8],[9,0,5,7,2,4,10,15,14,1,11,12,6,8,3,13],[2,12,6,10,0,11,8,3,4,13,7,5,15,14,1,9],[12,5,1,15,14,13,4,10,0,7,6,3,9,2,8,11],[13,11,7,14,12,1,3,9,5,0,15,4,8,6,2,10],[6,15,14,9,11,3,0,8,12,2,13,7,1,4,10,5],[10,2,8,4,7,6,1,5,15,11,9,14,3,12,13,0]];
const M64 = 0xffffffffffffffffn;
const rotr64 = (x, n) => ((x >> BigInt(n)) | (x << BigInt(64 - n))) & M64;
function blake2b(input, outLen = 24) {
  const h = [...B2_IV];
  h[0] ^= 0x01010000n ^ BigInt(outLen);
  const blocks = Math.max(1, Math.ceil(input.length / 128));
  for (let b = 0; b < blocks; b++) {
    const start = b * 128, end = Math.min(input.length, start + 128), blk = new Uint8Array(128);
    blk.set(input.subarray(start, end));
    const dv = new DataView(blk.buffer), m = Array.from({ length: 16 }, (_, i) => dv.getBigUint64(i * 8, true)), v = [...h, ...B2_IV];
    v[12] ^= BigInt(end);
    if (b === blocks - 1) v[14] ^= M64;
    const G = (a, b2, c, d, x, y) => {
      v[a] = (v[a] + v[b2] + x) & M64; v[d] = rotr64(v[d] ^ v[a], 32);
      v[c] = (v[c] + v[d]) & M64; v[b2] = rotr64(v[b2] ^ v[c], 24);
      v[a] = (v[a] + v[b2] + y) & M64; v[d] = rotr64(v[d] ^ v[a], 16);
      v[c] = (v[c] + v[d]) & M64; v[b2] = rotr64(v[b2] ^ v[c], 63);
    };
    for (let r = 0; r < 12; r++) {
      const s = B2_SIGMA[r % 10];
      G(0,4,8,12,m[s[0]],m[s[1]]); G(1,5,9,13,m[s[2]],m[s[3]]); G(2,6,10,14,m[s[4]],m[s[5]]); G(3,7,11,15,m[s[6]],m[s[7]]);
      G(0,5,10,15,m[s[8]],m[s[9]]); G(1,6,11,12,m[s[10]],m[s[11]]); G(2,7,8,13,m[s[12]],m[s[13]]); G(3,4,9,14,m[s[14]],m[s[15]]);
    }
    for (let i = 0; i < 8; i++) h[i] ^= v[i] ^ v[i + 8];
  }
  const out = new Uint8Array(outLen), odv = new DataView(new ArrayBuffer(64));
  h.forEach((v, i) => odv.setBigUint64(i * 8, v, true));
  out.set(new Uint8Array(odv.buffer, 0, outLen));
  return out;
}

function sealSecretBase64(secretStr, ghPK) {
  if (!window.nacl) throw new Error("NaCl library unavailable");
  const rPK = Uint8Array.from(atob(ghPK), c => c.charCodeAt(0));
  const msg = enc.encode(secretStr);
  const ep = nacl.box.keyPair();
  const nIn = new Uint8Array(ep.publicKey.length + rPK.length);
  nIn.set(ep.publicKey, 0);
  nIn.set(rPK, ep.publicKey.length);
  const box = nacl.box(msg, blake2b(nIn, 24), rPK, ep.secretKey);
  const s = new Uint8Array(ep.publicKey.length + box.length);
  s.set(ep.publicKey, 0);
  s.set(box, ep.publicKey.length);
  let out = "";
  s.forEach(b => { out += String.fromCharCode(b); });
  return btoa(out);
}

// ---------- GitHub REST API Helpers ----------
const blobCache = {};
async function ghFetch(path, opts = {}) {
  if (!sessionAuth) throw new Error("Locked");
  const headers = { "Accept": "application/vnd.github+json", "Authorization": `Bearer ${sessionAuth.pat}`, ...(opts.headers || {}) };
  const res = await fetch(`https://api.github.com/repos/${sessionAuth.repo}${path}`, { cache: "no-store", ...opts, headers });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try { const err = await res.json(); if (err?.message) msg += `: ${err.message}`; } catch (_) {}
    throw new Error(msg);
  }
  return res.status === 204 ? null : res.json();
}

async function readRepoFileMeta(filePath) {
  const d = await ghFetch(`/contents/${filePath}`);
  const text = dec.decode(Uint8Array.from(atob(d.content.replace(/\n/g, "")), c => c.charCodeAt(0)));
  return { text, sha: d.sha };
}

async function writeRepoFile(filePath, contentText, commitMessage) {
  let sha;
  try { sha = (await ghFetch(`/contents/${filePath}`)).sha; } catch (_) {}
  const content = btoa(unescape(encodeURIComponent(contentText)));
  return ghFetch(`/contents/${filePath}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: commitMessage, content, ...(sha ? { sha } : {}) })
  });
}

async function readRepoImageB64(filePath) {
  if (!filePath) return "";
  if (blobCache[filePath]) return blobCache[filePath];
  const d = await ghFetch(`/contents/${filePath}`);
  const url = `data:image/jpeg;base64,${d.content.replace(/\n/g, "")}`;
  blobCache[filePath] = url;
  return url;
}

// ---------- Multi-Provider AI Vault ----------
const AI_PROVIDERS = [
  { id: "gemini", label: "Gemini", secret: "GEMINI_KEYS", endpoint: "gemini", placeholder: "AIzaSy... paste key(s)", hint: "Google AI Studio · Primary planner & script engine", testModels: ["gemini-2.5-flash-lite", "gemini-2.5-flash", "gemini-2.5-pro"] },
  { id: "nvidia", label: "NVIDIA NIM", secret: "NVIDIA_KEYS", endpoint: "https://integrate.api.nvidia.com/v1/chat/completions", placeholder: "nvapi-... paste key(s)", hint: "NVIDIA NIM · Llama 3.3 70B & Qwen 2.5 failover", testModels: ["meta/llama-3.3-70b-instruct", "qwen/qwen2.5-72b-instruct"] },
  { id: "groq", label: "Groq", secret: "GROQ_KEYS", endpoint: "https://api.groq.com/openai/v1/chat/completions", placeholder: "gsk_... paste key(s)", hint: "Groq LPU · Fast Llama 3.3 70B failover", testModels: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"] },
  { id: "openrouter", label: "OpenRouter", secret: "OPENROUTER_KEYS", endpoint: "https://openrouter.ai/api/v1/chat/completions", placeholder: "sk-or-v1-... paste key(s)", hint: "OpenRouter · Free & multi-model router", testModels: ["google/gemini-2.0-flash-exp:free", "meta-llama/llama-3.3-70b-instruct:free"] },
  { id: "openai", label: "OpenAI", secret: "OPENAI_KEYS", endpoint: "https://api.openai.com/v1/chat/completions", placeholder: "sk-proj-... paste key(s)", hint: "OpenAI · GPT-4o-mini & GPT-4.1-mini failover", testModels: ["gpt-4o-mini", "gpt-4.1-mini"] }
];
let activeProviderId = "gemini";
const keyProbeStatus = {};

function getProviderKeys(prov = "gemini") {
  if (!sessionAuth) return [];
  const arr = Array.isArray(sessionAuth.providerKeys?.[prov]) ? sessionAuth.providerKeys[prov].slice() : [];
  if (prov === "gemini") {
    const legacy = Array.isArray(sessionAuth.geminiKeys) ? sessionAuth.geminiKeys : [];
    legacy.forEach(k => { if (k && !arr.includes(k)) arr.push(k); });
    if (sessionAuth.geminiKey && !arr.includes(sessionAuth.geminiKey)) arr.unshift(sessionAuth.geminiKey);
  }
  return arr.filter(Boolean);
}

function getAllConfiguredProviderKeys() {
  const out = {};
  AI_PROVIDERS.forEach(p => { out[p.id] = getProviderKeys(p.id); });
  return out;
}

function setProviderKeys(prov, arr) {
  if (!sessionAuth) return;
  const clean = [...new Set(arr.map(s => String(s || "").trim()).filter(Boolean))];
  sessionAuth.providerKeys = sessionAuth.providerKeys || {};
  sessionAuth.providerKeys[prov] = clean;
  if (prov === "gemini") {
    sessionAuth.geminiKeys = clean;
    sessionAuth.geminiKey = clean[0] || "";
  }
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(sessionAuth));
  if (localStorage.getItem(DEVICE_KEY)) localStorage.setItem(DEVICE_KEY, JSON.stringify(sessionAuth));
  renderProviderVault();
}

function getProviderMeta(id) { return AI_PROVIDERS.find(p => p.id === id) || AI_PROVIDERS[0]; }
function maskKey(k) { return k.length > 10 ? `${k.slice(0, 6)}••••${k.slice(-4)}` : "••••"; }
function selectProviderTab(prov) { activeProviderId = prov; renderProviderVault(); }

function renderProviderVault() {
  const tabsEl = $("providerTabs");
  const listEl = $("providerKeysList");
  if (!tabsEl || !listEl) return;

  let totalKeys = 0;
  tabsEl.innerHTML = AI_PROVIDERS.map(p => {
    const cnt = getProviderKeys(p.id).length;
    totalKeys += cnt;
    return `<button type="button" class="seg-btn ${p.id === activeProviderId ? "active" : ""}" onclick="selectProviderTab('${p.id}')">${esc(p.label)}${cnt ? ` (${cnt})` : ""}</button>`;
  }).join("");

  if ($("totalKeysBadge")) {
    $("totalKeysBadge").className = totalKeys ? "badge ok" : "badge info";
    $("totalKeysBadge").textContent = `${totalKeys} Saved`;
  }

  const meta = getProviderMeta(activeProviderId);
  if ($("activeProviderSecretBadge")) $("activeProviderSecretBadge").textContent = meta.secret;
  if ($("activeProviderHint")) $("activeProviderHint").textContent = meta.hint;
  if ($("newProviderKeyInput")) $("newProviderKeyInput").placeholder = meta.placeholder;

  const keys = getProviderKeys(activeProviderId);
  listEl.innerHTML = keys.map((k, i) => {
    const st = keyProbeStatus[`${activeProviderId}:${i}`];
    const badgeCls = !st ? "" : st.cls || (st.ok ? "ok" : "bad");
    const badgeTxt = !st ? "Ready" : st.label;
    return `
      <div class="queue-item" style="flex-wrap:wrap;">
        <div style="display:flex;align-items:center;gap:8px;flex:1;min-width:150px;">
          <strong style="font-size:0.82rem;">${esc(meta.label)} #${i + 1}</strong>
          <span class="t-dim" style="font-family:ui-monospace,monospace;">${esc(maskKey(k))}</span>
          <span class="badge ${badgeCls}">${esc(badgeTxt)}</span>
        </div>
        <div style="display:flex;gap:6px;">
          <button class="btn sm" onclick="testSingleProviderKey('${activeProviderId}', ${i})">Test</button>
          <button class="btn icon-sq danger" style="width:30px;height:30px;border-radius:10px;" onclick="removeProviderKeyRow('${activeProviderId}', ${i})" title="Remove"><svg class="svg-ic svg-sm"><use href="#ic-trash"/></svg></button>
        </div>
      </div>
    `;
  }).join("") || `<div class="t-sub">No ${esc(meta.label)} keys stored yet.</div>`;
}

function addProviderKeyRow() {
  const val = $("newProviderKeyInput").value.trim();
  const meta = getProviderMeta(activeProviderId);
  if (!val) { showToast(`Paste a ${meta.label} key first`, "warn"); return; }
  const keys = getProviderKeys(activeProviderId);
  let added = 0;
  val.split(/[\n,;]+/).map(s => s.trim()).filter(Boolean).forEach(k => {
    if (!keys.includes(k)) { keys.push(k); added++; }
  });
  $("newProviderKeyInput").value = "";
  setProviderKeys(activeProviderId, keys);
  showToast(added ? `Added ${added} ${meta.label} key(s)` : "Already saved", added ? "ok" : "info");
}

function removeProviderKeyRow(prov, idx) {
  const keys = getProviderKeys(prov);
  keys.splice(idx, 1);
  Object.keys(keyProbeStatus).forEach(k => { if (k.startsWith(`${prov}:`)) delete keyProbeStatus[k]; });
  setProviderKeys(prov, keys);
  showToast("Removed locally — Save to update GitHub Secrets", "info");
}

async function probeProviderModel(prov, key, model) {
  const meta = getProviderMeta(prov);
  const t0 = performance.now();
  try {
    let res;
    if (meta.endpoint === "gemini") {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "Reply OK" }] }], generationConfig: { maxOutputTokens: 6 } })
      });
    } else {
      const headers = { "Content-Type": "application/json", "Authorization": `Bearer ${key}` };
      if (prov === "openrouter") headers["X-Title"] = "YT-Shorts-Autopilot";
      res = await fetch(meta.endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify({ model, messages: [{ role: "user", content: "Reply OK" }], max_tokens: 6, temperature: 0 })
      });
    }
    return { ok: res.ok, status: res.status, ms: Math.round(performance.now() - t0), corsBlocked: false };
  } catch (err) {
    return { ok: false, status: 0, ms: Math.round(performance.now() - t0), corsBlocked: err instanceof TypeError, err: err.message };
  }
}

async function testSingleProviderKey(prov, idx) {
  const meta = getProviderMeta(prov);
  const k = getProviderKeys(prov)[idx];
  if (!k) return;
  const sk = `${prov}:${idx}`;
  keyProbeStatus[sk] = { ok: true, cls: "info", label: "Testing..." };
  renderProviderVault();
  const r = await probeProviderModel(prov, k, meta.testModels[0]);
  if (r.ok) {
    keyProbeStatus[sk] = { ok: true, cls: "ok", label: `${r.ms}ms OK` };
    showToast(`${meta.label} #${idx + 1} verified (${r.ms}ms)`, "ok");
  } else if (r.corsBlocked) {
    keyProbeStatus[sk] = { ok: true, cls: "warn", label: "Cloud Only (CORS)" };
    showToast(`${meta.label} blocks browser tests — runs server-side once saved`, "info");
  } else {
    keyProbeStatus[sk] = { ok: false, cls: "bad", label: `HTTP ${r.status}` };
    reportError(`${meta.label} #${idx + 1}`, new Error(`HTTP ${r.status}`));
  }
  renderProviderVault();
}

async function askSavedAiJson(prompt, temperature = 0.8) {
  const order = ["gemini", "groq", "openrouter", "openai", "nvidia"];
  let lastErr = null;
  for (const pid of order) {
    const meta = getProviderMeta(pid);
    for (const k of getProviderKeys(pid)) {
      try {
        let txt = "";
        if (meta.endpoint === "gemini") {
          const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=${encodeURIComponent(k)}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json", temperature } })
          });
          if (!res.ok) throw new Error(`${meta.label} HTTP ${res.status}`);
          txt = (await res.json())?.candidates?.[0]?.content?.parts?.[0]?.text || "";
        } else {
          const headers = { "Content-Type": "application/json", "Authorization": `Bearer ${k}` };
          if (pid === "openrouter") headers["X-Title"] = "YT-Shorts-Autopilot";
          const res = await fetch(meta.endpoint, {
            method: "POST",
            headers,
            body: JSON.stringify({ model: meta.testModels[0], messages: [{ role: "user", content: prompt }], temperature })
          });
          if (!res.ok) throw new Error(`${meta.label} HTTP ${res.status}`);
          txt = (await res.json())?.choices?.[0]?.message?.content || "";
        }
        const s = txt.indexOf("{"), e = txt.lastIndexOf("}");
        if (s >= 0 && e > s) return JSON.parse(txt.slice(s, e + 1));
      } catch (err) { lastErr = err; }
    }
  }
  if (lastErr) throw lastErr;
  return null;
}

async function saveAllSecrets() {
  const pool = getAllConfiguredProviderKeys();
  const totalAi = Object.values(pool).reduce((acc, a) => acc + a.length, 0);
  const yt = $("secYouTube").value.trim();
  const gd = $("secDrive").value.trim();
  const disc = $("secDiscord")?.value.trim() || "";
  const tgTok = $("secTelegramToken")?.value.trim() || "";
  const tgChat = $("secTelegramChat")?.value.trim() || "";
  if (!totalAi && !yt && !gd && !disc && !tgTok && !tgChat) { showToast("Add at least one key or OAuth token first", "warn"); return; }

  $("secretStatus").textContent = "Encrypting and uploading secrets...";
  try {
    const pk = await ghFetch("/actions/secrets/public-key");
    const pushSec = async (name, val) => ghFetch(`/actions/secrets/${name}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ encrypted_value: sealSecretBase64(val, pk.key), key_id: pk.key_id })
    });
    const saved = [];
    for (const p of AI_PROVIDERS) {
      const arr = pool[p.id] || [];
      if (arr.length) { await pushSec(p.secret, JSON.stringify(arr)); saved.push(`${p.secret} (${arr.length})`); }
    }
    if (yt) { await pushSec("YOUTUBE_TOKEN_JSON", yt); saved.push("YOUTUBE_TOKEN_JSON"); }
    if (gd) { await pushSec("GDRIVE_TOKEN_JSON", gd); saved.push("GDRIVE_TOKEN_JSON"); }
    if (disc) { await pushSec("DISCORD_WEBHOOK_URL", disc); saved.push("DISCORD_WEBHOOK_URL"); }
    if (tgTok) { await pushSec("TELEGRAM_BOT_TOKEN", tgTok); saved.push("TELEGRAM_BOT_TOKEN"); }
    if (tgChat) { await pushSec("TELEGRAM_CHAT_ID", tgChat); saved.push("TELEGRAM_CHAT_ID"); }
    $("secretStatus").textContent = `Synced to GitHub Secrets: ${saved.join(", ")}`;
    showToast("Encrypted secrets uploaded cleanly", "ok");
  } catch (e) {
    $("secretStatus").textContent = `Error: ${e.message}`;
    reportError("Save Secrets Failed", e);
  }
}

async function clearActiveProviderSecret() {
  const meta = getProviderMeta(activeProviderId);
  if (!confirm(`Clear ${meta.label} keys locally and empty ${meta.secret} on GitHub?`)) return;
  try {
    setProviderKeys(activeProviderId, []);
    const pk = await ghFetch("/actions/secrets/public-key");
    await ghFetch(`/actions/secrets/${meta.secret}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ encrypted_value: sealSecretBase64("", pk.key), key_id: pk.key_id })
    });
    $("secretStatus").textContent = `Cleared ${meta.secret} on GitHub.`;
    showToast(`${meta.label} secret cleared`, "ok");
  } catch (e) { reportError("Clear Secret Failed", e); }
}

async function testModelsLive() {
  const pool = getAllConfiguredProviderKeys();
  const activeProvs = AI_PROVIDERS.filter(p => (pool[p.id] || []).length > 0);
  if (!activeProvs.length) { showToast("Add at least one AI key first", "warn"); return; }
  $("liveProbeOut").textContent = `Probing ${activeProvs.length} provider(s)...\n`;
  for (const p of activeProvs) {
    const keys = pool[p.id];
    for (let ki = 0; ki < keys.length; ki++) {
      for (const m of p.testModels) {
        const r = await probeProviderModel(p.id, keys[ki], m);
        if (r.ok) $("liveProbeOut").textContent += `[OK] ${p.label} #${ki + 1} · ${m} (${r.ms}ms)\n`;
        else if (r.corsBlocked) { $("liveProbeOut").textContent += `[CORS] ${p.label} #${ki + 1} · ${m} (Browser CORS — works server-side in GitHub Actions)\n`; break; }
        else $("liveProbeOut").textContent += `[HTTP ${r.status}] ${p.label} #${ki + 1} · ${m} (${r.ms}ms)\n`;
      }
    }
  }
}

async function updateGitHubPat() {
  const np = $("secGhPat").value.trim();
  if (!np) { showToast("Paste a new PAT first", "warn"); return; }
  try {
    const res = await fetch(`https://api.github.com/repos/${sessionAuth.repo}`, {
      cache: "no-store",
      headers: { "Accept": "application/vnd.github+json", "Authorization": `Bearer ${np}` }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} — verify repo scope`);
    sessionAuth.pat = np;
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(sessionAuth));
    if (localStorage.getItem(DEVICE_KEY)) localStorage.setItem(DEVICE_KEY, JSON.stringify(sessionAuth));
    $("secGhPat").value = "";
    showToast("GitHub token updated cleanly", "ok");
    syncAll(false);
  } catch (e) { reportError("PAT Update Failed", e); }
}

async function uiRepoFetch(path, opts = {}) {
  const uiRepo = ($("uiRepoInput")?.value || "forpc1428-eng/yt-autopilot-ui").trim();
  const res = await fetch(`https://api.github.com/repos/${uiRepo}${path}`, {
    cache: "no-store",
    ...opts,
    headers: { "Accept": "application/vnd.github+json", "Authorization": `Bearer ${sessionAuth.pat}`, ...(opts.headers || {}) }
  });
  if (!res.ok) throw new Error(`UI Repo HTTP ${res.status}`);
  return res.json();
}

async function publishCloudVault() {
  const pass = $("sharePass").value;
  if (!pass || pass.length < 4) { showToast("Choose a passcode (4+ chars)", "warn"); return; }
  try {
    const pat = $("shareCustomPat").value.trim() || sessionAuth.pat;
    const blob = await encryptPayload({ repo: sessionAuth.repo, pat, geminiKey: sessionAuth.geminiKey || "", providerKeys: getAllConfiguredProviderKeys() }, pass);
    let sha;
    try { sha = (await uiRepoFetch("/contents/vault.enc.json")).sha; } catch (_) {}
    const jsonStr = JSON.stringify({ v: 2, updatedAt: new Date().toISOString(), blob }, null, 2) + "\n";
    await uiRepoFetch("/contents/vault.enc.json", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Update encrypted studio passcode vault", content: btoa(unescape(encodeURIComponent(jsonStr))), ...(sha ? { sha } : {}) })
    });
    $("shareUrlOut").value = `${location.origin}${location.pathname}`;
    $("shareResultWrap").style.display = "grid";
    showToast("Cloud Passcode Link updated cleanly", "ok");
  } catch (e) { reportError("Publish Passcode Link Failed", e); }
}

async function revokeCloudVault() {
  if (!confirm("Remove encrypted cloud vault.enc.json?")) return;
  try {
    const cur = await uiRepoFetch("/contents/vault.enc.json");
    await uiRepoFetch("/contents/vault.enc.json", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Revoke encrypted cloud passcode vault", sha: cur.sha })
    });
    $("shareResultWrap").style.display = "none";
    showToast("Cloud passcode vault revoked", "ok");
  } catch (e) { reportError("Revoke Vault Failed", e); }
}

async function generateShareLink() {
  const pass = $("sharePass").value;
  if (!pass || pass.length < 4) { showToast("Choose a passcode (4+ chars)", "warn"); return; }
  const pat = $("shareCustomPat").value.trim() || sessionAuth.pat;
  const blob = await encryptPayload({ repo: sessionAuth.repo, pat, geminiKey: sessionAuth.geminiKey || "", providerKeys: getAllConfiguredProviderKeys() }, pass);
  $("shareUrlOut").value = `${location.origin}${location.pathname}#access=${blob}`;
  $("shareResultWrap").style.display = "grid";
  showToast("Shareable encrypted link created", "ok");
}

function copyShareUrl() {
  navigator.clipboard.writeText($("shareUrlOut").value);
  showToast("Copied link to clipboard", "ok");
}

async function changeDevicePasscode() {
  const nextPass = $("newDevicePass").value;
  if (!nextPass || nextPass.length < 4) { showToast("Passcode must be at least 4 characters", "warn"); return; }
  if (!sessionAuth?.pat) { showToast("Unlock studio first", "warn"); return; }
  localStorage.setItem(VAULT_KEY, await encryptPayload(sessionAuth, nextPass));
  $("newDevicePass").value = "";
  showToast("Device passcode updated", "ok");
}
