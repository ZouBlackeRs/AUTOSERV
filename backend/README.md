# AutoServ backend

NestJS API with Prisma and MariaDB/MySQL. Users have `CLIENT`, `MECHANIC`, or
`ADMIN` roles. Registration creates only `CLIENT` accounts and stores password
hashes, never plaintext passwords.

## Local setup with XAMPP

1. Start the **MySQL** module in the XAMPP Control Panel. In this XAMPP
   distribution, it runs MariaDB.
2. In phpMyAdmin (`http://localhost/phpmyadmin`), select the SQL tab and run
   `database/create-database.sql` from the repository. This creates the
   `autoserv` and `autoserv_shadow` databases.
3. Create a local application account in phpMyAdmin, using your own password:

   ```sql
   CREATE USER 'autoserv_app'@'127.0.0.1' IDENTIFIED BY 'your-local-password';
   GRANT ALL PRIVILEGES ON autoserv.* TO 'autoserv_app'@'127.0.0.1';
   GRANT ALL PRIVILEGES ON autoserv_shadow.* TO 'autoserv_app'@'127.0.0.1';
   ```

4. Copy `.env.example` to `.env`, use the same database password in both
   database URLs, and replace `JWT_SECRET` with a random secret. Do not commit
   `.env`.
5. From this directory, generate the Prisma client and apply the checked-in
   database migrations. The catalog migration adds initial reference-price
   services when they are not already present and preserves each service's
   price at the time a quote is requested:

   ```powershell
   npm run db:generate
   npm run db:deploy
   ```

6. Start the API with `npm run start:dev`. The database health check is at
   `http://localhost:3000/health`.

## First administrator

The public registration endpoint always creates a `CLIENT`. To bootstrap the
first administrator, set `ADMIN_BOOTSTRAP_EMAIL` and
`ADMIN_BOOTSTRAP_PASSWORD` in the backend environment before starting the API.
Use a password of at least 12 characters. On startup the API creates that
account only if the email is unused; it never promotes an existing client or
resets an existing administrator's password. After confirming the administrator
can sign in, remove both bootstrap variables and restart the API. Never put the
password in source control or send it through chat.

The administrator area is available after signing in with an `ADMIN` account.
Client registrations go to the client area, where they can register a vehicle,
request a quote for catalog services, and accept or decline an administrator's
quote. The administrator manages service names, descriptions, reference prices,
and availability, and responds to pending requests. Catalog prices are
illustrative MXN starting prices; validate them against the shop's real costs
and local market before treating them as final.

## Authentication API

- `POST /auth/register` creates a client account and starts its session.
- `POST /auth/login` validates credentials and starts its session.
- `GET /auth/me` returns the signed-in user's public profile.
- `POST /auth/logout` clears the session cookie.
- `GET /services` returns active catalog services.
- `GET/POST /services/manage` and `PATCH /services/manage/:id` are administrator-only.
- `GET/POST /vehicles` let clients manage their own vehicles.
- `GET /quotes/mine` and `POST /quotes` let clients review and request quotes.
- `GET /quotes/manage` and `PATCH /quotes/:id/offer` are administrator-only.
- `PATCH /quotes/:id/decision` lets the owning client accept or decline a quote.

Sessions use an HTTP-only cookie. Set `FRONTEND_ORIGIN` to the exact frontend
origin when deploying, and set `NODE_ENV=production` to enable secure cookies.
The Vercel API proxy keeps that cookie same-origin in the browser.

XAMPP is for local development only. For a cloud deployment, use a managed
MySQL database. Never expose XAMPP or its root account to the public internet.

## Cloud deployment

The prepared deployment uses Railway for the API and managed MySQL, and Vercel
for the frontend. Both services should be connected to the GitHub repository.

### Railway

1. Add a MySQL service and an API service sourced from this repository.
2. Set the API service root directory to `/backend`.
3. Configure the build command as `npm run build`, the pre-deploy command as
   `npm run db:deploy`, and the start command as `npm run start:prod`.
4. Set `DATABASE_URL` to Railway's private MySQL connection URL, generate a
   unique `JWT_SECRET`, set `NODE_ENV=production`, and set `FRONTEND_ORIGIN` to
   the Vercel site's exact HTTPS origin.
5. Generate a public HTTPS domain for the API. This value is needed by Vercel.

### Vercel

1. Import the same GitHub repository and set its root directory to `/frontend`.
2. Set `VITE_API_URL=/api` and set the server-side `BACKEND_API_URL` variable to
   the Railway API's HTTPS origin (without a path).
3. Deploy. `vercel.json` supports direct visits to the React routes, and the
   API function forwards `/api/*` requests and session cookies to Railway.

Never put production secrets in GitHub or in variables prefixed with `VITE_`.
The `.env` files are ignored by Git.

## Useful commands

- `npm run build` generates the Prisma client and builds NestJS.
- `npm test` runs unit tests.
- `npm run db:studio` opens Prisma Studio.
