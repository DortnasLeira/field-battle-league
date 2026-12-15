# Architecture rules

- Generate bios through an authenticated server function that checks profile ownership, streams SDK events, and never saves automatically; users must review and explicitly apply suggestions.
- Keep AI prompts and SDK imports inside server execution boundaries, with browser-safe validation and event types shared separately; this prevents credentials and prompt logic entering the browser bundle.
- Register the generated bearer-token middleware globally in the Start instance; protected server functions require the caller's session.
- Map the UI's gallery_urls to the persisted gallery column on reads and writes; this keeps media and bio edits compatible with the existing schema.
- Validate payment return destinations through the shared allowlist inside server handlers before side effects; callers cannot redirect Stripe flows outside approved app pages.