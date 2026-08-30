CREATE INDEX "users_created_id" ON "users" USING btree ("created_at","id");--> statement-breakpoint
CREATE INDEX "hotels_created_id" ON "hotels" USING btree ("created_at","id");--> statement-breakpoint
CREATE INDEX "rooms_hotel_created_id" ON "rooms" USING btree ("hotel_id","created_at","id");