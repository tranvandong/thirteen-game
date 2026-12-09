"use client";

import { useParams } from "react-router";
import type { Route } from "./+types/chart";
import { db } from "~/db/client.server";
import { sessions } from "~/db/schema/sessions";
import { rounds } from "~/db/schema/rounds";
import { players } from "~/db/schema/players";
import { roundResults } from "~/db/schema/round-results";
import { sessionTotals } from "~/db/schema/session-totals";
import { eq, sql } from "drizzle-orm";
import {
  TrendingUp,
  BarChart2,
  TrendingDown,
  Trophy,
  Flame,
  Spade,
  Share2,
  Download,
} from "lucide-react";
import { Button } from "~/components/ui/button";
import { useState } from "react";
import { addToast } from "~/stores/useToastStore";
import {
  CartesianGrid,
  Line,
  LineChart,
  XAxis,
  YAxis,
  Bar,
  BarChart,
  LabelList,
  Radar,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
} from "recharts";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  ChartLegend,
  ChartLegendContent,
  type ChartConfig,
} from "~/components/ui/chart";
import { GLASS_PANEL } from "~/lib/utils";

// Card kính mờ đồng bộ style game (nền felt của layout)
const CHART_CARD_CLS = `${GLASS_PANEL} rounded-2xl`;

// ── Tiện ích hiển thị cho bảng Heo (chặt heo) ────────────────
const AVATAR_CLS = [
  "bg-chart-1/15 text-chart-1",
  "bg-chart-2/15 text-chart-2",
  "bg-chart-3/15 text-chart-3",
  "bg-chart-4/15 text-chart-4",
];

// Ô nhỏ: số đếm + thanh mini tô màu (xanh = thắng, đỏ = thua)
function PigMiniStat({
  value,
  max,
  tone,
}: {
  value: number;
  max: number;
  tone: "win" | "loss";
}) {
  const pct =
    max > 0 ? Math.max(0, Math.min(100, Math.round((value / max) * 100))) : 0;
  const colorText = tone === "win" ? "text-emerald-300" : "text-red-400";
  const colorBar = tone === "win" ? "bg-emerald-400" : "bg-red-500";
  return (
    <td className="px-1 py-2 text-center align-middle">
      <div className={`text-sm font-bold tabular-nums ${colorText}`}>
        {value}
      </div>
      <div className="mx-auto mt-1 h-1 w-7 rounded-full bg-white/10">
        <div
          className={`h-1 rounded-full ${colorBar}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </td>
  );
}

// ── Loader ───────────────────────────────────────────────────
export async function loader({ params }: Route.LoaderArgs) {
  const { sessionId: sessionCode } = params;

  // 0. Resolve sessionId từ sessionCode
  const session = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(eq(sessions.code, sessionCode))
    .limit(1)
    .then((rows) => rows[0]);

  if (!session) throw new Response("Session not found", { status: 404 });

  const sessionId = session.id;

  // 1. Lấy danh sách players trong session, sắp xếp theo orderNo
  const sessionPlayers = await db
    .select()
    .from(players)
    .where(eq(players.sessionId, sessionId))
    .orderBy(players.orderNo);

  // 2. Lấy tất cả rounds trong session, sắp xếp theo roundNo
  const sessionRounds = await db
    .select()
    .from(rounds)
    .where(eq(rounds.sessionId, sessionId))
    .orderBy(rounds.roundNo);

  // 3. Chỉ lấy đúng những cột cần cho biểu đồ điểm tích lũy theo từng ván
  const roundScoreRows = await db
    .select({
      roundNo: rounds.roundNo,
      playerId: roundResults.playerId,
      score: roundResults.score,
    })
    .from(roundResults)
    .innerJoin(rounds, eq(roundResults.roundId, rounds.id))
    .where(eq(rounds.sessionId, sessionId))
    .orderBy(rounds.roundNo);

  // 4. Tổng điểm từ session_totals
  const totals = await db
    .select()
    .from(sessionTotals)
    .where(eq(sessionTotals.sessionId, sessionId));

  // 5. Đếm số lần về nhất/nhì/ba/tư theo từng player
  const rankCounts = await db
    .select({
      playerId: roundResults.playerId,
      rank: roundResults.rank,
      total: sql<number>`count(*)`.mapWith(Number),
    })
    .from(roundResults)
    .innerJoin(rounds, eq(roundResults.roundId, rounds.id))
    .where(eq(rounds.sessionId, sessionId))
    .groupBy(roundResults.playerId, roundResults.rank);

  const rankCountMap = new Map<string, Record<1 | 2 | 3 | 4, number>>();
  for (const row of rankCounts) {
    if (row.rank < 1 || row.rank > 4) continue;
    if (!rankCountMap.has(row.playerId)) {
      rankCountMap.set(row.playerId, { 1: 0, 2: 0, 3: 0, 4: 0 });
    }
    rankCountMap.get(row.playerId)![row.rank as 1 | 2 | 3 | 4] = row.total;
  }

  // 6. Tổng hợp thưởng phụ (sảnh / khạp / heo đỏ / heo đen)
  //    Lưu ý: các cột này lưu SỐ LƯỢNG có dấu (dương = thắng, âm = thua),
  //    không phải điểm. Điểm được tính sau qua game_config.
  const bonusSums = await db
    .select({
      playerId: roundResults.playerId,
      sanhDuong:
        sql<number>`sum(case when ${roundResults.sanhno} > 0 then ${roundResults.sanhno} else 0 end)`.mapWith(
          Number,
        ),
      sanhAm:
        sql<number>`sum(case when ${roundResults.sanhno} < 0 then ${roundResults.sanhno} else 0 end)`.mapWith(
          Number,
        ),
      khapDuong:
        sql<number>`sum(case when ${roundResults.khapno} > 0 then ${roundResults.khapno} else 0 end)`.mapWith(
          Number,
        ),
      khapAm:
        sql<number>`sum(case when ${roundResults.khapno} < 0 then ${roundResults.khapno} else 0 end)`.mapWith(
          Number,
        ),
      redPigDuong:
        sql<number>`sum(case when ${roundResults.redPigNo} > 0 then ${roundResults.redPigNo} else 0 end)`.mapWith(
          Number,
        ),
      redPigAm:
        sql<number>`sum(case when ${roundResults.redPigNo} < 0 then ${roundResults.redPigNo} else 0 end)`.mapWith(
          Number,
        ),
      blackPigDuong:
        sql<number>`sum(case when ${roundResults.blackPigNo} > 0 then ${roundResults.blackPigNo} else 0 end)`.mapWith(
          Number,
        ),
      blackPigAm:
        sql<number>`sum(case when ${roundResults.blackPigNo} < 0 then ${roundResults.blackPigNo} else 0 end)`.mapWith(
          Number,
        ),
    })
    .from(roundResults)
    .innerJoin(rounds, eq(roundResults.roundId, rounds.id))
    .where(eq(rounds.sessionId, sessionId))
    .groupBy(roundResults.playerId);

  const bonusSumMap = new Map(bonusSums.map((b) => [b.playerId, b]));

  // ── Chart 1: Điểm tích lũy qua từng ván ──
  const playerIdToKey = (id: string) => {
    const idx = sessionPlayers.findIndex((p) => p.id === id);
    return idx >= 0 ? `p${idx + 1}` : null;
  };

  const cumulativeMap: Record<number, Record<string, string | number>> = {};
  const accScore: Record<string, number> = {};
  sessionPlayers.forEach((p, i) => {
    accScore[`p${i + 1}`] = 0;
  });

  for (const round of sessionRounds) {
    const resultsForRound = roundScoreRows.filter(
      (r) => r.roundNo === round.roundNo,
    );
    for (const res of resultsForRound) {
      const key = playerIdToKey(res.playerId);
      if (key) accScore[key] = (accScore[key] ?? 0) + res.score;
    }
    cumulativeMap[round.roundNo] = {
      van: `Ván ${round.roundNo}`,
      ...accScore,
    };
  }

  const roundScores = Object.values(cumulativeMap);

  // ── Kỷ lục ván: điểm cao nhất / thấp nhất trong một ván ──
  let bestRound: { name: string; score: number; roundNo: number } | null = null;
  let worstRound: { name: string; score: number; roundNo: number } | null = null;
  for (const row of roundScoreRows) {
    const name =
      sessionPlayers.find((p) => p.id === row.playerId)?.name ?? "—";
    const item = { name, score: row.score, roundNo: row.roundNo };
    if (!bestRound || row.score > bestRound.score) bestRound = item;
    if (!worstRound || row.score < worstRound.score) worstRound = item;
  }

  // ── Cực điểm lũy kế: điểm tích lũy cao nhất / thấp nhất từng đạt ──
  //    (duyệt roundScores — điểm cộng dồn sau mỗi ván của từng người chơi)
  type CumRecord = { name: string; score: number; roundNo: number };
  const cumRecords: CumRecord[] = roundScores.flatMap((rs) => {
    const roundNo = Number(String(rs.van ?? "").replace("Ván ", "")) || 0;
    return sessionPlayers.flatMap((p, i) => {
      const v = rs[`p${i + 1}`];
      return typeof v === "number" ? [{ name: p.name, score: v, roundNo }] : [];
    });
  });
  const cumPeak: CumRecord | null =
    cumRecords.length > 0
      ? cumRecords.reduce((best, cur) => (cur.score > best.score ? cur : best))
      : null;
  const cumTrough: CumRecord | null =
    cumRecords.length > 0
      ? cumRecords.reduce((worst, cur) => (cur.score < worst.score ? cur : worst))
      : null;

  // ── Chart 2: Số lần về nhất / nhì / ba / tư ──
  const rankData = sessionPlayers.map((p) => {
    const counts = rankCountMap.get(p.id) ?? { 1: 0, 2: 0, 3: 0, 4: 0 };
    return {
      name: p.name,
      nhat: counts[1],
      nhi: counts[2],
      ba: counts[3],
      tu: counts[4],
    };
  });

  // ── Chart 3a: Sảnh — số lượng thắng / thua ──
  const sanhData = sessionPlayers.map((p) => {
    const sums = bonusSumMap.get(p.id);
    return {
      name: p.name,
      duong: sums?.sanhDuong ?? 0,
      am: sums?.sanhAm ?? 0,
    };
  });

  // ── Chart 3b: Khạp — số lượng thắng / thua ──
  const khapData = sessionPlayers.map((p) => {
    const sums = bonusSumMap.get(p.id);
    return {
      name: p.name,
      duong: sums?.khapDuong ?? 0,
      am: sums?.khapAm ?? 0,
    };
  });

  // ── Chart 3c: Heo — SỐ LƯỢNG heo đỏ / đen thắng & thua (mới) ──
  //    redPigNo / blackPigNo lưu số lượng có dấu:
  //    dương = chặt được (thắng), âm = bị chặt (thua).
  const pigData = sessionPlayers.map((p) => {
    const sums = bonusSumMap.get(p.id);
    return {
      name: p.name,
      // dương (thắng) vẽ lên, âm (thua) giữ nguyên để vẽ xuống dưới
      doThang: sums?.redPigDuong ?? 0,
      doThua: sums?.redPigAm ?? 0,
      denThang: sums?.blackPigDuong ?? 0,
      denThua: sums?.blackPigAm ?? 0,
    };
  });

  // ── Chart 5: Điểm trung bình mỗi ván ──
  const avgData = sessionPlayers.map((p) => {
    const total = totals.find((t) => t.playerId === p.id)?.totalScore ?? 0;
    const counts = rankCountMap.get(p.id) ?? { 1: 0, 2: 0, 3: 0, 4: 0 };
    const games = counts[1] + counts[2] + counts[3] + counts[4];
    return {
      name: p.name,
      avg: games > 0 ? Math.round((total / games) * 10) / 10 : 0,
      games,
    };
  });

  // ── Chart 6: Tỷ lệ xếp hạng (win-rate %) ──
  const winRateData = sessionPlayers.map((p) => {
    const counts = rankCountMap.get(p.id) ?? { 1: 0, 2: 0, 3: 0, 4: 0 };
    const games = counts[1] + counts[2] + counts[3] + counts[4];
    const pct = (n: number) => (games > 0 ? Math.round((n / games) * 100) : 0);
    return {
      name: p.name,
      nhat: pct(counts[1]),
      nhi: pct(counts[2]),
      ba: pct(counts[3]),
      tu: pct(counts[4]),
    };
  });

  return {
    players: sessionPlayers,
    roundCount: sessionRounds.length,
    roundScores,
    bestRound,
    worstRound,
    cumPeak,
    cumTrough,
    rankData,
    sanhData,
    khapData,
    pigData,
    avgData,
    winRateData,
  };
}

// ── Component ────────────────────────────────────────────────
export default function ChartPage({ loaderData }: Route.ComponentProps) {
  const { sessionId: sessionCode } = useParams();
  const [isExporting, setIsExporting] = useState(false);
  const {
    players,
    roundCount,
    roundScores,
    bestRound,
    worstRound,
    cumPeak,
    cumTrough,
    rankData,
    sanhData,
    khapData,
    pigData,
    avgData,
    winRateData,
  } = loaderData;

  // ── Empty state ──
  if (roundCount === 0) {
    return (
      <main className="p-4 flex flex-col gap-4 pb-6">
        <div className="flex items-center gap-2 pt-1">
          <div className="flex items-center justify-center size-8 rounded-full bg-amber-400/15 text-amber-300 ring-1 ring-amber-300/30">
            <BarChart2 className="size-4" />
          </div>
          <h1 className="text-lg font-black uppercase tracking-wide text-white">Biểu Đồ</h1>
        </div>
        <Card className={CHART_CARD_CLS}>
          <CardContent className="flex flex-col items-center justify-center gap-3 py-16 text-center">
            <BarChart2 className="size-10 text-white/40" />
            <p className="text-sm font-medium text-white">
              Chưa có dữ liệu thống kê
            </p>
            <p className="max-w-xs text-xs text-white/60">
              Hãy hoàn thành ít nhất một ván đấu để xem biểu đồ điểm tích lũy,
              xếp hạng và các chỉ số phụ.
            </p>
          </CardContent>
        </Card>
      </main>
    );
  }

  // Màu đường kẻ tương phản CAO nhất quán (line, radar, legend) — tông
  // neon sáng rực tách biệt rõ trên nền felt tối; kèm chấm đầu đường
  // trắng viền màu ở LineChart để phân biệt từng người chơi
  const CHART_COLORS = [
    "#fde047", // vàng chanh
    "#22d3ee", // cyan
    "#f472b6", // hồng neon
    "#4ade80", // xanh lá neon
  ];

  const lineChartConfig = Object.fromEntries(
    players.map((p, i) => [
      `p${i + 1}`,
      { label: p.name, color: CHART_COLORS[i % CHART_COLORS.length] },
    ]),
  ) satisfies ChartConfig;

  const rankChartConfig = {
    nhat: { label: "Về nhất", color: "var(--chart-4)" },
    nhi: { label: "Về nhì", color: "var(--chart-1)" },
    ba: { label: "Về ba", color: "var(--chart-3)" },
    tu: { label: "Về tư", color: "var(--destructive)" },
  } satisfies ChartConfig;

  const sanhChartConfig = {
    duong: { label: "Thắng", color: "var(--chart-2)" },
    am: { label: "Thua", color: "var(--destructive)" },
  } satisfies ChartConfig;

  const khapChartConfig = {
    duong: { label: "Thắng", color: "var(--chart-2)" },
    am: { label: "Thua", color: "var(--destructive)" },
  } satisfies ChartConfig;

  const winRateChartConfig = rankChartConfig;

  // Radar: hồ sơ người chơi (các chỉ số được chuẩn hóa 0-100)
  const maxAvg = Math.max(1, ...avgData.map((a) => a.avg));
  const netBonusByPlayer = players.map((_, i) => {
    const s = sanhData[i].duong + sanhData[i].am;
    const k = khapData[i].duong + khapData[i].am;
    const pg =
      pigData[i].doThang +
      pigData[i].doThua +
      pigData[i].denThang +
      pigData[i].denThua;
    return s + k + pg;
  });
  const maxBonus = Math.max(1, ...netBonusByPlayer.map((n) => Math.max(0, n)));

  const playerMetric = (fn: (i: number) => number) =>
    Object.fromEntries(players.map((_, i) => [`p${i + 1}`, fn(i)]));

  const radarData = [
    {
      metric: "Về nhất",
      ...playerMetric((i) => winRateData[i].nhat),
    },
    {
      metric: "Top 2",
      ...playerMetric((i) => winRateData[i].nhat + winRateData[i].nhi),
    },
    {
      metric: "Điểm TB",
      ...playerMetric((i) => Math.round((avgData[i].avg / maxAvg) * 100)),
    },
    {
      metric: "Thưởng",
      ...playerMetric((i) =>
        Math.round((Math.max(0, netBonusByPlayer[i]) / maxBonus) * 100),
      ),
    },
  ];

  const radarChartConfig = Object.fromEntries(
    players.map((p, i) => [
      `p${i + 1}`,
      { label: p.name, color: CHART_COLORS[i % CHART_COLORS.length] },
    ]),
  ) satisfies ChartConfig;

  // ── Người nổi bật (dùng ở footer biểu đồ xếp hạng) ──
  const topRank = rankData.reduce(
    (best, cur) => (cur.nhat > (best?.nhat ?? -1) ? cur : best),
    rankData[0],
  );
  const topRank2 = rankData.reduce(
    (best, cur) => (cur.tu > (best?.tu ?? -1) ? cur : best),
    rankData[0],
  );

  // Tổng heo toàn bàn (để hiển thị ở footer chart Heo)
  const totalRedThang = pigData.reduce((s, d) => s + d.doThang, 0);
  const totalRedThua = pigData.reduce((s, d) => s + Math.abs(d.doThua), 0);
  const totalDenThang = pigData.reduce((s, d) => s + d.denThang, 0);
  const totalDenThua = pigData.reduce((s, d) => s + Math.abs(d.denThua), 0);

  // Mức tối đa mỗi chỉ số — dùng để tỷ lệ thanh mini trong bảng Heo
  const maxRedWon = Math.max(1, ...pigData.map((d) => d.doThang));
  const maxRedLost = Math.max(1, ...pigData.map((d) => Math.abs(d.doThua)));
  const maxBlackWon = Math.max(1, ...pigData.map((d) => d.denThang));
  const maxBlackLost = Math.max(1, ...pigData.map((d) => Math.abs(d.denThua)));

  // ── Vẽ biểu đồ Điểm tích lũy ra canvas (ảnh chia sẻ) ──
  // Pattern giống buildScoreboardBlob ở trang xếp hạng: canvas scale 2x,
  // font SFU Freeway, dùng chung cho nút Chia sẻ và Tải xuống.
  const buildCumulativeBlob = async (): Promise<Blob | null> => {
    try {
      const width = 360;
      const padding = 28;
      const chartH = 180;
      const legendRowH = 22;
      const hasRecords = Boolean(bestRound && worstRound && cumPeak && cumTrough);
      const legendCols = Math.max(1, Math.min(4, players.length));
      const legendRows = Math.ceil(players.length / legendCols);
      const recordsH = hasRecords ? 70 : 0;
      // Chiều cao suy ra từ chính tọa độ vẽ bên dưới (tránh lệch công thức):
      // chartTop → plotB (đáy biểu đồ) → legendY → tableY → đáy bảng + padding.
      const chartTop = padding + 62;
      const plotB = chartTop + chartH;
      const legendY = plotB + 36;
      const tableY = legendY + legendRows * legendRowH + 6;
      const height =
        (hasRecords ? tableY + recordsH : legendY + legendRows * legendRowH) +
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

      // Nền felt tối giống card trong app
      roundRect(0, 0, width, height, 24);
      ctx.clip();
      const bgGrad = ctx.createRadialGradient(
        width / 2,
        0,
        40,
        width / 2,
        height * 0.4,
        height,
      );
      bgGrad.addColorStop(0, "#14532d");
      bgGrad.addColorStop(0.5, "#0c3b21");
      bgGrad.addColorStop(1, "#052e1b");
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Tiêu đề
      ctx.fillStyle = "#ffffff";
      ctx.font = '900 22px "SFU Freeway"';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("ĐIỂM TÍCH LŨY", width / 2, padding + 12);
      ctx.fillStyle = "rgba(255,255,255,0.6)";
      ctx.font = '400 12px "SFU Freeway"';
      ctx.fillText(
        `PHÒNG ${sessionCode ?? ""} · ${roundCount} VÁN`,
        width / 2,
        padding + 38,
      );

      // ── Vùng biểu đồ ──
      const plotL = padding + 30;
      const plotR = width - padding - 4;
      const plotW = plotR - plotL;

      const series = players.map((p, i) =>
        roundScores.map((rs) => {
          const v = rs[`p${i + 1}`];
          return typeof v === "number" ? v : 0;
        }),
      );
      const allValues = series.flat();
      let minV = Math.min(0, ...allValues);
      let maxV = Math.max(0, ...allValues);
      if (minV === maxV) {
        minV -= 1;
        maxV += 1;
      }
      const rangePad = (maxV - minV) * 0.08;
      minV -= rangePad;
      maxV += rangePad;

      const yOf = (v: number) =>
        plotB - ((v - minV) / (maxV - minV)) * chartH;
      const xOf = (idx: number) =>
        series[0] && series[0].length > 1
          ? plotL + (idx / (series[0].length - 1)) * plotW
          : plotL + plotW / 2;

      // Lưới ngang + nhãn trục Y (4 mốc)
      ctx.font = '400 10px "SFU Freeway"';
      for (let t = 0; t <= 4; t++) {
        const v = minV + ((maxV - minV) * t) / 4;
        const y = yOf(v);
        ctx.strokeStyle =
          v < 0 && minV < 0 && maxV > 0
            ? "rgba(255,255,255,0.08)"
            : "rgba(255,255,255,0.08)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(plotL, y);
        ctx.lineTo(plotR, y);
        ctx.stroke();
        ctx.fillStyle = "rgba(255,255,255,0.75)";
        ctx.textAlign = "right";
        ctx.fillText(String(Math.round(v)), plotL - 6, y);
      }
      // Đường 0 nổi bật hơn
      if (minV < 0 && maxV > 0) {
        const zeroY = yOf(0);
        ctx.strokeStyle = "rgba(255,255,255,0.35)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(plotL, zeroY);
        ctx.lineTo(plotR, zeroY);
        ctx.stroke();
      }

      // Nhãn trục X: tối đa 6 mốc số ván
      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(255,255,255,0.75)";
      const n = roundScores.length;
      const tickCount = Math.min(6, n);
      for (let t = 0; t < tickCount; t++) {
        const idx =
          tickCount === 1 ? 0 : Math.round((t * (n - 1)) / (tickCount - 1));
        const label = String(roundScores[idx]?.van ?? "").replace("Ván ", "");
        if (label) ctx.fillText(label, xOf(idx), plotB + 14);
      }

      // Đường cong mượt (Catmull-Rom → Bézier) từng người chơi
      series.forEach((values, i) => {
        if (values.length === 0) return;
        const color = CHART_COLORS[i % CHART_COLORS.length];
        const pts = values.map((v, idx) => ({ x: xOf(idx), y: yOf(v) }));
        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let k = 0; k < pts.length - 1; k++) {
          const p0 = pts[k - 1] ?? pts[k];
          const p1 = pts[k];
          const p2 = pts[k + 1];
          const p3 = pts[k + 2] ?? p2;
          const c1x = p1.x + (p2.x - p0.x) / 6;
          const c1y = p1.y + (p2.y - p0.y) / 6;
          const c2x = p2.x - (p3.x - p1.x) / 6;
          const c2y = p2.y - (p3.y - p1.y) / 6;
          ctx.bezierCurveTo(c1x, c1y, c2x, c2y, p2.x, p2.y);
        }
        ctx.stroke();

        // Chấm điểm cuối đường: trắng viền màu (giống biểu đồ trên web)
        const last = pts[pts.length - 1];
        ctx.beginPath();
        ctx.arc(last.x, last.y, 4, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.stroke();
      });

      // Chú thích người chơi (4 người / hàng)
      ctx.textBaseline = "middle";
      const legendColW = (width - padding * 2) / legendCols;
      players.forEach((p, i) => {
        const col = i % legendCols;
        const row = Math.floor(i / legendCols);
        const x = padding + col * legendColW;
        const y = legendY + row * legendRowH;
        ctx.beginPath();
        ctx.arc(x + 5, y, 4, 0, Math.PI * 2);
        ctx.fillStyle = CHART_COLORS[i % CHART_COLORS.length];
        ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.85)";
        ctx.textAlign = "left";
        ctx.font = '600 10px "SFU Freeway"';
        // Thu gọn tên bằng "…" nếu tràn cột (trừ chấm + khoảng cách)
        let label = p.name.toUpperCase();
        const maxTextW = legendColW - 18;
        while (label.length > 1 && ctx.measureText(label).width > maxTextW) {
          label = label.slice(0, -1);
        }
        if (label.length < p.name.length) label = `${label.trimEnd()}…`;
        ctx.fillText(label, x + 14, y);
      });

      // ── Bảng kỷ lục ──
      if (hasRecords && bestRound && worstRound && cumPeak && cumTrough) {
        const tableX = padding;
        const tableW = width - padding * 2;
        roundRect(tableX, tableY, tableW, recordsH, 12);
        ctx.fillStyle = "rgba(255,255,255,0.06)";
        ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.1)";
        ctx.lineWidth = 1;
        ctx.stroke();

        const fmt = (s: number) => (s > 0 ? `+${s}` : `${s}`);
        const col1X = tableX + 10;
        const col2X = tableX + tableW * 0.34;
        const col3X = tableX + tableW * 0.67;
        const rows: {
          label: string;
          labelColor: string;
          c2: string;
          c2Color: string;
          c3: string;
          c3Color: string;
        }[] = [
          {
            label: "CAO NHẤT",
            labelColor: "#6ee7b7",
            c2: `${fmt(bestRound.score)} - ${bestRound.name} · #${bestRound.roundNo}`,
            c2Color: "#6ee7b7",
            c3: `${fmt(cumPeak.score)} - ${cumPeak.name} · #${cumPeak.roundNo}`,
            c3Color: "#fcd34d",
          },
          {
            label: "THẤP NHẤT",
            labelColor: "#fca5a5",
            c2: `${fmt(worstRound.score)} - ${worstRound.name} · #${worstRound.roundNo}`,
            c2Color: "#fca5a5",
            c3: `${fmt(cumTrough.score)} - ${cumTrough.name} · #${cumTrough.roundNo}`,
            c3Color: "#fca5a5",
          },
        ];

        ctx.font = '600 10px "SFU Freeway"';
        ctx.fillStyle = "rgba(255,255,255,0.6)";
        ctx.textAlign = "left";
        ctx.fillText("KỶ LỤC", col1X, tableY + 12);
        ctx.textAlign = "center";
        ctx.fillText("ĐIỂM VÁN", col2X + 30, tableY + 12);
        ctx.fillText("TÍCH LŨY", col3X + 30, tableY + 12);

        ctx.strokeStyle = "rgba(255,255,255,0.1)";
        ctx.beginPath();
        ctx.moveTo(tableX + 8, tableY + 23);
        ctx.lineTo(tableX + tableW - 8, tableY + 23);
        ctx.stroke();

        rows.forEach((r, ri) => {
          const y = tableY + 35 + ri * 22;
          ctx.font = '700 11px "SFU Freeway"';
          ctx.textAlign = "left";
          ctx.fillStyle = r.labelColor;
          ctx.fillText(r.label, col1X, y);
          ctx.textAlign = "center";
          ctx.fillStyle = r.c2Color;
          ctx.fillText(r.c2, col2X + 30, y);
          ctx.fillStyle = r.c3Color;
          ctx.fillText(r.c3, col3X + 30, y);
        });
      }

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
    link.download = `diem-tich-luy-${sessionCode ?? "phong"}.png`;
    link.href = url;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleShareChart = async () => {
    const blob = await buildCumulativeBlob();
    if (!blob) return;
    try {
      const file = new File(
        [blob],
        `diem-tich-luy-${sessionCode ?? "phong"}.png`,
        { type: "image/png" },
      );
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
      if (e instanceof DOMException && e.name === "AbortError") return;
      console.error(e);
      addToast({
        title: "Chia sẻ ảnh thất bại",
        variant: "destructive",
        duration: 3000,
      });
    }
  };

  const handleDownloadChart = async () => {
    setIsExporting(true);
    try {
      const blob = await buildCumulativeBlob();
      if (!blob) return;
      saveBlob(blob);
      addToast({ title: "Đã tải ảnh xuống", duration: 3000 });
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <main className="p-4 flex flex-col gap-4 pb-6">
      {/* Header */}
      <div className="flex items-center gap-2 pt-1">
        <div className="flex items-center justify-center size-8 rounded-full bg-amber-400/15 text-amber-300 ring-1 ring-amber-300/30">
          <BarChart2 className="size-4" />
        </div>
        <h1 className="text-lg font-black uppercase tracking-wide text-white">Biểu Đồ</h1>
      </div>

      {/* ── 1. Điểm tích lũy ── */}
      <Card className={CHART_CARD_CLS}>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-white">Điểm tích lũy</CardTitle>
              <CardDescription className="text-white/60">Điểm cộng dồn qua từng ván đấu</CardDescription>
            </div>
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                onClick={handleDownloadChart}
                disabled={isExporting}
                title="Tải ảnh biểu đồ xuống"
                className="text-white/70 hover:bg-white/10 hover:text-white"
              >
                <Download
                  className={`size-4 ${isExporting ? "animate-pulse" : ""}`}
                />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={handleShareChart}
                disabled={isExporting}
                title="Chia sẻ biểu đồ Điểm tích lũy"
                className="text-white/70 hover:bg-white/10 hover:text-white"
              >
                <Share2 className="size-4" />
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <ChartContainer config={lineChartConfig} className="relative z-0">
            <LineChart data={roundScores} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
              <CartesianGrid
                vertical={false}
                stroke="rgba(255,255,255,0.08)"
              />
              <XAxis
                dataKey="van"
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                tick={{ fill: "rgba(255,255,255,0.75)", fontSize: 11 }}
                tickFormatter={(v: string) => v.replace("Ván ", "")}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                tickMargin={4}
                width={32}
                tick={{ fill: "rgba(255,255,255,0.75)", fontSize: 11 }}
              />
              <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
              <ChartLegend content={<ChartLegendContent />} />
              {players.map((p, i) => (
                <Line
                  key={p.id}
                  dataKey={`p${i + 1}`}
                  name={p.name}
                  type="monotone"
                  stroke={`var(--color-p${i + 1})`}
                  strokeWidth={3}
                  dot={{
                    r: 0,
                    fill: "#ffffff",
                    stroke: `var(--color-p${i + 1})`,
                    strokeWidth: 2,
                  }}
                  activeDot={{ r: 6, strokeWidth: 2 }}
                />
              ))}
            </LineChart>
          </ChartContainer>
        </CardContent>
        <CardFooter className="text-sm text-white">
          {bestRound && worstRound && cumPeak && cumTrough ? (
            <div className="w-full overflow-hidden rounded-xl border border-white/10">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-white/10 bg-white/[0.06]">
                    <th className="px-2 py-1.5 text-left font-bold text-white/60">
                      Kỷ lục
                    </th>
                    <th className="px-2 py-1.5 text-center font-bold text-white/60">
                      Điểm ván
                    </th>
                    <th className="px-2 py-1.5 text-center font-bold text-white/60">
                      Tích lũy
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-white/10">
                    <td className="px-2 py-1.5 font-bold text-emerald-300">
                      Cao nhất
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      <span className="font-black tabular-nums text-emerald-300">
                        {bestRound.score > 0
                          ? `+${bestRound.score}`
                          : bestRound.score}
                      </span>
                      <span className="text-white/70"> - {bestRound.name}</span>
                      <span className="text-white/40"> · #{bestRound.roundNo}</span>
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      <span className="font-black tabular-nums text-amber-300">
                        {cumPeak.score > 0 ? `+${cumPeak.score}` : cumPeak.score}
                      </span>
                      <span className="text-white/70"> - {cumPeak.name}</span>
                      <span className="text-white/40"> · #{cumPeak.roundNo}</span>
                    </td>
                  </tr>
                  <tr>
                    <td className="px-2 py-1.5 font-bold text-red-300">
                      Thấp nhất
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      <span className="font-black tabular-nums text-red-300">
                        {worstRound.score > 0
                          ? `+${worstRound.score}`
                          : worstRound.score}
                      </span>
                      <span className="text-white/70"> - {worstRound.name}</span>
                      <span className="text-white/40"> · #{worstRound.roundNo}</span>
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      <span className="font-black tabular-nums text-red-300">
                        {cumTrough.score > 0
                          ? `+${cumTrough.score}`
                          : cumTrough.score}
                      </span>
                      <span className="text-white/70"> - {cumTrough.name}</span>
                      <span className="text-white/40"> · #{cumTrough.roundNo}</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          ) : (
            <span className="text-white/60">Chưa có ván nào hoàn thành</span>
          )}
        </CardFooter>
      </Card>

      {/* ── 2. Tỷ lệ xếp hạng (win-rate 100% stacked) ── */}
      <Card className={CHART_CARD_CLS}>
        <CardHeader>
          <CardTitle className="text-white">Tỷ lệ xếp hạng</CardTitle>
          <CardDescription className="text-white/60">
            Phần trăm các hạng đạt được trong tổng số ván tham gia
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ChartContainer config={winRateChartConfig} className="relative z-0">
            <BarChart
              data={winRateData}
              margin={{ top: 10, right: 0, left: 0, bottom: 5 }}
              stackOffset="expand"
            >
              <CartesianGrid vertical={false} />
              <XAxis
                dataKey="name"
                tickLine={false}
                tickMargin={10}
                axisLine={false}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                width={28}
                tickFormatter={(v: number) => `${Math.round(v * 100)}%`}
              />
              <ChartTooltip
                cursor={false}
                content={<ChartTooltipContent indicator="dashed" />}
              />
              <ChartLegend content={<ChartLegendContent />} />
              <Bar
                dataKey="nhat"
                stackId="a"
                fill="var(--color-nhat)"
                radius={[0, 0, 0, 0]}
              />
              <Bar dataKey="nhi" stackId="a" fill="var(--color-nhi)" />
              <Bar dataKey="ba" stackId="a" fill="var(--color-ba)" />
              <Bar
                dataKey="tu"
                stackId="a"
                fill="var(--color-tu)"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ChartContainer>
        </CardContent>
        <CardFooter className="text-sm text-white/60">
          Chuẩn hóa theo số ván mỗi người tham gia
        </CardFooter>
      </Card>

      {/* ── 3. Hồ sơ người chơi (radar) ── */}
      <Card className={CHART_CARD_CLS}>
        <CardHeader>
          <CardTitle className="text-white">Hồ sơ người chơi</CardTitle>
          <CardDescription className="text-white/60">
            So sánh các chỉ số (chuẩn hóa 0–100): về nhất, top 2, điểm TB,
            thưởng
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ChartContainer config={radarChartConfig} className="relative z-0">
            <RadarChart data={radarData}>
              <ChartTooltip
                cursor={false}
                content={<ChartTooltipContent indicator="dashed" />}
              />
              <PolarGrid />
              <PolarAngleAxis dataKey="metric" />
              <PolarRadiusAxis
                angle={90}
                domain={[0, 100]}
                tick={false}
                axisLine={false}
              />
              {players.map((p, i) => (
                <Radar
                  key={p.id}
                  dataKey={`p${i + 1}`}
                  stroke={CHART_COLORS[i % CHART_COLORS.length]}
                  fill={CHART_COLORS[i % CHART_COLORS.length]}
                  fillOpacity={0.08}
                  strokeWidth={2}
                />
              ))}
              <ChartLegend content={<ChartLegendContent />} />
            </RadarChart>
          </ChartContainer>
        </CardContent>
      </Card>

      {/* ── 5. Xếp hạng qua các ván ── */}
      <Card className={CHART_CARD_CLS}>
        <CardHeader>
          <CardTitle className="text-white">Xếp hạng qua các ván</CardTitle>
          <CardDescription className="text-white/60">
            Số lần đạt hạng 1, 2, 3 và 4 của từng người chơi
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ChartContainer config={rankChartConfig} className="relative z-0">
            <BarChart
              data={rankData}
              margin={{ top: 30, right: 0, left: 0, bottom: 5 }}
            >
              <CartesianGrid vertical={false} />
              <XAxis
                dataKey="name"
                tickLine={false}
                tickMargin={10}
                axisLine={false}
              />
              <ChartTooltip
                cursor={false}
                content={<ChartTooltipContent indicator="dashed" />}
              />
              <ChartLegend content={<ChartLegendContent />} />
              <Bar dataKey="nhat" fill="var(--color-nhat)" radius={4}>
                <LabelList
                  dataKey="nhat"
                  position="top"
                  fontSize={12}
                  className="fill-white"
                />
              </Bar>
              <Bar dataKey="nhi" fill="var(--color-nhi)" radius={4}>
                <LabelList
                  dataKey="nhi"
                  position="top"
                  fontSize={12}
                  className="fill-white"
                />
              </Bar>
              <Bar dataKey="ba" fill="var(--color-ba)" radius={4}>
                <LabelList
                  dataKey="ba"
                  position="top"
                  fontSize={12}
                  className="fill-white"
                />
              </Bar>
              <Bar dataKey="tu" fill="var(--color-tu)" radius={4}>
                <LabelList
                  dataKey="tu"
                  position="top"
                  fontSize={12}
                  className="fill-white"
                />
              </Bar>
            </BarChart>
          </ChartContainer>
        </CardContent>
        <CardFooter className="flex flex-col gap-2 text-sm text-white">
          <div className="flex gap-1 text-chart-2 text-sm">
            <TrendingUp className="size-4" />
            {topRank.name} dẫn đầu số lần về nhất ({topRank.nhat} lần)
          </div>
          <div className="flex items-center gap-1 text-destructive text-sm">
            <TrendingDown className="size-4" />
            {topRank2.name} dẫn đầu số lần về tư ({topRank2.tu} lần)
          </div>
        </CardFooter>
      </Card>

      {/* ── 6a. Sảnh — số lượng thắng / thua ── */}
      <Card className={CHART_CARD_CLS}>
        <CardHeader>
          <CardTitle className="text-white">
            <span className="inline-flex items-center gap-1">
              <Spade className="size-4 text-chart-1" /> Sảnh
            </span>
          </CardTitle>
          <CardDescription className="text-white/60">
            Số lần thắng và thua sảnh của từng người chơi
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ChartContainer config={sanhChartConfig} className="relative">
            <BarChart
              data={sanhData}
              margin={{ top: 30, right: 0, left: 0, bottom: 5 }}
            >
              <CartesianGrid vertical={false} />
              <XAxis
                dataKey="name"
                tickLine={false}
                tickMargin={10}
                axisLine={false}
              />
              <YAxis tickLine={false} axisLine={false} width={28} />
              <ChartTooltip
                cursor={false}
                content={<ChartTooltipContent indicator="dashed" />}
              />
              <ChartLegend content={<ChartLegendContent />} />
              <Bar dataKey="duong" fill="var(--color-duong)" radius={4}>
                <LabelList
                  dataKey="duong"
                  position="top"
                  fontSize={12}
                  className="fill-white"
                />
              </Bar>
              <Bar dataKey="am" fill="var(--color-am)" radius={4}>
                <LabelList
                  dataKey="am"
                  position="bottom"
                  fontSize={12}
                  className="fill-white"
                />
              </Bar>
            </BarChart>
          </ChartContainer>
        </CardContent>
        <CardFooter className="text-sm text-white/60">
          Tổng hợp sảnh trong toàn bộ phiên
        </CardFooter>
      </Card>

      {/* ── 6b. Khạp — số lượng thắng / thua ── */}
      <Card className={CHART_CARD_CLS}>
        <CardHeader>
          <CardTitle className="text-white">
            <span className="inline-flex items-center gap-1">
              <Flame className="size-4 text-chart-4" /> Khạp
            </span>
          </CardTitle>
          <CardDescription className="text-white/60">
            Số lần thắng và thua khạp của từng người chơi
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ChartContainer config={khapChartConfig}>
            <BarChart
              data={khapData}
              margin={{ top: 30, right: 0, left: 0, bottom: 5 }}
            >
              <CartesianGrid vertical={false} />
              <XAxis
                dataKey="name"
                tickLine={false}
                tickMargin={10}
                axisLine={false}
              />
              <YAxis tickLine={false} axisLine={false} width={28} />
              <ChartTooltip
                cursor={false}
                content={<ChartTooltipContent indicator="dashed" />}
              />
              <ChartLegend content={<ChartLegendContent />} />
              <Bar dataKey="duong" fill="var(--color-duong)" radius={4}>
                <LabelList
                  dataKey="duong"
                  position="top"
                  fontSize={12}
                  className="fill-white"
                />
              </Bar>
              <Bar dataKey="am" fill="var(--color-am)" radius={4}>
                <LabelList
                  dataKey="am"
                  position="bottom"
                  fontSize={12}
                  className="fill-white"
                />
              </Bar>
            </BarChart>
          </ChartContainer>
        </CardContent>
        <CardFooter className="text-sm text-white/60">
          Tổng hợp khạp trong toàn bộ phiên
        </CardFooter>
      </Card>

      {/* ── 6c. Heo — bảng lai: số lượng + thanh mini (mới) ── */}
      <Card className={CHART_CARD_CLS}>
        <CardHeader>
          <CardTitle className="text-white">Heo (chặt heo)</CardTitle>
          <CardDescription className="text-white/60">
            Số lượng heo đỏ / đen chặt (thắng) và bị chặt (thua).
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/10">
                  <th rowSpan={2} className="py-1 pr-2 text-left font-medium text-white">
                    Người chơi
                  </th>
                  <th colSpan={2} className="py-1 pr-2 text-center font-medium text-red-300">
                    Heo đỏ
                  </th>
                  <th colSpan={2} className="py-1 pr-2 text-center font-medium text-neutral-200">
                    Heo đen
                  </th>
                  <th rowSpan={2} className="px-1 py-2 text-center font-medium text-amber-300">
                    Hiệu
                  </th>
                </tr>
                <tr className="text-[11px] tracking-wide text-white/60">
                  <th className="px-1 py-1 text-center font-medium text-emerald-300">
                    Thắng
                  </th>
                  <th className="px-1 py-1 text-center font-medium text-red-400">
                    Thua
                  </th>
                  <th className="px-1 py-1 text-center font-medium text-emerald-300">
                    Thắng
                  </th>
                  <th className="px-1 py-1 text-center font-medium text-red-400">
                    Thua
                  </th>
                </tr>
              </thead>
              <tbody>
                {players.map((p, i) => {
                  const d = pigData[i];
                  const won = d.doThang + d.denThang;
                  const lost = Math.abs(d.doThua) + Math.abs(d.denThua);
                  const hieu = won - lost;
                  return (
                    <tr key={p.id} className="border-t border-white/10">
                      <td className="py-2 pr-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={`flex size-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${AVATAR_CLS[i % AVATAR_CLS.length]}`}
                          >
                            {p.name.charAt(0).toUpperCase()}
                          </span>
                          <span className="truncate text-xs font-medium text-white">
                            {p.name}
                          </span>
                        </div>
                      </td>
                      <PigMiniStat
                        value={d.doThang}
                        max={maxRedWon}
                        tone="win"
                      />
                      <PigMiniStat
                        value={Math.abs(d.doThua)}
                        max={maxRedLost}
                        tone="loss"
                      />
                      <PigMiniStat
                        value={d.denThang}
                        max={maxBlackWon}
                        tone="win"
                      />
                      <PigMiniStat
                        value={Math.abs(d.denThua)}
                        max={maxBlackLost}
                        tone="loss"
                      />
                      <td className="px-1 py-2 text-center align-middle">
                        <span
                          className={`text-sm font-bold tabular-nums ${
                            hieu > 0
                              ? "text-emerald-300"
                              : hieu < 0
                                ? "text-red-400"
                                : "text-white/60"
                          }`}
                        >
                          {hieu > 0 ? `+${hieu}` : hieu}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
