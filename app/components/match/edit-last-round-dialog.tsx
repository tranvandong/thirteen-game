import { useEffect, useMemo, useState } from "react";
import { useFetcher } from "react-router";
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Flame,
  Loader2,
  Lock,
  Minus,
  Pencil,
  PiggyBank,
  Plus,
  Scissors,
  Sparkles,
  Trash,
  X,
} from "lucide-react";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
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
import { cn } from "~/lib/utils";
import {
  buildPigCounts,
  computeDenBaiLosses,
  computedScoresHelper,
  reRanking,
} from "~/helpers/match.helper";
import type {
  ChatHeo,
  GameConfigs,
  HeoType,
  LastRoundInfo,
  NhotBai,
  VictimHeo,
} from "~/types/match.type";
import { ChatHeoDialog } from "./chatheo-dialog";
import { NhotBaiDialog } from "./nhotbai-dialog";
import { addToast } from "~/stores/useToastStore";

const RANK_LABELS = ["Nhất", "Nhì", "Ba", "Tư"];
const RANK_COLORS = [
  "from-yellow-300 to-amber-500 text-amber-950",
  "from-emerald-300 to-emerald-500 text-emerald-950",
  "from-slate-200 to-slate-400 text-slate-950",
  "from-rose-300 to-red-500 text-white",
];

const fmt = (v: number) => (v > 0 ? `+${v}` : `${v}`);

interface EditPlayer {
  id: string;
  name: string;
}

interface EditState {
  ranking: string[]; // thứ tự hiển thị/Hạng, index 0 = nhất
  khapWinner: string | null;
  khapCount: number;
  sanhWinner: string | null;
  chatHeoList: ChatHeo[];
  nhot: NhotBai | null;
  // Legacy: phần heo/nhốt đóng băng → offset cố định theo người
  frozenOffset: Record<string, number>;
}

export interface EditLastRoundDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null = chưa có ván / đang tải */
  lastRound: LastRoundInfo | null;
  players: EditPlayer[];
  gameConfig: GameConfigs;
  /** Tổng điểm hiện tại theo playerId (đã gồm ván đang sửa) — để hiện diff footer */
  totalsByPlayer: Record<string, number>;
  sessionCode: string;
  currentParticipantId?: string;
  isPaused?: boolean;
  onSaved?: () => void;
  pShort: (id: string) => string;
}

export function EditLastRoundDialog({
  open,
  onOpenChange,
  lastRound,
  players,
  gameConfig,
  totalsByPlayer,
  sessionCode,
  currentParticipantId,
  isPaused,
  onSaved,
  pShort,
}: EditLastRoundDialogProps) {
  const fetcher = useFetcher<{ success?: boolean; error?: string }>();
  const isSaving = fetcher.state !== "idle";

  const [state, setState] = useState<EditState | null>(null);
  const [originalScores, setOriginalScores] = useState<Record<string, number>>(
    {},
  );
  const [showNhotDialog, setShowNhotDialog] = useState(false);
  const [showChatHeoDialog, setShowChatHeoDialog] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [serverError, setServerError] = useState<string>("");

  // ── Form nhốt cục bộ (điền sẵn từ ván) ────────────────────
  const [nhotForm, setNhotForm] = useState<{
    nhotterId: string;
    victims: VictimHeo[];
  }>({ nhotterId: "", victims: [] });
  const [showDenBai, setShowDenBai] = useState(false);
  const [dennerId, setDennerId] = useState<string | null>(null);
  const [denForIds, setDenForIds] = useState<string[]>([]);

  const [chatForm, setChatForm] = useState<{
    chatterId: string;
    victimId: string;
    heo: { do: number; den: number };
  }>({ chatterId: "", victimId: "", heo: { do: 0, den: 0 } });

  const isLegacy = !!lastRound && !lastRound.detail;

  // Khởi tạo state mỗi lần mở dialog
  useEffect(() => {
    if (!open || !lastRound || state) return;

    const original: Record<string, number> = {};
    lastRound.results.forEach((r) => {
      original[r.playerId] = r.score;
    });
    setOriginalScores(original);

    if (lastRound.detail) {
      const d = lastRound.detail;
      setState({
        ranking: [...d.ranking],
        khapWinner: d.khapWinnerId ?? null,
        khapCount: d.khapCount ?? 0,
        sanhWinner: d.sanhWinnerId ?? null,
        chatHeoList: (d.chatHeoList ?? []).map((c) => ({ ...c })),
        nhot: d.nhot ? { ...d.nhot, victims: d.nhot.victims.map((v) => ({ ...v })) } : null,
        frozenOffset: {},
      });
    } else {
      // Legacy: dựng từ results đã lưu, phần heo/nhốt đóng băng bằng offset
      const ranking = [...lastRound.results]
        .sort((a, b) => a.rank - b.rank)
        .map((r) => r.playerId);
      const allIds = players.map((p) => p.id);
      for (const p of players) if (!ranking.includes(p.id)) ranking.push(p.id);

      const accumKhap = lastRound.accumulatedKhap || 1;
      const accumSanh = lastRound.accumulatedSanh || 1;
      const khapWinnerResult = lastRound.results.find((r) => r.khapNo > 0);
      const sanhWinnerResult = lastRound.results.find((r) => r.sanhNo > 0);
      const khapWinner = khapWinnerResult?.playerId ?? null;
      const khapCount = khapWinner
        ? Math.max(1, Math.round(khapWinnerResult!.khapNo / accumKhap))
        : 0;
      const sanhWinner = sanhWinnerResult?.playerId ?? null;

      // Tính điểm "sạch" (chỉ hạng + khạp + sảnh), offset = điểm gốc − điểm sạch
      const clean = computedScoresHelper({
        players: players as any,
        ranking,
        activeNhot: null,
        gameConfig,
        nhotCount: 0,
        nhotterId: null,
        nhotVictimIds: [],
        nhotOthers: [],
        khapWinner,
        khapCount,
        sanhWinner,
        chatHeoList: [],
        accumulated: { khap: accumKhap, sanh: accumSanh },
        denBaiLosses: {},
      });
      const frozenOffset: Record<string, number> = {};
      for (const pid of allIds) {
        frozenOffset[pid] = (original[pid] ?? 0) - (clean[pid] ?? 0);
      }

      setState({
        ranking,
        khapWinner,
        khapCount,
        sanhWinner,
        chatHeoList: [],
        nhot: null,
        frozenOffset,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, lastRound]);

  // Reset khi đóng hoàn toàn
  useEffect(() => {
    if (!open) {
      setState(null);
      setServerError("");
      setShowNhotDialog(false);
      setShowChatHeoDialog(false);
      setOriginalScores({});
    }
  }, [open]);

  // ── Tính điểm trực tiếp ───────────────────────────────────
  const derived = useMemo(() => {
    if (!state || !lastRound) return null;
    const activeNhot = state.nhot;
    const nhotCount = activeNhot ? activeNhot.victims.length : 0;
    const nhotterId = activeNhot?.nhotterId ?? null;
    const nhotVictimIds = activeNhot?.victims.map((v) => v.victimId) ?? [];
    const nhotOthers = players
      .map((p) => p.id)
      .filter((id) => id !== nhotterId && !nhotVictimIds.includes(id));

    // Thứ hạng hiển thị: áp dụng ràng buộc nhốt (nhotter trên cùng...)
    let ranking = state.ranking;
    if (activeNhot) {
      const others = ranking.filter((id) => nhotOthers.includes(id));
      ranking = [nhotterId!, ...others, ...nhotVictimIds];
    }

    const denBaiLosses = computeDenBaiLosses(
      activeNhot,
      gameConfig,
      players.length,
    );

    const scores = computedScoresHelper({
      players: players as any,
      ranking,
      activeNhot,
      gameConfig,
      nhotCount,
      nhotterId,
      nhotVictimIds,
      nhotOthers,
      khapWinner: state.khapWinner,
      khapCount: state.khapCount,
      sanhWinner: state.sanhWinner,
      chatHeoList: state.chatHeoList,
      accumulated: {
        khap: lastRound.accumulatedKhap || 1,
        sanh: lastRound.accumulatedSanh || 1,
      },
      denBaiLosses,
    });

    // Cộng offset đóng băng (ván cũ)
    for (const pid of Object.keys(state.frozenOffset)) {
      scores[pid] = (scores[pid] ?? 0) + state.frozenOffset[pid];
    }

    return { scores, ranking, activeNhot, nhotCount, nhotterId, nhotVictimIds, nhotOthers, denBaiLosses };
  }, [state, lastRound, players, gameConfig]);

  // Có thay đổi so với bản gốc?
  const isDirty = useMemo(() => {
    if (!state || !derived) return false;
    return players.some(
      (p) => (derived.scores[p.id] ?? 0) !== (originalScores[p.id] ?? 0),
    );
  }, [state, derived, originalScores, players]);

  const playerById = (id: string) => players.find((p) => p.id === id);

  // ── Đổi thứ hạng ──────────────────────────────────────────
  const canSwap = (index: number, dir: -1 | 1) => {
    if (!state || !derived) return false;
    const target = index + dir;
    if (target < 0 || target >= derived.ranking.length) return false;
    if (!derived.activeNhot) return true;
    // Có nhốt: nhotter cố định đầu, victim cố định cuối
    const a = derived.ranking[index];
    const b = derived.ranking[target];
    const fixed = (id: string) =>
      id === derived.nhotterId || derived.nhotVictimIds.includes(id);
    return !(fixed(a) && fixed(b)) && !fixed(a) && target > 0 && target < derived.ranking.length - (derived.nhotCount === 2 ? 1 : derived.nhotCount === 1 ? 1 : 0) ? true : !(fixed(a) || fixed(b));
  };

  const swap = (index: number, dir: -1 | 1) => {
    if (!state || !canSwap(index, dir)) return;
    const next = [...derived!.ranking];
    [next[index], next[index + dir]] = [next[index + dir], next[index]];
    setState((s) => (s ? { ...s, ranking: next } : s));
  };

  // ── Kết quả gửi sau khi lưu ───────────────────────────────
  useEffect(() => {
    if (fetcher.state !== "idle") return;
    if (!fetcher.data) return;
    if (fetcher.data.success) {
      addToast({ title: `Đã sửa ván ${lastRound?.roundNo ?? ""}`, duration: 3500, icon: "success" });
      onOpenChange(false);
      onSaved?.();
    } else if (fetcher.data.error) {
      setServerError(fetcher.data.error);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetcher.state, fetcher.data]);

  const handleSave = () => {
    if (!state || !derived || !lastRound || !isDirty || isSaving) return;
    setServerError("");

    const pigCounts = buildPigCounts(
      players.map((p) => p.id),
      state.chatHeoList,
      derived.activeNhot,
    );
    const rankingMap = reRanking(derived.ranking, derived.activeNhot);

    const accumKhap = lastRound.accumulatedKhap || 1;
    const accumSanh = lastRound.accumulatedSanh || 1;

    const results = players.map((player) => ({
      playerId: player.id,
      rank: rankingMap.get(player.id) ?? 0,
      score: derived.scores[player.id] ?? 0,
      khapno: state.khapWinner
        ? state.khapWinner === player.id
          ? accumKhap * state.khapCount
          : -(accumKhap * state.khapCount)
        : 0,
      sanhno: state.sanhWinner
        ? state.sanhWinner === player.id
          ? accumSanh
          : -accumSanh
        : 0,
      blackPigNo: pigCounts[player.id]?.black ?? 0,
      redPigNo: pigCounts[player.id]?.red ?? 0,
      nhotterId: derived.activeNhot?.nhotterId ?? "",
    }));

    const detail = {
      ranking: derived.ranking,
      khapWinnerId: state.khapWinner,
      khapCount: state.khapCount,
      sanhWinnerId: state.sanhWinner,
      chatHeoList: state.chatHeoList,
      nhot: derived.activeNhot,
    };

    fetcher.submit(
      {
        intent: "edit-round",
        roundId: lastRound.roundId,
        payload: JSON.stringify(results),
        detail: JSON.stringify(detail),
      },
      { method: "post" },
    );
  };

  const requestClose = () => {
    if (isDirty && !isSaving) {
      setConfirmDiscard(true);
    } else {
      onOpenChange(false);
    }
  };

  // ── Nhốt bài (form cục bộ) ────────────────────────────────
  const nhotFormVictimIds = useMemo(
    () => nhotForm.victims.map((v) => v.victimId),
    [nhotForm.victims],
  );
  const dennerCandidates = useMemo(
    () =>
      players
        .map((p) => p.id)
        .filter((id) => id !== nhotForm.nhotterId && nhotFormVictimIds.includes(id)),
    [players, nhotForm.nhotterId, nhotFormVictimIds],
  );
  const denForCandidates = useMemo(() => {
    if (!dennerId) return nhotFormVictimIds;
    return nhotFormVictimIds.filter((id) => id !== dennerId);
  }, [dennerId, nhotFormVictimIds]);

  const toggleNhotVictim = (pid: string) => {
    setNhotForm((prev) => {
      const exists = prev.victims.find((v) => v.victimId === pid);
      const nextVictims = exists
        ? prev.victims.filter((v) => v.victimId !== pid)
        : [...prev.victims, { victimId: pid, heo: { do: 0, den: 0 } }];
      return { ...prev, victims: nextVictims };
    });
  };
  const updateVictimHeo = (victimId: string, type: HeoType, delta: number) => {
    setNhotForm((prev) => ({
      ...prev,
      victims: prev.victims.map((v) =>
        v.victimId === victimId
          ? {
              ...v,
              heo: {
                ...(v.heo ?? { do: 0, den: 0 }),
                [type]: Math.max(0, (v.heo?.[type] ?? 0) + delta),
              },
            }
          : v,
      ),
    }));
  };

  const openNhotDialog = () => {
    if (state?.nhot) {
      setNhotForm({
        nhotterId: state.nhot.nhotterId,
        victims: state.nhot.victims.map((v) => ({ ...v, heo: { ...(v.heo ?? { do: 0, den: 0 }) } })),
      });
      setDennerId(state.nhot.dennerId ?? null);
      setDenForIds(state.nhot.denForIds ?? []);
      setShowDenBai(!!state.nhot.dennerId);
    } else {
      setNhotForm({ nhotterId: "", victims: [] });
      setShowDenBai(false);
      setDennerId(null);
      setDenForIds([]);
    }
    setShowNhotDialog(true);
  };

  const confirmNhotForm = () => {
    if (!nhotForm.nhotterId || nhotForm.victims.length === 0) return;
    const nextNhot: NhotBai = {
      id: state?.nhot?.id ?? `nh-${Date.now()}`,
      nhotterId: nhotForm.nhotterId,
      victims: nhotForm.victims,
      dennerId: showDenBai ? (dennerId ?? undefined) : undefined,
      denForIds: showDenBai && dennerId ? denForIds.filter((id) => id !== dennerId) : [],
    };
    setState((s) => {
      if (!s) return s;
      // Khi có nhốt mới: đưa nhotter lên đầu, nạn nhân xuống cuối
      const others = s.ranking.filter(
        (id) => id !== nextNhot.nhotterId && !nextNhot.victims.some((v) => v.victimId === id),
      );
      return {
        ...s,
        nhot: nextNhot,
        ranking: [nextNhot.nhotterId, ...others, ...nextNhot.victims.map((v) => v.victimId)],
      };
    });
    setShowNhotDialog(false);
  };

  const removeNhot = () => {
    setState((s) => (s ? { ...s, nhot: null } : s));
    setShowNhotDialog(false);
  };

  // ── Chặt heo cục bộ ───────────────────────────────────────
  const updateChatFormHeo = (type: HeoType, delta: number) => {
    setChatForm((f) => ({ ...f, heo: { ...f.heo, [type]: Math.max(0, f.heo[type] + delta) } }));
  };
  const addChatHeo = () => {
    if (!chatForm.chatterId || !chatForm.victimId || chatForm.chatterId === chatForm.victimId) return;
    if (chatForm.heo.do === 0 && chatForm.heo.den === 0) return;
    setState((s) =>
      s
        ? {
            ...s,
            chatHeoList: [
              ...s.chatHeoList,
              {
                id: `ch-${Date.now()}`,
                chatterId: chatForm.chatterId,
                chatterName: playerById(chatForm.chatterId)?.name ?? "",
                victimId: chatForm.victimId,
                victimName: playerById(chatForm.victimId)?.name ?? "",
                heo: { ...chatForm.heo },
              },
            ],
          }
        : s,
    );
    setChatForm({ chatterId: "", victimId: "", heo: { do: 0, den: 0 } });
    setShowChatHeoDialog(false);
  };

  const nhotVictimIds = derived?.nhotVictimIds ?? [];

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          if (!o) requestClose();
          else onOpenChange(true);
        }}
      >
        <DialogContent className="flex max-h-[92dvh] w-[calc(100vw-1rem)] flex-col gap-0 overflow-hidden rounded-[2rem] border-white/15 bg-[var(--felt-to)] p-0 text-white ring-1 ring-inset ring-white/10 sm:max-w-md">
          <DialogHeader className="shrink-0 flex-row items-center gap-3 space-y-0 px-4 py-4 text-left">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-400/15 text-amber-300 ring-1 ring-amber-300/25">
              <Pencil className="size-5" />
            </div>
            <div className="min-w-0 flex-1">
              <DialogTitle className="truncate text-sm font-black text-white">
                Sửa ván {lastRound?.roundNo ?? ""}
              </DialogTitle>
              <DialogDescription className="text-xs text-white/55">
                Thay đổi sẽ cập nhật điểm cho cả phòng
              </DialogDescription>
            </div>
            <button
              type="button"
              aria-label="Đóng"
              onClick={requestClose}
              className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white/80 ring-1 ring-white/15 transition hover:bg-white/20"
            >
              <X className="size-4" />
            </button>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto px-4 pb-4">
            {!lastRound ? (
              <p className="py-8 text-center text-sm font-semibold text-white/60">
                Chưa có ván nào để sửa.
              </p>
            ) : !state || !derived ? (
              <div className="flex items-center justify-center gap-2 py-10 text-white/70">
                <Loader2 className="size-5 animate-spin" />
                <span className="text-sm font-semibold">Đang tải ván…</span>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                {isLegacy && (
                  <div className="flex gap-2 rounded-2xl border border-amber-300/30 bg-amber-400/10 p-3 text-xs leading-5 text-amber-100/90">
                    <AlertCircle className="mt-0.5 size-4 shrink-0 text-amber-300" />
                    <span>
                      Ván này được lưu trước tính năng sửa chi tiết. Bạn vẫn sửa được
                      thứ hạng, khạp và sảnh; phần chặt heo / nhốt được giữ nguyên như cũ.
                    </span>
                  </div>
                )}

                {serverError && (
                  <div className="rounded-2xl border border-red-400/40 bg-red-500/15 p-3 text-xs font-semibold text-red-200">
                    {serverError}
                  </div>
                )}

                {!lastRound ? null : (
                  <>
                {/* ── 4 card người chơi theo thứ hạng ── */}
                <div className="flex flex-col gap-2">
                  {derived.ranking.map((pid, idx) => {
                    const player = playerById(pid);
                    const score = derived.scores[pid] ?? 0;
                    const orig = originalScores[pid] ?? 0;
                    const changed = score !== orig;
                    const isKhapWinner = state.khapWinner === pid;
                    const isSanhWinner = state.sanhWinner === pid;

                    let tag: string | null = null;
                    if (derived.activeNhot) {
                      if (pid === derived.nhotterId) tag = "Nhốt";
                      else if (derived.activeNhot.dennerId === pid) tag = "Đền";
                      else if (derived.activeNhot.denForIds?.includes(pid)) tag = "Được đền";
                      else if (derived.nhotVictimIds.includes(pid)) tag = "Bị nhốt";
                    }

                    return (
                      <div
                        key={pid}
                        className={cn(
                          "rounded-3xl border p-3 transition-all duration-300",
                          changed
                            ? "border-amber-300/50 bg-amber-400/[0.08]"
                            : "border-white/15 bg-white/[0.06]",
                        )}
                      >
                        <div className="flex items-center gap-3">
                          {/* Badge hạng + nút đổi hạng */}
                          <div className="flex shrink-0 flex-col items-center gap-1">
                            <button
                              type="button"
                              aria-label="Lên hạng"
                              disabled={!canSwap(idx, -1)}
                              onClick={() => swap(idx, -1)}
                              className="flex size-7 items-center justify-center rounded-lg bg-white/10 text-white transition hover:bg-white/20 disabled:opacity-25"
                            >
                              <ChevronUp className="size-4" />
                            </button>
                            <span
                              className={cn(
                                "flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br text-sm font-black shadow-sm",
                                RANK_COLORS[idx] ?? RANK_COLORS[3],
                              )}
                              title={`Hạng ${RANK_LABELS[idx] ?? idx + 1}`}
                            >
                              {idx + 1}
                            </span>
                            <button
                              type="button"
                              aria-label="Xuống hạng"
                              disabled={!canSwap(idx, 1)}
                              onClick={() => swap(idx, 1)}
                              className="flex size-7 items-center justify-center rounded-lg bg-white/10 text-white transition hover:bg-white/20 disabled:opacity-25"
                            >
                              <ChevronDown className="size-4" />
                            </button>
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="truncate text-base font-black uppercase tracking-wide text-white">
                                {player?.name ?? pid}
                              </p>
                              <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white/70">
                                {RANK_LABELS[idx] ?? `Hạng ${idx + 1}`}
                              </span>
                              {tag && (
                                <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rose-300 ring-1 ring-rose-400/30">
                                  {tag}
                                </span>
                              )}
                            </div>

                            {/* Nút khạp / sảnh */}
                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                aria-pressed={isKhapWinner}
                                onClick={() =>
                                  setState((s) =>
                                    s
                                      ? {
                                          ...s,
                                          khapWinner: isKhapWinner ? null : pid,
                                          khapCount: isKhapWinner
                                            ? 0
                                            : Math.max(1, s.khapCount),
                                        }
                                      : s,
                                  )
                                }
                                className={cn(
                                  "inline-flex h-8 items-center gap-1 rounded-xl border px-2.5 text-xs font-black transition",
                                  isKhapWinner
                                    ? "border-emerald-300 bg-emerald-400 text-emerald-950 shadow-md shadow-emerald-500/30"
                                    : "border-emerald-300/30 bg-emerald-400/10 text-emerald-200 hover:bg-emerald-400/20",
                                )}
                              >
                                <Flame className="size-3.5" />
                                Khạp
                              </button>
                              {isKhapWinner && (
                                <span className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-black/25 px-1.5 py-1">
                                  <button
                                    type="button"
                                    aria-label="Bớt khạp"
                                    onClick={() =>
                                      setState((s) =>
                                        s
                                          ? {
                                              ...s,
                                              khapCount: Math.max(0, s.khapCount - 1),
                                              khapWinner:
                                                s.khapCount - 1 <= 0 ? null : s.khapWinner,
                                            }
                                          : s,
                                      )
                                    }
                                    className="flex size-6 items-center justify-center rounded-lg bg-white/10 font-black text-white hover:bg-white/20"
                                  >
                                    <Minus className="size-3.5" />
                                  </button>
                                  <span className="w-5 text-center text-sm font-black tabular-nums text-white">
                                    {state.khapCount}
                                  </span>
                                  <button
                                    type="button"
                                    aria-label="Thêm khạp"
                                    onClick={() =>
                                      setState((s) =>
                                        s
                                          ? {
                                              ...s,
                                              khapCount: Math.min(
                                                gameConfig.maxKhapAccumulate,
                                                s.khapCount + 1,
                                              ),
                                            }
                                          : s,
                                      )
                                    }
                                    className="flex size-6 items-center justify-center rounded-lg bg-white/10 font-black text-white hover:bg-white/20"
                                  >
                                    <Plus className="size-3.5" />
                                  </button>
                                </span>
                              )}
                              <button
                                type="button"
                                aria-pressed={isSanhWinner}
                                onClick={() =>
                                  setState((s) =>
                                    s
                                      ? {
                                          ...s,
                                          sanhWinner: isSanhWinner ? null : pid,
                                        }
                                      : s,
                                  )
                                }
                                className={cn(
                                  "inline-flex h-8 items-center gap-1 rounded-xl border px-2.5 text-xs font-black transition",
                                  isSanhWinner
                                    ? "border-amber-300 bg-amber-400 text-amber-950 shadow-md shadow-amber-500/30"
                                    : "border-amber-300/30 bg-amber-400/10 text-amber-200 hover:bg-amber-400/20",
                                )}
                              >
                                <Sparkles className="size-3.5" />
                                Sảnh
                              </button>
                            </div>
                          </div>

                          {/* Điểm ván */}
                          <div className="shrink-0 text-right">
                            <p
                              className={cn(
                                "text-2xl font-black tabular-nums leading-none",
                                score > 0
                                  ? "text-emerald-300"
                                  : score < 0
                                    ? "text-red-300"
                                    : "text-white/60",
                              )}
                            >
                              {fmt(score)}
                            </p>
                            {changed && (
                              <p className="mt-1 text-[11px] font-bold tabular-nums text-amber-300">
                                gốc {fmt(orig)}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* ── Section Chặt heo ── */}
                <section className="rounded-3xl border border-white/15 bg-white/[0.05] p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h3 className="flex items-center gap-1.5 text-xs font-black uppercase tracking-[0.18em] text-red-300">
                      <Scissors className="size-4" />
                      Chặt heo
                    </h3>
                    {!isLegacy && (
                      <button
                        type="button"
                        onClick={() => setShowChatHeoDialog(true)}
                        className="inline-flex h-8 items-center gap-1 rounded-xl border border-red-300/30 bg-red-500/10 px-2.5 text-xs font-black text-red-200 transition hover:bg-red-500/20"
                      >
                        <Plus className="size-3.5" />
                        Thêm lượt
                      </button>
                    )}
                  </div>

                  {isLegacy ? (
                    <div className="flex flex-col gap-1">
                      {players.map((p) => {
                        const res = lastRound.results.find((r) => r.playerId === p.id);
                        const red = res?.redPigNo ?? 0;
                        const black = res?.blackPigNo ?? 0;
                        if (!red && !black) return null;
                        return (
                          <p key={p.id} className="text-xs font-semibold text-white/70">
                            <span className="font-black text-white">{pShort(p.id)}</span>:{" "}
                            {red !== 0 && `heo đỏ ${red > 0 ? `+${red}` : red} `}
                            {black !== 0 && `heo đen ${black > 0 ? `+${black}` : black}`}
                            <span className="text-white/40"> (giữ nguyên)</span>
                          </p>
                        );
                      })}
                      {players.every((p) => {
                        const res = lastRound.results.find((r) => r.playerId === p.id);
                        return !(res?.redPigNo || res?.blackPigNo);
                      }) && (
                        <p className="text-xs font-semibold text-white/50">Không có chặt heo ở ván này.</p>
                      )}
                    </div>
                  ) : state.chatHeoList.length === 0 ? (
                    <p className="text-xs font-semibold text-white/50">
                      Chưa có lượt chặt heo nào.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {state.chatHeoList.map((c) => (
                        <div
                          key={c.id}
                          className="rounded-2xl border border-white/10 bg-black/25 px-3 py-2"
                        >
                          <div className="flex items-center gap-2">
                            <p className="min-w-0 flex-1 truncate text-sm font-bold text-white">
                              <span className="text-amber-300">{pShort(c.chatterId)}</span>{" "}
                              <Scissors className="inline size-3.5 text-white/50" />{" "}
                              <span className="text-red-300">{pShort(c.victimId)}</span>
                            </p>
                            <button
                              type="button"
                              aria-label="Xoá lượt chặt heo"
                              onClick={() =>
                                setState((s) =>
                                  s
                                    ? { ...s, chatHeoList: s.chatHeoList.filter((x) => x.id !== c.id) }
                                    : s,
                                )
                              }
                              className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-red-500/15 text-red-300 transition hover:bg-red-500/25"
                            >
                              <Trash className="size-3.5" />
                            </button>
                          </div>
                          <div className="mt-2 flex gap-2">
                            {(["do", "den"] as HeoType[]).map((t) => (
                              <div
                                key={t}
                                className="flex flex-1 items-center justify-between gap-1 rounded-xl border border-white/10 bg-white/[0.05] px-2 py-1.5"
                              >
                                <span
                                  className={cn(
                                    "flex items-center gap-1 text-[11px] font-black",
                                    t === "den" ? "text-neutral-900" : "text-white",
                                  )}
                                >
                                  <span
                                    className={cn(
                                      "rounded-full p-1",
                                      t === "den" ? "bg-neutral-200" : "bg-red-500 text-white",
                                      c.heo[t] > 0 ? "" : "opacity-50",
                                    )}
                                  >
                                    <PiggyBank className="size-3.5" />
                                  </span>
                                  <span className="text-white/70">{t === "do" ? "Đỏ" : "Đen"}</span>
                                </span>
                                <span className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    aria-label={`Bớt heo ${t === "do" ? "đỏ" : "đen"}`}
                                    onClick={() =>
                                      setState((s) =>
                                        s
                                          ? {
                                              ...s,
                                              chatHeoList: s.chatHeoList.map((x) =>
                                                x.id === c.id
                                                  ? { ...x, heo: { ...x.heo, [t]: Math.max(0, x.heo[t] - 1) } }
                                                  : x,
                                              ),
                                            }
                                          : s,
                                      )
                                    }
                                    className="flex size-7 items-center justify-center rounded-full bg-white/10 font-black text-white transition hover:bg-white/20"
                                  >
                                    <Minus className="size-3.5" />
                                  </button>
                                  <span className="w-4 text-center text-sm font-black tabular-nums text-white">
                                    {c.heo[t]}
                                  </span>
                                  <button
                                    type="button"
                                    aria-label={`Thêm heo ${t === "do" ? "đỏ" : "đen"}`}
                                    onClick={() =>
                                      setState((s) =>
                                        s
                                          ? {
                                              ...s,
                                              chatHeoList: s.chatHeoList.map((x) =>
                                                x.id === c.id
                                                  ? { ...x, heo: { ...x.heo, [t]: x.heo[t] + 1 } }
                                                  : x,
                                              ),
                                            }
                                          : s,
                                      )
                                    }
                                    className="flex size-7 items-center justify-center rounded-full bg-white/10 font-black text-white transition hover:bg-white/20"
                                  >
                                    <Plus className="size-3.5" />
                                  </button>
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* ── Section Nhốt bài ── */}
                <section className="rounded-3xl border border-white/15 bg-white/[0.05] p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h3 className="flex items-center gap-1.5 text-xs font-black uppercase tracking-[0.18em] text-rose-300">
                      <Lock className="size-4" />
                      Nhốt bài
                    </h3>
                    {!isLegacy && (
                      <div className="flex gap-1.5">
                        {derived.activeNhot && (
                          <button
                            type="button"
                            onClick={() => setState((s) => (s ? { ...s, nhot: null } : s))}
                            className="inline-flex h-8 items-center gap-1 rounded-xl border border-white/20 bg-white/10 px-2.5 text-xs font-black text-white/80 transition hover:bg-white/20"
                          >
                            <X className="size-3.5" />
                            Bỏ nhốt
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={openNhotDialog}
                          className="inline-flex h-8 items-center gap-1 rounded-xl border border-rose-300/30 bg-rose-500/10 px-2.5 text-xs font-black text-rose-200 transition hover:bg-rose-500/20"
                        >
                          {derived.activeNhot ? (
                            <>
                              <Pencil className="size-3.5" /> Sửa nhốt
                            </>
                          ) : (
                            <>
                              <Plus className="size-3.5" /> Thêm nhốt
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </div>

                  {isLegacy ? (
                    <p className="text-xs font-semibold leading-5 text-white/70">
                      {lastRound.hadNhot
                        ? "Ván cũ có nhốt bài — phần này được giữ nguyên, không sửa được chi tiết người nhốt / người bị nhốt / đền bài."
                        : "Ván này không có nhốt bài (giữ nguyên)."}
                    </p>
                  ) : derived.activeNhot ? (
                    <div className="rounded-2xl border border-rose-400/25 bg-rose-500/[0.08] p-3 text-sm">
                      <p className="font-black text-white">
                        <span className="text-amber-300">{pShort(derived.activeNhot.nhotterId)}</span>{" "}
                        nhốt{" "}
                        {derived.activeNhot.victims
                          .map((v) => pShort(v.victimId))
                          .join(", ")}
                      </p>
                      <div className="mt-1.5 flex flex-col gap-0.5 text-xs font-semibold text-white/70">
                        {derived.activeNhot.victims.map((v) => {
                          const heo = v.heo ?? { do: 0, den: 0 };
                          return (
                            <span key={v.victimId}>
                              {pShort(v.victimId)}: heo đỏ {heo.do} · heo đen {heo.den}
                            </span>
                          );
                        })}
                        {derived.activeNhot.dennerId && (
                          <span className="text-red-300">
                            {pShort(derived.activeNhot.dennerId)} đền cho{" "}
                            {(derived.activeNhot.denForIds ?? [])
                              .map((id) => pShort(id))
                              .join(", ") || "—"}
                          </span>
                        )}
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs font-semibold text-white/50">
                      Ván này chưa có nhốt bài.
                    </p>
                  )}
                </section>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Footer đống diff + lưu */}
          {lastRound && state && derived && (
            <div className="shrink-0 border-t border-white/10 bg-black/30 px-4 py-3 backdrop-blur">
              <div className="mb-2 flex flex-wrap gap-1.5">
                {players.map((p) => {
                  const newRoundScore = derived.scores[p.id] ?? 0;
                  const orig = originalScores[p.id] ?? 0;
                  const delta = newRoundScore - orig;
                  if (!delta) return null;
                  const total = totalsByPlayer[p.id] ?? 0;
                  return (
                    <span
                      key={p.id}
                      className="rounded-full border border-amber-300/30 bg-amber-400/10 px-2 py-0.5 text-[11px] font-bold tabular-nums text-amber-200"
                    >
                      {pShort(p.id)}: {total} → {total + delta} ({fmt(delta)})
                    </span>
                  );
                })}
                {!isDirty && (
                  <span className="text-[11px] font-semibold text-white/45">
                    Chưa có thay đổi
                  </span>
                )}
              </div>
              <div className="grid grid-cols-[8fr_2fr] gap-2">
                <Button
                  type="button"
                  disabled={!isDirty || isSaving || !!isPaused}
                  onClick={handleSave}
                  className="h-11 border-2 border-emerald-300/40 bg-gradient-to-b from-emerald-500 to-emerald-700 font-black text-white shadow-lg hover:from-emerald-400 hover:to-emerald-600 disabled:opacity-50"
                >
                  {isSaving ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Pencil className="size-4" />
                  )}
                  Lưu thay đổi
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isSaving}
                  onClick={requestClose}
                  className="h-11 border-white/20 bg-white/10 font-black text-white hover:bg-white/20 hover:text-white"
                >
                  Huỷ
                </Button>
              </div>
              {!!isPaused && (
                <p className="mt-2 text-center text-[11px] font-semibold text-amber-300">
                  Phiên đang tạm dừng — không lưu thay đổi được.
                </p>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Xác nhận bỏ thay đổi */}
      <AlertDialog open={confirmDiscard} onOpenChange={setConfirmDiscard}>
        <AlertDialogContent className="rounded-3xl border-white/15 bg-[var(--felt-to)] text-white ring-1 ring-inset ring-white/10">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-white">Bỏ các thay đổi?</AlertDialogTitle>
            <AlertDialogDescription className="text-white/65">
              Bạn đã chỉnh sửa ván nhưng chưa lưu. Đóng dialog sẽ mất toàn bộ thay đổi.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-white/20 bg-white/10 text-white hover:bg-white/20 hover:text-white">
              Tiếp tục sửa
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmDiscard(false);
                onOpenChange(false);
              }}
              variant="destructive"
            >
              Bỏ thay đổi
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Dialog nhốt con */}
      <NhotBaiDialog
        open={showNhotDialog}
        onOpenChange={(o) => {
          if (!o) setShowNhotDialog(false);
        }}
        players={players}
        nhotForm={nhotForm}
        setNhotForm={setNhotForm}
        nhotFormVictimIds={nhotFormVictimIds}
        showDenBai={showDenBai}
        setShowDenBai={setShowDenBai}
        dennerId={dennerId}
        setDennerId={setDennerId}
        denForIds={denForIds}
        setDenForIds={setDenForIds}
        dennerCandidates={dennerCandidates}
        denForCandidates={denForCandidates}
        toggleNhotVictim={toggleNhotVictim}
        updateVictimHeo={updateVictimHeo}
        addNhot={confirmNhotForm}
        removeNhot={removeNhot}
        pShort={pShort}
      />

      {/* Dialog chặt heo con */}
      <ChatHeoDialog
        open={showChatHeoDialog}
        onOpenChange={(o) => {
          if (!o) setShowChatHeoDialog(false);
        }}
        players={players}
        chatForm={chatForm}
        setChatForm={setChatForm}
        nhotVictimIds={nhotVictimIds}
        addChatHeo={addChatHeo}
        updateChatFormHeo={updateChatFormHeo}
        pShort={pShort}
      />
    </>
  );
}
