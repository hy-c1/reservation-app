"use client";

import { useEffect, useState } from "react";
import { initializeApp, getApps, getApp } from "firebase/app";
import { getMessaging, getToken, isSupported, onMessage } from "firebase/messaging";

/**
 * PushSetup
 * - SW を登録して active まで待機
 * - FCM を初期化してデバイストークン取得
 * - フォアグラウンド（タブが前面）のときも通知を出す（onMessage → SW.showNotification）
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
        let perm = Notification.permission;
        add(`Notification.permission(before): ${perm}`);
        if (perm === "default") {
          perm = await Notification.requestPermission();
          add(`Notification.permission(after): ${perm}`);
        }
        if (perm !== "granted") {
          add("通知が許可されていません（ブラウザのサイト設定で許可して再読込）");
          return;
        }

        // 3) SW を登録 → active になるまで待つ
        add("SW register...");
        const reg = await navigator.serviceWorker.register("/firebase-messaging-sw.js");
        add(
          `SW state: installing? ${!!reg.installing}, waiting? ${!!reg.waiting}, active? ${!!reg.active}`
        );
        const sw = await waitActive(reg);
        add("SW active OK");

        // 4) Firebase 初期化
        const app =
          getApps().length > 0
            ? getApp()
            : initializeApp({
                apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY!,
                authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN!,
                projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID!,
                messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID!,
                appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID!,
              });

        // 5) FCM トークン取得（※ active SW を渡すのが重要）
        const messaging = getMessaging(app);
        const vapidKey = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY!;
        if (!vapidKey) {
          add("VAPID キーが空です（.env.local の NEXT_PUBLIC_FIREBASE_VAPID_KEY を確認）");
          return;
        }

        add("getToken...");
        const t = await getToken(messaging, {
          vapidKey,
          serviceWorkerRegistration: sw,
        });

        if (!t) {
          add("getToken: null（VAPID か通知許可を確認）");
          return;
        }
        setToken(t);
        add(`✅ device_token: ${t}`);

        // 6) フォアグラウンド時の受信 → 明示的に通知を出す
        //   （通常は前面だと OS 通知は出ない仕様）
        unSubOnMessage = onMessage(messaging, async (payload) => {
          add(`📥 onMessage (foreground): ${JSON.stringify(payload)}`);
          try {
            const title =
              payload.notification?.title ?? payload.data?.title ?? "通知";
            const body =
              payload.notification?.body ?? payload.data?.body ?? "";
            // SW 経由で OS 通知を出す
            const ready = await navigator.serviceWorker.ready;
            ready.showNotification(title, { body });
          } catch (e: any) {
            add(`onMessage notify error: ${e?.message || String(e)}`);
          }
        });

        // 7) ここでサーバーへ保存したい場合は実装
        // await fetch("/api/save-device-token", { method: "POST", body: JSON.stringify({ token: t }) })

      } catch (e: any) {
        console.error(e);
        add(`❌ ${e?.message || String(e)}`);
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

/** reg.active が付くまで待つ（最長 10 秒） */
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

    const sw = reg.installing || reg.waiting;
    sw?.addEventListener("statechange", () => {
      if (reg.active) resolve(reg);
    });

    tick();
  });
}
