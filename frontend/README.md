# MyVault Frontend

UI-only React app for MyVault. No backend calls yet — mock data and local state only.

## Run

```bash
cd frontend
npm install
npm run dev
```

Open the local URL Vite prints (usually `http://localhost:5173`).

## Screens

- `/` — Sign in / Create account
- `/vault` — Notes list, create note, attach / download / remove file

## Next (your wiring)

Replace the `TODO` comments in:

- `src/pages/AuthPage.tsx` → `POST /login`, `POST /register`
- `src/pages/VaultPage.tsx` → notes + attachment endpoints
