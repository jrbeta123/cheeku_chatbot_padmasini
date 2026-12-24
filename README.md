# Cheeku Chatbot

Cheeku is a React/Vite application with a Flask API and MongoDB storage. The existing learner sign-in and chatbot routes remain available; the admin console is served at `/admin/login`.

## Run locally

1. Install the Python packages listed in `backend/requirements.txt`.
2. Configure the backend environment with `MONGODB_URI`, `FRONTEND_URL`, and a strong `JWT_SECRET`.
3. Optionally set `ADMIN_USERNAME` and `ADMIN_PASSWORD` before the first backend start to create the initial MongoDB administrator. These values are used only when the `admins` collection is empty; passwords are stored as scrypt hashes.
4. Start the API with `python app.py` from the `backend` directory.
5. In `frontend`, set `VITE_API_URL` to the backend origin (for example, `http://localhost:5000`), install the npm dependencies, then run `npm run dev`.

Course materials are organized by language and category. Hindi is the initial language; administrators can manage lessons from Course Management. Admin-managed videos, PDFs, and images are stored as files under `backend/uploads` by default; MongoDB stores their metadata. Set `ADMIN_UPLOAD_DIR` to use another persistent file directory. Individual uploads are limited to 100 MB.

## Admin API

Admin endpoints are under `/api/admin`. After login, the frontend sends the short-lived admin JWT in the `Authorization: Bearer` header. The API checks that the administrator still exists and is active on each request. Teacher profiles are stored in `language_teachers` with unique email and handle indexes; profiles include identity/bio/avatar, `languages_taught` entries (`language` plus A1–C2/Native proficiency), credentials, experience, specializations, availability/timezone, optional rate, and active/pending/suspended status. Access-control overrides are stored in `access_overrides`, keyed by subject type and MongoDB ID; each record contains a boolean permission map and `updated_at` / `updated_by` audit fields. Admins can manage teacher profiles and user/teacher overrides in the dashboard.

Authenticated users can browse active teacher profiles at `/teachers` and `/api/teachers`. Learner permission defaults allow chat, chat history, published materials, and the teacher directory; explicit overrides are checked by the chat, history, materials, and teacher API routes. Active instructor accounts are linked by matching the teacher and learner email; a per-user override takes precedence over a linked teacher override. A denied API request returns HTTP `403` with code `permission_denied`. Administrator profiles support optional validated `email` and `phone_number` values; password hashes are never returned.

After upgrading, restart the backend to create the new MongoDB collections and indexes. To verify manually, create a teacher and set its status to active, visit `/teachers` with a signed-in learner, then use Access Control to deny `teachers.view` or `chat.use` and confirm both the UI state and corresponding API `403`. Create/edit an administrator with email and phone values and verify them in the table; leave them blank to confirm the `-` fallback. Check teacher validation with an invalid email, CEFR level, rate, and status.

## Frontend checks

Run `npm run build`, `npm run lint`, and `npm test` from `frontend`.
Run `python -m unittest test_admin_routes` from `backend` for the focused admin API tests.
