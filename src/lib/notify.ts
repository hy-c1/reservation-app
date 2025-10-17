// src/lib/notify.ts
"use client";

import { getMessaging, getToken, isSupported } from "firebase/messaging";
import { initializeApp, getApps, getApp } from "firebase/app";
import { createClient } from "@/lib/supabase";

function getFirebaseApp() {
  const firebaseConfig = {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY!,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN!,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID!,
    messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID!,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID!,
  };
  return getApps().length ? getApp() : initializeApp(firebaseConfig);
}

export async function registerPushToken() {
  if (typeof window === "undefined") return null;
  if (!(await isSupported())) return null;

  // SWを public に置いたやつで登録
  const reg = await navigator.serviceWorker.register("/firebase-messaging-sw.js");

  // 通知許可
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return null;

  const app = getFirebaseApp();
  const messaging = getMessaging(app);

  const vapidKey = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY!;
  const token = await getToken(messaging, { vapidKey, serviceWorkerRegistration: reg });
  if (!token) return null;

  // Supabaseに保存（ログイン済み前提）
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    console.warn("未ログインのため device_token を保存できません。");
    return token;
  }
  await supabase.from("users").update({ device_token: token }).eq("id", user.id);

  return token;
}
