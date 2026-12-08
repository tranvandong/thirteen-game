import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Nền kính mờ (glassmorphism) đồng bộ với trang ván đấu —
 * dùng chung cho card/table trên nền nhung xanh felt.
 */
export const GLASS_PANEL =
  "border border-white/15 bg-black/30 shadow-xl shadow-black/30 ring-1 ring-inset ring-white/10 backdrop-blur-md dark:bg-black/50"
