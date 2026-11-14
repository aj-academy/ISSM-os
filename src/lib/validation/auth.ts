import { z } from "zod";
import { classifyLoginIdentifier } from "@/lib/auth/login-identifier";

export const loginSchema = z.object({
  /** Official email or optional short username (resolved server-side). */
  email: z
    .string()
    .trim()
    .min(1, "Enter your email or username.")
    .refine((value) => classifyLoginIdentifier(value).ok, {
      message: "Enter a valid email or username.",
    }),
  password: z.string().min(1, "Password is required."),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
});

export const resetPasswordSchema = z
  .object({
    password: z.string().min(8, "Password must be at least 8 characters."),
    confirmPassword: z.string().min(8, "Confirm your password."),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

export type LoginInput = z.infer<typeof loginSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
