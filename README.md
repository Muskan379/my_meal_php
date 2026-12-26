# Stock. Go — Inventory & Profit Management (PHP + MongoDB)

Full-stack **Stock. Go** inventory, sales/purchase ledger, profit analytics, and multi-tenant business management application built with **PHP 8.6**, **MongoDB**, **HTML5**, **CSS3**, and **Vanilla JavaScript**.

## Features

- **Multi-Tenant Authentication & Security:** Business signup with 6-digit Email OTP verification, bcrypt password hashing, passwordless 6-digit Email OTP login, forgot/reset password via 6-digit OTP, HMAC-SHA256 HTTP-only cookie + bearer sessions, role-based access control (`OWNER`, `MANAGER`, `STAFF`), and strict `businessId` data isolation.
- **2-Admin Shared Access (OTP-Protected):** Up to 2 Admins (`OWNER`) per business account, authorized or removed via 6-digit confirmation OTP.
- **Dashboard & Profit Analytics:** Real-time stock metrics alongside daily, weekly, monthly, yearly, all-time, and custom date range P&L analytics distinguishing Sales Revenue from COGS, Gross Profit, Operating Expenses, and Actual Net Profit.
- **Inventory & Ledger:** Product CRUD, Spreadsheet Bulk Stock Entry, Category management, Stock In (purchases) & Stock Out (sales/issues) with counterparty tracking and partial/full payment settlement.
- **Reports & Backups:** Financial/P&L, Sales, Purchase, Stock Valuation, Category, and Item History reports in CSV and PDF (client-side jsPDF), CSV bulk import/export, full JSON database backup & restore, and owner data reset.

## Requirements

- **PHP 8.2+** (verified on PHP 8.6.1 NTS VS18 x64) with extensions: `mongodb`, `openssl`, `mbstring`, `curl`, `sockets`
- **MongoDB 6+** running locally on `mongodb://127.0.0.1:27017` (or MongoDB Atlas URI)

## Setup & Run

1. Copy `.env.example` to `.env` and configure MongoDB & SMTP settings:
   - `MONGO_URI` (e.g. `mongodb://127.0.0.1:27017`)
   - `MONGO_DB` (e.g. `stockgo`)
   - `SESSION_SECRET` / `JWT_SECRET`
   - `MAIL_MODE` (`development` prints OTPs cleanly in UI preview; `smtp` sends via configured Gmail/SMTP server)
2. Start the PHP built-in development server from the project root:

```powershell
C:\Users\4ansa\Downloads\php-8.6.1-nts-Win32-vs18-x64\php.exe -S localhost:8000 router.php
```

3. Open `http://localhost:8000` in your browser.
