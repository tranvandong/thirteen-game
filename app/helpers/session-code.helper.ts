import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { sessions } from "~/db/schema/sessions";

/**
 * Kiểu transaction/client của Drizzle (node-postgres) — dùng cho các helper
 * chạy bên trong `db.transaction` ở route actions.
 */
export type DbTransaction = Parameters<
  Parameters<NodePgDatabase<Record<string, never>>["transaction"]>[0]
>[0];

/** Tạo mã phòng ngẫu nhiên dạng XXXX-XXXX (loại ký tự dễ nhầm 0/O, 1/I) */
export function generateSessionCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const part = () =>
    Array.from({ length: 4 }, () =>
      chars.charAt(Math.floor(Math.random() * chars.length)),
    ).join("");
  return `${part()}-${part()}`;
}

/**
 * Insert session mới với mã phòng duy nhất (regenerate nếu cực kỳ hiếm khi
 * trùng). Phải chạy bên trong transaction để tránh race giữa 2 request.
 */
export async function insertSessionWithUniqueCode(tx: DbTransaction) {
  let sessionCode = generateSessionCode();
  // Đảm bảo code chưa tồn tại (cực kỳ hiếm xảy ra)
  const existing = await tx
    .select({ id: sessions.id })
    .from(sessions)
    .where(eq(sessions.code, sessionCode))
    .limit(1);
  if (existing.length > 0) {
    sessionCode = generateSessionCode();
  }

  const [session] = await tx
    .insert(sessions)
    .values({
      code: sessionCode,
      status: "active",
    })
    .returning();

  return session;
}