/* eslint-disable no-undef */
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: "AIzaSyDXQQ3AL9twoqnj744oPrg8yjyMLSd98Xs",
  authDomain: "asamresepsiyon.firebaseapp.com",
  projectId: "asamresepsiyon",
  storageBucket: "asamresepsiyon.firebasestorage.app",
  messagingSenderId: "655647258934",
  appId: "1:655647258934:web:4ff4cb7c1283d877a89b97",
  measurementId: "G-9ENXKT0G64"
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  const title = payload.notification?.title || 'Yeni Vaka Bildirimi';
  const options = {
    body: payload.notification?.body || 'Sistemde yeni bir yönlendirme veya randevu bildiriminiz var.',
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: payload.data?.tag || 'asam-vaka-notif',
    data: payload.data || {}
  };
  self.registration.showNotification(title, options);
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) return client.focus();
      }
      if (clients.openWindow) return clients.openWindow('/');
    })
  );
});
