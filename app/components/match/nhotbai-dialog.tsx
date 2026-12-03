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
  Check,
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
 * Chỉ tách phần FORM nhập liệu của "Nhốt bài" (chọn người nhốt,
 * người bị nhốt, đền bài) thành Dialog (shadcn/ui).
 *
 * Phần kết quả sau khi đã "Chốt nhốt" (khối tóm tắt hiển thị
 * điểm nhận/mất, nút "Chọn lại"...) KHÔNG nằm trong component
 * này — vẫn giữ nguyên trong match.tsx như code gốc.
 *
 * Phần "Đền bài" vẫn lồng bên trong dialog này (không tách dialog riêng).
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

        <div className="flex-1 overflow-y-auto px-4">
          <div>
            <p className="text-xs flex items-end gap-2 font-bold uppercase tracking-wide text-white/60">
              <UserLock className="size-6 text-amber-300" /> Người nhốt
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {players.map((p) => (
                <button
                  key={p.id}
                  onClick={() =>
                    setNhotForm((f) => ({
                      ...f,
                      nhotterId: p.id,
                      victims: f.victims.filter((v) => v.victimId !== p.id),
                    }))
                  }
                  className={`relative z-10 uppercase flex gap-0.5 tracking-wider rounded-2xl border px-3 py-2 font-black transition-colors duration-300 ${
                    nhotForm.nhotterId === p.id
                      ? "border-amber-300/60 bg-amber-400/20 text-amber-200"
                      : "border-white/20 bg-white/10 text-white/70 hover:border-amber-300/40 hover:text-amber-200"
                  }`}
                >
                  {nhotForm.nhotterId === p.id && <Check size={18} />}
                  {pShort(p.id)}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mt-4 text-xs flex items-end gap-2 font-bold uppercase tracking-wide text-white/60">
              <UserRoundX className="size-6 text-red-400" /> Người bị nhốt
            </p>
            <div className="mt-2 flex flex-col gap-1">
              {players
                .filter((p) => p.id !== nhotForm.nhotterId)
                .map((p) => {
                  const isVictim = nhotForm.victims.some(
                    (v) => v.victimId === p.id,
                  );
                  const victimData = nhotForm.victims.find(
                    (v) => v.victimId === p.id,
                  );
                  const vicTimHeoCount = victimData?.heo;

                  return (
                    <div
                      key={p.id}
                      className={`flex h-14 items-center justify-between gap-1 rounded-2xl border px-3 py-2 transition-colors duration-300 ${
                        isVictim
                          ? "border-red-400/30 bg-red-500/10"
                          : "border-white/15 bg-white/[0.05]"
                      }`}
                    >
                      <div
                        className={cn(
                          `relative z-10 flex flex-1 gap-0.5 uppercase tracking-wider font-black`,
                          isVictim ? "text-red-300" : "text-white/55",
                        )}
                        onClick={() => toggleNhotVictim(p.id)}
                      >
                        <Check
                          size={18}
                          className={`${isVictim ? "visible" : "invisible"}`}
                        />{" "}
                        {pShort(p.id).slice(0, 5)}
                      </div>
                      {isVictim && (
                        <div className="flex gap-2">
                          {(["do", "den"] as HeoType[]).map((t) => (
                            <div
                              key={t}
                              className="flex items-center gap-0.5 text-base"
                            >
                              <span
                                className={cn(
                                  "rounded-full p-1 font-black",
                                  t === "den"
                                    ? "bg-neutral-200 text-neutral-900"
                                    : "bg-red-500 text-white",
                                  Boolean(vicTimHeoCount?.[t]) ? "" : "opacity-50",
                                )}
                              >
                                <PiggyBank className="size-4" color="#fff" />
                              </span>
                              <button
                                onClick={() => updateVictimHeo(p.id, t, -1)}
                                className="relative z-10 size-7 rounded-full bg-white/10 font-black text-white transition hover:bg-white/20"
                                disabled={!Boolean(vicTimHeoCount?.[t])}
                              >
                                −
                              </button>
                              <span className="w-4 text-center font-black text-white">
                                {vicTimHeoCount?.[t] ?? 0}
                              </span>
                              <button
                                onClick={() => updateVictimHeo(p.id, t, 1)}
                                className="relative z-10 size-7 rounded-full bg-white/10 font-black text-white transition hover:bg-white/20"
                              >
                                +
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          </div>

          {/* ── Đền bài: lồng bên trong dialog Nhốt Bài, không tách riêng ── */}
          {showDenBai && (
            <div className="mt-4 rounded-3xl border border-white/10 bg-white/[0.05] p-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wide text-white/60">
                    Người đền bài
                  </p>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setShowDenBai(false);
                      setDennerId(null);
                      setDenForIds([]);
                    }}
                    className="relative z-10 h-9 gap-1.5 text-xs font-bold text-white/70 hover:bg-white/10 hover:text-white sm:h-10"
                    type="button"
                  >
                    <X className="size-5" />
                  </Button>
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {dennerCandidates.map((pid) => {
                    const selected = dennerId === pid;
                    return (
                      <button
                        key={pid}
                        onClick={() => {
                          setDennerId(pid);
                          setDenForIds(
                            denForCandidates.filter((id) => id !== pid),
                          );
                        }}
                        className={`relative z-10 uppercase tracking-wider rounded-2xl border px-3 py-2 font-black transition-colors ${
                          selected
                            ? "border-red-400/60 bg-red-500/20 text-red-300"
                            : "border-white/20 bg-white/10 text-white/80 hover:border-red-400/40 hover:text-red-300"
                        }`}
                      >
                        {pShort(pid)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {dennerId && denForCandidates.length > 0 && (
                <div className="mt-4">
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-xs font-bold uppercase tracking-wide text-white/60">
                      Người được đền
                    </p>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {denForCandidates.map((pid) => {
                      const selected = denForIds.includes(pid);
                      return (
                        <button
                          key={pid}
                          onClick={() =>
                            setDenForIds((prev) =>
                              prev.includes(pid)
                                ? prev.filter((id) => id !== pid)
                                : [...prev, pid],
                            )
                          }
                          className={`relative z-10 uppercase tracking-wider rounded-2xl border px-3 py-2 font-black transition-colors ${
                            selected
                              ? "border-amber-300/60 bg-amber-400/20 text-amber-200"
                              : "border-white/20 bg-white/10 text-white/80 hover:border-amber-300/40 hover:text-amber-200"
                          }`}
                        >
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
              className="relative z-10 mt-2 h-10 w-full border-amber-300/40 bg-amber-400/10 font-black text-amber-300 hover:bg-amber-400/20 hover:text-amber-200"
              onClick={() => setShowDenBai(true)}
            >
              <Plus className="size-3.5" />
              Đền bài
            </Button>
          )}

          <div className="relative z-20 mt-2 grid grid-cols-[8fr_2fr] gap-2 pt-1">
            <Button
              size="sm"
              className="relative z-10 h-10 border-2 border-emerald-300/40 bg-gradient-to-b from-emerald-500 to-emerald-700 font-black text-white shadow-lg hover:from-emerald-400 hover:to-emerald-600"
              onClick={addNhot}
              disabled={!nhotForm.nhotterId || nhotForm.victims.length === 0}
            >
              Chốt nhốt {dennerId ? "và đền bài" : ""}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="relative z-10 h-10 font-black text-white/70 hover:bg-white/10 hover:text-white"
              onClick={() => removeNhot()}
            >
              Hủy
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
