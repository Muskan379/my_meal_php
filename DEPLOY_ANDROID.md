# Deploying StockGo Permanently + Building the Android App (.apk)

StockGo is now ready with:
1. **Docker & Render deployment files:** `Dockerfile`, `.dockerignore`, `render.yaml`
2. **Progressive Web App (PWA):** `public/manifest.webmanifest`, `public/sw.js`, PNG app icons (`192x192`, `512x512`)
3. **Android Studio APK wrapper project:** `android/` (`com.stockgo.app`)

---

## Step 1: Set Up Free Cloud MongoDB (MongoDB Atlas)
1. Go to **https://cloud.mongodb.com** and create a free **M0** cluster.
2. Under **Database Access**, create a database user (username + password).
3. Under **Network Access**, add IP `0.0.0.0/0` so your cloud PHP server can connect.
4. Click **Connect -> Drivers** and copy your connection string, e.g.:
   `mongodb+srv://<user>:<password>@cluster0.xxxxx.mongodb.net/stockgo?retryWrites=true&w=majority`

---

## Step 2: Deploy StockGo Backend Online (Free / Permanent URL)
1. Push this repo (including `Dockerfile`, `render.yaml`, `public/manifest.webmanifest`, `public/sw.js`, `android/`) to GitHub.
2. Sign in to **https://render.com** -> **New + -> Blueprint** (or **Web Service** from GitHub repo using **Docker** runtime).
3. Set these Environment Variables in Render:
   - `APP_ENV` = `production`
   - `APP_URL` = `https://your-service-name.onrender.com`
   - `APP_SECRET` = any long 32+ char random string
   - `MONGO_URI` = your MongoDB Atlas `mongodb+srv://.../stockgo` URI
   - `MONGO_DB` = `stockgo`
   - `SMTP_HOST` = `smtp.gmail.com`
   - `SMTP_PORT` = `587`
   - `SMTP_SECURE` = `false`
   - `SMTP_USER` = your Gmail address
   - `SMTP_PASS` = your 16-character Google App Password (no spaces)
   - `SMTP_FROM` = `StockGo <your-gmail@gmail.com>`
   - **Important for Render Free Tier (Email OTP):** Render Free instances block outbound SMTP ports (`25`, `465`, `587`). To deliver real 6-digit OTP emails on Render Free Tier, either:
     - Add **`BREVO_API_KEY`** from a free **Brevo** account (`brevo.com`, 300 emails/day via HTTPS port 443; verify your Gmail as Sender), **OR**
     - Temporarily set **`ALLOW_OTP_PREVIEW`** = `true` in Render Environment Variables to display the 6-digit OTP on screen when SMTP is blocked.
4. Wait for deploy to succeed and check `https://your-service-name.onrender.com/api/health` -> returns `{"status":"ok","db":"connected","engine":"mongodb"}`.

---

## Step 3: Get StockGo on Any Android Phone (Choose Either Option)

### Option A — Instant APK via PWABuilder (No Android Studio Needed)
1. Open **https://www.pwabuilder.com**.
2. Paste your live `https://your-service-name.onrender.com` URL and click **Start**.
3. Click **Package for Stores -> Android -> Generate Package**.
4. Download the zip containing your `.apk` and share/install it on any Android phone.

### Option B — Build APK Yourself in Android Studio (Using `android/` Folder)
1. Open **Android Studio** -> **Open** -> select the `android/` folder inside this project.
2. Open `android/app/build.gradle.kts` and change:
   ```kotlin
   buildConfigField("String", "STOCKGO_URL", "\"https://your-service-name.onrender.com\"")
   ```
   to your live HTTPS URL (or `http://<PC-IP>:8000` for Wi-Fi testing).
3. Click **Build -> Build Bundle(s) / APK(s) -> Build APK(s)** (or **Generate Signed Bundle / APK -> APK** for sharing).
4. Copy `android/app/build/outputs/apk/debug/app-debug.apk` (or `release/app-release.apk`) to any Android phone and install it.

> **Included Android features in `MainActivity.kt`:** full-screen WebView, persistent session cookies & `localStorage`, file picker for CSV/JSON backup uploads, PDF & CSV downloads straight to phone **Downloads/**, swipe-to-refresh, hardware back navigation, and offline retry UI.
