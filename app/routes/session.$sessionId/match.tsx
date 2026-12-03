import { useParams, useLoaderData } from "react-router";
import type { Route } from "./+types/match";
import { useState, useEffect } from "react";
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
} from "lucide-react";
import { eq } from "drizzle-orm";
import { redirect } from "react-router";
import { db } from "~/db/client.server";
import { sessions } from "~/db/schema/sessions";
import { players, sessionTotals } from "~/db/schema";
import {
  deleteRound,
  getRoundMeta,
  saveRound,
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

  return { roundMeta, playerTotals };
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

    if (!createdBy || !payloadRaw) {
      return { error: "Thieu du lieu van dau", sessionCode };
    }

    let results: RoundResultInput[];
    try {
      results = JSON.parse(payloadRaw) as RoundResultInput[];
    } catch {
      return { error: "Du lieu van dau khong hop le", sessionCode };
    }

    const saved = await saveRound(sessionCode, createdBy, results);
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
    return { error: "Yeu cau khong hop le", sessionCode };
  }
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
      <main className="relative mx-auto flex w-full max-w-3xl flex-col px-2 py-2 sm:px-4">
        {/* ── Nền nhung bàn xanh Tiến Lên ── */}
        <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden rounded-3xl">
          <div className="absolute inset-0 bg-[radial-gradient(130%_100%_at_50%_0%,var(--felt-from)_0%,var(--felt-mid)_45%,var(--felt-to)_100%)]" />
          <div className="absolute right-[-8%] top-[22%] h-72 w-72 rounded-full bg-amber-400/10 blur-3xl" />
          <span className="absolute left-[2%] top-[6%] text-[6rem] font-black leading-none text-white/[0.04]">
            ♠
          </span>
          <span className="absolute right-[3%] top-[40%] rotate-12 text-[5rem] font-black leading-none text-white/[0.04]">
            ♥
          </span>
          <span className="absolute bottom-[6%] left-[6%] -rotate-12 text-[6rem] font-black leading-none text-white/[0.04]">
            ♦
          </span>
        </div>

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
          <div className="relative px-2 py-3">
            <div className="absolute -right-14 top-26 h-36 w-36 rounded-full bg-emerald-400/20 blur-3xl" />
            <div className="absolute -bottom-16 left-10 h-36 w-36 rounded-full bg-amber-400/10 blur-3xl" />

            <div className="relative flex items-start justify-between gap-4">
              <div className="flex justify-between w-full">
                <h1 className="text-2xl font-black tracking-tight text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.45)] ml-2">
                  Ván <span className="text-amber-300">{m.currentRoundNo}</span>
                </h1>
                <div className="flex gap-2">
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
                      className="relative z-10 h-9 gap-1.5 border-white/20 bg-white/10 text-xs font-bold text-white hover:bg-white/20 hover:text-white sm:h-10"
                    >
                      {m.isPaused ? (
                        <Play className="size-3.5" />
                      ) : (
                        <Pause className="size-3.5" />
                      )}
                    </Button>
                  )}
                  {m.currentRoundId !== undefined && m.currentRoundNo > 1 && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={m.isDeletingRound || m.isPaused}
                      onClick={() => m.setConfirmDeleteOpen(true)}
                      className="relative z-10 h-9 gap-1.5 border-white/20 bg-white/10 text-xs font-bold text-white hover:bg-white/20 hover:text-white sm:h-10"
                    >
                      {m.isDeletingRound ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <Trash className="size-3.5" />
                      )}
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={m.handleReset}
                    className="relative z-10 h-9 gap-1.5 border-white/20 bg-white/10 text-xs font-bold text-white hover:bg-white/20 hover:text-white sm:h-10"
                  >
                    <RotateCcw className="size-3.5" />
                  </Button>
                </div>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-4">
              <div className="overflow-hidden rounded-3xl border border-white/15 bg-white/[0.06] p-4 ring-1 ring-inset ring-white/10 backdrop-blur">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-emerald-300">
                      <Flame className="size-3.5" />
                      Khạp
                    </div>
                    <div className="mt-2 flex items-end gap-1">
                      <span className="text-4xl font-black tracking-tight text-emerald-300 drop-shadow-[0_2px_8px_rgba(0,0,0,0.45)]">
                        {m.accumulated.khap}
                      </span>
                      <span className="mb-1 text-xs font-semibold text-white/50">
                        / {m.gameConfig.maxKhapAccumulate}
                      </span>
                    </div>
                  </div>
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/10 text-emerald-300 ring-1 ring-white/15">
                    <Flame className="size-5" />
                  </div>
                </div>
                <div className="mt-4 grid grid-cols-10 gap-0.5">
                  {Array.from({ length: m.gameConfig.maxKhapAccumulate }).map(
                    (_, i) => (
                      <div
                        key={i}
                        style={{
                          ...(i < m.accumulated.khap
                            ? { backgroundColor: PROGRESS_COLORS[i] }
                            : {}),
                        }}
                        className={`h-2 rounded-full transition-all bg-white/10`}
                      />
                    ),
                  )}
                </div>
              </div>

              <div className="overflow-hidden rounded-3xl border border-white/15 bg-white/[0.06] p-4 ring-1 ring-inset ring-white/10 backdrop-blur">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-amber-300">
                      <Spade className="size-3.5" />
                      Sảnh
                    </div>
                    <div className="mt-2 flex items-end gap-1">
                      <span className="text-4xl font-black tracking-tight text-amber-300 drop-shadow-[0_2px_8px_rgba(0,0,0,0.45)]">
                        {m.accumulated.sanh}
                      </span>
                      <span className="mb-1 text-xs font-semibold text-white/50">
                        / {m.gameConfig.maxSanhAccumulate}
                      </span>
                    </div>
                  </div>
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/10 text-amber-300 ring-1 ring-white/15">
                    <Spade className="size-5" />
                  </div>
                </div>
                <div className="mt-4 grid grid-cols-10 gap-0.5">
                  {Array.from({ length: m.gameConfig.maxSanhAccumulate }).map(
                    (_, i) => (
                      <div
                        key={i}
                        style={{
                          ...(i < m.accumulated.sanh
                            ? { backgroundColor: PROGRESS_COLORS[i] }
                            : {}),
                        }}
                        className={`h-2 rounded-full transition-all bg-white/10`}
                      />
                    ),
                  )}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-4 gap-2 my-3">
              {m.sorted.map((player, index) => {
                const score = player.totalScore ?? 0;
                return (
                  <div
                    key={player.playerId}
                    className={`flex flex-col items-center justify-center gap-1 rounded-2xl border p-2 text-center transition-colors ${m.scoreBoxClass(score)}`}
                  >
                    <span className="text-xs tracking-wider font-black uppercase text-white/85">
                      {m.pShort(player.playerId)}
                    </span>
                    <span className="text-xl font-black tabular-nums">
                      {m.scoreFmt(score)}
                    </span>
                  </div>
                );
              })}
            </div>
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
                  className="h-11 gap-2 rounded-2xl border-amber-300/40 bg-amber-400/10 font-black text-sm text-amber-300 shadow-lg shadow-amber-500/10 hover:bg-amber-400/20 hover:text-amber-200"
                  onClick={() => m.setExpandBonus(true)}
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
          onOpenNhotBai={() => m.setExpandBonus(true)}
          onOpenChatHeo={() => {
            m.setShowChatHeo(true);
            m.setShowChatHeoForm(true);
          }}
        />
      )}
    </>
  );
}
