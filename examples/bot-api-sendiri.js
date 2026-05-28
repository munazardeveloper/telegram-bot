/**
 * BOT TELEGRAM - INTEGRASI DENGAN API SENDIRI
 * Contoh jika kamu punya REST API sendiri (Express.js, Laravel, dll)
 */

require("dotenv").config();
const TelegramBot = require("node-telegram-bot-api");
const axios = require("axios");

const TOKEN = process.env.BOT_TOKEN;
const API_BASE_URL = process.env.API_BASE_URL || "http://localhost:3000/api";

const bot = new TelegramBot(TOKEN, { polling: true });

// GET - Ambil daftar produk
bot.onText(/\/produk/, async (msg) => {
  const chatId = msg.chat.id;
  try {
    const response = await axios.get(`${API_BASE_URL}/produk`);
    const produkList = response.data;

    if (produkList.length === 0) {
      await bot.sendMessage(chatId, "📦 Belum ada produk.");
      return;
    }

    let pesan = "🛍️ *DAFTAR PRODUK*\n\n";
    produkList.forEach((produk, i) => {
      pesan += `${i + 1}. *${produk.nama}*\n   💰 Rp ${produk.harga.toLocaleString()} | Stok: ${produk.stok}\n\n`;
    });

    await bot.sendMessage(chatId, pesan, { parse_mode: "Markdown" });
  } catch (error) {
    await bot.sendMessage(chatId, "❌ Gagal mengambil data produk.");
  }
});

// GET dengan parameter - Cari produk
bot.onText(/\/cari (.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  const keyword = match[1];
  try {
    const response = await axios.get(`${API_BASE_URL}/produk/cari`, { params: { q: keyword } });
    const hasil = response.data;

    if (hasil.length === 0) {
      await bot.sendMessage(chatId, `🔍 Tidak ada produk "${keyword}"`);
      return;
    }

    let pesan = `🔍 *Hasil: "${keyword}"*\n\n`;
    hasil.forEach((p, i) => { pesan += `${i + 1}. ${p.nama} - Rp ${p.harga.toLocaleString()}\n`; });
    await bot.sendMessage(chatId, pesan, { parse_mode: "Markdown" });
  } catch (error) {
    await bot.sendMessage(chatId, "❌ Gagal mencari produk.");
  }
});

// POST - Buat pesanan
bot.onText(/\/pesan (.+) (\d+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  const namaBarang = match[1];
  const jumlah = parseInt(match[2]);

  try {
    const response = await axios.post(`${API_BASE_URL}/pesanan`, {
      nama_barang: namaBarang,
      jumlah: jumlah,
      user_telegram: msg.from.username || msg.from.first_name,
    });

    const pesanan = response.data;
    const pesan =
      `✅ *Pesanan Berhasil!*\n\n` +
      `📋 ID: #${pesanan.id}\n📦 ${namaBarang}\n🔢 Jumlah: ${jumlah}\n💰 Total: Rp ${pesanan.total.toLocaleString()}`;

    await bot.sendMessage(chatId, pesan, { parse_mode: "Markdown" });
  } catch (error) {
    await bot.sendMessage(chatId, "❌ Gagal membuat pesanan.");
  }
});

// GET dengan Auth - Cek status pesanan
bot.onText(/\/status (.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  const idPesanan = match[1];
  try {
    const response = await axios.get(`${API_BASE_URL}/pesanan/${idPesanan}`, {
      headers: { Authorization: `Bearer ${process.env.API_TOKEN}` },
    });

    const p = response.data;
    const statusEmoji = { pending: "⏳", proses: "🔄", dikirim: "🚚", selesai: "✅", batal: "❌" };

    const pesan =
      `📋 *STATUS #${idPesanan}*\n\n` +
      `${statusEmoji[p.status] || "❓"} ${p.status}\n📦 ${p.nama_barang}\n💰 Rp ${p.total.toLocaleString()}`;

    await bot.sendMessage(chatId, pesan, { parse_mode: "Markdown" });
  } catch (error) {
    await bot.sendMessage(chatId, `❌ Pesanan #${idPesanan} tidak ditemukan.`);
  }
});

bot.onText(/\/help/, (msg) => {
  bot.sendMessage(msg.chat.id,
    `🤖 *PERINTAH*\n\n/produk - Daftar produk\n/cari <keyword> - Cari\n/pesan <nama> <jumlah> - Pesan\n/status <id> - Cek status`,
    { parse_mode: "Markdown" }
  );
});

console.log("🤖 Bot API berjalan...");
