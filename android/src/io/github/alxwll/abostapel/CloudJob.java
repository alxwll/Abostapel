package io.github.alxwll.abostapel;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;
import org.json.JSONObject;

/** Holt alle paar Stunden die Erinnerungen aus Dropbox. So kommt auch ein Push für ein Abo, das nur in der Web-App eingetragen wurde. */
public class CloudJob extends JobService {
  private static final int ID = 1;

  /** json: {key, file, rt, dirty} oder leer, wenn Dropbox getrennt ist */
  static void setup(Context c, String json) {
    synchronized (Alarms.class) { Alarms.prefs(c).edit().putString("cloud", json).putInt("seq", Alarms.seq(c) + 1).commit(); }
    JobScheduler jobs = c.getSystemService(JobScheduler.class);
    if (json.isEmpty()) { jobs.cancel(ID); return; }
    if (jobs.getPendingJob(ID) != null) return;
    jobs.schedule(new JobInfo.Builder(ID, new ComponentName(c, CloudJob.class)).setPeriodic(6 * 3600000L).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true).build());
  }

  @Override public boolean onStartJob(final JobParameters p) {
    new Thread(new Runnable() {
      @Override public void run() {
        try { load(CloudJob.this, "https://api.dropboxapi.com/oauth2/token", "https://content.dropboxapi.com/2/files/download"); } catch (Exception e) { /* nächster Versuch in ein paar Stunden */ }
        jobFinished(p, false);
      }
    }).start();
    return true;
  }

  @Override public boolean onStopJob(JobParameters p) { return false; }

  static void load(Context c, String tokenUrl, String fileUrl) throws Exception {
    String json = Alarms.prefs(c).getString("cloud", "");
    int seq = Alarms.seq(c);
    if (json.isEmpty()) return;
    JSONObject cloud = new JSONObject(json);
    // Auf dem Handy liegt noch etwas, das nicht in Dropbox steht: Dann gilt der Stand vom Handy
    if (cloud.optBoolean("dirty")) return;
    String form = "grant_type=refresh_token&client_id=" + URLEncoder.encode(cloud.getString("key"), "UTF-8") + "&refresh_token=" + URLEncoder.encode(cloud.getString("rt"), "UTF-8");
    String token = new JSONObject(post(tokenUrl, "application/x-www-form-urlencoded", form, null, null)).getString("access_token");
    JSONObject file = new JSONObject(post(fileUrl, "application/octet-stream", "", token, new JSONObject().put("path", cloud.getString("file")).toString()));
    JSONArray push = file.optJSONArray("push");
    if (!"abostapel".equals(file.optString("app")) || push == null) return;
    synchronized (Alarms.class) { if (Alarms.seq(c) == seq) Alarms.set(c, push.toString()); }
  }

  private static String post(String url, String type, String body, String token, String arg) throws IOException {
    HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
    try {
      h.setConnectTimeout(20000);
      h.setReadTimeout(30000);
      h.setRequestMethod("POST");
      h.setDoOutput(true);
      h.setRequestProperty("Content-Type", type);
      if (token != null) h.setRequestProperty("Authorization", "Bearer " + token);
      if (arg != null) h.setRequestProperty("Dropbox-API-Arg", arg);
      OutputStream out = h.getOutputStream();
      out.write(body.getBytes(StandardCharsets.UTF_8));
      out.close();
      if (h.getResponseCode() != 200) throw new IOException("HTTP " + h.getResponseCode());
      InputStream in = h.getInputStream();
      ByteArrayOutputStream all = new ByteArrayOutputStream();
      byte[] buffer = new byte[16384];
      for (int n; (n = in.read(buffer)) > 0; ) all.write(buffer, 0, n);
      return new String(all.toByteArray(), StandardCharsets.UTF_8);
    } finally { h.disconnect(); }
  }
}
