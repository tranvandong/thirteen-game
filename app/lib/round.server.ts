import { and, desc, eq, sql } from "drizzle-orm";

import { db } from "~/db/client.server";
import { gameConfigs } from "~/db/schema/game-configs";
import { rounds } from "~/db/schema/rounds";
import { roundResults } from "~/db/schema/round-results";
import { sessionTotals } from "~/db/schema/session-totals";
import { sessions } from "~/db/schema/sessions";
import type { RoundDetailSnapshot } from "~/types/match.type";

export interface KhapSanhLimits {
  khapLimit: number;
  sanhLimit: number;
}

export interface LastRoundKhapSanh {
  accumulatedKhap: number;
  accumulatedSanh: number;
  hadKhap: boolean;
  hadSanh: boolean;
}

/** Tính khạp/sảnh tích lũy cho ván tiếp theo từ ván gần nhất. */
export function nextKhapSanhAccumulated(
  lastRound: LastRoundKhapSanh | null | undefined,
  limits: KhapSanhLimits,
) {
  if (!lastRound) {
    return { khap: 1, sanh: 1 };
  }

  return {
    khap: lastRound.hadKhap
      ? 1
      : Math.min(lastRound.accumulatedKhap + 1, limits.khapLimit),
    sanh: lastRound.hadSanh
      ? 1
      : Math.min(lastRound.accumulatedSanh + 1, limits.sanhLimit),
  };
}

export interface RoundResultInput {
  playerId: string;
  rank: number;
  score: number;
  khapno: number;
  sanhno: number;
  blackPigNo: number;
  redPigNo: number;
  nhotterId: string;
}

export interface SaveRoundResult {
  roundId: string;
  roundNo: number;
  totals: Array<{ playerId: string; totalScore: number }>;
  round: {
    id: string;
    roundNo: number;
    sessionId: string;
    createdBy: string;
    createdAt: Date;
    accumulatedKhap: number;
    accumulatedSanh: number;
    hadKhap: boolean;
    hadSanh: boolean;
    results: Array<{
      playerId: string;
      rank: number;
      score: number;
      khapNo: number;
      sanhNo: number;
      blackPigNo: number;
      redPigNo: number;
    }>;
  };
}

async function getKhapSanhLimits(sessionDbId: string) {
  const [config] = await db
    .select({
      khapLimit: gameConfigs.khapLimit,
      sanhLimit: gameConfigs.sanhLimit,
    })
    .from(gameConfigs)
    .where(eq(gameConfigs.sessionId, sessionDbId))
    .limit(1);

  return {
    khapLimit: config?.khapLimit ?? 5,
    sanhLimit: config?.sanhLimit ?? 3,
  };
}

export async function getRoundMeta(sessionDbId: string) {
  const limits = await getKhapSanhLimits(sessionDbId);

  const [lastRound] = await db
    .select({
      roundNo: rounds.roundNo,
      accumulatedKhap: rounds.accumulatedKhap,
      accumulatedSanh: rounds.accumulatedSanh,
      hadKhap: rounds.hadKhap,
      hadSanh: rounds.hadSanh,
      id: rounds.id,
    })
    .from(rounds)
    .where(eq(rounds.sessionId, sessionDbId))
    .orderBy(desc(rounds.roundNo))
    .limit(1);

  const accumulated = nextKhapSanhAccumulated(lastRound, limits);
  return {
    currentRoundNo: (lastRound?.roundNo ?? 0) + 1,
    accumulated,
    roundId: lastRound?.id,
  };
}

export async function saveRound(
  sessionCode: string,
  createdBy: string,
  results: RoundResultInput[],
  detail?: RoundDetailSnapshot | null,
): Promise<SaveRoundResult> {
  const [session] = await db
    .select()
    .from(sessions)
    .where(eq(sessions.code, sessionCode))
    .limit(1);

  if (!session) {
    throw new Response("Session not found", { status: 404 });
  }

  if (results.length === 0) {
    throw new Response("Round results required", { status: 400 });
  }

  const hadKhap = results.some((r) => r.khapno > 0);
  const hadSanh = results.some((r) => r.sanhno > 0);
  const hadNhot = results.some((r) => r.nhotterId !== "");

  const saved = await db.transaction(async (tx) => {
    const [config] = await tx
      .select({
        khapLimit: gameConfigs.khapLimit,
        sanhLimit: gameConfigs.sanhLimit,
      })
      .from(gameConfigs)
      .where(eq(gameConfigs.sessionId, session.id))
      .limit(1);

    const limits = {
      khapLimit: config?.khapLimit ?? 5,
      sanhLimit: config?.sanhLimit ?? 3,
    };

    const [lastRound] = await tx
      .select({
        accumulatedKhap: rounds.accumulatedKhap,
        accumulatedSanh: rounds.accumulatedSanh,
        hadKhap: rounds.hadKhap,
        hadSanh: rounds.hadSanh,
      })
      .from(rounds)
      .where(eq(rounds.sessionId, session.id))
      .orderBy(desc(rounds.roundNo))
      .limit(1);

    const accumulated = nextKhapSanhAccumulated(lastRound, limits);

    const [{ nextRoundNo }] = await tx
      .select({
        nextRoundNo: sql<number>`coalesce(max(${rounds.roundNo}), 0) + 1`,
      })
      .from(rounds)
      .where(eq(rounds.sessionId, session.id));

    const roundValues = {
      sessionId: session.id,
      roundNo: nextRoundNo,
      createdBy,
      accumulatedKhap: accumulated.khap,
      accumulatedSanh: accumulated.sanh,
      hadKhap,
      hadSanh,
      hadNhot,
    };

    let round: typeof rounds.$inferSelect;
    try {
      // DB đã push cột detail → lưu snapshot để sửa ván sau này
      [round] = await tx
        .insert(rounds)
        .values({ ...roundValues, detail: detail ?? null })
        .returning();
    } catch {
      // DB chưa push cột detail (schema cũ) → lưu như trước, không gãy tính năng
      [round] = await tx.insert(rounds).values(roundValues).returning();
    }

    await tx.insert(roundResults).values(
      results.map((r) => ({
        roundId: round.id,
        playerId: r.playerId,
        rank: r.rank,
        score: r.score,
        khapno: r.khapno,
        sanhno: r.sanhno,
        blackPigNo: r.blackPigNo,
        redPigNo: r.redPigNo,
      })),
    );

    const totals: Array<{ playerId: string; totalScore: number }> = [];

    for (const r of results) {
      const [existing] = await tx
        .select()
        .from(sessionTotals)
        .where(
          and(
            eq(sessionTotals.sessionId, session.id),
            eq(sessionTotals.playerId, r.playerId),
          ),
        )
        .limit(1);

      const newTotal = (existing?.totalScore ?? 0) + r.score;

      if (existing) {
        await tx
          .update(sessionTotals)
          .set({ totalScore: newTotal, updatedAt: new Date() })
          .where(eq(sessionTotals.id, existing.id));
      } else {
        await tx.insert(sessionTotals).values({
          sessionId: session.id,
          playerId: r.playerId,
          totalScore: newTotal,
        });
      }

      totals.push({ playerId: r.playerId, totalScore: newTotal });
    }

    return {
      roundId: round.id,
      roundNo: round.roundNo,
      round: {
        ...round,
        results: results.map((r) => ({
          playerId: r.playerId,
          rank: r.rank,
          score: r.score,
          khapNo: r.khapno,
          sanhNo: r.sanhno,
          blackPigNo: r.blackPigNo,
          redPigNo: r.redPigNo,
        })),
      },
      totals,
    };
  });

  return saved;
}

/**
 * Sửa ván gần nhất: cập nhật round_results + cờ had* + snapshot, và điều
 * chỉnh sessionTotals theo delta (mới − cũ) trong cùng 1 transaction.
 * Từ chối nếu ván không còn là ván gần nhất của session.
 */
export async function updateLastRound(
  sessionCode: string,
  roundId: string,
  results: RoundResultInput[],
  detail: RoundDetailSnapshot | null,
): Promise<{
  roundNo: number;
  totals: Array<{ playerId: string; totalScore: number }>;
}> {
  const [session] = await db
    .select()
    .from(sessions)
    .where(eq(sessions.code, sessionCode))
    .limit(1);

  if (!session) {
    throw new Response("Session not found", { status: 404 });
  }

  if (results.length === 0) {
    throw new Response("Round results required", { status: 400 });
  }

  const hadKhap = results.some((r) => r.khapno > 0);
  const hadSanh = results.some((r) => r.sanhno > 0);
  const hadNhot = results.some((r) => r.nhotterId !== "");

  return db.transaction(async (tx) => {
    const [round] = await tx
      .select()
      .from(rounds)
      .where(and(eq(rounds.id, roundId), eq(rounds.sessionId, session.id)))
      .limit(1);

    if (!round) {
      throw new Response("Round not found in this session", { status: 404 });
    }

    // Chỉ cho sửa ván gần nhất (tránh lệch chuỗi điểm của các ván sau)
    const [latest] = await tx
      .select({ roundNo: rounds.roundNo })
      .from(rounds)
      .where(eq(rounds.sessionId, session.id))
      .orderBy(desc(rounds.roundNo))
      .limit(1);

    if (!latest || latest.roundNo !== round.roundNo) {
      throw new Response("Chỉ sửa được ván gần nhất", { status: 400 });
    }

    const oldResults = await tx
      .select()
      .from(roundResults)
      .where(eq(roundResults.roundId, roundId));

    for (const r of results) {
      await tx
        .update(roundResults)
        .set({
          rank: r.rank,
          score: r.score,
          khapno: r.khapno,
          sanhno: r.sanhno,
          blackPigNo: r.blackPigNo,
          redPigNo: r.redPigNo,
        })
        .where(
          and(
            eq(roundResults.roundId, roundId),
            eq(roundResults.playerId, r.playerId),
          ),
        );
    }

    try {
      await tx
        .update(rounds)
        .set({ hadKhap, hadSanh, hadNhot, detail })
        .where(eq(rounds.id, roundId));
    } catch {
      // DB chưa có cột detail → vẫn cập nhật được cờ had*
      await tx
        .update(rounds)
        .set({ hadKhap, hadSanh, hadNhot })
        .where(eq(rounds.id, roundId));
    }

    const totals: Array<{ playerId: string; totalScore: number }> = [];

    for (const r of results) {
      const old = oldResults.find((x) => x.playerId === r.playerId);
      const delta = r.score - (old?.score ?? 0);

      const [existing] = await tx
        .select()
        .from(sessionTotals)
        .where(
          and(
            eq(sessionTotals.sessionId, session.id),
            eq(sessionTotals.playerId, r.playerId),
          ),
        )
        .limit(1);

      const newTotal = (existing?.totalScore ?? 0) + delta;

      if (existing) {
        await tx
          .update(sessionTotals)
          .set({ totalScore: newTotal, updatedAt: new Date() })
          .where(eq(sessionTotals.id, existing.id));
      } else {
        await tx.insert(sessionTotals).values({
          sessionId: session.id,
          playerId: r.playerId,
          totalScore: delta,
        });
        totals.push({ playerId: r.playerId, totalScore: delta });
        continue;
      }

      totals.push({ playerId: r.playerId, totalScore: newTotal });
    }

    return { roundNo: round.roundNo, totals };
  });
}

export async function deleteRound(
  sessionCode: string,
  roundId: string,
): Promise<void> {
  const [session] = await db
    .select()
    .from(sessions)
    .where(eq(sessions.code, sessionCode))
    .limit(1);

  if (!session) {
    throw new Response("Session not found", { status: 404 });
  }

  await db.transaction(async (tx) => {
    // Kiểm tra ván thuộc session hiện tại
    const [round] = await tx
      .select()
      .from(rounds)
      .where(and(eq(rounds.id, roundId), eq(rounds.sessionId, session.id)))
      .limit(1);

    if (!round) {
      throw new Response("Round not found in this session", { status: 404 });
    }

    // Lấy kết quả của ván để hoàn trả điểm
    const results = await tx
      .select()
      .from(roundResults)
      .where(eq(roundResults.roundId, roundId));

    // Hoàn trả điểm cho từng người chơi
    for (const r of results) {
      const [existing] = await tx
        .select()
        .from(sessionTotals)
        .where(
          and(
            eq(sessionTotals.sessionId, session.id),
            eq(sessionTotals.playerId, r.playerId),
          ),
        )
        .limit(1);

      if (existing) {
        await tx
          .update(sessionTotals)
          .set({
            totalScore: existing.totalScore - r.score,
            updatedAt: new Date(),
          })
          .where(eq(sessionTotals.id, existing.id));
      }
    }

    // Xóa theo thứ tự: roundResults trước, sau đó rounds (tránh FK violation)
    await tx.delete(roundResults).where(eq(roundResults.roundId, roundId));
    await tx.delete(rounds).where(eq(rounds.id, roundId));
  });
}
