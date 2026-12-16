interface RoundMeta {
  currentRoundNo: number;
  accumulated: { khap: number; sanh: number };
  roundId: string;
}
export interface MatchLoaderData {
  roundMeta: RoundMeta;
  playerTotals: Array<{
    playerId: string;
    playerName: string;
    orderNo: number;
    totalScore: number | null;
  }>;
  /** Điểm từng người ở ván gần nhất (để hiện badge biến động + hiệu ứng). */
  lastRoundScores?: Array<{ playerId: string; score: number }>;
  /** Toàn bộ dữ liệu ván gần nhất — nguồn cho dialog sửa ván. */
  lastRound?: LastRoundData | null;
  textToSpeed?: any
}

/**
 * Snapshot chi tiết 1 ván, lưu trong cột `rounds.detail` (jsonb).
 * Đủ dữ liệu để mở dialog sửa ván và tính lại điểm bằng
 * computedScoresHelper. Ván cũ (detail = null) dùng chế độ legacy.
 */
export interface RoundDetailSnapshot {
  /** Thứ tự hạng gốc 1→cuối (trước reRanking). */
  ranking: string[];
  khapWinnerId: string | null;
  khapCount: number;
  sanhWinnerId: string | null;
  chatHeoList: ChatHeo[];
  nhot: NhotBai | null;
}

/** Ván gần nhất trả từ loader cho dialog sửa. */
export interface LastRoundData {
  id: string;
  roundNo: number;
  accumulatedKhap: number;
  accumulatedSanh: number;
  hadKhap: boolean;
  hadSanh: boolean;
  hadNhot: boolean;
  detail: RoundDetailSnapshot | null;
  results: Array<{
    playerId: string;
    rank: number;
    score: number;
    khapno: number;
    sanhno: number;
    blackPigNo: number;
    redPigNo: number;
  }>;
}

// ── Types ────────────────────────────────────────────────────
export type HeoType = "do" | "den";
export interface ChatHeo {
  id: string;
  chatterId: string;
  chatterName: string;
  victimId: string;
  victimName: string;
  heo: { do: number; den: number };
}
export interface VictimHeo {
  victimId: string;
  heo: { do: number; den: number };
}
export interface NhotBai {
  id: string;
  nhotterId: string;
  victims: VictimHeo[];
  dennerId?: string;
  denForIds: string[];
}

export type GameConfigs = {
  rankPoints: number[];
  khapPoints: number;
  sanhPoints: number;
  maxKhapAccumulate: number;
  maxSanhAccumulate: number;
  heoDoPoints: number;
  heodenPoints: number;
  nhotBystanderPenalty: number;
};
