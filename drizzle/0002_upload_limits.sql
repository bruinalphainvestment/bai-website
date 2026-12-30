CREATE TABLE "portal_transfer" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"user_id" text,
	"size" integer NOT NULL,
	"pathname" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "portal_transfer_kind_check" CHECK ("portal_transfer"."kind" in ('upload', 'download'))
);
--> statement-breakpoint
ALTER TABLE "portal_email" ADD COLUMN "queued_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "portal_transfer" ADD CONSTRAINT "portal_transfer_user_id_portal_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."portal_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "portal_transfer_created_idx" ON "portal_transfer" USING btree ("created_at");