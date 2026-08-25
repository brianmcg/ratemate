import { z } from 'zod';

export const idParametersSchema = z.object({
  id: z.uuid(),
});

export const roomBodySchema = z
  .object({
    number: z.number().int(),
    beds: z.number().int(),
  })
  .strict();

export const roomUpdateBodySchema = roomBodySchema
  .partial()
  .refine((body) => Object.keys(body).length > 0, {
    message: 'At least one field must be provided',
  });

export const roomResponseSchema = z.object({
  id: z.uuid(),
  number: z.number().int(),
  beds: z.number().int(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export const notFoundResponseSchema = z.object({
  error: z.string(),
});

export type RoomBody = z.infer<typeof roomBodySchema>;
export type RoomUpdateBody = z.infer<typeof roomUpdateBodySchema>;
