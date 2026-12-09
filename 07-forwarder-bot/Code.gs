// ==========================================
// تنظیمات اصلی ربات
// ==========================================
const BOT_TOKEN = 'توکن_ربات_تلگرام_را_اینجا_بگذارید';
const WEB_APP_URL = 'آدرس_وب_اپ_دیپلوی_شده_را_اینجا_بگذارید';
const ADMIN_ID = 0; // آیدی عددی تلگرام مدیر ربات (مثلاً 123456789)

// ==========================================
// تنظیمات پیش‌فرض و مدیریت حافظه
// ==========================================
function defaultConfig_() {
  return {
    active: true,
    mode: 'copy', // copy | forward
    keywords: [],
    kwLogic: 'OR', // OR | AND
    blacklist: [],
    mediaType: 'all', // all | video | video_doc | photo
    minSizeMb: 0,
    maxSizeMb: 0,
    minDurMin: 0,
    maxDurMin: 0,
    sources: [], // [{ id, title }]
    defaultDest: '',
    routes: {}, // { keyword: chatId }
    replacements: [], // [{ from, to }]
    removeLines: [],
    footer: '',
    stripLinks: false,
    checkEdited: false,
    dedupMedia: true,
    adminApproval: false,
    silent: false,
    activeHours: '' // مثال: 08:00-23:00
  };
}

function defaultStats_() {
  return { checked: 0, forwarded: 0, filtered: 0, duplicated: 0 };
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function getProp_(key, fallback) {
  try {
    const raw = PropertiesService.getScriptProperties().getProperty(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) { return fallback; }
}

function setProp_(key, val) {
  PropertiesService.getScriptProperties().setProperty(key, JSON.stringify(val));
}

function getCfg_() { return Object.assign(defaultConfig_(), getProp_('bot_config', {})); }
function saveCfg_(cfg) { setProp_('bot_config', cfg); }
function getStats_() { return Object.assign(defaultStats_(), getProp_('bot_stats', {})); }
function bumpStat_(k) { const s = getStats_(); s[k] = (s[k] || 0) + 1; setProp_('bot_stats', s); }

// ==========================================
// نرمال‌سازی متن و بررسی زمان تهران
// ==========================================
function normalizeText_(str) {
  let s = String(str || '');
  try { s = s.normalize('NFKC'); } catch (e) {}
  return s
    .replace(/[۰-۹]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); })
    .replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); })
    .replace(/ي/g, 'ی').replace(/ك/g, 'ک')
    .toLowerCase();
}

function isWithinActiveHours_(rangeStr) {
  if (!rangeStr) return true;
  const m = rangeStr.match(/^(\d{2}:\d{2})-(\d{2}:\d{2})$/);
  if (!m) return true;
  const now = Utilities.formatDate(new Date(), 'Asia/Tehran', 'HH:mm');
  if (m[1] <= m[2]) return now >= m[1] && now <= m[2];
  return now >= m[1] || now <= m[2];
}

// ==========================================
// نقطه ورود وب‌هوک تلگرام
// ==========================================
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) return HtmlService.createHtmlOutput('OK');
    const update = JSON.parse(e.postData.contents);
    const cache = CacheService.getScriptCache();
    const updKey = 'upd_' + update.update_id;
    if (cache.get(updKey)) return HtmlService.createHtmlOutput('OK');
    cache.put(updKey, '1', 300);

    // پردازش آلبوم‌ها خارج از قفل اولیه برای تجمیع پیام‌های همزمان
    const post = update.message || update.channel_post || update.edited_message || update.edited_channel_post;
    if (post && post.media_group_id && !isAdminPrivate_(post)) {
      handleAlbumItem_(post, Boolean(update.edited_message || update.edited_channel_post));
      return HtmlService.createHtmlOutput('OK');
    }

    withLock_(function () {
      if (update.callback_query) {
        handleCallback_(update.callback_query);
        return;
      }
      if (update.message) handleIncoming_(update.message, false);
      else if (update.channel_post) handleIncoming_(update.channel_post, false);
      else if (update.edited_message) handleIncoming_(update.edited_message, true);
      else if (update.edited_channel_post) handleIncoming_(update.edited_channel_post, true);
    });
  } catch (err) {
    console.log('خطا در doPost: ' + err.message);
  }
  return HtmlService.createHtmlOutput('OK');
}

function isAdminPrivate_(msg) {
  return msg.chat && msg.chat.type === 'private' && msg.from && Number(msg.from.id) === Number(ADMIN_ID);
}

// ==========================================
// مدیریت پیام‌های ورودی، دستورات و ادمین
// ==========================================
function handleIncoming_(msg, isEdited) {
  const chatId = String(msg.chat.id);
  const text = (msg.text || '').trim();

  if (text === '/id') {
    sendTg_(chatId, '🆔 آیدی این چت:\n`' + chatId + '`');
    return;
  }

  if (isAdminPrivate_(msg)) {
    if (text === '/start' || text === '/panel') {
      setProp_('adm_state', null);
      sendMainPanel_(chatId, null);
      return;
    }
    if (text === '/help') {
      sendHelpText_(chatId, null);
      return;
    }
    if (text === '/cancel') {
      setProp_('adm_state', null);
      sendTg_(chatId, '❌ عملیات لغو شد.');
      sendMainPanel_(chatId, null);
      return;
    }
    const st = getProp_('adm_state', null);
    if (st) {
      handleAdminInput_(chatId, msg, st);
      return;
    }
  }

  // پردازش پست‌های کانال یا گروه مبدا
  const cfg = getCfg_();
  if (isEdited && !cfg.checkEdited) return;
  processSourcePost_([msg], cfg);
}

function handleAlbumItem_(msg, isEdited) {
  const cfg = getCfg_();
  if (isEdited && !cfg.checkEdited) return;
  const chatId = String(msg.chat.id);
  if (!isValidSource_(chatId, cfg)) return;

  const gid = msg.media_group_id;
  const cache = CacheService.getScriptCache();
  withLock_(function () {
    const alb = getProp_('alb_' + gid, []);
    alb.push(msg);
    setProp_('alb_' + gid, alb);
  });

  Utilities.sleep(900);

  withLock_(function () {
    if (cache.get('alb_done_' + gid)) return;
    cache.put('alb_done_' + gid, '1', 120);
    const items = getProp_('alb_' + gid, []);
    PropertiesService.getScriptProperties().deleteProperty('alb_' + gid);
    if (items.length > 0) processSourcePost_(items, getCfg_());
  });
}

function isValidSource_(chatId, cfg) {
  if (!cfg.sources.some(function (s) { return String(s.id) === chatId; })) return false;
  // جلوگیری از حلقه بی‌نهایت روی کانال‌های مقصد
  if (String(cfg.defaultDest) === chatId) return false;
  for (const k in cfg.routes) {
    if (String(cfg.routes[k]) === chatId) return false;
  }
  return true;
}

// ==========================================
// فیلترها، ویرایش کپشن و ارسال پست
// ==========================================
function extractMediaMeta_(msg) {
  if (msg.video) return { type: 'video', uid: msg.video.file_unique_id, sizeMb: (msg.video.file_size || 0) / 1048576, durMin: (msg.video.duration || 0) / 60 };
  if (msg.document) return { type: 'doc', uid: msg.document.file_unique_id, sizeMb: (msg.document.file_size || 0) / 1048576, durMin: 0 };
  if (msg.photo) {
    const ph = msg.photo[msg.photo.length - 1];
    return { type: 'photo', uid: ph.file_unique_id, sizeMb: (ph.file_size || 0) / 1048576, durMin: 0 };
  }
  return { type: 'text', uid: null, sizeMb: 0, durMin: 0 };
}

function evaluateFilters_(rawText, meta, cfg) {
  const norm = normalizeText_(rawText);

  if (cfg.mediaType === 'video' && meta.type !== 'video') return 'نوع رسانه (فقط ویدیو)';
  if (cfg.mediaType === 'video_doc' && meta.type !== 'video' && meta.type !== 'doc') return 'نوع رسانه (ویدیو/فایل)';
  if (cfg.mediaType === 'photo' && meta.type !== 'photo') return 'نوع رسانه (فقط عکس)';

  if (cfg.minSizeMb > 0 && meta.sizeMb < cfg.minSizeMb) return 'حجم کمتر از حداقل';
  if (cfg.maxSizeMb > 0 && meta.sizeMb > cfg.maxSizeMb) return 'حجم بیشتر از حداکثر';
  if (meta.type === 'video') {
    if (cfg.minDurMin > 0 && meta.durMin < cfg.minDurMin) return 'مدت کمتر از حداقل';
    if (cfg.maxDurMin > 0 && meta.durMin > cfg.maxDurMin) return 'مدت بیشتر از حداکثر';
  }

  for (let i = 0; i < cfg.blacklist.length; i++) {
    if (norm.indexOf(normalizeText_(cfg.blacklist[i])) !== -1) return 'لیست سیاه (' + cfg.blacklist[i] + ')';
  }

  if (cfg.keywords.length === 0) return 'لیست کلمات کلیدی خالی است';
  if (cfg.keywords.indexOf('*') !== -1) return null;

  const matched = cfg.keywords.filter(function (kw) { return norm.indexOf(normalizeText_(kw)) !== -1; });
  if (cfg.kwLogic === 'AND' && matched.length !== cfg.keywords.length) return 'عدم تطابق همه کلمات (AND)';
  if (cfg.kwLogic === 'OR' && matched.length === 0) return 'عدم تطابق هیچ کلمه‌ای (OR)';
  return null;
}

function buildEditedCaption_(origText, cfg) {
  let txt = String(origText || '');
  cfg.replacements.forEach(function (r) {
    txt = txt.split(r.from).join(r.to);
  });
  if (cfg.removeLines.length > 0) {
    txt = txt.split('\n').filter(function (line) {
      const nLine = normalizeText_(line);
      return !cfg.removeLines.some(function (w) { return nLine.indexOf(normalizeText_(w)) !== -1; });
    }).join('\n');
  }
  if (cfg.stripLinks) {
    txt = txt.replace(/https?:\/\/\S+/gi, '').replace(/@[a-zA-Z0-9_]{3,}/g, '');
  }
  txt = txt.replace(/\n{3,}/g, '\n\n').trim();
  if (cfg.footer) txt = (txt ? txt + '\n\n' : '') + cfg.footer;
  return txt.slice(0, 1024);
}

function resolveDestination_(rawText, cfg) {
  const norm = normalizeText_(rawText);
  for (const kw in cfg.routes) {
    if (norm.indexOf(normalizeText_(kw)) !== -1) return cfg.routes[kw];
  }
  return cfg.defaultDest;
}

function processSourcePost_(items, cfg) {
  const first = items[0];
  const srcChatId = String(first.chat.id);
  if (!isValidSource_(srcChatId, cfg)) return;
  if (!cfg.active || !isWithinActiveHours_(cfg.activeHours)) return;

  bumpStat_('checked');
  const rawText = items.map(function (m) { return m.caption || m.text || ''; }).join('\n').trim();
  const meta = extractMediaMeta_(first);

  if (cfg.dedupMedia && meta.uid) {
    const seen = getProp_('seen_files', []);
    if (seen.indexOf(meta.uid) !== -1) {
      bumpStat_('duplicated');
      return;
    }
    seen.unshift(meta.uid);
    setProp_('seen_files', seen.slice(0, 200));
  }

  const failReason = evaluateFilters_(rawText, meta, cfg);
  if (failReason) {
    bumpStat_('filtered');
    return;
  }

  const destId = resolveDestination_(rawText, cfg);
  if (!destId) return;

  const editedCap = buildEditedCaption_(rawText, cfg);
  const msgIds = items.map(function (m) { return m.message_id; });

  if (cfg.adminApproval) {
    const pending = getProp_('pending_posts', []);
    if (pending.length >= 30) pending.shift();
    const pid = 'p_' + Date.now().toString(36);
    pending.push({ id: pid, src: srcChatId, msgIds: msgIds, dest: destId, cap: editedCap, mode: cfg.mode });
    setProp_('pending_posts', pending);

    const preview = '🛡 *پست در انتظار تایید*\n📌 مبدا: `' + srcChatId + '`\n🎯 مقصد: `' + destId + '`\n📝 متن:\n' + (editedCap || '(بدون متن)').slice(0, 300);
    sendTg_(ADMIN_ID, preview, {
      inline_keyboard: [[
        { text: '✅ انتشار', callback_data: 'apr:ok:' + pid },
        { text: '❌ رد پست', callback_data: 'apr:no:' + pid }
      ]]
    });
    return;
  }

  dispatchPost_(srcChatId, msgIds, destId, editedCap, cfg);
}

function dispatchPost_(srcChatId, msgIds, destId, editedCap, cfg) {
  msgIds.forEach(function (mid, idx) {
    if (cfg.mode === 'forward') {
      callTg_('forwardMessage', {
        chat_id: String(destId),
        from_chat_id: String(srcChatId),
        message_id: mid,
        disable_notification: cfg.silent
      });
    } else {
      const payload = {
        chat_id: String(destId),
        from_chat_id: String(srcChatId),
        message_id: mid,
        disable_notification: cfg.silent
      };
      if (idx === 0 && editedCap) payload.caption = editedCap;
      callTg_('copyMessage', payload);
    }
  });
  bumpStat_('forwarded');
}

// ==========================================
// پنل مدیریت شیشه‌ای ۴ ردیفه و زیرمنوها
// ==========================================
function sendMainPanel_(chatId, editMsgId) {
  const c = getCfg_();
  const sizeTxt = (c.minSizeMb || c.maxSizeMb) ? (c.minSizeMb + '-' + (c.maxSizeMb || '∞') + 'MB') : 'آزاد';
  const durTxt = (c.minDurMin || c.maxDurMin) ? (c.minDurMin + '-' + (c.maxDurMin || '∞') + 'm') : 'آزاد';

  const txt = [
    '🎛 *پنل مدیریت فوروارد هوشمند*',
    '',
    '▫️ وضعیت: ' + (c.active ? 'فعال ✅' : 'متوقف ⏸') + ' | حالت: ' + (c.mode === 'copy' ? 'کپی تمیز 📋' : 'فوروارد 📤'),
    '▫️ تایید ادمین: ' + (c.adminApproval ? 'فعال ✅' : 'غیرفعال ❌') + ' | حجم: ' + sizeTxt + ' | مدت: ' + durTxt,
    '▫️ ساعات فعالیت: ' + (c.activeHours || '۲۴ ساعته') + ' | مبداها: ' + c.sources.length + ' | مقصد: `' + (c.defaultDest || 'تنظیم نشده') + '`'
  ].join('\n');

  const markup = {
    inline_keyboard: [
      [
        { text: c.active ? '⏸ توقف موقت' : '▶️ فعال‌سازی', callback_data: 'm:tog' },
        { text: c.mode === 'copy' ? '📋 حالت: کپی تمیز' : '📤 حالت: فوروارد', callback_data: 'm:mode' }
      ],
      [
        { text: '🔑 کلمات کلیدی', callback_data: 'm:kw' },
        { text: '🎛 فیلترهای محتوا', callback_data: 'm:flt' }
      ],
      [
        { text: '📡 کانال‌ها و مسیرها', callback_data: 'm:ch' },
        { text: '✏️ ویرایش کپشن', callback_data: 'm:cap' }
      ],
      [
        { text: '📊 آمار', callback_data: 'm:stat' },
        { text: '📖 راهنما', callback_data: 'm:help' },
        { text: '⚙️ تنظیمات', callback_data: 'm:set' }
      ]
    ]
  };
  if (editMsgId) editTg_(chatId, editMsgId, txt, markup);
  else sendTg_(chatId, txt, markup);
}

function sendKeywordsMenu_(chatId, msgId) {
  const c = getCfg_();
  const rows = c.keywords.map(function (k, i) { return [{ text: '❌ ' + k, callback_data: 'kw:del:' + i }]; });
  rows.push([
    { text: '➕ افزودن کلمه', callback_data: 'kw:add' },
    { text: '🗑 پاک کردن همه', callback_data: 'kw:clr' }
  ]);
  rows.push([{ text: '🔙 بازگشت', callback_data: 'm:home' }]);
  editTg_(chatId, msgId, '🔑 *کلمات کلیدی* (برای انتقال همه `*` بگذارید):\n' + (c.keywords.join(' ، ') || 'خالی'), { inline_keyboard: rows });
}

function sendFiltersMenu_(chatId, msgId) {
  const c = getCfg_();
  const mediaMap = { all: 'همه', video: 'فقط ویدیو', video_doc: 'ویدیو+فایل', photo: 'فقط عکس' };
  const txt = '🎛 *فیلترهای محتوا*\nرسانه: ' + mediaMap[c.mediaType] + ' | منطق: ' + c.kwLogic + '\nلیست سیاه: ' + (c.blacklist.join('، ') || 'خالی');
  editTg_(chatId, msgId, txt, {
    inline_keyboard: [
      [
        { text: '🎬 رسانه: ' + mediaMap[c.mediaType], callback_data: 'flt:med' },
        { text: '🔀 منطق: ' + c.kwLogic, callback_data: 'flt:log' }
      ],
      [
        { text: '⛔️ افزودن لیست سیاه', callback_data: 'flt:bl_add' },
        { text: '🗑 پاکسازی سیاه', callback_data: 'flt:bl_clr' }
      ],
      [
        { text: '📦 بازه حجم (MB)', callback_data: 'flt:sz' },
        { text: '⏱ بازه مدت (دقیقه)', callback_data: 'flt:dur' }
      ],
      [
        { text: '🧪 تست متن نمونه', callback_data: 'flt:test' },
        { text: '🔙 بازگشت', callback_data: 'm:home' }
      ]
    ]
  });
}

function sendChannelsMenu_(chatId, msgId) {
  const c = getCfg_();
  const rows = c.sources.map(function (s, i) { return [{ text: '❌ حذف مبدا: ' + s.title, callback_data: 'ch:dsrc:' + i }]; });
  Object.keys(c.routes).forEach(function (k) {
    rows.push([{ text: '🗑 مسیر: ' + k + ' ➔ ' + c.routes[k], callback_data: 'ch:drt:' + k }]);
  });
  rows.push([
    { text: '➕ افزودن مبدا', callback_data: 'ch:asrc' },
    { text: '🎯 تغییر مقصد', callback_data: 'ch:dest' }
  ]);
  rows.push([
    { text: '🔀 مسیر جدید (کلمه=آیدی)', callback_data: 'ch:art' },
    { text: '🔙 بازگشت', callback_data: 'm:home' }
  ]);
  editTg_(chatId, msgId, '📡 *کانال‌ها و مسیرها*\nمبداها: ' + c.sources.length + '\nمقصد اصلی: `' + (c.defaultDest || 'تنظیم نشده') + '`', { inline_keyboard: rows });
}

function sendCaptionMenu_(chatId, msgId) {
  const c = getCfg_();
  const txt = '✏️ *ویرایش کپشن (حالت کپی)*\nجایگزینی‌ها: ' + c.replacements.length + ' | حذف خط: ' + c.removeLines.length + '\nحذف لینک: ' + (c.stripLinks ? '✅' : '❌') + ' | فوتر: ' + (c.footer ? 'تنظیم‌شده' : 'خالی');
  editTg_(chatId, msgId, txt, {
    inline_keyboard: [
      [
        { text: '➕ جایگزینی (قدیم => جدید)', callback_data: 'cap:rep' },
        { text: '🗑 پاکسازی جایگزینی', callback_data: 'cap:rclr' }
      ],
      [
        { text: '✂️ افزودن حذف خط', callback_data: 'cap:ln' },
        { text: '🗑 پاکسازی حذف خط', callback_data: 'cap:lclr' }
      ],
      [
        { text: '📝 تنظیم فوتر', callback_data: 'cap:ft' },
        { text: '🔗 حذف لینک: ' + (c.stripLinks ? '✅' : '❌'), callback_data: 'cap:lnk' }
      ],
      [{ text: '🔙 بازگشت', callback_data: 'm:home' }]
    ]
  });
}

function sendSettingsMenu_(chatId, msgId) {
  const c = getCfg_();
  editTg_(chatId, msgId, '⚙️ *تنظیمات پیشرفته*', {
    inline_keyboard: [
      [
        { text: '✏️ ویرایش‌شده‌ها: ' + (c.checkEdited ? '✅' : '❌'), callback_data: 'set:ed' },
        { text: '♻️ ضدتکرار: ' + (c.dedupMedia ? '✅' : '❌'), callback_data: 'set:dd' }
      ],
      [
        { text: '🛡 تایید ادمین: ' + (c.adminApproval ? '✅' : '❌'), callback_data: 'set:ap' },
        { text: '🔕 ارسال بی‌صدا: ' + (c.silent ? '✅' : '❌'), callback_data: 'set:sil' }
      ],
      [
        { text: '🕒 ساعات فعالیت (تهران)', callback_data: 'set:hr' },
        { text: '🔌 تست اتصال مقصد', callback_data: 'set:ping' }
      ],
      [
        { text: '📤 بکاپ JSON', callback_data: 'set:exp' },
        { text: '📥 بازیابی JSON', callback_data: 'set:imp' }
      ],
      [
        { text: '⚠️ ریست به نسخه خام', callback_data: 'set:rst' },
        { text: '🔙 بازگشت', callback_data: 'm:home' }
      ]
    ]
  });
}

function sendHelpText_(chatId, msgId) {
  const txt = [
    '📖 *راهنمای ربات فوروارد هوشمند*',
    '• *حالت ارسال:* کپی تمیز (بدون نام مبدا و با ویرایش کپشن) یا فوروارد مستقیم.',
    '• *کلمات کلیدی:* برای انتقال همه پست‌ها `*` بگذارید.',
    '• *کانال‌ها:* با فوروارد پیام از کانال مبدا/مقصد یا ارسال آیدی عددی تنظیم می‌شود.',
    '• *دستورات:* `/panel` (پنل)، `/id` (دریافت آیدی هر چت)، `/cancel` (لغو مرحله).'
  ].join('\n');
  const markup = { inline_keyboard: [[{ text: '🔙 بازگشت', callback_data: 'm:home' }]] };
  if (msgId) editTg_(chatId, msgId, txt, markup);
  else sendTg_(chatId, txt, markup);
}

// ==========================================
// پردازش Callbackها و ورودی‌های متنی ادمین
// ==========================================
function handleCallback_(cq) {
  const chatId = String(cq.message.chat.id);
  const msgId = cq.message.message_id;
  if (Number(cq.from.id) !== Number(ADMIN_ID)) { answerCb_(cq.id, '⛔️ دسترسی غیرمجاز'); return; }

  const p = String(cq.data || '').split(':');
  const ns = p[0];
  const cfg = getCfg_();

  if (ns === 'm') {
    if (p[1] === 'home') sendMainPanel_(chatId, msgId);
    else if (p[1] === 'tog') { cfg.active = !cfg.active; saveCfg_(cfg); sendMainPanel_(chatId, msgId); }
    else if (p[1] === 'mode') { cfg.mode = cfg.mode === 'copy' ? 'forward' : 'copy'; saveCfg_(cfg); sendMainPanel_(chatId, msgId); }
    else if (p[1] === 'kw') sendKeywordsMenu_(chatId, msgId);
    else if (p[1] === 'flt') sendFiltersMenu_(chatId, msgId);
    else if (p[1] === 'ch') sendChannelsMenu_(chatId, msgId);
    else if (p[1] === 'cap') sendCaptionMenu_(chatId, msgId);
    else if (p[1] === 'set') sendSettingsMenu_(chatId, msgId);
    else if (p[1] === 'help') sendHelpText_(chatId, msgId);
    else if (p[1] === 'stat') {
      const s = getStats_();
      const txt = '📊 *آمار عملکرد*\n👁 بررسی‌شده: ' + s.checked + '\n✅ منتقل‌شده: ' + s.forwarded + '\n⛔️ ردشده با فیلتر: ' + s.filtered + '\n♻️ تکراری: ' + s.duplicated;
      editTg_(chatId, msgId, txt, { inline_keyboard: [[{ text: '🗑 صفر کردن آمار', callback_data: 'stat:clr' }, { text: '🔙 بازگشت', callback_data: 'm:home' }]] });
    }
    answerCb_(cq.id);
    return;
  }

  if (ns === 'stat' && p[1] === 'clr') {
    setProp_('bot_stats', defaultStats_());
    answerCb_(cq.id, 'آمار صفر شد');
    sendMainPanel_(chatId, msgId);
    return;
  }

  if (ns === 'kw') {
    if (p[1] === 'add') { setProp_('adm_state', { step: 'KW_ADD' }); sendTg_(chatId, '🔑 کلمات کلیدی را بفرستید (خط‌به‌خط یا با کاما؛ `*` برای همه):'); }
    else if (p[1] === 'del') { cfg.keywords.splice(parseInt(p[2], 10), 1); saveCfg_(cfg); sendKeywordsMenu_(chatId, msgId); }
    else if (p[1] === 'clr') { cfg.keywords = []; saveCfg_(cfg); sendKeywordsMenu_(chatId, msgId); }
    answerCb_(cq.id);
    return;
  }

  if (ns === 'flt') {
    const order = ['all', 'video', 'video_doc', 'photo'];
    if (p[1] === 'med') { cfg.mediaType = order[(order.indexOf(cfg.mediaType) + 1) % order.length]; saveCfg_(cfg); sendFiltersMenu_(chatId, msgId); }
    else if (p[1] === 'log') { cfg.kwLogic = cfg.kwLogic === 'OR' ? 'AND' : 'OR'; saveCfg_(cfg); sendFiltersMenu_(chatId, msgId); }
    else if (p[1] === 'bl_add') { setProp_('adm_state', { step: 'BL_ADD' }); sendTg_(chatId, '⛔️ کلمات ممنوعه را بفرستید (با خط جدید یا کاما جدا کنید):'); }
    else if (p[1] === 'bl_clr') { cfg.blacklist = []; saveCfg_(cfg); sendFiltersMenu_(chatId, msgId); }
    else if (p[1] === 'sz') { setProp_('adm_state', { step: 'FLT_SZ' }); sendTg_(chatId, '📦 بازه حجم به مگابایت را بفرستید (مثلاً `5-100` یا `0-0` برای آزاد):'); }
    else if (p[1] === 'dur') { setProp_('adm_state', { step: 'FLT_DUR' }); sendTg_(chatId, '⏱ بازه مدت ویدیو به دقیقه را بفرستید (مثلاً `1-15` یا `0-0` برای آزاد):'); }
    else if (p[1] === 'test') { setProp_('adm_state', { step: 'FLT_TEST' }); sendTg_(chatId, '🧪 یک متن نمونه بفرستید تا فیلترها روی آن تست شوند:'); }
    answerCb_(cq.id);
    return;
  }

  if (ns === 'ch') {
    if (p[1] === 'asrc') { setProp_('adm_state', { step: 'CH_ADD_SRC' }); sendTg_(chatId, '📡 آیدی عددی کانال/گروه مبدا را بفرستید یا یک پیام از آن فوروارد کنید:'); }
    else if (p[1] === 'dest') { setProp_('adm_state', { step: 'CH_SET_DEST' }); sendTg_(chatId, '🎯 آیدی عددی مقصد را بفرستید یا یک پیام از آن فوروارد کنید:'); }
    else if (p[1] === 'art') { setProp_('adm_state', { step: 'CH_ADD_RT' }); sendTg_(chatId, '🔀 مسیر را به فرمت `کلمه = آیدی` بفرستید (مثال: `فوری = -100123456`):'); }
    else if (p[1] === 'dsrc') { cfg.sources.splice(parseInt(p[2], 10), 1); saveCfg_(cfg); sendChannelsMenu_(chatId, msgId); }
    else if (p[1] === 'drt') { delete cfg.routes[p[2]]; saveCfg_(cfg); sendChannelsMenu_(chatId, msgId); }
    answerCb_(cq.id);
    return;
  }

  if (ns === 'cap') {
    if (p[1] === 'rep') { setProp_('adm_state', { step: 'CAP_REP' }); sendTg_(chatId, '✏️ جایگزینی را به فرمت `قدیم => جدید` بفرستید:'); }
    else if (p[1] === 'rclr') { cfg.replacements = []; saveCfg_(cfg); sendCaptionMenu_(chatId, msgId); }
    else if (p[1] === 'ln') { setProp_('adm_state', { step: 'CAP_LN' }); sendTg_(chatId, '✂️ کلمه یا آیدی خطی که باید کامل حذف شود را بفرستید:'); }
    else if (p[1] === 'lclr') { cfg.removeLines = []; saveCfg_(cfg); sendCaptionMenu_(chatId, msgId); }
    else if (p[1] === 'ft') { setProp_('adm_state', { step: 'CAP_FT' }); sendTg_(chatId, '📝 متن فوتر را بفرستید (یا `حذف` برای پاک کردن):'); }
    else if (p[1] === 'lnk') { cfg.stripLinks = !cfg.stripLinks; saveCfg_(cfg); sendCaptionMenu_(chatId, msgId); }
    answerCb_(cq.id);
    return;
  }

  if (ns === 'set') {
    if (p[1] === 'ed') { cfg.checkEdited = !cfg.checkEdited; saveCfg_(cfg); sendSettingsMenu_(chatId, msgId); }
    else if (p[1] === 'dd') { cfg.dedupMedia = !cfg.dedupMedia; saveCfg_(cfg); sendSettingsMenu_(chatId, msgId); }
    else if (p[1] === 'ap') { cfg.adminApproval = !cfg.adminApproval; saveCfg_(cfg); sendSettingsMenu_(chatId, msgId); }
    else if (p[1] === 'sil') { cfg.silent = !cfg.silent; saveCfg_(cfg); sendSettingsMenu_(chatId, msgId); }
    else if (p[1] === 'hr') { setProp_('adm_state', { step: 'SET_HR' }); sendTg_(chatId, '🕒 بازه ساعات فعالیت به وقت تهران را بفرستید (مثلاً `08:00-23:00` یا `24` برای همیشه):'); }
    else if (p[1] === 'ping') {
      const r = cfg.defaultDest ? callTg_('sendMessage', { chat_id: String(cfg.defaultDest), text: '🔌 تست اتصال موفق بود ✅' }) : null;
      answerCb_(cq.id, (r && r.getResponseCode() === 200) ? 'اتصال مقصد موفق ✅' : 'خطا در ارسال به مقصد ❌');
      return;
    } else if (p[1] === 'exp') {
      const blob = Utilities.newBlob(JSON.stringify(cfg, null, 2), 'application/json', 'forwarder-backup.json');
      UrlFetchApp.fetch('https://api.telegram.org/bot' + BOT_TOKEN + '/sendDocument', { method: 'post', payload: { chat_id: chatId, document: blob }, muteHttpExceptions: true });
    } else if (p[1] === 'imp') {
      setProp_('adm_state', { step: 'SET_IMP' });
      sendTg_(chatId, '📥 فایل `.json` بکاپ را ارسال کنید:');
    } else if (p[1] === 'rst') {
      editTg_(chatId, msgId, '⚠️ آیا مطمئن هستید تمام تنظیمات به حالت خام برگردند؟', {
        inline_keyboard: [[{ text: '✅ بله، ریست شود', callback_data: 'set:rst_ok' }, { text: '❌ انصراف', callback_data: 'm:set' }]]
      });
    } else if (p[1] === 'rst_ok') {
      saveCfg_(defaultConfig_());
      setProp_('bot_stats', defaultStats_());
      sendMainPanel_(chatId, msgId);
    }
    answerCb_(cq.id);
    return;
  }

  if (ns === 'apr') {
    const pending = getProp_('pending_posts', []);
    const idx = pending.findIndex(function (x) { return x.id === p[2]; });
    if (idx === -1) { answerCb_(cq.id, 'پست پیدا نشد'); return; }
    const item = pending.splice(idx, 1)[0];
    setProp_('pending_posts', pending);
    if (p[1] === 'ok') {
      dispatchPost_(item.src, item.msgIds, item.dest, item.cap, cfg);
      editTg_(chatId, msgId, '✅ پست منتشر شد.', null);
    } else {
      editTg_(chatId, msgId, '❌ پست رد شد.', null);
    }
    answerCb_(cq.id);
  }
}

function handleAdminInput_(chatId, msg, st) {
  const cfg = getCfg_();
  const text = (msg.text || '').trim();
  setProp_('adm_state', null);

  if (st.step === 'SET_IMP' && msg.document) {
    try {
      const f = JSON.parse(UrlFetchApp.fetch('https://api.telegram.org/bot' + BOT_TOKEN + '/getFile?file_id=' + msg.document.file_id).getContentText());
      const raw = UrlFetchApp.fetch('https://api.telegram.org/file/bot' + BOT_TOKEN + '/' + f.result.file_path).getContentText();
      saveCfg_(Object.assign(defaultConfig_(), JSON.parse(raw)));
      sendTg_(chatId, '✅ تنظیمات با موفقیت بازیابی شد.');
    } catch (e) { sendTg_(chatId, '❌ فایل نامعتبر: ' + e.message); }
    sendMainPanel_(chatId, null);
    return;
  }

  if (st.step === 'KW_ADD') {
    text.split(/[\n,،]+/).forEach(function (w) { const t = w.trim(); if (t && cfg.keywords.indexOf(t) === -1) cfg.keywords.push(t); });
    saveCfg_(cfg);
  } else if (st.step === 'BL_ADD') {
    text.split(/[\n,،]+/).forEach(function (w) { const t = w.trim(); if (t && cfg.blacklist.indexOf(t) === -1) cfg.blacklist.push(t); });
    saveCfg_(cfg);
  } else if (st.step === 'FLT_SZ' || st.step === 'FLT_DUR') {
    const m = normalizeText_(text).match(/(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)/);
    if (m) {
      if (st.step === 'FLT_SZ') { cfg.minSizeMb = parseFloat(m[1]); cfg.maxSizeMb = parseFloat(m[2]); }
      else { cfg.minDurMin = parseFloat(m[1]); cfg.maxDurMin = parseFloat(m[2]); }
      saveCfg_(cfg);
    }
  } else if (st.step === 'FLT_TEST') {
    const res = evaluateFilters_(text, { type: 'video', sizeMb: cfg.minSizeMb || 10, durMin: cfg.minDurMin || 2 }, cfg);
    sendTg_(chatId, res ? ('❌ رد شد به دلیل: ' + res) : ('✅ تایید شد! مقصد: `' + (resolveDestination_(text, cfg) || 'نامشخص') + '`'));
    return;
  } else if (st.step === 'CH_ADD_SRC' || st.step === 'CH_SET_DEST') {
    const fwdChat = msg.forward_from_chat || (msg.forward_origin && msg.forward_origin.chat);
    const targetId = fwdChat ? String(fwdChat.id) : text.trim();
    const title = fwdChat ? (fwdChat.title || targetId) : targetId;
    if (st.step === 'CH_ADD_SRC') {
      if (!cfg.sources.some(function (s) { return s.id === targetId; })) cfg.sources.push({ id: targetId, title: title });
    } else {
      cfg.defaultDest = targetId;
    }
    saveCfg_(cfg);
  } else if (st.step === 'CH_ADD_RT') {
    const parts = text.split('=');
    if (parts.length === 2) { cfg.routes[parts[0].trim()] = parts[1].trim(); saveCfg_(cfg); }
  } else if (st.step === 'CAP_REP') {
    const parts = text.split('=>');
    if (parts.length === 2) { cfg.replacements.push({ from: parts[0].trim(), to: parts[1].trim() }); saveCfg_(cfg); }
  } else if (st.step === 'CAP_LN') {
    if (text) { cfg.removeLines.push(text); saveCfg_(cfg); }
  } else if (st.step === 'CAP_FT') {
    cfg.footer = text === 'حذف' ? '' : text;
    saveCfg_(cfg);
  } else if (st.step === 'SET_HR') {
    cfg.activeHours = text === '24' ? '' : normalizeText_(text);
    saveCfg_(cfg);
  }
  sendMainPanel_(chatId, null);
}

// ==========================================
// توابع ارتباط با تلگرام و تنظیم وب‌هوک
// ==========================================
function callTg_(method, payload) {
  return UrlFetchApp.fetch('https://api.telegram.org/bot' + BOT_TOKEN + '/' + method, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify(payload), muteHttpExceptions: true
  });
}

function sendTg_(chatId, text, replyMarkup) {
  const payload = { chat_id: String(chatId), text: text, parse_mode: 'Markdown', disable_web_page_preview: true };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  if (callTg_('sendMessage', payload).getResponseCode() !== 200) {
    delete payload.parse_mode;
    callTg_('sendMessage', payload);
  }
}

function editTg_(chatId, messageId, text, replyMarkup) {
  const payload = { chat_id: String(chatId), message_id: messageId, text: text, parse_mode: 'Markdown', disable_web_page_preview: true };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  if (callTg_('editMessageText', payload).getResponseCode() !== 200) {
    delete payload.parse_mode;
    callTg_('editMessageText', payload);
  }
}

function answerCb_(id, text) {
  const payload = { callback_query_id: id };
  if (text) payload.text = text;
  callTg_('answerCallbackQuery', payload);
}

function setWebhook() {
  try {
    const res = callTg_('setWebhook', {
      url: WEB_APP_URL,
      allowed_updates: ['message', 'channel_post', 'edited_message', 'edited_channel_post', 'callback_query'],
      drop_pending_updates: true
    });
    console.log('نتیجه setWebhook: ' + res.getContentText());
  } catch (err) {
    console.log('خطا در setWebhook: ' + err.message);
  }
}
