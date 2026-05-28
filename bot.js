require("dotenv").config();
const TelegramBot = require("node-telegram-bot-api");

// Ambil token dari file .env
const TOKEN = process.env.BOT_TOKEN;

if (!TOKEN) {
  console.error("❌ BOT_TOKEN tidak ditemukan! Buat file .env dan isi token dari @BotFather");
  process.exit(1);
}

const bot = new TelegramBot(TOKEN, { polling: true });

// Command /start
bot.onText(/\/start/, (msg) => {
  const chatId = msg.chat.id;
  bot.sendMessage(
    chatId,
    `Halo ${msg.from.first_name}! 👋\n\n` +
      `Selamat datang di Bot Info.\n\n` +
      `Gunakan perintah berikut:\n` +
      `/info - Informasi umum\n` +
      `/jadwal - Lihat jadwal\n` +
      `/kontak - Info kontak\n` +
      `/help - Bantuan`
  );
});

// Command /info
bot.onText(/\/info/, (msg) => {
  bot.sendMessage(
    msg.chat.id,
    `📢 *INFORMASI*\n\n` +
      `Ini adalah contoh informasi yang bisa ditampilkan\\.\n` +
      `Ganti teks ini sesuai kebutuhan Anda\\.`,
    { parse_mode: "MarkdownV2" }
  );
});

// Command /jadwal
bot.onText(/\/jadwal/, (msg) => {
  bot.sendMessage(
    msg.chat.id,
    `📅 *JADWAL*\n\n` +
      `Senin \\- Jumat: 08:00 \\- 17:00\n` +
      `Sabtu: 08:00 \\- 12:00\n` +
      `Minggu: Libur`,
    { parse_mode: "MarkdownV2" }
  );
});

// Command /kontak
bot.onText(/\/kontak/, (msg) => {
  bot.sendMessage(
    msg.chat.id,
    `📞 *KONTAK*\n\n` +
      `Email: info@contoh\\.com\n` +
      `Telepon: 021\\-12345678\n` +
      `Alamat: Jl\\. Contoh No\\. 1, Jakarta`,
    { parse_mode: "MarkdownV2" }
  );
});

// Command /help
bot.onText(/\/help/, (msg) => {
  bot.sendMessage(
    msg.chat.id,
    `ℹ️ *BANTUAN*\n\n` +
      `/start \\- Mulai bot\n` +
      `/info \\- Informasi umum\n` +
      `/jadwal \\- Lihat jadwal\n` +
      `/kontak \\- Info kontak\n` +
      `/help \\- Tampilkan bantuan ini`,
    { parse_mode: "MarkdownV2" }
  );
});

console.log("🤖 Bot Telegram berjalan...");
