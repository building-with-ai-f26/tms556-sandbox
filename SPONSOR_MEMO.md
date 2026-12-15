# Sponsor Memo: Ghostwriter

**To:** Christian Grewell · **From:** Trent Sayles (tms556) · **Date:** December 14, 2026
**Recommendation: Kill.**

## The decision

Ghostwriter works, but it doesn't do the job it was built for. The promise was that busy people stop leaving texts unanswered. To deliver that, the agent has to live where the texts arrive and reply there. It can't: Apple's rules don't let outside apps read or send iMessages on your behalf, and I don't see a realistic path around that. I recommend we stop here rather than spend more time and money on a product whose core value is blocked.

## What I built and what it proved

- **Live app** (Render): paste a text; Claude Haiku 5.5 sorts it into Family, Friends or Work/serious, scores its confidence, applies a "busy dial", and drafts a reply in your style. Code, not the AI, decides "Would auto-send", "Saved as draft" or "Needs you". Auto-send is simulated.
- **Testing:** 3 outside testers (Build 4) and 1 classmate who completed the workflow unassisted (Build 5), all confirmed in PostHog replays. The fixes from those replays (Try an example, saved style examples, clear loading) made first use much easier.
- **Usage (PostHog web analytics, Product Page and live app, my own visits included):** Dec 1–7: 13 visitors, 36 sessions, 98 page views. Dec 8–14 (Demo Day week onward): 5 visitors, 7 sessions, 22 page views. Visitors fell 62% week over week; after the class showcase and Demo Day, almost no one came back on their own. Ghostwriter was listed in the class showcase's "Five to try first".

## Why kill

1. **The core value is blocked by the platform.** Websites can't read iMessage, and Apple offers no public way for an outside app to read or send iMessages for you. WhatsApp's official API is for businesses only, and unofficial tools break its rules and risk account bans. Getting real integration would take expensive, slow work with no guarantee of approval.
2. **Without that, the friction stays.** The user still has to open the text, open Ghostwriter, paste, copy and send. That saves some typing, not the act of replying, which is the part slow texters actually avoid.
3. **The texts that matter most are out of reach.** Plans and scheduling ("are we still on for…?") are the texts people most often leave hanging, and Ghostwriter correctly refuses to answer them. A calendar connection wouldn't fix this: plans change constantly, and much of life never makes it onto a calendar. An agent that confirms the wrong time is worse than no reply.

## Costs to date (total cost of ownership)

| Item | Cost |
|---|---|
| OpenRouter credits (prepaid) | $10.80 charged for $10 of credits; past month: $0.01 spent, 81 requests, 51.3K tokens (all Ghostwriter keys) |
| Hosting (Render free), GitHub, PostHog | $0 |
| Claude Code (Claude Pro plan) | My existing Claude Pro subscription · /cost estimates ~$9.66 across recorded sessions (Nov 18, 19, 30; Dec 5), covered by the plan |
| My time | ≈ 24.4 hours (Build 1 ~9.25 · Build 2 ~3.2 · Build 3 ~3.5 · Build 4 ~3 · Build 5 ~5.5; my estimates) |

Unit economics were never the problem: a draft costs about $0.0001–$0.0002, so 20 drafts a day is roughly $0.06–$0.12 a month.

## What broke along the way

My first rate-limit fix passed locally and failed live; a live API key was pasted into an AI chat and had to be rotated; my test user's real name was in the public repo until Dec 1; one tester never found the app from the Product Page; and the AI's hidden reasoning used up the token cap and cut off a draft. Each was caught and fixed, but most came from moving fast without checking the live site.

## What would change my mind

If Apple opened a messaging API that lets an approved app read and reply to texts, the drafting, bucketing and safety rules I built would carry over directly. Until then, I'd rather apply what I learned (verify on the live site, let AI judge but code decide, watch replays, not just feedback) to a problem I can fully solve.
