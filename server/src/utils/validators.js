import { z } from 'zod';

const cleanString = (max = 200) => z.string().trim().max(max);

export const signupSchema = z.object({
  name: cleanString(120).min(2, 'Full name must be at least 2 characters'),
  businessName: cleanString(120).min(2, 'Business name must be at least 2 characters'),
  email: z.string().trim().email('Enter a valid email address').toLowerCase(),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128)
    .regex(/[A-Za-z]/, 'Password must include a letter')
    .regex(/[0-9]/, 'Password must include a number'),
  currency: z.enum(['$', '€', '£', '₹', '¥', 'R']).optional().default('$'),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').toLowerCase(),
  password: z.string().min(1, 'Password is required').max(128),
});

export const requestLoginOtpSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').toLowerCase(),
});

export const verifyLoginOtpSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').toLowerCase(),
  otp: z.string().trim().regex(/^\d{6}$/, 'Enter a valid 6-digit OTP'),
});

export const verifyEmailSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').toLowerCase().optional(),
  otp: z.string().trim().min(6, 'Enter the 6-digit OTP').max(128).optional(),
  token: z.string().trim().min(6, 'Enter the 6-digit OTP or verification token').max(128).optional(),
}).refine((d) => Boolean(d.otp || d.token), {
  message: 'Verification OTP is required',
});

export const resendVerificationSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').toLowerCase(),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').toLowerCase(),
});

export const resetPasswordSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').toLowerCase().optional(),
  otp: z.string().trim().min(6, 'Enter the 6-digit OTP').max(128).optional(),
  token: z.string().trim().min(6, 'Enter the 6-digit OTP or reset token').max(128).optional(),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128)
    .regex(/[A-Za-z]/, 'Password must include a letter')
    .regex(/[0-9]/, 'Password must include a number'),
}).refine((d) => Boolean(d.otp || d.token), {
  message: 'Reset OTP is required',
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z
    .string()
    .min(8, 'New password must be at least 8 characters')
    .max(128)
    .regex(/[A-Za-z]/, 'Password must include a letter')
    .regex(/[0-9]/, 'Password must include a number'),
});

export const categorySchema = z.object({
  name: cleanString(80).min(1, 'Category name is required'),
});

export const productSchema = z.object({
  name: cleanString(160).min(1, 'Product name is required'),
  sku: cleanString(80).optional().default(''),
  category: cleanString(80).min(1, 'Category is required'),
  unit: cleanString(30).min(1).optional().default('Piece'),
  purchasePrice: z.coerce.number().min(0, 'Purchase price cannot be negative'),
  sellingPrice: z.coerce.number().min(0, 'Selling price cannot be negative'),
  quantity: z.coerce.number().int('Quantity must be a whole number').min(0, 'Quantity cannot be negative'),
  lowStockLimit: z.coerce.number().int().min(0).optional().default(5),
  supplier: cleanString(160).optional().default(''),
  notes: cleanString(500).optional().default(''),
});

export const bulkProductsSchema = z.object({
  products: z.array(productSchema).min(1, 'Provide at least one product').max(500),
});

export const stockMoveSchema = z.object({
  type: z.enum(['in', 'out']),
  productId: z.string().trim().min(1, 'Product is required'),
  quantity: z.coerce.number().int('Quantity must be a whole number').min(1, 'Quantity must be greater than zero'),
  rate: z.coerce.number().min(0, 'Rate cannot be negative').optional(),
  paidAmount: z.coerce.number().min(0, 'Paid amount cannot be negative').optional(),
  counterparty: cleanString(160).optional().default(''),
  reference: cleanString(100).optional().default(''),
  note: cleanString(500).optional().default(''),
  date: z.string().optional(),
});

export const paymentRecordSchema = z.object({
  amount: z.coerce.number().positive('Payment amount must be greater than zero'),
  method: cleanString(40).optional().default('Cash'),
  note: cleanString(300).optional().default(''),
  paidAt: z.string().optional(),
});

export const expenseSchema = z.object({
  title: cleanString(160).min(1, 'Expense title is required'),
  category: cleanString(80).optional().default('General'),
  amount: z.coerce.number().positive('Expense amount must be greater than zero'),
  paidAmount: z.coerce.number().min(0).optional(),
  vendor: cleanString(160).optional().default(''),
  note: cleanString(500).optional().default(''),
  date: z.string().optional(),
});

export const settingsSchema = z.object({
  businessName: cleanString(120).min(1, 'Business name is required'),
  ownerName: cleanString(120).optional().default(''),
  currency: z.enum(['$', '€', '£', '₹', '¥', 'R']).optional().default('$'),
  lowStockGlobal: z.coerce.number().int().min(0).max(100000).optional().default(10),
});

export const teamMemberSchema = z.object({
  name: cleanString(120).min(2, 'Name must be at least 2 characters'),
  email: z.string().trim().email('Enter a valid email address').toLowerCase(),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128)
    .regex(/[A-Za-z]/, 'Password must include a letter')
    .regex(/[0-9]/, 'Password must include a number'),
  role: z.enum(['MANAGER', 'STAFF']),
});

export const backupRestoreSchema = z.object({
  app: z.string().optional(),
  version: z.number().optional(),
  data: z.object({
    categories: z.array(z.union([z.string(), z.object({ name: z.string() })])).optional().default([]),
    products: z.array(z.record(z.any())),
    transactions: z.array(z.record(z.any())).optional().default([]),
    expenses: z.array(z.record(z.any())).optional().default([]),
    payments: z.array(z.record(z.any())).optional().default([]),
    settings: z.record(z.any()).optional(),
  }),
});
