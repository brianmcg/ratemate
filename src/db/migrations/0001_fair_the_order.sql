CREATE TABLE "rooms" (
	"id" serial PRIMARY KEY NOT NULL,
	"number" integer NOT NULL,
	"beds" integer NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
