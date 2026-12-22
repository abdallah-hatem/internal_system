-- A switch per category for the shop (BUSINESS_LOGIC §24, owner 2026-12-22). On for every category there is, so nothing
-- on the shop changes by applying this.
ALTER TABLE "categories" ADD COLUMN "shown_in_shop" BOOLEAN NOT NULL DEFAULT true;
