# SynapseFacilitator Portal-only access foundation

## Behaviour

Production access fails closed unless `EXPO_PUBLIC_FACILITATOR_ALLOW_STANDALONE=true` is explicitly set.
All ordinary routes show a SynapsePortal-required screen. `/launch/callback` remains reachable so the same-origin trusted backend can redeem one-time Portal launch codes.

This package intentionally does not pretend that browser-side URL checks are authentication. The trusted handlers in `api/` perform launch redemption, Firebase custom-token issuance, product-session revalidation and revocation. See [BRIDGE_DEPLOYMENT.md](BRIDGE_DEPLOYMENT.md) for current server-only settings and the revocation contract; code and CI alone do not prove live integration.

## Vercel Production variables

```env
EXPO_PUBLIC_FACILITATOR_ALLOW_STANDALONE=false
EXPO_PUBLIC_SYNAPSE_PORTAL_URL=https://portal.synapsestudio.dk
EXPO_PUBLIC_FACILITATOR_LAUNCH_AUDIENCE=synapse-facilitator-v1
```

Normally leave `EXPO_PUBLIC_FACILITATOR_BACKEND_BASE_URL` unset; the web app uses same-origin `/api` endpoints.

## Local standalone development

```env
EXPO_PUBLIC_FACILITATOR_ALLOW_STANDALONE=true
```

## Validation

```powershell
npm ci
npm run typecheck
npm run lint
npm test
npm run test:rules
npm run build:web
```
