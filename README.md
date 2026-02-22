# Cookie Pop-up Auto Rejector

Chrome extension (Manifest V3) that attempts to automatically reject cookie banners so you can browse with fewer interruptions.

## Features

- Detects common cookie/CMP banners (including common OneTrust/Didomi/Quantcast patterns)
- Prioritizes **Reject / Decline / Deny** actions over accept actions
- Watches for late-loading banners via mutation observer + periodic rescans
- Falls back to dismissing/hiding blocking overlays when no reject action is available
- Restores page scrolling if a consent modal locked it

## Install (unpacked)

1. Open `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked**
4. Select this project folder

## Project files

- `manifest.json` — Chrome extension manifest
- `content.js` — banner detection + auto-reject logic
- `LICENSE` — MIT

## Configuration tips

You can tune behavior in `content.js`:

- `CONFIG.minScoreToClick` → increase to make clicks more conservative
- `KNOWN_REJECT_SELECTORS` → add site-specific reject selectors
- `STRONG_REJECT_PATTERNS` / `REJECT_PATTERNS` → add phrases/languages

## Limitations

- Some sites do not provide a true reject option.
- Consent walls can be intentionally difficult to automate.
- Website markup changes may require selector/pattern updates.

## Legal / compliance note

This project automates interactions with consent UIs. You are responsible for using it in compliance with applicable laws, regulations, website terms, and your organization’s policies.

## License

MIT — see [LICENSE](./LICENSE)
