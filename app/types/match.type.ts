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
  /** Toàn bộ dữ liệu ván gần nhất để mở dialog sửa ván. */
  lastRound?: LastRoundData | null;
  textToSpeed?: any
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

/** Snapshot chi tiết một ván — lưu vào rounds.detail để sửa lại ván gần nhất. */
export interface RoundDetailSnapshot {
  ranking: string[];
  khapWinnerId: string | null;
  khapCount: number;
  sanhWinnerId: string | null;
  chatHeoList: ChatHeo[];
  nhot: NhotBai | null;
  /** Điểm heo/nhốt đóng băng theo người (chỉ ván legacy khi sửa lần đầu). */
  legacyPigOffset?: Record<string, number>;
}

export interface LastRoundData {
  id: string;
  roundNo: number;
  accumulatedKhap: number;
  accumulatedSanh: number;
  hadKhap: boolean;
  hadSanh: boolean;
  hadNhot: boolean;
  results: Array<{
    playerId: string;
    rank: number;
    score: number;
    khapNo: number;
    sanhNo: number;
    blackPigNo: number;
    redPigNo: number;
  }>;
  detail: RoundDetailSnapshot | null;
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
