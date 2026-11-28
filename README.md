# University Student Admission Records

Node.js/Express backend for the existing HTML/CSS/JavaScript site, using MySQL on Amazon RDS. Nginx can serve `public/` directly and proxy `/api/` to the Node process.

## Local setup

1. Use Node.js 18 or newer.
2. Copy `.env.example` to `.env` and set the database connection values. Do not commit `.env`.
3. Generate a session secret:

   ```sh
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   ```

4. Make sure the configured MySQL account can connect to `uni_db`. Review `database/schema.sql` against the real `SHOW CREATE TABLE users` and `SHOW CREATE TABLE students` output before applying it. The SQL only creates missing tables; it does not alter existing tables or records.
5. Install and start:

   ```sh
   npm install
   npm run db:check
   npm start
   ```

The Node server binds to `127.0.0.1:3000` by default. It checks the connection and required table columns before listening. `GET /api/health` is a process health check, not a database check; use `npm run db:check` for the database.

## Environment

Set `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME=uni_db`, and a `SESSION_SECRET` of at least 32 characters. `HOST` defaults to `127.0.0.1`, `PORT` to `3000`. Set `NODE_ENV=production` in production to enable secure session cookies. Behind Nginx, set `TRUST_PROXY=true`; keep TLS termination at Nginx and forward `X-Forwarded-Proto`.

For encrypted MySQL connections set `DB_SSL=true`. Certificate verification is always enabled. If required for your RDS setup, set `DB_SSL_CA` to the path of the Amazon RDS CA bundle.

## Initial admin and staff accounts

Create the first administrator from an interactive terminal after database setup:

```sh
npm run create-admin -- admin@example.com "University Admin"
```

The password is entered without echoing and bcrypt-hashed before storage. The script refuses to create another admin once one exists. There is no public staff registration. Admins create and manage staff from the admin dashboard; passwords are never returned by the API.

## API overview

- `GET /api/auth/csrf`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- `POST /api/applications` accepts anonymous applications and returns only a reference, status, and application date.
- Authenticated staff/admin: `GET /api/applications`, `GET /api/applications/:id`, `POST /api/applications`, `PUT /api/applications/:id`
- Admin only: `DELETE /api/applications/:id`, and `GET/POST /api/staff`, `PUT /api/staff/:id`, `PUT /api/staff/:id/password`, `PATCH /api/staff/:id/status`

Application statuses are `Pending`, `Under Review`, `Approved`, and `Rejected`. State-changing requests use the session-bound `X-CSRF-Token` returned by `/api/auth/csrf` (or by login), including public application submissions. Staff cannot delete student records or manage staff accounts.

## Database schema contract / migrations

The backend validates that `users` has `id`, `name`, `email`, `password_hash`, `role`, and `is_active`, and that `students` has `id`, `reference_id`, `student_name`, `programme`, `email`, `phone`, `application_date`, and `status`. The canonical new-install DDL is in `database/schema.sql`; the session store creates its own `sessions` table.

The actual RDS table definitions were not available during implementation. If either existing table differs, startup and `npm run db:check` report missing required columns and stop. No alteration migration was generated or run against RDS: mapping an unknown legacy schema or adding non-null columns could damage or misrepresent existing data. Provide the actual `SHOW CREATE TABLE` definitions to prepare a reviewed, non-destructive migration before deployment.

## Nginx example

Adapt paths and TLS configuration for the EC2 host:

```nginx
server {
    listen 443 ssl;
    server_name example.edu;

    root /var/www/hello-world-test/public;
    index index.html;

    location /api/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location / {
        try_files $uri $uri/ =404;
    }
}
```

## Verification

Run `npm test` for local validation and API tests using an in-memory session store and a fake database adapter. Run `npm run db:check` with a configured `.env` to verify actual MySQL connectivity and required columns. RDS authentication, deployed Nginx/HTTPS behavior, and live SQL CRUD must still be verified in the target environment.
