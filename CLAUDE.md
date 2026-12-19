# Project notes for Claude

## Conventions
- PRs target `main`. Spec and decisions live in `spec/` (`spec/decisions.md`, D-xx); record new decisions there.
- UI language is German with Swiss spelling (no ß), informal "du"; every string goes through i18n (`de-CH` and `en`).
- Never commit real floor plans or architect files: they show the house address. Tests use synthetic files only.
- `packages/shared` is consumed via `dist`: run `npm run build -w @hb/shared` before typechecking server or web.

## Releases
- When the user asks for a release, create it yourself with the GitHub REST API, without a git tag push (the session proxy refuses those):
  `POST /repos/vansummeren/heizungsberechnung/releases` with `tag_name` `vX.Y.Z`, `target_commitish` the current `main` commit, a German title and the body below. If the API call is refused, give the user the title and body to paste instead.
- Body: markdown sections `## Neu`, `## Geändert`, `## Intern`, `## Update` (image tag, migrations, config changes, backups to take first), then `**Full Changelog**: https://github.com/vansummeren/heizungsberechnung/compare/vPREV...vX.Y.Z`. Leave out empty sections.
- Semver: patch for fixes and small features without breaking changes; minor for new features or migrations.
- The tag push runs CI, which builds and pushes `ghcr.io/vansummeren/heizungsberechnung:X.Y.Z`. Wait until that run's `image` job succeeds.
- Then bump `heizung/docker/docker-compose.yml` in `vansummeren/lab-portainer-stacks` with a draft PR against `development`.
