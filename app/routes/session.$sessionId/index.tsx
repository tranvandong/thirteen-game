import type { Route } from "./+types/index";
import { db } from "~/db/client.server";
import { sessions } from "~/db/schema/sessions";
import { players } from "~/db/schema/players";
import { sessionTotals } from "~/db/schema/session-totals";
import { rounds } from "~/db/schema/rounds";
import { roundResults } from "~/db/schema/round-results";
import { eq, desc, and } from "drizzle-orm";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import {
  Trophy,
  Shield,
  Share2,
  Download,
  Crown,
  Clock,
  Hash,
  ArrowLeftRight,
  Flame,
  Spade,
  Coins,
  Info,
  History,
} from "lucide-react";
import { cn, GLASS_PANEL } from "~/lib/utils";
import { getRoundMeta } from "~/lib/round.server";
import {
  useLoaderData,
  useFetcher,
  useParams,
  data,
  useRevalidator,
} from "react-router";
import { useGameConfig, usePlayers } from "~/stores/useSessionStore";
import { addToast } from "~/stores/useToastStore";
import { useEffect, useMemo, useState } from "react";
import { Button } from "~/components/ui/button";

// ---------------------------------------------------------------------------
// Loader
// ---------------------------------------------------------------------------

export async function loader({ params }: Route.LoaderArgs) {
  const { sessionId } = params;

  const [session] = await db
    .select()
    .from(sessions)
    .where(eq(sessions.code, sessionId))
    .limit(1);

  if (!session) throw new Response("Session not found", { status: 404 });

  const playerTotals = await db
    .select({
      playerId: players.id,
      playerName: players.name,
      orderNo: players.orderNo,
      totalScore: sessionTotals.totalScore,
    })
    .from(players)
    .leftJoin(sessionTotals, eq(sessionTotals.playerId, players.id))
    .where(eq(players.sessionId, session.id))
    .orderBy(players.orderNo);
  const roundMeta = await getRoundMeta(session.id);

  const [firstRound] = await db
    .select({ createdAt: rounds.createdAt })
    .from(rounds)
    .where(eq(rounds.sessionId, session.id))
    .orderBy(rounds.createdAt)
    .limit(1);

  const [lastRound] = await db
    .select({ createdAt: rounds.createdAt })
    .from(rounds)
    .where(eq(rounds.sessionId, session.id))
    .orderBy(desc(rounds.createdAt))
    .limit(1);

  const roundTimeRange = {
    firstAt: firstRound?.createdAt ?? null,
    lastAt: lastRound?.createdAt ?? null,
  };

  // Kết quả ván gần nhất (để hiển thị khối "Ván gần nhất" dưới bảng xếp hạng)
  const lastRoundNo = roundMeta.currentRoundNo - 1;
  const lastRoundRows =
    lastRoundNo > 0
      ? await db
          .select({
            playerName: players.name,
            rank: roundResults.rank,
            score: roundResults.score,
          })
          .from(roundResults)
          .innerJoin(rounds, eq(roundResults.roundId, rounds.id))
          .innerJoin(players, eq(roundResults.playerId, players.id))
          .where(
            and(
              eq(rounds.sessionId, session.id),
              eq(rounds.roundNo, lastRoundNo),
            ),
          )
          .orderBy(roundResults.rank)
      : [];

  return data(
    {
      session,
      playerTotals,
      roundMeta,
      roundTimeRange,
      lastRoundNo,
      lastRoundRows,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type PlayerTotal = {
  playerId: string;
  playerName: string;
  orderNo: number;
  totalScore: number | null;
  initialScore: number;
};

function formatScore(score: number) {
  return score > 0 ? `+${score}` : `${score}`;
}

function scoreTone(score: number) {
  if (score > 0) {
    return {
      text: "text-emerald-200",
      bg: "bg-emerald-400/15",
      border: "border-emerald-300/30",
      ring: "ring-emerald-300/20",
    };
  }

  if (score < 0) {
    return {
      text: "text-red-300",
      bg: "bg-red-500/15",
      border: "border-red-400/30",
      ring: "ring-red-400/20",
    };
  }

  return {
    text: "text-white/75",
    bg: "bg-white/10",
    border: "border-white/20",
    ring: "ring-white/10",
  };
}

function formatTimeRange(
  firstAt: Date | string | null,
  lastAt: Date | string | null,
): string {
  if (!firstAt || !lastAt) return "Chưa có ván đấu";

  const start = new Date(firstAt);
  const end = new Date(lastAt);

  const fmtTime = (d: Date) =>
    `${d.getHours().toString().padStart(2, "0")}:${d.getMinutes().toString().padStart(2, "0")}`;
  const fmtDate = (d: Date) =>
    `${d.getDate().toString().padStart(2, "0")}/${(d.getMonth() + 1).toString().padStart(2, "0")}`;

  if (start.toDateString() === end.toDateString()) {
    return `${fmtTime(start)} - ${fmtTime(end)} ${fmtDate(end)}`;
  }

  return `${fmtTime(start)} ${fmtDate(start)} - ${fmtTime(end)} ${fmtDate(end)}`;
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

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
        "inline-flex items-center justify-center rounded-2xl border px-1 py-1 font-black tabular-nums shadow-sm",
        "min-w-12 text-base sm:min-w-20 sm:text-xl",
        tone.bg,
        tone.border,
        tone.text,
        tone.ring,
        "ring-1",
        className,
      )}
    >
      {formatScore(score)}
    </span>
  );
}

function ScoreRow({
  player,
  rank,
  multiplier,
}: {
  player: PlayerTotal;
  rank: number;
  multiplier: number;
}) {
  const score = player.totalScore ?? 0;
  const isLeader = rank === 0;

  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-2xl border p-3 transition-all",
        score > 0
          ? "border-emerald-300/25 bg-emerald-400/10 shadow-sm shadow-emerald-500/10"
          : score === 0
            ? "border-white/15 bg-transparent"
            : "border-red-400/25 bg-red-500/10 shadow-sm shadow-red-500/10",
      )}
    >
      <div
        className={cn(
          "flex size-7 shrink-0 items-center justify-center rounded-xl font-black text-white",
          score > 0
            ? "bg-emerald-500 shadow-md shadow-emerald-500/30"
            : score === 0
              ? "bg-white/10 ring-1 ring-white/20 text-white/70"
              : "bg-red-500 shadow-md shadow-red-500/30",
        )}
      >
        {rank + 1}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate font-black text-white text-base">
          {player.playerName.toUpperCase()}
        </p>
      </div>
      {player.initialScore > 0 && (
        <div className="relative inline-flex items-center justify-center">
          <Shield className="size-8 text-white/35" />
          <span className="absolute text-[9px] font-bold text-white/70 leading-none">
            {player.initialScore}
          </span>
        </div>
      )}
      {/* Hệ số nhân điểm tổng (lưu trong game_configs, thiết lập khi tạo phòng, mặc định 3) */}
      <span className="text-white/50">
        {score * multiplier}
      </span>
      <ScorePill score={score} />
    </div>
  );
}

// Ô thống kê nhỏ trong khối Tổng quan phiên
function StatTile({
  icon,
  label,
  value,
  sub,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-2xl border border-white/10 bg-white/[0.04] p-3">
      <div className="flex items-center gap-1.5 text-amber-300">
        {icon}
        <span className="text-[11px] font-bold uppercase tracking-wide text-white/55">
          {label}
        </span>
      </div>
      <p className="truncate text-lg font-black tabular-nums text-white">
        {value}
      </p>
      {sub && <p className="truncate text-xs text-white/55">{sub}</p>}
    </div>
  );
}

// Dòng trong khối Cách tính điểm: tên + điểm (dương/xanh, âm/đỏ)
function RuleRow({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: "pos" | "neg" | "neu";
}) {
  const cls =
    tone === "pos"
      ? "text-emerald-300"
      : tone === "neg"
        ? "text-red-300"
        : "text-white/80";
  return (
    <div className="flex items-center justify-between gap-3 border-b border-white/5 py-1.5 last:border-b-0">
      <span className="text-sm text-white/70">{label}</span>
      <span className={`text-sm font-black tabular-nums ${cls}`}>{value}</span>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/20 bg-transparent p-8 text-center">
      <div className="mb-4 flex size-14 items-center justify-center rounded-3xl bg-amber-400/15 text-amber-300 ring-1 ring-amber-300/25">
        <Trophy className="size-7" />
      </div>
      <p className="font-black text-white">Chưa có người chơi nào</p>
      <p className="mt-1 text-sm leading-6 text-white/55">
        Bảng điểm sẽ xuất hiện ngay khi người chơi được thêm vào phòng.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page component
// ---------------------------------------------------------------------------

export default function SessionScoreboard({
  loaderData,
}: Route.ComponentProps) {
  const { sessionId: sessionCode } = useParams();
  const config = useGameConfig();
  const players = usePlayers();
  const revalidator = useRevalidator();

  // Không cần fetcher nữa — loaderData tự cập nhật sau khi revalidate
  const { playerTotals, roundMeta, roundTimeRange, lastRoundNo, lastRoundRows } =
    loaderData;

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      if (revalidator.state !== "idle") return; // tránh gọi chồng
      revalidator.revalidate();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [revalidator]);

  const sorted = [...playerTotals]
    .map((pt) => {
      const player = players.find((p) => p.id === pt.playerId);
      return {
        ...pt,
        initialScore: player?.initialScore ?? 0,
        totalScore: (pt.totalScore ?? 0) + (player?.initialScore ?? 0),
      };
    })
    .sort((a, b) => b.totalScore - a.totalScore);

  const leader = sorted[0] ?? null;
  const lowest = sorted[sorted.length - 1] ?? null;

  const accumulated = roundMeta.accumulated;

  const currentRoundNo = roundMeta.currentRoundNo;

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

  const timeLabel = formatTimeRange(
    roundTimeRange?.firstAt ?? null,
    roundTimeRange?.lastAt ?? null,
  );

  const [isExporting, setIsExporting] = useState(false);

  // Vẽ bảng xếp hạng ra canvas và trả về blob PNG. Trả về null nếu lỗi
  // (đã hiện toast bên trong). Dùng chung cho cả Chia sẻ và Tải xuống.
  const buildScoreboardBlob = async (): Promise<Blob | null> => {
    try {
      const width = 360;
      const padding = 28;
      const titleHeight = 32;
      const timeHeight = 22;
      const rowGap = 10;
      const rowHeight = 64;
      const height =
        padding +
        titleHeight +
        timeHeight +
        10 +
        sorted.length * (rowHeight + rowGap) +
        padding;
      const fonts = [
        new FontFace("SFU Freeway", 'url("/fonts/SFUFreewayLight.TTF")', {
          weight: "300",
        }),
        new FontFace("SFU Freeway", 'url("/fonts/SFUFreewayRoman.TTF")', {
          weight: "400",
        }),
        new FontFace("SFU Freeway", 'url("/fonts/SFUFreewayDemi.TTF")', {
          weight: "600",
        }),
        new FontFace("SFU Freeway", 'url("/fonts/SFUFreewayBlack.TTF")', {
          weight: "900",
        }),
      ];

      await Promise.all(
        fonts.map(async (font) => {
          const loaded = await font.load();
          document.fonts.add(loaded);
        }),
      );

      const canvas = document.createElement("canvas");
      canvas.width = width * 2;
      canvas.height = height * 2;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Không thể tạo canvas");

      ctx.scale(2, 2);

      const roundRect = (
        x: number,
        y: number,
        w: number,
        h: number,
        r: number,
      ) => {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + w - r, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + r);
        ctx.lineTo(x + w, y + h - r);
        ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
        ctx.lineTo(x + r, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - r);
        ctx.lineTo(x, y + r);
        ctx.quadraticCurveTo(x, y, x + r, y);
        ctx.closePath();
      };

      const bg = "#ffffff";
      const titleColor = "#0f172a";
      const muted = "#64748b";
      const label = `${timeLabel}`;

      roundRect(0, 0, width, height, 24);
      ctx.clip();
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      ctx.fillStyle = titleColor;
      ctx.font =
        '900 24px "SFU Freeway"';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`PHÒNG ${sessionCode}`, width / 2, padding + 14);

      ctx.fillStyle = muted;
      ctx.font =
        '400 14px "SFU Freeway"';
      ctx.fillText(label, width / 2, padding + 14 + 28);

      const tableTop = padding + titleHeight + timeHeight + 10;

      sorted.forEach((p, idx) => {
        const rowTop = tableTop + idx * (rowHeight + rowGap);
        const score = p.totalScore ?? 0;

        const rowBg =
          score > 0
            ? "oklab(0.508 -0.114299 0.0293215 / 0.08)"
            : score === 0
              ? "#f8fafc"
              : "oklab(0.577 0.217662 0.112464 / 0.08)";
        const rowBorder =
          score > 0
            ? "oklab(0.508 -0.114299 0.0293215 / 0.25)"
            : score === 0
              ? "#e2e8f0"
              : "oklab(0.577 0.217662 0.112464 / 0.25)";
        const scoreTextColor = score >= 0 ? "#16a34a" : "#dc2626";

        roundRect(padding, rowTop, width - padding * 2, rowHeight, 18);
        ctx.fillStyle = rowBg;
        ctx.fill();
        ctx.strokeStyle = rowBorder;
        ctx.lineWidth = 1;
        ctx.stroke();

        const badgeWidth = 30;
        const badgeHeight = 30;
        const badgeX = padding + 8;
        const badgeY = rowTop + rowHeight / 2 - badgeHeight / 2;
        const badgeRadius = 16;

        roundRect(badgeX, badgeY, badgeWidth, badgeHeight, badgeRadius);
        ctx.fillStyle =
          score > 0 ? "#16a34a" : score === 0 ? "#e2e8f0" : "#dc2626";
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = score > 0 || score < 0 ? "#ffffff" : "#475569";
        ctx.font =
          '700 15px "SFU Freeway"';
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(
          `${idx + 1}`,
          badgeX + badgeWidth / 2,
          rowTop + rowHeight / 2,
        );

        ctx.fillStyle = "#0f172a";
        ctx.font =
          '700 16px "SFU Freeway"';
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        const nameX = padding + 44;
        const nameText = p.playerName.toUpperCase();
        ctx.fillText(nameText, nameX, rowTop + rowHeight / 2);

        // money
        const scoreTextMoney = `${(config?.scoreMultiplier ?? 3) * score}`;
        const textWidthMoney = ctx.measureText(scoreTextMoney).width;
        const pillWidthMoney = textWidthMoney;
        const pillXMoney = width - padding - pillWidthMoney - 62;
        const pillYMoney = rowTop + rowHeight / 2;
        ctx.font =
          '200 14px "SFU Freeway"';
        ctx.fillText(scoreTextMoney, pillXMoney, pillYMoney);
        ctx.strokeStyle = "oklch(0.551 0.027 264.364)";
        ctx.lineWidth = 1;
        ctx.stroke();

        const scoreText = score > 0 ? `+${score}` : `${score}`;
        const textWidth = ctx.measureText(scoreText).width;
        const pillWidth = textWidth + 24;
        const pillHeight = 30;
        const pillX = width - padding - pillWidth - 8;
        const pillY = rowTop + rowHeight / 2 - pillHeight / 2;
        roundRect(pillX, pillY, pillWidth, pillHeight, 18);
        ctx.fillStyle = score >= 0 ? "#dcfce7" : "#fee2e2";
        ctx.fill();
        ctx.strokeStyle = score >= 0 ? "#bbf7d0" : "#fecaca";
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = scoreTextColor;
        ctx.font =
          '800 15px ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(scoreText, pillX + pillWidth / 2, rowTop + rowHeight / 2);
      });

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/png"),
      );
      if (!blob) throw new Error("Không thể tạo ảnh từ canvas");
      return blob;
    } catch (e) {
      console.error(e);
      addToast({
        title: "Tạo ảnh thất bại",
        variant: "destructive",
        duration: 3000,
      });
      return null;
    }
  };

  const saveBlob = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.download = `bang-xep-hang-${sessionCode}.png`;
    link.href = url;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleShare = async () => {
    const blob = await buildScoreboardBlob();
    if (!blob) return;

    try {
      const file = new File([blob], `bang-xep-hang-${sessionCode}.png`, {
        type: "image/png",
      });

      if (
        navigator.share &&
        navigator.canShare &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({ files: [file] });
      } else {
        saveBlob(blob);
      }
    } catch (e) {
      // Người dùng huỷ share sheet thì không báo lỗi
      if (e instanceof DOMException && e.name === "AbortError") return;
      console.error(e);
      addToast({
        title: "Chia sẻ ảnh thất bại",
        variant: "destructive",
        duration: 3000,
      });
    }
  };

  const handleDownload = async () => {
    setIsExporting(true);
    try {
      const blob = await buildScoreboardBlob();
      if (!blob) return;
      saveBlob(blob);
      addToast({ title: "Đã tải ảnh xuống", duration: 3000 });
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-4 pb-32">
      {/* Ranking list */}
      <Card className={`overflow-hidden rounded-2xl ${GLASS_PANEL}`}>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-amber-400/15 text-amber-300 ring-1 ring-amber-300/25">
                <Trophy className="size-4.5" />
              </div>
              <CardTitle className="text-base text-white">
                Xếp hạng hiện tại
              </CardTitle>
            </div>
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                onClick={handleDownload}
                disabled={isExporting}
                title="Tải ảnh bảng xếp hạng xuống"
                className="text-white/70 hover:bg-white/10 hover:text-white"
              >
                <Download
                  className={cn("size-4", isExporting && "animate-pulse")}
                />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={handleShare}
                disabled={isExporting}
                title="Chia sẻ bảng xếp hạng"
                className="text-white/70 hover:bg-white/10 hover:text-white"
              >
                <Share2 className="size-4" />
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-2 pt-0">
          {sorted.length === 0 ? (
            <EmptyState />
          ) : (
            sorted.map((player, index) => (
              <ScoreRow
                key={player.playerId}
                player={player}
                rank={index}
                multiplier={config?.scoreMultiplier ?? 3}
              />
            ))
          )}
        </CardContent>
      </Card>

      {sorted.length > 0 && (
        <>
          {/* ── Tổng quan phiên ── */}
          <Card className={`rounded-2xl ${GLASS_PANEL}`}>
            <CardHeader>
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-amber-400/15 text-amber-300 ring-1 ring-amber-300/25">
                  <Info className="size-4.5" />
                </div>
                <CardTitle className="text-base text-white">
                  Tổng quan phiên
                </CardTitle>
              </div>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-2 pt-0 sm:grid-cols-4">
              <StatTile
                icon={<Hash className="size-3.5" />}
                label="Ván đã chơi"
                value={`${Math.max(0, currentRoundNo - 1)}`}
                sub={`Ván tiếp theo: #${currentRoundNo}`}
              />
              <StatTile
                icon={<Clock className="size-3.5" />}
                label="Thời gian chơi"
                value={timeLabel}
              />
              <StatTile
                icon={<Crown className="size-3.5" />}
                label={
                  sorted[1] && sorted[1].totalScore === leader?.totalScore
                    ? "Đồng dẫn đầu"
                    : "Dẫn đầu"
                }
                value={leader ? formatScore(leader.totalScore ?? 0) : "—"}
                sub={leader?.playerName.toUpperCase()}
              />
              <StatTile
                icon={<ArrowLeftRight className="size-3.5" />}
                label="Cách biệt 1–cuối"
                value={
                  leader && lowest
                    ? `${(leader.totalScore ?? 0) - (lowest.totalScore ?? 0)}`
                    : "—"
                }
                sub={
                  lowest
                    ? `Cuối bảng: ${lowest.playerName.toUpperCase()}`
                    : undefined
                }
              />
            </CardContent>
          </Card>

          {/* ── Cách tính điểm & tích lũy ván tới ── */}
          <Card className={`rounded-2xl ${GLASS_PANEL}`}>
            <CardHeader>
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-amber-400/15 text-amber-300 ring-1 ring-amber-300/25">
                  <Coins className="size-4.5" />
                </div>
                <CardTitle className="text-base text-white">
                  Cách tính điểm
                </CardTitle>
              </div>
            </CardHeader>
            <CardContent className="grid gap-4 pt-0 sm:grid-cols-2">
              <div>
                <p className="mb-1 text-xs font-bold uppercase tracking-wide text-white/55">
                  Điểm theo hạng
                </p>
                <RuleRow
                  label="Về nhất"
                  value={formatScore(gameConfig.rankPoints[0])}
                  tone={gameConfig.rankPoints[0] >= 0 ? "pos" : "neg"}
                />
                <RuleRow
                  label="Về nhì"
                  value={formatScore(gameConfig.rankPoints[1])}
                  tone={gameConfig.rankPoints[1] >= 0 ? "pos" : "neg"}
                />
                <RuleRow
                  label="Về ba"
                  value={formatScore(gameConfig.rankPoints[2])}
                  tone={gameConfig.rankPoints[2] >= 0 ? "pos" : "neg"}
                />
                <RuleRow
                  label="Về tư"
                  value={formatScore(gameConfig.rankPoints[3])}
                  tone={gameConfig.rankPoints[3] >= 0 ? "pos" : "neg"}
                />
              </div>
              <div>
                <p className="mb-1 text-xs font-bold uppercase tracking-wide text-white/55">
                  Thưởng phụ & tiền
                </p>
                <RuleRow
                  label="Khạp (mỗi con)"
                  value={formatScore(gameConfig.khapPoints)}
                  tone={gameConfig.khapPoints >= 0 ? "pos" : "neg"}
                />
                <RuleRow
                  label="Sảnh (mỗi con)"
                  value={formatScore(gameConfig.sanhPoints)}
                  tone={gameConfig.sanhPoints >= 0 ? "pos" : "neg"}
                />
                <RuleRow
                  label="Heo đỏ (mỗi con)"
                  value={formatScore(gameConfig.heoDoPoints)}
                  tone={gameConfig.heoDoPoints >= 0 ? "pos" : "neg"}
                />
                <RuleRow
                  label="Heo đen (mỗi con)"
                  value={formatScore(gameConfig.heodenPoints)}
                  tone={gameConfig.heodenPoints >= 0 ? "pos" : "neg"}
                />
                <RuleRow
                  label="Hệ số nhân tiền"
                  value={`×${config?.scoreMultiplier ?? 3}`}
                  tone="neu"
                />
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-sm sm:col-span-2">
                <span className="font-bold text-white/80">
                  Ván tới (#${currentRoundNo}) tích lũy:
                </span>
                <span className="inline-flex items-center gap-1 text-amber-300">
                  <Flame className="size-4" />
                  Khạp {accumulated.khap}/{gameConfig.maxKhapAccumulate}
                </span>
                <span className="inline-flex items-center gap-1 text-cyan-300">
                  <Spade className="size-4" />
                  Sảnh {accumulated.sanh}/{gameConfig.maxSanhAccumulate}
                </span>
              </div>
            </CardContent>
          </Card>

          {/* ── Ván gần nhất ── */}
          {lastRoundNo > 0 && lastRoundRows.length > 0 && (
            <Card className={`rounded-2xl ${GLASS_PANEL}`}>
              <CardHeader>
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-amber-400/15 text-amber-300 ring-1 ring-amber-300/25">
                    <History className="size-4.5" />
                  </div>
                  <CardTitle className="text-base text-white">
                    Ván gần nhất #{lastRoundNo}
                  </CardTitle>
                </div>
              </CardHeader>
              <CardContent className="flex flex-col gap-2 pt-0">
                {lastRoundRows.map((r) => (
                  <div
                    key={r.playerName}
                    className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2"
                  >
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-white/10 text-xs font-black text-white/80 ring-1 ring-white/15">
                      {r.rank}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-bold text-white">
                      {r.playerName.toUpperCase()}
                    </span>
                    <span
                      className={cn(
                        "text-sm font-black tabular-nums",
                        r.score > 0
                          ? "text-emerald-300"
                          : r.score < 0
                            ? "text-red-300"
                            : "text-white/70",
                      )}
                    >
                      {formatScore(r.score)}
                    </span>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </main>
  );
}
