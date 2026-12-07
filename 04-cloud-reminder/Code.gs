// ==========================================
// تنظیمات اصلی ربات
// ==========================================
const BOT_TOKEN = 'توکن_ربات_تلگرام_را_اینجا_بگذارید';
const WEB_APP_URL = 'آدرس_وب_اپ_دیپلوی_شده_را_اینجا_بگذارید';

const PRIORITIES = {
  urgent: '🔴 فوری',
  work: '🟡 کاری',
  personal: '🔵 شخصی'
};
const REPEATS = {
  none: 'یک‌بار',
  daily: 'هر روز',
  weekly: 'هر هفته',
  monthly: 'هر ماه'
};

// ==========================================
// کیبوردهای تلگرام
// ==========================================
function getMainKeyboard_() {
  return {
    keyboard: [
      ['➕ یادآور جدید', '📋 لیست یادآورها'],
      ['📊 گزارش', '🗑 پاک کردن همه'],
      ['⚙️ تنظیمات']
    ],
    resize_keyboard: true
  };
}

function getWizardTimeKeyboard_() {
  return {
    inline_keyboard: [
      [
        { text: '⏰ ۱ دقیقه', callback_data: 'wz:m:1' },
        { text: '⏰ ۵ دقیقه', callback_data: 'wz:m:5' },
        { text: '⏰ ۱۵ دقیقه', callback_data: 'wz:m:15' }
      ],
      [
        { text: '⏰ ۱ ساعت', callback_data: 'wz:m:60' },
        { text: '📅 امروز', callback_data: 'wz:d:today' },
        { text: '📅 فردا', callback_data: 'wz:d:tom' }
      ],
      [
        { text: '🔁 هر روز', callback_data: 'wz:r:daily' },
        { text: '🔁 هر هفته', callback_data: 'wz:r:weekly' },
        { text: '🔁 هر ماه', callback_data: 'wz:r:monthly' }
      ],
      [{ text: '🔙 بازگشت', callback_data: 'wz:cancel' }]
    ]
  };
}

function getSuggestedHoursKeyboard_() {
  return {
    inline_keyboard: [
      [
        { text: '08:00', callback_data: 'wz:h:08:00' },
        { text: '12:00', callback_data: 'wz:h:12:00' },
        { text: '18:00', callback_data: 'wz:h:18:00' },
        { text: '21:00', callback_data: 'wz:h:21:00' }
      ],
      [{ text: '🔙 بازگشت', callback_data: 'wz:cancel' }]
    ]
  };
}

function getPriorityKeyboard_(prefix) {
  return {
    inline_keyboard: [
      [
        { text: '🔴 فوری', callback_data: prefix + 'urgent' },
        { text: '🟡 کاری', callback_data: prefix + 'work' },
        { text: '🔵 شخصی', callback_data: prefix + 'personal' }
      ]
    ]
  };
}

// ==========================================
// مدیریت حافظه با قفل همزمانی (PropertiesService)
// ==========================================
function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function getStore_(key, fallback) {
  try {
    const raw = PropertiesService.getScriptProperties().getProperty(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (err) {
    console.log('خطا در خواندن حافظه ' + key + ': ' + err.message);
    return fallback;
  }
}

function setStore_(key, value) {
  PropertiesService.getScriptProperties().setProperty(key, JSON.stringify(value));
}

function getUserSettings_(chatId) {
  const all = getStore_('userSettings', {});
  return all[chatId] || {
    morningEnabled: true,
    morningTime: '08:00',
    lastMorningDate: '',
    dndEnabled: false,
    dndStart: '23:00',
    dndEnd: '07:00'
  };
}

function saveUserSettings_(chatId, s) {
  const all = getStore_('userSettings', {});
  all[chatId] = s;
  setStore_('userSettings', all);
}

function getUserStats_(chatId) {
  const all = getStore_('userStats', {});
  return all[chatId] || { totalCreated: 0, completed: 0 };
}

function bumpStat_(chatId, field) {
  const all = getStore_('userStats', {});
  if (!all[chatId]) all[chatId] = { totalCreated: 0, completed: 0 };
  all[chatId][field] = (all[chatId][field] || 0) + 1;
  setStore_('userStats', all);
}

// ==========================================
// توابع تاریخ شمسی و زمان تهران (Asia/Tehran)
// ==========================================
function toEnDigits_(str) {
  return String(str || '')
    .replace(/[۰-۹]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); })
    .replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); });
}

function tehranParts_(dateObj) {
  const d = dateObj || new Date();
  const s = Utilities.formatDate(d, 'Asia/Tehran', 'yyyy-MM-dd HH:mm');
  return { dateStr: s.slice(0, 10), timeStr: s.slice(11, 16) };
}

function makeTehranDate_(dateStr, hh, mm) {
  const pad = function (n) { return n < 10 ? '0' + n : String(n); };
  return new Date(dateStr + 'T' + pad(hh) + ':' + pad(mm) + ':00+03:30');
}

function formatJalali_(ms) {
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false,
      timeZone: 'Asia/Tehran'
    }).format(new Date(ms));
  } catch (e) {
    return Utilities.formatDate(new Date(ms), 'Asia/Tehran', 'yyyy/MM/dd HH:mm');
  }
}

function jalaliToGregorian_(jy, jm, jd) {
  let gy = (jy <= 979) ? 621 : 1600;
  jy -= (jy <= 979) ? 0 : 979;
  let days = (365 * jy) + (Math.floor(jy / 33) * 8) + Math.floor(((jy % 33) + 3) / 4) + 78 + jd + ((jm < 7) ? (jm - 1) * 31 : ((jm - 7) * 30) + 186);
  gy += 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * Math.floor(--days / 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  gy += Math.floor((days - 1) / 365);
  if (days > 365) days = (days - 1) % 365;
  let gd = days + 1;
  const salA = [0, 31, ((gy % 4 === 0 && gy % 100 !== 0) || (gy % 400 === 0)) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 0;
  for (; gm < 13; gm++) {
    if (gd <= salA[gm]) break;
    gd -= salA[gm];
  }
  return [gy, gm, gd];
}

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
    const updKey = 'upd_' + update.update_id;
    if (cache.get(updKey)) {
      return HtmlService.createHtmlOutput('OK');
    }
    cache.put(updKey, '1', 300);

    withLock_(function () {
      if (update.callback_query) {
        handleCallback_(update.callback_query);
        return;
      }
      const msg = update.message;
      if (msg && msg.chat) {
        handleMessage_(msg);
      }
    });
  } catch (err) {
    console.log('خطا در doPost: ' + err.message);
  }
  return HtmlService.createHtmlOutput('OK');
}

// ==========================================
// پردازش پیام‌ها، فوروارد و ثبت سریع
// ==========================================
function handleMessage_(msg) {
  const chatId = String(msg.chat.id);
  const rawText = toEnDigits_((msg.text || msg.caption || '').trim());
  const states = getStore_('chatStates', {});

  // روش ج: پیام فورواردشده
  if (msg.forward_date || msg.forward_origin) {
    const fwdText = rawText || 'پیام فورواردشده بدون متن';
    states[chatId] = { step: 'WZ_TIME', text: fwdText, repeat: 'none', dayOffset: 0 };
    setStore_('chatStates', states);
    sendTelegram_(chatId, '📩 متن پیام فورواردشده ذخیره شد.\nزمان یادآوری را انتخاب یا تایپ کنید:', getWizardTimeKeyboard_());
    return;
  }

  if (!rawText) return;

  if (rawText === '/start' || rawText === '🔙 بازگشت') {
    delete states[chatId];
    setStore_('chatStates', states);
    sendTelegram_(chatId, 'سلام! ⏰ ربات یادآور ابری آماده است.\nمی‌توانی از دکمه‌ها استفاده کنی یا سریع بنویسی (مثلاً: `18:30 ارسال گزارش #فوری` یا `5 تماس با مشتری`):', getMainKeyboard_());
    return;
  }

  // دکمه‌های اصلی
  if (rawText === '➕ یادآور جدید') {
    states[chatId] = { step: 'WZ_TIME', repeat: 'none', dayOffset: 0 };
    setStore_('chatStates', states);
    sendTelegram_(chatId, '⏱️ زمان یا تکرار یادآور را انتخاب کنید:', getWizardTimeKeyboard_());
    return;
  }
  if (rawText === '📋 لیست یادآورها') {
    delete states[chatId];
    setStore_('chatStates', states);
    sendReminderList_(chatId);
    return;
  }
  if (rawText === '📊 گزارش') {
    sendStatsReport_(chatId);
    return;
  }
  if (rawText === '🗑 پاک کردن همه') {
    const list = getStore_('reminders', []).filter(function (r) { return r.chatId !== chatId; });
    setStore_('reminders', list);
    sendTelegram_(chatId, '🗑 تمام یادآورهای شما پاک شدند.', getMainKeyboard_());
    return;
  }
  if (rawText === '⚙️ تنظیمات') {
    sendSettingsMenu_(chatId, null);
    return;
  }

  // بررسی وضعیت گفتگوی فعال (ویزارد / ویرایش / تنظیمات)
  const st = states[chatId];
  if (st) {
    handleStatefulInput_(chatId, st, rawText, states);
    return;
  }

  // روش ب: ثبت متنی سریع
  const quick = parseQuickReminder_(rawText);
  if (quick) {
    createReminder_(chatId, quick.text, quick.dueAt, quick.repeat, quick.priority);
    return;
  }

  sendTelegram_(chatId, 'متوجه زمان نشدم 🤔 مثال: `5 تماس`، `18:30 جلسه`، `هرروز 08:00 ورزش` یا `1405/10/15 09:30 قسط`');
}

function handleStatefulInput_(chatId, st, text, states) {
  if (st.step === 'WZ_HOUR') {
    const hm = parseHourMinute_(text);
    if (!hm) {
      sendTelegram_(chatId, '❌ فرمت ساعت نامعتبر است. مثال: `18:30` یا `8`');
      return;
    }
    st.dueAt = computeDueFromDayAndTime_(st.dayOffset || 0, hm[0], hm[1]);
    if (st.text) {
      st.step = 'WZ_PRI';
      setStore_('chatStates', states);
      sendTelegram_(chatId, '🏷 اولویت یادآور را انتخاب کنید:', getPriorityKeyboard_('wz:p:'));
    } else {
      st.step = 'WZ_TEXT';
      setStore_('chatStates', states);
      sendTelegram_(chatId, '📝 متن یادآور را بنویسید:');
    }
    return;
  }

  if (st.step === 'WZ_TIME') {
    const hm = parseHourMinute_(text);
    const quick = parseQuickReminder_(text + ' یادآوری');
    if (hm) {
      st.dueAt = computeDueFromDayAndTime_(0, hm[0], hm[1]);
    } else if (quick) {
      st.dueAt = quick.dueAt;
      st.repeat = quick.repeat;
    } else {
      sendTelegram_(chatId, '❌ از دکمه‌ها استفاده کنید یا ساعت/تاریخ شمسی معتبر (مثل `18:30` یا `1405/10/15 09:30`) بفرستید.');
      return;
    }
    st.step = 'WZ_PRI';
    setStore_('chatStates', states);
    sendTelegram_(chatId, '🏷 اولویت یادآور را انتخاب کنید:', getPriorityKeyboard_('wz:p:'));
    return;
  }

  if (st.step === 'WZ_TEXT') {
    const extracted = extractPriority_(text);
    st.text = extracted.text;
    st.step = 'WZ_PRI';
    setStore_('chatStates', states);
    sendTelegram_(chatId, '🏷 اولویت یادآور را انتخاب کنید:', getPriorityKeyboard_('wz:p:'));
    return;
  }

  if (st.step === 'EDIT_TEXT') {
    updateReminderField_(chatId, st.remId, { text: text }, '✅ متن یادآور بروزرسانی شد.');
    delete states[chatId];
    setStore_('chatStates', states);
    return;
  }

  if (st.step === 'EDIT_TIME') {
    const quick = parseQuickReminder_(text + ' x');
    const hm = parseHourMinute_(text);
    let newDue = null;
    if (quick) newDue = quick.dueAt;
    else if (hm) newDue = computeDueFromDayAndTime_(0, hm[0], hm[1]);
    if (!newDue) {
      sendTelegram_(chatId, '❌ ساعت یا تاریخ معتبر بفرستید (مثلاً `19:00` یا `1405/10/15 09:30`).');
      return;
    }
    updateReminderField_(chatId, st.remId, { dueAt: newDue }, '✅ زمان یادآور بروزرسانی شد.');
    delete states[chatId];
    setStore_('chatStates', states);
    return;
  }

  if (st.step === 'SET_MORNING_TIME') {
    const hm = parseHourMinute_(text);
    if (!hm) {
      sendTelegram_(chatId, '❌ ساعت معتبر وارد کنید (مثلاً `08:00`):');
      return;
    }
    const s = getUserSettings_(chatId);
    s.morningTime = pad2_(hm[0]) + ':' + pad2_(hm[1]);
    saveUserSettings_(chatId, s);
    delete states[chatId];
    setStore_('chatStates', states);
    sendSettingsMenu_(chatId, null);
    return;
  }

  if (st.step === 'SET_DND_RANGE') {
    const m = text.match(/(\d{1,2}(?::\d{2})?)\s*(?:تا|-|\s)\s*(\d{1,2}(?::\d{2})?)/);
    const startHm = m && parseHourMinute_(m[1]);
    const endHm = m && parseHourMinute_(m[2]);
    if (!startHm || !endHm) {
      sendTelegram_(chatId, '❌ فرمت صحیح: `23:00 تا 07:00`');
      return;
    }
    const s = getUserSettings_(chatId);
    s.dndStart = pad2_(startHm[0]) + ':' + pad2_(startHm[1]);
    s.dndEnd = pad2_(endHm[0]) + ':' + pad2_(endHm[1]);
    saveUserSettings_(chatId, s);
    delete states[chatId];
    setStore_('chatStates', states);
    sendSettingsMenu_(chatId, null);
  }
}

// ==========================================
// پارس فرمت‌های سریع متنی و تاریخ شمسی
// ==========================================
function pad2_(n) { return n < 10 ? '0' + n : String(n); }

function parseHourMinute_(str) {
  const m = str.trim().match(/^(\d{1,2})(?::(\d{1,2}))?$/);
  if (!m) return null;
  const h = parseInt(m[1], 10);
  const min = m[2] !== undefined ? parseInt(m[2], 10) : 0;
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return [h, min];
}

function computeDueFromDayAndTime_(dayOffset, hh, mm) {
  const now = new Date();
  const base = new Date(now.getTime() + dayOffset * 86400000);
  const tp = tehranParts_(base);
  let target = makeTehranDate_(tp.dateStr, hh, mm);
  if (dayOffset === 0 && target.getTime() <= now.getTime()) {
    const tom = tehranParts_(new Date(now.getTime() + 86400000));
    target = makeTehranDate_(tom.dateStr, hh, mm);
  }
  return target.getTime();
}

function extractPriority_(text) {
  let priority = 'personal';
  if (/#فوری/.test(text)) priority = 'urgent';
  else if (/#کاری/.test(text)) priority = 'work';
  else if (/#شخصی/.test(text)) priority = 'personal';
  const clean = text.replace(/#(فوری|کاری|شخصی)/g, '').replace(/\s+/g, ' ').trim();
  return { text: clean || 'یادآوری', priority: priority };
}

function parseQuickReminder_(input) {
  const extracted = extractPriority_(input);
  const txt = extracted.text;
  const now = Date.now();

  // ۱) تاریخ شمسی: 1405/10/15 09:30 متن
  let m = txt.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})\s+(\d{1,2}:\d{2})\s+(.+)$/);
  if (m) {
    const g = jalaliToGregorian_(parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10));
    const hm = parseHourMinute_(m[4]);
    if (hm) {
      const dStr = g[0] + '-' + pad2_(g[1]) + '-' + pad2_(g[2]);
      return { text: extractPriority_(m[5]).text, dueAt: makeTehranDate_(dStr, hm[0], hm[1]).getTime(), repeat: 'none', priority: extracted.priority };
    }
  }

  // ۲) تکرار روزانه/هفتگی/ماهانه: هرروز 08:00 ورزش
  m = txt.match(/^(هرروز|هر روز|روزانه|هفتگی|ماهانه)\s+(\d{1,2}(?::\d{2})?)\s+(.+)$/);
  if (m) {
    const hm = parseHourMinute_(m[2]);
    if (hm) {
      const rep = (m[1] === 'هفتگی') ? 'weekly' : (m[1] === 'ماهانه' ? 'monthly' : 'daily');
      return { text: m[3].trim(), dueAt: computeDueFromDayAndTime_(0, hm[0], hm[1]), repeat: rep, priority: extracted.priority };
    }
  }

  // ۳) ساعت دقیق: 18:30 ارسال گزارش
  m = txt.match(/^(\d{1,2}:\d{2})\s+(.+)$/);
  if (m) {
    const hm = parseHourMinute_(m[1]);
    if (hm) {
      return { text: m[2].trim(), dueAt: computeDueFromDayAndTime_(0, hm[0], hm[1]), repeat: 'none', priority: extracted.priority };
    }
  }

  // ۴) دقیقه نسبی: 5 تماس با مشتری
  m = txt.match(/^(\d{1,4})\s+(.+)$/);
  if (m) {
    const mins = parseInt(m[1], 10);
    if (mins > 0) {
      return { text: m[2].trim(), dueAt: now + mins * 60000, repeat: 'none', priority: extracted.priority };
    }
  }

  return null;
}

// ==========================================
// مدیریت CRUD یادآورها
// ==========================================
function createReminder_(chatId, text, dueAt, repeat, priority) {
  const list = getStore_('reminders', []);
  const item = {
    id: 'r_' + Date.now().toString(36) + Math.floor(Math.random() * 90 + 10),
    chatId: String(chatId),
    text: text,
    dueAt: dueAt,
    repeat: repeat || 'none',
    priority: priority || 'personal'
  };
  list.push(item);
  setStore_('reminders', list);
  bumpStat_(chatId, 'totalCreated');

  const msg = '✅ یادآور ثبت شد!\n\n' +
    '📌 ' + item.text + '\n' +
    '🏷 اولویت: ' + PRIORITIES[item.priority] + '\n' +
    '🕒 زمان: ' + formatJalali_(item.dueAt) + '\n' +
    '🔁 تکرار: ' + REPEATS[item.repeat];
  sendTelegram_(chatId, msg, getMainKeyboard_());
}

function updateReminderField_(chatId, remId, patch, successMsg) {
  const list = getStore_('reminders', []);
  const idx = list.findIndex(function (r) { return r.id === remId && r.chatId === chatId; });
  if (idx === -1) {
    sendTelegram_(chatId, '❌ یادآور مورد نظر پیدا نشد.');
    return;
  }
  Object.assign(list[idx], patch);
  setStore_('reminders', list);
  sendTelegram_(chatId, successMsg, getMainKeyboard_());
}

function sendReminderList_(chatId, editMsgId) {
  const list = getStore_('reminders', [])
    .filter(function (r) { return r.chatId === chatId; })
    .sort(function (a, b) { return a.dueAt - b.dueAt; });

  if (list.length === 0) {
    const empty = '📭 لیست یادآورهای فعال شما خالی است.';
    if (editMsgId) editTelegram_(chatId, editMsgId, empty, null);
    else sendTelegram_(chatId, empty, getMainKeyboard_());
    return;
  }

  const lines = [];
  const rows = [];
  list.slice(0, 15).forEach(function (r, i) {
    lines.push((i + 1) + '. ' + PRIORITIES[r.priority] + ' | *' + r.text + '*\n   🕒 ' + formatJalali_(r.dueAt) + ' (' + REPEATS[r.repeat] + ')');
    rows.push([
      { text: '✏️ ویرایش ' + (i + 1), callback_data: 'ed:' + r.id },
      { text: '🗑 حذف ' + (i + 1), callback_data: 'rm:' + r.id }
    ]);
  });

  const body = '📋 *یادآورهای فعال شما (' + list.length + '):*\n\n' + lines.join('\n\n');
  const markup = { inline_keyboard: rows };
  if (editMsgId) editTelegram_(chatId, editMsgId, body, markup);
  else sendTelegram_(chatId, body, markup);
}

function sendSettingsMenu_(chatId, editMsgId) {
  const s = getUserSettings_(chatId);
  const text = [
    '⚙️ *تنظیمات ربات*',
    '',
    '☀️ خلاصه صبحگاهی: ' + (s.morningEnabled ? 'فعال ✅ (' + s.morningTime + ')' : 'غیرفعال ❌'),
    '🌙 ساعت سکوت (DND): ' + (s.dndEnabled ? 'فعال ✅ (' + s.dndStart + ' تا ' + s.dndEnd + ')' : 'غیرفعال ❌')
  ].join('\n');

  const markup = {
    inline_keyboard: [
      [
        { text: s.morningEnabled ? '☀️ خاموش کردن صبحگاهی' : '☀️ روشن کردن صبحگاهی', callback_data: 'st:tm' },
        { text: '🕒 ساعت صبحگاهی', callback_data: 'st:sm' }
      ],
      [
        { text: s.dndEnabled ? '🌙 خاموش کردن سکوت' : '🌙 روشن کردن سکوت', callback_data: 'st:td' },
        { text: '🛌 بازه سکوت', callback_data: 'st:sd' }
      ]
    ]
  };
  if (editMsgId) editTelegram_(chatId, editMsgId, text, markup);
  else sendTelegram_(chatId, text, markup);
}

function sendStatsReport_(chatId) {
  const stats = getUserStats_(chatId);
  const activeCount = getStore_('reminders', []).filter(function (r) { return r.chatId === chatId; }).length;
  const text = [
    '📊 *گزارش عملکرد شما*',
    '',
    '📝 کل یادآورهای ثبت‌شده: ' + stats.totalCreated,
    '⏳ یادآورهای فعال فعلی: ' + activeCount,
    '✅ کارهای تکمیل‌شده: ' + stats.completed
  ].join('\n');
  sendTelegram_(chatId, text, getMainKeyboard_());
}

// ==========================================
// پردازش دکمه‌های شیشه‌ای (Callback Query)
// ==========================================
function handleCallback_(cq) {
  const chatId = String(cq.message.chat.id);
  const msgId = cq.message.message_id;
  const parts = String(cq.data || '').split(':');
  const ns = parts[0];
  const states = getStore_('chatStates', {});

  if (ns === 'wz') {
    const act = parts[1];
    if (act === 'cancel') {
      delete states[chatId];
      setStore_('chatStates', states);
      editTelegram_(chatId, msgId, '❌ عملیات لغو شد.', null);
      answerCallback_(cq.id);
      return;
    }
    const st = states[chatId] || { repeat: 'none', dayOffset: 0 };
    if (act === 'm') {
      st.dueAt = Date.now() + parseInt(parts[2], 10) * 60000;
      st.repeat = 'none';
      st.step = st.text ? 'WZ_PRI' : 'WZ_TEXT';
      states[chatId] = st;
      setStore_('chatStates', states);
      editTelegram_(chatId, msgId, st.text ? '🏷 اولویت یادآور را انتخاب کنید:' : '📝 متن یادآور را بنویسید:', st.text ? getPriorityKeyboard_('wz:p:') : null);
    } else if (act === 'd' || act === 'r') {
      st.dayOffset = (act === 'd' && parts[2] === 'tom') ? 1 : 0;
      st.repeat = (act === 'r') ? parts[2] : 'none';
      st.step = 'WZ_HOUR';
      states[chatId] = st;
      setStore_('chatStates', states);
      editTelegram_(chatId, msgId, '🕒 ساعت دلخواه را انتخاب یا تایپ کنید (مثلاً `18:30` یا `8`):', getSuggestedHoursKeyboard_());
    } else if (act === 'h') {
      const hm = parseHourMinute_(parts[2] + ':' + parts[3]);
      st.dueAt = computeDueFromDayAndTime_(st.dayOffset || 0, hm[0], hm[1]);
      st.step = st.text ? 'WZ_PRI' : 'WZ_TEXT';
      states[chatId] = st;
      setStore_('chatStates', states);
      editTelegram_(chatId, msgId, st.text ? '🏷 اولویت یادآور را انتخاب کنید:' : '📝 متن یادآور را بنویسید:', st.text ? getPriorityKeyboard_('wz:p:') : null);
    } else if (act === 'p') {
      delete states[chatId];
      setStore_('chatStates', states);
      editTelegram_(chatId, msgId, '⏳ در حال ثبت...', null);
      createReminder_(chatId, st.text || 'یادآوری', st.dueAt || Date.now() + 60000, st.repeat || 'none', parts[2]);
    }
    answerCallback_(cq.id);
    return;
  }

  if (ns === 'st') {
    const s = getUserSettings_(chatId);
    if (parts[1] === 'tm') {
      s.morningEnabled = !s.morningEnabled;
      saveUserSettings_(chatId, s);
      sendSettingsMenu_(chatId, msgId);
    } else if (parts[1] === 'td') {
      s.dndEnabled = !s.dndEnabled;
      saveUserSettings_(chatId, s);
      sendSettingsMenu_(chatId, msgId);
    } else if (parts[1] === 'sm') {
      states[chatId] = { step: 'SET_MORNING_TIME' };
      setStore_('chatStates', states);
      sendTelegram_(chatId, '☀️ ساعت ارسال خلاصه صبحگاهی را به فرمت `HH:MM` (مثلاً `08:00`) بفرستید:');
    } else if (parts[1] === 'sd') {
      states[chatId] = { step: 'SET_DND_RANGE' };
      setStore_('chatStates', states);
      sendTelegram_(chatId, '🌙 بازه ساعت سکوت را بفرستید (مثلاً `23:00 تا 07:00`):');
    }
    answerCallback_(cq.id);
    return;
  }

  if (ns === 'rm') {
    const list = getStore_('reminders', []).filter(function (r) { return !(r.id === parts[1] && r.chatId === chatId); });
    setStore_('reminders', list);
    answerCallback_(cq.id, '🗑 یادآور حذف شد');
    sendReminderList_(chatId, msgId);
    return;
  }

  if (ns === 'ed') {
    const remId = parts[1];
    editTelegram_(chatId, msgId, '✏️ کدام بخش را ویرایش می‌کنید؟', {
      inline_keyboard: [[
        { text: '📝 ویرایش متن', callback_data: 'et:' + remId },
        { text: '⏰ ویرایش زمان', callback_data: 'em:' + remId },
        { text: '🏷 تغییر اولویت', callback_data: 'ep:' + remId }
      ]]
    });
    answerCallback_(cq.id);
    return;
  }

  if (ns === 'et') {
    states[chatId] = { step: 'EDIT_TEXT', remId: parts[1] };
    setStore_('chatStates', states);
    sendTelegram_(chatId, '📝 متن جدید یادآور را ارسال کنید:');
    answerCallback_(cq.id);
    return;
  }
  if (ns === 'em') {
    states[chatId] = { step: 'EDIT_TIME', remId: parts[1] };
    setStore_('chatStates', states);
    sendTelegram_(chatId, '⏰ زمان جدید را ارسال کنید (مثلاً `19:30` یا `1405/10/15 09:30`):');
    answerCallback_(cq.id);
    return;
  }
  if (ns === 'ep') {
    editTelegram_(chatId, msgId, '🏷 اولویت جدید را انتخاب کنید:', getPriorityKeyboard_('eu:' + parts[1] + ':'));
    answerCallback_(cq.id);
    return;
  }
  if (ns === 'eu') {
    updateReminderField_(chatId, parts[1], { priority: parts[2] }, '✅ اولویت یادآور تغییر کرد.');
    editTelegram_(chatId, msgId, '✅ اولویت به‌روزرسانی شد.', null);
    answerCallback_(cq.id);
    return;
  }

  if (ns === 'dn') {
    bumpStat_(chatId, 'completed');
    editTelegram_(chatId, msgId, '✅ انجام شد!', null);
    answerCallback_(cq.id, 'آفرین! ثبت شد ✅');
    return;
  }

  if (ns === 'sn') {
    const mins = parseInt(parts[2], 10);
    const list = getStore_('reminders', []);
    const rem = list.find(function (r) { return r.id === parts[1] && r.chatId === chatId; });
    const nextDue = Date.now() + mins * 60000;
    if (rem) {
      rem.dueAt = nextDue;
      setStore_('reminders', list);
    } else {
      const origText = (cq.message.text || '').split('\n')[1] || 'یادآوری';
      list.push({ id: parts[1], chatId: chatId, text: origText, dueAt: nextDue, repeat: 'none', priority: 'personal' });
      setStore_('reminders', list);
    }
    editTelegram_(chatId, msgId, '💤 یادآور به ' + mins + ' دقیقه دیگر (' + tehranParts_(new Date(nextDue)).timeStr + ') منتقل شد.', null);
    answerCallback_(cq.id, 'تمدید شد 💤');
  }
}

// ==========================================
// اجرای زمان‌بندی‌شده (تریگر ۱ دقیقه‌ای)
// ==========================================
function isInDnd_(timeStr, startStr, endStr) {
  if (startStr <= endStr) return timeStr >= startStr && timeStr < endStr;
  return timeStr >= startStr || timeStr < endStr;
}

function nextDndEndMs_(now, timeStr, startStr, endStr) {
  const hm = parseHourMinute_(endStr);
  const dayOffset = (startStr > endStr && timeStr >= startStr) ? 1 : 0;
  const tp = tehranParts_(new Date(now.getTime() + dayOffset * 86400000));
  return makeTehranDate_(tp.dateStr, hm[0], hm[1]).getTime();
}

function advanceRepeatMs_(dueAt, repeat) {
  if (repeat === 'daily') return dueAt + 86400000;
  if (repeat === 'weekly') return dueAt + 7 * 86400000;
  if (repeat === 'monthly') {
    const tp = tehranParts_(new Date(dueAt));
    const p = tp.dateStr.split('-').map(Number);
    let y = p[0], m = p[1] + 1, d = p[2];
    if (m > 12) { m = 1; y += 1; }
    const nextStr = y + '-' + pad2_(m) + '-' + pad2_(Math.min(d, 28));
    return makeTehranDate_(nextStr, parseInt(tp.timeStr.slice(0, 2), 10), parseInt(tp.timeStr.slice(3, 5), 10)).getTime();
  }
  return dueAt;
}

function checkReminders() {
  try {
    withLock_(function () {
      const now = new Date();
      const nowMs = now.getTime();
      const tp = tehranParts_(now);
      const list = getStore_('reminders', []);
      const allSettings = getStore_('userSettings', {});

      // ۱) خلاصه صبحگاهی خودکار
      Object.keys(allSettings).forEach(function (chatId) {
        const s = allSettings[chatId];
        if (s.morningEnabled && tp.timeStr === s.morningTime && s.lastMorningDate !== tp.dateStr) {
          s.lastMorningDate = tp.dateStr;
          saveUserSettings_(chatId, s);
          const todays = list.filter(function (r) {
            return r.chatId === chatId && tehranParts_(new Date(r.dueAt)).dateStr === tp.dateStr;
          }).sort(function (a, b) { return a.dueAt - b.dueAt; });

          if (todays.length > 0) {
            const lines = todays.map(function (r, i) {
              return (i + 1) + '. ' + PRIORITIES[r.priority] + ' ' + r.text + ' (' + tehranParts_(new Date(r.dueAt)).timeStr + ')';
            });
            sendTelegram_(chatId, '☀️ *برنامه امروز شما:*\n\n' + lines.join('\n'));
          }
        }
      });

      // ۲) بررسی یادآورهای سررسید شده و ساعت سکوت
      const remaining = [];
      let changed = false;

      list.forEach(function (r) {
        if (r.dueAt > nowMs) {
          remaining.push(r);
          return;
        }
        changed = true;
        const s = getUserSettings_(r.chatId);
        if (s.dndEnabled && r.priority !== 'urgent' && isInDnd_(tp.timeStr, s.dndStart, s.dndEnd)) {
          r.dueAt = nextDndEndMs_(now, tp.timeStr, s.dndStart, s.dndEnd);
          remaining.push(r);
          return;
        }

        const msg = '⏰ *یادآور!* (' + PRIORITIES[r.priority] + ')\n\n📌 ' + r.text + '\n🕒 ' + formatJalali_(nowMs);
        sendTelegram_(r.chatId, msg, {
          inline_keyboard: [[
            { text: '✅ انجام شد', callback_data: 'dn:' + r.id },
            { text: '💤 ۱۰ دقیقه دیگه', callback_data: 'sn:' + r.id + ':10' },
            { text: '💤 ۱ ساعت دیگه', callback_data: 'sn:' + r.id + ':60' }
          ]]
        });

        if (r.repeat && r.repeat !== 'none') {
          r.dueAt = advanceRepeatMs_(r.dueAt, r.repeat);
          while (r.dueAt <= nowMs) r.dueAt = advanceRepeatMs_(r.dueAt, r.repeat);
          remaining.push(r);
        }
      });

      if (changed) setStore_('reminders', remaining);
    });
  } catch (err) {
    console.log('خطا در checkReminders: ' + err.message);
  }
}

// ==========================================
// توابع ارتباط با تلگرام
// ==========================================
function callTg_(method, payload) {
  const res = UrlFetchApp.fetch('https://api.telegram.org/bot' + BOT_TOKEN + '/' + method, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
  return res;
}

function sendTelegram_(chatId, text, replyMarkup) {
  const payload = { chat_id: String(chatId), text: text, parse_mode: 'Markdown', disable_web_page_preview: true };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  const res = callTg_('sendMessage', payload);
  if (res.getResponseCode() !== 200) {
    delete payload.parse_mode;
    callTg_('sendMessage', payload);
  }
}

function editTelegram_(chatId, messageId, text, replyMarkup) {
  const payload = { chat_id: String(chatId), message_id: messageId, text: text, parse_mode: 'Markdown', disable_web_page_preview: true };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  const res = callTg_('editMessageText', payload);
  if (res.getResponseCode() !== 200) {
    delete payload.parse_mode;
    callTg_('editMessageText', payload);
  }
}

function answerCallback_(id, text) {
  const payload = { callback_query_id: id };
  if (text) payload.text = text;
  callTg_('answerCallbackQuery', payload);
}

// ==========================================
// تنظیم خودکار وب‌هوک و تریگر ۱ دقیقه‌ای
// ==========================================
function setWebhook() {
  try {
    const res = callTg_('setWebhook', {
      url: WEB_APP_URL,
      allowed_updates: ['message', 'callback_query']
    });
    console.log('نتیجه setWebhook: ' + res.getContentText());

    ScriptApp.getProjectTriggers().forEach(function (t) {
      if (t.getHandlerFunction() === 'checkReminders') {
        ScriptApp.deleteTrigger(t);
      }
    });
    ScriptApp.newTrigger('checkReminders').timeBased().everyMinutes(1).create();
    console.log('تریگر ۱ دقیقه‌ای checkReminders با موفقیت ساخته شد.');
  } catch (err) {
    console.log('خطا در setWebhook: ' + err.message);
  }
}
