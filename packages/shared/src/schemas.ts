import { z } from 'zod';

export const uuid = z.string().uuid();
const money = z.coerce.number().finite().nonnegative().max(999_999_999).multipleOf(0.0001);
const qty = z.coerce.number().finite().positive();

export const LoginInput = z.object({ email: z.string().email(), password: z.string().min(1) });
export const RefreshInput = z.object({ refreshToken: z.string().min(20) });

export const ListQuery = z.object({
  q: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const ThirdPartyInput = z.object({
  kind: z.enum(['customer', 'supplier', 'both']).default('customer'),
  name: z.string().trim().min(2).max(200),
  taxId: z.string().trim().max(40).optional(),
  email: z.string().email().optional(),
  phone: z.string().trim().max(40).optional(),
  address: z.string().trim().max(300).optional(),
  paymentTermsDays: z.coerce.number().int().min(0).max(365).default(30),
});
export const ThirdPartyPatch = ThirdPartyInput.partial();

export const TAX_RATES = [0, 0.07, 0.1, 0.15] as const;
export const ProductInput = z.object({
  sku: z.string().trim().min(1).max(40),
  name: z.string().trim().min(2).max(200),
  unitPrice: money,
  taxRate: z.coerce.number().refine((v) => (TAX_RATES as readonly number[]).includes(v), 'Tasa ITBMS inválida').default(0.07),
  isStockable: z.boolean().default(true),
});
export const ProductPatch = ProductInput.partial();

export const InventoryMovementInput = z.object({
  type: z.enum(['in', 'out', 'adjust']),
  warehouseId: uuid,
  productId: uuid,
  /** Para 'adjust' puede ser negativa; para in/out siempre positiva. */
  quantity: z.coerce.number().finite().refine((v) => v !== 0, 'La cantidad no puede ser 0'),
  unitCost: money.optional(),
  reference: z.string().trim().max(120).optional(),
});

export const SalesOrderInput = z.object({
  customerId: uuid,
  warehouseId: uuid,
  notes: z.string().max(500).optional(),
  lines: z
    .array(z.object({ productId: uuid, quantity: qty, unitPrice: money.optional() }))
    .min(1)
    .max(100),
});

export const JournalEntryInput = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  description: z.string().trim().min(3).max(300),
  lines: z
    .array(
      z.object({
        accountCode: z.string().min(1),
        debit: money.default(0),
        credit: money.default(0),
        description: z.string().max(200).optional(),
      }),
    )
    .min(2),
});

export const DateRangeQuery = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

/** SPEC-08 / BR-FC-001: horizonte 30, 60 o 90 días (por defecto 30); otro valor → 400 validation_error. */
export const ForecastQuery = z.object({
  horizon: z
    .preprocess((v) => (typeof v === 'number' ? String(v) : v), z.enum(['30', '60', '90']).default('30'))
    .transform((v) => Number(v) as 30 | 60 | 90),
  productId: z.string().uuid().optional(),
});

export const ApiKeyInput = z.object({
  name: z.string().trim().min(2).max(80),
  permissions: z.array(z.string()).min(1),
});

export const ChatInput = z.object({
  conversationId: uuid.optional(),
  message: z.string().trim().min(1).max(4000),
});

export type ThirdPartyInputT = z.infer<typeof ThirdPartyInput>;
export type ProductInputT = z.infer<typeof ProductInput>;
export type SalesOrderInputT = z.infer<typeof SalesOrderInput>;
export type JournalEntryInputT = z.infer<typeof JournalEntryInput>;
export type InventoryMovementInputT = z.infer<typeof InventoryMovementInput>;
