import { useEffect, useMemo, useRef, useState } from "react";
import { useFetcher } from "react-router";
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
import { Button } from "~/components/ui/button";
import {
  ChevronDown,
  ChevronUp,
  Flame,
  Loader2,
  Lock,
  Pencil,
  PiggyBank,
  Plus,
  Scissors,
  Sparkles,
  Trash2,
} from "lucide-react";
import { cn } from "~/lib/utils";
import type { Player } from "~/stores/useSessionStore";
import type {
  ChatHeo,
  GameConfigs,
  HeoType,
  LastRoundData,
  NhotBai,
} from "~/types/match.type";
import {
  computedScoresHelper,
  computeDenBaiLosses,
  reRanking,
} from "~/helpers/match.helper";
import {
  onRoundDeleted,
  offRoundDeleted,
  publishRoundUpdated,
} from "~/lib/socket.client";
import { addToast } from "~/stores/useToastStore";
import { NhotBaiDialog } from "./nhotbai-dialog";
import { ChatHeoDialog } from "./chatheo-dialog";
import type { VictimHeo } from "~/types/match.type";

// ── Helpers ─────────────────────────────────────────────

const RANK_LABELS = ["Nhất", "Nhì", "Ba", "Tư"];
const RANK_STYLES = [
  "border-amber-300/50 bg-amber-400/20 text-amber-200",
  "border-emerald-300/40 bg-emerald-400/15 text-emerald-200",
  "border-slate-300/40 bg-slate-400/15 text-slate-200",
  "border-red-400/40 bg-red-500/15 text-red-300",
];

/**
 * Trạng thái dialog được dựng từ dữ liệu ván đã lưu. Với ván có snapshot
 * chi tiết: dùng đúng ranking/khạp/sảnh/chặt heo/nhốt gốc. Với ván cũ
 * (detail = null): thứ tự từ `rank`, thắng khạp/sảnh suy từ `khapno/
 * sanhno`, phần heo/nhốt đóng băng bằng offset để điểm luôn khớp bản cũ.
 */
interface EditState {
  ranking: string[];
  khapWinnerId: string | null;
  khapCount: number;
  sanhWinnerId: string | null;
  chatHeoList: ChatHeo[];
  nhot: NhotBai | null;
  /**
   * Ván cũ: hệ số điều chỉnh theo người = điểm đã lưu − điểm hạng gốc tính
   * được. Cộng thêm vào điểm tính lại để luôn khớp tuyệt đối bản cũ khi
   * người dùng chưa sửa gì.
   */
  legacyOffsets: Record<string, number> | null;
  /** Ván cũ có nhốt (hadNhot) nhưng không dựng lại được chi tiết. */
  legacyFrozen: boolean;
}

function buildEditState(
  lastRound: LastRoundData,
  players: Player[],
  gameConfig: GameConfigs,
): EditState {
  if (lastRound.detail) {
    const d = lastRound.detail;
    return {
      ranking: [...d.ranking],
      khapWinnerId: d.khapWinnerId,
      khapCount: d.khapCount || (d.khapWinnerId ? 1 : 0),
      sanhWinnerId: d.sanhWinnerId,
      chatHeoList: d.chatHeoList.map((c) => ({
        ...c,
        heo: { do: c.heo?.do ?? 0, den: c.heo?.den ?? 0 },
      })),
      nhot: d.nhot
        ? {
            ...d.nhot,
            victims: d.nhot.victims.map((v) => ({
              victimId: v.victimId,
              heo: { do: v.heo?.do ?? 0, den: v.heo?.den ?? 0 },
            })),
            denForIds: d.nhot.denForIds ?? [],
          }
        : null,
      legacyOffsets: null,
      legacyFrozen: false,
    };
  }

  // ── Legacy: dựng gần đúng + offset đóng băng phần heo/nhốt ──
  const sortedByRank = [...lastRound.results].sort(
    (a, b) => a.rank - b.rank,
  );
  const ranking = sortedByRank.map((r) => r.playerId);
  const khapWinnerId =
    sortedByRank.find((r) => r.khapNo > 0)?.playerId ?? null;
  const sanhWinnerId =
    sortedByRank.find((r) => r.sanhNo > 0)?.playerId ?? null;
  const khapCount = khapWinnerId
    ? Math.max(
        1,
        Math.round(
          (sortedByRank.find((r) => r.playerId === khapWinnerId)!.khapNo ?? 1) /
            Math.max(1, lastRound.accumulatedKhap),
        ),
      )
    : 0;

  // Điểm chỉ từ hạng (không khạp/sảnh) theo thứ tự rank đã lưu — offset
  // = điểm đã lưu − offset này, để hiển thị ban đầu khớp tuyệt đối DB.
  const rankOnly = computedScoresHelper({
    players,
    ranking,
    activeNhot: null as unknown as NhotBai,
    gameConfig,
    nhotCount: 0,
    nhotterId: "",
    nhotVictimIds: [],
    nhotOthers: players.map((p) => p.id),
    khapWinner: null,
    khapCount: 0,
    sanhWinner: null,
    chatHeoList: [],
    accumulated: { khap: 1, sanh: 1 },
    denBaiLosses: {},
  });

  return {
    ranking,
    khapWinnerId,
    khapCount,
    sanhWinnerId,
    chatHeoList: [],
    nhot: null,
    legacyOffsets: Object.fromEntries(
      lastRound.results.map((r) => [
        r.playerId,
        r.score - (rankOnly[r.playerId] ?? 0),
      ]),
    ),
    legacyFrozen: lastRound.hadNhot,
  };
}

/** Điểm gốc của từng người theo trạng thái hiện tại (kể cả offset legacy). */
function computeScores(
  players: Player[],
  state: EditState,
  gameConfig: GameConfigs,
  accumulated: { khap: number; sanh: number },
): Record<string, number> {
  const nhot = state.nhot;
  const nhotCount = nhot?.victims.length ?? 0;
  const nhotterId = nhot?.nhotterId ?? null;
  const nhotVictimIds = nhot?.victims.map((v) => v.victimId) ?? [];
  const nhotOthers = players
    .map((p) => p.id)
    .filter((id) => id !== nhotterId && !nhotVictimIds.includes(id));

  const denBaiLosses = nhot
    ? computeDenBaiLosses(
        Object.fromEntries(nhot.victims.map((v) => [v.victimId, v.heo])),
        gameConfig,
        players.length,
      )
    : {};

  const scores = nhot
    ? computedScoresHelper({
        players,
        ranking: state.ranking,
        activeNhot: nhot,
        gameConfig,
        nhotCount,
        nhotterId: nhotterId ?? "",
        nhotVictimIds,
        nhotOthers,
        khapWinner: state.khapWinnerId,
        khapCount: state.khapCount,
        sanhWinner: state.sanhWinnerId,
        chatHeoList: state.chatHeoList,
        accumulated,
        denBaiLosses,
      })
    : (() => {
        // Không có nhốt: bỏ qua activeNhot (helper yêu cầu non-null nhưng
        // chỉ dùng trong nhánh nhot) — gọi với null as unknown để tái dùng.
        return computedScoresHelper({
          players,
          ranking: state.ranking,
          activeNhot: null as unknown as NhotBai,
          gameConfig,
          nhotCount,
          nhotterId: "",
          nhotVictimIds,
          nhotOthers,
          khapWinner: state.khapWinnerId,
          khapCount: state.khapCount,
          sanhWinner: state.sanhWinnerId,
          chatHeoList: state.chatHeoList,
          accumulated,
          denBaiLosses,
        });
      })();

  if (state.legacyOffsets) {
    // Ván cũ: điểm hiển thị = thành phần sửa được + offset đóng băng
    // (đã trừ đi phần hạng/khạp/sảnh vốn được tính sẵn trong scores).
    for (const p of players) {
      scores[p.id] += state.legacyOffsets[p.id] ?? 0;
    }
  }
  return scores;
}

// ── Types ───────────────────────────────────────────────

interface EditLastRoundDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sessionCode: string;
  players: Player[];
  lastRound: LastRoundData;
  /** Cấu hình luật của phiên (đã map từ GameConfig store). */
  gameConfig: GameConfigs;
  isPaused: boolean;
  /** Sau khi lưu thành công: reload loader + publish socket. */
  onSaved: () => void;
}

type NhotForm = { nhotterId: string; victims: VictimHeo[] };

// ── Component ───────────────────────────────────────────

export function EditLastRoundDialog({
  open,
  onOpenChange,
  sessionCode,
  players,
  lastRound,
  gameConfig,
  isPaused,
  onSaved,
}: EditLastRoundDialogProps) {
  // Trạng thái gốc theo ván hiện tại — dùng so sánh "đã sửa gì" và
  // hiển thị điểm gốc. useMemo để luôn theo lastRound mới sau khi reload.
  const initialState = useMemo(
    () => buildEditState(lastRound, players, gameConfig),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lastRound],
  );
  const [state, setState] = useState<EditState>(() =>
    buildEditState(lastRound, players, gameConfig),
  );
  const [confirmClose, setConfirmClose] = useState(false);
  const [nhotDialogOpen, setNhotDialogOpen] = useState(false);
  const [chatHeoDialogOpen, setChatHeoDialogOpen] = useState(false);
  const [chatForm, setChatForm] = useState({
    chatterId: "",
    victimId: "",
    heo: { do: 0, den: 0 },
  });
  const [nhotForm, setNhotForm] = useState<NhotForm>({
    nhotterId: "",
    victims: [],
  });
  const [nhotShowDenBai, setNhotShowDenBai] = useState(false);
  const [nhotDennerId, setNhotDennerId] = useState<string | null>(null);
  const [nhotDenForIds, setNhotDenForIds] = useState<string[]>([]);

  const fetcher = useFetcher<{
    success?: boolean;
    roundNo?: number;
    totals?: Array<{ playerId: string; totalScore: number }>;
    error?: string;
  }>();
  const isSaving = fetcher.state !== "idle";

  // Reset state về ván mỗi lần mở dialog.
  useEffect(() => {
    if (!open) return;
    setState(initialState);
    setNhotDialogOpen(false);
    setChatHeoDialogOpen(false);
  }, [open, initialState]);

  // Ván bị xoá khi đang mở dialog → đóng + toast.
  useEffect(() => {
    const handleDeleted = (payload: { roundId: string }) => {
      if (payload.roundId !== lastRound.id) return;
      addToast({
        title: "Ván đã bị xoá",
        description: "Không thể sửa ván này nữa.",
        variant: "destructive",
        duration: 4000,
        icon: "error",
      });
      onOpenChange(false);
    };
    onRoundDeleted(handleDeleted);
    return () => offRoundDeleted(handleDeleted);
  }, [lastRound.id, onOpenChange]);

  const pShort = (id: string) =>
    (players.find((p) => p.id === id)?.name ?? id).split(" ").pop()!;

  const scores = useMemo(
    () =>
      computeScores(
        players,
        state,
        gameConfig,
        { khap: lastRound.accumulatedKhap, sanh: lastRound.accumulatedSanh },
      ),
    [players, state, gameConfig, lastRound],
  );

  const originalScores = useMemo(
    () =>
      computeScores(
        players,
        initialState,
        gameConfig,
        { khap: lastRound.accumulatedKhap, sanh: lastRound.accumulatedSanh },
      ),
    [players, initialState, gameConfig, lastRound],
  );

  // Với ván có offset legacy, điểm gốc phải là điểm đã lưu trong DB.
  const originalByPlayer = state.legacyOffsets
    ? Object.fromEntries(
        lastRound.results.map((r) => [r.playerId, r.score]),
      )
    : originalScores;

  const dirty =
    state.ranking.join(",") !== initialState.ranking.join(",") ||
    state.khapWinnerId !== initialState.khapWinnerId ||
    state.khapCount !== initialState.khapCount ||
    state.sanhWinnerId !== initialState.sanhWinnerId ||
    JSON.stringify(state.chatHeoList) !== JSON.stringify(initialState.chatHeoList) ||
    JSON.stringify(state.nhot) !== JSON.stringify(initialState.nhot);

  const nhotVictimIds = state.nhot?.victims.map((v) => v.victimId) ?? [];
  const nhotOthers = players
    .map((p) => p.id)
    .filter((id) => id !== state.nhot?.nhotterId && !nhotVictimIds.includes(id));

  // Ràng buộc thứ hạng khi có nhốt: người nhốt đứng đầu; nhốt 2 người thì
  // người ngoài xếp hạng 3, 2 nạn nhân cuối. Nút ↑/↓ bị khoá tương ứng.
  const lockedRanks = useMemo(() => {
    const set = new Set<number>();
    if (!state.nhot) return set;
    if (state.nhot.victims.length === 3) return new Set([0, 1, 2, 3]);
    set.add(0); // người nhốt luôn Nhất
    if (state.nhot.victims.length === 2) {
      set.add(2); // người ngoài cố định hạng Ba
      set.add(3);
    }
    return set;
  }, [state.nhot]);

  const moveRank = (index: number, dir: -1 | 1) => {
    if (lockedRanks.has(index)) return;
    const target = index + dir;
    if (target < 0 || target >= state.ranking.length) return;
    if (lockedRanks.has(target)) return;
    setState((prev) => {
      const next = [...prev.ranking];
      [next[index], next[target]] = [next[target], next[index]];
      return { ...prev, ranking: next };
    });
  };

  const toggleKhap = (pid: string) => {
    setState((prev) => {
      if (prev.khapWinnerId === pid) {
        return { ...prev, khapWinnerId: null, khapCount: 0 };
      }
      return {
        ...prev,
        khapWinnerId: pid,
        khapCount: prev.khapCount || 1,
      };
    });
  };

  const updateKhapCount = (delta: number) => {
    setState((prev) => {
      const n = prev.khapCount + delta;
      if (n <= 0) return { ...prev, khapWinnerId: null, khapCount: 0 };
      return { ...prev, khapCount: Math.min(n, gameConfig.maxKhapAccumulate) };
    });
  };

  const toggleSanh = (pid: string) =>
    setState((prev) => ({
      ...prev,
      sanhWinnerId: prev.sanhWinnerId === pid ? null : pid,
    }));

  const updateChatHeo = (id: string, type: HeoType, delta: number) => {
    setState((prev) => ({
      ...prev,
      chatHeoList: prev.chatHeoList.map((c) =>
        c.id === id
          ? {
              ...c,
              heo: {
                ...c.heo,
                [type]: Math.max(0, (c.heo?.[type] ?? 0) + delta),
              },
            }
          : c,
      ),
    }));
  };

  const removeChatHeo = (id: string) =>
    setState((prev) => ({
      ...prev,
      chatHeoList: prev.chatHeoList.filter((c) => c.id !== id),
    }));

  const openChatHeoDialog = () => {
    setChatForm({ chatterId: "", victimId: "", heo: { do: 0, den: 0 } });
    setChatHeoDialogOpen(true);
  };

  const addChatHeo = () => {
    if (
      !chatForm.chatterId ||
      !chatForm.victimId ||
      (!chatForm.heo.do && !chatForm.heo.den)
    )
      return;
    setState((prev) => ({
      ...prev,
      chatHeoList: [
        ...prev.chatHeoList,
        {
          id: `ch-${Date.now()}`,
          chatterId: chatForm.chatterId,
          chatterName:
            players.find((p) => p.id === chatForm.chatterId)?.name ?? "",
          victimId: chatForm.victimId,
          victimName:
            players.find((p) => p.id === chatForm.victimId)?.name ?? "",
          heo: { ...chatForm.heo },
        },
      ],
    }));
    setChatHeoDialogOpen(false);
  };

  const openNhotDialog = () => {
    setNhotForm({
      nhotterId: state.nhot?.nhotterId ?? "",
      victims: state.nhot?.victims ?? [],
    });
    setNhotShowDenBai(Boolean(state.nhot?.dennerId));
    setNhotDennerId(state.nhot?.dennerId ?? null);
    setNhotDenForIds(state.nhot?.denForIds ?? []);
    setNhotDialogOpen(true);
  };

  const saveNhot = () => {
    if (!nhotForm.nhotterId || nhotForm.victims.length === 0) return;
    const denFor =
      nhotShowDenBai && nhotDennerId
        ? nhotDenForIds.filter((id) => id !== nhotDennerId)
        : [];
    setState((prev) => ({
      ...prev,
      nhot: {
        id: prev.nhot?.id ?? `nh-${Date.now()}`,
        nhotterId: nhotForm.nhotterId,
        victims: nhotForm.victims.map((v) => ({
          victimId: v.victimId,
          heo: { do: v.heo?.do ?? 0, den: v.heo?.den ?? 0 },
        })),
        dennerId: nhotDennerId ?? undefined,
        denForIds: denFor,
      },
    }));
    setNhotDialogOpen(false);
  };

  const removeNhot = () => {
    setState((prev) => ({ ...prev, nhot: null }));
    setNhotDialogOpen(false);
  };

  const nhotDennerCandidates = nhotForm.victims
    .map((v) => v.victimId)
    .filter((id) => id !== nhotForm.nhotterId);
  const nhotDenForCandidates = nhotDennerId
    ? nhotDennerCandidates.filter((id) => id !== nhotDennerId)
    : nhotDennerCandidates;

  const handleSave = async () => {
    if (!dirty || isSaving || isPaused) return;

    const accumulated = {
      khap: lastRound.accumulatedKhap,
      sanh: lastRound.accumulatedSanh,
    };
    const newScores = computeScores(players, state, gameConfig, accumulated);

    // Rank lưu DB phải ánh xạ y hệt luồng ghi ván (reRanking xử lý riêng
    // trường hợp nhốt, ví dụ nhốt 2 người).
    const rankingMap = reRanking(state.ranking, state.nhot);

    const results = players.map((p) => {
      const rank = rankingMap.get(p.id) ?? 0;
      const khapno = state.khapWinnerId
        ? state.khapWinnerId === p.id
          ? accumulated.khap * state.khapCount
          : -(accumulated.khap * state.khapCount)
        : 0;
      const sanhno = state.sanhWinnerId
        ? state.sanhWinnerId === p.id
          ? accumulated.sanh
          : -accumulated.sanh
        : 0;

      // Heo/nhốt per-player, đúng công thức buildPigCounts của luồng ghi ván.
      let red = 0;
      let black = 0;
      state.chatHeoList.forEach((c) => {
        if (c.victimId === p.id) {
          red -= c.heo?.do ?? 0;
          black -= c.heo?.den ?? 0;
        }
        if (c.chatterId === p.id) {
          red += c.heo?.do ?? 0;
          black += c.heo?.den ?? 0;
        }
      });
      state.nhot?.victims.forEach((v) => {
        if (v.victimId === p.id) {
          red -= v.heo?.do ?? 0;
          black -= v.heo?.den ?? 0;
        }
      });

      return {
        playerId: p.id,
        rank,
        score: newScores[p.id] ?? 0,
        khapno,
        sanhno,
        blackPigNo: black,
        redPigNo: red,
        nhotterId: state.nhot?.nhotterId ?? "",
      };
    });

    const detail = {
      ranking: state.ranking,
      khapWinnerId: state.khapWinnerId,
      khapCount: state.khapCount || (state.khapWinnerId ? 1 : 0),
      sanhWinnerId: state.sanhWinnerId,
      chatHeoList: state.chatHeoList,
      nhot: state.nhot,
    };

    await fetcher.submit(
      {
        intent: "edit-round",
        roundId: lastRound.id,
        payload: JSON.stringify(results),
        detail: JSON.stringify(detail),
      },
      { method: "post" },
    );
  };

  // Chỉ xử lý response của lần submit gần nhất — so theo identity của
  // object data để không toast lại response cũ khi mở lại dialog.
  const handledDataRef = useRef<unknown>(null);
  useEffect(() => {
    if (fetcher.state !== "idle") return;
    const data = fetcher.data;
    if (!data || handledDataRef.current === data) return;
    handledDataRef.current = data;

    if (data.error) {
      addToast({
        title: "Không thể sửa ván",
        description: data.error,
        variant: "destructive",
        duration: 5000,
        icon: "error",
      });
      return;
    }
    if (data.success) {
      addToast({
        title: `Đã sửa ván ${data.roundNo}`,
        duration: 3500,
        icon: "success",
      });
      publishRoundUpdated(sessionCode, lastRound.id);
      onSaved();
    }
  }, [fetcher.state, fetcher.data, sessionCode, lastRound.id, onSaved]);

  const tryClose = (next: boolean) => {
    if (!next && dirty && !isSaving) {
      setConfirmClose(true);
      return;
    }
    onOpenChange(next);
  };

  const totalOld = lastRound.results.reduce(
    (sum, r) => sum + (r.score > 0 ? r.score : 0),
    0,
  );
  const totalNew = players.reduce(
    (sum, p) => sum + (scores[p.id] > 0 ? scores[p.id] : 0),
    0,
  );

  return (
    <>
      <Dialog open={open} onOpenChange={tryClose}>
        <DialogContent className="flex max-h-[92dvh] w-[calc(100vw-1rem)] flex-col gap-0 overflow-hidden rounded-[2rem] border-white/15 bg-[var(--felt-to)] p-0 text-white ring-1 ring-inset ring-white/10 sm:max-w-md">
          <DialogHeader className="shrink-0 flex-row items-center gap-3 space-y-0 px-4 py-4 pr-12 text-left">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-amber-400/15 text-amber-300 ring-1 ring-amber-300/25">
              <Pencil className="size-5" />
            </div>
            <div>
              <DialogTitle className="text-sm font-black text-white">
                Sửa ván {lastRound.roundNo}
              </DialogTitle>
              <DialogDescription className="text-xs text-white/55">
                Thay đổi sẽ cập nhật điểm cho cả phòng
              </DialogDescription>
            </div>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto px-4 pb-2">
            {!state.legacyOffsets && (
              <div className="mb-3 rounded-2xl border border-amber-300/30 bg-amber-400/10 px-3 py-2.5 text-xs leading-5 text-amber-100/85">
                Ván này được lưu trước khi có tính năng sửa chi tiết. Bạn vẫn
                sửa được thứ hạng, khạp, sảnh; phần chặt heo và nhốt sẽ giữ
                nguyên như cũ.
              </div>
            )}

            {/* ── 4 card theo thứ hạng ── */}
            <div className="flex flex-col gap-2">
              {state.ranking.map((pid, index) => {
                const player = players.find((p) => p.id === pid);
                if (!player) return null;
                const score = scores[pid] ?? 0;
                const oldScore = originalByPlayer[pid] ?? 0;
                const changed = score !== oldScore;
                const isKhapWinner = state.khapWinnerId === pid;
                const isSanhWinner = state.sanhWinnerId === pid;
                const frozen =
                  state.legacyFrozen &&
                  (nhotVictimIds.includes(pid) ||
                    pid === state.nhot?.nhotterId);

                const chipState = getChipMeta(pid, {
                  nhot: state.nhot,
                  nhotOthers,
                });

                return (
                  <div
                    key={pid}
                    className={cn(
                      "rounded-3xl border bg-white/[0.05] p-3 transition-colors",
                      chipState?.border ?? "border-white/10",
                      chipState?.bg ?? "",
                    )}
                  >
                    <div className="flex items-center gap-2.5">
                      {/* Cột trái: hạng + nút đổi thứ tự */}
                      <div className="flex shrink-0 flex-col items-center gap-1">
                        <span
                          className={cn(
                            "inline-flex min-w-11 items-center justify-center rounded-full border px-2 py-1 text-[10px] font-black uppercase tracking-wider",
                            RANK_STYLES[index],
                          )}
                        >
                          {RANK_LABELS[index]}
                        </span>
                        <div className="flex gap-0.5">
                          <button
                            type="button"
                            aria-label={`Đưa ${pShort(pid)} lên trên`}
                            disabled={lockedRanks.has(index) || index === 0}
                            onClick={() => moveRank(index, -1)}
                            className="flex size-7 items-center justify-center rounded-lg bg-white/10 text-white/70 transition enabled:hover:bg-white/20 enabled:hover:text-white disabled:opacity-30"
                          >
                            <ChevronUp className="size-4" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Đưa ${pShort(pid)} xuống dưới`}
                            disabled={
                              lockedRanks.has(index) ||
                              index === state.ranking.length - 1
                            }
                            onClick={() => moveRank(index, 1)}
                            className="flex size-7 items-center justify-center rounded-lg bg-white/10 text-white/70 transition enabled:hover:bg-white/20 enabled:hover:text-white disabled:opacity-30"
                          >
                            <ChevronDown className="size-4" />
                          </button>
                        </div>
                      </div>

                      {/* Giữa: tên + điểm */}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-black uppercase tracking-wider text-white">
                          {pShort(pid)}
                        </p>
                        {chipState && (
                          <span
                            className={cn(
                              "mt-0.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold",
                              chipState.cls,
                            )}
                          >
                            {chipState.icon}
                            {chipState.label}
                          </span>
                        )}
                        <p className="mt-1 text-[11px] font-semibold text-white/50">
                          {changed ? (
                            <>
                              Gốc {fmtScore(oldScore)} →{" "}
                              <span className="font-black text-amber-300">
                                {fmtScore(score)}
                              </span>
                            </>
                          ) : (
                            <>Điểm ván này</>
                          )}
                        </p>
                      </div>

                      {/* Điểm hiện tại */}
                      <span
                        className={cn(
                          "shrink-0 text-2xl font-black tabular-nums",
                          score > 0
                            ? "text-emerald-300"
                            : score < 0
                              ? "text-red-300"
                              : "text-white/50",
                        )}
                      >
                        {fmtScore(score)}
                      </span>
                    </div>

                    {/* Khạp / Sảnh */}
                    {!frozen && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          aria-pressed={isKhapWinner}
                          onClick={() => toggleKhap(pid)}
                          className={cn(
                            "flex items-center gap-1.5 rounded-2xl border px-3 py-1.5 text-xs font-black uppercase tracking-wider transition",
                            isKhapWinner
                              ? "border-emerald-300/50 bg-emerald-400/20 text-emerald-200"
                              : "border-white/15 bg-white/[0.06] text-white/60 hover:border-emerald-300/40 hover:text-emerald-200",
                          )}
                        >
                          <Flame className="size-4" />
                          Khạp
                        </button>
                        {isKhapWinner && (
                          <div className="flex items-center gap-1 rounded-2xl border border-white/15 bg-black/25 px-1.5 py-1">
                            <button
                              type="button"
                              aria-label="Bớt số khạp"
                              onClick={() => updateKhapCount(-1)}
                              className="flex size-6 items-center justify-center rounded-lg bg-white/10 font-black text-white hover:bg-white/20"
                            >
                              −
                            </button>
                            <span className="w-5 text-center text-sm font-black tabular-nums text-emerald-200">
                              {state.khapCount}
                            </span>
                            <button
                              type="button"
                              aria-label="Thêm số khạp"
                              onClick={() => updateKhapCount(1)}
                              disabled={
                                state.khapCount >= gameConfig.maxKhapAccumulate
                              }
                              className="flex size-6 items-center justify-center rounded-lg bg-white/10 font-black text-white hover:bg-white/20 disabled:opacity-30"
                            >
                              +
                            </button>
                          </div>
                        )}
                        <button
                          type="button"
                          aria-pressed={isSanhWinner}
                          onClick={() => toggleSanh(pid)}
                          className={cn(
                            "flex items-center gap-1.5 rounded-2xl border px-3 py-1.5 text-xs font-black uppercase tracking-wider transition",
                            isSanhWinner
                              ? "border-amber-300/50 bg-amber-400/20 text-amber-200"
                              : "border-white/15 bg-white/[0.06] text-white/60 hover:border-amber-300/40 hover:text-amber-200",
                          )}
                        >
                          <Sparkles className="size-4" />
                          Sảnh
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* ── Section Chặt heo ── */}
            <section className="mt-4 rounded-3xl border border-white/10 bg-black/25 p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-2xl bg-red-500/15 text-red-400 ring-1 ring-red-400/25">
                    <Scissors className="size-4" />
                  </div>
                  <div>
                    <p className="text-xs font-black uppercase tracking-[0.18em] text-white/70">
                      Chặt heo
                    </p>
                    <p className="text-[10px] font-semibold text-white/45">
                      Sửa số heo hoặc xoá lượt
                    </p>
                  </div>
                </div>
                {!state.legacyOffsets && (
                  <Button
                    variant="outline"
                    size="sm"
                    type="button"
                    onClick={openChatHeoDialog}
                    className="h-8 gap-1 rounded-xl border-white/20 bg-white/10 px-2.5 text-[11px] font-bold text-white/80 hover:bg-white/20 hover:text-white"
                  >
                    <Plus className="size-3.5" />
                    Thêm
                  </Button>
                )}
              </div>

              {state.legacyOffsets ? (
                <div className="flex flex-col gap-1.5">
                  {lastRound.results
                    .filter((r) => r.redPigNo !== 0 || r.blackPigNo !== 0)
                    .map((r) => (
                      <div
                        key={r.playerId}
                        className="flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2"
                      >
                        <span className="text-xs font-black text-white/70">
                          {pShort(r.playerId)}
                        </span>
                        <span className="flex items-center gap-1 text-[11px] font-bold">
                          {r.redPigNo !== 0 && (
                            <span
                              className={cn(
                                "rounded-full px-2 py-0.5",
                                r.redPigNo > 0
                                  ? "bg-emerald-500/20 text-emerald-200"
                                  : "bg-red-500/20 text-red-300",
                              )}
                            >
                              {Math.abs(r.redPigNo)} đỏ
                            </span>
                          )}
                          {r.blackPigNo !== 0 && (
                            <span
                              className={cn(
                                "rounded-full px-2 py-0.5",
                                r.blackPigNo > 0
                                  ? "bg-emerald-500/20 text-emerald-200"
                                  : "bg-neutral-300/20 text-neutral-200",
                              )}
                            >
                              {Math.abs(r.blackPigNo)} đen
                            </span>
                          )}
                        </span>
                      </div>
                    ))}
                  {lastRound.results.every(
                    (r) => r.redPigNo === 0 && r.blackPigNo === 0,
                  ) && (
                    <p className="text-xs italic text-white/45">
                      Ván này không có lượt chặt heo.
                    </p>
                  )}
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {state.chatHeoList.length === 0 && (
                    <p className="text-xs italic text-white/45">
                      Chưa có lượt chặt heo nào.
                    </p>
                  )}
                  {state.chatHeoList.map((c) => (
                    <div
                      key={c.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-red-400/25 bg-red-500/10 p-3"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-black text-white">
                          {pShort(c.chatterId)}
                        </span>
                        <Scissors className="size-3.5 text-red-400" />
                        <span className="text-sm font-black text-red-300">
                          {pShort(c.victimId)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {(["do", "den"] as HeoType[]).map((t) => (
                          <div
                            key={t}
                            className="flex items-center gap-1 rounded-xl border border-white/10 bg-black/25 px-1.5 py-1"
                          >
                            <span
                              className={cn(
                                "rounded-full p-1",
                                t === "den"
                                  ? "bg-neutral-200 text-neutral-900"
                                  : "bg-red-500 text-white",
                                (c.heo?.[t] ?? 0) > 0 ? "" : "opacity-50",
                              )}
                            >
                              <PiggyBank className="size-3.5" />
                            </span>
                            <button
                              type="button"
                              aria-label={`Bớt heo ${t === "do" ? "đỏ" : "đen"}`}
                              onClick={() => updateChatHeo(c.id, t, -1)}
                              disabled={(c.heo?.[t] ?? 0) <= 0}
                              className="flex size-6 items-center justify-center rounded-lg bg-white/10 font-black text-white hover:bg-white/20 disabled:opacity-30"
                            >
                              −
                            </button>
                            <span className="w-4 text-center text-sm font-black tabular-nums text-white">
                              {c.heo?.[t] ?? 0}
                            </span>
                            <button
                              type="button"
                              aria-label={`Thêm heo ${t === "do" ? "đỏ" : "đen"}`}
                              onClick={() => updateChatHeo(c.id, t, 1)}
                              className="flex size-6 items-center justify-center rounded-lg bg-white/10 font-black text-white hover:bg-white/20"
                            >
                              +
                            </button>
                          </div>
                        ))}
                        <button
                          type="button"
                          aria-label="Xoá lượt chặt heo"
                          onClick={() => removeChatHeo(c.id)}
                          className="flex size-7 items-center justify-center rounded-full text-white/60 transition hover:bg-red-500/15 hover:text-red-300"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* ── Section Nhốt bài ── */}
            <section className="mb-2 mt-3 rounded-3xl border border-white/10 bg-black/25 p-4">
              <div className="mb-3 flex items-center gap-2.5">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-2xl bg-amber-400/15 text-amber-300 ring-1 ring-amber-300/25">
                  <Lock className="size-4" />
                </div>
                <div>
                  <p className="text-xs font-black uppercase tracking-[0.18em] text-white/70">
                    Nhốt bài
                  </p>
                  <p className="text-[10px] font-semibold text-white/45">
                    {state.nhot
                      ? `${pShort(state.nhot.nhotterId)} nhốt ${state.nhot.victims
                          .map((v) => pShort(v.victimId))
                          .join(", ")}`
                      : "Chưa có lượt nhốt nào"}
                  </p>
                </div>
              </div>

              {state.legacyFrozen ? (
                <p className="text-xs italic leading-5 text-white/50">
                  Ván cũ có nhốt bài nhưng không lưu chi tiết — giữ nguyên như
                  đã tính. Xoá ván này rồi ghi lại nếu cần thay đổi nhốt.
                </p>
              ) : state.nhot ? (
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-2xl border border-amber-300/30 bg-white/10 px-3 py-1.5 text-xs font-black text-amber-300">
                      <Lock className="size-3.5" />
                      {pShort(state.nhot.nhotterId)}
                    </span>
                    {state.nhot.victims.map((v) => (
                      <span
                        key={v.victimId}
                        className="inline-flex items-center gap-1 rounded-2xl border border-red-400/30 bg-red-500/10 px-3 py-1.5 text-xs font-black text-red-300"
                      >
                        {pShort(v.victimId)}
                        {(v.heo?.do ?? 0) > 0 && (
                          <span className="rounded-full bg-red-500 px-1.5 py-0.5 text-[9px] text-white">
                            {v.heo?.do} đỏ
                          </span>
                        )}
                        {(v.heo?.den ?? 0) > 0 && (
                          <span className="rounded-full bg-neutral-200 px-1.5 py-0.5 text-[9px] text-neutral-900">
                            {v.heo?.den} đen
                          </span>
                        )}
                      </span>
                    ))}
                  </div>
                  {state.nhot.dennerId &&
                    (state.nhot.denForIds?.length ?? 0) > 0 && (
                      <p className="text-[11px] font-semibold text-white/60">
                        Đền bài: {pShort(state.nhot.dennerId)} đền cho{" "}
                        {state.nhot.denForIds
                          .map((id) => pShort(id))
                          .join(", ")}
                      </p>
                    )}
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      type="button"
                      onClick={openNhotDialog}
                      className="h-9 rounded-xl border-white/20 bg-white/10 font-bold text-white hover:bg-white/20 hover:text-white"
                    >
                      Sửa nhốt
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      type="button"
                      onClick={removeNhot}
                      className="h-9 rounded-xl border-red-400/30 bg-red-500/10 font-bold text-red-300 hover:bg-red-500/20 hover:text-red-200"
                    >
                      Bỏ nhốt
                    </Button>
                  </div>
                </div>
              ) : (
                !state.legacyOffsets && (
                  <Button
                    variant="outline"
                    size="sm"
                    type="button"
                    onClick={openNhotDialog}
                    className="h-9 w-full gap-1 rounded-xl border-amber-300/30 bg-amber-400/10 font-bold text-amber-300 hover:bg-amber-400/20 hover:text-amber-200"
                  >
                    <Plus className="size-3.5" />
                    Thêm nhốt bài
                  </Button>
                )
              )}
            </section>
          </div>

          {/* ── Footer: diff + nút Lưu/Huỷ ── */}
          <div className="shrink-0 border-t border-white/10 bg-black/30 px-4 py-3 backdrop-blur">
            <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
              {players.map((p) => {
                const oldS = originalByPlayer[p.id] ?? 0;
                const newS = scores[p.id] ?? 0;
                if (oldS === newS) return null;
                const diff = newS - oldS;
                return (
                  <span
                    key={p.id}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-black tabular-nums",
                      diff > 0
                        ? "border-emerald-300/40 bg-emerald-400/15 text-emerald-200"
                        : "border-red-400/40 bg-red-500/15 text-red-300",
                    )}
                  >
                    {pShort(p.id)}: {oldS} → {newS} ({fmtScore(diff)})
                  </span>
                );
              })}
              <span className="ml-auto text-[11px] font-bold text-white/50">
                Tổng: {totalOld} → {totalNew}
              </span>
            </div>
            <div className="grid grid-cols-[8fr_2fr] gap-2">
              <Button
                size="sm"
                className="h-11 border-2 border-emerald-300/40 bg-gradient-to-b from-emerald-500 to-emerald-700 font-black text-white shadow-lg hover:from-emerald-400 hover:to-emerald-600"
                onClick={handleSave}
                disabled={!dirty || isSaving || isPaused}
              >
                {isSaving ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Pencil className="size-4" />
                )}
                {isSaving ? "Đang lưu..." : "Lưu thay đổi"}
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-11 border-white/20 bg-white/10 font-black text-white hover:bg-white/20 hover:text-white"
                onClick={() => tryClose(false)}
                disabled={isSaving}
              >
                Huỷ
              </Button>
            </div>
            {!dirty && (
              <p className="mt-2 text-center text-[11px] font-semibold text-white/45">
                Chưa có thay đổi nào so với ván đã lưu.
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog con: nhốt bài */}
      <NhotBaiDialog
        open={nhotDialogOpen}
        onOpenChange={setNhotDialogOpen}
        players={players}
        nhotForm={nhotForm}
        setNhotForm={setNhotForm}
        nhotFormVictimIds={nhotForm.victims.map((v) => v.victimId)}
        showDenBai={nhotShowDenBai}
        setShowDenBai={(v) => {
          setNhotShowDenBai(v);
          setDenBaiDirty(true);
        }}
        dennerId={nhotDennerId}
        setDennerId={(id) => {
          setNhotDennerId(id);
          setDenBaiDirty(true);
        }}
        denForIds={nhotDenForIds}
        setDenForIds={setNhotDenForIds}
        dennerCandidates={nhotDennerCandidates}
        denForCandidates={nhotDenForCandidates}
        toggleNhotVictim={(pid) =>
          setNhotForm((prev) => {
            const exists = prev.victims.find((v) => v.victimId === pid);
            return {
              ...prev,
              victims: exists
                ? prev.victims.filter((v) => v.victimId !== pid)
                : [...prev.victims, { victimId: pid, heo: { do: 0, den: 0 } }],
            };
          })
        }
        updateVictimHeo={(victimId, type, delta) =>
          setNhotForm((prev) => ({
            ...prev,
            victims: prev.victims.map((v) =>
              v.victimId === victimId
                ? {
                    ...v,
                    heo: {
                      ...v.heo,
                      [type]: Math.max(0, (v.heo?.[type] ?? 0) + delta),
                    },
                  }
                : v,
            ),
          }))
        }
        addNhot={saveNhot}
        removeNhot={() => {
          setNhotForm({ nhotterId: "", victims: [] });
          setNhotShowDenBai(false);
          setNhotDennerId(null);
          setNhotDenForIds([]);
          setDenBaiDirty(true);
        }}
        pShort={pShort}
      />

      {/* Dialog con: chặt heo */}
      <ChatHeoDialog
        open={chatHeoDialogOpen}
        onOpenChange={setChatHeoDialogOpen}
        players={players}
        chatForm={chatForm}
        setChatForm={setChatForm}
        nhotVictimIds={nhotVictimIds}
        addChatHeo={addChatHeo}
        updateChatFormHeo={(type, delta) =>
          setChatForm((f) => ({
            ...f,
            heo: { ...f.heo, [type]: Math.max(0, f.heo[type] + delta) },
          }))
        }
        pShort={pShort}
      />

      {/* Xác nhận khi huỷ lúc đã sửa */}
      <AlertDialog open={confirmClose} onOpenChange={setConfirmClose}>
        <AlertDialogContent className="rounded-3xl border-white/15 bg-[var(--felt-to)] text-white ring-1 ring-inset ring-white/10">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-white">
              Bỏ thay đổi?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-white/65">
              Các chỉnh sửa cho ván {lastRound.roundNo} sẽ không được lưu.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-white/20 bg-white/10 text-white hover:bg-white/20 hover:text-white">
              Tiếp tục sửa
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmClose(false);
                onOpenChange(false);
              }}
              variant="destructive"
            >
              Bỏ thay đổi
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

// ── Small helpers ───────────────────────────────────────

function fmtScore(v: number) {
  return v > 0 ? `+${v}` : `${v}`;
}

function getChipMeta(
  pid: string,
  ctx: { nhot: NhotBai | null; nhotOthers: string[] },
): {
  label: string;
  cls: string;
  icon?: React.ReactNode;
  border: string;
  bg: string;
} | null {
  const nhot = ctx.nhot;
  if (!nhot) return null;
  const victimIds = nhot.victims.map((v) => v.victimId);

  if (pid === nhot.nhotterId) {
    return {
      label: "Người nhốt",
      cls: "bg-amber-400/20 text-amber-200",
      border: "border-amber-300/40",
      bg: "bg-amber-400/[0.06]",
      icon: <Lock className="size-3" />,
    };
  }
  if (victimIds.includes(pid)) {
    return {
      label: "Bị nhốt",
      cls: "bg-red-500/20 text-red-300",
      border: "border-red-400/40",
      bg: "bg-red-500/[0.06]",
    };
  }
  if (nhot.dennerId === pid && (nhot.denForIds?.length ?? 0) > 0) {
    return {
      label: "Đền bài",
      cls: "bg-red-500/20 text-red-300",
      border: "border-red-400/30",
      bg: "",
    };
  }
  if ((nhot.denForIds ?? []).includes(pid)) {
    return {
      label: "Được đền",
      cls: "bg-white/10 text-white/60",
      border: "border-white/15",
      bg: "",
    };
  }
  if (nhot.victims.length === 2) {
    return {
      label: "Người ngoài",
      cls: "bg-white/10 text-white/55",
      border: "border-white/10",
      bg: "",
    };
  }
  return null;
}
