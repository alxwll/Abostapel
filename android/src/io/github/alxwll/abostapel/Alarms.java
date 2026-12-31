package io.github.alxwll.abostapel;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import java.util.Calendar;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Plant die Erinnerungen auf dem Handy. Die Liste [{id, day, title, text}] kommt von der Web-App oder aus Dropbox. */
final class Alarms {
  static final int HOUR = 9; // steht auch in push.js
  static final String FIRE = "io.github.alxwll.abostapel.FIRE";
  private static final String CHANNEL = "erinnerungen";

  private Alarms() {}

  static SharedPreferences prefs(Context c) { return c.getSharedPreferences("abostapel", Context.MODE_PRIVATE); }

  static JSONArray list(Context c) {
    try { return new JSONArray(prefs(c).getString("list", "[]")); } catch (JSONException e) { return new JSONArray(); }
  }

  /** Ersetzt die ganze Liste. */
  static synchronized void set(Context c, String json) {
    JSONArray next;
    try { next = new JSONArray(json); } catch (JSONException e) { return; }
    JSONArray old = list(c);
    AlarmManager alarms = c.getSystemService(AlarmManager.class);
    for (int i = 0; i < old.length(); i++) {
      JSONObject x = old.optJSONObject(i);
      if (x != null) alarms.cancel(intent(c, x));
    }
    prefs(c).edit().putString("list", next.toString()).putInt("seq", seq(c) + 1).commit();
    schedule(c);
  }

  /** Zählt jede Änderung, damit ein alter Stand aus Dropbox keinen neueren vom Handy verdrängt. */
  static int seq(Context c) { return prefs(c).getInt("seq", 0); }

  /** Auch nach Neustart, App-Update oder Zeitumstellung nötig, Android vergisst dabei alle Wecker. */
  static synchronized void schedule(Context c) {
    AlarmManager alarms = c.getSystemService(AlarmManager.class);
    boolean exact = Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms();
    Set<String> done = done(c);
    JSONArray list = list(c);
    for (int i = 0; i < list.length(); i++) {
      JSONObject x = list.optJSONObject(i);
      if (x == null || done.contains(key(x))) continue;
      long at = time(x.optString("day"));
      if (at < 0) continue;
      // Schon vorbei, aber noch nicht gezeigt (Handy war aus oder erst heute eingetragen): gleich melden
      at = Math.max(at, System.currentTimeMillis() + 10000);
      if (exact) alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent(c, x));
      else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent(c, x));
    }
  }

  static synchronized void fire(Context c, String id) {
    JSONArray list = list(c);
    for (int i = 0; i < list.length(); i++) {
      JSONObject x = list.optJSONObject(i);
      if (x == null || !id.equals(x.optString("id"))) continue;
      // Ohne Erlaubnis nicht als erledigt abhaken, dann kommt sie nach dem Erlauben noch
      if (time(x.optString("day")) > System.currentTimeMillis() || done(c).contains(key(x)) || !allowed(c)) return;
      show(c, id, x.optString("title"), x.optString("text"));
      Set<String> done = done(c);
      done.add(key(x));
      prefs(c).edit().putStringSet("done", done).commit();
      return;
    }
  }

  static void show(Context c, String id, String title, String text) {
    channel(c);
    Intent open = new Intent(c, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    Notification n = new Notification.Builder(c, CHANNEL).setSmallIcon(R.drawable.bell).setColor(0xFF5B3FD6).setContentTitle(title).setContentText(text)
      .setStyle(new Notification.BigTextStyle().bigText(text)).setAutoCancel(true).setCategory(Notification.CATEGORY_REMINDER)
      .setContentIntent(PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_IMMUTABLE)).build();
    c.getSystemService(NotificationManager.class).notify(id, 1, n);
  }

  static void channel(Context c) {
    c.getSystemService(NotificationManager.class).createNotificationChannel(new NotificationChannel(CHANNEL, "Abo-Erinnerungen", NotificationManager.IMPORTANCE_HIGH));
  }

  static boolean allowed(Context c) {
    channel(c);
    NotificationManager m = c.getSystemService(NotificationManager.class);
    return m.areNotificationsEnabled() && m.getNotificationChannel(CHANNEL).getImportance() != NotificationManager.IMPORTANCE_NONE;
  }

  private static String key(JSONObject x) { return x.optString("day") + "|" + x.optString("id"); }

  private static Set<String> done(Context c) {
    Calendar limit = Calendar.getInstance();
    limit.add(Calendar.DAY_OF_YEAR, -60);
    Set<String> kept = new HashSet<String>();
    for (String k : prefs(c).getStringSet("done", new HashSet<String>())) if (time(k.split("\\|")[0]) > limit.getTimeInMillis()) kept.add(k);
    return kept;
  }

  private static PendingIntent intent(Context c, JSONObject x) {
    Intent i = new Intent(c, AlarmReceiver.class).setAction(FIRE).setData(Uri.fromParts("abo", x.optString("id"), null));
    return PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
  }

  static long time(String day) {
    if (!day.matches("\\d{4}-\\d{2}-\\d{2}")) return -1;
    Calendar t = Calendar.getInstance();
    t.clear();
    t.set(Integer.parseInt(day.substring(0, 4)), Integer.parseInt(day.substring(5, 7)) - 1, Integer.parseInt(day.substring(8)), HOUR, 0);
    return t.getTimeInMillis();
  }
}
