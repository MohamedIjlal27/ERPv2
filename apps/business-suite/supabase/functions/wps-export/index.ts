import { wpsExport } from '../_shared/handlers.ts';
import { serve } from '../_shared/serve.ts';
serve(async (req, d) => wpsExport(await req.json(), d));
