# 🎙️ پروژه ۲: ربات تلگرام خلاصه‌ساز ویس با هوش مصنوعی (Gemini)

- **نسخه:** `v1.0.0`
- **تاریخ انتشار:** `۱۴۰۵/۰۹/۱۳` (`2026-12-04`)
- **بستر اجرا:** Google Apps Script (V8) + Telegram Bot API + Google AI Studio (Gemini API)

![معماری ربات خلاصه‌ساز ویس](./ep02-infographic.png)

## ✨ امکانات کلیدی
- درک مستقیم فایل‌های صوتی تلگرام (`Voice` و `Audio` تا سقف ۱۵ مگابایت) بدون نیاز به سرویس واسط تبدیل صوت به متن
- تولید خروجی ساختاریافته به زبان فارسی شامل: **خلاصه نکات کلیدی**، **کارهای لازم (Action Items)** و **متن کامل ویراستاری‌شده**
- انتخاب خودکار مدل معتبر Gemini (`Flash` / `generateContent`) در صورت خطای `404/400` روی مدل پیش‌فرض
- جلوگیری از پردازش تکراری آپدیت‌های تلگرام با `CacheService` و ارسال تمیز متن‌های طولانی (`sendTelegramLong_`)
- ۱۰۰٪ رایگان و بدون نیاز به سرور یا کارت بانکی

## 🚀 راهنمای راه‌اندازی سریع
1. در [BotFather](https://t.me/BotFather) یک ربات بسازید و `BOT_TOKEN` را بردارید.
2. وارد [Google AI Studio](https://aistudio.google.com/apikey) شوید و یک کلید رایگان `GEMINI_API_KEY` بسازید.
3. فایل `Code.gs` را در [Google Apps Script](https://script.google.com) کپی کرده و ۳ متغیر بالای فایل را جایگذاری کنید.
4. از بخش **Deploy ← New deployment ← Web app** (`Execute as: Me` و `Who has access: Anyone`) خروجی بگیرید.
5. لینک `/exec` را در متغیر `WEB_APP_URL` قرار داده، ذخیره کنید و تابع `setWebhook()` را یک بار `Run` بزنید.
