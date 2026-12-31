-- Who signs in to the shop, and with what (BUSINESS_LOGIC §24, owner 2026-12-31). The id is the same hash an order's owner
-- holds. No foreign key from the orders: the version running while this is applied does not write here yet.
CREATE TYPE "ShopSignIn" AS ENUM ('GOOGLE', 'APPLE');

CREATE TABLE "shop_shoppers" (
    "id" TEXT NOT NULL,
    "sign_in" "ShopSignIn" NOT NULL,
    "email" TEXT,
    "name" TEXT,
    "first_seen_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shop_shoppers_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "shop_shoppers_last_seen_at_idx" ON "shop_shoppers"("last_seen_at");
