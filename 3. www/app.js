import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, collection, doc, getDoc, setDoc, addDoc, getDocs,
  updateDoc, runTransaction, query, orderBy, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyA6VOyyCGH974uYuo8_ZAK6zedeyN8dc_8",
  authDomain: "vouchers-sell.firebaseapp.com",
  projectId: "vouchers-sell",
  storageBucket: "vouchers-sell.firebasestorage.app",
  messagingSenderId: "296133070675",
  appId: "1:296133070675:web:f4f273df1811f801701ba6",
  measurementId: "G-PZL06RCWYR"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

let currentUser = null;
let currentRole = "staff";
let settings = { upiId: "", upiName: "Vouchers Sell", mailUrl: "" };
let products = [];
let sales = [];
let sellDraft = { product: null, qty: 1, mode: "UPI", paidNow: 0, due: 0, utr: "", orderId: "", codes: [] };
let activeDueSale = null;

const $ = (id) => document.getElementById(id);
const fmt = (n) => `₹${Number(n || 0).toFixed(2)}`;

// AUTH
$("loginBtn").onclick = async () => {
  $("authMsg").textContent = "Signing in...";
  try {
    await signInWithEmailAndPassword(auth, $("loginEmail").value.trim(), $("loginPassword").value);
  } catch (e) {
    $("authMsg").textContent = e.message;
  }
};

$("logoutBtn").onclick = () => signOut(auth);

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    currentUser = null;
    $("appScreen").classList.add("hidden");
    $("authScreen").classList.remove("hidden");
    return;
  }
  currentUser = user;
  await loadRole();
  await loadSettings();
  applyRolePermissions();
  $("authScreen").classList.add("hidden");
  $("appScreen").classList.remove("hidden");
  await refreshAll();
});

async function loadRole() {
  const snap = await getDoc(doc(db, "users", currentUser.email.toLowerCase()));
  currentRole = snap.exists() ? (snap.data().role || "staff") : "admin";
  $("roleBadge").textContent = currentRole.toUpperCase();
}

function applyRolePermissions() {
  const isAdmin = currentRole === "admin";
  const canStock = isAdmin || currentRole === "stock";
  $("addStockCard").classList.toggle("hidden", !canStock);
  $("adminSettingsCard").classList.toggle("hidden", !isAdmin);
  $("teamCard").classList.toggle("hidden", !isAdmin);
}

// TABS
document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
    btn.classList.add("active");
    $(`tab-${btn.dataset.tab}`).classList.add("active");
    if (btn.dataset.tab === "sell") populateSellSelect();
  };
});

// SETTINGS
async function loadSettings() {
  const snap = await getDoc(doc(db, "settings", "main"));
  if (snap.exists()) {
    settings = { ...settings, ...snap.data() };
    $("cfgUpiId").value = settings.upiId || "";
    $("cfgUpiName").value = settings.upiName || "";
    $("cfgMailUrl").value = settings.mailUrl || "";
  }
}

$("saveSettingsBtn").onclick = async () => {
  settings = {
    upiId: $("cfgUpiId").value.trim(),
    upiName: $("cfgUpiName").value.trim() || "Vouchers Sell",
    mailUrl: $("cfgMailUrl").value.trim()
  };
  await setDoc(doc(db, "settings", "main"), settings, { merge: true });
  $("cfgMsg").textContent = "Settings saved!";
};

// TEAM ROLES
$("saveTeamBtn").onclick = async () => {
  const email = $("teamEmail").value.trim().toLowerCase();
  const role = $("teamRole").value;
  if (!email) return;
  await setDoc(doc(db, "users", email), { email, role });
  $("teamEmail").value = "";
  await loadTeamList();
};

async function loadTeamList() {
  const snap = await getDocs(collection(db, "users"));
  $("teamList").innerHTML = snap.docs.map((d) => {
    const u = d.data();
    return `<div class="list-item"><strong>${u.email}</strong> — <span class="badge">${u.role}</span></div>`;
  }).join("") || `<div class="muted">No team roles set yet.</div>`;
}

// REFRESH
async function refreshAll() {
  await Promise.all([loadProducts(), loadSales(), loadTeamList()]);
  renderDashboard();
  renderInventory();
  renderHistory("ALL");
  populateSellSelect();
}

async function loadProducts() {
  const snap = await getDocs(collection(db, "products"));
  products = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

async function loadSales() {
  const q = query(collection(db, "sales"), orderBy("createdAt", "desc"));
  const snap = await getDocs(q);
  sales = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// DASHBOARD
function renderDashboard() {
  const visibleSales = currentRole === "admin"
    ? sales
    : sales.filter((s) => s.sellerEmail === currentUser.email);

  let totalSell = 0, totalProfit = 0, upi = 0, cash = 0, due = 0;

  for (const s of visibleSales) {
    totalSell += Number(s.total || 0);
    totalProfit += Number(s.profit || 0);
    due += Number(s.due || 0);
    for (const p of (s.payments || [])) {
      if (p.mode === "UPI") upi += Number(p.amount || 0);
      if (p.mode === "CASH") cash += Number(p.amount || 0);
    }
  }

  $("statSell").textContent = fmt(totalSell);
  $("statProfit").textContent = currentRole === "admin" ? fmt(totalProfit) : "Hidden";
  $("statUpi").textContent = fmt(upi);
  $("statCash").textContent = fmt(cash);
  $("statDue").textContent = fmt(due);

  $("recentSalesList").innerHTML = visibleSales.slice(0, 8).map((s) => `
    <div class="list-item">
      <div class="row" style="justify-content:space-between">
        <strong>${s.customerName}</strong>
        <span>${fmt(s.total)}</span>
      </div>
      <div class="muted">${s.appName} (₹${s.amount}) × ${s.qty} | Due: ${fmt(s.due)}</div>
    </div>
  `).join("") || `<div class="muted">No sales yet.</div>`;
}

// INVENTORY
$("addStockBtn").onclick = async () => {
  const appName = $("invApp").value.trim();
  const amount = Number($("invAmount").value);
  const buyPrice = Number($("invBuy").value);
  const sellPrice = Number($("invSell").value);
  const rawCodes = $("invCodes").value
    .split(/[\n,]+/)
    .map((c) => c.trim())
    .filter(Boolean);

  if (!appName || !amount || !rawCodes.length) {
    $("invMsg").textContent = "Fill app name, amount, and at least 1 code.";
    return;
  }

  const productId = `${appName.toLowerCase().replace(/\s+/g, "_")}_${amount}`;
  const prodRef = doc(db, "products", productId);

  await setDoc(prodRef, {
    appName,
    amount,
    buyPrice,
    sellPrice,
    updatedAt: serverTimestamp()
  }, { merge: true });

  for (const code of rawCodes) {
    await addDoc(collection(db, "products", productId, "codes"), {
      code,
      status: "AVAILABLE",
      createdAt: serverTimestamp()
    });
  }

  $("invCodes").value = "";
  $("invMsg").textContent = `${rawCodes.length} codes stored!`;
  await refreshAll();
};

function renderInventory() {
  const term = ($("invSearch").value || "").toLowerCase();
  const filtered = products.filter((p) => (p.appName || "").toLowerCase().includes(term));
  $("inventoryList").innerHTML = filtered.map((p) => `
    <div class="list-item">
      <strong>${p.appName} — ₹${p.amount}</strong>
      <div class="muted">Sell: ${fmt(p.sellPrice)}${currentRole === "admin" ? ` | Buy: ${fmt(p.buyPrice)}` : ""}</div>
    </div>
  `).join("") || `<div class="muted">No vouchers in stock.</div>`;
}
$("invSearch").oninput = renderInventory;

// SELL FLOW
function populateSellSelect() {
  const term = ($("sellSearch").value || "").toLowerCase();
  const list = products.filter((p) => (p.appName || "").toLowerCase().includes(term));
  $("sellProductSelect").innerHTML = list.map((p) =>
    `<option value="${p.id}">${p.appName} — ₹${p.amount} (Sell ${fmt(p.sellPrice)})</option>`
  ).join("");
  updateSellTotalPreview();
}

$("sellSearch").oninput = populateSellSelect;
$("sellProductSelect").onchange = updateSellTotalPreview;
$("sellQty").oninput = updateSellTotalPreview;

function updateSellTotalPreview() {
  const prod = products.find((p) => p.id === $("sellProductSelect").value);
  const qty = Math.max(1, Number($("sellQty").value || 1));
  const total = prod ? Number(prod.sellPrice) * qty : 0;
  $("sellTotalPreview").textContent = fmt(total);
}

function goStep(n) {
  [1, 2, 3, 4].forEach((i) => {
    $(`sellStep${i}`).classList.toggle("hidden", i !== n);
    $(`stepDot${i}`).classList.toggle("active", i === n);
  });
}

$("confirmItemBtn").onclick = () => {
  const prod = products.find((p) => p.id === $("sellProductSelect").value);
  const qty = Math.max(1, Number($("sellQty").value || 1));
  if (!prod) return alert("Select a product first.");
  sellDraft.product = prod;
  sellDraft.qty = qty;
  goStep(2);
};

$("backToStep1Btn").onclick = () => goStep(1);
$("backToStep2Btn").onclick = () => goStep(2);

$("toStep3Btn").onclick = () => {
  if (!$("custName").value.trim() || !$("custPhone").value.trim() || !$("custEmail").value.trim()) {
    return alert("Enter customer name, mobile, and email.");
  }
  updatePaymentSummary();
  goStep(3);
};

document.querySelectorAll(".pay-opt").forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll(".pay-opt").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    sellDraft.mode = btn.dataset.mode;
    $("partialBox").classList.toggle("hidden", sellDraft.mode !== "PARTIAL");
    updatePaymentSummary();
  };
});

$("partialPaidInput").oninput = updatePaymentSummary;
$("partialMethod").onchange = updatePaymentSummary;

function updatePaymentSummary() {
  const total = Number(sellDraft.product.sellPrice) * sellDraft.qty;
  let paidNow = 0;
  let payMethod = sellDraft.mode;

  if (sellDraft.mode === "CASH") { paidNow = total; }
  else if (sellDraft.mode === "UPI") { paidNow = total; }
  else if (sellDraft.mode === "CREDIT") { paidNow = 0; }
  else if (sellDraft.mode === "PARTIAL") {
    paidNow = Math.min(total, Math.max(0, Number($("partialPaidInput").value || 0)));
    payMethod = $("partialMethod").value;
  }

  const due = Math.max(0, total - paidNow);
  sellDraft.paidNow = paidNow;
  sellDraft.due = due;

  $("payTotalText").textContent = fmt(total);
  $("payPaidText").textContent = fmt(paidNow);
  $("payDueText").textContent = fmt(due);

  const showQr = paidNow > 0 && payMethod === "UPI" && settings.upiId;
  $("upiBox").classList.toggle("hidden", !showQr);
  if (showQr) {
    const uri = `upi://pay?pa=${encodeURIComponent(settings.upiId)}&pn=${encodeURIComponent(settings.upiName)}&am=${paidNow.toFixed(2)}&cu=INR`;
    $("upiInfoText").textContent = `Pay ${fmt(paidNow)} to ${settings.upiName} (${settings.upiId})`;
    $("qrCodeContainer").innerHTML = "";
    new QRCode($("qrCodeContainer"), { text: uri, width: 170, height: 170 });
  }
}

$("nextIssueCodeBtn").onclick = async () => {
  const total = Number(sellDraft.product.sellPrice) * sellDraft.qty;
  const payMethod = sellDraft.mode === "PARTIAL" ? $("partialMethod").value : sellDraft.mode;
  const utr = $("utrInput").value.trim();

  if (sellDraft.paidNow > 0 && payMethod === "UPI" && !utr) {
    return alert("Enter UTR number for UPI payment.");
  }

  const prod = sellDraft.product;
  const qty = sellDraft.qty;
  const codesSnap = await getDocs(collection(db, "products", prod.id, "codes"));
  const availableDocs = codesSnap.docs.filter((d) => d.data().status === "AVAILABLE").slice(0, qty);

  if (availableDocs.length < qty) {
    return alert(`Only ${availableDocs.length} voucher codes available!`);
  }

  const issuedCodes = [];
  const orderId = `VS-${Date.now()}`;

  await runTransaction(db, async (tx) => {
    for (const d of availableDocs) {
      const ref = doc(db, "products", prod.id, "codes", d.id);
      const snap = await tx.get(ref);
      if (!snap.exists() || snap.data().status !== "AVAILABLE") {
        throw new Error("Code conflict. Please retry.");
      }
      issuedCodes.push(snap.data().code);
      tx.update(ref, { status: "SOLD", orderId, soldAt: serverTimestamp() });
    }
  });

  const payments = sellDraft.paidNow > 0
    ? [{ mode: payMethod, amount: sellDraft.paidNow, utr, at: new Date().toISOString() }]
    : [];

  const profit = (Number(prod.sellPrice) - Number(prod.buyPrice || 0)) * qty;

  const saleRecord = {
    orderId,
    productId: prod.id,
    appName: prod.appName,
    amount: prod.amount,
    qty,
    total,
    paid: sellDraft.paidNow,
    due: sellDraft.due,
    profit,
    paymentMode: sellDraft.mode,
    payments,
    codes: issuedCodes,
    customerName: $("custName").value.trim(),
    customerPhone: $("custPhone").value.trim(),
    customerEmail: $("custEmail").value.trim(),
    sellerEmail: currentUser.email,
    createdAt: serverTimestamp()
  };

  await addDoc(collection(db, "sales"), saleRecord);

  // Send auto email via Apps Script
  let emailMsg = "Email URL not configured.";
  if (settings.mailUrl) {
    try {
      await fetch(settings.mailUrl, {
        method: "POST",
        mode: "no-cors",
        body: JSON.stringify({
          orderId,
          customerName: saleRecord.customerName,
          email: saleRecord.customerEmail,
          total,
          paid: saleRecord.paid,
          due: saleRecord.due,
          paymentMode: `${sellDraft.mode}${utr ? " | UTR: " + utr : ""}`,
          codes: issuedCodes.map((c) => ({ app: prod.appName, amount: prod.amount, code: c }))
        })
      });
      emailMsg = `Voucher sent to ${saleRecord.customerEmail}`;
    } catch {
      emailMsg = "Email send failed (check Apps Script URL).";
    }
  }

  $("emailStatusText").textContent = emailMsg;
  $("issuedCodesBox").innerHTML = issuedCodes.map((c) => `
    <div class="code-item">
      <strong>${c}</strong>
      <button class="btn small primary" onclick="navigator.clipboard.writeText('${c}')">Copy</button>
    </div>
  `).join("");

  goStep(4);
  await refreshAll();
};

$("newSaleBtn").onclick = () => {
  $("custName").value = "";
  $("custPhone").value = "";
  $("custEmail").value = "";
  $("utrInput").value = "";
  $("partialPaidInput").value = "";
  $("sellQty").value = "1";
  goStep(1);
};

// HISTORY & DUE COLLECT
$("filterAllBtn").onclick = () => renderHistory("ALL");
$("filterDueBtn").onclick = () => renderHistory("DUE");

function renderHistory(filter) {
  const visible = currentRole === "admin"
    ? sales
    : sales.filter((s) => s.sellerEmail === currentUser.email);
  const rows = filter === "DUE" ? visible.filter((s) => Number(s.due || 0) > 0) : visible;

  $("historyList").innerHTML = rows.map((s) => `
    <div class="list-item">
      <div class="row" style="justify-content:space-between">
        <strong>${s.customerName} (${s.customerPhone})</strong>
        <span>${fmt(s.total)}</span>
      </div>
      <div class="muted">${s.appName} ₹${s.amount} × ${s.qty} | Paid: ${fmt(s.paid)} | Due: <span class="red">${fmt(s.due)}</span></div>
      <div class="muted">Codes: ${(s.codes || []).join(", ")}</div>
      ${Number(s.due || 0) > 0 ? `<button class="btn small primary mt" data-due-id="${s.id}">Collect Due</button>` : ""}
    </div>
  `).join("") || `<div class="muted">No records found.</div>`;

  document.querySelectorAll("[data-due-id]").forEach((btn) => {
    btn.onclick = () => openDueModal(btn.dataset.dueId);
  });
}

function openDueModal(saleId) {
  activeDueSale = sales.find((s) => s.id === saleId);
  if (!activeDueSale) return;
  $("dueModalInfo").textContent = `${activeDueSale.customerName} — Pending Due: ${fmt(activeDueSale.due)}`;
  $("dueCollectAmount").value = activeDueSale.due;
  $("dueCollectUtr").value = "";
  $("dueModal").classList.remove("hidden");
}

$("closeDueModalBtn").onclick = () => $("dueModal").classList.add("hidden");

$("confirmDueBtn").onclick = async () => {
  if (!activeDueSale) return;
  const collectAmt = Math.min(Number(activeDueSale.due), Math.max(0, Number($("dueCollectAmount").value || 0)));
  const mode = $("dueCollectMode").value;
  const utr = $("dueCollectUtr").value.trim();
  if (!collectAmt) return;
  if (mode === "UPI" && !utr) return alert("Enter UTR for UPI due collection.");

  const nextPaid = Number(activeDueSale.paid || 0) + collectAmt;
  const nextDue = Math.max(0, Number(activeDueSale.due || 0) - collectAmt);
  const nextPayments = [...(activeDueSale.payments || []), { mode, amount: collectAmt, utr, at: new Date().toISOString() }];

  await updateDoc(doc(db, "sales", activeDueSale.id), {
    paid: nextPaid,
    due: nextDue,
    payments: nextPayments
  });

  $("dueModal").classList.add("hidden");
  await refreshAll();
};
