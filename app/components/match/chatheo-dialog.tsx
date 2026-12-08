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
  PiggyBank,
  Scissors,
  UserRoundPlus,
  UserRoundMinus,
} from "lucide-react";
import type { HeoType } from "~/types/match.type";
import { cn } from "~/lib/utils";

/**
 * ChatHeoDialog
 * ──────────────────────────────────────────────────────────────
 * Chỉ tách phần FORM nhập liệu của "Chặt heo" (chọn người chặt,
 * người bị chặt, số lượng heo) thành Dialog (shadcn/ui).
 *
 * Danh sách các lượt chặt heo đã chốt (`chatHeoList`) KHÔNG nằm
 * trong component này — vẫn hiển thị/quản lý trong match.tsx như
 * code gốc (đoạn `chatHeoList.filter(...).map(...)`).
 */

export interface ChatHeoPlayer {
  id: string;
  name: string;
}

export interface ChatHeoDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;

  players: ChatHeoPlayer[];

  chatForm: {
    chatterId: string;
    victimId: string;
    heo: { do: number; den: number };
  };
  setChatForm: Dispatch<
    SetStateAction<{
      chatterId: string;
      victimId: string;
      heo: { do: number; den: number };
    }>
  >;

  nhotVictimIds: string[];

  /** Chốt chặt heo — thêm 1 mục vào chatHeoList (xử lý ở match.tsx) */
  addChatHeo: () => void;
  updateChatFormHeo: (type: HeoType, delta: number) => void;

  pShort: (id: string) => string;
}

export function ChatHeoDialog({
  open,
  onOpenChange,
  players,
  chatForm,
  setChatForm,
  nhotVictimIds,
  addChatHeo,
  updateChatFormHeo,
  pShort,
}: ChatHeoDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] gap-0 overflow-y-auto rounded-[2rem] border-white/15 bg-black/30 backdrop-blur-md dark:bg-black/50 p-0 text-white ring-1 ring-inset ring-white/10 sm:max-w-md">
        <DialogHeader className="flex-row items-center gap-3 space-y-0 px-4 py-4 text-left">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-red-500/15 text-red-400 ring-1 ring-red-400/25">
            <Scissors className="size-5" />
          </div>
          <div>
            <DialogTitle className="text-sm font-black text-white">
              Thêm Chặt Heo
            </DialogTitle>
            <DialogDescription className="text-xs text-white/55">
              Chọn người chặt, người bị chặt và số lượng heo.
            </DialogDescription>
          </div>
        </DialogHeader>

        <div className="flex flex-col gap-6 px-4 pb-4">
          <div className="flex flex-col gap-6">
            {/* ── Sân khấu giao đấu: người chặt ✂️ → người bị chặt ── */}
            <div className="overflow-hidden rounded-3xl border border-white/10 bg-black/25 shadow-inner">
              {/* Vùng người chặt — vàng gold, elevated */}
              <div
                className={cn(
                  "p-4 transition-colors duration-300",
                  chatForm.chatterId
                    ? "bg-amber-400/[0.12]"
                    : "bg-amber-400/[0.06]",
                )}
              >
                <div className="mb-3 flex items-center gap-2.5">
                  <div
                    className={cn(
                      "flex size-10 shrink-0 items-center justify-center rounded-2xl ring-1 transition-colors duration-300",
                      chatForm.chatterId
                        ? "bg-amber-400 text-amber-950 shadow-lg shadow-amber-500/40 ring-amber-200/60"
                        : "bg-amber-400/20 text-amber-300 ring-amber-300/40",
                    )}
                  >
                    <Scissors className="size-5" />
                  </div>
                  <div>
                    <p className="text-xs font-black uppercase tracking-[0.18em] text-amber-300">
                      Người chặt
                    </p>
                    <p className="text-[10px] font-semibold text-white/45">
                      {chatForm.chatterId
                        ? `Đã chọn ${pShort(chatForm.chatterId)}`
                        : "Chạm để chọn"}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {players
                    .filter((p) => !nhotVictimIds.includes(p.id))
                    .map((p) => (
                      <button
                        key={p.id}
                        onClick={() =>
                          setChatForm((f) => ({
                            ...f,
                            chatterId: p.id,
                            victimId:
                              f.victimId && nhotVictimIds.includes(f.victimId)
                                ? ""
                                : f.victimId,
                          }))
                        }
                        className={`relative z-10 flex gap-0.5 tracking-wider rounded-2xl border px-3 py-2 font-black transition-colors duration-300 uppercase ${
                          chatForm.chatterId === p.id
                            ? "border-amber-300 bg-amber-400 text-amber-950 shadow-md shadow-amber-500/30"
                            : "border-white/15 bg-white/[0.07] text-white/70 hover:border-amber-300/50 hover:text-amber-200"
                        }`}
                      >
                        {chatForm.chatterId === p.id && <Check size={18} />}
                        {pShort(p.id)}
                      </button>
                    ))}
                </div>
              </div>

              {/* Đường cắt nét đứt — "cắt tại đây" */}
              <div className="relative flex items-center bg-black/30 px-3 py-1">
                <div className="h-0 flex-1 border-t-2 border-dashed border-white/20" />
                <div className="mx-3 flex size-8 shrink-0 items-center justify-center rounded-full bg-black/60 shadow-lg ring-1 ring-white/20">
                  <Scissors className="size-4 text-amber-300" />
                </div>
                <div className="h-0 flex-1 border-t-2 border-dashed border-white/20" />
              </div>

              {/* Vùng người bị chặt — đỏ, dashed border như "được đánh dấu cắt" */}
              <div
                className={cn(
                  "border-t border-white/5 p-4 transition-colors duration-300",
                  chatForm.victimId
                    ? "bg-red-500/[0.14]"
                    : "bg-red-500/[0.07]",
                )}
              >
                <div className="mb-3 flex items-center gap-2.5">
                  <div
                    className={cn(
                      "flex size-10 shrink-0 items-center justify-center rounded-2xl ring-1 transition-colors duration-300",
                      chatForm.victimId
                        ? "bg-red-500 text-white shadow-lg shadow-red-500/40 ring-red-300/60"
                        : "bg-red-500/20 text-red-300 ring-red-400/40",
                    )}
                  >
                    <PiggyBank className="size-5" />
                  </div>
                  <div>
                    <p className="text-xs font-black uppercase tracking-[0.18em] text-red-300">
                      Người bị chặt
                    </p>
                    <p className="text-[10px] font-semibold text-white/45">
                      {chatForm.victimId
                        ? `Đã chọn ${pShort(chatForm.victimId)}`
                        : "Chạm để chọn"}
                    </p>
                  </div>
                </div>

                <div className="relative z-10 flex flex-wrap gap-2">
                  {players
                    .filter(
                      (p) =>
                        p.id !== chatForm.chatterId &&
                        !nhotVictimIds.includes(p.id),
                    )
                    .map((p) => (
                      <button
                        key={p.id}
                        onClick={() =>
                          setChatForm((f) => ({ ...f, victimId: p.id }))
                        }
                        className={`relative z-10 flex gap-0.5 tracking-wider rounded-2xl border px-3 py-2 font-black transition-colors duration-300 uppercase ${
                          chatForm.victimId === p.id
                            ? "border-red-400 bg-red-500 text-white shadow-md shadow-red-500/30"
                            : "border-white/15 bg-white/[0.07] text-red-300/80 hover:border-red-400/50 hover:text-red-300"
                        }`}
                      >
                        {chatForm.victimId === p.id && <Check size={18} />}
                        {pShort(p.id)}
                      </button>
                    ))}
                </div>
              </div>
            </div>

            <div>
              <p className="text-xs font-bold flex items-end gap-2 uppercase tracking-wide text-white/60">
                <PiggyBank className="size-6 text-amber-300" /> Số lượng heo
              </p>
              <div className="mt-2 flex gap-4">
                {(["do", "den"] as HeoType[]).map((t) => (
                  <div
                    key={t}
                    className="flex flex-1 items-center justify-between gap-0.5 rounded-2xl border border-white/15 bg-white/[0.07] p-2"
                  >
                    <span
                      className={cn(
                        "rounded-full p-2 text-[16px] text-center font-black transition-colors duration-300",
                        t === "den"
                          ? "bg-neutral-200 text-neutral-900"
                          : "bg-red-500 text-white",
                        chatForm.heo[t] > 0 ? "" : "opacity-50",
                      )}
                    >
                      <PiggyBank className="size-6" />
                    </span>
                    <button
                      onClick={() => updateChatFormHeo(t, -1)}
                      className="relative z-10 size-8 rounded-full bg-white/10 font-black text-white transition hover:bg-white/20"
                    >
                      −
                    </button>
                    <span className="w-5 text-center text-base font-black text-white">
                      {chatForm.heo[t]}
                    </span>
                    <button
                      onClick={() => updateChatFormHeo(t, 1)}
                      className="relative z-10 size-8 rounded-full bg-white/10 font-black text-white transition hover:bg-white/20"
                    >
                      +
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="relative z-10 grid grid-cols-[8fr_2fr] gap-2 pt-1">
              <Button
                size="sm"
                className="h-10 border-2 border-emerald-300/40 bg-gradient-to-b from-emerald-500 to-emerald-700 font-black text-white shadow-lg hover:from-emerald-400 hover:to-emerald-600"
                onClick={addChatHeo}
                disabled={
                  !chatForm.chatterId ||
                  !chatForm.victimId ||
                  (!chatForm.heo.do && !chatForm.heo.den)
                }
              >
                <Check className="size-4" />
                Chốt chặt heo
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-10 border-white/20 bg-white/10 font-black text-white hover:bg-white/20 hover:text-white"
                onClick={() => onOpenChange(false)}
              >
                Hủy
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
