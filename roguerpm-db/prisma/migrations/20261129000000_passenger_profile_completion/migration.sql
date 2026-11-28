-- Persist explicit completion of the passenger profile without changing existing accounts.
ALTER TABLE "users"
ADD COLUMN "profile_completed_at" TIMESTAMPTZ(3);

-- The existing username constraint is case-sensitive. This functional index
-- makes the normalized username unique even under concurrent profile claims.
CREATE UNIQUE INDEX "users_username_lower_key"
ON "users" (LOWER("username"));
