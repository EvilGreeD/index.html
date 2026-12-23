const { initializeApp, cert } = require("firebase-admin/app");
const { getDatabase } = require("firebase-admin/database");
const { getMessaging } = require("firebase-admin/messaging");

const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
initializeApp({
  credential: cert(serviceAccount),
  databaseURL: "https://diadry-default-rtdb.europe-west1.firebasedatabase.app"
});

const REMINDER_TZ = process.env.REMINDER_TZ || "Europe/Moscow";

function getNowInTz(tz) {
  const now = new Date();
  const dateStr = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit"
  }).format(now);
  const timeStr = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false
  }).format(now);
  const [y, m, d] = dateStr.split("-").map(Number);
  const utcDate = new Date(Date.UTC(y, m - 1, d));
  const dow = utcDate.getUTCDay() || 7;
  const [hh, mm] = timeStr.split(":").map(Number);
  return { dateStr, dow, minutes: hh * 60 + mm };
}

function toArray(val) {
  if (!val) return [];
  return Array.isArray(val) ? val : Object.values(val);
}

async function main() {
  const db = getDatabase();
  const usersSnap = await db.ref("users").once("value");
  const users = usersSnap.val() || {};
  const { dateStr: todayKey, dow, minutes: nowMinutes } = getNowInTz(REMINDER_TZ);
  console.log(`Проверяем на ${todayKey} (день ${dow}), сейчас ${Math.floor(nowMinutes/60)}:${String(nowMinutes%60).padStart(2,"0")} (${REMINDER_TZ})`);

  let sent = 0;

  for (const uid in users) {
    const user = users[uid];
    const tokens = [];
    if (user?.fcmToken) tokens.push(user.fcmToken);
    if (user?.fcmTokens) {
      for (const id in user.fcmTokens) {
        const t = user.fcmTokens[id];
        if (t) tokens.push(t);
      }
    }
    const uniqueTokens = [...new Set(tokens)];
    if (uniqueTokens.length === 0) continue;

    const diary = user?.diary || {};
    const dayTasks = toArray(diary.days?.[todayKey]?.tasks);
    const recurring = toArray(diary.recurring);
    const sentToday = user?.sentReminders?.[todayKey] || {};

    const notifications = [];

    // Обычные задачи
    dayTasks.forEach((t, idx) => {
      if (!t || t.status !== "active") return;
      if (t.recurringId) return;
      if (!t.reminderTime) return;
      const [th, tm] = t.reminderTime.split(":").map(Number);
      const taskMinutes = th * 60 + tm;
      if (nowMinutes < taskMinutes || nowMinutes >= taskMinutes + 15) return;
      const sentKey = `task_${t.id || idx}`;
      if (sentToday[sentKey]) return;
      notifications.push({ text: t.text, sentKey });
    });

    // Повторяющиеся
    recurring.forEach((r, idx) => {
      if (!r || !r.text) return;
      if (!r.reminderTime) return;
      if (todayKey < r.startDate) return;
      if (r.endDate && todayKey > r.endDate) return;
      const days = toArray(r.days).map(Number);
      if (!days.includes(dow)) return;
      const real = dayTasks.find(t => t && t.recurringId === r.id);
      if (real && (real.status === "done" || real.status === "failed" || real.status === "deleted")) return;
      const [th, tm] = r.reminderTime.split(":").map(Number);
      const taskMinutes = th * 60 + tm;
      if (nowMinutes < taskMinutes || nowMinutes >= taskMinutes + 15) return;
      const sentKey = `rec_${r.id}`;
      if (sentToday[sentKey]) return;
      notifications.push({ text: r.text, sentKey });
    });

    if (notifications.length === 0) continue;

    const names = notifications.map(n => n.text).join(", ");
    const body = names.length > 220 ? names.slice(0, 217) + "…" : names;

    let anySent = false;
    for (const token of uniqueTokens) {
      try {
        await getMessaging().send({
          token,
          notification: { title: "⏰ Напоминание", body }
        });
        sent++;
        anySent = true;
        console.log(`Отправлено ${uid} (${token.slice(0, 12)}…): ${body}`);
      } catch (err) {
        console.error(`Ошибка отправки ${uid}:`, err.code || err.message);
        if (err.code === "messaging/registration-token-not-registered") {
          for (const id in user.fcmTokens || {}) {
            if (user.fcmTokens[id] === token) {
              await db.ref(`users/${uid}/fcmTokens/${id}`).remove();
              console.log(`Удалён недействительный токен deviceId=${id}`);
              break;
            }
          }
          if (user.fcmToken === token) {
            await db.ref(`users/${uid}/fcmToken`).remove();
            console.log(`Удалён недействительный одиночный fcmToken`);
          }
        }
      }
    }

    if (anySent) {
      const updates = {};
      notifications.forEach(n => {
        updates[`users/${uid}/sentReminders/${todayKey}/${n.sentKey}`] = true;
      });
      await db.ref().update(updates);
    }
  }

  console.log(`Итого отправлено: ${sent}`);
}

main().then(() => process.exit(0)).catch(err => { console.error(err); process.exit(1); });
