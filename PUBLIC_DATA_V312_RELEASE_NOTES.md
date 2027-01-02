# V3.12 public data separation

- Storefront and preview consume only the public catalogue, settings and discoveryPacks Apps Script actions. The standalone discovery packs pages use the same filtered API.
- Local JSON backups contain 128 public catalogue entries and 40 public pack rows (8 packs), verified identical to test deployment responses. No purchase price, stock volume, sourcing notes, administrative pack notes or published sheet URLs are included.
- Old raw catalogue CSV cache is deleted on first load; only V3.12 public API data uses the new cache.
- Admin catalogue reads use authenticated Apps Script data. The affected admin pages no longer fall back to published spreadsheet CSVs or public inventory snapshots.
- GitHub Pages stays on the current production URL. Settings files point to the existing production API, not the test deployment.

Deployment sequence:
1. Test deployment V34 validated for endpoint health, 128 catalogue entries, 8 packs, sanitized settings and rejected unauthenticated orders. Production remains V33.
2. Test this branch locally with the security test endpoint in both settings files.
3. Update existing production Apps Script deployment to V34 without changing its URL.
4. Merge this branch and verify Pages, catalogue, discovery packs, promotions and authenticated admin.
5. Stop publishing the master spreadsheet in Google Sheets (separate from Drive sharing). Verify the previous CSV URLs are inaccessible and public API still works.

The existing backend authentication protocol stays 3.11; its health report adds publicDataVersion 3.12. No keys or session settings change.
