// ==========================================
// تنظیمات اصلی ربات
// ==========================================
const BOT_TOKEN = 'توکن_ربات_تلگرام_را_اینجا_بگذارید';
const WEB_APP_URL = 'آدرس_وب_اپ_دیپلوی_شده_را_اینجا_بگذارید';
const ADMIN_ID = 0; // آیدی عددی تلگرام مدیر ربات (مثلاً 123456789)
const BACKUP_CHANNEL_ID = ''; // اختیاری: آیدی عددی کانال خصوصی بکاپ (مثلاً -1001234567890)
const SHARED_LEDGER = true;

// ==========================================
// مدیریت حافظه با قفل همزمانی و کنترل ۹ کیلوبایت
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

function setProp_(key, val, notifyChatId) {
  const json = JSON.stringify(val);
  const bytes = Utilities.newBlob(json, 'UTF-8').getBytes().length;
  if (bytes > 8800) {
    if (notifyChatId) sendTg_(notifyChatId, '⛔️ ظرفیت حافظه ۹ کیلوبایتی پر شد (' + bytes + ' بایت)! لطفاً ابتدا «🗑 شروع حساب جدید» را بزنید.');
    throw new Error('محدودیت ۹ کیلوبایت PropertiesService رد شد.');
  }
  if (bytes > 7200 && notifyChatId) {
    sendTg_(notifyChatId, '⚠️ هشدار حافظه: حجم داده‌ها به ' + bytes + ' بایت (سقف ۸۸۰۰) رسیده است.');
  }
  PropertiesService.getScriptProperties().setProperty(key, json);
}

function ledgerKey_(chatId) {
  return (SHARED_LEDGER && Number(chatId) > 0) ? 'ledger_shared_ledger' : 'ledger_' + chatId;
}

function getLedger_(chatId) {
  const l = getProp_(ledgerKey_(chatId), { members: [], expenses: [], settlements: [], cards: {} });
  if (!l.settlements) l.settlements = [];
  if (!l.cards) l.cards = {};
  return l;
}

function saveLedger_(chatId, ledger, notifyChatId) {
  setProp_(ledgerKey_(chatId), ledger, notifyChatId);
}

function getSess_(chatId, userId) {
  return getProp_('sess_' + chatId + '_' + userId, null);
}

function setSess_(chatId, userId, sess) {
  const k = 'sess_' + chatId + '_' + userId;
  if (!sess) PropertiesService.getScriptProperties().deleteProperty(k);
  else setProp_(k, sess);
}

// ==========================================
// تطبیق نام اعضا و آیدی کاربران + ابزارهای متن
// ==========================================
function getMemberNameForUser(userId) {
  if (Number(userId) === Number(ADMIN_ID)) {
    return PropertiesService.getScriptProperties().getProperty('admin_name') || 'مدیر';
  }
  const auth = getProp_('auth_users', {});
  return (auth[String(userId)] && auth[String(userId)].name) || null;
}

function findUserIdByMemberName(memberName) {
  const adminName = PropertiesService.getScriptProperties().getProperty('admin_name');
  if (adminName && adminName === memberName) return String(ADMIN_ID);
  const auth = getProp_('auth_users', {});
  for (const uid in auth) {
    if (auth[uid].status === 'approved' && auth[uid].name === memberName) return uid;
  }
  return null;
}

function toEnDigits_(s) {
  return String(s || '')
    .replace(/[۰-۹]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); })
    .replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); });
}

function fmtNum_(n) { return Math.round(n).toLocaleString('en-US'); }

function jalaliNow_() {
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Tehran'
    }).format(new Date());
  } catch (e) {
    return Utilities.formatDate(new Date(), 'Asia/Tehran', 'yyyy/MM/dd HH:mm');
  }
}

function parseAmount_(raw) {
  const s = toEnDigits_(raw).replace(/[,،]/g, '').replace(/(تومان|تومن)/g, '').trim();
  const m = s.match(/(\d+(?:\.\d+)?)\s*(میلیون|هزار|م)?/);
  if (!m) return null;
  let val = parseFloat(m[1]);
  if (m[2] === 'میلیون' || m[2] === 'م') val *= 1000000;
  else if (m[2] === 'هزار') val *= 1000;
  return { amount: Math.round(val), desc: s.replace(m[0], '').trim() || 'خرید' };
}

function getMainKeyboard_(userId) {
  const row3 = Number(userId) === Number(ADMIN_ID)
    ? ['💳 شماره کارت‌ها', '🗑 شروع حساب جدید', '👑 پنل مدیریت']
    : ['💳 شماره کارت‌ها', '🗑 شروع حساب جدید'];
  return {
    keyboard: [
      ['➕ ثبت خرج جدید', '📋 لیست خرج‌ها'],
      ['⚖️ تسویه و محاسبه دنگ', '💸 پرداختی‌ها'],
      row3
    ],
    resize_keyboard: true
  };
}

function getCancelKeyboard_() {
  return { keyboard: [['❌ انصراف']], resize_keyboard: true };
}

function getBotUsername_() {
  const cache = CacheService.getScriptCache();
  const cached = cache.get('bot_user');
  if (cached) return cached;
  const res = JSON.parse(UrlFetchApp.fetch('https://api.telegram.org/bot' + BOT_TOKEN + '/getMe', { muteHttpExceptions: true }).getContentText());
  if (res.ok && res.result.username) {
    cache.put('bot_user', res.result.username, 21600);
    return res.result.username;
  }
  return 'Bot';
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

    withLock_(function () {
      if (update.callback_query) {
        handleCallback_(update.callback_query);
        return;
      }
      if (update.message && update.message.from) {
        handleMessage_(update.message);
      }
    });
  } catch (err) {
    console.log('خطا در doPost: ' + err.message);
  }
  return HtmlService.createHtmlOutput('OK');
}

// ==========================================
// احراز هویت و مسیریابی پیام‌ها
// ==========================================
function checkAuthAndStart_(msg, text) {
  const userId = String(msg.from.id);
  const chatId = String(msg.chat.id);
  const isPrivate = msg.chat.type === 'private';
  const auth = getProp_('auth_users', {});
  const fullName = [msg.from.first_name, msg.from.last_name].filter(Boolean).join(' ') || ('کاربر ' + userId);

  if (Number(userId) === Number(ADMIN_ID)) {
    PropertiesService.getScriptProperties().setProperty('admin_name', fullName);
    if (!auth[userId] || auth[userId].status !== 'approved') {
      auth[userId] = { id: userId, name: fullName, username: msg.from.username || '', status: 'approved' };
      setProp_('auth_users', auth);
    }
    if (text.indexOf('/start') === 0) {
      const ledger = getLedger_(chatId);
      if (ledger.members.indexOf(fullName) === -1) {
        ledger.members.push(fullName);
        saveLedger_(chatId, ledger, chatId);
      }
      setSess_(chatId, userId, null);
      sendTg_(chatId, 'سلام ' + fullName + ' 👑\nربات محاسبه‌گر دنگ آماده است.', getMainKeyboard_(userId));
      return false;
    }
    return true;
  }

  if (!isPrivate) return true;

  if (text.indexOf('/start INV_') === 0) {
    const token = text.split(' ')[1];
    const invites = getProp_('invites', {});
    if (!invites[token]) {
      sendTg_(chatId, '❌ لینک دعوت نامعتبر یا منقضی شده است.');
      return false;
    }
    const invName = invites[token].name;
    delete invites[token];
    setProp_('invites', invites);

    auth[userId] = { id: userId, name: invName, username: msg.from.username || '', status: 'approved' };
    setProp_('auth_users', auth);

    const ledger = getLedger_(chatId);
    if (ledger.members.indexOf(invName) === -1) {
      ledger.members.push(invName);
      saveLedger_(chatId, ledger, chatId);
    }

    sendTg_(ADMIN_ID, '🔔 کاربر جدید با لینک دعوت عضو شد:\n👤 ' + invName + ' (`' + userId + '`)', {
      inline_keyboard: [[{ text: '⛔️ مسدود کردن', callback_data: 'adm:blk:' + userId }]]
    });
    sendTg_(chatId, 'خوش آمدی ' + invName + ' ✅\nحساب تو فعال شد و اسمت به لیست دنگ اضافه شد.', getMainKeyboard_(userId));
    return false;
  }

  const u = auth[userId];
  if (u && u.status === 'blocked') {
    sendTg_(chatId, '⛔️ دسترسی شما مسدود شده است.');
    return false;
  }
  if (!u || u.status === 'pending') {
    auth[userId] = { id: userId, name: fullName, username: msg.from.username || '', status: 'pending' };
    setProp_('auth_users', auth);
    sendTg_(chatId, '⏳ درخواست عضویت شما ثبت شد و در انتظار تایید مدیر است.');
    sendTg_(ADMIN_ID, '👤 درخواست عضویت جدید:\nنام: ' + fullName + '\nآیدی: `' + userId + '`', {
      inline_keyboard: [[
        { text: '✅ تایید دسترسی', callback_data: 'adm:app:' + userId },
        { text: '❌ رد درخواست', callback_data: 'adm:rej:' + userId }
      ]]
    });
    return false;
  }
  if (text === '/start') {
    setSess_(chatId, userId, null);
    sendTg_(chatId, 'سلام ' + u.name + ' 👋\nاز منوی زیر استفاده کنید:', getMainKeyboard_(userId));
    return false;
  }
  return true;
}

function handleMessage_(msg) {
  const chatId = String(msg.chat.id);
  const userId = String(msg.from.id);
  const isGroup = msg.chat.type !== 'private';
  const text = toEnDigits_((msg.text || '').trim());

  if (!checkAuthAndStart_(msg, text)) return;

  const sess = getSess_(chatId, userId);
  if (msg.photo && sess && sess.step === 'WAIT_RECEIPT') {
    const fileId = msg.photo[msg.photo.length - 1].file_id;
    const senderName = getMemberNameForUser(userId) || msg.from.first_name;
    const cap = '🧾 رسید واریز دنگ توسط *' + senderName + '* به *' + sess.toName + '*';
    const targetUid = findUserIdByMemberName(sess.toName);
    if (targetUid && targetUid !== userId) sendPhotoTg_(targetUid, fileId, cap);
    broadcastPhoto_(userId, fileId, cap, targetUid);
    if (BACKUP_CHANNEL_ID) sendPhotoTg_(BACKUP_CHANNEL_ID, fileId, cap);
    setSess_(chatId, userId, null);
    sendTg_(chatId, '✅ رسید ارسال شد.', getMainKeyboard_(userId));
    return;
  }

  if (!text) return;

  if (text === '❌ انصراف' || text === '/cancel') {
    setSess_(chatId, userId, null);
    sendTg_(chatId, '❌ عملیات لغو شد.', isGroup ? null : getMainKeyboard_(userId));
    return;
  }

  const menuCommands = ['➕ ثبت خرج جدید', '📋 لیست خرج‌ها', '⚖️ تسویه و محاسبه دنگ', '💸 پرداختی‌ها', '💳 شماره کارت‌ها', '🗑 شروع حساب جدید', '👑 پنل مدیریت'];
  if (menuCommands.indexOf(text) !== -1) {
    setSess_(chatId, userId, null);
  } else if (sess) {
    handleSessionStep_(chatId, userId, sess, text, isGroup);
    return;
  }

  switch (text) {
    case '➕ ثبت خرج جدید': startNewExpense_(chatId); break;
    case '📋 لیست خرج‌ها': sendExpensesList_(chatId, null); break;
    case '⚖️ تسویه و محاسبه دنگ': sendSettlement_(chatId); break;
    case '💸 پرداختی‌ها': sendPaymentsMenu_(chatId, null); break;
    case '💳 شماره کارت‌ها': sendCardsMenu_(chatId, null); break;
    case '🗑 شروع حساب جدید':
      sendTg_(chatId, '⚠️ آیا مطمئن هستید تمام خرج‌ها و پرداختی‌های فعلی پاک شوند؟', {
        inline_keyboard: [[
          { text: '✅ بله، حساب صفر شود', callback_data: 'rst:ok' },
          { text: '❌ انصراف', callback_data: 'rst:no' }
        ]]
      });
      break;
    case '👑 پنل مدیریت':
      if (Number(userId) === Number(ADMIN_ID)) sendAdminPanel_(chatId, null);
      break;
    default:
      if (!tryQuickExpense_(chatId, userId, text, isGroup) && !isGroup) {
        sendTg_(chatId, 'برای ثبت سریع بنویسید: `نام مبلغ توضیح` (مثلاً `علی علوی 600هزار شام`) یا از منو استفاده کنید.', getMainKeyboard_(userId));
      }
  }
}

// ==========================================
// پردازش مراحل گفتگو (Session)
// ==========================================
function handleSessionStep_(chatId, userId, sess, text, isGroup) {
  if (sess.step === 'EXP_AMT') {
    const parsed = parseAmount_(text);
    if (!parsed || parsed.amount <= 0) {
      sendTg_(chatId, '❌ مبلغ معتبر نیست. مثال: `600هزار شام` یا `250000 بنزین`');
      return;
    }
    sess.amount = parsed.amount;
    sess.desc = parsed.desc;
    sess.step = 'EXP_PARTS';
    sess.parts = getLedger_(chatId).members.map(function () { return true; });
    setSess_(chatId, userId, sess);
    sendParticipantsPicker_(chatId, sess, null);
    return;
  }

  if (sess.step === 'EXP_SPLIT_AMT') {
    const parts = text.split(/\s+/);
    const p1 = parseAmount_(parts[0] || '');
    const p2 = parseAmount_(parts[1] || '');
    if (!p1 || !p2 || p1.amount <= 0 || p2.amount <= 0) {
      sendTg_(chatId, '❌ فرمت صحیح: `مبلغ۱ مبلغ۲ توضیح` (مثلاً: `400هزار 200هزار شام`)');
      return;
    }
    sess.amount1 = p1.amount;
    sess.amount2 = p2.amount;
    sess.amount = p1.amount + p2.amount;
    sess.desc = parts.slice(2).join(' ') || 'خرید مشترک';
    sess.step = 'EXP_PARTS';
    sess.parts = getLedger_(chatId).members.map(function () { return true; });
    setSess_(chatId, userId, sess);
    sendParticipantsPicker_(chatId, sess, null);
    return;
  }

  if (sess.step === 'EDIT_EXP') {
    const parsed = parseAmount_(text);
    if (!parsed || parsed.amount <= 0) {
      sendTg_(chatId, '❌ مبلغ جدید معتبر نیست. مثال: `450هزار شام`');
      return;
    }
    const ledger = getLedger_(chatId);
    const exp = ledger.expenses.find(function (x) { return x.id === sess.expId; });
    if (exp) {
      exp.amount = parsed.amount;
      exp.desc = parsed.desc;
      if (exp.payers.length === 1) exp.payers[0].amount = parsed.amount;
      saveLedger_(chatId, ledger, chatId);
      broadcastNotice_(chatId, userId, '✏️ خرج «' + exp.desc + '» به ' + fmtNum_(exp.amount) + ' تومان ویرایش شد.');
    }
    setSess_(chatId, userId, null);
    sendTg_(chatId, '✅ خرج با موفقیت ویرایش شد.', isGroup ? null : getMainKeyboard_(userId));
    return;
  }

  if (sess.step === 'SET_CARD') {
    const ledger = getLedger_(chatId);
    ledger.cards[sess.member] = text;
    saveLedger_(chatId, ledger, chatId);
    setSess_(chatId, userId, null);
    sendTg_(chatId, '💳 شماره کارت *' + sess.member + '* ذخیره شد.', getMainKeyboard_(userId));
    return;
  }

  if (sess.step === 'ADM_INV_NAME') {
    const token = 'INV_' + Math.random().toString(36).substring(2, 8).toUpperCase();
    const invites = getProp_('invites', {});
    invites[token] = { name: text, createdAt: Date.now() };
    setProp_('invites', invites);
    setSess_(chatId, userId, null);
    const link = 'https://t.me/' + getBotUsername_() + '?start=' + token;
    sendTg_(chatId, '🔗 *لینک دعوت یک‌بارمصرف برای ' + text + ':*\n\nسلام ' + text + ' عزیز! روی لینک زیر بزن و Start رو انتخاب کن تا وارد حساب دنگ بشی:\n' + link, getMainKeyboard_(userId));
    return;
  }

  if (sess.step === 'ADM_ADD_MEMBER') {
    const ledger = getLedger_(chatId);
    if (ledger.members.indexOf(text) === -1) {
      ledger.members.push(text);
      saveLedger_(chatId, ledger, chatId);
    }
    setSess_(chatId, userId, null);
    sendTg_(chatId, '✅ نفر مهمان «' + text + '» اضافه شد.', getMainKeyboard_(userId));
  }
}

// ==========================================
// منطق ریاضی تسویه (calcSettlement) و نمایش‌ها
// ==========================================
function calcSettlement(ledger) {
  const bal = {};
  let total = 0;
  ledger.members.forEach(function (m) { bal[m] = 0; });

  ledger.expenses.forEach(function (e) {
    total += e.amount;
    e.payers.forEach(function (p) { bal[p.name] = (bal[p.name] || 0) + p.amount; });
    const share = e.amount / (e.parts.length || 1);
    e.parts.forEach(function (m) { bal[m] = (bal[m] || 0) - share; });
  });

  // اعمال پرداخت‌های تاییدشده بدون تغییر دادن جمع کل خرج‌ها
  (ledger.settlements || []).forEach(function (s) {
    bal[s.from] = (bal[s.from] || 0) + s.amount;
    bal[s.to] = (bal[s.to] || 0) - s.amount;
  });

  const threshold = total > 10000 ? 500 : 50;
  const debtors = [], creditors = [];
  Object.keys(bal).forEach(function (m) {
    if (bal[m] < -threshold) debtors.push({ name: m, amt: -bal[m] });
    else if (bal[m] > threshold) creditors.push({ name: m, amt: bal[m] });
  });

  const transfers = [];
  let i = 0, j = 0;
  while (i < debtors.length && j < creditors.length) {
    const pay = Math.min(debtors[i].amt, creditors[j].amt);
    const rounded = Math.round(pay / 1000) * 1000;
    if (rounded > 0) {
      transfers.push({ from: debtors[i].name, to: creditors[j].name, amount: rounded });
    }
    debtors[i].amt -= pay;
    creditors[j].amt -= pay;
    if (debtors[i].amt <= threshold) i++;
    if (creditors[j].amt <= threshold) j++;
  }

  return { total: total, balances: bal, threshold: threshold, transfers: transfers };
}

function buildSettlementText_(ledger) {
  if (ledger.expenses.length === 0) return null;
  const res = calcSettlement(ledger);
  const statusLines = Object.keys(res.balances).map(function (m) {
    const v = Math.round(res.balances[m]);
    if (v > res.threshold) return '🟢 *' + m + '*: +' + fmtNum_(v) + ' تومان (طلبکار)';
    if (v < -res.threshold) return '🔴 *' + m + '*: -' + fmtNum_(Math.abs(v)) + ' تومان (بدهکار)';
    return '⚪️ *' + m + '*: تسویه';
  });

  const transferLines = res.transfers.map(function (t) {
    const card = ledger.cards[t.to];
    return '💸 *' + t.from + '* ⬅️ *' + t.to + '*: `' + fmtNum_(t.amount) + '` تومان' + (card ? '\n   💳 `' + card + '`' : '');
  });

  return '⚖️ *گزارش تسویه دنگ*\n💰 جمع کل هزینه‌ها: *' + fmtNum_(res.total) + ' تومان*\n\n' +
    statusLines.join('\n') + '\n\n*پیشنهاد تسویه بهینه:*\n' + (transferLines.join('\n') || 'همه تسویه هستند ✅');
}

function sendSettlement_(chatId) {
  const report = buildSettlementText_(getLedger_(chatId));
  if (!report) {
    sendTg_(chatId, '📭 هزینه‌ای برای محاسبه وجود ندارد.');
    return;
  }
  sendTg_(chatId, report, {
    inline_keyboard: [[
      { text: '📤 ارسال گزارش برای همه', callback_data: 'stl:bcast' },
      { text: '✅ واریز کردم', callback_data: 'pay:start' }
    ]]
  });
}

function sendPaymentsMenu_(chatId, editMsgId) {
  const ledger = getLedger_(chatId);
  const pending = getProp_('pending_pays', {});
  const lines = ['💸 *وضعیت پرداختی‌ها*\n'];
  const rows = [];

  if (ledger.settlements.length > 0) {
    lines.push('*✅ پرداخت‌های تاییدشده:*');
    ledger.settlements.forEach(function (s, i) {
      lines.push((i + 1) + '. ' + s.from + ' ⬅️ ' + s.to + ': `' + fmtNum_(s.amount) + '` ت (' + s.date + ')');
      rows.push([{ text: '❌ حذف پرداخت ' + (i + 1), callback_data: 'pay:del:' + s.id }]);
    });
  } else {
    lines.push('هنوز پرداختی تایید نشده است.');
  }

  const pKeys = Object.keys(pending).filter(function (k) { return pending[k].chatId === chatId; });
  if (pKeys.length > 0) {
    lines.push('\n*⏳ در انتظار تایید مادرخرج:*');
    pKeys.forEach(function (k) {
      const p = pending[k];
      lines.push('• ' + p.from + ' ⬅️ ' + p.to + ': `' + fmtNum_(p.amount) + '` ت');
    });
  }

  rows.push([{ text: '✅ ثبت واریز جدید', callback_data: 'pay:start' }]);
  const txt = lines.join('\n');
  if (editMsgId) editTg_(chatId, editMsgId, txt, { inline_keyboard: rows });
  else sendTg_(chatId, txt, { inline_keyboard: rows });
}

function startNewExpense_(chatId) {
  const ledger = getLedger_(chatId);
  if (ledger.members.length === 0) {
    sendTg_(chatId, '⚠️ هنوز نفری در دنگ ثبت نشده است.');
    return;
  }
  const rows = ledger.members.map(function (m, i) { return [{ text: '👤 ' + m, callback_data: 'exp:p:' + i }]; });
  rows.push([{ text: '👥 پرداخت دو نفره (ترکیبی)', callback_data: 'exp:sp1' }]);
  sendTg_(chatId, '💳 چه کسی هزینه را پرداخت کرده است؟', { inline_keyboard: rows });
}

function sendParticipantsPicker_(chatId, sess, editMsgId) {
  const ledger = getLedger_(chatId);
  const rows = ledger.members.map(function (m, i) {
    return [{ text: (sess.parts[i] ? '✅ ' : '⬜️ ') + m, callback_data: 'exp:t:' + i }];
  });
  rows.push([{ text: '✅ ثبت نهایی (' + fmtNum_(sess.amount) + ' تومان)', callback_data: 'exp:save' }]);
  const txt = '👥 شریک‌های خرج «' + sess.desc + '» را انتخاب کنید:';
  if (editMsgId) editTg_(chatId, editMsgId, txt, { inline_keyboard: rows });
  else sendTg_(chatId, txt, { inline_keyboard: rows });
}

function tryQuickExpense_(chatId, userId, text, isGroup) {
  const ledger = getLedger_(chatId);
  if (ledger.members.length === 0) return false;
  const sorted = ledger.members.slice().sort(function (a, b) { return b.length - a.length; });
  for (let i = 0; i < sorted.length; i++) {
    const name = sorted[i];
    if (text.indexOf(name + ' ') === 0) {
      const parsed = parseAmount_(text.slice(name.length).trim());
      if (!parsed || parsed.amount <= 0) return false;
      const exp = { id: 'e_' + Date.now().toString(36), payers: [{ name: name, amount: parsed.amount }], amount: parsed.amount, desc: parsed.desc, parts: ledger.members.slice(), date: jalaliNow_() };
      ledger.expenses.push(exp);
      saveLedger_(chatId, ledger, chatId);
      sendTg_(chatId, '✅ ثبت شد: *' + name + '* مبلغ *' + fmtNum_(exp.amount) + ' تومان* بابت «' + exp.desc + '» (' + exp.date + ')', isGroup ? null : getMainKeyboard_(userId));
      broadcastNotice_(chatId, userId, '➕ خرج جدید: *' + name + '* مبلغ ' + fmtNum_(exp.amount) + ' تومان («' + exp.desc + '»)');
      return true;
    }
  }
  return false;
}

function sendExpensesList_(chatId, editMsgId) {
  const ledger = getLedger_(chatId);
  if (ledger.expenses.length === 0) {
    const empty = '📭 هیچ خرجی ثبت نشده است.';
    if (editMsgId) editTg_(chatId, editMsgId, empty, null);
    else sendTg_(chatId, empty);
    return;
  }
  const lines = [], rows = [];
  ledger.expenses.slice(-15).forEach(function (e, i) {
    const payerStr = e.payers.map(function (p) { return p.name + ' (' + fmtNum_(p.amount) + ')'; }).join(' + ');
    lines.push((i + 1) + '. *' + e.desc + '* — ' + fmtNum_(e.amount) + ' ت\n   💳 ' + payerStr + ' | 👥 ' + e.parts.length + ' نفر | 🕒 ' + e.date);
    rows.push([
      { text: '✏️ ویرایش ' + (i + 1), callback_data: 'ex:ed:' + e.id },
      { text: '❌ حذف ' + (i + 1), callback_data: 'ex:rm:' + e.id }
    ]);
  });
  const body = '📋 *لیست خرج‌ها (' + ledger.expenses.length + '):*\n\n' + lines.join('\n\n');
  if (editMsgId) editTg_(chatId, editMsgId, body, { inline_keyboard: rows });
  else sendTg_(chatId, body, { inline_keyboard: rows });
}

function sendCardsMenu_(chatId, editMsgId) {
  const ledger = getLedger_(chatId);
  const lines = ledger.members.map(function (m) { return '👤 *' + m + '*: `' + (ledger.cards[m] || 'ثبت نشده') + '`'; });
  const rows = ledger.members.map(function (m, i) { return [{ text: '💳 ثبت/ویرایش کارت ' + m, callback_data: 'crd:' + i }]; });
  const txt = '💳 *شماره کارت‌های بانکی:*\n\n' + (lines.join('\n') || 'نفری ثبت نشده.');
  if (editMsgId) editTg_(chatId, editMsgId, txt, { inline_keyboard: rows });
  else sendTg_(chatId, txt, { inline_keyboard: rows });
}

// ==========================================
// پنل مدیریت و پردازش دکمه‌های شیشه‌ای (Callback)
// ==========================================
function sendAdminPanel_(chatId, editMsgId) {
  const markup = {
    inline_keyboard: [
      [{ text: '🔗 ساخت لینک دعوت', callback_data: 'adm:inv' }],
      [{ text: '👥 مدیریت نفرات دنگ (مهمان/حذف)', callback_data: 'adm:mem' }],
      [{ text: '📋 لیست و مدیریت کاربران', callback_data: 'adm:usr' }]
    ]
  };
  if (editMsgId) editTg_(chatId, editMsgId, '👑 *پنل مدیریت دنگ*', markup);
  else sendTg_(chatId, '👑 *پنل مدیریت دنگ*', markup);
}

function handleCallback_(cq) {
  const chatId = String(cq.message.chat.id);
  const userId = String(cq.from.id);
  const msgId = cq.message.message_id;
  const p = String(cq.data || '').split(':');
  const ns = p[0];

  if (ns === 'adm') {
    if (Number(userId) !== Number(ADMIN_ID)) { answerCb_(cq.id, '⛔️ فقط مدیر'); return; }
    const auth = getProp_('auth_users', {});
    if (p[1] === 'inv') {
      setSess_(chatId, userId, { step: 'ADM_INV_NAME' });
      sendTg_(chatId, '👤 نام و نام خانوادگی مهمان را بفرستید:', getCancelKeyboard_());
    } else if (p[1] === 'addm') {
      setSess_(chatId, userId, { step: 'ADM_ADD_MEMBER' });
      sendTg_(chatId, '👤 نام نفر مهمان (بدون ربات) را بنویسید:', getCancelKeyboard_());
    } else if (p[1] === 'mem' || p[1] === 'delm') {
      const ledger = getLedger_(chatId);
      if (p[1] === 'delm') {
        ledger.members.splice(parseInt(p[2], 10), 1);
        saveLedger_(chatId, ledger, chatId);
      }
      const rows = ledger.members.map(function (m, i) { return [{ text: '❌ حذف ' + m, callback_data: 'adm:delm:' + i }]; });
      rows.push([{ text: '➕ افزودن مهمان', callback_data: 'adm:addm' }, { text: '🔙 بازگشت', callback_data: 'adm:back' }]);
      editTg_(chatId, msgId, '👥 مدیریت نفرات دنگ:', { inline_keyboard: rows });
    } else if (p[1] === 'usr') {
      const rows = Object.keys(auth).map(function (uid) {
        const u = auth[uid];
        return [
          { text: (u.status === 'approved' ? '✅ ' : '⏳ ') + u.name, callback_data: 'adm:app:' + uid },
          { text: '⛔️ مسدود', callback_data: 'adm:blk:' + uid },
          { text: '🗑 حذف', callback_data: 'adm:delu:' + uid }
        ];
      });
      rows.push([{ text: '🔙 بازگشت', callback_data: 'adm:back' }]);
      editTg_(chatId, msgId, '📋 مدیریت کاربران ربات:', { inline_keyboard: rows });
    } else if (p[1] === 'app' && auth[p[2]]) {
      auth[p[2]].status = 'approved';
      setProp_('auth_users', auth);
      const ledger = getLedger_(chatId);
      if (ledger.members.indexOf(auth[p[2]].name) === -1) {
        ledger.members.push(auth[p[2]].name);
        saveLedger_(chatId, ledger, chatId);
      }
      sendTg_(p[2], '✅ دسترسی شما توسط مدیر تایید شد!', getMainKeyboard_(p[2]));
      editTg_(chatId, msgId, '✅ کاربر ' + auth[p[2]].name + ' تایید شد.', null);
    } else if ((p[1] === 'rej' || p[1] === 'blk') && auth[p[2]]) {
      auth[p[2]].status = 'blocked';
      setProp_('auth_users', auth);
      editTg_(chatId, msgId, '⛔️ کاربر ' + auth[p[2]].name + ' مسدود شد.', null);
    } else if (p[1] === 'delu') {
      delete auth[p[2]];
      setProp_('auth_users', auth);
    } else if (p[1] === 'back') {
      sendAdminPanel_(chatId, msgId);
    }
    answerCb_(cq.id);
    return;
  }

  if (ns === 'exp') {
    const ledger = getLedger_(chatId);
    let sess = getSess_(chatId, userId) || {};
    if (p[1] === 'p') {
      sess = { step: 'EXP_AMT', payers: [{ name: ledger.members[parseInt(p[2], 10)] }], split: false };
      setSess_(chatId, userId, sess);
      sendTg_(chatId, '💵 مبلغ و توضیح را بنویسید (مثلاً: `600هزار شام`):', getCancelKeyboard_());
    } else if (p[1] === 'sp1') {
      const rows = ledger.members.map(function (m, i) { return [{ text: '1️⃣ ' + m, callback_data: 'exp:sp2:' + i }]; });
      editTg_(chatId, msgId, 'نفر اول پرداخت‌کننده را انتخاب کنید:', { inline_keyboard: rows });
    } else if (p[1] === 'sp2') {
      const idx1 = parseInt(p[2], 10);
      const rows = ledger.members.map(function (m, i) { return i === idx1 ? null : [{ text: '2️⃣ ' + m, callback_data: 'exp:spgo:' + idx1 + ':' + i }]; }).filter(Boolean);
      editTg_(chatId, msgId, 'نفر دوم پرداخت‌کننده را انتخاب کنید:', { inline_keyboard: rows });
    } else if (p[1] === 'spgo') {
      const m1 = ledger.members[parseInt(p[2], 10)], m2 = ledger.members[parseInt(p[3], 10)];
      sess = { step: 'EXP_SPLIT_AMT', payers: [{ name: m1 }, { name: m2 }], split: true };
      setSess_(chatId, userId, sess);
      sendTg_(chatId, '💵 مبلغ *' + m1 + '*، مبلغ *' + m2 + '* و توضیح را بنویسید (مثلاً: `400هزار 200هزار شام`):', getCancelKeyboard_());
    } else if (p[1] === 't') {
      sess.parts[parseInt(p[2], 10)] = !sess.parts[parseInt(p[2], 10)];
      setSess_(chatId, userId, sess);
      sendParticipantsPicker_(chatId, sess, msgId);
    } else if (p[1] === 'save') {
      const selected = ledger.members.filter(function (m, i) { return sess.parts[i]; });
      if (selected.length === 0) { answerCb_(cq.id, 'حداقل ۱ شریک انتخاب کنید'); return; }
      const payers = sess.split
        ? [{ name: sess.payers[0].name, amount: sess.amount1 }, { name: sess.payers[1].name, amount: sess.amount2 }]
        : [{ name: sess.payers[0].name, amount: sess.amount }];
      const exp = { id: 'e_' + Date.now().toString(36), payers: payers, amount: sess.amount, desc: sess.desc, parts: selected, date: jalaliNow_() };
      ledger.expenses.push(exp);
      saveLedger_(chatId, ledger, chatId);
      setSess_(chatId, userId, null);
      editTg_(chatId, msgId, '✅ خرج «' + exp.desc + '» (' + fmtNum_(exp.amount) + ' ت) ثبت شد.', null);
      sendTg_(chatId, 'منوی اصلی:', getMainKeyboard_(userId));
      broadcastNotice_(chatId, userId, '➕ خرج جدید ثبت شد: «' + exp.desc + '» به مبلغ ' + fmtNum_(exp.amount) + ' تومان');
    }
    answerCb_(cq.id);
    return;
  }

  if (ns === 'ex') {
    const ledger = getLedger_(chatId);
    if (p[1] === 'rm') {
      const removed = ledger.expenses.find(function (x) { return x.id === p[2]; });
      ledger.expenses = ledger.expenses.filter(function (x) { return x.id !== p[2]; });
      saveLedger_(chatId, ledger, chatId);
      answerCb_(cq.id, 'حذف شد');
      sendExpensesList_(chatId, msgId);
      if (removed) broadcastNotice_(chatId, userId, '❌ خرج «' + removed.desc + '» حذف شد.');
      return;
    }
    if (p[1] === 'ed') {
      setSess_(chatId, userId, { step: 'EDIT_EXP', expId: p[2] });
      sendTg_(chatId, '✏️ مبلغ و توضیح جدید را بفرستید (مثلاً: `500هزار ناهار`):', getCancelKeyboard_());
    }
    answerCb_(cq.id);
    return;
  }

  if (ns === 'crd') {
    const member = getLedger_(chatId).members[parseInt(p[1], 10)];
    setSess_(chatId, userId, { step: 'SET_CARD', member: member });
    sendTg_(chatId, '💳 شماره کارت ۱۶ رقمی *' + member + '* را بفرستید:', getCancelKeyboard_());
    answerCb_(cq.id);
    return;
  }

  if (ns === 'stl' && p[1] === 'bcast') {
    const report = buildSettlementText_(getLedger_(chatId));
    if (report) broadcastNotice_(chatId, userId, report);
    answerCb_(cq.id, 'برای همه ارسال شد ✅');
    return;
  }

  if (ns === 'pay') {
    const ledger = getLedger_(chatId);
    const pending = getProp_('pending_pays', {});
    if (p[1] === 'start') {
      const myName = getMemberNameForUser(userId);
      const res = calcSettlement(ledger);
      const myDebts = res.transfers.filter(function (t) { return !myName || t.from === myName; });
      if (myDebts.length === 0) {
        sendTg_(chatId, '✅ شما بدهی فعالی برای تسویه ندارید!');
        answerCb_(cq.id);
        return;
      }
      const rows = myDebts.map(function (t, i) {
        return [{ text: '💸 به ' + t.to + ' (' + fmtNum_(t.amount) + ' ت)', callback_data: 'pay:req:' + ledger.members.indexOf(t.from) + ':' + ledger.members.indexOf(t.to) + ':' + t.amount }];
      });
      sendTg_(chatId, 'به کدام مادرخرج واریز کرده‌اید؟', { inline_keyboard: rows });
    } else if (p[1] === 'req') {
      const fromName = ledger.members[parseInt(p[2], 10)];
      const toName = ledger.members[parseInt(p[3], 10)];
      const amt = parseInt(p[4], 10);
      const payId = 'p_' + Date.now().toString(36);
      pending[payId] = { id: payId, chatId: chatId, from: fromName, to: toName, amount: amt, fromUid: userId, date: jalaliNow_() };
      setProp_('pending_pays', pending);

      const targetUid = findUserIdByMemberName(toName) || String(ADMIN_ID);
      sendTg_(targetUid, '💸 *درخواست تایید واریز*\n\n👤 *' + fromName + '* اعلام کرد مبلغ *' + fmtNum_(amt) + ' تومان* به حساب شما (' + toName + ') واریز کرده است.\nآیا دریافت شد؟', {
        inline_keyboard: [[
          { text: '✅ بله، دریافت شد', callback_data: 'pay:ok:' + payId },
          { text: '❌ خیر، دریافت نشده', callback_data: 'pay:no:' + payId }
        ]]
      });

      setSess_(chatId, userId, { step: 'WAIT_RECEIPT', toName: toName });
      editTg_(chatId, msgId, '⏳ درخواست تایید برای *' + toName + '* ارسال شد.\nدر صورت تمایل، الان **عکس رسید** را بفرستید (یا «❌ انصراف» بزنید).', null);
    } else if (p[1] === 'ok' && pending[p[2]]) {
      const req = pending[p[2]];
      const targetLedger = getLedger_(req.chatId);
      targetLedger.settlements.push({ id: req.id, from: req.from, to: req.to, amount: req.amount, date: req.date });
      saveLedger_(req.chatId, targetLedger, req.chatId);
      delete pending[p[2]];
      setProp_('pending_pays', pending);

      editTg_(chatId, msgId, '✅ واریز *' + req.from + '* (' + fmtNum_(req.amount) + ' ت) تایید و در حساب ثبت شد.', null);
      sendTg_(req.fromUid, '✅ پرداختی شما به *' + req.to + '* تایید شد و بدهی‌تان تسویه گردید!', getMainKeyboard_(req.fromUid));
      broadcastNotice_(req.chatId, userId, '✅ واریز *' + req.from + '* به *' + req.to + '* (' + fmtNum_(req.amount) + ' تومان) تایید و تسویه شد.');
    } else if (p[1] === 'no' && pending[p[2]]) {
      const req = pending[p[2]];
      delete pending[p[2]];
      setProp_('pending_pays', pending);
      editTg_(chatId, msgId, '❌ عدم دریافت واریز *' + req.from + '* ثبت شد.', null);
      sendTg_(req.fromUid, '❌ *' + req.to + '* اعلام کرد واریز شما هنوز دریافت نشده است.');
    } else if (p[1] === 'del') {
      ledger.settlements = ledger.settlements.filter(function (s) { return s.id !== p[2]; });
      saveLedger_(chatId, ledger, chatId);
      sendPaymentsMenu_(chatId, msgId);
    }
    answerCb_(cq.id);
    return;
  }

  if (ns === 'rst') {
    if (p[1] === 'ok') {
      const ledger = getLedger_(chatId);
      if (BACKUP_CHANNEL_ID && ledger.expenses.length > 0) {
        const blob = Utilities.newBlob(JSON.stringify(ledger, null, 2), 'application/json', 'dong-archive-' + Date.now() + '.json');
        UrlFetchApp.fetch('https://api.telegram.org/bot' + BOT_TOKEN + '/sendDocument', {
          method: 'post', payload: { chat_id: String(BACKUP_CHANNEL_ID), caption: '🗄 آرشیو قبل از صفر کردن حساب', document: blob }, muteHttpExceptions: true
        });
      }
      ledger.expenses = [];
      ledger.settlements = [];
      saveLedger_(chatId, ledger, chatId);
      const pending = getProp_('pending_pays', {});
      Object.keys(pending).forEach(function (k) { if (pending[k].chatId === chatId) delete pending[k]; });
      setProp_('pending_pays', pending);

      editTg_(chatId, msgId, '🗑 حساب صفر شد و آماده دوره جدید است.', null);
      broadcastNotice_(chatId, userId, '🗑 حساب دنگ توسط یکی از اعضا صفر شد.');
    } else {
      editTg_(chatId, msgId, '❌ صفر کردن حساب لغو شد.', null);
    }
    answerCb_(cq.id);
  }
}

// ==========================================
// ارسال پیام، برودکست و تنظیم وب‌هوک
// ==========================================
function broadcastNotice_(chatId, actorId, text) {
  if (!SHARED_LEDGER || Number(chatId) < 0) return;
  const auth = getProp_('auth_users', {});
  Object.keys(auth).forEach(function (uid) {
    if (uid !== String(actorId) && auth[uid].status === 'approved') sendTg_(uid, text);
  });
}

function broadcastPhoto_(actorId, fileId, caption, skipUid) {
  if (!SHARED_LEDGER) return;
  const auth = getProp_('auth_users', {});
  Object.keys(auth).forEach(function (uid) {
    if (uid !== String(actorId) && uid !== String(skipUid) && auth[uid].status === 'approved') sendPhotoTg_(uid, fileId, caption);
  });
}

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

function sendPhotoTg_(chatId, fileId, caption) {
  callTg_('sendPhoto', { chat_id: String(chatId), photo: fileId, caption: caption, parse_mode: 'Markdown' });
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
      allowed_updates: ['message', 'callback_query']
    });
    console.log('نتیجه setWebhook: ' + res.getContentText());
  } catch (err) {
    console.log('خطا در setWebhook: ' + err.message);
  }
}
