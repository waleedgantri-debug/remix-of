# Desktop implementation rules
- Startup paints a bundled local loading window before initializing the existing backend and opens the fixed local origin only after readiness, preserving persistence and license/restore gates.
- Explicit full resets must verify the manager through caller-scoped database access, require exact confirmation, require a verified Drive backup fingerprint matching current business rows and files, preserve a full safety backup and device license, and apply only on restart; staging keeps active data intact until confirmation is complete.
- The reset handler belongs only to the local desktop controller, never the hosted database; fresh initialization and renderer cache invalidation prevent old accounts or invoices from returning.
