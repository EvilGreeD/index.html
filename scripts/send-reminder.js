const { initializeApp, cert } = require("firebase-admin/app");
const { getDatabase } = require("firebase-admin/database");

const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);

initializeApp({
  credential: cert(serviceAccount),
  databaseURL: "https://diadry-default-rtdb.europe-west1.firebasedatabase.app"
});

const REMINDER_TZ = process.env.REMINDER_TZ || "Europe/Moscow";

function getTodayInTz(tz) {
  const now = new Date();
  const dateStr = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(now);

  const [y, m, d] = dateStr.split("-").map(Number);
  const utcDate = new Date(Date.UTC(y, m - 1, d));
  const dow = utcDate.getUTCDay() || 7;
  return { dateStr, dow };
}

function toArray(val) {
  if (!val) return [];
  return Array.isArray(val) ? val : Object.values(val);
}

async function main() {
  const db = getDatabase();
  const usersSnap = await db.ref("users").once("value");
  const users = usersSnap.val() || {};

  const { dateStr: todayKey, dow } = getTodayInTz(REMINDER_TZ);
  console.log(`Проверяем задачи на ${todayKey} (день недели ${dow})`);

  let sent = 0;

  for (const uid in users) {
    const user = users[uid];
    const token = user?.fcmToken;
    if (!token) continue;

    const recurring = toArray(user?.diary?.recurring);
    const dayTasks = toArray(user?.diary?.days?.[todayKey]?.tasks);

    const tasksToday = recurring.filter((r) => {
      if (!r || !r.text) return false;
      if (todayKey < r.startDate) return false;
      if (r.endDate && todayKey > r.endDate) return false;
      const days = toArray(r.days);
      return days.includes(dow);
    });

    const pendingToday = tasksToday.filter((r) => {
      const doneOrFailed = dayTasks.some(
        (t) =>
          ((t.recurringId && t.recurringId === r.id) || (!t.recurringId && t.text === r.text)) &&
          (t.status === "done" || t.status === "failed")
      );
      return !doneOrFailed;
    });

    if (pendingToday.length === 0) continue;

    const names = pendingToday.map((t) => t.text).join(", ");
    const body = names.length > 220 ? names.slice(0, 217) + "…" : names;

    try {
      // Отправка через FCM HTTP v1 API
      const { getMessaging } = require("firebase-admin/messaging");
      await getMessaging().send({
        token,
        notification: {
          title: "📔 Задачи на сегодня",
          body
        }
      });
      sent++;
      console.log(`Отправлено пользователю ${uid}: ${body}`);
    } catch (err) {
      console.error(`Ошибка отправки для ${uid}:`, err.code || err.message);
    }
  }

  console.log(`Итого отправлено: ${sent}`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
