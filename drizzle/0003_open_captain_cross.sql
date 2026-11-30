CREATE TYPE "public"."session_status" AS ENUM('active', 'finished');--> statement-breakpoint
CREATE TYPE "public"."player_device_status" AS ENUM('active', 'left');--> statement-breakpoint
CREATE TABLE "player_devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"participant_id" uuid NOT NULL,
	"fingerprint" varchar(255) NOT NULL,
	"push_token" text,
	"platform" varchar(20) NOT NULL,
	"status" "player_device_status" DEFAULT 'active' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "uq_player_devices_fingerprint" UNIQUE("session_id","fingerprint")
);
--> statement-breakpoint
CREATE TABLE "participant_players" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"participant_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "uq_participant_players_participant" UNIQUE("session_id","participant_id"),
	CONSTRAINT "uq_participant_players_player" UNIQUE("session_id","player_id")
);
--> statement-breakpoint
ALTER TABLE "sessions" ALTER COLUMN "status" SET DEFAULT 'active';--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "paused" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "game_configs" ADD COLUMN "score_multiplier" integer DEFAULT 3 NOT NULL;--> statement-breakpoint
ALTER TABLE "game_configs" ADD COLUMN "nhot_bystander_penalty" integer DEFAULT 2 NOT NULL;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "initial_score" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "rounds" ADD COLUMN "accumulated_khap" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "rounds" ADD COLUMN "accumulated_sanh" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "rounds" ADD COLUMN "had_khap" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "rounds" ADD COLUMN "had_sanh" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "rounds" ADD COLUMN "had_nhot" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "round_results" ADD COLUMN "created_at" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "player_devices" ADD CONSTRAINT "player_devices_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_devices" ADD CONSTRAINT "player_devices_participant_id_participants_id_fk" FOREIGN KEY ("participant_id") REFERENCES "public"."participants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "participant_players" ADD CONSTRAINT "participant_players_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "participant_players" ADD CONSTRAINT "participant_players_participant_id_participants_id_fk" FOREIGN KEY ("participant_id") REFERENCES "public"."participants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "participant_players" ADD CONSTRAINT "participant_players_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;