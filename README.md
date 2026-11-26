# Tropical Runway

Philippine National Bank Mindanao 6 · Christmas in the Tropics

One phone ballot covers **Best Dress Female** and **Best Dress Male**. The pageant-inspired flow lets guests browse portraits, select both nominees, then review and submit once. The sunny tropical projector can switch between the QR invitation, a nominee slideshow, and a sailboat vote race. The host closes voting separately from revealing the final results.

## Local rehearsal

Use Node.js 22 or newer.

```powershell
npm.cmd ci
npm.cmd run dev -- -H 127.0.0.1
```

- [Phone ballot](http://localhost:3001)
- [Host console](http://localhost:3001/host)
- [Projector screen](http://localhost:3001/stage)

In development without Supabase settings, the app uses embedded PostgreSQL and stores rehearsal data in `.rehearsal/`. The development host password is `pnb-rehearsal-only`. Override the password with `ADMIN_PASSWORD` in `.env.local` when needed. Keep this default-password rehearsal on loopback.

For an isolated rehearsal, set `REHEARSAL_DATA_DIR` to a new writable directory before launching. To rehearse a production build locally, set `REHEARSAL_MODE=1` and a unique `ADMIN_PASSWORD` of at least 16 characters, build, then run `npm.cmd run start`. To scan the QR from another device on the same network, open the projector screen using a LAN address reachable from that phone. A localhost QR works on the host computer. Verify the network path from a guest device.

## Live event setup

1. Apply [the initial database migration](supabase/migrations/20261116000000_party_ballot.sql) and then [the race display migration](supabase/migrations/20261127000000_race_display.sql) in timestamp order. For an existing installation, apply only the new race display migration. It adds host-controlled public standings while preserving the current poll and ballots.
2. Deploy this folder to an HTTPS Next.js Node.js host in a region near the Supabase database. Set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and a unique `ADMIN_PASSWORD` of at least 16 characters on the server. Copy the variable names from [.env.example](.env.example). Keep the service role key server-side. Set `NEXT_PUBLIC_VOTING_URL` before building if the QR needs an explicit canonical domain.
3. In `/host`, add, edit, or remove nominees before opening the poll. Upload JPEG, PNG, WebP or AVIF headshots up to 4 MB. Photos are center-cropped to portrait format and served as compressed WebP. Nominee photos and revealed results are accessible from the event link.
4. Generate attendee codes and download the CSV immediately. Give one unique code to each guest at check-in. The database stores hashes, so the plaintext batch is available only during generation.
5. Open `/stage` on the projector and test the QR on a phone. Use **Show nominees** to present the nominees, with optional autoplay. Switch back to the QR and select **Open voting** from the host console when ready.
6. Optionally select **Show live race** in the host console to make the boat standings public. The projector switches to the race automatically and updates about every 3.5 seconds. Each boat travels according to its actual vote count. The labelled course scale adjusts as the leading total grows. Use the category buttons to switch awards and the lane arrows for additional nominees. **Pause waves** pauses decorative movement while count updates continue.
7. Select **Close voting** after the voting window, then **Reveal results** on cue. Use **Vote race** and **Results** on the projector to switch between the final sailboat standings and the portrait results. Ties remain visible as ties.

This deployment represents one poll. Use a separate database project for test ballots or a second event. Validate the guest network and run a 300-client rehearsal against the selected hosting, CDN and Supabase region before the party.

## LED wall and desktop display

All page shells use the device width. Open `/stage` on the display output and select **Fullscreen**. The desktop stage fills the available viewport; QR cards, portraits, and the five race lanes scale with the screen height so an ultrawide wall does not produce oversized text or distorted photos. The voting QR is generated at 768 pixels for a clear display. Mobile ballots retain their compact layout.

Set the computer's display output to the LED processor's native canvas resolution, use browser zoom at 100%, and check the real wall before the event. The stage supports standard 16:9 and ultrawide canvases; any letterboxing, cropping, or panel mapping applied by the LED processor must be adjusted on that hardware. Long portrait-result lists can scroll within their panel instead of clipping winners.

## Traffic and vote handling

Next.js, shadcn/ui controls on Tailwind CSS, Motion for React, Supabase PostgreSQL and Supabase Storage. Phone ballot reads can be cached briefly at the CDN. Phones poll with jitter and submit one small request per ballot. The projector fetches fresh standings independently. Category totals stay hidden until the host enables the live race or reveals final results. Live standings are publicly accessible through the event screen when enabled. Static assets and pre-sized photos keep ballot traffic small.

The database accepts one ballot per issued attendee code. Both choices are validated and saved together. Retrying the same code and same choices returns the original receipt, while using that code with different choices returns a conflict. The phase is locked transactionally during casting so closing the poll cannot interleave with a ballot commit.

The portrait-first interaction is adapted from the official [Miss Universe voting rules](https://www.missuniverse.com/choicely-voting-rules/).

## Daylight artwork and race reference

The race presentation takes inspiration from [Online Stopwatch Duck Race](https://www.online-stopwatch.com/duck-race/). Sailboat distances use real vote totals and preserve ties.

The built-in ImageGen tool produced `public/tropical-day.webp` for both apps and `public/regatta-boat.webp` for the voting race.

Backdrop prompt

> Website backdrop wide landscape 1792x1024 photographic tropical Philippine beach in bright daylight. Crystal turquoise shallow ocean, fine white sand at bottom, brilliant soft blue sky with wispy white clouds, coconut palm fronds framing only top and far edges, tiny warm red hibiscus and tasteful Christmas ribbon on lower corner foliage, tropical Christmas. Large clear open light sky in middle and upper center for dark teal website title. No people, no lettering, no logos, no buildings. Premium natural travel editorial, sunny optimistic inviting, readable calm negative space.

Boat prompt

> One charming small 3D toy sailboat racing to the RIGHT, isolated transparent background. Broad side view slight three-quarter from above, bow points right. Bright coral red polished wooden hull, white fabric triangular sail, golden mast, little teal pennant, playful premium clay animation style, strong clean silhouette. Full boat in frame including keel, no ocean or water rectangle, no scenery, no text no numbers no letters no logos, soft natural daylight shading. Designed as a small animated sprite for a tropical Christmas voting race.
