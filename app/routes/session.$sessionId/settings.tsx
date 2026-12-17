import { useFetcher, useLoaderData, useNavigate } from "react-router";
import type { Route } from "./+types/settings";
import { db } from "~/db/client.server";
import { participants } from "~/db/schema/participants";
import { participantPlayers } from "~/db/schema/participant-players";
import { and, eq } from "drizzle-orm";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { Switch } from "~/components/ui/switch";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import {
  Users,
  Settings,
  RotateCcw,
  CheckCircle2,
  Pencil,
  Shield,
  LogOut,
  UserX,
  Wallpaper,
  Megaphone,
  Move,
  Loader2,
} from "lucide-react";
import { SessionQRCode } from "~/components/session-qr-code";
import { PushNotificationsCard } from "~/components/push-notifications";
import {
  useSession,
  usePlayers,
  useCurrentParticipant,
  useGameConfig,
  useSessionStore,
  type Player,
} from "~/stores/useSessionStore";
import { gameConfigs, playerDevices, players, sessions } from "~/db/schema";
import { generateSessionCode } from "~/helpers/session-code.helper";
import { useEffect, useState } from "react";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from "~/components/ui/field";
import { IMAGE_NAMES } from "~/components/background";
import { Slider } from "~/components/ui/slider";
import Lightbox from "yet-another-react-lightbox";
import "yet-another-react-lightbox/styles.css";
import Zoom from "yet-another-react-lightbox/plugins/zoom";
import { DiamondTable } from "~/components/match/diamond-table";
import {
  kickParticipant,
  selectPlayer,
  deselectPlayer,
} from "~/lib/socket.client";
import { addToast } from "~/stores/useToastStore";
import { GLASS_PANEL } from "~/lib/utils";

// ---------------------------------------------------------------------------
// Loader — chỉ fetch những gì store không có
// ---------------------------------------------------------------------------
export async function loader({ params }: Route.LoaderArgs) {
  const sessionCode = params.sessionId;
  const [session] = await db
    .select()
    .from(sessions)
    .where(eq(sessions.code, sessionCode))
    .limit(1);

  if (!session) throw new Response("Session not found", { status: 404 });

  const [participantList, selections, playerList] = await Promise.all([
    db.query.participants.findMany({
      where: eq(participants.sessionId, session.id),
    }),

    db.query.participantPlayers.findMany({
      where: eq(participantPlayers.sessionId, session.id),
    }),

    db.select().from(players).where(eq(players.sessionId, session.id)),
  ]);

  const participantsWithPlayer = participantList.map((p) => ({
    ...p,
    selectedPlayerId:
      selections.find((s) => s.participantId === p.id)?.playerId ?? null,
  }));

  return { participantsWithPlayer, playerList };
}

// ---------------------------------------------------------------------------
// Action
// ---------------------------------------------------------------------------
export async function action({ request, params }: Route.ActionArgs) {
  const sessionCode = params.sessionId;
  const [session] = await db
    .select()
    .from(sessions)
    .where(eq(sessions.code, sessionCode))
    .limit(1);
  const form = await request.formData();
  const intent = form.get("intent") as string;

  if (intent === "select-player") {
    const participantId = form.get("participantId") as string;
    const playerId = form.get("playerId") as string;

    await db
      .insert(participantPlayers)
      .values({ sessionId: session.id, participantId, playerId })
      .onConflictDoNothing();

    return { ok: true };
  }

  if (intent === "reset-player") {
    const participantId = form.get("participantId") as string;

    await db
      .delete(participantPlayers)
      .where(
        and(
          eq(participantPlayers.sessionId, session.id),
          eq(participantPlayers.participantId, participantId),
        ),
      );

    return { ok: true };
  }

  if (intent === "update-players") {
    const updates = JSON.parse(form.get("updates") as string) as Array<{
      id: string;
      name: string;
      initialScore: number;
      orderNo: number;
    }>;
    await Promise.all(
      updates.map((u) =>
        db
          .update(players)
          .set({
            name: u.name,
            initialScore: u.initialScore,
            orderNo: u.orderNo,
          })
          .where(eq(players.id, u.id)),
      ),
    );

    return { ok: true };
  }

  if (intent === "finish-session") {
    const fingerprint = form.get("fingerprint") as string;
    if (!fingerprint) {
      return { error: "not found device" };
    }
    const [playerDevice] = await db
      .select({ participantId: playerDevices.participantId })
      .from(playerDevices)
      .where(
        and(
          eq(playerDevices.sessionId, session.id),
          eq(playerDevices.fingerprint, fingerprint),
        ),
      );
    if (!playerDevice) {
      return { error: "not found device in session" };
    }
    const [participant] = await db
      .select({ role: participants.role })
      .from(participants)
      .where(eq(participants.id, playerDevice.participantId));

    if (!participant) {
      return { error: "not found participant" };
    }
    if (participant.role !== "owner") {
      return { error: "not owner" };
    }
    await db
      .update(sessions)
      .set({ status: "finished", updatedAt: new Date() })
      .where(eq(sessions.id, session.id));

    return { ok: true, finished: true };
  }

  if (intent === "rematch-session") {
    // Verify owner qua fingerprint (giống finish-session)
    const fingerprint = form.get("fingerprint") as string;
    if (!fingerprint) {
      return { error: "not found device" };
    }
    const [playerDevice] = await db
      .select({ participantId: playerDevices.participantId })
      .from(playerDevices)
      .where(
        and(
          eq(playerDevices.sessionId, session.id),
          eq(playerDevices.fingerprint, fingerprint),
        ),
      );
    if (!playerDevice) {
      return { error: "not found device in session" };
    }
    const [participant] = await db
      .select({ role: participants.role })
      .from(participants)
      .where(eq(participants.id, playerDevice.participantId));
    if (!participant || participant.role !== "owner") {
      return { error: "not owner" };
    }

    try {
      const result = await db.transaction(async (tx) => {
        // 1. Session mới với mã duy nhất
        let newCode = generateSessionCode();
        const existing = await tx
          .select({ id: sessions.id })
          .from(sessions)
          .where(eq(sessions.code, newCode))
          .limit(1);
        if (existing.length > 0) {
          newCode = generateSessionCode();
        }
        const [newSession] = await tx
          .insert(sessions)
          .values({ code: newCode, status: "active" })
          .returning();

        // 2. Sao chép luật chơi
        const [oldConfig] = await tx
          .select()
          .from(gameConfigs)
          .where(eq(gameConfigs.sessionId, session.id))
          .limit(1);
        if (oldConfig) {
          const { id: _id, sessionId: _sid, ...configValues } = oldConfig;
          await tx
            .insert(gameConfigs)
            .values({ sessionId: newSession.id, ...configValues });
        }

        // 3. Sao chép 4 nhân vật (giữ tên + chỗ ngồi, giáp reset về 0)
        const oldPlayers = await tx
          .select()
          .from(players)
          .where(eq(players.sessionId, session.id));
        const playerMap = new Map<string, string>();
        for (const p of oldPlayers) {
          const [np] = await tx
            .insert(players)
            .values({
              sessionId: newSession.id,
              name: p.name,
              orderNo: p.orderNo,
              initialScore: 0,
            })
            .returning({ id: players.id });
          playerMap.set(p.id, np.id);
        }

        // 4. Sao chép người tham gia (kèm lựa chọn nhân vật)
        const oldParticipants = await tx
          .select()
          .from(participants)
          .where(eq(participants.sessionId, session.id));
        const participantMap = new Map<string, string>();
        for (const pt of oldParticipants) {
          const [np] = await tx
            .insert(participants)
            .values({
              sessionId: newSession.id,
              displayName: pt.displayName,
              role: pt.role,
            })
            .returning({ id: participants.id });
          participantMap.set(pt.id, np.id);
        }
        const newOwnerId = participantMap.get(session.ownerParticipantId ?? "");
        if (newOwnerId) {
          await tx
            .update(sessions)
            .set({ ownerParticipantId: newOwnerId })
            .where(eq(sessions.id, newSession.id));
        }

        const oldSelections = await tx
          .select()
          .from(participantPlayers)
          .where(eq(participantPlayers.sessionId, session.id));
        const selectionRows = oldSelections
          .map((s) => ({
            sessionId: newSession.id,
            participantId: participantMap.get(s.participantId),
            playerId: playerMap.get(s.playerId),
          }))
          .filter(
            (r): r is { sessionId: string; participantId: string; playerId: string } =>
              !!r.participantId && !!r.playerId,
          );
        if (selectionRows.length > 0) {
          await tx.insert(participantPlayers).values(selectionRows);
        }

        // 5. Sao chép thiết bị: đánh dấu record cũ 'left' (nhả partial
        // unique index fingerprint+active) rồi tạo record active ở session mới
        const oldDevices = await tx
          .select()
          .from(playerDevices)
          .where(eq(playerDevices.sessionId, session.id));
        for (const d of oldDevices) {
          const newParticipantId = participantMap.get(d.participantId);
          if (!newParticipantId) continue;
          await tx
            .update(playerDevices)
            .set({ status: "left", updatedAt: new Date() })
            .where(eq(playerDevices.id, d.id));
          await tx.insert(playerDevices).values({
            sessionId: newSession.id,
            participantId: newParticipantId,
            fingerprint: d.fingerprint,
            pushToken: d.pushToken,
            platform: d.platform,
            status: "active",
          });
        }

        // 6. Kết thúc session cũ
        await tx
          .update(sessions)
          .set({ status: "finished", updatedAt: new Date() })
          .where(eq(sessions.id, session.id));

        return { sessionCode: newSession.code };
      });

      return { ok: true, sessionCode: result.sessionCode };
    } catch (err) {
      console.error("[RematchSession] Transaction failed:", err);
      return { error: "Khong the tao phong moi. Vui long thu lai." };
    }
  }

  return { ok: false };
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------
const postion = ["Trên", "Phải", "Dưới", "Trái"];
export default function SettingsPage() {
  const { participantsWithPlayer, playerList } =
    useLoaderData<typeof loader>();

  const navigate = useNavigate();
  const [showFinishConfirm, setShowFinishConfirm] = useState(false);
  const [rematchOpen, setRematchOpen] = useState(false);

  const session = useSession();
  const gameConfig = useGameConfig();
  const { updateConfig, sortPlayers } = useSessionStore();
  const players = usePlayers();
  const currentParticipant = useCurrentParticipant();
  const [visible, setVisible] = useState(false);
  const [kickTarget, setKickTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [draggableBubble, setDraggableBubble] = useState(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem("draggableActionBubble") === "true";
  });

  const [nameDialogOpen, setNameDialogOpen] = useState(false);
  const [armorDialogOpen, setArmorDialogOpen] = useState(false);
  const [nameDrafts, setNameDrafts] = useState<Record<string, string>>({});
  const [armorDrafts, setArmorDrafts] = useState<Record<string, string>>({});
  const [selectionLoadingPlayerId, setSelectionLoadingPlayerId] = useState<string | null>(null);
  const [kickLoadingParticipantId, setKickLoadingParticipantId] = useState<string | null>(null);

  const fetcher = useFetcher();
  const seatFetcher = useFetcher();

  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) {
      const formData = fetcher.formData as unknown as FormData | null;
      const intent = formData?.get("intent") as string | null;

      // Sau khi action ghi DB xong → báo Socket.IO server broadcast
      // thông báo chọn/bỏ chọn nhân vật cho toàn bộ room (authoritative).
      if (session?.code) {
        if (intent === "select-player") {
          const participantId = formData?.get("participantId") as string;
          const playerId = formData?.get("playerId") as string;
          if (participantId && playerId) {
            selectPlayer(session.code, participantId, playerId);
            // Lưu nhân vật đã chọn của thiết bị này (dùng để push
            // notification biến động điểm / thứ hạng sau mỗi ván).
            useSessionStore.getState().setMySelectedPlayer(playerId);
          }
        } else if (intent === "reset-player") {
          const participantId = formData?.get("participantId") as string;
          const playerId = formData?.get("playerId") as string;
          if (participantId && playerId) {
            deselectPlayer(session.code, participantId, playerId);
          }
          // Bỏ chọn → xoá nhân vật đã lưu của thiết bị này.
          useSessionStore.getState().setMySelectedPlayer(null);
        }
      }

      // Rematch thành công → vào thẳng session mới
      if (fetcher.data.sessionCode) {
        navigate(`/session/${fetcher.data.sessionCode}`);
        return;
      }
      if (fetcher.data.finished) {
        navigate("/");
        return;
      }
      if (intent === "select-player") {
        addToast({
          title: "Đã chọn nhân vật",
          variant: "default",
          duration: 2000,
        });
      } else if (intent === "reset-player") {
        addToast({
          title: "Đã đặt lại lựa chọn",
          variant: "default",
          duration: 2000,
        });
      }
      setShowFinishConfirm(false);
      setNameDialogOpen(false);
      setArmorDialogOpen(false);
      setRematchOpen(false);
      setSelectionLoadingPlayerId(null);
    }
  }, [fetcher.state, fetcher.data, navigate, session?.code]);

  const isOwner =
    !!session &&
    !!currentParticipant &&
    currentParticipant.id === session.ownerParticipantId;

  const mySelectedPlayerId =
    participantsWithPlayer.find((p) => p.id === currentParticipant?.id)
      ?.selectedPlayerId ?? null;

  const takenPlayerIds = new Set(
    participantsWithPlayer
      .filter((p) => p.id !== currentParticipant?.id && p.selectedPlayerId)
      .map((p) => p.selectedPlayerId as string),
  );

  const isBusy = fetcher.state !== "idle";
  const isFinishing =
    isBusy && (fetcher.formData?.get("intent") as string) === "finish-session";
  const isRematching =
    isBusy && (fetcher.formData?.get("intent") as string) === "rematch-session";

  const [pushTestStatus, setPushTestStatus] = useState<string | null>(null);
  const handleTestPush = async () => {
    const code = session?.code;
    if (!code) return;
    setPushTestStatus("Đang gửi test push…");
    try {
      const res = await fetch("/api/debug/push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionCode: code,
          playerId: mySelectedPlayerId ?? undefined,
        }),
      });
      const data = await res.json();
      setPushTestStatus(
        `HTTP ${res.status}\n${JSON.stringify(data.result ?? data, null, 2)}`,
      );
    } catch (e) {
      setPushTestStatus("Lỗi: " + (e instanceof Error ? e.message : String(e)));
    }
  };

  const handleSelectPlayer = (playerId: string) => {
    if (mySelectedPlayerId || !currentParticipant) return;
    setSelectionLoadingPlayerId(playerId);
    fetcher.submit(
      {
        intent: "select-player",
        participantId: currentParticipant.id,
        playerId,
      },
      { method: "POST" },
    );
  };

  const handleResetPlayer = (
    participantId: string,
    playerId?: string | null,
  ) => {
    setSelectionLoadingPlayerId(playerId ?? null);
    fetcher.submit(
      { intent: "reset-player", participantId, playerId: playerId ?? "" },
      { method: "POST" },
    );
  };

  const handleKick = (participantId: string) => {
    if (!session?.code) return;
    const targetName = kickTarget?.name;
    setKickLoadingParticipantId(participantId);
    kickParticipant(session.code, participantId);
    setTimeout(() => {
      setKickLoadingParticipantId(null);
      setKickTarget(null);
    }, 400);
    addToast({
      title: targetName ? `Đã đá ${targetName} khỏi phòng` : "Đã đá người chơi khỏi phòng",
      variant: "destructive",
      duration: 3000,
    });
  };

  const openNameDialog = () => {
    const drafts: Record<string, string> = {};
    players.forEach((p) => {
      drafts[p.id] = p.name;
    });
    setNameDrafts(drafts);
    setNameDialogOpen(true);
  };

  const openArmorDialog = () => {
    const drafts: Record<string, string> = {};
    players.forEach((p) => {
      drafts[p.id] = String(p.initialScore ?? 0);
    });
    setArmorDrafts(drafts);
    setArmorDialogOpen(true);
  };

  const saveNames = () => {
    const updates = players.map((p) => ({
      id: p.id,
      name: nameDrafts[p.id] ?? p.name,
      initialScore: p.initialScore ?? 0,
      orderNo: p.orderNo,
    }));

    fetcher.submit(
      { intent: "update-players", updates: JSON.stringify(updates) },
      { method: "POST" },
    );
  };

  const saveArmors = () => {
    const updates = players.map((p) => ({
      id: p.id,
      name: p.name,
      initialScore: parseInt(armorDrafts[p.id] ?? "0", 10) || 0,
      orderNo: p.orderNo,
    }));

    fetcher.submit(
      { intent: "update-players", updates: JSON.stringify(updates) },
      { method: "POST" },
    );
  };

  const setLocalStoragePlayers = (updates: Player[]) => {
    localStorage.setItem(
      "player-positions",
      JSON.stringify(updates.map((p) => ({ id: p.id, orderNo: p.orderNo }))),
    );
  };

  const handleFinishSession = () => {
    const fingerprint = localStorage.getItem("device_fingerprint");
    fetcher.submit(
      { intent: "finish-session", fingerprint },
      { method: "POST" },
    );
  };

  const handleRematch = () => {
    const fingerprint = localStorage.getItem("device_fingerprint");
    fetcher.submit(
      { intent: "rematch-session", fingerprint },
      { method: "POST" },
    );
  };

  const toggleBackground = (value: boolean) => {
    localStorage.setItem("showBackground", value.toString());
    updateConfig({ showBackground: value });
  };

  const [backgroundOpacity, setBackgroundOpacity] = useState(() => {
    if (typeof window === "undefined") return 0.12;
    const saved = localStorage.getItem("backgroundOpacity");
    return saved ? parseFloat(saved) : 0.12;
  });

  const handleOpacityChange = (value: number[]) => {
    const opacity = value[0] ?? 0.12;
    setBackgroundOpacity(opacity);
    localStorage.setItem("backgroundOpacity", String(opacity));
    updateConfig({ backgroundOpacity: opacity });
  };

  const toggleTTS = (value: boolean) => {
    localStorage.setItem("textToSpeed", value.toString());
    updateConfig({ enableTTS: value });
  };
  const toggleDraggableBubble = (value: boolean) => {
    localStorage.setItem("draggableActionBubble", value.toString());
    setDraggableBubble(value);
  };
  /**
   * Thay đổi vị trí chỗ ngồi (orderNo) cho TẤT CẢ người tham gia:
   * - Người chơi thường: chỉ lưu vào localStorage (`player-positions`) của
   *   thiết bị này → ảnh hưởng góc nhìn cục bộ của họ (giống chủ phòng nhưng
   *   không đổi dữ liệu chung).
   * - Chủ phòng: lưu localStorage VÀ đồng bộ lên DB (update-players) để mọi
   *   người đều thấy chung một sơ đồ chỗ ngồi.
   * Store `players` được cập nhật ngay để DiamondTable preview phản ánh tức thì.
   */
  const reorderSeat = (newPlayers: Player[]) => {
    sortPlayers(newPlayers);
    setLocalStoragePlayers(newPlayers);
    if (!isOwner) return;
    const updates = newPlayers.map((p) => {
      const orig = players.find((x) => x.id === p.id) ?? p;
      return {
        id: p.id,
        name: orig.name,
        initialScore: orig.initialScore ?? 0,
        orderNo: p.orderNo,
      };
    });
    seatFetcher.submit(
      { intent: "update-players", updates: JSON.stringify(updates) },
      { method: "POST" },
    );
  };

  /**
   * Đổi chỗ một ghế với ghế lân cận theo hướng mũi tên:
   * - Ghế Trên/Dưới (ngang): "right" → đổi với ghế Phải (orderNo 2),
   *   "left" → đổi với ghế Trái (orderNo 4).
   * - Ghế Phải/Trái (dọc): "up" → đổi với ghế Trên (orderNo 1),
   *   "down" → đổi với ghế Dưới (orderNo 3).
   * Sau khi hoán đổi orderNo, gọi `reorderSeat` để lưu (localStorage /
   * DB với chủ phòng) và cập nhật store.
   */
  const handleMoveSeat = (
    playerId: string,
    direction: "up" | "down" | "left" | "right",
  ) => {
    const current = players.find((p) => p.id === playerId);
    if (!current) return;
    const seatType = (current.orderNo - 1 + 4) % 4; // 0 Trên,1 Phải,2 Dưới,3 Trái
    const neighborOrderNo =
      seatType === 0 || seatType === 2
        ? direction === "right"
          ? 2
          : 4
        : direction === "up"
          ? 1
          : 3;

    const neighbor = players.find((p) => p.orderNo === neighborOrderNo);
    if (!neighbor) return;

    const newPlayers = players.map((p) => {
      if (p.id === current.id) return { ...p, orderNo: neighbor.orderNo };
      if (p.id === neighbor.id) return { ...p, orderNo: current.orderNo };
      return p;
    });
    reorderSeat(newPlayers);
  };
  return (
    <main className="p-4 flex flex-col gap-4">
      {/* Header */}
      <div className="flex items-center gap-2 pt-1">
        <div className="flex items-center justify-center size-8 rounded-full bg-amber-400/15 text-amber-300 ring-1 ring-amber-300/30">
          <Settings className="size-4" />
        </div>
        <h1 className="text-lg font-black uppercase tracking-wide text-white">Cấu hình</h1>
      </div>

      <SessionQRCode />

      {/* ------------------------------------------------------------------ */}
      {/* Vị trí chỗ ngồi (tất cả người tham gia đều chỉnh được)              */}
      {/* ------------------------------------------------------------------ */}
      <Card className={`rounded-2xl ${GLASS_PANEL}`}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-white">
            <div className="flex items-center justify-center size-8 rounded-full bg-amber-400/15 text-amber-300 ring-1 ring-amber-300/30">
              <Settings className="size-4" />
            </div>
            Vị trí chỗ ngồi
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <DiamondTable
            players={players}
            myPlayerId={mySelectedPlayerId}
            onMoveSeat={handleMoveSeat}
            onSelectPlayer={handleSelectPlayer}
            takenPlayerIds={takenPlayerIds}
            loadingPlayerId={selectionLoadingPlayerId}
            className="max-w-70"
          />

          {isOwner && (
            <div className="flex items-center justify-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={openNameDialog}
                className="gap-1"
              >
                <Pencil className="size-3.5" />
                Sửa tên
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={openArmorDialog}
                className="gap-1"
              >
                <Shield className="size-3.5" />
                Thêm giáp
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ------------------------------------------------------------------ */}
      {/* Người tham gia                                                      */}
      {/* ------------------------------------------------------------------ */}
      <Card className={`rounded-2xl ${GLASS_PANEL}`}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-white">
            <div className="flex items-center justify-center size-8 rounded-full bg-amber-400/15 text-amber-300 ring-1 ring-amber-300/30">
              <Users className="size-4" />
            </div>
            Người tham gia ({participantsWithPlayer.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-2">
            {participantsWithPlayer.map((participant) => {
              const selectedPlayer = participant.selectedPlayerId
                ? players.find((p) => p.id === participant.selectedPlayerId)
                : null;

              return (
                <div
                  key={participant.id}
                  className={[
                    "flex items-center justify-between p-3 rounded-lg",
                    participant.role === "owner"
                      ? "bg-amber-400/10 border border-amber-300/30"
                      : "bg-white/[0.06]",
                  ].join(" ")}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="flex items-center justify-center size-9 rounded-full bg-white/10 ring-1 ring-inset ring-white/15 shrink-0">
                      <Users className="size-4 text-white/60" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-medium text-sm truncate text-white">
                        {participant.displayName}
                      </p>
                      <p className="text-xs text-white/60">
                        {participant.role === "owner"
                          ? "Chủ phòng"
                          : "Người chơi"}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {selectedPlayer ? (
                      <span className="inline-flex items-center gap-1 text-xs bg-emerald-400/15 text-emerald-300 px-2 py-1 rounded-full font-medium">
                        <CheckCircle2 className="size-3" />
                        {selectedPlayer.name}
                      </span>
                    ) : (
                      <span className="text-xs text-white/60 italic">
                        Chưa chọn
                      </span>
                    )}

                    {isOwner && selectedPlayer && (
                      <button
                        onClick={() =>
                          handleResetPlayer(
                            participant.id,
                            participant.selectedPlayerId,
                          )
                        }
                        disabled={isBusy || selectionLoadingPlayerId === participant.selectedPlayerId}
                        title="Đặt lại lựa chọn"
                        className="flex items-center justify-center size-7 rounded-full hover:bg-destructive/10 text-white/60 hover:text-destructive transition-colors disabled:opacity-50"
                      >
                        {selectionLoadingPlayerId === participant.selectedPlayerId ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <RotateCcw className="size-3.5" />
                        )}
                      </button>
                    )}

                    {isOwner && participant.role !== "owner" && (
                      <button
                        onClick={() =>
                          setKickTarget({
                            id: participant.id,
                            name: participant.displayName,
                          })
                        }
                        disabled={isBusy || kickLoadingParticipantId === participant.id}
                        title="Đá khỏi phòng"
                        className="flex items-center justify-center size-7 rounded-full hover:bg-destructive/10 text-white/60 hover:text-destructive transition-colors disabled:opacity-50"
                      >
                        {kickLoadingParticipantId === participant.id ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <UserX className="size-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <FieldLabel htmlFor="switch-share">
        <Field orientation="horizontal" className="relative z-20">
          <FieldContent>
            <FieldTitle className="flex items-center gap-2 text-white">
              <div className="flex items-center justify-center size-8 rounded-full bg-chart-4/20 text-chart-4">
                <Wallpaper className="size-4" />
              </div>
              <span>Hiển thị hình nền</span>
            </FieldTitle>
            <FieldDescription className="text-white/60">
              Hình nền tự động thay đổi sau một thời gian.
              <Button
                variant="ghost"
                onClick={() => setVisible(true)}
              >
                Xem trước
              </Button>
            </FieldDescription>

            {gameConfig?.showBackground && (
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-white/60">Độ mờ</span>
                  <span className="text-xs font-medium tabular-nums text-white">
                    {Math.round(backgroundOpacity * 100)}%
                  </span>
                </div>
                <Slider
                  value={[backgroundOpacity]}
                  min={0}
                  max={1}
                  step={0.01}
                  onValueChange={handleOpacityChange}
                  className="mt-2 opacity-75"
                />
              </div>
            )}
          </FieldContent>
          <Switch
            id="switch-enable-background"
            checked={gameConfig?.showBackground}
            onCheckedChange={toggleBackground}
            className="opacity-75"
          />
        </Field>
      </FieldLabel>

      <FieldLabel htmlFor="switch-share">
        <Field orientation="horizontal">
          <FieldContent>
            <FieldTitle className="flex items-center gap-2 text-white">
              <div className="flex items-center justify-center size-8 rounded-full bg-chart-4/20 text-chart-4">
                <Megaphone className="size-4" />
              </div>
              <span>Thông báo khạp sảnh</span>
            </FieldTitle>
            <FieldDescription className="text-white/60"></FieldDescription>
            <FieldDescription className="text-white/60">
              Đọc số khạp, sảnh mỗi tích lũy mỗi khi bắt đầu ván đấu
            </FieldDescription>
          </FieldContent>
          <Switch
            id="switch-enable-background"
            checked={gameConfig?.enableTTS}
            onCheckedChange={toggleTTS}
            className="relative z-0"
          />
        </Field>
      </FieldLabel>

      <FieldLabel htmlFor="switch-share">
        <Field orientation="horizontal">
          <FieldContent>
            <FieldTitle className="flex items-center gap-2 text-white">
              <div className="flex items-center justify-center size-8 rounded-full bg-chart-4/20 text-chart-4">
                <Move className="size-4" />
              </div>
              <span>Bong bóng kéo thả</span>
            </FieldTitle>
            <FieldDescription className="text-white/60">
              Hiển thị nút bong bóng kéo thả để mở nhanh Nhốt bài / Chặt heo.
            </FieldDescription>
          </FieldContent>
          <Switch
            id="switch-draggable-bubble"
            checked={draggableBubble}
            onCheckedChange={toggleDraggableBubble}
            className="relative z-0"
          />
        </Field>
      </FieldLabel>

      {/* ------------------------------------------------------------------ */}
      {/* Thông báo đẩy (Web Push) — nút bật từ cú tap, thoả mãn gesture iOS */}
      {/* ------------------------------------------------------------------ */}
      <PushNotificationsCard />

      {/* ------------------------------------------------------------------ */}
      {/* Kết thúc phiên (chỉ chủ phòng)                                     */}
      {/* ------------------------------------------------------------------ */}
      {isOwner && (
        <div className="mt-2 mb-4 flex flex-col gap-2">
          <button
            onClick={() => setRematchOpen(true)}
            disabled={isBusy}
            className="w-full flex items-center justify-center gap-2 h-11 rounded-2xl border border-emerald-400/40 text-emerald-300 text-sm font-semibold hover:bg-emerald-400/5 transition-colors disabled:opacity-50"
          >
            {isRematching ? (
              <div className="size-4 rounded-full border-2 border-emerald-300/30 border-t-emerald-300 animate-spin" />
            ) : (
              <RotateCcw className="size-4" />
            )}
            Chơi lại
          </button>
          {!showFinishConfirm ? (
            <button
              onClick={() => setShowFinishConfirm(true)}
              disabled={isBusy}
              className="relative z-10 opacity-75 w-full flex items-center justify-center gap-2 h-11 rounded-2xl border border-destructive/40 text-destructive text-sm font-semibold hover:bg-destructive/5 transition-colors disabled:opacity-50"
            >
              <LogOut className="size-4" />
              Kết thúc phiên chơi
            </button>
          ) : (
            <div className="rounded-2xl border border-red-400/30 bg-red-500/10 p-4 flex flex-col gap-3">
              <p className="text-sm font-semibold text-red-300 text-center">
                Kết thúc phiên chơi?
              </p>
              <p className="text-xs text-white/60 text-center leading-5">
                Toàn bộ người chơi sẽ bị đưa về trang chủ. Hành động này không
                thể hoàn tác.
              </p>
              <div className="flex gap-2">
                <button
                  onClick={() => setShowFinishConfirm(false)}
                  disabled={isBusy}
                  className="flex-1 h-10 rounded-xl border border-white/20 text-sm font-medium text-white hover:bg-white/10 transition-colors disabled:opacity-50"
                >
                  Hủy
                </button>
                <button
                  onClick={handleFinishSession}
                  disabled={isBusy}
                  className="flex-1 h-10 rounded-xl bg-destructive text-destructive-foreground text-sm font-semibold hover:bg-destructive/90 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isFinishing ? (
                    <div className="size-4 rounded-full border-2 border-destructive-foreground/30 border-t-destructive-foreground animate-spin" />
                  ) : (
                    <LogOut className="size-4" />
                  )}
                  Xác nhận kết thúc
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Dialog chỉnh sửa tên nhân vật */}
      <Dialog open={nameDialogOpen} onOpenChange={setNameDialogOpen}>
        <DialogContent className="rounded-[2rem] border-white/15 bg-[var(--felt-to)] text-white ring-1 ring-inset ring-white/10">
          <DialogHeader>
            <DialogTitle className="text-white">Chỉnh sửa tên nhân vật</DialogTitle>
            <DialogDescription className="text-white/60">
              Sửa tên cho từng nhân vật. Thay đổi sẽ được lưu cho tất cả người
              chơi.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3 max-h-[60vh] overflow-y-auto">
            {players.map((player) => (
              <div key={player.id} className="flex flex-col gap-1">
                <label className="text-xs font-medium text-white/60">
                  {postion[player.orderNo - 1]} - {player.name}
                </label>
                <input
                  type="text"
                  value={nameDrafts[player.id] ?? player.name}
                  maxLength={100}
                  onChange={(e) =>
                    setNameDrafts((prev) => ({
                      ...prev,
                      [player.id]: e.target.value,
                    }))
                  }
                  className="rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-300/40"
                />
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              className="border-white/20 bg-white/10 text-white hover:bg-white/20 hover:text-white"
              onClick={() => setNameDialogOpen(false)}
              disabled={isBusy}
            >
              Hủy
            </Button>
            <Button onClick={saveNames} disabled={isBusy}>
              {isBusy ? "Đang lưu..." : "Lưu"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog chỉnh sửa giáp */}
      <Dialog open={armorDialogOpen} onOpenChange={setArmorDialogOpen}>
        <DialogContent className="rounded-[2rem] border-white/15 bg-[var(--felt-to)] text-white ring-1 ring-inset ring-white/10">
          <DialogHeader>
            <DialogTitle className="text-white">Chỉnh sửa giáp</DialogTitle>
            <DialogDescription className="text-white/60">
              Thêm hoặc sửa điểm giáp (điểm ban đầu) cho từng nhân vật. Thay đổi
              sẽ được lưu cho tất cả người chơi.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3 max-h-[60vh] overflow-y-auto">
            {players.map((player) => (
              <div key={player.id} className="flex flex-col gap-1">
                <label className="text-xs font-medium text-white/60">
                  {postion[player.orderNo - 1]} - {player.name}
                </label>
                <input
                  type="number"
                  value={armorDrafts[player.id] ?? String(player.initialScore ?? 0)}
                  onChange={(e) =>
                    setArmorDrafts((prev) => ({
                      ...prev,
                      [player.id]: e.target.value,
                    }))
                  }
                  className="rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-right text-white focus:outline-none focus:ring-2 focus:ring-amber-300/40"
                />
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              className="border-white/20 bg-white/10 text-white hover:bg-white/20 hover:text-white"
              onClick={() => setArmorDialogOpen(false)}
              disabled={isBusy}
            >
              Hủy
            </Button>
            <Button onClick={saveArmors} disabled={isBusy}>
              {isBusy ? "Đang lưu..." : "Lưu"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={!!kickTarget}
        onOpenChange={(open) => {
          if (!open) setKickTarget(null);
        }}
      >
        <AlertDialogContent className="rounded-[2rem] border-white/15 bg-[var(--felt-to)] text-white ring-1 ring-inset ring-white/10">
          <AlertDialogHeader>
            <AlertDialogTitle>
              Đá {kickTarget?.name} khỏi phòng?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Người này sẽ bị xoá khỏi phòng và quay về màn hình tham gia. Họ
              chỉ có thể vào lại nếu chủ phòng duyệt một yêu cầu mới.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={kickLoadingParticipantId === kickTarget?.id}>Hủy</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={kickLoadingParticipantId === kickTarget?.id}
              onClick={() => kickTarget && handleKick(kickTarget.id)}
            >
              {kickLoadingParticipantId === kickTarget?.id ? (
                <div className="size-4 rounded-full border-2 border-destructive-foreground/30 border-t-destructive-foreground animate-spin" />
              ) : null}
              Đá khỏi phòng
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={rematchOpen} onOpenChange={setRematchOpen}>
        <AlertDialogContent className="rounded-[2rem] border-white/15 bg-[var(--felt-to)] text-white ring-1 ring-inset ring-white/10">
          <AlertDialogHeader>
            <AlertDialogTitle>Chơi lại một phiên mới?</AlertDialogTitle>
            <AlertDialogDescription>
              Một phiên chơi mới sẽ được tạo với cùng luật chơi, cùng tên nhân
              vật và chỗ ngồi, điểm bắt đầu lại từ 0. Mọi thiết bị đang trong
              phòng sẽ được chuyển sang phiên mới. Phiên hiện tại sẽ kết thúc
              và không thể hoàn tác.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isBusy}>Hủy</AlertDialogCancel>
            <AlertDialogAction disabled={isBusy} onClick={handleRematch}>
              {isRematching ? (
                <div className="size-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
              ) : null}
              Chơi lại
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Lightbox
        open={visible}
        close={() => setVisible(false)}
        slides={IMAGE_NAMES.map((name) => ({
          src: `/images/${name}.jpg`,
          imageFit: "cover",
        }))}
        styles={{ slide: { padding: 0 } }}
        plugins={[Zoom]}
        animation={{ zoom: 500 }}
        zoom={{
          maxZoomPixelRatio: 2,
          zoomInMultiplier: 4,
          doubleTapDelay: 300,
          doubleClickDelay: 300,
          doubleClickMaxStops: 2,
          keyboardMoveDistance: 50,
          wheelZoomDistanceFactor: 100,
          pinchZoomDistanceFactor: 100,
          scrollToZoom: true,
        }}
        toolbar={{
          buttons: ["close"],
        }}
      />
    </main>
  );
}
