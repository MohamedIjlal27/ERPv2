// the QR matrix comes from the generic `qrcode` package; only its pure core is used (no canvas, no Node)
import { create } from 'qrcode/lib/core/qrcode';
import type { QrMatrix } from '@/core/studio';
export const qrMatrix: QrMatrix = (text) => { const q = create(text || ' ', { errorCorrectionLevel: 'M' }); return { size: q.modules.size, get: (r, c) => !!q.modules.get(r, c) }; };
