/**
 * ============================================
 * BOT TELEGRAM - WISE VCC (Multi-User + Admin)
 * ============================================
 * 
 * SISTEM:
 * - ADMIN: Login Wise, approve/reject request, kelola user
 * - USER: Request approve transaksi, lihat status request
 * 
 * ALUR:
 * 1. Admin /login → login ke Wise
 * 2. Admin /otp <kode> → input OTP
 * 3. User /request <nominal> <deskripsi> → minta approve
 * 4. Admin terima notifikasi → [Approve] / [Reject]
 * 5. Jika approve → Bot approve di Wise
 * 6. User terima notifikasi hasilnya
 * 
 * ROLE:
 * - ADMIN: Full control (login, approve, reject, kelola user)
 * - USER: Request approve, lihat status, lihat history
 * ============================================
 */

require("dotenv").config();
const TelegramBot = require("node-telegram-bot-api");
const axios = require("axios");
const { CookieJar } = require("tough-cookie");
const { wrapper } = require("axios-cookiejar-support");
const fs = require("fs");
const path = require("path");

// ============================================
// KONFIGURASI
// ============================================
const TOKEN = process.env.BOT_TOKEN;
const ADMIN_CHAT_ID = process.env.ADMIN_CHAT_ID;
const WISE_EMAIL = process.env.WISE_EMAIL;
const WISE_PASSWORD = process.env.WISE_PASSWORD;

const bot = new TelegramBot(TOKEN, { polling: true });

// ============================================
// DATABASE FILE (JSON sederhana)
// ============================================
const DB_PATH = path.join(__dirname, "../data");
const USERS_FILE = path.join(DB_PATH, "users.json");
const REQUESTS_FILE = path.join(DB_PATH, "requests.json");
const SETTINGS_FILE = path.join(DB_PATH, "settings.json");

if (!fs.existsSync(DB_PATH)) fs.mkdirSync(DB_PATH, { recursive: true });

function loadDB(file, defaultData) {
  try { if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf-8")); } catch (e) {}
  return defaultData;
}
function saveDB(file, data) { fs.writeFileSync(file, JSON.stringify(data, null, 2)); }

let users = loadDB(USERS_FILE, {});
let requests = loadDB(REQUESTS_FILE, []);
let settings = loadDB(SETTINGS_FILE, {
  maxRequestPerDay: 10,
  maxAmountPerRequest: 500,
  autoRejectAbove: 1000,
  allowNewRegistration: true,
  notifyAdminOnRegister: true,
  maintenanceMode: false,
});

// ============================================
// SESSION & HTTP CLIENT
// ============================================
const cookieJar = new CookieJar();
const client = wrapper(axios.create({
  jar: cookieJar,
  withCredentials: true,
  headers: {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    Accept: "application/json",
    Origin: "https://wise.com",
    Referer: "https://wise.com/",
  },
}));

let sessionState = {
  isLoggedIn: false,
  accessToken: null,
  refreshToken: null,
  profileId: null,
  loginStep: null,
  pollingInterval: null,
};

// ============================================
// ROLE & ACCESS CONTROL
// ============================================
function isAdmin(chatId) { return chatId.toString() === ADMIN_CHAT_ID; }
function getUser(chatId) { return users[chatId.toString()] || null; }
function isApprovedUser(chatId) { const u = getUser(chatId); return u && u.status === "approved"; }

function checkAccess(msg, role = "user") {
  const chatId = msg.chat.id;
  if (role === "admin") {
    if (!isAdmin(chatId)) { bot.sendMessage(chatId, "⛔ Hanya admin."); return false; }
    return true;
  }
  if (role === "user") {
    if (isAdmin(chatId)) return true;
    if (!isApprovedUser(chatId)) { bot.sendMessage(chatId, "⛔ Belum terdaftar. Ketik /register"); return false; }
    return true;
  }
  return false;
}



// ============================================
// WISE API HELPERS
// ============================================
async function wiseAuthRequest(method, endpoint, data = null) {
  if (!sessionState.isLoggedIn || !sessionState.accessToken) {
    return { success: false, error: { message: "Belum login." } };
  }
  try {
    const config = {
      method, url: `https://wise.com/gateway${endpoint}`,
      headers: { Authorization: `Bearer ${sessionState.accessToken}`, "Content-Type": "application/json" },
    };
    if (data) config.data = data;
    const response = await client(config);
    return { success: true, data: response.data };
  } catch (error) {
    if (error.response?.status === 401) {
      const refreshed = await refreshSession();
      if (refreshed) return wiseAuthRequest(method, endpoint, data);
    }
    return { success: false, error: error.response?.data || { message: error.message } };
  }
}

async function refreshSession() {
  try {
    const response = await client.post(
      "https://wise.com/gateway/v1/oauth/token",
      `grant_type=refresh_token&refresh_token=${sessionState.refreshToken}`,
      { headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: "Basic " + Buffer.from("wise-client:").toString("base64") } }
    );
    sessionState.accessToken = response.data.access_token;
    sessionState.refreshToken = response.data.refresh_token;
    return true;
  } catch (e) { sessionState.isLoggedIn = false; return false; }
}

async function getProfile(chatId) {
  const result = await wiseAuthRequest("GET", "/v2/profiles");
  if (result.success && result.data.length > 0) {
    sessionState.profileId = result.data[0].id;
    await bot.sendMessage(chatId, `👤 Profile: ${result.data[0].fullName}\n🆔 ID: ${result.data[0].id}`);
  }
}

// ============================================
// ADMIN: LOGIN & OTP
// ============================================
bot.onText(/\/login/, async (msg) => {
  if (!checkAccess(msg, "admin")) return;
  const chatId = msg.chat.id;
  await bot.sendMessage(chatId, "⏳ Memulai login ke Wise...");

  try {
    const response = await client.post(
      "https://wise.com/gateway/v1/oauth/token",
      `grant_type=password&username=${encodeURIComponent(WISE_EMAIL)}&password=${encodeURIComponent(WISE_PASSWORD)}`,
      { headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: "Basic " + Buffer.from("wise-client:").toString("base64") } }
    );
    if (response.data.access_token) {
      sessionState.accessToken = response.data.access_token;
      sessionState.refreshToken = response.data.refresh_token;
      sessionState.isLoggedIn = true;
      sessionState.loginStep = "logged_in";
      await bot.sendMessage(chatId, "✅ Login berhasil!");
      await getProfile(chatId);
    }
  } catch (error) {
    if (error.response?.status === 403 || error.response?.data?.error === "otp_required") {
      sessionState.loginStep = "waiting_otp";
      await bot.sendMessage(chatId, `🔐 *OTP DIPERLUKAN*\n\nCek email/SMS.\nKetik: /otp <kode>`, { parse_mode: "Markdown" });
    } else {
      await bot.sendMessage(chatId, `❌ Login gagal: ${error.response?.data?.message || error.message}`);
    }
  }
});

bot.onText(/\/otp (.+)/, async (msg, match) => {
  if (!checkAccess(msg, "admin")) return;
  const chatId = msg.chat.id;
  const otpCode = match[1].trim();

  if (sessionState.loginStep !== "waiting_otp") {
    await bot.sendMessage(chatId, "⚠️ Tidak ada login yang menunggu OTP.");
    return;
  }

  await bot.sendMessage(chatId, "⏳ Mengirim OTP...");
  try {
    const response = await client.post(
      "https://wise.com/gateway/v1/oauth/token",
      `grant_type=password&username=${encodeURIComponent(WISE_EMAIL)}&password=${encodeURIComponent(WISE_PASSWORD)}&otp=${otpCode}`,
      { headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: "Basic " + Buffer.from("wise-client:").toString("base64") } }
    );
    if (response.data.access_token) {
      sessionState.accessToken = response.data.access_token;
      sessionState.refreshToken = response.data.refresh_token;
      sessionState.isLoggedIn = true;
      sessionState.loginStep = "logged_in";
      await bot.sendMessage(chatId, "✅ *LOGIN BERHASIL!*", { parse_mode: "Markdown" });
      await getProfile(chatId);
    }
  } catch (error) {
    await bot.sendMessage(chatId, `❌ OTP gagal. Coba /login ulang.`);
    sessionState.loginStep = null;
  }
});



// ============================================
// USER: REGISTER
// ============================================
bot.onText(/\/register/, async (msg) => {
  const chatId = msg.chat.id.toString();
  if (isAdmin(msg.chat.id)) { await bot.sendMessage(msg.chat.id, "👑 Kamu admin."); return; }
  if (!settings.allowNewRegistration) { await bot.sendMessage(msg.chat.id, "🚫 Registrasi ditutup."); return; }

  if (users[chatId]) {
    const s = users[chatId].status;
    if (s === "approved") await bot.sendMessage(msg.chat.id, "✅ Sudah terdaftar.");
    else if (s === "pending") await bot.sendMessage(msg.chat.id, "⏳ Menunggu approve admin.");
    else if (s === "blocked") await bot.sendMessage(msg.chat.id, "🚫 Diblokir.");
    return;
  }

  users[chatId] = {
    chatId, username: msg.from.username || null,
    firstName: msg.from.first_name, lastName: msg.from.last_name || "",
    status: "pending", registeredAt: new Date().toISOString(),
    requestCount: 0, lastRequestDate: null,
  };
  saveDB(USERS_FILE, users);
  await bot.sendMessage(msg.chat.id, `✅ *Registrasi Berhasil!*\nStatus: ⏳ Menunggu admin.`, { parse_mode: "Markdown" });

  if (settings.notifyAdminOnRegister) {
    const kb = { reply_markup: { inline_keyboard: [
      [{ text: "✅ Approve", callback_data: `user_approve_${chatId}` }, { text: "❌ Block", callback_data: `user_block_${chatId}` }],
    ]}};
    await bot.sendMessage(ADMIN_CHAT_ID,
      `👤 *USER BARU*\n\n${msg.from.first_name} (@${msg.from.username || "N/A"})\nID: \`${chatId}\``,
      { parse_mode: "Markdown", ...kb }
    );
  }
});

// ============================================
// USER: REQUEST APPROVE TRANSAKSI
// ============================================
bot.onText(/\/request (\d+\.?\d*)\s+(.+)/, async (msg, match) => {
  if (!checkAccess(msg, "user")) return;
  const chatId = msg.chat.id.toString();
  const nominal = parseFloat(match[1]);
  const deskripsi = match[2];

  if (settings.maintenanceMode && !isAdmin(msg.chat.id)) {
    await bot.sendMessage(msg.chat.id, "🔧 Bot sedang maintenance."); return;
  }
  if (nominal > settings.autoRejectAbove) {
    await bot.sendMessage(msg.chat.id, `❌ Nominal $${nominal} melebihi batas ($${settings.autoRejectAbove}).`); return;
  }

  // Rate limit
  const user = users[chatId];
  if (user) {
    const today = new Date().toDateString();
    if (user.lastRequestDate !== today) { user.requestCount = 0; user.lastRequestDate = today; }
    if (user.requestCount >= settings.maxRequestPerDay) {
      await bot.sendMessage(msg.chat.id, `❌ Batas harian tercapai (${settings.maxRequestPerDay}x).`); return;
    }
  }

  const requestId = `REQ-${Date.now()}-${Math.random().toString(36).substr(2, 4).toUpperCase()}`;
  const newRequest = {
    id: requestId, userId: chatId,
    userName: msg.from.first_name + " " + (msg.from.last_name || ""),
    userUsername: msg.from.username || null,
    nominal, currency: "USD", deskripsi,
    status: "pending", createdAt: new Date().toISOString(),
    processedAt: null, processedBy: null, rejectReason: null,
  };

  requests.push(newRequest);
  saveDB(REQUESTS_FILE, requests);
  if (user) { user.requestCount++; saveDB(USERS_FILE, users); }

  await bot.sendMessage(msg.chat.id,
    `📤 *REQUEST TERKIRIM*\n\n🆔 \`${requestId}\`\n💰 $${nominal}\n📝 ${deskripsi}\n⏳ Menunggu admin`,
    { parse_mode: "Markdown" }
  );

  // Kirim ke admin
  const kb = { reply_markup: { inline_keyboard: [
    [{ text: "✅ APPROVE", callback_data: `req_approve_${requestId}` }, { text: "❌ REJECT", callback_data: `req_reject_${requestId}` }],
    [{ text: "🚫 Reject + Alasan", callback_data: `req_rejectreason_${requestId}` }, { text: "👤 Info User", callback_data: `req_userinfo_${chatId}` }],
  ]}};

  await bot.sendMessage(ADMIN_CHAT_ID,
    `🔔 *REQUEST BARU*\n\n👤 ${msg.from.first_name} (@${msg.from.username || "N/A"})\n🆔 \`${requestId}\`\n💰 *$${nominal}*\n📝 ${deskripsi}\n📅 ${new Date().toLocaleString("id-ID")}`,
    { parse_mode: "Markdown", ...kb }
  );
});

bot.onText(/^\/request$/, (msg) => {
  bot.sendMessage(msg.chat.id, `⚠️ Format: /request <nominal> <deskripsi>\nContoh: /request 15 Netflix`);
});



// ============================================
// ADMIN: USER MANAGEMENT
// ============================================
bot.onText(/\/users/, async (msg) => {
  if (!checkAccess(msg, "admin")) return;
  const userList = Object.values(users);
  if (userList.length === 0) { await bot.sendMessage(msg.chat.id, "📋 Belum ada user."); return; }

  const emoji = { approved: "🟢", pending: "⏳", blocked: "🔴" };
  let pesan = `👥 *USER (${userList.length})*\n\n`;
  userList.forEach((u, i) => {
    pesan += `${i + 1}. ${emoji[u.status]} *${u.firstName}* @${u.username || "N/A"}\n   ID: \`${u.chatId}\` | ${u.status}\n\n`;
  });
  await bot.sendMessage(msg.chat.id, pesan, { parse_mode: "Markdown" });
});

bot.onText(/\/approveuser (.+)/, async (msg, match) => {
  if (!checkAccess(msg, "admin")) return;
  const id = match[1].trim();
  if (!users[id]) { await bot.sendMessage(msg.chat.id, "❌ User tidak ditemukan."); return; }
  users[id].status = "approved"; saveDB(USERS_FILE, users);
  await bot.sendMessage(msg.chat.id, `✅ ${users[id].firstName} di-approve.`);
  await bot.sendMessage(id, `🎉 Akunmu sudah di-approve! Ketik /help`);
});

bot.onText(/\/blockuser (.+)/, async (msg, match) => {
  if (!checkAccess(msg, "admin")) return;
  const id = match[1].trim();
  if (!users[id]) { await bot.sendMessage(msg.chat.id, "❌ User tidak ditemukan."); return; }
  users[id].status = "blocked"; saveDB(USERS_FILE, users);
  await bot.sendMessage(msg.chat.id, `🔴 ${users[id].firstName} diblokir.`);
  await bot.sendMessage(id, `🚫 Akun diblokir.`);
});

bot.onText(/\/unblockuser (.+)/, async (msg, match) => {
  if (!checkAccess(msg, "admin")) return;
  const id = match[1].trim();
  if (!users[id]) { await bot.sendMessage(msg.chat.id, "❌ Tidak ditemukan."); return; }
  users[id].status = "approved"; saveDB(USERS_FILE, users);
  await bot.sendMessage(msg.chat.id, `✅ ${users[id].firstName} di-unblock.`);
  await bot.sendMessage(id, `✅ Akun aktif kembali.`);
});

bot.onText(/\/removeuser (.+)/, async (msg, match) => {
  if (!checkAccess(msg, "admin")) return;
  const id = match[1].trim();
  if (!users[id]) { await bot.sendMessage(msg.chat.id, "❌ Tidak ditemukan."); return; }
  const nama = users[id].firstName;
  delete users[id]; saveDB(USERS_FILE, users);
  await bot.sendMessage(msg.chat.id, `🗑️ ${nama} dihapus.`);
});

// ============================================
// ADMIN: REQUEST MANAGEMENT (via command)
// ============================================
bot.onText(/\/pending/, async (msg) => {
  if (!checkAccess(msg, "admin")) return;
  const pendingReqs = requests.filter((r) => r.status === "pending");
  if (pendingReqs.length === 0) { await bot.sendMessage(msg.chat.id, "✅ Tidak ada pending."); return; }

  let pesan = `⏳ *PENDING (${pendingReqs.length})*\n\n`;
  pendingReqs.forEach((r) => {
    pesan += `🆔 \`${r.id}\`\n👤 ${r.userName}\n💰 $${r.nominal} - ${r.deskripsi}\n\n`;
  });
  pesan += `Approve: /approvereq <id>\nReject: /rejectreq <id> <alasan>`;
  await bot.sendMessage(msg.chat.id, pesan, { parse_mode: "Markdown" });
});

bot.onText(/\/approvereq (.+)/, async (msg, match) => {
  if (!checkAccess(msg, "admin")) return;
  const req = requests.find((r) => r.id === match[1].trim());
  if (!req) { await bot.sendMessage(msg.chat.id, "❌ Tidak ditemukan."); return; }
  if (req.status !== "pending") { await bot.sendMessage(msg.chat.id, `⚠️ Sudah: ${req.status}`); return; }

  req.status = "approved"; req.processedAt = new Date().toISOString(); req.processedBy = "admin";
  saveDB(REQUESTS_FILE, requests);
  await bot.sendMessage(msg.chat.id, `✅ \`${req.id}\` APPROVED.`, { parse_mode: "Markdown" });
  await bot.sendMessage(req.userId, `✅ *APPROVED!*\n\n🆔 \`${req.id}\`\n💰 $${req.nominal} - ${req.deskripsi}`, { parse_mode: "Markdown" });
});

bot.onText(/\/rejectreq (\S+)\s+(.+)/, async (msg, match) => {
  if (!checkAccess(msg, "admin")) return;
  const req = requests.find((r) => r.id === match[1].trim());
  if (!req) { await bot.sendMessage(msg.chat.id, "❌ Tidak ditemukan."); return; }
  if (req.status !== "pending") { await bot.sendMessage(msg.chat.id, `⚠️ Sudah: ${req.status}`); return; }

  req.status = "rejected"; req.processedAt = new Date().toISOString();
  req.processedBy = "admin"; req.rejectReason = match[2];
  saveDB(REQUESTS_FILE, requests);
  await bot.sendMessage(msg.chat.id, `❌ \`${req.id}\` REJECTED.`, { parse_mode: "Markdown" });
  await bot.sendMessage(req.userId, `❌ *DITOLAK*\n\n🆔 \`${req.id}\`\n💰 $${req.nominal}\n💬 Alasan: ${match[2]}`, { parse_mode: "Markdown" });
});



// ============================================
// USER: STATUS & HISTORY
// ============================================
bot.onText(/\/mystatus/, async (msg) => {
  if (!checkAccess(msg, "user")) return;
  const chatId = msg.chat.id.toString();
  const myReqs = requests.filter((r) => r.userId === chatId).slice(-5).reverse();
  if (myReqs.length === 0) { await bot.sendMessage(msg.chat.id, "📋 Belum ada request."); return; }

  const emoji = { pending: "⏳", approved: "✅", rejected: "❌" };
  let pesan = `📋 *REQUEST TERAKHIR*\n\n`;
  myReqs.forEach((r, i) => {
    pesan += `${i + 1}. ${emoji[r.status]} \`${r.id}\`\n   $${r.nominal} - ${r.deskripsi}\n`;
    if (r.rejectReason) pesan += `   💬 ${r.rejectReason}\n`;
    pesan += `\n`;
  });
  await bot.sendMessage(msg.chat.id, pesan, { parse_mode: "Markdown" });
});

// ============================================
// ADMIN: SETTINGS
// ============================================
bot.onText(/\/settings/, async (msg) => {
  if (!checkAccess(msg, "admin")) return;
  const kb = { reply_markup: { inline_keyboard: [
    [{ text: `${settings.allowNewRegistration ? "🟢" : "🔴"} Registrasi`, callback_data: "set_toggle_registration" }],
    [{ text: `${settings.maintenanceMode ? "🔧" : "🟢"} Maintenance`, callback_data: "set_toggle_maintenance" }],
    [{ text: `${settings.notifyAdminOnRegister ? "🔔" : "🔕"} Notif Register`, callback_data: "set_toggle_notify" }],
  ]}};

  await bot.sendMessage(msg.chat.id,
    `⚙️ *SETTINGS*\n\n` +
    `📊 Max request/hari: ${settings.maxRequestPerDay}\n` +
    `💰 Max nominal: $${settings.maxAmountPerRequest}\n` +
    `🚫 Auto-reject: $${settings.autoRejectAbove}\n\n` +
    `Ubah via:\n/setmaxreq <n>\n/setmaxamount <n>\n/setautoreject <n>`,
    { parse_mode: "Markdown", ...kb }
  );
});

bot.onText(/\/setmaxreq (\d+)/, async (msg, match) => {
  if (!checkAccess(msg, "admin")) return;
  settings.maxRequestPerDay = parseInt(match[1]); saveDB(SETTINGS_FILE, settings);
  await bot.sendMessage(msg.chat.id, `✅ Max request/hari: ${settings.maxRequestPerDay}`);
});

bot.onText(/\/setmaxamount (\d+)/, async (msg, match) => {
  if (!checkAccess(msg, "admin")) return;
  settings.maxAmountPerRequest = parseInt(match[1]); saveDB(SETTINGS_FILE, settings);
  await bot.sendMessage(msg.chat.id, `✅ Max nominal: $${settings.maxAmountPerRequest}`);
});

bot.onText(/\/setautoreject (\d+)/, async (msg, match) => {
  if (!checkAccess(msg, "admin")) return;
  settings.autoRejectAbove = parseInt(match[1]); saveDB(SETTINGS_FILE, settings);
  await bot.sendMessage(msg.chat.id, `✅ Auto-reject: $${settings.autoRejectAbove}`);
});



// ============================================
// CALLBACK HANDLER (Inline Keyboard Buttons)
// ============================================
let rejectReasonState = {};

bot.on("callback_query", async (query) => {
  const chatId = query.message.chat.id;
  const data = query.data;

  // ─── SETTINGS TOGGLES ───
  if (data === "set_toggle_registration" && isAdmin(chatId)) {
    settings.allowNewRegistration = !settings.allowNewRegistration; saveDB(SETTINGS_FILE, settings);
    await bot.sendMessage(chatId, `Registrasi: ${settings.allowNewRegistration ? "🟢 BUKA" : "🔴 TUTUP"}`);
  }
  if (data === "set_toggle_maintenance" && isAdmin(chatId)) {
    settings.maintenanceMode = !settings.maintenanceMode; saveDB(SETTINGS_FILE, settings);
    await bot.sendMessage(chatId, `Maintenance: ${settings.maintenanceMode ? "🔧 ON" : "🟢 OFF"}`);
  }
  if (data === "set_toggle_notify" && isAdmin(chatId)) {
    settings.notifyAdminOnRegister = !settings.notifyAdminOnRegister; saveDB(SETTINGS_FILE, settings);
    await bot.sendMessage(chatId, `Notif: ${settings.notifyAdminOnRegister ? "🔔 ON" : "🔕 OFF"}`);
  }

  // ─── USER APPROVE/BLOCK ───
  if (data.startsWith("user_approve_") && isAdmin(chatId)) {
    const id = data.replace("user_approve_", "");
    if (users[id]) { users[id].status = "approved"; saveDB(USERS_FILE, users);
      await bot.sendMessage(chatId, `✅ ${users[id].firstName} di-approve.`);
      await bot.sendMessage(id, `🎉 Akunmu di-approve! Ketik /help`);
    }
  }
  if (data.startsWith("user_block_") && isAdmin(chatId)) {
    const id = data.replace("user_block_", "");
    if (users[id]) { users[id].status = "blocked"; saveDB(USERS_FILE, users);
      await bot.sendMessage(chatId, `🔴 ${users[id].firstName} diblokir.`);
      await bot.sendMessage(id, `🚫 Registrasi ditolak.`);
    }
  }

  // ─── REQUEST APPROVE ───
  if (data.startsWith("req_approve_") && isAdmin(chatId)) {
    const reqId = data.replace("req_approve_", "");
    const req = requests.find((r) => r.id === reqId);
    if (!req) { await bot.sendMessage(chatId, "❌ Tidak ditemukan."); }
    else if (req.status !== "pending") { await bot.sendMessage(chatId, `⚠️ Sudah: ${req.status}`); }
    else {
      req.status = "approved"; req.processedAt = new Date().toISOString(); req.processedBy = "admin";
      saveDB(REQUESTS_FILE, requests);

      // Attempt Wise API approve if connected
      if (sessionState.isLoggedIn) {
        await wiseAuthRequest("POST", `/v1/profiles/${sessionState.profileId}/cards/transactions/approve`,
          { amount: req.nominal, currency: req.currency, description: req.deskripsi }
        );
      }

      await bot.sendMessage(chatId, `✅ *APPROVED* \`${reqId}\`\n${req.userName} - $${req.nominal}`, { parse_mode: "Markdown" });
      await bot.sendMessage(req.userId,
        `✅ *REQUEST DI-APPROVE!*\n\n🆔 \`${reqId}\`\n💰 $${req.nominal} - ${req.deskripsi}\n📅 ${new Date().toLocaleString("id-ID")}`,
        { parse_mode: "Markdown" }
      );
    }
  }

  // ─── REQUEST REJECT (tanpa alasan) ───
  if (data.startsWith("req_reject_") && !data.startsWith("req_rejectreason_") && isAdmin(chatId)) {
    const reqId = data.replace("req_reject_", "");
    const req = requests.find((r) => r.id === reqId);
    if (!req) { await bot.sendMessage(chatId, "❌ Tidak ditemukan."); }
    else if (req.status !== "pending") { await bot.sendMessage(chatId, `⚠️ Sudah: ${req.status}`); }
    else {
      req.status = "rejected"; req.processedAt = new Date().toISOString();
      req.processedBy = "admin"; req.rejectReason = "Ditolak oleh admin.";
      saveDB(REQUESTS_FILE, requests);
      await bot.sendMessage(chatId, `❌ \`${reqId}\` REJECTED.`, { parse_mode: "Markdown" });
      await bot.sendMessage(req.userId,
        `❌ *REQUEST DITOLAK*\n\n🆔 \`${reqId}\`\n💰 $${req.nominal} - ${req.deskripsi}`,
        { parse_mode: "Markdown" }
      );
    }
  }

  // ─── REQUEST REJECT + ALASAN ───
  if (data.startsWith("req_rejectreason_") && isAdmin(chatId)) {
    const reqId = data.replace("req_rejectreason_", "");
    rejectReasonState[chatId] = reqId;
    await bot.sendMessage(chatId, `📝 Ketik alasan reject untuk \`${reqId}\`:`, { parse_mode: "Markdown" });
  }

  // ─── USER INFO ───
  if (data.startsWith("req_userinfo_") && isAdmin(chatId)) {
    const id = data.replace("req_userinfo_", "");
    const u = users[id];
    if (u) {
      const userReqs = requests.filter((r) => r.userId === id);
      await bot.sendMessage(chatId,
        `👤 *${u.firstName}* @${u.username || "N/A"}\nStatus: ${u.status}\nTotal request: ${userReqs.length}\n✅ ${userReqs.filter(r => r.status === "approved").length} | ❌ ${userReqs.filter(r => r.status === "rejected").length}`,
        { parse_mode: "Markdown" }
      );
    }
  }

  await bot.answerCallbackQuery(query.id);
});

// ─── Handle reject reason (pesan biasa setelah tombol) ───
bot.on("message", async (msg) => {
  if (!msg.text || msg.text.startsWith("/")) return;
  const chatId = msg.chat.id.toString();

  if (isAdmin(msg.chat.id) && rejectReasonState[chatId]) {
    const reqId = rejectReasonState[chatId];
    const req = requests.find((r) => r.id === reqId);
    if (req && req.status === "pending") {
      req.status = "rejected"; req.processedAt = new Date().toISOString();
      req.processedBy = "admin"; req.rejectReason = msg.text;
      saveDB(REQUESTS_FILE, requests);
      await bot.sendMessage(msg.chat.id, `❌ \`${reqId}\` REJECTED.\nAlasan: ${msg.text}`, { parse_mode: "Markdown" });
      await bot.sendMessage(req.userId,
        `❌ *DITOLAK*\n\n🆔 \`${reqId}\`\n💰 $${req.nominal} - ${req.deskripsi}\n\n💬 *Alasan:* ${msg.text}`,
        { parse_mode: "Markdown" }
      );
    }
    delete rejectReasonState[chatId];
  }
});



// ============================================
// /start - MENU (beda untuk admin & user)
// ============================================
bot.onText(/\/start/, async (msg) => {
  const chatId = msg.chat.id;

  if (isAdmin(chatId)) {
    const pending = requests.filter((r) => r.status === "pending").length;
    const kb = { reply_markup: { inline_keyboard: [
      [{ text: `⏳ Pending (${pending})`, callback_data: "admin_pending" }, { text: `👥 Users`, callback_data: "admin_users" }],
      [{ text: "🔑 Login Wise", callback_data: "admin_login" }, { text: "⚙️ Settings", callback_data: "admin_settings" }],
    ]}};
    await bot.sendMessage(chatId,
      `👑 *ADMIN*\n\nWise: ${sessionState.isLoggedIn ? "🟢" : "🔴"} | Pending: ${pending}`,
      { parse_mode: "Markdown", ...kb }
    );
  } else if (isApprovedUser(chatId)) {
    const kb = { reply_markup: { inline_keyboard: [
      [{ text: "📤 Request Baru", callback_data: "user_newrequest" }],
      [{ text: "📋 Status", callback_data: "user_mystatus" }, { text: "ℹ️ Help", callback_data: "user_help" }],
    ]}};
    await bot.sendMessage(chatId, `Halo ${msg.from.first_name}! 👋\nPilih menu:`, kb);
  } else {
    await bot.sendMessage(chatId, `👋 Selamat datang!\nKetik /register untuk mendaftar.`);
  }
});

// ============================================
// /help
// ============================================
bot.onText(/\/help/, async (msg) => {
  const chatId = msg.chat.id;
  if (isAdmin(chatId)) {
    await bot.sendMessage(chatId,
      `👑 *ADMIN*\n\n` +
      `🔑 /login, /otp <kode>, /session, /logout\n` +
      `📋 /pending, /approvereq <id>, /rejectreq <id> <alasan>\n` +
      `👥 /users, /approveuser <id>, /blockuser <id>, /unblockuser <id>\n` +
      `⚙️ /settings, /setmaxreq, /setmaxamount, /setautoreject`,
      { parse_mode: "Markdown" }
    );
  } else {
    await bot.sendMessage(chatId,
      `📖 *PERINTAH*\n\n/register - Daftar\n/request <nominal> <desc> - Minta approve\n/mystatus - Status request\n\nContoh: /request 15 Netflix`,
      { parse_mode: "Markdown" }
    );
  }
});

bot.onText(/\/session/, async (msg) => {
  if (!checkAccess(msg, "admin")) return;
  await bot.sendMessage(msg.chat.id,
    `📊 Wise: ${sessionState.isLoggedIn ? "🟢" : "🔴"} | Profile: ${sessionState.profileId || "N/A"}`);
});

bot.onText(/\/logout/, async (msg) => {
  if (!checkAccess(msg, "admin")) return;
  sessionState = { isLoggedIn: false, accessToken: null, refreshToken: null, profileId: null, loginStep: null, pollingInterval: null };
  await bot.sendMessage(msg.chat.id, "👋 Logout. Session dihapus.");
});

// ============================================
// START
// ============================================
console.log("🏦 Wise VCC Bot (Multi-User) berjalan...");
console.log(`👑 Admin: ${ADMIN_CHAT_ID}`);
console.log("Ketik /start di Telegram.");
