/** Tạo mã phòng ngẫu nhiên dạng XXXX-XXXX (loại ký tự dễ nhầm 0/O, 1/I) */
export function generateSessionCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const part = () =>
    Array.from({ length: 4 }, () =>
      chars.charAt(Math.floor(Math.random() * chars.length)),
    ).join("");
  return `${part()}-${part()}`;
}