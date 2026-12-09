// ⚠️ یادآوری مهم: از منوی سمت چپ روی Services (+) بزنید و سرویس Drive API (نسخه v3) را اضافه کنید.

const BOT_TOKEN = 'توکن_ربات_تلگرام_را_اینجا_بگذارید';
const WEB_APP_URL = 'آدرس_وب_اپ_دیپلوی_شده_را_اینجا_بگذارید';
const MAX_SIZE_BYTES = 20 * 1024 * 1024; // حداکثر ۲۰ مگابایت

function doGet() {
  return HtmlService.createHtmlOutput('OCR Bot is Active');
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) return HtmlService.createHtmlOutput('OK');
    const update = JSON.parse(e.postData.contents);
    const cache = CacheService.getScriptCache();
    const updKey = 'upd_' + update.update_id;
    if (cache.get(updKey)) return HtmlService.createHtmlOutput('OK');
    cache.put(updKey, '1', 300);

    const msg = update.message;
    if (!msg || !msg.chat) return HtmlService.createHtmlOutput('OK');
    const chatId = String(msg.chat.id);
    const text = (msg.text || '').trim();

    if (text === '/start') {
      sendWelcome_(chatId);
      return HtmlService.createHtmlOutput('OK');
    }

    const fileObj = msg.photo ? msg.photo[msg.photo.length - 1] : msg.document;
    if (fileObj) {
      processOcrFile_(chatId, fileObj, Boolean(msg.photo));
      return HtmlService.createHtmlOutput('OK');
    }

    sendTg_(chatId, 'لطفاً یک عکس، اسکرین‌شات یا فایل PDF اسکن‌شده ارسال کنید.');
  } catch (err) {
    console.log('خطا در doPost: ' + err.message);
  }
  return HtmlService.createHtmlOutput('OK');
}

function sendWelcome_(chatId) {
  const welcome = [
    'سلام! 👋 به ربات تبدیل عکس و PDF به متن (OCR) خوش آمدید.',
    '',
    '✅ *امکانات:*',
    '• تبدیل عکس، اسکرین‌شات و فایل PDF اسکن‌شده به متن قابل کپی',
    '• پشتیبانی از ده‌ها زبان (فارسی، انگلیسی، عربی، ترکی و...) با تشخیص خودکار زبان',
    '• پاک‌سازی خودکار فایل‌های موقت پس از استخراج متن',
    '',
    '⚠️ *محدودیت‌ها:*',
    '• حداکثر حجم مجاز فایل ۲۰ مگابایت است.',
    '• بهترین دقت روی متون تایپی/چاپی با نور و کیفیت مناسب است و روی دست‌نویس‌های ناخوانا (به‌خصوص دست‌خط فارسی) ممکن است خطا داشته باشد.',
    '• برای PDFهای چندصفحه‌ای، پردازش صفحات زیاد زمان‌بر است.'
  ].join('\n');
  sendTg_(chatId, welcome);
}

function processOcrFile_(chatId, fileObj, isPhoto) {
  let tempDocId = null;
  try {
    if (fileObj.file_size && fileObj.file_size > MAX_SIZE_BYTES) {
      sendTg_(chatId, '⚠️ حداکثر حجم مجاز فایل در ربات ۲۰ مگابایت است.');
      return;
    }

    sendTg_(chatId, '⏳ در حال پردازش و استخراج متن...');

    const infoRes = UrlFetchApp.fetch('https://api.telegram.org/bot' + BOT_TOKEN + '/getFile?file_id=' + encodeURIComponent(fileObj.file_id), { muteHttpExceptions: true });
    const info = JSON.parse(infoRes.getContentText());
    if (!info.ok || !info.result || !info.result.file_path) {
      throw new Error('دریافت مسیر فایل از تلگرام ناموفق بود.');
    }

    const filePath = info.result.file_path;
    const dlUrl = 'https://api.telegram.org/file/bot' + BOT_TOKEN + '/' + filePath;
    const blob = UrlFetchApp.fetch(dlUrl, { muteHttpExceptions: true }).getBlob();

    const ext = (filePath.split('.').pop() || '').toLowerCase();
    const mimeMap = {
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      png: 'image/png',
      webp: 'image/webp',
      gif: 'image/gif',
      pdf: 'application/pdf'
    };
    const mimeType = mimeMap[ext] || (isPhoto ? 'image/jpeg' : (fileObj.mime_type || ''));
    if (mimeType) blob.setContentType(mimeType);
    else blob.setContentTypeFromExtension();

    // تبدیل تصویر یا PDF به Google Doc با Drive API v3 (تشخیص خودکار تمام زبان‌ها)
    const docFile = Drive.Files.create(
      { name: 'ocr_temp_' + Date.now(), mimeType: 'application/vnd.google-apps.document' },
      blob
    );
    tempDocId = docFile.id;

    const extracted = DocumentApp.openById(tempDocId).getBody().getText().trim();
    if (!extracted) {
      sendTg_(chatId, '⚠️ متنی در این تصویر پیدا نشد.');
      return;
    }

    const lang = detectLanguage_(extracted);
    const header = '🌐 زبان تشخیص‌داده‌شده: ' + lang + '\n\n';
    sendTgLong_(chatId, header + extracted);
  } catch (err) {
    console.log('خطا در OCR: ' + err.message);
    sendTg_(chatId, '❌ خطا در پردازش فایل: ' + err.message);
  } finally {
    if (tempDocId) {
      try {
        DriveApp.getFileById(tempDocId).setTrashed(true);
      } catch (e) {
        console.log('خطا در حذف فایل موقت: ' + e.message);
      }
    }
  }
}

function detectLanguage_(text) {
  if (/[پچژگکی]/.test(text)) return '🇮🇷 فارسی';
  if (/[\u0600-\u06FF]/.test(text) || /[ةىأإ]/.test(text)) return '🇸🇦 عربی';
  const trExclusive = /[ğĞşŞıİ]/.test(text);
  const trCommonCount = (text.match(/[öÖüÜçÇ]/g) || []).length;
  if (trExclusive || trCommonCount >= 3) return '🇹🇷 ترکی';
  if (/[a-zA-Z]/.test(text)) return '🇬🇧 انگلیسی';
  return '🌐 نامشخص';
}

function sendTgLong_(chatId, text) {
  const chunkSize = 3500;
  for (let i = 0; i < text.length; i += chunkSize) {
    sendTgPlain_(chatId, text.slice(i, i + chunkSize));
  }
}

function sendTgPlain_(chatId, text) {
  UrlFetchApp.fetch('https://api.telegram.org/bot' + BOT_TOKEN + '/sendMessage', {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ chat_id: String(chatId), text: text, disable_web_page_preview: true }),
    muteHttpExceptions: true
  });
}

function sendTg_(chatId, text) {
  const url = 'https://api.telegram.org/bot' + BOT_TOKEN + '/sendMessage';
  const payload = { chat_id: String(chatId), text: text, parse_mode: 'Markdown', disable_web_page_preview: true };
  if (UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', payload: JSON.stringify(payload), muteHttpExceptions: true }).getResponseCode() !== 200) {
    sendTgPlain_(chatId, text);
  }
}

function setWebhook() {
  try {
    const res = UrlFetchApp.fetch('https://api.telegram.org/bot' + BOT_TOKEN + '/setWebhook', {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({ url: WEB_APP_URL, allowed_updates: ['message'], drop_pending_updates: true }),
      muteHttpExceptions: true
    });
    console.log('نتیجه setWebhook: ' + res.getContentText());
  } catch (err) {
    console.log('خطا در setWebhook: ' + err.message);
  }
}

function checkWebhook() {
  try {
    const res = UrlFetchApp.fetch('https://api.telegram.org/bot' + BOT_TOKEN + '/getWebhookInfo', { muteHttpExceptions: true });
    console.log('وضعیت وبهوک: ' + res.getContentText());
  } catch (err) {
    console.log('خطا در checkWebhook: ' + err.message);
  }
}
