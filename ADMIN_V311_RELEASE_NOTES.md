# DeadEnd Admin V3.11 — staged access control

**Do not merge until the V3.11 Apps Script backend candidate passes live testing.**
The new admin frontend requires that backend. Existing versioned deployments are
not secured by a code push alone. Coordinate frontend and API cutover, then
review/update/archive all earlier deployments.

- One login for all 17 admin pages, including Daily Pick and Promotions.
- Same-tab session token, one hour or up to 12 hours; server checks expiry and
  revokes sessions on sign-out. No raw admin key or customer-order cache in
  browser persistent storage. Old tracker session and order caches are cleared.
- Admin reads/writes use a secured POST transport and short-lived random
  response receipts. The old unauthenticated API routes are denied by the
  companion backend. Public storefront GET catalogue/settings/promo lookups
  remain available.
- Public root and preview catalogue backup snapshots contain only storefront
  fields; internal business fields were removed from the proposed snapshots.
  Earlier Git history and published Google Sheets URLs are outside this patch
  and must be reviewed separately.
- Existing root Daily Pick link redirects to the secured admin page.
- The private Apps Script package is delivered separately, not committed to
  this public repository. No access key, session token or private data is added.

Validation: syntax checks, all 17 route script orders checked, mocked server
and client authentication/receipt flows, private tracker helper tests. Full
browser and candidate deployment testing remain pending; do not deploy live.

## V3.11.1 candidate feedback (2 January 2027)
- Live candidate public catalogue returned images; Imgur denied localhost
  referrers while the real site and no-referrer image requests succeeded.
  Both storefront copies omit the image referrer, retain images in the
  fallback conversion, and re-render when image or other catalogue fields change.
- Manual Daily Pick searches include fragrances with no saleable sample stock
  (including archived items). Automatic suggestions remain stock-filtered.
- Local admin links clearly distinguish the local shop from the real live site.
- Local regression checks passed. Candidate backend unchanged; authenticated
  browser retest and production cutover remain pending.
