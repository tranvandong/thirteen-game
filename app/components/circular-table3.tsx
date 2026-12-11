import {
  Crown,
  Flame,
  Loader2,
  Minus,
  Plus,
  Scissors,
  Spade,
  Swords,
  XCircle,
} from "lucide-react";
import type { Player } from "~/stores/useSessionStore";
import { Button } from "./ui/button";
import { cn } from "~/lib/utils";
import { useAudio } from "~/hooks/useAudio";

interface ChatHeo {
  id: string;
  chatterId: string;
  victimId: string;
  heo: { do: number; den: number };
}

interface RowMeta {
  label: string;
  labelColor: string;
  style: string;
  isFixed: boolean;
}

interface GameConfigSlice {
  khapPoints: number;
  sanhPoints: number;
  maxKhapAccumulate: number;
  heoDoPoints: number;
  heodenPoints: number;
}

const SIZE = 320;
const CENTER = SIZE / 2;
const BORDER = 160;
const RADIUS = 50;
// Khoảng cách content tràn ra ngoài cạnh vuông (giống offset -80px trong sample:
// .right-content { right: -80px }, .left-content { left: -80px }
const OFFSET = (SIZE - BORDER) / 2;

// Mỗi section gồm: clipPath cho vùng click hình tam giác (giữ nguyên như cũ)
// và contentStyle mô phỏng chính xác .top-content/.right-content/.bottom-content/.left-content
// trong file styles.css mẫu: content luôn có width/height = SIZE x BORDER, được xoay
// (rotate 0/90/180/270deg) để chữ luôn đọc được đúng chiều từ vị trí ngồi của người chơi đó.
const SECTIONS = [
  {
    id: "top",
    label: "Trên",
    side: "Top",
    clipPath: "polygon(0 0, 100% 0, 50% 50%)",
    contentStyle: {
      top: 0,
      left: 0,
      right: 0,
      width: "100%",
      height: BORDER,
      transform: "none",
    },
  },
  {
    id: "right",
    label: "Phải",
    side: "Right",
    clipPath: "polygon(100% 0, 100% 100%, 50% 50%)",
    contentStyle: {
      width: "100%",
      height: "50%",
      right: "25%",
      bottom: "25%",
      transform: "translateX(50%) rotate(90deg)",
    },
  },
  {
    id: "bottom",
    label: "Dưới",
    side: "Bottom",
    clipPath: "polygon(100% 100%, 0 100%, 50% 50%)",
    contentStyle: {
      bottom: 0,
      left: 0,
      right: 0,
      width: "100%",
      height: BORDER,
      transform: "rotate(180deg)",
    },
  },
  {
    id: "left",
    label: "Trái",
    side: "Left",
    clipPath: "polygon(0 100%, 0 0, 50% 50%)",
    contentStyle: {
      width: "100%",
      height: "50%",
      left: "25%",
      bottom: "25%",
      transform: "translateX(-50%) rotate(270deg)",
    },
  },
];

function scoreFmt(v: number) {
  return v > 0 ? `+${v}` : `${v}`;
}

function scoreColor(v: number) {
  return v > 0
    ? "text-emerald-300"
    : v < 0
      ? "text-red-400"
      : "text-white/50";
}

export function CircularTable3({
  players,
  ranking,
  selectOrder,
  toggleSelect,
  selectableIds,
  selectCounter,
  requiredSelections,
  computedScores,
  activeNhot,
  nhotCount,
  nhotterId,
  nhotVictimIds,
  denForIds,
  khapWinner,
  khapCount,
  sanhWinner,
  toggleKhapPlayer,
  updateKhapCount,
  toggleSanhPlayer,
  chatHeoList,
  accumulated,
  gameConfig,
  getRowMeta,
  save,
  disabledSaveButton,
  isLoading,
}: {
  players: Player[];
  ranking: string[];
  selectOrder: (number | null)[];
  toggleSelect: (playerId: string) => void;
  selectableIds: string[];
  selectCounter: number;
  requiredSelections: number;
  computedScores: Record<string, number>;
  activeNhot: { dennerId?: string; denForIds?: string[] } | null;
  nhotCount: number;
  nhotterId: string | null;
  nhotVictimIds: string[];
  denForIds: string[];
  khapWinner: string | null;
  khapCount: number;
  sanhWinner: string | null;
  toggleKhapPlayer: (pid: string) => void;
  updateKhapCount: (delta: number) => void;
  toggleSanhPlayer: (pid: string) => void;
  chatHeoList: ChatHeo[];
  accumulated: { khap: number; sanh: number };
  gameConfig: GameConfigSlice;
  getRowMeta: (playerId: string, rankIndex: number) => RowMeta;
  save: () => void;
  disabledSaveButton: boolean;
  isLoading: boolean;
}) {
  const successSound = useAudio("/sounds/success.mp3", 0.7);
  const tapSound = useAudio("/sounds/tap.mp3", 0.5);

  const handleTap = () => {
    tapSound.play();
  };

  const getBackgroundImage = (score: number) => {
    if (score <= -10) {
      return "radial-gradient(rgba(255, 0, 0, 1), rgba(255,0,0,0.4))";
    }

    if (score >= 10) {
      return "radial-gradient(rgb(216 0 255 / 1), rgba(216,0,255,0.4))";
    }

    if (score < 0) {
      return "radial-gradient(rgba(255, 0, 0, 0.6), rgba(255,255,255,0))";
    }

    if (score > 0) {
      return "radial-gradient(rgba(0,255,0,.35), rgba(255,255,255,0))";
    }

    return undefined;
  };
  return (
    <>
      <div className="mx-auto w-full">
        <div className="relative z-0 mx-auto w-full aspect-square">
          {/* Center hub */}

          <Button
            className={cn(
              "w-[27%] h-[27%] absolute pointer-events-auto left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-emerald-300/50 bg-gradient-to-b from-emerald-500 to-emerald-700 shadow-[0_12px_45px_-8px_rgba(16,185,129,0.8)] ring-2 ring-inset ring-white/25 transition-transform",
              !disabledSaveButton && !isLoading && "animate-holy-glow active:scale-95",
            )}
            onClick={async (e) => {
              e.stopPropagation();
              try {
                await save();
                await successSound.play();
              } catch (err) {
                console.error("Save failed:", err);
              }
            }}
            disabled={disabledSaveButton}
          >
            {/* {!disabledSaveButton && (
            <div className="absolute inset-1 rounded-full animate-spin">
              <div className="w-full h-full rounded-full border-2 border-transparent border-t-emerald-400 border-r-emerald-300 opacity-70" />
            </div>
          )} */}

            {isLoading && (
              <div className="absolute inset-1 rounded-full animate-spin">
                <div className="w-full h-full rounded-full border-2 border-transparent border-t-emerald-400 border-r-emerald-300 opacity-70" />
              </div>
            )}

            {!disabledSaveButton || isLoading ? (
              <div className="absolute inset-0 z-30 flex h-full w-full flex-col items-center justify-center gap-0.5 rounded-full p-2">
                <Swords className="size-9 text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.5)]" strokeWidth={2.5} />
                <span className="text-sm font-black uppercase tracking-[0.2em] text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.5)]">
                  Lưu
                </span>
                {isLoading ? (
                  <span className="text-[10px] font-bold text-white/85">
                    Đang lưu...
                  </span>
                ) : null}
              </div>
            ) : (
              <div className="absolute inset-0 z-10 flex h-full w-full flex-col items-center justify-center gap-0.5 rounded-full p-2">
                <Swords className="size-8 text-white/50" />
                <span className="text-[11px] font-black tabular-nums text-white/75">
                  {selectCounter}/{requiredSelections}
                </span>
                <span className="text-[9px] font-bold uppercase tracking-wider text-white/50">
                  Đã chọn
                </span>
              </div>
            )}
          </Button>
          <div className="absolute inset-0 w-full h-full flex items-center justify-center z-0">
            <Swords className="size-full text-white/[0.04]" />
          </div>
          <div className="absolute inset-0 w-full h-full flex items-center justify-center z-0">
            <div
              className="w-full h-px rotate-45"
              style={{
                border: 0,
                backgroundImage:
                  " linear-gradient(to left, rgba(145, 145, 145, 0.2), rgba(0, 0, 0, 0))",
              }}
            ></div>
          </div>

          <div className="absolute inset-0 w-full h-full flex items-center justify-center">
            <div
              className="w-full h-px rotate-135"
              style={{
                border: 0,
                backgroundImage:
                  " linear-gradient(to left,rgba(145, 145, 145, 0.2  ),  rgba(0, 0, 0, 0))",
              }}
            ></div>
          </div>

          {players.map((player, idx) => {
            const playerId = player.id;
            const rankIndex = ranking.indexOf(playerId);
            const order = selectOrder[idx];
            const isSelectable = selectableIds.includes(playerId);
            const isSelected = order !== null;
            const { label, labelColor, isFixed } = getRowMeta(
              playerId,
              rankIndex,
            );
            const showAsActive = isFixed || isSelected;
            const score = computedScores[playerId];
            const isKhapWinner = khapWinner === playerId;
            const isSanhWinner = sanhWinner === playerId;
            const khapTaken = khapWinner !== null && !isKhapWinner;
            const sanhTaken = sanhWinner !== null && !isSanhWinner;
            const khapPtsDisplay =
              isKhapWinner && khapCount > 0
                ? accumulated.khap * khapCount * gameConfig.khapPoints * 3
                : 0;
            const khapPtsLoss =
              !isKhapWinner && khapWinner !== null && khapCount > 0
                ? accumulated.khap * khapCount * gameConfig.khapPoints
                : 0;
            const sanhPtsDisplay = isSanhWinner
              ? accumulated.sanh * gameConfig.sanhPoints * 3
              : 0;
            const sanhPtsLoss =
              !isSanhWinner && sanhWinner !== null
                ? accumulated.sanh * gameConfig.sanhPoints
                : 0;

            const showBonus =
              showAsActive ||
              (selectCounter >= selectableIds.length - 1 &&
                rankIndex === ranking.length - 1 &&
                !isFixed);
            const section = SECTIONS[idx];
            return (
              <div
                key={section.id}
                className="pointer-events-none absolute inset-0"
              >
                {/* Vung hinh tam giac de bat click, giu nguyen clip-path nhu file mau (.border) */}
                <button
                  type="button"
                  aria-label={`Chọn ${player.name}`}
                  aria-pressed={isSelected}
                  onClick={() => {
                    handleTap();
                    if (isSelectable) {
                      toggleSelect(playerId);
                    }
                  }}
                  disabled={!isSelectable}
                  className={cn(
                    "pointer-events-auto absolute inset-0 border-solid border-transparent transition-all duration-300 focus-visible:outline-offset-2 focus-visible:outline-white/60",
                    isSelectable
                      ? "cursor-pointer hover:bg-white/[0.14] hover:opacity-100"
                      : "cursor-default bg-transparent",
                    showAsActive
                      ? "opacity-100"
                      : "opacity-60",
                  )}
                  style={{
                    borderRadius: RADIUS,
                    clipPath: section.clipPath,
                    ...(showAsActive
                      ? {
                          border: "4px solid #02bc7d",
                          boxShadow:
                            "inset 0 0 0 1px rgba(255,255,255,0.18), 0 0 24px rgba(2,188,125,0.35)",
                        }
                      : {}),
                    backgroundImage: showAsActive ? getBackgroundImage(score) : "",
                  }}
                />

                <div
                  className="pointer-events-none absolute z-10 flex flex-col items-center pt-3 px-2 text-center"
                  style={section.contentStyle}
                >
                  {showAsActive && (
                    <div className="pointer-events-auto flex items-center gap-2.5">
                      {/* Khap button */}
                      <button
                        type="button"
                        aria-pressed={isKhapWinner}
                        aria-label={`Khạp: ${player.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleTap();
                          toggleKhapPlayer(playerId);
                        }}
                        disabled={nhotVictimIds.includes(playerId)}
                        className={`flex min-h-11 items-center justify-center gap-2 rounded-full border px-5 py-2.5 text-sm font-black transition-all duration-200 active:scale-95 disabled:opacity-40 ${
                          isKhapWinner
                            ? "border-emerald-300/70 bg-emerald-400/25 text-emerald-100 shadow-[0_0_0_1px_rgba(110,231,183,0.35),0_8px_20px_-8px_rgba(16,185,129,0.7)]"
                            : khapTaken
                              ? "border-red-400/30 bg-red-500/10 text-red-300"
                              : "border-white/25 bg-black/25 text-white/80 backdrop-blur hover:bg-white/15"
                        }`}
                      >
                        <Flame className="size-5 shrink-0" />
                        Khạp
                        {isKhapWinner && khapPtsDisplay > 0 && (
                          <span className="tabular-nums">+{khapPtsDisplay}</span>
                        )}
                        {!isKhapWinner && khapPtsLoss > 0 && (
                          <span className="tabular-nums">-{khapPtsLoss}</span>
                        )}
                      </button>

                      {/* Sanh button */}
                      <button
                        type="button"
                        aria-pressed={isSanhWinner}
                        aria-label={`Sảnh: ${player.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleTap();
                          toggleSanhPlayer(playerId);
                        }}
                        disabled={nhotVictimIds.includes(playerId)}
                        className={`flex min-h-11 items-center justify-center gap-2 rounded-full border px-5 py-2.5 text-sm font-black transition-all duration-200 active:scale-95 disabled:opacity-40 ${
                          isSanhWinner
                            ? "border-amber-300/70 bg-amber-400/25 text-amber-100 shadow-[0_0_0_1px_rgba(252,211,77,0.35),0_8px_20px_-8px_rgba(245,158,11,0.7)]"
                            : sanhTaken
                              ? "border-red-400/30 bg-red-500/10 text-red-300"
                              : "border-white/25 bg-black/25 text-white/80 backdrop-blur hover:bg-white/15"
                        }`}
                      >
                        <Spade className="size-5 shrink-0" />
                        Sảnh
                        {isSanhWinner && sanhPtsDisplay > 0 && (
                          <span className="tabular-nums">+{sanhPtsDisplay}</span>
                        )}
                        {!isSanhWinner && sanhPtsLoss > 0 && (
                          <span className="tabular-nums">-{sanhPtsLoss}</span>
                        )}
                      </button>
                    </div>
                  )}

                  {/* Hang 1: badge trang thai + ten + diem (tuong duong dong "Nam" trong mau) */}
                  <div className="flex flex-col items-center gap-0.5">
                    {isFixed ? (
                      <span
                        className={`flex size-5 items-center justify-center rounded-full text-white ring-1 ring-white/30 ${
                          playerId === nhotterId
                            ? "bg-amber-500 shadow-md shadow-amber-500/40"
                            : nhotVictimIds.includes(playerId)
                              ? "bg-red-500"
                              : denForIds.includes(playerId)
                                ? "bg-white/30"
                                : "bg-white/15"
                        }`}
                      >
                        {playerId === nhotterId ? (
                          <Crown className="size-3" />
                        ) : nhotVictimIds.includes(playerId) ? (
                          <XCircle className="size-3" />
                        ) : denForIds.includes(playerId) ? (
                          <Minus className="size-3" />
                        ) : (
                          <span className="text-[10px] font-black">3</span>
                        )}
                      </span>
                    ) : (
                      isSelected && (
                        <span
                          className={cn(
                            "flex size-7 -mt-1 items-center justify-center rounded-full border-2 border-white/80 text-sm font-black leading-none text-white shadow-lg shadow-black/30 ring-4 ring-white/10",
                            order === 1
                              ? "bg-emerald-500"
                              : order === 2
                                ? "bg-cyan-500"
                                : order === 3
                                  ? "bg-amber-500"
                                  : "bg-red-500",
                          )}
                          title={`Thứ tự chọn ${order}`}
                        >
                          {order}
                        </span>
                      )
                    )}

                    <span
                      title={player.name}
                      className={`max-w-full truncate tracking-wider font-black uppercase leading-tight text-base text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.55)] transition-opacity ${showAsActive ? "mt-1 opacity-100" : "mt-6 opacity-70"}`}
                    >
                      {player.name}
                    </span>
                    {!isFixed && !isSelected && isSelectable && (
                      <span className="mt-0.5 text-[10px] font-bold uppercase tracking-wider text-white/45">
                        Chạm để chọn
                      </span>
                    )}
                    {!isFixed && !isSelected && isSelectable && selectCounter > 0 && (
                      <span className="text-[10px] font-black tabular-nums text-amber-300/90">
                        Tiếp theo: {selectCounter + 1}
                      </span>
                    )}

                    {/* {label && (
                    <span
                      className="text-[9px] font-bold leading-none"
                      style={{ color: labelColor }}
                    >
                      {label}
                    </span>
                  )} */}

                    {showAsActive && (
                      <span
                        className={`tabular-nums text-xl font-black leading-none ${scoreColor(
                          score,
                        )}`}
                      >
                        {scoreFmt(score)}
                      </span>
                    )}

                    {!showAsActive && showBonus && (
                      <span className="size-1.5 rounded-full bg-chart-1" />
                    )}
                  </div>

                  {/* Hang 2: nut Khap + Sanh (tuong duong dong "Sanh Khap" trong mau) */}

                  {/* Hang 3: chip chat heo (chi hien khi co du lieu) */}
                  {/* {(chatHeoAsChatter.length > 0 || chatHeoAsVictim.length > 0) &&
                  showAsActive && (
                    <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-0.5">
                      {chatHeoAsChatter.map((c) => {
                        const pts =
                          (c.heo.do ?? 0) * gameConfig.heoDoPoints +
                          (c.heo.den ?? 0) * gameConfig.heodenPoints;
                        return (
                          <div
                            key={c.id}
                            className="flex items-center gap-0.5 rounded border border-chart-2/30 bg-chart-2/15 px-1 py-0.5 text-[8px] text-chart-2"
                          >
                            <Scissors className="size-2 shrink-0" />
                            {(c.heo.do ?? 0) > 0 && (
                              <span className="rounded-full bg-red-500 px-1 font-black text-white">
                                {c.heo.do}
                              </span>
                            )}
                            {(c.heo.den ?? 0) > 0 && (
                              <span className="rounded-full bg-foreground px-1 font-black text-background">
                                {c.heo.den}
                              </span>
                            )}
                            <span className="font-black">+{pts}</span>
                          </div>
                        );
                      })}
                      {chatHeoAsVictim.map((c) => {
                        const pts =
                          (c.heo.do ?? 0) * gameConfig.heoDoPoints +
                          (c.heo.den ?? 0) * gameConfig.heodenPoints;
                        return (
                          <div
                            key={c.id}
                            className="flex items-center gap-0.5 rounded border border-destructive/20 bg-destructive/10 px-1 py-0.5 text-[8px] text-destructive"
                          >
                            <Scissors className="size-2 shrink-0" />
                            {(c.heo.do ?? 0) > 0 && (
                              <span className="rounded-full bg-red-500 px-1 font-black text-white">
                                {c.heo.do}
                              </span>
                            )}
                            {(c.heo.den ?? 0) > 0 && (
                              <span className="rounded-full bg-foreground px-1 font-black text-background">
                                {c.heo.den}
                              </span>
                            )}
                            <span className="font-black">-{pts}</span>
                          </div>
                        );
                      })}
                    </div>
                  )} */}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {khapWinner && (
        <div className="flex items-center justify-center gap-2 mt-4">
          {khapWinner && khapCount > 0 && (
            <div className="flex items-center gap-2 rounded-2xl border border-emerald-300/30 bg-black/30 px-4 py-2 ring-1 ring-inset ring-white/10 backdrop-blur dark:bg-black/50">
              <Flame className="size-5 text-emerald-300" />
              <span className="text-base font-bold text-emerald-300">
                Khạp x{khapCount * accumulated.khap}
              </span>
              <div className="flex items-center gap-1 ml-2">
                <button
                  onClick={() => updateKhapCount(-1)}
                  disabled={khapCount <= 1}
                  className="relative z-0 flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20 active:scale-95 disabled:opacity-30"
                >
                  <Minus className="size-5" />
                </button>
                <span className="w-8 text-center text-lg font-black tabular-nums text-white">{khapCount}</span>
                <button
                  onClick={() => updateKhapCount(1)}
                  disabled={khapCount >= gameConfig.maxKhapAccumulate}
                  className="relative z-0 flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20 active:scale-95 disabled:opacity-30"
                >
                  <Plus className="size-5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}
