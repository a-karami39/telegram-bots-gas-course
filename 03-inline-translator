// ==========================================
// تنظیمات اصلی ربات
// ==========================================
const BOT_TOKEN = 'توکن_ربات_تلگرام_را_اینجا_بگذارید';
const WEB_APP_URL = 'آدرس_وب_اپ_دیپلوی_شده_را_اینجا_بگذارید';

// ==========================================
// نقطه ورود وب‌هوک تلگرام
// ==========================================
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return HtmlService.createHtmlOutput('OK');
    }

    const update = JSON.parse(e.postData.contents);
    const cache = CacheService.getScriptCache();
    const updateKey = 'upd_' + update.update_id;

    // جلوگیری از پردازش تکراری آپدیت‌های تلگرام
    if (cache.get(updateKey)) {
      return HtmlService.createHtmlOutput('OK');
    }
    cache.put(updateKey, '1', 300);

    // پردازش درخواست‌های اینلاین (Inline Query)
    if (update.inline_query) {
      handleInlineQuery_(update.inline_query);
      return HtmlService.createHtmlOutput('OK');
    }

    // پردازش پیام‌های متنی عادی و دستور /start
    const msg = update.message;
    if (msg && msg.chat && msg.text) {
      const chatId = String(msg.chat.id);
      const text = msg.text.trim();

      if (text === '/start') {
        sendTelegram_(chatId, 'سلام! 🌐 برای ترجمه سریع در هر چت یا گروهی، کافیست `@یوزرنیم_ربات` را تایپ کرده و بعد از یک فاصله متن خود را بنویسید.');
      } else {
        sendTelegram_(chatId, 'متن را در حالت Inline با تایپ `@یوزرنیم_ربات` جلوی پیام بنویسید تا ترجمه فوری نمایش داده شود.');
      }
    }
  } catch (err) {
    console.log('خطا در doPost: ' + err.message);
  }
  return HtmlService.createHtmlOutput('OK');
}

// ==========================================
// تشخیص زبان و پاسخ به Inline Query
// ==========================================
function handleInlineQuery_(iq) {
  try {
    const query = (iq.query || '').trim();
    if (!query) {
      answerInlineQuery_(iq.id, []);
      return;
    }

    // تشخیص هوشمند زبان فارسی با بررسی حروف فارسی
    const isPersian = /[\u0600-\u06FF]/.test(query);
    const targets = isPersian
      ? [
          { code: 'en', label: '🇬🇧 انگلیسی' },
          { code: 'ar', label: '🇸🇦 عربی' },
          { code: 'de', label: '🇩🇪 آلمانی' },
          { code: 'fr', label: '🇫🇷 فرانسوی' }
        ]
      : [
          { code: 'fa', label: '🇮🇷 فارسی' },
          { code: 'en', label: '🇬🇧 انگلیسی' },
          { code: 'ar', label: '🇸🇦 عربی' }
        ];

    const results = targets.map(function (lang, index) {
      const translated = LanguageApp.translate(query, '', lang.code);
      return {
        type: 'article',
        id: 'tr_item_' + index,
        title: lang.label + ': ' + translated.slice(0, 60),
        description: translated.slice(0, 120),
        input_message_content: {
          message_text: translated
        }
      };
    });

    answerInlineQuery_(iq.id, results);
  } catch (err) {
    console.log('خطا در handleInlineQuery_: ' + err.message);
    answerInlineQuery_(iq.id, []);
  }
}

function answerInlineQuery_(inlineQueryId, results) {
  const url = 'https://api.telegram.org/bot' + BOT_TOKEN + '/answerInlineQuery';
  const res = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({
      inline_query_id: inlineQueryId,
      results: results,
      cache_time: 10
    }),
    muteHttpExceptions: true
  });
  console.log('پاسخ answerInlineQuery: ' + res.getContentText());
}

// ==========================================
// ارسال پیام متنی به تلگرام
// ==========================================
function sendTelegram_(chatId, text) {
  UrlFetchApp.fetch('https://api.telegram.org/bot' + BOT_TOKEN + '/sendMessage', {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({
      chat_id: String(chatId),
      text: text,
      parse_mode: 'Markdown'
    }),
    muteHttpExceptions: true
  });
}

// ==========================================
// تنظیم خودکار وب‌هوک با پشتیبانی از Inline Query
// ==========================================
function setWebhook() {
  try {
    const res = UrlFetchApp.fetch('https://api.telegram.org/bot' + BOT_TOKEN + '/setWebhook', {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({
        url: WEB_APP_URL,
        allowed_updates: ['message', 'inline_query']
      }),
      muteHttpExceptions: true
    });
    console.log('نتیجه setWebhook: ' + res.getContentText());
  } catch (err) {
    console.log('خطا در setWebhook: ' + err.message);
  }
}
