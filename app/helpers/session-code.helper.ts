/**
 * Mã phòng ngẫu nhiên dạng XXXX-XXXX (loại ký tự dễ nhầm O/0, I/1).
 * Dùng chung giữa luồng tạo phòng mới và luồng "chơi lại" (rematch).
 */
export function generateSessionCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const part = () =>
    Array.from({ length: 4 }, () =>
      chars.charAt(Math.floor(Math.random() * chars.length)),
    ).join("");
  return `${part()}-${part()}`;
}