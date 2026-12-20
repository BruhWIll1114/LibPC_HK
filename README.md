# 圖電通 | LibPC

香港公共圖書館電腦座位查詢系統是獨立開發的開放數據查詢工具，即時顯示全港約 72 間公共圖書館於**現時**及**下一時段**的可租借電腦數量。

HKPL Computer Seats Availability System is an independent open-data web app showing live available computers across ~72 Hong Kong Public Libraries (HKPL) branches for both the **current** and **next** hourly sessions.

> **免責聲明：** 本網站並非香港特別行政區政府、康樂及文化事務署或香港公共圖書館之官方網站。座位及開放時間僅供參考，實際情況及預約請以[香港公共圖書館官方電腦預約系統](https://sls.hkpl.gov.hk/computer-booking/tc/booking.html)為準。
>
> **Disclaimer:** This is an unofficial tool and is not affiliated with the Hong Kong SAR Government, LCSD, or HKPL. Availability and opening hours are for reference only; please verify and book on the [official HKPL Computer Booking portal](https://sls.hkpl.gov.hk/computer-booking/en/booking.html).

---

## 功能特色 / Features

- **現時及下一時段數量 / Current & Next Period Availability**
- **篩選電腦種類 / HKPL-Aligned PC Type Filter**
- **地區篩選與跨語言搜尋 / Instant District Filter & Multilingual Search**
- **中英雙語介面 / Bilingual UI (`zh-HK` / `en`)**
- **選填定位距離排序 / Optional Distance Sorting**
- **閉館倒數與開放時間 / Closing Countdown & Opening Hours**

---

## 技術架構 / Tech Stack

- **Backend:** ASP.NET Core 10 Minimal APIs, EF Core 10 (SQL Server LocalDB locally; SQLite in Linux containers), output caching, and rate limiting
- **Frontend:** React 19, TypeScript, Vite 8
- **Testing:** xUnit (offline fixture tests and in-memory SQLite integration test)

---

## 資料來源與鳴謝 / Data Sources & Attribution

- [香港公共圖書館 Hong Kong Public Libraries](https://www.hkpl.gov.hk/tc/locations/opening-hours.html)
- [資料一線通 DATA.GOV.HK](https://data.gov.hk/tc/)
- [空間數據共享平台 CSDI](https://portal.csdi.gov.hk/)

---

## 專案結構 / Project Structure

```text
library-seats.slnx
library-seats/
├── Dockerfile                  # Backend container build
├── fixtures/
│   └── hkpl-sample.json        # Offline test fixture
├── library-seats.Api/
│   ├── Data/                   # DB context, entities & static coordinates
│   ├── Dtos/                   # Data transfer objects
│   ├── Migrations/             # EF Core migrations
│   ├── Services/               # Sync, hours & polling services
│   └── Program.cs              # API entry point & middleware
├── library-seats.Tests/        # Unit & integration tests
└── web/
    ├── functions/api/[[path]].ts  # API proxy function
    ├── public/_headers            # Security & cache headers
    └── src/                       # React + TypeScript UI
```
