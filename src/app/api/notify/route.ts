import { NextResponse } from "next/server";
import admin from "firebase-admin";

/* ────────────────────────────────
   型定義
   ──────────────────────────────── */
type JsonPrimitive = string | number | boolean | null;
type JsonValue = JsonPrimitive | JsonValue[] | { [k: string]: JsonValue };

interface NotifPayload {
  kind?: "new" | "cancel" | "update" | string;
  title?: string;
  body?: string;
  date?: string;
  start?: string;
  [k: string]: JsonValue | undefined;
}

interface NotifJob {
  id: string;
  org_id: string;
  store_id: string;
  reservation_id: string | null;
  payload: NotifPayload | null;
}

/* ────────────────────────────────
   Admin 初期化（1回だけ）
   - Vercel では FIREBASE_SERVICE_ACCOUNT（1行JSON）推奨
   - ローカルは GOOGLE_APPLICATION_CREDENTIALS でもOK
   ──────────────────────────────── */
function initAdminOnce(): void {
  if (admin.apps.length) return;

  const projectId = process.env.FIREBASE_PROJECT_ID;
  const saJson = process.env.FIREBASE_SERVICE_ACCOUNT;

  if (saJson) {
    const serviceAccount = JSON.parse(saJson) as admin.ServiceAccount;
    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
      projectId,
    });
    return;
  }

  if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    admin.initializeApp({
      credential: admin.credential.applicationDefault(),
      projectId,
    });
    return;
  }

  throw new Error(
    "Firebase Admin の認証情報が見当たりません。FIREBASE_SERVICE_ACCOUNT（1行JSON）または GOOGLE_APPLICATION_CREDENTIALS を設定してください。"
  );
}
initAdminOnce();

/* ────────────────────────────────
   ユーティリティ
   ──────────────────────────────── */
function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`環境変数 ${name} が未設定です`);
  return v;
}

const SB_URL = required("NEXT_PUBLIC_SUPABASE_URL");
const SB_SVC_KEY = required("SUPABASE_SERVICE_ROLE_KEY");

function sbHeaders(): Record<string, string> {
  return {
    apikey: SB_SVC_KEY,
    Authorization: `Bearer ${SB_SVC_KEY}`,
    "Content-Type": "application/json",
  };
}

function chunk<T>(arr: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/** FCM の data は string 限定 → すべて文字列化 */
function toStringData(input: Record<string, JsonValue | undefined> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(input)) {
    if (v === undefined || v === null) continue;
    out[k] = typeof v === "string" ? v : JSON.stringify(v);
  }
  return out;
}

/* ────────────────────────────────
   Supabase API
   ──────────────────────────────── */
async function fetchTokens(storeId: string): Promise<string[]> {
  const r = await fetch(
    `${SB_URL}/rest/v1/store_assignments?select=users(device_token)&store_id=eq.${storeId}&end_date=is.null`,
    { headers: sbHeaders(), cache: "no-store" }
  );
  if (!r.ok) throw new Error(await r.text());
  const rows = (await r.json()) as Array<{ users?: { device_token?: string } }>;
  return rows.map((x) => x?.users?.device_token).filter((t): t is string => !!t && t.length > 0);
}

async function claimJobs(limit = 50): Promise<NotifJob[]> {
  const r = await fetch(`${SB_URL}/rest/v1/rpc/claim_notification_jobs`, {
    method: "POST",
    headers: sbHeaders(),
    body: JSON.stringify({ p_limit: limit }),
  });
  if (!r.ok) throw new Error(await r.text());
  return (await r.json()) as NotifJob[];
}

async function markSent(id: string): Promise<void> {
  const r = await fetch(`${SB_URL}/rest/v1/notification_queue?id=eq.${id}`, {
    method: "PATCH",
    headers: sbHeaders(),
    body: JSON.stringify({ sent_at: new Date().toISOString() }),
  });
  if (!r.ok) throw new Error(await r.text());
}

/* ────────────────────────────────
   POST: 単発テスト送信
   body: { token: string, title?: string, body?: string, data?: Record<string, JsonValue> }
   ──────────────────────────────── */
interface PostBody {
  token: string;
  title?: string;
  body?: string;
  data?: Record<string, JsonValue | undefined>;
}

export async function POST(req: Request) {
  try {
    const { token, title, body, data }: PostBody = await req.json();

    if (!token) {
      return NextResponse.json({ success: false, error: "token は必須" }, { status: 400 });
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
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("notify POST error:", e);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

/* ────────────────────────────────
   GET: ある店舗の在籍者に一斉送信
   例) /api/notify?store_id=xxxx&title=...&body=...
   ──────────────────────────────── */
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const storeId = url.searchParams.get("store_id");
    const title = url.searchParams.get("title") ?? "お知らせ";
    const body = url.searchParams.get("body") ?? "";

    if (!storeId) {
      return NextResponse.json({ error: "store_id が必要です" }, { status: 400 });
    }

    const tokens = await fetchTokens(storeId);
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
      // 無効トークン等の後処理をしたい場合は res.responses を参照
    }

    return NextResponse.json({ handled: tokens.length, sent });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("notify GET error:", e);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
