import { useParams, useLoaderData } from "react-router";
import type { Route } from "./+types/match";
import { useState, useEffect, useRef } from "react";
import { Button } from "~/components/ui/button";
import {
  RotateCcw,
  Flame,
  X,
  Trash,
  Spade,
  ArrowUpIcon,
  Loader2,
  Pause,
  Play,
  Plus,
  Pencil,
} from "lucide-react";
import { eq, desc, and } from "drizzle-orm";
import { redirect } from "react-router";
import { db } from "~/db/client.server";
import { sessions } from "~/db/schema/sessions";
import { players, sessionTotals, rounds, roundResults } from "~/db/schema";
import {
  deleteRound,
  getRoundMeta,
  saveRound,
  updateLastRound,
  type RoundResultInput,
} from "~/lib/round.server";
import { useMatchScoring } from "~/hooks/useMatchScoring";
import { CircularTable3 } from "~/components/circular-table3";
import type { MatchLoaderData } from "~/types/match.type";
import { heatBackground, PROGRESS_COLORS } from "~/helpers/match.helper";
import { ChatHeoDialog } from "~/components/match/chatheo-dialog";
import { NhotBaiDialog } from "~/components/match/nhotbai-dialog";
import { NhotBaiResultCard } from "~/components/match/NhotBaiResultCard";
import { ChatHeoListCard } from "~/components/match/ChatHeoListCard";
import { DraggableActionBubble } from "~/components/match/draggable-action-bubble";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { EditLastRoundDialog } from "~/components/match/edit-last-round-dialog";

export async function loader({
  params,
}: Route.LoaderArgs): Promise<MatchLoaderData> {
  const { sessionId: sessionCode } = params;

  const [session] = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(eq(sessions.code, sessionCode))
    .limit(1);

  if (!session) {
    throw redirect("/");
  }

  const [playerTotals, roundMeta] = await Promise.all([
    db
      .select({
        playerId: players.id,
        playerName: players.name,
        orderNo: players.orderNo,
        totalScore: sessionTotals.totalScore,
      })
      .from(players)
      .leftJoin(sessionTotals, eq(sessionTotals.playerId, players.id))
      .where(eq(players.sessionId, session.id))
      .orderBy(players.orderNo),
    getRoundMeta(session.id),
  ]);

  // Điểm ván gần nhất — badge biến động trên hàng tổng điểm
  let lastRound: MatchLoaderData["lastRound"] = null;
  if (roundMeta.currentRoundNo > 1) {
    const [lr] = await db
      .select()
      .from(rounds)
      .where(
        and(
          eq(rounds.sessionId, session.id),
          eq(rounds.roundNo, roundMeta.currentRoundNo - 1),
        ),
      )
      .limit(1);
    if (lr) {
      const lrResults = await db
        .select()
        .from(roundResults)
        .where(eq(roundResults.roundId, lr.id));
      lastRound = {
        id: lr.id,
        roundNo: lr.roundNo,
        accumulatedKhap: lr.accumulatedKhap,
        accumulatedSanh: lr.accumulatedSanh,
        hadKhap: lr.hadKhap,
        hadSanh: lr.hadSanh,
        hadNhot: lr.hadNhot,
        results: lrResults.map((r) => ({
          playerId: r.playerId,
          rank: r.rank,
          score: r.score,
          khapNo: r.khapno,
          sanhNo: r.sanhno,
          blackPigNo: r.blackPigNo,
          redPigNo: r.redPigNo,
        })),
        detail: (lr.detail as MatchLoaderData["lastRound"] extends { detail: infer D } ? D : never) ?? null,
      };
    }
  }
  const lastRoundScores = (lastRound?.results ?? []).map((r) => ({ playerId: r.playerId, score: r.score }));

  return { roundMeta, playerTotals, lastRoundScores, lastRound };
}

const isRedirectResponse = (error: unknown) =>
  error instanceof Response && error.status >= 300 && error.status < 400;

export async function action({ request, params }: Route.ActionArgs) {
  let intent: string | null = null;
  const sessionCode = params.sessionId!;

  try {
    const formData = await request.formData();
    intent = String(formData.get("intent") ?? "");

    // Kiểm tra phiên tồn tại
    const [sessionRow] = await db
      .select({ id: sessions.id })
      .from(sessions)
      .where(eq(sessions.code, sessionCode))
      .limit(1);

    if (!sessionRow) {
      throw redirect("/");
    }

    // Đọc trạng thái tạm dừng của phiên để chặn ghi/xoá ván khi đang pause
    // (authoritative — bảo vệ cả khi UI bị lách). Chỉ chủ phòng mới được
    // bỏ pause, nên mọi người chơi (kể cả chủ) đều bị chặn khi paused.
    // try/catch để tương thích ngược: nếu chưa chạy `db:push` thêm cột
    // `paused`, phiên được coi là không tạm dừng (không gãy tính năng lưu).
    let paused = false;
    try {
      const [p] = await db
        .select({ paused: sessions.paused })
        .from(sessions)
        .where(eq(sessions.code, sessionCode))
        .limit(1);
      paused = p?.paused ?? false;
    } catch {
      paused = false;
    }

    if (paused) {
      return {
        error: "Phiên đang tạm dừng, không thể lưu hoặc xoá ván đấu",
        sessionCode,
      };
    }

    if (intent === "edit-round") {
      const roundId = formData.get("roundId") as string;
      const payloadRaw = formData.get("payload") as string;
      const detailRaw = formData.get("detail") as string | null;
      if (!roundId || !payloadRaw) return { error: "Thiếu dữ liệu ván đấu", sessionCode };
      let results: RoundResultInput[];
      let detail: never = null as never;
      try {
        results = JSON.parse(payloadRaw) as RoundResultInput[];
        detail = detailRaw ? (JSON.parse(detailRaw) as never) : (null as never);
      } catch {
        return { error: "Dữ liệu ván đấu không hợp lệ", sessionCode };
      }
      try {
        const updated = await updateLastRound(sessionCode, roundId, results, detail);
        return { success: true, intent: "edit-round", roundId, roundNo: updated.roundNo, totals: updated.totals, sessionCode };
      } catch (e) {
        const msg = e instanceof Response ? "Chỉ sửa được ván gần nhất" : "Không thể sửa ván đấu";
        return { error: msg, sessionCode };
      }
    }

    if (intent === "delete-round") {
      const roundId = formData.get("roundId") as string;
      if (!roundId) {
        return { error: "Thiếu roundId", sessionCode };
      }
      await deleteRound(sessionCode, roundId);
      return { success: true, sessionCode };
    }

    if (intent !== "save-round") {
      return { error: "Yeu cau khong hop le", sessionCode };
    }

    const createdBy = formData.get("createdBy") as string;
    const payloadRaw = formData.get("payload") as string;
    const detailRaw = formData.get("detail") as string | null;
    let detail: never = null as never;
    try { detail = detailRaw ? (JSON.parse(detailRaw) as never) : (null as never); } catch { detail = null as never; }

    if (!createdBy || !payloadRaw) {
      return { error: "Thieu du lieu van dau", sessionCode };
    }

    let results: RoundResultInput[];
    try {
      results = JSON.parse(payloadRaw) as RoundResultInput[];
    } catch {
      return { error: "Du lieu van dau khong hop le", sessionCode };
    }

    const saved = await saveRound(sessionCode, createdBy, results, detail);
    return {
      success: true,
      roundNo: saved.roundNo,
      round: saved.round,
      totals: saved.totals,
      sessionCode,
    };
  } catch (err) {
    if (isRedirectResponse(err)) {
      throw err;
    }

    console.error(`match action failed (${intent ?? "unknown"})`, err);
    if (intent === "save-round") {
      return {
        error: "Không thể lưu ván đấu. Vui lòng thử lại.",
        sessionCode,
      };
    }
    if (intent === "delete-round") {
      return { error: "Không thể xóa ván đấu", sessionCode };
    }
    if (intent === "edit-round") {
      return { error: "Không thể sửa ván đấu", sessionCode };
    }
    return { error: "Yeu cau khong hop le", sessionCode };
  }
}

// Số tích lũy Khạp/Sảnh: pop nhẹ mỗi khi giá trị TĂNG (ván mới không có
// khạp/sảnh → tích lũy +1). Reset về 1 (ván có khạp/sảnh) không animation.
function AccumValue({
  value,
  className,
}: {
  value: number;
  className?: string;
}) {
  const prevRef = useRef<number | null>(null);
  const [bumpKey, setBumpKey] = useState(0);

  useEffect(() => {
    if (prevRef.current !== null && value > prevRef.current) {
      setBumpKey((k) => k + 1);
    }
    prevRef.current = value;
  }, [value]);

  return (
    <span
      key={bumpKey}
      className={`${className ?? ""} ${
        bumpKey > 0 ? "animate-[value-bump_0.6s_ease-out]" : ""
      }`}
    >
      {value}
    </span>
  );
}

// ── Component (view mỏng) ──────────────────────────────────────
export default function MatchPage() {
  const { sessionId: sessionCode } = useParams();
  const loaderData = useLoaderData<MatchLoaderData>();
  const m = useMatchScoring({ sessionCode: sessionCode!, loaderData });

  const players = m.players;

  const [showDraggableBubble, setShowDraggableBubble] = useState(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem("draggableActionBubble") === "true";
  });
  const [editRoundOpen, setEditRoundOpen] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleChange = () => {
      setShowDraggableBubble(
        localStorage.getItem("draggableActionBubble") === "true",
      );
    };
    window.addEventListener("storage", handleChange);
    return () => window.removeEventListener("storage", handleChange);
  }, []);

  if (!m.isReady) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-[var(--felt-to)]">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-white/15 border-t-amber-300" />
        <p className="text-xs font-bold uppercase tracking-[0.22em] text-amber-300/80">
          Đang tải dữ liệu phòng...
        </p>
      </main>
    );
  }

  return (
    <>
      <main className="relative mx-auto flex w-full max-w-3xl flex-col gap-3 px-2 py-3 sm:px-4">
        <div className="relative z-10 flex flex-col gap-2">
        {m.isPaused && (
          <div className="flex items-center justify-center gap-2 rounded-2xl border border-amber-300/30 bg-amber-400/10 p-3 text-center text-sm font-bold text-amber-300 backdrop-blur">
            <Pause className="size-4 shrink-0" />
            Phiên chơi đang tạm dừng
          </div>
        )}
        {/* Header */}
        <section
          style={{
            background: heatBackground(m.totalScore),
          }}
          className="overflow-hidden rounded-[2rem] border border-white/15 bg-black/30 shadow-2xl shadow-black/40 ring-1 ring-inset ring-white/10 backdrop-blur-md dark:bg-black/50"
        >
          <div className="relative px-3 py-3.5 sm:px-4">
            {/* <div className="absolute -right-14 top-26 h-36 w-36 rounded-full bg-emerald-400/20 blur-3xl" />
            <div className="absolute -bottom-16 left-10 h-36 w-36 rounded-full bg-amber-400/10 blur-3xl" /> */}

            <div className="relative flex items-start justify-between gap-4">
              <div className="flex justify-between w-full">
                <h1 className="text-2xl font-black tracking-tight text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.45)] ml-2">
                  Ván <span className="text-amber-300">{m.currentRoundNo}</span>
                </h1>
                  <div className="flex items-center gap-1.5">
                    {m.isOwner && (
                      <Button
                        variant={m.isPaused ? "destructive" : "outline"}
                        size="sm"
                        onClick={m.togglePause}
                        title={
                          m.isPaused
                            ? "Tiếp tục phiên chơi"
                            : "Tạm dừng phiên chơi"
                        }
                        aria-label={
                          m.isPaused
                            ? "Tiếp tục phiên chơi"
                            : "Tạm dừng phiên chơi"
                        }
                        className="relative z-10 size-9 border-white/15 bg-white/[0.06] p-0 text-white/70 shadow-none hover:bg-white/15 hover:text-white sm:size-10"
                      >
                        {m.isPaused ? (
                          <Play className="size-4" />
                        ) : (
                          <Pause className="size-4" />
                        )}
                      </Button>
                    )}
                    {m.currentRoundId !== undefined && m.currentRoundNo > 1 && (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={m.isDeletingRound || m.isPaused}
                          onClick={() => setEditRoundOpen(true)}
                          title="Sửa ván trước"
                          aria-label="Sửa ván trước"
                          className="relative z-10 size-9 border-amber-300/40 bg-amber-400/15 p-0 text-amber-300 shadow-none hover:bg-amber-400/25 hover:text-amber-200 sm:size-10"
                        >
                          <Pencil className="size-4" />
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={m.isDeletingRound || m.isPaused}
                          onClick={() => m.setConfirmDeleteOpen(true)}
                          title="Xóa ván trước"
                          aria-label="Xóa ván trước"
                          className="relative z-10 size-9 border-red-400/40 bg-red-500/15 p-0 text-red-300 shadow-none hover:bg-red-500/25 hover:text-red-200 sm:size-10"
                        >
                          {m.isDeletingRound ? (
                            <Loader2 className="size-4 animate-spin" />
                          ) : (
                            <Trash className="size-4" />
                          )}
                        </Button>
                      </>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={m.handleReset}
                      title="Nhập lại ván này"
                      aria-label="Nhập lại ván này"
                      className="relative z-10 size-9 border-white/15 bg-white/[0.06] p-0 text-white/70 shadow-none hover:bg-white/15 hover:text-white sm:size-10"
                    >
                      <RotateCcw className="size-4" />
                    </Button>
                  </div>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2.5">
              {[
                {
                  key: "khap",
                  label: "Khạp",
                  icon: <Flame className="size-5" />,
                  textCls: "text-emerald-300",
                  value: m.accumulated.khap,
                  max: m.gameConfig.maxKhapAccumulate,
                },
                {
                  key: "sanh",
                  label: "Sảnh",
                  icon: <Spade className="size-5" />,
                  textCls: "text-amber-300",
                  value: m.accumulated.sanh,
                  max: m.gameConfig.maxSanhAccumulate,
                },
              ].map((it) => {
                return (
                  <div
                    key={it.key}
                    className="rounded-3xl border border-white/15 bg-white/[0.06] p-3 ring-1 ring-inset ring-white/10 backdrop-blur"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div
                          className={`flex items-center gap-1.5 text-sm font-black uppercase tracking-wider ${it.textCls}`}
                        >
                          {it.icon}
                          {it.label}
                        </div>
                        <div className="mt-1 flex items-end gap-1.5 leading-none">
                          <AccumValue
                            value={it.value}
                            className={`text-5xl font-black tracking-tight tabular-nums ${it.textCls} drop-shadow-[0_2px_8px_rgba(0,0,0,0.45)]`}
                          />
                          <span className="mb-1 text-sm font-bold text-white/60">
                            / {it.max}
                          </span>
                        </div>
                      </div>
                      <span className="inline-flex size-10 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15">
                        <span className={it.textCls}>{it.icon}</span>
                      </span>
                    </div>
                    <div
                      className="mt-2.5 flex gap-1"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={it.max}
                      aria-valuenow={it.value}
                      aria-label={`${it.label} tích lũy ${it.value}/${it.max}`}
                    >
                      {Array.from({ length: it.max }).map((_, i) => (
                        <div
                          key={i}
                          style={
                            i < it.value
                              ? { backgroundColor: PROGRESS_COLORS[i] }
                              : undefined
                          }
                          className={`h-2 flex-1 rounded-full transition-all duration-300 ${
                            i >= it.value ? "bg-white/10" : ""
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="my-3 grid grid-cols-4 gap-2">
              {m.sorted.map((player, index) => {
                const score = player.totalScore ?? 0;
                const delta = m.lastRoundDeltaByPlayer[player.playerId];
                const hasDelta = typeof delta === "number" && delta !== 0;
                const rankChange = m.rankChangeByPlayer[player.playerId] ?? 0;
                const snapPrevIdx = m.justSavedSnapshot?.prevOrder.indexOf(
                  player.playerId,
                );
                const justMoved =
                  m.justSavedSnapshot?.nextOrder[index] === player.playerId &&
                  typeof snapPrevIdx === "number" &&
                  snapPrevIdx >= 0 &&
                  snapPrevIdx !== index;
                const animUp = justMoved && (snapPrevIdx ?? 0) > index;
                return (
                  <div
                    key={`${player.playerId}-${m.justSavedSnapshot?.key ?? "idle"}`}
                    className={`relative flex flex-col items-center justify-center gap-0.5 overflow-visible rounded-2xl border px-1.5 py-2 text-center transition-all duration-300 ${m.scoreBoxClass(score)} ${
                      justMoved
                        ? animUp
                          ? "animate-[score-up_0.7s_ease-out]"
                          : "animate-[score-down_0.7s_ease-out]"
                        : ""
                    }`}
                  >
                    {hasDelta && (
                      <span
                        className={`absolute -right-1.5 -top-2 z-10 inline-flex items-center rounded-full px-2 py-0.5 text-xs font-black tabular-nums shadow-sm ring-1 ${
                          delta > 0
                            ? "bg-emerald-500/25 text-emerald-100 ring-emerald-300/30"
                            : "bg-red-500/25 text-red-100 ring-red-300/30"
                        }`}
                        title={`Ván trước: ${m.scoreFmt(delta)}`}
                      >
                        {m.scoreFmt(delta)}
                      </span>
                    )}
                    <div className="flex max-w-full items-center justify-center gap-0.5">
                      {rankChange !== 0 && (
                        <span
                          className={`shrink-0 text-[10px] font-black leading-none tabular-nums ${
                            rankChange > 0 ? "text-emerald-300" : "text-red-300"
                          }`}
                          title={
                            rankChange > 0
                              ? `Lên ${rankChange} hạng so với trước ván vừa chơi`
                              : `Xuống ${-rankChange} hạng so với trước ván vừa chơi`
                          }
                        >
                          {rankChange > 0 ? "▲" : "▼"}
                        </span>
                      )}
                      <span
                        className="min-w-0 truncate text-sm font-black uppercase tracking-wider text-white"
                        title={player.playerName}
                      >
                        {m.pShort(player.playerId)}
                      </span>
                    </div>
                    <span
                      className={`text-2xl font-black leading-tight tabular-nums sm:text-3xl ${
                        hasDelta && m.justSavedSnapshot
                          ? delta > 0
                            ? "animate-[score-plus_0.9s_ease-out]"
                            : "animate-[score-minus_0.9s_ease-out]"
                          : ""
                      }`}
                    >
                      {m.scoreFmt(score)}
                    </span>
                  </div>
                );
              })}
            </div>
            <style>{`
              @keyframes score-plus {
                0% { transform: translateY(6px) scale(1.25); opacity: 0.4; }
                35% { transform: translateY(-2px) scale(1.08); opacity: 1; }
                100% { transform: translateY(0) scale(1); opacity: 1; }
              }
              @keyframes score-minus {
                0% { transform: translateY(-6px) scale(1.25); opacity: 0.4; }
                35% { transform: translateY(2px) scale(1.08); opacity: 1; }
                100% { transform: translateY(0) scale(1); opacity: 1; }
              }
              @keyframes score-up {
                0% { transform: translateY(10px); }
                45% { transform: translateY(-4px); }
                100% { transform: translateY(0); }
              }
              @keyframes score-down {
                0% { transform: translateY(-10px); }
                45% { transform: translateY(4px); }
                100% { transform: translateY(0); }
              }
              @keyframes value-bump {
                0% { transform: scale(1.45); opacity: 0.4; }
                55% { transform: scale(0.96); opacity: 1; }
                100% { transform: scale(1); }
              }
            `}</style>
            <CircularTable3
              players={players}
              ranking={m.ranking}
              selectOrder={m.selectOrder}
              toggleSelect={m.toggleSelect}
              selectableIds={m.selectableIds}
              selectCounter={m.selectCounter}
              requiredSelections={m.requiredSelections}
              computedScores={m.computedScores}
              activeNhot={m.activeNhot}
              nhotCount={m.nhotCount}
              nhotterId={m.nhotterId}
              nhotVictimIds={m.nhotVictimIds}
              denForIds={m.denForIds}
              khapWinner={m.khapWinner}
              khapCount={m.khapCount}
              sanhWinner={m.sanhWinner}
              toggleKhapPlayer={m.toggleKhapPlayer}
              updateKhapCount={m.updateKhapCount}
              toggleSanhPlayer={m.toggleSanhPlayer}
              chatHeoList={m.chatHeoList}
              accumulated={m.accumulated}
              gameConfig={m.gameConfig}
              getRowMeta={m.getRowMeta}
              save={m.handleSave}
              disabledSaveButton={m.disabledSaveButton}
              isLoading={m.isSaving}
            />

            {!showDraggableBubble && (
              <div className="mx-1 mb-2 mt-4 grid grid-cols-2 gap-2.5">
                <Button
                  variant="outline"
                  size="lg"
                  className="relative z-10 h-11 gap-2 rounded-2xl border-amber-300/40 bg-amber-400/10 font-black text-sm text-amber-300 shadow-lg shadow-amber-500/10 hover:bg-amber-400/20 hover:text-amber-200"
                  onClick={() =>
                    m.confirmNhot ? m.resetNhot() : m.setExpandBonus(true)
                  }
                >
                  <Plus className="size-4" />
                  Nhốt bài
                </Button>
                <Button
                  variant="outline"
                  size="lg"
                  className="h-11 gap-2 rounded-2xl border-amber-300/40 bg-amber-400/10 font-black text-sm text-amber-300 shadow-lg shadow-amber-500/10 hover:bg-amber-400/20 hover:text-amber-200"
                  onClick={() => {
                    m.setShowChatHeo(true);
                    m.setShowChatHeoForm(true);
                  }}
                >
                  <Plus className="size-4" />
                  Chặt heo
                </Button>
              </div>
            )}
          </div>
        </section>

        {/* ── Nhốt bài (kết quả) ─────────────────────────── */}
        {m.expandBonus && (
          <NhotBaiResultCard
            nhotList={m.nhotList}
            confirmNhot={m.confirmNhot}
            gameConfig={m.gameConfig}
            players={players}
            pShort={m.pShort}
            nhotterId={m.nhotterId}
            nhotVictimIds={m.nhotVictimIds}
            nhotOthers={m.nhotOthers}
            denBaiLosses={m.denBaiLosses}
            nhotCount={m.nhotCount}
            onClose={m.closeNhotBai}
            onReset={m.resetNhot}
          />
        )}

        {/* ── Chặt heo (danh sách) ───────────────────────── */}
        {m.showChatHeo && (
          <ChatHeoListCard
            chatHeoList={m.chatHeoList}
            nhotVictimIds={m.nhotVictimIds}
            gameConfig={m.gameConfig}
            showChatHeoForm={m.showChatHeoForm}
            setShowChatHeo={m.setShowChatHeo}
            setShowChatHeoForm={m.setShowChatHeoForm}
            setChatHeoList={m.setChatHeoList}
            setChatForm={m.setChatForm}
            removeChatHeo={m.removeChatHeo}
            pShort={m.pShort}
          />
        )}
        </div>
      </main>

      <ChatHeoDialog
        open={m.showChatHeo && m.showChatHeoForm}
        onOpenChange={(o) => {
          m.setShowChatHeoForm(o);
          m.chatHeoList.length === 0 && m.setShowChatHeo(false);
        }}
        players={players}
        chatForm={m.chatForm}
        setChatForm={m.setChatForm}
        nhotVictimIds={m.nhotVictimIds}
        addChatHeo={m.addChatHeo}
        updateChatFormHeo={m.updateChatFormHeo}
        pShort={m.pShort}
      />

      <NhotBaiDialog
        open={m.expandBonus && !m.confirmNhot}
        onOpenChange={(o) => (o ? m.setExpandBonus(true) : m.closeNhotBai())}
        players={players}
        nhotForm={m.nhotForm}
        setNhotForm={m.setNhotForm}
        nhotFormVictimIds={m.nhotFormVictimIds}
        showDenBai={m.showDenBai}
        setShowDenBai={m.setShowDenBai}
        dennerId={m.dennerId}
        setDennerId={m.setDennerId}
        denForIds={m.denForIds}
        setDenForIds={m.setDenForIds}
        dennerCandidates={m.dennerCandidates}
        denForCandidates={m.denForCandidates}
        toggleNhotVictim={m.toggleNhotVictim}
        updateVictimHeo={m.updateVictimHeo}
        addNhot={m.addNhot}
        removeNhot={m.removeNhot}
        pShort={m.pShort}
      />
      {m.matchLoaderData.lastRound && (
        <EditLastRoundDialog
          open={editRoundOpen}
          onOpenChange={setEditRoundOpen}
          sessionCode={sessionCode!}
          players={players}
          lastRound={m.matchLoaderData.lastRound}
          gameConfig={m.gameConfig}
          isPaused={m.isPaused}
          onSaved={() => {
            setEditRoundOpen(false);
            // Reload loader để lần mở lại dialog có lastRound mới nhất.
            m.reloadMatchLoader();
          }}
        />
      )}
      {m.isDeletingRound && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-white/15 bg-black/40 px-6 py-5 shadow-2xl backdrop-blur">
            <Loader2 className="size-6 animate-spin text-amber-300" />
            <p className="text-sm font-semibold text-white/80">
              Đang xóa ván đấu...
            </p>
          </div>
        </div>
      )}
      {m.showBtnToTop && (
        <div className="fixed z-20 bottom-24 right-6">
          <Button
            variant="outline"
            size="icon"
            onClick={(e) => {
              e.stopPropagation();
              m.scrollToTop();
            }}
            className="border-white/20 bg-white/10 text-white shadow-xl backdrop-blur hover:bg-white/20 hover:text-white"
          >
            <ArrowUpIcon />
          </Button>
        </div>
      )}
      <AlertDialog
        open={m.confirmDeleteOpen}
        onOpenChange={m.setConfirmDeleteOpen}
      >
        <AlertDialogContent className="rounded-3xl border-white/15 bg-[var(--felt-to)] text-white ring-1 ring-inset ring-white/10">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-white">
              Xóa dữ liệu ván trước?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-white/65">
              Hành động này không thể hoàn tác. <br></br> Điểm số của ván trước
              sẽ bị xóa vĩnh viễn.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-white/20 bg-white/10 text-white hover:bg-white/20 hover:text-white">
              Hủy
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                m.deleteRound(m.currentRoundId!);
                m.setConfirmDeleteOpen(false);
              }}
              variant={"destructive"}
            >
              Xóa
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {showDraggableBubble && (
        <DraggableActionBubble
          onOpenNhotBai={() =>
            m.confirmNhot ? m.resetNhot() : m.setExpandBonus(true)
          }
          onOpenChatHeo={() => {
            m.setShowChatHeo(true);
            m.setShowChatHeoForm(true);
          }}
        />
      )}
    </>
  );
}
