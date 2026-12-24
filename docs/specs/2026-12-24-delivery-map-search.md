# Searching the delivery map

Owner 2026-12-24: "in picking location on map there should be a searchbar for user to search for his place right ?"

**Before:** the map opened on Cairo for everyone; the buyer could tap, drag the pin, or use their location.

**Now:** it opens on the governorate they chose, and a search above it finds areas, streets and buildings. The rule is in
docs/business/24-public-shop.md, "Mobile catalogue and order tracking".

| Case | What must happen |
|---|---|
| A building is picked | the pin goes there, unconfirmed |
| An area or a street is picked | the map moves, no pin, "now tap your building"; a pin set elsewhere goes |
| Enter in the search | takes the first result; never places the order |
| Older answer arrives after newer words | never shown |
| Nothing found, or the service is down | says what to do; tapping, dragging and "use my location" still work |
| Same words again | not asked twice |

**The service:** Photon (photon.komoot.io), free, no key, OpenStreetMap data. It blocks an address that asks too often
(it blocked ours after about 30 quick requests on 2026-12-24), so the buyer's browser asks it, not our server. Of 20 common
Egyptian places it found about two thirds; areas and main streets best. If that is not enough once the shop is busy,
Google's place search is better in Egypt and needs an account with a card: replace `lib/places.ts` only.

**Task:** one, class `ui`. No API, data or role change.
