"use client";

import { useEffect, useState } from "react";
import { initializeApp, getApps, getApp, FirebaseApp } from "firebase/app";
import {
  getMessaging,
  getToken,
  isSupported,
  onMessage,
  Messaging,
  MessagePayload,
} from "firebase/messaging";

/**
 * PushSetup
 * - Service Worker（SW）を登録して active まで待機
 * - Firebase Messaging を初期化してデバイストークンを取得
 * - フォアグラウンド時も onMessage 経由で OS 通知を出す
 */
export default function PushSetup() {
  const [log, setLog] = useState<string[]>([]);
  const [token, setToken] = useState<string | null>(null);
  const add = (m: string) => setLog((p) => [...p, m]);

  useEffect(() => {
    let unSubOnMessage: (() => void) | undefined;

    (async () => {
      try {
        add("=== Push Setup start ===");

        // 1) ブラウザ対応チェック
        const supported = await isSupported().catch(() => false);
        add(`isSupported: ${supported}`);
        if (!supported) {
          add("このブラウザは Push/Notification に非対応です");
          return;
        }

        // 2) 通知許可
        let perm: NotificationPermission = Notification.permission;
        add(`Notification.permission(before): ${perm}`);
        if (perm === "default") {
          perm = await Notification.requestPermission();
          add(`Notification.permission(after): ${perm}`);
        }
        if (perm !== "granted") {
          add("通知が許可されていません（ブラウザのサイト設定で許可して再読込）");
          return;
        }

        // 3) Service Worker 登録 → active まで待つ
        add("SW register...");
        const reg = await navigator.serviceWorker.register("/firebase-messaging-sw.js");
        add(
          `SW state: installing? ${!!reg.installing}, waiting? ${!!reg.waiting}, active? ${!!reg.active}`
        );
        const swReg = await waitActive(reg);
        add("SW active OK");

        // 4) Firebase 初期化
        const app: FirebaseApp =
          getApps().length > 0
            ? getApp()
            : initializeApp({
                apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY!,
                authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN!,
                projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID!,
                messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID!,
                appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID!,
              });

        // 5) FCM トークンを取得（active SW を渡す）
        const messaging: Messaging = getMessaging(app);
        const vapidKey = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY!;
        if (!vapidKey) {
          add("VAPID キーが空です（.env.local の NEXT_PUBLIC_FIREBASE_VAPID_KEY を確認）");
          return;
        }

        add("getToken...");
        const t = await getToken(messaging, {
          vapidKey,
          serviceWorkerRegistration: swReg,
        });

        if (!t) {
          add("getToken: null（VAPID か通知許可を確認）");
          return;
        }
        setToken(t);
        add(`✅ device_token: ${t}`);

        // 6) フォアグラウンド受信時（onMessage）に明示通知
        unSubOnMessage = onMessage(messaging, async (payload: MessagePayload) => {
          add(`📥 onMessage (foreground): ${JSON.stringify(payload)}`);
          try {
            const title = payload.notification?.title ?? payload.data?.title ?? "通知";
            const body = payload.notification?.body ?? payload.data?.body ?? "";
            const ready = await navigator.serviceWorker.ready;
            await ready.showNotification(title, { body });
          } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            add(`onMessage notify error: ${msg}`);
          }
        });

        // ※ ここでトークンをサーバーへ送る処理を追加してもOK
        // await fetch("/api/save-device-token", { method: "POST", body: JSON.stringify({ token: t }) });

      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error(e);
        add(`❌ ${msg}`);
      }
    })();

    return () => {
      if (unSubOnMessage) unSubOnMessage();
    };
  }, []);

  return (
    <div
      style={{
        padding: 10,
        border: "1px dashed #aaa",
        borderRadius: 8,
        background: "#fafafa",
        fontSize: 12,
        whiteSpace: "pre-wrap",
      }}
    >
      <strong>🔍 Push Debug Console</strong>
      <div style={{ marginTop: 6 }}>{log.join("\n")}</div>
      {token && (
        <div style={{ marginTop: 8, wordBreak: "break-all" }}>
          <strong>Token:</strong> {token}
        </div>
      )}
    </div>
  );
}

/** Service Worker が active になるまで待つ（最長 10 秒） */
function waitActive(
  reg: ServiceWorkerRegistration,
  timeoutMs = 10_000
): Promise<ServiceWorkerRegistration> {
  if (reg.active) return Promise.resolve(reg);

  return new Promise((resolve, reject) => {
    const start = Date.now();

    const tick = () => {
      if (reg.active) return resolve(reg);
      if (Date.now() - start > timeoutMs) {
        return reject(new Error("SW が active になりませんでした"));
      }
      setTimeout(tick, 120);
    };

    const sw = reg.installing ?? reg.waiting ?? null;
    sw?.addEventListener("statechange", () => {
      if (reg.active) resolve(reg);
    });

    tick();
  });
}
