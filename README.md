# Tropical Runway

Philippine National Bank Mindanao 6 · Christmas in the Tropics

One phone ballot covers **Best Dressed Female** and **Best Dressed Male**, with exactly **5 contestants per category**. Each guest selects one contestant for each award. The highest vote total wins each category; contestants tied for the highest total share the win. The portrait flow lets guests browse nominees, select both choices, then review and submit once. Voters only see the ballot and nominees; vote totals and results stay off the voter page. The host console controls the projector: open it with **Show projector**, then switch between the QR invitation, a nominee slideshow, the sailboat race, and the final portrait results. **Show results** plays each award's race, counting one vote at a time until the final count.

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

1. Apply the SQL files in `supabase/migrations/` in timestamp order, including [the five-contestant migration](supabase/migrations/20261127010000_five_contestants.sql), [the projector reveal migration](supabase/migrations/20261127030000_projector_reveal.sql), [the reopen-voting migration](supabase/migrations/20261127040000_reopen_voting.sql), [the reopen-after-reveal migration](supabase/migrations/20261127050000_reopen_after_reveal.sql), [the closed-roster editing migration](supabase/migrations/20261127060000_edit_nominees_when_closed.sql), [the race-play reset migration](supabase/migrations/20261127070000_reset_race_play.sql), and [the race reset hold migration](supabase/migrations/20261127080000_race_reset_hold.sql). For an existing installation, apply only migrations you have not already applied. The new roster rule preserves nominees and ballots; a poll still in setup needs exactly five contestants per category before opening. Projector controls and per-award reveal timing are stored with the poll.
2. Deploy this folder to an HTTPS Next.js Node.js host in a region near the Supabase database. Set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and a unique `ADMIN_PASSWORD` of at least 16 characters on the server. Copy the variable names from [.env.example](.env.example). Keep the service role key server-side. Set `NEXT_PUBLIC_VOTING_URL` before building if the QR needs an explicit canonical domain.
3. In `/host`, add exactly five contestants in each category before opening the poll. Each category shows its count out of five. You can edit or remove contestants during setup or while voting is closed. Contestants with ballots cannot be removed or moved to another category, and both categories must be back to five before reopening. A sixth contestant or a move into a full category is rejected. Upload JPEG, PNG, WebP or AVIF headshots up to 4 MB. Photos are center-cropped to portrait format and served as compressed WebP. Nominee photos are accessible from the event link; results are sent only to the host console and projector.
4. Generate attendee codes and download the CSV immediately. Codes contain exactly **3 digits**, from **000 to 999**, including leading zeros such as **007**. Each code is unique across all batches, with up to 500 per batch and 1,000 per event. The host console shows the remaining supply. Give one code to each guest at check-in and preserve all three digits when opening the CSV in a spreadsheet. The database stores hashes, so the plaintext batch is available only during generation. Apply `20261127020000_three_digit_codes.sql` for existing installations; older ballots remain stored, while the ballot entry accepts the new three-digit format.
5. Select **Show projector** in the host console to open `/stage` in its own window on the event display. Use the projector view buttons to present the voting QR and test the scan from a phone. Switch to **Nominees** to present the slideshow; it advances automatically. Select **Open voting** when ready.
6. Optionally select **Show live counts** while voting is open. The projector race view then updates about every 2 seconds, and each boat travels according to its actual vote count. The labelled course scale adjusts as the leading total grows. Leave counts hidden if the audience should wait for the reveal. Switch awards from the host console.
7. Select **Close voting** after the voting window. If you close too early, select **Reopen voting** to accept more ballots. Reopening is available even after results are revealed; reopening hides the current results until you show them again. Choose an award in the projector panel, then select **Show results** on cue. The projector switches to that award's sail race, and each sail counts up one vote at a time until the final count. The winning boat reaches the finish line first, then the rest of the fleet sails in behind before the winner is announced. The race starts hidden again after a fresh page load or whenever you switch the projector away from **Vote race** or change the award, so replay **Show results** whenever you want the audience to see it. **Reset race** clears the played race, switches the projector to the race view, and holds every sail at zero, waiting for **Show results**. Repeat **Show results** for the other award, then use **Results** for the portrait result cards. The Results view unlocks once both awards have been revealed. Ties remain visible as ties.

This deployment represents one poll. Use a separate database project for test ballots or a second event. Validate the guest network and run a 300-client rehearsal against the selected hosting, CDN and Supabase region before the party.

## LED wall and desktop display

All page shells use the device width. Open the projector with **Show projector**, move the window to the display output, and use the browser's fullscreen (F11 on most browsers). The desktop stage fills the available viewport; QR cards, portraits, and the five race lanes scale with the screen height so an ultrawide wall does not produce oversized text or distorted photos. The projector page has no controls; everything is driven from the host console. The voting QR is generated at 768 pixels for a clear display. Mobile ballots retain their compact layout.

Set the computer's display output to the LED processor's native canvas resolution, use browser zoom at 100%, and check the real wall before the event. The stage supports standard 16:9 and ultrawide canvases; any letterboxing, cropping, or panel mapping applied by the LED processor must be adjusted on that hardware. Long portrait-result lists can scroll within their panel instead of clipping winners.

## Traffic and vote handling

Next.js, shadcn/ui controls on Tailwind CSS, Motion for React, Supabase PostgreSQL and Supabase Storage. Phone ballot reads can be cached briefly at the CDN. Phones poll with jitter and submit one small request per ballot. The projector fetches fresh standings independently. Voter snapshots never include turnout or results. The projector receives category totals only after the host enables live counts or plays a results reveal. Static assets and pre-sized photos keep ballot traffic small.

The database accepts one ballot per issued attendee code. Both choices are validated and saved together. Retrying the same code and same choices returns the original receipt, while using that code with different choices returns a conflict. The phase is locked transactionally during casting so closing the poll cannot interleave with a ballot commit.

The portrait-first interaction is adapted from the official [Miss Universe voting rules](https://www.missuniverse.com/choicely-voting-rules/).

## Daylight artwork and race reference

The race presentation takes inspiration from [Online Stopwatch Duck Race](https://www.online-stopwatch.com/duck-race/). Sailboat distances use real vote totals and preserve ties.

The built-in ImageGen tool produced `public/tropical-day.webp` for both apps and `public/regatta-boat.webp` for the voting race.

Backdrop prompt

> Website backdrop wide landscape 1792x1024 photographic tropical Philippine beach in bright daylight. Crystal turquoise shallow ocean, fine white sand at bottom, brilliant soft blue sky with wispy white clouds, coconut palm fronds framing only top and far edges, tiny warm red hibiscus and tasteful Christmas ribbon on lower corner foliage, tropical Christmas. Large clear open light sky in middle and upper center for dark teal website title. No people, no lettering, no logos, no buildings. Premium natural travel editorial, sunny optimistic inviting, readable calm negative space.

Boat prompt

> One charming small 3D toy sailboat racing to the RIGHT, isolated transparent background. Broad side view slight three-quarter from above, bow points right. Bright coral red polished wooden hull, white fabric triangular sail, golden mast, little teal pennant, playful premium clay animation style, strong clean silhouette. Full boat in frame including keel, no ocean or water rectangle, no scenery, no text no numbers no letters no logos, soft natural daylight shading. Designed as a small animated sprite for a tropical Christmas voting race.
