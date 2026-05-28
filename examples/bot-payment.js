/**
 * BOT TELEGRAM - PAYMENT (QRIS & CEK STATUS)
 * Menggunakan Midtrans API
 * Docs: https://docs.midtrans.com
 */

require("dotenv").config();
const TelegramBot = require("node-telegram-bot-api");
const axios = require("axios");

const TOKEN = process.env.BOT_TOKEN;
const MIDTRANS_SERVER_KEY = process.env.MIDTRANS_SERVER_KEY;
const MIDTRANS_IS_PRODUCTION = process.env.MIDTRANS_IS_PRODUCTION === "true";
const MIDTRANS_BASE_URL = MIDTRANS_IS_PRODUCTION
  ? "https://api.midtrans.com"
  : "https://api.sandbox.midtrans.com";
const MIDTRANS_AUTH = Buffer.from(MIDTRANS_SERVER_KEY + ":").toString("base64");

const bot = new TelegramBot(TOKEN, { polling: true });

async function midtransRequest(method, endpoint, data = null) {
  try {
    const config = {
      method, url: `${MIDTRANS_BASE_URL}${endpoint}`,
      headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: `Basic ${MIDTRANS_AUTH}` },
    };
    if (data) config.data = data;
    const response = await axios(config);
    return { success: true, data: response.data };
  } catch (error) {
    return { success: false, error: error.response?.data || { message: error.message } };
  }
}

function generateOrderId() {
  return `TRX-${Date.now()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
}

// /qris <nominal> <deskripsi> - Generate QRIS Dinamis
bot.onText(/\/qris (\d+)\s*(.*)/, async (msg, match) => {
  const chatId = msg.chat.id;
  const nominal = parseInt(match[1]);
  const deskripsi = match[2] || "Pembayaran QRIS";

  if (nominal < 1000) { await bot.sendMessage(chatId, "❌ Nominal minimal Rp 1.000"); return; }
  await bot.sendMessage(chatId, `⏳ Membuat QRIS Rp ${nominal.toLocaleString("id-ID")}...`);

  const orderId = generateOrderId();
  const payload = {
    payment_type: "qris",
    transaction_details: { order_id: orderId, gross_amount: nominal },
    item_details: [{ id: "item-1", price: nominal, quantity: 1, name: deskripsi }],
    custom_expiry: { expiry_duration: 15, unit: "minute" },
  };

  const result = await midtransRequest("POST", "/v2/charge", payload);
  if (!result.success) { await bot.sendMessage(chatId, "❌ Gagal membuat QRIS."); return; }

  const trx = result.data;
  const qrAction = trx.actions?.find((a) => a.name === "generate-qr-code");

  if (qrAction) {
    await bot.sendPhoto(chatId, qrAction.url, {
      caption: `✅ *QRIS Dibuat!*\n\n📋 Order: \`${orderId}\`\n💰 Rp ${nominal.toLocaleString("id-ID")}\n📝 ${deskripsi}\n⏰ 15 menit\n\nCek: /status ${orderId}`,
      parse_mode: "Markdown",
    });
  } else {
    await bot.sendMessage(chatId, `✅ Order: ${orderId}\nQR: ${trx.qr_string || "N/A"}`);
  }
});

// /status <order_id> - Cek status pembayaran
bot.onText(/\/status (.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  const orderId = match[1].trim();
  const result = await midtransRequest("GET", `/v2/${orderId}/status`);
  if (!result.success) { await bot.sendMessage(chatId, "❌ Tidak ditemukan."); return; }

  const trx = result.data;
  const statusMap = {
    pending: "⏳ Menunggu", settlement: "✅ Lunas", capture: "✅ Lunas",
    expire: "⏰ Expired", cancel: "❌ Batal", deny: "🚫 Ditolak", refund: "💸 Refund",
  };
  const status = statusMap[trx.transaction_status] || trx.transaction_status;

  await bot.sendMessage(chatId,
    `📋 *STATUS*\n\n🆔 ${trx.order_id}\n${status}\n💰 Rp ${parseInt(trx.gross_amount).toLocaleString("id-ID")}\n💳 ${trx.payment_type}`,
    { parse_mode: "Markdown" }
  );
});

// /cancel <order_id>
bot.onText(/\/cancel (.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  const result = await midtransRequest("POST", `/v2/${match[1].trim()}/cancel`);
  await bot.sendMessage(chatId, result.success ? "✅ Dibatalkan." : "❌ Gagal membatalkan.");
});

bot.onText(/\/help/, (msg) => {
  bot.sendMessage(msg.chat.id,
    `💳 *PAYMENT BOT*\n\n/qris <nominal> <desc> - Generate QRIS\n/status <id> - Cek status\n/cancel <id> - Batalkan`,
    { parse_mode: "Markdown" }
  );
});

console.log("💳 Bot Payment QRIS berjalan...");
console.log(`Mode: ${MIDTRANS_IS_PRODUCTION ? "PRODUCTION" : "SANDBOX"}`);
