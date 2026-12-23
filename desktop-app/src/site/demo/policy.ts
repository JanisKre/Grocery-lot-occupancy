import { z } from "zod";

// Zod would otherwise try to compile its checks, which the site's content
// security policy forbids and the browser reports.
z.config({ jitless: true });
