import {
  redirect,
  useNavigate,
  useParams,
} from "react-router";
import type { Route } from "./+types/join";
import { db } from "~/db/client.server";
import { sessions } from "~/db/schema/sessions";
import { eq } from "drizzle-orm";
import {
  CheckCircle2,
  Club,
  Diamond,
  Heart,
  Spade,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createFingerprint } from "~/helpers/fingerprint.helper";
import {
  joinSessionDirect,
  onJoinDirectSuccess,
  offJoinDirectSuccess,
  getSocket,
} from "~/lib/socket.client";
import { CardFan } from "~/components/playing-cards";

const FINGERPRINT_KEY = "device_fingerprint";
const DEFAULT_TIMEOUT_MS = 8000;

// Thông điệp loading xoay vòng theo phong cách game bài
const LOADING_MESSAGES = [
  "Đang xào bài…",
  "Đang chia bài…",
  "Đang rút thẻ…",
  "Sắp vào bàn chơi…",
];

const SUIT_ICONS = [
  { Icon: Spade, className: "text-white" },
  { Icon: Heart, className: "text-red-400" },
  { Icon: Diamond, className: "text-red-400" },
  { Icon: Club, className: "text-white" },
];

// ── Timeout helper ────────────────────────────────────────────
function withTimeout<T>(
  promise: Promise<T>,
  ms = DEFAULT_TIMEOUT_MS,
): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error("timeout")), ms),
    ),
  ]);
}

async function getOrCreateFingerprint(): Promise<string> {
  const existing = localStorage.getItem(FINGERPRINT_KEY);
  if (existing) return existing;

  const fingerprint = await withTimeout(createFingerprint());
  localStorage.setItem(FINGERPRINT_KEY, fingerprint);
  return fingerprint;
}

function detectPlatform(): "ios" | "android" | "web" {
  const ua = navigator.userAgent.toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) return "ios";
  if (/android/.test(ua)) return "android";
  return "web";
}

// ── Server Loader ─────────────────────────────────────────────
export async function loader({ params }: Route.LoaderArgs) {
  const { sessionId: sessionCode } = params;

  const [session] = await db
    .select({ id: sessions.id, status: sessions.status })
    .from(sessions)
    .where(eq(sessions.code, sessionCode))
    .limit(1);

  if (!session) throw redirect("/");
  if (session.status === "finished") throw redirect("/");
  return { sessionId: session.id };
}

// ── Client Loader ─────────────────────────────────────────────
// Nếu thiết bị (fingerprint) đã active sẵn trong session này -> vào thẳng,
// khỏi bắt gửi request.
export async function clientLoader({
  params,
  serverLoader,
}: Route.ClientLoaderArgs) {
  const data = await serverLoader();
  const sessionCode = params.sessionId!;

  let fingerprint: string | null = null;
  try {
    fingerprint = await getOrCreateFingerprint();
  } catch {
    return { ...data, fingerprint: null };
  }

  if (fingerprint) {
    const response = await fetch(`/api/sessions/${sessionCode}/devices/reconnect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fingerprint }),
    });

    if (response.ok) {
      throw redirect(`/session/${sessionCode}`);
    }
  }

  return { ...data, fingerprint };
}

clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-[var(--felt-to)]">
      <div className="flex flex-col items-center gap-4">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-white/15 border-t-amber-300" />
        <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-amber-300/80">
          ♠ Thirteen ♥
        </p>
      </div>
    </div>
  );
}

// ── Component ─────────────────────────────────────────────────

type JoinStatus = "idle" | "joining" | "success" | "error";

export default function JoinPage({ loaderData }: Route.ComponentProps) {
  const { sessionId: sessionDbId } = loaderData;
  const { sessionId: sessionCode } = useParams();
  const navigate = useNavigate();

  // Tên mặc định dùng khi bỏ qua bước nhập tên (link / mã phòng / quét QR)
  const ANONYMOUS_DISPLAY_NAME = "Người ẩn danh";

  const [status, setStatus] = useState<JoinStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [loadingMsgIndex, setLoadingMsgIndex] = useState(0);

  const codeRef = useRef(sessionCode ?? "");
  const statusRef = useRef<JoinStatus>("idle");
  statusRef.current = status;

  // Xoay vòng thông điệp loading khi đang tham gia
  useEffect(() => {
    if (status !== "joining") return;
    const timer = setInterval(
      () => setLoadingMsgIndex((i) => (i + 1) % LOADING_MESSAGES.length),
      1400,
    );
    return () => clearInterval(timer);
  }, [status]);

  // Lắng nghe phản hồi realtime từ server (tham gia thành công)
  useEffect(() => {
    codeRef.current = sessionCode ?? "";

    const onSuccess = ({ sessionCode: code }: { sessionCode: string }) => {
      setStatus("success");
      navigate(`/session/${code}`, { replace: true });
    };

    onJoinDirectSuccess(onSuccess);

    return () => {
      offJoinDirectSuccess(onSuccess);
    };
  }, [sessionCode, sessionDbId, navigate]);

  // ── Tự động tham gia phòng với tên mặc định (không cần nhập tên) ──
  const joinAnonymously = useCallback(async () => {
    try {
      const fp = await getOrCreateFingerprint();
      if (!fp) {
        setStatus("error");
        setError("Không thể tạo nhận diện thiết bị. Vui lòng thử lại.");
        return;
      }

      setStatus("joining");
      setError(null);

      const emit = () =>
        joinSessionDirect(
          codeRef.current,
          ANONYMOUS_DISPLAY_NAME,
          fp,
          detectPlatform(),
        );

      const socket = getSocket();
      if (socket.connected) {
        emit();
      } else {
        // Chờ kết nối rồi gửi; nếu lỗi hoặc quá 6s thì báo lỗi
        const failTimer = setTimeout(() => {
          if (statusRef.current === "joining") {
            setStatus("error");
            setError(
              "Không thể kết nối tới máy chủ realtime. Thử lại.",
            );
          }
        }, 6000);
        socket.once("connect", () => {
          clearTimeout(failTimer);
          emit();
        });
        socket.once("connect_error", () => {
          clearTimeout(failTimer);
          setStatus("error");
          setError("Lỗi kết nối realtime. Thử lại.");
        });
      }
    } catch {
      setStatus("error");
      setError("Không thể tạo nhận diện thiết bị. Vui lòng thử lại.");
    }
  }, [sessionCode, sessionDbId]);

  // Tự động tham gia khi vào trang qua link, nhập mã hoặc quét QR
  useEffect(() => {
    joinAnonymously();
  }, [joinAnonymously]);

  const reset = () => {
    setStatus("idle");
    setError(null);
  };

  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden px-4 py-10">
      {/* ── Nền nhung bàn xanh Tiến Lên ── */}
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute inset-0 bg-[radial-gradient(130%_100%_at_50%_0%,var(--felt-from)_0%,var(--felt-mid)_45%,var(--felt-to)_100%)]" />
        <div className="absolute left-1/2 top-1/2 h-96 w-96 -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-400/10 blur-3xl" />
        <div className="absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-black/50 to-transparent" />
        <span className="absolute left-[4%] top-[16%] text-[7rem] font-black leading-none text-white/[0.05]">
          ♠
        </span>
        <span className="absolute right-[6%] top-[12%] rotate-12 text-[5rem] font-black leading-none text-white/[0.05]">
          ♥
        </span>
        <span className="absolute bottom-[18%] left-[8%] -rotate-12 text-[6rem] font-black leading-none text-white/[0.05]">
          ♦
        </span>
        <span className="absolute bottom-[24%] right-[4%] rotate-6 text-[8rem] font-black leading-none text-white/[0.05]">
          ♣
        </span>
      </div>

      <div className="relative flex w-full max-w-sm animate-in flex-col items-center gap-7 fade-in slide-in-from-bottom-6 duration-700">
        <CardFan />

        <h1 className="text-center text-5xl font-black uppercase leading-[1.02] tracking-tight text-white drop-shadow-[0_4px_12px_rgba(0,0,0,0.55)] sm:text-6xl">
          Tiến Lên
          <span className="mt-1 block text-2xl tracking-[0.3em] text-amber-300 sm:text-3xl">
            Thirteen
          </span>
        </h1>

        {/* Mã phòng */}
        <div className="flex items-center gap-3 rounded-full border border-amber-300/30 bg-black/30 px-5 py-2.5 shadow-lg ring-1 ring-inset ring-white/10 backdrop-blur dark:bg-black/50">
          <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-amber-300/80">
            Phòng
          </span>
          <span className="font-mono text-lg font-black tracking-[0.25em] text-white">
            {sessionCode}
          </span>
        </div>

        {/* Trạng thái */}
        <div className="w-full rounded-3xl border border-white/15 bg-black/30 p-6 shadow-2xl shadow-black/40 ring-1 ring-inset ring-white/10 backdrop-blur-md dark:bg-black/50">
          {status === "error" ? (
            <div className="flex animate-in flex-col items-center gap-4 text-center fade-in duration-300">
              <div className="flex size-14 items-center justify-center rounded-3xl bg-red-500/15 ring-1 ring-red-400/30">
                <XCircle className="size-7 text-red-400" />
              </div>
              <div>
                <p className="text-base font-black text-white">
                  Tham gia thất bại
                </p>
                <p className="mt-1 text-xs leading-5 text-white/60">{error}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  reset();
                  joinAnonymously();
                }}
                className="w-full rounded-2xl border-2 border-amber-200/60 bg-gradient-to-b from-amber-300 to-amber-500 py-3 text-sm font-black uppercase tracking-wide text-amber-950 shadow-[0_14px_35px_-10px_rgba(245,158,11,0.6)] ring-1 ring-inset ring-white/50 transition hover:from-amber-200 hover:to-amber-400 active:scale-[0.98]"
              >
                Tham gia lại
              </button>
            </div>
          ) : status === "success" ? (
            <div className="flex animate-in flex-col items-center gap-4 text-center fade-in duration-300">
              <div className="flex size-14 animate-holy-glow items-center justify-center rounded-3xl bg-emerald-500/15 ring-1 ring-emerald-400/40">
                <CheckCircle2 className="size-7 text-emerald-300" />
              </div>
              <div>
                <p className="text-base font-black text-white">
                  Tham gia thành công!
                </p>
                <p className="mt-1 text-xs text-white/60">
                  Đang đưa bạn vào phòng…
                </p>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4 text-center">
              {/* Quân bài nhảy múa */}
              <div className="flex items-center justify-center gap-2.5">
                {SUIT_ICONS.map(({ Icon, className }, i) => (
                  <div
                    key={i}
                    className={`flex size-11 animate-bounce items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/15 ${className}`}
                    style={{ animationDelay: `${i * 0.15}s` }}
                  >
                    <Icon className="size-5" />
                  </div>
                ))}
              </div>

              <div>
                <p className="text-base font-black text-white">
                  {LOADING_MESSAGES[loadingMsgIndex]}
                </p>
                <p className="mt-1 text-xs text-white/55">
                  Đang đưa bạn vào bàn chơi…
                </p>
              </div>

              {/* Thanh tiến trình */}
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div className="h-full w-1/2 animate-pulse rounded-full bg-gradient-to-r from-amber-300 to-emerald-400" />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
