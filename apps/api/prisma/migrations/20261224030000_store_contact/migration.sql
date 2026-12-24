-- The store's email and its pages on social networks, set in Website CMS (BUSINESS_LOGIC §24, owner 2026-12-24).
-- Empty for the row there is, and an empty one is not shown, so nothing on the shop changes by applying this.
ALTER TABLE "site_settings"
  ADD COLUMN "contact_email" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "facebook_url" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "instagram_url" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "tiktok_url" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "youtube_url" TEXT NOT NULL DEFAULT '';
