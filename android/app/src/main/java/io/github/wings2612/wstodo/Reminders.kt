package io.github.wings2612.wstodo

import android.app.*
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import org.json.JSONObject
import java.time.LocalDate
import java.time.ZoneId

// Only one inexact, one-shot alarm is outstanding. No foreground service.
class Reminders : BroadcastReceiver() {
    companion object {
        private const val CHANNEL = "agenda"
        private const val FIRE = "io.github.wings2612.wstodo.REMIND"
        fun allowed(c: Context) = Build.VERSION.SDK_INT < 33 ||
            c.checkSelfPermission("android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED

        fun schedule(c: Context, raw: String) {
            val manager = c.getSystemService(AlarmManager::class.java)
            val intent = Intent(c,Reminders::class.java).setAction(FIRE)
            val flags = PendingIntent.FLAG_IMMUTABLE
            PendingIntent.getBroadcast(c,0,intent,flags or PendingIntent.FLAG_NO_CREATE)?.let { manager.cancel(it) }
            if(!allowed(c) || raw.isBlank()) return
            val dates = JSONObject(raw).getJSONObject("state").optJSONArray("alerts") ?: return
            val now = System.currentTimeMillis()
            val next = (0 until dates.length()).map { dates.getString(it) }.map { entry ->
                val (date,minute) = entry.split("/")
                LocalDate.parse(date).atStartOfDay().plusMinutes(minute.toLong())
                    .atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()
            }.filter { it>now }.minOrNull() ?: return
            intent.putExtra("at",next)
            manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,next,
                PendingIntent.getBroadcast(c,0,intent,flags or PendingIntent.FLAG_UPDATE_CURRENT))
        }
    }

    override fun onReceive(context: Context, intent: Intent) {
        val now=System.currentTimeMillis()
        if(intent.action==FIRE && allowed(context) && now-intent.getLongExtra("at",0) in 0..1800000L){
            val nm=context.getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(NotificationChannel(CHANNEL,"日程提醒",NotificationManager.IMPORTANCE_DEFAULT))
            val tap=PendingIntent.getActivity(context,0,Intent(context,MainActivity::class.java),PendingIntent.FLAG_IMMUTABLE)
            nm.notify(1,Notification.Builder(context,CHANNEL)
                .setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle("Ws To-Do")
                .setContentText("已到日程开始时间，点按查看。").setAutoCancel(true).setContentIntent(tap).build())
        }
        Store(context.applicationContext).use { schedule(context,it.read("workspace")) }
    }
}
