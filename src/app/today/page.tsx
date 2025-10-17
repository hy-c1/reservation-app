"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase";

type Slot = {
  id: string;
  org_id: string;
  store_id: string;
  date: string;        // YYYY-MM-DD
  start_time: string;  // HH:MM:SS
  end_time: string;    // HH:MM:SS
  status: "open" | "reserved" | "closed";
  capacity: number;
  booked_count: number;
};

const DURATION_OPTIONS = [15, 30, 45, 60, 75, 90]; // 追加：75 / 90 を含める

export default function TodayPage() {
  const supabase = createClient();

  const [slots, setSlots] = useState<Slot[]>([]);
  const [loading, setLoading] = useState(true);

  // 日付選択（初期値=今日）
  const [selectedDate, setSelectedDate] = useState(
    new Date().toISOString().slice(0, 10)
  );

  // 時間フィルタ（スマホのクルクル / PCの入力）
  // step=900 で 00 / 15 / 30 / 45 分きざみ
  const [filterTime, setFilterTime] = useState<string>("");

  // 各枠ごとの滞在時間選択を保持（デフォルト30分）
  const [durationBySlot, setDurationBySlot] = useState<Record<string, number>>({});

  const loadSlots = async (dateStr: string) => {
    setLoading(true);
    const { data, error } = await supabase
      .from("time_slots")
      .select("*")
      .eq("date", dateStr)
      .order("start_time");

    if (error) {
      console.error(error);
      setSlots([]);
    } else {
      setSlots((data || []) as Slot[]);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadSlots(selectedDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate]);

  // 時間フィルタに合う枠だけ表示（空なら全件）
  const filteredSlots = useMemo(() => {
    if (!filterTime) return slots;
    // filterTime は "HH:MM" で来る。DBは "HH:MM:SS" なので前方一致で判定。
    return slots.filter((s) => s.start_time.startsWith(filterTime));
  }, [slots, filterTime]);

  const formatHm = (hhmmss: string) => hhmmss.slice(0, 5); // "HH:MM"

  const book = async (slot: Slot) => {
    const customer_name = prompt("お客さま名") || "";
    const phone = prompt("電話番号") || "";
    let address_full: string | null = null;
    let address_city: string | null = null;

    const selectedDuration = durationBySlot[slot.id] ?? 30;

    const type = (await askType()) as "来店" | "出張" | null;
    if (!type) return;

    if (type === "出張") {
      address_city = prompt("市区町村（例: 奈良市）") || "";
      address_full = prompt("詳細住所（14日後に自動削除）") || "";
    }

    // 予約（関数 book_reservation を使いたい場合は rpc でもOK）
    // ここは従来通り insert + 枠更新 or DB関数に任せるのどっちでも。
    // すでに book_reservation(p_duration_minutes) を作ってるから RPC を使う版にしておく。
    const { error: rpcErr } = await supabase.rpc("book_reservation", {
      p_org_id: slot.org_id,
      p_store_id: slot.store_id,
      p_slot_id: slot.id,
      p_customer_name: customer_name,
      p_phone: phone,
      p_type: type,
      p_duration_minutes: selectedDuration,
    });
    if (rpcErr) {
      alert("予約エラー: " + rpcErr.message);
      await loadSlots(selectedDate);
      return;
    }

    // 枠の見た目更新は DB 関数内でカウント上げたはずやけど、最新化しておく
    await loadSlots(selectedDate);
    alert(`予約完了！（滞在時間: ${selectedDuration}分）`);
  };

  // 来店/出張の確認
  const askType = async (): Promise<"来店" | "出張" | null> => {
    const ans = prompt("区分を入力（来店 or 出張）");
    if (ans === "来店") return "来店";
    if (ans === "出張") return "出張";
    return null;
  };

  return (
    <div className="p-4 space-y-4">
      <h1 className="text-2xl font-bold">今日の空き枠</h1>

      {/* 日付選択 */}
      <label className="flex items-center gap-2">
        <span>日付：</span>
        <input
          type="date"
          value={selectedDate}
          onChange={(e) => setSelectedDate(e.target.value)}
          className="border px-2 py-1 rounded"
        />
      </label>

      {/* 開始時間フィルタ（スマホのクルクル／PCの入力） */}
      <label className="flex items-center gap-2">
        <span>開始時間：</span>
        <input
          type="time"
          step={900} // 15分=900秒 -> 00/15/30/45のみ
          value={filterTime}
          onChange={(e) => setFilterTime(e.target.value)}
          className="border px-2 py-1 rounded"
        />
        {filterTime && (
          <button
            className="px-2 py-1 border rounded"
            onClick={() => setFilterTime("")}
            title="クリア"
          >
            クリア
          </button>
        )}
      </label>

      {loading ? (
        <div>読み込み中...</div>
      ) : filteredSlots.length === 0 ? (
        <p>この条件に空き枠はありません</p>
      ) : (
        <ul className="space-y-2">
          {filteredSlots.map((slot) => {
            const duration = durationBySlot[slot.id] ?? 30;
            const full = slot.status === "reserved" || slot.booked_count >= slot.capacity;
            return (
              <li key={slot.id} className="flex items-center gap-3">
                <span className="w-56 font-mono">
                  {formatHm(slot.start_time)} - {formatHm(slot.end_time)} ：{" "}
                  {full ? "満枠（予約不可）" : "open"}{" "}
                  <span className="opacity-60 text-xs">
                    （{slot.booked_count}/{slot.capacity}）
                  </span>
                </span>

                {/* 滞在時間セレクト（15/30/45/60/75/90） */}
                <select
                  className="px-2 py-1 border rounded"
                  value={duration}
                  onChange={(e) =>
                    setDurationBySlot((prev) => ({
                      ...prev,
                      [slot.id]: Number(e.target.value),
                    }))
                  }
                >
                  {DURATION_OPTIONS.map((m) => (
                    <option key={m} value={m}>
                      {m}分
                    </option>
                  ))}
                </select>

                {!full ? (
                  <>
                    <button
                      className="px-3 py-1 border rounded"
                      onClick={() => book(slot)}
                    >
                      予約する
                    </button>
                  </>
                ) : (
                  <span className="opacity-60">（ボタン無効）</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
