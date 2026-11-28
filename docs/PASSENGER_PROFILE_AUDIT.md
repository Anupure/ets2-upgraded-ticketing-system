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

### Missing from the application

- There is no profile setup route or profile-editing route.
- There is no API endpoint to read or update the current user's profile.
- There is no first-login completion gate or persisted completion marker.
- There is no server-side username format/normalization policy or case-insensitive uniqueness check.
- No application code reads or writes `avatarId`.
- The home page currently displays the Google session name, not the platform username/avatar.
- Auth.js session/JWT currently expose only user ID and role; profile identity is not included.
- There are no profile-specific tests.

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
8. Add the username and avatar to the Auth.js session only as presentation data; continue using the UUID for all authorization and database relations.
9. Add tests for successful completion, invalid username, case-insensitive duplicates, inactive/missing avatar, unauthenticated access, attempted field overposting, existing account migration behavior and concurrent username claims.

## Implementation sequence

- [x] Add all 12 coach/travel-themed WebP avatar assets under `public/avatars/` and update the seed to use them. The upsert updates `imageUrl` as well, so rerunning the seed refreshes existing avatar records.
- [x] Add the nullable completion timestamp migration (no destructive changes).
- [x] Implement a profile service with normalization, validation and transaction-safe uniqueness handling.
- [x] Add authenticated GET/PATCH profile API behavior with strict field allowlisting.
- [x] Add the responsive profile setup/edit page and curated avatar picker.
- [x] Add server-side completion gating for application pages and protected API actions, plus a profile entry point for editing.
- [x] Update the home-page identity chip to show the platform username and selected avatar.
- [ ] Add unit/integration and browser tests.
- [ ] Run the repository's guarded TEST database migration workflow, typecheck, tests, build and Playwright checks before merge.

## Scope boundaries

- No new identity table: the existing UUID-backed `User` model is sufficient.
- No username-as-foreign-key usage.
- No email editing or Google account linking changes.
- No global user directory or platform role administration in this increment.
- No tenant membership schema or SaaS provisioning.
- No production database migration or destructive database command.
