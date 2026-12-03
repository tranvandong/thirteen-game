"use client";

import { useEffect, useState } from "react";
import type { Route } from "./+types/session.create";
import { db } from "~/db/client.server";
import { sessions } from "~/db/schema/sessions";
import { gameConfigs } from "~/db/schema/game-configs";
import { players as playersSchema } from "~/db/schema/players";
import { participants } from "~/db/schema/participants";
import { Form, redirect, useNavigation } from "react-router";
import { eq } from "drizzle-orm";
import { Link } from "react-router";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { Badge } from "~/components/ui/badge";
import { Separator } from "~/components/ui/separator";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "~/components/ui/collapsible";
import {
  ChevronDown,
  ChevronLeft,
  Users,
  Trophy,
  Settings,
  Play,
  Spade,
  Flame,
  Sparkles,
  PiggyBank,
  Swords,
  Crown,
  Zap,
  Target,
  Loader2,
} from "lucide-react";
import { getOrCreateFingerprint } from "~/helpers/fingerprint.helper";
import { playerDevices } from "~/db/schema";

// ── Helpers ──────────────────────────────────────────────────

/** Tạo mã phòng ngẫu nhiên dạng XXXX-XXXX */
function generateSessionCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const part = () =>
    Array.from({ length: 4 }, () =>
      chars.charAt(Math.floor(Math.random() * chars.length)),
    ).join("");
  return `${part()}-${part()}`;
}

/** Parse số nguyên từ FormData, fallback về giá trị mặc định nếu không hợp lệ */
function parseIntField(data: FormData, key: string, fallback: number): number {
  const val = parseInt(data.get(key) as string);
  return isNaN(val) ? fallback : val;
}

/** Thẻ kính mờ dùng chung cho các panel trên nền nhung xanh */
const PANEL_CLASS =
  "overflow-hidden rounded-3xl border border-white/15 bg-black/30 shadow-xl shadow-black/30 ring-1 ring-inset ring-white/10 backdrop-blur-md dark:bg-black/50";

// ── Server Action ─────────────────────────────────────────────

export async function action({ request }: Route.ActionArgs) {
  const data = await request.formData();

  // ── 1. Đọc dữ liệu từ form ──────────────────────────────
  const ownerName = (data.get("ownerName") as string)?.trim();
  const playerNames = [1, 2, 3, 4].map((i) =>
    (data.get(`player${i}`) as string)?.trim(),
  );

  // Validate cơ bản ở server
  if (!ownerName || playerNames.some((n) => !n)) {
    return { error: "Vui long dien day du thong tin" };
  }

  const thirdPlaceScore = parseIntField(data, "thirdPlaceScore", -2);

  const gameConfigValues = {
    firstPlaceScore: parseIntField(data, "firstPlaceScore", 3),
    secondPlaceScore: parseIntField(data, "secondPlaceScore", 2),
    thirdPlaceScore,
    fourthPlaceScore: parseIntField(data, "fourthPlaceScore", -3),
    redPigScore: parseIntField(data, "redPigScore", 3),
    blackPigScore: parseIntField(data, "blackPigScore", 2),
    tripleScore: parseIntField(data, "tripleScore", 20),
    khapScore: parseIntField(data, "khapScore", 1),
    khapLimit: parseIntField(data, "khapLimit", 10),
    sanhScore: parseIntField(data, "sanhScore", 1),
    sanhLimit: parseIntField(data, "sanhLimit", 10),
    scoreMultiplier: parseIntField(data, "scoreMultiplier", 3),
    // Phạt người ngoài khi nhốt 2 victim: mặc định lấy |thirdPlaceScore|
    nhotBystanderPenalty: parseIntField(
      data,
      "nhotPenalty",
      Math.abs(thirdPlaceScore),
    ),
  };

  // ── 2. Tạo tất cả trong một transaction ─────────────────
  try {
    const result = await db.transaction(async (tx) => {
      // 2a. Tạo session với mã phòng duy nhất
      let sessionCode = generateSessionCode();
      // Đảm bảo code chưa tồn tại (cực kỳ hiếm xảy ra)
      const existing = await tx
        .select({ id: sessions.id })
        .from(sessions)
        .where(eq(sessions.code, sessionCode))
        .limit(1);
      if (existing.length > 0) {
        sessionCode = generateSessionCode();
      }

      const [session] = await tx
        .insert(sessions)
        .values({
          code: sessionCode,
          status: "active",
        })
        .returning();

      // 2b. Tạo participant cho chủ phòng (role = "owner")
      const [owner] = await tx
        .insert(participants)
        .values({
          sessionId: session.id,
          displayName: ownerName,
          role: "owner",
        })
        .returning();

      // 2c. Cập nhật ownerParticipantId vào session
      await tx
        .update(sessions)
        .set({ ownerParticipantId: owner.id })
        .where(eq(sessions.id, session.id));

      // 2d. Lưu game config
      await tx.insert(gameConfigs).values({
        sessionId: session.id,
        ...gameConfigValues,
      });

      // 2e. Tạo 4 players theo thứ tự
      await tx.insert(playersSchema).values(
        playerNames.map((name, idx) => ({
          sessionId: session.id,
          name,
          orderNo: idx + 1,
        })),
      );

      await tx.insert(playerDevices).values({
        sessionId: session.id,
        participantId: owner.id,
        fingerprint: data.get("fingerprint") as string,
        platform: "anonymous",
      });

      return {
        sessionCode: session.code,
        sessionId: session.id,
        ownerId: owner.id,
      };
    });

    // 3. Redirect sang trang chờ của session
    // Truyền ownerId qua cookie/session storage tuỳ auth strategy của bạn
    throw redirect(`/session/${result.sessionCode}`);
  } catch (err) {
    // re-throw redirects
    if (err instanceof Response) throw err;

    console.error("[CreateSession] Transaction failed:", err);
    return { error: "Khong the tao phong. Vui long thu lai." };
  }
}

// ── Meta ──────────────────────────────────────────────────────

export function meta({}: Route.MetaArgs) {
  return [{ title: "Tạo phòng chơi - Thirteen Game" }];
}

// ── Score preview helper ──────────────────────────────────────

const RANK_LABELS = ["Nhất", "Nhì", "Ba", "Tư"];
const RANK_COLORS = [
  "from-yellow-300 to-amber-500 text-amber-950",
  "from-emerald-300 to-emerald-500 text-emerald-950",
  "from-slate-200 to-slate-400 text-slate-950",
  "from-rose-300 to-red-500 text-white",
];

// ── Number stepper component ──────────────────────────────────

function ScoreInput({
  id,
  label,
  name,
  value,
  onChange,
  hint,
}: {
  id: string;
  label: string;
  name: string;
  value: number;
  onChange: (v: number) => void;
  hint?: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id} className="text-xs font-semibold text-white/70">
          {label}
        </Label>
        {hint && <span className="text-[11px] text-white/45">{hint}</span>}
      </div>
      <div className="flex items-center rounded-2xl border border-white/15 bg-white/[0.07] p-1 ring-1 ring-inset ring-white/5">
        <button
          type="button"
          onClick={() => onChange(value - 1)}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/10 text-lg font-bold text-white transition hover:bg-white/20 active:scale-95"
        >
          −
        </button>
        <Input
          id={id}
          type="number"
          name={name}
          value={value}
          onChange={(e) => onChange(parseInt(e.target.value) || 0)}
          className="h-8 rounded-none border-0 bg-transparent px-2 text-center font-black text-white [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
        />
        <button
          type="button"
          onClick={() => onChange(value + 1)}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/10 text-lg font-bold text-white transition hover:bg-white/20 active:scale-95"
        >
          +
        </button>
      </div>
    </div>
  );
}

function PlayerRow({
  index,
  value,
  error,
  onChange,
}: {
  index: number;
  value: string;
  error?: string;
  onChange: (value: string) => void;
}) {
  return (
    <div
      className={`group relative flex items-center gap-3 rounded-2xl border px-3 py-2.5 transition-colors ${
        error
          ? "border-red-400/50 bg-red-500/10"
          : "border-white/15 bg-white/[0.06] hover:border-amber-300/40 hover:bg-white/10"
      }`}
    >
      <div
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br text-sm font-black shadow-sm ${RANK_COLORS[index]}`}
      >
        {index + 1}
      </div>

      <Input
        id={`player${index + 1}`}
        name={`player${index + 1}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={`Tên người chơi ${index + 1}`}
        className="min-w-0 border-0 bg-transparent px-0 text-base font-semibold text-white shadow-none ring-0 placeholder:font-medium placeholder:text-white/35 focus-visible:ring-0"
      />

      {error && (
        <span className="absolute right-3 top-3 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-[10px] font-bold text-white">
          !
        </span>
      )}
    </div>
  );
}

// ── Page Component ────────────────────────────────────────────

export default function CreateSession() {
  const [formData, setFormData] = useState({
    ownerName: "Chu Phong",
    player1: "ATien",
    player2: "XTien",
    player3: "Dong",
    player4: "Vu",
    firstPlaceScore: 3,
    secondPlaceScore: 2,
    thirdPlaceScore: -2,
    fourthPlaceScore: -3,
    redPigScore: 3,
    blackPigScore: 2,
    tripleScore: 20,
    khapScore: 1,
    khapLimit: 10,
    sanhScore: 1,
    sanhLimit: 10,
    scoreMultiplier: 3,
    nhotPenalty: 2,
    fingerprint: "",
  });

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isAdvancedOpen, setIsAdvancedOpen] = useState(false);
  const navigation = useNavigation();
  const isSubmitting = navigation.state !== "idle";

  const set = (key: keyof typeof formData, val: string | number) =>
    setFormData((prev) => ({ ...prev, [key]: val }));

  // Client-side validation chạy trước khi submit
  const validateForm = () => {
    const errs: Record<string, string> = {};
    if (!formData.ownerName.trim())
      errs.ownerName = "Vui lòng nhập tên chủ phòng";
    for (let i = 1; i <= 4; i++) {
      const v = formData[`player${i}` as keyof typeof formData] as string;
      if (!v?.trim()) errs[`player${i}`] = `Vui lòng nhập tên người chơi ${i}`;
    }
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  useEffect(() => {
    async function checkFingerprint() {
      const fingerprint = await getOrCreateFingerprint();
      setFormData((p) => ({ ...p, fingerprint }));
    }
    checkFingerprint();
  }, []);

  const rankScores = [
    formData.firstPlaceScore,
    formData.secondPlaceScore,
    formData.thirdPlaceScore,
    formData.fourthPlaceScore,
  ];

  return (
    <div className="relative min-h-dvh overflow-hidden pb-28">
      {/* ── Nền nhung bàn xanh Tiến Lên ── */}
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute inset-0 bg-[radial-gradient(130%_100%_at_50%_0%,var(--felt-from)_0%,var(--felt-mid)_45%,var(--felt-to)_100%)]" />
        <div className="absolute right-[-8%] top-[28%] h-80 w-80 rounded-full bg-amber-400/10 blur-3xl" />
        <div className="absolute inset-x-0 bottom-0 h-64 bg-gradient-to-t from-black/50 to-transparent" />
        <span className="absolute left-[3%] top-[14%] text-[7rem] font-black leading-none text-white/[0.04]">
          ♠
        </span>
        <span className="absolute right-[4%] top-[8%] rotate-12 text-[5rem] font-black leading-none text-white/[0.04]">
          ♥
        </span>
        <span className="absolute bottom-[18%] left-[5%] -rotate-12 text-[6rem] font-black leading-none text-white/[0.04]">
          ♦
        </span>
      </div>

      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-black/35 backdrop-blur-xl">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
          <Link
            to="/"
            className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white/10 text-white ring-1 ring-white/15 transition hover:bg-white/20 active:scale-95"
          >
            <ChevronLeft className="size-5" />
          </Link>
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-b from-amber-300 to-amber-500 text-amber-950 shadow-lg shadow-amber-500/25 ring-1 ring-amber-200/40">
            <Spade className="size-5" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-base font-black uppercase tracking-wide text-white">
              Tạo phòng chơi
            </h1>
            <p className="truncate text-xs text-white/60">
              Thiết lập luật và người chơi cho ván mới
            </p>
          </div>
        </div>
      </header>

      <main className="relative mx-auto grid max-w-3xl gap-4 px-4 py-5">
        {/* Hero */}
        <section className="relative overflow-hidden rounded-3xl border border-amber-300/25 bg-gradient-to-br from-emerald-800/70 via-emerald-900/60 to-emerald-950/70 p-5 shadow-2xl shadow-black/40 ring-1 ring-inset ring-white/10 backdrop-blur-md dark:from-emerald-950/70 dark:via-emerald-950/60 dark:to-black/70">
          <div className="absolute -right-12 -top-12 h-36 w-36 rounded-full bg-amber-400/15 blur-3xl" />
          <div className="absolute -bottom-14 -left-10 h-32 w-32 rounded-full bg-emerald-400/10 blur-3xl" />
          <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative">
              <div className="mb-2 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.22em] text-amber-300">
                <Zap className="size-4" />
                Thirteen Game
              </div>
              <h2 className="text-2xl font-black uppercase tracking-tight text-white drop-shadow-[0_3px_8px_rgba(0,0,0,0.45)]">
                Tạo bàn chơi mới
              </h2>
              <p className="mt-1.5 max-w-md text-sm leading-6 text-emerald-50/80">
                Nhập tên người chơi và luật điểm. Sau khi tạo, bạn sẽ nhận được
                mã phòng để chia sẻ cho mọi người cùng tham gia.
              </p>
            </div>
            <div className="relative flex shrink-0 items-center gap-3 rounded-2xl bg-amber-400/15 p-4 ring-1 ring-amber-300/30">
              <Crown className="size-7 text-amber-300" />
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-amber-300/80">
                  Chủ phòng
                </p>
                <p className="text-sm font-black text-white">
                  {formData.ownerName || "—"}
                </p>
              </div>
            </div>
          </div>
        </section>

        <Form
          id="create-form"
          method="post"
          onSubmit={(e) => {
            if (!validateForm()) {
              e.preventDefault();
            }
          }}
          className="flex flex-col gap-4"
          aria-busy={isSubmitting}
        >
          {/* ── Chủ phòng ─────────────────────────────────── */}
          <Card className={PANEL_CLASS}>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base text-white">
                <div className="flex h-8 w-8 items-center justify-center rounded-2xl bg-amber-400/15 text-amber-300">
                  <Spade className="size-4" />
                </div>
                Thông tin chủ phòng
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex flex-col gap-1.5">
                <Label
                  htmlFor="ownerName"
                  className="text-xs font-semibold text-white/70"
                >
                  Tên của bạn
                </Label>
                <Input
                  id="ownerName"
                  name="ownerName"
                  value={formData.ownerName}
                  onChange={(e) => {
                    set("ownerName", e.target.value);
                    if (errors.ownerName)
                      setErrors((p) => ({ ...p, ownerName: "" }));
                  }}
                  placeholder="Nhập tên của bạn"
                  className={`h-11 rounded-2xl border-white/20 bg-white/10 text-white placeholder:text-white/35 focus-visible:border-amber-300/60 focus-visible:ring-amber-300/30 ${
                    errors.ownerName ? "border-red-400 aria-invalid:border-red-400" : ""
                  }`}
                />
                {errors.ownerName && (
                  <p className="text-xs font-semibold text-red-300">
                    {errors.ownerName}
                  </p>
                )}
              </div>
            </CardContent>
          </Card>

          {/* ── Người chơi ────────────────────────────────── */}
          <Card className={PANEL_CLASS}>
            <CardHeader className="pb-3">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-2xl bg-emerald-400/15 text-emerald-300">
                  <Users className="size-4" />
                </div>
                <CardTitle className="text-base text-white">Người chơi</CardTitle>
                <Badge className="ml-auto rounded-full border border-amber-300/30 bg-amber-400/15 text-[11px] font-bold text-amber-300">
                  4 người
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="grid gap-2">
              {[0, 1, 2, 3].map((i) => (
                <PlayerRow
                  key={i}
                  index={i}
                  value={
                    formData[
                      `player${i + 1}` as keyof typeof formData
                    ] as string
                  }
                  error={errors[`player${i + 1}`]}
                  onChange={(value) => {
                    set(`player${i + 1}` as keyof typeof formData, value);
                    if (errors[`player${i + 1}`]) {
                      setErrors((p) => ({
                        ...p,
                        [`player${i + 1}`]: "",
                      }));
                    }
                  }}
                />
              ))}
            </CardContent>
          </Card>

          {/* ── Điểm hạng ─────────────────────────────────── */}
          <Card className={PANEL_CLASS}>
            <CardHeader className="pb-3">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-2xl bg-amber-400/15 text-amber-300">
                  <Trophy className="size-4" />
                </div>
                <CardTitle className="text-base text-white">Điểm hạng</CardTitle>
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="grid grid-cols-4 gap-2 rounded-3xl border border-white/15 bg-white/[0.05] p-2">
                {rankScores.map((score, i) => (
                  <div
                    key={i}
                    className={`flex min-h-20 flex-col items-center justify-center rounded-2xl bg-gradient-to-br px-2 py-2 shadow-md ${RANK_COLORS[i]}`}
                  >
                    <span className="text-[10px] font-bold uppercase tracking-wide opacity-75">
                      Hạng {RANK_LABELS[i]}
                    </span>
                    <span className="mt-1 text-xl font-black">
                      {score > 0 ? `+${score}` : score}
                    </span>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <ScoreInput
                  id="firstPlaceScore"
                  label="Hạng nhất"
                  name="firstPlaceScore"
                  value={formData.firstPlaceScore}
                  onChange={(v) =>
                    setFormData((p) => ({
                      ...p,
                      firstPlaceScore: v,
                      fourthPlaceScore:
                        p.fourthPlaceScore === -p.firstPlaceScore
                          ? -v
                          : p.fourthPlaceScore,
                    }))
                  }
                />
                <ScoreInput
                  id="secondPlaceScore"
                  label="Hạng nhì"
                  name="secondPlaceScore"
                  value={formData.secondPlaceScore}
                  onChange={(v) => set("secondPlaceScore", v)}
                />
                <ScoreInput
                  id="thirdPlaceScore"
                  label="Hạng ba"
                  name="thirdPlaceScore"
                  value={formData.thirdPlaceScore}
                  onChange={(v) => set("thirdPlaceScore", v)}
                />
                <ScoreInput
                  id="fourthPlaceScore"
                  label="Hạng tư"
                  name="fourthPlaceScore"
                  value={formData.fourthPlaceScore}
                  onChange={(v) => set("fourthPlaceScore", v)}
                />
              </div>
            </CardContent>
          </Card>

          {/* ── Cài đặt nâng cao ──────────────────────────── */}
          <Collapsible open={isAdvancedOpen} onOpenChange={setIsAdvancedOpen}>
            <Card className={PANEL_CLASS}>
              <CollapsibleTrigger asChild>
                <CardHeader className="cursor-pointer pb-3 transition-colors hover:bg-white/[0.06] active:bg-white/10">
                  <CardTitle className="flex items-center justify-between text-base text-white">
                    <span className="flex items-center gap-2">
                      <div className="flex h-8 w-8 items-center justify-center rounded-2xl bg-white/10 text-white/70">
                        <Settings className="size-4" />
                      </div>
                      Cài đặt nâng cao
                    </span>
                    <ChevronDown
                      className={`size-4 text-white/60 transition-transform duration-200 ${
                        isAdvancedOpen ? "rotate-180" : ""
                      }`}
                    />
                  </CardTitle>
                </CardHeader>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <CardContent className="flex flex-col gap-5 pt-0">
                  {/* Heo */}
                  <div className="flex flex-col gap-3 rounded-3xl border border-white/10 bg-white/[0.05] p-4">
                    <div className="flex items-center gap-2">
                      <PiggyBank className="size-4 text-red-400" />
                      <p className="text-xs font-bold uppercase tracking-[0.18em] text-white/70">
                        Điểm heo
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <ScoreInput
                        id="redPigScore"
                        label="Heo đỏ"
                        name="redPigScore"
                        hint="đ/người"
                        value={formData.redPigScore}
                        onChange={(v) => set("redPigScore", v)}
                      />
                      <ScoreInput
                        id="blackPigScore"
                        label="Heo đen"
                        name="blackPigScore"
                        hint="đ/người"
                        value={formData.blackPigScore}
                        onChange={(v) => set("blackPigScore", v)}
                      />
                    </div>
                  </div>

                  <Separator className="bg-white/10" />

                  {/* Khạp */}
                  <div className="flex flex-col gap-3 rounded-3xl border border-white/10 bg-white/[0.05] p-4">
                    <div className="flex items-center gap-2">
                      <Flame className="size-4 text-emerald-300" />
                      <p className="text-xs font-bold uppercase tracking-[0.18em] text-white/70">
                        Điểm khạp
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <ScoreInput
                        id="khapScore"
                        label="Điểm/khạp"
                        name="khapScore"
                        hint="đ/người"
                        value={formData.khapScore}
                        onChange={(v) => set("khapScore", v)}
                      />
                      <ScoreInput
                        id="khapLimit"
                        label="Giới hạn"
                        name="khapLimit"
                        hint="ván"
                        value={formData.khapLimit}
                        onChange={(v) => set("khapLimit", v)}
                      />
                    </div>
                    <div className="flex gap-2 rounded-2xl bg-emerald-500/10 p-3 text-xs leading-5 text-emerald-50/75 ring-1 ring-emerald-300/20">
                      <Flame className="size-4 shrink-0 text-emerald-300" />
                      <span>
                        Mỗi khạp tích lũy, người thắng nhận{" "}
                        <strong className="font-black text-emerald-300">
                          {formData.khapScore * 3}đ
                        </strong>
                        , 3 người còn lại mỗi người mất{" "}
                        <strong className="font-black text-emerald-300">
                          {formData.khapScore}đ
                        </strong>
                        . Tối đa {formData.khapLimit} ván.
                      </span>
                    </div>
                  </div>

                  <Separator className="bg-white/10" />

                  {/* Sảnh */}
                  <div className="flex flex-col gap-3 rounded-3xl border border-white/10 bg-white/[0.05] p-4">
                    <div className="flex items-center gap-2">
                      <Sparkles className="size-4 text-amber-300" />
                      <p className="text-xs font-bold uppercase tracking-[0.18em] text-white/70">
                        Điểm sảnh
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <ScoreInput
                        id="sanhScore"
                        label="Điểm/sảnh"
                        name="sanhScore"
                        hint="đ/người"
                        value={formData.sanhScore}
                        onChange={(v) => set("sanhScore", v)}
                      />
                      <ScoreInput
                        id="sanhLimit"
                        label="Giới hạn"
                        name="sanhLimit"
                        hint="ván"
                        value={formData.sanhLimit}
                        onChange={(v) => set("sanhLimit", v)}
                      />
                    </div>
                    <div className="flex gap-2 rounded-2xl bg-amber-400/10 p-3 text-xs leading-5 text-amber-50/75 ring-1 ring-amber-300/20">
                      <Sparkles className="size-4 shrink-0 text-amber-300" />
                      <span>
                        Mỗi sảnh tích lũy, người thắng nhận{" "}
                        <strong className="font-black text-amber-300">
                          {formData.sanhScore * 3}đ
                        </strong>
                        , 3 người còn lại mỗi người mất{" "}
                        <strong className="font-black text-amber-300">
                          {formData.sanhScore}đ
                        </strong>
                        . Tối đa {formData.sanhLimit} ván.
                      </span>
                    </div>
                  </div>

                  <Separator className="bg-white/10" />

                  {/* Nhốt */}
                  <div className="flex flex-col gap-3 rounded-3xl border border-white/10 bg-white/[0.05] p-4">
                    <div className="flex items-center gap-2">
                      <Swords className="size-4 text-rose-300" />
                      <p className="text-xs font-bold uppercase tracking-[0.18em] text-white/70">
                        Nhốt bài
                      </p>
                    </div>
                    <ScoreInput
                      id="nhotPenalty"
                      label="Phạt người ngoài"
                      name="nhotPenalty"
                      hint="đ cố định"
                      value={formData.nhotPenalty}
                      onChange={(v) => set("nhotPenalty", v)}
                    />
                    <div className="flex gap-2 rounded-2xl bg-rose-500/10 p-3 text-xs leading-5 text-rose-50/75 ring-1 ring-rose-300/20">
                      <Target className="size-4 shrink-0 text-rose-300" />
                      <span>
                        Khi nhốt 2 người, người còn lại bị phạt{" "}
                        <strong className="font-black text-rose-300">
                          {formData.nhotPenalty}đ
                        </strong>{" "}
                        cố định.
                      </span>
                    </div>
                  </div>

                  <Separator className="bg-white/10" />

                  {/* Hệ số điểm */}
                  <div className="flex flex-col gap-3 rounded-3xl border border-white/10 bg-white/[0.05] p-4">
                    <div className="flex items-center gap-2">
                      <Zap className="size-4 text-amber-300" />
                      <p className="text-xs font-bold uppercase tracking-[0.18em] text-white/70">
                        Hệ số điểm
                      </p>
                    </div>
                    <ScoreInput
                      id="scoreMultiplier"
                      label="Hệ số nhân"
                      name="scoreMultiplier"
                      hint="x điểm"
                      value={formData.scoreMultiplier}
                      onChange={(v) => set("scoreMultiplier", v)}
                    />
                    <div className="flex gap-2 rounded-2xl bg-amber-400/10 p-3 text-xs leading-5 text-amber-50/75 ring-1 ring-amber-300/20">
                      <Zap className="size-4 shrink-0 text-amber-300" />
                      <span>
                        Điểm tổng hiển thị được nhân với hệ số{" "}
                        <strong className="font-black text-amber-300">
                          x{formData.scoreMultiplier}
                        </strong>
                        . Mặc định x3.
                      </span>
                    </div>
                  </div>
                </CardContent>
              </CollapsibleContent>
            </Card>
          </Collapsible>
          <input
            type="hidden"
            name="fingerprint"
            value={formData.fingerprint}
          />
        </Form>
      </main>

      {/* Fixed Bottom */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-black/40 p-4 backdrop-blur-xl">
        <Button
          type="submit"
          form="create-form"
          className="mx-auto flex h-13 w-full max-w-3xl gap-2 rounded-2xl border-2 border-emerald-300/40 bg-gradient-to-b from-emerald-500 to-emerald-700 text-base font-black uppercase tracking-wide text-white shadow-[0_14px_40px_-10px_rgba(16,185,129,0.7)] ring-1 ring-inset ring-white/25 hover:from-emerald-400 hover:to-emerald-600"
          size="lg"
          disabled={isSubmitting}
        >
          {isSubmitting ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Play className="size-4" />
          )}
          {isSubmitting
            ? "Đang tạo phòng..."
            : "Tạo phòng và bắt đầu chơi"}
        </Button>
      </div>
    </div>
  );
}
