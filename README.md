# 🗓 Purdue Hackers Events

A website where you can check out previous Purdue Hackers events.

🛠 Built with Astro, Tailwind, & TypeScript.


## Run locally

```
git clone https://github.com/purduehackers/events.git
cd events
bun install
bun run dev
```

## Recurring RSVPs

Create an Event Series in the CMS and choose it on each participating date. Hack Night joins its series automatically. A guest signs up once for the selected date and later published dates in that series. Luma continues to handle externally registered events.

The events site sends the displayed series ID with the RSVP. The CMS checks it against the current event, creates the subscription and adds later dates. The browser and confirmation email both link to `/rsvp/series`. Only the guest’s private link can load the list or stop automatic RSVPs.

Deploy the events site before the CMS migration. The new site supports events without a series. After the CMS rollout, refresh cached event pages so the series notice appears before signup.

Run the API tests with `bun test`.
