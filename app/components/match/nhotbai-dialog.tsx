import type { Dispatch, SetStateAction } from "react";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import {
  ArrowLeftRight,
  Check,
  ChevronRight,
  Lock,
  PiggyBank,
  Plus,
  UserLock,
  UserRoundX,
  X,
} from "lucide-react";
import type { HeoType, VictimHeo } from "~/types/match.type";
import { cn } from "~/lib/utils";

/**
 * NhotBaiDialog
 * ──────────────────────────────────────────────────────────────
 * Form nhập liệu "Nhốt bài" (người nhốt, người bị nhốt, đền bài).
 * Giữ thiết kế "giao đấu" cũ (vùng vàng = người nhốt, vùng đỏ =
 * người bị nhốt, đường khóa nét đứt ở giữa) và cải thiện thao tác:
 *
 * - Chip trạng thái vùng (Chạm để chọn / Đã chọn X) — nhận biết
 *   tức thì bước nào xong, bước nào đang chờ (chip pending nhấp nháy)
 * - Cả hàng victim là nút bấm thật (checkbox tròn + tên) — tap target
 *   lớn, có dấu hiệu chọn rõ ràng thay vì chỉ bấm được đúng chữ
 * - Bộ đếm heo tách hàng riêng, có nhãn "Heo đỏ / Heo đen" + nút
 *   −/+ cỡ to (dễ bấm trên điện thoại)
 * - Dòng tóm tắt trực quan "A 🔒 B, C" trước khi Chốt + giải thích
 *   vì sao nút Chốt đang disabled
 * - Đường khóa chuyển xanh + sáng khi form hoàn tất ("sẵn sàng khóa")
 * - Đền bài: có mô tả nghĩa luật, đánh số bước 1/2 và nút "Bỏ đền"
 *   rõ chữ thay vì chỉ dấu ✕
 */

export interface NhotBaiPlayer {
  id: string;
  name: string;
}

export interface NhotBaiDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;

  players: NhotBaiPlayer[];

  nhotForm: { nhotterId: string; victims: VictimHeo[] };
  setNhotForm: Dispatch<
    SetStateAction<{ nhotterId: string; victims: VictimHeo[] }>
  >;
  nhotFormVictimIds: string[];

  showDenBai: boolean;
  setShowDenBai: (value: boolean) => void;
  dennerId: string | null;
  setDennerId: (id: string | null) => void;
  denForIds: string[];
  setDenForIds: Dispatch<SetStateAction<string[]>>;
  dennerCandidates: string[];
  denForCandidates: string[];

  toggleNhotVictim: (playerId: string) => void;
  updateVictimHeo: (victimId: string, type: HeoType, delta: number) => void;
  /** Chốt nhốt — lưu form hiện tại thành 1 mục trong nhotList (xử lý ở match.tsx) */
  addNhot: () => void;
  /** Hủy — xóa trắng form nhập liệu (xử lý ở match.tsx) */
  removeNhot: () => void;

  pShort: (id: string) => string;
}

export function NhotBaiDialog({
  open,
  onOpenChange,
  players,
  nhotForm,
  setNhotForm,
  nhotFormVictimIds,
  showDenBai,
  setShowDenBai,
  dennerId,
  setDennerId,
  denForIds,
  setDenForIds,
  dennerCandidates,
  denForCandidates,
  toggleNhotVictim,
  updateVictimHeo,
  addNhot,
  removeNhot,
  pShort,
}: NhotBaiDialogProps) {
  const victimCount = nhotForm.victims.length;
  const canConfirm = Boolean(nhotForm.nhotterId) && victimCount > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[85vh] flex-col gap-0 rounded-[2rem] border-white/15 bg-[var(--felt-to)] p-0 text-white ring-1 ring-inset ring-white/10 sm:max-w-md">
        <DialogHeader className="shrink-0 flex-row items-center gap-3 space-y-0 px-4 py-4 text-left">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-400/15 text-amber-300 ring-1 ring-amber-300/25">
            <Lock className="size-5" />
          </div>
          <div>
            <DialogTitle className="text-sm font-black text-white">
              Nhốt Bài
            </DialogTitle>
            <DialogDescription className="text-xs text-white/55">
              Thiết lập người nhốt, bị nhốt và đền bài
            </DialogDescription>
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-4 pb-2">
          {/* ── Sân khấu giao đấu: người nhốt 🔒 → người bị nhốt ── */}
          <div className="overflow-hidden rounded-3xl border border-white/10 bg-black/25 shadow-inner">
            {/* Vùng người nhốt — vàng gold, elevated */}
            <div
              className={cn(
                "p-4 transition-colors duration-300",
                nhotForm.nhotterId
                  ? "bg-amber-400/[0.12]"
                  : "bg-amber-400/[0.06]",
              )}
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div
                    className={cn(
                      "flex size-10 shrink-0 items-center justify-center rounded-2xl ring-1 transition-colors duration-300",
                      nhotForm.nhotterId
                        ? "bg-amber-400 text-amber-950 shadow-lg shadow-amber-500/40 ring-amber-200/60"
                        : "bg-amber-400/20 text-amber-300 ring-amber-300/40",
                    )}
                  >
                    <UserLock className="size-5" />
                  </div>
                  <p className="text-xs font-black uppercase tracking-[0.18em] text-amber-300">
                    Người nhốt
                  </p>
                </div>
                {/* Chip trạng thái: nhận biết tức thì vùng này đã xong chưa */}
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-wider",
                    nhotForm.nhotterId
                      ? "border-emerald-300/40 bg-emerald-400/15 text-emerald-300"
                      : "animate-pulse border-amber-300/40 bg-amber-400/10 text-amber-300",
                  )}
                >
                  {nhotForm.nhotterId ? (
                    <>
                      <Check className="size-3" strokeWidth={3} />
                      Đã chọn {pShort(nhotForm.nhotterId)}
                    </>
                  ) : (
                    "Chạm để chọn"
                  )}
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                {players.map((p) => {
                  const selected = nhotForm.nhotterId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() =>
                        setNhotForm((f) => ({
                          ...f,
                          nhotterId: p.id,
                          victims: f.victims.filter(
                            (v) => v.victimId !== p.id,
                          ),
                        }))
                      }
                      className={cn(
                        "flex cursor-pointer gap-0.5 rounded-2xl border px-3 py-2 font-black uppercase tracking-wider transition-colors duration-300",
                        selected
                          ? "border-amber-300 bg-amber-400 text-amber-950 shadow-md shadow-amber-500/30"
                          : "border-white/15 bg-white/[0.07] text-white/70 hover:border-amber-300/50 hover:text-amber-200",
                      )}
                    >
                      {selected && <Check size={18} strokeWidth={3} />}
                      {pShort(p.id)}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Đường khóa nét đứt — "khóa tại đây", sáng xanh khi sẵn sàng */}
            <div className="relative flex items-center bg-black/30 px-3 py-1">
              <div className="h-0 flex-1 border-t-2 border-dashed border-white/20" />
              <div
                title={canConfirm ? "Sẵn sàng chốt nhốt" : "Khóa tại đây"}
                className={cn(
                  "mx-3 flex size-8 shrink-0 items-center justify-center rounded-full shadow-lg ring-1 transition-colors duration-300",
                  canConfirm
                    ? "bg-emerald-500/90 shadow-emerald-500/40 ring-emerald-300/50"
                    : "bg-[var(--felt-to)] ring-white/20",
                )}
              >
                <Lock
                  className={cn(
                    "size-4 transition-colors duration-300",
                    canConfirm ? "text-white" : "text-amber-300",
                  )}
                />
              </div>
              <div className="h-0 flex-1 border-t-2 border-dashed border-white/20" />
            </div>

            {/* Vùng người bị nhốt — đỏ, dashed như "được đánh dấu khóa" */}
            <div
              className={cn(
                "border-t border-white/5 p-4 transition-colors duration-300",
                victimCount ? "bg-red-500/[0.14]" : "bg-red-500/[0.07]",
              )}
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div
                    className={cn(
                      "flex size-10 shrink-0 items-center justify-center rounded-2xl ring-1 transition-colors duration-300",
                      victimCount
                        ? "bg-red-500 text-white shadow-lg shadow-red-500/40 ring-red-300/60"
                        : "bg-red-500/20 text-red-300 ring-red-400/40",
                    )}
                  >
                    <UserRoundX className="size-5" />
                  </div>
                  <p className="text-xs font-black uppercase tracking-[0.18em] text-red-300">
                    Người bị nhốt
                  </p>
                </div>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-wider",
                    victimCount
                      ? "border-emerald-300/40 bg-emerald-400/15 text-emerald-300"
                      : "border-red-400/40 bg-red-500/10 text-red-300",
                    !victimCount && nhotForm.nhotterId && "animate-pulse",
                  )}
                >
                  {victimCount ? (
                    <>
                      <Check className="size-3" strokeWidth={3} />
                      Đã chọn {victimCount} người
                    </>
                  ) : (
                    "Chạm để chọn"
                  )}
                </span>
              </div>

              <div className="flex flex-col gap-1.5">
                {players
                  .filter((p) => p.id !== nhotForm.nhotterId)
                  .map((p) => {
                    const victimData = nhotForm.victims.find(
                      (v) => v.victimId === p.id,
                    );
                    const isVictim = Boolean(victimData);

                    return (
                      <div
                        key={p.id}
                        className={cn(
                          "rounded-2xl border transition-colors duration-300",
                          isVictim
                            ? "border-red-400/40 bg-red-500/15 shadow-sm shadow-red-500/10"
                            : "border-white/10 bg-white/[0.04]",
                        )}
                      >
                        {/* Cả hàng là nút bấm — target lớn, có checkbox nhận biết */}
                        <button
                          type="button"
                          aria-pressed={isVictim}
                          onClick={() => toggleNhotVictim(p.id)}
                          className="flex min-h-12 w-full cursor-pointer items-center gap-2.5 rounded-2xl px-3 py-2 text-left transition-colors hover:bg-white/5"
                        >
                          <span
                            className={cn(
                              "flex size-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors duration-300",
                              isVictim
                                ? "border-red-400 bg-red-500 text-white"
                                : "border-dashed border-white/30 text-transparent",
                            )}
                          >
                            <Check className="size-3.5" strokeWidth={3} />
                          </span>
                          <span
                            className={cn(
                              "font-black uppercase tracking-wider",
                              isVictim ? "text-red-300" : "text-white/55",
                            )}
                          >
                            {pShort(p.id).slice(0, 5)}
                          </span>
                          {!isVictim && (
                            <ChevronRight className="ml-auto size-4 text-white/25" />
                          )}
                        </button>

                        {/* Heo đỏ / đen — tách hàng riêng, nút to có nhãn */}
                        {isVictim && (
                          <div className="flex items-center gap-2 px-3 pb-2.5">
                            {(["do", "den"] as HeoType[]).map((t) => {
                              const count = victimData?.heo?.[t] ?? 0;
                              return (
                                <div
                                  key={t}
                                  className="flex flex-1 items-center justify-between gap-1 rounded-xl border border-white/10 bg-black/25 px-2 py-1.5"
                                >
                                  <span className="flex items-center gap-1.5 text-[11px] font-bold text-white/70">
                                    <PiggyBank
                                      className={cn(
                                        "size-3.5",
                                        t === "do"
                                          ? "text-red-400"
                                          : "text-white/50",
                                      )}
                                    />
                                    {t === "do" ? "Heo đỏ" : "Heo đen"}
                                  </span>
                                  <span className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      aria-label={`Bớt ${t === "do" ? "heo đỏ" : "heo đen"}`}
                                      onClick={() =>
                                        updateVictimHeo(p.id, t, -1)
                                      }
                                      disabled={count <= 0}
                                      className="flex size-7 cursor-pointer items-center justify-center rounded-full bg-white/10 font-black text-white transition hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-30"
                                    >
                                      −
                                    </button>
                                    <span className="w-4 text-center font-black tabular-nums text-white">
                                      {count}
                                    </span>
                                    <button
                                      type="button"
                                      aria-label={`Thêm ${t === "do" ? "heo đỏ" : "heo đen"}`}
                                      onClick={() =>
                                        updateVictimHeo(p.id, t, 1)
                                      }
                                      className="flex size-7 cursor-pointer items-center justify-center rounded-full bg-white/10 font-black text-white transition hover:bg-white/20"
                                    >
                                      +
                                    </button>
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>
          </div>

          {/* ── Tóm tắt trực quan trước khi chốt ── */}
          {canConfirm && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5 rounded-2xl border border-white/10 bg-white/[0.06] px-3 py-2">
              <span className="inline-flex items-center gap-1 text-xs font-black text-amber-300">
                <UserLock className="size-3.5" />
                {pShort(nhotForm.nhotterId)}
              </span>
              <Lock className="size-3.5 text-white/35" />
              {nhotForm.victims.map((v) => {
                const heoTotal = (v.heo?.do ?? 0) + (v.heo?.den ?? 0);
                return (
                  <span
                    key={v.victimId}
                    className="inline-flex items-center gap-1 rounded-full border border-red-400/30 bg-red-500/15 px-2 py-0.5 text-xs font-black text-red-300"
                  >
                    {pShort(v.victimId)}
                    {heoTotal > 0 && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-white/60">
                        <PiggyBank className="size-3" />
                        {heoTotal}
                      </span>
                    )}
                  </span>
                );
              })}
            </div>
          )}

          {/* ── Đền bài: lồng bên trong dialog Nhốt Bài, không tách riêng ── */}
          {showDenBai && (
            <div className="mt-4 rounded-3xl border border-red-400/25 bg-red-500/[0.08] p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-2xl bg-red-500/20 text-red-300 ring-1 ring-red-400/40">
                    <ArrowLeftRight className="size-4" />
                  </div>
                  <div>
                    <p className="text-xs font-black uppercase tracking-wide text-red-300">
                      Đền bài
                    </p>
                    <p className="text-[10px] font-semibold leading-4 text-white/45">
                      Một người bị nhốt đền cho người bị nhốt còn lại
                    </p>
                  </div>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  onClick={() => {
                    setShowDenBai(false);
                    setDennerId(null);
                    setDenForIds([]);
                  }}
                  className="h-8 shrink-0 gap-1 rounded-xl border-white/20 bg-white/10 px-2.5 text-[11px] font-bold text-white/80 hover:bg-white/20 hover:text-white"
                >
                  <X className="size-3.5" />
                  Bỏ đền
                </Button>
              </div>

              <div className="mt-3">
                <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.18em] text-white/55">
                  <span className="flex size-4 items-center justify-center rounded-full bg-red-500 text-[9px] font-black text-white">
                    1
                  </span>
                  Người đền
                </p>
                <div className="flex flex-wrap gap-1">
                  {dennerCandidates.map((pid) => {
                    const selected = dennerId === pid;
                    return (
                      <button
                        key={pid}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          setDennerId(pid);
                          setDenForIds(
                            denForCandidates.filter((id) => id !== pid),
                          );
                        }}
                        className={cn(
                          "cursor-pointer rounded-2xl border px-3 py-2 font-black uppercase tracking-wider transition-colors duration-300",
                          selected
                            ? "border-red-400 bg-red-500 text-white shadow-md shadow-red-500/30"
                            : "border-white/15 bg-white/[0.07] text-white/80 hover:border-red-400/50 hover:text-red-300",
                        )}
                      >
                        {selected && (
                          <Check
                            size={18}
                            strokeWidth={3}
                            className="mr-1 inline"
                          />
                        )}
                        {pShort(pid)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {dennerId && denForCandidates.length > 0 && (
                <div className="mt-3">
                  <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.18em] text-white/55">
                    <span className="flex size-4 items-center justify-center rounded-full bg-amber-400 text-[9px] font-black text-amber-950">
                      2
                    </span>
                    Người được đền
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {denForCandidates.map((pid) => {
                      const selected = denForIds.includes(pid);
                      return (
                        <button
                          key={pid}
                          type="button"
                          aria-pressed={selected}
                          onClick={() =>
                            setDenForIds((prev) =>
                              prev.includes(pid)
                                ? prev.filter((id) => id !== pid)
                                : [...prev, pid],
                            )
                          }
                          className={cn(
                            "cursor-pointer rounded-2xl border px-3 py-2 font-black uppercase tracking-wider transition-colors duration-300",
                            selected
                              ? "border-amber-300 bg-amber-400 text-amber-950 shadow-md shadow-amber-500/30"
                              : "border-white/15 bg-white/[0.07] text-white/80 hover:border-amber-300/50 hover:text-amber-200",
                          )}
                        >
                          {selected && (
                            <Check
                              size={18}
                              strokeWidth={3}
                              className="mr-1 inline"
                            />
                          )}
                          {pShort(pid)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="shrink-0 px-4 pb-4">
          {nhotFormVictimIds.length > 1 && !showDenBai && (
            <Button
              variant="outline"
              size="sm"
              type="button"
              className="mt-2 h-10 w-full border-amber-300/40 bg-amber-400/10 font-black text-amber-300 hover:bg-amber-400/20 hover:text-amber-200"
              onClick={() => setShowDenBai(true)}
            >
              <Plus className="size-3.5" />
              Thêm đền bài
            </Button>
          )}

          <div className="mt-2 grid grid-cols-[8fr_2fr] gap-2 pt-1">
            <Button
              size="sm"
              className="h-10 border-2 border-emerald-300/40 bg-gradient-to-b from-emerald-500 to-emerald-700 font-black text-white shadow-lg hover:from-emerald-400 hover:to-emerald-600"
              onClick={addNhot}
              disabled={!canConfirm}
            >
              <Check className="size-4" strokeWidth={3} />
              Chốt nhốt {dennerId ? "+ đền bài" : ""}
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-10 border-white/20 bg-white/10 font-black text-white hover:bg-white/20 hover:text-white"
              onClick={() => removeNhot()}
            >
              Hủy
            </Button>
          </div>

          {!canConfirm && (
            <p className="mt-2 text-center text-[11px] font-semibold text-white/45">
              Chọn người nhốt và ít nhất 1 người bị nhốt để chốt
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
