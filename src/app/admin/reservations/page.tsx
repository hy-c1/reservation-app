"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase";

type Slot = { id: string; date: string; start_time: string; end_time: string };
type ReservationRow = {
  id: string;
  customer_name: string;
  phone: string;
  type: "来店" | "出張";
  status: string;
  created_at: string;
  store_id: string;
  slot_id: string;
  time_slots: { date: string; start_time: string; end_time: string }[];
};

export default function ReservationsPage() {
  const supabase = createClient();
  const [rows, setRows] = useState<ReservationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // リスケ用のUI状態（1行だけ開く）
  const [editingId, setEditingId] = useState<string | null>(null);
  const [newDate, setNewDate] = useState<string>("");
  const [candidateSlots, setCandidateSlots] = useState<Slot[]>([]);
  const [newSlotId, setNewSlotId] = useState<string>("");

  const reload = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("reservations")
      .select(
        `
        id,
        customer_name,
        phone,
        type,
        status,
        created_at,
        store_id,
        slot_id,
        time_slots!reservations_slot_id_fkey (
          date,
          start_time,
          end_time
        )
      `
      )
      .order("created_at", { ascending: false });

    if (error) {
      console.error(error);
      setErrorMsg(`予約データの取得に失敗しました。(${error.message})`);
      setRows([]);
    } else {
      const normalized = (data ?? []).map((r: any) => ({
        ...r,
        time_slots: Array.isArray(r.time_slots)
          ? r.time_slots
          : r.time_slots
          ? [r.time_slots]
          : [],
      })) as ReservationRow[];
      setRows(normalized);
      setErrorMsg(null);
    }
    setLoading(false);
  };

  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCancel = async (reservationId: string) => {
    if (!confirm("この予約をキャンセルしますか？（枠は空きに戻ります）")) return;
    const { error } = await supabase.rpc("cancel_reservation", {
      p_reservation_id: reservationId,
    });
    if (error) {
      alert("キャンセル失敗: " + error.message);
      return;
    }
    await reload();
    alert("キャンセル完了");
  };

  const openReschedule = async (r: ReservationRow) => {
    setEditingId(r.id);
    // 既存枠の日付を初期セット
    const currentDate = r.time_slots?.[0]?.date ?? new Date().toISOString().slice(0, 10);
    setNewDate(currentDate);
    setNewSlotId(""); // 未選択

    // 当日分のopen枠を取得（同じstore限定）
    await fetchOpenSlots(r.store_id, currentDate);
  };

  const fetchOpenSlots = async (storeId: string, dateStr: string) => {
    const { data, error } = await supabase
      .from("time_slots")
      .select("id, date, start_time, end_time")
      .eq("store_id", storeId)
      .eq("date", dateStr)
      .eq("status", "open")
      .order("start_time");
    if (error) {
      alert("空き枠取得エラー: " + error.message);
      setCandidateSlots([]);
    } else {
      setCandidateSlots((data ?? []) as Slot[]);
    }
  };

  const applyReschedule = async (reservationId: string, oldSlotId: string) => {
    if (!newSlotId) {
      alert("新しい枠を選んでください。");
      return;
    }
    if (!confirm("この予約の時間を変更します。よろしいですか？")) return;

    // サーバー側でトランザクション実行
    const { error } = await supabase.rpc("reschedule_reservation", {
      p_reservation_id: reservationId,
      p_new_slot_id: newSlotId,
    });
    if (error) {
      alert("変更失敗: " + error.message);
      return;
    }
    setEditingId(null);
    await reload();
    alert("予約を変更しました。");
  };

  const cancelReschedule = () => {
    setEditingId(null);
    setCandidateSlots([]);
    setNewSlotId("");
  };

  const prettyDate = (d?: string) =>
    d ? d : "-";

  const prettyTimeRange = (r?: { start_time: string; end_time: string }) =>
    r ? `${r.start_time} - ${r.end_time}` : "-";

  if (loading) return <div className="p-4">読み込み中...</div>;
  if (errorMsg) return <div className="p-4 text-red-500">{errorMsg}</div>;

  return (
    <div className="p-6 space-y-4">
      <h1 className="text-2xl font-bold">予約一覧</h1>

      {rows.length === 0 ? (
        <p className="text-gray-600">予約はまだありません</p>
      ) : (
        <table className="border-collapse border border-gray-300 w-full text-sm">
          <thead>
            <tr className="bg-gray-100 text-left">
              <th className="border border-gray-300 p-2">名前</th>
              <th className="border border-gray-300 p-2">電話</th>
              <th className="border border-gray-300 p-2">タイプ</th>
              <th className="border border-gray-300 p-2">日付</th>
              <th className="border border-gray-300 p-2">時間</th>
              <th className="border border-gray-300 p-2">状態</th>
              <th className="border border-gray-300 p-2">予約日時</th>
              <th className="border border-gray-300 p-2 w-64">操作</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const slot = r.time_slots?.[0];
              const isEditing = editingId === r.id;

              return (
                <tr key={r.id} className="align-top">
                  <td className="border border-gray-300 p-2">{r.customer_name}</td>
                  <td className="border border-gray-300 p-2">{r.phone}</td>
                  <td className={`border border-gray-300 p-2 font-semibold ${r.type === "来店" ? "text-blue-600" : "text-green-600"}`}>
                    {r.type}
                  </td>
                  <td className="border border-gray-300 p-2">{prettyDate(slot?.date)}</td>
                  <td className="border border-gray-300 p-2">{prettyTimeRange(slot)}</td>
                  <td className="border border-gray-300 p-2">
                    {r.status === "booked" ? "✅ 予約済み" : r.status}
                  </td>
                  <td className="border border-gray-300 p-2">
                    {new Date(r.created_at).toLocaleString("ja-JP")}
                  </td>

                  <td className="border border-gray-300 p-2 space-y-2">
                    {!isEditing ? (
                      <div className="flex gap-2">
                        <button
                          className="px-3 py-1 border rounded"
                          onClick={() => openReschedule(r)}
                        >
                          時間変更
                        </button>
                        <button
                          className="px-3 py-1 border rounded"
                          onClick={() => handleCancel(r.id)}
                        >
                          キャンセル
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2">
                        <div className="flex items-center gap-2">
                          <span>新しい日付:</span>
                          <input
                            type="date"
                            value={newDate}
                            onChange={async (e) => {
                              const v = e.target.value;
                              setNewDate(v);
                              await fetchOpenSlots(r.store_id, v);
                              setNewSlotId("");
                            }}
                            className="border rounded px-2 py-1"
                          />
                          <span>空き枠:</span>
                          <select
                            className="border rounded px-2 py-1"
                            value={newSlotId}
                            onChange={(e) => setNewSlotId(e.target.value)}
                          >
                            <option value="">選択してください</option>
                            {candidateSlots.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.start_time} - {s.end_time}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="flex gap-2">
                          <button
                            className="px-3 py-1 border rounded"
                            onClick={() => applyReschedule(r.id, r.slot_id)}
                            disabled={!newSlotId}
                          >
                            変更を確定
                          </button>
                          <button
                            className="px-3 py-1 border rounded"
                            onClick={cancelReschedule}
                          >
                            閉じる
                          </button>
                        </div>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
