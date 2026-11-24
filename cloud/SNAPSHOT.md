# Cloud source snapshot

This directory started as the November 13, 2026 Paw Pulse website and D1 handoff. It now tracks the ICA step counter and IMU activity classifier used by the deployed Site. The handoff identifies source commit `593fb73af3e594f70e5e9ee1644a11aac743a3a8`. This is a source snapshot, not a newly fetched copy of the separate Sites source repository. Copying it here does not redeploy the live site.

See the [activity classification](docs/model.md) and [ICA step counting](docs/step-algorithm.md) notes. Device firmware is in [../firmware](../firmware). No production API key, Wi-Fi password, local database or node_modules is included.

Use a fresh local `.dev.vars` following the variable names in the application. Local environment/configuration files are ignored by Git. Runtime/build instructions are in [README.md](README.md); a new local D1 database needs the included `drizzle/` migrations.
