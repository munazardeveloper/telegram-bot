/**
 * BOT TELEGRAM LENGKAP - MULTI API
 * Gabungan: Cuaca, Berita, Quote, Gambar + Inline Keyboard
 */

require("dotenv").config();
const TelegramBot = require("node-telegram-bot-api");
const axios = require("axios");

const TOKEN = process.env.BOT_TOKEN;
const bot = new TelegramBot(TOKEN, { polling: true });

async function fetchAPI(url, params = {}, headers = {}) {
  try {
    const response = await axios.get(url, { params, headers });
    return { success: true, data: response.data };
  } catch (error) {
    return { success: false, error: error.response ? error.response.data : error.message };
  }
}

bot.onText(/\/start/, (msg) => {
  const keyboard = {
    reply_markup: {
      inline_keyboard: [
        [{ text: "🌤️ Cuaca", callback_data: "menu_cuaca" }, { text: "📰 Berita", callback_data: "menu_berita" }],
        [{ text: "💬 Quote", callback_data: "menu_quote" }, { text: "🖼️ Gambar", callback_data: "menu_gambar" }],
        [{ text: "ℹ️ Help", callback_data: "menu_help" }],
      ],
    },
  };
  bot.sendMessage(msg.chat.id, `Halo ${msg.from.first_name}! 👋\nPilih menu:`, keyboard);
});

bot.on("callback_query", async (query) => {
  const chatId = query.message.chat.id;
  switch (query.data) {
    case "menu_cuaca": await bot.sendMessage(chatId, "Ketik: /cuaca <kota>\nContoh: /cuaca Jakarta"); break;
    case "menu_berita": await bot.sendMessage(chatId, "Ketik: /berita"); break;
    case "menu_quote": await kirimQuote(chatId); break;
    case "menu_gambar": await bot.sendMessage(chatId, "Ketik: /gambar <keyword>"); break;
    case "menu_help": await kirimHelp(chatId); break;
  }
  await bot.answerCallbackQuery(query.id);
});

bot.onText(/\/cuaca (.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  const result = await fetchAPI("https://api.openweathermap.org/data/2.5/weather", {
    q: match[1], appid: process.env.WEATHER_API_KEY, units: "metric", lang: "id",
  });
  if (!result.success) { await bot.sendMessage(chatId, `❌ Kota tidak ditemukan.`); return; }
  const d = result.data;
  await bot.sendMessage(chatId,
    `🌤️ *${d.name}*\n🌡️ ${d.main.temp}°C | 💧 ${d.main.humidity}% | ☁️ ${d.weather[0].description}`,
    { parse_mode: "Markdown" }
  );
});

async function kirimQuote(chatId) {
  const result = await fetchAPI("https://api.quotable.io/random");
  if (!result.success) { await bot.sendMessage(chatId, "❌ Gagal."); return; }
  await bot.sendMessage(chatId, `💬 _"${result.data.content}"_\n\n— *${result.data.author}*`, { parse_mode: "Markdown" });
}
bot.onText(/\/quote/, (msg) => kirimQuote(msg.chat.id));

bot.onText(/\/berita/, async (msg) => {
  const chatId = msg.chat.id;
  const result = await fetchAPI("https://newsapi.org/v2/top-headlines", { country: "id", pageSize: 5, apiKey: process.env.NEWS_API_KEY });
  if (!result.success || !result.data.articles.length) { await bot.sendMessage(chatId, "❌ Gagal."); return; }
  let pesan = `📰 *BERITA*\n\n`;
  result.data.articles.forEach((a, i) => { pesan += `${i + 1}. [${a.title}](${a.url})\n\n`; });
  await bot.sendMessage(chatId, pesan, { parse_mode: "Markdown", disable_web_page_preview: true });
});

bot.onText(/\/gambar (.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  try {
    const response = await axios.get("https://api.unsplash.com/photos/random", {
      params: { query: match[1] },
      headers: { Authorization: `Client-ID ${process.env.UNSPLASH_ACCESS_KEY}` },
    });
    await bot.sendPhoto(chatId, response.data.urls.regular, { caption: `📸 ${match[1]} | 👤 ${response.data.user.name}` });
  } catch (e) { await bot.sendMessage(chatId, "❌ Gagal mengambil gambar."); }
});

async function kirimHelp(chatId) {
  await bot.sendMessage(chatId,
    `ℹ️ *PERINTAH*\n\n/cuaca <kota>\n/berita\n/quote\n/gambar <keyword>\n/help`,
    { parse_mode: "Markdown" }
  );
}
bot.onText(/\/help/, (msg) => kirimHelp(msg.chat.id));

console.log("🤖 Bot Multi-API berjalan...");
