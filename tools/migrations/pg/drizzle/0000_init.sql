CREATE TABLE "app_meta" (
	"key" text PRIMARY KEY NOT NULL,
	"value" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vectors" (
	"id" bigint PRIMARY KEY NOT NULL,
	"e" vector NOT NULL
);
