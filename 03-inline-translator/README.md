# 🌐 پروژه ۳: ربات مترجم اینلاین تلگرام (Inline Mode)

- **نسخه:** `v1.0.0`
- **تاریخ انتشار:** `۱۴۰۵/۰۹/۱۵` (`2026-12-06`)
- **بستر اجرا:** Google Apps Script (V8) + Telegram Bot API (`Inline Mode`) + Google `LanguageApp`

![معماری ربات مترجم اینلاین](./ep03-infographic.png)

## ✨ امکانات کلیدی
- ترجمه لحظه‌ای داخل **هر چت، گروه یا کانال** فقط با تایپ `@BotUsername` (بدون نیاز به خروج از گفتگو یا ادمین بودن ربات)
- استفاده از موتور داخلی رایگان **`LanguageApp.translate`** در Google Apps Script — **بدون نیاز به هیچ کلید API خارجی**
- تشخیص هوشمند زبان: ترجمه خودکار متن فارسی به ۴ زبان (انگلیسی، عربی، آلمانی، فرانسوی) و متن خارجی به فارسی
- جلوگیری از پردازش تکراری آپدیت‌ها با `CacheService`

![مفهوم دستور setinline در BotFather](./ep03-setinline-infographic.png)

## 🚀 راهنمای راه‌اندازی سریع
1. در [BotFather](https://t.me/BotFather) یک ربات بسازید و `BOT_TOKEN` را بردارید.
2. **گام اجباری:** در `@BotFather` دستور **`/setinline`** را بزنید، ربات را انتخاب کنید و یک متن راهنما (مثل `متن خود را بنویسید...`) بدهید.
3. فایل `Code.gs` را در [Google Apps Script](https://script.google.com) کپی کرده و `BOT_TOKEN` را در بالای فایل بگذارید.
4. از بخش **Deploy ← New deployment ← Web app** (`Execute as: Me` و `Who has access: Anyone`) خروجی بگیرید.
5. لینک `/exec` را در متغیر `WEB_APP_URL` قرار داده، ذخیره کنید و تابع `setWebhook()` را یک بار `Run` بزنید.
