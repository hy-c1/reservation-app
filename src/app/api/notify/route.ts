import { NextResponse } from "next/server";
import admin from "firebase-admin";

// ---- Admin 初期化（1回だけ） ----
function initAdminOnce() {
  if (admin.apps.length) return;
  admin.initializeApp({
    credential: admin.credential.applicationDefault(),
    projectId: process.env.FIREBASE_PROJECT_ID,
  });
}
initAdminOnce();

// 文字列化（FCM の data は string 限定）
const toStringData = (o: Record<string, any> = {}) =>
  Object.fromEntries(
    Object.entries(o).flatMap(([k, v]) =>
      v === undefined || v === null ? [] : [[k, String(v)]]
    )
  );

// ---- POST: 単発テスト送信 ----
export async function POST(req: Request) {
  try {
    const { token, title, body, data } = await req.json();
    if (!token) {
      return NextResponse.json(
        { success: false, error: "token は必須" },
        { status: 400 }
      );
    }
    const id = await admin.messaging().send({
      token,
      notification: {
        title: title ?? "テスト通知",
        body: body ?? "Next.js サーバーから送ったよ 🎉",
      },
      data: toStringData(data),
    });
    return NextResponse.json({ success: true, id });
  } catch (e: any) {
    console.error("notify POST error:", e);
    return NextResponse.json(
      { success: false, error: e?.message || String(e) },
      { status: 500 }
    );
  }
}
// Supabase REST 呼び出し（サービスロールで）
function sbHeaders() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  return { apikey: key, Authorization: `Bearer ${key}` };
}
const SB_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;

// 配列を分割（保険：FCMは1回500トークン目安）
const chunk = <T,>(arr: T[], size: number) =>
  Array.from({ length: Math.ceil(arr.length / size) }, (_, i) =>
    arr.slice(i * size, i * size + size)
  );

// ---- GET: ある店舗(store_id)に配属中のユーザー全員へ通知 ----
// 例: /api/notify?store_id=xxxx&title=...&body=...
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const store_id = url.searchParams.get("store_id");
    const title = url.searchParams.get("title") ?? "お知らせ";
    const body = url.searchParams.get("body") ?? "";

    if (!store_id) {
      return NextResponse.json(
        { error: "store_id が必要です" },
        { status: 400 }
      );
    }

    // store_assignments 経由で users.device_token を取得（end_date is null = 在籍中）
    const r = await fetch(
      `${SB_URL}/rest/v1/store_assignments?select=users(device_token)&store_id=eq.${store_id}&end_date=is.null`,
      { headers: sbHeaders(), cache: "no-store" }
    );
    if (!r.ok) throw new Error(await r.text());
    const rows = (await r.json()) as Array<{ users?: { device_token?: string } }>;
    const tokens = rows
      .map((x) => x?.users?.device_token)
      .filter((t): t is string => !!t);

    if (tokens.length === 0) {
      return NextResponse.json({ handled: 0, note: "該当者の token なし" });
    }

    const messaging = admin.messaging();
    let sent = 0;
    for (const batch of chunk(tokens, 500)) {
      const res = await messaging.sendEachForMulticast({
        tokens: batch,
        notification: { title, body },
      });
      sent += res.successCount;

      // 無効トークンの後始末をしたくなったらここで res.responses を見て削除処理など
    }

    return NextResponse.json({ handled: tokens.length, sent });
  } catch (e: any) {
    console.error("notify GET error:", e);
    return NextResponse.json(
      { error: e?.message || String(e) },
      { status: 500 }
    );
  }
}
