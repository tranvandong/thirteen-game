import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { Crown, Lock, UserRoundX, X } from "lucide-react";
import type { Player } from "~/stores/useSessionStore";
import type { GameConfigs, NhotBai } from "~/types/match.type";

export interface NhotBaiResultCardProps {
  nhotList: NhotBai[];
  confirmNhot: boolean;
  gameConfig: GameConfigs;
  players: Player[];
  pShort: (id: string) => string;
  nhotterId: string | null;
  nhotVictimIds: string[];
  nhotOthers: string[];
  denBaiLosses: Record<string, number>;
  nhotCount: number;
  onClose: () => void;
  onReset: () => void;
}

/**
 * Hiển thị kết quả của lượt "Nhốt bài" đã chốt (khối tóm tắt điểm
 * nhận/mất, đền bài, nút "Chọn lại"). Tách ra từ match.tsx.
 */
export function NhotBaiResultCard({
  nhotList,
  confirmNhot,
  gameConfig,
  players,
  pShort,
  nhotterId,
  nhotVictimIds,
  nhotOthers,
  denBaiLosses,
  nhotCount,
  onClose,
  onReset,
}: NhotBaiResultCardProps) {
  return (
    <Card className="overflow-hidden rounded-3xl border border-white/15 bg-black/30 shadow-xl shadow-black/30 ring-1 ring-inset ring-white/10 backdrop-blur-md dark:bg-black/50">
      <button className="flex w-full items-center justify-between px-4 py-4 text-left transition-colors hover:bg-white/5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-amber-400/15 text-amber-300 ring-1 ring-amber-300/25">
            <Lock className="size-5" />
          </div>
          <div>
            <p className="text-sm font-black text-white">Nhốt Bài</p>
            <p className="text-xs text-white/55">
              Thiết lập người nhốt, bị nhốt và đền bài
            </p>
          </div>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={onClose}
          className="relative z-10 h-9 gap-1.5 text-xs font-bold text-white/70 hover:bg-white/10 hover:text-white sm:h-10"
          type="submit"
        >
          <X className="size-5" />
        </Button>
      </button>

      <div className="flex flex-col gap-3 px-4 pb-4">
        {confirmNhot &&
          nhotList.length > 0 &&
          nhotList.map((n) => {
            const nv = n.victims.length;
            const ecPts =
              Math.abs(gameConfig.rankPoints[players.length - 1]) * 2;
            const heoPtsOf = (heo: { do: number; den: number }) =>
              heo.den * gameConfig.heodenPoints +
              heo.do * gameConfig.heoDoPoints;
            const denForIds = n.denForIds ?? [];
            const dennerLoss = denForIds.reduce(
              (sum, victimId) => sum + (denBaiLosses[victimId] ?? 0),
              0,
            );
            let gain = 0;

            if (nv === 1) {
              gain =
                gameConfig.rankPoints[0] * 2 +
                heoPtsOf(n.victims[0]?.heo ?? { do: 0, den: 0 });
            } else {
              if (n.dennerId && denForIds.length > 0) {
                const ecPts =
                  Math.abs(gameConfig.rankPoints[players.length - 1]) * 2;
                const heoPtsOf = (heo: { do: number; den: number }) =>
                  heo.den * gameConfig.heodenPoints +
                  heo.do * gameConfig.heoDoPoints;
                const denForIds = n.denForIds ?? [];
                const victimLosses = n.victims.map((v) => {
                  return nv === 1
                    ? gameConfig.rankPoints[0] * 2 +
                        heoPtsOf(v.heo ?? { do: 0, den: 0 })
                    : ecPts + heoPtsOf(v.heo ?? { do: 0, den: 0 });
                });
                gain = victimLosses.reduce((sum, loss) => sum + loss, 0);
              } else {
                n.victims.forEach((v) => {
                  gain += ecPts + heoPtsOf(v.heo ?? { do: 0, den: 0 });
                });
              }
              if (nv === 2) gain += gameConfig.nhotBystanderPenalty;
            }

            const caseLabel =
              nv === 1 ? "Nhốt 1" : nv === 2 ? "Nhốt 2" : "Nhốt 3";
            const caseColor =
              nv === 3
                ? "bg-amber-400 text-amber-950"
                : "bg-emerald-500 text-emerald-950";
            return (
              <div
                key={n.id}
                className="flex flex-col gap-3 rounded-3xl border border-white/10 bg-white/[0.05] p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-black ${caseColor}`}
                    >
                      {caseLabel}
                    </span>
                    <p className="mt-2 text-xs flex items-end gap-2 font-bold uppercase tracking-wide text-white/60">
                      <UserRoundX className="size-5 text-amber-300" /> Người
                      nhốt
                    </p>
                    <div className="mt-1 inline-flex items-center gap-2 rounded-2xl border border-amber-300/30 bg-white/10 px-3 py-2 font-black text-amber-300">
                      <Crown className="size-3.5" />
                      {pShort(n.nhotterId)}
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-white/55">
                      Điểm nhận
                    </p>
                    <p className="mt-1 text-2xl font-black text-emerald-300">
                      +{gain}
                    </p>
                  </div>
                </div>

                {n.dennerId && denForIds.length > 0 && (
                  <div className="rounded-2xl border border-red-400/25 bg-red-500/10 p-3">
                    <p className="text-xs font-bold uppercase tracking-wide text-red-400">
                      Người đền bài
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-black text-red-300 ring-1 ring-red-400/30">
                        {pShort(n.dennerId)}
                      </span>
                      <span className="text-xs font-bold text-white/60">
                        đền cho {denForIds.map((id) => pShort(id)).join(", ")}
                      </span>
                    </div>
                    <p className="mt-2 text-xs font-semibold text-white/55">
                      Mất {dennerLoss} điểm
                    </p>
                  </div>
                )}

                <div className="grid gap-2">
                  <p className="text-xs font-bold uppercase tracking-wide text-white/60">
                    Người bị nhốt
                  </p>
                  {n.victims.map((v) => {
                    const ecPts =
                      Math.abs(gameConfig.rankPoints[players.length - 1]) * 2;
                    const heoPtsOf = (heo: { do: number; den: number }) =>
                      heo.den * gameConfig.heodenPoints +
                      heo.do * gameConfig.heoDoPoints;

                    const baseLoss =
                      nv === 1
                        ? gameConfig.rankPoints[0] * 2 +
                          heoPtsOf(v.heo ?? { do: 0, den: 0 })
                        : ecPts + heoPtsOf(v.heo ?? { do: 0, den: 0 });

                    const isDenFor = denForIds.includes(v.victimId);
                    const finalLoss = isDenFor
                      ? 0
                      : n.dennerId === v.victimId
                        ? baseLoss +
                          (denBaiLosses[v.victimId] ?? 0)
                        : baseLoss;

                    return (
                      <div
                        key={v.victimId}
                        className="flex items-center justify-between gap-3 rounded-2xl border border-red-400/25 bg-red-500/10 p-3"
                      >
                        <div className="flex-1 min-w-0">
                          <p className="truncate text-sm font-black text-red-300">
                            {pShort(v.victimId)}
                          </p>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {(v.heo?.do ?? 0) > 0 && (
                              <span className="rounded-full bg-red-500 px-2 py-0.5 text-[10px] font-black text-white">
                                {v.heo?.do} Đỏ
                              </span>
                            )}
                            {(v.heo?.den ?? 0) > 0 && (
                              <span className="rounded-full bg-neutral-200 px-2 py-0.5 text-[10px] font-black text-neutral-900">
                                {v.heo?.den} Đen
                              </span>
                            )}
                          </div>
                        </div>
                        <span className="shrink-0 text-sm font-black text-red-300">
                          {isDenFor ? "0" : `-${finalLoss}`}
                        </span>
                      </div>
                    );
                  })}

                  {nv === 2 &&
                    (() => {
                      const victimLoss = players.find(
                        (p) =>
                          !n.victims
                            .map((v) => v.victimId)
                            .includes(p.id) && p.id !== n.nhotterId,
                      );

                      if (!victimLoss) return null;

                      return (
                        <div className="flex items-center justify-between rounded-2xl border border-red-400/25 bg-red-500/10 p-3">
                          <span className="text-sm font-black text-red-300">
                            {pShort(victimLoss.id)}
                          </span>
                          <span className="text-sm font-black text-red-300">
                            -{gameConfig.nhotBystanderPenalty}
                          </span>
                        </div>
                      );
                    })()}
                </div>

                <Button
                  className="relative z-20 h-10 w-full border-2 border-emerald-300/40 bg-gradient-to-b from-emerald-500 to-emerald-700 text-xs font-black text-white shadow-lg hover:from-emerald-400 hover:to-emerald-600"
                  onClick={onReset}
                >
                  Chọn lại
                </Button>
              </div>
            );
          })}
      </div>
    </Card>
  );
}
