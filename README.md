# Orbit Social

A mini social posting app for the 3W Full Stack Internship assignment. Orbit uses the reference screenshots' light feed, rounded photo cards, and compact interaction controls as inspiration for its own visual design.

## Features

- Email and password signup and login with a unique public username.
- Text posts, image posts, or both. Images support JPEG, PNG, WebP, and GIF up to 4 MB.
- A public, newest-first feed with cursor pagination and a Load more button.
- Like, unlike, and comment with immediate UI updates and rollback on failure.
- Post authors, usernames of people who liked or commented, and interaction counts.
- Responsive React interface styled with plain CSS.

## Run locally

Use Node.js 22 or 24 and a local MongoDB instance or a MongoDB Atlas connection string.

1. Copy `backend/.env.example` to `backend/.env` and edit `MONGODB_URI`, `FRONTEND_ORIGIN`, and `JWT_SECRET`. Generate a secret with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.
2. From `backend/`, run `npm install` and `npm start`. Run `npm run seed` if you want three sample posts.
3. Copy `frontend/.env.example` to `frontend/.env`. From `frontend/`, run `npm install` and `npm run dev`.
4. Open the Vite address, normally `http://localhost:5173`. If Vite chose a different port, update `FRONTEND_ORIGIN` and restart the API.

## Deployment

1. **GitHub.** Publish the project root as a public repository with the frontend and backend folders. Keep both real `.env` files local.
2. **MongoDB Atlas.** Create a cluster and a database user with read/write access to `orbit_social`. Allow Render's outbound IP ranges in Atlas Network Access, then copy the Node.js connection string.
3. **Render.** Deploy the repository as a Blueprint using `render.yaml`. Enter the Atlas string as `MONGODB_URI`. For `FRONTEND_ORIGIN`, enter the planned Vercel origin or temporarily use `http://localhost:5173`. Render generates `JWT_SECRET`. A manual Render web service can use the same root directory, build/start commands, and environment variables. Confirm `/api/health` returns `{"status":"ok"}`.
4. **Vercel.** Import the GitHub repository, select `frontend` as the Root Directory and Vite as the framework, and set `VITE_API_URL` to the Render origin without `/api`. Deploy and set Render's `FRONTEND_ORIGIN` to the exact Vercel production origin, with no trailing slash.
5. Open the live frontend and complete the verification checklist below. Submit the public repository and live frontend links.

Provider references: [Render Express deployment](https://render.com/docs/deploy-node-express-app) · [Atlas on Render](https://render.com/docs/connect-to-mongodb-atlas) · [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite)

## Data model

- `users` stores the username, email, salted scrypt password hash, and creation time.
- `posts` stores the author snapshot, text, optional image bytes and MIME type, creation time, and embedded likes and comments. Image bytes are excluded from feed queries and fetched on demand from the image endpoint.
- The feed uses a compound index on creation time and document ID. Atomic updates deduplicate likes and keep comment appends consistent.

## Manual verification

- Sign up as two users in separate browser sessions. Sign out and sign in again.
- Publish a text-only post, an image-only post, and a post with both. Confirm blank posts are rejected.
- View the feed signed out. Confirm all three posts and author names are visible.
- Like, unlike, and comment as the second user. Check the counters and usernames, then reload to confirm persistence.
- Add at least nine posts and verify that Load more returns older posts in order without duplicates.
- Repeat the main flow at a mobile viewport width.

