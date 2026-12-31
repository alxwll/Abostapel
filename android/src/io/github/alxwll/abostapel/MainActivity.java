package io.github.alxwll.abostapel;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.CalendarContract;
import android.provider.Settings;
import android.util.Base64;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import java.io.IOException;
import java.io.OutputStream;

/** Zeigt die Web-App und ergänzt, was der Browser nicht kann: geplante Benachrichtigungen. */
public class MainActivity extends Activity {
  static final String APP = "https://alxwll.github.io/Abostapel/";
  private static final int FILE = 1, SAVE = 2, NOTIFY = 3;
  private WebView web;
  private ValueCallback<Uri[]> chooser;
  private byte[] saving;
  private String login = "";

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    web = new WebView(this);
    web.setBackgroundColor(Color.TRANSPARENT);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(true); // für gewählte Dateien
    s.setTextZoom(100);
    web.addJavascriptInterface(new Bridge(), "AbostapelApp");
    web.setWebViewClient(new WebViewClient() {
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return !isApp(r.getUrl()) && openOutside(r.getUrl()); }
      // Android beendet die Anzeige im Hintergrund manchmal, um Speicher zu sparen. Dann neu laden statt abstürzen.
      @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
        recreate();
        return true;
      }
      @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
        if (!r.isForMainFrame()) return;
        v.loadDataWithBaseURL(null, "<meta name=viewport content='width=device-width'><body style='font:18px sans-serif;padding:80px 28px;background:#fff;color:#14213d'><h2>Keine Verbindung</h2>"
          + "<p>Beim ersten Start braucht Abostapel Internet. Danach klappt es auch ohne.</p><p><a style='color:#5B3FD6;font-weight:bold' href='" + APP + "'>Noch einmal versuchen</a></p>", "text/html", "utf-8", null);
      }
    });
    web.setWebChromeClient(new WebChromeClient() {
      @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> done, FileChooserParams p) {
        if (chooser != null) chooser.onReceiveValue(null);
        chooser = done;
        // Alle Dateien anbieten: Viele Dateimanager kennen den Typ von .json und .xlsx nicht
        String[] types = p.getAcceptTypes();
        boolean image = types.length > 0 && types[0].startsWith("image/");
        Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType(image ? "image/*" : "*/*");
        if (start(i, FILE)) return true;
        chooser = null;
        return false;
      }
    });
    setContentView(web);
    readLogin(getIntent());
    web.loadUrl(APP);
  }

  static boolean isApp(Uri u) {
    String url = u.toString();
    return url.startsWith(APP) && !url.startsWith(APP + "about/");
  }

  private boolean openOutside(Uri u) {
    if ("https".equals(u.getScheme()) || "http".equals(u.getScheme()) || "mailto".equals(u.getScheme())) start(new Intent(Intent.ACTION_VIEW, u), 0);
    return true;
  }

  private boolean start(Intent i, int code) {
    try {
      if (code == 0) startActivity(i); else startActivityForResult(i, code);
      return true;
    } catch (ActivityNotFoundException e) {
      Toast.makeText(this, "Dafür fehlt auf diesem Handy eine passende App.", Toast.LENGTH_LONG).show();
      return false;
    }
  }

  private void call(String name) { web.evaluateJavascript("window." + name + " && window." + name + "()", null); }

  private synchronized void readLogin(Intent i) {
    Uri u = i == null ? null : i.getData();
    // Aus der Übersicht der letzten Apps kommt derselbe Aufruf noch einmal, der Code ist dann verbraucht
    if (u == null || !"abostapel".equals(u.getScheme()) || (i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
    login = u.getEncodedQuery() == null ? "" : "?" + u.getEncodedQuery();
  }

  @Override protected void onNewIntent(Intent i) {
    super.onNewIntent(i);
    readLogin(i);
    if (!login.isEmpty()) call("appLogin");
  }

  @Override protected void onResume() { super.onResume(); web.onResume(); call("appResume"); }
  @Override protected void onPause() { web.onPause(); super.onPause(); }
  @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }

  @Override public void onBackPressed() {
    web.evaluateJavascript("!!(window.appBack && window.appBack())", new ValueCallback<String>() {
      @Override public void onReceiveValue(String closed) {
        if ("true".equals(closed)) return;
        if (web.canGoBack()) web.goBack(); else moveTaskToBack(true);
      }
    });
  }

  @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
    if (Alarms.allowed(this)) Alarms.schedule(this);
    call("appResume");
  }

  @Override protected void onActivityResult(int code, int result, Intent data) {
    Uri u = result == RESULT_OK && data != null ? data.getData() : null;
    if (code == FILE && chooser != null) {
      chooser.onReceiveValue(u == null ? null : new Uri[] { u });
      chooser = null;
    }
    if (code != SAVE || saving == null) return;
    byte[] bytes = saving;
    saving = null;
    if (u == null) return;
    String text = "Gespeichert.";
    try {
      OutputStream out = getContentResolver().openOutputStream(u);
      try { out.write(bytes); } finally { out.close(); }
    } catch (IOException | RuntimeException e) { text = "Die Datei konnte nicht gespeichert werden."; }
    Toast.makeText(this, text, Toast.LENGTH_LONG).show();
  }

  private void askNotify() {
    boolean asked = Alarms.prefs(this).getBoolean("asked", false);
    if (Build.VERSION.SDK_INT >= 33 && (!asked || shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))) {
      Alarms.prefs(this).edit().putBoolean("asked", true).apply();
      requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, NOTIFY);
    } else start(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()), 0);
  }

  /** Diese Funktionen ruft die Web-App auf (window.AbostapelApp). */
  final class Bridge {
    @JavascriptInterface public String version() {
      try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return ""; }
    }

    @JavascriptInterface public void push(final String json) {
      Alarms.set(MainActivity.this, json);
      if (Alarms.list(MainActivity.this).length() == 0 || Alarms.allowed(MainActivity.this) || Alarms.prefs(MainActivity.this).getBoolean("asked", false)) return;
      runOnUiThread(new Runnable() { @Override public void run() { if (Build.VERSION.SDK_INT >= 33) askNotify(); } });
    }

    @JavascriptInterface public boolean allowed() { return Alarms.allowed(MainActivity.this); }

    @JavascriptInterface public void allow() { runOnUiThread(new Runnable() { @Override public void run() { askNotify(); } }); }

    @JavascriptInterface public void test() { Alarms.show(MainActivity.this, "test", "Abostapel: Es klappt", "So sehen deine Erinnerungen aus."); }

    @JavascriptInterface public void cloud(String json) { CloudJob.setup(MainActivity.this, json); }

    @JavascriptInterface public String takeLogin() {
      synchronized (MainActivity.this) {
        String q = login;
        login = "";
        return q;
      }
    }

    @JavascriptInterface public void color(final String hex) {
      runOnUiThread(new Runnable() {
        @Override public void run() {
          int c;
          try { c = Color.parseColor(hex); } catch (IllegalArgumentException e) { return; }
          getWindow().setStatusBarColor(c);
          int flags = getWindow().getDecorView().getSystemUiVisibility();
          getWindow().getDecorView().setSystemUiVisibility(Color.luminance(c) > 0.179 ? flags | View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR : flags & ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
        }
      });
    }

    @JavascriptInterface public void save(final String name, final String mime, final String base64) {
      final byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
      runOnUiThread(new Runnable() {
        @Override public void run() {
          saving = bytes;
          start(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime.split(";")[0]).putExtra(Intent.EXTRA_TITLE, name), SAVE);
        }
      });
    }

    @JavascriptInterface public void calendar(final String day, final String title, final String text) {
      runOnUiThread(new Runnable() {
        @Override public void run() {
          long at = java.time.LocalDate.parse(day).toEpochDay() * 86400000L;
          start(new Intent(Intent.ACTION_INSERT, CalendarContract.Events.CONTENT_URI).putExtra(CalendarContract.Events.TITLE, title).putExtra(CalendarContract.Events.DESCRIPTION, text)
            .putExtra(CalendarContract.EXTRA_EVENT_ALL_DAY, true).putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, at).putExtra(CalendarContract.EXTRA_EVENT_END_TIME, at + 86400000L), 0);
        }
      });
    }
  }
}
