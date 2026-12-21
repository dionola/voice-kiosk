CREATE TABLE "shifts" (
	"id" text PRIMARY KEY NOT NULL,
	"branch_id" text NOT NULL,
	"opened_at" timestamp with time zone NOT NULL,
	"opened_by" text NOT NULL,
	"opening_float" integer DEFAULT 0 NOT NULL,
	"closed_at" timestamp with time zone,
	"closed_by" text,
	"counted_cash" integer,
	"expected_cash" integer,
	"variance" integer,
	"status" text DEFAULT 'open' NOT NULL
);
--> statement-breakpoint
CREATE INDEX "shifts_branch_status_idx" ON "shifts" USING btree ("branch_id","status");