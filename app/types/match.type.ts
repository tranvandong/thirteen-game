interface RoundMeta {
  currentRoundNo: number;
  accumulated: { khap: number; sanh: number };
  roundId: string;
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
    khapno: number;
    sanhno: number;
    blackPigNo: number;
    redPigNo: number;
  }>;
  /** Snapshot chi tiết (ván mới); null với ván cũ → sửa theo đường legacy. */
  detail: RoundDetailSnapshot | null;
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

/** Ảnh chụp chi tiết 1 ván lúc ghi — lưu ở rounds.detail để sửa ván gần nhất. */
export interface RoundDetailSnapshot {
  /** Thứ tự hạng gốc (playerId theo hạng 1→n) trước reRanking của nhốt 2. */
  ranking: string[];
  khapWinnerId: string | null;
  khapCount: number;
  sanhWinnerId: string | null;
  chatHeoList: ChatHeo[];
  nhot: NhotBai | null;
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
