import { isValidYmd, westernDigits } from '@kit/dates';

export type CustomType = 'text' | 'number' | 'date' | 'picklist' | 'checkbox' | 'currency' | 'lookup';
export interface CustomFieldDef {
  id: string; object: string; key: string; label: { en: string; ar: string }; type: CustomType;
  required: boolean; options?: string[]; sensitive: boolean; lookupObject?: string;
}
export const CUSTOM_TYPES: CustomType[] = ['text', 'number', 'date', 'picklist', 'checkbox', 'currency', 'lookup'];
const RESERVED = new Set(['id', 'name', 'owner', 'owner_id', 'company_id', 'created_at', 'updated_at', 'custom', 'version', 'status', 'stage', 'amount']);

export type FieldError = 'REQUIRED' | 'TYPE' | 'TOO_LONG' | 'NOT_IN_OPTIONS' | 'BAD_DATE' | 'UNKNOWN_FIELD' | 'NEGATIVE';

export function validKey(key: string): boolean { return /^[a-z][a-z0-9_]{1,39}$/.test(key) && !RESERVED.has(key); }

/** Validate the whole `custom` object of one record against its field definitions. Returns errors by key (empty = valid). */
export function validateCustom(defs: CustomFieldDef[], values: Record<string, unknown>): Record<string, FieldError> {
  const errors: Record<string, FieldError> = {};
  const byKey = new Map(defs.map((d) => [d.key, d]));
  for (const k of Object.keys(values)) if (!byKey.has(k)) errors[k] = 'UNKNOWN_FIELD';
  for (const d of defs) {
    const v = values[d.key];
    const empty = v === undefined || v === null || v === '';
    if (empty) { if (d.required && d.type !== 'checkbox') errors[d.key] = 'REQUIRED'; continue; }
    switch (d.type) {
      case 'text': if (typeof v !== 'string') errors[d.key] = 'TYPE'; else if (v.length > 255) errors[d.key] = 'TOO_LONG'; break;
      case 'number': if (typeof v !== 'number' || !Number.isFinite(v)) errors[d.key] = 'TYPE'; break;
      case 'currency': if (typeof v !== 'number' || !Number.isInteger(v)) errors[d.key] = 'TYPE'; else if (v < 0) errors[d.key] = 'NEGATIVE'; break;
      case 'date': if (typeof v !== 'string') errors[d.key] = 'TYPE'; else if (!isValidYmd(westernDigits(v))) errors[d.key] = 'BAD_DATE'; break;
      case 'picklist': if (typeof v !== 'string') errors[d.key] = 'TYPE'; else if (!(d.options ?? []).includes(v)) errors[d.key] = 'NOT_IN_OPTIONS'; break;
      case 'checkbox': if (typeof v !== 'boolean') errors[d.key] = 'TYPE'; break;
      case 'lookup': if (typeof v !== 'string') errors[d.key] = 'TYPE'; break;
    }
  }
  return errors;
}

/** Changing a field's type once records hold values is refused unless it is a safe widening. */
export function canChangeType(from: CustomType, to: CustomType, hasData: boolean): boolean {
  if (from === to) return true;
  if (!hasData) return true;
  return (from === 'number' && to === 'text') || (from === 'picklist' && to === 'text') || (from === 'date' && to === 'text');
}

/** Removing picklist options that records already use is refused. */
export function canRemoveOptions(removed: string[], usedValues: Set<string>): boolean { return removed.every((o) => !usedValues.has(o)); }
