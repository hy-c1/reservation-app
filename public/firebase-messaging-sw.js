// public/firebase-messaging-sw.js

// Firebase v9 compat でOK（モジュラー版だとSw内が少し面倒）
importScripts('https://www.gstatic.com/firebasejs/9.23.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/9.23.0/firebase-messaging-compat.js');

// あなたの .env.local と同じプロジェクトの設定にする
firebase.initializeApp({
  apiKey: 'AIzaSyBp-1NaIpsCFFNvO47aZVXmWlX2uDRLCoE',
  authDomain: 'yoyaku-reservation.firebaseapp.com',
  projectId: 'yoyaku-reservation',
  messagingSenderId: '915594053577',
  appId: '1:915594053577:web:789e38f1546184c7b9ca18',
});

// FCM の SW を初期化
const messaging = firebase.messaging();

// バックグラウンド（ページが非表示）のときにメッセージを受け取ったら表示
messaging.onBackgroundMessage(payload => {
  // 通知ペイロードが notification に入ってる場合はそのまま使う
  const title = payload?.notification?.title || payload?.data?.title || '通知';
  const body  = payload?.notification?.body  || payload?.data?.body  || '';
  self.registration.showNotification(title, {
    body,
    icon: '/icons/icon-192.png', // あれば
  });
});
