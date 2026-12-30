CREATE TABLE "portal_account" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "portal_account_provider_unique" UNIQUE("provider_id","account_id")
);
--> statement-breakpoint
CREATE TABLE "portal_application" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cycle_id" text NOT NULL,
	"user_id" text NOT NULL,
	"applicant_name" text NOT NULL,
	"applicant_email" text NOT NULL,
	"answers" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"submitted_answers" jsonb,
	"submitted_form" jsonb,
	"submitted_at" timestamp with time zone,
	"stage" text DEFAULT 'applied' NOT NULL,
	"released_stage" text,
	"released_at" timestamp with time zone,
	"version" integer DEFAULT 0 NOT NULL,
	"saved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "portal_application_cycle_user_unique" UNIQUE("cycle_id","user_id"),
	CONSTRAINT "portal_application_stage_check" CHECK ("portal_application"."stage" in ('applied', 'coffeeChat', 'finalRound', 'accepted', 'waitlisted', 'rejected')),
	CONSTRAINT "portal_application_released_stage_check" CHECK ("portal_application"."released_stage" in ('applied', 'coffeeChat', 'finalRound', 'accepted', 'waitlisted', 'rejected')),
	CONSTRAINT "portal_application_submitted_check" CHECK (("portal_application"."submitted_at" is null) = ("portal_application"."submitted_answers" is null) and ("portal_application"."submitted_at" is null) = ("portal_application"."submitted_form" is null))
);
--> statement-breakpoint
CREATE TABLE "portal_email" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"to" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"error" text,
	"attempted_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "portal_email_application_kind_unique" UNIQUE("application_id","kind"),
	CONSTRAINT "portal_email_status_check" CHECK ("portal_email"."status" in ('queued', 'sending', 'sent', 'failed', 'unknown', 'skipped')),
	CONSTRAINT "portal_email_kind_check" CHECK ("portal_email"."kind" in ('received', 'update:applied', 'update:coffeeChat', 'update:finalRound', 'update:accepted', 'update:waitlisted', 'update:rejected'))
);
--> statement-breakpoint
CREATE TABLE "portal_event" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid,
	"actor" text NOT NULL,
	"type" text NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "portal_file" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" text NOT NULL,
	"application_id" uuid NOT NULL,
	"question_key" text NOT NULL,
	"pathname" text NOT NULL,
	"filename" text NOT NULL,
	"content_type" text NOT NULL,
	"size" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "portal_file_pathname_unique" UNIQUE("pathname")
);
--> statement-breakpoint
CREATE TABLE "portal_officer" (
	"email" text PRIMARY KEY NOT NULL,
	"role" text NOT NULL,
	"name" text,
	"added_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "portal_officer_role_check" CHECK ("portal_officer"."role" in ('admin', 'reviewer')),
	CONSTRAINT "portal_officer_email_check" CHECK ("portal_officer"."email" = lower("portal_officer"."email"))
);
--> statement-breakpoint
CREATE TABLE "portal_review" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"reviewer_email" text NOT NULL,
	"reviewer_name" text NOT NULL,
	"round" text NOT NULL,
	"score" smallint,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "portal_review_reviewer_round_unique" UNIQUE("application_id","reviewer_email","round"),
	CONSTRAINT "portal_review_round_check" CHECK ("portal_review"."round" in ('application', 'coffeeChat', 'finalRound')),
	CONSTRAINT "portal_review_score_check" CHECK ("portal_review"."score" between 1 and 5)
);
--> statement-breakpoint
CREATE TABLE "portal_session" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"token" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "portal_session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "portal_user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "portal_user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "portal_verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "portal_account" ADD CONSTRAINT "portal_account_user_id_portal_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."portal_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_application" ADD CONSTRAINT "portal_application_user_id_portal_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."portal_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_email" ADD CONSTRAINT "portal_email_application_id_portal_application_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."portal_application"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_event" ADD CONSTRAINT "portal_event_application_id_portal_application_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."portal_application"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_file" ADD CONSTRAINT "portal_file_owner_user_id_portal_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."portal_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_file" ADD CONSTRAINT "portal_file_application_id_portal_application_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."portal_application"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_review" ADD CONSTRAINT "portal_review_application_id_portal_application_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."portal_application"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_session" ADD CONSTRAINT "portal_session_user_id_portal_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."portal_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "portal_account_user_idx" ON "portal_account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "portal_application_user_idx" ON "portal_application" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "portal_event_application_idx" ON "portal_event" USING btree ("application_id","created_at");--> statement-breakpoint
CREATE INDEX "portal_file_owner_idx" ON "portal_file" USING btree ("owner_user_id");--> statement-breakpoint
CREATE INDEX "portal_file_application_idx" ON "portal_file" USING btree ("application_id");--> statement-breakpoint
CREATE INDEX "portal_session_user_idx" ON "portal_session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "portal_verification_identifier_idx" ON "portal_verification" USING btree ("identifier");