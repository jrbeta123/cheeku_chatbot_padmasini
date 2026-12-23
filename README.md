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

Admin endpoints are under `/api/admin`. After login, the frontend sends the short-lived admin JWT in the `Authorization: Bearer` header. The API checks that the administrator still exists and is active on each request. Course-material and administrator management are restricted to authenticated administrators.

## Frontend checks

Run `npm run build`, `npm run lint`, and `npm test` from `frontend`.
