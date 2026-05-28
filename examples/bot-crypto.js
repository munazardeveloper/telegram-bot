/**
 * BOT TELEGRAM - INFO HARGA CRYPTO
 * API: CoinGecko (https://www.coingecko.com/en/api) - Gratis tanpa API key
 */

require("dotenv").config();
const TelegramBot = require("node-telegram-bot-api");
const axios = require("axios");

const TOKEN = process.env.BOT_TOKEN;
const bot = new TelegramBot(TOKEN, { polling: true });

bot.onText(/\/crypto (.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  const coin = match[1].toLowerCase();

  try {
    await bot.sendMessage(chatId, `⏳ Mengambil harga ${coin}...`);

    const response = await axios.get(
      `https://api.coingecko.com/api/v3/simple/price`,
      {
        params: {
          ids: coin,
          vs_currencies: "usd,idr",
          include_24hr_change: true,
        },
      }
    );

    const data = response.data[coin];
    if (!data) {
      await bot.sendMessage(chatId, `❌ Coin "${coin}" tidak ditemukan.`);
      return;
    }

    const hargaIDR = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR" }).format(data.idr);
    const hargaUSD = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(data.usd);
    const perubahan = data.usd_24h_change;
    const emoji = perubahan >= 0 ? "📈" : "📉";

    const pesan =
      `💰 *${coin.toUpperCase()}*\n\n` +
      `💵 USD: ${hargaUSD}\n` +
      `🇮🇩 IDR: ${hargaIDR}\n` +
      `${emoji} 24 jam: ${perubahan.toFixed(2)}%`;

    await bot.sendMessage(chatId, pesan, { parse_mode: "Markdown" });
  } catch (error) {
    await bot.sendMessage(chatId, `❌ Gagal mengambil data.`);
    console.error("Error:", error.message);
  }
});

bot.onText(/\/top/, async (msg) => {
  const chatId = msg.chat.id;

  try {
    await bot.sendMessage(chatId, `⏳ Mengambil data top crypto...`);

    const response = await axios.get(
      `https://api.coingecko.com/api/v3/coins/markets`,
      { params: { vs_currency: "usd", order: "market_cap_desc", per_page: 5, page: 1 } }
    );

    let pesan = `🏆 *TOP 5 CRYPTO*\n\n`;
    response.data.forEach((coin, index) => {
      const emoji = coin.price_change_percentage_24h >= 0 ? "📈" : "📉";
      pesan += `${index + 1}. *${coin.name}* (${coin.symbol.toUpperCase()})\n`;
      pesan += `   💵 $${coin.current_price.toLocaleString()}\n`;
      pesan += `   ${emoji} ${coin.price_change_percentage_24h.toFixed(2)}%\n\n`;
    });

    await bot.sendMessage(chatId, pesan, { parse_mode: "Markdown" });
  } catch (error) {
    await bot.sendMessage(chatId, `❌ Gagal mengambil data.`);
  }
});

console.log("💰 Bot Crypto berjalan...");
