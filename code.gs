// ==========================================
// تنظیمات اصلی ربات و کلیدهای API
// ==========================================
const BOT_TOKEN = 'توکن_ربات_تلگرام_را_اینجا_بگذارید';
const OWNER_ID = 'آیدی_عددی_تلگرام_را_اینجا_کپی_کنید';
const WEB_APP_URL = 'آدرس_وب_اپ_دیپلوی_شده_را_اینجا_بگذارید';
const YOUTUBE_API_KEYS = [
  'کلید_اول_یوتیوب_را_اینجا_بگذارید',
  'کلید_دوم_یوتیوب_را_اینجا_بگذارید',
  'کلید_سوم_یوتیوب_را_اینجا_بگذارید'
];

const TEMPLATE_FULL = '🎥 ویدیوی جدید در {channel}!\n\n📌 {title}\n🕒 مدت: {duration}\n🔗 {url}';
const TEMPLATE_MINIMAL = '🎬 {channel}\n📌 {title}\n🕒 {duration}';
const TEMPLATE_LINK_ONLY = '📌 {title}\n🔗 {url}';
const MAX_SEEN_VIDEOS = 250;
const PAGE_SIZE = 8;

// ==========================================
// کیبوردهای تلگرام
// ==========================================
function getMainKeyboard_() {
  return {
    keyboard: [
      ['افزودن ➕', 'حذف 🗑', 'لیست 📋'],
      ['📚 افزودن پلی لیست', '🗑 حذف پلی لیست', '📚 پلی لیستها'],
      ['داشبورد 📊', 'تنظیمات ⚙️', 'اعلانها 🔔'],
      ['عیبیابی 🛠', 'تست 🧪', '🧹 پاکسازی خطاها']
    ],
    resize_keyboard: true
  };
}

function getSettingsKeyboard_() {
  return {
    keyboard: [
      ['⏱️ زمان بررسی', '⏳ حداقل مدت'],
      ['🎯 مقصد ارسال', '📝 قالب اعلان'],
      ['🚫 فیلتر شورتس', 'اسکن فوری 🔄'],
      ['📤 خروجی JSON', '📥 ایمپورت فایل'],
      ['⬅️ منوی اصلی']
    ],
    resize_keyboard: true
  };
}

function getDestinationKeyboard_() {
  return {
    keyboard: [
      ['فقط خودم', 'من + کانال'],
      ['فقط کانال', 'تغییر کانال مقصد ✏️'],
      ['⬅️ منوی اصلی']
    ],
    resize_keyboard: true
  };
}

function getIntervalKeyboard_() {
  return {
    keyboard: [
      ['1 دقیقه', '5 دقیقه', '10 دقیقه'],
      ['15 دقیقه', '30 دقیقه', '⬅️ منوی اصلی']
    ],
    resize_keyboard: true
  };
}

function getMinDurationKeyboard_() {
  return {
    keyboard: [
      ['همه (0)', 'حداقل 1 دقیقه', 'حداقل 5 دقیقه'],
      ['حداقل 10 دقیقه', '⬅️ منوی اصلی']
    ],
    resize_keyboard: true
  };
}

function getTemplateKeyboard_() {
  return {
    keyboard: [
      ['قالب کامل', 'قالب مینیمال'],
      ['فقط لینک', 'متن دلخواه ✏️'],
      ['⬅️ منوی اصلی']
    ],
    resize_keyboard: true
  };
}

// ==========================================
// مدیریت دادهها در PropertiesService
// ==========================================
function getStore_(key, fallback) {
  try {
    const raw = PropertiesService.getScriptProperties().getProperty(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (err) {
    console.log('خطا در خواندن حافظه: ' + key + ' -> ' + err.message);
    return fallback;
  }
}

function setStore_(key, value) {
  PropertiesService.getScriptProperties().setProperty(key, JSON.stringify(value));
}

function getSettings_() {
  return getStore_('settings', {
    intervalMinutes: 15,
    minDurationSec: 0,
    filterShorts: false,
    destination: 'owner',
    targetChannelId: '',
    notificationsEnabled: true,
    template: TEMPLATE_FULL
  });
}

function formatPersianDate_(dateObj) {
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hour12: false, timeZone: 'Asia/Tehran'
    }).format(dateObj || new Date());
  } catch (e) {
    return Utilities.formatDate(dateObj || new Date(), 'Asia/Tehran', 'yyyy/MM/dd, HH:mm:ss');
  }
}

function logError_(context, message) {
  try {
    console.log('[' + context + '] ' + message);
    const errors = getStore_('lastErrors', []);
    errors.unshift({
      time: Utilities.formatDate(new Date(), 'Asia/Tehran', 'yyyy-MM-dd HH:mm:ss'),
      context: context,
      message: String(message).slice(0, 200)
    });
    setStore_('lastErrors', errors.slice(0, 15));
  } catch (e) {
    console.log('خطا در ثبت لاگ: ' + e.message);
  }
}

// ==========================================
// نقطه ورود وبهوک تلگرام
// ==========================================
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return HtmlService.createHtmlOutput('OK');
    }

    const update = JSON.parse(e.postData.contents);
    const cache = CacheService.getScriptCache();
    const updateKey = 'upd_' + update.update_id;
    if (cache.get(updateKey)) {
      return HtmlService.createHtmlOutput('OK');
    }
    cache.put(updateKey, '1', 300);

    // مدیریت دکمههای شیشهای (Inline Keyboard)
    if (update.callback_query) {
      handleCallbackQuery_(update.callback_query);
      return HtmlService.createHtmlOutput('OK');
    }

    const msg = update.message;
    if (!msg || !msg.from) {
      return HtmlService.createHtmlOutput('OK');
    }

    const userId = String(msg.from.id);
    const chatId = String(msg.chat.id);
    if (userId !== String(OWNER_ID)) {
      return HtmlService.createHtmlOutput('OK');
    }

    if (msg.document) {
      handleDocumentImport_(chatId, msg.document);
      return HtmlService.createHtmlOutput('OK');
    }

    const text = (msg.text || '').trim();
    if (!text) {
      return HtmlService.createHtmlOutput('OK');
    }

    routeMessage_(chatId, text);
  } catch (err) {
    logError_('doPost', err.message);
  }
  return HtmlService.createHtmlOutput('OK');
}

// ==========================================
// مسیریابی پیامها و زیرمنوهای دکمهای
// ==========================================
function routeMessage_(chatId, text) {
  if (text === '/start' || text === '⬅️ منوی اصلی' || text === '🔙 بازگشت') {
    setStore_('chatState', null);
    sendTelegram_(chatId, 'سلام! 🤖 ربات مدیریت ویدیوهای یوتیوب آماده است. از دکمههای زیر برای مدیریت کانالها و پلی لیستها استفاده کنید:', getMainKeyboard_());
    return;
  }

  if (text === '/export' || text === '📤 خروجی JSON') {
    exportJsonBackup_(chatId);
    return;
  }

  const state = getStore_('chatState', null);
  if (state && !isMenuButton_(text)) {
    handleChatState_(chatId, state, text);
    return;
  }
  setStore_('chatState', null);

  switch (text) {
    case 'افزودن ➕':
      setStore_('chatState', { action: 'ADD_CHANNEL' });
      sendTelegram_(chatId, 'لینک کانال، `@handle` یا شناسه `UC...` را ارسال کنید:');
      break;

    case 'حذف 🗑':
      sendInlineDeleteMenu_(chatId, 'channels', 0, null);
      break;

    case 'لیست 📋':
      sendInlineListMenu_(chatId, 'channels', 0, null);
      break;

    case '📚 افزودن پلی لیست':
      setStore_('chatState', { action: 'ADD_PLAYLIST' });
      sendTelegram_(chatId, 'لینک پلی لیست یا شناسه `PL...` را ارسال کنید:');
      break;

    case '🗑 حذف پلی لیست':
      sendInlineDeleteMenu_(chatId, 'playlists', 0, null);
      break;

    case '📚 پلی لیستها':
      sendInlineListMenu_(chatId, 'playlists', 0, null);
      break;

    case 'داشبورد 📊':
      sendDashboard_(chatId);
      break;

    case 'تنظیمات ⚙️':
      sendSettingsSummary_(chatId);
      break;

    case 'اعلانها 🔔':
      toggleNotifications_(chatId);
      break;

    case 'عیبیابی 🛠':
      sendDiagnostics_(chatId);
      break;

    case 'تست 🧪':
      runTestDispatch_(chatId);
      break;

    case '🧹 پاکسازی خطاها':
      setStore_('lastErrors', []);
      sendTelegram_(chatId, '🧹 لیست خطاهای ثبتشده با موفقیت پاک شد.', getMainKeyboard_());
      break;

    case '⏱️ زمان بررسی':
      sendTelegram_(chatId, '⏱️ بازه بررسی خودکار را انتخاب کنید:', getIntervalKeyboard_());
      break;

    case '⏳ حداقل مدت':
      sendTelegram_(chatId, '⏳ حداقل مدت زمان ویدیو را انتخاب کنید:', getMinDurationKeyboard_());
      break;

    case '🎯 مقصد ارسال':
      sendTelegram_(chatId, 'اعلانها کجا ارسال شوند؟', getDestinationKeyboard_());
      break;

    case '📝 قالب اعلان':
      sendTelegram_(chatId, '📝 یکی از قالبهای آماده را انتخاب کنید:', getTemplateKeyboard_());
      break;

    case '🚫 فیلتر شورتس':
      toggleShortsFilter_(chatId);
      break;

    case 'اسکن فوری 🔄':
      sendTelegram_(chatId, '🔄 در حال اسکن همزمان تمام منابع...');
      scanYouTubeSources(chatId);
      break;

    case '📥 ایمپورت فایل':
      sendTelegram_(chatId, 'فایل `.json` یا `.csv` (خروجی PocketTube) را مستقیماً در همین چت ارسال کنید.');
      break;

    // پردازش دکمههای مقصد ارسال
    case 'فقط خودم':
      updateDestination_(chatId, 'owner');
      break;
    case 'من + کانال':
      updateDestination_(chatId, 'both');
      break;
    case 'فقط کانال':
      updateDestination_(chatId, 'channel');
      break;
    case 'تغییر کانال مقصد ✏️':
      setStore_('chatState', { action: 'SET_TARGET_CHANNEL', pendingDest: getSettings_().destination });
      sendTelegram_(chatId, 'آیدی کانال تلگرام (مثلاً `@channel` یا `-100...`) را بفرستید:');
      break;

    // پردازش دکمههای بازه بررسی
    case '1 دقیقه':
    case '5 دقیقه':
    case '10 دقیقه':
    case '15 دقیقه':
    case '30 دقیقه':
      updateInterval_(chatId, parseInt(text, 10));
      break;

    // پردازش دکمههای حداقل مدت
    case 'همه (0)':
      updateMinDuration_(chatId, 0);
      break;
    case 'حداقل 1 دقیقه':
      updateMinDuration_(chatId, 60);
      break;
    case 'حداقل 5 دقیقه':
      updateMinDuration_(chatId, 300);
      break;
    case 'حداقل 10 دقیقه':
      updateMinDuration_(chatId, 600);
      break;

    // پردازش دکمههای قالب اعلان
    case 'قالب کامل':
      updateTemplate_(chatId, TEMPLATE_FULL, 'قالب کامل');
      break;
    case 'قالب مینیمال':
      updateTemplate_(chatId, TEMPLATE_MINIMAL, 'قالب مینیمال');
      break;
    case 'فقط لینک':
      updateTemplate_(chatId, TEMPLATE_LINK_ONLY, 'فقط لینک');
      break;
    case 'متن دلخواه ✏️':
      setStore_('chatState', { action: 'SET_TEMPLATE' });
      sendTelegram_(chatId, 'متن قالب دلخواه را بفرستید.\nمتغیرها: `{channel}` `{title}` `{duration}` `{url}`');
      break;

    default:
      // تشخیص هوشمند لینک یوتیوب یا @handle بدون نیاز به زدن دکمه افزودن
      if (tryAutoAddSource_(chatId, text)) return;
      sendTelegram_(chatId, 'دستور نامعتبر است. از دکمههای منو استفاده کنید.', getMainKeyboard_());
  }
}

function isMenuButton_(text) {
  const buttons = [
    'افزودن ➕', 'حذف 🗑', 'لیست 📋', '📚 افزودن پلی لیست', '🗑 حذف پلی لیست', '📚 پلی لیستها',
    'داشبورد 📊', 'تنظیمات ⚙️', 'اعلانها 🔔', 'عیبیابی 🛠', 'تست 🧪', '🧹 پاکسازی خطاها',
    '⏱️ زمان بررسی', '⏳ حداقل مدت', '🎯 مقصد ارسال', '📝 قالب اعلان', '🚫 فیلتر شورتس',
    'اسکن فوری 🔄', '📤 خروجی JSON', '📥 ایمپورت فایل', '⬅️ منوی اصلی', '🔙 بازگشت',
    'فقط خودم', 'من + کانال', 'فقط کانال', 'تغییر کانال مقصد ✏️',
    '1 دقیقه', '5 دقیقه', '10 دقیقه', '15 دقیقه', '30 دقیقه',
    'همه (0)', 'حداقل 1 دقیقه', 'حداقل 5 دقیقه', 'حداقل 10 دقیقه',
    'قالب کامل', 'قالب مینیمال', 'فقط لینک', 'متن دلخواه ✏️'
  ];
  return buttons.indexOf(text) !== -1;
}

// ==========================================
// افزودن هوشمند و ورودیهای مرحلهای
// ==========================================
function tryAutoAddSource_(chatId, text) {
  if (/([?&]list=|^(PL|UU)[a-zA-Z0-9_-]{10,})/.test(text)) {
    addPlaylistByInput_(chatId, text);
    return true;
  }
  if (/(youtube\.com|youtu\.be|^@[a-zA-Z0-9._-]{3,}|^UC[a-zA-Z0-9_-]{22}$)/i.test(text)) {
    addChannelByInput_(chatId, text);
    return true;
  }
  return false;
}

function addChannelByInput_(chatId, text) {
  const ch = resolveChannel_(text);
  if (!ch) {
    sendTelegram_(chatId, '❌ کانال پیدا نشد. لطفاً لینک معتبر، `@handle` یا `UC...` ارسال کنید.');
    return;
  }
  const channels = getStore_('channels', []);
  if (channels.some(function (c) { return c.id === ch.id; })) {
    sendTelegram_(chatId, '⚠️ کانال «' + ch.title + '» از قبل در لیست وجود دارد.');
    return;
  }
  channels.push(ch);
  setStore_('channels', channels);
  sendTelegram_(chatId, '✅ کانال «' + ch.title + '» (`' + ch.id + '`) اضافه شد.', getMainKeyboard_());
}

function addPlaylistByInput_(chatId, text) {
  const pl = resolvePlaylist_(text);
  if (!pl) {
    sendTelegram_(chatId, '❌ پلی لیست پیدا نشد. لینک یا شناسه `PL...` معتبر بفرستید.');
    return;
  }
  const playlists = getStore_('playlists', []);
  if (playlists.some(function (p) { return p.id === pl.id; })) {
    sendTelegram_(chatId, '⚠️ پلی لیست «' + pl.title + '» از قبل ثبت شده است.');
    return;
  }
  playlists.push(pl);
  setStore_('playlists', playlists);
  sendTelegram_(chatId, '✅ پلی لیست «' + pl.title + '» (`' + pl.id + '`) اضافه شد.', getMainKeyboard_());
}

function handleChatState_(chatId, state, text) {
  setStore_('chatState', null);

  if (state.action === 'ADD_CHANNEL') {
    addChannelByInput_(chatId, text);
  } else if (state.action === 'ADD_PLAYLIST') {
    addPlaylistByInput_(chatId, text);
  } else if (state.action === 'SET_TARGET_CHANNEL') {
    const s = getSettings_();
    s.targetChannelId = text.trim();
    if (state.pendingDest === 'both' || state.pendingDest === 'channel') {
      s.destination = state.pendingDest;
    } else if (s.destination === 'owner') {
      s.destination = 'both';
    }
    setStore_('settings', s);
    sendTelegram_(chatId, '✅ کانال مقصد روی `' + s.targetChannelId + '` تنظیم شد.', getSettingsKeyboard_());
  } else if (state.action === 'SET_TEMPLATE') {
    updateTemplate_(chatId, text, 'قالب دلخواه');
  }
}

function updateDestination_(chatId, dest) {
  const s = getSettings_();
  if ((dest === 'both' || dest === 'channel') && !s.targetChannelId) {
    setStore_('chatState', { action: 'SET_TARGET_CHANNEL', pendingDest: dest });
    sendTelegram_(chatId, 'آیدی کانال تلگرام مقصد (مثلاً `@channel` یا `-100...`) را ارسال کنید:');
    return;
  }
  s.destination = dest;
  setStore_('settings', s);
  sendTelegram_(chatId, '✅ مقصد اعلانها تغییر کرد به: ' + formatDestinationText_(s), getSettingsKeyboard_());
}

function updateInterval_(chatId, mins) {
  const s = getSettings_();
  s.intervalMinutes = mins;
  setStore_('settings', s);
  createScanTrigger_(mins);
  sendTelegram_(chatId, '✅ فاصله بررسی روی هر ' + mins + ' دقیقه تنظیم شد.', getSettingsKeyboard_());
}

function updateMinDuration_(chatId, sec) {
  const s = getSettings_();
  s.minDurationSec = sec;
  setStore_('settings', s);
  const label = sec === 0 ? 'بدون محدودیت' : (sec / 60) + ' دقیقه';
  sendTelegram_(chatId, '✅ حداقل مدت ویدیو روی «' + label + '» تنظیم شد.', getSettingsKeyboard_());
}

function updateTemplate_(chatId, tpl, label) {
  const s = getSettings_();
  s.template = tpl;
  setStore_('settings', s);
  sendTelegram_(chatId, '✅ ' + label + ' با موفقیت ذخیره شد.', getSettingsKeyboard_());
}

// ==========================================
// لیست و حذف شیشهای (Inline Keyboard + Callback)
// ==========================================
function handleCallbackQuery_(cq) {
  if (!cq.from || String(cq.from.id) !== String(OWNER_ID)) return;

  const chatId = String(cq.message.chat.id);
  const msgId = cq.message.message_id;
  const parts = String(cq.data || '').split(':');
  const cmd = parts[0];
  const key = parts[1];

  if (cmd === 'list') {
    const page = parseInt(parts[2] || '0', 10);
    sendInlineListMenu_(chatId, key, page, msgId);
    answerCallback_(cq.id);
  } else if (cmd === 'delpage') {
    const page = parseInt(parts[2] || '0', 10);
    sendInlineDeleteMenu_(chatId, key, page, msgId);
    answerCallback_(cq.id);
  } else if (cmd === 'del') {
    const idx = parseInt(parts[2], 10);
    const page = parseInt(parts[3] || '0', 10);
    const items = getStore_(key, []);
    if (idx >= 0 && idx < items.length) {
      const removed = items.splice(idx, 1)[0];
      setStore_(key, items);
      answerCallback_(cq.id, '🗑 «' + removed.title.slice(0, 25) + '» حذف شد');
    } else {
      answerCallback_(cq.id, 'مورد پیدا نشد');
    }
    sendInlineDeleteMenu_(chatId, key, page, msgId);
  }
}

function sendInlineListMenu_(chatId, key, page, editMsgId) {
  const items = getStore_(key, []);
  const label = key === 'channels' ? 'کانالها' : 'پلی لیستها';
  if (items.length === 0) {
    sendTelegram_(chatId, 'لیست ' + label + ' خالی است.');
    return;
  }

  const totalPages = Math.ceil(items.length / PAGE_SIZE);
  const safePage = Math.max(0, Math.min(page, totalPages - 1));
  const start = safePage * PAGE_SIZE;
  const slice = items.slice(start, start + PAGE_SIZE);

  const lines = slice.map(function (it, i) {
    const safeTitle = String(it.title).replace(/([_*`\[])/g, '\\$1');
    return (start + i + 1) + '. ' + safeTitle + '\n   🆔 `' + it.id + '`';
  });

  const text = '📋 *لیست ' + label + '* (' + items.length + ') — صفحه ' + (safePage + 1) + ' از ' + totalPages + '\n\n' + lines.join('\n');
  const nav = [];
  if (safePage > 0) nav.push({ text: '⬅️ قبلی', callback_data: 'list:' + key + ':' + (safePage - 1) });
  if (safePage < totalPages - 1) nav.push({ text: 'بعدی ➡️', callback_data: 'list:' + key + ':' + (safePage + 1) });

  const markup = nav.length > 0 ? { inline_keyboard: [nav] } : null;
  if (editMsgId) {
    editTelegram_(chatId, editMsgId, text, markup);
  } else {
    sendTelegram_(chatId, text, markup);
  }
}

function sendInlineDeleteMenu_(chatId, key, page, editMsgId) {
  const items = getStore_(key, []);
  const label = key === 'channels' ? 'کانال' : 'پلی لیست';
  if (items.length === 0) {
    const emptyMsg = 'لیست برای حذف خالی است.';
    if (editMsgId) editTelegram_(chatId, editMsgId, emptyMsg, null);
    else sendTelegram_(chatId, emptyMsg);
    return;
  }

  const totalPages = Math.ceil(items.length / PAGE_SIZE);
  const safePage = Math.max(0, Math.min(page, totalPages - 1));
  const start = safePage * PAGE_SIZE;
  const slice = items.slice(start, start + PAGE_SIZE);

  const rows = slice.map(function (it, i) {
    return [{
      text: '🗑 ' + (start + i + 1) + '. ' + String(it.title).slice(0, 32),
      callback_data: 'del:' + key + ':' + (start + i) + ':' + safePage
    }];
  });

  const nav = [];
  if (safePage > 0) nav.push({ text: '⬅️ قبلی', callback_data: 'delpage:' + key + ':' + (safePage - 1) });
  if (safePage < totalPages - 1) nav.push({ text: 'بعدی ➡️', callback_data: 'delpage:' + key + ':' + (safePage + 1) });
  if (nav.length > 0) rows.push(nav);

  const text = '🗑 برای حذف ' + label + ' روی نام آن کلیک کنید (صفحه ' + (safePage + 1) + ' از ' + totalPages + '):';
  const markup = { inline_keyboard: rows };
  if (editMsgId) {
    editTelegram_(chatId, editMsgId, text, markup);
  } else {
    sendTelegram_(chatId, text, markup);
  }
}

// ==========================================
// چرخش کلیدها و اسکن همزمان (fetchAll)
// ==========================================
function bumpDailyUsage_(delta) {
  const today = Utilities.formatDate(new Date(), 'Asia/Tehran', 'yyyy-MM-dd');
  let usage = getStore_('dailyUsage', { date: today, count: 0 });
  if (usage.date !== today) {
    usage = { date: today, count: 0 };
  }
  usage.count += delta;
  setStore_('dailyUsage', usage);
}

function fetchYouTubeWithRotation_(urlWithoutKey) {
  if (!YOUTUBE_API_KEYS || YOUTUBE_API_KEYS.length === 0) {
    throw new Error('هیچ کلید یوتیوبی تعریف نشده است.');
  }

  const props = PropertiesService.getScriptProperties();
  let activeIndex = parseInt(props.getProperty('activeKeyIndex') || '0', 10);
  if (activeIndex >= YOUTUBE_API_KEYS.length) activeIndex = 0;

  const sep = urlWithoutKey.indexOf('?') === -1 ? '?' : '&';

  for (let attempt = 0; attempt < YOUTUBE_API_KEYS.length; attempt++) {
    const idx = (activeIndex + attempt) % YOUTUBE_API_KEYS.length;
    const fullUrl = urlWithoutKey + sep + 'key=' + encodeURIComponent(YOUTUBE_API_KEYS[idx]);

    try {
      const res = UrlFetchApp.fetch(fullUrl, { muteHttpExceptions: true });
      const code = res.getResponseCode();
      bumpDailyUsage_(1);

      if (code === 200) {
        if (idx !== activeIndex) props.setProperty('activeKeyIndex', String(idx));
        return JSON.parse(res.getContentText());
      }

      if (code === 400 || code === 403 || code === 429) {
        const nextIdx = (idx + 1) % YOUTUBE_API_KEYS.length;
        props.setProperty('activeKeyIndex', String(nextIdx));
        continue;
      }

      throw new Error('HTTP ' + code);
    } catch (err) {
      logError_('YouTubeAPI', err.message);
    }
  }

  notifyQuotaExhaustedOnce_();
  throw new Error('تمام کلیدهای یوتیوب با خطا یا اتمام سهمیه مواجه شدند.');
}

function notifyQuotaExhaustedOnce_() {
  const cache = CacheService.getScriptCache();
  if (cache.get('quota_alert_sent')) return;
  cache.put('quota_alert_sent', '1', 3600);
  sendTelegram_(OWNER_ID, '⚠️ *هشدار سهمیه:* تمام کلیدهای API یوتیوب به سقف سهمیه رسیدند یا با خطا مواجه شدند.');
}

function resolveChannel_(input) {
  try {
    const clean = input.trim();
    const ucMatch = clean.match(/(UC[a-zA-Z0-9_-]{22})/);
    if (ucMatch) {
      const data = fetchYouTubeWithRotation_('https://www.googleapis.com/youtube/v3/channels?part=snippet&id=' + ucMatch[1]);
      if (data.items && data.items.length > 0) return { id: data.items[0].id, title: data.items[0].snippet.title };
    }
    const handleMatch = clean.match(/@([a-zA-Z0-9._-]+)/);
    if (handleMatch) {
      const data = fetchYouTubeWithRotation_('https://www.googleapis.com/youtube/v3/channels?part=snippet&forHandle=' + encodeURIComponent(handleMatch[1]));
      if (data.items && data.items.length > 0) return { id: data.items[0].id, title: data.items[0].snippet.title };
    }
    const q = clean.replace(/https?:\/\/(www\.)?youtube\.com\/(c\/|user\/)?/i, '');
    const search = fetchYouTubeWithRotation_('https://www.googleapis.com/youtube/v3/search?part=snippet&type=channel&maxResults=1&q=' + encodeURIComponent(q));
    if (search.items && search.items.length > 0) return { id: search.items[0].snippet.channelId, title: search.items[0].snippet.title };
  } catch (err) {
    logError_('resolveChannel', err.message);
  }
  return null;
}

function resolvePlaylist_(input) {
  try {
    const match = input.match(/[?&]list=([a-zA-Z0-9_-]+)/) || input.match(/(PL[a-zA-Z0-9_-]+|UU[a-zA-Z0-9_-]+)/);
    if (!match) return null;
    const data = fetchYouTubeWithRotation_('https://www.googleapis.com/youtube/v3/playlists?part=snippet&id=' + encodeURIComponent(match[1]));
    if (data.items && data.items.length > 0) return { id: data.items[0].id, title: data.items[0].snippet.title };
  } catch (err) {
    logError_('resolvePlaylist', err.message);
  }
  return null;
}

function scanYouTubeSources(manualChatId) {
  try {
    const settings = getSettings_();
    if (!settings.notificationsEnabled && !manualChatId) {
      console.log('اعلانها غیرفعال هستند.');
      return;
    }

    const channels = getStore_('channels', []);
    const playlists = getStore_('playlists', []);
    const baselines = getStore_('sourceBaselines', {});
    let seen = getStore_('seenVideoIds', []);
    const seenSet = {};
    seen.forEach(function (id) { seenSet[id] = true; });

    const targets = [];
    channels.forEach(function (c) { targets.push({ playlistId: c.id.replace(/^UC/, 'UU'), label: c.title }); });
    playlists.forEach(function (p) { targets.push({ playlistId: p.id, label: p.title }); });

    if (targets.length === 0) {
      if (manualChatId) sendTelegram_(manualChatId, '⚠️ لیست کانالها و پلی لیستها خالی است.');
      return;
    }

    const props = PropertiesService.getScriptProperties();
    let activeIndex = parseInt(props.getProperty('activeKeyIndex') || '0', 10);
    if (activeIndex >= YOUTUBE_API_KEYS.length) activeIndex = 0;

    const baseUrls = targets.map(function (t) {
      return 'https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&maxResults=5&playlistId=' + encodeURIComponent(t.playlistId);
    });
    const requests = baseUrls.map(function (u) {
      return { url: u + '&key=' + encodeURIComponent(YOUTUBE_API_KEYS[activeIndex]), muteHttpExceptions: true };
    });

    const responses = UrlFetchApp.fetchAll(requests);
    bumpDailyUsage_(responses.length);

    const newVideos = [];
    targets.forEach(function (t, idx) {
      try {
        let data = null;
        const code = responses[idx].getResponseCode();
        if (code === 200) {
          data = JSON.parse(responses[idx].getContentText());
        } else if (code === 400 || code === 403 || code === 429) {
          data = fetchYouTubeWithRotation_(baseUrls[idx]);
        } else {
          throw new Error('HTTP ' + code);
        }

        if (!data || !data.items || data.items.length === 0) return;
        const latestVid = data.items[0].contentDetails && data.items[0].contentDetails.videoId;
        if (!latestVid) return;

        if (!baselines[t.playlistId]) {
          baselines[t.playlistId] = latestVid;
          data.items.forEach(function (item) {
            const vid = item.contentDetails && item.contentDetails.videoId;
            if (vid && !seenSet[vid]) {
              seenSet[vid] = true;
              seen.unshift(vid);
            }
          });
          return;
        }

        if (baselines[t.playlistId] === latestVid) return;

        for (let i = 0; i < data.items.length; i++) {
          const item = data.items[i];
          const vid = item.contentDetails && item.contentDetails.videoId;
          if (!vid || vid === baselines[t.playlistId]) break;

          if (!seenSet[vid]) {
            seenSet[vid] = true;
            seen.unshift(vid);
            newVideos.push({
              videoId: vid,
              title: item.snippet.title,
              channel: item.snippet.videoOwnerChannelTitle || t.label
            });
          }
        }
        baselines[t.playlistId] = latestVid;
      } catch (err) {
        logError_('scanTarget:' + t.playlistId, err.message);
      }
    });

    let sentCount = 0;
    if (newVideos.length > 0) {
      const ids = newVideos.map(function (v) { return v.videoId; });
      const detailsMap = fetchVideoDetailsMap_(ids);

      newVideos.reverse().forEach(function (v) {
        const info = detailsMap[v.videoId];
        if (!info || info.isUpcoming) return;
        if (settings.minDurationSec > 0 && info.seconds < settings.minDurationSec) return;
        if (settings.filterShorts && (info.seconds <= 60 || /#shorts/i.test(v.title))) return;

        dispatchVideoNotification_(v, info.durationText, settings);
        sentCount++;
      });
    }

    setStore_('sourceBaselines', baselines);
    setStore_('seenVideoIds', seen.slice(0, MAX_SEEN_VIDEOS));
    PropertiesService.getScriptProperties().setProperty('lastScanTime', formatPersianDate_(new Date()));

    if (manualChatId) {
      sendTelegram_(manualChatId, '✅ اسکن همزمان ' + targets.length + ' منبع تمام شد.\n🎬 ویدیوهای جدید ارسالشده: ' + sentCount);
    }
  } catch (err) {
    logError_('scanYouTubeSources', err.message);
    if (manualChatId) sendTelegram_(manualChatId, '❌ خطا در اسکن فوری: ' + err.message);
  }
}

function fetchVideoDetailsMap_(videoIds) {
  const map = {};
  for (let i = 0; i < videoIds.length; i += 50) {
    const chunk = videoIds.slice(i, i + 50);
    const data = fetchYouTubeWithRotation_('https://www.googleapis.com/youtube/v3/videos?part=contentDetails,snippet&id=' + chunk.join(','));
    if (!data.items) continue;

    data.items.forEach(function (item) {
      const iso = (item.contentDetails && item.contentDetails.duration) || 'PT0S';
      const parsed = parseIsoDuration_(iso);
      const liveStatus = item.snippet && item.snippet.liveBroadcastContent;
      map[item.id] = {
        durationText: parsed.formatted,
        seconds: parsed.seconds,
        isUpcoming: liveStatus === 'upcoming'
      };
    });
  }
  return map;
}

function parseIsoDuration_(iso) {
  const match = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return { formatted: '00:00', seconds: 0 };
  const h = parseInt(match[1] || '0', 10);
  const m = parseInt(match[2] || '0', 10);
  const s = parseInt(match[3] || '0', 10);
  const pad = function (n) { return n < 10 ? '0' + n : String(n); };
  const formatted = h > 0 ? (h + ':' + pad(m) + ':' + pad(s)) : (pad(m) + ':' + pad(s));
  return { formatted: formatted, seconds: h * 3600 + m * 60 + s };
}

function dispatchVideoNotification_(video, durationText, settings) {
  const videoUrl = 'https://www.youtube.com/watch?v=' + video.videoId;
  const thumbUrl = 'https://i.ytimg.com/vi/' + video.videoId + '/hqdefault.jpg';
  const caption = (settings.template || TEMPLATE_FULL)
    .replace(/\{channel\}/g, video.channel)
    .replace(/\{title\}/g, video.title)
    .replace(/\{duration\}/g, durationText)
    .replace(/\{url\}/g, videoUrl);
  const watchBtn = { inline_keyboard: [[{ text: '▶️ تماشا در یوتیوب', url: videoUrl }]] };

  if (settings.destination === 'owner' || settings.destination === 'both') {
    sendTelegramPhoto_(OWNER_ID, thumbUrl, caption, watchBtn);
  }
  if ((settings.destination === 'channel' || settings.destination === 'both') && settings.targetChannelId) {
    sendTelegramPhoto_(settings.targetChannelId, thumbUrl, caption, watchBtn);
  }
}

// ==========================================
// داشبورد پیشرفته، تنظیمات، تست و بکاپ
// ==========================================
function formatDestinationText_(s) {
  if (s.destination === 'both') return 'مدیر + کانال: ' + (s.targetChannelId || 'تنظیم نشده');
  if (s.destination === 'channel') return 'فقط کانال: ' + (s.targetChannelId || 'تنظیم نشده');
  return 'فقط مدیر';
}

function getBotUsername_() {
  const cache = CacheService.getScriptCache();
  const cached = cache.get('bot_username');
  if (cached) return cached;
  try {
    const res = JSON.parse(UrlFetchApp.fetch('https://api.telegram.org/bot' + BOT_TOKEN + '/getMe', { muteHttpExceptions: true }).getContentText());
    if (res.ok && res.result && res.result.username) {
      cache.put('bot_username', '@' + res.result.username, 21600);
      return '@' + res.result.username;
    }
  } catch (e) {}
  return '@bot';
}

function sendSettingsSummary_(chatId) {
  const s = getSettings_();
  const minText = s.minDurationSec === 0 ? 'بدون محدودیت' : Math.round(s.minDurationSec / 60) + ' دقیقه';
  const text = [
    '⚙️ *تنظیمات ربات*',
    '',
    '⏱️ فاصله بررسی: هر ' + s.intervalMinutes + ' دقیقه',
    '⏳ حداقل مدت عمومی: ' + minText,
    '🚫 فیلتر شورتس: ' + (s.filterShorts ? 'فعال ✅' : 'غیرفعال ❌'),
    '🎯 مقصد: ' + formatDestinationText_(s),
    '',
    'یک گزینه را انتخاب کنید:'
  ].join('\n');
  sendTelegram_(chatId, text, getSettingsKeyboard_());
}

function sendDashboard_(chatId) {
  const props = PropertiesService.getScriptProperties();
  const channels = getStore_('channels', []);
  const playlists = getStore_('playlists', []);
  const settings = getSettings_();
  const usage = getStore_('dailyUsage', { date: '-', count: 0 });
  const activeKey = parseInt(props.getProperty('activeKeyIndex') || '0', 10) + 1;
  const lastScan = props.getProperty('lastScanTime') || 'هنوز انجام نشده';

  const totalQuota = YOUTUBE_API_KEYS.length * 10000;
  const used = Math.min(usage.count, totalQuota);
  const remaining = Math.max(0, totalQuota - used);
  const pct = Math.round((used / totalQuota) * 100);
  const filledBars = Math.round(pct / 10);
  const bar = '[' + '🟩'.repeat(filledBars) + '⬜'.repeat(10 - filledBars) + '] ' + pct + '%';

  const text = [
    '📊 *داشبورد وضعیت ربات*',
    '',
    '🤖 شناسه ربات: ' + getBotUsername_(),
    '📺 کانالهای فعال: ' + channels.length,
    '📚 پلی لیستها: ' + playlists.length,
    '⏱️ فاصله بررسی: هر ' + settings.intervalMinutes + ' دقیقه',
    '🔔 وضعیت اعلانها: ' + (settings.notificationsEnabled ? 'فعال ✅' : 'غیرفعال ❌'),
    '🎯 مقصد اعلانها: ' + formatDestinationText_(settings),
    '',
    '🔋 *وضعیت سهمیه روزانه YouTube:*',
    bar,
    '🔹 مصرف امروز: ' + used.toLocaleString('en-US') + ' از ' + totalQuota.toLocaleString('en-US') + ' واحد',
    '🟢 سهمیه باقیمانده: ' + remaining.toLocaleString('en-US') + ' واحد',
    '🔑 کلید فعال: کلید شماره ' + activeKey + ' از ' + YOUTUBE_API_KEYS.length + ' (چرخش خودکار فعال 🔄)',
    '⏳ زمان شارژ مجدد: ساعت 11:30 صبح',
    '',
    '🕒 آخرین بررسی: ' + lastScan
  ].join('\n');
  sendTelegram_(chatId, text);
}

function toggleNotifications_(chatId) {
  const s = getSettings_();
  s.notificationsEnabled = !s.notificationsEnabled;
  setStore_('settings', s);
  sendTelegram_(chatId, s.notificationsEnabled ? '🔔 اعلانها فعال شدند.' : '🔕 اعلانها موقتاً غیرفعال شدند.');
}

function toggleShortsFilter_(chatId) {
  const s = getSettings_();
  s.filterShorts = !s.filterShorts;
  setStore_('settings', s);
  sendTelegram_(chatId, s.filterShorts ? '🚫 فیلتر ویدیوهای Shorts فعال شد.' : '✅ فیلتر Shorts غیرفعال شد.', getSettingsKeyboard_());
}

function runTestDispatch_(chatId) {
  try {
    const channels = getStore_('channels', []);
    const playlists = getStore_('playlists', []);
    let targetId = null;
    let label = '';

    if (channels.length > 0) {
      targetId = channels[0].id.replace(/^UC/, 'UU');
      label = channels[0].title;
    } else if (playlists.length > 0) {
      targetId = playlists[0].id;
      label = playlists[0].title;
    }

    if (!targetId) {
      sendTelegram_(chatId, '⚠️ ابتدا حداقل یک کانال یا پلی لیست اضافه کنید.');
      return;
    }

    const res = fetchYouTubeWithRotation_('https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&maxResults=1&playlistId=' + encodeURIComponent(targetId));
    if (!res.items || res.items.length === 0) {
      sendTelegram_(chatId, '❌ ویدیویی برای تست پیدا نشد.');
      return;
    }

    const item = res.items[0];
    const vid = item.contentDetails.videoId;
    const details = fetchVideoDetailsMap_([vid])[vid] || { durationText: '00:00' };
    dispatchVideoNotification_({
      videoId: vid,
      title: item.snippet.title,
      channel: item.snippet.videoOwnerChannelTitle || label
    }, details.durationText, getSettings_());
  } catch (err) {
    logError_('runTest', err.message);
    sendTelegram_(chatId, '❌ خطا در اجرای تست: ' + err.message);
  }
}

function sendDiagnostics_(chatId) {
  try {
    const wh = JSON.parse(UrlFetchApp.fetch('https://api.telegram.org/bot' + BOT_TOKEN + '/getWebhookInfo', { muteHttpExceptions: true }).getContentText());
    const whUrl = (wh.ok && wh.result && wh.result.url) ? wh.result.url : 'تنظیم نشده';
    const pending = (wh.ok && wh.result) ? wh.result.pending_update_count : '-';
    const activeKey = parseInt(PropertiesService.getScriptProperties().getProperty('activeKeyIndex') || '0', 10) + 1;
    const errors = getStore_('lastErrors', []);

    let msg = '🛠 *گزارش عیبیابی*\n';
    msg += '🌐 وبهوک: `' + whUrl + '`\n';
    msg += '⏳ صف پیامها: ' + pending + '\n';
    msg += '🔑 کلید فعال فعلی: #' + activeKey + '\n';
    msg += '❗️ خطاهای اخیر: ' + errors.length + '\n';
    if (errors.length > 0) {
      msg += '\nآخرین خطا:\n`' + errors[0].time + ' | ' + errors[0].context + ': ' + errors[0].message + '`';
    }
    sendTelegram_(chatId, msg);
  } catch (err) {
    sendTelegram_(chatId, '❌ خطا در دریافت اطلاعات عیبیابی: ' + err.message);
  }
}

function exportJsonBackup_(chatId) {
  try {
    const backup = {
      exportedAt: new Date().toISOString(),
      channels: getStore_('channels', []),
      playlists: getStore_('playlists', []),
      settings: getSettings_()
    };
    const blob = Utilities.newBlob(JSON.stringify(backup, null, 2), 'application/json', 'youtube-backup.json');
    UrlFetchApp.fetch('https://api.telegram.org/bot' + BOT_TOKEN + '/sendDocument', {
      method: 'post',
      payload: { chat_id: String(chatId), caption: '📤 فایل پشتیبان کانالها، پلی لیستها و تنظیمات', document: blob },
      muteHttpExceptions: true
    });
  } catch (err) {
    logError_('exportJson', err.message);
    sendTelegram_(chatId, '❌ خطا در ساخت فایل خروجی: ' + err.message);
  }
}

function handleDocumentImport_(chatId, doc) {
  try {
    const name = (doc.file_name || '').toLowerCase();
    const isJson = name.indexOf('.json') !== -1;
    const isCsv = name.indexOf('.csv') !== -1;
    if (!isJson && !isCsv) {
      sendTelegram_(chatId, '⚠️ لطفاً فقط فایل `.json` یا `.csv` ارسال کنید.');
      return;
    }

    const fileData = JSON.parse(UrlFetchApp.fetch('https://api.telegram.org/bot' + BOT_TOKEN + '/getFile?file_id=' + doc.file_id).getContentText());
    if (!fileData.ok) throw new Error('دریافت مسیر فایل ناموفق بود.');

    const rawText = UrlFetchApp.fetch('https://api.telegram.org/file/bot' + BOT_TOKEN + '/' + fileData.result.file_path).getContentText();
    const current = getStore_('channels', []);
    const existingIds = {};
    current.forEach(function (c) { existingIds[c.id] = true; });
    let addedChannels = 0;
    let addedPlaylists = 0;

    if (isCsv) {
      Utilities.parseCsv(rawText).forEach(function (row) {
        const match = row.join(' ').match(/(UC[a-zA-Z0-9_-]{22})/);
        if (match && !existingIds[match[1]]) {
          existingIds[match[1]] = true;
          const title = (row[0] && row[0] !== 'Title') ? row[0].trim() : match[1];
          current.push({ id: match[1], title: title });
          addedChannels++;
        }
      });
      setStore_('channels', current);
    } else {
      const parsed = JSON.parse(rawText);
      if (Array.isArray(parsed.channels)) {
        parsed.channels.forEach(function (ch) {
          if (ch && ch.id && !existingIds[ch.id]) {
            existingIds[ch.id] = true;
            current.push({ id: ch.id, title: ch.title || ch.id });
            addedChannels++;
          }
        });
        setStore_('channels', current);
      }
      if (Array.isArray(parsed.playlists)) {
        const currentPl = getStore_('playlists', []);
        parsed.playlists.forEach(function (pl) {
          if (pl && pl.id && !currentPl.some(function (p) { return p.id === pl.id; })) {
            currentPl.push({ id: pl.id, title: pl.title || pl.id });
            addedPlaylists++;
          }
        });
        setStore_('playlists', currentPl);
      }
      if (parsed.settings && typeof parsed.settings === 'object') {
        setStore_('settings', Object.assign({}, getSettings_(), parsed.settings));
      }
    }

    sendTelegram_(chatId, '📥 ایمپورت با موفقیت انجام شد!\n📺 کانالهای جدید: ' + addedChannels + '\n📚 پلی لیستهای جدید: ' + addedPlaylists, getMainKeyboard_());
  } catch (err) {
    logError_('importFile', err.message);
    sendTelegram_(chatId, '❌ خطا در پردازش فایل: ' + err.message);
  }
}

// ==========================================
// توابع ارتباط با تلگرام
// ==========================================
function sendTelegram_(chatId, text, replyMarkup) {
  const payload = {
    chat_id: String(chatId),
    text: text,
    parse_mode: 'Markdown',
    disable_web_page_preview: true
  };
  if (replyMarkup) payload.reply_markup = replyMarkup;

  const url = 'https://api.telegram.org/bot' + BOT_TOKEN + '/sendMessage';
  const res = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });

  if (res.getResponseCode() !== 200) {
    delete payload.parse_mode;
    UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    });
  }
}

function editTelegram_(chatId, messageId, text, replyMarkup) {
  const payload = {
    chat_id: String(chatId),
    message_id: messageId,
    text: text,
    parse_mode: 'Markdown',
    disable_web_page_preview: true
  };
  if (replyMarkup) payload.reply_markup = replyMarkup;

  const url = 'https://api.telegram.org/bot' + BOT_TOKEN + '/editMessageText';
  const res = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) {
    delete payload.parse_mode;
    UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    });
  }
}

function answerCallback_(callbackQueryId, text) {
  const payload = { callback_query_id: callbackQueryId };
  if (text) payload.text = text;
  UrlFetchApp.fetch('https://api.telegram.org/bot' + BOT_TOKEN + '/answerCallbackQuery', {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
}

function sendTelegramPhoto_(chatId, photoUrl, caption, replyMarkup) {
  const safeCaption = String(caption || '').slice(0, 1020);
  const payload = {
    chat_id: String(chatId),
    photo: photoUrl,
    caption: safeCaption
  };
  if (replyMarkup) payload.reply_markup = replyMarkup;

  const res = UrlFetchApp.fetch('https://api.telegram.org/bot' + BOT_TOKEN + '/sendPhoto', {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });

  if (res.getResponseCode() !== 200) {
    logError_('sendPhoto', res.getContentText());
    sendTelegram_(chatId, safeCaption, replyMarkup);
  }
}

// ==========================================
// تنظیم خودکار وبهوک و تریگر زمانی
// ==========================================
function createScanTrigger_(minutes) {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'scanYouTubeSources') {
      ScriptApp.deleteTrigger(t);
    }
  });
  ScriptApp.newTrigger('scanYouTubeSources')
    .timeBased()
    .everyMinutes(minutes || 15)
    .create();
}

function setWebhook() {
  try {
    const res = UrlFetchApp.fetch('https://api.telegram.org/bot' + BOT_TOKEN + '/setWebhook?url=' + encodeURIComponent(WEB_APP_URL));
    console.log('نتیجه وبهوک: ' + res.getContentText());
    createScanTrigger_(getSettings_().intervalMinutes || 15);
    console.log('تریگر زمانی scanYouTubeSources با موفقیت ساخته شد.');
  } catch (err) {
    console.log('خطا در setWebhook: ' + err.message);
  }
}
