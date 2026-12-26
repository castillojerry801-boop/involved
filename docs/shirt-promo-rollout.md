# Involved+ launch shirt promotion

## What is included

- A homepage card with **Claim Your FREE Involved T-Shirt!** and a link to `/shirt-promo`, plus a link on the web profile page (hidden in native app shells).
- A claim page; subscribers buy on iOS/Android and sign in with the same Involved account.
- Server-side eligibility requires a completed, authenticated production RevenueCat initial-purchase webhook with a positive price for a configured Plus product during the campaign window, plus an active, matching non-sandbox RevenueCat subscriber record. Renewals, trainer plans, manual grants, free trials and test purchases are excluded. No change to purchases or entitlement logic.
- MFA-protected Admin → Shirt Promo: default allocation of 15; explicit enable/disable; claimed/preparing/shipped status.
- Unique account and store/transaction keys; a Postgres row lock serializes claims and stock settings. Public API only exposes whether the offer is available. Private tables use RLS and revoke client-role privileges. Shipping data is cascaded on profile deletion; reserved stock stays reserved.
- The promotion begins when an admin first enables it. Stopping hides the banner and closes the qualifying purchase window, but previously eligible people can claim while stock remains. Re-enabling extends the original window, including the pause.
- Draft offer terms: US-only free shipping, XS–3XL, one gift per account and qualifying purchase, both paid monthly and annual. Confirm inventory, sizes, delivery terms, and privacy wording before activation. If a legitimate payment isn't verified automatically, send the customer to support rather than accepting unverified claims.

## Release gate

The prior Vercel preview database was retired; do not point Preview at production merely to get builds passing. Test against an isolated local or preview database first.

1. Install locked dependencies and review the repository's Next.js guidance under node_modules/next/dist/docs/. Run `npx prisma generate`, `npm test`, `npm run security:check`, and `npm run build` with safe local/test configuration.
2. Apply the additive Prisma migration to the isolated DB. Verify RLS and client role revocations on both tables; test an unauthenticated/regular user against the admin page/API, a signed-in user without a qualifying purchase against the claim endpoint, a verified administrator managing stock and fulfillment, and two simultaneous claims for one remaining shirt. Verify account deletion removes shipping details. Use mock/replayed local fixture data only; never manufacture paid purchases or customer addresses in production.
3. Test a legitimate production-style RevenueCat payload and matching mocked subscriber API response for both stores, delayed webhook, refund, wrong user, sandbox, duplicate transaction, cancellation, and a sold-out campaign. Check the Google and Apple product identifiers against the current RevenueCat configuration. Review mobile and desktop homepage and forms.
4. When verified, apply the migration to production using the existing Prisma migration deployment process. Its initial row is disabled. Deploy the tested version through the existing release workflow. Verify the live site is healthy and the admin tab and claim API respond correctly before activating. Do not activate until offer terms are approved.
5. Enable in Admin → Shirt Promo. Confirm the homepage banner appears publicly, link works, and remaining inventory is correct. Monitor the claims queue. Disable to end the campaign.

Native iOS/Android shells continue to use the existing subscription purchase flow; no native build is needed for these web-only changes.
