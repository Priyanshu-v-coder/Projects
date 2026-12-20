import { z } from "zod";

export const customerRegisterSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(60),
  phone: z.string().trim().min(6, "Valid mobile number required").max(20),
  pin: z.string().regex(/^\d{4,6}$/, "PIN must match required digits"),
  acceptedTerms: z.literal(true, {
    message: "You must accept the Terms & Conditions",
  }),
  turnstileToken: z.string().optional(),
  tableToken: z.string().optional(),
});

export const customerLoginSchema = z.object({
  phone: z.string().trim().min(6).max(20),
  pin: z.string().regex(/^\d{4,6}$/, "Invalid PIN format"),
  turnstileToken: z.string().optional(),
});

export const customerPinChangeSchema = z.object({
  currentPin: z.string().regex(/^\d{4,6}$/),
  newPin: z.string().regex(/^\d{4,6}$/),
});

export const customerProfileUpdateSchema = z.object({
  name: z.string().trim().min(2).max(60),
});

export const createRedemptionSchema = z.object({
  rewardItemIds: z
    .array(z.string().uuid())
    .min(1, "Select reward items")
    .max(10),
});

export const cashierLoginSchema = z.object({
  username: z.string().trim().min(3).max(40),
  password: z.string().min(6).max(128),
});

export const cashierStampSchema = z.object({
  customerId: z.string().uuid(),
  idempotencyKey: z.string().trim().min(8).max(128),
  billAmount: z.union([z.number(), z.string()]).optional(),
  billReference: z.string().trim().max(64).optional(),
  tableId: z.string().uuid().optional(),
});

export const cashierVoidSchema = z.object({
  stampEventId: z.string().uuid(),
  reason: z.string().trim().min(3, "Reason is required").max(200),
});

export const adminLoginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(12, "Password must be at least 12 characters").max(128),
  totpCode: z.string().trim().optional(),
  recoveryCode: z.string().trim().optional(),
  turnstileToken: z.string().optional(),
});

export const adminAdjustStampSchema = z.object({
  customerId: z.string().uuid(),
  delta: z.number().int().refine((n) => n !== 0 && Math.abs(n) <= 20, {
    message: "Delta must be non-zero between -20 and +20",
  }),
  reason: z.string().trim().min(3, "Mandatory reason required").max(240),
});

export const adminRewardItemSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(200).optional().nullable(),
  imageUrl: z.string().trim().max(500).optional().nullable(),
  sortOrder: z.number().int().min(0).max(999).default(0),
  isActive: z.boolean().default(true),
});

export const adminSettingsSchema = z.object({
  name: z.string().trim().min(2).max(80),
  tagline: z.string().trim().min(2).max(120),
  logoUrl: z.string().trim().max(500).optional().nullable(),
  googleReviewUrl: z.string().trim().url(),
  announcement: z.string().trim().max(200).optional().nullable(),
  timezone: z.string().trim().min(3).max(60),
  defaultCountry: z.string().trim().length(2),
  currency: z.string().trim().min(3).max(5),
  stampsRequired: z.number().int().min(6).max(20),
  rewardPickCount: z.number().int().min(1).max(10),
  expiryMonths: z.number().int().min(1).max(24),
  claimWindowDays: z.number().int().min(1).max(365),
  welcomeStampEnabled: z.boolean(),
  minStampGapMinutes: z.number().int().min(0).max(1440),
  maxStampsPerDay: z.number().int().min(1).max(10),
  minBillAmount: z.number().nonnegative().max(100000),
  pinLength: z.union([z.literal(4), z.literal(6)]),
  staffPhoneBlocklist: z.array(z.string().trim()).max(50),
  theme: z.object({
    bg: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    cream: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    sand: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    brown: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    brownLight: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    caramel: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    gold: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    text: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    muted: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    line: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    green: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  }),
});
