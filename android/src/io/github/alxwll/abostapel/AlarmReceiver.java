package io.github.alxwll.abostapel;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class AlarmReceiver extends BroadcastReceiver {
  @Override public void onReceive(Context c, Intent i) {
    if (Alarms.FIRE.equals(i.getAction())) { if (i.getData() != null) Alarms.fire(c, i.getData().getSchemeSpecificPart()); }
    else Alarms.schedule(c);
  }
}
