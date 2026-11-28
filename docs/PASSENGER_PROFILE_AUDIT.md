# Passenger Profile Completion Audit

> Audited against `master` at `56e7e328f10b427cc29394cce6cada0829a8e09a`.
> Branch: `feat/passenger-profile-completion`
> Status: Avatar artwork, profile persistence/API, setup and edit UI, and server-side completion gates are implemented on this branch. Validation and browser testing remain outstanding.

## Findings

### Already present

- `User.id` is a UUID primary key and is already the stable internal identity.
- `User.username` is unique at the database level.
- `User.displayName`, `User.avatarId`, and the `Avatar` relation already exist.
- `Avatar` supports an active curated catalogue and ordering.
- `roguerpm-db/prisma/seed.ts` seeds 12 avatar records with stable public WebP paths.
- Auth.js provisions a user and wallet on first successful Google sign-in.
- Existing ticket, passenger journey, wallet and other records reference the immutable user UUID.

### Implemented on this branch

- Added `profileCompletedAt` and an additive migration with a PostgreSQL functional unique index on `LOWER(username)`.
- Added a profile service with lowercase normalization, 3–24 character validation, active-avatar validation, serializable retries and unique-conflict handling.
- Added authenticated `GET /api/me/profile` and `PATCH /api/me/profile` endpoints with strict request allowlisting and safe response fields.
- Added the responsive `/profile` setup/edit page and curated 12-avatar picker.
- Added server-side profile completion checks to application pages and protected booking, ticket, operator and wallet API actions.
- The home navigation now displays the platform username and selected avatar and links to profile editing.
- Added profile service and API tests for normalization, invalid values, duplicate usernames, inactive avatars, authentication, privacy, overposting and completion gating.

### Remaining validation gaps

- Add PostgreSQL integration coverage for concurrent case-insensitive username claims and existing-account migration behavior.
- Add Playwright coverage for first-login profile completion and subsequent profile editing.
- Run the full guarded TEST database migration, typecheck, unit/integration tests, build and Playwright workflow on the latest branch commit.

### Existing behavior and risk

- New accounts receive a generated username in `src/auth.ts` based on the Google email local-part plus a random suffix.
- The database unique constraint is case-sensitive under the current PostgreSQL default collation. A simple unique constraint therefore does not enforce case-insensitive username uniqueness.
- The Google display name is copied into `displayName`; that value is not proof that the user has completed their platform profile.
- All 12 transparent WebP avatar assets now exist under `public/avatars/`, and the seed points to the matching `.webp` paths.
- The existing `UserRole` enum mixes passenger/operator/admin roles. Do not redesign platform-vs-tenant role scope as part of this profile increment; that is a separate authorization design task.

## Recommended implementation contract

1. Keep `User.id` as the only internal identity and all existing foreign keys unchanged.
2. Add a nullable `profileCompletedAt` timestamp to `User`. Existing accounts remain incomplete until they explicitly complete the new profile flow; no account or booking data is deleted or rewritten.
3. Treat the auto-generated username as a provisional starting value. Require the user to confirm/change it in setup.
4. Normalize usernames to lowercase before persistence. Validate a documented allowlist and length on the server. Check uniqueness case-insensitively in the transaction; retain the database unique constraint as the final race-condition guard.
5. Let the user select only an active seeded avatar. Validate the selected avatar ID server-side.
6. Expose only the current user's safe profile fields and the active avatar catalogue to the setup UI. Never return email, internal ID, Google account details, wallet details or private fields from a public-facing profile API.
7. Gate authenticated application entry points on `profileCompletedAt`, while allowing the profile setup route and Auth.js endpoints. Enforce the gate on the server, not only in client navigation.
8. Use username and avatar only as presentation data; continue using the UUID for all authorization and database relations.
9. Add tests for successful completion, invalid username, case-insensitive duplicates, inactive/missing avatar, unauthenticated access, attempted field overposting, existing account migration behavior and concurrent username claims.

## Implementation sequence

- [x] Add all 12 coach/travel-themed WebP avatar assets under `public/avatars/` and update the seed to use them. The upsert updates `imageUrl` as well, so rerunning the seed refreshes existing avatar records.
- [x] Add the nullable completion timestamp migration (no destructive changes).
- [x] Implement a profile service with normalization, validation and transaction-safe uniqueness handling.
- [x] Add authenticated GET/PATCH profile API behavior with strict field allowlisting.
- [x] Add the responsive profile setup/edit page and curated avatar picker.
- [x] Add server-side completion gating for application pages and protected API actions, plus a profile entry point for editing.
- [x] Update the home-page identity chip to show the platform username and selected avatar.
- [x] Add profile service and API unit tests. PostgreSQL concurrency/existing-account integration coverage and profile-flow Playwright coverage remain outstanding.
- [ ] Run the repository's guarded TEST database migration workflow, typecheck, tests, build and Playwright checks on the latest commit before merge.

## Scope boundaries

- No new identity table: the existing UUID-backed `User` model is sufficient.
- No username-as-foreign-key usage.
- No email editing or Google account linking changes.
- No global user directory or platform role administration in this increment.
- No tenant membership schema or SaaS provisioning.
- No production database migration or destructive database command.
