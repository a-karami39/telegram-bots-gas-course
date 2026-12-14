// ==========================================
// تنظیمات اصلی ربات (مقادیر خود را جایگزین کنید)
// ==========================================
const BOT_TOKEN = 'توکن_ربات_تلگرام_را_اینجا_بگذارید';
const WEB_APP_URL = 'آدرس_وب_اپ_دیپلوی_شده_را_اینجا_بگذارید';
const ADMIN_ID = 123456789; // آیدی عددی تلگرام مدیر ربات (مثلاً 123456789)

// ==========================================
// مدیریت حافظه فشرده و قفل همزمانی (PropertiesService)
// ==========================================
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
  const json = JSON.stringify(val);
  if (Utilities.newBlob(json, 'UTF-8').getBytes().length > 8800) {
    console.log('هشدار: ظرفیت ۹ کیلوبایت برای کلید ' + key + ' پر شد.');
    return false;
  }
  PropertiesService.getScriptProperties().setProperty(key, json);
  return true;
}

function getAllRequiredChannels_() {
  const cfg = getCfg_();
  const list = getProp_('fj_channels', []).slice();
  if (cfg.lockMainChannel && cfg.mainChannel && cfg.mainChannel.id &&
      !list.some(function (c) { return c.id.toLowerCase() === cfg.mainChannel.id.toLowerCase(); })) {
    list.unshift(cfg.mainChannel);
  }
  return list;
}

function getCfg_() {
  return Object.assign({
    maintenance: false,
    lockMainChannel: false,
    mainChannel: null,
    welcomeText: '👋 خوش آمدید! عضویت شما تایید شد.\nیک دسته‌بندی یا فایل را انتخاب کنید:',
    lockText: '🔒 *دوست عزیز، برای استفاده از ربات و دریافت فایل‌ها:*\n\n1️⃣ ابتدا در کانال‌های زیر عضو شوید!\n2️⃣ سپس روی دکمه «✨ بررسی عضویت» کلیک کنید.\n\n⚠️ _خروج از کانال باعث حذف فایل‌ها و محدودیت ۲۴ ساعته می‌شود._',
    totalDownloads: 0
  }, getProp_('fj_cfg', {}));
}

function getBotUsername_() {
  const cache = CacheService.getScriptCache();
  let u = cache.get('bot_user');
  if (!u) {
    const r = callTg_('getMe', {});
    if (r.ok && r.result.username) {
      u = r.result.username;
      cache.put('bot_user', u, 21600);
    }
  }
  return u || 'Bot';
}

// ساختار فشرده کاربر: { n: name, b: banned(0/1), c: cooldownUntil, m: [msgIds] }
function getUser_(uid) {
  const users = getProp_('fj_users', {});
  return users[uid] || null;
}

function saveUser_(uid, uObj) {
  const users = getProp_('fj_users', {});
  users[uid] = uObj;
  if (!setProp_('fj_users', users)) {
    const keys = Object.keys(users).filter(function (k) { return !users[k].b && users[k].c <= Date.now(); });
    if (keys.length > 10) {
      keys.slice(0, 10).forEach(function (k) { delete users[k]; });
      setProp_('fj_users', users);
    }
  }
}

// ==========================================
// نقاط ورود وب‌هوک و ضد اسپم (Anti-Flood)
// ==========================================
function doGet() {
  return HtmlService.createHtmlOutput('Forced-Join Pro Bot is Active');
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) return HtmlService.createHtmlOutput('OK');
    const update = JSON.parse(e.postData.contents);
    const cache = CacheService.getScriptCache();
    const updKey = 'upd_' + update.update_id;
    if (cache.get(updKey)) return HtmlService.createHtmlOutput('OK');
    cache.put(updKey, '1', 300);

    withLock_(function () {
      if (update.chat_member) handleChatMember_(update.chat_member);
      else if (update.chat_join_request) handleJoinRequest_(update.chat_join_request);
      else if (update.callback_query) handleCallback_(update.callback_query);
      else if (update.message) handleMessage_(update.message);
    });
  } catch (err) {
    console.log('خطا در doPost: ' + err.message);
  }
  return HtmlService.createHtmlOutput('OK');
}

function isFlooding_(uid) {
  if (Number(uid) === Number(ADMIN_ID)) return false;
  const cache = CacheService.getScriptCache();
  if (cache.get('fl_ban_' + uid)) return true;
  const count = (Number(cache.get('fl_' + uid)) || 0) + 1;
  cache.put('fl_' + uid, String(count), 5);
  if (count > 6) {
    cache.put('fl_ban_' + uid, '1', 60);
    sendTg_(uid, '⚠️ ارسال درخواست‌های پیاپی بیش از حد مجاز است. لطفاً ۶۰ ثانیه صبر کنید.');
    return true;
  }
  return false;
}

// ==========================================
// ضد خروج ۲۴ ساعته + حذف خودکار فایل‌ها + تایید عضویت
// ==========================================
function handleChatMember_(cm) {
  const uid = cm.new_chat_member && cm.new_chat_member.user ? String(cm.new_chat_member.user.id) : '';
  const status = cm.new_chat_member ? cm.new_chat_member.status : '';
  if (!uid || Number(uid) === Number(ADMIN_ID)) return;

  const chId = String(cm.chat.id);
  const chUser = cm.chat.username ? ('@' + cm.chat.username.toLowerCase()) : '';
  const tracked = getAllRequiredChannels_().some(function (c) { return c.id.toLowerCase() === chUser || c.id === chId; });
  if (!tracked) return;

  if (status === 'left' || status === 'kicked') {
    CacheService.getScriptCache().remove('join_' + chId + '_' + uid);
    if (chUser) CacheService.getScriptCache().remove('join_' + chUser + '_' + uid);

    const u = getUser_(uid) || { n: '', b: 0, c: 0, m: [] };
    (u.m || []).forEach(function (mid) { callTg_('deleteMessage', { chat_id: uid, message_id: mid }); });
    u.m = [];
    u.c = Date.now() + 24 * 3600 * 1000;
    saveUser_(uid, u);

    sendTg_(uid, '⚠️ شما کانال را ترک کردید!\nفایل‌های ارسالی حذف شدند و تا *۲۴ ساعت آینده* امکان استفاده از ربات را ندارید.');
  }
}

function handleJoinRequest_(req) {
  const uid = String(req.from.id);
  const u = getUser_(uid);
  if (Number(uid) !== Number(ADMIN_ID) && u && (u.b || u.c > Date.now())) {
    callTg_('declineChatJoinRequest', { chat_id: req.chat.id, user_id: Number(uid) });
    sendTg_(uid, '⛔ درخواست عضویت شما به دلیل مسدودیت یا محدودیت ۲۴ ساعته خروج رد شد.');
    return;
  }
  callTg_('approveChatJoinRequest', { chat_id: req.chat.id, user_id: Number(uid) });
}

function isUserRestricted_(chatId, uid) {
  if (Number(uid) === Number(ADMIN_ID)) return false;
  const u = getUser_(uid);
  if (!u) return false;
  if (u.b) {
    sendTg_(chatId, '⛔ حساب شما توسط مدیر مسدود شده است.');
    return true;
  }
  if (u.c > Date.now()) {
    const remMin = Math.ceil((u.c - Date.now()) / 60000);
    sendTg_(chatId, '⏳ *محدودیت ۲۴ ساعته ضد خروج!*\nلطفاً *' + Math.floor(remMin / 60) + ' ساعت و ' + (remMin % 60) + ' دقیقه* دیگر امتحان کنید.');
    return true;
  }
  return false;
}

// ==========================================
// مدیریت پیام‌ها، جستجو، پشتیبانی با Reply و منو
// ==========================================
function handleMessage_(msg) {
  const chatId = String(msg.chat.id);
  const uid = String(msg.from.id);
  const text = (msg.text || '').trim();
  const isAdmin = Number(uid) === Number(ADMIN_ID);

  if (isFlooding_(uid)) return;

  if (isAdmin && msg.reply_to_message) {
    const targetUid = PropertiesService.getScriptProperties().getProperty('tk_' + msg.reply_to_message.message_id);
    if (targetUid) {
      sendTg_(targetUid, '📩 *پاسخ پشتیبانی:*\n\n' + (msg.text || msg.caption || ''));
      sendTg_(chatId, '✅ پاسخ برای کاربر ارسال شد.');
      return;
    }
  }

  const isNavCmd = text.indexOf('/start') === 0 || text === '/panel' || text === '⚙️ پنل مدیریت' || text === '🎁 دریافت فایل‌ها' || text === '🔍 جستجوی فایل' || text === '🆘 پشتیبانی';
  if (isAdmin) {
    if (text === '/cancel') {
      setProp_('fj_adm_state', null);
      sendTg_(chatId, '❌ عملیات لغو شد.');
      sendAdminPanel_(chatId, null);
      return;
    }
    if (isNavCmd) {
      setProp_('fj_adm_state', null);
    } else {
      const st = getProp_('fj_adm_state', null);
      if (st) { handleAdminInput_(chatId, msg, st); return; }
    }
    if (text === '/panel' || text === '⚙️ پنل مدیریت') { sendAdminPanel_(chatId, null); return; }
  }

  if (!getUser_(uid)) {
    saveUser_(uid, { n: (msg.from.first_name || '').slice(0, 20), b: 0, c: 0, m: [] });
  }

  const uState = CacheService.getScriptCache().get('u_st_' + uid);
  if (uState && !isNavCmd) {
    CacheService.getScriptCache().remove('u_st_' + uid);
    if (text === '/cancel') { sendTg_(chatId, '❌ لغو شد.'); return; }

    if (uState === 'SEARCH') {
      sendSearchResults_(chatId, text);
      return;
    }
    if (uState === 'SUPPORT') {
      const sender = msg.from.username ? ('@' + msg.from.username) : (msg.from.first_name || uid);
      const res = callTg_('sendMessage', {
        chat_id: ADMIN_ID,
        text: '🆘 *تیکت پشتیبانی جدید*\n👤 ' + sender + ' (`' + uid + '`)\n\n💬 ' + (text || msg.caption || '[فایل]') + '\n\n_برای پاسخ، روی همین پیام ریپلای بزنید._',
        parse_mode: 'Markdown'
      });
      if (res.ok && res.result) {
        PropertiesService.getScriptProperties().setProperty('tk_' + res.result.message_id, uid);
      }
      sendTg_(chatId, '✅ پیام شما برای پشتیبانی ارسال شد. پاسخ همین‌جا برایتان می‌آید.');
      return;
    }
  } else if (uState && isNavCmd) {
    CacheService.getScriptCache().remove('u_st_' + uid);
  }

  const cfg = getCfg_();
  if (cfg.maintenance && !isAdmin) {
    sendTg_(chatId, '🛠 ربات موقتاً در حال به‌روزرسانی است. لطفاً دقایقی دیگر مراجعه کنید.');
    return;
  }
  if (isUserRestricted_(chatId, uid)) return;

  const cancelUserBtn = { inline_keyboard: [[{ text: '❌ انصراف', callback_data: 'u:cancel' }]] };
  if (text === '🆘 پشتیبانی' && !isAdmin) {
    CacheService.getScriptCache().put('u_st_' + uid, 'SUPPORT', 300);
    sendTg_(chatId, '🆘 پیام یا سوال خود را بنویسید تا مستقیماً برای مدیر ارسال شود:', cancelUserBtn);
    return;
  }

  const startParam = text.indexOf('/start') === 0 ? (text.split(/\s+/)[1] || '') : '';
  const status = checkMembership_(uid, false);
  if (!status.ok) {
    sendJoinLock_(chatId, status.results, startParam, null);
    return;
  }

  if (text === '🔍 جستجوی فایل') {
    CacheService.getScriptCache().put('u_st_' + uid, 'SEARCH', 300);
    sendTg_(chatId, '🔎 نام فایل یا دسته‌بندی مورد نظر را بنویسید:', cancelUserBtn);
    return;
  }

  if (isAdmin && text === '/start') {
    sendTg_(chatId, 'سلام مدیر 👋 از دکمه‌های زیر استفاده کنید:', { keyboard: [['⚙️ پنل مدیریت', '🎁 دریافت فایل‌ها'], ['🔍 جستجوی فایل']], resize_keyboard: true });
    return;
  }

  if (text === '/start') {
    sendTg_(chatId, '👋 خوش آمدید!', { keyboard: [['🎁 دریافت فایل‌ها', '🔍 جستجوی فایل'], ['🆘 پشتیبانی']], resize_keyboard: true });
  }

  if (startParam.indexOf('file_') === 0) {
    deliverFile_(chatId, uid, startParam.replace('file_', ''));
  } else {
    sendCategoriesMenu_(chatId, null);
  }
}

function sendSearchResults_(chatId, query) {
  const q = query.toLowerCase();
  const matches = getProp_('fj_files', []).filter(function (f) {
    return (f.title || '').toLowerCase().indexOf(q) !== -1 || (f.cat || '').toLowerCase().indexOf(q) !== -1;
  }).slice(0, 10);

  if (matches.length === 0) {
    sendTg_(chatId, '🔍 فایلی با عبارت «' + query + '» پیدا نشد.');
    return;
  }
  const rows = matches.map(function (f) { return [{ text: '📦 ' + f.title, callback_data: 'get:' + f.id }]; });
  sendTg_(chatId, '🔎 نتایج جستجو برای «*' + query + '*»:', { inline_keyboard: rows });
}

// ==========================================
// بررسی عضویت، دسته‌بندی‌ها و تحویل پکیج محافظت‌شده
// ==========================================
function checkMembership_(uid, bypassCache) {
  if (Number(uid) === Number(ADMIN_ID)) return { ok: true, results: [] };
  const channels = getAllRequiredChannels_();
  const cache = CacheService.getScriptCache();
  const results = [];
  let allOk = true;

  channels.forEach(function (ch) {
    const key = 'join_' + ch.id + '_' + uid;
    let joined = !bypassCache && cache.get(key) === '1';
    if (!joined) {
      const res = callTg_('getChatMember', { chat_id: ch.id, user_id: Number(uid) });
      joined = Boolean(res.ok && res.result && ['member', 'administrator', 'creator'].indexOf(res.result.status) !== -1);
      if (joined) cache.put(key, '1', 30);
    }
    if (!joined) allOk = false;
    results.push({ channel: ch, joined: joined });
  });
  return { ok: allOk, results: results };
}

function sendJoinLock_(chatId, results, startParam, editMsgId) {
  const cfg = getCfg_();
  const keyboard = results.map(function (r) {
    let url = String(r.channel.link || '').trim();
    if (url.indexOf('@') === 0) url = 'https://t.me/' + url.slice(1);
    else if (url.indexOf('http') !== 0) url = 'https://' + url;
    return [{ text: (r.joined ? '✅ ' : '📢 عضویت در ') + r.channel.name, url: url }];
  });
  keyboard.push([{ text: '✨ بررسی عضویت', callback_data: startParam ? ('chk:' + startParam) : 'chk' }]);
  if (editMsgId) editTg_(chatId, editMsgId, cfg.lockText, { inline_keyboard: keyboard });
  else sendTg_(chatId, cfg.lockText, { inline_keyboard: keyboard });
}

function sendCategoriesMenu_(chatId, editMsgId) {
  const files = getProp_('fj_files', []);
  if (files.length === 0) {
    sendTg_(chatId, '📭 هنوز فایلی ثبت نشده است.');
    return;
  }
  const cats = [];
  files.forEach(function (f) { const c = f.cat || 'عمومی'; if (cats.indexOf(c) === -1) cats.push(c); });

  if (cats.length === 1) {
    sendFilesByCat_(chatId, cats[0], editMsgId, 0);
    return;
  }
  const rows = cats.map(function (c) { return [{ text: '📁 ' + c, callback_data: 'cat:' + c }]; });
  const markup = { inline_keyboard: rows };
  if (editMsgId) editTg_(chatId, editMsgId, getCfg_().welcomeText, markup);
  else sendTg_(chatId, getCfg_().welcomeText, markup);
}

function sendFilesByCat_(chatId, cat, editMsgId, page) {
  const files = getProp_('fj_files', []).filter(function (f) { return (f.cat || 'عمومی') === cat; });
  const perPage = 6;
  const totalPages = Math.max(1, Math.ceil(files.length / perPage));
  const curPage = Math.min(Math.max(0, parseInt(page || 0, 10)), totalPages - 1);
  const start = curPage * perPage;

  const rows = files.slice(start, start + perPage).map(function (f) {
    return [{ text: '📦 ' + f.title, callback_data: 'get:' + f.id }];
  });
  if (totalPages > 1) {
    const nav = [];
    if (curPage > 0) nav.push({ text: '⬅️ قبلی', callback_data: 'catp:' + cat + ':' + (curPage - 1) });
    if (curPage < totalPages - 1) nav.push({ text: 'بعدی ➡️', callback_data: 'catp:' + cat + ':' + (curPage + 1) });
    rows.push(nav);
  }
  rows.push([{ text: '🔙 دسته‌بندی‌ها', callback_data: 'cats' }]);

  const txt = '📂 *فایل‌های دسته «' + cat + '»' + (totalPages > 1 ? ' (صفحه ' + (curPage + 1) + '/' + totalPages + ')' : '') + ':*';
  if (editMsgId) editTg_(chatId, editMsgId, txt, { inline_keyboard: rows });
  else sendTg_(chatId, txt, { inline_keyboard: rows });
}

function deliverFile_(chatId, uid, fileIdKey) {
  const files = getProp_('fj_files', []);
  const item = files.find(function (f) { return f.id === String(fileIdKey); });
  if (!item) { sendTg_(chatId, '❌ فایل مورد نظر یافت نشد.'); return; }

  const items = item.items || [{ type: item.type, value: item.value }];
  const sentIds = [];
  const methods = { document: 'sendDocument', video: 'sendVideo', photo: 'sendPhoto', audio: 'sendAudio' };

  items.forEach(function (part, idx) {
    const repMarkup = (idx === items.length - 1)
      ? { inline_keyboard: [[{ text: '⚠️ گزارش خرابی فایل', callback_data: 'rep:' + item.id }]] }
      : null;

    if (methods[part.type]) {
      const payload = { chat_id: chatId, protect_content: true };
      if (idx === 0) payload.caption = '📌 ' + item.title;
      if (repMarkup) payload.reply_markup = repMarkup;
      payload[part.type] = part.value;
      const r = callTg_(methods[part.type], payload);
      if (r.ok && r.result) sentIds.push(r.result.message_id);
    } else {
      const payload = { chat_id: chatId, text: (idx === 0 ? '📌 *' + item.title + '*\n\n' : '') + part.value, parse_mode: 'Markdown', protect_content: true };
      if (repMarkup) payload.reply_markup = repMarkup;
      const r = callTg_('sendMessage', payload);
      if (r.ok && r.result) sentIds.push(r.result.message_id);
    }
  });

  const u = getUser_(uid) || { n: '', b: 0, c: 0, m: [] };
  u.m = (u.m || []).concat(sentIds).slice(-8);
  saveUser_(uid, u);

  item.dl = (item.dl || 0) + 1;
  setProp_('fj_files', files);
  const cfg = getCfg_();
  cfg.totalDownloads = (cfg.totalDownloads || 0) + 1;
  setProp_('fj_cfg', cfg);
}

// ==========================================
// پنل مدیریت شیشه‌ای ادمین
// ==========================================
function sendAdminPanel_(chatId, msgId) {
  const cfg = getCfg_();
  const markup = {
    inline_keyboard: [
      [{ text: '📡 کانال‌های اسپانسر', callback_data: 'adm:ch' }, { text: '📦 مدیریت فایل‌ها', callback_data: 'adm:fl' }],
      [{ text: '📊 آمار لحظه‌ای', callback_data: 'adm:st' }, { text: '📢 پیام همگانی', callback_data: 'adm:bc' }],
      [{ text: '✏️ متن قفل/خوش‌آمد', callback_data: 'adm:tx' }, { text: '🚫 بن / رفع بن', callback_data: 'adm:bn' }],
      [{ text: cfg.maintenance ? '🛠 تعمیر: روشن ✅' : '🛠 تعمیر: خاموش ❌', callback_data: 'adm:mt' }, { text: '💾 بکاپ/بازیابی JSON', callback_data: 'adm:bk' }],
      [
        { text: cfg.lockMainChannel ? '📌 قفل کانال اصلی: بله ✅' : '📌 قفل کانال اصلی: خیر ❌', callback_data: 'adm:mch' },
        { text: '📖 راهنمای مدیر', callback_data: 'adm:hlp' }
      ]
    ]
  };
  const txt = '⚙️ *پنل مدیریت پیشرفته ربات*\nیک بخش را انتخاب کنید:';
  if (msgId) editTg_(chatId, msgId, txt, markup);
  else sendTg_(chatId, txt, markup);
}

function handleCallback_(cb) {
  const chatId = String(cb.message.chat.id);
  const msgId = cb.message.message_id;
  const uid = String(cb.from.id);
  const data = cb.data || '';

  if (isFlooding_(uid)) return;

  if (data === 'u:cancel') {
    CacheService.getScriptCache().remove('u_st_' + uid);
    answerCb_(cb.id, 'لغو شد');
    editTg_(chatId, msgId, '❌ عملیات لغو شد.', null);
    return;
  }

  if (data.indexOf('adm:') === 0) {
    if (Number(uid) !== Number(ADMIN_ID)) { answerCb_(cb.id, '⛔ فقط ادمین', true); return; }
    handleAdminCallback_(chatId, msgId, cb.id, data);
    return;
  }

  if (isUserRestricted_(chatId, uid)) { answerCb_(cb.id, '⛔ حساب شما محدود است.', true); return; }

  if (data.indexOf('rep:') === 0) {
    const fileId = data.replace('rep:', '');
    const cache = CacheService.getScriptCache();
    const rKey = 'rep_' + uid + '_' + fileId;
    if (cache.get(rKey)) { answerCb_(cb.id, '⏳ شما قبلاً خرابی این فایل را گزارش کرده‌اید.', true); return; }

    const item = getProp_('fj_files', []).find(function (f) { return f.id === fileId; });
    if (!item) { answerCb_(cb.id, '❌ این فایل قبلاً حذف شده است.', true); return; }

    cache.put(rKey, '1', 3600);
    const u = getUser_(uid) || {};
    const repTxt = '⚠️ *گزارش خرابی فایل*\n\n📦 فایل: *' + item.title + '*\n📁 دسته: ' + (item.cat || 'عمومی') +
      '\n🆔 شناسه: `' + item.id + '`\n👤 گزارش‌دهنده: ' + (u.n || cb.from.first_name || 'کاربر') + ' (`' + uid + '`)';
    sendTg_(ADMIN_ID, repTxt, {
      inline_keyboard: [[{ text: '🗑 حذف این پکیج', callback_data: 'adm:fdelid:' + item.id }]]
    });
    answerCb_(cb.id, '✅ گزارش خرابی به مدیر ارسال شد.', true);
    return;
  }

  const isCheck = data.indexOf('chk') === 0;
  const status = checkMembership_(uid, isCheck);
  if (!status.ok) {
    answerCb_(cb.id, '❌ هنوز در همه کانال‌ها عضو نشده‌اید!', true);
    sendJoinLock_(chatId, status.results, isCheck ? data.replace('chk:', '').replace('chk', '') : '', isCheck ? msgId : null);
    return;
  }

  answerCb_(cb.id);
  if (isCheck) callTg_('deleteMessage', { chat_id: chatId, message_id: msgId });

  if (data.indexOf('chk:') === 0) deliverFile_(chatId, uid, data.replace('chk:', '').replace('file_', ''));
  else if (data === 'chk' || data === 'cats') sendCategoriesMenu_(chatId, data === 'cats' ? msgId : null);
  else if (data.indexOf('cat:') === 0) sendFilesByCat_(chatId, data.replace('cat:', ''), msgId, 0);
  else if (data.indexOf('catp:') === 0) {
    const lastColon = data.lastIndexOf(':');
    sendFilesByCat_(chatId, data.slice(5, lastColon), msgId, parseInt(data.slice(lastColon + 1), 10));
  }
  else if (data.indexOf('get:') === 0) deliverFile_(chatId, uid, data.replace('get:', ''));
}

function handleAdminCallback_(chatId, msgId, cbId, data) {
  const p = data.split(':');
  const act = p[1];
  const cfg = getCfg_();
  const cancelAdmBtn = { inline_keyboard: [[{ text: '❌ انصراف', callback_data: 'adm:cancel' }]] };

  if (act === 'home') { setProp_('fj_adm_state', null); sendAdminPanel_(chatId, msgId); }
  else if (act === 'cancel') {
    setProp_('fj_adm_state', null);
    editTg_(chatId, msgId, '❌ عملیات لغو شد.', null);
    sendAdminPanel_(chatId, null);
  } else if (act === 'mt') { cfg.maintenance = !cfg.maintenance; setProp_('fj_cfg', cfg); sendAdminPanel_(chatId, msgId); }
  else if (act === 'mch') {
    if (!cfg.lockMainChannel && !cfg.mainChannel) {
      setProp_('fj_adm_state', { step: 'MAIN_CH' });
      sendTg_(chatId, '📌 یک پیام از *کانال اصلی* فوروارد کنید (یا آیدی مثل `@mainch` بفرستید):', cancelAdmBtn);
    } else {
      cfg.lockMainChannel = !cfg.lockMainChannel;
      setProp_('fj_cfg', cfg);
      sendAdminPanel_(chatId, msgId);
    }
  } else if (act === 'ch') {
    const chs = getProp_('fj_channels', []);
    const rows = chs.map(function (c, i) { return [{ text: '🗑 حذف: ' + c.name, callback_data: 'adm:cdel:' + i }]; });
    rows.push([{ text: '➕ افزودن کانال جدید', callback_data: 'adm:cadd' }, { text: '🔙 بازگشت', callback_data: 'adm:home' }]);
    editTg_(chatId, msgId, '📡 *مدیریت کانال‌های اسپانسر (' + chs.length + '):*', { inline_keyboard: rows });
  } else if (act === 'cdel') {
    const chs = getProp_('fj_channels', []);
    chs.splice(parseInt(p[2], 10), 1);
    setProp_('fj_channels', chs);
    handleAdminCallback_(chatId, msgId, cbId, 'adm:ch');
    return;
  } else if (act === 'cadd') {
    setProp_('fj_adm_state', { step: 'CH_ID' });
    sendTg_(chatId, '📡 آیدی کانال را بفرستید یا یک پست از آن فوروارد کنید:', cancelAdmBtn);
  } else if (act === 'fl') {
    const files = getProp_('fj_files', []);
    const perPage = 6;
    const totalPages = Math.max(1, Math.ceil(files.length / perPage));
    const curPage = Math.min(Math.max(0, parseInt(p[2] || 0, 10)), totalPages - 1);
    const start = curPage * perPage;
    const rows = files.slice(start, start + perPage).map(function (f, i) {
      return [{ text: '📦 ' + f.title + ' (' + (f.dl || 0) + ' دانلود)', callback_data: 'adm:finfo:' + (start + i) }];
    });
    if (totalPages > 1) {
      const nav = [];
      if (curPage > 0) nav.push({ text: '⬅️ قبلی', callback_data: 'adm:fl:' + (curPage - 1) });
      if (curPage < totalPages - 1) nav.push({ text: 'بعدی ➡️', callback_data: 'adm:fl:' + (curPage + 1) });
      rows.push(nav);
    }
    rows.push([{ text: '➕ افزودن فایل/پکیج', callback_data: 'adm:fadd' }, { text: '🔙 بازگشت', callback_data: 'adm:home' }]);
    const title = '📦 *مدیریت فایل‌ها (' + files.length + ')' + (totalPages > 1 ? ' — صفحه ' + (curPage + 1) + '/' + totalPages : '') + ':*';
    editTg_(chatId, msgId, title, { inline_keyboard: rows });
  } else if (act === 'finfo') {
    const files = getProp_('fj_files', []);
    const f = files[parseInt(p[2], 10)];
    if (f) {
      const link = 'https://t.me/' + getBotUsername_() + '?start=file_' + f.id;
      editTg_(chatId, msgId, '📦 *' + f.title + '*\n📁 دسته: ' + (f.cat || 'عمومی') + '\n📥 دانلودها: ' + (f.dl || 0) + '\n🔗 لینک:\n`' + link + '`', {
        inline_keyboard: [[{ text: '🗑 حذف این فایل', callback_data: 'adm:fdel:' + p[2] }, { text: '🔙 بازگشت', callback_data: 'adm:fl' }]]
      });
    }
  } else if (act === 'fdel') {
    const files = getProp_('fj_files', []);
    files.splice(parseInt(p[2], 10), 1);
    setProp_('fj_files', files);
    handleAdminCallback_(chatId, msgId, cbId, 'adm:fl');
    return;
  } else if (act === 'fdelid') {
    const files = getProp_('fj_files', []);
    const idx = files.findIndex(function (f) { return f.id === String(p[2]); });
    if (idx === -1) { answerCb_(cbId, 'قبلاً حذف شده است.', true); return; }
    const removed = files.splice(idx, 1)[0];
    setProp_('fj_files', files);
    editTg_(chatId, msgId, '🗑 پکیج «*' + removed.title + '*» با موفقیت حذف شد.', null);
  } else if (act === 'fadd') {
    setProp_('fj_adm_state', { step: 'FL_TITLE' });
    sendTg_(chatId, '📦 عنوان فایل یا پکیج جدید را بنویسید:', cancelAdmBtn);
  } else if (act === 'fcat') {
    const st = getProp_('fj_adm_state', null);
    if (st && st.step === 'FL_CAT') {
      const catName = p[2] || 'عمومی';
      setProp_('fj_adm_state', { step: 'FL_MEDIA', title: st.title, cat: catName, items: [] });
      editTg_(chatId, msgId, '📎 فایل(ها)، عکس، ویدیو یا لینک‌ها را بفرستید (دسته: *' + catName + '*):', cancelAdmBtn);
    }
  } else if (act === 'fsave') {
    const st = getProp_('fj_adm_state', null);
    if (st && st.step === 'FL_MEDIA' && st.items && st.items.length > 0) {
      const files = getProp_('fj_files', []);
      const newId = String(Date.now().toString(36).slice(-4));
      files.push({ id: newId, title: st.title, cat: st.cat || 'عمومی', items: st.items, dl: 0 });
      setProp_('fj_files', files);
      setProp_('fj_adm_state', null);
      const link = 'https://t.me/' + getBotUsername_() + '?start=file_' + newId;
      editTg_(chatId, msgId, '✅ پکیج با ' + st.items.length + ' مورد ثبت شد!\n🔗 لینک اختصاصی:\n`' + link + '`', null);
      sendAdminPanel_(chatId, null);
    }
  } else if (act === 'st') {
    const users = getProp_('fj_users', {});
    const allU = Object.keys(users);
    const banned = allU.filter(function (k) { return users[k].b; }).length;
    const cool = allU.filter(function (k) { return users[k].c > Date.now(); }).length;
    const txt = '📊 *آمار لحظه‌ای ربات*\n\n👥 کل کاربران: ' + allU.length + '\n⏳ محدود ۲۴ ساعته: ' + cool + '\n⛔ مسدود دائمی: ' + banned +
      '\n📦 تعداد فایل‌ها: ' + getProp_('fj_files', []).length + '\n📥 کل دانلودها: ' + (cfg.totalDownloads || 0);
    editTg_(chatId, msgId, txt, { inline_keyboard: [[{ text: '🔙 بازگشت', callback_data: 'adm:home' }]] });
  } else if (act === 'bc') {
    setProp_('fj_adm_state', { step: 'WAIT_BC' });
    sendTg_(chatId, '📢 پیام متنی یا عکس کپشن‌دار همگانی را بفرستید:', cancelAdmBtn);
  } else if (act === 'bn') {
    const users = getProp_('fj_users', {});
    const keys = Object.keys(users).reverse();
    const perPage = 8;
    const totalPages = Math.max(1, Math.ceil(keys.length / perPage));
    const curPage = Math.min(Math.max(0, parseInt(p[2] || 0, 10)), totalPages - 1);
    const start = curPage * perPage;
    const rows = keys.slice(start, start + perPage).map(function (k) {
      const u = users[k];
      return [{ text: (u.b ? '⛔ ' : '✅ ') + (u.n || k) + ' (' + k + ')', callback_data: 'adm:btog:' + k + ':' + curPage }];
    });
    if (totalPages > 1) {
      const nav = [];
      if (curPage > 0) nav.push({ text: '⬅️ قبلی', callback_data: 'adm:bn:' + (curPage - 1) });
      if (curPage < totalPages - 1) nav.push({ text: 'بعدی ➡️', callback_data: 'adm:bn:' + (curPage + 1) });
      rows.push(nav);
    }
    setProp_('fj_adm_state', { step: 'WAIT_BAN' });
    rows.push([{ text: '🔙 بازگشت', callback_data: 'adm:home' }]);
    const title = '🚫 برای بن/رفع بن روی کاربر کلیک کنید، آیدی عددی بفرستید یا یک پیام از او فوروارد کنید' +
      (totalPages > 1 ? ' (صفحه ' + (curPage + 1) + '/' + totalPages + ')' : '') + ':';
    editTg_(chatId, msgId, title, { inline_keyboard: rows });
  } else if (act === 'btog') {
    const u = getUser_(p[2]) || { n: '', b: 0, c: 0, m: [] };
    u.b = u.b ? 0 : 1;
    if (!u.b) u.c = 0;
    saveUser_(p[2], u);
    setProp_('fj_adm_state', null);
    handleAdminCallback_(chatId, msgId, cbId, 'adm:bn:' + (p[3] || 0));
    return;
  } else if (act === 'tx') {
    editTg_(chatId, msgId, '✏️ کدام متن را ویرایش می‌کنید؟', {
      inline_keyboard: [[{ text: '🔒 متن قفل جوین', callback_data: 'adm:tlock' }, { text: '👋 متن خوش‌آمد', callback_data: 'adm:twel' }], [{ text: '🔙 بازگشت', callback_data: 'adm:home' }]]
    });
  } else if (act === 'tlock' || act === 'twel') {
    setProp_('fj_adm_state', { step: act === 'tlock' ? 'EDIT_LOCK' : 'EDIT_WEL' });
    sendTg_(chatId, '✏️ متن جدید را ارسال کنید:', cancelAdmBtn);
  } else if (act === 'bk') {
    editTg_(chatId, msgId, '💾 مدیریت بکاپ:', {
      inline_keyboard: [[{ text: '📤 دریافت بکاپ JSON', callback_data: 'adm:exp' }, { text: '📥 بازیابی JSON', callback_data: 'adm:imp' }], [{ text: '🔙 بازگشت', callback_data: 'adm:home' }]]
    });
  } else if (act === 'exp') {
    const dump = { channels: getProp_('fj_channels', []), files: getProp_('fj_files', []), cfg: cfg, users: getProp_('fj_users', {}) };
    const blob = Utilities.newBlob(JSON.stringify(dump, null, 2), 'application/json', 'forced-join-backup.json');
    UrlFetchApp.fetch('https://api.telegram.org/bot' + BOT_TOKEN + '/sendDocument', {
      method: 'post', payload: { chat_id: chatId, document: blob, caption: '💾 بکاپ کامل ربات' }, muteHttpExceptions: true
    });
  } else if (act === 'imp') {
    setProp_('fj_adm_state', { step: 'WAIT_IMP' });
    sendTg_(chatId, '📥 فایل `.json` بکاپ را ارسال کنید:', cancelAdmBtn);
  } else if (act === 'hlp') {
    const helpTxt = [
      '\u200F📖 *راهنمای کامل پنل مدیریت*',
      '\u200F• *📡 کانال‌های اسپانسر:* ربات را در کانال ادمین کنید، سپس پست فورواردی یا آیدی کانال و لینک عضویت را ثبت کنید.',
      '\u200F• *📌 قفل کانال اصلی:* با یک کلیک مشخص کنید عضویت در کانال اصلی هم اجباری باشد یا خیر.',
      '\u200F• *📦 مدیریت فایل‌ها:* عنوان و دسته‌بندی را انتخاب کنید، یک یا چند فایل بفرستید و ثبت نهایی بزنید تا لینک اختصاصی ساخته شود.',
      '\u200F• *⚠️ گزارش خرابی فایل:* زیر هر فایل برای کاربر دکمه گزارش هست؛ پیام گزارش همراه با دکمه حذف فوری برای شما می‌آید.',
      '\u200F• *⏳ ضد خروج ۲۴ ساعته:* با خروج کاربر از کانال، فایل‌های ارسالی حذف و دسترسی او تا ۲۴ ساعت محدود می‌شود.',
      '\u200F• *🔒 محافظت از محتوا:* تمام فایل‌ها با قفل ضد فوروارد و ضد ذخیره ارسال می‌شوند.',
      '\u200F• *📊 آمار لحظه‌ای:* مشاهده تعداد کل کاربران، کاربران محدودشده، فایل‌ها و مجموع دانلودها.',
      '\u200F• *📢 پیام همگانی:* ارسال یک پیام متنی یا عکسی برای تمام کاربران فعال ربات.',
      '\u200F• *🚫 بن و رفع بن:* مسدود یا آزاد کردن آنی کاربر با دکمه شیشه‌ای، آیدی عددی یا فوروارد پیام کاربر.',
      '\u200F• *✏️ ویرایش متن‌ها:* تغییر متن پیام قفل عضویت و پیام خوش‌آمدگویی بدون دست زدن به کد.',
      '\u200F• *🛠 حالت تعمیر:* قفل کردن موقت ربات برای کاربران عادی هنگام بروزرسانی.',
      '\u200F• *💾 بکاپ و بازیابی:* دریافت فایل پشتیبان و بازیابی کامل اطلاعات کانال‌ها، فایل‌ها و کاربران.',
      '\u200F• *🆘 تیکت پشتیبانی:* پیام‌های کاربران به شما می‌رسد؛ کافیست روی همان پیام ریپلای بزنید.'
    ].join('\n\n');
    editTg_(chatId, msgId, helpTxt, { inline_keyboard: [[{ text: '🔙 بازگشت', callback_data: 'adm:home' }]] });
  }
  answerCb_(cbId);
}

function handleAdminInput_(chatId, msg, st) {
  const text = (msg.text || '').trim();
  const cancelAdmBtn = { inline_keyboard: [[{ text: '❌ انصراف', callback_data: 'adm:cancel' }]] };

  if (st.step === 'MAIN_CH') {
    const fwd = msg.forward_from_chat || (msg.forward_origin && msg.forward_origin.chat);
    const id = fwd ? (fwd.username ? '@' + fwd.username : String(fwd.id)) : text;
    const name = fwd ? (fwd.title || id) : 'کانال اصلی';
    const link = fwd && fwd.username ? ('https://t.me/' + fwd.username) : (id.indexOf('@') === 0 ? 'https://t.me/' + id.slice(1) : '');
    if (!link) {
      setProp_('fj_adm_state', { step: 'MAIN_LINK', id: id, name: name });
      sendTg_(chatId, '🔗 لینک دعوت کانال خصوصی «' + name + '» را بفرستید:', cancelAdmBtn);
      return;
    }
    const cfg = getCfg_();
    cfg.mainChannel = { id: id, name: name, link: link };
    cfg.lockMainChannel = true;
    setProp_('fj_cfg', cfg);
    setProp_('fj_adm_state', null);
    sendTg_(chatId, '✅ قفل خودکار *کانال اصلی* (' + name + ') فعال شد.');
    sendAdminPanel_(chatId, null);
    return;
  }
  if (st.step === 'MAIN_LINK') {
    const cfg = getCfg_();
    cfg.mainChannel = { id: st.id, name: st.name, link: text };
    cfg.lockMainChannel = true;
    setProp_('fj_cfg', cfg);
    setProp_('fj_adm_state', null);
    sendTg_(chatId, '✅ قفل خودکار *کانال اصلی* (' + st.name + ') فعال شد.');
    sendAdminPanel_(chatId, null);
    return;
  }

  if (st.step === 'CH_ID') {
    const fwd = msg.forward_from_chat || (msg.forward_origin && msg.forward_origin.chat);
    const id = fwd ? (fwd.username ? '@' + fwd.username : String(fwd.id)) : text;
    const name = fwd ? (fwd.title || id) : id;
    setProp_('fj_adm_state', { step: 'CH_LINK', id: id, name: name });
    sendTg_(chatId, '🔗 لینک عضویت کانال «' + name + '» را بفرستید:', cancelAdmBtn);
    return;
  }
  if (st.step === 'CH_LINK') {
    const chs = getProp_('fj_channels', []);
    chs.push({ id: st.id, name: st.name, link: text });
    setProp_('fj_channels', chs);
    setProp_('fj_adm_state', null);
    sendTg_(chatId, '✅ کانال اسپانسر «' + st.name + '» اضافه شد.');
    sendAdminPanel_(chatId, null);
    return;
  }
  if (st.step === 'FL_TITLE') {
    setProp_('fj_adm_state', { step: 'FL_CAT', title: text });
    const cats = ['عمومی'];
    getProp_('fj_files', []).forEach(function (f) { if (f.cat && cats.indexOf(f.cat) === -1) cats.push(f.cat); });
    const catRows = cats.slice(0, 6).map(function (c) { return [{ text: '📁 ' + c, callback_data: 'adm:fcat:' + c }]; });
    catRows.push([{ text: '❌ انصراف', callback_data: 'adm:cancel' }]);
    sendTg_(chatId, '📁 دسته‌بندی را با دکمه انتخاب کنید یا نام جدید بنویسید:', { inline_keyboard: catRows });
    return;
  }
  if (st.step === 'FL_CAT') {
    setProp_('fj_adm_state', { step: 'FL_MEDIA', title: st.title, cat: text || 'عمومی', items: [] });
    sendTg_(chatId, '📎 فایل(ها)، عکس، ویدیو یا لینک‌ها را بفرستید:', cancelAdmBtn);
    return;
  }
  if (st.step === 'FL_MEDIA') {
    let type = 'text', value = text;
    if (msg.document) { type = 'document'; value = msg.document.file_id; }
    else if (msg.video) { type = 'video'; value = msg.video.file_id; }
    else if (msg.audio) { type = 'audio'; value = msg.audio.file_id; }
    else if (msg.photo) { type = 'photo'; value = msg.photo[msg.photo.length - 1].file_id; }
    st.items = st.items || [];
    st.items.push({ type: type, value: value });
    setProp_('fj_adm_state', st);
    sendTg_(chatId, '➕ مورد ' + st.items.length + ' اضافه شد. مورد بعدی را بفرستید یا ثبت نهایی کنید:', {
      inline_keyboard: [
        [{ text: '✅ اتمام و ثبت پکیج (' + st.items.length + ' فایل)', callback_data: 'adm:fsave' }],
        [{ text: '❌ انصراف', callback_data: 'adm:cancel' }]
      ]
    });
    return;
  }

  setProp_('fj_adm_state', null);
  if (st.step === 'WAIT_BC') {
    const users = getProp_('fj_users', {});
    let ok = 0, fail = 0;
    const photoId = msg.photo ? msg.photo[msg.photo.length - 1].file_id : '';
    const cap = msg.text || msg.caption || '';
    Object.keys(users).forEach(function (uid) {
      if (users[uid].b) return;
      const r = photoId ? callTg_('sendPhoto', { chat_id: uid, photo: photoId, caption: cap }) : callTg_('sendMessage', { chat_id: uid, text: cap });
      if (r.ok) ok++; else fail++;
    });
    sendTg_(chatId, '📢 پیام همگانی تمام شد.\n✅ موفق: ' + ok + ' | ❌ ناموفق: ' + fail);
  } else if (st.step === 'WAIT_BAN') {
    const fwdUser = msg.forward_from || (msg.forward_origin && msg.forward_origin.sender_user);
    if (msg.forward_origin && msg.forward_origin.type === 'hidden_user') {
      sendTg_(chatId, '⚠️ کاربر فوروارد پروفایل خود را مخفی کرده؛ لطفاً آیدی عددی او را ارسال کنید.');
      return;
    }
    const targetId = fwdUser ? String(fwdUser.id) : text;
    if (!/^\d+$/.test(targetId)) {
      sendTg_(chatId, '❌ آیدی عددی معتبر نیست.');
      return;
    }
    const u = getUser_(targetId) || { n: fwdUser ? (fwdUser.first_name || '').slice(0, 20) : '', b: 0, c: 0, m: [] };
    u.b = u.b ? 0 : 1;
    if (!u.b) u.c = 0;
    saveUser_(targetId, u);
    sendTg_(chatId, '✅ وضعیت کاربر `' + targetId + '`: ' + (u.b ? 'مسدود ⛔' : 'آزاد ✅'));
  } else if (st.step === 'EDIT_LOCK' || st.step === 'EDIT_WEL') {
    const cfg = getCfg_();
    if (st.step === 'EDIT_LOCK') cfg.lockText = text;
    else cfg.welcomeText = text;
    setProp_('fj_cfg', cfg);
    sendTg_(chatId, '✅ متن با موفقیت ذخیره شد.');
  } else if (st.step === 'WAIT_IMP' && msg.document) {
    try {
      const f = callTg_('getFile', { file_id: msg.document.file_id });
      const raw = UrlFetchApp.fetch('https://api.telegram.org/file/bot' + BOT_TOKEN + '/' + f.result.file_path).getContentText();
      const d = JSON.parse(raw);
      if (d.channels) setProp_('fj_channels', d.channels);
      if (d.files) setProp_('fj_files', d.files);
      if (d.cfg) setProp_('fj_cfg', d.cfg);
      if (d.users) setProp_('fj_users', d.users);
      sendTg_(chatId, '✅ بکاپ با موفقیت بازیابی شد.');
    } catch (e) { sendTg_(chatId, '❌ خطا در فایل بکاپ: ' + e.message); }
  }
}

// ==========================================
// توابع ارتباط با تلگرام و تنظیم وب‌هوک
// ==========================================
function callTg_(method, payload) {
  const res = UrlFetchApp.fetch('https://api.telegram.org/bot' + BOT_TOKEN + '/' + method, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify(payload), muteHttpExceptions: true
  });
  const parsed = JSON.parse(res.getContentText());
  if (!parsed.ok) console.log('خطای تلگرام در ' + method + ': ' + res.getContentText());
  return parsed;
}

function sendTg_(chatId, text, replyMarkup) {
  const payload = { chat_id: String(chatId), text: text, parse_mode: 'Markdown', disable_web_page_preview: true };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  if (!callTg_('sendMessage', payload).ok) {
    delete payload.parse_mode;
    callTg_('sendMessage', payload);
  }
}

function answerCb_(id, text, alert) {
  const payload = { callback_query_id: id };
  if (text) { payload.text = text; payload.show_alert = Boolean(alert); }
  callTg_('answerCallbackQuery', payload);
}

function editTg_(chatId, msgId, text, replyMarkup) {
  const payload = { chat_id: String(chatId), message_id: msgId, text: text, parse_mode: 'Markdown', disable_web_page_preview: true };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  if (!callTg_('editMessageText', payload).ok) {
    delete payload.parse_mode;
    callTg_('editMessageText', payload);
  }
}

function setWebhook() {
  try {
    const res = callTg_('setWebhook', {
      url: WEB_APP_URL,
      allowed_updates: ['message', 'callback_query', 'chat_member', 'chat_join_request'],
      drop_pending_updates: true
    });
    console.log('نتیجه setWebhook: ' + JSON.stringify(res));
  } catch (err) {
    console.log('خطا در setWebhook: ' + err.message);
  }
}

function checkWebhook() {
  try {
    console.log('وضعیت وب‌هوک: ' + JSON.stringify(callTg_('getWebhookInfo', {})));
  } catch (err) {
    console.log('خطا در checkWebhook: ' + err.message);
  }
}
