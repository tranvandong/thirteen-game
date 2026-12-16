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
  /** Ván gần nhất đầy đủ — phục vụ dialog sửa ván. */
  lastRound?: LastRoundInfo | null;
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

/** Snapshot chi tiết một ván, lưu ở rounds.detail để sửa ván gần nhất. */
export interface RoundDetailSnapshot {
  ranking: string[];
  khapWinnerId: string | null;
  khapCount: number;
  sanhWinnerId: string | null;
  chatHeoList: ChatHeo[];
  nhot: NhotBai | null;
}

export interface LastRoundInfo {
  roundId: string;
  roundNo: number;
  accumulatedKhap: number;
  accumulatedSanh: number;
  hadNhot: boolean;
  /** null = ván cũ chưa có snapshot chi tiết (chế độ legacy) */
  detail: RoundDetailSnapshot | null;
  results: Array<{
    playerId: string;
    rank: number;
    score: number;
    khapNo: number;
    sanhNo: number;
    blackPigNo: number;
    redPigNo: number;
  }>;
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
