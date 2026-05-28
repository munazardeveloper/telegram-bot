/**
 * BOT TELEGRAM - INFO CUACA
 * API: OpenWeatherMap (https://openweathermap.org/api)
 */

require("dotenv").config();
const TelegramBot = require("node-telegram-bot-api");
const axios = require("axios");

const TOKEN = process.env.BOT_TOKEN;
const WEATHER_API_KEY = process.env.WEATHER_API_KEY;

const bot = new TelegramBot(TOKEN, { polling: true });

bot.onText(/\/cuaca (.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  const kota = match[1];

  try {
    await bot.sendMessage(chatId, `⏳ Mengambil data cuaca untuk "${kota}"...`);

    const response = await axios.get(
      `https://api.openweathermap.org/data/2.5/weather`,
      {
        params: {
          q: kota,
          appid: WEATHER_API_KEY,
          units: "metric",
          lang: "id",
        },
      }
    );

    const data = response.data;
    const pesan =
      `🌤️ *Cuaca di ${data.name}*\n\n` +
      `🌡️ Suhu: ${data.main.temp}°C\n` +
      `💧 Kelembaban: ${data.main.humidity}%\n` +
      `💨 Angin: ${data.wind.speed} m/s\n` +
      `☁️ Kondisi: ${data.weather[0].description}`;

    await bot.sendMessage(chatId, pesan, { parse_mode: "Markdown" });
  } catch (error) {
    if (error.response && error.response.status === 404) {
      await bot.sendMessage(chatId, `❌ Kota "${kota}" tidak ditemukan.`);
    } else {
      await bot.sendMessage(chatId, `❌ Gagal mengambil data cuaca.`);
      console.error("Error:", error.message);
    }
  }
});

bot.onText(/^\/cuaca$/, (msg) => {
  bot.sendMessage(msg.chat.id, `⚠️ Cara pakai: /cuaca <nama kota>\nContoh: /cuaca Jakarta`);
});

console.log("🌤️ Bot Cuaca berjalan...");
