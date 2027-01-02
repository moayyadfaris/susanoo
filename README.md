<p align="center">
  <img src="public/assets/Battle_Susanoo_Main.png" width="200" alt="Susanoo logo"/>
</p>

<h1 align="center">Susanoo API Platform</h1>

[![Tests](https://github.com/moayyadfaris/susanoo/actions/workflows/tests.yml/badge.svg?branch=master)](https://github.com/moayyadfaris/susanoo/actions/workflows/tests.yml)

Susanoo is a modular Node.js/Express platform for building enterprise-grade APIs. It follows a **service-first architecture**, uses **Objection.js/Knex.js** for relational data access, and ships with production-ready middleware, authentication flows, and queue-based notifications.

- **Primary language:** Node.js (ES6+)
- **Framework:** Express 4
- **Database:** PostgreSQL + Objection.js ORM
- **Queues:** BullMQ (Redis-backed)
- **Auth:** JWT (access + refresh tokens), role-based access control
- **Validation:** Joi (via `backend-core` request rules)
- **Docs:** Swagger/OpenAPI (auto-generated)

---

## Table of Contents

1. [Architecture Overview](#architecture-overview)
2. [Project Layout](#project-layout)
3. [Environment Setup](#environment-setup)
4. [Running the Platform](#running-the-platform)
5. [Core Services](#core-services)
6. [Queues & Notifications](#queues--notifications)
7. [Security & Middleware](#security--middleware)
8. [API Documentation](#api-documentation)
9. [Testing](#testing)
10. [Development Tips](#development-tips)

---

## Architecture Overview

Susanoo is composed of several layers:

| Layer | Responsibility |
|-------|----------------|
| `handlers/` | Request handlers (business endpoints) that orchestrate validation, logging, and service calls. |
| `services/` | Domain services encapsulating business logic (users, auth, stories, countries, interests, etc.). |
| `database/dao/` | Objection.js DAO classes for data persistence operations. |
| `middlewares/` | Reusable Express middlewares (sanitization, auth token checks, init hooks). |
| `clients/` | External integrations (Redis, queues, S3, email, SMS, Slack). |
| `config/` | Environment-aware configuration modules (app, token, redis, queue, roles, etc.). |

The main entry point (`main.js`) performs the following steps:

1. Load environment & configuration.
2. Initialize database connection pools (Knex/Objection).
3. Initialize services via the registry defined in `services/index.js`.
4. Boot the Express server (`core/lib/Server.js`), wiring controllers and middlewares.
5. Start ancillary consumers (optional) and expose health endpoints.

This separation keeps business logic testable and makes it straightforward to add new verticals (controllers + services + DAOs).

---

## Project Layout

```
├── consumers/          # Queue consumers (e.g., notifications-consumer.js)
├── controllers/        # Express controllers (app + web namespaces)
├── handlers/           # Request handlers invoked by controllers
├── services/           # Domain service modules and registry
├── database/
│   ├── dao/            # Objection.js DAO classes
│   └── migrations/     # Knex migrations/seeds
├── middlewares/        # Express middlewares
├── notifications/      # Email/SMS notification templates
├── clients/            # External service clients (Redis, S3, Email, SMS, Queue)
├── config/             # Environment-specific configuration loaders
├── queue/              # Dedicated queue utilities (e.g., dashboard runner)
├── public/             # Static assets & swagger docs
├── core/               # Shared kernel (Server, BaseDAO, Logger, etc.)
└── main.js             # Application bootstrap
```

---

## Environment Setup

1. **Clone and install dependencies:**
   ```bash
   git clone https://github.com/moayyadfaris/susanoo.git
   cd susanoo
   npm install
   ```

2. **Configure environment variables:**
   - Copy `.env.example` (if provided) to `.env`.
   - Fill in database credentials, Redis host/port, token secrets, and SMTP/SMS providers.
   - Minimal variables:
     - `APP_PORT`, `APP_HOST`, `APP_NAME`
     - `KNEX_*` (database settings) or use `config/knex.js`
     - `TOKEN_ACCESS_SECRET`, `TOKEN_REFRESH_EXP`, etc.
     - `REDIS_HOST`, `REDIS_PORT` (optional but required for rate limiting & queues)

3. **Database migrations & seeds (PostgreSQL recommended):**
   ```bash
   npm run migrate
   npm run seed   # optional demo data
   ```

---

## Running the Platform

### API Server
- Development (with `nodemon`):
  ```bash
  npm run dev
  ```
- Production-style run:
  ```bash
  npm start
  ```

The server listens on `APP_HOST:APP_PORT` (default `localhost:4000`). Health and metrics endpoints are added automatically via `core/lib/Server.js`.

### Queue Dashboard *(optional)*
- A standalone Bull Board dashboard can be launched via:
  ```bash
  npm run queue:dashboard
  ```
  - Runs on `QUEUE_DASHBOARD_PORT` (default `3030`) at `/queues`.
  - Requires `QUEUE_DASHBOARD_USER` and `QUEUE_DASHBOARD_PASSWORD` (at least 12 characters); it does not start without them.
  - The login is sent with every request, so put HTTPS in front of it when it is reachable from another machine. Queued jobs contain one-time codes and password reset links.
  - Pulls queue instances from `handlers/RootProvider.js`.

### Notifications Consumer
- Processes queued notifications (email/SMS):
  ```bash
  npm run notifications-dev
  ```
  Ensure Redis is running and the queue producer (API) is configured with `config.queue.redisUrl`.

---

## Core Services

Dependencies are injected during initialization in `initializeServices()` (see `main.js`). Key services include:

| Service | Module | Notes |
|---------|--------|-------|
| Auth | `services/auth` | Handles login, sessions, security analytics, token refreshing. |
| Users | `services/users/UserService.js` | Registration, email verification, profile updates, password changes. |
| Stories & Attachments | `services/stories`, `services/attachments` | Story management, attachment handling, caching. |
| Country & Interests | `services/country`, `services/interests` | Domain reference data and user interest linking. |
| Runtime Settings | `services/runtimeSettings` | Feature toggles / runtime configuration. |

Each service exposes methods wrapped with `executeOperation()` for consistent logging and error handling. Handlers resolve services via helper exports in `services/index.js`.

---

## Queues & Notifications

- BullMQ queue configured in `config/queue.js` and consumed by `consumers/notifications-consumer.js`.
- Failed jobs are retried up to 5 times with exponential backoff; messages the mail server permanently refuses are not retried.
- Notification jobs (`notificationType.*`) trigger email/SMS templates under `notifications/`.
- Configure SMTP via `.env` (Mailtrap/Ethereal recommended for dev).
- Bull Board dashboard (optional) provides visibility into job status.

---

## File Uploads

Clients upload straight to S3:

1. `POST /api/v1/attachments/uploads` with `originalName`, `mimeType`, `size` (exact bytes) and optionally `category`. The response contains `attachmentId` and `upload` (`url` and `fields`), valid for 15 minutes.
2. `POST` a `multipart/form-data` form to `upload.url`: every entry of `upload.fields`, then the file as the last field, named `file`.
3. `POST /api/v1/attachments/uploads/{attachmentId}/complete`. The API checks the size and the real content type, processes images, and returns the attachment.

A completed attachment can be used in stories (`attachments: [id]`) or as profile image (`POST /api/v1/users/current/profile-image` with `attachmentId`). The same routes exist under `/api/v1/web`.

- Files are private. Responses contain links that work for one hour; load the story or profile again for a new one.
- Allowed types and sizes: `ALLOWED_MIME_TYPES`, `MAX_FILE_SIZE`, `MAX_IMAGE_SIZE`, `MAX_VIDEO_SIZE`. Types whose content cannot be verified (see `services/attachments/fileContent.js`) are refused even when listed.
- JPEG, PNG, GIF and WebP images are saved again without hidden data: location, camera, dates and comments. Photos are turned upright, and `size` becomes the size of the new file. Videos, documents and BMP images are stored as they are.
- `thumbnails` contains links to WebP versions that fit into each of `ALLOWED_THUMBNAIL_SIZES`. Images uploaded before this feature have none until they are cleaned (see below).
- Damaged images, and images of more than 60 megapixels (25 for WebP), are refused. Each process handles one image at a time and needs up to about 700 MB for the largest ones.
- Uploads that are not completed within a day are deleted.
- The S3 credentials need `s3:GetObject`, `s3:PutObject` and `s3:DeleteObject` on the bucket's objects, and `s3:ListBucket` on the bucket (without it S3 answers 403 instead of 404 for a missing file).
- For uploads from a browser, add a CORS rule to the bucket that allows `POST` and `GET` from your site's origin.
- Set `S3_ENDPOINT` to use an S3-compatible server such as MinIO.

### Cleaning Old Images

Images uploaded before image processing existed can contain hidden data such as the location, have no thumbnails, and may be publicly readable. This command processes them like new uploads:

```bash
npm run images:clean               # only reports what would change
npm run images:clean -- --apply    # replaces the images
```

- **The originals are replaced and cannot be restored.** Back up the bucket first if you may need them.
- Images that are damaged, too large, missing or of another type are listed and not changed.
- It can be stopped and started again: finished images are skipped. The exit code is 1 when storage or the database failed for some images; run it again for those.
- It needs up to about 700 MB of memory, and both modes download every old image.
- If bucket versioning is on, S3 keeps the original files as old versions. Delete those separately.
- Only images are replaced. Old videos, documents and thumbnails made by earlier versions stay as they are; turn on S3 Block Public Access to make them private.

---

## Verification Codes

Password reset, registration, email and mobile number changes use random single-use codes (`services/auth/VerificationCodeService.js`). Codes are valid for `OTP_WINDOW` seconds and allow five wrong attempts; a user can get five codes per hour and purpose. They have `OTP_DIGITS` digits, password reset codes at least six.

| Purpose | Request a code | Use the code |
|---------|----------------|--------------|
| Registration | `POST /users`, again with `POST /users/send-verify-otp` (`mobileNumber`, `updateToken` from the registration response) | `POST /users/confirm-otp` |
| Password reset | `POST /users/send-reset-password-otp` | `POST /users/check-reset-password-otp`, then `POST /users/reset-password` with the returned `setPasswordToken` |
| Email change | `POST /users/current/change-email`, again with `POST /users/current/resend-otp` (`type: "EMAIL"`) | `POST /users/current/confirm-otp` (`type: "EMAIL"`) |
| Mobile number change | `POST /users/current/change-mobile-number`, again with `POST /users/current/resend-otp` (`type: "MOBILE_NUMBER"`) | `POST /users/current/confirm-otp` (`type: "MOBILE_NUMBER"`) |

Codes for a new email address or mobile number are sent to that address or number, and it replaces the old one only when the code is entered. Mobile numbers include the country code, without `+`. Sending needs the notifications consumer, and the SMTP or Twilio settings.

---

## Deleting Users

`DELETE /api/v1/users/{id}` (superadmin only) deactivates an account instead of erasing it:

- The user is signed out everywhere, cannot log in or reset the password, and no longer appears in the API.
- Stories and files stay; stories are shown without their author.
- The email address and mobile number stay reserved.
- `GET /api/v1/users?filter={"isDeleted":true}` lists deleted users, and `POST /api/v1/users/{id}/restore` brings one back.

Personal data stays in the database, so this does not fulfil a request to erase it.

---

## Security & Middleware

Key middlewares in `middlewares/`:

| Middleware | Purpose |
|------------|---------|
| `InitMiddleware` | Request metadata, timing instrumentation. |
| `CheckAccessTokenMiddleware` | Auth token verification and RBAC integration. |
| `SanitizeMiddleware` | Input sanitization/XSS protection. |
| `CacheMiddleware` | Response caching when enabled. |

Security features:
- Sanitization and header hardening (Helmet).
- Rate limiting via `express-rate-limit` (Redis-backed).
- JWT-based authentication with role enforcement (see `config/roles.js`).
- User service enforces `isActive` and `isVerified` checks where appropriate (e.g., web login).

---

## API Documentation

- Swagger/OpenAPI definitions generated from controllers + JSDoc comments:
  ```bash
  npm run docs      # app controllers
  npm run docs-web  # web controllers
  ```
- Output: `public/docs/swagger.json` + `public/docs/swagger-web.json`.
- Swagger UI is mounted automatically by the server (see log output for `/api-docs` URL).
- `/api-docs`, `/metrics` and `/swagger-stats/` (not in production) ask for the login in `BASIC_AUTH_USER` and `BASIC_AUTH_PASSWORD`. Change the example values, and give the login to monitoring tools that read `/metrics`.

---

## Testing

Run all tests, or a single file:
```bash
npm test
NODE_PATH=. npx mocha --exit tests/integration/authLogin.test.js
```

Notes:
- Integration tests start the real server. They need PostgreSQL (migrated and seeded) and Redis, and they write to the configured database, so use a separate one.
- GitHub Actions runs all tests on every push and pull request (`.github/workflows/tests.yml`).
- Temporary users (`@susanoo.test`) are created and cleaned up automatically.
- Additional test scripts can be added under `tests/`.

---

## Development Tips

- **Service Registry:** Extend `serviceDependencies` in `main.js` when introducing new services/DAOs. Services access dependencies via the registry in `services/index.js`.
- **Queue Monitoring:** Use the standalone dashboard (`queue/dashboard.js`) or integrate with your own admin tooling.
- **Email in Dev:** Use Ethereal or Mailtrap credentials in `.env` to inspect outgoing mails.
- **Configuration Inspection:** `config/index.js` aggregates sub-configs; call `config.mainInit()` during bootstrap (already done in `main.js`).
- **Logging:** All services/handlers use a shared logger (`util/logger.js`) with structured JSON output; use grep or log aggregators for analysis.

---

## Contributing / Next Steps

- Follow the ES6 style and linting rules (`npm run lint`).
- Add new routes under `controllers/` and keep business logic inside services.
- Update Swagger docs and README when introducing breaking changes.
- Consider adding health dashboards if you keep the new service manager; otherwise use the existing registry’s helpers.

Happy hacking! 🛠️
