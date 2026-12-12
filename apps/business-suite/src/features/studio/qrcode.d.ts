declare module 'qrcode/lib/core/qrcode' { export function create(text: string, opts?: { errorCorrectionLevel?: string }): { modules: { size: number; get(r: number, c: number): number } }; }
