import { redirect, useFetcher, useLoaderData, useParams } from "react-router";
import type { Route } from "./+types/history";
import { eq, asc, inArray, desc } from "drizzle-orm";
import { db } from "~/db/client.server";
import { sessions } from "~/db/schema/sessions";
import { players as playersSchema } from "~/db/schema/players";
import { rounds } from "~/db/schema/rounds";
import { roundResults } from "~/db/schema/round-results";
import { sessionTotals } from "~/db/schema/session-totals";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import {
  Crown,
  Flame,
  History,
  LockKeyhole,
  MousePointerClick,
  Sparkles,
  Trophy,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useGameConfig } from "~/stores/useSessionStore";
import { cn, GLASS_PANEL } from "~/lib/utils";
// NOTE: adjust this import to wherever useGameConfig actually lives in your app

export interface RoundPlayerResult {
  playerId: string;
  rank: number;
  score: number;
  khapNo: number;
  sanhNo: number;
  blackPigNo: number;
  redPigNo: number;
}

export interface HistoryLoaderData {
  players: Array<{ id: string; name: string; shortName: string }>;
  rounds: Array<{
    id: string;
    roundNo: number;
    scores: number[];
    hadKhap: boolean;
    hadSanh: boolean;
    hadNhot: boolean;
    accumulatedKhap: number;
    accumulatedSanh: number;
    results: RoundPlayerResult[];
  }>;
  playerTotals: number[];
}

export async function loader({
  params,
}: Route.LoaderArgs): Promise<HistoryLoaderData> {
  const { sessionId } = params;

  const [session] = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(eq(sessions.code, sessionId))
    .limit(1);

  if (!session) {
    throw redirect("/");
  }

  const players = await db
    .select()
    .from(playersSchema)
    .where(eq(playersSchema.sessionId, session.id))
    .orderBy(asc(playersSchema.orderNo));

  const playerList = players.map((p) => ({
    id: p.id,
    name: p.name,
    shortName: p.name.split(" ").pop() ?? p.name,
  }));

  const roundRows = await db
    .select({
      id: rounds.id,
      roundNo: rounds.roundNo,
      hadKhap: rounds.hadKhap,
      hadSanh: rounds.hadSanh,
      hadNhot: rounds.hadNhot,
      accumulatedKhap: rounds.accumulatedKhap,
      accumulatedSanh: rounds.accumulatedSanh,
    })
    .from(rounds)
    .where(eq(rounds.sessionId, session.id))
    .orderBy(desc(rounds.roundNo));

  const roundIds = roundRows.map((r) => r.id);

  const resultsByRound = new Map<string, Map<string, RoundPlayerResult>>();

  if (roundIds.length > 0) {
    const results = await db
      .select({
        roundId: roundResults.roundId,
        playerId: roundResults.playerId,
        rank: roundResults.rank,
        score: roundResults.score,
        khapNo: roundResults.khapno,
        sanhNo: roundResults.sanhno,
        blackPigNo: roundResults.blackPigNo,
        redPigNo: roundResults.redPigNo,
      })
      .from(roundResults)
      .where(inArray(roundResults.roundId, roundIds));

    for (const row of results) {
      if (!resultsByRound.has(row.roundId)) {
        resultsByRound.set(row.roundId, new Map());
      }
      resultsByRound.get(row.roundId)!.set(row.playerId, {
        playerId: row.playerId,
        rank: row.rank,
        score: row.score,
        khapNo: row.khapNo,
        sanhNo: row.sanhNo,
        blackPigNo: row.blackPigNo,
        redPigNo: row.redPigNo,
      });
    }
  }

  const roundList = roundRows.map((round) => {
    const scoreMap = resultsByRound.get(round.id) ?? new Map();
    return {
      id: round.id,
      roundNo: round.roundNo,
      hadKhap: round.hadKhap,
      hadSanh: round.hadSanh,
      hadNhot: round.hadNhot,
      accumulatedKhap: round.accumulatedKhap,
      accumulatedSanh: round.accumulatedSanh,
      scores: players.map((p) => scoreMap.get(p.id)?.score ?? 0),
      results: players.map(
        (p) =>
          scoreMap.get(p.id) ?? {
            playerId: p.id,
            rank: 0,
            score: 0,
            khapNo: 0,
            sanhNo: 0,
            blackPigNo: 0,
            redPigNo: 0,
          },
      ),
    };
  });

  const totalsRows = await db
    .select({
      playerId: sessionTotals.playerId,
      totalScore: sessionTotals.totalScore,
    })
    .from(sessionTotals)
    .where(eq(sessionTotals.sessionId, session.id));

  const totalsMap = new Map(totalsRows.map((t) => [t.playerId, t.totalScore]));

  const playerTotals = players.map((p) => totalsMap.get(p.id) ?? 0);

  return {
    players: playerList,
    rounds: roundList,
    playerTotals,
  };
}

function formatScore(score: number) {
  return score > 0 ? `+${score}` : `${score}`;
}

function scoreTone(score: number) {
  if (score > 0) {
    return {
      text: "text-emerald-300",
      bg: "bg-emerald-400/15",
      border: "border-emerald-300/30",
    };
  }

  if (score < 0) {
    return {
      text: "text-red-300",
      bg: "bg-red-500/15",
      border: "border-red-400/30",
    };
  }

  return {
    text: "text-white/70",
    bg: "bg-white/10",
    border: "border-white/20",
  };
}

function ScorePill({
  score,
  className,
}: {
  score: number;
  className?: string;
}) {
  const tone = scoreTone(score);

  return (
    <span
      className={cn(
        "inline-flex min-w-10 justify-center rounded-full px-2 py-0.5 text-xs font-black tabular-nums",
        tone.bg,
        tone.border,
        "border",
        tone.text,
        className,
      )}
    >
      {formatScore(score)}
    </span>
  );
}

function rankLabel(rank: number) {
  switch (rank) {
    case 1:
      return "Nhất";
    case 2:
      return "Nhì";
    case 3:
      return "Ba";
    case 4:
      return "Tư";
    default:
      return `Hạng ${rank}`;
  }
}

function StatChip({
  label,
  count,
  points,
  signBy = "points",
}: {
  label: string;
  count: number;
  points: number;
  /** which value's sign decides the red/green tone — pig counts can go negative on their own */
  signBy?: "points" | "count";
}) {
  const tone = scoreTone(signBy === "count" ? count : points);

  return (
    <span
      className={[
        "inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs sm:text-sm font-bold border",
        tone.bg,
        tone.border,
        tone.text,
      ].join(" ")}
    >
      {label} x{Math.abs(count)}
      <span className="opacity-30">|</span>
      <span className="tabular-nums">{formatScore(points)}</span>
    </span>
  );
}

/** gameConfig shape produced by the block you gave me */
type GameConfig = {
  rankPoints: number[];
  khapPoints: number;
  sanhPoints: number;
  maxKhapAccumulate: number;
  maxSanhAccumulate: number;
  heoDoPoints: number;
  heodenPoints: number;
  nhotBystanderPenalty: number;
};

// Màu avatar theo thứ tự người chơi (đồng bộ trang Biểu Đồ)
const AVATAR_CLS = [
  "bg-chart-1/15 text-chart-1",
  "bg-chart-2/15 text-chart-2",
  "bg-chart-3/15 text-chart-3",
  "bg-chart-4/15 text-chart-4",
];

/** Cờ hiệu đánh dấu ván có khạp / sảnh (icon đồng bộ trang tạo phòng) */
function BonusBadges({
  hadKhap,
  hadSanh,
}: {
  hadKhap: boolean;
  hadSanh: boolean;
}) {
  if (!hadKhap && !hadSanh) return null;
  return (
    <span className="flex items-center justify-center gap-1">
      {hadKhap && (
        <span
          title="Có khạp"
          className="flex size-4 items-center justify-center rounded-full bg-emerald-400/20 text-emerald-300 ring-1 ring-emerald-300/40"
        >
          <Flame className="size-2.5" />
        </span>
      )}
      {hadSanh && (
        <span
          title="Có sảnh"
          className="flex size-4 items-center justify-center rounded-full bg-amber-400/20 text-amber-300 ring-1 ring-amber-300/40"
        >
          <Sparkles className="size-2.5" />
        </span>
      )}
    </span>
  );
}

function RoundDetailDialog({
  round,
  players,
  gameConfig,
  open,
  onOpenChange,
}: {
  round: HistoryLoaderData["rounds"][number] | null;
  players: HistoryLoaderData["players"];
  gameConfig: GameConfig;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  if (!round) return null;

  const playersById = new Map(players.map((p) => [p.id, p]));

  const sortedResults = [...round.results].sort((a, b) => {
    // unranked (0) results go last
    if (a.rank === 0) return 1;
    if (b.rank === 0) return -1;
    return a.rank - b.rank;
  });

  const effectiveKhap = Math.min(
    round.accumulatedKhap,
    gameConfig.maxKhapAccumulate,
  );
  const effectiveSanh = Math.min(
    round.accumulatedSanh,
    gameConfig.maxSanhAccumulate,
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-[2rem] border-white/15 bg-[var(--felt-to)] text-white ring-1 ring-inset ring-white/10">
        <DialogHeader>
          <DialogTitle className="text-lg font-black uppercase text-white">
            ván {round.roundNo}
          </DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-2.5">
          {sortedResults.map((result) => {
            const player = playersById.get(result.playerId);
            const rankPoints =
              result.rank > 0
                ? (gameConfig.rankPoints[result.rank - 1] ?? 0)
                : 0;
            const khapPoints =
              result.khapNo > 0
                ? result.khapNo * gameConfig.khapPoints * 3
                : result.khapNo * gameConfig.khapPoints;
            const sanhPoints =
              result.sanhNo > 0
                ? result.sanhNo * gameConfig.sanhPoints * 3
                : result.sanhNo * gameConfig.sanhPoints;
            const blackPigPoints = result.blackPigNo * gameConfig.heodenPoints;
            const redPigPoints = result.redPigNo * gameConfig.heoDoPoints;

            // Rule: when round.hadNhot, rank 1 = người nhốt, rank 4 = người bị nhốt
            const isNhotter = round.hadNhot && result.rank === 1;
            const isNhotVictim = round.hadNhot && result.rank === 4;

            const hasPigOrBonus =
              result.khapNo !== 0 ||
              result.sanhNo !== 0 ||
              result.blackPigNo !== 0 ||
              result.redPigNo !== 0;

            return (
              <div
                key={result.playerId}
                className={[
                  "flex flex-col justify-between gap-1 rounded-xl border p-3",
                  isNhotter
                    ? "border-chart-2/40 bg-chart-2/5"
                    : isNhotVictim
                      ? "border-red-400/40 bg-red-500/10"
                      : "border-white/15 bg-transparent",
                ].join(" ")}
              >
                <div className="flex items-center justify-between gap-1 w-full">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <div
                      className={cn(
                        "flex size-8 items-center justify-center rounded-xl font-black text-base",
                        isNhotter
                          ? "bg-primary text-primary-foreground"
                          : isNhotVictim
                            ? "border border-destructive/20 bg-red-500"
                            : "bg-primary text-primary-foreground",
                      )}
                    >
                      {isNhotter ? (
                        <LockKeyhole className="size-4" />
                      ) : isNhotVictim ? (
                        <X className="size-4" />
                      ) : result.rank > 0 ? (
                        result.rank
                      ) : (
                        "-"
                      )}
                    </div>
                    <p className="truncate text-base font-black text-white uppercase">
                      {player?.name ?? "—"}
                    </p>
                  </div>
                  <span
                    className={[
                      "inline-flex min-w-6 shrink-0 justify-center rounded-full px-3 py-1 text-base font-black tabular-nums border",
                      scoreTone(result.score).bg,
                      scoreTone(result.score).border,
                      scoreTone(result.score).text,
                    ].join(" ")}
                  >
                    {formatScore(result.score)}
                  </span>
                </div>
                <div className="flex min-w-0 flex-1 gap-3">
                  <div className="min-w-0">
                    {hasPigOrBonus && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {result.khapNo !== 0 && (
                          <StatChip
                            label="Khạp"
                            count={result.khapNo}
                            points={khapPoints}
                          />
                        )}
                        {result.sanhNo !== 0 && (
                          <StatChip
                            label="Sảnh"
                            count={result.sanhNo}
                            points={sanhPoints}
                          />
                        )}
                        {result.blackPigNo !== 0 && (
                          <StatChip
                            label="Đen"
                            count={result.blackPigNo}
                            points={blackPigPoints}
                            signBy="count"
                          />
                        )}
                        {result.redPigNo !== 0 && (
                          <StatChip
                            label="Đỏ"
                            count={result.redPigNo}
                            points={redPigPoints}
                            signBy="count"
                          />
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function RoundTable({
  rounds,
  players,
  playerTotals,
  onSelectRound,
}: {
  rounds: HistoryLoaderData["rounds"];
  players: HistoryLoaderData["players"];
  playerTotals: number[];
  onSelectRound: (round: HistoryLoaderData["rounds"][number]) => void;
}) {
  const leaderIndex = playerTotals.reduce(
    (best, cur, i) => (cur > (playerTotals[best] ?? 0) ? i : best),
    0,
  );
  const hasLeader = (playerTotals[leaderIndex] ?? 0) > 0;

  return (
    <div className={`relative overflow-hidden rounded-2xl ${GLASS_PANEL}`}>
      {/* Đường viền vàng trên cùng — đồng bộ thanh nav của game */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-30 h-px bg-gradient-to-r from-transparent via-amber-300/50 to-transparent" />
      <div className="h-[65vh] overflow-y-auto z-0 relative">
        <table className="w-full table-fixed caption-bottom text-sm">
          <thead>
            <tr className="border-b border-white/15 bg-[var(--felt-to)]/75">
              {/* ✅ sticky trực tiếp trên <th>, không phải <thead> hay <tr> */}
              <th className="sticky top-0 z-20 w-12 bg-[var(--felt-to)]/75 p-2 text-center text-[10px] font-black uppercase tracking-wide text-white/80 backdrop-blur-sm">
                Ván
              </th>
              {players.map((player, index) => (
                <th
                  key={player.id}
                  className="sticky top-0 z-20 bg-[var(--felt-to)]/75 p-2 text-center backdrop-blur-sm"
                >
                  <span className="flex items-center justify-center gap-1.5">
                    <span
                      className={`flex size-5 shrink-0 items-center justify-center rounded-full text-[9px] font-black uppercase ${AVATAR_CLS[index % AVATAR_CLS.length]}`}
                    >
                      {player.shortName.charAt(0)}
                    </span>
                    <span className="max-w-full truncate font-black text-white uppercase">
                      {player.shortName}
                    </span>
                  </span>
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            {rounds.map((round, idx) => {
              const isBonusRound = round.hadKhap || round.hadSanh;
              return (
                <tr
                  key={round.id}
                  onClick={() => onSelectRound(round)}
                  className={cn(
                    "cursor-pointer border-b border-white/10 transition-colors hover:bg-white/10",
                    // Kẻ sọc zebra nhẹ cho các ván thường (dễ đọc theo hàng)
                    !isBonusRound && idx % 2 === 1 && "bg-white/[0.03]",
                    // Ván có khạp/sảnh: nền ánh vàng ấm nổi bật
                    isBonusRound &&
                      "bg-gradient-to-r from-amber-400/[0.12] via-amber-400/[0.05] to-transparent",
                  )}
                >
                  <td className="relative w-12 p-2 text-center">
                    {/* Sọc accent phát sáng bên trái cho ván khạp/sảnh */}
                    {isBonusRound && (
                      <span className="absolute inset-y-0.5 left-0 w-0.5 rounded-full bg-gradient-to-b from-amber-300 to-amber-500 shadow-[0_0_8px_rgba(251,191,36,0.5)]" />
                    )}
                    <span className="flex flex-col items-center gap-1">
                      <span
                        title={
                          isBonusRound
                            ? [
                                round.hadKhap && "Có khạp",
                                round.hadSanh && "Có sảnh",
                              ]
                                .filter(Boolean)
                                .join(" · ")
                            : undefined
                        }
                        className={cn(
                          "inline-flex h-6 min-w-6 items-center justify-center rounded-lg px-1 text-xs font-black tabular-nums",
                          isBonusRound
                            ? "bg-gradient-to-b from-amber-300 to-amber-500 text-amber-950 shadow-sm shadow-amber-500/40"
                            : "bg-white/10 text-white/80",
                        )}
                      >
                        {round.roundNo}
                      </span>
                      <BonusBadges
                        hadKhap={round.hadKhap}
                        hadSanh={round.hadSanh}
                      />
                    </span>
                  </td>
                  {round.scores.map((score, index) => (
                    <td
                      key={`${round.id}-${index}`}
                      className="px-1 py-2.5 text-center"
                    >
                      <ScorePill score={score} />
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>

          <tfoot>
            <tr className="border-t border-white/15 bg-[var(--felt-to)]/75 font-bold">
              {/* ✅ sticky bottom trực tiếp trên <td> */}
              <td className="sticky bottom-0 z-20 w-12 bg-[var(--felt-to)]/75 p-2 text-center text-[10px] uppercase tracking-wide text-white/70 backdrop-blur-sm">
                <span className="inline-flex items-center justify-center gap-1">
                  <Trophy className="size-3 text-amber-300" />
                  Tổng
                </span>
              </td>
              {players.map((player, index) => {
                const isLeader = hasLeader && index === leaderIndex;
                return (
                  <td
                    key={player.id}
                    className="sticky bottom-0 z-20 bg-[var(--felt-to)]/75 p-2 text-center backdrop-blur-sm"
                  >
                    {isLeader && (
                      <Crown className="absolute -top-2.5 left-1/2 size-3.5 -translate-x-1/2 text-amber-300 drop-shadow-[0_0_6px_rgba(251,191,36,0.6)]" />
                    )}
                    <ScorePill
                      score={playerTotals[index] ?? 0}
                      className={
                        isLeader
                          ? "ring-2 ring-amber-300/70 shadow-[0_0_14px_rgba(251,191,36,0.35)]"
                          : undefined
                      }
                    />
                  </td>
                );
              })}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

export default function HistoryPage() {
  const { sessionId: sessionCode } = useParams();
  const fetcher = useFetcher<typeof loader>();
  const loaderData = useLoaderData<HistoryLoaderData>();

  const players = fetcher.data?.players ?? loaderData.players;
  const rounds = fetcher.data?.rounds ?? loaderData.rounds;
  const playerTotals = fetcher.data?.playerTotals ?? loaderData.playerTotals;

  const config = useGameConfig();
  const gameConfig = useMemo(
    () => ({
      rankPoints: [
        config?.firstPlaceScore ?? 3,
        config?.secondPlaceScore ?? 1,
        config?.thirdPlaceScore ?? -1,
        config?.fourthPlaceScore ?? -3,
      ],
      khapPoints: config?.khapScore ?? 3,
      sanhPoints: config?.sanhScore ?? 5,
      maxKhapAccumulate: config?.khapLimit ?? 5,
      maxSanhAccumulate: config?.sanhLimit ?? 3,
      heoDoPoints: config?.redPigScore ?? 3,
      heodenPoints: config?.blackPigScore ?? 5,
      nhotBystanderPenalty:
        config?.nhotBystanderPenalty ?? Math.abs(config?.thirdPlaceScore ?? 2),
    }),
    [config],
  );

  const [selectedRound, setSelectedRound] = useState<
    HistoryLoaderData["rounds"][number] | null
  >(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  const handleSelectRound = (round: HistoryLoaderData["rounds"][number]) => {
    setSelectedRound(round);
    setDialogOpen(true);
  };

  useEffect(() => {
    if (!sessionCode) return;

    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      if (fetcher.state !== "idle") return; // tránh gọi chồng khi đang có request khác chạy
      fetcher.load(`/session/${sessionCode}/history`);
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionCode]);
  return (
    <main className="flex h-[calc(100dvh-180px)] min-h-0 box-border overflow-hidden p-3 sm:p-4">
      <div className="mx-auto flex h-full min-h-0 w-full max-w-3xl flex-col overflow-hidden">
        <div className="shrink-0 pb-3">
          <div className="flex items-center gap-2">
            <div className="flex size-8 items-center justify-center rounded-2xl bg-amber-400/15 text-amber-300 ring-1 ring-amber-300/30">
              <History className="size-4" />
            </div>
            <div>
              <h1 className="text-base font-black uppercase tracking-wide text-white">
                Lịch sử ván đấu
              </h1>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] font-semibold text-white/50">
                <span className="inline-flex items-center gap-1">
                  <Flame className="size-3 text-emerald-300" />
                  Có khạp
                </span>
                <span className="inline-flex items-center gap-1">
                  <Sparkles className="size-3 text-amber-300" />
                  Có sảnh
                </span>
                <span className="inline-flex items-center gap-1">
                  <MousePointerClick className="size-3 text-white/40" />
                  Chạm vào ván để xem chi tiết
                </span>
              </p>
            </div>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden h-full">
          {players.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
              <div className="flex size-14 items-center justify-center rounded-3xl bg-white/10 text-white/70">
                <History className="size-6" />
              </div>
              <div>
                <p className="font-semibold text-white">
                  Chưa có người chơi
                </p>
                <p className="text-sm text-white/60">
                  Vui lòng thêm người chơi để bắt đầu ghi lịch sử.
                </p>
              </div>
            </div>
          ) : rounds.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
              <div className="flex size-14 items-center justify-center rounded-3xl bg-white/10 text-white/70">
                <History className="size-6" />
              </div>
              <div>
                <p className="font-semibold text-white">Chưa có ván nào</p>
                <p className="text-sm text-white/60">
                  Hoàn tất ván đầu tiên để xem lịch sử điểm tại đây.
                </p>
              </div>
            </div>
          ) : (
            <RoundTable
              rounds={rounds}
              players={players}
              playerTotals={playerTotals}
              onSelectRound={handleSelectRound}
            />
          )}
        </div>
      </div>

      <RoundDetailDialog
        round={selectedRound}
        players={players}
        gameConfig={gameConfig}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
      />
    </main>
  );
}
