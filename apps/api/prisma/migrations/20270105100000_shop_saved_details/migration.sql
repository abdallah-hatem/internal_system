-- The delivery details someone signed in to the shop keeps in their account for the next order (BUSINESS_LOGIC §24, owner
-- 2026-12-31). One set a person, gone with the person. Only adds: the version running while this is applied never reads it.
CREATE TABLE "shop_saved_details" (
    "shopper_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "governorate" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "address_line" TEXT NOT NULL,
    "address_notes" TEXT,
    "delivery_latitude" DOUBLE PRECISION,
    "delivery_longitude" DOUBLE PRECISION,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "shop_saved_details_pkey" PRIMARY KEY ("shopper_id"),
    CONSTRAINT "shop_saved_details_shopper_id_fkey" FOREIGN KEY ("shopper_id") REFERENCES "shop_shoppers"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
