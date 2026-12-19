# Project notes for Claude

## Conventions
- PRs target `main`. Spec and decisions live in `spec/` (`spec/decisions.md`, D-xx); record new decisions there.
- UI language is German with Swiss spelling (no ß), informal "du"; every string goes through i18n (`de-CH` and `en`).
- Never commit real floor plans or architect files: they show the house address. Tests use synthetic files only.
- `packages/shared` is consumed via `dist`: run `npm run build -w @hb/shared` before typechecking server or web.

## Releases
- Claude cannot create releases here: tag pushes are refused by the session proxy, and the releases REST API answers 403 ("not permitted for this session type", tried for v0.7.3). Do not work around it (for example by creating the tag through the git refs API).
- When the user asks for a release: merge what they asked for, then give them the release title (German) and the body below to paste, with the target commit on `main`. The user creates the release and says so.
- Body: markdown sections `## Neu`, `## Geändert`, `## Intern`, `## Update` (image tag, migrations, config changes, backups to take first), then `**Full Changelog**: https://github.com/vansummeren/heizungsberechnung/compare/vPREV...vX.Y.Z`. Leave out empty sections.
- Semver: patch for fixes and small features without breaking changes; minor for new features or migrations.
- The release tag runs CI, which builds and pushes `ghcr.io/vansummeren/heizungsberechnung:X.Y.Z`. Wait until that run's `image` job succeeds.
- Then bump `heizung/docker/docker-compose.yml` in `vansummeren/lab-portainer-stacks` with a draft PR against `development`.
