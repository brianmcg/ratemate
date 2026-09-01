-- Backfills hotels.owner_id from the current users.hotel_id, before that
-- column is dropped in the next migration. Users without a hotel, and hotels
-- somehow already carrying an owner_id, are left untouched.
UPDATE "hotels"
SET "owner_id" = "users"."id"
FROM "users"
WHERE "users"."hotel_id" = "hotels"."id"
  AND "hotels"."owner_id" IS NULL;
