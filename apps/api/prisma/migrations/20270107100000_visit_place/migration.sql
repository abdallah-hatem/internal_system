-- Where a visit's connection appears to be (§25, owner 2027-01-02): a country and a city, a rough guess. Empty for every
-- visit before this.
ALTER TABLE "shop_visits" ADD COLUMN "country" TEXT, ADD COLUMN "city" TEXT;
