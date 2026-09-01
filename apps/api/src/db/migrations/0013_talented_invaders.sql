ALTER TABLE "users" DROP CONSTRAINT "users_hotel_id_hotels_id_fk";
--> statement-breakpoint
ALTER TABLE "hotels" ALTER COLUMN "owner_id" SET NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "hotels_owner_id_unique" ON "hotels" USING btree ("owner_id");--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "hotel_id";