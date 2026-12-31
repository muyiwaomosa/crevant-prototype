# Longer videos: the pilot

Founder, December 30, 2026: videos of up to 20 minutes, first for the founder and a few chosen creators, without materially
compromising picture quality and with no extra infrastructure spending without approval.

| | Everyone | Founder and pilot members, switch on |
| --- | --- | --- |
| Longest video | 5 minutes | 20 minutes |
| Largest file | 110 MB | 250 MiB (110 MB up to 5 minutes) |
| File chosen on the phone | 2 GB | 6 GB |
| Space for videos | 1 GB | 3 GB |
| Reactions | 5 minutes | 5 minutes |
| Video posts a day | 5 | 5 |

Everyone can watch longer videos. The app gets a long video ready at up to 1.8 Mbps and aims for at most 200 MB
(docs/video-ads/LONG-VIDEO-COMPRESSION.md). Reactions can point at any moment of a longer original.

## Turning it on, in this order

1. **Storage limit (Supabase dashboard, member Production, Storage settings).** The upload size limit for the whole project must be
   at least 250 MB. This costs nothing by itself.
2. **Edge Function.** Deploy `post-media` from `main` with the founder's deploy workflow (docs/FUNCTIONS-DEPLOYMENT.md). It then
   accepts the longer files; the database still refuses them.
3. **Database.** Apply `20270203000000_long_video_pilot.sql`. The switch is created off, so nothing changes yet.
4. **Switch.** Control Center, Operational switches, Longer videos. The founder can post longer videos at once.
5. **Try it on real phones first** (the list is at the end of docs/video-ads/LONG-VIDEO-COMPRESSION.md): one iPhone, one Android
   phone, a 20 minute video, and the screen locked halfway.
6. **Members.** Control Center, Longer videos pilot: add each creator by username. At most 10.

## Space and cost

Ten members with 3 GB each is at most 30 GB. The project's storage cap in Control Center still holds for everyone together. A
20 minute video of 200 MB costs about CA$0.026 to deliver once in full, after the data included in the plan. The Monetization Lab
shows what it really comes to. With Supabase's spend cap on, the plan can't be exceeded without the founder's say.

## Way back

Switch it off: new uploads are back to 5 minutes at once, and longer videos already posted keep playing. An upload on its way when
the switch goes off is refused when it arrives. Full removal, once no longer video is left:
`scripts/db/staging-rollback-long-video-pilot.sql`.

## Not changed

Points, rewards, views, ads and notices. A video still counts as completed at 90% of its length, so a 20 minute one takes about
18 minutes. The camera in the app still stops at 5 minutes: longer videos are chosen from the phone's library. Links to a video last
30 minutes and the app asks for a new one when a long pause outlives it.
