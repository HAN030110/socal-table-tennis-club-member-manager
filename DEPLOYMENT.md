# SoCal Table Tennis Club Member Manager

This version is a password-protected online member management website.

## Local Login

Default local admin login:

- Username: `admin`
- Password: `ChangeMe123!`

Change these before putting the site online.

## Run Locally

```bash
node server.js
```

Then open:

```text
http://localhost:4173
```

## Online Deployment Settings

Set these environment variables on the hosting service:

```text
ADMIN_USERNAME=your-admin-name
ADMIN_PASSWORD=a-strong-private-password
SESSION_SECRET=a-long-random-secret
PORT=4173
```

Anyone who knows the public website link can open the Login page. Only people with the admin username and password can view or change member records.

Member data is stored in:

```text
data/members.json
```

For real production hosting, use a provider with persistent disk storage, or later upgrade this to a managed cloud database such as Supabase, Neon Postgres, or Firebase.

## Docker Deployment

This project includes a `Dockerfile`, so it can be deployed to services that support Docker web apps.

The service must expose the `PORT` environment variable and keep the `data/` folder persistent. If the hosting service does not keep files after restart, member records may be lost unless you use a persistent disk or cloud database.

## Render Blueprint

This project includes `render.yaml` for Render Blueprint deployment.

On Render, set:

```text
ADMIN_PASSWORD=<your strong private password>
```

Render will generate `SESSION_SECRET` automatically.
