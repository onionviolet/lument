# Lumen source artwork

Generated 2026-10-26 with the built-in image generation tool, transparent background enabled. `lumen-source.png` is the untouched selected output. The WattNook reference was inspected for finish, silhouette and depth, not supplied as an edit target or copied for identity.

Final generation prompt:

```text
Use case: logo-brand
Asset type: finished macOS app icon for Lumen, a private local learning workspace for courses, source notes, flashcards, and practice.
Primary request: Create one polished sculptural app icon: a beautifully simple open book made of two thick folded luminous ivory/lavender pages, with a small warm amber four-point light rising from the center fold. The open book silhouette is the main unmistakable shape. This is about learning and illumination. No text or letters.
Style: premium dimensional native desktop icon, tactile satin ceramic pages with restrained glass edge highlights and convincing depth, clean crafted geometry. Deep indigo rounded-square tile with subtle bevel, soft lavender illumination behind the book and a tiny warm golden glow at the central light. Sophisticated warm-cool contrast, no rainbow.
Composition: straight-on centered icon, square canvas, rounded-square tile occupies about 88 percent of canvas with transparent exterior and generous even safe margins. Book large enough to recognize at 32px, two broad page planes, strong bold silhouette, very few details. Light is integrated directly above center crease. Soft studio lighting top left, shallow dimensional shadow. Quiet luxurious finish, crisp boundaries.
Avoid: emerald green, portals, rings, batteries, W shapes, literal lightbulbs, graduation caps, tiny writing, detailed page lines, extra stars, decorative objects, background scene, mockup, label, watermark. Genuinely transparent outside tile.
```

Run `node scripts/build-icons.mjs` on macOS to derive the checked-in PNG and ICNS surfaces with sips/iconutil. Generation is not required to rebuild. `history/electron-beta.icns` preserves the actual Electron default resource from the previous local package. `history/sparkle-beta.svg` records the earlier sidebar symbol and colors as a historical rendering; the exact old CSS/JSX remains in repository history/diffs.
