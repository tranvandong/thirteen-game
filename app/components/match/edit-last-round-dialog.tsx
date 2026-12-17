import { useEffect, useMemo, useRef, useState } from "react";
import { useFetcher } from "react-router";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { Button } from "~/components/ui/button";
import {
  Flame,
  GripVertical,
  Loader2,
  Lock,
  Pencil,
  PiggyBank,
  Plus,
  Scissors,
  Sparkles,
  Trash2,
  X,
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

// ── Helpers ─────────────────────────────────────────────

/** Màu badge số thứ tự — cùng bộ với thứ tự chọn trên CircularTable3. */
const RANK_BADGE_BG = [
  "bg-emerald-500",
  "bg-cyan-500",
  "bg-amber-500",
  "bg-red-500",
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

// ── Component ───────────────────────────────────────────

/**
 * Bọc 1 card thứ hạng để kéo thả (dnd-kit). Kéo chỉ khởi động từ tay nắm
 * (GripVertical) nên thao tác cuộn dialog trên cảm ứng không bị xung đột.
 */
function SortableRankCard({
  id,
  disabled,
  children,
}: {
  id: string;
  disabled: boolean;
  children: (gripProps: {
    listeners: Record<string, unknown> | undefined;
    isDragging: boolean;
  }) => React.ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, disabled });

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        position: "relative",
        zIndex: isDragging ? 20 : undefined,
        opacity: isDragging ? 0.85 : 1,
      }}
      {...attributes}
    >
      {children({ listeners: listeners as never, isDragging })}
    </div>
  );
}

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

  // Lượt chặt heo hợp lệ (đã chọn đủ người chặt + bị chặt, khác nhau).
  // Dòng đang soạn dở (chưa chọn đủ) không ảnh hưởng điểm.
  const validChatHeo = state.chatHeoList.filter(
    (c) => c.chatterId && c.victimId && c.chatterId !== c.victimId,
  );

  const scores = useMemo(
    () =>
      computeScores(
        players,
        { ...state, chatHeoList: validChatHeo },
        gameConfig,
        { khap: lastRound.accumulatedKhap, sanh: lastRound.accumulatedSanh },
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [players, state, validChatHeo, gameConfig, lastRound],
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
    JSON.stringify(state.chatHeoList) !==
      JSON.stringify(initialState.chatHeoList) ||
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

  // ── Kéo thả card đổi thứ hạng (kéo từ tay nắm GripVertical) ──
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = state.ranking.indexOf(String(active.id));
    const newIndex = state.ranking.indexOf(String(over.id));
    if (oldIndex < 0 || newIndex < 0) return;
    // Không cho kéo vào/vị trí bị ràng buộc bởi luật nhốt.
    if (lockedRanks.has(oldIndex) || lockedRanks.has(newIndex)) return;
    setState((prev) => {
      const next = [...prev.ranking];
      const [moved] = next.splice(oldIndex, 1);
      next.splice(newIndex, 0, moved);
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

  /** Thêm lượt chặt heo mới — chỉnh sửa ngay trên dòng (select box). */
  const addChatHeoRow = () => {
    setState((prev) => ({
      ...prev,
      chatHeoList: [
        ...prev.chatHeoList,
        {
          id: `ch-${Date.now()}-${prev.chatHeoList.length}`,
          chatterId: "",
          chatterName: "",
          victimId: "",
          victimName: "",
          heo: { do: 0, den: 0 },
        },
      ],
    }));
  };

  /** Tăng/giảm số heo đỏ/đen của một nạn nhân bị nhốt. */
  const updateNhotVictimHeo = (
    victimId: string,
    type: HeoType,
    delta: number,
  ) => {
    setState((prev) => {
      if (!prev.nhot) return prev;
      return {
        ...prev,
        nhot: {
          ...prev.nhot,
          victims: prev.nhot.victims.map((v) =>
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
        },
      };
    });
  };

  /** Đổi người chặt / người bị chặt của một lượt (kèm sync tên hiển thị). */
  const updateChatHeoPlayer = (
    id: string,
    field: "chatterId" | "victimId",
    playerId: string,
  ) => {
    setState((prev) => ({
      ...prev,
      chatHeoList: prev.chatHeoList.map((c) => {
        if (c.id !== id) return c;
        const next = { ...c, [field]: playerId };
        // Không cho hai người trùng nhau — tự gỡ lựa chọn bên kia.
        if (
          playerId &&
          next.chatterId &&
          next.chatterId === next.victimId
        ) {
          if (field === "chatterId") next.victimId = "";
          else next.chatterId = "";
        }
        return {
          ...next,
          chatterName:
            players.find((p) => p.id === next.chatterId)?.name ?? "",
          victimName:
            players.find((p) => p.id === next.victimId)?.name ?? "",
        };
      }),
    }));
  };

  const handleSave = async () => {
    if (!dirty || isSaving || isPaused) return;

    const accumulated = {
      khap: lastRound.accumulatedKhap,
      sanh: lastRound.accumulatedSanh,
    };
    const newScores = computeScores(
      players,
      { ...state, chatHeoList: validChatHeo },
      gameConfig,
      accumulated,
    );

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
      validChatHeo.forEach((c) => {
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
      // Chỉ lưu các lượt chặt đã chọn đủ người — bỏ dòng đang soạn dở.
      chatHeoList: validChatHeo,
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

            {/* ── 4 card theo thứ hạng (kéo thả đổi hạng từ tay nắm) ── */}
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <SortableContext
                items={state.ranking}
                strategy={verticalListSortingStrategy}
              >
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
                // Người bị nhốt không ra sảnh/khạp — chỉ sửa số heo của họ.
                const isNhotVictim = nhotVictimIds.includes(pid);

                // Badge đầu card: khi có nhốt, người nhốt/bị nhốt không tính
                // thứ hạng (hiện icon khóa/x); số thứ hạng chỉ tính cho các
                // vị trí còn lại (người ngoài), đánh số liên tục 1..k.
                const nhotterId = state.nhot?.nhotterId;
                const othersOrder = state.nhot
                  ? state.ranking.filter(
                      (id) => id !== nhotterId && !nhotVictimIds.includes(id),
                    )
                  : [];
                let badgeContent: React.ReactNode;
                let badgeBg: string;
                let badgeTitle: string;
                if (nhotterId && pid === nhotterId) {
                  badgeContent = <Lock className="size-4" />;
                  badgeBg = "bg-amber-500";
                  badgeTitle = "Người nhốt (không tính hạng)";
                } else if (isNhotVictim) {
                  badgeContent = <X className="size-4" />;
                  badgeBg = "bg-red-500";
                  badgeTitle = "Bị nhốt (không tính hạng)";
                } else if (state.nhot) {
                  // Nhốt 1: người ngoài hạng 2, 3. Nhốt 2: người ngoài hạng 3
                  // (khớp reRanking: người nhốt 1, người ngoài 3, victim cuối).
                  const startRank =
                    (state.nhot?.victims.length ?? 0) === 1 ? 2 : 3;
                  const pos = startRank + othersOrder.indexOf(pid);
                  badgeContent = pos;
                  badgeBg = RANK_BADGE_BG[pos - 1] ?? RANK_BADGE_BG[3];
                  badgeTitle = `Thứ hạng ${pos}`;
                } else {
                  badgeContent = index + 1;
                  badgeBg = RANK_BADGE_BG[index];
                  badgeTitle = `Thứ hạng ${index + 1}`;
                }

                const chipState = getChipMeta(pid, {
                  nhot: state.nhot,
                  nhotOthers,
                });

                return (
                  <SortableRankCard
                    key={pid}
                    id={pid}
                    disabled={lockedRanks.has(index)}
                  >
                    {({ listeners, isDragging }) => (
                  <div
                    className={cn(
                      "flex items-stretch gap-2 rounded-3xl border bg-white/[0.05] p-3 transition-colors",
                      chipState?.border ?? "border-white/10",
                      chipState?.bg ?? "",
                      isDragging &&
                        "border-amber-300/40 shadow-2xl shadow-black/50",
                    )}
                  >
                    {/* Tay nắm kéo thả — chỉ khởi động kéo từ đây */}
                    <button
                      type="button"
                      aria-label={`Kéo để đổi thứ hạng ${pShort(pid)}`}
                      disabled={lockedRanks.has(index)}
                      {...(listeners ?? {})}
                      className={cn(
                        "-ml-1.5 flex shrink-0 touch-none items-center transition",
                        lockedRanks.has(index)
                          ? "opacity-25"
                          : "cursor-grab text-white/40 hover:text-white/80 active:cursor-grabbing",
                      )}
                    >
                      <GripVertical className="size-4" />
                    </button>

                    {/* ── Cột 1: số thứ tự + tên + thay đổi, rồi khạp/sảnh ── */}
                    <div className="flex min-w-0 flex-1 flex-col gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={cn(
                            "flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-black leading-none text-white shadow-lg shadow-black/30",
                            badgeBg,
                          )}
                          title={badgeTitle}
                        >
                          {badgeContent}
                        </span>
                        <p className="min-w-0 truncate text-sm font-black uppercase tracking-wider text-white">
                          {pShort(pid)}
                        </p>
                        {chipState && (
                          <span
                            className={cn(
                              "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold",
                              chipState.cls,
                            )}
                          >
                            {chipState.icon}
                            {chipState.label}
                          </span>
                        )}
                        {/* Góc phải: thay đổi (vàng, nhỏ) + tổng điểm */}
                        <div className="ml-auto flex shrink-0 items-baseline gap-1.5">
                          {changed && (
                            <span
                              className="text-[11px] font-black tabular-nums text-yellow-400"
                              title={`Gốc ${fmtScore(oldScore)}`}
                            >
                              {fmtScore(score - oldScore)}
                            </span>
                          )}
                          <span
                            className={cn(
                              "text-xl font-black tabular-nums leading-none",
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
                      </div>

                      {/* Người bị nhốt: chỉ hiện heo đỏ/đen để sửa số lượng */}
                      {!frozen && isNhotVictim && (
                        <div className="flex items-center gap-1.5">
                          {(["do", "den"] as HeoType[]).map((t) => {
                            const count =
                              state.nhot?.victims.find(
                                (v) => v.victimId === pid,
                              )?.heo?.[t] ?? 0;
                            return (
                              <div
                                key={t}
                                className="flex flex-1 items-center justify-between gap-1 rounded-xl border border-white/10 bg-black/25 px-1.5 py-1"
                              >
                                <span
                                  className={cn(
                                    "rounded-full p-1",
                                    t === "den"
                                      ? "bg-neutral-200 text-neutral-900"
                                      : "bg-red-500 text-white",
                                    count > 0 ? "" : "opacity-50",
                                  )}
                                >
                                  <PiggyBank className="size-3.5" />
                                </span>
                                <span className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    aria-label={`Bớt heo ${t === "do" ? "đỏ" : "đen"} của ${pShort(pid)}`}
                                    onClick={() =>
                                      updateNhotVictimHeo(pid, t, -1)
                                    }
                                    disabled={count <= 0}
                                    className="flex size-6 items-center justify-center rounded-lg bg-white/10 font-black text-white hover:bg-white/20 disabled:opacity-30"
                                  >
                                    −
                                  </button>
                                  <span className="w-4 text-center text-sm font-black tabular-nums text-white">
                                    {count}
                                  </span>
                                  <button
                                    type="button"
                                    aria-label={`Thêm heo ${t === "do" ? "đỏ" : "đen"} của ${pShort(pid)}`}
                                    onClick={() =>
                                      updateNhotVictimHeo(pid, t, 1)
                                    }
                                    className="flex size-6 items-center justify-center rounded-lg bg-white/10 font-black text-white hover:bg-white/20"
                                  >
                                    +
                                  </button>
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Khạp / Sảnh */}
                      {!frozen && !isNhotVictim && (
                        <div className="flex flex-wrap items-center gap-1.5">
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
                          {/* Hệ số tích lũy của chính ván này */}
                          <span className="rounded-full bg-black/25 px-1.5 py-0.5 text-[10px] font-black tabular-nums normal-case opacity-90">
                            ×{lastRound.accumulatedKhap}
                          </span>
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
                          <span className="rounded-full bg-black/25 px-1.5 py-0.5 text-[10px] font-black tabular-nums normal-case opacity-90">
                            ×{lastRound.accumulatedSanh}
                          </span>
                        </button>
                        </div>
                      )}
                    </div>

                  </div>
                    )}
                  </SortableRankCard>
                );
              })}
            </div>
              </SortableContext>
            </DndContext>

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
                    onClick={addChatHeoRow}
                    className="h-8 gap-1 rounded-xl border-white/20 bg-white/10 px-2.5 text-[11px] font-bold text-white/80 hover:bg-white/20 hover:text-white"
                  >
                    <Plus className="size-3.5" />
                    Thêm lượt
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
                      Chưa có lượt chặt heo nào — bấm "Thêm lượt" để thêm.
                    </p>
                  )}
                  {state.chatHeoList.map((c) => (
                    <div
                      key={c.id}
                      className="flex flex-col gap-2 rounded-2xl border border-red-400/25 bg-red-500/10 p-3"
                    >
                      {/* Người chọn + bị chọn bằng select box */}
                      <div className="flex items-center gap-1.5">
                        <select
                          value={c.chatterId}
                          aria-label="Người chặt"
                          onChange={(e) =>
                            updateChatHeoPlayer(c.id, "chatterId", e.target.value)
                          }
                          className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black/40 px-2 py-1.5 text-xs font-black text-white outline-none focus:border-amber-300/50"
                        >
                          <option value="" disabled className="bg-neutral-900">
                            Người chặt
                          </option>
                          {players.map((p) => (
                            <option key={p.id} value={p.id} className="bg-neutral-900">
                              {pShort(p.id)}
                            </option>
                          ))}
                        </select>
                        <Scissors className="size-3.5 shrink-0 text-red-400" />
                        <select
                          value={c.victimId}
                          aria-label="Người bị chặt"
                          onChange={(e) =>
                            updateChatHeoPlayer(c.id, "victimId", e.target.value)
                          }
                          className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black/40 px-2 py-1.5 text-xs font-black text-white outline-none focus:border-red-400/50"
                        >
                          <option value="" disabled className="bg-neutral-900">
                            Bị chặt
                          </option>
                          {players.map((p) => (
                            <option key={p.id} value={p.id} className="bg-neutral-900">
                              {pShort(p.id)}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          aria-label="Xoá lượt chặt heo"
                          onClick={() => removeChatHeo(c.id)}
                          className="flex size-7 shrink-0 items-center justify-center rounded-full text-white/60 transition hover:bg-red-500/15 hover:text-red-300"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>

                      {/* Số lượng heo đỏ / đen */}
                      <div className="flex items-center gap-1.5">
                        {(["do", "den"] as HeoType[]).map((t) => (
                          <div
                            key={t}
                            className="flex flex-1 items-center justify-between gap-1 rounded-xl border border-white/10 bg-black/25 px-1.5 py-1"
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
                            <span className="flex items-center gap-1">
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
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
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
          {/* Overlay xác nhận khi huỷ lúc đã sửa — render BÊN TRONG dialog
              sửa (fixed phủ toàn màn hình, z cao hơn dialog) để không xung
              đột lớp portal với dialog ngoài và không ghi đè position của
              DialogContent (gây lệch vị trí dialog). */}
          {confirmClose && (
            <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
              <div className="w-full max-w-xs rounded-3xl border border-white/15 bg-[var(--felt-to)] p-5 text-center ring-1 ring-inset ring-white/10">
                <p className="text-sm font-black text-white">Bỏ thay đổi?</p>
                <p className="mt-1.5 text-xs leading-5 text-white/65">
                  Các chỉnh sửa cho ván {lastRound.roundNo} sẽ không được
                  lưu.
                </p>
                <div className="mt-4 grid grid-cols-2 gap-2">
                  <Button
                    variant="outline"
                    className="h-10 border-white/20 bg-white/10 font-black text-white hover:bg-white/20 hover:text-white"
                    onClick={() => setConfirmClose(false)}
                  >
                    Tiếp tục sửa
                  </Button>
                  <Button
                    className="h-10 bg-gradient-to-b from-red-500 to-red-700 font-black text-white hover:from-red-400 hover:to-red-600"
                    onClick={() => {
                      setConfirmClose(false);
                      onOpenChange(false);
                    }}
                  >
                    Bỏ thay đổi
                  </Button>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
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
      icon: <X className="size-3" />,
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
