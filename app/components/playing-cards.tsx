import type { CSSProperties } from "react";

// ── Thẻ bài CSS thuần (dùng chung cho trang chủ & splash) ────

export function PlayingCard({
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
  const color =
    suit === "♥" || suit === "♦" ? "text-red-600" : "text-neutral-900";
  return (
    <div
      className={`flex h-[7.25rem] w-[4.5rem] flex-col justify-between rounded-2xl bg-gradient-to-br from-white to-neutral-200 p-2 shadow-[0_14px_35px_-8px_rgba(0,0,0,0.55)] ring-1 ring-black/15 ${className}`}
      style={style}
    >
      <span className={`text-xs font-black leading-none ${color}`}>{rank}</span>
      <span className={`self-center text-[1.7rem] leading-none ${color}`}>
        {suit}
      </span>
      <span
        className={`rotate-180 self-end text-xs font-black leading-none ${color}`}
      >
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

export function CardFan() {
  return (
    <div
      aria-hidden
      className="pointer-events-none relative mx-auto mb-3 h-[7.75rem] w-64"
    >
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
