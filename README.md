# 🎥 پروژه ۱: ربات تلگرام مانیتورینگ یوتیوب (بدون سرور)

- **نسخه:** `v1.1.0`
- **تاریخ انتشار:** `۱۴۰۵/۰۹/۱۰` (`2026-12-01`)
- **بستر اجرا:** Google Apps Script (V8) + Telegram Bot API + YouTube Data API v3

![معماری ربات مانیتورینگ یوتیوب](./ep01-infographic.png)

## ✨ امکانات کلیدی
- رصد هم‌زمان و پرسرعت کانال‌ها (`UC...` ➔ `UU...` با مصرف فقط ۱ واحد سهمیه) و پلی‌لیست‌های یوتیوب با `UrlFetchApp.fetchAll`
- معماری چرخش هوشمند چند کلید (`Multi-API Key Rotation`) برای عبور از محدودیت ۱۰,۰۰۰ واحدی روزانه + نوار سهمیه زنده در داشبورد
- ارسال اعلان عکس‌دار (تامنیل + نام کانال + عنوان + مدت‌زمان + دکمه شیشه‌ای تماشا) با فیلتر Shorts و حداقل مدت زمان
- صفحه‌بندی شیشه‌ای (Inline Keyboard) برای لیست و حذف کانال‌ها/پلی‌لیست‌ها + افزودن هوشمند با ارسال مستقیم لینک یا `@handle`
- قابلیت **Export JSON** و **Import فایل JSON / CSV (خروجی PocketTube)**
- اجرای ۲۴ ساعته بدون نیاز به سرور یا سیستم روشن با `Triggers` زمانی گوگل

## 🚀 راهنمای راه‌اندازی سریع
1. در [BotFather](https://t.me/BotFather) یک ربات بسازید و `BOT_TOKEN` را بردارید.
2. آیدی عددی تلگرام خود (`OWNER_ID`) را از `@userinfobot` بگیرید.
3. در Google Cloud Console سرویس `YouTube Data API v3` را فعال کرده و ۳ عدد `API Key` بسازید.
4. فایل `Code.gs` را در [Google Apps Script](https://script.google.com) کپی کرده و مقادیر بالای فایل را پر کنید.
5. از بخش **Deploy ← New deployment ← Web app** (`Execute as: Me` و `Who has access: Anyone`) خروجی بگیرید.
6. لینک `/exec` را در متغیر `WEB_APP_URL` قرار داده، ذخیره کنید و تابع `setWebhook()` را یک بار `Run` بزنید.
