// OpenNext Cloudflare config. Deliberately minimal: the default in-memory
// incremental cache needs no bindings, which keeps the git-connected Pages
// preset deployment working without provisioning R2 buckets.
import { defineCloudflareConfig } from "@opennextjs/cloudflare";

export default defineCloudflareConfig({});
