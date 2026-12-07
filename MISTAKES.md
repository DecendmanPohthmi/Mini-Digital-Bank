# MiniBank: Mistakes and Fixes

Mistakes I made while setting up and deploying the MiniBank project, and how each one was fixed.

## 1. Ran commands in the wrong folder

- **What happened:** I ran `cd minibank-backend/hello-world` while already inside `frontend`, so the `cd` failed.
- **Result:** `npm test` ran in `frontend` and gave `Missing script: "test"`.
- **Fix:** Check the folder with `pwd`, or use the full path: `cd ~/Desktop/Mini-Digital-Bank-main/minibank-backend/hello-world`.

## 2. Used the wrong relative path (`../frontend`)

- **What happened:** I was inside `hello-world`, which is two levels below the project root, so `../frontend` did not exist.
- **Fix:** Go up two levels with `cd ../../frontend`, or use the full path from `~/Desktop`.

## 3. Ran `sam build` and `sam deploy` outside the backend folder

- **What happened:** SAM looked for `template.yml` inside `frontend` and failed with "Template file not found".
- **Fix:** Run SAM only from `minibank-backend`, where `template.yaml` and `samconfig.toml` are.

## 4. Left the placeholder text in `.env.local`

- **What happened:** The file still contained `YOUR-API-ID` and `YOUR-REGION`, so the app called a URL that does not exist.
- **Result:** The browser showed `Unexpected token '<', "<!DOCTYPE "... is not valid JSON`, because it received an HTML page instead of JSON.
- **Fix:** Put the real `MiniBankApi` URL in `.env.local`, then restart `npm run dev`.

## 5. Typed the placeholder `YOUR_STACK_NAME` as the real stack name

- **What happened:** I copied the command exactly as written, so SAM could not find a stack with that name.
- **Fix:** Use the real name from `samconfig.toml`: `sam list stack-outputs --stack-name minibank-backend`.

## 6. Looked for an "API key" that this project does not use

- **What happened:** I thought I needed an API key to call the backend.
- **Fix:** The project needs only the API URL (the `execute-api` link from the SAM outputs). Login uses a JWT token that the app creates itself.

## 7. Pushed to a GitHub repo that already had history

- **What happened:** I reused the old repo `Mini-Digital-Bank`, so the push was rejected with `failed to push some refs`.
- **Fix:** Use `git push -u origin main --force` to replace the old history, or run `git pull origin main --allow-unrelated-histories` first to keep it.

## 8. Forgot that CORS and static export were needed before going live

- **What happened:** The frontend could not call the API from the browser, and the Next.js app could not be hosted on S3 as it was.
- **Fix:** Add CORS to `template.yaml` and `app.mjs`, then set `output: "export"` in `next.config.mjs` and turn off `cacheComponents`.

## Quick checklist for next time

- [ ] Run `pwd` before every command.
- [ ] Replace every `YOUR-...` placeholder with a real value.
- [ ] Restart `npm run dev` after changing `.env.local`.
- [ ] Never commit `.env.local` or the JWT secret.
- [ ] Test the API with `curl` before testing the frontend.
