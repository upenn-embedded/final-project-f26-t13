# Cloud source snapshot

This directory contains the Paw Pulse website, TypeScript API routes, D1 schema/migrations, streaming step algorithm and CNN + LSTM behavior runtime from the November 13, 2026 handoff. The handoff identifies source commit `593fb73af3e594f70e5e9ee1644a11aac743a3a8`. This is a source snapshot, not a newly fetched copy of the separate Sites source repository. Copying it here does not redeploy the live site.

Model provenance and limitations are retained in [docs/model.md](docs/model.md) and [lib/model/model-info.json](lib/model/model-info.json). Device firmware is in [../firmware](../firmware). No production API key, Wi-Fi password, local database or node_modules is included.

Use a fresh local `.dev.vars` following the variable names in the application. Local environment/configuration files are ignored by Git. Runtime/build instructions are in [README.md](README.md); a new local D1 database needs the included `drizzle/` migrations. This import has not been freshly installed or built on this Mac.
