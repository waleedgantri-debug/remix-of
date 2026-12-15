# Shared client behavior
- Invoice printing waits for actual font/image readiness and one rendering frame, not a fixed timer; automatic print dispatch is deduplicated per invoice to avoid sending duplicate jobs.
