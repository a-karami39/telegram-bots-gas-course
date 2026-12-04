// ==========================================
// تنظیمات اصلی ربات و کلید Gemini
// ==========================================
const BOT_TOKEN = 'توکن_ربات_تلگرام_را_اینجا_بگذارید';
const WEB_APP_URL = 'آدرس_وب_اپ_دیپلوی_شده_را_اینجا_بگذارید';
const GEMINI_API_KEY = 'کلید_رایگان_جمینای_از_AI_Studio_را_اینجا_بگذارید';
const GEMINI_MODEL = 'gemini-2.5-flash';

const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024; // سقف ۱۵ مگابایت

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

    const msg = update.message;
    if (!msg || !msg.chat) {
      return HtmlService.createHtmlOutput('OK');
    }

    const chatId = String(msg.chat.id);
    const text = (msg.text || '').trim();

    if (text === '/start') {
      sendTelegram_(chatId, 'سلام! 🎙️ هر ویس یا فایل صوتی را برایم بفرست یا فوروارد کن تا سریع گوش بدهم و خلاصه، کارهای لازم و متن آن را آماده کنم.');
      return HtmlService.createHtmlOutput('OK');
    }

    const media = msg.voice || msg.audio;
    if (media) {
      processAudioMessage_(chatId, media, Boolean(msg.voice));
      return HtmlService.createHtmlOutput('OK');
    }

    sendTelegram_(chatId, 'لطفاً یک پیام صوتی (Voice) یا فایل صوتی ارسال یا فوروارد کنید.');
  } catch (err) {
    console.log('خطا در doPost: ' + err.message);
  }
  return HtmlService.createHtmlOutput('OK');
}

// ==========================================
// دانلود فایل صوتی، تبدیل به Base64 و پردازش
// ==========================================
function processAudioMessage_(chatId, media, isVoice) {
  try {
    // ۱) پیام اطلاع‌رسانی فوری
    sendTelegram_(chatId, '⏳ در حال گوش دادن و خلاصه‌سازی ویس...');

    // ۲) بررسی حجم فایل (حداکثر ۱۵ مگابایت)
    if (media.file_size && media.file_size > MAX_FILE_SIZE_BYTES) {
      sendTelegram_(chatId, '⚠️ حجم فایل صوتی بیش از ۱۵ مگابایت است و قابل پردازش نیست.');
      return;
    }

    // ۳) دریافت فایل از تلگرام و تبدیل به Base64
    const fileRes = UrlFetchApp.fetch('https://api.telegram.org/bot' + BOT_TOKEN + '/getFile?file_id=' + encodeURIComponent(media.file_id), { muteHttpExceptions: true });
    const fileData = JSON.parse(fileRes.getContentText());
    if (!fileData.ok || !fileData.result || !fileData.result.file_path) {
      throw new Error('دریافت مسیر فایل از تلگرام ناموفق بود.');
    }

    const dlUrl = 'https://api.telegram.org/file/bot' + BOT_TOKEN + '/' + fileData.result.file_path;
    const blob = UrlFetchApp.fetch(dlUrl, { muteHttpExceptions: true }).getBlob();
    const base64Audio = Utilities.base64Encode(blob.getBytes());
    const mimeType = media.mime_type || (isVoice ? 'audio/ogg' : 'audio/mpeg');

    console.log('فایل صوتی آماده شد | نوع: ' + mimeType + ' | حجم: ' + blob.getBytes().length);

    // ۴) ارسال به Gemini و ارسال خروجی به تلگرام
    const result = summarizeAudioWithGemini_(base64Audio, mimeType);
    sendTelegramLong_(chatId, result);
  } catch (err) {
    console.log('خطا در processAudioMessage_: ' + err.message);
    sendTelegram_(chatId, '❌ خطا در پردازش ویس: ' + err.message);
  }
}

// ==========================================
// اتصال به Gemini API (Multimodal) با انتخاب خودکار مدل معتبر
// ==========================================
function summarizeAudioWithGemini_(base64Audio, mimeType) {
  const prompt = [
    'به این فایل صوتی با دقت گوش بده و خروجی را دقیقاً به زبان فارسی روان و در قالب زیر بنویس (بدون مقدمه یا توضیح اضافه):',
    '',
    '📌 خلاصه نکات کلیدی',
    '(۳ تا ۵ بولت کوتاه و دقیق)',
    '',
    '✅ کارهای لازم (Action Items)',
    '(اقدامات یا وظایف مطرح‌شده؛ اگر موردی نبود بنویس: موردی ذکر نشده)',
    '',
    '📝 متن کامل پیاده‌سازی‌شده',
    '(متن ویس به صورت خلاصه، ویراستاری‌شده و خوانا)'
  ].join('\n');

  const payload = {
    contents: [{
      parts: [
        { text: prompt },
        { inline_data: { mime_type: mimeType, data: base64Audio } }
      ]
    }]
  };

  function callModel_(modelName) {
    const cleanName = modelName.replace(/^models\//, '');
    const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(cleanName) + ':generateContent?key=' + encodeURIComponent(GEMINI_API_KEY);
    return UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    });
  }

  let res = callModel_(GEMINI_MODEL);
  if (res.getResponseCode() === 404 || res.getResponseCode() === 400) {
    console.log('مدل ' + GEMINI_MODEL + ' پاسخ نداد؛ در حال انتخاب مدل صوتی معتبر...');
    const listRes = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models?key=' + encodeURIComponent(GEMINI_API_KEY), { muteHttpExceptions: true });
    const listData = JSON.parse(listRes.getContentText());
    const valid = (listData.models || []).filter(function (m) {
      return m.supportedGenerationMethods &&
        m.supportedGenerationMethods.indexOf('generateContent') !== -1 &&
        /gemini/i.test(m.name) &&
        !/tts|image|embedding|aqa|robotics|computer-use/i.test(m.name);
    });
    const candidates = valid.filter(function (m) { return /flash/i.test(m.name); }).concat(valid.filter(function (m) { return !/flash/i.test(m.name); }));
    for (let i = 0; i < candidates.length; i++) {
      console.log('تست مدل: ' + candidates[i].name);
      res = callModel_(candidates[i].name);
      if (res.getResponseCode() === 200) break;
    }
  }

  const code = res.getResponseCode();
  const body = res.getContentText();
  if (code !== 200) {
    console.log('خطای Gemini (' + code + '): ' + body);
    const errObj = JSON.parse(body || '{}');
    const errMsg = (errObj.error && errObj.error.message) ? errObj.error.message : ('کد ' + code);
    throw new Error('خطا در ارتباط با Gemini: ' + errMsg);
  }

  const data = JSON.parse(body);
  const text = data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts && data.candidates[0].content.parts[0] && data.candidates[0].content.parts[0].text;
  if (!text) {
    throw new Error('پاسخ معتبری از Gemini دریافت نشد.');
  }

  return text.trim();
}

// ==========================================
// توابع ارسال پیام تلگرام با مدیریت خطای Markdown
// ==========================================
function sendTelegramLong_(chatId, text) {
  const chunkSize = 3800;
  for (let i = 0; i < text.length; i += chunkSize) {
    sendTelegram_(chatId, text.slice(i, i + chunkSize));
  }
}

function sendTelegram_(chatId, text) {
  const url = 'https://api.telegram.org/bot' + BOT_TOKEN + '/sendMessage';
  const payload = {
    chat_id: String(chatId),
    text: text,
    parse_mode: 'Markdown',
    disable_web_page_preview: true
  };

  const res = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });

  // در صورت خطای پارس Markdown، ارسال مجدد به صورت متن ساده
  if (res.getResponseCode() !== 200) {
    console.log('ارسال مجدد بدون Markdown: ' + res.getContentText());
    delete payload.parse_mode;
    UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    });
  }
}

// ==========================================
// تنظیم خودکار وب‌هوک تلگرام
// ==========================================
function setWebhook() {
  try {
    const res = UrlFetchApp.fetch('https://api.telegram.org/bot' + BOT_TOKEN + '/setWebhook?url=' + encodeURIComponent(WEB_APP_URL), { muteHttpExceptions: true });
    console.log('نتیجه setWebhook: ' + res.getContentText());
  } catch (err) {
    console.log('خطا در setWebhook: ' + err.message);
  }
}
