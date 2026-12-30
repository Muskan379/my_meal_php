# Keep JavaScript interface methods intact
-keepclassmembers class com.stockgo.app.MainActivity$AndroidBridge {
    @android.webkit.JavascriptInterface <methods>;
}
