importScripts('https://www.gstatic.com/firebasejs/10.7.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.7.1/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: "AIzaSyCDAWPfVh-IjEWQNC_ZfmP9fiGRL8RYadQ",
  authDomain: "diadry.firebaseapp.com",
  databaseURL: "https://diadry-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "diadry",
  storageBucket: "diadry.firebasestorage.app",
  messagingSenderId: "196026548140",
  appId: "1:196026548140:web:3d62eedee025f744fdc409"
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  const title = payload.notification?.title || "Ежедневник";
  const options = {
    body: payload.notification?.body || "",
    icon: "/icon-192.png"
  };
  self.registration.showNotification(title, options);
});
