import { useState, useEffect } from "react";
import type { CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Scanner } from "@yudiel/react-qr-scanner";
import { InstallPWA } from "~/components/install-pwa";
import type { Route } from "./+types/home";
import { Link, useNavigate } from "react-router";
import {
  Plus,
  Users,
  ScanLine,
  X,
  Zap,
  Trophy,
  Hash,
  ArrowRight,
} from "lucide-react";
import { Input } from "~/components/ui/input";
import { createFingerprint } from "~/helpers/fingerprint.helper";

export function meta({}: Route.MetaArgs) {
  return [
    { title: "Thirteen Game - Ghi Điểm Tiến Lên" },
    {
      name: "description",
      content: "Ứng dụng ghi điểm Tiến Lên theo thời gian thực",
    },
  ];
}

// ── Fingerprint helper ────────────────────────────────────────

/**
 * Tạo hoặc lấy fingerprint thiết bị từ localStorage.
 * Dùng làm key nhận diện thiết bị giữa các lần truy cập.
 */
async function getOrCreateFingerprint(): Promise<string> {
  const STORAGE_KEY = "device_fingerprint";
  const existing = localStorage.getItem(STORAGE_KEY);
  if (existing) return existing;

  // Tạo fingerprint đơn giản từ các thông tin môi trường
  const fingerprint = await createFingerprint();

  localStorage.setItem(STORAGE_KEY, fingerprint);
  return fingerprint;
}

// ── Card decorations (CSS-only, thay cho logo ảnh bị thiếu) ──

function PlayingCard({
  rank,
  suit,
  className = "",
  style,
}: {
  rank: string;
  suit: string;
  className?: string;
  style?: CSSProperties;
}) {
  const color = suit === "♥" || suit === "♦" ? "text-red-600" : "text-neutral-900";
  return (
    <div
      className={`flex h-[7.25rem] w-[4.5rem] flex-col justify-between rounded-2xl bg-gradient-to-br from-white to-neutral-200 p-2 shadow-[0_14px_35px_-8px_rgba(0,0,0,0.55)] ring-1 ring-black/15 ${className}`}
      style={style}
    >
      <span className={`text-xs font-black leading-none ${color}`}>{rank}</span>
      <span className={`self-center text-[1.7rem] leading-none ${color}`}>{suit}</span>
      <span className={`rotate-180 self-end text-xs font-black leading-none ${color}`}>
        {rank}
      </span>
    </div>
  );
}

const FAN_CARDS = [
  { rank: "A", suit: "♠", rot: -16, y: 10, delay: "0s" },
  { rank: "K", suit: "♥", rot: -6, y: 2, delay: "0.7s" },
  { rank: "Q", suit: "♦", rot: 6, y: 2, delay: "1.4s" },
  { rank: "J", suit: "♣", rot: 16, y: 10, delay: "2.1s" },
];

function CardFan() {
  return (
    <div aria-hidden className="pointer-events-none relative mx-auto mb-3 h-[7.75rem] w-64">
      {FAN_CARDS.map((card, i) => (
        <div
          key={card.rank}
          className="absolute left-1/2 top-0"
          style={{
            transform: `translateX(calc(-50% + ${(i - 1.5) * 40}px)) translateY(${card.y}px) rotate(${card.rot}deg)`,
            zIndex: i,
          }}
        >
          <PlayingCard
            rank={card.rank}
            suit={card.suit}
            className="animate-card-float"
            style={
              {
                animationDelay: card.delay,
                "--card-rotate": `${card.rot}deg`,
              } as CSSProperties
            }
          />
        </div>
      ))}
    </div>
  );
}

// ── QR Scanner Modal ──────────────────────────────────────────

function QRScannerModal({
  onClose,
  onDetected,
}: {
  onClose: () => void;
  onDetected: (code: string) => void;
}) {
  const [error, setError] = useState<string | null>(null);

  const handleScan = (results: Array<{ rawValue: string }>) => {
    if (!results.length) return;
    const raw = results[0].rawValue;
    // Parse URL dạng /join/ABCD-EFGH hoặc raw code
    const match = raw.match(/\/join\/([A-Z0-9]{4}-[A-Z0-9]{4})/i);
    const code = match ? match[1].toUpperCase() : raw.trim().toUpperCase();
    onDetected(code);
  };

  const modal = (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#052e1b]/95 backdrop-blur-sm">
      <div className="relative flex items-center justify-between px-4 py-4">
        <div className="flex flex-col items-start gap-1">
          <span className="flex items-center gap-2 text-sm font-bold text-white">
            <span className="text-amber-300">♠</span>
            Quét mã QR phòng chơi
            <span className="text-amber-300">♥</span>
          </span>
          <span className="text-[11px] text-white/60">
            Đưa mã QR vào khung hình để vào nhanh
          </span>
        </div>

        <button
          onClick={onClose}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white ring-1 ring-white/15 backdrop-blur transition hover:bg-white/20 active:scale-95"
        >
          <X className="size-5" />
        </button>
      </div>

      <div className="relative flex-1 overflow-hidden">
        {error ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-white/10 ring-1 ring-white/15">
              <ScanLine className="size-8 text-amber-300" />
            </div>
            <p className="max-w-xs text-sm leading-6 text-white/85">{error}</p>
            <button
              onClick={onClose}
              className="rounded-full bg-amber-300 px-6 py-2.5 text-sm font-bold text-emerald-950 shadow-lg transition hover:bg-amber-200 active:scale-95"
            >
              Đóng
            </button>
          </div>
        ) : (
          <div className="absolute inset-4 overflow-hidden rounded-[2rem] border border-white/10 bg-black/40 shadow-2xl shadow-black/60">
            <Scanner
              onScan={handleScan}
              onError={(err) => {
                const msg = err instanceof Error ? err.message : String(err);
                if (msg.toLowerCase().includes("permission")) {
                  setError("Vui lòng cấp quyền camera để quét mã QR.");
                } else {
                  setError("Không thể mở camera. Hãy nhập mã phòng thủ công.");
                }
              }}
              constraints={{ facingMode: "environment" }}
              components={{
                tracker: undefined,
              }}
              styles={{
                container: {
                  width: "100%",
                  height: "100%",
                  position: "relative",
                },
                video: {
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                },
              }}
            />

            <div className="pointer-events-none absolute inset-0">
              <div className="absolute left-1/2 top-1/2 h-[240px] w-[240px] -translate-x-1/2 -translate-y-1/2 rounded-[2rem] border-2 border-white/70 shadow-[0_0_0_9999px_rgba(0,0,0,0.42)]" />
              <div className="absolute left-1/2 top-1/2 h-8 w-8 -translate-x-1/2 -translate-y-1/2 rounded-tl-3xl border-l-4 border-t-4 border-amber-300" />
              <div className="absolute left-1/2 top-1/2 h-8 w-8 translate-x-1/2 -translate-y-1/2 rounded-tr-3xl border-r-4 border-t-4 border-amber-300" />
              <div className="absolute left-1/2 top-1/2 h-8 w-8 -translate-x-1/2 translate-y-1/2 rounded-bl-3xl border-b-4 border-l-4 border-amber-300" />
              <div className="absolute left-1/2 top-1/2 h-8 w-8 translate-x-1/2 translate-y-1/2 rounded-br-3xl border-b-4 border-r-4 border-amber-300" />
            </div>
          </div>
        )}
      </div>

      <div className="border-t border-white/10 bg-black/40 px-6 py-5 text-center backdrop-blur">
        <p className="text-xs leading-5 text-white/60">
          Mã QR phòng chơi có dạng{" "}
          <strong className="font-mono text-amber-300">/join/XXXX-XXXX</strong>
        </p>
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}

// ── Home Page ─────────────────────────────────────────────────

export default function Home() {
  const navigate = useNavigate();
  const [roomCode, setRoomCode] = useState("");
  const [showScanner, setShowScanner] = useState(false);
  const [codeError, setCodeError] = useState("");
  // "checking" trong khi tra fingerprint, "idle" khi xong
  const [resumeState, setResumeState] = useState<"checking" | "idle">(
    "checking",
  );

  // ── Kiểm tra phiên đang diễn ra khi vào Home ────────────────
  useEffect(() => {
    let cancelled = false;

    async function checkActiveSession() {
      try {
        const fingerprint = await getOrCreateFingerprint();

        // Gọi API tìm session active theo fingerprint thiết bị
        const res = await fetch(
          `/api/sessions/active-by-device?fingerprint=${encodeURIComponent(fingerprint)}`,
        );

        if (!res.ok) {
          // 404 = không tìm thấy → bình thường, hiện home
          setResumeState("idle");
          return;
        }

        const data = (await res.json()) as { sessionCode: string };

        if (!cancelled && data.sessionCode) {
          // Có phiên đang diễn ra → redirect thẳng vào
          navigate(`/session/${data.sessionCode}`, { replace: true });
          return;
        }
      } catch {
        // Lỗi mạng / API chưa sẵn sàng → cứ hiện home bình thường
      }

      if (!cancelled) setResumeState("idle");
    }

    checkActiveSession();
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  const handleJoin = () => {
    const code = roomCode.trim().toUpperCase();
    if (!code) {
      setCodeError("Vui lòng nhập mã phòng");
      return;
    }
    if (!/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) {
      setCodeError("Mã phòng không hợp lệ (dạng XXXX-XXXX)");
      return;
    }
    navigate(`/join/${code}`);
  };

  const handleQRDetected = (code: string) => {
    setShowScanner(false);
    navigate(`/join/${code}`);
  };

  // Trong khi đang kiểm tra → hiện màn splash mờ để tránh flash UI
  if (resumeState === "checking") {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#052e1b]">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-white/15 border-t-amber-300" />
      </div>
    );
  }

  return (
    <div className="relative min-h-dvh overflow-hidden px-4 py-8 sm:px-6">
      {/* ── Nền nhung bàn xanh Tiến Lên ── */}
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute inset-0 bg-[radial-gradient(130%_100%_at_50%_0%,#166534_0%,#14532d_45%,#052e1b_100%)]" />
        <div className="absolute left-1/2 top-[38%] h-80 w-80 -translate-x-1/2 rounded-full bg-amber-400/10 blur-3xl" />
        <div className="absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-black/50 to-transparent" />
        <span className="absolute left-[4%] top-[16%] text-[7rem] font-black leading-none text-white/[0.05]">
          ♠
        </span>
        <span className="absolute right-[6%] top-[10%] rotate-12 text-[5rem] font-black leading-none text-white/[0.05]">
          ♥
        </span>
        <span className="absolute bottom-[16%] left-[8%] -rotate-12 text-[6rem] font-black leading-none text-white/[0.05]">
          ♦
        </span>
        <span className="absolute bottom-[22%] right-[4%] rotate-6 text-[8rem] font-black leading-none text-white/[0.05]">
          ♣
        </span>
      </div>

      <main className="relative mx-auto flex min-h-[calc(100dvh-4rem)] max-w-md flex-col justify-center gap-7">
        {/* ── Hero ── */}
        <section className="text-center">
          <CardFan />

          {/* Logo thẻ bài 13 */}
          <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-3xl bg-gradient-to-br from-white to-neutral-200 shadow-[0_18px_40px_-10px_rgba(0,0,0,0.6)] ring-1 ring-black/15">
            <div className="flex flex-col items-center leading-none">
              <span className="text-3xl font-black tracking-tighter text-neutral-900">
                13
              </span>
              <span className="mt-1 text-xs font-black">
                <span className="text-red-600">♥</span>
                <span className="text-neutral-900">♠</span>
              </span>
            </div>
          </div>

          <div className="mb-3 flex justify-center">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/30 bg-amber-400/10 px-3.5 py-1.5 text-[11px] font-bold uppercase tracking-[0.22em] text-amber-300">
              <span>♠</span>
              Score tracker
              <span>♥</span>
            </span>
          </div>

          <h1 className="text-5xl font-black uppercase leading-[1.02] tracking-tight text-white drop-shadow-[0_4px_12px_rgba(0,0,0,0.55)] sm:text-6xl">
            Tiến Lên
            <span className="mt-1 block text-2xl tracking-[0.3em] text-amber-300 sm:text-3xl">
              Thirteen
            </span>
          </h1>

          <p className="mx-auto mt-4 max-w-xs text-sm font-medium leading-6 text-emerald-50/85 sm:text-base">
            Tạo phòng, mời bạn bè, ghi điểm và theo dõi bảng xếp hạng ngay trên
            điện thoại.
          </p>
        </section>

        {/* ── Hành động chính ── */}
        <section className="grid gap-3.5">
          {/* Tạo phòng */}
          <Link
            to="/session/create"
            className="group flex items-center gap-4 rounded-3xl border-2 border-emerald-300/40 bg-gradient-to-b from-emerald-500 to-emerald-700 px-5 py-4 shadow-[0_18px_45px_-12px_rgba(16,185,129,0.65)] ring-1 ring-inset ring-white/25 transition hover:from-emerald-400 hover:to-emerald-600 active:scale-[0.98]"
          >
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-black/20 ring-1 ring-white/25">
              <Plus className="size-6 text-white" />
            </div>
            <div className="min-w-0 flex-1 text-left">
              <p className="text-lg font-black uppercase tracking-wide text-white">
                Tạo phòng mới
              </p>
              <p className="mt-0.5 text-xs font-medium text-emerald-100/90">
                Thiết lập người chơi và luật điểm
              </p>
            </div>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-black/20 text-white ring-1 ring-white/25 transition group-hover:translate-x-1">
              <ArrowRight className="size-4" />
            </span>
          </Link>

          {/* Quét QR */}
          <button
            onClick={() => setShowScanner(true)}
            className="group flex items-center gap-4 rounded-3xl border-2 border-amber-200/60 bg-gradient-to-b from-amber-300 to-amber-500 px-5 py-4 text-amber-950 shadow-[0_18px_45px_-12px_rgba(245,158,11,0.6)] ring-1 ring-inset ring-white/50 transition hover:from-amber-200 hover:to-amber-400 active:scale-[0.98]"
          >
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-amber-950/15 ring-1 ring-amber-900/25">
              <ScanLine className="size-6 text-amber-950" />
            </div>
            <div className="min-w-0 flex-1 text-left">
              <p className="text-lg font-black uppercase tracking-wide">
                Quét mã vào phòng
              </p>
              <p className="mt-0.5 text-xs font-semibold text-amber-950/70">
                Mở camera và quét mã của chủ phòng
              </p>
            </div>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-950/15 ring-1 ring-amber-900/25 transition group-hover:translate-x-1">
              <ArrowRight className="size-4" />
            </span>
          </button>

          {/* Nhập mã thủ công */}
          <div className="rounded-3xl border border-white/15 bg-black/30 p-4 shadow-2xl shadow-black/30 ring-1 ring-inset ring-white/10 backdrop-blur-md">
            <p className="mb-2.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.18em] text-white/70">
              <Hash className="size-3.5 text-amber-300" />
              Hoặc nhập mã phòng
            </p>

            <div className="flex gap-2">
              <div className="min-w-0 flex-1">
                <Input
                  value={roomCode}
                  onChange={(e) => {
                    setRoomCode(e.target.value.toUpperCase());
                    setCodeError("");
                  }}
                  onKeyDown={(e) => e.key === "Enter" && handleJoin()}
                  placeholder="XXXX-XXXX"
                  className="h-12 rounded-2xl border-white/20 bg-white/10 text-center font-mono text-lg font-black tracking-[0.22em] text-white focus-visible:border-amber-300/60 focus-visible:ring-amber-300/30 placeholder:tracking-normal placeholder:text-white/35 aria-invalid:border-red-400 aria-invalid:ring-red-400/30"
                  maxLength={9}
                />
                {codeError && (
                  <p className="mt-1.5 text-left text-xs font-semibold text-red-300">
                    {codeError}
                  </p>
                )}
              </div>

              <button
                onClick={handleJoin}
                className="flex h-12 shrink-0 items-center justify-center gap-1.5 rounded-2xl bg-white px-5 text-sm font-black uppercase tracking-wide text-emerald-900 shadow-lg shadow-black/25 transition hover:bg-emerald-50 active:scale-95"
              >
                <Users className="size-4" />
                Vào phòng
              </button>
            </div>
          </div>
        </section>

        {/* ── Điểm nổi bật ── */}
        <section className="grid grid-cols-3 gap-2.5">
          <div className="rounded-2xl border border-white/10 bg-white/[0.07] px-2 py-3 text-center ring-1 ring-inset ring-white/5 backdrop-blur">
            <div className="mx-auto mb-1.5 flex h-8 w-8 items-center justify-center rounded-full bg-amber-400/15">
              <Users className="size-4 text-amber-300" />
            </div>
            <p className="text-[11px] font-bold text-white/90">Đa thiết bị</p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.07] px-2 py-3 text-center ring-1 ring-inset ring-white/5 backdrop-blur">
            <div className="mx-auto mb-1.5 flex h-8 w-8 items-center justify-center rounded-full bg-amber-400/15">
              <Zap className="size-4 text-amber-300" />
            </div>
            <p className="text-[11px] font-bold text-white/90">Realtime</p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.07] px-2 py-3 text-center ring-1 ring-inset ring-white/5 backdrop-blur">
            <div className="mx-auto mb-1.5 flex h-8 w-8 items-center justify-center rounded-full bg-amber-400/15">
              <Trophy className="size-4 text-amber-300" />
            </div>
            <p className="text-[11px] font-bold text-white/90">Bảng điểm</p>
          </div>
        </section>

        <InstallPWA />
      </main>

      {showScanner && (
        <QRScannerModal
          onClose={() => setShowScanner(false)}
          onDetected={handleQRDetected}
        />
      )}
    </div>
  );
}
