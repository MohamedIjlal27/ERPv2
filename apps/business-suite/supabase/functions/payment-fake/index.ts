import { paymentFake } from '../_shared/handlers.ts';
import { serve } from '../_shared/serve.ts';
serve(async (req, d) => paymentFake(await req.json(), d));
