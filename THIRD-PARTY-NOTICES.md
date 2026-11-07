# Third-Party Notices

BookmarkCanvas is licensed under the MIT License (see `LICENSE`). It bundles
the following third-party assets; their licenses apply to those portions.

## Runtime dependencies

| Package | Version | License |
| --- | --- | --- |
| Vue | 3.5.x | MIT |
| Pinia | 2.3.x | MIT |
| vue-i18n (`@intlify/*`) | 11.4.x | MIT |
| @fortawesome/fontawesome-svg-core | 7.3.x | MIT |
| @fortawesome/vue-fontawesome | 3.3.x | MIT |
| @fortawesome/free-solid-svg-icons | 7.3.x | **CC BY 4.0** (icons) + MIT (code) |

Font Awesome Free icons are licensed under CC BY 4.0 and require attribution.
Attribution: "Font Awesome Free by Fonticons, Inc. — https://fontawesome.com".
Full text: `node_modules/@fortawesome/free-solid-svg-icons/LICENSE.txt`.

## Icon theme data (`src/lib/iconThemeData.ts`)

The generated icon data is sourced from the following open icon sets via the
Iconify API and inlined at build time (no runtime network access):

| Theme id | Icon set | License |
| --- | --- | --- |
| `lucide` | Lucide | ISC |
| `tabler` | Tabler Icons | MIT |
| `ph` | Phosphor Icons | MIT |
| `ri` | Remix Icon | Apache-2.0 |
| `bi` | Bootstrap Icons | MIT |
| `ms` | Material Symbols | Apache-2.0 |
| `noto` | Noto Emoji | Apache-2.0 / CC BY 4.0 |
| `fluent` | Fluent UI System Icons | MIT |
| `twemoji` | Twemoji | CC-BY 4.0 (graphics) / MIT (code) |
| `flat` | Flat Color Icons | MIT |

Each set remains under its own license; this project claims no ownership over
these glyphs. If you redistribute a build, keep this file alongside it.

## Development-only dependencies

Vitest, Playwright, extension.js, ESLint, Prettier, TypeScript and their
transitive dependencies are used at build/test time only and are not shipped
inside `dist/chromium`.
