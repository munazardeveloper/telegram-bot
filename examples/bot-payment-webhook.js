/**
 * WEBHOOK - Notifikasi Otomatis Saat Dibayar
 * Butuh: express (npm install express)
 */

require("dotenv").config();
const express = require("express");
const TelegramBot = require("node-telegram-bot-api");
const crypto = require("crypto");

const TOKEN = process.env.BOT_TOKEN;
const MIDTRANS_SERVER_KEY = process.env.MIDTRANS_SERVER_KEY;

const bot = new TelegramBot(TOKEN, { polling: true });
const app = express();
app.use(express.json());

// Database sederhana (di production gunakan MongoDB/MySQL)
const transaksiDB = {};

function simpanTransaksi(orderId, chatId, nominal, deskripsi) {
  transaksiDB[orderId] = { chatId, nominal, deskripsi, status: "pending" };
}

// Endpoint webhook dari Midtrans
// Set di dashboard: Settings → Configuration → Notification URL
app.post("/midtrans-webhook", async (req, res) => {
  const notification = req.body;

  // Verifikasi signature
  const signatureKey = crypto
    .createHash("sha512")
    .update(notification.order_id + notification.status_code + notification.gross_amount + MIDTRANS_SERVER_KEY)
    .digest("hex");

  if (signatureKey !== notification.signature_key) {
    return res.status(403).json({ message: "Invalid signature" });
  }

  const orderId = notification.order_id;
  const status = notification.transaction_status;
  const nominal = notification.gross_amount;
  const trx = transaksiDB[orderId];

  if (trx) {
    if (status === "settlement" || status === "capture") {
      await bot.sendMessage(trx.chatId,
        `✅ *PEMBAYARAN DITERIMA!*\n\n📋 ${orderId}\n💰 Rp ${parseInt(nominal).toLocaleString("id-ID")}\n📝 ${trx.deskripsi}`,
        { parse_mode: "Markdown" }
      );
      trx.status = "paid";
    } else if (status === "expire") {
      await bot.sendMessage(trx.chatId, `⏰ Transaksi ${orderId} expired.`);
      trx.status = "expired";
    }
  }

  res.status(200).json({ message: "OK" });
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`🌐 Webhook: port ${PORT}`);
  console.log(`💳 Bot Payment + Webhook berjalan...`);
});
