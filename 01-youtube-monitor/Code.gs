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

const DEFAULT_TEMPLATE = '🎥 ویدیوی جدید در {channel}!\n\n📌 {title}\n🕒 مدت: {duration}\n🔗 {url}';
const MAX_SEEN_VIDEOS = 250;

// ==========================================
// کیبوردهای تلگرام
// ==========================================
function getMainKeyboard_() {
  return {
    keyboard: [
      ['افزودن ➕', 'حذف 🗑️', 'لیست 📋'],
      ['📚 افزودن پلی‌لیست', '🗑️ حذف پلی‌لیست', '📚 پلی‌لیست‌ها'],
      ['داشبورد 📊', 'تنظیمات ⚙️', 'اعلان‌ها 🔔'],
      ['عیب‌یابی 🛠️', 'تست 🧪', '🧹 پاکسازی خطاها']
    ],
    resize_keyboard: true
  };
}

function getSettingsKeyboard_() {
  return {
    keyboard: [
      ['⏱️ زمان بررسی', '⏳ حداقل مدت'],
      ['🎯 مقصد ارسال', '📝 قالب اعلان'],
      ['📤 خروجی JSON', '📥 ایمپورت JSON'],
      ['🔙 بازگشت']
    ],
    resize_keyboard: true
  };
}

// ==========================================
// مدیریت داده‌ها در PropertiesService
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
    destination: 'owner', // owner | channel | both
    targetChannelId: '',
    notificationsEnabled: true,
    template: DEFAULT_TEMPLATE
  });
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
    if (!msg || !msg.from) {
      return HtmlService.createHtmlOutput('OK');
    }

    const userId = String(msg.from.id);
    const chatId = String(msg.chat.id);

    // محدودیت دسترسی فقط برای مالک ربات
    if (userId !== String(OWNER_ID)) {
      return HtmlService.createHtmlOutput('OK');
    }

    // دریافت مستقیم فایل JSON برای ایمپورت
    if (msg.document) {
      handleJsonDocument_(chatId, msg.document);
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
// مسیریابی پیام‌ها و وضعیت گفتگو
// ==========================================
function routeMessage_(chatId, text) {
  if (text === '/start' || text === '🔙 بازگشت') {
    setStore_('chatState', null);
    sendTelegram_(chatId, 'سلام! 🤖 ربات مدیریت ویدیوهای یوتیوب آماده است. از دکمه‌های زیر برای مدیریت کانال‌ها و پلی‌لیست‌ها استفاده کنید:', getMainKeyboard_());
    return;
  }

  if (text === '/export' || text === '📤 خروجی JSON') {
    exportJsonBackup_(chatId);
    return;
  }

  // بررسی وضعیت انتظار برای ورودی کاربر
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

    case 'حذف 🗑️':
      setStore_('chatState', { action: 'DEL_CHANNEL' });
      sendTelegram_(chatId, 'شماره ردیف یا شناسه `UC...` کانال مورد نظر برای حذف را بفرستید:');
      break;

    case 'لیست 📋':
      listSources_(chatId, 'channels');
      break;

    case '📚 افزودن پلی‌لیست':
      setStore_('chatState', { action: 'ADD_PLAYLIST' });
      sendTelegram_(chatId, 'لینک پلی‌لیست یا شناسه `PL...` را ارسال کنید:');
      break;

    case '🗑️ حذف پلی‌لیست':
      setStore_('chatState', { action: 'DEL_PLAYLIST' });
      sendTelegram_(chatId, 'شماره ردیف یا شناسه `PL...` پلی‌لیست مورد نظر برای حذف را بفرستید:');
      break;

    case '📚 پلی‌لیست‌ها':
      listSources_(chatId, 'playlists');
      break;

    case 'داشبورد 📊':
      sendDashboard_(chatId);
      break;

    case 'تنظیمات ⚙️':
      sendTelegram_(chatId, '⚙️ منوی تنظیمات:', getSettingsKeyboard_());
      break;

    case 'اعلان‌ها 🔔':
      toggleNotifications_(chatId);
      break;

    case 'عیب‌یابی 🛠️':
      sendDiagnostics_(chatId);
      break;

    case 'تست 🧪':
      runTestDispatch_(chatId);
      break;

    case '🧹 پاکسازی خطاها':
      setStore_('lastErrors', []);
      sendTelegram_(chatId, '🧹 لیست خطاهای ثبت‌شده با موفقیت پاک شد.', getMainKeyboard_());
      break;

    case '⏱️ زمان بررسی':
      setStore_('chatState', { action: 'SET_INTERVAL' });
      sendTelegram_(chatId, 'بازه بررسی به دقیقه را وارد کنید (اعداد مجاز: 1، 5، 10، 15 یا 30):');
      break;

    case '⏳ حداقل مدت':
      setStore_('chatState', { action: 'SET_MIN_DURATION' });
      sendTelegram_(chatId, 'حداقل مدت زمان ویدیو را به ثانیه وارد کنید (مثلاً 60 برای حذف شورتس، یا 0 برای همه):');
      break;

    case '🎯 مقصد ارسال':
      setStore_('chatState', { action: 'SET_DESTINATION' });
      sendTelegram_(chatId, 'مقصد را انتخاب کنید:\n1️⃣ `owner` (فقط مدیر)\n2️⃣ `@channel` یا `-100...` (ارسال به کانال)\n3️⃣ `both:@channel` (هر دو)');
      break;

    case '📝 قالب اعلان':
      setStore_('chatState', { action: 'SET_TEMPLATE' });
      sendTelegram_(chatId, 'متن قالب جدید را بفرستید.\nمتغیرها: `{channel}` `{title}` `{duration}` `{url}`');
      break;

    case '📥 ایمپورت JSON':
      sendTelegram_(chatId, 'فایل پشتیبان `.json` خود را مستقیماً در همین چت ارسال کنید.');
      break;

    default:
      sendTelegram_(chatId, 'دستور نامعتبر است. از دکمه‌های منو استفاده کنید.', getMainKeyboard_());
  }
}

function isMenuButton_(text) {
  const buttons = [
    'افزودن ➕', 'حذف 🗑️', 'لیست 📋', '📚 افزودن پلی‌لیست', '🗑️ حذف پلی‌لیست',
    '📚 پلی‌لیست‌ها', 'داشبورد 📊', 'تنظیمات ⚙️', 'اعلان‌ها 🔔', 'عیب‌یابی 🛠️',
    'تست 🧪', '🧹 پاکسازی خطاها', '⏱️ زمان بررسی', '⏳ حداقل مدت',
    '🎯 مقصد ارسال', '📝 قالب اعلان', '📤 خروجی JSON', '📥 ایمپورت JSON', '🔙 بازگشت'
  ];
  return buttons.indexOf(text) !== -1;
}

// ==========================================
// پردازش ورودی‌های مرحله‌ای کاربر
// ==========================================
function handleChatState_(chatId, state, text) {
  setStore_('chatState', null);

  if (state.action === 'ADD_CHANNEL') {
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
  } else if (state.action === 'DEL_CHANNEL') {
    deleteSource_(chatId, 'channels', text, 'کانال');
  } else if (state.action === 'ADD_PLAYLIST') {
    const pl = resolvePlaylist_(text);
    if (!pl) {
      sendTelegram_(chatId, '❌ پلی‌لیست پیدا نشد. لینک یا شناسه `PL...` معتبر بفرستید.');
      return;
    }
    const playlists = getStore_('playlists', []);
    if (playlists.some(function (p) { return p.id === pl.id; })) {
      sendTelegram_(chatId, '⚠️ پلی‌لیست «' + pl.title + '» از قبل ثبت شده است.');
      return;
    }
    playlists.push(pl);
    setStore_('playlists', playlists);
    sendTelegram_(chatId, '✅ پلی‌لیست «' + pl.title + '» (`' + pl.id + '`) اضافه شد.', getMainKeyboard_());
  } else if (state.action === 'DEL_PLAYLIST') {
    deleteSource_(chatId, 'playlists', text, 'پلی‌لیست');
  } else if (state.action === 'SET_INTERVAL') {
    const mins = parseInt(text, 10);
    if ([1, 5, 10, 15, 30].indexOf(mins) === -1) {
      sendTelegram_(chatId, '❌ عدد نامعتبر است. فقط 1، 5، 10، 15 یا 30 مجاز است.', getSettingsKeyboard_());
      return;
    }
    const s = getSettings_();
    s.intervalMinutes = mins;
    setStore_('settings', s);
    createScanTrigger_(mins);
    sendTelegram_(chatId, '✅ زمان بررسی روی هر ' + mins + ' دقیقه تنظیم شد.', getSettingsKeyboard_());
  } else if (state.action === 'SET_MIN_DURATION') {
    const sec = parseInt(text, 10);
    if (isNaN(sec) || sec < 0) {
      sendTelegram_(chatId, '❌ یک عدد صحیح غیرمنفی وارد کنید.', getSettingsKeyboard_());
      return;
    }
    const s = getSettings_();
    s.minDurationSec = sec;
    setStore_('settings', s);
    sendTelegram_(chatId, '✅ حداقل مدت ویدیو روی ' + sec + ' ثانیه تنظیم شد.', getSettingsKeyboard_());
  } else if (state.action === 'SET_DESTINATION') {
    const s = getSettings_();
    if (text.toLowerCase() === 'owner') {
      s.destination = 'owner';
      s.targetChannelId = '';
    } else if (text.toLowerCase().indexOf('both:') === 0) {
      s.destination = 'both';
      s.targetChannelId = text.slice(5).trim();
    } else {
      s.destination = 'channel';
      s.targetChannelId = text.trim();
    }
    setStore_('settings', s);
    sendTelegram_(chatId, '✅ مقصد ارسال ذخیره شد: ' + s.destination + (s.targetChannelId ? ' (' + s.targetChannelId + ')' : ''), getSettingsKeyboard_());
  } else if (state.action === 'SET_TEMPLATE') {
    const s = getSettings_();
    s.template = text;
    setStore_('settings', s);
    sendTelegram_(chatId, '✅ قالب اعلان بروزرسانی شد.', getSettingsKeyboard_());
  }
}

// ==========================================
// معماری چرخش چند کلید یوتیوب (Multi-Key Rotation)
// ==========================================
function fetchYouTubeWithRotation_(urlWithoutKey) {
  if (!YOUTUBE_API_KEYS || YOUTUBE_API_KEYS.length === 0) {
    throw new Error('هیچ کلید یوتیوبی تعریف نشده است.');
  }

  const props = PropertiesService.getScriptProperties();
  const today = Utilities.formatDate(new Date(), 'Asia/Tehran', 'yyyy-MM-dd');
  let usage = getStore_('dailyUsage', { date: today, count: 0 });
  if (usage.date !== today) {
    usage = { date: today, count: 0 };
  }

  let activeIndex = parseInt(props.getProperty('activeKeyIndex') || '0', 10);
  if (activeIndex >= YOUTUBE_API_KEYS.length) activeIndex = 0;

  const sep = urlWithoutKey.indexOf('?') === -1 ? '?' : '&';

  for (let attempt = 0; attempt < YOUTUBE_API_KEYS.length; attempt++) {
    const idx = (activeIndex + attempt) % YOUTUBE_API_KEYS.length;
    const apiKey = YOUTUBE_API_KEYS[idx];
    const fullUrl = urlWithoutKey + sep + 'key=' + encodeURIComponent(apiKey);

    try {
      const res = UrlFetchApp.fetch(fullUrl, { muteHttpExceptions: true });
      const code = res.getResponseCode();
      usage.count += 1;
      setStore_('dailyUsage', usage);

      if (code === 200) {
        if (idx !== activeIndex) {
          props.setProperty('activeKeyIndex', String(idx));
        }
        return JSON.parse(res.getContentText());
      }

      // سوئیچ خودکار روی خطاهای سهمیه یا کلید نامعتبر
      if (code === 400 || code === 403 || code === 429) {
        const nextIdx = (idx + 1) % YOUTUBE_API_KEYS.length;
        props.setProperty('activeKeyIndex', String(nextIdx));
        console.log('کلید شماره ' + (idx + 1) + ' با کد ' + code + ' خطا داد. سوئیچ به کلید ' + (nextIdx + 1));
        continue;
      }

      throw new Error('HTTP ' + code + ': ' + res.getContentText().slice(0, 150));
    } catch (err) {
      logError_('YouTubeAPI', err.message);
    }
  }

  throw new Error('تمام کلیدهای یوتیوب با خطا یا اتمام سهمیه مواجه شدند.');
}

// ==========================================
// استخراج شناسه کانال و پلی‌لیست
// ==========================================
function resolveChannel_(input) {
  try {
    const clean = input.trim();
    const ucMatch = clean.match(/(UC[a-zA-Z0-9_-]{22})/);
    if (ucMatch) {
      const data = fetchYouTubeWithRotation_('https://www.googleapis.com/youtube/v3/channels?part=snippet&id=' + ucMatch[1]);
      if (data.items && data.items.length > 0) {
        return { id: data.items[0].id, title: data.items[0].snippet.title };
      }
    }

    const handleMatch = clean.match(/@([a-zA-Z0-9._-]+)/);
    if (handleMatch) {
      const data = fetchYouTubeWithRotation_('https://www.googleapis.com/youtube/v3/channels?part=snippet&forHandle=' + encodeURIComponent(handleMatch[1]));
      if (data.items && data.items.length > 0) {
        return { id: data.items[0].id, title: data.items[0].snippet.title };
      }
    }

    const q = clean.replace(/https?:\/\/(www\.)?youtube\.com\/(c\/|user\/)?/i, '');
    const search = fetchYouTubeWithRotation_('https://www.googleapis.com/youtube/v3/search?part=snippet&type=channel&maxResults=1&q=' + encodeURIComponent(q));
    if (search.items && search.items.length > 0) {
      return { id: search.items[0].snippet.channelId, title: search.items[0].snippet.title };
    }
  } catch (err) {
    logError_('resolveChannel', err.message);
  }
  return null;
}

function resolvePlaylist_(input) {
  try {
    const match = input.match(/[?&]list=([a-zA-Z0-9_-]+)/) || input.match(/(PL[a-zA-Z0-9_-]+|UU[a-zA-Z0-9_-]+)/);
    if (!match) return null;
    const plId = match[1];
    const data = fetchYouTubeWithRotation_('https://www.googleapis.com/youtube/v3/playlists?part=snippet&id=' + encodeURIComponent(plId));
    if (data.items && data.items.length > 0) {
      return { id: data.items[0].id, title: data.items[0].snippet.title };
    }
  } catch (err) {
    logError_('resolvePlaylist', err.message);
  }
  return null;
}

// ==========================================
// اسکن هوشمند منابع یوتیوب (تریگر ۱۵ دقیقه‌ای)
// ==========================================
function scanYouTubeSources() {
  try {
    const settings = getSettings_();
    if (!settings.notificationsEnabled) {
      console.log('اعلان‌ها غیرفعال هستند.');
      return;
    }

    const channels = getStore_('channels', []);
    const playlists = getStore_('playlists', []);
    const baselines = getStore_('sourceBaselines', {});
    let seen = getStore_('seenVideoIds', []);
    const seenSet = {};
    seen.forEach(function (id) { seenSet[id] = true; });

    const targets = [];
    channels.forEach(function (c) {
      targets.push({ playlistId: c.id.replace(/^UC/, 'UU'), label: c.title });
    });
    playlists.forEach(function (p) {
      targets.push({ playlistId: p.id, label: p.title });
    });

    const newVideos = [];
    targets.forEach(function (t) {
      try {
        const res = fetchYouTubeWithRotation_('https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&maxResults=5&playlistId=' + encodeURIComponent(t.playlistId));
        if (!res.items || res.items.length === 0) return;

        const latestVid = res.items[0].contentDetails && res.items[0].contentDetails.videoId;
        if (!latestVid) return;

        // اولین اسکن: فقط ثبت خط مبنا بدون ارسال پیام
        if (!baselines[t.playlistId]) {
          baselines[t.playlistId] = latestVid;
          res.items.forEach(function (item) {
            const vid = item.contentDetails && item.contentDetails.videoId;
            if (vid && !seenSet[vid]) {
              seenSet[vid] = true;
              seen.unshift(vid);
            }
          });
          return;
        }

        if (baselines[t.playlistId] === latestVid) return;

        for (let i = 0; i < res.items.length; i++) {
          const item = res.items[i];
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

    if (newVideos.length === 0) {
      setStore_('sourceBaselines', baselines);
      setStore_('seenVideoIds', seen.slice(0, MAX_SEEN_VIDEOS));
      console.log('ویدیوی جدیدی یافت نشد.');
      return;
    }

    const ids = newVideos.map(function (v) { return v.videoId; });
    const detailsMap = fetchVideoDetailsMap_(ids);

    newVideos.reverse().forEach(function (v) {
      const info = detailsMap[v.videoId];
      if (!info || info.isUpcoming) return;
      if (settings.minDurationSec > 0 && info.seconds < settings.minDurationSec) return;

      dispatchVideoNotification_(v, info.durationText, settings);
    });

    // ذخیره خط مبنا پس از دریافت موفق جزئیات و ارسال اعلان‌ها
    setStore_('sourceBaselines', baselines);
    setStore_('seenVideoIds', seen.slice(0, MAX_SEEN_VIDEOS));
  } catch (err) {
    logError_('scanYouTubeSources', err.message);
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
  const caption = (settings.template || DEFAULT_TEMPLATE)
    .replace(/\{channel\}/g, video.channel)
    .replace(/\{title\}/g, video.title)
    .replace(/\{duration\}/g, durationText)
    .replace(/\{url\}/g, videoUrl);

  if (settings.destination === 'owner' || settings.destination === 'both') {
    sendTelegramPhoto_(OWNER_ID, thumbUrl, caption);
  }
  if ((settings.destination === 'channel' || settings.destination === 'both') && settings.targetChannelId) {
    sendTelegramPhoto_(settings.targetChannelId, thumbUrl, caption);
  }
}

// ==========================================
// ابزارهای مدیریتی، داشبورد، تست و بکاپ JSON
// ==========================================
function listSources_(chatId, key) {
  const items = getStore_(key, []);
  const label = key === 'channels' ? 'کانال‌ها' : 'پلی‌لیست‌ها';
  if (items.length === 0) {
    sendTelegram_(chatId, 'لیست ' + label + ' خالی است.');
    return;
  }

  let chunk = '📋 لیست ' + label + ' (' + items.length + '):\n\n';
  items.forEach(function (it, i) {
    const safeTitle = String(it.title).replace(/([_*`\[])/g, '\\$1');
    const line = (i + 1) + '. ' + safeTitle + '\n   🆔 `' + it.id + '`\n';
    if (chunk.length + line.length > 3800) {
      sendTelegram_(chatId, chunk);
      chunk = '';
    }
    chunk += line;
  });

  if (chunk) {
    sendTelegram_(chatId, chunk);
  }
}

function deleteSource_(chatId, key, input, label) {
  const items = getStore_(key, []);
  let idx = -1;
  if (/^\d+$/.test(input)) {
    idx = parseInt(input, 10) - 1;
  } else {
    idx = items.findIndex(function (it) { return it.id === input.trim(); });
  }
  if (idx < 0 || idx >= items.length) {
    sendTelegram_(chatId, '❌ ' + label + ' با این مشخصات پیدا نشد.', getMainKeyboard_());
    return;
  }
  const removed = items.splice(idx, 1)[0];
  setStore_(key, items);
  sendTelegram_(chatId, '🗑️ ' + label + ' «' + removed.title + '» حذف شد.', getMainKeyboard_());
}

function toggleNotifications_(chatId) {
  const s = getSettings_();
  s.notificationsEnabled = !s.notificationsEnabled;
  setStore_('settings', s);
  sendTelegram_(chatId, s.notificationsEnabled ? '🔔 اعلان‌ها فعال شدند.' : '🔕 اعلان‌ها موقتاً غیرفعال شدند.');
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
      sendTelegram_(chatId, '⚠️ ابتدا حداقل یک کانال یا پلی‌لیست اضافه کنید.');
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

function sendDashboard_(chatId) {
  const channels = getStore_('channels', []);
  const playlists = getStore_('playlists', []);
  const settings = getSettings_();
  const usage = getStore_('dailyUsage', { date: '-', count: 0 });
  const activeKey = parseInt(PropertiesService.getScriptProperties().getProperty('activeKeyIndex') || '0', 10) + 1;

  const text = [
    '📊 *داشبورد وضعیت ربات*',
    '📺 تعداد کانال‌ها: ' + channels.length,
    '📚 تعداد پلی‌لیست‌ها: ' + playlists.length,
    '🔔 وضعیت اعلان: ' + (settings.notificationsEnabled ? 'فعال ✅' : 'غیرفعال ❌'),
    '⏱️ بازه بررسی: هر ' + settings.intervalMinutes + ' دقیقه',
    '🔑 کلید API فعال: شماره ' + activeKey + ' از ' + YOUTUBE_API_KEYS.length,
    '📈 درخواست‌های امروز: ' + usage.count
  ].join('\n');
  sendTelegram_(chatId, text);
}

function sendDiagnostics_(chatId) {
  try {
    const whRes = UrlFetchApp.fetch('https://api.telegram.org/bot' + BOT_TOKEN + '/getWebhookInfo', { muteHttpExceptions: true });
    const wh = JSON.parse(whRes.getContentText());
    const whUrl = (wh.ok && wh.result && wh.result.url) ? wh.result.url : 'تنظیم نشده';
    const pending = (wh.ok && wh.result) ? wh.result.pending_update_count : '-';
    const activeKey = parseInt(PropertiesService.getScriptProperties().getProperty('activeKeyIndex') || '0', 10) + 1;
    const errors = getStore_('lastErrors', []);

    let msg = '🛠️ *گزارش عیب‌یابی*\n';
    msg += '🌐 وب‌هوک: `' + whUrl + '`\n';
    msg += '⏳ صف پیام‌ها: ' + pending + '\n';
    msg += '🔑 کلید فعال فعلی: #' + activeKey + '\n';
    msg += '❗ خطاهای اخیر: ' + errors.length + '\n';
    if (errors.length > 0) {
      msg += '\nآخرین خطا:\n`' + errors[0].time + ' | ' + errors[0].context + ': ' + errors[0].message + '`';
    }
    sendTelegram_(chatId, msg);
  } catch (err) {
    sendTelegram_(chatId, '❌ خطا در دریافت اطلاعات عیب‌یابی: ' + err.message);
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
      payload: {
        chat_id: String(chatId),
        caption: '📤 فایل پشتیبان کانال‌ها، پلی‌لیست‌ها و تنظیمات',
        document: blob
      },
      muteHttpExceptions: true
    });
  } catch (err) {
    logError_('exportJson', err.message);
    sendTelegram_(chatId, '❌ خطا در ساخت فایل خروجی: ' + err.message);
  }
}

function handleJsonDocument_(chatId, doc) {
  try {
    if (!doc.file_name || doc.file_name.toLowerCase().indexOf('.json') === -1) {
      sendTelegram_(chatId, '⚠️ لطفاً فقط فایل با پسوند `.json` ارسال کنید.');
      return;
    }

    const fileRes = UrlFetchApp.fetch('https://api.telegram.org/bot' + BOT_TOKEN + '/getFile?file_id=' + doc.file_id);
    const fileData = JSON.parse(fileRes.getContentText());
    if (!fileData.ok) throw new Error('دریافت مسیر فایل ناموفق بود.');

    const dlUrl = 'https://api.telegram.org/file/bot' + BOT_TOKEN + '/' + fileData.result.file_path;
    const rawJson = UrlFetchApp.fetch(dlUrl).getContentText();
    const parsed = JSON.parse(rawJson);

    let addedChannels = 0;
    let addedPlaylists = 0;

    if (Array.isArray(parsed.channels)) {
      const current = getStore_('channels', []);
      parsed.channels.forEach(function (ch) {
        if (ch && ch.id && !current.some(function (c) { return c.id === ch.id; })) {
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
      const merged = Object.assign({}, getSettings_(), parsed.settings);
      setStore_('settings', merged);
    }

    sendTelegram_(chatId, '📥 ایمپورت با موفقیت انجام شد!\n📺 کانال‌های جدید: ' + addedChannels + '\n📚 پلی‌لیست‌های جدید: ' + addedPlaylists, getMainKeyboard_());
  } catch (err) {
    logError_('importJson', err.message);
    sendTelegram_(chatId, '❌ خطا در خواندن فایل JSON: ' + err.message);
  }
}

// ==========================================
// توابع ارسال پیام تلگرام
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

  // ارسال مجدد بدون مارکداون در صورت بروز خطای پارس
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

function sendTelegramPhoto_(chatId, photoUrl, caption) {
  const res = UrlFetchApp.fetch('https://api.telegram.org/bot' + BOT_TOKEN + '/sendPhoto', {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({
      chat_id: String(chatId),
      photo: photoUrl,
      caption: String(caption || '').slice(0, 1024)
    }),
    muteHttpExceptions: true
  });

  // در صورت خطای ارسال عکس، متن اعلان به صورت پیام متنی ارسال شود
  if (res.getResponseCode() !== 200) {
    logError_('sendPhoto', res.getContentText().slice(0, 150));
    sendTelegram_(chatId, caption);
  }
}

// ==========================================
// تنظیم خودکار وب‌هوک و تریگر ۱۵ دقیقه‌ای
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
    console.log('نتیجه وب‌هوک: ' + res.getContentText());
    createScanTrigger_(getSettings_().intervalMinutes || 15);
    console.log('تریگر زمانی scanYouTubeSources با موفقیت ساخته شد.');
  } catch (err) {
    console.log('خطا در setWebhook: ' + err.message);
  }
}
