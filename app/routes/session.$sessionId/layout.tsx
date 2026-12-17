import {
  Outlet,
  Link,
  useParams,
  useLocation,
  useNavigate,
  useRevalidator,
  type ShouldRevalidateFunctionArgs,
} from "react-router";
import type { Route } from "./+types/layout";
import { db } from "~/db/client.server";
import { sessions } from "~/db/schema/sessions";
import { gameConfigs } from "~/db/schema/game-configs";
import { players as playersSchema } from "~/db/schema/players";
import { eq, asc, and } from "drizzle-orm";
import { redirect } from "react-router";
import { ModeToggle } from "~/components/mode-toggle";
import { ThemeProvider } from "~/components/theme-provider";
import {
  Home,
  Clock,
  Settings,
  BarChart2,
  Swords,
  LucideLogOut,
  LogOut,
  Power,
  CornerDownLeft,
  IterationCw,
} from "lucide-react";
import {
  useCurrentParticipant,
  useSession,
  useMySelectedPlayer,
  usePlayers,
  useSessionStore,
  type ActiveSession,
  type GameConfig,
  type Player,
  type SessionParticipant,
} from "~/stores/useSessionStore";
import { useState, useEffect, useRef } from "react";
import { joinSession, leaveSession } from "~/lib/socket.client";
import {
  onParticipantJoined,
  onParticipantKicked,
  offParticipantJoined,
  offParticipantKicked,
  onScoreUpdated,
  offScoreUpdated,
  onSessionRematched,
  offSessionRematched,
  type ScoreUpdatedEvent,
  type SessionRematchedEvent,
} from "~/lib/socket.client";
import { createFingerprint } from "~/helpers/fingerprint.helper";
import { Background } from "~/components/background";
import { Button } from "~/components/ui/button";
import { Toaster } from "~/components/ui/toaster";
import {
  addToast,
  clearToasts,
} from "~/stores/useToastStore";
import { playTTS } from "~/helpers/match.helper";
import { buildScoreChangeNotification } from "~/lib/push-rules";

const FINGERPRINT_KEY = "device_fingerprint";

// ── Types ─────────────────────────────────────────────────────

/** Dữ liệu chung của session — không phụ thuộc participant/thiết bị */
interface SessionBaseData {
  session: ActiveSession;
  config: GameConfig;
  players: Player[];
}

/** Dữ liệu đầy đủ trả về cho component, giống hệt shape khi còn dùng cookie */
export interface SessionLoaderData extends SessionBaseData {
  currentParticipant: SessionParticipant;
}

// ── Server Loader ─────────────────────────────────────────────
//
// Không dùng cookie nữa. Loader chỉ trả về dữ liệu chung của session
// (không phụ thuộc thiết bị). currentParticipant được resolve ở clientLoader
// dựa trên device fingerprint (chỉ tồn tại ở client/localStorage).

export async function loader({
  params,
}: Route.LoaderArgs): Promise<SessionBaseData> {
  const { sessionId } = params;

  // 1. Tìm session theo code
  const [session] = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.code, sessionId), eq(sessions.status, "active")))
    .limit(1);

  if (!session) throw redirect("/");

  // 2. Config
  const [config] = await db
    .select()
    .from(gameConfigs)
    .where(eq(gameConfigs.sessionId, session.id))
    .limit(1);

  if (!config) throw redirect("/");

  // 3. Players
  const playerList = await db
    .select()
    .from(playersSchema)
    .where(eq(playersSchema.sessionId, session.id))
    .orderBy(asc(playersSchema.orderNo));

  return {
    session: {
      id: session.id,
      code: session.code,
      status: session.status as ActiveSession["status"],
      ownerParticipantId: session.ownerParticipantId!,
      createdAt: session.createdAt.toISOString(),
      paused: session.paused ?? false,
    },
    config: {
      id: config.id,
      firstPlaceScore: config.firstPlaceScore,
      secondPlaceScore: config.secondPlaceScore,
      thirdPlaceScore: config.thirdPlaceScore,
      fourthPlaceScore: config.fourthPlaceScore,
      redPigScore: config.redPigScore,
      blackPigScore: config.blackPigScore,
      tripleScore: config.tripleScore,
      khapScore: config.khapScore,
      khapLimit: config.khapLimit,
      sanhScore: config.sanhScore,
      sanhLimit: config.sanhLimit,
      scoreMultiplier: config.scoreMultiplier,
      nhotBystanderPenalty: config.nhotBystanderPenalty,
    },
    players: playerList.map((p) => ({
      id: p.id,
      name: p.name,
      orderNo: p.orderNo,
      initialScore: p.initialScore,
    })),
  };
}

export async function action({ request }: Route.ActionArgs) {}

export function shouldRevalidate({
  currentParams,
  nextParams,
  formAction,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
  if (formAction?.includes("/settings")) {
    return true; // action từ trang settings luôn phải revalidate layout
  }
  if (currentParams.sessionId === nextParams.sessionId) {
    return false;
  }
  return defaultShouldRevalidate;
}

// ── Fingerprint helper ──────────────────────────────────────
//
// Giống pattern ở home.tsx: lấy hoặc tạo fingerprint từ localStorage.

async function getOrCreateFingerprint(): Promise<string> {
  const existing = localStorage.getItem(FINGERPRINT_KEY);
  if (existing) return existing;

  const fingerprint = await createFingerprint();
  localStorage.setItem(FINGERPRINT_KEY, fingerprint);
  return fingerprint;
}

// ── Client Loader ─────────────────────────────────────────────
//
// 1. Lấy dữ liệu chung của session từ server loader.
// 2. Session đã 'finished' -> redirect về trang chủ.
// 3. Không có fingerprint (thiết bị lạ, chưa từng vào phòng) -> /join/:sessionCode
// 4. Có fingerprint nhưng không resolve được participant đang active trong
//    session này (chưa join / đã left) -> /join/:sessionCode
// 5. Thành công -> hydrate store & trả về currentParticipant đầy đủ, giống
//    hệt shape dữ liệu khi còn dùng cookie.

export async function clientLoader({
  params,
  serverLoader,
}: Route.ClientLoaderArgs): Promise<SessionLoaderData> {
  const data = await serverLoader();
  const sessionCode = params.sessionId!;

  if (data.session.status === "finished") {
    throw redirect("/");
  }

  const fingerprint = await getOrCreateFingerprint();

  const currentParticipant = await resolveParticipant(sessionCode, fingerprint);
  if (!currentParticipant) {
    throw redirect(`/join/${sessionCode}`);
  }

  // Lưu nhân vật mà người tham gia này đã chọn (dùng để push notification
  // khi nhân vật có biến động điểm / thứ hạng sau mỗi ván).
  useSessionStore
    .getState()
    .setMySelectedPlayer(currentParticipant.selectedPlayerId);

  const showBackground = localStorage.getItem("showBackground") === "true";
  const enableTTS = localStorage.getItem("textToSpeed") === "true";
  const backgroundOpacity = (() => {
    const saved = localStorage.getItem("backgroundOpacity");
    return saved ? parseFloat(saved) : 0.12;
  })();
  const playerPositions = JSON.parse(
    localStorage.getItem("player-positions") || "[]",
  );

  const loaderData: SessionLoaderData = {
    ...data,
    players: data.players
      .map((p, i) => {
        const player = playerPositions.find((pp: any) => pp.id === p.id);
        return {
          ...p,
          orderNo: player?.orderNo ?? p.orderNo,
        };
      })
      .sort((a, b) => a.orderNo - b.orderNo),
    config: { ...data.config, showBackground, enableTTS, backgroundOpacity },
    currentParticipant,
  };

  useSessionStore.getState().hydrate(loaderData);

  return loaderData;
}

clientLoader.hydrate = true as const;

/**
 * Resolve currentParticipant theo fingerprint trong đúng session này.
 * Trả về null nếu thiết bị chưa join / đã "left" khỏi session.
 */
async function resolveParticipant(
  sessionCode: string,
  fingerprint: string,
): Promise<(SessionParticipant & { selectedPlayerId: string | null }) | null> {
  try {
    const res = await fetch(
      `/api/sessions/${sessionCode}/devices/active?fingerprint=${encodeURIComponent(
        fingerprint,
      )}`,
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      participant: SessionParticipant & { selectedPlayerId: string | null };
    };
    return data.participant ?? null;
  } catch {
    return null;
  }
}

// ── Hydrate Fallback ──────────────────────────────────────────
//
// Hiện trong lúc clientLoader đang chạy (lần load đầu tiên) — thay cho
// việc chặn render server-side như bản dùng cookie trước đây.

export function HydrateFallback() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background">
      <div className="flex flex-col items-center gap-4 text-muted-foreground">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary/20 border-t-primary" />
      </div>
    </div>
  );
}

// ── Client Action — đăng ký thiết bị ─────────────────────────
//
// Chạy hoàn toàn trên browser, không có server action tương ứng.
// Gọi API route riêng để upsert player_devices.

async function registerDevice(
  sessionId: string,
  participantId: string,
): Promise<void> {
  const fingerprint = await getOrCreateFingerprint();

  // 1. Nhận diện platform
  const ua = navigator.userAgent.toLowerCase();
  const platform = /iphone|ipad|ipod/.test(ua)
    ? "ios"
    : /android/.test(ua)
      ? "android"
      : "web";

  // 2. Gọi API upsert device (không block UI nếu lỗi).
  //    KHÔNG tự động requestPermission / subscribe ở đây — iOS Safari CHỈ cho
  //    phép làm việc đó TỪ MỘT USER GESTURE (cú tap), nếu gọi trong useEffect
  //    sẽ bị bỏ qua thầm lặng. Việc bật thông báo giờ nằm ở nút "🔔 Bật thông
  //    báo" trong Settings (components/push-notifications.tsx), đảm bảo push
  //    hoạt động đúng trên PWA điện thoại.
  try {
    await fetch(`/api/sessions/${sessionId}/devices`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ participantId, fingerprint, platform }),
    });
  } catch {
    // Không critical — bỏ qua lỗi network
  }
}

/**
 * Đánh dấu thiết bị hiện tại đã "thoát khỏi phòng":
 * cập nhật player_devices.status = 'left' cho fingerprint này trong session.
 */
async function markDeviceLeft(sessionCode: string): Promise<void> {
  const fingerprint = await getOrCreateFingerprint();

  try {
    await fetch(`/api/sessions/${sessionCode}/devices/leave`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fingerprint }),
      // Đảm bảo request có cơ hội hoàn tất dù đang điều hướng đi
      keepalive: true,
    });
  } catch {
    // Không critical — bỏ qua lỗi network
  }
}

// ── Meta ──────────────────────────────────────────────────────

export function meta({ data }: Route.MetaArgs) {
  const loaderData = data as SessionLoaderData | undefined;
  return [{ title: `Phong ${loaderData?.session.code ?? ""} - Thirteen Game` }];
}

// ── Component ─────────────────────────────────────────────────

export default function SessionLayout() {
  const { sessionId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [isLeaving, setIsLeaving] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);

  const session = useSession();
  const currentParticipant = useCurrentParticipant();
  const mySelectedPlayerId = useMySelectedPlayer();
  const players = usePlayers();

  // Bảng điểm gần nhất (theo playerId) — dùng để tính biến động khi có
  // round mới / xoá round. Reset khi đổi nhân vật được chọn.
  const scoreRef = useRef<Array<{ playerId: string; totalScore: number }> | null>(
    null,
  );

  // Đăng ký thiết bị sau khi hydrate xong
  useEffect(() => {
    if (!session?.id || !currentParticipant?.id) return;
    registerDevice(session.id, currentParticipant.id);
  }, [session?.id, currentParticipant?.id]);

  // Đổi nhân vật được chọn → xoá lịch sử điểm cũ để tránh tính sai biến động
  useEffect(() => {
    scoreRef.current = null;
  }, [mySelectedPlayerId]);

  // Socket
  useEffect(() => {
    if (!sessionId || !currentParticipant?.id) return;

    joinSession(
      sessionId,
      currentParticipant.id,
      currentParticipant.displayName,
    );

    return () => {
      leaveSession(sessionId);
    };
  }, [sessionId, currentParticipant?.id]);

  // Realtime: yêu cầu tham gia / duyệt / từ chối / đá người chơi
  const revalidator = useRevalidator();

  // Toast là session-scoped: xoá sạch khi rời/switch session (không xoá khi
  // đổi tab vì layout không unmount). Tránh toast cũ (vd: "bị đá khỏi phòng")
  // hiện lại khi user bị đá rồi tham gia lại.
  useEffect(() => {
    return () => {
      clearToasts();
    };
  }, [sessionId]);

  useEffect(() => {
    if (!sessionId) return;
    const handleJoined = () => {
      revalidator.revalidate();
    };

    const handleKicked = async ({
      participantId,
      sessionCode,
    }: {
      participantId: string;
      sessionCode: string;
    }) => {
      revalidator.revalidate();
      if (currentParticipant && participantId === currentParticipant.id) {
        addToast({
          title: "Bạn đã bị đá khỏi phòng",
          variant: "destructive",
          duration: 4000,
        });
        await markDeviceLeft(sessionCode);
        navigate(`/join/${sessionCode}`);
      }
    };

    onParticipantJoined(handleJoined);
    onParticipantKicked(handleKicked);

    // Push notification: nhân vật của người tham gia có biến động điểm lớn
    // hoặc thay đổi thứ hạng sau mỗi ván (chỉ thông báo thiết bị đã chọn
    // nhân vật đó).
    const handleScoreUpdated = ({
      totals,
      actorParticipantId,
    }: ScoreUpdatedEvent) => {
      const myPlayerId = useSessionStore.getState().mySelectedPlayerId;
      if (!myPlayerId) return;

      // Người vừa ghi ván (thêm ván đấu) đã biết kết quả → bỏ qua toast
      // thông báo trên thiết bị của chính họ (vẫn cập nhật baseline điểm).
      if (
        actorParticipantId &&
        currentParticipant &&
        actorParticipantId === currentParticipant.id
      ) {
        scoreRef.current = totals;
        return;
      }

      const prev = scoreRef.current;
      const newTotal = totals.find(
        (t) => t.playerId === myPlayerId,
      )?.totalScore;
      if (newTotal == null) return;

      const oldTotal = prev
        ? prev.find((t) => t.playerId === myPlayerId)?.totalScore
        : undefined;
      // Lần đầu nhận totals (chưa có prev) → chỉ lưu, không thông báo.
      if (oldTotal == null) {
        scoreRef.current = totals;
        return;
      }

      const delta = newTotal - oldTotal;
      const player = players.find((p) => p.id === myPlayerId);
      const name = player?.name ?? "Nhân vật của bạn";

      // CÙNG rule với OS push (app/lib/push-rules.ts): ngưỡng 10 + đổi dấu âm/dương.
      const notif = buildScoreChangeNotification({
        name,
        delta,
        prevTotal: oldTotal,
        newTotal,
      });
      if (notif.shouldNotify) {
        addToast({
          title: notif.title,
          description: notif.body,
          duration: 5000,
        });
      }

      scoreRef.current = totals;
    };

    onScoreUpdated(handleScoreUpdated);

    // "Chơi lại" (chỉ chủ phòng được bấm): mọi thiết bị reset ván + điểm
    // trong store, revalidate loader và quay về màn Ván Đấu.
    const handleRematched = ({ sessionCode }: SessionRematchedEvent) => {
      useSessionStore.getState().resetRoundData();
      scoreRef.current = null;
      addToast({
        title: "Chơi lại!",
        description: "Đã xoá toàn bộ ván đấu và điểm số — bắt đầu phiên mới.",
        duration: 4000,
      });
      revalidator.revalidate();
      navigate(`/session/${sessionCode}/match`);
    };

    onSessionRematched(handleRematched);

    return () => {
      offParticipantJoined(handleJoined);
      offParticipantKicked(handleKicked);
      offScoreUpdated(handleScoreUpdated);
      offSessionRematched(handleRematched);
    };
  }, [
    sessionId,
    session?.code,
    session?.ownerParticipantId,
    currentParticipant?.id,
    revalidator,
    navigate,
  ]);

  // Thoát phòng: cập nhật trạng thái thiết bị (status = 'left') rồi điều hướng về trang chủ
  const handleLeaveRoom = async () => {
    if (!sessionId || isLeaving) return;
    setIsLeaving(true);
    await markDeviceLeft(sessionId);
    navigate("/");
  };

  const leftTabs = [
    { to: `/session/${sessionId}`, label: "Xếp hạng", icon: Home, exact: true },
    {
      to: `/session/${sessionId}/history`,
      label: "Lịch Sử",
      icon: Clock,
      exact: false,
    },
  ];

  const rightTabs = [
    {
      to: `/session/${sessionId}/chart`,
      label: "Thống Kê",
      icon: BarChart2,
      exact: false,
    },
    {
      to: `/session/${sessionId}/settings`,
      label: "Cấu Hình",
      icon: Settings,
      exact: false,
    },
  ];

  const centerTab = {
    to: `/session/${sessionId}/match`,
    label: "Ván Đấu",
    icon: Swords,
    exact: false,
  };

  const isTabActive = (tab: { to: string; exact: boolean }) =>
    tab.exact
      ? location.pathname === tab.to
      : location.pathname.startsWith(tab.to);

  const isCenterActive = isTabActive(centerTab);

  const TabItem = ({
    tab,
  }: {
    tab: { to: string; label: string; icon: any; exact: boolean };
  }) => {
    const active = isTabActive(tab);
    const Icon = tab.icon;

    return (
      <Link
        to={tab.to}
        className={`group flex min-w-0 w-full flex-col items-center justify-center gap-1 rounded-2xl px-1 py-1.5 transition-all ${
          active
            ? "bg-amber-400/10 text-amber-300"
            : "text-white/55 hover:bg-white/10 hover:text-white"
        }`}
      >
        <span
          className={`flex size-9 items-center justify-center rounded-2xl transition-all ${
            active
              ? "bg-gradient-to-b from-amber-300 to-amber-500 text-amber-950 shadow-lg shadow-amber-500/30"
              : "bg-transparent group-hover:bg-white/10"
          }`}
        >
          <Icon
            className={`size-5 transition-transform ${active ? "-translate-y-0.5" : ""}`}
          />
        </span>
        <span className="w-full truncate text-center text-[10px] font-semibold leading-none sm:text-[11px]">
          {tab.label}
        </span>
      </Link>
    );
  };

  return (
    <ThemeProvider defaultTheme="dark" storageKey="vite-ui-theme">
      <div className="relative min-h-dvh overflow-hidden bg-background pb-[calc(6.25rem_+_env(safe-area-inset-bottom))]">
        {/* <div className="bg-fixed"></div> */}
        <Background />

        {/* ── Nền nhung bàn xanh Tiến Lên + watermark nước cơ/rô/chuồng/bích ── */}
        <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
          <div className="absolute inset-0 bg-[radial-gradient(130%_100%_at_50%_0%,var(--felt-from)_0%,var(--felt-mid)_45%,var(--felt-to)_100%)]" />
          <span className="absolute -left-4 top-24 -rotate-12 text-[9rem] font-black leading-none text-white/[0.07] blur-[2px]">
            ♠
          </span>
          <span className="absolute -right-6 top-[38%] rotate-12 text-[7rem] font-black leading-none text-red-200/[0.08] blur-[2px]">
            ♥
          </span>
          <span className="absolute left-[8%] top-[58%] -rotate-6 text-[8rem] font-black leading-none text-red-200/[0.07] blur-[2px]">
            ♦
          </span>
          <span className="absolute right-[6%] bottom-[14%] rotate-12 text-[10rem] font-black leading-none text-white/[0.07] blur-[2px]">
            ♣
          </span>
          <span className="absolute left-[2%] bottom-[4%] rotate-6 text-[6rem] font-black leading-none text-white/[0.06] blur-[2px]">
            ♠
          </span>
          <span className="absolute right-[30%] top-[8%] -rotate-12 text-[6rem] font-black leading-none text-red-200/[0.06] blur-[2px]">
            ♥
          </span>
          <div className="absolute left-1/2 top-[32%] h-96 w-96 -translate-x-1/2 rounded-full bg-amber-400/10 blur-3xl" />
          <div className="absolute inset-x-0 bottom-0 h-64 bg-gradient-to-t from-black/40 to-transparent" />
        </div>

        {/* Header */}
        <header className="sticky top-0 z-30 border-b border-amber-300/20 bg-[var(--felt-to)]/75 backdrop-blur-xl">
          <div className="mx-auto flex min-h-16 max-w-[430px] items-center justify-between gap-2 px-3 py-2 sm:max-w-lg sm:px-4">
            <Link
              to="/"
              className="group flex min-w-0 items-center gap-3 rounded-2xl px-2 py-2 transition hover:bg-white/10"
            >
              <img
                src="/logo.png"
                alt="Thirteen Game"
                className="size-10 shrink-0 object-contain transition group-hover:scale-[1.03]"
              />
              <div className="min-w-0">
                <p className="truncate text-sm font-black uppercase tracking-wide text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.4)]">
                  Thirteen Game
                </p>
                <p className="truncate font-mono text-[11px] font-bold text-amber-300/90">
                  Phòng {session?.code ?? "realtime"}
                </p>
              </div>
            </Link>

            <div className="flex shrink-0 items-center gap-1 rounded-2xl border border-white/15 bg-white/10 p-1 shadow-lg ring-1 ring-inset ring-white/10">
              {!confirmLeave ? (
                <>
                  <ModeToggle className="h-9 w-9 rounded-xl border-white/20 bg-white/10 text-white hover:bg-white/20 hover:text-white" />
                  <button
                    // onClick={handleLeaveRoom}
                    onClick={() => setConfirmLeave(true)}
                    disabled={isLeaving}
                    className="flex size-9 items-center justify-center rounded-xl text-white/60 transition hover:bg-red-500/15 hover:text-red-300 disabled:opacity-50"
                    title="Thoát phòng"
                  >
                    <LucideLogOut className="size-5" />
                  </button>
                </>
              ) : (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setConfirmLeave(false)}
                    className="border-white/20 bg-white/10 text-white hover:bg-white/20 hover:text-white"
                  >
                    <IterationCw /> Hủy
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={handleLeaveRoom}
                  >
                    Thoát <Power />
                  </Button>
                </>
              )}
            </div>
          </div>
        </header>

        <div className="relative z-10">
          <Outlet />
        </div>

        <Toaster />

        {/* Mobile-first Bottom Tab Bar: 5 equal columns */}
        <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-black/30 px-2 pb-[calc(0.5rem_+_env(safe-area-inset-bottom))] pt-2 shadow-[0_-20px_50px_-20px_rgba(0,0,0,0.6)] backdrop-blur-xl supports-[backdrop-filter]:bg-black/45 dark:bg-black/40">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-amber-300/40 to-transparent" />
          <div className="relative mx-auto grid w-full max-w-[430px] grid-cols-5 items-end justify-center gap-0.5 px-1.5 sm:max-w-lg sm:px-0">
            {leftTabs.map((tab) => (
              <TabItem key={tab.to} tab={tab} />
            ))}

            {/* Center FAB */}
            <div className="col-span-1 flex flex-col items-center justify-center -mt-7">
              <Link
                to={centerTab.to}
                aria-label="Ván Đấu"
                className={`relative flex items-center justify-center size-14 rounded-full border-4 border-[var(--felt-to)] shadow-xl transition-all active:scale-95 ${
                  isCenterActive
                    ? "bg-gradient-to-b from-emerald-400 to-emerald-600 text-white shadow-[0_10px_35px_-5px_rgba(16,185,129,0.8)] ring-2 ring-emerald-300/40"
                    : "bg-gradient-to-b from-emerald-500 to-emerald-700 text-white shadow-[0_10px_30px_-8px_rgba(16,185,129,0.6)]"
                }`}
              >
                <Swords className="size-6" />
              </Link>
              <span
                className={`mt-1 w-full truncate text-center text-[10px] font-bold ${
                  isCenterActive ? "text-amber-300" : "text-white/55"
                }`}
              >
                {centerTab.label}
              </span>
            </div>

            {rightTabs.map((tab) => (
              <TabItem key={tab.to} tab={tab} />
            ))}
          </div>
        </nav>
      </div>
    </ThemeProvider>
  );
}
