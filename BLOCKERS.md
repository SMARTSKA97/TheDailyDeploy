# BLOCKERS.md — Open Blockers & Environment Notes

1. **Production Notion Credentials Not Configured**:
   - `NOTION_TOKEN` and `NOTION_PUBLICATIONS_DB_ID` are not yet provisioned in this environment. Live Notion API sync has not been executed against a live workspace; offline fixture sync (`npm run sync:fixtures`) and mocked Notion client tests (`tests/manifest-sync.test.mjs`) are verified.
2. **Production Deployment Approval Pending**:
   - Per project constraints, scheduled publishing (`schedule:` in `.github/workflows/publish.yml`) remains disabled and production deployment to Cloudflare has not been executed.
3. **Browser DevTools Connection Unavailable in Current Environment**:
   - Chrome remote debugging (`DevToolsActivePort` at `C:\Users\Administrator\AppData\Local\Google\Chrome\User Data\DevToolsActivePort`) was not active, so live browser screenshots could not be captured. Static HTML/CSS/SEO/accessibility structure was verified across all built artifacts in `./dist/`.
