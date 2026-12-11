# Stock. Go — Inventory & Profit Management

Full-stack inventory, financial analytics, and reporting web application built with **React (Vite + Vanilla JS/HTML/CSS)**, **Node.js + Express.js**, and **PostgreSQL + Prisma ORM**.

## Features

1. **Secure Authentication & Multi-Tenant Isolation**
   - Owner registration (creates an isolated business workspace), email verification, login, logout, logout-all sessions, forgot password, and password reset.
   - `bcryptjs` password hashing, SHA-256 hashed DB-backed sessions & HTTP-only cookies, role-based access control (`OWNER`, `MANAGER`, `STAFF`), and strict per-business data isolation.
2. **Inventory & Stock Movement**
   - Products, Categories, Bulk Spreadsheet Entry, Stock In (purchases), Stock Out (sales), low-stock alerts, and full transaction history with payment tracking (`PAID`, `PARTIAL`, `UNPAID`) and settlement.
3. **Income & Profit Analytics**
   - Daily, weekly, monthly, yearly, all-time, and custom date range analytics.
   - Real calculations from PostgreSQL data for Total Sales Revenue, Cost of Goods Sold (COGS), Gross Profit, Operating Expenses, Net Profit, Stock Purchase Value, and Outstanding Receivables/Payables.
   - Profit & Loss chart, Sales Trend chart, Monthly Comparison, Annual Summary, and Top Profitable Products.
4. **Reports (PDF & CSV)**
   - Generate, view, and download Financial / P&L, Sales, Purchase, Stock Valuation, Category, and Item reports in PDF and CSV formats.
5. **Security & Data Management**
   - Zod input validation, Helmet security headers, rate limiting, audit logging, CSV bulk import/export, and atomic JSON database backup & restore.

## Setup

### 1. Start PostgreSQL
Option A — Prisma's built-in local PostgreSQL:
```bash
cd server
npx prisma dev -n stockgo
```
Option B — Docker Compose:
```bash
docker compose up -d
```
Or point `server/.env` (`DATABASE_URL`) to any running PostgreSQL 14+ instance.

### 2. Configure Backend & Run Prisma Migrations
```bash
cd server
cp .env.example .env
npm install
npx prisma generate
npx prisma db push
```

### 3. Run Development Servers
In terminal 1 (Backend API on port 4000):
```bash
npm run server
```
In terminal 2 (Frontend Vite dev server on port 5173):
```bash
npm install
npm run dev
```

### 4. Run Backend Integration Tests
Requires PostgreSQL running and configured in `server/.env`:
```bash
npm --prefix server test
```
