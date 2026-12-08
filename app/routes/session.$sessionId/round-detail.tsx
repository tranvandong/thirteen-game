import { useParams } from "react-router";
import type { Route } from "./+types/round-detail";
import { db } from "~/db/client.server";
import { rounds } from "~/db/schema/rounds";
import { roundResults } from "~/db/schema/round-results";
import { players } from "~/db/schema/players";
import { eq } from "drizzle-orm";
import { History } from "lucide-react";
import { GLASS_PANEL } from "~/lib/utils";

export async function loader({ params }: Route.LoaderArgs) {
  const { roundId } = params;

  const round = await db.query.rounds.findFirst({
    where: eq(rounds.id, roundId as any),
  });

  if (!round) {
    throw new Response("Round not found", { status: 404 });
  }

  const results = await db.query.roundResults.findMany({
    where: eq(roundResults.roundId, roundId as any),
  });

  const playerMap = await db.query.players.findMany({
    where: eq(players.sessionId, round.sessionId as any),
  });

  const detailedResults = results.map((r: any) => ({
    ...r,
    playerName: playerMap.find((p: any) => p.id === r.playerId)?.name || "Unknown",
  }));

  return { round, results: detailedResults };
}

export default function RoundDetailPage({ loaderData }: Route.ComponentProps) {
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-5 p-4 sm:p-6">
      {/* Header */}
      <div className="flex items-center gap-2 pt-1">
        <div className="flex size-8 items-center justify-center rounded-full bg-amber-400/15 text-amber-300 ring-1 ring-amber-300/30">
          <History className="size-4" />
        </div>
        <h1 className="text-lg font-black uppercase tracking-wide text-white">
          Ván #{loaderData.round.roundNo}
        </h1>
      </div>

      {/* Kết quả từng người chơi — card kính mờ */}
      <div className="flex flex-col gap-3">
        {loaderData.results.map((result: any) => (
          <div
            key={result.id}
            className={`flex items-center justify-between gap-3 rounded-2xl p-4 ${GLASS_PANEL}`}
          >
            <div className="min-w-0">
              <p className="truncate font-black text-white">
                {result.playerName}
              </p>
              <p className="text-sm text-white/60">Hạng {result.rank}</p>
            </div>
            <p
              className={`text-2xl font-black tabular-nums ${
                result.score >= 0 ? "text-emerald-300" : "text-red-300"
              }`}
            >
              {result.score > 0 ? "+" : ""}
              {result.score}
            </p>
          </div>
        ))}
      </div>
    </main>
  );
}
